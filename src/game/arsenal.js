// Player weapons: ammo / fire / reload state machine plus the first-person viewmodel rig
// (procedural hands, ADS, sprint pose, sway, bob, recoil springs, reload choreography, muzzle flash).
import * as THREE from 'three';
import { WEAPONS } from '../config.js';
import { clamp, damp, lerp, saturate, kf, easeOutCubic, easeInOut, mulc } from '../engine/util.js';
import { GeoBuilder } from '../engine/geo.js';
import { buildGun } from './gunmodels.js';
import { buildHand } from './handmodel.js';
import { SAL_RIFLE } from './salrifle.js';
import { applySalDetail, SAL_WET } from './salshader.js';
import { N_ as salFlash, salMarkings } from './salviewextras.js';
import { applySalTriplanar } from './salglove.js';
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

// Saltline viewmodel springs (stiffness, damping) and the kick scale that keeps each peak displacement
// equal to the DUSTLINE value (measured with the same integrator: peaks identical, settle 0.31 s -> ~0.2 s).
const SAL_SPRINGS = { z: [520, 30], r: [380, 26], roll: [300, 20], yaw: [300, 22] };
const DUST_KICK = { z: 1, r: 1, roll: 1, yaw: 1 };

// Reference spring integrator (ma): substeps of <= .008 s, state {x, v}, pulled to target.
function salStep(s, target, k, c, dt) {
  const n = dt > 0.012 ? Math.ceil(dt / 0.008) : 1;
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    s.v += ((target - s.x) * k - s.v * c) * h;
    s.x += s.v * h;
  }
  return s.x;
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
// Saltline hand geometry is built once per page (not per Arsenal) so matches do not leak GPU buffers.
let SAL_HAND_GEO = null;
function salHandGeometry() {
  if (SAL_HAND_GEO) return SAL_HAND_GEO;
  const e2q = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'XYZ'));
  const qR = e2q(-0.24, 0, 0).multiply(e2q(0, 0, -Math.PI / 2));
  const qL = e2q(0, 0, Math.PI / 2).multiply(e2q(0.06, 0, 0));
  const yb = (q, v, mirror = false) => {
    const w = new THREE.Vector3(...v).normalize().applyQuaternion(q.clone().invert());
    if (mirror) w.x *= -1;
    return [w.x, w.y, w.z];
  };
  SAL_HAND_GEO = {
    right: buildHand({
      mirror: false,
      fingers: [null, [0.62, 1.72, 0.8, 0], [0.68, 1.7, 0.8, -0.03], [0.74, 1.66, 0.8, -0.09]],
      indexPoses: [[0.1, 0.16, 0.1, 0.05], [0.46, 1.15, 0.5, 0]],
      thumb: [yb(qR, [-0.85, 0.05, -0.5]), yb(qR, [-0.6, -0.05, -0.8]), yb(qR, [-0.05, -0.2, -0.97])],
      forearm: yb(qR, [0.27, -0.44, 0.86]),
      sleeve: 0.34,
    }),
    left: buildHand({
      mirror: true,
      fingers: [[1.27, 1.42, 0.75, 0.02], [1.3, 1.45, 0.75, 0], [1.3, 1.45, 0.75, -0.02], [1.33, 1.45, 0.75, -0.05]],
      thumb: [yb(qL, [0, 0.25, -0.97], true), yb(qL, [0.05, 0.1, -0.99], true), yb(qL, [0, 0, -1], true)],
      forearm: yb(qL, [-0.5, -0.35, 0.79], true),
      sleeve: 0.34,
    }),
  };
  return SAL_HAND_GEO;
}

function G_salHands(w) {
  return !!(w && w.G && w.G.salHands);
}

// ------------------------------------------------------------ Saltline reload keyframes (PAC-9)
// Left hand and magazine path of the reference reload (its T/D helpers and key lists, minified names dropped).
const SAL_U = new THREE.Vector3(0, -0.015, -0.055);
const salSmooth = (x) => { const i = Math.min(1, Math.max(0, x)); return i * i * i * (i * (6 * i - 15) + 10); };
const salT = (q, p, be = SAL_U) => ({ q: q.clone(), p: new THREE.Vector3(p[0], p[1], p[2]).sub(be.clone().applyQuaternion(q)) });
const salD = (base, x, y, z, q = null) => ({ q: q ? q.clone() : base.q.clone(), p: base.p.clone().add(new THREE.Vector3(x, y, z)) });
let SAL_KEYS = null;
function salKeys() {
  if (SAL_KEYS) return SAL_KEYS;
  const e2q = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'XYZ'));
  const H = e2q(0, 0, Math.PI / 2).multiply(e2q(0.06, 0, 0));
  const C = e2q(0, 0, Math.PI / 2).multiply(e2q(0.12, 0, 0));
  const basis = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, 1), new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, -1, 0)));
  const X = e2q(-0.6, 0, 0).multiply(basis);
  const hp = SAL_RIFLE.handlePos;
  const G = salT(H, [-0.015, -0.062, -0.236]);
  const j = salT(C, [-0.0135, -0.15, -0.0745]);
  const N = salD(j, -0.035, -0.02, 0.01);
  const Q = salD(j, -0.06, -0.3, 0.13, C.clone().multiply(e2q(-0.5, 0, 0.25)));
  const K = salD(j, 0, -0.035, 0.004);
  const ie = salD(j, -0.004, -0.06, 0);
  const F = salD(j, 0, -0.012, 0);
  const ne = salT(X, [hp[0] - 0.004, hp[1], hp[2]], new THREE.Vector3(0, -0.024, -0.118));
  const re = salD(ne, 0, 0, SAL_RIFLE.boltTravel);
  const full = [[0, G], [0.1, G], [0.36, N], [0.44, j], [0.5, j], [0.8, Q], [0.98, Q], [1.28, K], [1.35, j], [1.45, ie], [1.52, F], [1.62, j], [1.7, N], [2.02, G], [9, G]];
  const empty = [...full.slice(0, 12), [1.7, N], [1.96, ne], [2.02, ne], [2.14, re], [2.19, re], [2.26, ne], [2.36, ne], [2.66, G], [9, G]];
  SAL_KEYS = { full, empty, C, magP: new THREE.Vector3(...SAL_RIFLE.magPos), j };
  return SAL_KEYS;
}
/** Pose (position, quaternion) of the keyframed track at time t (smooth blend between keys). */
function salSample(keys, t) {
  let i = 0;
  while (i < keys.length - 2 && t > keys[i + 1][0]) i++;
  const a = keys[i][1];
  const b = keys[i + 1][1];
  const u = salSmooth((t - keys[i][0]) / Math.max(1e-4, keys[i + 1][0] - keys[i][0]));
  return { p: a.p.clone().lerp(b.p, u), q: a.q.clone().slerp(b.q, u) };
}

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
    // Saltline glove: reference triplanar fabric (salglove.js) on the nylon textures, scale 3 as in the reference
    this.salGlove = applySalTriplanar(new THREE.MeshStandardMaterial({ map: ny.map, normalMap: ny.normalMap, roughnessMap: ny.orm, roughness: 0.85, metalness: 0, vertexColors: true }),
      { scale: 3, tile: 1, wet: [0.3, 0.7, 0.6, 0], macro: [0.08, 0.04, 8, 0], key: 'glove' });
    this.salGlove.color.setHex(2303530); // reference glove_fabric colour (multiplies the albedo)
    this.handGeo = {
      R: handGeometry('R', [1.4, 1.3, 0.5], [0.5, 0.6, 0.6], [0.4, 0.7, 0.35]),
      L: handGeometry('L', [1.48, 0.44, 0.26], [0.9, 0.1, 0.35]),
      Lw: handGeometry('L', [1.4, 1.3, 0.5], [0.5, 0.6, 0.6]),
    };
    this.foreGeo = forearmGeometry();
    // Saltline hands: right grip rotation b = i0(-.24,0,0) * i0(0,0,-PI/2); left H = i0(0,0,PI/2) * i0(.06,0,0)
    const e2q = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'XYZ'));
    this.salQ = e2q(-0.24, 0, 0).multiply(e2q(0, 0, -Math.PI / 2));
    this.salLH = e2q(0, 0, Math.PI / 2).multiply(e2q(0.06, 0, 0));
    const yb = (q, v, mirror = false) => {
      const w = new THREE.Vector3(...v).normalize().applyQuaternion(q.clone().invert());
      if (mirror) w.x *= -1;
      return [w.x, w.y, w.z];
    };
    const sh = salHandGeometry();
    this.salRight = sh.right;
    this.salLeft = sh.left;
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
    this.flashDur = 0.05;
    this.salHeat = 0;
    this.salBurst = 0;
    this.salRecPhase = 0;
    this.slideT = 0;
    this.scoped = false;
    this.kz = new Spring(230, 22);
    this.kr = new Spring(190, 19);
    this.kroll = new Spring(160, 16);
    this.kyaw = new Spring(160, 16);
    // Saltline viewmodel springs (reference kZ, kP, kY, kR, bump)
    this.salK = { kZ: { x: 0, v: 0 }, kP: { x: 0, v: 0 }, kY: { x: 0, v: 0 }, kR: { x: 0, v: 0 }, bump: { x: 0, v: 0 } };
    this.swayX = 0;
    this.swayY = 0;
    this._applySprings();
    this.setLoadout(['ar', 'pistol'], true);
  }

  /** Brass for the Saltline rounds in the magazine (reference: brass, triplanar, vertex colours). */
  salBrass() {
    if (!this._brass) {
      this._brass = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.78, 0.6, 0.34), roughness: 0.32, metalness: 1, vertexColors: true });
      this._brass.name = 'sal_brass';
    }
    return this._brass;
  }

  /** Saltline PAC-9 materials (colour, roughness, metalness as in the reference), cached per name. */
  salMat(name) {
    this.salMats = this.salMats || {};
    if (!this.salMats[name]) {
      const P = {
        anodised: { color: [0.0085, 0.009, 0.0105], roughness: 0.4, metalness: 0.45 },
        phosphate: { color: [0.016, 0.016, 0.0165], roughness: 0.5, metalness: 0.7 },
        matte: { color: [1, 1, 1], roughness: 0.92, metalness: 0 },
        polymer: { color: [0.0125, 0.0128, 0.0135], roughness: 0.62, metalness: 0 },
        polymer_tan: { color: [0.105, 0.08, 0.05], roughness: 0.62, metalness: 0 },
      }[name];
      this.salMats[name] = new THREE.MeshStandardMaterial({ color: new THREE.Color(...P.color), roughness: P.roughness, metalness: P.metalness, vertexColors: true });
      this.salMats[name].name = 'sal_' + name;
      // reference surface detail (scuffs, smudges, micro-bump) for the metal and polymer parts
      const kind = { anodised: 0, phosphate: 1, polymer: 2, polymer_tan: 2 }[name];
      if (kind !== undefined) applySalDetail(this.salMats[name], kind, 0);
    }
    return this.salMats[name];
  }

  /** Viewmodel springs: the Saltline set for the Saltline rifle, DUSTLINE's set for everything else. */
  _applySprings() {
    const sal = !!(this.w && this.w.G && this.w.G.salHands);
    const K = sal ? SAL_SPRINGS : { z: [230, 22], r: [190, 19], roll: [160, 16], yaw: [160, 16] };
    this.kz = new Spring(...K.z);
    this.kr = new Spring(...K.r);
    this.kroll = new Spring(...K.roll);
    this.kyaw = new Spring(...K.yaw);
    this.kick = DUST_KICK;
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
    if (G.metalParts) G.metalParts.forEach((g, i) => group.add(mk({ build: () => g }, this.salMat(G.metalMats[i]))));
    else group.add(mk(G.metal, mats.gunMetal));
    if (G.polyParts) G.polyParts.forEach((g, i) => group.add(mk({ build: () => g }, this.salMat(G.polyMats[i]))));
    else if (!G.poly.empty) group.add(mk(G.poly, mats.gunPoly));
    if (G.wood) group.add(mk(G.wood, mats.gunWood));
    const mag = mk(G.mag, G.magMat ? this.salMat(G.magMat) : mats.gunPoly);
    mag.position.fromArray(G.magPos);
    mag.geometry.computeBoundingBox();
    const magBottom = mag.geometry.boundingBox.min.y;
    group.add(mag);
    let bolt = null;
    let slide = null;
    let fore = null;
    if (G.bolt) {
      bolt = mk(G.bolt, G.boltMat ? this.salMat(G.boltMat) : mats.gunMetal);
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
    let salFl = null;
    let salRound = null;
    if (G.salHands) {
      // reference muzzle flash shader (salviewextras.js), driven by uInt / uHeat / uJet / uSeed
      salFl = salFlash();
      flash.add(salFl);
      group.add(salMarkings());
      if (G.round) {
        salRound = mk(G.round, this.salBrass());
        mag.add(salRound);
      }
    }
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
    if (!G.salHands) flash.add(f0, f1, f2, gl);
    flash.visible = false;
    group.add(flash);

    // hands
    const rot = G.gripRot;
    const a = V(0, Math.cos(rot), Math.sin(rot));
    const f = V(0, Math.sin(rot), -Math.cos(rot));
    const gripC = V(G.grip[0], G.grip[1], G.grip[2]);
    const makeHand = (geo, fr, foreDir, sleeveInGeo = false, mat = this.glove) => {
      const h = new THREE.Group();
      h.position.copy(fr.p);
      h.quaternion.copy(fr.q);
      const hm = new THREE.Mesh(geo, mat);
      hm.frustumCulled = false;
      h.add(hm);
      if (!sleeveInGeo) {
        const fm = new THREE.Mesh(this.foreGeo, mats.cloth);
        const local = foreDir.clone().applyQuaternion(fr.q.clone().invert()).normalize();
        fm.quaternion.setFromUnitVectors(UP, local.negate());
        fm.position.set(0, -0.052, 0);
        fm.frustumCulled = false;
        h.add(fm);
      }
      h.userData.rest = { p: fr.p.clone(), q: fr.q.clone() };
      return h;
    };
    // right hand
    let right;
    if (G.salHands) {
      // Saltline glove, sleeve included in the fabric, posed with the reference grip transform
      const sr = this.salRight;
      const rq = this.salQ.clone();
      const rp = gripC.clone().sub(V(0.006, -0.031, -0.085).applyQuaternion(rq));
      right = new THREE.Group();
      right.position.copy(rp);
      right.quaternion.copy(rq);
      const rfab = new THREE.Mesh(sr.fabric, this.salGlove);
      rfab.frustumCulled = false;
      right.add(rfab);
      if (sr.index) {
        const ri = new THREE.Mesh(sr.index[0], this.salGlove);
        ri.frustumCulled = false;
        right.add(ri);
      }
      right.userData.rest = { p: rp.clone(), q: rq.clone() };
      group.add(right);
    } else {
      right = makeHand(this.handGeo.R, frame(gripC.clone().add(V(0.031, 0, 0)).addScaledVector(f, -0.019).addScaledVector(a, 0.004), V(-1, 0, 0), f), V(0.22, -0.5, 0.84));
      group.add(right);
    }
    const leftParent = fore || group;
    const sup = V(G.support[0], G.support[1], G.support[2]);
    let lf;
    let lgeo;
    let salLeft = false;
    if (G.salHands) {
      // Saltline left hand at rest: q = H, p = (-.015,-.062,-.236) - U*H, U = (0,-.015,-.055)
      salLeft = true;
      lf = { q: this.salLH.clone(), p: V(-0.015, -0.062, -0.236).sub(V(0, -0.015, -0.055).applyQuaternion(this.salLH)) };
      lgeo = this.salLeft.fabric;
    } else if (G.wrap) {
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
      : G.supportFore ? V(G.supportFore[0], G.supportFore[1], G.supportFore[2]) : V(-0.78, -0.58, 0.3), salLeft, salLeft ? this.salGlove : this.glove);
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
    return (this.models[id] = { G, group, mag, magBottom, bolt, slide, fore, flash, left, shell, right, salFl, round: salRound });
  }

  setLoadout(ids, silent) {
    for (const s of this.slots) s.group.visible = false;
    this.slots = ids.map((id) => {
      const m = this._build(id);
      const def = WEAPONS[id];
      return { id, def, G: m.G, group: m.group, mag: def.mag, reserve: def.reserve, model: m };
    });
    this.cur = 0;
    this._applySprings();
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
    this._applySprings();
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

  /** Rain wetness (reference weapon.setWetness): 1 outdoors, 0.3 inside a hall, eased per frame. */
  updateWetness(dt) {
    const cam = this.game.camera, halls = (this.game.level && this.game.level.interiors) || [];
    let inside = false;
    if (cam) for (const b of halls) {
      const q = cam.position;
      if (q.x > b.min.x && q.x < b.max.x && q.z > b.min.z && q.z < b.max.z && q.y < b.max.y) { inside = true; break; }
    }
    const target = inside ? 0.3 : 1;
    SAL_WET.value += (target - SAL_WET.value) * Math.min(1, dt * (inside ? 0.25 : 0.6));
  }

  _fire(p) {
    const g = this.game;
    const w = this.w;
    const def = w.def;
    const cam = g.camera;
    w.mag--;
    this.salBoltT = 0; // Saltline bolt stroke restarts on every shot
    if (w.mag <= 0 && G_salHands(w)) this.salLocked = true;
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
    // Saltline: reference lightPool.flash(muzzle, 16756832 (0xffb060), 45, 9, 0.05); other weapons keep their own light
    if (w.G.salHands) g.effects.light(_v3.x, _v3.y, _v3.z, 0xffb060, 45, 9, 0.05);
    else g.effects.light(_v3.x, _v3.y, _v3.z, 0xffb866, 16 * w.G.flash, 9, 0.07);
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
    if (w.G.salHands) {
      this._salRecoil(p, w, gap);
    } else {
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
      const kk = this.kick || DUST_KICK;
      this.kz.v += 0.95 * s * kk.z;
      this.kr.v += 2.3 * s * kk.r;
      this.kroll.v += (drift * 0.5 + (Math.random() - 0.5)) * 1.3 * s * kk.roll;
      this.kyaw.v += (drift * 0.4 + (Math.random() - 0.5) * 0.6) * 0.9 * s * kk.yaw;
    }
    this.slideT = 0.09;
    if (def.pump) this.cycle = { kind: 'pump', t: 0, dur: 0.62, ev: 0 };
    else if (def.bolt) this.cycle = { kind: 'bolt', t: 0, dur: 1.05, ev: 0 };
    else this._eject();
  }

  /** Saltline recoil: the reference Be impulses (camera pitch/yaw/shake, viewmodel z/pitch/yaw/roll). */
  _salRecoil(p, w, gap) {
    const e = easeInOut(this.adsK);
    const bt = lerp(1, 0.55, e) * (p.crouching ? 0.85 : 1);
    if (gap > 0.24) {
      this.salBurst = 0;
      this.salRecPhase = Math.random() * 6.28;
    }
    this.salBurst++;
    const os = this.salBurst;
    const pn = os <= 9 ? 1 : 0.38;
    const ti = (os < 4
      ? (Math.random() - 0.5) * 0.0022
      : Math.sin(os * 0.57 + this.salRecPhase) * 0.0042 + (Math.random() - 0.5) * 0.002) * bt;
    p.recoil.tp += 0.0068 * pn * bt * (0.85 + Math.random() * 0.3);
    p.recoil.ty += ti;
    p.shake = Math.min(1, p.shake + 0.12 * bt);
    this.salK.kZ.v += 1.5 * lerp(1, 0.6, e);
    this.salK.kP.v += 1.5 * bt;
    this.salK.kY.v += (Math.random() - 0.5) * bt;
    this.salK.kR.v += (Math.random() - 0.5) * 1.8 * bt;
    this.salHeat = Math.min(1.3, this.salHeat + 0.05);
    // reference flash: duration, seed, jet, roll, scale; the flash lives in the viewmodel frame
    this.flashT = this.flashDur = 0.036 + Math.random() * 0.02;
    const u = w.model.salFl.material.uniforms;
    u.uSeed.value = Math.random() * 100;
    u.uJet.value = 0.6 + Math.random() * 0.6;
    w.model.flash.rotation.z = (Math.random() - 0.5) * 0.4;
    const rs = (0.8 + Math.random() * 0.5) * lerp(1, 0.62, e);
    w.model.flash.scale.set(rs, rs, rs * (0.8 + Math.random() * 0.5));
    if (w.mag <= 0 && w.model.round) w.model.round.visible = false;
  }

  /** Saltline flash: intensity follows the reference curve, visible while lit or hot. */
  _salFlash(dt, w) {
    const u = w.model.salFl.material.uniforms;
    u.uInt.value = this.flashT > 0 ? 9.5 * Math.sqrt(Math.max(0, this.flashT / this.flashDur)) : 0;
    this.salHeat = Math.max(0, this.salHeat - dt * 0.2);
    u.uHeat.value = saturate((this.salHeat - 0.45) / 0.8) * 2.2;
    w.model.flash.visible = u.uInt.value > 0 || u.uHeat.value > 0.02;
  }

  /** Saltline look sway and jump springs (reference swY/swP, jY/jP, wasGround/lastVy). */
  _salSway(input, p, e, dt) {
    if (!this.salSw) {
      this.salSw = { y: { x: 0, v: 0 }, p: { x: 0, v: 0 }, jy: { x: 0, v: 0 }, jp: { x: 0, v: 0 }, wasGround: true, lastVy: 0 };
    }
    const s = this.salSw;
    const pe = lerp(1, 0.4, e);
    const dx = clamp(input.mouseDX * 0.0009, -0.2, 0.2);
    const dy = clamp(input.mouseDY * 0.0009, -0.2, 0.2);
    s.y.v += dx * 3.2 * pe;
    s.p.v += dy * 2.6 * pe;
    salStep(s.y, 0, 110, 15, dt);
    salStep(s.p, 0, 110, 15, dt);
    s.y.x = clamp(s.y.x, -0.09, 0.09);
    s.p.x = clamp(s.p.x, -0.07, 0.07);
    const g = p.grounded;
    const vy = p.vel.y;
    if (s.wasGround && !g && vy > 1) {
      s.jy.v -= 0.22;
      s.jp.v += 0.7;
    }
    if (!s.wasGround && g) {
      const je = clamp(-s.lastVy * 0.06, 0, 0.6);
      s.jy.v -= je;
      s.jp.v -= je * 3.2;
      this.salK.kR.v += (Math.random() - 0.5) * je * 2;
    }
    s.wasGround = g;
    if (!g) s.lastVy = vy;
    salStep(s.jy, g ? 0 : clamp(-vy * 0.0045, -0.02, 0.024), 140, 13, dt);
    salStep(s.jp, g ? 0 : clamp(vy * 0.012, -0.06, 0.06), 140, 13, dt);
    return s;
  }

  _startReload() {
    const w = this.w;
    const def = w.def;
    if (this.reloading || this.cycle || w.mag >= def.mag || w.reserve <= 0) return;
    const empty = w.mag === 0;
    if (def.shellReload) this.reloading = { shell: true, t: 0, dur: 0.26, phase: 0, empty, inserted: true };
    else this.reloading = { t: 0, dur: w.G.salHands ? (empty ? 2.72 : 2.1) : (empty ? def.reloadEmpty : def.reload), empty, stage: 0, filled: false, sf: {} };
  }

  _reload(dt) {
    const w = this.w;
    const def = w.def;
    const R = this.reloading;
    const audio = this.game.audio;
    R.t += dt;
    if (w.G.salHands && !R.shell) {
      // reference reload bump events (fire once, at reference times)
      const K = this.salK, f = R.sf;
      const at = (name, time, fn) => { if (R.t >= time && !f[name]) { f[name] = 1; fn(); } };
      at('magout', 0.47, () => { K.bump.v -= 0.25; });
      at('magin', 1.345, () => { K.bump.v += 0.55; });
      at('tap', 1.5, () => { K.bump.v += 0.4; });
      if (R.empty) at('bolt', 2.19, () => { K.bump.v += 0.3; K.kZ.v -= 0.5; });
    }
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
        if (w.model.round) w.model.round.visible = true;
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
    if (w.G.salHands) this._salFlash(dt, w);
    else if (this.flashT <= 0) w.model.flash.visible = false;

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
    let rx = lerp(G.hipRx || 0, G.adsPitch || 0, e);
    let ry = lerp(hip[3], 0, e);
    let rz = lerp(G.hipRz || 0, 0, e);
    const hipK = 1 - e;
    // sprint: weapon swings across the body
    const sK = easeInOut(this.sprintK) * hipK;
    if (G.salHands) {
      // reference sprint pose (its tu track at full sprint): p (-.035,.004,.03), r (-.04,.62,.26)
      px -= 0.035 * sK;
      py += 0.004 * sK;
      pz += 0.03 * sK;
      rx -= 0.04 * sK;
      ry += 0.62 * sK;
      rz += 0.26 * sK;
    } else {
      px -= 0.045 * sK;
      py -= 0.03 * sK;
      pz += 0.03 * sK;
      ry += 0.72 * sK;
      rx -= 0.3 * sK;
      rz += 0.18 * sK;
    }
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
    if (G.salHands) {
      // reference composition: x -= swY*.06; y += swP*.05 + jY; rot x += swP + jP; rot y += swY; roll += .7*swY
      const sw = this._salSway(input, p, e, dt);
      px -= sw.y.x * 0.06;
      py += sw.p.x * 0.05 + sw.jy.x;
      rx += sw.p.x + sw.jp.x;
      ry += sw.y.x;
      rz += sw.y.x * 0.7;
    } else {
      this.swayX = damp(this.swayX, clamp(input.mouseDX * 0.0009, -0.045, 0.045), 12, dt);
      this.swayY = damp(this.swayY, clamp(input.mouseDY * 0.0009, -0.045, 0.045), 12, dt);
      ry += this.swayX * 1.3;
      rx += this.swayY * 1.3;
      px -= this.swayX * 0.12;
      py += this.swayY * 0.12;
      rz += this.swayX * 0.8;
    }
    // movement feel
    const strafe = (input.down('KeyD') || input.down('ArrowRight') ? 1 : 0) - (input.down('KeyA') || input.down('ArrowLeft') ? 1 : 0);
    rz -= strafe * 0.028 * saturate(p.speed / 4.6) * hipK;
    if (!G.salHands) {
      if (!p.grounded) py += clamp(-p.vel.y * 0.0035, -0.028, 0.03);
      py -= p.landDip * 0.14;
    }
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
    if (G.salHands) {
      // reference springs and composition: pos z += kZ*.55, pos y += bump*.6, rot x += kP + bump*1.5, rot y += kY, roll += kR
      const K = this.salK;
      salStep(K.kZ, 0, 520, 30, dt);
      salStep(K.kP, 0, 380, 26, dt);
      salStep(K.kY, 0, 300, 22, dt);
      salStep(K.kR, 0, 300, 20, dt);
      salStep(K.bump, 0, 600, 30, dt);
      pz += K.kZ.x * 0.55;
      py += K.bump.x * 0.6;
      rx += K.kP.x + K.bump.x * 1.5;
      ry += K.kY.x;
      rz += K.kR.x;
    } else {
      pz += this.kz.step(dt);
      rx += this.kr.step(dt);
      rz += this.kroll.step(dt);
      ry += this.kyaw.step(dt);
    }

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
    if (G.salHands && R && !R.shell) {
      // Saltline reload: keyframed left hand; the magazine rides the hand between 0.47 s and 1.345 s
      const K = salKeys();
      const track = salSample(R.empty ? K.empty : K.full, R.t);
      left.position.copy(track.p);
      left.quaternion.copy(track.q);
      if (R.t >= 0.47 && R.t < 1.345) {
        const Z = track.q.clone().multiply(K.C.clone().invert());
        M.mag.quaternion.copy(Z);
        M.mag.position.copy(K.magP).sub(K.j.p).applyQuaternion(Z).add(track.p);
      } else {
        M.mag.quaternion.identity();
        M.mag.position.fromArray(G.magPos);
      }
    } else if (G.salHands) {
      left.position.copy(rest.p);
      left.quaternion.copy(rest.q);
      M.mag.quaternion.identity();
      M.mag.position.fromArray(G.magPos);
    } else if (handK > 0) {
      left.position.set(rest.p.x + hx * handK, rest.p.y + hy * handK - drop * (R && !R.shell ? 1 : 0), rest.p.z + hz * handK + magK * 0.03 * (R && !R.shell ? 1 : 0));
    } else left.position.copy(rest.p);
    // bolt/charging handle: cycle (bolt/pump weapons), rack on empty reload, blowback jitter on autos
    const blowK = def.bolt || def.pump ? 0 : Math.min(1, this.slideT / 0.09) * 0.55;
    const rackB = def.bolt || def.pump ? 0 : rackK;
    if (G.salHands && M.bolt) {
      // Saltline bolt: sine stroke of 0.072 s after each shot, held back while locked, and
      // pushed forward by the empty reload's bolt release (2.02 s to 2.19 s)
      this.salBoltT = (this.salBoltT === undefined ? 9 : this.salBoltT) + dt;
      const ya = 0.072;
      let ba = this.salBoltT < ya ? Math.sin((Math.PI * this.salBoltT) / ya) : 0;
      if (this.salLocked && this.salBoltT > ya * 0.5) ba = Math.max(ba, 0.86);
      let nn = 0;
      if (R && R.empty && !R.shell) {
        const Pt = R.t;
        if (Pt >= 2.02) nn = Pt < 2.14 ? salSmooth((Pt - 2.02) / 0.12) : Pt < 2.19 ? 1 : Math.max(0, 1 - (Pt - 2.19) / 0.035);
        if (Pt >= 2.19 && !R.salBoltReleased) { R.salBoltReleased = true; this.salLocked = false; }
      } else if (R && !R.shell && !R.empty && R.t >= 1.345) this.salLocked = false;
      M.bolt.position.set(0, 0, SAL_RIFLE.boltTravel * Math.max(ba * 0.95, nn));
    } else if (M.bolt) M.bolt.position.z = G.boltPos[2] + Math.max(boltK, rackB, blowK) * 0.075;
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
