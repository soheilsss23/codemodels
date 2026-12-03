// Sky visibility: how much of the sky dome can be seen from every square metre of the map, plus the
// height of the highest solid above it. World materials scale their ambient (sky) light by this map,
// so halls, garages and covered alleys are darker than the open street, and so are soldiers, props
// and the first-person weapon when they are inside.
import * as THREE from 'three';
import { F_NOBULLET } from '../world/collision.js';

const HMAX = 16; // metres stored in the green channel
const white = new THREE.DataTexture(new Uint8Array([255, 0, 0, 255]), 1, 1, THREE.RGBAFormat);
white.needsUpdate = true;

/** Uniforms shared by every patched material. */
export const SKYVIS = {
  uSkyVis: { value: white },
  uSkyVisXf: { value: new THREE.Vector4(0, 0, 1, 1) }, // minX, minZ, 1/sizeX, 1/sizeZ
  uSkyVisMin: { value: 0.42 }, // ambient left in a fully enclosed spot
};

const PARS_V = /* glsl */ `
varying vec3 vSvPos;
`;
const MAIN_V = /* glsl */ `
{ vec4 svp = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
  svp = instanceMatrix * svp;
#endif
  vSvPos = ( modelMatrix * svp ).xyz; }
`;
const PARS_F = /* glsl */ `
varying vec3 vSvPos;
uniform sampler2D uSkyVis;
uniform vec4 uSkyVisXf;
uniform float uSkyVisMin;
float skyVisAt( vec3 p, vec3 wn ) {
  vec3 q = p + wn * 0.75;
  vec2 uv = ( q.xz - uSkyVisXf.xy ) * uSkyVisXf.zw;
  if ( uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0 ) return 1.0;
  vec4 t = texture2D( uSkyVis, uv );
  float top = t.g * ${HMAX.toFixed(1)};
  return mix( uSkyVisMin, 1.0, mix( t.r, 1.0, smoothstep( top - 0.3, top - 0.1, q.y ) ) );
}
`;
const APPLY_F = /* glsl */ `
{ float svK = skyVisAt( vSvPos, normalize( ( vec4( geometryNormal, 0.0 ) * viewMatrix ).xyz ) );
#ifdef RE_IndirectDiffuse
  irradiance *= svK; iblIrradiance *= svK;
#endif
#ifdef RE_IndirectSpecular
  radiance *= svK;
#endif
}
`;

/** Patch a lit material so its ambient light follows the sky-visibility map. */
export function skyVisify(m) {
  const prev = m.onBeforeCompile;
  const prevKey = m.customProgramCacheKey ? m.customProgramCacheKey() : '';
  m.onBeforeCompile = (sh, r) => {
    if (prev) prev.call(m, sh, r);
    sh.uniforms.uSkyVis = SKYVIS.uSkyVis;
    sh.uniforms.uSkyVisXf = SKYVIS.uSkyVisXf;
    sh.uniforms.uSkyVisMin = SKYVIS.uSkyVisMin;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + PARS_V).replace('#include <begin_vertex>', '#include <begin_vertex>\n' + MAIN_V);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + PARS_F).replace('#include <lights_fragment_end>', APPLY_F + '\n#include <lights_fragment_end>');
  };
  m.customProgramCacheKey = () => prevKey + '|sv';
  return m;
}

/**
 * Ray-trace the sky visibility of the collision world on a coarse grid.
 * Returns { texture, sample(x, y, z) } where sample() is the ambient factor (uSkyVisMin..1) at a point.
 */
export function buildSkyVis(world, bounds, cell = 1) {
  const nx = Math.round((bounds.maxX - bounds.minX) / cell);
  const nz = Math.round((bounds.maxZ - bounds.minZ) / cell);
  const vis = new Float32Array(nx * nz).fill(1);
  const top = new Float32Array(nx * nz);
  for (const b of world.boxes) {
    if (b.flags & F_NOBULLET || b.y1 <= 0) continue;
    const ix0 = Math.max(0, Math.ceil((b.x0 - bounds.minX) / cell - 0.5));
    const ix1 = Math.min(nx - 1, Math.floor((b.x1 - bounds.minX) / cell - 0.5));
    const iz0 = Math.max(0, Math.ceil((b.z0 - bounds.minZ) / cell - 0.5));
    const iz1 = Math.min(nz - 1, Math.floor((b.z1 - bounds.minZ) / cell - 0.5));
    for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) top[iz * nx + ix] = Math.max(top[iz * nx + ix], Math.min(HMAX, b.y1));
  }
  // cosine-weighted elevation rings
  const rings = [[14, 8], [32, 8], [52, 6], [72, 4]];
  const dirs = [];
  let wsum = 0;
  rings.forEach(([deg, n], r) => {
    const e = (deg * Math.PI) / 180;
    const w = Math.cos(e);
    for (let a = 0; a < n; a++) {
      const az = ((a + r * 0.37) / n) * Math.PI * 2;
      dirs.push([Math.cos(e) * Math.cos(az), Math.sin(e), Math.cos(e) * Math.sin(az), w]);
      wsum += w;
    }
  });
  const hit = {};
  for (let iz = 0; iz < nz; iz++) {
    const z = bounds.minZ + (iz + 0.5) * cell;
    for (let ix = 0; ix < nx; ix++) {
      const x = bounds.minX + (ix + 0.5) * cell;
      const i = iz * nx + ix;
      const y = world.floorAt(x, z, 0.6) + 1.2;
      if (world.overlaps(x - 0.05, y - 0.05, z - 0.05, x + 0.05, y + 0.05, z + 0.05)) continue; // inside a solid block
      let open = 0;
      for (let k = 0; k < dirs.length; k++) {
        const d = dirs[k];
        if (!world.raycast(x, y, z, d[0], d[1], d[2], 70, hit)) open += d[3];
      }
      vis[i] = open / wsum;
    }
  }
  const data = new Uint8Array(nx * nz * 4);
  for (let i = 0; i < nx * nz; i++) {
    data[i * 4] = Math.round(vis[i] * 255);
    data[i * 4 + 1] = Math.round((top[i] / HMAX) * 255);
    data[i * 4 + 3] = 255;
  }
  const texture = new THREE.DataTexture(data, nx, nz, THREE.RGBAFormat, THREE.UnsignedByteType);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  SKYVIS.uSkyVis.value = texture;
  SKYVIS.uSkyVisXf.value.set(bounds.minX, bounds.minZ, 1 / (bounds.maxX - bounds.minX), 1 / (bounds.maxZ - bounds.minZ));

  const sstep = (a, b, x) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  /** Ambient factor at a world position (same rule as the shader, bilinear). */
  const sample = (x, y, z) => {
    const fx = (x - bounds.minX) / cell - 0.5;
    const fz = (z - bounds.minZ) / cell - 0.5;
    if (fx < 0 || fz < 0 || fx > nx - 1 || fz > nz - 1) return 1;
    const x0 = Math.min(nx - 2, Math.floor(fx));
    const z0 = Math.min(nz - 2, Math.floor(fz));
    const tx = fx - x0;
    const tz = fz - z0;
    const at = (ix, iz) => {
      const i = iz * nx + ix;
      return vis[i] + (1 - vis[i]) * sstep(top[i] - 0.3, top[i] - 0.1, y);
    };
    const v = (at(x0, z0) * (1 - tx) + at(x0 + 1, z0) * tx) * (1 - tz) + (at(x0, z0 + 1) * (1 - tx) + at(x0 + 1, z0 + 1) * tx) * tz;
    return SKYVIS.uSkyVisMin.value + (1 - SKYVIS.uSkyVisMin.value) * v;
  };
  return { texture, sample, data, nx, nz };
}
