// Procedural soldier: jointed parts built from lofted (organic) limb and torso shapes with layered kit
// (helmet with cover, goggles, headset, scarf, plate carrier, pouches, pack, pads, boots, gloves), animated in code
// (run cycle, aim / low-ready with two-bone arm IK, recoil, flinch) plus a physically flavoured
// death fall. Models are pooled and reused for respawns and corpses.
import * as THREE from 'three';
import { GeoBuilder } from '../engine/geo.js';
import { clamp, damp, lerp, mulc, angleDelta, saturate } from '../engine/util.js';
import { setLite } from '../engine/materials.js';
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

/** Lofted tube through [y, rx, rz, cx, cz, superellipse] rows (sorted bottom to top). */
function tube(g, rows, opt = {}) {
  const rings = rows.map((r) => ({ c: [r[3] || 0, r[0], r[4] || 0], rx: r[1], rz: r[2], e: r[5] || 2 })).sort((a, b) => a.c[1] - b.c[1]);
  g.loft(rings, { seg: 14, tile: 0.42, ...opt });
}

function buildParts(team) {
  const C = team === 'blue' ? [0.66, 0.58, 0.42] : [0.3, 0.32, 0.27]; // uniform (tints the camo map)
  const C2 = mulc(C, 0.8);
  const V = team === 'blue' ? [0.4, 0.34, 0.24] : [0.15, 0.155, 0.15]; // vest / pouches / pack (nylon)
  const V2 = mulc(V, 0.78);
  const H = team === 'blue' ? [0.45, 0.4, 0.29] : [0.11, 0.115, 0.11]; // hard gear
  const B = team === 'blue' ? [0.06, 0.28, 1.0] : [1.0, 0.09, 0.05]; // team colour
  const SK = team === 'blue' ? [0.62, 0.45, 0.34] : [0.5, 0.36, 0.27];
  const SC = team === 'blue' ? [0.5, 0.43, 0.3] : [0.1, 0.1, 0.105]; // scarf
  const BOOT = team === 'blue' ? [0.36, 0.27, 0.18] : [0.1, 0.09, 0.08];
  const GLOVE = team === 'blue' ? [0.3, 0.26, 0.19] : [0.07, 0.07, 0.07];
  const BLK = [0.03, 0.03, 0.035];
  const LENS = [0.02, 0.03, 0.05];
  const o = { tile: 0.42 };
  const P = {};
  // c = camo cloth, n = nylon, h = hard gear, s = skin
  const part = (fn) => {
    const b = { c: new GeoBuilder(), n: new GeoBuilder(), h: new GeoBuilder(), s: new GeoBuilder() };
    fn(b);
    const out = {};
    for (const k of Object.keys(b)) if (!b[k].empty) out[k] = b[k].build();
    return out;
  };
  // pelvis: hips, belt, holster, pouches
  P.pelvis = part(({ c, n, h }) => {
    tube(c, [[-0.15, 0.1, 0.085], [-0.08, 0.158, 0.11], [0.0, 0.166, 0.116], [0.07, 0.158, 0.108], [0.11, 0.146, 0.1]], { color: C });
    tube(n, [[0.04, 0.171, 0.122, 0, 0, 2.4], [0.098, 0.167, 0.118, 0, 0, 2.4]], { color: V2, capTop: false, capBottom: false });
    h.rbox(0, 0.07, -0.123, 0.05, 0.045, 0.012, { color: BLK });
    n.rbox(0.172, -0.05, 0.0, 0.05, 0.17, 0.1, { color: V, bevel: 0.016 });
    h.rbox(0.176, 0.045, 0.03, 0.03, 0.075, 0.042, { color: BLK, bevel: 0.008, rx: 0.25 });
    n.rbox(-0.165, -0.02, 0.05, 0.07, 0.13, 0.09, { color: V, bevel: 0.02 });
    n.rbox(0, 0.03, 0.128, 0.12, 0.075, 0.05, { color: mulc(V, 0.85), bevel: 0.016 });
  });
  // torso: shirt, plate carrier with pouches, radio, assault pack
  P.torso = part(({ c, n, h }) => {
    tube(c, [[-0.03, 0.142, 0.098, 0, 0, 2.3], [0.06, 0.15, 0.102, 0, 0, 2.3], [0.2, 0.168, 0.112, 0, -0.004, 2.4], [0.33, 0.184, 0.116, 0, -0.004, 2.4], [0.41, 0.176, 0.104, 0, 0, 2.3], [0.455, 0.12, 0.082, 0, 0.004, 2.1], [0.49, 0.066, 0.062, 0, 0.008, 2]], { color: C });
    n.rbox(0, 0.27, -0.114, 0.29, 0.32, 0.05, { color: V, bevel: 0.02, ...o });
    n.rbox(0, 0.285, 0.114, 0.29, 0.33, 0.05, { color: V, bevel: 0.02, ...o });
    tube(n, [[0.085, 0.178, 0.13, 0, 0, 2.6], [0.235, 0.186, 0.134, 0, 0, 2.6]], { color: V2, capTop: false, capBottom: false });
    for (const sx of [-1, 1]) n.rbox(sx * 0.108, 0.447, 0, 0.062, 0.026, 0.235, { color: V2, bevel: 0.01 });
    for (let i = 0; i < 4; i++) n.rbox(0, 0.395 - i * 0.034, -0.141, 0.25, 0.012, 0.006, { color: V2 });
    for (const x of [-0.1, 0, 0.1]) {
      n.rbox(x, 0.165, -0.162, 0.082, 0.135, 0.046, { color: mulc(V, 0.9), bevel: 0.012 });
      h.rbox(x, 0.238, -0.162, 0.058, 0.022, 0.028, { color: BLK, bevel: 0.004 });
    }
    n.rbox(0.085, 0.385, -0.143, 0.1, 0.06, 0.02, { color: V, bevel: 0.008 });
    h.rbox(0.085, 0.385, -0.155, 0.055, 0.04, 0.005, { color: B });
    h.rbox(-0.125, 0.37, -0.125, 0.05, 0.115, 0.04, { color: BLK, bevel: 0.01 });
    h.cyl(-0.142, 0.53, -0.125, 0.004, 0.003, 0.22, { color: BLK, seg: 5 });
    h.cyl(0.07, 0.33, -0.146, 0.012, 0.012, 0.075, { color: [0.45, 0.1, 0.03], seg: 8, rz: Math.PI / 2 });
    n.rbox(0, 0.27, 0.186, 0.25, 0.31, 0.1, { color: mulc(V, 0.9), bevel: 0.035, ...o });
    n.rbox(0, 0.432, 0.172, 0.22, 0.05, 0.09, { color: V, bevel: 0.02 });
    for (const sx of [-1, 1]) {
      n.rbox(sx * 0.142, 0.22, 0.182, 0.05, 0.16, 0.08, { color: V, bevel: 0.02 });
      n.rbox(sx * 0.07, 0.27, 0.24, 0.022, 0.26, 0.008, { color: V2 });
    }
    h.rbox(0, 0.41, 0.236, 0.11, 0.065, 0.006, { color: B });
    n.rbox(0, 0.465, 0.13, 0.07, 0.02, 0.03, { color: V2, bevel: 0.006 });
  });
  // head: face mostly hidden by goggles, scarf and helmet
  P.head = part(({ c, n, h, s }) => {
    tube(s, [[-0.06, 0.05, 0.055, 0, 0.012], [0.0, 0.052, 0.058, 0, 0.01], [0.035, 0.066, 0.08], [0.08, 0.075, 0.092, 0, -0.004], [0.13, 0.078, 0.096], [0.18, 0.072, 0.09, 0, 0.004], [0.215, 0.045, 0.058, 0, 0.008]], { tile: 1, color: SK, seg: 16 });
    s.prism([[-0.086, 0.125], [-0.112, 0.082], [-0.098, 0.07], [-0.086, 0.078]], -0.012, 0.012, { color: SK, bevel: 0.004, tile: 1 });
    tube(n, [[-0.078, 0.074, 0.078, 0, 0.004, 2.2], [-0.03, 0.086, 0.09, 0, 0, 2.2], [0.02, 0.082, 0.092, 0, -0.004, 2.2], [0.062, 0.074, 0.092, 0, -0.006, 2.2]], { color: SC });
    n.rbox(0, -0.07, -0.09, 0.13, 0.09, 0.03, { color: SC, bevel: 0.012, rx: 0.3 });
    tube(c, [[0.104, 0.099, 0.119, 0, 0.006], [0.14, 0.101, 0.122, 0, 0.006], [0.19, 0.094, 0.114, 0, 0.008], [0.225, 0.072, 0.09, 0, 0.01], [0.243, 0.035, 0.045, 0, 0.012], [0.249, 0.004, 0.005, 0, 0.012]], { color: mulc(C, 0.92), capBottom: false, seg: 18 });
    h.rbox(0, 0.09, -0.094, 0.152, 0.048, 0.03, { color: BLK, bevel: 0.012 });
    for (const sx of [-1, 1]) h.rbox(sx * 0.037, 0.091, -0.11, 0.062, 0.036, 0.006, { color: LENS, bevel: 0.004 });
    tube(h, [[0.088, 0.103, 0.124, 0, 0.006], [0.112, 0.104, 0.125, 0, 0.006]], { color: BLK, capTop: false, capBottom: false, seg: 18 });
    for (const sx of [-1, 1]) {
      h.rbox(sx * 0.101, 0.135, 0.012, 0.008, 0.016, 0.1, { color: BLK });
      h.rbox(sx * 0.094, 0.082, 0.016, 0.034, 0.075, 0.062, { color: mulc(H, 0.7), bevel: 0.014 });
      h.rbox(sx * 0.074, 0.05, -0.03, 0.006, 0.1, 0.012, { color: BLK, rz: sx * 0.22 });
    }
    h.rbox(0, 0.165, -0.117, 0.04, 0.04, 0.012, { color: BLK, bevel: 0.004 });
    h.cyl(-0.085, 0.062, -0.05, 0.003, 0.003, 0.09, { color: BLK, seg: 5, rx: Math.PI / 2 - 0.2 });
    h.sphere(-0.07, 0.05, -0.094, 0.008, 0.008, 0.008, { color: BLK, detail: 1 });
    h.rbox(0, 0.16, 0.126, 0.07, 0.035, 0.005, { color: B });
  });
  P.upperArm = part(({ c, h }) => {
    tube(c, [[0.045, 0.05, 0.056], [0.0, 0.066, 0.07], [-0.08, 0.062, 0.066], [-0.2, 0.052, 0.056], [-0.29, 0.046, 0.05], [-0.31, 0.045, 0.048]], { color: C });
    tube(c, [[-0.118, 0.0635, 0.0675], [-0.066, 0.066, 0.07]], { color: B, capTop: false, capBottom: false });
    h.sphere(0, 0.0, 0, 0.071, 0.07, 0.074, { color: mulc(H, 0.8), detail: 2 });
  });
  P.foreArm = part(({ c, n, h }) => {
    tube(c, [[0.03, 0.047, 0.05], [-0.05, 0.05, 0.054], [-0.16, 0.043, 0.046], [-0.265, 0.035, 0.037]], { color: C });
    h.sphere(0, 0.0, 0.046, 0.044, 0.055, 0.03, { color: mulc(H, 0.8), detail: 1 });
    n.cyl(0, -0.262, 0, 0.04, 0.04, 0.045, { color: GLOVE, seg: 12 });
    n.sphere(0, -0.322, 0, 0.04, 0.05, 0.03, { color: GLOVE, detail: 2 });
    n.rbox(0, -0.352, -0.024, 0.078, 0.05, 0.046, { color: GLOVE, bevel: 0.018, rx: 0.5 });
    n.sphere(0.036, -0.318, -0.028, 0.016, 0.03, 0.018, { color: GLOVE, detail: 1 });
  });
  P.thigh = part(({ c }) => {
    tube(c, [[0.04, 0.09, 0.096], [-0.04, 0.092, 0.098], [-0.2, 0.08, 0.086], [-0.36, 0.066, 0.07], [-0.44, 0.06, 0.064]], { color: C });
    for (const sx of [-1, 1]) c.rbox(sx * 0.08, -0.2, 0, 0.03, 0.15, 0.115, { color: C2, bevel: 0.012, ...o });
  });
  P.shin = part(({ c, h }) => {
    tube(c, [[0.04, 0.062, 0.066], [-0.04, 0.062, 0.07, 0, 0.006], [-0.14, 0.06, 0.072, 0, 0.01], [-0.26, 0.05, 0.056, 0, 0.006], [-0.34, 0.048, 0.052, 0, 0.004]], { color: C });
    h.sphere(0, -0.005, -0.05, 0.058, 0.07, 0.036, { color: mulc(H, 0.8), detail: 2 });
    h.cyl(0, 0.035, 0, 0.067, 0.067, 0.022, { color: BLK, seg: 12, caps: false });
    h.cyl(0, -0.075, 0, 0.066, 0.066, 0.02, { color: BLK, seg: 12, caps: false });
    h.cyl(0, -0.375, 0, 0.058, 0.06, 0.12, { color: BOOT, seg: 12 });
    h.rbox(0, -0.418, -0.045, 0.106, 0.1, 0.275, { color: BOOT, bevel: 0.03 });
    h.sphere(0, -0.422, -0.16, 0.052, 0.046, 0.06, { color: mulc(BOOT, 0.85), detail: 1 });
    h.rbox(0, -0.457, -0.045, 0.114, 0.026, 0.288, { color: [0.02, 0.02, 0.02], bevel: 0.006 });
  });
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
    const MATS = { c: 'cloth', n: 'nylon', h: 'gear', s: 'skin' };
    const mk = (part) => {
      const grp = new THREE.Group();
      for (const k of Object.keys(part)) {
        const m = new THREE.Mesh(part[k], game.mats[MATS[k]]);
        m.castShadow = true;
        grp.add(m);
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
    setLite(this.root, !!game.lite);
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

function blobTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(0,0,0,1)');
  gr.addColorStop(0.4, 'rgba(0,0,0,0.62)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

const _bm = new THREE.Matrix4();
const _bs = new THREE.Vector3();
const _bp = new THREE.Vector3();
const _bq = new THREE.Quaternion();
const _by = new THREE.Vector3(0, 1, 0);

/**
 * Cheap moving shadows for the soldiers. The sun shadow map only holds the static world (it is never
 * re-rendered), so each soldier gets a soft contact patch plus a long soft shadow stretched away from
 * the sun; the long one disappears while the soldier stands in the shade of a building.
 */
export class BlobShadows {
  constructor(game) {
    this.game = game;
    const quad = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const mk = () => {
      const mesh = new THREE.InstancedMesh(
        quad,
        new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, fog: false }),
        24,
      );
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.renderOrder = 1;
      mesh.count = 0;
      game.scene.add(mesh);
      return mesh;
    };
    this.contact = mk();
    this.cast = mk();
    const sd = game.sky.sunDir;
    const hl = Math.hypot(sd.x, sd.z);
    this.sd = sd;
    this.hx = -sd.x / hl;
    this.hz = -sd.z / hl;
    this.yaw = Math.atan2(this.hx, this.hz);
    this.len = Math.min(2.4, 1.7 / (sd.y / Math.hypot(hl, sd.y)));
    this.frame = 0;
  }

  update(dt) {
    const g = this.game;
    const list = [];
    for (const c of g.combatants) if (c && c.model && c.model.root.visible) list.push(c.model);
    for (const m of g.pool.corpses) if (m.root.visible) list.push(m);
    let n = 0;
    for (const m of list) {
      if (n >= 24) break;
      const p = m.root.position;
      // one sun-visibility probe per frame, round-robin
      if (list[this.frame % list.length] === m) {
        const sd = this.sd;
        const top = p.y + (m.dead ? 0.3 : 1.4);
        m.sunK = g.world.blocked(p.x, top, p.z, p.x + sd.x * 60, top + sd.y * 60, p.z + sd.z * 60) ? 0 : 1;
      }
      this.frame++;
      const lit = m.sunK === undefined ? 1 : m.sunK;
      m.sunS = damp(m.sunS === undefined ? lit : m.sunS, lit, 7, dt);
      const fy = g.world.floorAt(p.x, p.z, p.y + 0.5);
      const fade = Math.max(0, 1 - Math.max(0, p.y - fy) / 2.5);
      const down = !!m.dead;
      _bm.makeScale(0.8 * fade, 1, 0.8 * fade).setPosition(p.x, fy + 0.03, p.z);
      this.contact.setMatrixAt(n, _bm);
      const L = this.len * (down ? 0.55 : 1) * fade * m.sunS;
      _bm.compose(_bp.set(p.x + this.hx * L * 0.42, fy + 0.034, p.z + this.hz * L * 0.42), _bq.setFromAxisAngle(_by, this.yaw), _bs.set((down ? 1.25 : 0.66) * fade * m.sunS, 1, L));
      this.cast.setMatrixAt(n, _bm);
      n++;
    }
    this.contact.count = this.cast.count = n;
    this.contact.instanceMatrix.needsUpdate = true;
    this.cast.instanceMatrix.needsUpdate = true;
  }
}
