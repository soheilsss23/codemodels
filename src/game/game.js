// Game: owns every subsystem and the top-level state machine (menu -> playing <-> paused -> ended),
// the quality level (preset + render scale) and the automatic quality governor.
import * as THREE from 'three';
import { Input } from '../engine/input.js';
import { AudioSys } from '../engine/audio.js';
import { Effects } from './effects.js';
import { Grenades } from './grenade.js';
import { Player } from './player.js';
import { Arsenal } from './arsenal.js';
import { ModelPool, BlobShadows } from './soldier.js';
import { Match } from './match.js';
import { Hud } from '../ui/hud.js';
import { Menu, saveSettings } from '../ui/menu.js';
import { TouchControls } from '../ui/touch.js';
import { PostFX } from '../engine/postfx.js';
import { Governor } from '../engine/governor.js';
import { setLite } from '../engine/materials.js';
import { clamp, damp } from '../engine/util.js';
import { QUALITY, LADDER } from '../config.js';
import { DustMotes, WIND } from '../engine/atmosphere.js';

export class Game {
  constructor(o) {
    const { mats, ...rest } = o;
    Object.assign(this, rest); // renderer, tex, scene, camera, sky, skyVis, level, viewScene, viewCamera, settings, aoForce
    this.matsFull = mats.full;
    this.matsLite = mats.lite;
    this._mats = mats.full;
    this.sprites = this.tex.sprites;
    this.world = this.level.world;
    this.nav = this.level.nav;
    this.time = 0;
    this.frameDt = 0;
    this.state = 'menu';
    this.freeCam = null;
    this.attractT = Math.random() * 100;
    this.spotT = 0;
    this.hbT = 0;
    this.loadout = 0;
    this.difficulty = 'regular';
    // quality state (startQuality() applies the first level)
    this.fx = null;
    this.lite = false;
    this.qName = 'medium';
    this.qScale = 1;
    this.q = QUALITY.medium;
    this.appliedQuality = 'medium';
    this.governor = new Governor(LADDER, 0, (i) => this.applyLevel(LADDER[i][0], LADDER[i][1]));

    this.input = new Input(this.renderer.domElement);
    this.audio = new AudioSys();
    this.audio.volume = this.settings.volume;
    this.ui = document.getElementById('ui');
    this.hud = new Hud(this.ui);
    this.hud.bakeMap(this.level);
    this.hud.show(false);
    this.pool = new ModelPool(this);
    this.blobs = new BlobShadows(this);
    this.dust = new DustMotes(this.scene);
    this.effects = new Effects(this.scene, this.sprites, this.audio);
    this.effects.floorY = (x, z) => this.world.floorAt(x, z, this.player.pos.y + 0.4);
    this.grenades = new Grenades(this);
    this.combatants = [null];
    this.match = new Match(this);
    this.player = new Player(this);
    this.combatants = [this.player];
    this.arsenal = new Arsenal(this);
    this.menu = new Menu(
      this.ui,
      {
        deploy: (loadout, difficulty) => {
          this.audio.init();
          this.startMatch(loadout, difficulty);
          this.input.lock();
          this._fullscreen();
        },
        resume: () => {
          this.input.lock();
          // touch (or an already-free cursor): nothing more will fire, resume directly
          if (this.input.free && this.state === 'paused') this.resume();
        },
        quit: () => this.quit(),
        hover: () => this.audio.play('ui_hover', { volume: 0.5 }),
        click: () => this.audio.play('ui_click', { volume: 0.6 }),
        settings: (s) => this.applySettings(s),
      },
      this.settings,
    );
    this.input.onLockChange = (locked) => {
      if (locked && this.state === 'paused') this.resume();
      else if (!locked && this.state === 'playing') this.pause();
    };
    this.touch = new TouchControls(this);
  }

  /** The material set in use (full PBR or the lite twins). */
  get mats() {
    return this._mats;
  }

  // ------------------------------------------------------------------ quality
  /** Apply a preset with an extra render-scale factor (1 = the preset's own resolution). */
  applyLevel(name, scale = 1) {
    const q = QUALITY[name] || QUALITY.medium;
    this.qName = QUALITY[name] ? name : 'medium';
    this.qScale = scale;
    this.q = q;
    this.appliedQuality = this.qName;
    if (this.fx) this.fx.dispose();
    const ao = this.aoForce === null || this.aoForce === undefined ? q.ao : this.aoForce;
    this.fx = new PostFX(this.renderer, this.scene, this.camera, this.viewScene, this.viewCamera, { samples: q.samples, bloom: q.bloom, ao, aoScale: q.aoScale, aoSamples: q.aoSamples, lite: q.lite });
    if (this.lite !== q.lite) {
      this.lite = q.lite;
      this._mats = q.lite ? this.matsLite : this.matsFull;
      setLite(this.scene, q.lite);
      setLite(this.viewScene, q.lite);
      // lite mode draws straight to the canvas: the renderer has to tone map
      this.renderer.toneMapping = q.lite ? THREE.ACESFilmicToneMapping : THREE.NoToneMapping;
    }
    const sh = this.sky.sun.shadow;
    if (sh.mapSize.x !== q.shadow) {
      sh.mapSize.set(q.shadow, q.shadow);
      if (sh.map) {
        sh.map.dispose();
        sh.map = null;
      }
    }
    this.fx.requestShadow();
    this._lightBudget(q);
    this.resize();
    this.menu.setQualityInfo(this.qualityLabel());
  }

  /** Choose the first level: a fixed preset, or the governor's starting rung. */
  startQuality(startLevel = 2) {
    const want = this.settings.quality;
    if (QUALITY[want]) {
      this.governor.enabled = false;
      this.applyLevel(want, 1);
    } else {
      this.settings.quality = 'auto';
      this.governor.level = startLevel;
      this.applyLevel(LADDER[startLevel][0], LADDER[startLevel][1]);
    }
  }

  /** Point lights are evaluated for every pixel of every lit material, so each preset allows only a few. */
  _lightBudget(q) {
    const lamps = this.level.lamps || [];
    lamps.forEach((l, i) => (l.visible = i < q.lamps));
    this.effects.lights.forEach((l, i) => (l.visible = i < q.flashes));
  }

  qualityLabel() {
    const pct = Math.round(this.q.pixelRatio * this.qScale * 100);
    return this.settings.quality === 'auto' ? `AUTO: ${this.qName.toUpperCase()} ${pct}%` : `${this.qName.toUpperCase()} ${pct}%`;
  }

  resize() {
    const w = innerWidth;
    const h = innerHeight;
    const pr = Math.max(0.25, this.q.pixelRatio * this.qScale * Math.min(window.devicePixelRatio || 1, 1));
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.viewCamera.aspect = w / h;
    this.viewCamera.updateProjectionMatrix();
    this.fx.setSize(w, h, pr);
  }

  // ------------------------------------------------------------------ state changes
  startMatch(loadout, difficulty) {
    this.loadout = loadout;
    this.difficulty = difficulty;
    this.match.start(difficulty, loadout);
    this.state = 'playing';
    this.hud.show(true);
    this.menu.hide();
    this.touch?.setVisible(true);
  }

  /** Mobile: the deploy tap is a real user gesture — grab landscape fullscreen (best effort). */
  _fullscreen() {
    if (!this.touch || !this.touch.active) return;
    const el = document.documentElement;
    const req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!req || document.fullscreenElement || document.webkitFullscreenElement) return;
    try {
      const p = req.call(el, { navigationUI: 'hide' });
      if (p && p.catch) p.catch(() => {});
    } catch {
      /* not allowed here */
    }
    try {
      const o = screen.orientation;
      if (o && o.lock) o.lock('landscape').catch(() => {});
    } catch {
      /* unsupported */
    }
  }

  pause() {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.touch?.clear();
    this.touch?.setVisible(false);
    this.menu.pause();
  }

  resume() {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    this.menu.hide();
    this.touch?.setVisible(true);
  }

  quit() {
    this.match.clear();
    this.state = 'menu';
    this.hud.show(false);
    this.touch?.clear();
    this.touch?.setVisible(false);
    this.input.unlock();
    this.menu.main();
  }

  onMatchEnd(winner) {
    this.state = 'ended';
    this.hud.show(false);
    this.touch?.clear();
    this.touch?.setVisible(false);
    this.input.unlock();
    this.audio.play(winner === 'blue' ? 'victory' : 'defeat', { volume: 0.7 });
    this.menu.end(winner, this);
  }

  applySettings(s) {
    Object.assign(this.settings, s);
    this.audio.setVolume(this.settings.volume);
    const want = this.settings.quality;
    if (want === 'auto') {
      if (!this.governor.enabled) {
        // hand the current preset over to the governor: nearest rung on the ladder
        let best = 0;
        let bd = 1e9;
        LADDER.forEach(([n, sc], i) => {
          const d = Math.abs(QUALITY[n].pixelRatio * sc - this.q.pixelRatio * this.qScale) + (n === this.qName ? 0 : 10);
          if (d < bd) {
            bd = d;
            best = i;
          }
        });
        this.governor.level = best;
        this.governor.enabled = true;
        this.governor.wait = 1.5;
      }
    } else if (QUALITY[want] && (want !== this.qName || this.qScale !== 1)) {
      this.governor.enabled = false;
      this.applyLevel(want, 1);
    }
    this.menu.setQualityInfo(this.qualityLabel());
    this.touch?.apply(this.settings);
  }

  // ------------------------------------------------------------------ frame
  _attract(dt) {
    this.attractT += dt;
    const t = this.attractT * 0.045;
    const cam = this.camera;
    const r = 33 + Math.sin(t * 1.7) * 9;
    cam.position.set(Math.sin(t) * r, 10 + Math.sin(t * 2.3) * 3.5, Math.cos(t) * r);
    cam.lookAt(Math.sin(t + 1.2) * 5, 2.6, Math.cos(t + 1.2) * 5);
    if (cam.fov !== 62) {
      cam.fov = 62;
      cam.updateProjectionMatrix();
    }
    cam.updateMatrixWorld();
  }

  /** Enemies the player can currently see show up on the minimap. */
  _spot(dt) {
    this.spotT -= dt;
    if (this.spotT > 0) return;
    this.spotT = 0.15;
    const p = this.player;
    if (!p.alive) return;
    const e = this.camera.matrixWorld.elements;
    const ex = e[12];
    const ey = e[13];
    const ez = e[14];
    for (const c of this.combatants) {
      if (c.team === p.team || !c.alive) continue;
      const dx = c.pos.x - ex;
      const dz = c.pos.z - ez;
      const d = Math.hypot(dx, dz);
      if (d > 75 || (dx * -e[8] + dz * -e[10]) / (d || 1) < 0.25) continue;
      if (!this.world.blocked(ex, ey, ez, c.pos.x, c.pos.y + 1.5, c.pos.z)) c.spotT = this.time;
    }
  }

  update(dt) {
    const st = this.state;
    this.hud.fpsTick(this.frameDt || dt, this);
    if (st === 'paused') {
      this.input.endFrame();
      return;
    }
    this.time += dt;
    const p = this.player;
    const cam = this.camera;
    this.arsenal.updateWetness(dt);
    if (st === 'playing') {
      p.update(dt, this.input);
      this.arsenal.update(dt, this.input);
      this.match.update(dt);
      if (this.state === 'playing') {
        this._spot(dt);
        this.hud.update(dt, this);
        if (p.alive && p.health < 35) {
          this.hbT -= dt;
          if (this.hbT <= 0) {
            this.hbT = 0.78;
            this.audio.play('heartbeat', { volume: 0.55 });
          }
        }
      }
    } else this._attract(dt);
    this.pool.update(dt);
    this.blobs.update(dt);
    this.effects.update(dt, cam);
    this.grenades.update(dt);
    this.audio.setListener(cam);
    this.audio.update(dt, cam, this.world, this.state === 'playing'); // Au1: reverb zones, wind, battle bed
    if (this.freeCam) {
      const f = this.freeCam;
      cam.position.set(f.x, f.y, f.z);
      cam.rotation.set(f.pitch, f.yaw, 0, 'YXZ');
      if (f.fov && cam.fov !== f.fov) {
        cam.fov = f.fov;
        cam.updateProjectionMatrix();
      }
      cam.updateMatrixWorld();
    }
    this.sky.update(this.time, cam);
    this.dust.update(this.time, cam, this.renderer.domElement.height);
    WIND.uTime.value = this.time;
    // heat shimmer: alive only low over the ground and looking level across it
    const heatK = clamp(1 - (cam.position.y - 1.2) / 2.5, 0, 1) * clamp(1 - Math.abs(cam.rotation.x) / 0.4, 0, 1);
    // dust motes flare when you look into the sun (forward scattering)
    const cp = Math.cos(cam.rotation.x);
    const mfx = -Math.sin(cam.rotation.y) * cp;
    const mfy = Math.sin(cam.rotation.x);
    const mfz = -Math.cos(cam.rotation.y) * cp;
    const sd = this.sky.sunDir;
    this.dust.uniforms.uBoost.value = Math.max(0, mfx * sd.x + mfy * sd.y + mfz * sd.z);
    // screen feedback
    const playing = this.state === 'playing';
    const u = this.fx.u;
    u.uHeat.value = damp(u.uHeat.value, heatK, 2, dt);
    const hpK = playing && p.alive ? 1 - p.health / 100 : 0;
    const pulse = playing && p.alive ? Math.max(0, 1 - (this.time - p.lastHurt) / 0.4) * 0.45 : 0;
    u.uDamage.value = clamp(hpK * 0.9 + pulse, 0, 1);
    u.uDirt.value = Math.max(0, u.uDirt.value - dt * 1.3); // the lens clears between shots
    u.uDesat.value = damp(u.uDesat.value, playing && !p.alive ? 0.75 : hpK * 0.3, 6, dt);
    u.uAds.value = playing ? this.arsenal.adsK : 0;
    u.uChroma.value = 0.004 + (playing ? p.shake * 0.012 + pulse * 0.02 : 0);
    this.fx.viewPass.enabled = playing && p.alive && !this.freeCam;
    this.hud.setScope(playing && this.arsenal.scoped ? clamp((this.arsenal.adsK - 0.82) / 0.12, 0, 1) : 0);
    this.input.endFrame();
  }

  render(dt) {
    this.fx.render(dt, this.time);
  }
}

export { saveSettings, THREE };
