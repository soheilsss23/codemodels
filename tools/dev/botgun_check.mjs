// Dev probe: the bot rifle (botGun) merges the Saltline parts including the bolt; no NaN, sane size.
//   node tools/dev/botgun_check.mjs
import { botGun } from '../../src/game/gunmodels.js';

const b = botGun('ar');
const p = b.geometry.attributes.position.array;
let nan = 0;
for (const v of p) if (!Number.isFinite(v)) nan++;
const tris = b.geometry.attributes.position.count / 3;
b.geometry.computeBoundingBox();
const bb = b.geometry.boundingBox;
console.log('botGun(ar) tris', tris, 'nan', nan, 'min', [bb.min.x, bb.min.y, bb.min.z].map((v) => v.toFixed(3)).join(','), 'max', [bb.max.x, bb.max.y, bb.max.z].map((v) => v.toFixed(3)).join(','));
const parts = b.parts || [{ geometry: b.geometry }];
let partTris = 0;
for (const pt of parts) partTris += pt.geometry.attributes.position.count / 3;
console.log('parts', parts.length, 'partTris', partTris);
const ok = nan === 0 && tris > 1000 && partTris > 1000;
console.log(ok ? 'BOTGUN ALL OK' : 'BOTGUN FAIL');
process.exit(ok ? 0 : 1);
