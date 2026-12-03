// DUSTLINE entry point: boots the renderer, bakes every procedural asset, builds the level and
// runs the main loop. `?test=1` skips menus and the animation loop (driven by tools/shot.mjs);
// `?test=1&auto=1` also starts a match right away.
import * as THREE from 'three';
import { buildTextures, setAnisotropy } from './engine/textures.js';
import { createMaterials } from './engine/materials.js';
import { buildLevel } from './world/level.js';
import { createSky } from './engine/sky.js';
import { PostFX } from './engine/postfx.js';
import { Game } from './game/game.js';
import { loadSettings } from './ui/menu.js';
import { QUALITY } from './config.js';

const params = new URLSearchParams(location.search);
const TEST = params.has('test');
const canvas = document.getElementById('game');
const ui = document.getElementById('ui');
const settings = loadSettings();
if (params.get('quality')) settings.quality = params.get('quality');
const q = QUALITY[settings.quality] || QUALITY.high;

const boot = document.createElement('div');
boot.id = 'menu';
boot.className = 'on';
boot.innerHTML = '<div class="screen on"><div class="brand"><h1>DUSTLINE</h1><p>generating the world…</p></div><div class="loadbar"><i id="loadfill"></i></div><small id="loadlabel">starting</small></div>';
ui.appendChild(boot);
const fill = boot.querySelector('#loadfill');
const label = boot.querySelector('#loadlabel');
const nextFrame = () => new Promise((r) => setTimeout(r, 0));

const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.NoToneMapping;
setAnisotropy(Math.min(8, renderer.capabilities.getMaxAnisotropy()));
const pixelRatio = () => {
  const dpr = window.devicePixelRatio || 1;
  return settings.quality === 'low' ? 0.75 * Math.min(dpr, 1) : Math.min(dpr, settings.quality === 'high' ? 1.5 : 1);
};
renderer.setPixelRatio(pixelRatio());
renderer.setSize(innerWidth, innerHeight, false);

const t0 = performance.now();
const tex = await buildTextures(async (name, p) => {
  fill.style.width = Math.round(p * 62) + '%';
  label.textContent = 'baking texture: ' + name;
  await nextFrame();
}, q.tex);
const t1 = performance.now();
const mats = createMaterials(tex);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(settings.fov, innerWidth / innerHeight, 0.08, 600);
const viewScene = new THREE.Scene();
const viewCamera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.01, 10);
label.textContent = 'building the district';
await nextFrame();
const sky = createSky(renderer, scene, q.shadow);
const level = buildLevel(scene, mats);
const t2 = performance.now();
const fx = new PostFX(renderer, scene, camera, viewScene, viewCamera, { samples: q.samples, bloom: q.bloom });
fill.style.width = '100%';

const game = new Game({ renderer, tex, mats, scene, camera, sky, level, fx, viewScene, viewCamera, settings, qualityChanged: () => {
  game.rebuildFx();
  resize();
} });

function resize() {
  const w = innerWidth;
  const h = innerHeight;
  const pr = pixelRatio();
  renderer.setPixelRatio(pr);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  viewCamera.aspect = w / h;
  viewCamera.updateProjectionMatrix();
  game.fx.setSize(w, h, pr);
}
addEventListener('resize', resize);

let tris = 0;
scene.traverse((o) => {
  if (o.isMesh) tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
});
const stats = `textures ${(t1 - t0) | 0} ms · level ${(t2 - t1) | 0} ms · ${tris | 0} triangles · ${level.world.boxes.length} colliders · three.js r${THREE.REVISION} / WebGL2 · no art or audio files`;
console.log(stats);
boot.remove();

  window.__dbg = {
    game, level, scene, sky, renderer, camera,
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
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    game.update(dt);
    game.render(dt);
  });
}
window.__ready = true;
