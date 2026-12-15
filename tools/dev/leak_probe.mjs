// Dev probe: GPU geometry count across match cycles (same measure as the smoke robustness test).
//   node tools/dev/leak_probe.mjs
import { spawn } from 'node:child_process';
import { launch, openPage } from '../browser.mjs';

const PORT = 5197;
const server = spawn('node', ['server.js'], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 500));
const browser = await launch();
let code = 0;
try {
  const { page } = await openPage(browser, `http://localhost:${PORT}/?test=1`);
  await page.waitForFunction('window.__ready === true', { timeout: 240000 });
  const res = await page.evaluate(() => {
    const g = window.__dbg.game;
    const D = window.__dbg;
    const cycle = () => {
      g.startMatch(0, 'regular');
      for (let i = 0; i < 400; i++) g.update(1 / 60);
      g.render(1 / 60);
      g.quit();
      g.render(1 / 60);
    };
    cycle();
    const m = [D.renderer.info.memory.geometries];
    for (let k = 0; k < 3; k++) { cycle(); m.push(D.renderer.info.memory.geometries); }
    return m;
  });
  console.log('geometries per cycle:', JSON.stringify(res));
} catch (e) {
  console.error('FAILED', e.message);
  code = 1;
} finally {
  await browser.close();
  server.kill();
}
process.exit(code);
