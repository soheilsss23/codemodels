// Dev tool: render the Saltline reference viewmodel in the firing pose and save a screenshot for comparison.
//   node tools/dev/ref_fire_shot.mjs /path/to/index.html out.png
import { createServer } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { launch } from '../browser.mjs';

const [, , htmlPath, outPng] = process.argv;
const dir = path.dirname(path.resolve(htmlPath));
const PORT = 5301;
const server = createServer((req, res) => {
  const f = path.join(dir, req.url.split('?')[0] === '/' ? path.basename(htmlPath) : req.url.split('?')[0]);
  fs.readFile(f, (e, d) => { if (e) { res.writeHead(404); res.end(); } else { res.writeHead(200, { 'content-type': 'text/html' }); res.end(d); } });
}).listen(PORT);
const browser = await launch();
let code = 0;
try {
  const page = await browser.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(`http://localhost:${PORT}/?wpose=fire`, { waitUntil: 'load', timeout: 240000 });
  await page.waitForFunction('window.__ready === true', { timeout: 600000 }).catch(() => {});
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await new Promise((r) => setTimeout(r, 2000));
  const btns = await page.$$('button, [role=button], div');
  for (const b of btns) { const t = (await b.evaluate((el) => el.textContent || '')).trim(); if (t === 'DEPLOY') { await b.click(); break; } }
  await page.mouse.click(163, 511);
  await new Promise((r) => setTimeout(r, 15000));
  const hasSet = await page.evaluate(() => typeof window.__setShot);
  console.log('__setShot', hasSet);
  await page.evaluate(() => { window.__setShot && window.__setShot({ wpose: 'fire' }); });
  await new Promise((r) => setTimeout(r, 4000));
  await page.screenshot({ path: outPng });
  console.log('saved', outPng, 'errors', errs.length, errs.slice(0, 3).join(' | '));
} catch (e) { console.error('FAILED', e.message); code = 1; } finally { await browser.close(); server.close(); }
process.exit(code);
