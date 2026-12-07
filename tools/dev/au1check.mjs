// Au1 ambience probe (browser, real level): reverb zones from the walls around the listener, wind that
// drifts, and a distant battle bed during a match that is muffled indoors.
//   node tools/dev/au1check.mjs
import { spawn } from 'node:child_process';
import { launch, openPage } from '../browser.mjs';

const PORT = 5200;
const server = spawn('node', ['server.js'], { cwd: process.cwd(), env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 500));
const browser = await launch({ width: 640, height: 360 });
let failed = false;
try {
  const { page, errors } = await openPage(browser, `http://localhost:${PORT}/?test=1`, { log: false });
  await page.waitForFunction('window.__ready === true', { timeout: 240000 });
  const res = await page.evaluate(async () => {
    const g = window.__dbg.game;
    const au = await import('/src/engine/audio.js');
    const out = { checks: [], errors: [] };
    const check = (name, ok, detail) => out.checks.push({ name, ok: !!ok, detail: String(detail) });
    const cam = g.camera;
    const DT = 1 / 60;

    // ---- 1. enclosure: open ground and walled-in spots exist on the real level
    let open = null; let closed = null; let openMax = 0; let closedMax = 0;
    for (let x = -120; x <= 120; x += 6) for (let z = -120; z <= 120; z += 6) {
      const e = au.enclosure(g.world, x, 1.6, z);
      if (e <= 0.02 && !open) open = [x, z];
      if (e >= 0.75 && !closed) closed = [x, z];
      openMax = Math.max(openMax, e);
      closedMax = Math.max(closedMax, e);
    }
    check('Au1 open ground reads as open (enclosure 0)', !!open, `open spot ${open}`);
    check('Au1 walled-in spots read as enclosed (enclosure ≥ 0.75)', !!closed, `enclosed spot ${closed}, max ${closedMax.toFixed(2)}`);
    // the walled-in spot must have real walls at a distance, not a collider the listener is standing in
    const wallT = [];
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2; const hit = {};
      if (g.world.raycast(closed[0], 1.6, closed[1], Math.cos(a), 0, Math.sin(a), 6, hit)) wallT.push(hit.t);
    }
    check('Au1 walled-in spot has walls at a distance (not inside a solid)', wallT.length >= 4 && Math.min(...wallT) > 0.5,
      `${wallT.length}/8 rays hit, nearest ${wallT.length ? Math.min(...wallT).toFixed(2) : '-'} m`);
    check('Au1 enclosure stays within 0..1', openMax <= 1 && closedMax <= 1, `max ${closedMax.toFixed(2)}`);

    // ---- 2. wind shifts: the gust level and the pan drift over time, within range
    let gMin = 9; let gMax = -9; let pMin = 9; let pMax = -9; let pOk = true;
    for (let t = 0; t < 300; t += 0.5) {
      const w = au.windShape(t);
      gMin = Math.min(gMin, w.gain); gMax = Math.max(gMax, w.gain);
      pMin = Math.min(pMin, w.pan); pMax = Math.max(pMax, w.pan);
      if (w.pan < -1 || w.pan > 1) pOk = false;
    }
    check('Au1 wind gusts vary (gain span ≥ 0.3)', gMax - gMin >= 0.3, `gain ${gMin.toFixed(2)}..${gMax.toFixed(2)}`);
    check('Au1 wind drifts left and right (pan crosses 0, within ±1)', pMin < -0.25 && pMax > 0.25 && pOk, `pan ${pMin.toFixed(2)}..${pMax.toFixed(2)}`);

    // ---- 3. the enclosure follows the listener and is smoothed
    const a = g.audio;
    const settle = (x, z, secs, bed) => {
      cam.position.set(x, 1.6, z);
      cam.updateMatrixWorld(true);
      a.setListener(cam);
      for (let i = 0; i < secs / DT; i++) a.update(DT, cam, g.world, bed);
      return a.enc;
    };
    const eOpen = settle(open[0], open[1], 3, false);
    const eClosed = settle(closed[0], closed[1], 3, false);
    check('Au1 the listener in the open reads low', eOpen < 0.15, `open enc ${eOpen.toFixed(2)}`);
    check('Au1 walking into a walled-in spot raises it', eClosed > 0.6, `closed enc ${eClosed.toFixed(2)}`);

    // ---- 4. the battle bed: only during a match, 70..140 m out, muffled indoors
    const calls = [];
    const realPlay = a.play;
    a.play = (name, o) => { if (o && o.pos && o.lp) calls.push({ name, o, t: 0 }); return null; };
    settle(open[0], open[1], 0.5, false);
    for (let i = 0; i < 10 / DT; i++) a.update(DT, cam, g.world, false);
    const offCount = calls.length;
    calls.length = 0;
    settle(open[0], open[1], 0.5, true);
    for (let i = 0; i < 30 / DT; i++) a.update(DT, cam, g.world, true);
    const onCount = calls.length;
    check('Au1 no battle bed outside a match', offCount === 0, `${offCount} shots in 10 s with the match off`);
    check('Au1 the battle bed plays during a match at a steady rate', onCount >= 8 && onCount <= 28, `${onCount} shots in 30 s`);
    const dists = calls.map((c) => Math.hypot(c.o.pos[0] - a.lx, c.o.pos[2] - a.lz));
    check('Au1 battle shots land 70..140 m away', dists.every((d) => d >= 69 && d <= 141), `min ${Math.min(...dists).toFixed(0)} m, max ${Math.max(...dists).toFixed(0)} m`);
    const meanVol = (arr) => arr.reduce((s, c) => s + c.o.volume, 0) / (arr.length || 1);
    // muffled indoors: the same bed at a walled-in spot is quieter
    calls.length = 0;
    settle(closed[0], closed[1], 3, true);
    for (let i = 0; i < 30 / DT; i++) a.update(DT, cam, g.world, true);
    const vIn = meanVol(calls);
    calls.length = 0;
    settle(open[0], open[1], 3, true);
    for (let i = 0; i < 30 / DT; i++) a.update(DT, cam, g.world, true);
    const vOut = meanVol(calls);
    check('Au1 the walled-in spot muffles the outside fight', vIn > 0 && vIn < vOut * 0.7, `indoors ${vIn.toFixed(3)} vs open ${vOut.toFixed(3)}`);

    a.play = realPlay;
    return out;
  });
  for (const c of res.checks) { console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name} — ${c.detail}`); if (!c.ok) failed = true; }
  for (const e of res.errors) { console.log('ERROR ' + e); failed = true; }
  if (errors && errors.length) { console.log('console/page errors:', errors.slice(0, 3)); failed = true; }
} catch (e) {
  console.log('Au1 probe crashed:', e && e.message);
  failed = true;
} finally {
  await browser.close();
  server.kill();
}
console.log(failed ? 'Au1 AMBIENCE: FAIL' : 'Au1 AMBIENCE: PASS');
process.exit(failed ? 1 : 0);
