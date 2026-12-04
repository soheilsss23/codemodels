// CPU-simulated, GPU-instanced billboard particles (one draw call per layer).
import * as THREE from 'three';

const STRIDE = 24; // px py pz vx vy vz life max s0 s1 r0 g0 b0 a0 r1 g1 b1 a1 grav drag rot spin bounce

const VERT = /* glsl */ `
attribute vec3 iPos; attribute vec2 iSR; attribute vec4 iColor;
varying vec2 vUv; varying vec4 vColor;
void main(){
  vUv = uv; vColor = iColor;
  vec4 mv = viewMatrix * vec4(iPos, 1.0);
  float c = cos(iSR.y), s = sin(iSR.y);
  vec2 p = position.xy * iSR.x;
  mv.xy += vec2(c * p.x - s * p.y, s * p.x + c * p.y);
  gl_Position = projectionMatrix * mv;
}`;
const FRAG = /* glsl */ `
uniform sampler2D uMap;
varying vec2 vUv; varying vec4 vColor;
void main(){
  vec4 t = texture2D(uMap, vUv);
  gl_FragColor = vec4(vColor.rgb * t.rgb, vColor.a * t.a);
}`;

export class ParticleSystem {
  constructor(scene, map, cap, additive) {
    this.cap = cap;
    this.n = 0;
    this.d = new Float32Array(cap * STRIDE);
    const base = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.setAttribute('position', base.attributes.position);
    geo.setAttribute('uv', base.attributes.uv);
    this.iPos = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.iSR = new THREE.InstancedBufferAttribute(new Float32Array(cap * 2), 2).setUsage(THREE.DynamicDrawUsage);
    this.iCol = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iPos', this.iPos);
    geo.setAttribute('iSR', this.iSR);
    geo.setAttribute('iColor', this.iCol);
    geo.instanceCount = 0;
    this.geo = geo;
    const mat = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: map } },
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      fog: false,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = additive ? 6 : 5;
    scene.add(this.mesh);
  }

  /**
   * o: { x,y,z, vx,vy,vz, life, size, size1, color:[r,g,b], color1, alpha, alpha1, grav, drag, rot, spin, bounce }
   */
  emit(o) {
    if (this.n >= this.cap) return;
    const d = this.d;
    const i = this.n++ * STRIDE;
    const c0 = o.color || WHITE;
    const c1 = o.color1 || c0;
    d[i] = o.x;
    d[i + 1] = o.y;
    d[i + 2] = o.z;
    d[i + 3] = o.vx || 0;
    d[i + 4] = o.vy || 0;
    d[i + 5] = o.vz || 0;
    d[i + 6] = o.life;
    d[i + 7] = o.life;
    d[i + 8] = o.size;
    d[i + 9] = o.size1 === undefined ? o.size : o.size1;
    d[i + 10] = c0[0];
    d[i + 11] = c0[1];
    d[i + 12] = c0[2];
    d[i + 13] = o.alpha === undefined ? 1 : o.alpha;
    d[i + 14] = c1[0];
    d[i + 15] = c1[1];
    d[i + 16] = c1[2];
    d[i + 17] = o.alpha1 === undefined ? 0 : o.alpha1;
    d[i + 18] = o.grav || 0;
    d[i + 19] = o.drag || 0;
    d[i + 20] = o.rot || 0;
    d[i + 21] = o.spin || 0;
    d[i + 22] = o.bounce ? 1 : 0;
  }

  update(dt) {
    const d = this.d;
    const P = this.iPos.array;
    const S = this.iSR.array;
    const C = this.iCol.array;
    let n = this.n;
    for (let k = 0; k < n; ) {
      const i = k * STRIDE;
      d[i + 6] -= dt;
      if (d[i + 6] <= 0) {
        n--;
        if (k !== n) d.copyWithin(i, n * STRIDE, n * STRIDE + STRIDE);
        continue;
      }
      const drag = Math.exp(-d[i + 19] * dt);
      d[i + 3] *= drag;
      d[i + 4] = d[i + 4] * drag - d[i + 18] * dt;
      d[i + 5] *= drag;
      d[i] += d[i + 3] * dt;
      d[i + 1] += d[i + 4] * dt;
      d[i + 2] += d[i + 5] * dt;
      if (d[i + 22] && d[i + 1] < 0.03 && d[i + 4] < 0) {
        d[i + 1] = 0.03;
        d[i + 4] *= -0.35;
        d[i + 3] *= 0.6;
        d[i + 5] *= 0.6;
      }
      d[i + 20] += d[i + 21] * dt;
      const t = 1 - d[i + 6] / d[i + 7];
      P[k * 3] = d[i];
      P[k * 3 + 1] = d[i + 1];
      P[k * 3 + 2] = d[i + 2];
      S[k * 2] = d[i + 8] + (d[i + 9] - d[i + 8]) * t;
      S[k * 2 + 1] = d[i + 20];
      C[k * 4] = d[i + 10] + (d[i + 14] - d[i + 10]) * t;
      C[k * 4 + 1] = d[i + 11] + (d[i + 15] - d[i + 11]) * t;
      C[k * 4 + 2] = d[i + 12] + (d[i + 16] - d[i + 12]) * t;
      C[k * 4 + 3] = d[i + 13] + (d[i + 17] - d[i + 13]) * t;
      k++;
    }
    this.n = n;
    this.geo.instanceCount = n;
    this.iPos.needsUpdate = true;
    this.iSR.needsUpdate = true;
    this.iCol.needsUpdate = true;
  }

  clear() {
    this.n = 0;
    this.geo.instanceCount = 0;
  }
}

const WHITE = [1, 1, 1];
