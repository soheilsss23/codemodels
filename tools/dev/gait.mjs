// Headless numeric dump of the gait: ankle positions and pelvis height over a cycle.
//   node tools/dev/gait.mjs [speed] [vx] [vz] [aim]
import * as THREE from 'three';
import { SoldierModel } from '../../src/game/soldier.js';
const std = () => new THREE.MeshStandardMaterial();
const lam = () => new THREE.MeshLambertMaterial();
const game = { tex: { surfaces: { camo: { map: null } } }, matsFull: { cloth: std(), gear: std(), gunPoly: std() }, matsLite: { cloth: lam(), gear: lam(), gunPoly: lam() }, lite: false };
const sp = +(process.argv[2] ?? 4.4), vx = +(process.argv[3] ?? 0), vz = +(process.argv[4] ?? -4.4), aim = +(process.argv[5] ?? 0);
const m = new SoldierModel(game, 'blue');
m.setWeapon('ar');
const st = { x: 0, y: 0, z: 0, speed: sp, vx, vz, aim, pitch: 0, yaw: 0 };
for (let i = 0; i < 120; i++) m.animate(1 / 60, st);
const P = (o) => o.getWorldPosition(new THREE.Vector3());
console.log('speed', sp, 'vx', vx, 'vz', vz, 'dir', m.dirX.toFixed(2), m.dirZ.toFixed(2));
let maxSep = 0, minY = 9, maxY = 0, maxFootY = 0;
for (let k = 0; k < 16; k++) {
  m.phase = k / 16; m.animate(0.00001, st); m.root.updateMatrixWorld(true);
  const a = P(m.footL), b = P(m.footR), h = P(m.hips);
  maxSep = Math.max(maxSep, Math.hypot(a.x - b.x, a.z - b.z)); minY = Math.min(minY, h.y); maxY = Math.max(maxY, h.y); maxFootY = Math.max(maxFootY, a.y, b.y);
  if (k % 2 === 0) console.log(`ph ${(k / 16).toFixed(3)}  L (${a.x.toFixed(2)}, ${a.y.toFixed(2)}, ${a.z.toFixed(2)})  R (${b.x.toFixed(2)}, ${b.y.toFixed(2)}, ${b.z.toFixed(2)})  hips y ${h.y.toFixed(3)}  head y ${P(m.head).y.toFixed(3)}`);
}
console.log(`max foot separation ${maxSep.toFixed(2)} m · pelvis ${minY.toFixed(3)}..${maxY.toFixed(3)} · highest ankle ${maxFootY.toFixed(2)} m`);
