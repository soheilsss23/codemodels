// Headless numeric check of the soldier's life cycle: fire, hit, death, corpse fade, pool reuse.
//   node tools/dev/life.mjs
import * as THREE from 'three';
import { SoldierModel, ModelPool } from '../../src/game/soldier.js';

const std = () => new THREE.MeshStandardMaterial();
const lam = () => new THREE.MeshLambertMaterial();
const game = {
  tex: { surfaces: { camo: { map: null } } },
  matsFull: { cloth: std(), gear: std(), gunPoly: std() },
  matsLite: { cloth: lam(), gear: lam(), gunPoly: lam() },
  lite: false,
  scene: new THREE.Scene(),
};
let bad = 0;
const ok = (c, msg) => { if (!c) { bad++; console.log('FAIL', msg); } else console.log('ok  ', msg); };
const finite = (o) => o.matrixWorld.elements.every(Number.isFinite);
const y = (o) => o.getWorldPosition(new THREE.Vector3()).y;
const step = (m, st, sec) => { for (let i = 0; i < sec * 60; i++) m.animate(1 / 60, st); };
const st = { x: 1, y: 0, z: 2, speed: 0, vx: 0, vz: 0, aim: 1, pitch: 0, yaw: 0.4 };

const pool = new ModelPool(game);
const a = pool.acquire('blue');
const b = pool.acquire('red');
ok(a !== b && a.team === 'blue' && b.team === 'red', 'pool hands out one model per team');
a.setWeapon('ar'); b.setWeapon('shotgun');
a.revive(1, 0, 2, 0.4); b.revive(1, 0, 2, 0.4);
step(a, st, 1); step(b, st, 1);
a.root.updateMatrixWorld(true); b.root.updateMatrixWorld(true);
ok(finite(a.root) && finite(b.root), 'matrices finite after aiming');
ok(Math.abs(y(a.head) - 1.56) < 0.05, `head joint near 1.56 m (${y(a.head).toFixed(3)})`);
const mz = a.muzzleWorld(new THREE.Vector3());
ok(Number.isFinite(mz.x + mz.y + mz.z) && mz.y > 1.3 && mz.y < 1.75, `muzzle in front of the face (${mz.toArray().map((v) => v.toFixed(2))})`);

// idle sway (breathing) baseline, so the recoil test is not fooled by it
const g0 = a.gun.position.clone();
let sway = 0;
for (let i = 0; i < 90; i++) { a.animate(1 / 60, st); sway = Math.max(sway, a.gun.position.distanceTo(g0)); }
ok(sway < 0.012, `idle sway is small (${sway.toFixed(4)} m)`);

// fire: recoil must move the gun beyond the sway and settle again
a.fire(); step(a, st, 0.05);
const kick = a.gun.position.distanceTo(g0);
ok(kick > sway + 0.003, `fire() kicks the weapon (${kick.toFixed(4)} m vs ${sway.toFixed(4)} m sway)`);
step(a, st, 0.6);
ok(a.kick < 0.01 && a.gun.position.distanceTo(g0) < Math.max(sway * 1.5, 0.004), 'recoil settles');

// hit: flinch must move the chest and settle again
const c0 = a.chest.quaternion.clone();
const peak = () => { let p = 0; for (let i = 0; i < 12; i++) { a.animate(1 / 60, st); p = Math.max(p, a.chest.quaternion.angleTo(c0)); } return p; };
let fl = 0;
for (const side of [-1, 1, 0]) { a.hit(side); fl = Math.max(fl, peak()); }
ok(fl > 0.01, `hit() flinches the torso (${fl.toFixed(3)} rad)`);
step(a, st, 1);
ok(a.chest.quaternion.angleTo(c0) < fl * 0.35, 'flinch settles');

// the flinch leans away from the shot (-1 = from the soldier's left, so the head goes right)
const lx = () => a.root.worldToLocal(a.head.getWorldPosition(new THREE.Vector3())).x;
step(a, st, 1);
const x0 = lx();
a.hit(-1); step(a, st, 0.15); const xl = lx();
step(a, st, 1.5);
a.hit(1); step(a, st, 0.15); const xr = lx();
ok(xl > x0 + 0.008 && xr < x0 - 0.008, `flinch leans away from the shot (left hit ${(xl - x0).toFixed(3)} m, right hit ${(xr - x0).toFixed(3)} m)`);
step(a, st, 1.5);

// death, corpse fade, release, reuse
pool.kill(a, 0, 1, 'body');
ok(pool.corpses.length === 1, 'kill() queues a corpse');
let t = 0;
while (pool.corpses.length && t < 20) { pool.update(1 / 60); t += 1 / 60; }
ok(pool.corpses.length === 0, `corpse is released after ${t.toFixed(1)} s`);
ok(pool.free.blue.length === 1 && !a.root.visible, 'model is back in the free list and hidden');
const a2 = pool.acquire('blue');
ok(a2 === a && a2.root.visible && pool.free.blue.length === 0, 'acquire() reuses the parked model');
a2.revive(1, 0, 2, 0.4); a2.setWeapon('smg');
step(a2, st, 1); a2.root.updateMatrixWorld(true);
ok(Math.abs(y(a2.head) - 1.56) < 0.05 && finite(a2.root) && a2.gun.parent === a2.chest, 'revived model stands upright with the weapon back in hand');
pool.release(a2); pool.release(b);
pool.clear();
ok(pool.free.blue.length === 1 && pool.free.red.length === 1 && pool.corpses.length === 0 && !a.root.visible && !b.root.visible, 'release() + clear() park every model');
console.log(bad ? `${bad} FAILED` : 'ALL OK');
process.exit(bad ? 1 : 0);
