// Game: owns every subsystem and the top-level state machine (menu -> playing <-> paused -> ended).
import * as THREE from 'three';
import { Input } from '../engine/input.js';
import { AudioSys } from '../engine/audio.js';
import { Effects } from './effects.js';
import { Player } from './player.js';
import { Arsenal } from './arsenal.js';
import { ModelPool } from './soldier.js';
import { Match } from './match.js';
import { Hud } from '../ui/hud.js';
import { Menu, saveSettings } from '../ui/menu.js';
import { PostFX } from '../engine/postfx.js';
import { clamp, damp } from '../engine/util.js';
import { QUALITY } from '../config.js';
import { DustMotes } from '../engine/atmosphere.js';

export class Game {
  constructor(o) {
    Object.assign(this, o); // renderer, tex, mats, scene, camera, sky, level, fx, viewScene, viewCamera, settings, qualityChanged
    this.sprites = this.tex.sprites;
    this.world = this.level.world;
    this.nav = this.level.nav;
    this.time = 0;
    this.state = 'menu';
    this.freeCam = null;
    this.attractT = Math.random() * 100;
    this.spotT = 0;
    this.hbT = 0;
    this.loadout = 0;
    this.difficulty = 'regular';
    this.appliedQuality = this.settings.quality;
    this.fxOpts = { ao: QUALITY[this.settings.quality].ao, aoScale: QUALITY[this.settings.quality].aoScale, aoSamples: QUALITY[this.settings.quality].aoSamples };

    this.input = new Input(this.renderer.domElement);
    this.audio = new AudioSys();
    this.audio.volume = this.settings.volume;
    this.ui = document.getElementById('ui');
    this.hud = new Hud(this.ui);
    this.hud.bakeMap(this.level);
    this.hud.show(false);
    this.pool = new ModelPool(this);
    this.dust = new DustMotes(this.scene);
    this.effects = new Effects(this.scene, this.sprites, this.audio);
    this.effects.floorY = (x, z) => this.world.floorAt(x, z, this.player.pos.y + 0.4);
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
        },
        resume: () => this.input.lock(),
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
  }

  // ------------------------------------------------------------------ state changes
  startMatch(loadout, difficulty) {
    this.loadout = loadout;
    this.difficulty = difficulty;
    this.match.start(difficulty, loadout);
    this.state = 'playing';
    this.hud.show(true);
    this.menu.hide();
  }

  pause() {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.menu.pause();
  }

  resume() {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    this.menu.hide();
  }

  quit() {
    this.match.clear();
    this.state = 'menu';
    this.hud.show(false);
    this.input.unlock();
    this.menu.main();
  }

  onMatchEnd(winner) {
    this.state = 'ended';
    this.hud.show(false);
    this.input.unlock();
    this.audio.play(winner === 'blue' ? 'victory' : 'defeat', { volume: 0.7 });
    this.menu.end(winner, this);
  }

  applySettings(s) {
    Object.assign(this.settings, s);
    this.audio.setVolume(this.settings.volume);
    if (this.settings.quality !== this.appliedQuality) {
      this.appliedQuality = this.settings.quality;
      this.qualityChanged();
    }
  }

  rebuildFx() {
    const q = QUALITY[this.settings.quality] || QUALITY.high;
    this.fx.dispose();
    this.fx = new PostFX(this.renderer, this.scene, this.camera, this.viewScene, this.viewCamera, { samples: q.samples, bloom: q.bloom, ...this.fxOpts });
    const sh = this.sky.sun.shadow;
    if (sh.mapSize.x !== q.shadow) {
      sh.mapSize.set(q.shadow, q.shadow);
      if (sh.map) {
        sh.map.dispose();
        sh.map = null;
      }
    }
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
    if (st === 'paused') {
      this.input.endFrame();
      return;
    }
    this.time += dt;
    const p = this.player;
    const cam = this.camera;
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
    this.effects.update(dt, cam);
    this.audio.setListener(cam);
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
    // screen feedback
    const playing = this.state === 'playing';
    const u = this.fx.u;
    const hpK = playing && p.alive ? 1 - p.health / 100 : 0;
    const pulse = playing && p.alive ? Math.max(0, 1 - (this.time - p.lastHurt) / 0.4) * 0.45 : 0;
    u.uDamage.value = clamp(hpK * 0.9 + pulse, 0, 1);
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
