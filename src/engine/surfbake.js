// GPU surface bake: renders the reference GLSL surface library (refsurf.js) into three textures
// per surface: albedo (sRGB), ORM (ao, roughness, metal) and a tangent normal derived from the
// height channel. Same passes as the reference bake: MRT render, copy (albedo squared on write,
// square-rooted on read), normal from height with bump scale bump * 0.001 * size / tile.
import * as THREE from 'three';
import { VERT, PRELUDE, MAIN, SURF, NORMAL_FRAG, COPY_FRAG, CATALOG } from './refsurf.js';

const FULL_FRAG_HEAD = `precision highp float; precision highp int;\n`;

let quad = null;
let normalMat = null;
let copyMat = null;
const surfMats = new Map();
const targets = new Map();
let quadScene = null;
let quadCam = null;

function fullscreen() {
  if (!quad) {
    quadScene = new THREE.Scene();
    quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    quad.frustumCulled = false;
    quadScene.add(quad);
  }
  return quad;
}

function mat(frag, uniforms) {
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: VERT,
    fragmentShader: frag,
    uniforms,
    depthTest: false,
    depthWrite: false,
  });
}

function pass(renderer, target, material) {
  fullscreen().material = material;
  renderer.setRenderTarget(target);
  renderer.render(quadScene, quadCam);
}

function colourTarget(size, srgb) {
  const t = new THREE.WebGLRenderTarget(size, size, {
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
    wrapS: THREE.RepeatWrapping,
    wrapT: THREE.RepeatWrapping,
    colorSpace: srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace,
  });
  return t;
}

/** Surface size in pixels: reference rule min(quality, 1024) * size, hero surfaces at 2048 on high quality. */
export function surfaceSize(entry, quality = 1024) {
  const s = Math.min(quality, 1024);
  return Math.max(32, Math.round(s * entry.size));
}

/**
 * Bake one catalogue surface on the GPU. Returns { albedo, orm, normal, tile, size, key }.
 * `key` is a CATALOG name (e.g. 'epoxy', 'hull', 'corrugated', 'carbon').
 */
export function bakeSurface(renderer, key, quality = 1024) {
  const entry = CATALOG[key];
  if (!entry) throw new Error(`unknown surface "${key}"`);
  const size = surfaceSize(entry, quality);
  const tile = Array.isArray(entry.tile) ? entry.tile : [entry.tile, entry.tile];
  const fn = entry.fn;
  if (!SURF[fn]) throw new Error(`no GLSL body for "${fn}"`);

  // one material per surface body, cached
  let sm = surfMats.get(fn);
  if (!sm) {
    sm = mat(FULL_FRAG_HEAD + PRELUDE + SURF[fn] + MAIN, {
      uP: { value: new THREE.Vector4() },
      uSeed: { value: 0 },
      uTexel: { value: 0 },
    });
    surfMats.set(fn, sm);
  }
  const p = entry.p || [];
  sm.uniforms.uP.value.set(p[0] || 0, p[1] || 0, p[2] || 0, p[3] || 0);
  sm.uniforms.uSeed.value = entry.seed || 0;
  sm.uniforms.uTexel.value = 1 / size;

  if (!normalMat) normalMat = mat(FULL_FRAG_HEAD + NORMAL_FRAG, { tH: { value: null }, uK: { value: new THREE.Vector2() }, uTexel: { value: 0 } });
  if (!copyMat) copyMat = mat(FULL_FRAG_HEAD + COPY_FRAG, { tA: { value: null }, uSq: { value: 0 } });

  let mrt = targets.get(size);
  if (!mrt) {
    mrt = new THREE.WebGLRenderTarget(size, size, {
      count: 3,
      depthBuffer: false,
      generateMipmaps: false,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      wrapS: THREE.RepeatWrapping,
      wrapT: THREE.RepeatWrapping,
    });
    targets.set(size, mrt);
  }

  const prevTarget = renderer.getRenderTarget();
  const prevAuto = renderer.autoClear;
  renderer.autoClear = true;
  pass(renderer, mrt, sm);

  const albedo = colourTarget(size, true);
  const orm = colourTarget(size, false);
  const normal = colourTarget(size, false);
  copyMat.uniforms.tA.value = mrt.textures[0];
  copyMat.uniforms.uSq.value = 1;
  pass(renderer, albedo, copyMat);
  copyMat.uniforms.tA.value = mrt.textures[1];
  copyMat.uniforms.uSq.value = 0;
  pass(renderer, orm, copyMat);
  normalMat.uniforms.tH.value = mrt.textures[2];
  normalMat.uniforms.uTexel.value = 1 / size;
  normalMat.uniforms.uK.value.set((entry.bump * 0.001 * size) / tile[0], (entry.bump * 0.001 * size) / tile[1]);
  pass(renderer, normal, normalMat);

  renderer.setRenderTarget(prevTarget);
  renderer.autoClear = prevAuto;
  for (const t of [albedo, orm, normal]) {
    t.texture.repeat.set(1 / tile[0], 1 / tile[1]);
    t.texture.name = 'sl_' + key;
  }
  return { key, albedo: albedo.texture, orm: orm.texture, normal: normal.texture, tile, size, rt: [albedo, orm, normal] };
}
