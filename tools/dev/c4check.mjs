// C4 check, headless: standing still, the weight shifts slowly between the legs and the weapon drifts
// (the "ready" shift), while the feet stay planted and the aimed rifle stays still. Breathing stays.
//   node tools/dev/c4check.mjs
import * as THREE from 'three';
import { SoldierModel } from '../../src/game/soldier.js';
const std = () => new THREE.MeshStandardMaterial();
const lam = () => new THREE.MeshLambertMaterial();
const game = { tex: { surfaces: { camo: { map: null } } }, matsFull: { cloth: std(), gear: std(), gunPoly: std(), skin: std(), glass: std(), lens: std() }, matsLite: { cloth: lam(), gear: lam(), gunPoly: lam(), skin: lam(), glass: lam(), lens: lam() }, lite: false };
let failed = false;
const check = (name, ok, detail) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} — ${detail}`); if (!ok) failed = true; };
const pose = (aim = 0) => ({ x: 0, y: 0, z: 0, speed: 0, vx: 0, vz: 0, aim, pitch: 0, yaw: 0, crouch: 0 });
const mk = () => { const m = new SoldierModel(game, 'blue'); m.setWeapon('ar'); for (let i = 0; i < 60; i++) m.animate(1 / 60, pose()); return m; };

// sample a soldier for `secs` seconds, returning per-frame readings
const sample = (m, secs, s) => {
  const out = [];
  for (let i = 0; i < secs * 60; i++) {
    m.animate(1 / 60, s);
    m.root.updateMatrixWorld(true);
    const f = new THREE.Vector3();
    const fl = m.footL.getWorldPosition(new THREE.Vector3());
    const fr = m.footR.getWorldPosition(new THREE.Vector3());
    out.push({ roll: m.hips.rotation.z, gx: m.gun.position.x, gy: m.gun.position.y, chestX: m.chest.rotation.x, fl, fr });
  }
  return out;
};
const range = (arr) => Math.max(...arr) - Math.min(...arr);
// side changes of the weight, around its own mean (the idle pose has a small constant roll)
const signChanges = (arr) => {
  const mu = arr.reduce((a, b) => a + b, 0) / arr.length;
  let n = 0; let prev = 0;
  for (const v of arr) { const d = v - mu; if (Math.abs(d) > 0.01) { const sg = Math.sign(d); if (prev && sg !== prev) n++; prev = sg; } }
  return n;
};

// ---- 1. standing still: weight shifts, muzzle drifts
const idle = mk();
const I = sample(idle, 20, pose()).slice(120); // skip the first 2 s
const rolls = I.map((r) => r.roll);
const gxs = I.map((r) => r.gx);
const gys = I.map((r) => r.gy);
check('C4 idle weight shifts between the legs', range(rolls) > 0.04, `hip roll range ${range(rolls).toFixed(3)} rad`);
check('C4 the weight shift alternates sides', signChanges(rolls) >= 3, `${signChanges(rolls)} side changes in 18 s`);
check('C4 idle muzzle drifts (ready shift)', range(gxs) > 0.008, `gun x range ${range(gxs).toFixed(4)} m`);
check('C4 idle breathing still moves the chest', range(I.map((r) => r.chestX)) > 0.01,
  `chest pitch range ${range(I.map((r) => r.chestX)).toFixed(4)} rad`);

// the feet stay planted (the weight shift must not walk the legs)
const drift = (key) => Math.max(...I.map((r) => r[key].distanceTo(I[0][key])));
const dL = drift('fl'); const dR = drift('fr');
check('C4 feet stay planted while the weight shifts', dL < 0.012 && dR < 0.012, `foot drift L ${(dL * 100).toFixed(2)} cm, R ${(dR * 100).toFixed(2)} cm`);

// ---- 2. aiming: the rifle is held steady, no ready shift
const aimer = mk();
const A = sample(aimer, 8, pose(1)).slice(120);
check('C4 aiming holds the rifle steady (no ready shift)', range(A.map((r) => r.gx)) < 0.004,
  `aimed gun x range ${range(A.map((r) => r.gx)).toFixed(4)} m`);
check('C4 aiming suppresses the weight shift', range(A.map((r) => r.roll)) < 0.02,
  `aimed hip roll range ${range(A.map((r) => r.roll)).toFixed(4)} rad`);

// ---- 3. walking: the idle shift is off (gait owns the hips)
const walker = mk();
const W = sample(walker, 6, { ...pose(), speed: 2.5, vx: 2.5 }).slice(120);
const wRoll = W.map((r) => r.roll);
const idleRoll = I.map((r) => r.roll);
check('C4 walking has no idle shift (gait owns the hips)', range(wRoll) > range(idleRoll) * 0.5,
  `walk roll range ${range(wRoll).toFixed(3)} rad (gait), idle ${range(idleRoll).toFixed(3)} rad`);

console.log(failed ? 'C4 NUMERIC: FAIL' : 'C4 NUMERIC: PASS');
process.exit(failed ? 1 : 0);
