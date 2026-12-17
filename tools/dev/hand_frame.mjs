// Dev tool: render the current DUSTLINE glove and the ported Saltline glove side by side.
//   node tools/dev/hand_frame.mjs [outFile]   (HAND_ZOOM=0.7 moves the camera closer)
// Default output: shots/hand/hand_compare.png
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from '../browser.mjs';

const ROOT = path.dirname(path.dirname(path.dirname(fileURLToPath(import.meta.url))));
const OUT = process.argv[2] || 'shots/hand/hand_compare.png';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };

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

fs.mkdirSync(path.dirname(OUT), { recursive: true });
const browser = await launch({ width: 1280, height: 720 });
let code = 0;
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
  const zoom = process.env.HAND_ZOOM || '';
  await page.goto(`http://127.0.0.1:${port}/tools/dev/hand_frame.html${zoom ? '?zoom=' + zoom : ''}`, { waitUntil: 'load' });
  await page.waitForFunction('window.__hand && window.__hand.ready === true', { timeout: 240000 });
  await page.screenshot({ path: OUT });
  console.log('wrote', OUT);
  if (errors.length) { console.log('ERRORS:', errors.join(' | ')); code = 1; }
} catch (e) {
  console.error('FAILED:', e.message);
  code = 1;
} finally {
  await browser.close();
  server.close();
}
process.exit(code);
