// Player weapons: ammo / fire / reload state machine plus the first-person viewmodel rig
// (procedural hands, ADS, sprint pose, sway, bob, recoil springs, reload choreography, muzzle flash).
import * as THREE from 'three';
import { WEAPONS } from '../config.js';
import { clamp, damp, lerp, saturate, kf, easeOutCubic, easeInOut, mulc } from '../engine/util.js';
import { GeoBuilder } from '../engine/geo.js';
import { buildGun } from './gunmodels.js';
import { fireBullet } from './combat.js';

const DEG = Math.PI / 180;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const GLOVE = [0.07, 0.072, 0.066];
const GLOVE_PALM = [0.1, 0.09, 0.07];
const KNUCKLE = [0.03, 0.03, 0.03];
const _v = V(0, 0, 0);
const _v2 = V(0, 0, 0);
const _v3 = V(0, 0, 0);
const _q = new THREE.Quaternion();
const UP = V(0, 1, 0);

// ------------------------------------------------------------------ hands
function finger(g, base, len, r, curls, color) {
  const seg = [len * 0.44, len * 0.32, len * 0.24];
  const m = base.clone();
  for (let i = 0; i < 3; i++) {
    m.multiply(new THREE.Matrix4().makeRotationX(curls[i]));
    const geo = new THREE.CapsuleGeometry(r * (1 - i * 0.08), seg[i], 3, 8);
    g.add(geo, m.clone().multiply(new THREE.Matrix4().makeTranslation(0, seg[i] / 2, 0)), color);
    m.multiply(new THREE.Matrix4().makeTranslation(0, seg[i], 0));
  }
}

/**
 * Gloved hand in its own frame: fingers along +Y, palm facing +Z, thumb on +X (right) / -X (left).
 * Palm and back of the hand are lofted, the fingers are jointed capsules, with a knuckle guard and a
 * strapped cuff.
 */
export function handGeometry(side, curls, thumbDir, indexCurl) {
  const s = side === 'L' ? -1 : 1;
  const g = new GeoBuilder();
  const T = { tile: 0.08, seg: 14 };
  g.loft(
    [
      { c: [0, -0.058, 0.002], rx: 0.029, rz: 0.021, e: 2.4 },
      { c: [0, -0.035, 0.003], rx: 0.036, rz: 0.021, e: 2.5 },
      { c: [0, -0.005, 0.002], rx: 0.044, rz: 0.021, e: 2.6 },
      { c: [0, 0.025, 0.0], rx: 0.045, rz: 0.0195, e: 2.8 },
      { c: [0, 0.044, -0.001], rx: 0.042, rz: 0.016, e: 2.8 },
    ],
    { color: GLOVE, ...T },
  );
  g.sphere(s * 0.028, -0.024, 0.01, 0.02, 0.03, 0.017, { color: GLOVE_PALM, detail: 2 });
  g.rbox(0, 0.04, -0.0155, 0.08, 0.021, 0.012, { color: KNUCKLE, bevel: 0.004 });
  for (const x of [-0.0315, -0.0105, 0.0105, 0.0315]) g.rbox(x, 0.041, -0.0215, 0.014, 0.014, 0.006, { color: KNUCKLE, bevel: 0.003 });
  const fx = [0.0315, 0.0105, -0.0105, -0.0315];
  const fl = [0.074, 0.082, 0.076, 0.06];
  for (let i = 0; i < 4; i++) {
    const base = new THREE.Matrix4().makeTranslation(s * fx[i], 0.042 - Math.abs(i - 1) * 0.005, 0.002);
    // index finger (i=0) can ride the trigger guard while the rest stay wrapped
    const cj = i === 0 && indexCurl !== undefined
      ? (Array.isArray(indexCurl) ? indexCurl : [indexCurl, curls[1], curls[2]])
      : [curls[0] + (i === 3 ? 0.12 : 0), curls[1], curls[2]];
    finger(g, base, fl[i], 0.0112 - i * 0.0007, cj, GLOVE);
  }
  const d = V(s * thumbDir[0], thumbDir[1], thumbDir[2]).normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(UP, d);
  const tb = new THREE.Matrix4().compose(V(s * 0.034, -0.03, 0.008), q, V(1, 1, 1));
  finger(g, tb, 0.07, 0.0125, [0, 0.25, 0.2], GLOVE);
  g.loft([{ c: [0, -0.078, 0.002], rx: 0.033, rz: 0.03, e: 2.2 }, { c: [0, -0.05, 0.002], rx: 0.036, rz: 0.028, e: 2.2 }], { color: GLOVE_PALM, ...T });
  g.loft([{ c: [0, -0.066, 0.002], rx: 0.0375, rz: 0.0315, e: 2.2 }, { c: [0, -0.055, 0.002], rx: 0.0375, rz: 0.0315, e: 2.2 }], { color: KNUCKLE, capTop: false, capBottom: false, ...T });
  g.rbox(-s * 0.012, -0.06, -0.031, 0.03, 0.014, 0.004, { color: KNUCKLE, bevel: 0.0015 });
  return g.build();
}

/** Forearm sleeve: origin at the wrist, extends along -Y; wavy cloth with a strapped cuff. */
function forearmGeometry() {
  const g = new GeoBuilder();
  const C = [0.27, 0.24, 0.16];
  const rows = [];
  const N = 18;
  for (let i = 0; i <= N; i++) {
    const t = i / N; // 0 wrist .. 1 elbow
    const k = 1 + (0.04 * Math.sin(i * 2.4) + 0.02 * Math.sin(i * 5.1 + 1)) * Math.min(1, t * 5);
    const r = 0.035 + 0.021 * Math.pow(t, 0.8);
    rows.push({ c: [0.0025 * Math.sin(i * 1.7), -0.012 - t * 0.56, 0.001 + 0.002 * Math.cos(i * 2.1)], rx: r * k, rz: (r + 0.001) * k });
  }
  g.loft(rows, { color: C, seg: 14, tile: 0.11, capColor: [0.05, 0.05, 0.045] });
  g.loft([{ c: [0, -0.046, 0], rx: 0.0425, rz: 0.0435 }, { c: [0, -0.012, 0], rx: 0.041, rz: 0.042 }], { color: [0.16, 0.15, 0.115], seg: 14, tile: 0.11, capTop: false, capBottom: false });
  g.rbox(0, -0.03, -0.043, 0.03, 0.02, 0.004, { color: [0.07, 0.07, 0.065], bevel: 0.0015 });
  return g.build();
}

function frame(pos, palm, fingers) {
  const z = palm.clone().normalize();
  const x = new THREE.Vector3().crossVectors(fingers, z).normalize();
  const y = new THREE.Vector3().crossVectors(z, x).normalize();
  const m = new THREE.Matrix4().makeBasis(x, y, z);
  return { p: pos.clone(), q: new THREE.Quaternion().setFromRotationMatrix(m) };
}

class Spring {
  constructor(k, c) {
    this.k = k;
    this.c = c;
    this.x = 0;
    this.v = 0;
  }
  step(dt) {
    const n = Math.max(1, Math.ceil(dt / 0.006));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v += (-this.k * this.x - this.c * this.v) * h;
      this.x += this.v * h;
    }
    return this.x;
  }
}

// ------------------------------------------------------------------ arsenal
export class Arsenal {
  constructor(game) {
    this.game = game;
    const vs = game.viewScene;
    this.root = new THREE.Group();
    vs.add(this.root);
    this.sun = new THREE.DirectionalLight(0xffe6c4, 3.2);
    this.hemi = new THREE.HemisphereLight(0xdde3ea, 0xb59a72, 1.0);
    vs.add(this.sun, this.sun.target, this.hemi);
    vs.environment = game.sky.env;
    vs.environmentIntensity = 1.0;
    this.litK = 1;
    this.svK = 1;
    const ny = game.tex.surfaces.nylon;
    this.glove = new THREE.MeshStandardMaterial({ map: ny.map, normalMap: ny.normalMap, vertexColors: true, roughness: 0.85, metalness: 0 });
    this.handGeo = {
      R: handGeometry('R', [1.4, 1.3, 0.5], [0.5, 0.6, 0.6], [0.4, 0.7, 0.35]),
      L: handGeometry('L', [1.48, 0.44, 0.26], [0.9, 0.1, 0.35]),
      Lw: handGeometry('L', [1.4, 1.3, 0.5], [0.5, 0.6, 0.6]),
    };
    this.foreGeo = forearmGeometry();
    this.flashMat = new THREE.MeshBasicMaterial({ map: game.sprites.flash, color: new THREE.Color(2.6, 2.0, 1.15), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false });
    this.glowMat = new THREE.MeshBasicMaterial({ map: game.sprites.glow, color: new THREE.Color(0.9, 0.55, 0.22), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    this.models = {};
    this.slots = [];
    this.cur = 0;
    this.adsK = 0;
    this.sprintK = 0;
    this.sprintOut = 0;
    this.drawT = 1;
    this.nextShot = 0;
    this.bloom = 0;
    this.fireBuf = 0;
    this.reloading = null;
    this.cycle = null;
    this.flashT = 0;
    this.slideT = 0;
    this.scoped = false;
    this.kz = new Spring(230, 22);
    this.kr = new Spring(190, 19);
    this.kroll = new Spring(160, 16);
    this.kyaw = new Spring(160, 16);
    this.swayX = 0;
    this.swayY = 0;
    this.setLoadout(['ar', 'pistol'], true);
  }

  get w() {
    return this.slots[this.cur];
  }
  get def() {
    return this.slots[this.cur].def;
  }

  // ---------------------------------------------------------------- build
  _build(id) {
    if (this.models[id]) return this.models[id];
    const mats = this.game.mats;
    const G = buildGun(id);
    const group = new THREE.Group();
    const mk = (b, mat) => {
      const m = new THREE.Mesh(b.build(), mat);
      m.frustumCulled = false;
      return m;
    };
    group.add(mk(G.metal, mats.gunMetal));
    if (!G.poly.empty) group.add(mk(G.poly, mats.gunPoly));
    if (G.wood) group.add(mk(G.wood, mats.gunWood));
    const mag = mk(G.mag, mats.gunPoly);
    mag.position.fromArray(G.magPos);
    mag.geometry.computeBoundingBox();
    const magBottom = mag.geometry.boundingBox.min.y;
    group.add(mag);
    let bolt = null;
    let slide = null;
    let fore = null;
    if (G.bolt) {
      bolt = mk(G.bolt, mats.gunMetal);
      bolt.position.fromArray(G.boltPos);
      group.add(bolt);
    }
    if (G.slide) {
      slide = mk(G.slide, mats.gunMetal);
      slide.position.fromArray(G.slidePos);
      group.add(slide);
    }
    if (G.fore) {
      fore = mk(G.fore, G.wood ? mats.gunWood : mats.gunPoly);
      fore.position.fromArray(G.forePos);
      group.add(fore);
    }
    if (G.dot) {
      const dot = new THREE.Mesh(new THREE.PlaneGeometry(0.0046, 0.0046), new THREE.MeshBasicMaterial({ map: this.game.sprites.glow, color: new THREE.Color(6, 0.25, 0.15), transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      dot.position.fromArray(G.dot);
      dot.renderOrder = 9;
      const lens = new THREE.Mesh(new THREE.PlaneGeometry(G.lens[0], G.lens[1]), new THREE.MeshBasicMaterial({ color: 0x1a3348, transparent: true, opacity: 0.16, depthWrite: false, fog: false }));
      lens.position.set(G.lens[2], G.lens[3], G.lens[4]);
      group.add(dot, lens);
    }
    // muzzle flash
    const flash = new THREE.Group();
    flash.position.fromArray(G.muzzle);
    const k = G.flash;
    const f0 = new THREE.Mesh(new THREE.PlaneGeometry(0.17 * k, 0.17 * k), this.flashMat);
    f0.position.z = -0.03;
    const f1 = new THREE.Mesh(new THREE.PlaneGeometry(0.3 * k, 0.13 * k), this.flashMat);
    f1.rotation.y = Math.PI / 2;
    f1.position.z = -0.1 * k;
    const f2 = new THREE.Mesh(new THREE.PlaneGeometry(0.3 * k, 0.13 * k), this.flashMat);
    f2.rotation.set(Math.PI / 2, 0, Math.PI / 2);
    f2.position.z = -0.1 * k;
    const gl = new THREE.Mesh(new THREE.PlaneGeometry(0.3 * k, 0.3 * k), this.glowMat);
    gl.position.z = -0.02;
    flash.add(f0, f1, f2, gl);
    flash.visible = false;
    group.add(flash);

    // hands
    const rot = G.gripRot;
    const a = V(0, Math.cos(rot), Math.sin(rot));
    const f = V(0, Math.sin(rot), -Math.cos(rot));
    const gripC = V(G.grip[0], G.grip[1], G.grip[2]);
    const makeHand = (geo, fr, foreDir) => {
      const h = new THREE.Group();
      h.position.copy(fr.p);
      h.quaternion.copy(fr.q);
      const hm = new THREE.Mesh(geo, this.glove);
      const fm = new THREE.Mesh(this.foreGeo, mats.cloth);
      const local = foreDir.clone().applyQuaternion(fr.q.clone().invert()).normalize();
      fm.quaternion.setFromUnitVectors(UP, local.negate());
      fm.position.set(0, -0.052, 0);
      hm.frustumCulled = fm.frustumCulled = false;
      h.add(hm, fm);
      h.userData.rest = { p: fr.p.clone(), q: fr.q.clone() };
      return h;
    };
    const right = makeHand(this.handGeo.R, frame(gripC.clone().add(V(0.031, 0, 0)).addScaledVector(f, -0.019).addScaledVector(a, 0.004), V(-1, 0, 0), f), V(0.22, -0.5, 0.84));
    group.add(right);
    const leftParent = fore || group;
    const sup = V(G.support[0], G.support[1], G.support[2]);
    let lf;
    let lgeo;
    if (G.wrap) {
      lf = frame(gripC.clone().add(V(-0.043, 0, 0)).addScaledVector(f, -0.012).addScaledVector(a, -0.012), V(1, 0, 0), f);
      lgeo = this.handGeo.Lw;
    } else {
      // per-grip support placement: C-clamp over a handguard, handstop hold, open palm under a forend
      lf = frame(sup.clone().add(V(-0.012, 0.018, 0)), V(0.25, 0.97, 0),
        G.supportFingers ? V(G.supportFingers[0], G.supportFingers[1], G.supportFingers[2]) : V(0.9, -0.23, -0.36));
      lgeo = G.supportCurl ? handGeometry('L', G.supportCurl, [0.9, 0.1, 0.35]) : this.handGeo.L;
    }
    if (fore) lf.p.sub(V(G.forePos[0], G.forePos[1], G.forePos[2]));
    const left = makeHand(lgeo, lf, G.wrap ? V(-0.5, -0.6, 0.62)
      : G.supportFore ? V(G.supportFore[0], G.supportFore[1], G.supportFore[2]) : V(-0.78, -0.58, 0.3));
    leftParent.add(left);
    let shell = null;
    if (G.kind === 'shell') {
      shell = mk(G.mag, mats.gunPoly);
      shell.position.set(0, 0.03, 0.03);
      shell.visible = false;
      left.add(shell);
    }
    group.visible = false;
    this.root.add(group);
    return (this.models[id] = { G, group, mag, magBottom, bolt, slide, fore, flash, left, shell, right });
  }

  setLoadout(ids, silent) {
    for (const s of this.slots) s.group.visible = false;
    this.slots = ids.map((id) => {
      const m = this._build(id);
      const def = WEAPONS[id];
      return { id, def, G: m.G, group: m.group, mag: def.mag, reserve: def.reserve, model: m };
    });
    this.cur = 0;
    this.w.group.visible = true;
    this.reloading = null;
    this.cycle = null;
    this.adsK = 0;
    this.drawT = silent ? 1 : 0;
    if (!silent) this.game.audio.play('draw', { volume: 0.5 });
  }

  refill() {
    for (const s of this.slots) {
      s.mag = s.def.mag;
      s.reserve = s.def.reserve;
    }
  }

  switchTo(i) {
    if (i === this.cur || !this.slots[i]) return;
    this.w.group.visible = false;
    this.cur = i;
    this.w.group.visible = true;
    this.reloading = null;
    this.cycle = null;
    this.drawT = 0;
    this.flashT = 0;
    this.game.audio.play('draw', { volume: 0.5 });
  }

  /** Current cone half-angle in radians. */
  get spread() {
    const p = this.game.player;
    const def = this.def;
    let s = lerp(def.spreadHip, def.spreadAds, this.adsK);
    s += def.spreadMove * saturate(p.speed / 5) * (1 - this.adsK * 0.6);
    if (!p.grounded) s += def.spreadAir;
    if (p.crouching) s *= 0.8;
    return s + this.bloom;
  }

  _worldPoint(out, obj, lx, ly, lz, depth) {
    const cam = this.game.camera;
    const vc = this.game.viewCamera;
    out.set(lx, ly, lz);
    obj.localToWorld(out);
    const k = (Math.tan(cam.fov * DEG) / Math.tan(vc.fov * DEG)) * (depth / Math.max(0.05, -out.z));
    return out.set(out.x * k, out.y * k, -depth).applyMatrix4(cam.matrixWorld);
  }

  _eject() {
    const g = this.game;
    const w = this.w;
    const e = g.camera.matrixWorld.elements;
    this._worldPoint(_v, w.group, w.G.eject[0], w.G.eject[1], w.G.eject[2], 0.45);
    const s = w.def.shell * (0.8 + Math.random() * 0.4);
    const r = 1.6 + Math.random() * 0.9;
    const u = 1.3 + Math.random() * 0.8;
    const b = -0.3 + Math.random() * 0.6;
    g.effects.shell(_v.x, _v.y, _v.z, g.player.vel.x + e[0] * r + e[4] * u + e[8] * b, g.player.vel.y + e[1] * r + e[5] * u + e[9] * b, g.player.vel.z + e[2] * r + e[6] * u + e[10] * b, w.def.id === 'shotgun' ? 1.8 : 1);
  }

  _fire(p) {
    const g = this.game;
    const w = this.w;
    const def = w.def;
    const cam = g.camera;
    w.mag--;
    this.nextShot = 60 / def.rpm;
    this.sprintOut = 0.3;
    const gap = g.time - (p.lastShot || -9); // capture before the timestamp moves
    p.lastShot = g.time;
    if (g.fx && g.fx.u) g.fx.u.uDirt.value = Math.min(1, g.fx.u.uDirt.value + 0.4); // kick dust onto the lens
    const spread = this.spread;
    const e = cam.matrixWorld.elements;
    this._worldPoint(_v3, w.group, w.G.muzzle[0], w.G.muzzle[1], w.G.muzzle[2], 0.9);
    let hit = false;
    let kill = false;
    let head = false;
    for (let i = 0; i < def.pellets; i++) {
      const a = Math.random() * 6.2832;
      const r = Math.sqrt(Math.random()) * spread;
      const gx = Math.cos(a) * r;
      const gy = Math.sin(a) * r;
      let dx = -e[8] + e[0] * gx + e[4] * gy;
      let dy = -e[9] + e[1] * gx + e[5] * gy;
      let dz = -e[10] + e[2] * gx + e[6] * gy;
      const l = Math.hypot(dx, dy, dz);
      dx /= l;
      dy /= l;
      dz /= l;
      const res = fireBullet(g, p, e[12], e[13], e[14], dx, dy, dz, def, 1);
      if (res.victim) {
        hit = true;
        if (res.killed) kill = true;
        if (res.part === 'head') head = true;
      }
      if (Math.random() < def.tracer) g.effects.tracer(_v3.x, _v3.y, _v3.z, res.x, res.y, res.z);
    }
    if (hit) {
      g.hud.hitmarker(kill, head);
      g.audio.play(kill ? 'kill' : head ? 'headshot' : 'hitmarker', { volume: 0.6, jitter: 0.02 });
    }
    g.audio.play(def.sound, { volume: 0.85, reverb: 0.22 });
    g.match.hear(g.player.pos.x, g.player.pos.z, 'gun', g.player.team);
    g.effects.light(_v3.x, _v3.y, _v3.z, 0xffb866, 16 * w.G.flash, 9, 0.07);
    // barrel smoke: a light puff per shot that builds into a haze on sustained fire
    const puffs = def.pellets > 1 ? 2 : 1;
    for (let i = 0; i < puffs; i++) {
      const sd = 0.55 + Math.random() * 0.5;
      g.effects.smoke.emit({
        x: _v3.x, y: _v3.y, z: _v3.z,
        vx: -e[8] * sd + (Math.random() - 0.5) * 0.3,
        vy: 0.3 + Math.random() * 0.35,
        vz: -e[10] * sd + (Math.random() - 0.5) * 0.3,
        life: 0.4 + Math.random() * 0.3, size: 0.05, size1: 0.3 + Math.random() * 0.2,
        color: [0.7, 0.7, 0.68], alpha: 0.16, alpha1: 0, drag: 3.4,
        rot: Math.random() * 6, spin: (Math.random() - 0.5) * 2,
      });
    }
    this.flashT = 0.05;
    w.model.flash.visible = true;
    w.model.flash.rotation.z = Math.random() * 6.28;
    w.model.flash.scale.setScalar(0.75 + Math.random() * 0.6);
    this.bloom = Math.min(def.bloomMax, this.bloom + def.bloom);
    // recoil: camera + viewmodel springs
    const ads = this.adsK;
    const cr = p.crouching ? 0.85 : 1;
    // per-weapon kick pattern: deterministic drift through the burst + a little life
    this.shotIdx = gap > 0.28 ? 0 : (this.shotIdx || 0) + 1;
    const pat = def.pattern || [0];
    const drift = pat[this.shotIdx % pat.length];
    p.recoil.tp += def.kickUp * lerp(1, 0.72, ads) * cr;
    p.recoil.ty += (drift * 0.85 + (Math.random() - 0.5) * 0.3) * def.kickSide * lerp(1, 0.7, ads);
    p.shake = Math.min(1, p.shake + def.kickUp * 2.4);
    const s = Math.pow(def.kickUp / 0.0105, 0.6) * lerp(1, 0.6, ads) * cr;
    this.kz.v += 0.95 * s;
    this.kr.v += 2.3 * s;
    this.kroll.v += (drift * 0.5 + (Math.random() - 0.5)) * 1.3 * s;
    this.kyaw.v += (drift * 0.4 + (Math.random() - 0.5) * 0.6) * 0.9 * s;
    this.slideT = 0.09;
    if (def.pump) this.cycle = { kind: 'pump', t: 0, dur: 0.62, ev: 0 };
    else if (def.bolt) this.cycle = { kind: 'bolt', t: 0, dur: 1.05, ev: 0 };
    else this._eject();
  }

  _startReload() {
    const w = this.w;
    const def = w.def;
    if (this.reloading || this.cycle || w.mag >= def.mag || w.reserve <= 0) return;
    const empty = w.mag === 0;
    if (def.shellReload) this.reloading = { shell: true, t: 0, dur: 0.26, phase: 0, empty, inserted: true };
    else this.reloading = { t: 0, dur: empty ? def.reloadEmpty : def.reload, empty, stage: 0, filled: false };
  }

  _reload(dt) {
    const w = this.w;
    const def = w.def;
    const R = this.reloading;
    const audio = this.game.audio;
    R.t += dt;
    if (!R.shell) {
      const u = R.t / R.dur;
      const ev = R.empty ? [0.17, 0.6, 0.78] : [0.17, 0.6];
      while (R.stage < ev.length && u >= ev[R.stage]) {
        audio.play(['magout', 'magin', 'bolt'][R.stage], { volume: 0.55 });
        R.stage++;
      }
      if (!R.filled && u >= 0.63) {
        const n = Math.min(def.mag - w.mag, w.reserve);
        w.mag += n;
        w.reserve -= n;
        R.filled = true;
      }
      if (u >= 1) this.reloading = null;
      return;
    }
    // shotgun: one shell at a time
    if (R.phase === 0) {
      if (R.t >= R.dur) {
        R.phase = 1;
        R.t = 0;
        R.dur = def.reload;
        R.inserted = false;
      }
    } else if (R.phase === 1) {
      if (!R.inserted && R.t >= R.dur * 0.5) {
        w.mag++;
        w.reserve--;
        R.inserted = true;
        audio.play('shell', { volume: 0.55 });
      }
      if (R.t >= R.dur) {
        if (w.mag < def.mag && w.reserve > 0) {
          R.t = 0;
          R.inserted = false;
        } else {
          R.phase = 2;
          R.t = 0;
          R.dur = 0.3;
        }
      }
    } else if (R.t >= R.dur) {
      this.reloading = null;
      if (R.empty) this.cycle = { kind: 'pump', t: 0, dur: 0.62, ev: 0 };
    }
  }

  // ---------------------------------------------------------------- update
  update(dt, input) {
    const g = this.game;
    const p = g.player;
    let w = this.w;
    let def = w.def;
    const alive = p.alive;
    this.sprintOut = Math.max(0, this.sprintOut - dt);
    this.nextShot = Math.max(0, this.nextShot - dt);
    this.fireBuf = Math.max(0, this.fireBuf - dt);
    this.drawT += dt;
    if (alive) {
      if (input.hit('Digit1')) this.switchTo(0);
      if (input.hit('Digit2')) this.switchTo(1);
      if (input.wheel) this.switchTo((this.cur + 1) % this.slots.length);
      w = this.w;
      def = w.def;
      if (input.hit('Mouse0')) this.fireBuf = 0.14;
      // the press buffer also covers automatic weapons, so a click shorter than one frame is never lost
      const wantFire = this.fireBuf > 0 || (def.auto && input.fire);
      // reload
      if (this.reloading) this._reload(dt);
      else if ((input.hit('KeyR') || (w.mag === 0 && this.nextShot <= 0 && w.reserve > 0)) && this.drawT >= def.draw) this._startReload();
      // fire
      const busy = this.reloading && !(def.shellReload && w.mag > 0 && this.fireBuf > 0);
      if (wantFire && !busy && !this.cycle && this.drawT >= def.draw && this.sprintK < 0.3) {
        this.reloading = null;
        if (this.nextShot <= 0) {
          if (w.mag > 0) {
            this.fireBuf = 0;
            this._fire(p);
          } else {
            if (input.hit('Mouse0')) g.audio.play('dry', { volume: 0.5 });
            this.fireBuf = 0;
            this.nextShot = 0.25;
          }
        }
      } else if (wantFire && p.sprinting) this.sprintOut = 0.2;
      if (this.cycle) {
        const c = this.cycle;
        c.t += dt;
        const u = c.t / c.dur;
        if (c.ev === 0 && u >= (c.kind === 'pump' ? 0.22 : 0.15)) {
          g.audio.play(c.kind === 'pump' ? 'pump' : 'bolt', { volume: 0.6 });
          c.ev = 1;
        }
        if (c.ev === 1 && u >= 0.45) {
          this._eject();
          c.ev = 2;
        }
        if (u >= 1) this.cycle = null;
      }
    } else {
      this.reloading = null;
      this.cycle = null;
    }
    this.bloom = Math.max(0, this.bloom - (def.bloomMax * 3 + 0.004) * dt);
    this.slideT = Math.max(0, this.slideT - dt);
    this.flashT -= dt;
    if (this.flashT <= 0) w.model.flash.visible = false;

    const canAds = alive && !this.reloading && !this.cycle && !p.sprinting && this.drawT >= def.draw && !p.mantle;
    const target = canAds && input.ads ? 1 : 0;
    const step = dt / def.adsTime;
    this.adsK = target > 0 ? Math.min(1, this.adsK + step) : Math.max(0, this.adsK - step * 1.2);
    this.sprintK = damp(this.sprintK, alive && p.sprinting && !this.reloading ? 1 : 0, p.sprinting ? 9 : 15, dt);
    this.scoped = !!def.scope && this.adsK > 0.9;
    this._pose(dt, input, p);
  }

  _pose(dt, input, p) {
    const g = this.game;
    const w = this.w;
    const def = w.def;
    const G = w.G;
    const M = w.model;
    const t = g.time;
    this.root.visible = p.alive && !this.scoped;
    const e = easeInOut(this.adsK);
    const hip = G.hip;
    let px = lerp(hip[0], 0, e);
    let py = lerp(hip[1], G.adsY !== undefined ? G.adsY : -G.sightY, e);
    let pz = lerp(hip[2], G.adsZ, e);
    let rx = (G.adsPitch || 0) * e;
    let ry = lerp(hip[3], 0, e);
    let rz = 0;
    const hipK = 1 - e;
    // sprint: weapon swings across the body
    const sK = easeInOut(this.sprintK) * hipK;
    px -= 0.045 * sK;
    py -= 0.03 * sK;
    pz += 0.03 * sK;
    ry += 0.72 * sK;
    rx -= 0.3 * sK;
    rz += 0.18 * sK;
    // draw
    const dK = 1 - easeOutCubic(saturate(this.drawT / def.draw));
    py -= 0.26 * dK;
    rx -= 0.75 * dK;
    rz += 0.3 * dK;
    // bob / breathing
    const bobA = p.bobK * (1 - e * 0.9);
    px += Math.cos(p.bobT) * 0.0075 * bobA * (1 + sK * 1.3);
    py += Math.sin(p.bobT * 2) * 0.0058 * bobA * (1 + sK * 1.2);
    rz += Math.cos(p.bobT) * 0.012 * bobA * (1 + sK);
    py += Math.sin(t * 1.4) * 0.0012 * (1 - e * 0.6);
    rx += Math.sin(t * 1.1 + 1) * 0.0025 * (1 - e * 0.6);
    // look sway
    this.swayX = damp(this.swayX, clamp(input.mouseDX * 0.0009, -0.045, 0.045), 12, dt);
    this.swayY = damp(this.swayY, clamp(input.mouseDY * 0.0009, -0.045, 0.045), 12, dt);
    ry += this.swayX * 1.3;
    rx += this.swayY * 1.3;
    px -= this.swayX * 0.12;
    py += this.swayY * 0.12;
    rz += this.swayX * 0.8;
    // movement feel
    const strafe = (input.down('KeyD') || input.down('ArrowRight') ? 1 : 0) - (input.down('KeyA') || input.down('ArrowLeft') ? 1 : 0);
    rz -= strafe * 0.028 * saturate(p.speed / 4.6) * hipK;
    if (!p.grounded) py += clamp(-p.vel.y * 0.0035, -0.028, 0.03);
    py -= p.landDip * 0.14;
    const sl = p.slideT > 0 ? 1 : 0;
    rz += sl * 0.24;
    py -= sl * 0.02;
    rz -= p.lean * 0.13;
    px += p.lean * 0.01;
    if (p.mantle) {
      const m = Math.sin(Math.min(1, p.mantle.t) * Math.PI);
      py -= 0.2 * m;
      rx -= 0.5 * m;
    }
    // recoil springs
    pz += this.kz.step(dt);
    rx += this.kr.step(dt);
    rz += this.kroll.step(dt);
    ry += this.kyaw.step(dt);

    // reload / cycling choreography
    const R = this.reloading;
    let handK = 0;
    let magK = 0;
    let rackK = 0;
    let pumpK = 0;
    let boltK = 0;
    const left = M.left;
    const rest = left.userData.rest;
    let hx = 0;
    let hy = 0;
    let hz = 0;
    if (M.shell) M.shell.visible = false;
    if (R && !R.shell) {
      const u = R.t / R.dur;
      const tilt = kf(u, [[0, 0], [0.13, 1], [0.7, 1], [0.86, R.empty ? 0.7 : 0.25], [1, 0]]);
      rz -= 0.42 * tilt * (G.wrap ? 0.5 : 1);
      rx += 0.2 * tilt;
      px -= 0.018 * tilt;
      py -= 0.01 * tilt;
      handK = kf(u, [[0.02, 0], [0.16, 1], [0.7, 1], [0.86, 0]]);
      magK = kf(u, [[0.17, 0], [0.3, 1], [0.46, 1], [0.63, 0]]);
      rackK = R.empty ? kf(u, [[0.74, 0], [0.8, 1], [0.9, 0]]) : 0;
      rz += 0.16 * rackK;
      py -= 0.006 * rackK;
      const ax = G.wrap ? 0 : -0.012;
      hx = G.magPos[0] + ax - rest.p.x;
      hy = G.magPos[1] + (G.wrap ? -0.13 : M.magBottom - 0.02) - rest.p.y;
      hz = G.magPos[2] + (G.wrap ? 0.03 : 0) - rest.p.z;
    } else if (R && R.shell) {
      const u = R.t / R.dur;
      const fp = G.forePos || [0, 0, 0];
      const port = [-fp[0], -0.045 - fp[1], -0.06 - fp[2]];
      const k = R.phase === 0 ? easeInOut(u) * 0.6 : R.phase === 1 ? 0.6 + 0.4 * kf(u, [[0, 0], [0.4, 1], [0.55, 1], [1, 0]]) : 0.6 * (1 - easeInOut(u));
      handK = 1;
      hx = port[0] - rest.p.x;
      hy = port[1] - rest.p.y - 0.01;
      hz = port[2] - rest.p.z;
      rz -= 0.22 * k;
      rx += 0.16 * k;
      if (R.phase === 1 && !R.inserted && M.shell) M.shell.visible = true;
      hx *= k;
      hy *= k;
      hz *= k;
    }
    if (this.cycle) {
      const c = this.cycle;
      const u = c.t / c.dur;
      if (c.kind === 'pump') {
        pumpK = kf(u, [[0.18, 0], [0.45, 1], [0.55, 1], [0.85, 0]]);
        rx += 0.05 * pumpK;
        py -= 0.006 * pumpK;
      } else {
        boltK = kf(u, [[0.12, 0], [0.4, 1], [0.55, 1], [0.82, 0]]);
        const tilt = kf(u, [[0, 0], [0.15, 1], [0.8, 1], [1, 0]]);
        rz -= 0.22 * tilt;
        py -= 0.016 * tilt;
        rx += 0.05 * tilt;
      }
    }
    // magazine + hand
    const drop = magK * 0.3;
    if (G.wrap) {
      const a = V(0, Math.cos(G.gripRot), Math.sin(G.gripRot));
      M.mag.position.set(G.magPos[0] - a.x * drop, G.magPos[1] - a.y * drop, G.magPos[2] - a.z * drop);
    } else M.mag.position.set(G.magPos[0], G.magPos[1] - drop, G.magPos[2] + magK * 0.03);
    if (handK > 0) {
      left.position.set(rest.p.x + hx * handK, rest.p.y + hy * handK - drop * (R && !R.shell ? 1 : 0), rest.p.z + hz * handK + magK * 0.03 * (R && !R.shell ? 1 : 0));
    } else left.position.copy(rest.p);
    // bolt/charging handle: cycle (bolt/pump weapons), rack on empty reload, blowback jitter on autos
    const blowK = def.bolt || def.pump ? 0 : Math.min(1, this.slideT / 0.09) * 0.55;
    const rackB = def.bolt || def.pump ? 0 : rackK;
    if (M.bolt) M.bolt.position.z = G.boltPos[2] + Math.max(boltK, rackB, blowK) * 0.075;
    if (M.fore) M.fore.position.z = G.forePos[2] + pumpK * 0.085;
    if (M.slide) M.slide.position.z = G.slidePos[2] + (w.mag === 0 && !R ? 0.03 : this.slideT > 0 ? 0.03 : rackK * 0.03);

    M.group.position.set(px, py, pz);
    M.group.rotation.set(rx, ry, rz, 'YXZ');

    // lighting follows the world
    const cam = g.camera;
    _q.copy(cam.quaternion).invert();
    _v.copy(g.sky.sunDir).applyQuaternion(_q);
    this.sun.position.copy(_v).multiplyScalar(5);
    _v2.copy(UP).applyQuaternion(_q);
    this.hemi.position.copy(_v2);
    _v3.set(cam.position.x, cam.position.y, cam.position.z);
    const lit = !g.world.blocked(_v3.x, _v3.y, _v3.z, _v3.x + g.sky.sunDir.x * 70, _v3.y + g.sky.sunDir.y * 70, _v3.z + g.sky.sunDir.z * 70);
    this.litK = damp(this.litK, lit ? 1 : 0, 7, dt);
    this.sun.intensity = 3.2 * (0.06 + 0.94 * this.litK);
    this.svK = damp(this.svK, g.skyVis ? g.skyVis.sample(_v3.x, _v3.y, _v3.z) : 1, 5, dt);
    this.hemi.intensity = (0.85 + 0.25 * this.litK) * this.svK;
    g.viewScene.environmentIntensity = this.svK;
    this.root.updateMatrixWorld(true);
  }
}
