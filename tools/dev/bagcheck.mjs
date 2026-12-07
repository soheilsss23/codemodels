// Sandbag pillow probe: one bag's extents and triangle cost (sandbox renders detail 0).
//   node tools/dev/bagcheck.mjs
import { GeoBuilder, xform } from '../../src/engine/geo.js';
import { sweep } from '../../src/world/props.js';
const g = new GeoBuilder();
const m = xform(0, 0.2, 0, 0, Math.PI / 2);
g.setTransform(m);
sweep(g, [[-0.29, 0.065, 0.165, 0.06, 2.2], [-0.2, 0.02, 0.21, 0.15, 2.2], [0, 0, 0.23, 0.17, 2.4], [0.2, 0.02, 0.21, 0.15, 2.2], [0.29, 0.065, 0.165, 0.06, 2.2]], { color: [1, 1, 1], seg: 10 });
g.setTransform(null);
let mnx = 1e9, mxx = -1e9, mny = 1e9, mxy = -1e9, mnz = 1e9, mxz = -1e9;
for (let i = 0; i < g.p.length; i += 3) {
  mnx = Math.min(mnx, g.p[i]); mxx = Math.max(mxx, g.p[i]);
  mny = Math.min(mny, g.p[i + 1]); mxy = Math.max(mxy, g.p[i + 1]);
  mnz = Math.min(mnz, g.p[i + 2]); mxz = Math.max(mxz, g.p[i + 2]);
}
const tris = g.i.length / 3;
console.log(`x ${(mxx - mnx).toFixed(3)} y ${(mxy - mny).toFixed(3)} z ${(mxz - mnz).toFixed(3)} tris ${tris}`);
// long axis should be along world X (rotated), height ~0.23, width ~0.34
const ok = (mxx - mnx) > 0.5 && (mxy - mny) > 0.2 && (mxy - mny) < 0.26 && tris < 200;
console.log(ok ? 'BAG OK' : 'BAG FAIL');
process.exit(ok ? 0 : 1);
