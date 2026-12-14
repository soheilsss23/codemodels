// Procedural glove, sleeve and hand geometry for the first-person viewmodel.
// Port of the hand generator from the Saltline reference build (its `Vv`, with helpers):
// palm, guard ring, bars, seam, heel pad, fingers, thumb, web, cuff, strap and pull tabs, sleeve.
// Pure geometry: no scene, no materials, no globals. Works with the three.js in vendor/.
import * as THREE from 'three';

const V3 = THREE.Vector3;
const Q4 = THREE.Quaternion;
const M4 = THREE.Matrix4;

// ---- small math helpers (same definitions as the reference) ----
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
/** smoothstep from a to b of t. */
const smooth = (a, b, t) => {
  const u = clamp01((t - a) / (b - a));
  return u * u * (3 - 2 * u);
};
/** signed power: keeps the sign, raises the magnitude. */
const spow = (x, e) => Math.sign(x) * Math.pow(Math.abs(x), e);
/** cheap hash in [0,1). */
const hash1 = (x) => {
  const v = Math.sin(x * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};

// ---- profile constants ----
const QC = 0.006; // rest depth of the skin profile
const D_ = (x) => -0.0975 + 0.0125 * Math.pow((x + 0.008) / 0.04, 2); // knuckle line
const OV = (x) => D_(x) + 0.006; // outer skin at x
const HV = (x) => 0.029 + 0.014 * smooth(0.05, 0.85, x); // palm half-width
const L_ = (x) => 0.0185 - 0.0065 * smooth(0.1, 1, x); // palm half-depth (front)
const K_ = (x) => 0.0185 + 0.003 * Math.sin(Math.PI * clamp01(x * 1.6)) - 0.0055 * smooth(0.3, 1, x); // palm half-depth (back)

// colour triples used by the reference (vertex colour, multiplied by a scale)
const BV = [31, 21.5, 12.5];
const FV = [5.6, 5.3, 5];
const LV = [3.2, 3.1, 3];
const AM = [12.5, 10, 7.6];
const LM = [16, 11, 6.6];
const DC = [3, 2.6, 2.2];
const KF = [36, 27, 16];
const GL = [20, 14, 8.4];
const DF = [4.8, 4.5, 4.2];
const PC = [30, 9.5, 2.2];
const E_ = [5, 6.9, 9];
const MC = [30, 9.5, 2.2];
const GC = [26, 26, 25];
const UV7 = [-1, -0.9, -0.5, 0, 0.5, 0.9, 1];
/** The reference stores colours as 0..255 values; the renderer expects 0..1. */
const COL = 1 / 255;

/** a knuckle-end base and finger segment lengths/radii (the four fingers, index first). */
const OM = [
  { base: [-0.031, 0, -0.094], len: [0.044, 0.026, 0.022], rad: [0.0096, 0.009, 0.0083, 0.0076] },
  { base: [-0.0105, 0.001, -0.099], len: [0.049, 0.03, 0.023], rad: [0.0097, 0.0091, 0.0084, 0.0077] },
  { base: [0.0105, 0, -0.095], len: [0.045, 0.028, 0.022], rad: [0.0094, 0.0088, 0.0081, 0.0074] },
  { base: [0.03, -0.002, -0.086], len: [0.035, 0.021, 0.02], rad: [0.0084, 0.0078, 0.0072, 0.0066] },
];

const SL_T = (() => {
  const angles = [12, 34, 44, 68, 90, 112, 136, 146, 168, 192, 220, 245, 270, 295, 320, 348];
  return angles.map((a) => (a * Math.PI) / 180);
})(); // Nv in the reference
const T_RING = SL_T.length; // 16 points per ring
const A_OFF = 0.0012; // pad offset
const R_SEG = [0.14, 0.22, 0.27, 0.73, 0.78, 0.88]; // ring samples along a segment
const XC_BUMP = [0.1, 0.17, 0.1]; // bump per segment
const S_DIR = new V3(0, 0, -1); // bone direction in the local frame

const cm = (x) => (Math.abs(x) > 0.95 ? -1 : Math.abs(x) > 0.8 ? 0.82 : 1); // edge factor
const yC = (a) => new Q4().setFromAxisAngle(new V3(0, 1, 0), a);
const bC = (a) => new Q4().setFromAxisAngle(new V3(1, 0, 0), a);
const XO = new V3(); // scratch

// ---- geometry builder: rings of vertices, joined into a tube grid ----
export class RingBuilder {
  constructor(sides) {
    this.N = sides; // vertices per ring
    this.P = []; // positions
    this.C = []; // colour * scale
    this.weld = []; // ring indices whose normals are averaged across the ring
  }
  v(p, col, scale = 1) {
    this.P.push(p.x, p.y, p.z);
    this.C.push(col[0] * scale * COL, col[1] * scale * COL, col[2] * scale * COL);
  }
  rings() {
    return this.P.length / 3 / this.N;
  }
  collapse() {
    this.weld.push(this.rings() - 1);
  }
  geo(flip = false) {
    const N = this.N;
    const rings = this.rings();
    const idx = [];
    for (let a = 0; a < rings - 1; a++) {
      for (let l = 0; l < N; l++) {
        const c = a * N + l;
        const u = a * N + ((l + 1) % N);
        const h = c + N;
        const f = u + N;
        if (flip) idx.push(c, u, h, u, f, h);
        else idx.push(c, h, u, u, h, f);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((this.P.length / 3) * 2), 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const nrm = g.attributes.normal;
    for (const a of this.weld) {
      let sx = 0, sy = 0, sz = 0;
      for (let f = 0; f < N; f++) {
        sx += nrm.getX(a * N + f);
        sy += nrm.getY(a * N + f);
        sz += nrm.getZ(a * N + f);
      }
      const h = Math.hypot(sx, sy, sz) || 1;
      for (let f = 0; f < N; f++) nrm.setXYZ(a * N + f, sx / h, sy / h, sz / h);
    }
    return g;
  }
}

/** Grid of (u along, v across) samples -> triangles, with per-sample colour. */
function gridGeometry(xs, ys, fn) {
  const pos = [], col = [];
  const r = xs.length, a = ys.length;
  for (let c = 0; c < a; c++) {
    for (let u = 0; u < r; u++) {
      const out = new V3();
      const colr = fn(xs[u], ys[c], out);
      pos.push(out.x, out.y, out.z);
      col.push(colr[0] * COL, colr[1] * COL, colr[2] * COL);
    }
  }
  const idx = [];
  for (let c = 0; c < a - 1; c++) {
    for (let u = 0; u < r - 1; u++) {
      const h = c * r + u, f = h + 1, p = h + r, d = p + 1;
      idx.push(h, f, p, f, d, p);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** A strip (guard bar, seam, tab) swept along x with a surface function. */
function strip(x0, y0, dx, dy, halfW, colour, surface, hook = null, mirrored = false, xs = UV7, ys = UV7) {
  return gridGeometry(xs, ys, (h, f, p) => {
    const x = x0 + h * dx;
    const y = y0 + (mirrored ? f : -f) * dy;
    const g = Math.min(cm(h), cm(f));
    const z = surface(x, y) + (g < 0 ? -0.0022 : halfW * g);
    p.set(x, mirrored ? -z : z, y);
    if (hook) hook(p);
    const col = typeof colour === 'function' ? colour(h, f) : colour;
    const b = g < 0 ? 0.5 : g < 1 ? 0.8 : 1;
    return [col[0] * b, col[1] * b, col[2] * b];
  });
}

/** Surface at a distance x from the palm centre (depth profile of the palm shell). */
function skinDepth(x, z) {
  const t = clamp01((QC - z) / (QC - OV(x)));
  const n = Math.min(0.999, Math.abs(x / HV(t)));
  return L_(t) * Math.pow(1 - Math.pow(n, 2.5), 0.4);
}

/** Surface for the heel pad and the back-of-hand tabs. */
function padDepth(x, z) {
  const t = clamp01((QC - z) / (QC - OV(x)));
  const n = HV(t);
  const s = Math.min(0.999, Math.abs(x / n));
  return K_(t) * Math.pow(1 - Math.pow(s, 2.5), 0.4) * (1 + 0.14 * Math.max(0, x / n) * Math.sin(Math.PI * t));
}

/** Palm shell: a lofted dome from the wrist to the knuckles. */
function palmShell() {
  const e = new RingBuilder(24);
  const t = new V3();
  const rows = [
    [0, 0, 1, 1], [0.1, 0, 1, 1], [0.22, 0, 1, 1], [0.36, 0, 1, 1], [0.5, 0, 1, 1], [0.64, 0, 1, 1],
    [0.77, 0, 1, 1], [0.89, 0, 1, 1], [1, 0, 1, 1], [1, -0.005, 0.8, 1], [1, -0.009, 0.45, 0.985], [1, -0.0105, 0.04, 0.97],
  ];
  for (const [s, o, r, a] of rows) {
    const l = HV(s) * a;
    const c = L_(s) * r;
    const u = K_(s) * r;
    for (let h = 0; h < 24; h++) {
      const f = ((h + 0.5) / 24) * Math.PI * 2;
      const p = Math.cos(f), d = Math.sin(f);
      const v = l * spow(p, 0.8);
      const g = d >= 0 ? c * spow(d, 0.8) : u * spow(d, 0.8) * (1 + 0.14 * Math.max(0, v / l) * Math.sin(Math.PI * s));
      t.set(v, g, QC + (OV(v) - QC) * s + o);
      let x = d > 0.3 ? BV : d < -0.3 ? AM : LM;
      let y = 1;
      if (s === 0.1 && d > 0.3) { x = KF; y = 0.75; }
      if (o < 0) { x = LM; y = 0.7 + o * 30; }
      if (d < -0.3) y *= 0.82 + 0.18 * Math.abs(p);
      e.v(t, x, y);
    }
  }
  return e.geo();
}

/** Quaternion that turns local Z to the direction of a unit-ish vector `dir` (for a joint frame). */
function frameFromDirection(pos, dir) {
  const t = pos.clone().negate();
  const n = new V3().crossVectors(dir, t);
  if (n.lengthSq() < 1e-6) n.set(1, 0, 0);
  n.normalize();
  const s = new V3().crossVectors(t, n);
  return new Q4().setFromRotationMatrix(new M4().makeBasis(n, s, t));
}

/** A finger or thumb segment chain. `qs` are the joint orientations; `len`/`rad` the bone lengths and radii. */
function segmentChain(spec) {
  const e = new RingBuilder(T_RING);
  const { base, qs, len, rad } = spec;
  const pads = spec.pads || [1, 1, 0];
  const patchJ = spec.patchJ ?? 1;
  const bump = spec.bump || XC_BUMP;
  const tipW = spec.tipW || 1;
  const tipH = spec.tipH || 1;
  const hs = [];
  const fs = [];
  const p = base.clone();
  for (let M = 0; M < 3; M++) {
    hs.push(p.clone());
    fs.push(S_DIR.clone().applyQuaternion(qs[M + 1]));
    p.addScaledVector(fs[M], len[M]);
  }
  const d = S_DIR.clone().applyQuaternion(qs[0]);
  const v = (M) => (M ? fs[M - 1] : d);
  const g = [0, 1, 2].map((M) => new V3().addVectors(v(M), fs[M]).normalize());
  const x = (P, E) => (P.x - hs[E].x) * g[E].x + (P.y - hs[E].y) * g[E].y + (P.z - hs[E].z) * g[E].z;
  const y = (P, E) => {
    const w = x(P, E);
    if (w > 0) P.addScaledVector(v(E), -w / v(E).dot(g[E]));
  };
  const b = (P, E) => {
    const w = x(P, E);
    if (w < 0) P.addScaledVector(fs[E], -w / fs[E].dot(g[E]));
  };
  const m = new V3();
  const A = new Q4();
  const ring = (Qo, origin, radius, S) => {
    const kD = S.kD || 1, kP = S.kP || 1, ao = S.ao || 1;
    for (let q = 0; q < T_RING; q++) {
      const U = Math.cos(SL_T[q]), T = Math.sin(SL_T[q]);
      const D = q >= 1 && q <= 7;
      const C = q >= 2 && q <= 6;
      let G = radius * U;
      let j = T > 0 ? radius * 0.96 * T * (C ? kD : 1 + (kD - 1) * 0.4) : radius * 0.98 * T * kP;
      if (S.pad && C) { G += U * A_OFF; j += T * A_OFF; }
      G *= S.wx || 1;
      j *= S.wy || 1;
      m.set(G, j, 0).applyQuaternion(Qo).add(origin);
      if (S.a >= 0) y(m, S.a);
      if (S.b >= 0) b(m, S.b);
      let N = D ? BV : q >= 10 && q <= 14 ? AM : LM;
      let Q = ao;
      if (S.pad && C) N = FV;
      else if (S.patch && C) { N = LM; Q *= 0.9; }
      if ((S.pad && D && !C) || (S.edge && D)) N = DC;
      if (S.saddle && q >= 8) { N = AM; Q *= 0.9; }
      if (S.stitch && D) { N = KF; Q *= 0.8; }
      if (q === 0 || q === 8 || q === 9 || q === 15) Q *= 0.72;
      if (q >= 9) Q *= S.aoP || 1;
      e.v(m, N, Q);
    }
  };
  ring(qs[0], XO.copy(hs[0]).addScaledVector(d, -(spec.rootBack || 0.012) - 0.002), 1e-5, { a: 0, b: -1, ao: spec.rootAo || 0.5 });
  e.collapse();
  ring(qs[0], XO.copy(hs[0]).addScaledVector(d, -(spec.rootBack || 0.012)), rad[0] * (spec.rootK || 1), {
    a: 0, b: -1, ao: spec.rootAo || 0.5, saddle: spec.saddle,
  });
  for (let M = 0; M < 3; M++) {
    for (let E = 0; E < 4; E++) {
      const w = E / 3;
      A.slerpQuaternions(qs[M], qs[M + 1], w);
      ring(A, XO.copy(hs[M]).addScaledVector(E < 2 ? v(M) : fs[M], (E - 1.5) * 4e-4), rad[M], {
        a: w < 0.5 ? M : -1,
        b: w < 0.5 ? -1 : M,
        kD: 1 + bump[M] * (E === 0 || E === 3 ? 0.55 : 1),
        patch: M === patchJ,
        saddle: spec.saddle && M < 2,
        wx: M === 2 ? 1 + (tipW - 1) * 0.5 : 1,
        wy: M === 2 ? 1 + (tipH - 1) * 0.5 : 1,
        ao: M === 0 && !spec.rootAo ? 0.62 + 0.1 * E : 1,
        aoP: E === 1 || E === 2 ? 0.55 : 0.8,
      });
    }
    if (M < 2) {
      for (let E = 0; E < R_SEG.length; E++) {
        const w = R_SEG[E];
        const S = (rad[M] + (rad[M + 1] - rad[M]) * w) * (1 - 0.06 * Math.sin(Math.PI * w));
        ring(qs[M + 1], XO.copy(hs[M]).addScaledVector(fs[M], len[M] * w), S, {
          a: M + 1,
          b: M,
          pad: pads[M] && (E === 2 || E === 3),
          edge: pads[M] && (E === 1 || E === 4),
          saddle: spec.saddle && M === 0,
          ao: M === 0 && !spec.rootAo ? 0.86 + 0.14 * smooth(0, 0.5, w) : 1,
        });
      }
    } else {
      const E2 = rad[3];
      const w2 = len[2] - E2;
      ring(qs[3], XO.copy(hs[2]).addScaledVector(fs[2], len[2] * 0.2), rad[2] * 0.97, { a: -1, b: 2, stitch: 1, wx: tipW, wy: tipH });
      ring(qs[3], XO.copy(hs[2]).addScaledVector(fs[2], len[2] * 0.42), (rad[2] + E2) * 0.5, { a: -1, b: 2, kP: 1.08, wx: tipW, wy: tipH });
      for (const S of [0, 0.6, 1.05, 1.36]) {
        ring(qs[3], XO.copy(hs[2]).addScaledVector(fs[2], w2 + E2 * 1.08 * Math.sin(S)), E2 * Math.cos(S), { a: -1, b: -1, kP: 1.06, wx: tipW, wy: tipH });
      }
      ring(qs[3], XO.copy(hs[2]).addScaledVector(fs[2], w2 + E2 * 1.08), 1e-5, { a: -1, b: -1 });
      e.collapse();
    }
  }
  return e.geo();
}

/** A finger from its knuckle base and three joint angles (pitch, roll, yaw). */
function fingerChain(joint, angles) {
  const qs = [yC(angles[3] || 0)];
  for (let n = 0; n < 3; n++) qs.push(qs[n].clone().multiply(bC(-angles[n])));
  return segmentChain({ base: new V3(joint.base[0], joint.base[1], joint.base[2]), qs, len: joint.len, rad: joint.rad });
}

/** The thumb: a chain built from three points, with a pad side. */
function thumbChain(pts) {
  const u = pts.map((o) => new V3(o[0], o[1], o[2]).normalize());
  const t = new V3(-0.72, 0.69, 0);
  const n = [];
  const s = u[2].clone().sub(u[0]);
  if (s.length() > 0.12) t.multiplyScalar(0.25).addScaledVector(s.normalize(), -1);
  for (let o = 0; o < 3; o++) n.push(basisFromPoint(u[o], t));
  n.unshift(n[0].clone());
  return segmentChain({
    base: new V3(-0.028, -0.007, -0.014),
    qs: n,
    len: [0.044, 0.031, 0.026],
    rad: [0.0165, 0.0118, 0.011, 0.01],
    pads: [0, 1, 0],
    patchJ: 2,
    bump: [0, 0.2, 0.2],
    tipW: 1.12,
    tipH: 0.86,
    saddle: 1,
    rootBack: 0.01,
    rootK: 0.72,
    rootAo: 0.9,
  });
}

function basisFromPoint(a, b) {
  return frameFromDirection(a, b);
}

/** The web between thumb and index: a fan of rings from the thumb root. */
function webGeometry(dir) {
  const t = new RingBuilder(12);
  const n = new V3(), s = new V3(), o = new V3(), r = new V3(), a = new V3();
  const l = new V3(dir.x, dir.y, dir.z - 1).normalize();
  const c = [-0.12, 0, 0.2, 0.4, 0.6, 0.78, 0.9];
  for (let d = 0; d < c.length; d++) {
    const v = c[d];
    const g = d === 0 || d === c.length - 1;
    s.set(-0.028, -0.007, -0.014).addScaledVector(dir, 0.044 * v);
    o.set(-0.03, -0.003, -0.022 - 0.06 * v);
    r.subVectors(s, o);
    const x = r.length() * 0.5 + 0.005;
    r.normalize();
    a.crossVectors(r, l).normalize();
    const y = g ? 1e-5 : 0.0085 * (1 - 0.55 * v);
    const b = g ? 1e-5 : x * (1 - 0.3 * v * v);
    for (let m = 0; m < 12; m++) {
      const A = ((m + 0.5) / 12) * Math.PI * 2;
      const cosA = Math.cos(A), sinA = Math.sin(A);
      n.copy(s).add(o).multiplyScalar(0.5).addScaledVector(r, cosA * b).addScaledVector(a, sinA * y);
      const E = a.y * sinA < 0;
      t.v(n, E ? AM : BV, E ? 0.85 : 0.92);
    }
    if (g) t.collapse();
  }
  const geo = t.geo();
  // make the winding face outward: flip every triangle if the signed volume is negative
  const pos = geo.attributes.position;
  const idx = geo.index.array;
  let vol = 0;
  for (let d = 0; d < idx.length; d += 3) {
    s.fromBufferAttribute(pos, idx[d]);
    o.fromBufferAttribute(pos, idx[d + 1]);
    n.fromBufferAttribute(pos, idx[d + 2]);
    vol += s.dot(o.cross(n));
  }
  if (vol < 0) {
    for (let d = 0; d < idx.length; d += 3) {
      const v = idx[d + 1];
      idx[d + 1] = idx[d + 2];
      idx[d + 2] = v;
    }
    geo.computeVertexNormals();
  }
  return geo;
}

/** Mirror a geometry across x (for the left hand): flips x and the winding. */
function mirrorX(geo) {
  geo.scale(-1, 1, 1);
  if (!geo.index) {
    const count = geo.attributes.position.count;
    const ids = new Uint32Array(count);
    for (let s = 0; s < count; s++) ids[s] = s;
    geo.setIndex(new THREE.BufferAttribute(ids, 1));
  }
  const idx = geo.index.array;
  for (let t = 0; t < idx.length; t += 3) {
    const n = idx[t + 1];
    idx[t + 1] = idx[t + 2];
    idx[t + 2] = n;
  }
  return geo;
}

/** Concatenate several geometries into one (non-indexed), keeping position, normal, uv and colour. */
function mergeAll(geos) {
  const list = geos.filter(Boolean);
  if (!list.length) return new THREE.BufferGeometry();
  const nonIndexed = list.map((g) => {
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    if (!g.attributes.normal) g.computeVertexNormals();
    return g.index ? g.toNonIndexed() : g;
  });
  const total = nonIndexed.reduce((s, g) => s + g.attributes.position.count, 0);
  const out = new THREE.BufferGeometry();
  const names = ['position', 'normal', 'uv', 'color'];
  for (const name of names) {
    const size = name === 'uv' ? 2 : 3;
    const buf = new Float32Array(total * size);
    let off = 0;
    for (const g of nonIndexed) {
      const a = g.attributes[name];
      if (a) {
        for (let i = 0; i < a.count; i++) {
          for (let k = 0; k < size; k++) buf[(off + i) * size + k] = a.array[i * a.itemSize + k];
        }
      } else if (name === 'color') {
        buf.fill(1, off * size, (off + g.attributes.position.count) * size);
      }
      off += g.attributes.position.count;
    }
    out.setAttribute(name, new THREE.BufferAttribute(buf, size));
  }
  return out;
}

/**
 * Build the hand: parts, a fabric geometry and the knuckle point.
 * opts: { fingers: [null, [x,y,z,roll], ...], indexPoses: [[...],...], thumb: [[..],[..],[..]],
 *         forearm: [x,y,z], sleeve: radius, mirror: boolean }
 * Returns { fabric, rubber, index, knuckle }.
 */
export function buildHand(opts) {
  const parts = [];
  const add = (name, geo) => {
    parts.push(geo);
    return geo;
  };
  add('palm', palmShell());

  // guard: the ring of the trigger guard seen from the palm
  {
    const xs = [];
    for (let v = 0; v <= 30; v++) xs.push(-1 + v / 15);
    add('guard', gridGeometry(xs, UV7, (v, g, x) => {
      const y = -5e-4 + v * 0.0405;
      const b = D_(y) + 0.0045 - g * 0.011;
      const m = Math.min(cm(v), cm(g));
      let A = 0;
      for (let M = 0; M < 4; M++) {
        const E = (y - OM[M].base[0]) / 0.0058;
        A += (M === 3 ? 0.8 : 1) * Math.exp(-E * E);
      }
      A = Math.min(1, A) * (1 - 0.55 * g * g);
      x.set(y, skinDepth(y, b) + (m < 0 ? (g > 0.95 ? -0.008 : -0.003) : (0.0016 + 0.006 * A) * m), b);
      const _ = m < 0 ? 0.6 : 0.85 + 1.3 * A;
      return [LV[0] * _, LV[1] * _, LV[2] * _];
    }));
  }
  for (let d = 0; d < 3; d++) add('bar', strip(0.001, -0.034 - d * 0.015, 0.023 + d * 0.0025, 0.0052, 0.0019, FV, skinDepth));
  add('seam', strip(0, -0.0225, 0.027, 0.0013, 0.0009, KF.map((d) => d * 0.8), skinDepth, null, false, UV7, [-1, 0, 1].map((d) => d * 0.9)));
  add('heelPad', strip(0.013, -0.03, 0.0135, 0.017, 0.0017, FV, padDepth, null, true));

  // fingers: the index finger may have several poses (the trigger finger); the rest use one pose each
  const index = [];
  for (let d = 0; d < 4; d++) {
    if (d === 0 && opts.indexPoses) {
      for (const pose of opts.indexPoses) index.push(fingerChain(OM[0], pose));
      continue;
    }
    add('finger' + d, fingerChain(OM[d], opts.fingers[d]));
  }
  add('thumb', thumbChain(opts.thumb));
  add('web', webGeometry(new V3(opts.thumb[0][0], opts.thumb[0][1], opts.thumb[0][2]).normalize()));

  // cuff: a ring of 24 samples per row, oriented to the forearm
  const forearm = new V3(opts.forearm[0], opts.forearm[1], opts.forearm[2]).normalize();
  const sleeve = opts.sleeve || 0.36;
  const sleeveInset = 0.022;
  const qAlign = new Q4().setFromUnitVectors(new V3(0, 0, 1), forearm);
  const qIdentity = new Q4();
  const qTmp = new Q4();
  const pivot = (p) => {
    qTmp.slerpQuaternions(qIdentity, qAlign, smooth(0.002, 0.042, p.z));
    p.z -= sleeveInset;
    p.applyQuaternion(qTmp);
    p.z += sleeveInset;
    return p;
  };
  {
    const cuffRing = new RingBuilder(24);
    const g = new V3();
    const rows = [
      [-0.0085, -0.0015, DF, 0.6], [-0.009, 0.0022, DF, 1.3], [-0.006, 0.0026, DF, 1.3], [-0.0052, 0.002, GL, 0.75],
      [0.004, 0.0014, GL, 1], [0.011, 0.0016, GL, 0.7], [0.0122, 0.003, DF, 1.2], [0.0305, 0.0032, DF, 1.2],
      [0.0317, 0.0018, GL, 0.7], [0.04, 0.002, GL, 1], [0.054, 0.0024, GL, 1], [0.058, 0.0026, KF, 0.7], [0.058, -0.004, GL, 0.4],
    ];
    for (const [y, b, m, A] of rows) {
      for (let k = 0; k < 24; k++) {
        const M = ((k + 0.5) / 24) * Math.PI * 2;
        const E = Math.sin(M);
        cuffRing.v(pivot(g.set((0.0296 + b) * spow(Math.cos(M), 0.8), (E >= 0 ? 0.0185 + b : 0.0204 + b) * spow(E, 0.8), y)), m, A);
      }
    }
    add('cuff', cuffRing.geo(true));
  }
  add('strapTab', strip(0.009, 0.0215, 0.0135, 0.0076, 0.0017, (d) => (d > 0.55 ? KF.map((v) => v * 0.75) : [9, 9, 9.6]),
    (d) => 0.0217 * Math.pow(1 - Math.pow(Math.min(0.999, Math.abs(d / 0.0328)), 2.5), 0.4), pivot));
  add('pullTab', strip(0.003, 0.004, 0.0065, 0.0115, 0.0022, () => PC, () => 0.022, pivot, true));

  // sleeve: 24 sample angles per ring, extra samples at the seams, and a fabric ring per height
  {
    const angles = [];
    for (let z = 0; z < 24; z++) {
      angles.push(z * 15);
      if (z === 4 || z === 16) angles.push(z * 15 + 11.5);
      if (z === 5 || z === 17) angles.push(z * 15 + 3.5);
    }
    angles.sort((a, b) => a - b);
    const count = angles.length;
    const g = angles.indexOf(75);
    const x = angles.indexOf(255);
    const y = new RingBuilder(count);
    const b = new V3();
    const m = 0.04 + sleeve;
    const A = [[0.0415, 0], [0.04, 1], [0.044, 2], [0.049, 3], [0.055, 3], [0.061, 3], [0.0655, 4], [0.0685, 5]];
    const _ = [0.1415, 0.143, 0.157, 0.1582, 0.1662, 0.1674, 0.181, 0.1825];
    const M = _.slice();
    const E = Math.ceil((m - 0.074) / 0.0052);
    for (let z = 0; z <= E; z++) {
      const H = 0.074 + ((m - 0.074) * z) / E;
      if (!_.some((O) => Math.abs(O - H) < 0.0016)) M.push(H);
    }
    M.sort((a, b2) => a - b2);
    for (const z of M) A.push([z, 6]);
    let w = 0;
    for (const [z, H] of A) {
      for (let O = 0; O < count; O++) {
        const q = (angles[O] * Math.PI) / 180;
        let U, T = 1, D = E_;
        if (H === 0) { U = 0.0292; T = 0.4; }
        else if (H === 1) { U = 0.0372; T = 1.15; }
        else if (H === 2) { U = 0.0377; T = 1.1; }
        else if (H === 3) { const C = Math.cos(q * 12); U = 0.0368 + 0.0012 * C; T = 0.62 + 0.26 * C; }
        else if (H === 4) { U = 0.0356; T = 0.55; }
        else if (H === 5) { U = 0.038; T = 0.9; }
        else {
          const C = (z - 0.0685) / (m - 0.0685);
          const G = 0.0048 * Math.exp(-Math.pow((C - 0.13) / 0.11, 2));
          const j = 0.0048 * smooth(0.62, 0.85, C);
          const N = Math.pow(Math.abs(Math.sin(Math.PI * z / 0.027 + 1.7 * Math.sin(q + 0.5) + 0.8 * Math.sin(2 * q + 1.3))), 0.6) * 2 - 1.25;
          const Q = Math.pow(Math.abs(Math.sin(Math.PI * z / 0.034 + 1.9 * Math.sin(q - 0.8) + 0.7 * Math.sin(2 * q))), 0.6) * 2 - 1.25;
          const K = Math.sin(z * 40 + 2 * Math.sin(q * 2 + 1)) + 0.6 * Math.sin(3 * q + z * 25);
          U = 0.0405 + 0.012 * Math.pow(C, 0.85) + 0.0025 * Math.exp(-Math.pow((z - 0.082) / 0.012, 2)) + G * N + j * Q + 0.0016 * K;
          T = 0.78 + 0.26 * smooth(-1.1, 0.5, (G * N + j * Q) / (G + j + 8e-4)) + 0.04 * K;
          const ie = hash1(w);
          if (z > 0.1575 && z < 0.167) { D = GC; T *= 0.85 + 0.25 * ie; }
          else if (z > 0.1425 && z < 0.1815) { D = MC; T *= 0.78 + 0.3 * ie; }
        }
        if (H > 0) {
          if (O === g || O === x) { U += 0.0019; T *= 1.3; }
          else if (Math.abs(O - g) === 1 || Math.abs(O - x) === 1) T *= 0.52;
        }
        b.set(Math.cos(q) * U, Math.sin(q) * U * 0.84, z);
        y.v(b, D, T);
        w++;
      }
    }
    for (let z = 0; z < count; z++) y.v(b.set(0, 0, m + 0.006), E_, 0.3);
    y.collapse();
    const S = y.geo(true);
    S.applyMatrix4(new M4().makeTranslation(0, 0, sleeveInset).multiply(new M4().makeRotationFromQuaternion(qAlign)).multiply(new M4().makeTranslation(0, 0, -sleeveInset)));
    add('sleeve', S);
  }

  const out = {
    fabric: mergeAll(parts),
    rubber: null,
    index: index.length ? index : null,
    knuckle: OM[0].base.slice(),
  };
  if (opts.mirror) {
    mirrorX(out.fabric);
    if (out.index) out.index.forEach(mirrorX);
    out.knuckle[0] *= -1;
  }
  return out;
}
