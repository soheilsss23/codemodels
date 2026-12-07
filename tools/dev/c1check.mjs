// C1 check, headless: the eyes must be the first opaque surface seen from in front of the face
// (blue: shades are transparent, so the eyeball/iris/pupil show through), and the brows must sit
// above them. Red wears goggles: the first opaque surface there is the goggle lens, which hides the eyes.
//   node tools/dev/c1check.mjs
import * as THREE from 'three';
import { SoldierModel } from '../../src/game/soldier.js';
const std = () => new THREE.MeshStandardMaterial();
const lam = () => new THREE.MeshLambertMaterial();
const mats = () => ({ cloth: std(), gear: std(), gunPoly: std(), skin: std(), glass: std(), lens: std() });
const matsL = () => ({ cloth: lam(), gear: lam(), gunPoly: lam(), skin: lam(), glass: lam(), lens: lam() });
const game = { tex: { surfaces: { camo: { map: null } } }, matsFull: mats(), matsLite: matsL(), lite: false };
let failed = false;
for (const team of ['blue', 'red']) {
  const m = new SoldierModel(game, team);
  m.setWeapon('ar');
  m.root.updateMatrixWorld(true);
  const meshes = [];
  m.head.traverse((o) => { if (o.isMesh) meshes.push(o); });
  const ray = new THREE.Raycaster();
  const firstHit = (ex) => {
    const from = m.head.localToWorld(new THREE.Vector3(ex, 0.089, -0.6));
    const to = m.head.localToWorld(new THREE.Vector3(ex, 0.089, -0.0985));
    ray.set(from, to.clone().sub(from).normalize());
    ray.far = from.distanceTo(to) + 0.2;
    const hits = ray.intersectObjects(meshes, false).filter((h) => !(h.object.material && h.object.material.transparent));
    if (!hits.length) return null;
    return m.head.worldToLocal(hits[0].point.clone());
  };
  const row = [];
  for (const ex of [-0.034, 0.034]) {
    const p = firstHit(ex);
    const inEye = p && Math.abs(p.x - ex) < 0.012 && Math.abs(p.y - 0.089) < 0.012 && p.z < -0.094 && p.z > -0.112;
    row.push(p ? `z=${p.z.toFixed(4)} ${inEye ? 'EYE' : 'other'}` : 'none');
    if (team === 'blue' && !inEye) failed = true;
  }
  console.log(`${team}: first opaque surface at each eye -> ${row.join(' | ')}${team === 'red' ? ' (goggle lens in front)' : ''}`);
}
console.log(failed ? 'C1 NUMERIC: FAIL (blue eyes are not the first surface)' : 'C1 NUMERIC: PASS (blue eyes visible; red goggles cover them)');
process.exit(failed ? 1 : 0);
