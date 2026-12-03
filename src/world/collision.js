// Collision world: static axis-aligned boxes in a uniform XZ grid.
// Provides overlap queries (character movement) and ray casts (bullets, line of sight).
export const F_NOBULLET = 1;

export class World {
  constructor(minX, minZ, maxX, maxZ, cell = 4) {
    this.minX = minX;
    this.minZ = minZ;
    this.cell = cell;
    this.w = Math.ceil((maxX - minX) / cell);
    this.h = Math.ceil((maxZ - minZ) / cell);
    this.cells = new Array(this.w * this.h);
    for (let i = 0; i < this.cells.length; i++) this.cells[i] = [];
    this.boxes = [];
    this.stamp = 0;
  }

  addBox(x0, y0, z0, x1, y1, z1, surf = 'concrete', flags = 0) {
    const b = { x0, y0, z0, x1, y1, z1, surf, flags, q: 0, r: 0 };
    this.boxes.push(b);
    const c = this.cell;
    const cx0 = Math.max(0, Math.min(this.w - 1, Math.floor((x0 - this.minX) / c)));
    const cx1 = Math.max(0, Math.min(this.w - 1, Math.floor((x1 - this.minX) / c)));
    const cz0 = Math.max(0, Math.min(this.h - 1, Math.floor((z0 - this.minZ) / c)));
    const cz1 = Math.max(0, Math.min(this.h - 1, Math.floor((z1 - this.minZ) / c)));
    for (let cz = cz0; cz <= cz1; cz++) for (let cx = cx0; cx <= cx1; cx++) this.cells[cz * this.w + cx].push(b);
    return b;
  }

  /** Collect boxes whose XZ extent overlaps the rectangle into `out`. */
  query(x0, z0, x1, z1, out) {
    out.length = 0;
    const c = this.cell;
    const stamp = ++this.stamp;
    const cx0 = Math.max(0, Math.min(this.w - 1, Math.floor((x0 - this.minX) / c)));
    const cx1 = Math.max(0, Math.min(this.w - 1, Math.floor((x1 - this.minX) / c)));
    const cz0 = Math.max(0, Math.min(this.h - 1, Math.floor((z0 - this.minZ) / c)));
    const cz1 = Math.max(0, Math.min(this.h - 1, Math.floor((z1 - this.minZ) / c)));
    for (let cz = cz0; cz <= cz1; cz++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const list = this.cells[cz * this.w + cx];
        for (let i = 0; i < list.length; i++) {
          const b = list[i];
          if (b.q === stamp) continue;
          b.q = stamp;
          if (b.x1 > x0 && b.x0 < x1 && b.z1 > z0 && b.z0 < z1) out.push(b);
        }
      }
    }
    return out;
  }

  /** True if any box overlaps the given AABB. */
  overlaps(x0, y0, z0, x1, y1, z1) {
    const list = this.query(x0, z0, x1, z1, _tmp);
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (b.y1 > y0 && b.y0 < y1) return true;
    }
    return false;
  }

  /** Collider with the highest top under (x,z) that is not above `maxTop` (null = bare ground). */
  floorBox(x, z, maxTop = 0.6) {
    const c = this.cell;
    const cx = Math.floor((x - this.minX) / c);
    const cz = Math.floor((z - this.minZ) / c);
    if (cx < 0 || cz < 0 || cx >= this.w || cz >= this.h) return null;
    const list = this.cells[cz * this.w + cx];
    let best = null;
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1 && b.y1 <= maxTop && (!best || b.y1 > best.y1)) best = b;
    }
    return best;
  }

  floorAt(x, z, maxTop = 0.6) {
    const b = this.floorBox(x, z, maxTop);
    return b ? b.y1 : 0;
  }

  /**
   * Ray cast against every box except those flagged F_NOBULLET.
   * (dx,dy,dz) must be normalised. Fills hit = {t, box, nx, ny, nz} and returns true on a hit.
   */
  raycast(ox, oy, oz, dx, dy, dz, maxDist, hit) {
    const c = this.cell;
    const stamp = ++this.stamp;
    let best = maxDist;
    let bestBox = null;
    let bAxis = 0;
    let bSign = 0;
    let cx = Math.floor((ox - this.minX) / c);
    let cz = Math.floor((oz - this.minZ) / c);
    const stepX = dx > 0 ? 1 : -1;
    const stepZ = dz > 0 ? 1 : -1;
    const tDX = dx !== 0 ? Math.abs(c / dx) : Infinity;
    const tDZ = dz !== 0 ? Math.abs(c / dz) : Infinity;
    let tMX = dx !== 0 ? ((cx + (dx > 0 ? 1 : 0)) * c + this.minX - ox) / dx : Infinity;
    let tMZ = dz !== 0 ? ((cz + (dz > 0 ? 1 : 0)) * c + this.minZ - oz) / dz : Infinity;
    for (let guard = 0; guard < 256; guard++) {
      if (cx >= 0 && cz >= 0 && cx < this.w && cz < this.h) {
        const list = this.cells[cz * this.w + cx];
        for (let i = 0; i < list.length; i++) {
          const b = list[i];
          if (b.r === stamp) continue;
          b.r = stamp;
          if (b.flags & F_NOBULLET) continue;
          // slab test
          let tmin = -Infinity;
          let tmax = Infinity;
          let axis = -1;
          let sign = 0;
          if (dx !== 0) {
            let t1 = (b.x0 - ox) / dx;
            let t2 = (b.x1 - ox) / dx;
            let s = -1;
            if (t1 > t2) {
              const t = t1;
              t1 = t2;
              t2 = t;
              s = 1;
            }
            if (t1 > tmin) {
              tmin = t1;
              axis = 0;
              sign = s;
            }
            if (t2 < tmax) tmax = t2;
          } else if (ox < b.x0 || ox > b.x1) continue;
          if (dy !== 0) {
            let t1 = (b.y0 - oy) / dy;
            let t2 = (b.y1 - oy) / dy;
            let s = -1;
            if (t1 > t2) {
              const t = t1;
              t1 = t2;
              t2 = t;
              s = 1;
            }
            if (t1 > tmin) {
              tmin = t1;
              axis = 1;
              sign = s;
            }
            if (t2 < tmax) tmax = t2;
          } else if (oy < b.y0 || oy > b.y1) continue;
          if (dz !== 0) {
            let t1 = (b.z0 - oz) / dz;
            let t2 = (b.z1 - oz) / dz;
            let s = -1;
            if (t1 > t2) {
              const t = t1;
              t1 = t2;
              t2 = t;
              s = 1;
            }
            if (t1 > tmin) {
              tmin = t1;
              axis = 2;
              sign = s;
            }
            if (t2 < tmax) tmax = t2;
          } else if (oz < b.z0 || oz > b.z1) continue;
          if (tmin > tmax || tmin < 0 || tmin >= best) continue;
          best = tmin;
          bestBox = b;
          bAxis = axis;
          bSign = sign;
        }
      }
      const tNext = tMX < tMZ ? tMX : tMZ;
      if (best <= tNext || tNext > maxDist) break;
      if (tMX < tMZ) {
        cx += stepX;
        tMX += tDX;
      } else {
        cz += stepZ;
        tMZ += tDZ;
      }
    }
    if (!bestBox) return false;
    if (hit) {
      hit.t = best;
      hit.box = bestBox;
      hit.nx = bAxis === 0 ? bSign : 0;
      hit.ny = bAxis === 1 ? bSign : 0;
      hit.nz = bAxis === 2 ? bSign : 0;
    }
    return true;
  }

  /** True if something solid lies between the two points. */
  blocked(ax, ay, az, bx, by, bz) {
    let dx = bx - ax;
    let dy = by - ay;
    let dz = bz - az;
    const d = Math.hypot(dx, dy, dz);
    if (d < 1e-4) return false;
    dx /= d;
    dy /= d;
    dz /= d;
    return this.raycast(ax, ay, az, dx, dy, dz, d - 0.02, null);
  }
}

const _tmp = [];
