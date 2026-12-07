// Headless numeric check of the feet.
//   node tools/dev/gait.mjs [speed] [vx] [vz] [aim]     steady gait: foot separation, pelvis bob, ankle lift
//   node tools/dev/gait.mjs turn [degrees] [seconds]    turn on the spot: planted feet must stay put, then step
import * as THREE from 'three';
import { SoldierModel } from '../../src/game/soldier.js';
const std = () => new THREE.MeshStandardMaterial();
const lam = () => new THREE.MeshLambertMaterial();
const game = { tex: { surfaces: { camo: { map: null } } }, matsFull: { cloth: std(), gear: std(), gunPoly: std() }, matsLite: { cloth: lam(), gear: lam(), gunPoly: lam() }, lite: false };
const P = (o) => o.getWorldPosition(new THREE.Vector3());
const f2 = (v) => v.toFixed(2);

if (process.argv[2] === 'turn') {
  const deg = +(process.argv[3] ?? 90), secs = +(process.argv[4] ?? 0.4);
  const m = new SoldierModel(game, 'blue');
  m.setWeapon('ar');
  for (let i = 0; i < 60; i++) m.animate(1 / 60, { x: 0, y: 0, z: 0, speed: 0, vx: 0, vz: 0, aim: 0, pitch: 0, yaw: 0 });
  m.root.updateMatrixWorld(true);
  const before = [P(m.footL), P(m.footR)];
  const rest0 = [before[0].clone(), before[1].clone()]; // neutral stance measured before the turn
  let slid = 0, frames = 0;
  const N = Math.round(secs * 60);
  for (let i = 1; i <= N + 120; i++) {
    const yaw = (Math.min(i, N) / N) * (deg * Math.PI) / 180;
    m.animate(1 / 60, { x: 0, y: 0, z: 0, speed: 0, vx: 0, vz: 0, aim: 0, pitch: 0, yaw });
    m.root.updateMatrixWorld(true);
    // while a foot is planted (not in the air) it must not move on the ground
    for (let k = 0; k < 2; k++) {
      const F = m.feet[k];
      if (F.swing || F.manual) continue;
      const now = P(k ? m.footR : m.footL);
      const ref = i === 1 ? now : (k ? m._lastR : m._lastL);
      if (i > 1) slid = Math.max(slid, Math.hypot(now.x - ref.x, now.z - ref.z));
      if (i === 1) (k ? (m._lastR = now) : (m._lastL = now));
    }
    m._lastL = P(m.footL); m._lastR = P(m.footR);
    frames++;
  }
  const L = m.feet[0], R = m.feet[1];
  const errL = Math.hypot(L.x - rest0[0].x, L.z - rest0[0].z), errR = Math.hypot(R.x - rest0[1].x, R.z - rest0[1].z);
  console.log(`turned ${deg} deg in ${secs} s then 2 s to settle`);
  console.log(`steps taken: ${m.steps} · most a planted foot moved between frames: ${(slid * 1000).toFixed(2)} mm`);
  console.log(`feet back at rest: L ${(errL * 100).toFixed(1)} cm, R ${(errR * 100).toFixed(1)} cm from the neutral stance · toe yaw L ${f2(L.yaw)} R ${f2(R.yaw)}`);
  process.exit(slid < 0.002 && errL < 0.02 && errR < 0.02 && m.steps >= 2 ? 0 : 1);
}

const sp = +(process.argv[2] ?? 4.4), vx = +(process.argv[3] ?? 0), vz = +(process.argv[4] ?? -4.4), aim = +(process.argv[5] ?? 0);
const m = new SoldierModel(game, 'blue');
m.setWeapon('ar');
const st = { x: 0, y: 0, z: 0, speed: sp, vx, vz, aim, pitch: 0, yaw: 0 };
const tick = () => { st.x += vx / 60; st.z += vz / 60; m.animate(1 / 60, st); }; // the body really travels
for (let i = 0; i < 120; i++) tick();
console.log('speed', sp, 'vx', vx, 'vz', vz, 'dir', m.dirX.toFixed(2), m.dirZ.toFixed(2), 'cadence', m.cadence.toFixed(2));
let maxSep = 0, minY = 9, maxY = 0, maxFootY = 0, bad = 0;
const n = Math.max(1, Math.round(60 / m.cadence / 16));
for (let k = 0; k < 16; k++) {
  for (let i = 0; i < n; i++) tick();
  m.root.updateMatrixWorld(true);
  const a = P(m.footL), b = P(m.footR), h = P(m.hips);
  if (![a.x, a.y, a.z, b.x, b.y, b.z, h.y].every(Number.isFinite)) bad++;
  maxSep = Math.max(maxSep, Math.hypot(a.x - b.x, a.z - b.z)); minY = Math.min(minY, h.y); maxY = Math.max(maxY, h.y); maxFootY = Math.max(maxFootY, a.y, b.y);
  if (k % 2 === 0) console.log(`ph ${(m.phase).toFixed(3)}  L (${f2(a.x)}, ${f2(a.y)}, ${f2(a.z)})  R (${f2(b.x)}, ${f2(b.y)}, ${f2(b.z)})  hips y ${h.y.toFixed(3)}  head y ${P(m.head).y.toFixed(3)}`);
}
console.log(`max foot separation ${maxSep.toFixed(2)} m · pelvis ${minY.toFixed(3)}..${maxY.toFixed(3)} · highest ankle ${maxFootY.toFixed(2)} m${bad ? ` · ${bad} NON-FINITE` : ''}`);
process.exit(bad ? 1 : 0);
