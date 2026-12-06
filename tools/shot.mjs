// Dev tool: render the game in headless Chromium and save screenshots.
// usage: node tools/shot.mjs '<json array of {name,x,y,z,yaw,pitch}>' [query]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { launch, openPage } from './browser.mjs';

const shots = JSON.parse(process.argv[2] || '[{"name":"default","x":0,"y":1.7,"z":30,"yaw":0,"pitch":0}]');
const query = process.argv[3] || 'test=1';
const PORT = 5199;
fs.mkdirSync('shots', { recursive: true });
const server = spawn('node', ['server.js'], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 500));
const browser = await launch();
let code = 0;
try {
  const { page, errors } = await openPage(browser, `http://localhost:${PORT}/?${query}`);
  await page.waitForFunction('window.__ready === true', { timeout: 240000 });
  // warm-up: the first render after load can leave the spawn frame in the buffer
  await page.evaluate(() => window.__dbg.render(2));
  for (const s of shots) {
    if (s.eval) { const r = await page.evaluate(s.eval); if (r !== undefined) console.log('eval:', JSON.stringify(r)); }
    // view first (own task — proven pattern), then render; capture with page.screenshot:
    // it composites pending GL draws, while toDataURL can lag a committed frame behind.
    if (s.x !== undefined) await page.evaluate((s) => window.__dbg.view(s.x, s.y, s.z, s.yaw || 0, s.pitch || 0, s.fov || 0), s);
    const r = await page.evaluate((s) => {
      const t = performance.now();
      window.__dbg.render(s.frames || 2);
      const ms = performance.now() - t;
      const cam = window.__dbg.camera;
      return { ms, cam: [cam.position.x, cam.position.y, cam.position.z, +cam.rotation.y.toFixed(3)] };
    }, s);
    console.log('  cam', JSON.stringify(r.cam));
    // stamp the camera onto the image itself so every shot is self-verifying
    await page.evaluate((txt) => {
      let d = document.getElementById('__shotcam');
      if (!d) {
        d = document.createElement('div');
        d.id = '__shotcam';
        d.style.cssText = 'position:fixed;left:8px;bottom:64px;z-index:99;background:rgba(0,0,0,.75);color:#7f7;font:15px monospace;padding:3px 6px;';
        document.body.appendChild(d);
      }
      d.textContent = 'cam ' + txt;
    }, JSON.stringify(r.cam));
    await page.screenshot({ path: `shots/${s.name}.png` });
    console.log(`shot ${s.name}: ${r.ms.toFixed(0)}ms for ${s.frames || 2} frames`);
  }
  if (errors.length) { console.log('ERRORS:', errors.length); code = 1; }
} catch (e) {
  console.error('FAILED:', e.message);
  code = 1;
} finally {
  await browser.close();
  server.kill();
}
process.exit(code);
