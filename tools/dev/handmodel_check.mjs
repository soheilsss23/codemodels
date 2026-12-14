// Numeric check of the ported hand generator (src/game/handmodel.js).
//   node tools/dev/handmodel_check.mjs
// Fails (exit 1) when a vertex is not finite, a part is empty, the hand is far larger than a
// real hand, or the mirrored (left) hand does not flip across x.
import { buildHand } from '../../src/game/handmodel.js';

let bad = 0;
const fail = (msg) => { bad++; console.log('FAIL ' + msg); };

const hand = buildHand({
  mirror: false,
  fingers: [null, [0.62, 1.72, 0.8, 0], [0.68, 1.7, 0.8, -0.03], [0.74, 1.66, 0.8, -0.09]],
  indexPoses: [[0.1, 0.16, 0.1, 0.05], [0.46, 1.15, 0.5, 0]],
  thumb: [[0.5, 0.2, -0.8], [0.6, 0.1, -0.5], [0.7, 0.0, -0.2]],
  forearm: [0, 0.3, 1],
  sleeve: 0.36,
});

function bounds(geo) {
  const p = geo.attributes.position;
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.count; i++) {
    const v = [p.getX(i), p.getY(i), p.getZ(i)];
    for (let k = 0; k < 3; k++) {
      if (!Number.isFinite(v[k])) fail('non-finite vertex');
      min[k] = Math.min(min[k], v[k]);
      max[k] = Math.max(max[k], v[k]);
    }
  }
  return { min, max };
}
const tris = (geo) => (geo.index ? geo.index.count : geo.attributes.position.count) / 3;

const fb = bounds(hand.fabric);
const size = fb.max.map((m, k) => m - fb.min[k]);
console.log('fabric triangles', tris(hand.fabric), 'bounds min', fb.min.map((v) => v.toFixed(3)).join(','), 'max', fb.max.map((v) => v.toFixed(3)).join(','), 'size', size.map((v) => v.toFixed(3)).join(','));
if (tris(hand.fabric) < 500) fail('fabric has too few triangles');
// a hand plus sleeve should stay within about half a metre of the origin
if (size.some((s) => s > 0.6) || size.some((s) => s <= 0)) fail('fabric size out of range');
console.log('index fingers', hand.index ? hand.index.length : 0, 'knuckle', hand.knuckle.map((v) => v.toFixed(3)).join(','));
if (!hand.index || hand.index.length !== 2) fail('expected 2 index poses');
hand.index?.forEach((g, i) => {
  const b = bounds(g);
  console.log(`  index pose ${i}: triangles ${tris(g)}`);
  if (tris(g) < 50) fail(`index pose ${i} too small`);
});

const left = buildHand({
  mirror: true,
  fingers: [null, [0.62, 1.72, 0.8, 0], [0.68, 1.7, 0.8, -0.03], [0.74, 1.66, 0.8, -0.09]],
  indexPoses: [[0.1, 0.16, 0.1, 0.05], [0.46, 1.15, 0.5, 0]],
  thumb: [[0.5, 0.2, -0.8], [0.6, 0.1, -0.5], [0.7, 0.0, -0.2]],
  forearm: [0, 0.3, 1],
  sleeve: 0.36,
});
const lb = bounds(left.fabric);
console.log('mirror: right min x', fb.min[0].toFixed(3), 'max x', fb.max[0].toFixed(3), '| left min x', lb.min[0].toFixed(3), 'max x', lb.max[0].toFixed(3));
if (Math.abs(lb.min[0] + fb.max[0]) > 1e-4 || Math.abs(lb.max[0] + fb.min[0]) > 1e-4) fail('mirror does not flip across x');
if (left.knuckle[0] !== -hand.knuckle[0]) fail('mirror knuckle not flipped');

console.log(bad ? `FAILED: ${bad}` : 'ALL OK');
process.exit(bad ? 1 : 0);
