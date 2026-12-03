// GeoBuilder: accumulates boxes / cylinders / arbitrary geometry into ONE merged BufferGeometry
// (position, normal, uv, vertex colour) so the whole static world renders in a handful of draw calls.
import * as THREE from 'three';

const WHITE = [1, 1, 1];
const _m = new THREE.Matrix4();
const _nm = new THREE.Matrix3();
const _e = new THREE.Euler();
const _q = new THREE.Quaternion();
const _one = new THREE.Vector3(1, 1, 1);
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _ico = new Map();

// normal, u tangent, v tangent, (uDim, vDim) as functions of (w,h,d)
const FACES = [
  [1, 0, 0, 0, 0, -1, 0, 1, 0],
  [-1, 0, 0, 0, 0, 1, 0, 1, 0],
  [0, 1, 0, 1, 0, 0, 0, 0, -1],
  [0, -1, 0, 1, 0, 0, 0, 0, 1],
  [0, 0, 1, 1, 0, 0, 0, 1, 0],
  [0, 0, -1, -1, 0, 0, 0, 1, 0],
];

export class GeoBuilder {
  constructor() {
    this.p = [];
    this.n = [];
    this.uv = [];
    this.c = [];
    this.i = [];
    this.count = 0;
  }

  get empty() {
    return this.count === 0;
  }

  _v(x, y, z, nx, ny, nz, u, v, c, k) {
    this.p.push(x, y, z);
    this.n.push(nx, ny, nz);
    this.uv.push(u, v);
    this.c.push(c[0] * k, c[1] * k, c[2] * k);
    return this.count++;
  }

  /**
   * Box centred at (cx,cy,cz), full size (w,h,d).
   * o: { color, tile (metres per texture repeat), rx, ry, rz, ao (darken bottom verts), noTop, noBottom, uvOff:[u,v] }
   */
  box(cx, cy, cz, w, h, d, o = {}) {
    const col = o.color || WHITE;
    const tile = o.tile || 2;
    const hx = w / 2;
    const hy = h / 2;
    const hz = d / 2;
    const ao = o.ao === undefined ? 1 : o.ao;
    const ou = o.uvOff ? o.uvOff[0] : (cx * 0.37 + cz * 0.71) % 1;
    const ov = o.uvOff ? o.uvOff[1] : (cy * 0.53 + cx * 0.19) % 1;
    const rot = o.rx || o.ry || o.rz;
    let m = null;
    if (rot) {
      _e.set(o.rx || 0, o.ry || 0, o.rz || 0, 'YXZ');
      m = _m.makeRotationFromEuler(_e);
    }
    for (let f = 0; f < 6; f++) {
      if ((f === 2 && o.noTop) || (f === 3 && o.noBottom)) continue;
      const F = FACES[f];
      const nx = F[0];
      const ny = F[1];
      const nz = F[2];
      const ux = F[3];
      const uy = F[4];
      const uz = F[5];
      const vx = F[6];
      const vy = F[7];
      const vz = F[8];
      const hn = Math.abs(nx) * hx + Math.abs(ny) * hy + Math.abs(nz) * hz;
      const hu = Math.abs(ux) * hx + Math.abs(uy) * hy + Math.abs(uz) * hz;
      const hv = Math.abs(vx) * hx + Math.abs(vy) * hy + Math.abs(vz) * hz;
      // corners: a(-u,-v) b(+u,-v) c(+u,+v) d(-u,+v)
      const base = this.count;
      for (let k = 0; k < 4; k++) {
        const su = k === 1 || k === 2 ? 1 : -1;
        const sv = k >= 2 ? 1 : -1;
        const lx = nx * hn + ux * hu * su + vx * hv * sv;
        const ly = ny * hn + uy * hu * su + vy * hv * sv;
        const lz = nz * hn + uz * hu * su + vz * hv * sv;
        let x = lx;
        let y = ly;
        let z = lz;
        let ax = nx;
        let ay = ny;
        let az = nz;
        if (m) {
          _p.set(lx, ly, lz).applyMatrix4(m);
          x = _p.x;
          y = _p.y;
          z = _p.z;
          _p.set(ax, ay, az).applyMatrix4(m);
          ax = _p.x;
          ay = _p.y;
          az = _p.z;
        }
        // unrotated boxes use world position so neighbouring pieces line up seamlessly
        const ux_ = m ? lx : cx + lx;
        const uy_ = m ? ly : cy + ly;
        const uz_ = m ? lz : cz + lz;
        const u = (ux_ * Math.abs(ux) + uy_ * Math.abs(uy) + uz_ * Math.abs(uz)) / tile + ou;
        const v = (ux_ * Math.abs(vx) + uy_ * Math.abs(vy) + uz_ * Math.abs(vz)) / tile + ov;
        const dark = ly < 0 && ny === 0 ? ao : 1;
        this._v(cx + x, cy + y, cz + z, ax, ay, az, u, v, col, dark);
      }
      this.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    return this;
  }

  /** Triangle with automatic winding (outward = along the averaged vertex normals). */
  _tri(a, b, c) {
    const p = this.p;
    const n = this.n;
    const ax = p[a * 3];
    const ay = p[a * 3 + 1];
    const az = p[a * 3 + 2];
    const ux = p[b * 3] - ax;
    const uy = p[b * 3 + 1] - ay;
    const uz = p[b * 3 + 2] - az;
    const vx = p[c * 3] - ax;
    const vy = p[c * 3 + 1] - ay;
    const vz = p[c * 3 + 2] - az;
    const gx = uy * vz - uz * vy;
    const gy = uz * vx - ux * vz;
    const gz = ux * vy - uy * vx;
    const sx = n[a * 3] + n[b * 3] + n[c * 3];
    const sy = n[a * 3 + 1] + n[b * 3 + 1] + n[c * 3 + 1];
    const sz = n[a * 3 + 2] + n[b * 3 + 2] + n[c * 3 + 2];
    if (gx * sx + gy * sy + gz * sz >= 0) this.i.push(a, b, c);
    else this.i.push(a, c, b);
  }

  _quad(a, b, c, d) {
    this._tri(a, b, c);
    this._tri(a, c, d);
  }

  /**
   * Box with chamfered edges: the faces stay flat, every edge and corner gets a small bevel whose
   * normals blend between the neighbouring faces, so edges catch a highlight instead of looking razor sharp.
   * o: same as box() plus bevel (metres; default 10 % of the smallest side, at most 1.5 cm).
   */
  rbox(cx, cy, cz, w, h, d, o = {}) {
    const col = o.color || WHITE;
    const tile = o.tile || 2;
    const H = [w / 2, h / 2, d / 2];
    const b = Math.min(o.bevel === undefined ? Math.min(0.015, Math.max(0.0006, 0.1 * Math.min(w, h, d))) : o.bevel, Math.min(H[0], H[1], H[2]) * 0.9);
    const ao = o.ao === undefined ? 1 : o.ao;
    const ou = o.uvOff ? o.uvOff[0] : (cx * 0.37 + cz * 0.71) % 1;
    const ov = o.uvOff ? o.uvOff[1] : (cy * 0.53 + cx * 0.19) % 1;
    let m = null;
    if (o.rx || o.ry || o.rz) {
      _e.set(o.rx || 0, o.ry || 0, o.rz || 0, 'YXZ');
      m = _m.makeRotationFromEuler(_e);
    }
    const put = (P, N, f) => {
      let x = P[0];
      let y = P[1];
      let z = P[2];
      let ax = N[0];
      let ay = N[1];
      let az = N[2];
      if (m) {
        _p.set(x, y, z).applyMatrix4(m);
        x = _p.x;
        y = _p.y;
        z = _p.z;
        _p.set(ax, ay, az).applyMatrix4(m);
        ax = _p.x;
        ay = _p.y;
        az = _p.z;
      }
      const F = FACES[f];
      const ux_ = m ? P[0] : cx + P[0];
      const uy_ = m ? P[1] : cy + P[1];
      const uz_ = m ? P[2] : cz + P[2];
      const u = (ux_ * Math.abs(F[3]) + uy_ * Math.abs(F[4]) + uz_ * Math.abs(F[5])) / tile + ou;
      const v = (ux_ * Math.abs(F[6]) + uy_ * Math.abs(F[7]) + uz_ * Math.abs(F[8])) / tile + ov;
      return this._v(cx + x, cy + y, cz + z, ax, ay, az, u, v, col, P[1] < 0 && N[1] === 0 ? ao : 1);
    };
    // flat faces, inset by the bevel
    for (let f = 0; f < 6; f++) {
      if ((f === 2 && o.noTop) || (f === 3 && o.noBottom)) continue;
      const F = FACES[f];
      const hn = Math.abs(F[0]) * H[0] + Math.abs(F[1]) * H[1] + Math.abs(F[2]) * H[2];
      const hu = Math.abs(F[3]) * H[0] + Math.abs(F[4]) * H[1] + Math.abs(F[5]) * H[2] - b;
      const hv = Math.abs(F[6]) * H[0] + Math.abs(F[7]) * H[1] + Math.abs(F[8]) * H[2] - b;
      const base = this.count;
      for (let k = 0; k < 4; k++) {
        const su = k === 1 || k === 2 ? 1 : -1;
        const sv = k >= 2 ? 1 : -1;
        put(
          [F[0] * hn + F[3] * hu * su + F[6] * hv * sv, F[1] * hn + F[4] * hu * su + F[7] * hv * sv, F[2] * hn + F[5] * hu * su + F[8] * hv * sv],
          [F[0], F[1], F[2]],
          f,
        );
      }
      this.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    // bevel strips along the twelve edges
    for (let a = 0; a < 3; a++) {
      const p = (a + 1) % 3;
      const q = (a + 2) % 3;
      for (const sp of [-1, 1]) {
        for (const sq of [-1, 1]) {
          const ha = H[a] - b;
          const P0 = [0, 0, 0];
          const P1 = [0, 0, 0];
          const Q0 = [0, 0, 0];
          const Q1 = [0, 0, 0];
          P0[a] = -ha;
          P0[p] = sp * H[p];
          P0[q] = sq * (H[q] - b);
          P1[a] = ha;
          P1[p] = sp * H[p];
          P1[q] = sq * (H[q] - b);
          Q0[a] = -ha;
          Q0[p] = sp * (H[p] - b);
          Q0[q] = sq * H[q];
          Q1[a] = ha;
          Q1[p] = sp * (H[p] - b);
          Q1[q] = sq * H[q];
          const nP = [0, 0, 0];
          nP[p] = sp;
          const nQ = [0, 0, 0];
          nQ[q] = sq;
          const fp = p * 2 + (sp > 0 ? 0 : 1);
          const fq = q * 2 + (sq > 0 ? 0 : 1);
          this._quad(put(P0, nP, fp), put(P1, nP, fp), put(Q1, nQ, fq), put(Q0, nQ, fq));
        }
      }
    }
    // corner triangles
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        for (const sz of [-1, 1]) {
          this._tri(
            put([sx * H[0], sy * (H[1] - b), sz * (H[2] - b)], [sx, 0, 0], sx > 0 ? 0 : 1),
            put([sx * (H[0] - b), sy * H[1], sz * (H[2] - b)], [0, sy, 0], sy > 0 ? 2 : 3),
            put([sx * (H[0] - b), sy * (H[1] - b), sz * H[2]], [0, 0, sz], sz > 0 ? 4 : 5),
          );
        }
      }
    }
    return this;
  }

  /** Axis-aligned box from min/max corners. */
  boxB(x0, y0, z0, x1, y1, z1, o) {
    return this.box((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, o);
  }

  /** Tapered box: bottom (w0 x d0) at y0, top (w1 x d1) at y0+h. Flat shaded. */
  frustum(cx, y0, cz, w0, d0, w1, d1, h, o = {}) {
    const col = o.color || WHITE;
    const tile = o.tile || 2;
    const ry = o.ry || 0;
    const c = Math.cos(ry);
    const s = Math.sin(ry);
    const P = (x, y, z) => [cx + x * c + z * s, y, cz - x * s + z * c];
    const b = [P(-w0 / 2, y0, -d0 / 2), P(w0 / 2, y0, -d0 / 2), P(w0 / 2, y0, d0 / 2), P(-w0 / 2, y0, d0 / 2)];
    const t = [P(-w1 / 2, y0 + h, -d1 / 2), P(w1 / 2, y0 + h, -d1 / 2), P(w1 / 2, y0 + h, d1 / 2), P(-w1 / 2, y0 + h, d1 / 2)];
    const quad = (q, U, V) => {
      const e1 = [q[1][0] - q[0][0], q[1][1] - q[0][1], q[1][2] - q[0][2]];
      const e2 = [q[3][0] - q[0][0], q[3][1] - q[0][1], q[3][2] - q[0][2]];
      let nx = e1[1] * e2[2] - e1[2] * e2[1];
      let ny = e1[2] * e2[0] - e1[0] * e2[2];
      let nz = e1[0] * e2[1] - e1[1] * e2[0];
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l;
      ny /= l;
      nz /= l;
      const uv = [
        [0, 0],
        [U / tile, 0],
        [U / tile, V / tile],
        [0, V / tile],
      ];
      const base = this.count;
      for (let k = 0; k < 4; k++) this._v(q[k][0], q[k][1], q[k][2], nx, ny, nz, uv[k][0], uv[k][1], col, 1);
      this.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };
    quad([b[3], b[2], t[2], t[3]], w0, h); // +z
    quad([b[1], b[0], t[0], t[1]], w0, h); // -z
    quad([b[2], b[1], t[1], t[2]], d0, h); // +x
    quad([b[0], b[3], t[3], t[0]], d0, h); // -x
    if (!o.noTop) quad([t[3], t[2], t[1], t[0]], w1, d1);
    if (!o.noBottom) quad([b[0], b[1], b[2], b[3]], w0, d0);
    return this;
  }

  /** Cylinder / cone centred at (cx,cy,cz), axis along local Y. r0 bottom radius, r1 top radius. */
  cyl(cx, cy, cz, r0, r1, h, o = {}) {
    const col = o.color || WHITE;
    const seg = o.seg || 12;
    const tile = o.tile || 2;
    const rot = o.rx || o.ry || o.rz;
    let m = null;
    if (rot) {
      _e.set(o.rx || 0, o.ry || 0, o.rz || 0, 'YXZ');
      m = _m.makeRotationFromEuler(_e);
    }
    const slope = (r0 - r1) / h;
    const nl = Math.hypot(1, slope);
    const circ = Math.PI * (r0 + r1);
    const base = this.count;
    const put = (x, y, z, nx, ny, nz, u, v) => {
      if (m) {
        _p.set(x, y, z).applyMatrix4(m);
        x = _p.x;
        y = _p.y;
        z = _p.z;
        _p.set(nx, ny, nz).applyMatrix4(m);
        nx = _p.x;
        ny = _p.y;
        nz = _p.z;
      }
      return this._v(cx + x, cy + y, cz + z, nx, ny, nz, u, v, col, 1);
    };
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      put(r0 * ca, -h / 2, r0 * sa, ca / nl, slope / nl, sa / nl, (i / seg) * (circ / tile), 0);
      put(r1 * ca, h / 2, r1 * sa, ca / nl, slope / nl, sa / nl, (i / seg) * (circ / tile), h / tile);
    }
    for (let i = 0; i < seg; i++) {
      const a = base + i * 2;
      this.i.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
    if (o.caps !== false) {
      for (const top of [true, false]) {
        if (top ? o.noTop : o.noBottom) continue;
        const r = top ? r1 : r0;
        if (r < 1e-4) continue;
        const y = top ? h / 2 : -h / 2;
        const ny = top ? 1 : -1;
        const c0 = put(0, y, 0, 0, ny, 0, 0.5, 0.5);
        const ring = this.count;
        for (let i = 0; i <= seg; i++) {
          const a = (i / seg) * Math.PI * 2;
          put(r * Math.cos(a), y, r * Math.sin(a), 0, ny, 0, 0.5 + (r * Math.cos(a)) / tile, 0.5 + (r * Math.sin(a)) / tile);
        }
        for (let i = 0; i < seg; i++) {
          if (top) this.i.push(c0, ring + i + 1, ring + i);
          else this.i.push(c0, ring + i, ring + i + 1);
        }
      }
    }
    return this;
  }

  /** Ellipsoid built from an icosphere. */
  sphere(cx, cy, cz, rx, ry, rz, o = {}) {
    const detail = o.detail === undefined ? 1 : o.detail;
    let g = _ico.get(detail);
    if (!g) {
      g = new THREE.IcosahedronGeometry(1, detail);
      _ico.set(detail, g);
    }
    _m.compose(_p.set(cx, cy, cz), _q.identity(), _s.set(rx, ry, rz));
    return this.add(g, _m, o.color, o.uvScale || 1);
  }

  /** Merge any BufferGeometry with a transform. */
  add(geometry, matrix, color = WHITE, uvScale = 1) {
    const pos = geometry.attributes.position;
    const nor = geometry.attributes.normal;
    const uv = geometry.attributes.uv;
    _nm.getNormalMatrix(matrix);
    const base = this.count;
    for (let i = 0; i < pos.count; i++) {
      _p.fromBufferAttribute(pos, i).applyMatrix4(matrix);
      _s.fromBufferAttribute(nor, i).applyMatrix3(_nm).normalize();
      this._v(_p.x, _p.y, _p.z, _s.x, _s.y, _s.z, uv ? uv.getX(i) * uvScale : 0, uv ? uv.getY(i) * uvScale : 0, color, 1);
    }
    if (geometry.index) {
      const idx = geometry.index;
      for (let i = 0; i < idx.count; i++) this.i.push(base + idx.getX(i));
    } else {
      for (let i = 0; i < pos.count; i++) this.i.push(base + i);
    }
    return this;
  }

  /**
   * Ribbon along `pts` ([x,y,z]...), half-width from `widths[i]`, facing `side` ([x,y,z] cross direction).
   * UV: u across (0..1), v along (0..1). Used for palm fronds and cloth.
   */
  strip(pts, widths, side, o = {}) {
    const col = o.color || WHITE;
    const n = pts.length;
    const base = this.count;
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(n - 1, i + 1)];
      let tx = b[0] - a[0];
      let ty = b[1] - a[1];
      let tz = b[2] - a[2];
      const tl = Math.hypot(tx, ty, tz) || 1;
      tx /= tl;
      ty /= tl;
      tz /= tl;
      // side vector = tangent x side
      let sx = ty * side[2] - tz * side[1];
      let sy = tz * side[0] - tx * side[2];
      let sz = tx * side[1] - ty * side[0];
      const sl = Math.hypot(sx, sy, sz) || 1;
      const w = widths[i] / sl;
      sx *= w;
      sy *= w;
      sz *= w;
      const nx = (sy * tz - sz * ty) / w;
      const ny = (sz * tx - sx * tz) / w;
      const nz = (sx * ty - sy * tx) / w;
      const v = i / (n - 1);
      this._v(pts[i][0] - sx, pts[i][1] - sy, pts[i][2] - sz, nx, ny, nz, 0, v, col, 1);
      this._v(pts[i][0] + sx, pts[i][1] + sy, pts[i][2] + sz, nx, ny, nz, 1, v, col, 1);
    }
    for (let i = 0; i < n - 1; i++) {
      const a = base + i * 2;
      this.i.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
    return this;
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

/** Helper: build a matrix from position / euler / scale. */
export function xform(x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  _e.set(rx, ry, rz, 'YXZ');
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(_e), new THREE.Vector3(sx, sy, sz));
}
