// Material instances (reference w()/h3()): a MeshStandardMaterial whose textures come from the GPU
// surface bake (surfbake.js) and whose shader gets the reference injection (tint modes, macro
// variation, rain wetness and beads, triplanar and alpha-cut wire). Table: refmat.js (l1, 48 entries).
import * as THREE from 'three';
import { INJECT, l1, fA } from './refmat.js';
import { bakeSurface } from './surfbake.js';

// shared rain amount, reference uSlWet (default 1)
export const instUniforms = { uSlWet: { value: 1 } };

const bakedSets = new Map();

function bakedSet(renderer, set, quality) {
  const key = set + '|' + quality;
  let b = bakedSets.get(key);
  if (!b) {
    b = bakeSurface(renderer, set, quality);
    bakedSets.set(key, b);
  }
  return b;
}

/** Reference h3(): inject the chunks into a standard material shader. */
function inject(shader, N) {
  Object.assign(shader.uniforms, N);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\n' + INJECT.dA)
    .replace('#include <project_vertex>', '#include <project_vertex>\n' + INJECT.pA);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\n' + INJECT.mA)
    .replace('#include <map_fragment>', INJECT.gA)
    .replace('#include <roughnessmap_fragment>', INJECT.vA)
    .replace('#include <metalnessmap_fragment>', INJECT.xA)
    .replace('#include <normal_fragment_maps>', INJECT.yA)
    .replace('#include <aomap_fragment>', THREE.ShaderChunk.aomap_fragment.replace('texture2D( aoMap, vAoMapUv ).r', 'slORM.r'));
}

const cache = new Map();

/**
 * Reference w(): build the material for a table name (e.g. 'floor_epoxy', 'steel_galv').
 * opts: { renderer, quality (default 1024), triplanar, scale, doubleSide, interior, color, vertexColors }
 */
export function instanceMaterial(name, opts = {}) {
  const renderer = opts.renderer;
  if (!renderer) throw new Error('instanceMaterial needs a renderer');
  const quality = opts.quality || 1024;
  const id = name + '|' + (opts.vertexColors ? 'v' : '') + (opts.triplanar ? 't' + (opts.scale || 1) : '') +
    (opts.doubleSide ? 'd' : '') + (opts.interior ? 'i' : '') + (opts.color !== undefined ? 'c' + opts.color : '') + '|' + quality;
  const hit = cache.get(id);
  if (hit) return hit;
  const D = l1[name] || fA;
  const C = bakedSet(renderer, D.set, quality);
  const tri = !!opts.triplanar;
  const solid = !D.transparent && !D.alphaCut;
  const mat = new THREE.MeshStandardMaterial({
    map: C.albedo,
    normalMap: C.normal,
    roughnessMap: C.orm,
    metalnessMap: C.orm,
    aoMap: C.orm,
    color: opts.color !== undefined ? opts.color : D.color,
    roughness: D.rough,
    metalness: D.metal,
    vertexColors: !!opts.vertexColors,
  });
  mat.normalScale.set(D.nrm, D.nrm);
  mat.name = name;
  if (opts.doubleSide || D.side === 2) mat.side = THREE.DoubleSide;
  if (D.transparent) {
    mat.transparent = true;
    mat.depthWrite = false;
    mat.envMapIntensity = 1.4;
  }
  if (D.alphaCut) mat.alphaTest = 0.5;
  mat.defines = { ...mat.defines, SL_TINT: D.tint };
  if (tri) mat.defines.SL_TRIPLANAR = '';
  if (solid) mat.defines.SL_FX = '';
  if (D.alphaCut && !tri) mat.defines.SL_ACUT = '';
  const N = {
    uSlWet: instUniforms.uSlWet,
    uSlWetP: { value: new THREE.Vector4(...D.wet) },
    uSlMacro: { value: new THREE.Vector4(...D.macro) },
    uSlUv: { value: new THREE.Vector3(1, 1, tri ? (opts.scale || 1) / C.tile[0] : C.size) },
    uSlX: { value: new THREE.Vector2(opts.interior ? 0.12 : 1, 0) },
  };
  mat.userData.sl = N;
  mat.userData.set = C.key;
  mat.userData.tile = C.tile;
  if (opts.interior) mat.userData.interior = true;
  mat.onBeforeCompile = (shader) => inject(shader, N);
  const key = 'sl2|' + D.tint + (tri ? 't' : '') + (solid ? 'f' : '') + (D.alphaCut ? 'a' : '');
  mat.customProgramCacheKey = () => key;
  cache.set(id, mat);
  return mat;
}

export const instanceNames = Object.keys(l1);
