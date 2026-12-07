// Probe the lofted car body: normals must point outward, and the top and sides must be lit like a real roof.
//   node tools/dev/bodycheck.mjs
import { GeoBuilder } from '../../src/engine/geo.js';
import { sweep } from '../../src/world/props.js';
const stations = [[-2.12, 0.3, 0.66, 0.78, 2.6], [-2.0, 0.27, 0.8, 0.86, 2.4], [-1.9, 0.27, 0.92, 0.89, 2.2], [-1.0, 0.27, 0.93, 0.89, 2.1], [0.9, 0.27, 0.93, 0.89, 2.1], [1.6, 0.27, 0.95, 0.88, 2.2], [1.95, 0.27, 0.82, 0.84, 2.4], [2.12, 0.3, 0.64, 0.78, 2.6]];
const g = new GeoBuilder();
sweep(g, stations, { color: [1, 1, 1] });
let bad = 0, inward = 0;
const seg = 20;
for (let i = 0; i < g.p.length / 3; i++) {
  const p = [g.p[i * 3], g.p[i * 3 + 1], g.p[i * 3 + 2]];
  const n = [g.n[i * 3], g.n[i * 3 + 1], g.n[i * 3 + 2]];
  const cy = 0.6, zc = 0;
  const dot = n[0] * p[0] + n[1] * (p[1] - cy) + n[2] * (p[2] - zc);
  if (dot < 0) inward++;
  if (!Number.isFinite(dot)) bad++;
}
const total = g.p.length / 3;
console.log(`verts ${total} inward ${inward} nonfinite ${bad}`);
const ok = inward === 0 && bad === 0;
console.log(ok ? 'BODY OK' : 'BODY FAIL');
process.exit(ok ? 0 : 1);
