// Headless check of the character budget: how many triangles does one operator cost?
//   node tools/dev/tris.mjs
import * as THREE from 'three';
import { SoldierModel } from '../../src/game/soldier.js';
const std = () => new THREE.MeshStandardMaterial();
const lam = () => new THREE.MeshLambertMaterial();
const game = { tex: { surfaces: { camo: { map: null } } }, matsFull: { cloth: std(), gear: std(), gunPoly: std() }, matsLite: { cloth: lam(), gear: lam(), gunPoly: lam() }, lite: false };
let bad = false;
for (const team of ['blue', 'red']) {
  const m = new SoldierModel(game, team);
  let tris = 0;
  let meshes = 0;
  m.root.traverse((o) => {
    if (!o.isMesh || !o.geometry) return;
    meshes++;
    const g = o.geometry;
    tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
  });
  console.log(`${team}: ${Math.round(tris)} triangles in ${meshes} meshes (weapon included)`);
  if (tris > 30000) bad = true;
}
process.exit(bad ? 1 : 0);
