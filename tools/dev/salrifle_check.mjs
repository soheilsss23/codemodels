// Dev probe: the generated Saltline PAC-9 rifle geometry builds with no NaN and sane bounds.
//   node tools/dev/salrifle_check.mjs
import { buildSalRifleParts, SAL_RIFLE } from '../../src/game/salrifle.js';

const parts = buildSalRifleParts();
let ok = true;
for (const k of Object.keys(parts)) {
  const g = parts[k];
  const p = g.attributes.position.array;
  let nan = 0;
  for (const v of p) if (!Number.isFinite(v)) nan++;
  if (nan || !g.attributes.position.count) ok = false;
  g.computeBoundingBox();
  const b = g.boundingBox;
  console.log(k.padEnd(6), 'tris', String(g.attributes.position.count / 3).padStart(6), 'nan', nan,
    'min', [b.min.x, b.min.y, b.min.z].map((v) => v.toFixed(3)).join(','), 'max', [b.max.x, b.max.y, b.max.z].map((v) => v.toFixed(3)).join(','));
}
console.log('mi', SAL_RIFLE.name, 'grip', SAL_RIFLE.grip, 'muzzle', SAL_RIFLE.muzzle, 'sightY', SAL_RIFLE.sightY);
console.log(ok ? 'SALRIFLE ALL OK' : 'SALRIFLE FAIL');
process.exit(ok ? 0 : 1);
