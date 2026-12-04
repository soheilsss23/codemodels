// Headless check of the character budget: how many triangles does one operator cost?
//   node tools/dev/tris.mjs
import * as THREE from 'three';
import { SoldierModel } from '../../src/game/soldier.js';
const std = () => new THREE.MeshStandardMaterial();
const lam = () => new THREE.MeshLambertMaterial();
const game = { tex: { surfaces: { camo: { map: null } } }, matsFull: { cloth: std(), gear: std(), gunPoly: std() }, matsLite: { cloth: lam(), gear: lam(), gunPoly: lam() }, lite: false };
let bad = false;
for (const team of ['blue', 'red']) {
  let worst = 0;
  let worstMeshes = 0;
  let worstV = 0;
  for (let v = 0; v < 3; v++) {
    const m = new SoldierModel(game, team, v);
    let tris = 0;
    let meshes = 0;
    m.root.traverse((o) => {
      if (!o.isMesh || !o.geometry) return;
      meshes++;
      const g = o.geometry;
      tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
    });
    if (tris > worst) {
      worst = tris;
      worstMeshes = meshes;
      worstV = v;
    }
  }
  console.log(`${team}: ${Math.round(worst)} triangles in ${worstMeshes} meshes (worst of 3 looks, weapon included)`);
  if (worst > 30000) bad = true;
}
process.exit(bad ? 1 : 0);
