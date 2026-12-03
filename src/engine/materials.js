// Material library. World materials are MeshStandardMaterial with baked PBR maps plus a small shader
// injection that adds world-space macro variation (hides tiling) and ground grime on walls.
import * as THREE from 'three';
import { skyVisify } from './skyvis.js';

const NOISE = /* glsl */ `
float wHash(vec3 p){ p = fract(p * 0.3183099 + vec3(0.71, 0.113, 0.419)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float wNoise(vec3 x){ vec3 i = floor(x); vec3 f = fract(x); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(wHash(i), wHash(i+vec3(1.,0.,0.)), f.x), mix(wHash(i+vec3(0.,1.,0.)), wHash(i+vec3(1.,1.,0.)), f.x), f.y),
             mix(mix(wHash(i+vec3(0.,0.,1.)), wHash(i+vec3(1.,0.,1.)), f.x), mix(wHash(i+vec3(0.,1.,1.)), wHash(i+vec3(1.,1.,1.)), f.x), f.y), f.z); }
`;
const MACRO = /* glsl */ `
{ float macro = wNoise(vWPos * 0.13) * 0.6 + wNoise(vWPos * 0.47) * 0.4;
  diffuseColor.rgb *= mix(0.74, 1.15, macro); }
`;
const STREAKS = /* glsl */ `
{ float wall = 1.0 - smoothstep(0.3, 0.7, abs(vWNrm.y));
  float st = wNoise(vWPos * vec3(2.3, 0.16, 2.3)) * 0.65 + wNoise(vWPos * vec3(7.0, 0.45, 7.0)) * 0.35;
  float streak = smoothstep(0.5, 0.8, st) * wall * smoothstep(0.4, 1.6, vWPos.y) * smoothstep(12.0, 4.0, vWPos.y);
  diffuseColor.rgb *= mix(vec3(1.0), vec3(0.6, 0.56, 0.52), streak * 0.8); }
`;
const WET = /* glsl */ `
{ float wet = smoothstep(0.6, 0.76, wNoise(vWPos * 0.21 + 3.7) * 0.6 + wNoise(vWPos * 0.9) * 0.4) * step(0.5, vWNrm.y);
  roughnessFactor = mix(roughnessFactor, 0.2, wet * 0.85);
  diffuseColor.rgb *= 1.0 - 0.38 * wet; }
`;
const GRIME = /* glsl */ `
{ float gr = smoothstep(1.7, 0.0, vWPos.y) * (0.2 + 0.7 * wNoise(vWPos * vec3(0.8, 0.22, 0.8)));
  diffuseColor.rgb *= mix(vec3(1.0), vec3(0.6, 0.52, 0.44), gr); }
`;

export function worldMaterial(tex, o = {}) {
  const grime = o.grime !== false;
  const wet = !!o.wet;
  const params = { map: tex.map, normalMap: tex.normalMap, roughnessMap: tex.orm, metalnessMap: tex.orm, roughness: 1, metalness: 1, vertexColors: true };
  for (const k of Object.keys(o)) if (k !== 'grime' && k !== 'wet') params[k] = o[k];
  const m = new THREE.MeshStandardMaterial(params);
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNrm;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWNrm = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNrm;\n' + NOISE)
      .replace('#include <map_fragment>', '#include <map_fragment>\n' + MACRO + (grime ? GRIME + STREAKS : ''))
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + (wet ? WET : ''));
  };
  m.customProgramCacheKey = () => 'world' + (grime ? 1 : 0) + (wet ? 'w' : '');
  return skyVisify(m);
}

export function createMaterials(tex) {
  const S = tex.surfaces;
  const P = tex.sprites;
  const std = (t, o) => worldMaterial(t, o);
  const plain = (o) => skyVisify(new THREE.MeshStandardMaterial({ vertexColors: true, ...o }));
  return {
    sand: std(S.sand, { grime: false }),
    asphalt: std(S.asphalt, { grime: false, wet: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
    paving: std(S.paving, { grime: false, wet: true }),
    plaster: std(S.plaster),
    concrete: std(S.concrete),
    brick: std(S.brick),
    corr: std(S.corr),
    paint: std(S.paint),
    wood: std(S.wood),
    burlap: std(S.burlap, { grime: false }),
    fabric: std(S.fabric, { grime: false, side: THREE.DoubleSide }),
    camo: std(S.camo, { grime: false }),
    glass: plain({ color: 0x46586a, roughness: 0.07, metalness: 1, envMapIntensity: 1.3 }),
    dark: plain({ color: 0xffffff, roughness: 0.55, metalness: 0.55 }),
    bulb: new THREE.MeshBasicMaterial({ color: new THREE.Color(7, 5.2, 2.9), fog: false }),
    frond: plain({ map: P.frond, alphaTest: 0.4, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.75, metalness: 0 }),
    grass: plain({ map: P.grass, alphaTest: 0.4, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.9, metalness: 0 }),
    chain: plain({ map: P.chain, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.5, metalness: 0.7 }),
    line: skyVisify(
      new THREE.MeshStandardMaterial({
        map: P.roadPaint,
        transparent: true,
        depthWrite: false,
        roughness: 0.9,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      }),
    ),
    // weapons / characters (no world-space shader tricks)
    gunMetal: plain({ map: S.gun.map, normalMap: S.gun.normalMap, roughnessMap: S.gun.orm, metalnessMap: S.gun.orm, roughness: 1, metalness: 1 }),
    gunPoly: plain({ map: S.gun.map, normalMap: S.gun.normalMap, roughness: 0.62, metalness: 0.05 }),
    cloth: plain({ map: S.camo.map, normalMap: S.camo.normalMap, roughness: 0.92, metalness: 0 }),
    skin: plain({ roughness: 0.7, metalness: 0 }),
    gear: plain({ roughness: 0.6, metalness: 0.12 }),
  };
}
