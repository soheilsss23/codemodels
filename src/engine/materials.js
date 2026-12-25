// Material library. World materials are MeshStandardMaterial with baked PBR maps plus a small shader
// injection that adds world-space macro variation (hides tiling) and ground grime on walls. The
// variation comes from one tiling noise texture (a texture fetch per effect instead of per-pixel
// hashing). Every lit material also has a "lite" twin (MeshLambertMaterial, colour map only) for
// software renderers and very weak GPUs; setLite() swaps a whole scene between the two sets.
import * as THREE from 'three';
import { skyVisify } from './skyvis.js';
import { WIND } from './atmosphere.js';
import { instanceMaterial, instanceNames } from './matinst.js';

const NOISE = /* glsl */ `
uniform sampler2D uNoiseTex;
#define WNOISE(x) texture2D(uNoiseTex, (x).xz * 0.125 + (x).y * vec2(0.12, 0.07))
`;
const MACRO = /* glsl */ `
{ vec4 mn = WNOISE(vWPos * 0.13);
  diffuseColor.rgb *= mix(0.74, 1.15, mn.r * 0.6 + mn.g * 0.4); }
`;
const STREAKS = /* glsl */ `
{ float wall = 1.0 - smoothstep(0.3, 0.7, abs(vWNrm.y));
  vec4 sn = WNOISE(vWPos * vec3(2.3, 0.16, 2.3));
  float streak = smoothstep(0.5, 0.8, sn.r * 0.65 + sn.b * 0.35) * wall * smoothstep(0.4, 1.6, vWPos.y) * smoothstep(12.0, 4.0, vWPos.y);
  diffuseColor.rgb *= mix(vec3(1.0), vec3(0.58, 0.54, 0.5), streak * 0.9);
  vec4 bn = WNOISE(vWPos * vec3(0.3, 0.5, 0.3) + 9.1);
  float blotch = smoothstep(0.56, 0.86, bn.r * 0.6 + bn.g * 0.4) * wall;
  diffuseColor.rgb *= mix(vec3(1.0), vec3(0.76, 0.74, 0.7), blotch * 0.6); }
`;
const WET = /* glsl */ `
{ vec4 wn = WNOISE(vWPos * 0.21 + 3.7);
  float wet = smoothstep(0.66, 0.8, wn.r * 0.6 + wn.b * 0.4) * step(0.5, vWNrm.y);
  roughnessFactor = mix(roughnessFactor, 0.38, wet * 0.8);
  diffuseColor.rgb *= 1.0 - 0.32 * wet; }
`;
const WET_LITE = /* glsl */ `
{ vec4 wn = WNOISE(vWPos * 0.21 + 3.7);
  float wet = smoothstep(0.66, 0.8, wn.r * 0.6 + wn.b * 0.4) * step(0.5, vWNrm.y);
  diffuseColor.rgb *= 1.0 - 0.32 * wet; }
`;
const GRIME = /* glsl */ `
{ float gr = smoothstep(2.0, 0.0, vWPos.y) * (0.3 + 0.75 * WNOISE(vWPos * vec3(0.8, 0.22, 0.8)).r);
  diffuseColor.rgb *= mix(vec3(1.0), vec3(0.55, 0.48, 0.4), min(gr, 1.0)); }
`;

let noiseTex = null;
/** Tiling value noise: R = 8 cells, G = 16, B = 32, A = 8 (decorrelated). Shared by every world material. */
function noiseTexture(size = 128) {
  if (noiseTex) return noiseTex;
  let s = 0x2f6e2b1;
  const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
  const lattice = (n) => {
    const a = new Float32Array(n * n);
    for (let i = 0; i < a.length; i++) a[i] = rnd();
    return a;
  };
  const sample = (lat, n, x, y) => {
    const fx = x * n;
    const fy = y * n;
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    let tx = fx - ix;
    let ty = fy - iy;
    tx = tx * tx * (3 - 2 * tx);
    ty = ty * ty * (3 - 2 * ty);
    const x0 = ix % n;
    const x1 = (ix + 1) % n;
    const y0 = iy % n;
    const y1 = (iy + 1) % n;
    const a = lat[y0 * n + x0];
    const b = lat[y0 * n + x1];
    const c = lat[y1 * n + x0];
    const d = lat[y1 * n + x1];
    return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
  };
  const ch = [
    [lattice(8), lattice(16)],
    [lattice(16), lattice(32)],
    [lattice(32), lattice(64)],
    [lattice(8), lattice(16)],
  ];
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      for (let c = 0; c < 4; c++) {
        const [a, b] = ch[c];
        const na = Math.round(Math.sqrt(a.length));
        const nb = Math.round(Math.sqrt(b.length));
        const v = 0.65 * sample(a, na, x / size, y / size) + 0.35 * sample(b, nb, x / size, y / size);
        data[(y * size + x) * 4 + c] = Math.round(v * 255);
      }
    }
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.colorSpace = THREE.NoColorSpace;
  t.needsUpdate = true;
  noiseTex = t;
  return t;
}
const NOISE_U = { uNoiseTex: { value: null } };

function patchWorld(m, grime, wet, lite) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNoiseTex = NOISE_U.uNoiseTex;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNrm;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWNrm = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNrm;\n' + NOISE)
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + MACRO + (grime ? GRIME + STREAKS : '') + (wet && lite ? WET_LITE : ''))
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + (wet && !lite ? WET : ''));
  };
  m.customProgramCacheKey = () => 'world' + (grime ? 1 : 0) + (wet ? 'w' : '') + (lite ? 'l' : '');
  return m;
}

/** Chain a wind-sway vertex wobble onto a lit material (awnings, canopies). Ground-level
 *  objects stay put — the lift factor fades in with height above the ground. */
function windify(m, lo = 0.4, hi = 2.2, amp = 1) {
  const prev = m.onBeforeCompile;
  const prevKey = m.customProgramCacheKey ? m.customProgramCacheKey() : '';
  m.onBeforeCompile = (sh, r) => {
    if (prev) prev.call(m, sh, r);
    sh.uniforms.uWindTime = WIND.uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWindTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
float wLift = smoothstep(${lo.toFixed(3)}, ${hi.toFixed(3)}, (modelMatrix * vec4(transformed, 1.0)).y);
float wPh = uWindTime * 1.7 + transformed.x * 1.9 + transformed.z * 1.6;
transformed.x += sin(wPh) * ${(0.035 * amp).toFixed(4)} * wLift;
transformed.z += cos(wPh * 0.83 + 1.3) * ${(0.03 * amp).toFixed(4)} * wLift;
transformed.y += sin(wPh * 1.55) * ${(0.012 * amp).toFixed(4)} * wLift;`);
  };
  m.customProgramCacheKey = () => `${prevKey}|wind${lo}_${hi}_${amp}`;
  return m;
}

export function worldMaterial(tex, o = {}, lite = false) {
  const grime = o.grime !== false;
  const wet = !!o.wet;
  const extra = {};
  for (const k of Object.keys(o)) if (k !== 'grime' && k !== 'wet') extra[k] = o[k];
  const m = lite
    ? new THREE.MeshLambertMaterial({ map: tex.map, vertexColors: true, ...extra })
    : new THREE.MeshStandardMaterial({ map: tex.map, normalMap: tex.normalMap, roughnessMap: tex.orm, metalnessMap: tex.orm, roughness: 1, metalness: 1, vertexColors: true, ...extra });
  return skyVisify(patchWorld(m, grime, wet, lite));
}

const LITE_SKIP = ['normalMap', 'roughnessMap', 'metalnessMap', 'roughness', 'metalness', 'envMapIntensity'];
export function plainMaterial(o = {}, lite = false, sky = true) {
  if (!lite) {
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, ...o });
    return sky ? skyVisify(m) : m;
  }
  const p = { vertexColors: true };
  for (const k of Object.keys(o)) if (!LITE_SKIP.includes(k)) p[k] = o[k];
  const m = new THREE.MeshLambertMaterial(p);
  return sky ? skyVisify(m) : m;
}

/** Link a full material with its lite twin so setLite() can swap them. */
export function linkLite(full, lite) {
  full.userData.lite = lite;
  lite.userData.full = full;
  return full;
}

/** Swap every mesh under `root` between the full and the lite material set. */
export function setLite(root, on) {
  root.traverse((o) => {
    const m = o.material;
    if (!m || Array.isArray(m)) return;
    if (on && m.userData.lite) o.material = m.userData.lite;
    else if (!on && m.userData.full) o.material = m.userData.full;
  });
}

export function createMaterials(tex, renderer = null) {
  const S = tex.surfaces;
  const P = tex.sprites;
  NOISE_U.uNoiseTex.value = noiseTexture();
  const full = {};
  const lite = {};
  const pair = (name, make) => {
    full[name] = make(false);
    lite[name] = make(true);
    linkLite(full[name], lite[name]);
  };
  const std = (t, o) => (l) => worldMaterial(t, o, l);
  const plain = (o, liteO, sky = true) => (l) => plainMaterial(l && liteO ? liteO : o, l, sky);
  pair('sand', std(S.sand, { grime: false }));
  pair('asphalt', std(S.asphalt, { grime: false, wet: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
  pair('paving', std(S.paving, { grime: false, wet: true }));
  pair('plaster', std(S.plaster));
  pair('concrete', std(S.concrete));
  pair('brick', std(S.brick));
  pair('corr', std(S.corr));
  pair('paint', std(S.paint));
  pair('wood', std(S.wood));
  pair('burlap', std(S.burlap, { grime: false }));
  pair('fabric', (l) => windify(std(S.fabric, { grime: false, side: THREE.DoubleSide })(l)));
  pair('camo', std(S.camo, { grime: false }));
  // windows are see-through: a dim room plane sits behind the pane (kit._window), so the
  // glass must blend — depthWrite off keeps pane-vs-pane sorting harmless.
  pair('glass', plain({ color: 0x46586a, roughness: 0.07, metalness: 1, envMapIntensity: 1.3, transparent: true, opacity: 0.55, depthWrite: false }, { color: 0x8ea2b4, transparent: true, opacity: 0.55, depthWrite: false }));
  pair('dark', plain({ color: 0xffffff, roughness: 0.55, metalness: 0.55 }, { color: 0xcfcfcf }));
  // tyres: matte, non-metal rubber (roughness ~0.9, the usual range for road tyres)
  pair('rubber', plain({ color: 0xffffff, roughness: 0.92, metalness: 0 }, { color: 0xbfbfbf }));
  // worn moulded plastic (bumpers, trim): satin, slightly rough, non-metal
  pair('trim', plain({ color: 0xffffff, roughness: 0.62, metalness: 0.05 }, { color: 0xcfcfcf }));
  pair('frond', (l) => windify(plain({ map: P.frond, alphaTest: 0.4, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.75, metalness: 0 })(l)));
  pair('grass', (l) => windify(plain({ map: P.grass, alphaTest: 0.4, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.9, metalness: 0 })(l), 0.0, 0.3, 1.8));
  pair('chain', plain({ map: P.chain, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.5, metalness: 0.7 }));
  pair(
    'line',
    (l) =>
      l
        ? skyVisify(new THREE.MeshLambertMaterial({ map: P.roadPaint, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }))
        : skyVisify(new THREE.MeshStandardMaterial({ map: P.roadPaint, transparent: true, depthWrite: false, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 })),
  );
  // road-wear decals (stains sit on top of the asphalt; phase-locked quads centre the sprite)
  const stainPair = (name, rough) =>
    pair(
      name,
      (l) =>
        l
          ? skyVisify(new THREE.MeshLambertMaterial({ map: P[name], transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }))
          : skyVisify(new THREE.MeshStandardMaterial({ map: P[name], transparent: true, depthWrite: false, roughness: rough, metalness: 0, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 })),
    );
  stainPair('tire', 0.95);
  stainPair('tireH', 0.95);
  stainPair('oil', 0.45);
  stainPair('patch', 0.92);
  // weapons / characters (no world-space shader tricks)
  // weapons: black finishes are coatings, not mirrors: part metalness keeps the shapes readable
  pair('gunMetal', plain({ map: S.gun.map, normalMap: S.gun.normalMap, roughnessMap: S.gun.orm, metalnessMap: S.gun.orm, roughness: 0.65, metalness: 0.7, envMapIntensity: 1.3 }, { map: S.gun.map, color: 0xb8b8b8 }, false));
  pair('gunPoly', plain({ map: S.gun.map, normalMap: S.gun.normalMap, roughness: 0.62, metalness: 0.05, envMapIntensity: 1.1 }, null, false));
  pair('gunWood', plain({ map: S.wood.map, normalMap: S.wood.normalMap, roughnessMap: S.wood.orm, metalness: 0 }, { map: S.wood.map }, false));
  pair('cloth', plain({ map: S.camo.map, normalMap: S.camo.normalMap, roughness: 0.92, metalness: 0 }));
  // C5: the other two camo patterns, one cloth material each (a squad member picks one)
  pair('clothB', plain({ map: S.camoB.map, normalMap: S.camoB.normalMap, roughness: 0.92, metalness: 0 }));
  pair('clothC', plain({ map: S.camoC.map, normalMap: S.camoC.normalMap, roughness: 0.92, metalness: 0 }));
  pair('nylon', plain({ map: S.nylon.map, normalMap: S.nylon.normalMap, roughnessMap: S.nylon.orm, metalness: 0 }, { map: S.nylon.map }));
  pair('skin', plain({ roughness: 0.7, metalness: 0 }));
  pair('gear', plain({ roughness: 0.6, metalness: 0.12 }));
  // unlit helpers: the same object in both sets
  const bulb = new THREE.MeshBasicMaterial({ color: new THREE.Color(7, 5.2, 2.9), fog: false });
  const pool = new THREE.MeshBasicMaterial({ map: P.glow, color: new THREE.Color(0.5, 0.34, 0.17), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  full.bulb = lite.bulb = bulb;
  full.pool = lite.pool = pool;
  // reference material instances (matinst.js): lazily built on first use, under 'ref_<reference name>'
  if (renderer) {
    for (const n of instanceNames) {
      for (const set of [full, lite]) {
        Object.defineProperty(set, 'ref_' + n, { enumerable: true, get: () => instanceMaterial(n, { renderer }) });
      }
    }
    // tinted reference instances: 'ref_<name>@r,g,b' (linear colour from lin()), built on first use and cached
    const tinted = /^ref_([a-z_]+)@(-?[\d.]+),(-?[\d.]+),(-?[\d.]+)$/;
    const fullTinted = new Proxy(full, {
      get(t, k, r) {
        if (typeof k === 'string' && !(k in t)) {
          const m = tinted.exec(k);
          if (m) {
            const c = new THREE.Color().setRGB(+m[2], +m[3], +m[4], THREE.LinearSRGBColorSpace);
            const mat = instanceMaterial(m[1], { renderer, color: c.getHex() });
            Object.defineProperty(t, k, { value: mat, enumerable: true });
            return mat;
          }
        }
        return Reflect.get(t, k, r);
      },
    });
    return { full: fullTinted, lite };
  }
  return { full, lite };
}
