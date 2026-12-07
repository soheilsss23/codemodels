// U1 feedback probe (browser, live HUD): damage arcs scale with the hit, a centred banner marks each killstreak
// milestone for the player only, and the low-ammo readout pulses.
//   node tools/dev/u1check.mjs
import { spawn } from 'node:child_process';
import { launch, openPage } from '../browser.mjs';

const PORT = 5203;
const server = spawn('node', ['server.js'], { cwd: process.cwd(), env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 500));
const browser = await launch({ width: 640, height: 360 });
let failed = false;
try {
  const { page, errors } = await openPage(browser, `http://localhost:${PORT}/?test=1`, { log: false });
  await page.waitForFunction('window.__ready === true', { timeout: 240000 });
  const res = await page.evaluate(async () => {
    const g = window.__dbg.game;
    const out = { checks: [], errors: [] };
    const check = (name, ok, detail) => out.checks.push({ name, ok: !!ok, detail: String(detail) });
    const hudMod = await import('/src/ui/hud.js');
    const matchMod = await import('/src/game/match.js');
    const cfg = await import('/src/config.js');

    // ---- 1. banner titles at the milestones
    const bt = [2, 3, 4, 5, 6, 7, 8, 10].map((n) => matchMod.streakBanner(n));
    check('U1 banners at streaks 3, 5, 7, 10 only', bt[1] === 'ON A ROLL' && bt[3] === 'KILLING SPREE' && bt[5] === 'RAMPAGE' && bt[7] === 'UNSTOPPABLE' && bt[0] === null && bt[2] === null && bt[4] === null,
      bt.map((t) => t || '-').join(' | '));

    // ---- 2. damage arc strength: a graze is faint, a big hit full strength, monotonic
    const s5 = hudMod.arcStrength(5); const s20 = hudMod.arcStrength(20); const s40 = hudMod.arcStrength(40); const s90 = hudMod.arcStrength(90);
    check('U1 a 5-point graze is faint (≈0.45)', Math.abs(s5 - 0.45) < 0.01, `${s5.toFixed(2)}`);
    check('U1 a big hit lights the arc fully (≤1, rising with damage)', s40 > s20 && s20 > s5 && s90 === 1, `5:${s5.toFixed(2)} 20:${s20.toFixed(2)} 40:${s40.toFixed(2)} 90:${s90}`);

    // live HUD: the arc's opacity follows its strength once it starts to fade
    const hud = g.hud;
    hud.hurt(0.3, 5);
    const graze = hud.dmgArcs.find((a) => a.amt === 5);
    hud.hurt(1.1, 40);
    const big = hud.dmgArcs.find((a) => a.amt === 40);
    check('U1 each arc stores its hit strength', graze && big && Math.abs(graze.str - s5) < 1e-6 && Math.abs(big.str - s40) < 1e-6,
      `graze ${graze && graze.str.toFixed(2)}, big ${big && big.str.toFixed(2)}`);
    graze.t = 0.25; big.t = 0.25;
    hud.update(0.001, g);
    const op = (a) => parseFloat(a.el.style.opacity);
    check('U1 a big hit fades in full strength; a graze stays faint (ratio ≈ 2.1)', op(big) > op(graze) * 1.8 && op(graze) < 0.55,
      `big ${op(big).toFixed(2)}, graze ${op(graze).toFixed(2)}`);

    // ---- 3. killstreak banner: the player gets it, bots do not
    g.startMatch(0, 'regular');
    const pl = g.player;
    const red = g.match.bots.find((b) => b.team === 'red' && b.alive);
    const shown = [];
    const realAnn = g.hud.announce.bind(g.hud);
    g.hud.announce = (t, s) => { shown.push([t, s]); };
    pl.streak = 2;
    g.match.onKill(pl, red, false, cfg.WEAPONS.ar);
    const afterPlayer = shown.slice();
    check('U1 the player gets a banner at streak 3', afterPlayer.length === 1 && afterPlayer[0][0] === 'ON A ROLL', `shown ${JSON.stringify(afterPlayer)}`);
    shown.length = 0;
    const bot = g.match.bots.find((b) => b.team === 'blue' && b !== pl && b.alive) || g.match.bots.find((b) => b.team === 'blue' && b.alive);
    if (bot && red) {
      bot.streak = 2;
      g.match.onKill(bot, red, false, cfg.WEAPONS.ar);
      check('U1 bots get no banner', shown.length === 0, `${shown.length} banners from a bot kill`);
    } else out.errors.push('no bot pair for the bot-kill check');
    shown.length = 0;
    pl.streak = 4;
    g.match.onKill(pl, red, false, cfg.WEAPONS.ar);
    check('U1 streak 5 announces KILLING SPREE', shown.length === 1 && shown[0][0] === 'KILLING SPREE', `shown ${JSON.stringify(shown)}`);
    g.hud.announce = realAnn;

    // ---- 4. low-ammo readout pulses while the magazine is low, and stops when it is not
    const el = hud.ammo;
    el.classList.add('low');
    const anim = getComputedStyle(el).animationName;
    el.classList.remove('low');
    const animOff = getComputedStyle(el).animationName;
    check('U1 the low-ammo readout pulses', anim === 'lowAmmo' && animOff === 'none', `low: ${anim}, normal: ${animOff}`);

    return out;
  });
  for (const c of res.checks) { console.log(`${c.ok ? 'PASS' : 'FAIL'}  ${c.name} — ${c.detail}`); if (!c.ok) failed = true; }
  for (const e of res.errors) { console.log('ERROR ' + e); failed = true; }
  if (errors && errors.length) { console.log('console/page errors:', errors.slice(0, 3)); failed = true; }
} catch (e) {
  console.log('U1 probe crashed:', e && e.message);
  failed = true;
} finally {
  await browser.close();
  server.kill();
}
console.log(failed ? 'U1 FEEDBACK: FAIL' : 'U1 FEEDBACK: PASS');
process.exit(failed ? 1 : 0);
