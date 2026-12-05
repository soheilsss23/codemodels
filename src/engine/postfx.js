// Post-processing: HDR scene -> ambient occlusion (reconstructed from the depth buffer) -> viewmodel
// layer -> bloom -> filmic grade (ACES, vignette, grain, damage). AO and bloom are optional (quality
// levels). The sun shadow map is static: it is rendered on request only, never per frame.
// "lite" mode skips the composer and draws straight to the canvas (software renderers, very weak GPUs).
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';

/**
 * GTAO that reads the depth buffer of the scene pass, so it needs no second scene render (normals are
 * reconstructed from depth). The result is blended onto the scene buffer in place: no copy pass.
 */
class AOPass extends GTAOPass {
  constructor(camera, w, h, scale, aoParameters, pdParameters) {
    const placeholder = new THREE.DepthTexture(2, 2);
    super(null, camera, Math.max(2, Math.round(w * scale)), Math.max(2, Math.round(h * scale)), { depthTexture: placeholder }, aoParameters, pdParameters);
    this.scale = scale;
    this.needsSwap = false;
    this._placeholder = placeholder;
    this._depth = placeholder;
  }

  setSize(w, h) {
    super.setSize(Math.max(2, Math.round(w * this.scale)), Math.max(2, Math.round(h * this.scale)));
  }

  render(renderer, writeBuffer, readBuffer) {
    const d = readBuffer.depthTexture;
    if (d && d !== this._depth) {
      this._depth = d;
      this.gtaoMaterial.uniforms.tDepth.value = d;
      this.pdMaterial.uniforms.tDepth.value = d;
    }
    const cam = this.camera;
    const u = this.gtaoMaterial.uniforms;
    u.cameraNear.value = cam.near;
    u.cameraFar.value = cam.far;
    u.cameraProjectionMatrix.value.copy(cam.projectionMatrix);
    u.cameraProjectionMatrixInverse.value.copy(cam.projectionMatrixInverse);
    u.cameraWorldMatrix.value.copy(cam.matrixWorld);
    this._renderPass(renderer, this.gtaoMaterial, this.gtaoRenderTarget, 0xffffff, 1.0);
    this.pdMaterial.uniforms.cameraProjectionMatrixInverse.value.copy(cam.projectionMatrixInverse);
    this._renderPass(renderer, this.pdMaterial, this.pdRenderTarget, 0xffffff, 1.0);
    this.blendMaterial.uniforms.intensity.value = this.blendIntensity;
    this.blendMaterial.uniforms.tDiffuse.value = this.pdRenderTarget.texture;
    this._renderPass(renderer, this.blendMaterial, readBuffer);
  }

  dispose() {
    super.dispose();
    this._placeholder.dispose();
  }
}

const FinalShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uExposure: { value: 1.12 },
    uVignette: { value: 0.32 },
    uGrain: { value: 0.022 },
    uDamage: { value: 0 },
    uDesat: { value: 0 },
    uFlash: { value: 0 },
    uAds: { value: 0 },
    uChroma: { value: 0.004 },
    uDirt: { value: 0 },
    uHeat: { value: 0 },
  },
  vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime, uExposure, uVignette, uGrain, uDamage, uDesat, uFlash, uAds, uChroma, uDirt, uHeat;
    varying vec2 vUv;
    vec3 rrtOdt(vec3 v){ vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
    vec3 aces(vec3 c){
      const mat3 inM = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
      const mat3 outM = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
      c = inM * (c / 0.6); c = rrtOdt(c); return clamp(outM * c, 0.0, 1.0);
    }
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);
      vec2 off = c * r2 * uChroma;
      vec2 uv2 = vUv;
      if (uHeat > 0.001) {
        // mirage: hot air over the asphalt bends the light in slow, rising waves
        float band = smoothstep(0.6, 0.4, vUv.y) * smoothstep(0.04, 0.18, vUv.y);
        float wob = sin(vUv.x * 62.0 + uTime * 5.2) * sin(vUv.y * 90.0 - uTime * 7.4);
        float wob2 = sin(vUv.x * 41.0 - uTime * 4.1 + 2.0);
        uv2 += vec2(wob * 0.0013, wob2 * 0.0009) * band * uHeat;
      }
      vec3 col = vec3(texture2D(tDiffuse, uv2 + off).r, texture2D(tDiffuse, uv2).g, texture2D(tDiffuse, uv2 - off).b);
      col *= uExposure;
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(col, col * vec3(1.035, 1.0, 0.965), smoothstep(0.2, 1.2, l));
      col = mix(col, col * vec3(0.93, 1.0, 1.09), 1.0 - smoothstep(0.0, 0.35, l));
      col = mix(vec3(l), col, 1.0 - uDesat);
      col = aces(col);
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.26);
      float vig = smoothstep(0.22, 0.95, length(c) * 1.25);
      col *= 1.0 - vig * (uVignette + uAds * 0.3);
      col = mix(col, vec3(0.5, 0.02, 0.0) * (0.6 + 0.4 * col), clamp(vig * uDamage * 1.5 + uDamage * 0.12, 0.0, 0.85));
      col += (hash(vUv * vec2(1731.0, 977.0) + fract(uTime) * 61.0) - 0.5) * uGrain;
      // lens dirt: out-of-focus specks catch the light while the gun is talking
      if (uDirt > 0.002) {
        vec2 cell = vUv * vec2(14.0, 8.0);
        vec2 id2 = floor(cell);
        vec2 f2 = fract(cell);
        float h2 = hash(id2);
        vec2 pp = vec2(hash(id2 + 7.1), hash(id2 + 3.7)) * 0.6 + 0.2;
        float dd = length((f2 - pp) * vec2(1.0, 1.3));
        float core = smoothstep(0.11, 0.03, dd);
        float rim = max(smoothstep(0.17, 0.11, dd) - core, 0.0);
        float on = step(0.78, h2);
        col = mix(col, col * (1.0 - 0.7 * core) + vec3(0.45, 0.42, 0.38) * rim * 0.4, on * uDirt);
        col *= 1.0 - 0.07 * uDirt; // greasy veil
      }
      col = mix(col, vec3(1.0), uFlash);
      gl_FragColor = vec4(max(col, 0.0), 1.0);
      #include <colorspace_fragment>
    }`,
};

export class PostFX {
  constructor(renderer, scene, camera, viewScene, viewCamera, { samples = 4, bloom = true, ao = 0, aoScale = 1, aoSamples = 16, lite = false } = {}) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.viewScene = viewScene;
    this.viewCamera = viewCamera;
    this.lite = lite;
    // uniform objects shared with the game (this.u.uDamage.value = ...)
    this.u = {
      uTime: { value: 0 },
      uExposure: { value: 1.12 },
      uVignette: { value: 0.32 },
      uGrain: { value: 0.022 },
      uDamage: { value: 0 },
      uDesat: { value: 0 },
      uFlash: { value: 0 },
      uAds: { value: 0 },
      uChroma: { value: 0.004 },
      uDirt: { value: 0 },
      uHeat: { value: 0 },
    };
    renderer.shadowMap.autoUpdate = false;
    if (lite) {
      this.viewPass = { enabled: false };
      return;
    }
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    // depth texture: the AO pass reads it instead of rendering the scene a second time
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples, depthTexture: new THREE.DepthTexture(size.x, size.y) });
    this.composer = new EffectComposer(renderer, rt);
    this.worldPass = new RenderPass(scene, camera);
    this.viewPass = new RenderPass(viewScene, viewCamera);
    this.viewPass.clear = false;
    this.viewPass.clearDepth = true;
    this.viewPass.enabled = false;
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.26, 0.55, 1.2);
    this.bloom.enabled = bloom;
    this.final = new ShaderPass(FinalShader);
    for (const k of Object.keys(this.u)) this.final.uniforms[k] = this.u[k];
    this.ao = null;
    if (ao > 0) {
      // contact occlusion: a wider, stronger pool under crates/cars and into wall corners
      this.ao = new AOPass(camera, size.x, size.y, aoScale, { radius: 1.0, distanceExponent: 1.5, thickness: 1.15, distanceFallOff: 1.0, scale: 1.5, samples: aoSamples, screenSpaceRadius: false }, { lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 4, radiusExponent: 1, rings: 2, samples: aoSamples });
      this.ao.blendIntensity = 1.0;
    }
    this.composer.addPass(this.worldPass);
    if (this.ao) this.composer.addPass(this.ao);
    this.composer.addPass(this.viewPass);
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.final);
  }

  setSize(w, h, pixelRatio) {
    if (this.lite) return;
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(w, h);
  }

  /** The sun never moves and the world is static: re-render the shadow map on request only. */
  requestShadow() {
    this.renderer.shadowMap.needsUpdate = true;
  }

  render(dt, time) {
    this.u.uTime.value = time;
    if (this.lite) {
      const r = this.renderer;
      r.setRenderTarget(null);
      r.autoClear = true;
      r.render(this.scene, this.camera);
      if (this.viewPass.enabled) {
        r.autoClear = false;
        r.clearDepth();
        r.render(this.viewScene, this.viewCamera);
        r.autoClear = true;
      }
      return;
    }
    this.composer.render(dt);
  }

  dispose() {
    if (this.lite) return;
    this.composer.dispose();
    this.bloom.dispose();
    if (this.ao) this.ao.dispose();
  }
}
