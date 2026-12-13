// Dev tool: render the soldier through the turn-on-the-spot segments and save frames.
//   node tools/dev/turn_frame.mjs [outDir]
// Writes <outDir>/turn_<t>.png for each sample time (default outDir: shots/turn).
// Uses the same timing as tools/dev/transitions.mjs, so a frame can be compared with its numbers.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from './../browser.mjs';

const ROOT = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
const OUT = process.argv[2] || 'shots/turn';
const TIMES = [0.5, 0.75, 1.0, 1.25, 1.5, 2.8];
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };

// a tiny static server for the repo root, so the harness page can import src/ and vendor/
const server = http.createServer((req, res) => {
  let p;
  try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400).end(); return; }
  const file = path.join(ROOT, p);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404).end(); return; }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

fs.mkdirSync(OUT, { recursive: true });
const browser = await launch({ width: 960, height: 720 });
let code = 0;
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  await page.goto(`http://127.0.0.1:${port}/tools/dev/turn_frame.html`, { waitUntil: 'load' });
  await page.waitForFunction('window.__ready === true', { timeout: 240000 });
  for (const t of TIMES) {
    const r = await page.evaluate((t) => window.__turn.run(t), t);
    const name = `turn_${t.toFixed(2)}.png`;
    await page.screenshot({ path: path.join(OUT, name) });
    console.log(`t ${r.t.toFixed(2)} s · body yaw ${r.yaw.toFixed(3)} rad -> ${path.join(OUT, name)}`);
  }
  if (errors.length) { console.log('ERRORS:', errors.join(' | ')); code = 1; }
} catch (e) {
  console.error('FAILED:', e.message);
  code = 1;
} finally {
  await browser.close();
  server.close();
}
process.exit(code);
