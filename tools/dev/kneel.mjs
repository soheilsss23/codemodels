// Headless numeric check of the kneeling pose: right knee down, left foot forward and flat,
// nothing sliding, and a clean stand back up.
//   node tools/dev/kneel.mjs [weapon]
import * as THREE from 'three';
import { SoldierModel } from '../../src/game/soldier.js';
const std = () => new THREE.MeshStandardMaterial();
const lam = () => new THREE.MeshLambertMaterial();
const game = { tex: { surfaces: { camo: { map: null } } }, matsFull: { cloth: std(), gear: std(), gunPoly: std() }, matsLite: { cloth: lam(), gear: lam(), gunPoly: lam() }, lite: false };
const weapon = process.argv[2] ?? 'ar';
const m = new SoldierModel(game, 'blue');
m.setWeapon(weapon);
const st = { x: 0, y: 0, z: 0, speed: 0, vx: 0, vz: 0, aim: 1, pitch: 0, yaw: 0, crouch: 0 };
const P = (o) => o.getWorldPosition(new THREE.Vector3());
const f = (v) => `(${v.x.toFixed(3)}, ${v.y.toFixed(3)}, ${v.z.toFixed(3)})`;
const run = (n, crouch) => {
  st.crouch = crouch;
  for (let i = 0; i < n; i++) m.animate(1 / 60, st);
  m.root.updateMatrixWorld(true);
};
const pose = () => ({ head: P(m.head), kneeL: P(m.shinL), kneeR: P(m.shinR), ankL: P(m.footL), ankR: P(m.footR), hips: P(m.hips) });
const feet = () => m.feet.map((F) => [F.x, F.z]);
st.aim = 0;
run(90, 0);
const rest = feet();
st.aim = 1;
const up = pose();
console.log(`standing  head y ${up.head.y.toFixed(3)} · left knee ${f(up.kneeL)} · right knee ${f(up.kneeR)}`);
run(120, 1);
const a = feet();
run(30, 1);
const b = feet();
const dn = pose();
const slide = Math.max(...a.map((p, i) => Math.hypot(p[0] - b[i][0], p[1] - b[i][1])));
console.log(`kneeling  head y ${dn.head.y.toFixed(3)} · left knee ${f(dn.kneeL)} · right knee ${f(dn.kneeR)}`);
console.log(`          left ankle ${f(dn.ankL)} · right ankle ${f(dn.ankR)} · feet moved in the last 0.5 s: ${(slide * 1000).toFixed(1)} mm`);
st.aim = 0;
run(150, 0);
const back = pose();
const off = Math.max(...feet().map((p, i) => Math.hypot(p[0] - rest[i][0], p[1] - rest[i][1])));
console.log(`stood up  head y ${back.head.y.toFixed(3)} · feet ${(off * 100).toFixed(1)} cm from the neutral stance · steps taken ${m.steps}`);
const drop = up.head.y - dn.head.y;
const ok = dn.kneeR.y > 0.03 && dn.kneeR.y < 0.14 && dn.kneeL.y > 0.4 && dn.kneeL.y > dn.hips.y - 0.12 && drop > 0.38 && drop < 0.54 && dn.ankL.z < -0.38 && dn.ankR.y > 0.12 && dn.ankR.z > 0.25 && slide < 0.001 && Math.abs(back.head.y - up.head.y) < 0.01 && off < 0.07;
console.log(ok ? 'ALL OK' : 'FAILED');
process.exit(ok ? 0 : 1);
