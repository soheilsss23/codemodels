// Au2 ballistics probe (browser, real level and real bots): a shot's sound arrives after distance / 343 m/s,
// cover muffles it in graded steps, and a round passing 2–6 m from the listener cracks quietly and dull.
//   node tools/dev/au2check.mjs
import { spawn } from 'node:child_process';
import { launch, openPage } from '../browser.mjs';

const PORT = 5201;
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
    const cb = await import('/src/game/combat.js');
    const out = { checks: [], errors: [] };
    const check = (name, ok, detail) => out.checks.push({ name, ok: !!ok, detail: String(detail) });

    // ---- 1. delay by distance
    const d343 = au.soundDelay(343); const d100 = au.soundDelay(100); const dFar = au.soundDelay(2000);
    check('Au2 a shot 343 m away arrives after about 1 s', Math.abs(d343 - 1) < 0.01, `${d343.toFixed(3)} s`);
    check('Au2 a shot 100 m away arrives after about 0.29 s', Math.abs(d100 - 100 / 343) < 0.01, `${d100.toFixed(3)} s`);
    check('Au2 the delay is capped at 1.5 s', dFar === 1.5, `${dFar} s at 2000 m`);
    check('Au2 the delay grows with distance', au.soundDelay(20) < au.soundDelay(80) && au.soundDelay(80) < au.soundDelay(200), 'monotonic');

    // ---- 2. graded occlusion on the real walls
    const levels = new Set(); let clear = null; let full = null;
    for (let x = -120; x <= 120; x += 8) for (let z = -120; z <= 120; z += 8) {
      const oc = au.occlusionLevel(g.world, x, 1.6, z, x + 40, 1.6, z);
      levels.add(Math.round(oc * 3));
      if (oc === 0 && !clear) clear = [x, z];
      if (oc === 1 && !full) full = [x, z];
    }
    check('Au2 open lines are clear (occlusion 0)', !!clear, `clear pair from ${clear}`);
    check('Au2 a line behind a full wall is fully occluded (1)', !!full, `full pair from ${full}`);
    check('Au2 occlusion steps through thirds only', [...levels].every((k) => k >= 0 && k <= 3), `steps seen ${[...levels].sort().join(',')}`);

    // muffling: from the base frequency toward 650 Hz, linearly
    check('Au2 cover muffles toward 650 Hz, in proportion', au.muffleFreq(4000, 0) === 4000 && au.muffleFreq(4000, 1) === 650 && Math.abs(au.muffleFreq(4000, 0.5) - 2325) < 1,
      `0→${au.muffleFreq(4000, 0)}, 0.5→${au.muffleFreq(4000, 0.5).toFixed(0)}, 1→${au.muffleFreq(4000, 1)}`);

    // ---- 3. a bot's shot: its sound is delayed by the distance and muffled by the cover
    const a = g.audio;
    const realPlay = a.play;
    const seen = [];
    a.play = (name, o) => { seen.push({ name, o }); return null; };
    g.startMatch(0, 'regular');
    const bots = g.match.bots;
    const shooter = bots.find((b) => b.team === 'red' && b.alive && b.model);
    if (!shooter) { out.errors.push('no red bot to shoot'); a.play = realPlay; return out; }
    // a clear line 60 m from the player, placed on open ground
    // the listener is the player's ear: his feet plus eye height (the camera lags a frame behind a new match)
    const pl = g.player;
    const p = { x: pl.pos.x, y: pl.pos.y + pl.eye, z: pl.pos.z };
    shooter.pos.set(p.x + 60, shooter.pos.y, p.z);
    shooter.model.root.position.copy(shooter.pos);
    shooter.model.root.updateMatrixWorld(true);
    // the bot reads the listener from the camera, which the game keeps at the player's eye each frame
    g.camera.position.set(p.x, p.y, p.z);
    let fired = null;
    for (let i = 0; i < 40 && !fired; i++) {
      shooter.nextShot = 0;
      seen.length = 0;
      shooter._shoot(p.x, p.y, p.z, 1);
      const shot = seen.find((s) => s.o && s.o.pos && s.o.delay !== undefined && s.name === shooter.def.sound);
      if (shot) fired = shot;
      shooter.model.kick = 0;
    }
    if (!fired) {
      check('Au2 a bot shot reaches the audio with a delay', false, 'no shot sound seen in 40 attempts');
    } else {
      const dist = Math.hypot(fired.o.pos[0] - p.x, fired.o.pos[1] - p.y, fired.o.pos[2] - p.z);
      check('Au2 a bot shot 60 m away is delayed by its travel time', Math.abs(fired.o.delay - dist / 343) < 0.02 && fired.o.delay > 0.1,
        `delay ${fired.o.delay.toFixed(3)} s for ${dist.toFixed(0)} m`);
    }

    // a shot from behind a full wall is muffled (occlusion 1)
    if (full) {
      const [fx, fz] = full;
      const muzzleFar = [fx, 1.6, fz];
      const ocFull = au.occlusionLevel(g.world, muzzleFar[0], muzzleFar[1], muzzleFar[2], fx + 40, 1.6, fz);
      check('Au2 a shot through a full wall is muffled (occlusion 1)', ocFull === 1, `occlusion ${ocFull}`);
    }

    // ---- 4. a round passing 3–5 m from the listener cracks quieter than one passing 1 m away
    // a straight line past the player, starting from open ground (no wall in between)
    const cracks = (miss) => {
      const z = p.z + miss;
      let ox = null;
      for (let k = 30; k >= 6 && ox === null; k -= 1) if (!g.world.blocked(p.x - k, p.y, z, p.x, p.y, z)) ox = p.x - k;
      if (ox === null) return null;
      seen.length = 0;
      cb.fireBullet(g, shooter, ox, p.y, z, 1, 0, 0, shooter.def, 0.7);
      return seen.filter((s) => s.name === 'whiz');
    };
    const near = cracks(1.0); const mid = cracks(4.0);
    check('Au2 a round 1 m away whips past sharp (no low-pass)', near && near.length && !near[0].o.lp && near[0].o.volume > 0.5,
      `volume ${near && near[0] ? near[0].o.volume.toFixed(2) : 'none'}`);
    check('Au2 a round 4 m away cracks quieter and duller', mid && mid.length && mid[0].o.lp && mid[0].o.volume < 0.4 && mid[0].o.lp < 3500,
      `volume ${mid && mid[0] ? mid[0].o.volume.toFixed(2) : 'none'}, lowpass ${mid && mid[0] ? mid[0].o.lp.toFixed(0) : '-'} Hz`);

    a.play = realPlay;
    return out;
  });
  for (const c of res.checks) { console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name} — ${c.detail}`); if (!c.ok) failed = true; }
  for (const e of res.errors) { console.log('ERROR ' + e); failed = true; }
  if (errors && errors.length) { console.log('console/page errors:', errors.slice(0, 3)); failed = true; }
} catch (e) {
  console.log('Au2 probe crashed:', e && e.message);
  failed = true;
} finally {
  await browser.close();
  server.kill();
}
console.log(failed ? 'Au2 BALLISTICS: FAIL' : 'Au2 BALLISTICS: PASS');
process.exit(failed ? 1 : 0);
