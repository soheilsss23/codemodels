// Procedural soldier: jointed rigid parts (helmet, vest, pouches, limbs, rifle) animated in code
// (run cycle, aim / low-ready with two-bone arm IK, recoil, flinch) plus a physically flavoured
// death fall. Models are pooled and reused for respawns and corpses.
import * as THREE from 'three';
import { GeoBuilder } from '../engine/geo.js';
import { clamp, damp, lerp, mulc, angleDelta, saturate } from '../engine/util.js';
import { xform } from '../engine/geo.js';
import { botGunGeometry } from './gunmodels.js';

export const HIP = 0.93;
const L1 = 0.29; // upper arm
const L2 = 0.3; // forearm to the hand
const SHOULDER = [new THREE.Vector3(-0.2, 0.44, 0), new THREE.Vector3(0.2, 0.44, 0)];
const POLE = [new THREE.Vector3(-0.7, -1, 0.35), new THREE.Vector3(0.7, -1, 0.35)];
const AIM_POS = new THREE.Vector3(0.1, 0.33, -0.22);
const AIM_ROT = new THREE.Euler(0, 0.38, 0, 'YXZ');
const LOW_POS = new THREE.Vector3(0.05, 0.2, -0.2);
const LOW_ROT = new THREE.Euler(-0.55, 0.75, 0.15, 'YXZ');
const GRIP = new THREE.Vector3(0, -0.085, 0.035);
const FORE = new THREE.Vector3(0, -0.035, -0.27);
const MUZZLE = new THREE.Vector3(0, 0.005, -0.66);
const DOWN = new THREE.Vector3(0, -1, 0);
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _t = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _e = new THREE.Euler();

function buildParts(team) {
  const C = team === 'blue' ? [1.0, 0.93, 0.78] : [0.44, 0.46, 0.4];
  const D = team === 'blue' ? [0.3, 0.27, 0.2] : [0.14, 0.15, 0.13];
  const B = team === 'blue' ? [0.06, 0.28, 1.0] : [1.0, 0.09, 0.05];
  const SK = team === 'blue' ? [0.62, 0.45, 0.34] : [0.5, 0.36, 0.27];
  const BOOT = team === 'blue' ? [0.3, 0.22, 0.15] : [0.1, 0.09, 0.08];
  const BLK = [0.03, 0.03, 0.035];
  const o = { tile: 0.42 };
  const P = {};
  const pair = (cloth, gear) => ({ cloth: cloth.build(), gear: gear ? gear.build() : null });
  const hemi = new THREE.SphereGeometry(1, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  // pelvis
  let c = new GeoBuilder();
  let g = new GeoBuilder();
  c.sphere(0, 0.0, 0, 0.168, 0.125, 0.118, { color: C, ...o, detail: 2 });
  g.rbox(0, 0.075, 0, 0.345, 0.052, 0.24, { color: D, bevel: 0.014 });
  g.rbox(0, 0.075, -0.122, 0.05, 0.045, 0.012, { color: BLK });
  g.rbox(0.165, -0.05, 0.0, 0.05, 0.16, 0.1, { color: D, bevel: 0.016 });
  g.rbox(-0.16, -0.02, 0.05, 0.07, 0.13, 0.09, { color: D, bevel: 0.02 });
  g.rbox(0, 0.04, 0.125, 0.12, 0.07, 0.05, { color: mulc(D, 0.85), bevel: 0.016 });
  P.pelvis = pair(c, g);
  // torso
  c = new GeoBuilder();
  g = new GeoBuilder();
  c.sphere(0, 0.13, 0, 0.158, 0.17, 0.108, { color: C, ...o, detail: 2 });
  c.sphere(0, 0.32, 0, 0.19, 0.17, 0.122, { color: C, ...o, detail: 2 });
  c.sphere(-0.2, 0.44, 0, 0.082, 0.078, 0.082, { color: C, detail: 2 });
  c.sphere(0.2, 0.44, 0, 0.082, 0.078, 0.082, { color: C, detail: 2 });
  c.cyl(0, 0.5, 0, 0.056, 0.05, 0.1, { color: SK, seg: 10 });
  g.rbox(0, 0.275, -0.108, 0.3, 0.31, 0.055, { color: D, bevel: 0.022, ...o });
  g.rbox(0, 0.285, 0.108, 0.3, 0.33, 0.055, { color: D, bevel: 0.022, ...o });
  for (const sx of [-1, 1]) {
    g.rbox(sx * 0.158, 0.2, 0, 0.04, 0.17, 0.2, { color: D, bevel: 0.014 });
    g.rbox(sx * 0.115, 0.445, 0, 0.062, 0.03, 0.23, { color: D, bevel: 0.012 });
  }
  for (const x of [-0.105, 0, 0.105]) g.rbox(x, 0.175, -0.158, 0.086, 0.13, 0.05, { color: mulc(D, 0.8), bevel: 0.014 });
  g.rbox(0, 0.345, -0.142, 0.17, 0.075, 0.03, { color: mulc(D, 0.9), bevel: 0.01 });
  g.rbox(-0.125, 0.37, -0.118, 0.05, 0.115, 0.04, { color: BLK, bevel: 0.01 });
  g.cyl(-0.142, 0.52, -0.118, 0.004, 0.003, 0.22, { color: BLK, seg: 5 });
  g.rbox(0, 0.285, 0.172, 0.25, 0.31, 0.095, { color: mulc(D, 0.9), bevel: 0.032, ...o });
  g.rbox(0, 0.41, 0.222, 0.11, 0.065, 0.006, { color: B });
  g.rbox(0.085, 0.385, -0.14, 0.055, 0.04, 0.006, { color: B });
  P.torso = pair(c, g);
  // head: face covered by goggles and a neck gaiter, so no facial features are needed
  c = new GeoBuilder();
  g = new GeoBuilder();
  c.sphere(0, 0.11, 0, 0.088, 0.108, 0.098, { color: SK, detail: 2 });
  c.sphere(0, 0.05, 0.002, 0.09, 0.062, 0.098, { color: mulc(C, 0.5), detail: 2 });
  g.add(hemi, xform(0, 0.138, 0.004, 0, 0, 0, 0.117, 0.104, 0.127), D);
  g.cyl(0, 0.136, 0.004, 0.12, 0.12, 0.016, { color: B, seg: 18, caps: false });
  g.rbox(0, 0.19, -0.112, 0.045, 0.045, 0.024, { color: BLK, bevel: 0.006 });
  for (const sx of [-1, 1]) {
    g.rbox(sx * 0.112, 0.158, 0.01, 0.014, 0.026, 0.1, { color: BLK });
    g.rbox(sx * 0.094, 0.1, 0.012, 0.034, 0.075, 0.062, { color: mulc(D, 0.7), bevel: 0.014 });
  }
  g.rbox(0, 0.112, -0.086, 0.156, 0.054, 0.04, { color: [0.015, 0.016, 0.02], bevel: 0.016 });
  g.rbox(0, 0.112, 0.0, 0.19, 0.022, 0.2, { color: BLK });
  P.head = pair(c, g);
  // upper arm
  c = new GeoBuilder();
  g = new GeoBuilder();
  c.sphere(0, 0, 0, 0.066, 0.066, 0.066, { color: C, detail: 2 });
  c.cyl(0, -0.145, 0, 0.048, 0.062, 0.29, { color: C, seg: 12, ...o });
  c.cyl(0, -0.09, 0, 0.0645, 0.0665, 0.05, { color: B, seg: 12, caps: false });
  g.rbox(0, -0.01, 0, 0.136, 0.085, 0.136, { color: D, bevel: 0.03 });
  P.upperArm = pair(c, g);
  // forearm + glove
  c = new GeoBuilder();
  g = new GeoBuilder();
  c.sphere(0, 0, 0, 0.052, 0.052, 0.052, { color: C, detail: 2 });
  c.cyl(0, -0.13, 0, 0.04, 0.052, 0.26, { color: C, seg: 12, ...o });
  g.cyl(0, -0.015, 0, 0.058, 0.058, 0.075, { color: D, seg: 12 });
  g.cyl(0, -0.275, 0, 0.046, 0.046, 0.035, { color: BLK, seg: 10 });
  g.rbox(0, -0.335, 0, 0.078, 0.095, 0.09, { color: [0.07, 0.07, 0.065], bevel: 0.024 });
  g.sphere(0.03, -0.32, -0.04, 0.02, 0.03, 0.02, { color: [0.07, 0.07, 0.065], detail: 1 });
  P.foreArm = pair(c, g);
  // thigh
  c = new GeoBuilder();
  g = new GeoBuilder();
  c.sphere(0, 0, 0, 0.092, 0.092, 0.092, { color: C, detail: 2 });
  c.cyl(0, -0.215, 0, 0.066, 0.09, 0.43, { color: C, seg: 12, ...o });
  for (const sx of [-1, 1]) c.rbox(sx * 0.078, -0.19, 0, 0.03, 0.15, 0.115, { color: mulc(C, 0.82), bevel: 0.012, ...o });
  P.thigh = pair(c, null);
  // shin + boot
  c = new GeoBuilder();
  g = new GeoBuilder();
  c.sphere(0, 0, 0, 0.068, 0.068, 0.068, { color: C, detail: 2 });
  c.cyl(0, -0.2, 0, 0.052, 0.066, 0.4, { color: C, seg: 12, ...o });
  c.sphere(0, -0.355, 0, 0.07, 0.05, 0.072, { color: C, detail: 1 });
  g.rbox(0, -0.03, -0.056, 0.105, 0.135, 0.042, { color: D, bevel: 0.016 });
  g.cyl(0, -0.37, 0, 0.06, 0.062, 0.12, { color: BOOT, seg: 10 });
  g.rbox(0, -0.418, -0.045, 0.108, 0.1, 0.275, { color: BOOT, bevel: 0.028 });
  g.rbox(0, -0.457, -0.045, 0.114, 0.025, 0.285, { color: [0.02, 0.02, 0.02], bevel: 0.006 });
  P.shin = pair(c, g);
  return P;
}

const geoCache = {};
let gunGeo = null;

function solveArm(upper, lower, S, T, pole) {
  _d.subVectors(T, S);
  let len = _d.length();
  const max = L1 + L2 - 0.004;
  if (len > max) {
    _d.multiplyScalar(max / len);
    len = max;
  }
  const a = (L1 * L1 - L2 * L2 + len * len) / (2 * len);
  const h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
  _d.normalize();
  _c.copy(pole).addScaledVector(_d, -pole.dot(_d)).normalize();
  _a.copy(_d).multiplyScalar(a).addScaledVector(_c, h); // elbow relative to the shoulder
  upper.quaternion.setFromUnitVectors(DOWN, _b.copy(_a).normalize());
  _b.copy(_d).multiplyScalar(len).sub(_a).normalize(); // elbow -> hand
  lower.quaternion.copy(upper.quaternion).invert().multiply(_q.setFromUnitVectors(DOWN, _b));
}

export class SoldierModel {
  constructor(game, team) {
    this.game = game;
    this.team = team;
    const parts = geoCache[team] || (geoCache[team] = buildParts(team));
    const mk = (part) => {
      const grp = new THREE.Group();
      const c = new THREE.Mesh(part.cloth, game.mats.cloth);
      c.castShadow = true;
      grp.add(c);
      if (part.gear) {
        const gm = new THREE.Mesh(part.gear, game.mats.gear);
        gm.castShadow = true;
        grp.add(gm);
      }
      return grp;
    };
    this.root = new THREE.Group();
    this.root.rotation.order = 'YXZ';
    this.pelvis = new THREE.Group();
    this.pelvis.position.y = HIP;
    this.root.add(this.pelvis);
    this.pelvis.add(mk(parts.pelvis));
    this.torso = new THREE.Group();
    this.torso.position.y = 0.1;
    this.torso.rotation.order = 'YXZ';
    this.pelvis.add(this.torso);
    this.torso.add(mk(parts.torso));
    this.head = mk(parts.head);
    this.head.position.y = 0.52;
    this.torso.add(this.head);
    this.armU = [];
    this.armL = [];
    this.legU = [];
    this.legL = [];
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? -1 : 1;
      const u = mk(parts.upperArm);
      u.position.copy(SHOULDER[i]);
      const l = mk(parts.foreArm);
      l.position.y = -L1;
      u.add(l);
      this.torso.add(u);
      this.armU.push(u);
      this.armL.push(l);
      const tu = mk(parts.thigh);
      tu.position.set(s * 0.095, -0.03, 0);
      const tl = mk(parts.shin);
      tl.position.y = -0.43;
      tu.add(tl);
      this.pelvis.add(tu);
      this.legU.push(tu);
      this.legL.push(tl);
    }
    if (!gunGeo) gunGeo = botGunGeometry();
    this.gun = new THREE.Mesh(gunGeo, game.mats.gunMetal);
    this.gun.castShadow = true;
    this.gun.rotation.order = 'YXZ';
    this.torso.add(this.gun);
    this.phase = Math.random() * 6;
    this.aimK = 0;
    this.kick = 0;
    this.flinch = 0;
    this.sw = 0;
    this.dead = null;
  }

  /** Put the model back into a neutral living pose at the given spot. */
  revive(x, y, z, yaw) {
    this.dead = null;
    this.root.visible = true;
    this.root.position.set(x, y, z);
    this.root.rotation.set(0, yaw, 0);
    this.torso.rotation.set(0, 0, 0);
    this.head.rotation.set(0, 0, 0);
    for (let i = 0; i < 2; i++) {
      this.legU[i].rotation.set(0, 0, 0);
      this.legL[i].rotation.set(0, 0, 0);
      this.armU[i].quaternion.identity();
      this.armL[i].quaternion.identity();
    }
    this.torso.add(this.gun);
    this.gun.position.copy(LOW_POS);
    this.gun.rotation.copy(LOW_ROT);
    this.kick = 0;
    this.flinch = 0;
    this.sw = 0;
  }

  muzzleWorld(out) {
    return this.gun.localToWorld(out.copy(MUZZLE));
  }

  /** s: { speed, aim (0/1), pitch, yaw } */
  animate(dt, s) {
    if (this.dead) return this._death(dt);
    this.sw = damp(this.sw, saturate(s.speed / 4.6), 10, dt);
    this.aimK = damp(this.aimK, s.aim, 9, dt);
    this.kick = damp(this.kick, 0, 18, dt);
    this.flinch = damp(this.flinch, 0, 7, dt);
    this.phase += s.speed * dt * 2.55;
    this.idleT = (this.idleT || 0) + dt;
    const sw = this.sw;
    const k = this.aimK;
    const ph = this.phase;
    const A = 0.22 + 0.6 * sw;
    for (let i = 0; i < 2; i++) {
      const p = ph + i * Math.PI;
      const idle = (i === 0 ? 0.13 : -0.11) * k;
      this.legU[i].rotation.x = lerp(idle, Math.sin(p) * A, Math.min(1, sw * 3));
      this.legL[i].rotation.x = -lerp(0.12 * k, 0.12 + 1.05 * Math.max(0, Math.cos(p)), Math.min(1, sw * 3));
      this.legU[i].rotation.z = (i === 0 ? -1 : 1) * 0.05;
    }
    this.pelvis.position.y = HIP - 0.035 * k - 0.03 * sw + Math.abs(Math.sin(ph)) * 0.04 * sw;
    this.torso.position.y = 0.1 + Math.sin(this.idleT * 1.7) * 0.004 * (1 - sw);
    const tr = this.torso.rotation;
    tr.x = s.pitch * 0.55 * k - (0.08 + 0.16 * sw) * (1 - k * 0.7) + this.flinch * 0.25;
    tr.y = -0.38 * k + Math.sin(ph) * 0.09 * sw * (1 - k);
    tr.z = Math.sin(ph) * 0.03 * sw;
    this.head.rotation.x = s.pitch * 0.4 * k + 0.06 * (1 - k);
    this.head.rotation.y = 0.38 * k + Math.sin(this.idleT * 0.6) * 0.22 * (1 - k);
    // rifle pose
    const g = this.gun;
    g.position.lerpVectors(LOW_POS, AIM_POS, k);
    g.position.y += Math.sin(ph * 2) * 0.012 * sw * (1 - k * 0.7);
    g.position.z += this.kick * 0.035;
    _q.setFromEuler(LOW_ROT);
    _q2.setFromEuler(AIM_ROT);
    g.quaternion.slerpQuaternions(_q, _q2, k);
    if (this.kick > 0.01) g.rotateX(this.kick * 0.05);
    // hands
    _t.copy(GRIP).applyQuaternion(g.quaternion).add(g.position);
    solveArm(this.armU[1], this.armL[1], SHOULDER[1], _t, POLE[1]);
    _t.copy(FORE).applyQuaternion(g.quaternion).add(g.position);
    solveArm(this.armU[0], this.armL[0], SHOULDER[0], _t, POLE[0]);
    this.root.position.set(s.x, s.y, s.z);
    this.root.rotation.y = s.yaw;
    this.root.updateMatrixWorld(true);
  }

  /** Start the death fall. (dx,dz) is the bullet's travel direction. */
  die(dx, dz, part, time) {
    const fx = -Math.sin(this.root.rotation.y);
    const fz = -Math.cos(this.root.rotation.y);
    const back = dx * fx + dz * fz < 0;
    const want = back ? Math.atan2(dx, dz) : Math.atan2(-dx, -dz);
    const turn = clamp(angleDelta(this.root.rotation.y, want), -1.1, 1.1);
    this.dead = {
      t: 0,
      dur: 0.5 + Math.random() * 0.22,
      back,
      yaw0: this.root.rotation.y,
      turn,
      leg: Math.random() < 0.5 ? 0 : 1,
      roll: (Math.random() - 0.5) * 0.5,
      twist: (Math.random() - 0.5) * 0.5,
      head: part === 'head',
      y0: this.root.position.y,
      gun: null,
    };
    // detach the rifle: it falls on its own
    const g = this.gun;
    this.root.updateMatrixWorld(true);
    this.game.scene.attach(g);
    this.dead.gun = g;
    this.dead.gv = new THREE.Vector3((Math.random() - 0.5) * 1.5, 1 + Math.random(), (Math.random() - 0.5) * 1.5);
    this.dead.gw = new THREE.Vector3((Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 8);
  }

  _death(dt) {
    const D = this.dead;
    D.t += dt;
    const u = saturate(D.t / D.dur);
    const fall = u * u;
    const th = (Math.PI / 2) * fall;
    const r = this.root;
    r.rotation.y = D.yaw0 + D.turn * fall;
    r.rotation.x = (D.back ? 1 : -1) * th;
    r.rotation.z = D.roll * fall;
    // settle bounce
    const b = D.t > D.dur ? Math.exp(-(D.t - D.dur) * 9) * Math.sin((D.t - D.dur) * 22) * 0.035 : 0;
    r.position.y = D.y0 + 0.115 * Math.sin(th) + b - Math.max(0, D.t - 9) * 0.22;
    const e = fall;
    const lg = D.leg;
    this.legU[lg].rotation.set(0.45 * e, 0, 0);
    this.legL[lg].rotation.x = -0.85 * e;
    this.legU[1 - lg].rotation.set(-0.06 * e, 0, (lg === 0 ? 1 : -1) * 0.14 * e);
    this.legL[1 - lg].rotation.x = -0.1 * e;
    this.pelvis.position.y = HIP - 0.1 * Math.sin(u * Math.PI);
    this.torso.rotation.set((D.back ? -0.1 : 0.12) * e, D.twist * e, 0);
    this.head.rotation.set((D.back ? -0.35 : 0.3) * e, D.twist * 1.5 * e, 0);
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? -1 : 1;
      _e.set((D.back ? 0.25 : 0.5) * e + Math.sin(D.t * 9 + i) * 0.25 * (1 - u), 0, s * (0.25 + 0.95 * e));
      this.armU[i].quaternion.setFromEuler(_e);
      _e.set(-0.7 * e, 0, 0);
      this.armL[i].quaternion.setFromEuler(_e);
    }
    const g = D.gun;
    if (g.position.y > D.y0 + 0.035 || D.gv.y > 0) {
      D.gv.y -= 9.8 * dt;
      g.position.addScaledVector(D.gv, dt);
      g.rotation.x += D.gw.x * dt;
      g.rotation.y += D.gw.y * dt;
      g.rotation.z += D.gw.z * dt;
      if (g.position.y <= D.y0 + 0.035) {
        g.position.y = D.y0 + 0.035;
        g.rotation.set(0, g.rotation.y, Math.PI / 2);
        D.gv.set(0, 0, 0);
      }
    } else g.position.y = D.y0 + 0.035 - Math.max(0, D.t - 9) * 0.22;
    return D.t > 11;
  }
}

/** Owns every soldier model: hands out pooled instances and animates corpses. */
export class ModelPool {
  constructor(game) {
    this.game = game;
    this.free = { blue: [], red: [] };
    this.corpses = [];
  }

  acquire(team) {
    let m = this.free[team].pop();
    if (!m) {
      m = new SoldierModel(this.game, team);
      this.game.scene.add(m.root);
    }
    m.root.visible = true;
    return m;
  }

  /** Hand a model over to the corpse list (it keeps animating its fall, then sinks away). */
  kill(model, dx, dz, part, time) {
    model.die(dx, dz, part, time);
    this.corpses.push(model);
  }

  release(model) {
    model.root.visible = false;
    this.free[model.team].push(model);
  }

  update(dt) {
    for (let i = this.corpses.length - 1; i >= 0; i--) {
      if (this.corpses[i].animate(dt, null)) {
        this.release(this.corpses[i]);
        this.corpses.splice(i, 1);
      }
    }
  }

  clear() {
    for (const c of this.corpses) this.release(c);
    this.corpses.length = 0;
  }
}
