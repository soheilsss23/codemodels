// Soldier characters: fully procedural operator models (no art files) with procedural animation.
//
// The look follows modern military shooters: high-cut ballistic helmet with rails, NVG shroud and
// headset, covered or bearded face, plate carrier with webbing rows, magazine pouches and radio,
// battle belt with pouches and a drop-leg holster, combat shirt with elbow pads, gloves, combat
// trousers with knee pads and boots. Team identity comes from the uniform cut and colour plus
// self-lit team patches that read from any distance.
//
// Rig: hips > spine > chest > neck > head, arms on the chest (two-bone IK onto the rifle), legs on
// the hips (two-bone IK onto foot targets). Local frame: -Z forward, +Y up, +X right. Metres.
import * as THREE from 'three';
import { GeoBuilder } from '../engine/geo.js';
import { mulc, damp } from '../engine/util.js';
import { setLite } from '../engine/materials.js';
import { botGun } from './gunmodels.js';
import { applySalDetail } from './salshader.js';

// Saltline finishes for the bot rifle (same values as the viewmodel: arsenal.js salMat)
const BOT_SAL = {};
function botSalMat(name) {
  if (!BOT_SAL[name]) {
    const P = {
      anodised: [[0.0085, 0.009, 0.0105], 0.4, 0.45],
      phosphate: [[0.016, 0.016, 0.0165], 0.5, 0.7],
      matte: [[1, 1, 1], 0.92, 0],
      polymer: [[0.0125, 0.0128, 0.0135], 0.62, 0],
      polymer_tan: [[0.105, 0.08, 0.05], 0.62, 0],
    }[name];
    const m = new THREE.MeshStandardMaterial({ color: new THREE.Color(...P[0]), roughness: P[1], metalness: P[2], vertexColors: true });
    m.name = 'bot_sal_' + name;
    const kind = { anodised: 0, phosphate: 1, polymer: 2, polymer_tan: 2 }[name];
    if (kind !== undefined) applySalDetail(m, kind, 0);
    BOT_SAL[name] = m;
  }
  return BOT_SAL[name];
}

const PI = Math.PI;
const TAU = Math.PI * 2;
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const angDiff = (a, b) => {
  let d = (a - b) % TAU;
  if (d > PI) d -= TAU;
  if (d < -PI) d += TAU;
  return d;
};

// ---- skeleton proportions (metres) -----------------------------------------------------------------
const HIP_Y = 0.98; // pelvis origin when standing
const HIP_X = 0.092; // half distance between hip joints
const HIP_DROP = 0.02; // hip joints sit this far below the pelvis origin
const L_THIGH = 0.435;
const L_SHIN = 0.435;
const ANKLE_H = 0.1; // ankle joint above the sole
const BALL = 0.13; // ball of the foot ahead of the ankle (toe-off pivot)
const HEEL = 0.06; // heel behind the ankle (heel-strike pivot)
const SPINE_Y = 0.1;
const CHEST_Y = 0.19;
const NECK_Y = 0.225;
const HEAD_Y = 0.065;
const SHOULDER = [0.18, 0.18, 0];
const UPPER = 0.29;
const FORE = 0.265;
const LEG_MAX = (L_THIGH + L_SHIN) * 0.992;
const ARM_MAX = (UPPER + FORE) * 0.995;
const SUPPORT_REACH = 0.87; // fraction of full arm length the support hand may stretch to

// ---- looks ------------------------------------------------------------------------------------------
// Colours are linear albedo; buildParts() divides by the cloth texture's brightness.
const LOOKS = {
  blue: {
    cloth: [0.115, 0.135, 0.085], // ranger green combat shirt
    trousers: [0.05, 0.055, 0.06], // charcoal
    vest: [0.022, 0.024, 0.026], // black carrier
    pouch: [0.04, 0.043, 0.04],
    helmet: [0.03, 0.033, 0.03],
    accent: [0.05, 0.3, 1.0],
    skin: [0.36, 0.22, 0.15],
    beard: [0.05, 0.034, 0.024],
    boot: [0.05, 0.04, 0.03], // dark brown
    glove: [0.07, 0.073, 0.066], // dark olive-grey
    scarf: [0.07, 0.075, 0.06],
    face: 'bare',
    eyewear: 'shades',
  },
  red: {
    cloth: [0.2, 0.145, 0.085], // coyote shirt
    trousers: [0.16, 0.125, 0.08], // khaki
    vest: [0.1, 0.075, 0.045], // coyote carrier
    pouch: [0.13, 0.1, 0.06],
    helmet: [0.11, 0.085, 0.055],
    accent: [1.0, 0.07, 0.04],
    skin: [0.3, 0.18, 0.12],
    beard: [0.05, 0.05, 0.056], // balaclava knit
    boot: [0.13, 0.1, 0.062], // coyote
    glove: [0.11, 0.088, 0.058],
    scarf: [0.17, 0.035, 0.03],
    face: 'mask',
    eyewear: 'goggles',
  },
};
// Per-soldier looks on top of the team's: a covered or bare face, an assault pack, a slight
// shade difference — enough that a squad does not read as clones. Team colours never change.
const VARIANTS = [
  { camo: 0, wear: 1 },
  { camo: 1, face: 'mask', pack: true, tint: 0.93, wear: 0.7 },
  { camo: 2, face: 'bare', tint: 1.07, wear: 1.25 },
];
const SOLE = [0.012, 0.012, 0.012];
const PAD = [0.026, 0.027, 0.029];
const DARK = [0.012, 0.012, 0.014];
const WHITE = [1, 1, 1];

// ---- geometry helpers -------------------------------------------------------------------------------
const TILE = 0.42; // metres per repeat of the cloth texture
let K = 2.08; // vertex colour gain that compensates the cloth texture's brightness
let FLAT_U = 0.5;
let FLAT_V = 0.5;

/**
 * Find a uniform spot in a cloth texture: flat (non-camo) surfaces sample that single texel.
 * Returns { u, v, K } for this pattern (C5: each camo pattern has its own spot and gain).
 */
function calibrate(map) {
  const img = map && map.image;
  if (!img || !img.getContext) return null;
  let d;
  try {
    d = img.getContext('2d').getImageData(0, 0, img.width, img.height).data;
  } catch (e) {
    return null;
  }
  const N = img.width;
  let best = Infinity;
  let bx = N >> 1;
  let by = N >> 1;
  let bl = 184;
  for (let y = 3; y < N - 3; y += 3) {
    for (let x = 3; x < N - 3; x += 3) {
      const l = d[(y * N + x) * 4];
      let s = Math.abs(l - 184) * 2;
      for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) s += Math.abs(d[((y + j) * N + x + i) * 4] - l);
      if (s < best) {
        best = s;
        bx = x;
        by = y;
        bl = l;
      }
    }
  }
  const c = bl / 255;
  return {
    u: (bx + 0.5) / N,
    v: 1 - (by + 0.5) / N,
    K: 1 / (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)),
  };
}

// C5: per-pattern calibration, filled in by materials() and read by buildParts()
let CAL = [];
/** Read-only view for the probes: { u, v, K } per camo pattern. */
export const camoCalibration = () => CAL;

/** C5 weathering: multiply the cloth's vertex colour by fn(x, y, z) (gear keeps its flat colour). */
function weather(g, wear, fn) {
  const { p, c, uv } = g;
  for (let i = 0; i < g.count; i++) {
    if (uv[i * 2] === FLAT_U && uv[i * 2 + 1] === FLAT_V) continue;
    const m = 1 + (fn(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]) - 1) * wear;
    c[i * 3] *= m;
    c[i * 3 + 1] *= m;
    c[i * 3 + 2] *= m;
  }
}

/**
 * Loft a closed tube through cross-sections. Each row is [y, cx, cz, rx, rz, square?, squareFront?]:
 * square 0..1 turns the ellipse into a rounded box (0.5 = quite boxy); rows run bottom to top or
 * top to bottom. UVs run around (u) and along (v) in metres / TILE so the camo keeps one scale.
 */
function tube(g, rows, o = {}) {
  const seg = o.seg || 12;
  const col = o.color || WHITE;
  const n = rows.length;
  const base = g.count;
  const P = [];
  let circ = 0;
  for (let r = 0; r < n; r++) {
    const [y, cx, cz, rx, rz, sq = 0, sqF = sq] = rows[r];
    circ += PI * (rx + rz);
    const ring = [];
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * TAU;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const k = sa < 0 ? sqF : sq; // the front half is -Z
      const e = 2 / (2 + 4.5 * k);
      ring.push([cx + rx * Math.sign(ca) * Math.pow(Math.abs(ca), e), y, cz + rz * Math.sign(sa) * Math.pow(Math.abs(sa), e)]);
    }
    P.push(ring);
  }
  const reps = Math.max(1, Math.round((circ / n) * 1.1 / TILE));
  const vv = [0];
  for (let r = 1; r < n; r++) vv.push(vv[r - 1] + Math.hypot(rows[r][0] - rows[r - 1][0], rows[r][3] - rows[r - 1][3]));
  for (let r = 0; r < n; r++) {
    for (let i = 0; i <= seg; i++) {
      const p = P[r][i];
      const up = P[Math.max(0, r - 1)][i];
      const dn = P[Math.min(n - 1, r + 1)][i];
      const lf = P[r][(i + seg - 1) % seg];
      const rt = P[r][(i + 1) % seg];
      const ax = rt[0] - lf[0];
      const ay = rt[1] - lf[1];
      const az = rt[2] - lf[2];
      const bx = dn[0] - up[0];
      const by = dn[1] - up[1];
      const bz = dn[2] - up[2];
      let nx = ay * bz - az * by;
      let ny = az * bx - ax * bz;
      let nz = ax * by - ay * bx;
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl;
      ny /= nl;
      nz /= nl;
      // face away from the row centre
      const ox = p[0] - rows[r][1];
      const oz = p[2] - rows[r][2];
      if (nx * ox + nz * oz < 0) {
        nx = -nx;
        ny = -ny;
        nz = -nz;
      }
      g._v(p[0], p[1], p[2], nx, ny, nz, (i / seg) * reps, vv[r] / TILE, col, 1);
    }
  }
  const up = rows[n - 1][0] >= rows[0][0];
  for (let r = 0; r < n - 1; r++) {
    for (let i = 0; i < seg; i++) {
      const a = base + r * (seg + 1) + i;
      const b = a + seg + 1;
      if (up) g.i.push(a, b, a + 1, b, b + 1, a + 1);
      else g.i.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  if (o.capTop) {
    const r = n - 1;
    const c = g._v(rows[r][1], rows[r][0], rows[r][2], 0, up ? 1 : -1, 0, 0.5, 0.5, col, 1);
    for (let i = 0; i < seg; i++) {
      const a = base + r * (seg + 1) + i;
      if (up) g.i.push(c, a + 1, a);
      else g.i.push(c, a, a + 1);
    }
  }
  if (o.capBottom) {
    const c = g._v(rows[0][1], rows[0][0], rows[0][2], 0, up ? -1 : 1, 0, 0.5, 0.5, col, 1);
    for (let i = 0; i < seg; i++) {
      const a = base + i;
      if (up) g.i.push(c, a, a + 1);
      else g.i.push(c, a + 1, a);
    }
  }
  return g;
}

/** Add geometry that should show a flat colour (no camo): its UVs are pinned to one texel. */
function flat(g, fn) {
  const s = g.count;
  fn();
  for (let i = s; i < g.count; i++) {
    g.uv[i * 2] = FLAT_U;
    g.uv[i * 2 + 1] = FLAT_V;
  }
}

// ---- character mesh ---------------------------------------------------------------------------------
function buildParts(team, vi = 0) {
  const V = VARIANTS[vi] || {};
  const cal = CAL[V.camo || 0] || CAL[0] || { u: FLAT_U, v: FLAT_V, K };
  FLAT_U = cal.u; // the flat helper() reads these; set per pattern before any geometry is built
  FLAT_V = cal.v;
  K = cal.K;
  const wear = V.wear ?? 1;
  const L = { ...LOOKS[team] };
  if (V.face) L.face = V.face;
  if (V.tint) {
    L.cloth = mulc(L.cloth, V.tint);
    L.trousers = mulc(L.trousers, V.tint);
    L.vest = mulc(L.vest, V.tint);
    L.pouch = mulc(L.pouch, V.tint);
    L.helmet = mulc(L.helmet, V.tint);
  }
  const pack = !!V.pack;
  const C = (c) => mulc(c, K);
  const shirt = C(L.cloth);
  const trousers = C(L.trousers);
  const vest = C(L.vest);
  const pouch = C(L.pouch);
  const helmet = C(L.helmet);
  const web = C(mulc(L.vest, 1.9));
  const boot = C(L.boot);
  const sole = C(SOLE);
  const glove = C(L.glove);
  const pad = C(PAD);
  const dark = C(DARK);
  const skin = C(L.skin);
  const mask = L.face === 'mask';

  // ---------- hips: seat, shirt hem, battle belt, pouches ----------
  const hips = new GeoBuilder();
  tube(hips, [[-0.17, 0, 0.004, 0.12, 0.092], [-0.11, 0, 0.004, 0.16, 0.11], [-0.02, 0, 0.002, 0.166, 0.112], [0.05, 0, 0, 0.156, 0.102]], { color: trousers, seg: 14, capBottom: true });
  weather(hips, wear, (x, y) => 1 - 0.1 * sstep(-0.05, -0.17, y));
  flat(hips, () => {
    tube(hips, [[0.0, 0, 0, 0.167, 0.115, 0.5], [0.068, 0, 0, 0.163, 0.112, 0.5]], { color: vest, seg: 16, capTop: true, capBottom: true });
    tube(hips, [[0.012, 0, 0, 0.171, 0.118, 0.5], [0.026, 0, 0, 0.171, 0.118, 0.5]], { color: web, seg: 16 });
    tube(hips, [[0.044, 0, 0, 0.168, 0.116, 0.5], [0.056, 0, 0, 0.167, 0.115, 0.5]], { color: web, seg: 16 });
    hips.box(0, 0.034, -0.117, 0.052, 0.042, 0.012, { color: dark });
    for (const sx of [-1, 1]) {
      hips.rbox(sx * 0.09, -0.012, -0.112, 0.066, 0.09, 0.036, { color: pouch, bevel: 0.008 });
      hips.box(sx * 0.09, 0.016, -0.132, 0.058, 0.012, 0.005, { color: web });
      hips.box(sx * 0.09, -0.03, -0.132, 0.058, 0.006, 0.005, { color: web });
    }
    hips.rbox(-0.128, -0.035, 0.088, 0.085, 0.11, 0.05, { color: pouch, bevel: 0.012 });
    hips.rbox(0, 0.0, 0.127, 0.13, 0.08, 0.045, { color: pouch, bevel: 0.01 });
    hips.box(0, 0.022, 0.151, 0.11, 0.012, 0.005, { color: web });
    hips.rbox(0.112, -0.005, 0.104, 0.055, 0.085, 0.045, { color: pouch, bevel: 0.008 });
  });

  // ---------- spine: abdomen + cummerbund ----------
  const spine = new GeoBuilder();
  tube(spine, [[-0.04, 0, 0, 0.152, 0.098], [0.06, 0, -0.003, 0.148, 0.097], [0.19, 0, -0.008, 0.16, 0.105, 0.2]], { color: shirt, seg: 14 });
  flat(spine, () => {
    tube(spine, [[0.02, 0, -0.002, 0.165, 0.115, 0.45], [0.19, 0, -0.006, 0.173, 0.122, 0.45]], { color: vest, seg: 16, capBottom: true });
    for (const yy of [0.055, 0.1, 0.145]) tube(spine, [[yy - 0.01, 0, -0.004, 0.169, 0.12, 0.45], [yy + 0.01, 0, -0.004, 0.17, 0.121, 0.45]], { color: web, seg: 16 });
    for (const sx of [-1, 1]) {
      spine.rbox(sx * 0.177, 0.1, -0.01, 0.03, 0.1, 0.085, { color: pouch, bevel: 0.007 });
      spine.box(sx * 0.194, 0.125, -0.01, 0.004, 0.012, 0.075, { color: web });
    }
    spine.rbox(-0.105, 0.12, 0.112, 0.058, 0.12, 0.034, { color: dark, bevel: 0.005 });
    spine.cyl(-0.118, 0.26, 0.116, 0.004, 0.003, 0.17, { color: dark, seg: 5 });
    spine.box(-0.105, 0.14, 0.131, 0.03, 0.03, 0.004, { color: web });
  });

  // ---------- chest: ribcage + plate carrier ----------
  const chest = new GeoBuilder();
  tube(
    chest,
    [[-0.02, 0, -0.008, 0.16, 0.106, 0.2], [0.08, 0, -0.012, 0.178, 0.116, 0.25, 0.45], [0.17, 0, -0.008, 0.18, 0.11, 0.25, 0.4], [0.225, 0, 0, 0.15, 0.088, 0.2], [0.262, 0, 0.006, 0.085, 0.066]],
    { color: shirt, seg: 14 },
  );
  flat(chest, () => {
    chest.rbox(0, 0.085, -0.126, 0.25, 0.25, 0.03, { color: vest, bevel: 0.012 });
    chest.rbox(0, 0.2, -0.12, 0.2, 0.07, 0.03, { color: vest, bevel: 0.012 });
    chest.rbox(0, 0.1, 0.113, 0.255, 0.27, 0.03, { color: vest, bevel: 0.012 });
    for (const sx of [-1, 1]) {
      chest.rbox(sx * 0.085, 0.252, -0.008, 0.062, 0.03, 0.215, { color: vest, bevel: 0.01, rx: 0.1 });
      chest.rbox(sx * 0.085, 0.2, -0.118, 0.05, 0.1, 0.012, { color: vest, bevel: 0.004, rx: -0.2 });
      chest.rbox(sx * 0.085, 0.2, 0.108, 0.05, 0.1, 0.012, { color: vest, bevel: 0.004, rx: 0.2 });
    }
    chest.rbox(0, 0.175, -0.143, 0.15, 0.07, 0.012, { color: pouch, bevel: 0.004 });
    // C5 readable patch: a dark rim on the pouch frames the team patch so it reads at range
    chest.box(0, 0.176, -0.15, 0.089, 0.04, 0.004, { color: dark });
    chest.box(0, 0.19, -0.151, 0.11, 0.01, 0.004, { color: web });
    chest.box(0, 0.163, -0.151, 0.11, 0.01, 0.004, { color: web });
    for (let i = -1; i <= 1; i++) {
      const x = i * 0.072;
      chest.rbox(x, 0.03, -0.16, 0.062, 0.125, 0.034, { color: pouch, bevel: 0.007 });
      chest.box(x, 0.057, -0.179, 0.056, 0.012, 0.005, { color: web });
      chest.rbox(x, 0.105, -0.157, 0.05, 0.036, 0.022, { color: dark, bevel: 0.004 });
      chest.box(x, 0.127, -0.157, 0.04, 0.008, 0.014, { color: C([0.1, 0.095, 0.085]) });
    }
    chest.box(0, 0.185, 0.13, 0.2, 0.012, 0.004, { color: web });
    chest.box(0, 0.14, 0.13, 0.2, 0.012, 0.004, { color: web });
    chest.rbox(0, 0.05, 0.138, 0.17, 0.11, 0.026, { color: pouch, bevel: 0.008 });
    chest.box(0, 0.07, 0.153, 0.15, 0.012, 0.004, { color: web });
    if (pack) {
      // assault pack riding the back plate, clear of the team patch above it
      chest.rbox(0, 0.06, 0.165, 0.21, 0.24, 0.1, { color: pouch, bevel: 0.016 });
      chest.rbox(0, 0.145, 0.16, 0.15, 0.06, 0.075, { color: pouch, bevel: 0.014 });
      chest.box(0, 0.1, 0.217, 0.17, 0.035, 0.008, { color: web });
      chest.box(0, 0, 0.217, 0.17, 0.035, 0.008, { color: web });
      chest.box(0, 0.06, 0.218, 0.03, 0.22, 0.006, { color: web });
    }
    chest.rbox(0, 0.243, 0.12, 0.085, 0.02, 0.016, { color: web, bevel: 0.005 });
    tube(chest, [[0.235, 0, 0.006, 0.078, 0.068], [0.29, 0, 0.002, 0.06, 0.058]], { color: shirt, seg: 10 });
  });
  const bandolier = new GeoBuilder(); // C2: a shell bandolier, shoulder to opposite hip (shotgun)
  {
    const pouch = C(DARK);
    const brass = C([0.34, 0.25, 0.09]);
    for (let i = 0; i < 7; i++) {
      const u = i / 6;
      const x = -0.09 + u * 0.18;
      const y = 0.2 - u * 0.2;
      bandolier.rbox(x, y, -0.15, 0.03, 0.04, 0.026, { color: pouch, bevel: 0.005 });
      bandolier.box(x, y + 0.024, -0.15, 0.012, 0.008, 0.012, { color: brass });
    }
    bandolier.box(0, 0.1, -0.138, 0.28, 0.024, 0.005, { color: web, rz: Math.atan2(-0.2, 0.18) });
  }
  const chestK = new GeoBuilder();
  chestK.box(0, 0.176, -0.1535, 0.075, 0.028, 0.004, { color: WHITE });
  chestK.box(0, 0.215, 0.1305, 0.13, 0.04, 0.004, { color: WHITE });

  // ---------- neck: skin + shemagh ----------
  const neck = new GeoBuilder();
  flat(neck, () => {
    tube(neck, [[-0.03, 0, 0.004, 0.056, 0.056], [0.1, 0, 0, 0.05, 0.052]], { color: skin, seg: 10 });
    tube(neck, [[-0.04, 0, -0.004, 0.08, 0.076, 0.2], [0.0, 0, -0.01, 0.092, 0.088, 0.2], [0.035, 0, -0.012, 0.084, 0.082, 0.2], [0.065, 0, -0.01, 0.068, 0.068]], { color: C(L.scarf), seg: 12 });
  });

  // ---------- head: face, helmet, headset ----------
  const head = new GeoBuilder();
  const shroud = new GeoBuilder(); // C2: NVG shroud + counterweight — the SMG's cut-down helmet leaves them off
  const earpro = new GeoBuilder(); // C2: shotgun ear protection
  // A band of boxes along a superellipse arc (the shape of the head's cross-section), for wrap-around
  // eyewear. pts are [x, z] pairs; `notch` lifts the middle segments clear of the nose.
  const band = (g, pts, y, h, t, col, notch = 0) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, z0] = pts[i];
      const [x1, z1] = pts[i + 1];
      const dx = x1 - x0;
      const dz = z1 - z0;
      const mid = notch > 0 && Math.abs(x0 + x1) < 0.024;
      g.box((x0 + x1) / 2, y + (mid ? notch / 2 : 0), (z0 + z1) / 2, Math.hypot(dx, dz) + 0.0015, mid ? h - notch : h, t, { color: col, ry: Math.atan2(-dz, dx) });
    }
  };
  const arc = (Rx, Rz, cz0, e, a0, a1, n) => {
    const out = [];
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n;
      const sn = Math.sin(a);
      const cs = Math.cos(a);
      out.push([Rx * Math.sign(sn) * Math.pow(Math.abs(sn), e), cz0 - Rz * Math.pow(Math.abs(cs), e)]);
    }
    return out;
  };
  flat(head, () => {
    const fc = mask ? C(L.beard) : skin;
    // skull and face: chin, jaw, cheeks, temples, crown (the face is flatter than the back of the head)
    tube(
      head,
      [
        [-0.04, 0, -0.034, 0.03, 0.034, 0, 0.2],
        [-0.018, 0, -0.026, 0.052, 0.06, 0.1, 0.3],
        [0.012, 0, -0.018, 0.066, 0.078, 0.15, 0.35],
        [0.045, 0, -0.012, 0.073, 0.087, 0.15, 0.35],
        [0.08, 0, -0.008, 0.0765, 0.092, 0.1, 0.3],
        [0.115, 0, -0.003, 0.0765, 0.095, 0.1, 0.25],
        [0.155, 0, 0.003, 0.074, 0.094],
        [0.19, 0, 0.008, 0.064, 0.084],
        [0.208, 0, 0.01, 0.04, 0.055],
      ],
      { color: fc, seg: 20, capTop: true, capBottom: true },
    );
    // nose: bridge, tip, base
    tube(head, [[0.106, 0, -0.097, 0.008, 0.006], [0.086, 0, -0.104, 0.0095, 0.011], [0.062, 0, -0.108, 0.0135, 0.017], [0.05, 0, -0.106, 0.015, 0.016], [0.043, 0, -0.098, 0.011, 0.009]], { color: fc, seg: 8, capTop: true, capBottom: true });
    head.rbox(0, 0.111, -0.096, 0.112, 0.016, 0.014, { color: fc, bevel: 0.005 }); // brow
    // C1: eyes and brows. Each eye is a white ball set into a shadowed socket, with a dark iris and a
    // pupil on its front; the brows are dark hair bars riding the ridge. Lenses and frames sit over them.
    const socket = mulc(skin, 0.8);
    const brow = mask ? mulc(C(L.beard), 1.0) : C(L.beard);
    const sclera = C([0.8, 0.78, 0.74]);
    const iris = C(team === 'blue' ? [0.12, 0.22, 0.28] : [0.16, 0.11, 0.06]);
    const pupil = C([0.01, 0.01, 0.012]);
    // C1 skin at close range: cheekbones catch the light a shade warmer, the bridge between the brows sits in shadow
    head.rbox(0, 0.1, -0.1, 0.014, 0.02, 0.01, { color: mulc(skin, 0.86), bevel: 0.004 });
    for (const sx of [-1, 1]) {
      const ex = sx * 0.034;
      head.rbox(ex, 0.089, -0.084, 0.03, 0.02, 0.022, { color: socket, bevel: 0.006 }); // socket
      head.sphere(ex, 0.089, -0.0985, 0.0105, 0.0105, 0.0105, { color: sclera }); // eyeball
      head.sphere(ex, 0.089, -0.1055, 0.0066, 0.0066, 0.0042, { color: iris }); // iris
      head.sphere(ex, 0.089, -0.1085, 0.0031, 0.0031, 0.0022, { color: pupil }); // pupil
      head.sphere(ex + sx * 0.0012, 0.0915, -0.1092, 0.0011, 0.0011, 0.0008, { color: C([0.96, 0.95, 0.92]) }); // moist catchlight on the cornea
      head.rbox(ex * 1.02, 0.106, -0.1, 0.034, 0.007, 0.012, { color: brow, bevel: 0.002 }); // brow hair
    }
    // face detail (close range): ears under the helmet rim, a soft lid crease over each eye, dark nostrils
    for (const sx of [-1, 1]) {
      head.rbox(sx * 0.083, 0.03, 0.004, 0.014, 0.042, 0.028, { color: mulc(skin, 0.96), bevel: 0.005 }); // ear
      head.box(sx * 0.09, 0.03, 0.008, 0.004, 0.022, 0.012, { color: mulc(skin, 0.6) }); // ear canal shadow
      head.rbox(sx * 0.034, 0.1, -0.09, 0.03, 0.0032, 0.007, { color: mulc(skin, 0.8), bevel: 0.0015 }); // lid crease
      head.sphere(sx * 0.0055, 0.0458, -0.1036, 0.0026, 0.0021, 0.0019, { color: mulc(skin, 0.42) }); // nostril
    }
    if (!mask) {
      // beard along the jaw and chin, moustache, mouth, sideburns, hair at the nape
      const bd = C(L.beard);
      tube(head, [[-0.048, 0, -0.037, 0.034, 0.039, 0, 0.2], [-0.023, 0, -0.03, 0.0575, 0.066, 0.1, 0.3], [0.008, 0, -0.021, 0.0705, 0.083, 0.15, 0.35], [0.034, 0, -0.016, 0.0755, 0.089, 0.15, 0.35]], { color: bd, seg: 16 });
      head.rbox(0, -0.018, -0.082, 0.054, 0.05, 0.034, { color: bd, bevel: 0.02 }); // rounded chin pad
      head.box(0, 0.02, -0.1065, 0.03, 0.005, 0.004, { color: C([0.13, 0.055, 0.045]) });
      for (const sx of [-1, 1]) head.box(sx * 0.0755, 0.068, -0.03, 0.006, 0.075, 0.03, { color: bd });
      head.rbox(0, 0.072, 0.062, 0.13, 0.09, 0.07, { color: bd, bevel: 0.022 });
    }
    // high-cut ballistic helmet: shell, rim, side rails, NVG shroud, velcro, counterweight
    const hc = helmet;
    tube(head, [[0.112, 0, 0.012, 0.1, 0.124, 0.25], [0.15, 0, 0.012, 0.104, 0.127, 0.2], [0.19, 0, 0.012, 0.103, 0.125, 0.15], [0.222, 0, 0.012, 0.09, 0.111, 0.1], [0.245, 0, 0.012, 0.064, 0.08, 0.05], [0.256, 0, 0.012, 0.03, 0.038]], { color: hc, seg: 20, capTop: true });
    tube(head, [[0.105, 0, 0.012, 0.1015, 0.1255, 0.25], [0.118, 0, 0.012, 0.1015, 0.1255, 0.25]], { color: mulc(hc, 0.55), seg: 20 });
    head.box(0, 0.2555, 0.02, 0.05, 0.004, 0.06, { color: mulc(hc, 1.7) });
    shroud.rbox(0, 0.166, -0.117, 0.05, 0.045, 0.014, { color: dark, bevel: 0.004 });
    shroud.box(0, 0.166, -0.126, 0.028, 0.02, 0.006, { color: C([0.06, 0.06, 0.06]) });
    shroud.rbox(0, 0.138, 0.137, 0.075, 0.05, 0.024, { color: dark, bevel: 0.006 });
    for (const sx of [-1, 1]) {
      head.rbox(sx * 0.1045, 0.134, 0.02, 0.008, 0.02, 0.13, { color: dark, bevel: 0.003 });
      head.box(sx * 0.1035, 0.196, 0.02, 0.004, 0.03, 0.07, { color: mulc(hc, 1.7) });
      // chin strap down to the chin cup
      head.box(sx * 0.0785, 0.05, -0.05, 0.004, 0.115, 0.011, { color: dark, rz: -sx * 0.22, rx: 0.3 });
      // headset: ear cup under the helmet's cut, arm up to the rail
      head.rbox(sx * 0.09, 0.07, 0.022, 0.03, 0.076, 0.064, { color: C([0.03, 0.032, 0.03]), bevel: 0.012 });
      head.box(sx * 0.106, 0.07, 0.022, 0.004, 0.05, 0.04, { color: dark });
      head.box(sx * 0.101, 0.116, 0.03, 0.008, 0.04, 0.012, { color: dark });
    }
    for (const sx of [-1, 1]) {
      // ear pro: a stiff cup over each ear, a shade wider than the headset cup underneath
      earpro.rbox(sx * 0.1, 0.075, 0.0, 0.036, 0.1, 0.095, { color: C([0.03, 0.03, 0.028]), bevel: 0.014 });
      earpro.rbox(sx * 0.1, 0.075, 0.0, 0.01, 0.06, 0.06, { color: C([0.12, 0.11, 0.09]), bevel: 0.004 }); // pad seam
    }
    head.rbox(0, -0.03, mask ? -0.084 : -0.1, 0.07, 0.018, 0.03, { color: dark, bevel: 0.006 });
    // boom microphone on the left
    head.box(-0.084, 0.044, -0.05, 0.006, 0.006, 0.1, { color: dark, ry: -0.35 });
    head.rbox(-0.064, 0.04, -0.098, 0.016, 0.014, 0.014, { color: dark, bevel: 0.004 });
  });
  const headK = new GeoBuilder();
  headK.box(0, 0.192, 0.1395, 0.075, 0.03, 0.004, { color: WHITE });
  for (const sx of [-1, 1]) headK.box(sx * 0.1045, 0.172, 0.03, 0.004, 0.024, 0.05, { color: WHITE });
  const glass = new GeoBuilder();
  const lens = new GeoBuilder();
  if (L.eyewear === 'shades') {
    // wrap-around ballistic glasses: one curved lens with a nose notch, a brow bar, temple arms
    band(glass, arc(0.0835, 0.1, -0.0055, 0.62, -1.0, 1.0, 10), 0.089, 0.034, 0.007, WHITE, 0.012);
    flat(head, () => band(head, arc(0.083, 0.0995, -0.0055, 0.62, -1.0, 1.0, 10), 0.1075, 0.006, 0.011, dark));
    for (const sx of [-1, 1]) head.box(sx * 0.079, 0.094, -0.035, 0.005, 0.009, 0.08, { color: dark });
  } else {
    // goggles: a deep frame, an amber lens, a strap round the back of the head
    flat(head, () => {
      band(head, arc(0.086, 0.103, -0.0055, 0.62, -0.95, 0.95, 10), 0.09, 0.056, 0.016, dark);
      band(head, arc(0.0815, 0.0985, -0.005, 0.62, 0.95, 2 * PI - 0.95, 16), 0.092, 0.028, 0.006, dark);
    });
    band(lens, arc(0.0885, 0.1085, -0.0055, 0.62, -0.8, 0.8, 10), 0.09, 0.038, 0.008, WHITE, 0.008);
  }

  // ---------- arms ----------
  const upperArm = (side) => {
    const g = new GeoBuilder();
    tube(g, [[-0.29, 0, 0, 0.047, 0.049], [-0.2, 0, 0.002, 0.054, 0.056], [-0.09, 0, 0.002, 0.061, 0.063], [-0.02, 0, 0, 0.064, 0.066], [0.04, 0, 0, 0.054, 0.058]], { color: shirt, seg: 10, capTop: true });
    flat(g, () => {
      g.rbox(side * 0.056, -0.11, 0, 0.012, 0.085, 0.075, { color: shirt, bevel: 0.004 });
      g.rbox(0, -0.262, 0.03, 0.07, 0.09, 0.034, { color: pad, bevel: 0.012 });
      g.box(0, -0.245, 0.049, 0.05, 0.012, 0.004, { color: dark });
      tube(g, [[-0.212, 0, 0, 0.053, 0.055], [-0.198, 0, 0, 0.053, 0.055]], { color: web, seg: 10 });
    });
    weather(g, wear, (x, y) => (y > -0.05 ? 1.05 : 1 - 0.1 * sstep(-0.2, -0.29, y)));
    const k = new GeoBuilder();
    k.box(side * 0.064, -0.11, 0, 0.005, 0.06, 0.055, { color: WHITE });
    return [g, k];
  };
  const foreArm = () => {
    const g = new GeoBuilder();
    tube(g, [[-0.265, 0, 0, 0.036, 0.038], [-0.2, 0, 0.002, 0.043, 0.045], [-0.09, 0, 0.004, 0.051, 0.053], [-0.015, 0, 0, 0.05, 0.053], [0.02, 0, 0, 0.042, 0.046]], { color: shirt, seg: 10, capTop: true, capBottom: true });
    flat(g, () => {
      tube(g, [[-0.238, 0, 0, 0.036, 0.038], [-0.214, 0, 0, 0.038, 0.04]], { color: web, seg: 10 });
      g.rbox(0, -0.2, -0.041, 0.03, 0.034, 0.012, { color: dark, bevel: 0.004 });
      g.rbox(0, 0.0, 0.03, 0.066, 0.07, 0.032, { color: pad, bevel: 0.012 });
    });
    weather(g, wear, (x, y) => 1 - 0.14 * sstep(-0.12, -0.265, y));
    return g;
  };
  // Hand in "palm space": +Y from the wrist to the knuckles, +Z back of the hand, thumb on -side * X.
  // The fingers curl around a cylinder of radius r whose axis is X (the thing being gripped).
  const hand = (side, r, sweep, wr = r) => {
    const g = new GeoBuilder();
    const panel = mulc(glove, 0.62);
    flat(g, () => {
      // palm: a slab that widens from the wrist to the knuckles
      tube(g, [[0.0, 0, 0.001, 0.032, 0.014, 0.6], [0.03, 0, 0.002, 0.039, 0.0155, 0.6], [0.068, 0, 0.002, 0.0425, 0.015, 0.6], [0.09, 0, 0.001, 0.041, 0.0125, 0.6]], { color: glove, seg: 12, capTop: true, capBottom: true });
      // glove details: padded back panel, hard knuckles, wrist strap, cuff
      g.rbox(0, 0.046, 0.0158, 0.056, 0.046, 0.006, { color: panel, bevel: 0.0028 });
      // fingers: one smooth tube per finger, curled round the gripped cylinder (the trigger finger lies straighter).
      // The tube centreline sits one finger radius off the grip, so the finger surface rests on it.
      const cy = 0.078;
      const cz = -0.014 - r;
      const Rc = wr + 0.002; // tubes sit on the handguard surface, a little embedded, so no finger floats off it
      const phi0 = Math.atan2(-(0.008 + r), 0.085 - cy);
      const I = new THREE.Matrix4();
      const K = 10;
      for (let i = 0; i < 4; i++) {
        const x = (i - 1.5) * 0.0195;
        const sw = side > 0 && i === 0 ? sweep * 0.82 : sweep;
        const pts = [];
        for (let k = 0; k <= K; k++) {
          const phi = phi0 + (k / K) * sw;
          pts.push(new THREE.Vector3(x, cy + Rc * Math.cos(phi), cz - Rc * Math.sin(phi)));
        }
        const tg = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 18, 0.0085, 8, false);
        g.add(tg, I, glove);
        tg.dispose();
        g.sphere(pts[0].x, pts[0].y, pts[0].z, 0.0086, 0.0086, 0.0086, { color: glove });
        g.sphere(pts[K].x, pts[K].y, pts[K].z, 0.0082, 0.0082, 0.0082, { color: glove });
      }
      // thumb: a smooth tube reaching round the other side, with a rounded tip
      const tp = [
        new THREE.Vector3(-side * 0.03, 0.03, -0.004),
        new THREE.Vector3(-side * 0.05, 0.056, -0.018),
        new THREE.Vector3(-side * 0.06, 0.08, -0.04),
      ];
      const tt = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(tp), 12, 0.0098, 8, false);
      g.add(tt, I, glove);
      tt.dispose();
      g.sphere(tp[2].x, tp[2].y, tp[2].z, 0.0098, 0.0098, 0.0098, { color: glove });
    });
    return g;
  };

  // ---------- legs ----------
  const thigh = (side) => {
    const g = new GeoBuilder();
    tube(g, [[-0.435, 0, 0, 0.068, 0.072], [-0.33, 0, -0.004, 0.074, 0.08], [-0.2, 0, -0.004, 0.084, 0.09], [-0.07, 0, 0, 0.091, 0.097], [0.035, 0, 0, 0.085, 0.09]], { color: trousers, seg: 12, capTop: true });
    flat(g, () => {
      if (side > 0) {
        // drop-leg holster with the pistol grip showing
        g.rbox(side * 0.097, -0.15, -0.005, 0.034, 0.16, 0.08, { color: dark, bevel: 0.008 });
        g.rbox(side * 0.101, -0.06, 0.012, 0.03, 0.07, 0.05, { color: C([0.03, 0.03, 0.032]), bevel: 0.006, rx: 0.18 });
        tube(g, [[-0.3, 0, 0, 0.077, 0.083], [-0.278, 0, 0, 0.078, 0.084]], { color: web, seg: 12 });
        tube(g, [[-0.21, 0, 0, 0.086, 0.092], [-0.19, 0, 0, 0.087, 0.093]], { color: web, seg: 12 });
      } else {
        g.rbox(side * 0.087, -0.2, 0, 0.022, 0.15, 0.11, { color: mulc(trousers, 1.15), bevel: 0.006 });
        g.box(side * 0.1, -0.15, 0, 0.004, 0.014, 0.1, { color: mulc(trousers, 0.75) });
      }
      g.rbox(0, -0.395, -0.056, 0.1, 0.12, 0.04, { color: pad, bevel: 0.016 });
      g.rbox(0, -0.395, -0.079, 0.064, 0.07, 0.012, { color: dark, bevel: 0.005 });
    });
    weather(g, wear, (x, y) => 1 - 0.16 * sstep(-0.2, -0.43, y));
    return g;
  };
  const shin = () => {
    const g = new GeoBuilder();
    tube(g, [[-0.4, 0, 0.004, 0.056, 0.06], [-0.3, 0, 0.008, 0.062, 0.068], [-0.17, 0, 0.012, 0.066, 0.075], [-0.07, 0, 0.006, 0.066, 0.072], [0.02, 0, 0, 0.064, 0.068]], { color: trousers, seg: 12, capTop: true });
    flat(g, () => {
      tube(g, [[-0.405, 0, 0.004, 0.06, 0.064], [-0.372, 0, 0.004, 0.063, 0.067]], { color: mulc(trousers, 0.8), seg: 12 });
      g.rbox(0, -0.04, -0.055, 0.096, 0.11, 0.038, { color: pad, bevel: 0.016 });
      g.box(0, -0.115, -0.045, 0.074, 0.02, 0.03, { color: web });
      tube(g, [[-0.445, 0, 0.004, 0.056, 0.062], [-0.375, 0, 0.004, 0.059, 0.065]], { color: boot, seg: 10 });
    });
    weather(g, wear, (x, y) => 1 - 0.24 * sstep(-0.1, -0.4, y));
    return g;
  };
  const foot = () => {
    const g = new GeoBuilder();
    flat(g, () => {
      tube(g, [[-0.08, 0, -0.04, 0.046, 0.125], [-0.065, 0, -0.04, 0.048, 0.125], [-0.04, 0, -0.03, 0.047, 0.11], [-0.012, 0, -0.012, 0.045, 0.08], [0.02, 0, 0, 0.043, 0.058], [0.05, 0, 0.004, 0.044, 0.052]], { color: boot, seg: 10, capTop: true, capBottom: true });
      g.rbox(0, -0.089, -0.04, 0.1, 0.022, 0.264, { color: sole, bevel: 0.006 });
      g.box(0, -0.012, -0.075, 0.03, 0.012, 0.09, { color: dark, rx: 0.5 });
    });
    return g;
  };

  const B = (g) => g.build();
  // C5 weathering: shirt sleeves and torso dust low down and lighter where the shoulders rub
  weather(chest, wear, (x, y) => (y > 0.2 ? 1.06 : 1 - 0.14 * sstep(0.04, -0.02, y)));
  const [aL, aLk] = upperArm(-1);
  const [aR, aRk] = upperArm(1);
  const fa = foreArm();
  return {
    hips: B(hips),
    spine: B(spine),
    chest: B(chest),
    chestK: B(chestK),
    neck: B(neck),
    head: B(head),
    headK: B(headK),
    shroud: B(shroud),
    earpro: B(earpro),
    bandolier: B(bandolier),
    glass: B(glass),
    lens: B(lens),
    armL: B(aL),
    armR: B(aR),
    armLk: B(aLk),
    armRk: B(aRk),
    fore: B(fa),
    handL: B(hand(-1, 0.04, 3.5, 0.0215)), // the free-float handguard is 43 mm wide: the fingers wrap that, not the 40 mm palm axis
    handR: B(hand(1, 0.024, 4.3)),
    thighL: B(thigh(-1)),
    thighR: B(thigh(1)),
    shin: B(shin()),
    foot: B(foot()),
  };
}

// ---- materials --------------------------------------------------------------------------------------
let MAT = null;
function materials(game) {
  if (MAT) return MAT;
  const cals = [game.tex.surfaces.camo, game.tex.surfaces.camoB, game.tex.surfaces.camoC];
  CAL = cals.map((t) => calibrate(t && t.map));
  const full = game.matsFull;
  const lite = game.matsLite;
  const clone = (m) => {
    const ud = m.userData;
    m.userData = {};
    const c = m.clone();
    m.userData = ud;
    c.onBeforeCompile = m.onBeforeCompile;
    c.customProgramCacheKey = m.customProgramCacheKey;
    return c;
  };
  const pair = (name, tweak) => {
    const f = clone(full[name]);
    const l = clone(lite[name]);
    if (tweak) tweak(f, l);
    f.userData.lite = l;
    l.userData.full = f;
    return f;
  };
  MAT = {
    // C5: one cloth pattern per variant (a mock material set without them falls back to the base cloth)
    body: [pair('cloth'), pair(full.clothB ? 'clothB' : 'cloth'), pair(full.clothC ? 'clothC' : 'cloth')],
    glass: pair('gear', (f, l) => {
      f.color.setRGB(0.035, 0.04, 0.045);
      f.roughness = 0.16;
      f.metalness = 0.7;
      f.envMapIntensity = 1.0;
      l.color.setRGB(0.05, 0.055, 0.06);
    }),
    lens: pair('gear', (f, l) => {
      f.color.setRGB(0.95, 0.4, 0.12);
      f.roughness = 0.12;
      f.metalness = 1;
      l.color.setRGB(0.85, 0.36, 0.12);
    }),
    accent: {},
    gun: full.gunPoly,
  };
  for (const team of ['blue', 'red']) {
    const a = LOOKS[team].accent;
    MAT.accent[team] = pair('gear', (f, l) => {
      f.color.setRGB(a[0] * 0.8, a[1] * 0.8, a[2] * 0.8);
      f.emissive.setRGB(a[0] * 0.6, a[1] * 0.6, a[2] * 0.6);
      f.roughness = 0.7;
      f.metalness = 0;
      l.color.setRGB(a[0] * 0.9, a[1] * 0.9, a[2] * 0.9);
    });
  }
  return MAT;
}

// ---- IK helpers -------------------------------------------------------------------------------------
const _m = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();
const _m3 = new THREE.Matrix4();
const _eul = new THREE.Euler(0, 0, 0, 'YXZ');
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _q3 = new THREE.Quaternion();
const _qU = new THREE.Quaternion();
const _qF = new THREE.Quaternion();
const _qH = new THREE.Quaternion();
const _scl = new THREE.Vector3();
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _hip = new THREE.Vector3();
const _ankL = new THREE.Vector3();
const _ankR = new THREE.Vector3();
const _sh = new THREE.Vector3();
const _wr = new THREE.Vector3();
const _wrG = new THREE.Vector3(); // reload gesture: magazine well
const _wrN = new THREE.Vector3(); // reload gesture: normal support wrist to blend back to
const _pole = new THREE.Vector3();
const _hinge = new THREE.Vector3();
const _pChest = new THREE.Vector3();
const _qChest = new THREE.Quaternion();
const _pGun = new THREE.Vector3();
const _qGun = new THREE.Quaternion();
const _sup = [0, 0, 0];

function basisQuat(x, y, z) {
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

/** Orientation of a limb bone that points along `dir` (its local -Y) and hinges about `hinge` (local X). */
function boneQuat(out, dir, hinge) {
  const yx = -dir.x;
  const yy = -dir.y;
  const yz = -dir.z;
  const d = hinge.x * yx + hinge.y * yy + hinge.z * yz;
  let xx = hinge.x - yx * d;
  let xy = hinge.y - yy * d;
  let xz = hinge.z - yz * d;
  const xl = Math.hypot(xx, xy, xz) || 1;
  xx /= xl;
  xy /= xl;
  xz /= xl;
  const zx = xy * yz - xz * yy;
  const zy = xz * yx - xx * yz;
  const zz = xx * yy - xy * yx;
  _m.set(xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0, 0, 0, 0, 1);
  return out.setFromRotationMatrix(_m);
}

// Hand orientation relative to the rifle (gun space). Palm space: X across the palm, Y wrist ->
// knuckles, Z back of the hand. The right hand wraps the pistol grip, the left cups the handguard.
const HAND_R = basisQuat(new THREE.Vector3(0, -0.958, 0.287), new THREE.Vector3(0, -0.287, -0.958), new THREE.Vector3(1, 0, 0));
const HAND_L = basisQuat(new THREE.Vector3(0, 0, -1), new THREE.Vector3(0.87, 0.5, 0), new THREE.Vector3(0.5, -0.87, 0));
const GRIP_C_R = new THREE.Vector3(0, 0.078, -0.038); // centre of the gripped cylinder in palm space
const GRIP_C_L = new THREE.Vector3(0, 0.078, -0.054);
const POLE_R = new THREE.Vector3(0.55, -0.8, 0.25);
const POLE_L = new THREE.Vector3(-0.45, -0.85, 0.1);

// Rifle poses in chest space (the aim pose is built in root space so it points exactly where the
// soldier looks).
const LOW = { p: [0.12, 0.04, -0.15], r: [-0.4, 0.4, 0.1] }; // stock in the shoulder pocket, muzzle at the ground ahead
const SPRINT = { p: [0.02, 0.17, -0.2], r: [0.5, 0.75, -0.25] };
const AIM_PIVOT = [0.05, 0.2, 0];
const AIM_OFF = [0.05, 0.115, -0.27];

/** Heel-to-toe roll of a planted foot through its stance (u = 0 heel strike .. 1 toe-off). */
function stancePitch(u) {
  if (u < 0.18) return 0.3 * (1 - u / 0.18);
  if (u > 0.6) return -0.8 * ((u - 0.6) / 0.4) ** 2;
  return 0;
}

/** Height (h) and pitch (p) of a foot in the air (u = 0 toe-off .. 1 heel strike). */
function swingPose(u, lift, pk, out) {
  const e = u * u * (3 - 2 * u);
  out.h = lift * Math.sin(PI * Math.pow(u, 0.68)); // peaks early: the heel kicks up behind, then the knee drives forward
  out.p = lerp(-0.8, 0.3, e) * pk - 0.3 * Math.sin(PI * u) * (1 - e);
  return out;
}
const _ft = { h: 0, p: 0 };

/** One foot's state. x / z / yaw are held in the body's frame but describe a spot on the ground. */
const newFoot = (side) => ({
  side,
  x: side * HIP_X * 1.4,
  z: 0.01,
  yaw: -side * 0.13, // toes out a little
  h: 0,
  p: 0,
  swing: false, // in the air
  manual: false, // a corrective step rather than a gait step
  u: 0, // progress through the swing
  u0: 0, // progress the swing started at
  T: 0.2, // seconds the swing takes when the gait is not driving it
  x0: 0,
  z0: 0,
  yaw0: 0,
  p0: 0,
  tx: side * HIP_X * 1.4, // where the foot is heading (smoothed)
  tz: 0.01,
  cool: 0,
  armed: true, // may lift off when the gait asks for it
});

const geoCache = {};

export class SoldierModel {
  constructor(game, team, variant = 0) {
    this.game = game;
    this.team = team;
    this.variant = variant;
    const M = materials(game);
    const key = team + variant;
    const P = geoCache[key] || (geoCache[key] = buildParts(team, variant));
    const body = M.body[variant] || M.body[0];
    const accent = M.accent[team];
    const mk = (geo, mat, parent) => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = false;
      m.receiveShadow = true;
      parent.add(m);
      return m;
    };
    const grp = (parent, x = 0, y = 0, z = 0) => {
      const g = new THREE.Group();
      g.position.set(x, y, z);
      g.rotation.order = 'YXZ';
      parent.add(g);
      return g;
    };
    this.root = new THREE.Group();
    this.hips = grp(this.root, 0, HIP_Y, 0);
    this.spine = grp(this.hips, 0, SPINE_Y, 0);
    this.chest = grp(this.spine, 0, CHEST_Y, 0);
    this.neck = grp(this.chest, 0, NECK_Y, 0);
    this.head = grp(this.neck, 0, HEAD_Y, 0);
    mk(P.hips, body, this.hips);
    mk(P.spine, body, this.spine);
    mk(P.chest, body, this.chest);
    mk(P.chestK, accent, this.chest);
    mk(P.neck, body, this.neck);
    mk(P.head, body, this.head);
    mk(P.headK, accent, this.head);
    // C2 class gear: toggled by weapon in setWeapon()
    this.gear = { shroud: mk(P.shroud, body, this.head), earpro: mk(P.earpro, body, this.head), bandolier: mk(P.bandolier, body, this.chest) };
    mk(P.glass, M.glass, this.head);
    if (team === 'red') mk(P.lens, M.lens, this.head);
    const arm = (side, geo, kgeo, handGeo) => {
      const a = grp(this.chest, side * SHOULDER[0], SHOULDER[1], SHOULDER[2]);
      const f = grp(a, 0, -UPPER, 0);
      const h = grp(f, 0, -FORE, 0);
      mk(geo, body, a);
      mk(kgeo, accent, a);
      mk(P.fore, body, f);
      mk(handGeo, body, h);
      return [a, f, h];
    };
    [this.armL, this.foreL, this.handL] = arm(-1, P.armL, P.armLk, P.handL);
    [this.armR, this.foreR, this.handR] = arm(1, P.armR, P.armRk, P.handR);
    const leg = (side, geo) => {
      const t = grp(this.hips, side * HIP_X, -HIP_DROP, 0);
      const s = grp(t, 0, -L_THIGH, 0);
      const f = grp(s, 0, -L_SHIN, 0);
      mk(geo, body, t);
      mk(P.shin, body, s);
      mk(P.foot, body, f);
      return [t, s, f];
    };
    [this.legL, this.shinL, this.footL] = leg(-1, P.thighL);
    [this.legR, this.shinR, this.footR] = leg(1, P.thighR);
    this.feet = [newFoot(-1), newFoot(1)];
    this.steps = 0;
    this.cadence = 0;
    this.gunMat = M.gun;
    this.gun = new THREE.Mesh(new THREE.BufferGeometry(), M.gun);
    this.gun.receiveShadow = true;
    this.gun.rotation.order = 'YXZ';
    this.chest.add(this.gun);
    this._groups = [this.hips, this.spine, this.chest, this.neck, this.head, this.armL, this.foreL, this.handL, this.armR, this.foreR, this.handR, this.legL, this.shinL, this.footL, this.legR, this.shinR, this.footR];
    setLite(this.root, !!game.lite);
    this.setWeapon('ar');
    this.revive(0, 0, 0, 0);
  }

  /** Put the model back into a neutral living pose at the given spot. */
  revive(x = 0, y = 0, z = 0, yaw = 0) {
    this.dead = null;
    this.root.visible = true;
    this.root.position.set(x, y, z);
    this.root.rotation.set(0, yaw, 0);
    for (const g of this._groups) g.quaternion.identity();
    this.hips.position.set(0, HIP_Y, 0);
    this.chest.position.set(0, CHEST_Y, 0);
    this.chest.add(this.gun);
    this.gun.position.set(LOW.p[0], LOW.p[1], LOW.p[2]);
    this.gun.rotation.set(LOW.r[0], LOW.r[1], LOW.r[2]);
    this.phase = Math.random();
    this.speedS = 0;
    this.aimS = 0;
    this.crouchS = 0;
    this.pitchS = 0;
    this.dirX = 0;
    this.dirZ = -1;
    this.accS = 0;
    this.turnS = 0;
    this.lastYaw = null;
    this.lastX = null;
    this.lastZ = null;
    for (const F of this.feet) Object.assign(F, newFoot(F.side));
    this.breath = Math.random() * TAU;
    this.idleT = Math.random() * 20;
    this.idleYaw = 0;
    this.idlePitch = 0;
    this.kick = 0;
    this.hitK = 0;
    this.hitDir = 0;
    this.snapK = 0; // C3: head snap from a head hit
    this.snapDir = 0;
    this.legK = 0; // C3: hip dip from a leg hit
    this.staggerT = 0; // C3: back-lurch from a heavy round
    this.sunK = undefined;
    this.sunS = undefined;
  }

  /** Swap the weapon the soldier carries (ar / smg / shotgun). */
  setWeapon(id) {
    // C2 silhouettes: AR = full high-cut helmet; SMG = cut-down helmet; shotgun = ear pro + shell bandolier
    this.gear.shroud.visible = id !== 'smg';
    this.gear.earpro.visible = id === 'shotgun';
    this.gear.bandolier.visible = id === 'shotgun';
    const G = botGun(id);
    this.gun.clear();
    if (G.parts) {
      // Saltline rifle: first group on the gun mesh, the rest as children (same transform)
      this.gun.geometry = G.parts[0].geometry;
      this.gun.material = botSalMat(G.parts[0].mat);
      for (let i = 1; i < G.parts.length; i++) this.gun.add(new THREE.Mesh(G.parts[i].geometry, botSalMat(G.parts[i].mat)));
    } else {
      this.gun.geometry = G.geometry;
      this.gun.material = this.gunMat;
    }
    this.wGrip = G.grip;
    this.wSupport = G.support;
    this.wMuzzle = G.muzzle;
    this.wMag = G.magPos || [0, -0.1, -0.05];
    this.aimY = 0.2 - G.sightY; // rifle height that puts the sight line at eye level
  }

  muzzleWorld(out) {
    this.gun.updateWorldMatrix(true, false);
    return out.set(this.wMuzzle[0], this.wMuzzle[1], this.wMuzzle[2]).applyMatrix4(this.gun.matrixWorld);
  }

  /** Lift a foot off the ground: it travels from where it is to where the gait wants it. */
  _step(F, u0, manual, T = 0) {
    F.swing = true;
    F.manual = manual;
    F.u = u0;
    F.u0 = u0;
    F.T = manual ? T : Math.max(0.1, ((1 - u0) * (1 - this.duty)) / Math.max(0.3, this.cadence));
    F.x0 = F.x;
    F.z0 = F.z;
    F.yaw0 = F.yaw;
    F.p0 = F.p;
    this.steps++;
  }

  /** Recoil kick when the weapon fires. */
  fire() {
    this.kick = 1;
  }

  /**
   * Flinch when hit; dir = -1 when the hit came from the soldier's left, 1 from the right.
   * C3: the reaction depends on where it lands (head snaps back, leg dips, body flinches) and a
   * heavy round (heavy = true) also staggers him back for a beat.
   */
  hit(dir = 0, part = 'body', heavy = false) {
    this.hitK = 1;
    this.hitDir = dir;
    if (part === 'head') {
      this.snapK = 1;
      this.snapDir = dir;
    } else if (part === 'leg') this.legK = 1;
    if (heavy) this.staggerT = 0.35;
  }

  /** s: { x, y, z, speed, vx, vz, aim (0/1), pitch, yaw } */
  animate(dt, s) {
    if (this.dead) return this._death(dt);
    dt = Math.min(dt, 0.1);
    const root = this.root;
    root.position.set(s.x, s.y, s.z);
    root.rotation.set(0, s.yaw, 0);
    const prevSpeed = this.speedS;
    this.speedS = damp(this.speedS, s.speed || 0, 10, dt);
    const sp = this.speedS;
    this.accS = damp(this.accS, clamp(dt > 0 ? (sp - prevSpeed) / dt : 0, -14, 14), 6, dt);
    const amp = sstep(0.08, 0.9, sp); // how much of the gait is active
    const runK = sstep(1.6, 4.2, sp);
    const aimIn = s.aim ? 1 : 0;
    this.aimS = damp(this.aimS, aimIn, aimIn ? 12 : 7, dt);
    const a = this.aimS;
    this.crouchS = damp(this.crouchS, s.crouch ? 1 : 0, 8, dt);
    const kn = this.crouchS * (1 - amp); // kneeling: left foot forward and flat, right knee down
    const rel = clamp(s.reload || 0, 0, 1); // reload progress: 0 = off, 1 = magazine seated
    this.pitchS = damp(this.pitchS, clamp(s.pitch || 0, -1.2, 1.2), 12, dt);
    const pitch = this.pitchS;
    // travel direction in the body frame (x right, z back)
    const sy = Math.sin(s.yaw);
    const cy = Math.cos(s.yaw);
    const v = Math.hypot(s.vx || 0, s.vz || 0);
    if (v > 0.2) {
      const wx = s.vx / v;
      const wz = s.vz / v;
      this.dirX = damp(this.dirX, wx * cy - wz * sy, 9, dt);
      this.dirZ = damp(this.dirZ, wx * sy + wz * cy, 9, dt);
    }
    const dl = Math.hypot(this.dirX, this.dirZ) || 1;
    const dx = this.dirX / dl;
    const dz = this.dirZ / dl;
    const fwd = -dz;
    const dYaw = this.lastYaw === null ? 0 : angDiff(s.yaw, this.lastYaw); // how far the body turned this frame
    // ... and how far it moved, seen from the body (a jump of more than 2 m is a teleport, not a step)
    const jump = this.lastX === null || Math.abs(s.x - this.lastX) + Math.abs(s.z - this.lastZ) > 2;
    const lx = jump ? 0 : (s.x - this.lastX) * cy - (s.z - this.lastZ) * sy;
    const lz = jump ? 0 : (s.x - this.lastX) * sy + (s.z - this.lastZ) * cy;
    this.lastX = s.x;
    this.lastZ = s.z;
    if (this.lastYaw === null) this.lastYaw = s.yaw;
    this.turnS = damp(this.turnS, clamp(dt > 0 ? dYaw / dt : 0, -6, 6), 6, dt);
    this.lastYaw = s.yaw;

    // ---- gait ----
    // side and back steps are shorter than forward ones, so they are taken a little quicker
    const dirK = 1 - 0.3 * Math.abs(dx) - (dz > 0 ? 0.15 * dz : 0);
    const duty = lerp(0.62, 0.32, runK); // fraction of the cycle a foot spends on the ground
    const roll = 0.143 * lerp(0.6, 1, runK); // ground distance gained by rolling heel -> toe
    const ftMax = lerp(0.78, 0.9, runK); // longest stride the legs can take without the pelvis sinking
    // cycles (two steps) per second: a natural cadence, but never so slow that a planted foot slides
    const cadence = sp > 0.05 ? Math.max(0.8 + 0.148 * sp, (sp * duty) / ((ftMax + roll) * Math.sqrt(dirK))) : 0;
    this.phase = (this.phase + cadence * dt) % 1;
    const ph = this.phase;
    const ft = clamp((sp * duty) / Math.max(cadence, 0.01) - roll, 0, 0.92) * amp * dirK;
    const lift = lerp(0.045, 0.3, runK) * amp;
    const pk = lerp(0.6, 1, runK);
    this.cadence = cadence;
    this.duty = duty;
    const narrow = lerp(1.4, lerp(1, 0.62, runK), amp); // feet shoulder-width apart when standing, closer when moving
    const stag = 0.14 * a * (1 - amp); // left foot forward in the firing stance
    const kneelZ = side => (side < 0 ? -0.46 : 0.526) * kn; // where the feet go when kneeling
    const yawDir = dz > 0 ? Math.atan2(dx, dz) : Math.atan2(-dx, -dz);
    const footYaw = yawDir * 0.45 * amp;
    // ---- feet ----
    // A planted foot keeps its place on the ground (the body turns and moves over it) and only
    // travels while it is in the air. Walking and running are driven by the gait phase; standing
    // still and turning on the spot by corrective steps.
    const gaitOn = cadence > 0;
    const ease = 1 - Math.exp(-10 * dt);
    const cd = Math.cos(dYaw);
    const sd = Math.sin(dYaw);
    const feet = this.feet;
    for (let i = 0; i < 2; i++) {
      const F = feet[i];
      const side = F.side;
      const pF = (ph + (i ? 0.5 : 0)) % 1; // this foot's gait phase
      const stance = pF < duty;
      const yawT = footYaw - side * 0.13 * (1 - 0.6 * amp) - (side > 0 ? (0.3 * a + 0.3 * kn) * (1 - amp) : 0); // where the toes should point
      const restP = side > 0 ? -1.2 * kn : 0; // the rear foot stands on its toes
      const g = gaitOn ? (stance ? lerp(0.45, -0.55, pF / duty) : 0.45) * ft : 0;
      const gx = side * HIP_X * narrow + dx * g;
      const gz = dz * g + side * stag * (1 - kn) + 0.01 + kneelZ(side);
      // a foot in the air heads for a smoothed copy of that spot, so a change of direction or speed
      // never teleports it
      const tk = Math.min(1, (2.5 * dt) / Math.max(1e-6, Math.hypot(gx - F.tx, gz - F.tz)));
      F.tx += (gx - F.tx) * tk;
      F.tz += (gz - F.tz) * tk;
      if (!F.swing) {
        // planted: hold the spot on the ground while the body turns and moves, then ease toward the gait
        const x = F.x * cd - F.z * sd - lx;
        const z = F.x * sd + F.z * cd - lz;
        const yaw = F.yaw - dYaw;
        const ex = gx - x;
        const ez = gz - z;
        const el = Math.hypot(ex, ez);
        const k = gaitOn && stance ? Math.min(ease, (1.2 * dt) / Math.max(el, 1e-6)) : 0; // a planted foot never slides faster than 1.2 m/s
        F.x = x + ex * k;
        F.z = z + ez * k;
        F.yaw = clamp(yaw + (yawT - yaw) * k, -1.1, 1.1);
        F.h = 0;
        F.p = gaitOn && stance ? stancePitch(pF / duty) * pk : restP;
        F.cool -= dt;
        if (gaitOn) {
          // a foot only lifts when the gait says so, and only once per cycle
          if (stance) F.armed = true;
          else if (F.armed) {
            F.armed = false;
            this._step(F, (pF - duty) / (1 - duty), false);
          }
        } else if (F.cool <= 0 && !feet[1 - i].swing) {
          const ey = Math.abs(yawT - F.yaw);
          if (el > 0.06 || ey > 0.5) this._step(F, 0, true, lerp(0.27, 0.17, clamp(ey, 0, 1)));
        }
      }
      if (F.swing) {
        // the swing runs on its own clock, timed to end when the gait phase comes round again
        F.u += dt * (F.manual || !gaitOn ? 1 / F.T : cadence / ((1 - F.u0) * (1 - duty)));
        if (F.u >= 1) {
          // touch down
          F.swing = false;
          F.u = 0;
          F.x = F.tx;
          F.z = F.tz;
          F.yaw = yawT;
          F.h = 0;
          F.p = gaitOn && stance ? 0.3 * pk : restP;
          F.cool = 0.06;
          F.armed = !gaitOn || stance;
        } else {
          const w = (F.u - F.u0) / (1 - F.u0);
          const e = w * w * (3 - 2 * w);
          const x = F.x0 + (F.tx - F.x0) * e;
          const z = F.z0 + (F.tz - F.z0) * e;
          F.yaw = F.yaw0 + (yawT - F.yaw0) * e;
          if (F.manual) {
            F.h = 0.055 * Math.sin(PI * w);
            F.p = lerp(F.p0, restP, w) - 0.3 * Math.sin(PI * w);
          } else {
            swingPose(F.u, lift, pk, _ft);
            const wb = F.u0 < 0.05 ? 1 : clamp((F.u - F.u0) / 0.25, 0, 1); // a late start blends in
            F.h = _ft.h * wb;
            F.p = F.p0 + (_ft.p - F.p0) * wb;
          }
          F.x = x;
          F.z = z;
        }
      }
      // ankle joint for this foot's pose
      const p = F.p;
      const ank = i ? _ankR : _ankL;
      if (p < 0) ank.set(F.x, F.h + ANKLE_H * Math.cos(p) - BALL * Math.sin(p), F.z - BALL + ANKLE_H * Math.sin(p) + BALL * Math.cos(p));
      else ank.set(F.x, F.h + ANKLE_H * Math.cos(p) + HEEL * Math.sin(p), F.z + HEEL + ANKLE_H * Math.sin(p) - HEEL * Math.cos(p));
    }

    // ---- pelvis ----
    this.idleT += dt; // C4: shared idle clock for the weight shift, the ready drift and the head look
    const hips = this.hips;
    const sn = Math.sin(ph * TAU);
    const cs = Math.cos(ph * TAU);
    const lean = 0.035 + lerp(0.03, 0.2, runK) * amp * fwd + 0.07 * a + 0.09 * kn + clamp(this.accS, -10, 10) * 0.008;
    const sideLean = -0.09 * amp * dx - clamp(this.turnS, -5, 5) * 0.018;
    const gaitYaw = -cs * lerp(0.1, 0.17, runK) * amp * fwd;
    const hipRoll = -sn * 0.045 * amp;
    hips.rotation.set(-lean * 0.3, gaitYaw - 0.3 * a, hipRoll + sideLean * 0.4, 'YXZ');
    // a runner's pelvis is lowest at mid-stance and highest in the flight phase (walking gets its bob from the leg reach below)
    const bob = -0.04 * runK * amp * Math.cos(2 * TAU * (ph - duty * 0.5));
    hips.position.set(-sn * lerp(0.016, 0.008, runK) * amp, HIP_Y - 0.02 - 0.01 * amp - 0.035 * runK * amp - 0.022 * a - 0.415 * kn + bob, 0.012 * runK * amp);
    // never ask a leg to reach further than it can: the pelvis sinks until both feet are reachable
    const reach = (side, ank) => {
      _hip.set(side * HIP_X, -HIP_DROP, 0).applyQuaternion(hips.quaternion).add(hips.position);
      const hx = ank.x - _hip.x;
      const hz = ank.z - _hip.z;
      const maxY = ank.y + Math.sqrt(Math.max(0.02, LEG_MAX * LEG_MAX - hx * hx - hz * hz)) - (_hip.y - hips.position.y);
      if (hips.position.y > maxY) hips.position.y = maxY;
    };
    reach(-1, _ankL);
    reach(1, _ankR);

    // ---- torso ----
    this.breath += dt * (1.4 + 2.4 * runK * amp + 1.2 * a);
    const br = Math.sin(this.breath);
    this.hitK = damp(this.hitK, 0, 7, dt);
    this.snapK = damp(this.snapK, 0, 9, dt);
    this.legK = damp(this.legK, 0, 8, dt);
    if (this.staggerT > 0) this.staggerT = Math.max(0, this.staggerT - dt);
    const staggerK = this.staggerT > 0 ? Math.sin((1 - this.staggerT / 0.35) * Math.PI) : 0; // 0 → 1 → 0 over the beat
    this.kick = damp(this.kick, 0, 16, dt);
    const fl = this.hitK;
    const tp = pitch * 0.2 * a; // lean back / forward with the aim
    this.spine.rotation.set(-lean * 0.35 + tp + fl * 0.06, -gaitYaw * 0.55 - 0.1 * a, sideLean * 0.3 - hipRoll * 0.6 + fl * 0.05 * this.hitDir, 'YXZ');
    this.chest.rotation.set(-lean * 0.35 + tp + br * 0.014 * (1 - 0.5 * amp) + fl * 0.1 - this.kick * 0.02, -gaitYaw * 0.5 - 0.05 * a, sideLean * 0.3 - hipRoll * 0.4 + fl * 0.16 * this.hitDir, 'YXZ');
    this.chest.position.y = CHEST_Y + br * 0.003;
    // C3: a heavy round rocks the chest back; a leg hit drops the hip on that side
    this.chest.rotation.x -= staggerK * 0.26;
    this.spine.rotation.x -= staggerK * 0.1;
    hips.position.y -= this.legK * 0.035;
    hips.rotation.z += this.legK * 0.12 * this.hitDir;
    // C4: standing still, the weight slowly shifts from one leg to the other (a counter-roll in the spine keeps the head level)
    const idleK = (1 - amp) * (1 - a) * (1 - this.crouchS);
    const shift = (Math.sin(this.idleT * 0.85) * 0.7 + Math.sin(this.idleT * 0.37 + 1.1) * 0.3) * idleK;
    hips.rotation.z += shift * 0.035;
    this.spine.rotation.z -= shift * 0.02;
    hips.updateMatrix();
    this.spine.updateMatrix();
    this.chest.updateMatrix();
    _m2.multiplyMatrices(hips.matrix, this.spine.matrix).multiply(this.chest.matrix);
    _m2.decompose(_pChest, _qChest, _scl);

    // ---- head: stays level and looks where the soldier looks ----
    const lookK = (1 - amp) * (1 - a);
    this.idleYaw = damp(this.idleYaw, (Math.sin(this.idleT * 0.45) * 0.4 + Math.sin(this.idleT * 0.19 + 1.3) * 0.22) * lookK, 3, dt);
    this.idlePitch = damp(this.idlePitch, Math.sin(this.idleT * 0.31 + 0.7) * 0.07 * lookK, 3, dt);
    _eul.set(pitch * 0.85 + this.idlePitch, this.idleYaw, -0.14 * a, 'YXZ');
    _q.setFromEuler(_eul);
    _q2.copy(_qChest).invert().multiply(_q);
    _eul.setFromQuaternion(_q2, 'YXZ');
    this.neck.rotation.set(_eul.x * 0.45, _eul.y * 0.45, _eul.z * 0.45, 'YXZ');
    this.head.rotation.set(_eul.x * 0.55 - this.snapK * 0.42, _eul.y * 0.55 + this.snapK * 0.25 * this.snapDir, _eul.z * 0.55, 'YXZ'); // C3: a head hit snaps it back and aside

    // ---- legs ----
    const leg = (side, ank, p, yaw, legG, shinG, footG) => {
      _hip.set(side * HIP_X, -HIP_DROP, 0).applyQuaternion(hips.quaternion).add(hips.position);
      // standing: knees forward. Kneeling: the front knee comes up, the rear knee goes down to the ground.
      _pole.set(side * (lerp(0.26, 0.08, kn) + 0.02 * amp) + dx * 0.35 * amp, (side < 0 ? 0.6 : -0.9) * kn, -1).normalize();
      let ax = ank.x - _hip.x;
      let ay = ank.y - _hip.y;
      let az = ank.z - _hip.z;
      let d = Math.hypot(ax, ay, az);
      if (d > LEG_MAX) {
        const k = LEG_MAX / d;
        ax *= k;
        ay *= k;
        az *= k;
        d = LEG_MAX;
      }
      const ix = ax / d;
      const iy = ay / d;
      const iz = az / d;
      const cosS = clamp((L_THIGH * L_THIGH + d * d - L_SHIN * L_SHIN) / (2 * L_THIGH * d), -1, 1);
      const sinS = Math.sqrt(1 - cosS * cosS);
      const pd = _pole.x * ix + _pole.y * iy + _pole.z * iz;
      const pl = 1 / (Math.hypot(_pole.x - ix * pd, _pole.y - iy * pd, _pole.z - iz * pd) || 1);
      const px = (_pole.x - ix * pd) * pl;
      const py = (_pole.y - iy * pd) * pl;
      const pz = (_pole.z - iz * pd) * pl;
      const kx = ix * L_THIGH * cosS + px * L_THIGH * sinS;
      const ky = iy * L_THIGH * cosS + py * L_THIGH * sinS;
      const kz = iz * L_THIGH * cosS + pz * L_THIGH * sinS;
      _hinge.set(iy * pz - iz * py, iz * px - ix * pz, ix * py - iy * px);
      boneQuat(_qU, _v.set(kx, ky, kz).normalize(), _hinge);
      boneQuat(_qF, _v.set(ax - kx, ay - ky, az - kz).normalize(), _hinge);
      legG.quaternion.copy(hips.quaternion).invert().multiply(_qU);
      shinG.quaternion.copy(_qU).invert().multiply(_qF);
      _eul.set(p, yaw, 0, 'YXZ');
      footG.quaternion.copy(_qF).invert().multiply(_q.setFromEuler(_eul));
    };
    leg(-1, _ankL, feet[0].p, feet[0].yaw, this.legL, this.shinL, this.footL);
    leg(1, _ankR, feet[1].p, feet[1].yaw, this.legR, this.shinR, this.footR);

    // ---- rifle ----
    const sprint = (1 - a) * sstep(3.9, 5.0, sp) * (1 - 0.5 * (s.aim ? 1 : 0));
    const swX = sn * lerp(0.006, 0.022, runK) * amp;
    const swY = Math.cos(ph * TAU * 2) * lerp(0.005, 0.016, runK) * amp + br * 0.003;
    const swR = sn * lerp(0.03, 0.07, runK) * amp;
    // low ready / sprint carry (chest space)
    _pGun.set(lerp(LOW.p[0], SPRINT.p[0], sprint) + swX, lerp(LOW.p[1], SPRINT.p[1], sprint) + swY, lerp(LOW.p[2], SPRINT.p[2], sprint));
    _eul.set(lerp(LOW.r[0], SPRINT.r[0], sprint), lerp(LOW.r[1], SPRINT.r[1], sprint) + swR * 0.4, lerp(LOW.r[2], SPRINT.r[2], sprint) + swR, 'YXZ');
    _qGun.setFromEuler(_eul);
    if (a > 0.001) {
      // aim: root-space direction, converted into chest space
      _eul.set(pitch, 0, 0, 'YXZ');
      _q.setFromEuler(_eul);
      _v.set(AIM_PIVOT[0], AIM_PIVOT[1], AIM_PIVOT[2]).applyMatrix4(_m2);
      _v2.set(AIM_OFF[0], this.aimY, AIM_OFF[2]).applyQuaternion(_q).add(_v);
      _q3.copy(_qChest).invert();
      _v2.sub(_pChest).applyQuaternion(_q3);
      _q.premultiply(_q3);
      _pGun.lerp(_v2, a);
      _qGun.slerp(_q, a);
    }
    // C4 weapon-ready shift: standing still, the muzzle drifts slowly and the hands follow through the arm IK
    const readyK = (1 - amp) * (1 - a) * (1 - this.crouchS) * (1 - sprint);
    if (readyK > 0.001) {
      const rs = Math.sin(this.idleT * 0.37 + 0.4) * 0.6 + Math.sin(this.idleT * 0.83 + 2.0) * 0.4;
      _pGun.x += rs * 0.006 * readyK;
      _pGun.y += Math.sin(this.idleT * 0.29 + 1.7) * 0.004 * readyK;
      _qGun.multiply(_q.setFromAxisAngle(_v2.set(0, 1, 0), rs * 0.025 * readyK));
    }
    // reload: cant the weapon inboard and a little down while the magazine is swapped
    if (rel > 0) {
      const rk = sstep(0, 0.1, rel) * (1 - sstep(0.88, 1, rel));
      _qGun.multiply(_q.setFromAxisAngle(_v2.set(0, 0, 1), 0.32 * rk));
      _pGun.x -= 0.02 * rk;
      _pGun.y -= 0.015 * rk;
    }
    // recoil
    _v.set(0, 0, 0.03).applyQuaternion(_qGun);
    _pGun.addScaledVector(_v, this.kick * (0.35 + 0.65 * a));
    _qGun.multiply(_q.setFromAxisAngle(_v2.set(1, 0, 0), this.kick * 0.05 * (0.4 + 0.6 * a)));
    this.gun.position.copy(_pGun);
    this.gun.quaternion.copy(_qGun);

    // ---- arms: both hands stay on the rifle (unless the support hand is mid reload) ----
    const arm = (side, grip, qHand, gripC, pole, armG, foreG, handG, wrOv) => {
      if (wrOv) _wr.copy(wrOv);
      else {
        _wr.set(grip[0], grip[1], grip[2]).sub(_v.copy(gripC).applyQuaternion(qHand));
        _wr.applyQuaternion(_qGun).add(_pGun);
      }
      _sh.set(side * SHOULDER[0], SHOULDER[1], SHOULDER[2]);
      let ax = _wr.x - _sh.x;
      let ay = _wr.y - _sh.y;
      let az = _wr.z - _sh.z;
      let d = Math.hypot(ax, ay, az);
      if (d > ARM_MAX) {
        const k = ARM_MAX / d;
        ax *= k;
        ay *= k;
        az *= k;
        d = ARM_MAX;
      }
      const ix = ax / d;
      const iy = ay / d;
      const iz = az / d;
      const cosS = clamp((UPPER * UPPER + d * d - FORE * FORE) / (2 * UPPER * d), -1, 1);
      const sinS = Math.sqrt(1 - cosS * cosS);
      const pd = pole.x * ix + pole.y * iy + pole.z * iz;
      const pl = 1 / (Math.hypot(pole.x - ix * pd, pole.y - iy * pd, pole.z - iz * pd) || 1);
      const px = (pole.x - ix * pd) * pl;
      const py = (pole.y - iy * pd) * pl;
      const pz = (pole.z - iz * pd) * pl;
      const ex = ix * UPPER * cosS + px * UPPER * sinS;
      const ey = iy * UPPER * cosS + py * UPPER * sinS;
      const ez = iz * UPPER * cosS + pz * UPPER * sinS;
      _hinge.set(py * iz - pz * iy, pz * ix - px * iz, px * iy - py * ix);
      boneQuat(_qU, _v.set(ex, ey, ez).normalize(), _hinge);
      boneQuat(_qF, _v.set(ax - ex, ay - ey, az - ez).normalize(), _hinge);
      armG.quaternion.copy(_qU);
      foreG.quaternion.copy(_qU).invert().multiply(_qF);
      handG.quaternion.copy(_qF).invert().multiply(_qH.copy(_qGun).multiply(qHand));
    };
    arm(1, this.wGrip, HAND_R, GRIP_C_R, POLE_R, this.armR, this.foreR, this.handR);
    // support hand: as far forward on the handguard as the left arm can comfortably reach
    // standing or aiming still, the support hand may reach the far end of the foregrip; while moving the arm keeps its shorter reach
    let supZ = Math.max(this.wSupport[2], -0.25 - 0.06 * (1 - amp));
    {
      const off = _v.copy(GRIP_C_L).applyQuaternion(HAND_L).applyQuaternion(_qGun); // palm offset in chest space
      const ox = off.x;
      const oy = off.y;
      const oz = off.z;
      const dist = (z) => {
        _v2.set(this.wSupport[0], this.wSupport[1] + 0.022, z).applyQuaternion(_qGun).add(_pGun);
        return Math.hypot(_v2.x - ox + SHOULDER[0], _v2.y - oy - SHOULDER[1], _v2.z - oz - SHOULDER[2]);
      };
      // comfortable reach for the support arm: keeps the elbow bent (about 120 degrees) instead of locking it straight
      const lim = ARM_MAX * SUPPORT_REACH;
      if (dist(supZ) > lim) {
        let lo = supZ;
        let hi = -0.04;
        for (let i = 0; i < 8; i++) {
          const mid = (lo + hi) / 2;
          if (dist(mid) > lim) lo = mid;
          else hi = mid;
        }
        supZ = hi;
      }
    }
    const supGrip = _v3.set(this.wSupport[0], this.wSupport[1] + 0.022, supZ).toArray(_sup);
    // normal support wrist (what arm() would compute)
    _wr.set(supGrip[0], supGrip[1], supGrip[2]).sub(_v.copy(GRIP_C_L).applyQuaternion(HAND_L)).applyQuaternion(_qGun).add(_pGun);
    let wrOv = null;
    if (rel > 0) {
      // reload: the support hand strips the magazine, drops to the belt pouch for a fresh one,
      // seats it and returns to the handguard (mag well follows the weapon, pouch follows the hips)
      _wrN.copy(_wr);
      _wrG.set(this.wMag[0] - 0.045, this.wMag[1] + 0.01, this.wMag[2] + 0.03).applyQuaternion(_qGun).add(_pGun);
      _m3.copy(_m2).invert();
      _v2.set(-0.095, -0.012, -0.115).applyMatrix4(this.hips.matrix).applyMatrix4(_m3);
      if (rel < 0.16) _wr.lerp(_wrG, sstep(0, 0.16, rel));
      else if (rel < 0.3) _wr.copy(_wrG);
      else if (rel < 0.44) _wr.copy(_wrG).lerp(_v2, sstep(0.3, 0.44, rel));
      else if (rel < 0.56) _wr.copy(_v2);
      else if (rel < 0.7) _wr.copy(_v2).lerp(_wrG, sstep(0.56, 0.7, rel));
      else if (rel < 0.82) _wr.copy(_wrG);
      else _wr.copy(_wrG).lerp(_wrN, sstep(0.82, 1, rel));
      wrOv = _wr;
    }
    arm(-1, supGrip, HAND_L, GRIP_C_L, POLE_L, this.armL, this.foreL, this.handL, wrOv);
  }

  /** Start the death fall. (dx,dz) is the bullet's travel direction. */
  die(dx, dz, part) {
    if (this.dead) return;
    const yaw = this.root.rotation.y;
    const back = dx * -Math.sin(yaw) + dz * -Math.cos(yaw) < 0; // shot from the front: falls on the back
    // detach the rifle: it drops on its own
    const g = this.gun;
    this.root.updateMatrixWorld(true);
    _m.copy(this.root.matrixWorld).invert().multiply(g.matrixWorld);
    _m.decompose(g.position, g.quaternion, _scl);
    this.root.add(g);
    const q0 = (o) => o.quaternion.clone();
    this.dead = {
      t: 0,
      snap: part === 'head', // C3: a head shot drops him at once; anything else folds him down
      back,
      turn: (Math.random() - 0.5) * 0.9,
      side: Math.random() < 0.5 ? -1 : 1,
      hipY: this.hips.position.y,
      hipZ: this.hips.position.z,
      q: {
        hips: q0(this.hips), spine: q0(this.spine), chest: q0(this.chest), neck: q0(this.neck), head: q0(this.head),
        armL: q0(this.armL), foreL: q0(this.foreL), armR: q0(this.armR), foreR: q0(this.foreR),
        legL: q0(this.legL), shinL: q0(this.shinL), footL: q0(this.footL), legR: q0(this.legR), shinR: q0(this.shinR), footR: q0(this.footR),
      },
      gv: new THREE.Vector3((Math.random() - 0.5) * 1.4, 0.6 + Math.random() * 0.8, (Math.random() - 0.5) * 1.4),
      gw: new THREE.Vector3((Math.random() - 0.5) * 7, (Math.random() - 0.5) * 7, (Math.random() - 0.5) * 7),
    };
  }

  _death(dt) {
    const D = this.dead;
    D.t += dt;
    const t = D.t;
    const b = D.back ? 1 : -1;
    const snap = D.snap;
    const k1 = snap ? sstep(0.0, 0.1, t) : sstep(0.02, 0.42, t); // knees buckle (a head shot: at once)
    const k2 = snap ? clamp((t - 0.02) / 0.34, 0, 1) : clamp((t - 0.16) / 0.6, 0, 1); // topple
    const fall = k2 * k2 * (3 - 2 * k2); // topple
    const hips = this.hips;
    const bounce = t > 0.76 ? Math.exp(-(t - 0.76) * 11) * Math.sin((t - 0.76) * 26) * 0.03 : 0;
    hips.position.y = lerp(lerp(D.hipY, 0.56, k1), b > 0 ? 0.118 : 0.14, fall) + bounce;
    hips.position.z = D.hipZ + b * (0.1 * k1 + 0.34 * fall);
    const set = (obj, key, e, k) => obj.quaternion.copy(D.q[key]).slerp(_q.setFromEuler(_eul.set(e[0], e[1], e[2], 'YXZ')), k);
    const s = D.side;
    set(hips, 'hips', [b * 1.5, D.turn * 0.4, s * 0.1], fall);
    set(this.spine, 'spine', [b * 0.04, 0, 0], fall);
    set(this.chest, 'chest', [b * 0.03, 0.12 * s, 0], fall);
    set(this.neck, 'neck', [-b * (snap ? 0.3 : 0.1), 0.3 * s, 0], fall);
    set(this.head, 'head', [-b * (snap ? 0.5 : 0.12), 0.45 * s, 0], fall);
    // legs: fold while buckling, then go slack
    const lk = (obj, key, buckle, end) => {
      obj.quaternion.copy(D.q[key]).slerp(_q.setFromEuler(_eul.set(buckle[0], buckle[1], buckle[2], 'YXZ')), k1).slerp(_q.setFromEuler(_eul.set(end[0], end[1], end[2], 'YXZ')), fall);
    };
    if (b > 0) {
      lk(this.legL, 'legL', [1.25, 0, 0], [0.28, 0, -0.14]);
      lk(this.shinL, 'shinL', [-2.1, 0, 0], [-0.55, 0, 0]);
      lk(this.legR, 'legR', [1.05, 0, 0], [0.04, 0, 0.16]);
      lk(this.shinR, 'shinR', [-1.8, 0, 0], [-0.12, 0, 0]);
    } else {
      lk(this.legL, 'legL', [1.0, 0, 0], [-0.06, 0, -0.12]);
      lk(this.shinL, 'shinL', [-1.9, 0, 0], [-0.4, 0, 0]);
      lk(this.legR, 'legR', [0.8, 0, 0], [0.03, 0, 0.14]);
      lk(this.shinR, 'shinR', [-1.6, 0, 0], [-0.1, 0, 0]);
    }
    set(this.footL, 'footL', [-0.55, -0.25, 0], fall);
    set(this.footR, 'footR', [-0.55, 0.3, 0], fall);
    // arms: fling out, then lie sprawled
    const ak = (obj, key, buckle, end) => obj.quaternion.copy(D.q[key]).slerp(_q.setFromEuler(_eul.set(buckle[0], buckle[1], buckle[2], 'YXZ')), k1).slerp(_q.setFromEuler(_eul.set(end[0], end[1], end[2], 'YXZ')), fall);
    // (the final poses only turn about Z so the limbs stay in the plane of the ground)
    if (b > 0) {
      ak(this.armL, 'armL', [-0.5, 0, -0.9], [0, 0, -1.25]);
      ak(this.foreL, 'foreL', [0.9, 0, 0], [0, 0, -0.75]);
      ak(this.armR, 'armR', [-0.4, 0, 1.0], [0, 0, 1.45]);
      ak(this.foreR, 'foreR', [1.0, 0, 0], [0, 0, 0.95]);
    } else {
      ak(this.armL, 'armL', [-0.6, 0, -1.0], [0, 0, -2.3]);
      ak(this.foreL, 'foreL', [0.9, 0, 0], [0, 0, -0.5]);
      ak(this.armR, 'armR', [-0.5, 0, 1.1], [0, 0, 2.6]);
      ak(this.foreR, 'foreR', [1.0, 0, 0], [0, 0, 0.7]);
    }
    // rifle
    const g = this.gun;
    if (g.position.y > 0.04 || D.gv.y > 0) {
      D.gv.y -= 13 * dt;
      g.position.addScaledVector(D.gv, dt);
      g.rotation.x += D.gw.x * dt;
      g.rotation.y += D.gw.y * dt;
      g.rotation.z += D.gw.z * dt;
      if (g.position.y <= 0.04) {
        g.position.y = 0.04;
        g.rotation.set(0, g.rotation.y, PI / 2);
        D.gv.set(0, 0, 0);
      }
    }
    // sink away after a while
    const sink = Math.max(0, t - 9) * 0.22;
    this.hips.position.y -= sink;
    g.position.y -= sink;
    return t > 11;
  }
}

/** Owns every soldier model: hands out pooled instances and animates corpses. */
export class ModelPool {
  constructor(game) {
    this.game = game;
    this.free = { blue: [], red: [] };
    this.corpses = [];
    this.built = { blue: 0, red: 0 }; // created per team, so the looks cycle evenly
  }

  acquire(team) {
    let m = this.free[team].pop();
    if (!m) {
      m = new SoldierModel(this.game, team, this.built[team]++ % VARIANTS.length);
      this.game.scene.add(m.root);
    }
    m.root.visible = true;
    return m;
  }

  /** Hand a model over to the corpse list (it keeps animating its fall, then sinks away). */
  kill(model, dx, dz, part) {
    model.die(dx, dz, part);
    this.corpses.push(model);
  }

  release(model) {
    model.root.visible = false;
    this.free[model.team].push(model);
  }

  update(dt) {
    for (let i = this.corpses.length - 1; i >= 0; i--) {
      if (this.corpses[i].animate(dt, null)) {
        this.release(this.corpses[i]);
        this.corpses.splice(i, 1);
      }
    }
  }

  clear() {
    for (const c of this.corpses) this.release(c);
    this.corpses.length = 0;
  }
}

function blobTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(0,0,0,1)');
  gr.addColorStop(0.4, 'rgba(0,0,0,0.62)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

const _bm = new THREE.Matrix4();
const _bs = new THREE.Vector3();
const _bp = new THREE.Vector3();
const _bq = new THREE.Quaternion();
const _by = new THREE.Vector3(0, 1, 0);

/**
 * Cheap moving shadows for the soldiers. The sun shadow map only holds the static world (it is never
 * re-rendered), so each soldier gets a soft contact patch plus a long soft shadow stretched away from
 * the sun; the long one disappears while the soldier stands in the shade of a building.
 */
export class BlobShadows {
  constructor(game) {
    this.game = game;
    const quad = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const mk = () => {
      const mesh = new THREE.InstancedMesh(
        quad,
        new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, fog: false }),
        24,
      );
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.renderOrder = 1;
      mesh.count = 0;
      game.scene.add(mesh);
      return mesh;
    };
    this.contact = mk();
    this.cast = mk();
    const sd = game.sky.sunDir;
    const hl = Math.hypot(sd.x, sd.z);
    this.sd = sd;
    this.hx = -sd.x / hl;
    this.hz = -sd.z / hl;
    this.yaw = Math.atan2(this.hx, this.hz);
    this.len = Math.min(2.4, 1.7 / (sd.y / Math.hypot(hl, sd.y)));
    this.frame = 0;
  }

  update(dt) {
    const g = this.game;
    const list = [];
    for (const c of g.combatants) if (c && c.model && c.model.root.visible) list.push(c.model);
    for (const m of g.pool.corpses) if (m.root.visible) list.push(m);
    let n = 0;
    for (const m of list) {
      if (n >= 24) break;
      const p = m.root.position;
      // one sun-visibility probe per frame, round-robin
      if (list[this.frame % list.length] === m) {
        const sd = this.sd;
        const top = p.y + (m.dead ? 0.3 : 1.4);
        m.sunK = g.world.blocked(p.x, top, p.z, p.x + sd.x * 60, top + sd.y * 60, p.z + sd.z * 60) ? 0 : 1;
      }
      this.frame++;
      const lit = m.sunK === undefined ? 1 : m.sunK;
      m.sunS = damp(m.sunS === undefined ? lit : m.sunS, lit, 7, dt);
      const fy = g.world.floorAt(p.x, p.z, p.y + 0.5);
      const fade = Math.max(0, 1 - Math.max(0, p.y - fy) / 2.5);
      const down = !!m.dead;
      _bm.makeScale(0.8 * fade, 1, 0.8 * fade).setPosition(p.x, fy + 0.03, p.z);
      this.contact.setMatrixAt(n, _bm);
      const L = this.len * (down ? 0.55 : 1) * fade * m.sunS;
      _bm.compose(_bp.set(p.x + this.hx * L * 0.42, fy + 0.034, p.z + this.hz * L * 0.42), _bq.setFromAxisAngle(_by, this.yaw), _bs.set((down ? 1.25 : 0.66) * fade * m.sunS, 1, L));
      this.cast.setMatrixAt(n, _bm);
      n++;
    }
    this.contact.count = this.cast.count = n;
    this.contact.instanceMatrix.needsUpdate = true;
    this.cast.instanceMatrix.needsUpdate = true;
  }
}
