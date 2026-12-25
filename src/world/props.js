// Prop builders. Each adds merged visuals to the Kit and (optionally) AABB colliders.
import * as THREE from 'three';
import { lin, mulc, TAU } from '../engine/util.js';
import { PAL, F_NOBULLET } from './kit.js';
import { xform } from '../engine/geo.js';
import { WIND } from '../engine/atmosphere.js';

const RUBBER = lin(0x1c1c1c);
const CRATE = lin(0xead6ac);
const STEEL_DARK = lin(0x4a4e52);
export const TINT = {
  crate: CRATE,
  crateDark: lin(0xc4a878),
  barrels: [lin(0x8a3a2a), lin(0x2f5a6a), lin(0x4a6a3a), lin(0xb8a23a), lin(0x6a6a6a)],
  containers: [lin(0x8a3b2c), lin(0x2f5f7a), lin(0x3f6a4f), lin(0xb58a2e), lin(0x7a7f84)],
  cars: [lin(0xd8d4c8), lin(0x8a2a22), lin(0x2f4258), lin(0x6a6a62), lin(0xb9a47a), lin(0x2f4a3a)],
  awnings: [lin(0xa8452f), lin(0x2f6a78), lin(0xc9a23a), lin(0x4f7a45), lin(0xd8d0c0), lin(0x8a3a5a)],
  goods: [lin(0xd88a2a), lin(0x6a9a3a), lin(0xb83a2a), lin(0xd8c04a), lin(0x8a5a2a)],
};

const rot = (x, z, lx, lz, ry) => {
  const c = Math.cos(ry);
  const s = Math.sin(ry);
  return [x + lx * c + lz * s, z - lx * s + lz * c];
};
const half = (a, b, ry) => a * Math.abs(Math.cos(ry)) + b * Math.abs(Math.sin(ry));

export function crate(k, x, z, s = 1, y = 0, ry = 0, tint = CRATE) {
  const g = k.g('ref_wood_pallet'); // reference crate_wood material (wood_pallet)
  g.rbox(x, y + s / 2, z, s, s, s, { color: mulc(tint, 0.8), ry, tile: 1.5, ao: 0.8 });
  const bt = 0.085 * s;
  const e = s / 2 + 0.012;
  const o = { color: tint, ry, tile: 1.5 };
  for (const sy of [-1, 1]) {
    const yy = y + s / 2 + sy * (s / 2 - bt / 2);
    for (const sz of [-1, 1]) {
      const [px, pz] = rot(x, z, 0, sz * e, ry);
      g.rbox(px, yy, pz, s + 0.02, bt, 0.03, o);
    }
    for (const sx of [-1, 1]) {
      const [px, pz] = rot(x, z, sx * e, 0, ry);
      g.rbox(px, yy, pz, 0.03, bt, s + 0.02, o);
    }
  }
  for (const sz of [-1, 1]) {
    const [px, pz] = rot(x, z, 0, sz * e, ry);
    g.rbox(px, y + s / 2, pz, bt, s, 0.03, o);
  }
  for (const sx of [-1, 1]) {
    const [px, pz] = rot(x, z, sx * e, 0, ry);
    g.rbox(px, y + s / 2, pz, 0.03, s, bt, o);
  }
  const h = half(s / 2, s / 2, ry) + 0.01;
  k.col(x - h, y, z - h, x + h, y + s, z + h, 'wood');
}

/** A pile of crates: one on the ground plus 0-2 stacked on top. */
export function crateStack(k, x, z, ry = 0, n = 2) {
  const rng = k.rng;
  crate(k, x, z, 1, 0, ry, rng.chance(0.5) ? TINT.crate : TINT.crateDark);
  if (n >= 2) crate(k, x + rng.range(-0.15, 0.15), z + rng.range(-0.15, 0.15), 0.85, 1, ry + rng.range(-0.4, 0.4), TINT.crate);
  if (n >= 3) crate(k, x + rng.range(1.0, 1.15) * Math.cos(ry), z - rng.range(1.0, 1.15) * Math.sin(ry), 1, 0, ry + 0.2, TINT.crateDark);
}

// reference paint instance with this exact tint (paint sets share one texture; the colour comes from the key)
export const refPaint = (set, c) => `ref_${set}@${c[0].toFixed(4)},${c[1].toFixed(4)},${c[2].toFixed(4)}`;

export function barrel(k, x, z, tint = TINT.barrels[0], y = 0) {
  const g = k.g(refPaint('paint_blue', tint)); // reference barrel material: paint_blue
  g.cyl(x, y + 0.44, z, 0.29, 0.29, 0.88, { color: tint, seg: 14, tile: 1.2 });
  const gb = k.g(refPaint('paint_blue', mulc(tint, 0.7))); // darker bands keep their own tint
  for (const yy of [0.03, 0.3, 0.6, 0.86]) gb.cyl(x, y + yy, z, 0.305, 0.305, 0.035, { color: mulc(tint, 0.7), seg: 14 });
  k.col(x - 0.27, y, z - 0.27, x + 0.27, y + 0.88, z + 0.27, 'metal');
}

export function barrier(k, x, z, ry = 0) {
  const g = k.g('ref_concrete'); // reference concrete instance (tint mode 0: vertex colour applies)
  g.rbox(x, 0.16, z, 2.0, 0.32, 0.6, { color: PAL.grey, ry, tile: 2, ao: 0.8 });
  g.frustum(x, 0.32, z, 2.0, 0.6, 2.0, 0.26, 0.5, { color: PAL.grey, ry, tile: 2 });
  const hx = half(1.0, 0.3, ry);
  const hz = half(0.3, 1.0, ry);
  k.col(x - hx, 0, z - hz, x + hx, 0.82, z + hz, 'concrete');
}

export function sandbags(k, x, z, ry = 0, len = 2.6, rows = 4, y = 0) {
  const g = k.g('burlap');
  const rng = k.rng;
  const n = Math.floor(len / 0.52);
  for (let r = 0; r < rows; r++) {
    const cnt = r % 2 ? n - 1 : n;
    for (let i = 0; i < cnt; i++) {
      const lx = (i - (cnt - 1) / 2) * 0.52 + rng.range(-0.03, 0.03);
      const lz = rng.range(-0.03, 0.03);
      const [wx, wz] = rot(x, z, lx, lz, ry);
      const t = rng.range(0.85, 1.1);
      // pillow: long axis along local Z (yaw +90° so it matches the old sphere), pinched ends, slight sag
      const m = xform(wx, y + r * 0.185, wz, 0, ry + Math.PI / 2);
      g.setTransform(m);
      sweep(g, [[-0.29, 0.065, 0.165, 0.06, 2.2], [-0.2, 0.02, 0.21, 0.15, 2.2], [0, 0, 0.23, 0.17, 2.4], [0.2, 0.02, 0.21, 0.15, 2.2], [0.29, 0.065, 0.165, 0.06, 2.2]], { color: [t, t * 0.97, t * 0.9], seg: 10 });
      g.setTransform(null);
    }
  }
  const hx = half(len / 2, 0.2, ry);
  const hz = half(0.2, len / 2, ry);
  k.col(x - hx, y, z - hz, x + hx, y + rows * 0.185 + 0.03, z + hz, 'fabric');
}

export function container(k, x, z, ry = 0, tint = TINT.containers[0], y = 0) {
  const L = 6.06;
  const W = 2.44;
  const H = 2.59;
  const fc = mulc(tint, 0.6);
  const fr = k.g(refPaint('paint_red', fc)); // reference container material: paint_red; frame keeps its darker tint
  k.g(refPaint('paint_red', tint)).rbox(x, y + H / 2, z, L - 0.08, H - 0.08, W - 0.08, { color: tint, ry, tile: 2, ao: 0.75 });
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const [px, pz] = rot(x, z, sx * (L / 2 - 0.06), sz * (W / 2 - 0.06), ry);
      fr.rbox(px, y + H / 2, pz, 0.14, H, 0.14, { color: fc, ry });
    }
  }
  for (const sy of [0.06, H - 0.06]) {
    for (const sz of [-1, 1]) {
      const [px, pz] = rot(x, z, 0, sz * (W / 2 - 0.05), ry);
      fr.rbox(px, y + sy, pz, L, 0.12, 0.12, { color: fc, ry });
    }
    for (const sx of [-1, 1]) {
      const [px, pz] = rot(x, z, sx * (L / 2 - 0.05), 0, ry);
      fr.rbox(px, y + sy, pz, 0.12, 0.12, W, { color: fc, ry });
    }
  }
  for (const lz of [-0.55, 0.55]) {
    const [px, pz] = rot(x, z, L / 2 - 0.02, lz, ry);
    k.g(refPaint('paint_red', mulc(tint, 0.9))).rbox(px, y + H / 2, pz, 0.05, H - 0.3, 1.05, { color: mulc(tint, 0.9), ry });
  }
  const dk = k.g('dark');
  for (const lz of [-0.8, -0.3, 0.3, 0.8]) {
    const [px, pz] = rot(x, z, L / 2 + 0.03, lz, ry);
    dk.cyl(px, y + H / 2, pz, 0.022, 0.022, H - 0.3, { color: PAL.steel, seg: 5 });
  }
  const hx = half(L / 2, W / 2, ry);
  const hz = half(W / 2, L / 2, ry);
  k.col(x - hx, y, z - hz, x + hx, y + H, z + hz, 'metal');
}

const GLASS = [0.3, 0.35, 0.4]; // darker car tint: reads as tinted safety glass, not pale blue
const GLASS_REFLECT = [0.85, 0.9, 0.95]; // sky reflection band on the windscreen
const GLASS_DARK = [0.16, 0.19, 0.23];
const SEAM = [0.03, 0.03, 0.03];
const LAMP = lin(0xf2efe0);
const TAIL = lin(0x8a1f1a);

/**
 * Wheel set for a vehicle modelled in its own frame (length along Z, width along X) with a builder
 * transform. Each wheel: tyre, rim, hub; a dark arch is cut into the body side above it.
 */
function wheels(k, x, z, ry, zs, hw, r, bodyHW, sill, flat) {
  const D = k.g('dark');
  const P = k.g('paint');
  const T = k.g('rubber');
  const m = xform(x, 0, z, 0, ry + Math.PI / 2);
  D.setTransform(m);
  P.setTransform(m);
  T.setTransform(m);
  const R = r + 0.09;
  for (const sz of [-1, 1]) {
    for (const sx of [-1, 1]) {
      const sink = flat && flat.some(([fsz, fsx]) => fsz === sz && fsx === sx) ? 0.085 : 0;
      T.cyl(sx * hw, r - sink, sz * zs, r, r, 0.24, { color: RUBBER, rz: Math.PI / 2, seg: 14, tile: 0.6 });
      P.cyl(sx * (hw + 0.012), r - sink, sz * zs, r * 0.6, r * 0.6, 0.24, { color: PAL.steel, rz: Math.PI / 2, seg: 10, tile: 0.6 });
      D.cyl(sx * (hw + 0.02), r - sink, sz * zs, r * 0.2, r * 0.2, 0.24, { color: PAL.dark, rz: Math.PI / 2, seg: 6 });
      const prof = [[sz * zs + R, sill], [sz * zs + R, r]];
      for (let i = 1; i < 8; i++) {
        const a = (i / 8) * Math.PI;
        prof.push([sz * zs + Math.cos(a) * R, r + Math.sin(a) * R]);
      }
      prof.push([sz * zs - R, r], [sz * zs - R, sill]);
      D.prism(prof, sx * (bodyHW - 0.01), sx * (bodyHW + 0.02), { color: SEAM, bevel: 0, tile: 2 }); // flared arch lip
    }
  }
  D.setTransform(null);
  P.setTransform(null);
  T.setTransform(null);
}

/** Lofted car body along the local length (Z): stations [z, yBottom, yTop, halfWidth, squareness], rear to front.
 *  Each cross-section is a superellipse, so corners are rounded and the sides bow in toward the roof. */
export function sweep(g, stations, o = {}) {
  const seg = o.seg || 20;
  const col = o.color || [1, 1, 1];
  const n = stations.length;
  const base = g.count;
  const ring = (st) => {
    const [z, yb, yt, w, e] = st;
    const cy = (yb + yt) / 2;
    const h = (yt - yb) / 2;
    const pts = [];
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const sc = (v) => Math.sign(v) * Math.pow(Math.abs(v), 2 / e);
      pts.push([w * sc(ca), cy + h * sc(sa), z]);
    }
    return pts;
  };
  const R = stations.map(ring);
  for (let r = 0; r < n; r++) {
    for (let i = 0; i <= seg; i++) {
      const p = R[r][i];
      const up = R[Math.min(n - 1, r + 1)][i];
      const dn = R[Math.max(0, r - 1)][i];
      const lf = R[r][(i + seg - 1) % seg];
      const rt = R[r][(i + 1) % seg];
      const tx = [rt[0] - lf[0], rt[1] - lf[1], rt[2] - lf[2]];
      const tz = [up[0] - dn[0], up[1] - dn[1], up[2] - dn[2]];
      let nx = tx[1] * tz[2] - tx[2] * tz[1];
      let ny = tx[2] * tz[0] - tx[0] * tz[2];
      let nz = tx[0] * tz[1] - tx[1] * tz[0];
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl;
      ny /= nl;
      nz /= nl;
      const zc = (stations[0][0] + stations[n - 1][0]) / 2;
      if (nx * p[0] + ny * (p[1] - (stations[r][1] + stations[r][2]) / 2) + nz * (p[2] - zc) < 0) {
        nx = -nx;
        ny = -ny;
        nz = -nz;
      }
      g._v(p[0], p[1], p[2], nx, ny, nz, (i / seg) * 2.4, (p[2] + 2.2) * 0.5, col, 1); // uv in metres (perimeter ~2.4 m, length 0.5 per m), like the prism body
    }
  }
  for (let r = 0; r < n - 1; r++) {
    for (let i = 0; i < seg; i++) {
      const a = base + r * (seg + 1) + i;
      const b = a + seg + 1;
      g.i.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  // closed ends: fan to the centre of each end section
  for (const r of [0, n - 1]) {
    const st = stations[r];
    const c = g._v(0, (st[1] + st[2]) / 2, st[0], 0, 0, r === 0 ? -1 : 1, 0.5, 0.5, col, 1);
    for (let i = 0; i < seg; i++) {
      const a = base + r * (seg + 1) + i;
      if (r === 0) g.i.push(c, a, a + 1);
      else g.i.push(c, a + 1, a);
    }
  }
}

/** Sedan: profile-extruded body, cabin and glass, lights, bumpers, mirrors, door seams. */
export function car(k, x, z, ry = 0, tint = TINT.cars[0], o = {}) {
  const P = k.g('paint');
  const D = k.g('dark');
  const G = k.g('glass');
  const m = xform(x, 0, z, 0, ry + Math.PI / 2);
  P.setTransform(m);
  D.setTransform(m);
  G.setTransform(m);
  const HW = 0.89;
  const gl = o.wreck ? GLASS_DARK : GLASS; // smashed-out windows read as dark voids
  // lofted lower body: rounded plan corners, a rear deck and a bonnet that drop to the nose and tail
  sweep(P, [
    [-2.12, 0.3, 0.66, 0.78, 2.6],
    [-2.0, 0.27, 0.8, 0.86, 2.4],
    [-1.9, 0.27, 0.92, 0.89, 2.2],
    [-1.0, 0.27, 0.93, 0.89, 2.1],
    [0.9, 0.27, 0.93, 0.89, 2.1],
    [1.6, 0.27, 0.95, 0.88, 2.2],
    [1.95, 0.27, 0.82, 0.84, 2.4],
    [2.12, 0.3, 0.64, 0.78, 2.6],
  ], { color: tint });
  P.prism([[-1.5, 0.9], [-1.02, 1.4], [0.42, 1.42], [1.08, 0.9]], -0.77, 0.77, { color: tint, bevel: 0.05, tile: 2, crease: 0.9 });
  // glass: side windows (front / rear), windscreen, rear window
  for (const sx of [-1, 1]) {
    G.prism([[-0.12, 0.98], [-0.12, 1.335], [0.36, 1.35], [0.9, 0.98]], sx * 0.772, sx * 0.782, { color: gl, bevel: 0.001, tile: 2 });
    G.prism([[-1.3, 0.98], [-0.98, 1.315], [-0.2, 1.335], [-0.2, 0.98]], sx * 0.772, sx * 0.782, { color: gl, bevel: 0.001, tile: 2 });
    P.rbox(sx * 0.95, 0.99, 0.86, 0.1, 0.07, 0.14, { color: tint, bevel: 0.02 });
    for (const zz of [0.42, -0.62]) P.box(sx * (HW + 0.001), 0.6, zz, 0.004, 0.56, 0.012, { color: SEAM, tile: 2 });
    for (const zz of [0.0, -1.02]) P.rbox(sx * (HW + 0.008), 0.82, zz, 0.016, 0.03, 0.12, { color: PAL.steel, bevel: 0.005 });
    P.rbox(sx * (HW + 0.004), 0.52, -0.1, 0.012, 0.03, 2.5, { color: mulc(tint, 0.55), bevel: 0.004 });
  }
  G.prism([[1.1, 0.94], [0.45, 1.43], [0.41, 1.4], [1.05, 0.94]], -0.7, 0.7, { color: gl, bevel: 0.001, tile: 2 });
  // reflection band across the windscreen, so the curved glass catches a clear highlight
  G.prism([[0.742, 1.209], [0.58, 1.332], [0.565, 1.318], [0.73, 1.196]], -0.69, 0.69, { color: GLASS_REFLECT, bevel: 0.001, tile: 2 });
  G.prism([[-1.52, 0.94], [-1.04, 1.41], [-1.0, 1.38], [-1.47, 0.94]], -0.7, 0.7, { color: gl, bevel: 0.001, tile: 2 });
  // bumpers, grille, plates, lights (bumpers are moulded plastic: their own satin material)
  const TR = k.g('trim');
  TR.setTransform(m);
  TR.rbox(0, 0.42, 2.17, 1.82, 0.2, 0.12, { color: PAL.dark, bevel: 0.04 });
  TR.rbox(0, 0.42, -2.17, 1.82, 0.2, 0.12, { color: PAL.dark, bevel: 0.04 });
  TR.setTransform(null);
  D.rbox(0, 0.6, 2.15, 0.86, 0.12, 0.03, { color: SEAM, bevel: 0.01 });
  P.rbox(0, 0.44, 2.235, 0.42, 0.1, 0.01, { color: LAMP });
  P.rbox(0, 0.6, -2.17, 0.42, 0.1, 0.01, { color: LAMP });
  for (const sx of [-1, 1]) {
    P.rbox(sx * 0.62, 0.68, 2.13, 0.36, 0.12, 0.06, { color: LAMP, bevel: 0.02 });
    P.rbox(sx * 0.64, 0.74, -2.13, 0.34, 0.1, 0.05, { color: TAIL, bevel: 0.02 });
  }
  if (o.wreck) {
    // crumpled hood folded back over the grille + one headlight knocked out
    P.rbox(0, 0.9, 1.5, 1.5, 0.07, 1.15, { color: mulc(tint, 0.6), rx: 0.09, rz: 0.05, bevel: 0.03, tile: 2 });
    D.rbox(-0.62, 0.68, 2.14, 0.36, 0.12, 0.06, { color: PAL.dark, bevel: 0.02 });
  }
  if (o.door) {
    // front door swung open on its hinge (local frame: length = z, width = x)
    const sx = o.door === 'r' ? 1 : -1;
    const a = 0.62;
    const b = -sx * a;
    const off = -0.52;
    const cx = sx * HW + off * Math.sin(b);
    const cz = 0.42 + off * Math.cos(b);
    P.rbox(cx, 0.74, cz, 0.07, 0.46, 1.04, { color: mulc(tint, 0.92), ry: b, bevel: 0.02, tile: 2 });
    P.rbox(cx + sx * 0.05, 0.86, cz - 0.34, 0.04, 0.05, 0.16, { color: PAL.steel, ry: b, bevel: 0.01 });
  }
  P.setTransform(null);
  D.setTransform(null);
  G.setTransform(null);
  wheels(k, x, z, ry, 1.38, 0.86, 0.34, HW, 0.27, o.flat);
  const hx = half(2.15, 0.89, ry);
  const hz = half(0.89, 2.15, ry);
  k.col(x - hx, 0, z - hz, x + hx, 1.36, z + hz, 'metal');
}

/** Pickup truck: long hood, single cab, cargo bed with walls and tailgate. */
export function pickup(k, x, z, ry = 0, tint = TINT.cars[4]) {
  const P = k.g('paint');
  const D = k.g('dark');
  const G = k.g('glass');
  const m = xform(x, 0, z, 0, ry + Math.PI / 2);
  P.setTransform(m);
  D.setTransform(m);
  G.setTransform(m);
  const HW = 0.93;
  P.prism([[-2.44, 0.4], [-2.5, 0.62], [-2.5, 1.0], [1.6, 1.02], [2.32, 0.98], [2.5, 0.82], [2.5, 0.52], [2.44, 0.4]], -HW, HW, { color: tint, bevel: 0.05, tile: 2, crease: 0.9 });
  P.prism([[-0.08, 1.0], [0.04, 1.68], [1.05, 1.7], [1.72, 1.0]], -0.85, 0.85, { color: tint, bevel: 0.05, tile: 2, crease: 0.9 });
  for (const sx of [-1, 1]) {
    G.prism([[0.12, 1.08], [0.19, 1.6], [0.98, 1.62], [1.5, 1.08]], sx * 0.852, sx * 0.862, { color: GLASS, bevel: 0.001, tile: 2 });
    P.rbox(sx * 1.02, 1.12, 1.5, 0.1, 0.09, 0.16, { color: tint, bevel: 0.02 });
    P.box(sx * (HW + 0.001), 0.72, 0.82, 0.004, 0.56, 0.012, { color: SEAM, tile: 2 });
    P.rbox(sx * (HW + 0.008), 0.9, 0.36, 0.016, 0.03, 0.12, { color: PAL.steel, bevel: 0.005 });
    // bed walls
    P.rbox(sx * 0.89, 1.17, -1.28, 0.08, 0.3, 2.36, { color: tint, bevel: 0.02, tile: 2 });
  }
  G.prism([[1.73, 1.04], [1.07, 1.71], [1.03, 1.68], [1.68, 1.04]], -0.77, 0.77, { color: GLASS, bevel: 0.001, tile: 2 });
  G.prism([[-0.09, 1.06], [0.03, 1.66], [0.07, 1.63], [-0.05, 1.06]], -0.72, 0.72, { color: GLASS_DARK, bevel: 0.001, tile: 2 });
  P.rbox(0, 1.17, -2.46, 1.7, 0.3, 0.08, { color: tint, bevel: 0.02, tile: 2 });
  D.rbox(0, 1.025, -1.28, 1.7, 0.01, 2.3, { color: SEAM });
  D.rbox(0, 0.5, 2.52, 1.9, 0.22, 0.12, { color: PAL.dark, bevel: 0.04 });
  D.rbox(0, 0.5, -2.52, 1.9, 0.22, 0.12, { color: PAL.dark, bevel: 0.04 });
  D.rbox(0, 0.78, 2.5, 1.0, 0.2, 0.03, { color: SEAM, bevel: 0.01 });
  for (const sx of [-1, 1]) {
    P.rbox(sx * 0.68, 0.84, 2.48, 0.34, 0.14, 0.06, { color: LAMP, bevel: 0.02 });
    P.rbox(sx * 0.76, 0.86, -2.52, 0.16, 0.22, 0.04, { color: TAIL, bevel: 0.015 });
  }
  P.setTransform(null);
  D.setTransform(null);
  G.setTransform(null);
  wheels(k, x, z, ry, 1.6, 0.84, 0.4, HW, 0.39);
  const hx = half(2.5, 0.93, ry);
  const hz = half(0.93, 2.5, ry);
  k.col(x - hx, 0, z - hz, x + hx, 1.54, z + hz, 'metal');
}

export function stall(k, x, z, ry = 0, tint = TINT.awnings[0]) {
  const W = k.g('wood');
  const rng = k.rng;
  for (const lx of [-1.5, 1.5]) {
    for (const lz of [-0.9, 0.9]) {
      const [px, pz] = rot(x, z, lx, lz, ry);
      W.rbox(px, 1.25, pz, 0.09, 2.5, 0.09, { color: lin(0xb09468), ry });
    }
  }
  const [cx, cz] = rot(x, z, 0, 0.55, ry);
  W.rbox(cx, 0.48, cz, 3.0, 0.96, 0.8, { color: CRATE, ry, tile: 1.5, ao: 0.8 });
  for (let i = 0; i < 5; i++) {
    const [px, pz] = rot(x, z, -1.2 + i * 0.6, 0.55, ry);
    W.rbox(px, 1.05, pz, 0.5, 0.18, 0.6, { color: rng.pick(TINT.goods), ry, tile: 1 });
  }
  k.g('fabric').rbox(x, 2.6, z, 3.5, 0.04, 2.6, { color: tint, ry, rx: 0.2, tile: 0.5 });
  const hx = half(1.5, 0.4, ry);
  const hz = half(0.4, 1.5, ry);
  k.col(cx - hx, 0, cz - hz, cx + hx, 1.14, cz + hz, 'wood');
}

/** Street lamp; dir = +1 / -1 is the direction of the arm along x (or z when alongZ). */
export function lamp(k, x, z, dir = 1, alongZ = false) {
  const D = k.g('dark');
  D.rbox(x, 0.25, z, 0.26, 0.5, 0.26, { color: PAL.dark });
  D.cyl(x, 3.0, z, 0.07, 0.05, 5.6, { color: STEEL_DARK, seg: 8 });
  const ax = alongZ ? 0 : dir;
  const az = alongZ ? dir : 0;
  D.rbox(x + ax * 0.65, 5.75, z + az * 0.65, alongZ ? 0.07 : 1.4, 0.07, alongZ ? 1.4 : 0.07, { color: STEEL_DARK });
  D.rbox(x + ax * 1.3, 5.68, z + az * 1.3, alongZ ? 0.24 : 0.55, 0.12, alongZ ? 0.55 : 0.24, { color: PAL.dark });
  k.col(x - 0.13, 0, z - 0.13, x + 0.13, 5.6, z + 0.13, 'metal');
}

/** Wooden utility pole. Returns its wire attachment description. */
export function powerPole(k, x, z, ry = 0) {
  k.g('wood').cyl(x, 4.25, z, 0.13, 0.1, 8.5, { color: lin(0x6a5440), seg: 8, tile: 1 });
  const D = k.g('dark');
  D.rbox(x, 7.9, z, 2.0, 0.1, 0.1, { color: PAL.dark, ry });
  for (const l of [-0.85, 0, 0.85]) D.cyl(x + l * Math.cos(ry), 8.05, z - l * Math.sin(ry), 0.04, 0.04, 0.2, { color: lin(0xd8d4c8), seg: 6 });
  k.col(x - 0.14, 0, z - 0.14, x + 0.14, 8.5, z + 0.14, 'wood');
  return { x, z, ry };
}

/** Shared line material for every cable in the level — ripples in the wind. */
function wireMat() {
  const m = new THREE.LineBasicMaterial({ color: 0x0c0c0c });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uWindTime = WIND.uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aWind;\nuniform float uWindTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
float wPh = uWindTime * 1.9 + position.x * 0.5 + position.z * 0.42;
transformed.x += sin(wPh) * 0.16 * aWind;
transformed.z += cos(wPh * 0.9 + 2.0) * 0.12 * aWind;
transformed.y += sin(wPh * 1.3 + 1.0) * 0.05 * aWind;`);
  };
  m.customProgramCacheKey = () => 'wirewind';
  return m;
}

/** A catenary cable strung between two arbitrary points (street spans). */
export function spanCable(k, ax, ay, az, bx, by, bz, sag = 1.4) {
  const pts = [];
  const wind = [];
  const SEG = 12;
  const at = (t) => ({
    x: ax + (bx - ax) * t,
    y: ay + (by - ay) * t - sag * 4 * t * (1 - t),
    z: az + (bz - az) * t,
  });
  for (let s = 0; s < SEG; s++) {
    const t0 = s / SEG;
    const t1 = (s + 1) / SEG;
    const p0 = at(t0);
    const p1 = at(t1);
    pts.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z);
    wind.push(4 * t0 * (1 - t0), 4 * t1 * (1 - t1));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  g.setAttribute('aWind', new THREE.Float32BufferAttribute(wind, 1));
  k.extras.push(new THREE.LineSegments(g, wireMat()));
}

/** Sagging power lines between consecutive poles — they ripple in the wind now. */
export function wires(k, poles) {
  const pts = [];
  const wind = [];
  const SEG = 8;
  for (let i = 0; i < poles.length - 1; i++) {
    const a = poles[i];
    const b = poles[i + 1];
    for (const l of [-0.85, 0, 0.85]) {
      const ax = a.x + l * Math.cos(a.ry);
      const az = a.z - l * Math.sin(a.ry);
      const bx = b.x + l * Math.cos(b.ry);
      const bz = b.z - l * Math.sin(b.ry);
      for (let s = 0; s < SEG; s++) {
        const t0 = s / SEG;
        const t1 = (s + 1) / SEG;
        const sag = (t) => 8.12 - 1.5 * 4 * t * (1 - t);
        pts.push(ax + (bx - ax) * t0, sag(t0), az + (bz - az) * t0, ax + (bx - ax) * t1, sag(t1), az + (bz - az) * t1);
        wind.push(4 * t0 * (1 - t0), 4 * t1 * (1 - t1)); // 0 at the pole, 1 at mid-span
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  g.setAttribute('aWind', new THREE.Float32BufferAttribute(wind, 1));
  k.extras.push(new THREE.LineSegments(g, wireMat()));
}

export function palm(k, x, z, h = 6.5) {
  const rng = k.rng;
  const B = k.g('burlap');
  const F = k.g('frond');
  const bx = rng.range(-0.9, 0.9);
  const bz = rng.range(-0.9, 0.9);
  const N = 7;
  for (let i = 0; i < N; i++) {
    const t0 = i / N;
    const t1 = (i + 1) / N;
    const tm = (t0 + t1) / 2;
    B.cyl(x + bx * tm * tm, tm * h, z + bz * tm * tm, 0.2 - 0.06 * t0, 0.2 - 0.06 * t1, h / N + 0.06, { color: lin(0x8a6a4a), seg: 8, tile: 0.4 });
  }
  const tx = x + bx;
  const tz = z + bz;
  const n = 11;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + rng.range(-0.2, 0.2);
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const len = rng.range(2.6, 3.4);
    const lift = rng.range(0.3, 0.9);
    const pts = [];
    const ws = [];
    for (let j = 0; j <= 5; j++) {
      const t = j / 5;
      pts.push([tx + ca * len * t, h + lift * t * 2.2 - 2.6 * t * t * (0.6 + lift * 0.5), tz + sa * len * t]);
      ws.push(0.75 * Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.08)) + 0.05);
    }
    F.strip(pts, ws, [0, 1, 0], { color: [rng.range(0.85, 1.1), rng.range(0.9, 1.1), rng.range(0.8, 1.0)] });
  }
  k.col(x - 0.2, 0, z - 0.2, x + 0.2, h, z + 0.2, 'wood');
}

/** Dry desert bush: a knot of pale sticks with sparse olive foliage. */
export function dryBush(k, x, z, s = 1) {
  const rng = k.rng;
  const W = k.g('wood');
  const F = k.g('fabric');
  for (let i = 0; i < 6; i++) {
    const a = rng.range(0, TAU);
    const r = rng.range(0.1, 0.3) * s;
    const h = rng.range(0.3, 0.55) * s;
    W.rbox(x + Math.cos(a) * r * 0.5, h * 0.4, z + Math.sin(a) * r * 0.5, 0.035 * s, h, 0.035 * s, {
      color: lin(0x9a8a5c), ry: a, rz: rng.range(-0.5, 0.5), rx: rng.range(-0.4, 0.4), tile: 1,
    });
  }
  for (let i = 0; i < 3; i++) {
    const a = rng.range(0, TAU);
    const r = rng.range(0, 0.22) * s;
    F.sphere(x + Math.cos(a) * r, rng.range(0.18, 0.34) * s, z + Math.sin(a) * r, 0.16 * s, 0.1 * s, 0.16 * s, {
      color: lin(0x6e6b3e), detail: 1, uvScale: 1.5,
    });
  }
}

export function grass(k, x, z, s = 0.8) {
  const rng = k.rng;
  const G = k.g('grass');
  const col = [rng.range(0.8, 1.1), rng.range(0.8, 1.05), rng.range(0.7, 1)];
  for (let i = 0; i < 3; i++) {
    const a = rng.range(0, Math.PI);
    G.strip([[x, 0, z], [x, s * 0.9, z]], [s / 2, s / 2], [Math.cos(a), 0, Math.sin(a)], { color: col });
  }
}

export function dumpster(k, x, z, ry = 0, tint = lin(0x3f5a44), y = 0) {
  const P = k.g('paint');
  P.frustum(x, y + 0.1, z, 1.9, 1.05, 2.0, 1.2, 1.1, { color: tint, ry, tile: 2 });
  k.g('dark').rbox(x, y + 1.25, z, 2.06, 0.08, 1.26, { color: PAL.dark, ry, rx: 0.08 });
  const hx = half(1.0, 0.6, ry);
  const hz = half(0.6, 1.0, ry);
  k.col(x - hx, y, z - hz, x + hx, y + 1.3, z + hz, 'metal');
}

export function tires(k, x, z, n = 3, y = 0) {
  const D = k.g('dark');
  const rng = k.rng;
  for (let i = 0; i < n; i++) {
    D.cyl(x + rng.range(-0.04, 0.04), y + 0.11 + i * 0.22, z + rng.range(-0.04, 0.04), 0.36, 0.36, 0.22, { color: RUBBER, seg: 12 });
  }
  k.col(x - 0.34, y, z - 0.34, x + 0.34, y + n * 0.22, z + 0.34, 'fabric');
}

/** Concrete pipe lying on the ground. alongX: pipe axis along x. */
export function pipe(k, x, z, alongX = true, len = 2.4, r = 0.6) {
  const C = k.g('concrete');
  const o = alongX ? { rz: Math.PI / 2 } : { rx: Math.PI / 2 };
  C.cyl(x, r, z, r, r, len, { color: PAL.grey, seg: 16, tile: 3, ...o });
  const D = k.g('dark');
  for (const s of [-1, 1]) {
    const px = alongX ? x + s * (len / 2 + 0.004) : x;
    const pz = alongX ? z : z + s * (len / 2 + 0.004);
    D.cyl(px, r, pz, r * 0.8, r * 0.8, 0.01, { color: [0.03, 0.03, 0.03], seg: 16, ...o });
  }
  const hx = alongX ? len / 2 : r;
  const hz = alongX ? r : len / 2;
  k.col(x - hx, 0, z - hz, x + hx, r * 2, z + hz, 'concrete');
}

export function pallet(k, x, z, ry = 0, y = 0) {
  const W = k.g('wood');
  const o = { color: lin(0xb89868), ry, tile: 1.5 };
  for (const lz of [-0.42, 0, 0.42]) {
    const [px, pz] = rot(x, z, 0, lz, ry);
    W.rbox(px, y + 0.05, pz, 1.2, 0.1, 0.1, o);
  }
  for (let i = 0; i < 5; i++) {
    const [px, pz] = rot(x, z, -0.5 + i * 0.25, 0, ry);
    W.rbox(px, y + 0.12, pz, 0.16, 0.03, 1.0, o);
  }
}

export function rubble(k, x, z, r = 1.4, n = 10) {
  const rng = k.rng;
  const mats = ['concrete', 'brick', 'concrete'];
  for (let i = 0; i < n; i++) {
    const a = rng.range(0, TAU);
    const d = Math.sqrt(rng.next()) * r;
    const s = rng.range(0.12, 0.5);
    const g = k.g(rng.pick(mats));
    g.rbox(x + Math.cos(a) * d, s * 0.3, z + Math.sin(a) * d, s * rng.range(0.8, 1.6), s * 0.7, s, {
      color: mulc(rng.chance(0.5) ? PAL.grey : PAL.terracotta, rng.range(0.6, 1)),
      ry: rng.range(0, 3),
      rx: rng.range(-0.5, 0.5),
      rz: rng.range(-0.5, 0.5),
      tile: 2,
    });
  }
}

/** Concrete planter with a small palm. */
export function planter(k, x, z) {
  const C = k.g('concrete');
  C.rbox(x, 0.3, z, 2.2, 0.6, 2.2, { color: PAL.grey, tile: 3, ao: 0.8 });
  k.g('sand').rbox(x, 0.61, z, 1.9, 0.02, 1.9, { color: [0.5, 0.45, 0.4], tile: 3 });
  k.col(x - 1.1, 0, z - 1.1, x + 1.1, 0.6, z + 1.1, 'concrete');
  palm(k, x, z, 4.2);
}

/** Chain-link fence between two points. Bullets and sight lines pass through. */
export function fence(k, x0, z0, x1, z1, h = 2.2) {
  const L = Math.hypot(x1 - x0, z1 - z0);
  const n = Math.max(1, Math.round(L / 2.5));
  const D = k.g('dark');
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    D.cyl(x0 + (x1 - x0) * t, h / 2, z0 + (z1 - z0) * t, 0.035, 0.035, h, { color: PAL.steel, seg: 6 });
  }
  const geo = new THREE.PlaneGeometry(L, h);
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (L / 0.5), uv.getY(i) * (h / 0.5));
  const m = new THREE.Matrix4().makeRotationY(Math.atan2(-(z1 - z0), x1 - x0));
  m.setPosition((x0 + x1) / 2, h / 2, (z0 + z1) / 2);
  k.g('chain').add(geo, m, [1, 1, 1]);
  D.rbox((x0 + x1) / 2, h, (z0 + z1) / 2, L, 0.05, 0.05, { color: PAL.steel, ry: Math.atan2(-(z1 - z0), x1 - x0) });
  k.col(Math.min(x0, x1) - 0.06, 0, Math.min(z0, z1) - 0.06, Math.max(x0, x1) + 0.06, h, Math.max(z0, z1) + 0.06, 'metal', F_NOBULLET);
}

export function bench(k, x, z, ry = 0) {
  const W = k.g('wood');
  const D = k.g('dark');
  const o = { color: lin(0x8a6a48), ry, tile: 1.5 };
  const [px, pz] = rot(x, z, 0, 0, ry);
  W.rbox(px, 0.46, pz, 1.7, 0.06, 0.45, o);
  const [bx, bz] = rot(x, z, 0, -0.22, ry);
  W.rbox(bx, 0.78, bz, 1.7, 0.4, 0.05, { ...o, rx: -0.15 });
  for (const lx of [-0.7, 0.7]) {
    const [qx, qz] = rot(x, z, lx, 0, ry);
    D.rbox(qx, 0.22, qz, 0.06, 0.44, 0.42, { color: PAL.dark, ry });
  }
  const hx = half(0.85, 0.23, ry);
  const hz = half(0.23, 0.85, ry);
  k.col(x - hx, 0, z - hz, x + hx, 0.5, z + hz, 'wood');
}

/** Industrial pendant lamp hanging from a ceiling at height `top`; adds a warm point light. */
export function hangLamp(k, x, z, top, drop = 1.2, power = 16) {
  const D = k.g('dark');
  const y = top - drop;
  D.cyl(x, top - drop / 2, z, 0.012, 0.012, drop, { color: PAL.dark, seg: 5 });
  D.cyl(x, y + 0.1, z, 0.3, 0.07, 0.2, { color: lin(0x3a4a44), seg: 14 });
  k.g('bulb').sphere(x, y - 0.02, z, 0.07, 0.085, 0.07, { color: [1, 1, 1], detail: 1 });
  const light = new THREE.PointLight(0xffd9a6, power, 17, 2);
  light.position.set(x, y - 0.25, z);
  k.extras.push(light);
  k.lamps.push(light);
}

/** Wall-mounted air conditioner: f = wall face ({dir, ox, oz, L, sign}), u along the wall, v = height. */
export function acUnit(k, f, u, v) {
  const g = k.g('paint');
  const D = k.g('dark');
  const out = (d) => (f.dir === 'x' ? [f.ox + u, f.oz + f.sign * d] : [f.ox + f.sign * d, f.oz + u]);
  const o = { color: lin(0xcfcbc0), tile: 2 };
  const [x, z] = out(0.2);
  const along = f.dir === 'x' ? { rz: 0 } : { ry: Math.PI / 2 };
  g.rbox(x, v, z, 0.92, 0.62, 0.36, { ...o, ...along, bevel: 0.025 });
  const [fx, fz] = out(0.385);
  D.cyl(fx, v, fz, 0.22, 0.22, 0.02, { color: [0.05, 0.05, 0.05], seg: 14, ...(f.dir === 'x' ? { rx: Math.PI / 2 } : { rz: Math.PI / 2 }) });
  for (const s of [-0.33, 0.33]) {
    const [bx, bz] = out(0.2);
    D.rbox(f.dir === 'x' ? bx + s : bx, v - 0.36, f.dir === 'x' ? bz : bz + s, f.dir === 'x' ? 0.05 : 0.4, 0.05, f.dir === 'x' ? 0.4 : 0.05, { color: PAL.dark });
  }
}

/** Thin cable / conduit running along a wall face from (u0, v0) to (u1, v1). */
export function wallCable(k, f, u0, v0, u1, v1, r = 0.014) {
  const D = k.g('dark');
  const d = 0.03;
  const p = (u, v) => (f.dir === 'x' ? [f.ox + u, v, f.oz + f.sign * d] : [f.ox + f.sign * d, v, f.oz + u]);
  const a = p(u0, v0);
  const b = p(u1, v1);
  const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const o = { color: [0.06, 0.06, 0.06], seg: 5 };
  const dx = (b[0] - a[0]) / len;
  const dy = (b[1] - a[1]) / len;
  const dz = (b[2] - a[2]) / len;
  if (Math.abs(dy) > 0.99) D.cyl(a[0], (a[1] + b[1]) / 2, a[2], r, r, len, o);
  else if (Math.abs(dx) > Math.abs(dz)) D.cyl((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, a[2], r, r, len, { ...o, rz: Math.atan2(dy, dx) });
  else D.cyl(a[0], (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, r, r, len, { ...o, rx: -Math.atan2(dy, dz) });
}

/** Small caged wall lamp (emissive only, no light). */
export function wallLamp(k, f, u, v) {
  const D = k.g('dark');
  const out = (d) => (f.dir === 'x' ? [f.ox + u, f.oz + f.sign * d] : [f.ox + f.sign * d, f.oz + u]);
  const [x, z] = out(0.06);
  D.rbox(x, v, z, f.dir === 'x' ? 0.16 : 0.12, 0.1, f.dir === 'x' ? 0.12 : 0.16, { color: PAL.dark });
  const [bx, bz] = out(0.13);
  k.g('bulb').sphere(bx, v - 0.07, bz, 0.05, 0.06, 0.05, { color: [1, 1, 1], detail: 1 });
}

/** Lumpy rubbish bags. */
export function trashBags(k, x, z, n = 3, y = 0) {
  const D = k.g('dark');
  const rng = k.rng;
  for (let i = 0; i < n; i++) {
    const a = rng.range(0, TAU);
    const d = i === 0 ? 0 : rng.range(0.3, 0.55);
    const s = rng.range(0.26, 0.36);
    D.sphere(x + Math.cos(a) * d, y + s * 0.82, z + Math.sin(a) * d, s, s * 0.9, s * rng.range(0.9, 1.15), { color: i % 2 ? [0.035, 0.035, 0.04] : [0.06, 0.065, 0.06], detail: 2 });
    D.sphere(x + Math.cos(a) * d, y + s * 1.62, z + Math.sin(a) * d, s * 0.28, s * 0.3, s * 0.28, { color: [0.04, 0.04, 0.045], detail: 1 });
  }
  k.col(x - 0.35, y, z - 0.35, x + 0.35, y + 0.5, z + 0.35, 'fabric');
}

/** Traffic cone. */
export function cone(k, x, z, y = 0) {
  const P = k.g('paint');
  P.rbox(x, y + 0.02, z, 0.36, 0.04, 0.36, { color: lin(0x2a2a2a) });
  P.cyl(x, y + 0.34, z, 0.14, 0.03, 0.6, { color: lin(0xd8581e), seg: 12 });
  P.cyl(x, y + 0.3, z, 0.105, 0.08, 0.12, { color: lin(0xe8e4d8), seg: 12, caps: false });
}

/** Cast-iron manhole cover flush with the road. */
export function manhole(k, x, z) {
  k.g('dark').cyl(x, 0.024, z, 0.42, 0.42, 0.012, { color: [0.09, 0.085, 0.08], seg: 18 });
  k.g('dark').cyl(x, 0.031, z, 0.3, 0.3, 0.004, { color: [0.06, 0.058, 0.055], seg: 18 });
}
