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
  for (const s of shots) {
    if (s.eval) { const r = await page.evaluate(s.eval); if (r !== undefined) console.log('eval:', JSON.stringify(r)); }
    // view + render + readback in ONE synchronous task: page.screenshot races the WebGL
    // present and can return the previous frame (off-by-one / stale menu frame).
    const r = await page.evaluate((s) => {
      if (s.x !== undefined) window.__dbg.view(s.x, s.y, s.z, s.yaw || 0, s.pitch || 0, s.fov || 0);
      const t = performance.now();
      window.__dbg.render(s.frames || 2);
      const ms = performance.now() - t;
      return { ms, png: document.getElementById('game').toDataURL('image/png') };
    }, s);
    fs.writeFileSync(`shots/${s.name}.png`, Buffer.from(r.png.split(',')[1], 'base64'));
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
