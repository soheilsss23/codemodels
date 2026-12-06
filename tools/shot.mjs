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
    if (s.x !== undefined) await page.evaluate((s) => window.__dbg.view(s.x, s.y, s.z, s.yaw || 0, s.pitch || 0), s);
    const ms = await page.evaluate((n) => { const t = performance.now(); window.__dbg.render(n); return performance.now() - t; }, s.frames || 2);
    // wait for the WebGL frame to actually reach the compositor — otherwise the screenshot
    // captures the previously presented frame (split-evaluate runs made this reliably wrong)
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await page.screenshot({ path: `shots/${s.name}.png` });
    console.log(`shot ${s.name}: ${ms.toFixed(0)}ms for ${s.frames || 2} frames`);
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
