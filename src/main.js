// DUSTLINE entry point: boots the renderer, bakes every procedural asset, builds the level and
// runs the main loop. `?test=1` skips menus and the animation loop (driven by tools/shot.mjs);
// `?test=1&auto=1` also starts a match right away.
import * as THREE from 'three';
import { buildTextures, setAnisotropy } from './engine/textures.js';
import { createMaterials } from './engine/materials.js';
import { buildLevel, BOUNDS } from './world/level.js';
import { createSky } from './engine/sky.js';
import { Game } from './game/game.js';
import { loadSettings } from './ui/menu.js';
import { QUALITY, LADDER } from './config.js';
import { installFog } from './engine/atmosphere.js';
import { buildSkyVis } from './engine/skyvis.js';
import { GeoDetail } from './engine/geo.js';

const params = new URLSearchParams(location.search);
const TEST = params.has('test');
const canvas = document.getElementById('game');
const ui = document.getElementById('ui');
const settings = loadSettings();
if (params.get('quality')) settings.quality = params.get('quality');

const boot = document.createElement('div');
boot.id = 'menu';
boot.className = 'on';
boot.innerHTML = '<div class="screen on"><div class="brand"><h1>DUSTLINE</h1><p>generating the world…</p></div><div class="loadbar"><i id="loadfill"></i></div><small id="loadlabel">starting</small></div>';
ui.appendChild(boot);
const fill = boot.querySelector('#loadfill');
const label = boot.querySelector('#loadlabel');
const nextFrame = () => new Promise((r) => setTimeout(r, 0));

// preserveDrawingBuffer: screenshot tools read the canvas with toDataURL right after a draw;
// without it Chrome can hand back the previously presented frame instead of the current one.
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: true });
// software rasterisers (no GPU): start at the bottom of the quality ladder with cheap geometry and
// the lite material set; the governor can still climb if the frame rate allows
const glInfo = (() => {
  const gl = renderer.getContext();
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  return ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
})();
const SOFTWARE_GL = /swiftshader|llvmpipe|software|basic render/i.test(glInfo);
const fixed = QUALITY[settings.quality] ? settings.quality : null;
const bootQ = QUALITY[fixed || (SOFTWARE_GL ? 'minimal' : 'medium')];
GeoDetail.level = SOFTWARE_GL ? 0 : 2;
renderer.shadowMap.enabled = true;
// filtered shadows on real GPUs; ?pcf=1 forces them on for software GL so screenshots match
renderer.shadowMap.type = SOFTWARE_GL && params.get('pcf') !== '1' ? THREE.BasicShadowMap : THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;
renderer.toneMapping = THREE.NoToneMapping;
setAnisotropy(SOFTWARE_GL ? 1 : Math.min(8, renderer.capabilities.getMaxAnisotropy()));
renderer.setPixelRatio(1);
renderer.setSize(innerWidth, innerHeight, false);

const t0 = performance.now();
const tex = await buildTextures(async (name, p) => {
  fill.style.width = Math.round(p * 62) + '%';
  label.textContent = 'baking texture: ' + name;
  await nextFrame();
}, bootQ.tex);
const t1 = performance.now();
const mats = createMaterials(tex, renderer);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(settings.fov, innerWidth / innerHeight, 0.08, 600);
const viewScene = new THREE.Scene();
const viewCamera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.01, 10);
label.textContent = 'building the district';
await nextFrame();
const sky = createSky(renderer, scene, bootQ.shadow);
installFog(sky.sunDir, { density: 0.012 }); // DUSTLINE realism 6: distant haze (was 0.0034)
const level = buildLevel(scene, mats.full);
const t2 = performance.now();
const skyVis = buildSkyVis(level.world, BOUNDS, 1);
const t3 = performance.now();
fill.style.width = '100%';

const aoForce = params.get('ao') === null ? null : params.get('ao') === '1' ? 2 : 0;
const game = new Game({ renderer, tex, mats, scene, camera, sky, skyVis, level, viewScene, viewCamera, settings, aoForce });
game.startQuality(SOFTWARE_GL ? LADDER.length - 1 : 2);
if (params.has('level')) {
  // debugging: pin a rung of the quality ladder
  const i = Math.max(0, Math.min(LADDER.length - 1, +params.get('level') || 0));
  game.governor.enabled = false;
  game.applyLevel(LADDER[i][0], LADDER[i][1]);
}
addEventListener('resize', () => game.resize());

let tris = 0;
scene.traverse((o) => {
  if (o.isMesh) tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
});
const stats = `textures ${(t1 - t0) | 0} ms · level ${(t2 - t1) | 0} ms · sky visibility ${(t3 - t2) | 0} ms · ${tris | 0} triangles · ${level.world.boxes.length} colliders · three.js r${THREE.REVISION} / WebGL2 · no art or audio files`;
console.log(`${stats} · ${glInfo || 'unknown GPU'}`);
boot.remove();

window.__dbg = {
  game,
  level,
  scene,
  sky,
  skyVis,
  renderer,
  camera,
  view(x, y, z, yaw = 0, pitch = 0, fov = 0) {
    game.freeCam = { x, y, z, yaw, pitch, fov };
  },
  play(x, y, z, yaw = 0, pitch = 0) {
    game.freeCam = null;
    const p = game.player;
    p.pos.set(x, y, z);
    p.vel.set(0, 0, 0);
    p.yaw = yaw;
    p.pitch = pitch;
  },
  render(n = 1, dt = 1 / 60) {
    for (let i = 0; i < n; i++) game.update(dt);
    game.render(dt);
  },
};
if (params.has('auto')) game.startMatch(+(params.get('loadout') || 0), params.get('diff') || 'regular');
else game.menu.main(stats);
if (!TEST) {
  let last = performance.now();
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const real = (now - last) / 1000;
    last = now;
    game.frameDt = real;
    game.governor.frame(real);
    const dt = Math.min(0.05, real);
    game.update(dt);
    game.render(dt);
  });
}
window.__ready = true;
