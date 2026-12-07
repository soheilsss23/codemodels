// Headless numeric check of the arms: do both hands actually reach the weapon?
//   node tools/dev/ik.mjs [aim 0|1] [weapon] [speed] [kneel 0|1]
//   node tools/dev/ik.mjs all      (every weapon, standing, running and kneeling, aimed and at low ready)
// Prints, for each hand, how far the centre of its grip is from the point on the weapon it holds:
// the firing hand from the pistol grip, the support hand from the line of the handguard.
import { spawnSync } from 'node:child_process';
import * as THREE from 'three';
import { SoldierModel } from '../../src/game/soldier.js';
const std = () => new THREE.MeshStandardMaterial();
const lam = () => new THREE.MeshLambertMaterial();
const game = { tex: { surfaces: { camo: { map: null } } }, matsFull: { cloth: std(), gear: std(), gunPoly: std() }, matsLite: { cloth: lam(), gear: lam(), gunPoly: lam() }, lite: false };

const all = process.argv[2] === 'all';
const aim = all ? 1 : +(process.argv[2] ?? 1);
const weapon = process.argv[3] ?? 'smg';
const speed = +(process.argv[4] ?? 0);
const kneel = +(process.argv[5] ?? 0);
const m = new SoldierModel(game, 'blue');
m.setWeapon(weapon);
const st = { x: 0, y: 0, z: 0, speed, vx: 0, vz: -speed, aim, pitch: 0, yaw: 0, crouch: kneel };
for (let i = 0; i < 90; i++) m.animate(1 / 60, st);
m.root.updateMatrixWorld(true);
const V = (o, x = 0, y = 0, z = 0) => o.localToWorld(new THREE.Vector3(x, y, z));
const f = (v) => `(${v.x.toFixed(3)}, ${v.y.toFixed(3)}, ${v.z.toFixed(3)})`;
// centre of the closed hand, in the hand's own space (see hand() in soldier.js)
const GRIP_R = [0, 0.078, -0.038];
const GRIP_L = [0, 0.078, -0.054];

function report() {
  const grip = V(m.gun, ...m.wGrip);
  const hr = V(m.handR, ...GRIP_R);
  const hl = V(m.handL, ...GRIP_L);
  const er = hr.distanceTo(grip);
  // the support hand may sit anywhere along the handguard, so measure it against that line (in gun space)
  const hgl = m.gun.worldToLocal(hl.clone());
  const sy = m.wSupport[1] + 0.022;
  const el = Math.hypot(hgl.x - m.wSupport[0], hgl.y - sy, hgl.z - Math.min(-0.04, Math.max(-0.26, hgl.z)));
  console.log(`weapon ${weapon} · aim ${aim} · speed ${speed} · kneel ${kneel}`);
  console.log(`head ${f(V(m.head))} · chest ${f(V(m.chest))}`);
  console.log(`grip ${f(grip)} · right hand ${f(hr)} · off by ${(er * 1000).toFixed(0)} mm`);
  console.log(`handguard line y ${sy.toFixed(3)} · left hand at gun z ${hgl.z.toFixed(3)} ${f(hl)} · off by ${(el * 1000).toFixed(0)} mm`);
  console.log(`muzzle ${f(m.muzzleWorld(new THREE.Vector3()))}`);
  const ok = er < 0.012 && el < 0.012;
  if (!all) process.exit(ok ? 0 : 1);
  return ok;
}

if (all) {
  // every weapon, standing, running and kneeling, aimed and at low ready
  let good = true;
  const cases = [];
  for (const sp of [0, 4.5]) for (const a of [1, 0]) for (const w of ['ar', 'smg', 'shotgun']) cases.push([a, w, sp, 0]);
  for (const a of [1, 0]) for (const w of ['ar', 'smg', 'shotgun']) cases.push([a, w, 0, 1]);
  for (const [a, w, sp, kn] of cases) {
    const r = spawnSync('node', [new URL(import.meta.url).pathname, String(a), w, String(sp), String(kn)], { encoding: 'utf8' });
    const err = (r.stdout || '').split('\n').filter((l) => /off by/.test(l)).map((l) => l.replace(/^.*off by /, ''));
    console.log(`${r.status === 0 ? 'ok  ' : 'FAIL'} ${w.padEnd(8)} aim ${a} · speed ${sp} · kneel ${kn} · firing hand off by ${err[0] ?? '?'} · support hand off by ${err[1] ?? '?'}`);
    if (r.status !== 0) good = false;
  }
  console.log(good ? 'ALL OK' : 'FAILED');
  process.exit(good ? 0 : 1);
}
report();
