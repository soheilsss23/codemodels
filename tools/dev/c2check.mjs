// C2 check, headless: each weapon class wears its own gear. AR: full high-cut helmet. SMG: cut-down
// helmet (no NVG shroud or counterweight). Shotgun: ear pro muffs and a shell bandolier, which stand
// clear of the base silhouette. Every class must read differently in triangle count and gear set.
//   node tools/dev/c2check.mjs
import * as THREE from 'three';
import { SoldierModel } from '../../src/game/soldier.js';
const std = () => new THREE.MeshStandardMaterial();
const lam = () => new THREE.MeshLambertMaterial();
const mats = () => ({ cloth: std(), gear: std(), gunPoly: std(), skin: std(), glass: std(), lens: std() });
const matsL = () => ({ cloth: lam(), gear: lam(), gunPoly: lam(), skin: lam(), glass: lam(), lens: lam() });
const game = { tex: { surfaces: { camo: { map: null } } }, matsFull: mats(), matsLite: matsL(), lite: false };
let failed = false;
const check = (name, ok, detail) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} — ${detail}`); if (!ok) failed = true; };
const tris = (m) => {
  let n = 0;
  m.root.traverse((o) => { if (o.isMesh && o.visible && o.geometry.index) n += o.geometry.index.count / 3; });
  return n;
};
const bbox = (mesh) => { mesh.geometry.computeBoundingBox(); return mesh.geometry.boundingBox; };
const counts = {};
for (const team of ['blue', 'red']) {
  const m = new SoldierModel(game, team);
  const per = {};
  for (const id of ['ar', 'smg', 'shotgun']) {
    m.setWeapon(id);
    m.root.updateMatrixWorld(true);
    per[id] = { shroud: m.gear.shroud.visible, earpro: m.gear.earpro.visible, bandolier: m.gear.bandolier.visible, tris: tris(m) };
  }
  counts[team] = per;
  check(`${team}: AR wears the full high-cut helmet (NVG shroud), no ear pro, no bandolier`,
    per.ar.shroud && !per.ar.earpro && !per.ar.bandolier, JSON.stringify(per.ar));
  check(`${team}: SMG has the cut-down helmet (no shroud, no ear pro, no bandolier)`,
    !per.smg.shroud && !per.smg.earpro && !per.smg.bandolier, JSON.stringify(per.smg));
  check(`${team}: shotgun has the shroud, ear pro and bandolier`,
    per.shotgun.shroud && per.shotgun.earpro && per.shotgun.bandolier, JSON.stringify(per.shotgun));
  // the gun differs by class too, so compare the gear set itself: each class must have its own signature
  const sig = (p) => ['shroud', 'earpro', 'bandolier'].filter((k) => p[k]).join('+') || 'none';
  const sigs = ['ar', 'smg', 'shotgun'].map((id) => sig(per[id]));
  check(`${team}: the three classes read differently (gear: ${sigs.join(' / ')})`, new Set(sigs).size === 3, 'all distinct');
  // the add-ons stand clear of the base: ear pro outside the head, bandolier in front of the vest
  m.setWeapon('shotgun');
  const ep = bbox(m.gear.earpro);
  const bd = bbox(m.gear.bandolier);
  // the headset cup's outer face is at x 0.105; the muff's must stand clear of it
  check(`${team}: ear pro muffs stand out past the headset cup`, Math.max(Math.abs(ep.min.x), Math.abs(ep.max.x)) > 0.11,
    `muff outer face x ${Math.max(Math.abs(ep.min.x), Math.abs(ep.max.x)).toFixed(3)} m (headset 0.105)`);
  check(`${team}: bandolier pouches stand in front of the vest`, bd.min.z < -0.15, `front z ${bd.min.z.toFixed(3)} m`);
}
console.log(failed ? 'C2 NUMERIC: FAIL' : 'C2 NUMERIC: PASS');
process.exit(failed ? 1 : 0);
