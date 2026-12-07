// Procedural texture forge. Every surface in the game is baked here at load time from tileable noise:
// albedo + tangent-space normal map (Sobel over a height field) + packed roughness/metalness map.
import * as THREE from 'three';
import { RNG, fbm, fbm2, ridged, ridged2, worley, hash2, smoothstep, saturate, lerp, TAU } from './util.js';

let maxAniso = 8;
export function setAnisotropy(a) {
  maxAniso = a;
}

function canvas(w, h = w) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function toTexture(c, { srgb = true, repeat = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = maxAniso;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  return t;
}

/** Bake one tileable PBR surface. shade(u, v, px) fills px = {h, r, g, b, rough, metal}. */
function bake(N, shade, normalStrength = 8, withOrm = true) {
  const H = new Float32Array(N * N);
  const col = new Uint8ClampedArray(N * N * 4);
  const orm = withOrm ? new Uint8ClampedArray(N * N * 4) : null;
  const px = { h: 0.5, r: 0, g: 0, b: 0, rough: 1, metal: 0 };
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      shade((x + 0.5) / N, (y + 0.5) / N, px);
      H[i] = px.h;
      col[i * 4] = px.r;
      col[i * 4 + 1] = px.g;
      col[i * 4 + 2] = px.b;
      col[i * 4 + 3] = 255;
      if (orm) {
        orm[i * 4] = 255;
        orm[i * 4 + 1] = px.rough * 255;
        orm[i * 4 + 2] = px.metal * 255;
        orm[i * 4 + 3] = 255;
      }
    }
  }
  const nrm = new Uint8ClampedArray(N * N * 4);
  const k = normalStrength * (N / 512);
  for (let y = 0; y < N; y++) {
    const yu = (y + N - 1) % N;
    const yd = (y + 1) % N;
    for (let x = 0; x < N; x++) {
      const xl = (x + N - 1) % N;
      const xr = (x + 1) % N;
      const dx = (H[y * N + xr] - H[y * N + xl]) * k;
      const dy = (H[yd * N + x] - H[yu * N + x]) * k;
      const l = 1 / Math.hypot(dx, dy, 1);
      const i = (y * N + x) * 4;
      nrm[i] = (-dx * l * 0.5 + 0.5) * 255;
      nrm[i + 1] = (dy * l * 0.5 + 0.5) * 255; // canvas y runs down, UV v runs up
      nrm[i + 2] = (l * 0.5 + 0.5) * 255;
      nrm[i + 3] = 255;
    }
  }
  const put = (data) => {
    const c = canvas(N);
    c.getContext('2d').putImageData(new ImageData(data, N, N), 0, 0);
    return c;
  };
  return {
    map: toTexture(put(col)),
    normalMap: toTexture(put(nrm), { srgb: false }),
    orm: orm ? toTexture(put(orm), { srgb: false }) : null,
  };
}

// ------------------------------------------------------------------------------------------------
// Surface recipes
// ------------------------------------------------------------------------------------------------
/** Camo pattern on noise seeds offset by `s`: the same blotch scale and tones, a different arrangement. */
function camoShade(s) {
  return function shade(u, v, p) {
    const a = fbm(u, v, 5, 4, 101 + s);
    const b2 = fbm(u, v, 7, 4, 102 + s);
    const c = fbm(u, v, 4, 3, 103 + s);
    let l = 0.8;
    if (a > 0.56) l = 0.6;
    if (b2 > 0.6) l = 0.46;
    if (c > 0.66) l = 0.95;
    const weave = Math.sin(u * TAU * 80) * Math.sin(v * TAU * 80);
    l += weave * 0.035 + (fbm(u, v, 64, 2, 104 + s) - 0.5) * 0.08;
    p.r = p.g = p.b = l * 255;
    p.h = 0.5 + weave * 0.25 + (l - 0.7) * 0.3;
    p.rough = 0.93;
    p.metal = 0;
  };
}

const RECIPES = {
  plaster: {
    size: 512,
    normal: 5.0,
    shade(u, v, p) {
      const n1 = fbm(u, v, 4, 5, 11);
      const n2 = fbm(u, v, 24, 4, 12);
      const n3 = fbm(u, v, 128, 2, 13);
      const zone = smoothstep(0.52, 0.7, fbm(u, v, 3, 3, 15));
      const crack = smoothstep(0.93, 0.985, ridged(u, v, 5, 4, 14)) * zone;
      const stain = smoothstep(0.45, 0.75, n1);
      const b = 216 + (n2 - 0.5) * 30 + (n3 - 0.5) * 12 - stain * 34 - crack * 110;
      p.h = 0.5 + (n2 - 0.5) * 0.35 + (n3 - 0.5) * 0.12 - crack * 0.5;
      p.r = b;
      p.g = b * 0.985;
      p.b = b * 0.955;
      p.rough = 0.88 + (n3 - 0.5) * 0.14;
      p.metal = 0;
    },
  },
  concrete: {
    size: 512,
    normal: 6,
    shade(u, v, p) {
      const n1 = fbm(u, v, 4, 5, 21);
      const n2 = fbm(u, v, 20, 4, 22);
      const n3 = fbm(u, v, 96, 2, 23);
      const w = worley(u, v, 40, 24);
      const pore = smoothstep(0.16, 0.02, w.f1) * (w.id > 0.55 ? 1 : 0);
      const seam = Math.abs(((v * 2) % 1) - 0.5) > 0.492 ? 1 : 0;
      const b = 176 + (n1 - 0.5) * 56 + (n2 - 0.5) * 30 + (n3 - 0.5) * 12 - pore * 60 - seam * 40;
      p.h = 0.5 + (n2 - 0.5) * 0.4 + (n3 - 0.5) * 0.35 - pore * 0.45 - seam * 0.35;
      p.r = b;
      p.g = b * 0.99;
      p.b = b * 0.965;
      p.rough = 0.84 + (n3 - 0.5) * 0.2;
      p.metal = 0;
    },
  },
  brick: {
    size: 512,
    normal: 8.5,
    shade(u, v, p) {
      const rows = 20;
      const cols = 8;
      const row = Math.floor(v * rows);
      const bx = u * cols + (row % 2) * 0.5;
      const ci = Math.floor(bx) % cols;
      const fx = bx - Math.floor(bx);
      const fy = v * rows - row;
      const brick = smoothstep(0.0, 0.05, Math.min(fx, 1 - fx)) * smoothstep(0.0, 0.12, Math.min(fy, 1 - fy));
      const tone = hash2(ci, row, 31);
      const soot = hash2(ci, row, 35) > 0.88 ? 0.62 : 1;
      const n = fbm(u, v, 64, 3, 32);
      const n1 = fbm(u, v, 6, 4, 33);
      const br = (150 + tone * 50 - n1 * 30 + (n - 0.5) * 40) * soot;
      const m = 172 + (n - 0.5) * 30;
      p.r = lerp(m, br, brick);
      p.g = lerp(m * 0.965, (80 + tone * 26 + (n - 0.5) * 24) * soot, brick);
      p.b = lerp(m * 0.895, (62 + tone * 18 + (n - 0.5) * 18) * soot, brick);
      p.h = 0.22 + brick * (0.5 + (n - 0.5) * 0.25);
      p.rough = 0.9;
      p.metal = 0;
    },
  },
  asphalt: {
    size: 512,
    normal: 5,
    shade(u, v, p) {
      const n1 = fbm(u, v, 4, 5, 41);
      const n2 = fbm(u, v, 96, 2, 42);
      const n3 = fbm(u, v, 16, 4, 43);
      const crack = smoothstep(0.94, 0.99, ridged(u, v, 4, 5, 44)) * smoothstep(0.4, 0.6, fbm(u, v, 3, 2, 45));
      const patch = smoothstep(0.62, 0.66, fbm(u, v, 3, 3, 46));
      const b = 100 + (n1 - 0.5) * 22 + (n2 - 0.5) * 22 + (n3 - 0.5) * 12 - crack * 40 - patch * 14;
      p.h = 0.5 + (n2 - 0.5) * 0.3 + (n3 - 0.5) * 0.2 - crack * 0.6;
      p.r = b * 1.02;
      p.g = b * 0.99;
      p.b = b * 0.94;
      p.rough = 0.9 - patch * 0.15;
      p.metal = 0;
    },
  },
  sand: {
    size: 512,
    normal: 5.5,
    shade(u, v, p) {
      const n1 = fbm(u, v, 3, 6, 51);
      const n2 = fbm(u, v, 18, 4, 52);
      const n3 = fbm(u, v, 160, 2, 53);
      const w = worley(u, v, 48, 54);
      const peb = smoothstep(0.2, 0.06, w.f1) * (w.id > 0.72 ? 1 : 0);
      // wind ripples: low waves warped by the dune noise, ~0.35 m apart at a 4.5 m tile
      const rip = Math.sin((v * 14 + n1 * 4.5) * TAU) * 0.5 + 0.5;
      const t = saturate(n1 * 1.3 - 0.15);
      const d = (n2 - 0.5) * 30 + (n3 - 0.5) * 12 + (rip - 0.5) * 9;
      p.r = lerp(lerp(170, 204, t) + d, 128 + w.id * 50, peb);
      p.g = lerp(lerp(144, 178, t) + d, 122 + w.id * 46, peb);
      p.b = lerp(lerp(106, 136, t) + d, 112 + w.id * 40, peb);
      p.h = 0.45 + (n1 - 0.5) * 0.25 + (n2 - 0.5) * 0.3 + (n3 - 0.5) * 0.2 + (rip - 0.5) * 0.16 + peb * 0.4;
      p.rough = 0.96;
      p.metal = 0;
    },
  },
  paving: {
    size: 512,
    normal: 6.5,
    shade(u, v, p) {
      const G = 6;
      const sx = Math.floor(u * G);
      const sy = Math.floor(v * G);
      const fx = u * G - sx;
      const fy = v * G - sy;
      const gap = 1 - smoothstep(0.0, 0.07, Math.min(fx, 1 - fx, fy, 1 - fy));
      const tone = hash2(sx, sy, 61);
      const n = fbm(u, v, 64, 3, 62);
      const n1 = fbm(u, v, 5, 4, 63);
      const b = 160 + (tone - 0.5) * 46 + (n - 0.5) * 30 + (n1 - 0.5) * 34;
      p.r = lerp(b, 96, gap);
      p.g = lerp(b * 0.985, 88, gap);
      p.b = lerp(b * 0.95, 76, gap);
      p.h = lerp(0.62 + (n - 0.5) * 0.3 + (tone - 0.5) * 0.08, 0.15, gap);
      p.rough = 0.86;
      p.metal = 0;
    },
  },
  corr: {
    size: 512,
    normal: 8,
    shade(u, v, p) {
      const wv = Math.sin(u * TAU * 16);
      const n1 = fbm(u, v, 4, 5, 71);
      const n2 = fbm(u, v, 48, 3, 72);
      const streak = fbm2(u, v, 32, 4, 3, 73);
      const rust = smoothstep(0.66, 0.9, streak * 0.5 + n1 * 0.6);
      const b = 198 + wv * 14 + (n2 - 0.5) * 24;
      p.r = lerp(b, 118 + n2 * 40, rust);
      p.g = lerp(b, 68 + n2 * 22, rust);
      p.b = lerp(b * 1.01, 42 + n2 * 12, rust);
      p.h = 0.5 + wv * 0.42 + (n2 - 0.5) * 0.08 - rust * 0.05;
      p.rough = lerp(0.5, 0.92, rust);
      p.metal = lerp(0.35, 0.05, rust);
    },
  },
  paint: {
    size: 256,
    normal: 4,
    shade(u, v, p) {
      const n1 = fbm(u, v, 4, 5, 81);
      const n2 = fbm(u, v, 64, 2, 82);
      const chip = smoothstep(0.71, 0.77, fbm(u, v, 10, 4, 83) + (n2 - 0.5) * 0.1);
      const scr = smoothstep(0.95, 0.99, ridged2(u, v, 8, 64, 2, 84)) * 0.6;
      const b = 206 + (n1 - 0.5) * 26 + (n2 - 0.5) * 10;
      p.r = lerp(b, 112 + n2 * 30, chip);
      p.g = lerp(b, 66 + n2 * 18, chip);
      p.b = lerp(b, 44 + n2 * 10, chip);
      p.h = 0.55 - chip * 0.3 - scr * 0.2 + (n2 - 0.5) * 0.06;
      p.rough = lerp(0.42, 0.85, chip) + scr * 0.2;
      p.metal = lerp(0.2, 0.45, chip);
    },
  },
  wood: {
    size: 512,
    normal: 5,
    shade(u, v, p) {
      const P = 6;
      const pl = Math.floor(v * P);
      const fy = v * P - pl;
      const gap = 1 - smoothstep(0.0, 0.05, Math.min(fy, 1 - fy));
      const tone = hash2(pl, 0, 91);
      const grain = fbm2(u, v, 8, 96, 4, 92 + pl);
      const ring = Math.sin((grain * 5 + fy * 2.5) * TAU) * 0.5 + 0.5;
      const b = 0.78 + tone * 0.3 + (grain - 0.5) * 0.35 + (ring - 0.5) * 0.12;
      p.r = lerp(152 * b, 40, gap);
      p.g = lerp(116 * b, 30, gap);
      p.b = lerp(76 * b, 22, gap);
      p.h = lerp(0.55 + (grain - 0.5) * 0.3 + (ring - 0.5) * 0.1, 0.1, gap);
      p.rough = 0.82;
      p.metal = 0;
    },
  },
  // C5: three camo patterns (the same recipe on different noise seeds) so squad members differ
  camo: { size: 256, normal: 3, shade: camoShade(0) },
  camoB: { size: 256, normal: 3, shade: camoShade(1000) },
  camoC: { size: 256, normal: 3, shade: camoShade(2000) },
  fabric: {
    size: 256,
    normal: 4,
    shade(u, v, p) {
      const wv = Math.sin(u * TAU * 48) * Math.sin(v * TAU * 48);
      const n = fbm(u, v, 8, 4, 111);
      const n2 = fbm(u, v, 64, 2, 112);
      const b = 206 + wv * 18 + (n - 0.5) * 40 + (n2 - 0.5) * 16;
      p.r = p.g = p.b = b;
      p.h = 0.5 + wv * 0.4 + (n2 - 0.5) * 0.2;
      p.rough = 0.94;
      p.metal = 0;
    },
  },
  burlap: {
    size: 256,
    normal: 6,
    shade(u, v, p) {
      const wv = Math.sin(u * TAU * 26) * Math.sin(v * TAU * 26);
      const n = fbm(u, v, 6, 4, 121);
      const n2 = fbm(u, v, 48, 2, 122);
      const b = 0.8 + wv * 0.12 + (n - 0.5) * 0.3 + (n2 - 0.5) * 0.14;
      p.r = 196 * b;
      p.g = 170 * b;
      p.b = 128 * b;
      p.h = 0.5 + wv * 0.5 + (n2 - 0.5) * 0.2;
      p.rough = 0.96;
      p.metal = 0;
    },
  },
  // cordura / ballistic nylon weave for vests, pouches, packs, gloves
  nylon: {
    size: 256,
    normal: 5,
    shade(u, v, p) {
      const wv = Math.sin(u * TAU * 64) * Math.sin(v * TAU * 64);
      const n = fbm(u, v, 8, 4, 141);
      const n2 = fbm(u, v, 64, 2, 142);
      const b = 214 + wv * 16 + (n - 0.5) * 30 + (n2 - 0.5) * 14;
      p.r = p.g = p.b = b;
      p.h = 0.5 + wv * 0.45 + (n2 - 0.5) * 0.15;
      p.rough = 0.86;
      p.metal = 0;
    },
  },
  gun: {
    size: 256,
    normal: 1.4,
    shade(u, v, p) {
      const n1 = fbm(u, v, 6, 4, 131);
      const n2 = fbm(u, v, 48, 2, 132);
      const scr = smoothstep(0.95, 0.995, ridged2(u, v, 6, 40, 2, 133));
      const b = 218 + (n2 - 0.5) * 10 + (n1 - 0.5) * 20 - scr * 30;
      p.r = p.g = p.b = b * 0.98;
      p.h = 0.5 + (n2 - 0.5) * 0.08 - scr * 0.25;
      p.rough = 0.5 + (n1 - 0.5) * 0.25 + scr * 0.2;
      p.metal = 1;
    },
  },
};

// ------------------------------------------------------------------------------------------------
// Sprites / decals (canvas 2D drawing)
// ------------------------------------------------------------------------------------------------
function radial(S, stops) {
  const c = canvas(S);
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  for (const [t, col] of stops) gr.addColorStop(t, col);
  g.fillStyle = gr;
  g.fillRect(0, 0, S, S);
  return c;
}

function spriteGlow() {
  return toTexture(
    radial(64, [
      [0, 'rgba(255,255,255,1)'],
      [0.25, 'rgba(255,255,255,0.65)'],
      [0.6, 'rgba(255,255,255,0.16)'],
      [1, 'rgba(255,255,255,0)'],
    ]),
    { repeat: false },
  );
}

function spriteSmoke() {
  const S = 128;
  const c = canvas(S);
  const g = c.getContext('2d');
  const rng = new RNG(5);
  for (let i = 0; i < 30; i++) {
    const a = rng.range(0, TAU);
    const d = rng.range(0, S * 0.24);
    const x = S / 2 + Math.cos(a) * d;
    const y = S / 2 + Math.sin(a) * d;
    const r = rng.range(S * 0.12, S * 0.25);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(255,255,255,0.2)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, S, S);
  }
  return toTexture(c, { repeat: false });
}

function spriteHole() {
  const S = 64;
  const c = canvas(S);
  const g = c.getContext('2d');
  const rng = new RNG(9);
  g.translate(S / 2, S / 2);
  g.fillStyle = 'rgba(196,190,178,0.7)';
  g.beginPath();
  for (let i = 0; i <= 14; i++) {
    const a = (i / 14) * TAU;
    const r = rng.range(13, 23);
    g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  g.fill();
  g.strokeStyle = 'rgba(20,18,16,0.6)';
  g.lineWidth = 1;
  for (let i = 0; i < 6; i++) {
    const a = rng.range(0, TAU);
    const r = rng.range(14, 28);
    g.beginPath();
    g.moveTo(Math.cos(a) * 8, Math.sin(a) * 8);
    g.lineTo(Math.cos(a + 0.15) * r, Math.sin(a + 0.15) * r);
    g.stroke();
  }
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, 13);
  gr.addColorStop(0, 'rgba(6,6,6,1)');
  gr.addColorStop(0.55, 'rgba(18,16,14,0.95)');
  gr.addColorStop(1, 'rgba(30,28,26,0)');
  g.fillStyle = gr;
  g.beginPath();
  g.arc(0, 0, 13, 0, TAU);
  g.fill();
  return toTexture(c, { repeat: false });
}

function spriteScorch() {
  const S = 256;
  const c = canvas(S);
  const g = c.getContext('2d');
  const rng = new RNG(17);
  for (let i = 0; i < 90; i++) {
    const a = rng.range(0, TAU);
    const d = Math.pow(rng.next(), 0.7) * S * 0.36;
    const x = S / 2 + Math.cos(a) * d;
    const y = S / 2 + Math.sin(a) * d;
    const r = rng.range(10, 44);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(8,7,6,0.3)');
    gr.addColorStop(1, 'rgba(8,7,6,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, S, S);
  }
  return toTexture(c, { repeat: false });
}

function spriteFlash() {
  const S = 128;
  const c = canvas(S);
  const g = c.getContext('2d');
  const rng = new RNG(23);
  g.translate(S / 2, S / 2);
  const spikes = 6;
  for (let i = 0; i < spikes; i++) {
    g.save();
    g.rotate((i / spikes) * TAU + rng.range(-0.25, 0.25));
    g.scale(1, rng.range(0.14, 0.26));
    const r = rng.range(34, 62);
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, r);
    gr.addColorStop(0, 'rgba(255,250,230,1)');
    gr.addColorStop(0.3, 'rgba(255,214,120,0.9)');
    gr.addColorStop(0.7, 'rgba(255,130,40,0.4)');
    gr.addColorStop(1, 'rgba(255,90,20,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(0, 0, r, 0, TAU);
    g.fill();
    g.restore();
  }
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, 26);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(1, 'rgba(255,220,150,0)');
  g.fillStyle = gr;
  g.beginPath();
  g.arc(0, 0, 26, 0, TAU);
  g.fill();
  return toTexture(c, { repeat: false });
}

function spriteChunk() {
  const S = 32;
  const c = canvas(S);
  const g = c.getContext('2d');
  const rng = new RNG(31);
  g.fillStyle = '#fff';
  g.beginPath();
  for (let i = 0; i <= 6; i++) {
    const a = (i / 6) * TAU;
    const r = rng.range(8, 14);
    g.lineTo(16 + Math.cos(a) * r, 16 + Math.sin(a) * r);
  }
  g.fill();
  return toTexture(c, { repeat: false });
}

function spriteRing() {
  return toTexture(
    radial(128, [
      [0, 'rgba(255,255,255,0)'],
      [0.7, 'rgba(255,255,255,0.05)'],
      [0.86, 'rgba(255,255,255,0.8)'],
      [1, 'rgba(255,255,255,0)'],
    ]),
    { repeat: false },
  );
}

/** Palm frond: rib runs left -> right, leaflets fan out on both sides. */
function spriteFrond() {
  const W = 256;
  const H = 128;
  const c = canvas(W, H);
  const g = c.getContext('2d');
  const rng = new RNG(41);
  const N = 64;
  for (let i = 0; i < N; i++) {
    const t = i / N;
    const x = 6 + t * 240;
    const len = 60 * Math.sin(Math.PI * Math.pow(t, 0.75)) * rng.range(0.85, 1.05) + 4;
    for (const s of [-1, 1]) {
      const ang = s * rng.range(0.95, 1.25);
      const ex = x + Math.cos(ang) * len * 0.75;
      const ey = H / 2 + Math.sin(ang) * len;
      const l = rng.range(0.75, 1.1);
      g.strokeStyle = `rgb(${Math.round(74 * l)},${Math.round(92 * l)},${Math.round(44 * l)})`;
      g.lineWidth = rng.range(4.2, 6.4);
      g.beginPath();
      g.moveTo(x, H / 2);
      g.quadraticCurveTo(x + Math.cos(ang) * len * 0.5, H / 2 + Math.sin(ang) * len * 0.55, ex, ey);
      g.stroke();
    }
  }
  g.strokeStyle = 'rgb(96,104,58)';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(2, H / 2);
  g.lineTo(250, H / 2);
  g.stroke();
  return toTexture(c, { repeat: false });
}

/** Tuft of dry grass, rooted along the bottom edge. */
function spriteGrass() {
  const S = 128;
  const c = canvas(S);
  const g = c.getContext('2d');
  const rng = new RNG(47);
  for (let i = 0; i < 70; i++) {
    const x = rng.range(18, S - 18);
    const h = rng.range(40, 118);
    const lean = rng.range(-26, 26);
    const l = rng.range(0.7, 1.15);
    g.strokeStyle = `rgb(${Math.round(150 * l)},${Math.round(140 * l)},${Math.round(74 * l)})`;
    g.lineWidth = rng.range(1.5, 3);
    g.beginPath();
    g.moveTo(x, S);
    g.quadraticCurveTo(x + lean * 0.3, S - h * 0.6, x + lean, S - h);
    g.stroke();
  }
  return toTexture(c, { repeat: false });
}

/** Two wheel tracks along canvas-y (for N-S roads); the twin below draws them along canvas-x. */
function spriteTire(vertical = true) {
  const S = 256;
  const c = canvas(S);
  const g = c.getContext('2d');
  const rng = new RNG(vertical ? 23 : 24);
  if (!vertical) {
    g.translate(S, 0);
    g.rotate(Math.PI / 2);
  }
  for (const f of [0.2, 0.8]) {
    const cx = f * S;
    const half = S * 0.075;
    const grad = g.createLinearGradient(cx - half, 0, cx + half, 0);
    grad.addColorStop(0, 'rgba(14, 13, 12, 0)');
    grad.addColorStop(0.3, 'rgba(14, 13, 12, 0.42)');
    grad.addColorStop(0.5, 'rgba(14, 13, 12, 0.58)');
    grad.addColorStop(0.7, 'rgba(14, 13, 12, 0.42)');
    grad.addColorStop(1, 'rgba(14, 13, 12, 0)');
    g.fillStyle = grad;
    g.fillRect(cx - half, 0, half * 2, S);
    // tread ticks + uneven wear
    for (let i = 0; i < 70; i++) {
      g.fillStyle = `rgba(14, 13, 12, ${rng.range(0.05, 0.2)})`;
      const w = rng.range(half * 0.6, half * 1.7);
      g.fillRect(cx - w / 2 + rng.range(-3, 3), rng.range(0, S), w, rng.range(2, 6));
    }
  }
  return toTexture(c);
}

/** Dark oil blob with a faint sheen — phase-locked placement centres it on the quad. */
function spriteOil() {
  const S = 128;
  const c = canvas(S);
  const g = c.getContext('2d');
  const rng = new RNG(31);
  for (let i = 0; i < 46; i++) {
    const a = rng.range(0, TAU);
    const d = Math.pow(rng.next(), 0.65) * S * 0.3;
    const x = S / 2 + Math.cos(a) * d;
    const y = S / 2 + Math.sin(a) * d;
    const r = rng.range(8, 30);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(9, 8, 8, 0.42)');
    gr.addColorStop(1, 'rgba(9, 8, 8, 0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, S, S);
  }
  const sheen = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S * 0.22);
  sheen.addColorStop(0, 'rgba(34, 40, 52, 0.3)');
  sheen.addColorStop(1, 'rgba(34, 40, 52, 0)');
  g.fillStyle = sheen;
  g.fillRect(0, 0, S, S);
  return toTexture(c);
}

/** Irregular asphalt repair patch — darker than the road with ragged edges. */
function spritePatch() {
  const S = 128;
  const c = canvas(S);
  const g = c.getContext('2d');
  const rng = new RNG(37);
  g.fillStyle = 'rgba(52, 50, 47, 0.62)';
  g.beginPath();
  const n = 26;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * TAU;
    const r = S * (0.34 + rng.range(-0.05, 0.05));
    const x = S / 2 + Math.cos(a) * r * 1.25;
    const y = S / 2 + Math.sin(a) * r;
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.closePath();
  g.fill();
  // a crack across the patch
  g.strokeStyle = 'rgba(20, 19, 18, 0.5)';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(S * 0.2, rng.range(S * 0.3, S * 0.7));
  g.lineTo(S * 0.5, rng.range(S * 0.3, S * 0.7));
  g.lineTo(S * 0.8, rng.range(S * 0.3, S * 0.7));
  g.stroke();
  return toTexture(c);
}

/** Worn road paint: white with transparent chips. */
function spriteRoadPaint() {
  const S = 64;
  const c = canvas(S);
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(232,228,214,0.92)';
  g.fillRect(0, 0, S, S);
  const rng = new RNG(53);
  g.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 260; i++) {
    g.fillStyle = `rgba(0,0,0,${rng.range(0.25, 0.9)})`;
    const r = rng.range(0.6, 3.2);
    g.beginPath();
    g.arc(rng.range(0, S), rng.range(0, S), r, 0, TAU);
    g.fill();
  }
  return toTexture(c);
}

function spriteChainLink() {
  const S = 64;
  const c = canvas(S);
  const g = c.getContext('2d');
  g.strokeStyle = 'rgba(150,154,158,1)';
  g.lineWidth = 2.2;
  for (let i = -S; i < S * 2; i += 16) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i + S, S);
    g.stroke();
    g.beginPath();
    g.moveTo(i + S, 0);
    g.lineTo(i, S);
    g.stroke();
  }
  return toTexture(c);
}

/** Painted shop sign. */
export function makeSign(text, bg = '#7a2e22', fg = '#e9dcc0') {
  const c = canvas(512, 128);
  const g = c.getContext('2d');
  g.fillStyle = bg;
  g.fillRect(0, 0, 512, 128);
  const rng = new RNG(text.length * 97 + 3);
  for (let i = 0; i < 900; i++) {
    g.fillStyle = `rgba(0,0,0,${rng.range(0.03, 0.16)})`;
    g.fillRect(rng.range(0, 512), rng.range(0, 128), rng.range(1, 14), rng.range(1, 5));
  }
  g.strokeStyle = fg;
  g.lineWidth = 4;
  g.strokeRect(10, 10, 492, 108);
  g.fillStyle = fg;
  g.font = 'bold 70px "Arial Narrow", Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 256, 68, 460);
  return toTexture(c, { repeat: false });
}

/** Floating name tag for teammates. */
export function makeLabel(text, color = '#8fd0ff') {
  const c = canvas(256, 48);
  const g = c.getContext('2d');
  g.font = 'bold 26px "Segoe UI", Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 5;
  g.strokeStyle = 'rgba(0,0,0,0.75)';
  g.strokeText(text, 128, 24, 240);
  g.fillStyle = color;
  g.fillText(text, 128, 24, 240);
  return toTexture(c, { repeat: false });
}

/**
 * Build every texture. `step` is awaited between surfaces so the loading bar can repaint.
 * Returns { surfaces: {name: {map, normalMap, orm}}, sprites: {...} }.
 */
export async function buildTextures(step, scale = 1) {
  const surfaces = {};
  const names = Object.keys(RECIPES);
  for (let i = 0; i < names.length; i++) {
    const r = RECIPES[names[i]];
    surfaces[names[i]] = bake(Math.max(128, Math.round(r.size * scale)), r.shade, r.normal, true);
    if (step) await step(names[i], (i + 1) / names.length);
  }
  const sprites = {
    glow: spriteGlow(),
    smoke: spriteSmoke(),
    hole: spriteHole(),
    scorch: spriteScorch(),
    flash: spriteFlash(),
    chunk: spriteChunk(),
    ring: spriteRing(),
    frond: spriteFrond(),
    grass: spriteGrass(),
    roadPaint: spriteRoadPaint(),
    chain: spriteChainLink(),
    tire: spriteTire(true),
    tireH: spriteTire(false),
    oil: spriteOil(),
    patch: spritePatch(),
  };
  return { surfaces, sprites };
}
