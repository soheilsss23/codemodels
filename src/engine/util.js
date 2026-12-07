// Small math / random / noise helpers shared by every subsystem.
import * as THREE from 'three';

export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const saturate = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, v) => {
  const t = saturate((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Frame-rate independent exponential approach. */
export const damp = (a, b, lambda, dt) => a + (b - a) * (1 - Math.exp(-lambda * dt));
export const wrapAngle = (a) => {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  return a - Math.PI;
};
export const angleDelta = (from, to) => wrapAngle(to - from);
export const dampAngle = (a, b, lambda, dt) => a + angleDelta(a, b) * (1 - Math.exp(-lambda * dt));
export const easeOutCubic = (t) => 1 - Math.pow(1 - saturate(t), 3);
export const easeInOut = (t) => {
  t = saturate(t);
  return t * t * (3 - 2 * t);
};

/** Piecewise keyframe track: keys = [[t, v], ...] sorted by t, smooth-stepped between keys. */
export function kf(t, keys) {
  const n = keys.length;
  if (t <= keys[0][0]) return keys[0][1];
  if (t >= keys[n - 1][0]) return keys[n - 1][1];
  for (let i = 1; i < n; i++) {
    if (t <= keys[i][0]) {
      const a = keys[i - 1];
      const b = keys[i];
      return lerp(a[1], b[1], easeInOut((t - a[0]) / (b[0] - a[0])));
    }
  }
  return keys[n - 1][1];
}

/** Deterministic PRNG. */
export class RNG {
  constructor(seed = 1) {
    this.s = seed >>> 0;
  }
  next() {
    let t = (this.s += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a, b) {
    return a + (b - a) * this.next();
  }
  int(a, b) {
    return Math.floor(this.range(a, b + 1));
  }
  pick(arr) {
    return arr[Math.floor(this.next() * arr.length)];
  }
  chance(p) {
    return this.next() < p;
  }
  sign() {
    return this.next() < 0.5 ? -1 : 1;
  }
  /** Approximate standard normal. */
  gauss() {
    return (this.next() + this.next() + this.next() + this.next() - 2) * 1.732;
  }
}

// ---------------------------------------------------------------------------------------------
// Tileable value noise. u,v are texture-space coordinates in [0,1); the pattern repeats every
// `period` lattice cells, so any power-of-two period tiles seamlessly.
// ---------------------------------------------------------------------------------------------
const lattices = new Map();
function lattice(period, seed) {
  const key = period * 4096 + seed;
  let t = lattices.get(key);
  if (!t) {
    const rng = new RNG(period * 7919 + seed * 104729 + 13);
    t = new Float32Array(period * period);
    for (let i = 0; i < t.length; i++) t[i] = rng.next();
    lattices.set(key, t);
  }
  return t;
}

export function vnoise(x, y, period, seed = 0) {
  return vnoise2(x, y, period, period, seed);
}

/** Value noise with independent x / y periods (used for stretched grain and streaks). */
export function vnoise2(x, y, px, py, seed = 0) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const x0 = ((xi % px) + px) % px;
  const y0 = ((yi % py) + py) % py;
  const x1 = (x0 + 1) % px;
  const y1 = (y0 + 1) % py;
  const t = lattice(px, seed);
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = t[(y0 % px) * px + x0];
  const b = t[(y0 % px) * px + x1];
  const c = t[(y1 % px) * px + x0];
  const d = t[(y1 % px) * px + x1];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

export function fbm(u, v, period, octaves, seed = 0, gain = 0.5) {
  return fbm2(u, v, period, period, octaves, seed, gain);
}

export function fbm2(u, v, px, py, octaves, seed = 0, gain = 0.5) {
  let amp = 1;
  let sum = 0;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * vnoise2(u * px, v * py, px, py, seed + o * 17);
    norm += amp;
    amp *= gain;
    px *= 2;
    py *= 2;
  }
  return sum / norm;
}

export function ridged(u, v, period, octaves, seed = 0) {
  return ridged2(u, v, period, period, octaves, seed);
}

export function ridged2(u, v, px, py, octaves, seed = 0) {
  let amp = 1;
  let sum = 0;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    const n = vnoise2(u * px, v * py, px, py, seed + o * 31);
    sum += amp * (1 - Math.abs(2 * n - 1));
    norm += amp;
    amp *= 0.5;
    px *= 2;
    py *= 2;
  }
  return sum / norm;
}

const _w = { f1: 0, f2: 0, id: 0 };
/** Tileable Worley noise. Returns a shared object {f1, f2, id} (id in [0,1) per cell). */
export function worley(u, v, period, seed = 0) {
  const x = u * period;
  const y = v * period;
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  let f1 = 9;
  let f2 = 9;
  let id = 0;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const cx = xi + i;
      const cy = yi + j;
      const wx = ((cx % period) + period) % period;
      const wy = ((cy % period) + period) % period;
      const t = lattice(period, seed);
      const h1 = t[wy * period + wx];
      const h2 = t[((wy + 37) % period) * period + ((wx + 91) % period)];
      const dx = cx + h1 - x;
      const dy = cy + h2 - y;
      const d = dx * dx + dy * dy;
      if (d < f1) {
        f2 = f1;
        f1 = d;
        id = t[((wy + 11) % period) * period + ((wx + 53) % period)];
      } else if (d < f2) f2 = d;
    }
  }
  _w.f1 = Math.sqrt(f1);
  _w.f2 = Math.sqrt(f2);
  _w.id = id;
  return _w;
}

export function hash2(i, j, seed = 0) {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** sRGB hex -> linear [r,g,b] (what vertex colours expect). */
export function lin(hex, mul = 1) {
  const c = new THREE.Color(hex);
  return [c.r * mul, c.g * mul, c.b * mul];
}
export const mulc = (c, m) => [c[0] * m, c[1] * m, c[2] * m];

export const V3 = THREE.Vector3;
export const tmpV = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
export const UP = new THREE.Vector3(0, 1, 0);
