// Navigation grid for the bots: a 2D occupancy grid derived from the collision boxes,
// A* with a binary heap, and greedy path smoothing.
import { hash2 } from '../engine/util.js';

export class NavGrid {
  constructor(world, bounds, cell = 0.5, radius = 0.38) {
    this.cell = cell;
    this.minX = bounds.minX;
    this.minZ = bounds.minZ;
    this.w = Math.ceil((bounds.maxX - bounds.minX) / cell);
    this.h = Math.ceil((bounds.maxZ - bounds.minZ) / cell);
    const n = this.w * this.h;
    this.walk = new Uint8Array(n);
    this.g = new Float32Array(n);
    this.parent = new Int32Array(n);
    this.seen = new Uint32Array(n);
    this.closed = new Uint32Array(n);
    this.stamp = 0;
    this.heapI = new Int32Array(n * 2);
    this.heapF = new Float32Array(n * 2);
    this.noise = new Float32Array(n);
    for (let cz = 0; cz < this.h; cz++) {
      for (let cx = 0; cx < this.w; cx++) {
        const x = this.minX + (cx + 0.5) * cell;
        const z = this.minZ + (cz + 0.5) * cell;
        const i = cz * this.w + cx;
        this.walk[i] = world.overlaps(x - radius, 0.5, z - radius, x + radius, 1.7, z + radius) ? 0 : 1;
        this.noise[i] = hash2(cx, cz, 5) * 0.5;
      }
    }
  }

  index(x, z) {
    const cx = Math.floor((x - this.minX) / this.cell);
    const cz = Math.floor((z - this.minZ) / this.cell);
    if (cx < 0 || cz < 0 || cx >= this.w || cz >= this.h) return -1;
    return cz * this.w + cx;
  }

  cx(i) {
    return this.minX + ((i % this.w) + 0.5) * this.cell;
  }

  cz(i) {
    return this.minZ + (Math.floor(i / this.w) + 0.5) * this.cell;
  }

  isWalkable(x, z) {
    const i = this.index(x, z);
    return i >= 0 && this.walk[i] === 1;
  }

  /** Nearest walkable cell index within maxR cells, or -1. */
  nearest(x, z, maxR = 8) {
    const i0 = this.index(x, z);
    if (i0 >= 0 && this.walk[i0]) return i0;
    const cx0 = Math.floor((x - this.minX) / this.cell);
    const cz0 = Math.floor((z - this.minZ) / this.cell);
    let best = -1;
    let bd = Infinity;
    for (let r = 1; r <= maxR; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const cx = cx0 + dx;
          const cz = cz0 + dz;
          if (cx < 0 || cz < 0 || cx >= this.w || cz >= this.h) continue;
          const i = cz * this.w + cx;
          if (!this.walk[i]) continue;
          const d = dx * dx + dz * dz;
          if (d < bd) {
            bd = d;
            best = i;
          }
        }
      }
      if (best >= 0) return best;
    }
    return -1;
  }

  /** Straight segment stays on walkable cells? */
  lineWalkable(x0, z0, x1, z1) {
    const d = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.ceil(d / (this.cell * 0.5)));
    for (let s = 0; s <= n; s++) {
      const t = s / n;
      if (!this.isWalkable(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t)) return false;
    }
    return true;
  }

  /** A* path. Returns an array of {x,z} waypoints (excluding the start) or null. */
  findPath(sx, sz, tx, tz, maxExpand = 14000) {
    const start = this.nearest(sx, sz, 6);
    const goal = this.nearest(tx, tz, 10);
    if (start < 0 || goal < 0) return null;
    if (start === goal) return [{ x: tx, z: tz }];
    const w = this.w;
    const h = this.h;
    const stamp = ++this.stamp;
    const { g, parent, seen, closed, walk, noise, heapI, heapF } = this;
    const gx = goal % w;
    const gz = Math.floor(goal / w);
    const hfun = (i) => {
      const dx = Math.abs((i % w) - gx);
      const dz = Math.abs(Math.floor(i / w) - gz);
      return dx > dz ? dx + 0.4142 * dz : dz + 0.4142 * dx;
    };
    let hn = 0;
    const push = (i, f) => {
      let k = hn++;
      while (k > 0) {
        const p = (k - 1) >> 1;
        if (heapF[p] <= f) break;
        heapI[k] = heapI[p];
        heapF[k] = heapF[p];
        k = p;
      }
      heapI[k] = i;
      heapF[k] = f;
    };
    const pop = () => {
      const top = heapI[0];
      hn--;
      if (hn > 0) {
        const li = heapI[hn];
        const lf = heapF[hn];
        let k = 0;
        for (;;) {
          let c = k * 2 + 1;
          if (c >= hn) break;
          if (c + 1 < hn && heapF[c + 1] < heapF[c]) c++;
          if (heapF[c] >= lf) break;
          heapI[k] = heapI[c];
          heapF[k] = heapF[c];
          k = c;
        }
        heapI[k] = li;
        heapF[k] = lf;
      }
      return top;
    };
    g[start] = 0;
    parent[start] = -1;
    seen[start] = stamp;
    push(start, hfun(start));
    let expanded = 0;
    let found = false;
    while (hn > 0 && expanded < maxExpand) {
      const cur = pop();
      if (closed[cur] === stamp) continue;
      closed[cur] = stamp;
      expanded++;
      if (cur === goal) {
        found = true;
        break;
      }
      const cxi = cur % w;
      const czi = Math.floor(cur / w);
      for (let dz = -1; dz <= 1; dz++) {
        const nz = czi + dz;
        if (nz < 0 || nz >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dz === 0) continue;
          const nx = cxi + dx;
          if (nx < 0 || nx >= w) continue;
          const ni = nz * w + nx;
          if (!walk[ni] || closed[ni] === stamp) continue;
          if (dx !== 0 && dz !== 0 && (!walk[czi * w + nx] || !walk[nz * w + cxi])) continue;
          const ng = g[cur] + (dx !== 0 && dz !== 0 ? 1.4142 : 1) + noise[ni];
          if (seen[ni] !== stamp || ng < g[ni]) {
            g[ni] = ng;
            parent[ni] = cur;
            seen[ni] = stamp;
            if (hn < heapI.length - 1) push(ni, ng + hfun(ni));
          }
        }
      }
    }
    if (!found) return null;
    const cells = [];
    for (let i = goal; i !== -1; i = parent[i]) cells.push(i);
    cells.reverse();
    // string pulling
    const pts = cells.map((i) => ({ x: this.cx(i), z: this.cz(i) }));
    pts[pts.length - 1] = this.isWalkable(tx, tz) ? { x: tx, z: tz } : pts[pts.length - 1];
    const out = [];
    let a = 0;
    while (a < pts.length - 1) {
      let b = Math.min(pts.length - 1, a + 48);
      while (b > a + 1 && !this.lineWalkable(pts[a].x, pts[a].z, pts[b].x, pts[b].z)) b--;
      out.push(pts[b]);
      a = b;
    }
    return out;
  }
}
