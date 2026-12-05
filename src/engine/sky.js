// Sky dome (procedural atmosphere + clouds), sun light with shadows, image-based ambient lighting.
import * as THREE from 'three';

const VERT = /* glsl */ `
varying vec3 vDir;
void main(){
  vDir = position;
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww; // pin to the far plane
}`;

const FRAG = /* glsl */ `
uniform vec3 uSunDir; uniform float uTime; uniform vec3 uGround; uniform float uDisc;
varying vec3 vDir;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1.0,0.0)), f.x), mix(hash(i+vec2(0.0,1.0)), hash(i+vec2(1.0,1.0)), f.x), f.y); }
float fbm(vec2 p){ float a = 0.5, s = 0.0; for(int i=0;i<5;i++){ s += a*noise(p); p = p*2.03 + 17.0; a *= 0.5; } return s; }
void main(){
  vec3 d = normalize(vDir);
  float h = max(d.y, 0.0);
  vec3 col = mix(vec3(0.80, 0.74, 0.64), vec3(0.16, 0.34, 0.62), pow(h, 0.5));
  float s = max(dot(d, uSunDir), 0.0);
  // glare: a wide warm veil that opens up when you look into the sun, then the tight halo
  col += vec3(1.0, 0.88, 0.66) * (pow(s, 1.6) * 0.13 + pow(s, 6.0) * 0.24 + pow(s, 60.0) * 0.55);
  col += vec3(1.0, 0.95, 0.85) * smoothstep(0.99955, 0.9998, s) * 30.0 * uDisc;
  vec2 uv = d.xz / (max(d.y, 0.0) + 0.12) * 0.55 + vec2(uTime * 0.004, 0.0);
  // two cloud decks: a soft cumulus base and a wispy layer drifting a little faster
  float c = fbm(uv * 1.6);
  float c2 = fbm(uv * 3.4 + vec2(7.3, 2.1) + uTime * 0.006);
  float cov = smoothstep(0.5, 0.76, c) * smoothstep(0.02, 0.2, d.y);
  float wisp = smoothstep(0.6, 0.92, c2) * smoothstep(0.05, 0.4, d.y);
  vec3 cc = mix(vec3(0.55, 0.54, 0.58), vec3(1.3, 1.2, 1.06), smoothstep(0.45, 0.9, c2 * 0.55 + c * 0.6));
  cc += vec3(1.0, 0.8, 0.55) * pow(s, 8.0) * 0.7; // silver lining toward the sun
  col = mix(col, cc, max(cov * 0.85, wisp * 0.4));
  col = mix(col, uGround, smoothstep(0.0, -0.06, d.y));
  gl_FragColor = vec4(clamp(col, 0.0, 64.0), 1.0);
}`;

export function createSky(renderer, scene, shadowSize = 2048) {
  const sunDir = new THREE.Vector3(-0.62, 0.55, 0.36).normalize();
  const uniforms = {
    uSunDir: { value: sunDir },
    uTime: { value: 0 },
    uGround: { value: new THREE.Vector3(0.55, 0.47, 0.36) },
    uDisc: { value: 1 },
  };
  const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms, side: THREE.BackSide, depthWrite: false, fog: false });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), mat);
  dome.frustumCulled = false;
  dome.renderOrder = -100;
  scene.add(dome);

  // image based lighting from the sky itself (sun disc excluded to avoid specular fireflies)
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const envDome = new THREE.Mesh(dome.geometry, mat);
  envDome.frustumCulled = false;
  envScene.add(envDome);
  uniforms.uDisc.value = 0;
  const envRT = pmrem.fromScene(envScene, 0.03);
  uniforms.uDisc.value = 1;
  scene.environment = envRT.texture;
  // realistic key/fill ratio: the sun carries the scene, ambient only opens the shadows
  scene.environmentIntensity = 0.62;
  pmrem.dispose();

  const sun = new THREE.DirectionalLight(0xfff1de, 5.0);
  sun.position.copy(sunDir).multiplyScalar(150);
  sun.target.position.set(0, 0, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(shadowSize, shadowSize);
  const c = sun.shadow.camera;
  // tight fit of the 116 m map (up to 15 m high) in light space: 158 x 108 m instead of 168 x 168
  c.left = -80;
  c.right = 80;
  c.top = 61;
  c.bottom = -49;
  c.near = 60;
  c.far = 240;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.035;
  sun.shadow.radius = 1.5;
  scene.add(sun, sun.target);

  // sky-blue fill from above, warm sand bounce from below — deliberately weak
  const hemi = new THREE.HemisphereLight(0xdbe7f5, 0xa89072, 0.45);
  scene.add(hemi);

  scene.fog = new THREE.FogExp2(0xffffff, 0.0042);
  scene.fog.color.setRGB(0.8, 0.74, 0.64);

  return {
    dome,
    sun,
    sunDir,
    env: envRT.texture,
    update(time, camera) {
      uniforms.uTime.value = time;
      dome.position.copy(camera.position);
    },
  };
}
