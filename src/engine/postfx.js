// Post-processing: HDR scene -> ground-truth ambient occlusion -> viewmodel layer -> bloom -> filmic grade
// (ACES, vignette, grain, damage). AO and bloom are optional (quality levels).
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';

/** GTAO that ignores everything which has no solid depth: sky, sprites, particles, decals, cut-outs. */
class AOPass extends GTAOPass {
  constructor(scene, camera, w, h, scale, aoParameters, pdParameters) {
    super(scene, camera, Math.max(2, Math.round(w * scale)), Math.max(2, Math.round(h * scale)), undefined, aoParameters, pdParameters);
    this.scale = scale;
  }

  setSize(w, h) {
    super.setSize(Math.max(2, Math.round(w * this.scale)), Math.max(2, Math.round(h * this.scale)));
  }

  _overrideVisibility() {
    const cache = this._visibilityCache;
    this.scene.traverse((o) => {
      if (!o.visible || !(o.isMesh || o.isPoints || o.isLine || o.isSprite)) return;
      const m = o.material;
      const skip = o.isPoints || o.isLine || o.isSprite || !m || m.transparent || m.alphaTest > 0 || m.isShaderMaterial || m.depthWrite === false || m.side === THREE.DoubleSide;
      if (skip) {
        o.visible = false;
        cache.push(o);
      }
    });
  }
}

const FinalShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uExposure: { value: 1.0 },
    uVignette: { value: 0.32 },
    uGrain: { value: 0.022 },
    uDamage: { value: 0 },
    uDesat: { value: 0 },
    uFlash: { value: 0 },
    uAds: { value: 0 },
    uChroma: { value: 0.004 },
  },
  vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime, uExposure, uVignette, uGrain, uDamage, uDesat, uFlash, uAds, uChroma;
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
      vec3 col = vec3(texture2D(tDiffuse, vUv + off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - off).b);
      col *= uExposure;
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(col, col * vec3(1.05, 1.0, 0.94), smoothstep(0.2, 1.2, l));
      col = mix(col, col * vec3(0.94, 1.0, 1.08), 1.0 - smoothstep(0.0, 0.35, l));
      col = mix(vec3(l), col, 1.06 - uDesat);
      col = aces(col);
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.22);
      float vig = smoothstep(0.22, 0.95, length(c) * 1.25);
      col *= 1.0 - vig * (uVignette + uAds * 0.3);
      col = mix(col, vec3(0.5, 0.02, 0.0) * (0.6 + 0.4 * col), clamp(vig * uDamage * 1.5 + uDamage * 0.12, 0.0, 0.85));
      col += (hash(vUv * vec2(1731.0, 977.0) + fract(uTime) * 61.0) - 0.5) * uGrain;
      col = mix(col, vec3(1.0), uFlash);
      gl_FragColor = vec4(max(col, 0.0), 1.0);
      #include <colorspace_fragment>
    }`,
};

export class PostFX {
  constructor(renderer, scene, camera, viewScene, viewCamera, { samples = 4, bloom = true, ao = 0, aoScale = 1, aoSamples = 16 } = {}) {
    this.renderer = renderer;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples });
    this.composer = new EffectComposer(renderer, rt);
    this.worldPass = new RenderPass(scene, camera);
    this.viewPass = new RenderPass(viewScene, viewCamera);
    this.viewPass.clear = false;
    this.viewPass.clearDepth = true;
    this.viewPass.enabled = false;
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.26, 0.55, 1.2);
    this.bloom.enabled = bloom;
    this.final = new ShaderPass(FinalShader);
    this.ao = null;
    if (ao > 0) {
      this.ao = new AOPass(scene, camera, size.x, size.y, aoScale, { radius: 0.75, distanceExponent: 1.6, thickness: 1.0, distanceFallOff: 1.0, scale: 1.25, samples: aoSamples, screenSpaceRadius: false }, { lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, radiusExponent: 1, rings: 2, samples: aoSamples });
      this.ao.blendIntensity = 0.85;
    }
    this.composer.addPass(this.worldPass);
    if (this.ao) this.composer.addPass(this.ao);
    this.composer.addPass(this.viewPass);
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.final);
    this.u = this.final.uniforms;
  }

  setSize(w, h, pixelRatio) {
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(w, h);
  }

  render(dt, time) {
    this.u.uTime.value = time;
    // one shadow-map update per frame, not one per scene render (the AO pass renders the scene again)
    const sm = this.renderer.shadowMap;
    sm.autoUpdate = false;
    sm.needsUpdate = true;
    this.composer.render(dt);
  }

  dispose() {
    this.composer.dispose();
    this.bloom.dispose();
    if (this.ao) this.ao.dispose();
  }
}
