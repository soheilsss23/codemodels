// Atmosphere: replaces the stock distance fog with exponential height fog that glows toward the sun,
// and adds drifting dust motes around the camera.
import * as THREE from 'three';
import { SKYVIS } from './skyvis.js';

/** Shared wind clock — cloth and wire sway read this (game.js advances it every frame). */
export const WIND = { uTime: { value: 0 } };

/** Must run before the first material is compiled (it edits three.js' shared shader chunks). */
export function installFog(sunDir, { density = 0.0034, falloff = 0.085 } = {}) {
  const f = (n) => n.toFixed(5);
  const v3 = (v) => `vec3(${f(v.x)}, ${f(v.y)}, ${f(v.z)})`;
  THREE.ShaderChunk.fog_pars_vertex = /* glsl */ `
#ifdef USE_FOG
  varying float vFogDepth;
  varying vec3 vFogW;
#endif`;
  THREE.ShaderChunk.fog_vertex = /* glsl */ `
#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  vFogW = cameraPosition + mvPosition.xyz * mat3( viewMatrix );
#endif`;
  THREE.ShaderChunk.fog_pars_fragment = /* glsl */ `
#ifdef USE_FOG
  uniform vec3 fogColor;
  varying float vFogDepth;
  varying vec3 vFogW;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
#endif`;
  THREE.ShaderChunk.fog_fragment = /* glsl */ `
#ifdef USE_FOG
  vec3 fogV = vFogW - cameraPosition;
  float fogT = length( fogV );
  vec3 fogD = fogV / max( fogT, 1e-4 );
  #ifdef FOG_EXP2
    // optical depth of a medium whose density falls off exponentially with height
    float fogK = fogD.y * ${f(falloff)} * fogT;
    float fogI = fogDensity * ${f(density / 0.0042)} * exp( - cameraPosition.y * ${f(falloff)} ) * fogT * ( abs( fogK ) < 1e-3 ? 1.0 : ( 1.0 - exp( - fogK ) ) / fogK );
    float fogFactor = 1.0 - exp( - fogI );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
  #endif
  float fogSun = pow( max( dot( fogD, ${v3(sunDir)} ), 0.0 ), 6.0 );
  vec3 fogCol = mix( fogColor, vec3( 1.25, 1.02, 0.72 ), fogSun * 0.75 );
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogCol, clamp( fogFactor, 0.0, 1.0 ) );
#endif`;
}

const VERT = /* glsl */ `
attribute float aSize;
uniform vec3 uCam; uniform float uTime; uniform float uPx; uniform sampler2D uSkyVis; uniform vec4 uSkyVisXf;
varying float vA;
void main(){
  vec3 p = position + vec3(uTime * 0.22, sin(uTime * 0.35 + position.x * 2.7) * 0.12, uTime * 0.09);
  p.xz = mod(p.xz - uCam.xz + 9.0, 18.0) - 9.0 + uCam.xz;
  p.y = mod(p.y - uCam.y + 2.5, 5.0) - 2.5 + uCam.y;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float d = max(0.2, -mv.z);
  gl_PointSize = clamp(aSize * uPx / (d * 1.7), 1.0, 14.0);
  vec2 uv = (p.xz - uSkyVisXf.xy) * uSkyVisXf.zw;
  float vis = (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) ? 1.0 : texture2D(uSkyVis, uv).r;
  vA = smoothstep(9.0, 4.0, d) * smoothstep(0.25, 1.0, d) * (0.35 + 0.65 * vis) * step(0.02, p.y);
}`;
const FRAG = /* glsl */ `
uniform vec3 uColor; uniform float uOpacity; uniform float uBoost;
varying float vA;
void main(){
  float r = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.05, r) * vA * uOpacity;
  vec3 c = uColor * (0.55 + 1.2 * uBoost); // forward scatter: motes flare when backlit by the sun
  gl_FragColor = vec4(c * a, a);
}`;

/** A few hundred sunlit dust motes that wrap around the camera. */
export class DustMotes {
  constructor(scene, count = 420) {
    const pos = new Float32Array(count * 3);
    const size = new Float32Array(count);
    let s = 1234567;
    const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = rnd() * 18;
      pos[i * 3 + 1] = rnd() * 5;
      pos[i * 3 + 2] = rnd() * 18;
      size[i] = 0.008 + rnd() * rnd() * 0.03;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    this.uniforms = {
      uCam: { value: new THREE.Vector3() },
      uTime: { value: 0 },
      uPx: { value: 720 },
      uColor: { value: new THREE.Color(1.5, 1.3, 1.0) },
      uOpacity: { value: 0.5 },
      uBoost: { value: 0 },
      uSkyVis: SKYVIS.uSkyVis,
      uSkyVisXf: SKYVIS.uSkyVisXf,
    };
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: this.uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    scene.add(this.points);
  }

  update(time, camera, pixelHeight) {
    this.uniforms.uCam.value.copy(camera.position);
    this.uniforms.uTime.value = time;
    this.uniforms.uPx.value = pixelHeight;
  }
}
