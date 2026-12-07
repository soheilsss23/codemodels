// Headless smoke test: boots the game in Chromium, plays every loadout, exercises the state machine
// and fails on any console error, page error, failed request or failed assertion.
// usage: node tools/smoke.mjs        (SMOKE_PORT overrides the port, default 5198)
import { spawn } from 'node:child_process';
import { launch, openPage } from './browser.mjs';

const PORT = +(process.env.SMOKE_PORT || 5198);
const server = spawn('node', ['server.js'], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 500));
const browser = await launch({ width: 960, height: 540 });
let failed = 0;
let total = 0;
function check(name, ok, detail = '') {
  total++;
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ' — ' + detail : ''}`);
}
const state = (page) => page.evaluate(() => window.__dbg.game.state);
const waitState = (page, s, timeout = 60000) => page.waitForFunction((want) => window.__dbg.game.state === want, { timeout }, s);

try {
  // ---- the static server exposes the game and nothing else ------------------------------------------
  const get = async (p) => {
    try {
      return (await fetch(`http://localhost:${PORT}${p}`)).status;
    } catch {
      return 0;
    }
  };
  const [home, main, hidden1, hidden2, hidden3, traversal] = await Promise.all([get('/'), get('/src/main.js'), get('/package.json'), get('/server.js'), get('/.git/config'), get('/src/../server.js')]);
  check('server: serves the game files and refuses everything else', home === 200 && main === 200 && hidden1 === 404 && hidden2 === 404 && hidden3 === 404 && traversal === 404, `/${home} /src/main.js ${main} /package.json ${hidden1} /server.js ${hidden2} /.git/config ${hidden3} traversal ${traversal}`);

  // ---- scripted simulation (test mode: no animation loop, the test drives the clock) -------------
  const { page, errors } = await openPage(browser, `http://localhost:${PORT}/?test=1`, { log: false });
  await page.waitForFunction('window.__ready === true', { timeout: 240000 });
  const report = await page.evaluate(runTests);
  for (const [ok, name, detail] of report) check(name, ok, detail);
  check('simulation: no console errors, page errors or failed requests', errors.length === 0, errors.slice(0, 4).join(' | '));
  await page.close();

  // ---- the real thing: animation loop, DEPLOY button, mouse capture, Esc, resume ----------------
  const live = await openPage(browser, `http://localhost:${PORT}/`, { log: false });
  const p2 = live.page;
  await p2.waitForFunction('window.__ready === true', { timeout: 240000 });
  check('live: boots to the menu with the animation loop running', (await state(p2)) === 'menu');
  await p2.click('#deploy');
  let ok = true;
  let detail = '';
  try {
    await waitState(p2, 'playing', 30000);
  } catch {
    ok = false;
    detail = 'DEPLOY did not start the match';
  }
  if (ok) {
    const info = await p2.evaluate(() => {
      const g = window.__dbg.game;
      return { audio: !!g.audio.ctx, ctx: g.audio.ctx ? g.audio.ctx.state : 'none', sounds: Object.keys(g.audio.buffers).length, locked: g.input.locked, free: g.input.free, bots: g.match.bots.length };
    });
    check('live: DEPLOY starts the match and initialises audio', info.audio && info.sounds >= 30 && info.bots === 9, `${info.sounds} sounds, context ${info.ctx}, mouse ${info.locked ? 'locked' : info.free ? 'free-cursor fallback' : 'NOT captured'}`);
    const yaw0 = await p2.evaluate(() => window.__dbg.game.player.yaw);
    await p2.evaluate(() => document.dispatchEvent(new MouseEvent('mousemove', { movementX: 80, movementY: -20 })));
    let turned = true;
    try {
      await p2.waitForFunction((y) => Math.abs(window.__dbg.game.player.yaw - y) > 0.02, { timeout: 30000 }, yaw0);
    } catch {
      turned = false;
    }
    check('live: moving the mouse turns the view', turned);
    await p2.waitForFunction(() => window.__dbg.game.arsenal.drawT > window.__dbg.game.arsenal.def.draw + 0.1, { timeout: 60000 });
    const mag2 = await p2.evaluate(() => window.__dbg.game.arsenal.w.mag);
    await p2.mouse.down();
    await p2.mouse.up();
    let fired2 = true;
    try {
      await p2.waitForFunction((m) => window.__dbg.game.arsenal.w.mag < m, { timeout: 30000 }, mag2);
    } catch {
      fired2 = false;
    }
    check('live: a quick click fires', fired2);
    await p2.keyboard.press('Escape');
    let paused = true;
    try {
      await waitState(p2, 'paused', 30000);
    } catch {
      paused = false;
    }
    check('live: Esc pauses', paused);
    if (paused) {
      await p2.click('#resume');
      let resumed = true;
      try {
        await waitState(p2, 'playing', 30000);
      } catch {
        resumed = false;
      }
      check('live: RESUME continues the match', resumed);
    }
  }
  check('live: no console errors, page errors or failed requests', live.errors.length === 0, live.errors.slice(0, 4).join(' | '));
  await p2.close();

  // ---- pointer lock unavailable (embedded frame): the free-cursor fallback keeps the game playable
  const fb = await openPage(browser, `http://localhost:${PORT}/`, {
    log: false,
    init: () => {
      HTMLCanvasElement.prototype.requestPointerLock = () => Promise.reject(new DOMException('blocked', 'NotAllowedError'));
    },
  });
  const p3 = fb.page;
  await p3.waitForFunction('window.__ready === true', { timeout: 240000 });
  await p3.click('#deploy');
  let fbOk = true;
  try {
    await waitState(p3, 'playing', 30000);
  } catch {
    fbOk = false;
  }
  check('fallback: DEPLOY works when pointer lock is refused', fbOk);
  if (fbOk) {
    const mode = await p3.evaluate(() => ({ locked: window.__dbg.game.input.locked, free: window.__dbg.game.input.free }));
    check('fallback: input switches to the free-cursor mode', mode.free && !mode.locked, JSON.stringify(mode));
    const yaw3 = await p3.evaluate(() => window.__dbg.game.player.yaw);
    await p3.mouse.move(300, 300);
    await p3.mouse.move(460, 300, { steps: 8 });
    let turned = true;
    try {
      await p3.waitForFunction((y) => Math.abs(window.__dbg.game.player.yaw - y) > 0.02, { timeout: 30000 }, yaw3);
    } catch {
      turned = false;
    }
    check('fallback: moving the mouse turns the view', turned);
    await p3.waitForFunction(() => window.__dbg.game.arsenal.drawT > window.__dbg.game.arsenal.def.draw + 0.1, { timeout: 60000 });
    const mag0 = await p3.evaluate(() => window.__dbg.game.arsenal.w.mag);
    await p3.mouse.down();
    await p3.mouse.up();
    let fired = true;
    try {
      await p3.waitForFunction((m) => window.__dbg.game.arsenal.w.mag < m, { timeout: 30000 }, mag0);
    } catch {
      fired = false;
    }
    check('fallback: clicking fires', fired);
    await p3.keyboard.press('Escape');
    let paused = true;
    try {
      await waitState(p3, 'paused', 30000);
    } catch {
      paused = false;
    }
    check('fallback: Esc pauses', paused);
    if (paused) {
      await p3.click('#resume');
      let resumed = true;
      try {
        await waitState(p3, 'playing', 30000);
      } catch {
        resumed = false;
      }
      check('fallback: RESUME continues the match', resumed);
    }
  }
  check('fallback: no console errors, page errors or failed requests', fb.errors.length === 0, fb.errors.slice(0, 4).join(' | '));
} catch (e) {
  check('smoke run completed', false, e.message);
} finally {
  await browser.close();
  server.kill();
}
console.log(`\n${total - failed}/${total} checks passed`);
process.exit(failed ? 1 : 0);

// ---------------------------------------------------------------------------------------------
// Everything below runs inside the page.
/* eslint-env browser */
function runTests() {
  const out = [];
  const D = window.__dbg;
  const g = D.game;
  const I = g.input;
  const p = g.player;
  const a = g.arsenal;
  const M = g.match;
  const step = (n, dt = 1 / 60) => {
    for (let i = 0; i < n; i++) g.update(dt);
  };
  const key = (code, on = true) => {
    if (on) {
      I.keys.add(code);
      I.pressed.add(code);
    } else I.keys.delete(code);
  };
  const clearInput = () => {
    I.keys.clear();
    I.pressed.clear();
    I.buttons = 0;
    I.mouseDX = I.mouseDY = 0;
    I.wheel = 0;
  };
  const test = (name, fn) => {
    try {
      const r = fn();
      const ok = r === true || (r && r.ok);
      out.push([!!ok, name, r && r.detail !== undefined ? String(r.detail) : '']);
    } catch (e) {
      out.push([false, name, 'threw: ' + (e && e.stack ? e.stack.split('\n').slice(0, 3).join(' / ') : e)]);
    }
  };
  const safe = () => {
    p.spawnProt = 1e9;
    p.health = 100;
  };
  /** New match, weapon drawn, player invulnerable. */
  const fresh = (loadout = 0, diff = 'regular') => {
    clearInput();
    g.startMatch(loadout, diff);
    step(60);
    safe();
  };
  /** A straight, flat, obstacle-free lane of `len` metres plus 3 m of room on both sides. */
  const runway = (len = 16) => {
    const nav = g.nav;
    const w = g.world;
    for (let z = 46; z >= -46; z -= 2) {
      for (let x = -50; x <= 50; x += 2) {
        for (const [dx, dz] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
          const x1 = x + dx * len;
          const z1 = z + dz * len;
          if (!nav.lineWalkable(x, z, x1, z1)) continue;
          if (!nav.lineWalkable(x + dz * 0.6, z + dx * 0.6, x1 + dz * 0.6, z1 + dx * 0.6)) continue;
          if (!nav.lineWalkable(x - dz * 0.6, z - dx * 0.6, x1 - dz * 0.6, z1 - dx * 0.6)) continue;
          const mx = x + (dx * len) / 2;
          const mz = z + (dz * len) / 2;
          if (!nav.lineWalkable(mx, mz, mx + dz * 3, mz + dx * 3) || !nav.lineWalkable(mx, mz, mx - dz * 3, mz - dx * 3)) continue;
          let flat = true;
          for (let t = 0; t <= len && flat; t++) if (Math.abs(w.floorAt(x + dx * t, z + dz * t, 0.6)) > 0.01) flat = false;
          if (flat) return { x, z, dx, dz, yaw: Math.atan2(-dx, -dz) };
        }
      }
    }
    return null;
  };
  /** Park a red bot in front of the player and stop it from thinking. */
  const dummy = (dist = 7) => {
    D.play(0, 0, 30, 0, 0);
    const b = M.bots.find((x) => x.team === 'red' && x.alive);
    b.pos.set(0, 0, 30 - dist);
    b.vel.set(0, 0, 0);
    b.yaw = Math.PI;
    b.pitch = 0;
    b.path = null;
    b.spawnProt = 0;
    b.update = function (dt) {
      if (this.model) this.model.animate(dt, { x: this.pos.x, y: this.pos.y, z: this.pos.z, speed: 0, aim: 1, pitch: 0, yaw: this.yaw });
    };
    return b;
  };
  const aimAt = (b, h) => {
    const ex = b.pos.x - p.pos.x;
    const ez = b.pos.z - p.pos.z;
    const ey = b.pos.y + h - (p.pos.y + p.eye);
    p.yaw = Math.atan2(-ex, -ez);
    p.pitch = Math.atan2(ey, Math.hypot(ex, ez));
  };
  /** One aimed shot at a time, waiting for the recoil to settle in between. */
  const snipe = (b, h, max = 12, ads = false) => {
    let n = 0;
    while (b.alive && n < max) {
      aimAt(b, h);
      I.pressed.add('Mouse0');
      I.buttons = ads ? 5 : 1;
      step(2);
      I.buttons = ads ? 4 : 0;
      step(14);
      n++;
    }
    I.buttons = 0;
    return n;
  };
  const shoot = (b, h, max = 400) => {
    let n = 0;
    while (b.alive && n < max) {
      aimAt(b, h);
      I.buttons = 1;
      step(1);
      n++;
    }
    clearInput();
    return n;
  };

  // ------------------------------------------------------------------ boot / menu
  test('menu: boots to the main menu with the HUD hidden', () => {
    const menuOn = document.getElementById('menu').classList.contains('on');
    const hud = getComputedStyle(document.getElementById('hud')).display;
    g.render(1 / 60);
    return { ok: g.state === 'menu' && menuOn && hud === 'none', detail: `${g.state}, hud ${hud}` };
  });

  test('match: 5 v 5, full health, 8:00 clock', () => {
    fresh();
    const bots = M.bots;
    const blue = bots.filter((b) => b.team === 'blue').length;
    const red = bots.filter((b) => b.team === 'red').length;
    return {
      ok: g.state === 'playing' && blue === 4 && red === 5 && p.alive && p.health === 100 && Math.abs(M.timeLeft - 480) < 1.2 && M.score.blue === 0 && M.score.red === 0,
      detail: `${blue} blue + ${red} red, ${M.timeLeft.toFixed(1)} s`,
    };
  });

  // ------------------------------------------------------------------ movement
  test('movement: walk, strafe, backpedal', () => {
    fresh();
    const r = runway();
    if (!r) return { ok: false, detail: 'no runway' };
    D.play(r.x, 0, r.z, r.yaw, 0);
    step(5);
    const f0 = p.pos.x * r.dx + p.pos.z * r.dz;
    key('KeyW');
    step(60);
    key('KeyW', false);
    const walked = p.pos.x * r.dx + p.pos.z * r.dz - f0;
    step(30);
    const s0 = p.pos.z * r.dx - p.pos.x * r.dz;
    key('KeyD');
    step(30);
    key('KeyD', false);
    const strafed = p.pos.z * r.dx - p.pos.x * r.dz - s0;
    step(30);
    const b0 = p.pos.x * r.dx + p.pos.z * r.dz;
    key('KeyS');
    step(30);
    key('KeyS', false);
    const back = b0 - (p.pos.x * r.dx + p.pos.z * r.dz);
    return { ok: walked > 3 && strafed > 1 && back > 1, detail: `fwd ${walked.toFixed(2)} m, right ${strafed.toFixed(2)} m, back ${back.toFixed(2)} m` };
  });

  test('movement: sprint is faster than walking', () => {
    fresh();
    const r = runway();
    if (!r) return { ok: false, detail: 'no runway' };
    D.play(r.x, 0, r.z, r.yaw, 0);
    key('KeyW');
    step(45);
    const walk = p.speed;
    key('ShiftLeft');
    step(45);
    const sprint = p.speed;
    clearInput();
    return { ok: p.sprinting && sprint > walk + 1, detail: `walk ${walk.toFixed(2)} m/s, sprint ${sprint.toFixed(2)} m/s` };
  });

  test('movement: jump leaves the ground and lands', () => {
    fresh();
    D.play(0, 0, 48, 0, 0);
    step(5);
    key('Space');
    step(1);
    key('Space', false);
    let peak = 0;
    for (let i = 0; i < 90; i++) {
      step(1);
      peak = Math.max(peak, p.pos.y);
    }
    return { ok: peak > 0.5 && peak < 2 && p.grounded && Math.abs(p.pos.y) < 0.01, detail: `peak ${peak.toFixed(2)} m, landed y ${p.pos.y.toFixed(3)}` };
  });

  test('movement: crouch lowers the eye, release stands up', () => {
    fresh();
    D.play(0, 0, 48, 0, 0);
    const e0 = p.eye;
    key('KeyC');
    step(40);
    const crouch = p.crouching && p.eye < e0 - 0.4;
    key('KeyC', false);
    step(40);
    return { ok: crouch && !p.crouching && Math.abs(p.eye - e0) < 0.02, detail: `eye ${e0.toFixed(2)} -> ${p.eye.toFixed(2)}` };
  });

  test('movement: sprint + crouch slides', () => {
    fresh();
    const r = runway();
    if (!r) return { ok: false, detail: 'no runway' };
    D.play(r.x, 0, r.z, r.yaw, 0);
    key('KeyW');
    key('ShiftLeft');
    step(50);
    key('KeyC');
    step(2);
    const sliding = p.slideT > 0;
    clearInput();
    step(90);
    return { ok: sliding && p.slideT <= 0, detail: `slide ${sliding}` };
  });

  test('movement: lean left and right', () => {
    fresh();
    D.play(0, 0, 48, 0, 0);
    key('KeyE');
    step(30);
    const right = p.lean;
    key('KeyE', false);
    key('KeyQ');
    step(40);
    const left = p.lean;
    clearInput();
    step(40);
    return { ok: right > 0.5 && left < -0.5 && Math.abs(p.lean) < 0.05, detail: `E ${right.toFixed(2)}, Q ${left.toFixed(2)}` };
  });

  test('movement: mantle climbs a 1.2 m ledge', () => {
    fresh();
    const r = runway();
    if (!r) return { ok: false, detail: 'no runway' };
    const w = g.world;
    const cx = r.x + r.dx * 2;
    const cz = r.z + r.dz * 2;
    const box = w.addBox(cx - 1, 0, cz - 1, cx + 1, 1.2, cz + 1, 'concrete');
    const remove = () => {
      const i = w.boxes.indexOf(box);
      if (i >= 0) w.boxes.splice(i, 1);
      for (const c of w.cells) {
        const k = c.indexOf(box);
        if (k >= 0) c.splice(k, 1);
      }
    };
    try {
      D.play(r.x, 0, r.z, r.yaw, 0);
      step(3);
      key('KeyW');
      step(12);
      key('Space');
      step(2);
      key('Space', false);
      const started = !!p.mantle;
      key('KeyW', false);
      step(60);
      clearInput();
      step(20);
      const along = (p.pos.x - r.x) * r.dx + (p.pos.z - r.z) * r.dz;
      return { ok: started && !p.mantle && Math.abs(p.pos.y - 1.2) < 0.03 && p.grounded && along > 1 && along < 3, detail: `mantle ${started}, y ${p.pos.y.toFixed(2)}, ${along.toFixed(2)} m along` };
    } finally {
      remove();
    }
  });

  // ------------------------------------------------------------------ weapons
  for (let L = 0; L < 4; L++) {
    test(`loadout ${L}: both weapons fire, aim, reload, run dry and switch`, () => {
      fresh(L);
      const fails = [];
      for (let s = 0; s < a.slots.length; s++) {
        a.switchTo(s);
        step(70);
        const w = a.w;
        const def = w.def;
        const tag = `${def.id}: `;
        if (w.mag !== def.mag || w.reserve !== def.reserve) fails.push(tag + 'ammo at start');
        // single shot
        I.pressed.add('Mouse0');
        I.buttons = 1;
        step(2);
        I.buttons = 0;
        step(90);
        if (w.mag !== def.mag - 1) fails.push(tag + `single shot (mag ${w.mag})`);
        // aim down sights
        I.buttons = 4;
        step(40);
        if (a.adsK < 0.99) fails.push(tag + `ads in (${a.adsK.toFixed(2)})`);
        if (def.scope && !a.scoped) fails.push(tag + 'scope');
        I.buttons = 0;
        step(40);
        if (a.adsK > 0.01) fails.push(tag + 'ads out');
        // empty reload
        const res0 = w.reserve;
        w.mag = 0;
        a._startReload();
        if (!a.reloading) fails.push(tag + 'empty reload start');
        step(Math.ceil((def.reloadEmpty + (def.shellReload ? 0.3 + def.reload * def.mag + 0.3 : 0) + 0.75) * 60));
        if (a.reloading || w.mag !== def.mag || w.reserve !== res0 - def.mag) fails.push(tag + `empty reload (mag ${w.mag}, reserve ${w.reserve}, reloading ${!!a.reloading})`);
        // tactical reload
        w.mag = 1;
        a._startReload();
        if (!a.reloading) fails.push(tag + 'reload start');
        step(Math.ceil((def.reload + (def.shellReload ? 0.3 + def.reload * (def.mag - 1) + 0.3 : 0) + 0.2) * 60));
        if (a.reloading || w.mag !== def.mag) fails.push(tag + `reload (mag ${w.mag}, reloading ${!!a.reloading})`);
        // run dry
        w.reserve = 0;
        let n = 0;
        while (w.mag > 0 && n < 4000) {
          if (n % 6 === 0) I.pressed.add('Mouse0');
          I.buttons = 1;
          step(1);
          n++;
        }
        clearInput();
        step(10);
        if (w.mag !== 0 || a.reloading) fails.push(tag + `run dry (mag ${w.mag})`);
        const hint = document.getElementById('hint').textContent;
        if (hint !== 'NO AMMO — SWITCH WEAPON') fails.push(tag + `hint "${hint}"`);
        a.refill();
      }
      // switching
      a.switchTo(0);
      step(5);
      const cur = a.cur;
      I.wheel = 1;
      step(2);
      const wheeled = a.cur;
      step(70);
      if (cur !== 0 || wheeled !== 1) fails.push(`switch (${cur} -> ${wheeled})`);
      return { ok: fails.length === 0, detail: fails.length ? fails.join('; ') : a.slots.map((s) => s.id).join(' + ') };
    });
  }

  test('combat: body shots damage, a kill scores and fills the feed', () => {
    fresh();
    const b = dummy(7);
    aimAt(b, 0.9);
    I.buttons = 1;
    step(3);
    I.buttons = 0;
    const afterOne = b.health;
    const n = shoot(b, 0.9);
    step(2);
    const feed = document.getElementById('feed').textContent;
    const pop = document.getElementById('popups').textContent;
    return {
      ok: afterOne < 100 && afterOne > 0 && !b.alive && M.score.blue === 1 && p.kills === 1 && p.score === 100 && feed.includes('YOU') && feed.includes(b.name) && pop.includes('+100 ELIMINATION'),
      detail: `first hit ${afterOne.toFixed(0)} hp, ${n} frames, feed "${feed}", popup "${pop}"`,
    };
  });

  test('combat: headshot is detected and rewarded', () => {
    fresh();
    const b = dummy(7);
    I.buttons = 4;
    step(40);
    const n = snipe(b, 1.66, 12, true);
    step(2);
    const feed = document.getElementById('feed').textContent;
    const pop = document.getElementById('popups').textContent;
    return { ok: !b.alive && n <= 3 && feed.includes('HS') && pop.includes('HEADSHOT') && p.score === 125, detail: `${n} frames, popup "${pop}", score ${p.score}` };
  });

  test('combat: shotgun kills up close, sniper kills at range', () => {
    fresh(2);
    const b = dummy(3);
    aimAt(b, 1.2);
    I.pressed.add('Mouse0');
    I.buttons = 1;
    step(2);
    clearInput();
    const near = !b.alive;
    fresh(3);
    let dist = 40;
    while (dist > 15 && g.world.blocked(0, 1.5, 30, 0, 1.2, 30 - dist)) dist--;
    const c = dummy(dist);
    I.buttons = 4;
    step(40);
    aimAt(c, 1.2);
    I.pressed.add('Mouse0');
    I.buttons = 5;
    step(2);
    clearInput();
    return { ok: near && !c.alive && dist >= 15, detail: `shotgun at 3 m ${near ? 'kill' : b.health.toFixed(0) + ' hp'}, sniper at ${dist} m ${c.alive ? c.health.toFixed(0) + ' hp' : 'kill'}` };
  });

  test('combat: player death, kill cam and respawn', () => {
    fresh();
    a.w.mag = 3;
    p.spawnProt = 0;
    const b = M.bots.find((x) => x.team === 'red');
    p.damage(500, b, p.pos.x, p.pos.z - 1, 'body', b.def);
    const dead = !p.alive && p.deaths === 1 && M.score.red === 1;
    step(3);
    const overlay = document.getElementById('death').textContent;
    step(230);
    const ok = dead && p.alive && p.health === 100 && p.spawnProt > 0 && a.w.mag === a.w.def.mag && overlay.toLowerCase().includes(b.name.toLowerCase());
    return { ok, detail: `overlay "${overlay.trim().replace(/\s+/g, ' ')}", respawn hp ${p.health}` };
  });

  // ------------------------------------------------------------------ state machine
  test('state: pause freezes the simulation, resume continues', () => {
    fresh();
    step(10);
    g.pause();
    const t = g.time;
    const z = M.timeLeft;
    step(60);
    const frozen = g.time === t && M.timeLeft === z && g.state === 'paused';
    g.resume();
    step(10);
    return { ok: frozen && g.state === 'playing' && g.time > t, detail: `frozen ${frozen}` };
  });

  test('state: quality low / medium / high rebuilds the pipeline and the resolution', () => {
    fresh();
    const seen = [];
    let ok = true;
    for (const q of ['low', 'medium', 'high']) {
      g.applySettings({ ...g.settings, quality: q });
      g.render(1 / 60);
      step(2);
      seen.push(D.renderer.getPixelRatio().toFixed(2));
      if (g.fx.u.uExposure.value !== 1.12 || g.settings.quality !== q || g.appliedQuality !== q) ok = false;
    }
    return { ok: ok && seen[0] === '0.80' && seen[1] === '1.00' && seen[2] === '1.00', detail: `pixel ratio ${seen.join(' / ')}` };
  });

  test('state: minimal preset draws through the lite path, automatic quality follows the frame rate', () => {
    fresh();
    g.applySettings({ ...g.settings, quality: 'minimal' });
    g.render(1 / 60);
    step(2);
    const lite = g.lite === true && g.fx.lite === true && g.appliedQuality === 'minimal' && D.renderer.getPixelRatio().toFixed(2) === '0.60';
    g.applySettings({ ...g.settings, quality: 'auto' });
    g.render(1 / 60);
    step(2);
    const auto = g.settings.quality === 'auto' && g.governor.enabled === true && g.governor.level === 5 && g.appliedQuality === 'minimal'; // nearest rung to the preset in use
    g.governor.set(0); // start from the top of the ladder
    g.render(1 / 60);
    const from = g.governor.level;
    for (let i = 0; i < 240; i++) g.governor.frame(1 / 20); // a steady 20 fps
    const to = g.governor.level;
    g.render(1 / 60);
    step(2);
    const moved = to > from && g.appliedQuality === ['high', 'medium', 'medium', 'low', 'low', 'minimal', 'minimal'][to];
    g.applySettings({ ...g.settings, quality: 'high' });
    g.render(1 / 60);
    step(2);
    return { ok: lite && auto && moved && g.governor.enabled === false && g.appliedQuality === 'high', detail: `lite ${lite}, auto ${auto}, governor ${from} -> ${to}` };
  });

  test('state: settings apply live (field of view, sensitivity, invert Y, volume)', () => {
    fresh();
    g.applySettings({ ...g.settings, fov: 100, sens: 2, invertY: true, volume: 0.25 });
    step(20);
    const fov = D.camera.fov;
    p.pitch = 0;
    I.mouseDY = 100;
    step(1);
    const pitchUp = p.pitch > 0;
    g.applySettings({ ...g.settings, invertY: false });
    p.pitch = 0;
    I.mouseDY = 100;
    step(1);
    const pitchDown = p.pitch < 0;
    g.applySettings({ ...g.settings, fov: 80, sens: 1, volume: 0.8 });
    return { ok: Math.abs(fov - 100) < 0.5 && pitchUp && pitchDown && g.audio.volume === 0.8, detail: `fov ${fov.toFixed(1)}, invert ${pitchUp}/${pitchDown}, volume ${g.audio.volume}` };
  });

  test('state: score limit ends the match, play again resets it', () => {
    fresh();
    M.score.blue = 29;
    const b = M.bots.find((x) => x.team === 'red');
    M.onKill(p, b, false, a.def);
    const ended = g.state === 'ended' && document.getElementById('end-title').textContent === 'VICTORY';
    g.render(1 / 60);
    g.startMatch(1, 'hardened');
    step(2);
    return { ok: ended && g.state === 'playing' && M.score.blue === 0 && M.score.red === 0 && M.timeLeft > 479 && p.kills === 0 && p.score === 0, detail: `ended ${ended}, score ${M.score.blue}-${M.score.red}, kills ${p.kills}` };
  });

  test('state: time limit ends the match (defeat and draw)', () => {
    fresh();
    M.score.red = 2;
    M.timeLeft = 0.05;
    step(10);
    const defeat = g.state === 'ended' && document.getElementById('end-title').textContent === 'DEFEAT';
    g.startMatch(0, 'regular');
    step(2);
    M.timeLeft = 0.05;
    step(10);
    const draw = g.state === 'ended' && document.getElementById('end-title').textContent === 'DRAW';
    return { ok: defeat && draw, detail: `defeat ${defeat}, draw ${draw}` };
  });

  test('state: quit to menu clears the match', () => {
    fresh();
    step(30);
    g.quit();
    g.render(1 / 60);
    return { ok: g.state === 'menu' && M.bots.length === 0 && M.state === 'idle' && getComputedStyle(document.getElementById('hud')).display === 'none', detail: `${g.state}, ${M.bots.length} bots` };
  });

  for (const d of ['recruit', 'regular', 'hardened', 'veteran']) {
    test(`difficulty ${d}: bots navigate and fight`, () => {
      fresh(0, d);
      // a random match: give the bots up to a minute of game time to find each other (on RECRUIT a
      // 26 s window occasionally ends before the first kill, which says nothing about the code)
      let n = 0;
      const killsOf = () => M.bots.reduce((s, b) => s + b.kills, 0);
      while (n < 3600 && killsOf() === 0) {
        g.update(1 / 60);
        n++;
      }
      const alive = M.bots.filter((b) => b.alive).length;
      const kills = killsOf();
      const stuck = M.bots.filter((b) => b.alive && !Number.isFinite(b.pos.x + b.pos.z)).length;
      return { ok: M.diff.name.toLowerCase() === d && alive >= 4 && kills > 0 && stuck === 0, detail: `${alive} alive, ${kills} bot kills in ${Math.round((n + 60) / 60)} s` };
    });
  }

  // ------------------------------------------------------------------ audio
  test('audio: every procedural sound renders without errors', () => {
    g.audio.init();
    const ctx = g.audio.ctx;
    if (!ctx) return { ok: false, detail: 'no AudioContext' };
    const names = Object.keys(g.audio.buffers);
    let played = 0;
    for (const n of names) {
      if (g.audio.play(n, { volume: 0.2, pitch: 1, jitter: 0.1, pos: [3, 1, -4], reverb: 0.3, occluded: n.length % 2 === 0, ref: 10 }) !== null) played++;
    }
    g.audio.loop('wind', 0.2);
    g.audio.setListener(D.camera);
    step(5);
    g.audio.stopLoop('wind');
    return { ok: names.length >= 30 && played === names.length, detail: `${played}/${names.length} sounds, context ${ctx.state}` };
  });

  // ------------------------------------------------------------------ robustness
  test('robustness: random play for 3 matches raises nothing and leaves no NaN', () => {
    const codes = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'KeyC', 'ControlLeft', 'Space', 'KeyQ', 'KeyE', 'KeyR', 'Digit1', 'Digit2', 'Tab'];
    const diffs = ['recruit', 'regular', 'hardened', 'veteran'];
    const quals = ['low', 'medium', 'high'];
    g.startMatch(0, 'regular');
    let frames = 0;
    for (let m = 0; m < 3; m++) {
      for (let i = 0; i < 1500; i++) {
        if (i % 7 === 0) {
          I.keys.clear();
          for (const c of codes) if (Math.random() < 0.18) I.keys.add(c);
          if (Math.random() < 0.3) I.pressed.add(codes[(Math.random() * codes.length) | 0]);
          I.buttons = (Math.random() < 0.4 ? 1 : 0) | (Math.random() < 0.3 ? 4 : 0);
          I.mouseDX = (Math.random() - 0.5) * 400;
          I.mouseDY = (Math.random() - 0.5) * 200;
          I.wheel = Math.random() < 0.05 ? 1 : 0;
        }
        if (i % 400 === 399) {
          const r = Math.random();
          if (r < 0.2) g.pause();
          else if (r < 0.4) g.resume();
          else if (r < 0.5) {
            g.quit();
            g.startMatch((Math.random() * 4) | 0, diffs[(Math.random() * 4) | 0]);
          } else if (r < 0.6) g.applySettings({ ...g.settings, quality: quals[(Math.random() * 3) | 0] });
        }
        g.update(1 / 60);
        frames++;
        if (i % 50 === 0) g.render(1 / 60);
      }
    }
    clearInput();
    const c = D.camera.position;
    const finite = [p.pos.x, p.pos.y, p.pos.z, p.yaw, p.pitch, c.x, c.y, c.z, g.time].every(Number.isFinite);
    g.applySettings({ ...g.settings, quality: 'high' });
    return { ok: finite, detail: `${frames} frames, finite ${finite}` };
  });

  test('robustness: GPU resources stay flat across matches', () => {
    const cycle = () => {
      g.startMatch(0, 'regular');
      safe();
      for (let i = 0; i < 400; i++) {
        if (i % 6 === 0) I.pressed.add('Mouse0');
        I.buttons = 1;
        I.mouseDX = 20;
        g.update(1 / 60);
      }
      clearInput();
      g.render(1 / 60);
      g.quit();
      g.render(1 / 60);
    };
    cycle();
    const m0 = { ...D.renderer.info.memory };
    cycle();
    cycle();
    cycle();
    const m1 = { ...D.renderer.info.memory };
    return { ok: m1.geometries <= m0.geometries + 2 && m1.textures <= m0.textures + 2, detail: `geometries ${m0.geometries} -> ${m1.geometries}, textures ${m0.textures} -> ${m1.textures}` };
  });

  test('robustness: no non-finite vertex data in either scene', () => {
    let bad = 0;
    let meshes = 0;
    const scan = (root) => {
      root.traverse((o) => {
        if (!o.geometry) return;
        meshes++;
        for (const k in o.geometry.attributes) {
          const arr = o.geometry.attributes[k].array;
          for (let i = 0; i < arr.length; i++) {
            if (!Number.isFinite(arr[i])) {
              bad++;
              break;
            }
          }
        }
      });
    };
    scan(D.scene);
    scan(g.viewScene);
    return { ok: bad === 0, detail: `${meshes} meshes, ${bad} bad` };
  });

  return out;
}
