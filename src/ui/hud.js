// In-game HUD (DOM + one 2D canvas for the minimap): crosshair, hitmarkers, damage direction arcs,
// health, ammo, kill feed, score popups, minimap, compass, teammate tags, scoreboard, scope overlay.
import { clamp, wrapAngle } from '../engine/util.js';
import { MATCH } from '../config.js';

const PPD = 4; // compass pixels per degree
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** U1: a damage arc's strength: a 5-point graze is faint, a 40-point hit is full strength. */
export function arcStrength(amount) {
  return clamp(0.45 + (amount - 5) / 70, 0.45, 1);
}

export class Hud {
  constructor(root) {
    const el = document.createElement('div');
    el.id = 'hud';
    el.innerHTML = `
      <div id="scope"><i class="h"></i><i class="v"></i></div>
      <div class="top">
        <div class="score blue"><span class="lbl">BLUE</span><b id="sb">0</b></div>
        <div class="timer"><span id="timer">8:00</span><small id="mode">TEAM DEATHMATCH</small></div>
        <div class="score red"><b id="sr">0</b><span class="lbl">RED</span></div>
      </div>
      <div class="compass"><div class="strip" id="compass"></div><i class="tick"></i></div>
      <canvas id="minimap" width="184" height="184"></canvas>
      <div id="tags"></div>
      <div id="crosshair"><i class="t"></i><i class="b"></i><i class="l"></i><i class="r"></i><i class="dot"></i></div>
      <div id="hitmarker"><i></i><i></i><i></i><i></i></div>
      <div id="dmg"></div>
      <div class="health"><div class="bar"><i id="hp"></i></div><b id="hpn">100</b></div>
      <div class="ammo"><div class="row"><b id="ammo">30</b><span id="reserve">150</span></div><div id="wname"></div><div id="wslot"></div></div>
      <div id="hint"></div>
      <div id="feed"></div>
      <div id="popups"></div>
      <div id="announce"><b></b><span></span></div>
      <div id="death"><small>ELIMINATED BY</small><b id="killer"></b><span id="respawn"></span></div>
      <div id="scoreboard"></div>
      <div id="fps"></div>
      <div id="hurt"></div>`;
    root.appendChild(el);
    this.el = el;
    const $ = (id) => el.querySelector('#' + id);
    this.$ = $;
    this.sb = $('sb');
    this.sr = $('sr');
    this.timer = $('timer');
    this.compass = $('compass');
    this.cross = $('crosshair');
    this.crossParts = [...this.cross.children];
    this.hit = $('hitmarker');
    this.dmg = $('dmg');
    this.hp = $('hp');
    this.hpn = $('hpn');
    this.ammo = $('ammo');
    this.reserve = $('reserve');
    this.wname = $('wname');
    this.wslot = $('wslot');
    this.hint = $('hint');
    this.feed = $('feed');
    this.popups = $('popups');
    this.ann = $('announce');
    this.death = $('death');
    this.killer = $('killer');
    this.respawn = $('respawn');
    this.board = $('scoreboard');
    this.fps = $('fps');
    this.hurtEl = $('hurt');
    this.hurtK = 0;
    this.scope = $('scope');
    this.tags = $('tags');
    this.map = $('minimap');
    this.mctx = this.map.getContext('2d');
    this.hitT = 0;
    this.dmgArcs = [];
    this.tagEls = [];
    this.mapImg = null;
    this.fpsAcc = 0;
    this.fpsN = 0;
    this.last = {};
    let s = '';
    const names = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
    for (let a = -180; a <= 540; a += 15) {
      const m = ((a % 360) + 360) % 360;
      s += `<span style="left:${a * PPD}px" class="${names[m] ? 'card' : ''}">${names[m] || m}</span>`;
    }
    this.compass.innerHTML = s;
  }

  show(v) {
    this.el.style.display = v ? 'block' : 'none';
  }

  /** Clear everything transient (kill feed, popups, markers) when a match starts. */
  reset() {
    this.feed.textContent = '';
    this.popups.textContent = '';
    this.hitT = 0;
    this.hit.style.opacity = '0';
    this.last.hit = 0;
    for (const a of this.dmgArcs) {
      a.t = 0;
      a.el.style.opacity = '0';
    }
    this.last.dead = false;
    this.death.style.display = 'none';
    this.board.style.display = 'none';
    this.last.board = false;
    this.last.boardKey = '';
  }

  /** Pre-render the level footprint for the minimap from the collision boxes. */
  bakeMap(level) {
    const b = level.bounds;
    const ppm = 3;
    const c = document.createElement('canvas');
    c.width = (b.maxX - b.minX) * ppm;
    c.height = (b.maxZ - b.minZ) * ppm;
    const g = c.getContext('2d');
    g.fillStyle = 'rgba(24,26,28,0.78)';
    g.fillRect(0, 0, c.width, c.height);
    const boxes = level.world.boxes.slice().sort((p, q) => p.y1 - q.y1);
    for (const k of boxes) {
      const h = k.y1 - Math.max(k.y0, 0);
      if (h < 0.25 || k.x1 - k.x0 > 300 || k.z1 - k.z0 > 300) continue;
      const tall = k.y1 > 2.2;
      g.fillStyle = tall ? 'rgba(150,150,146,0.9)' : 'rgba(96,96,92,0.9)';
      g.fillRect((k.x0 - b.minX) * ppm, (k.z0 - b.minZ) * ppm, Math.max(1, (k.x1 - k.x0) * ppm), Math.max(1, (k.z1 - k.z0) * ppm));
    }
    this.mapImg = c;
    this.mapPpm = ppm;
    this.mapB = b;
  }

  // ------------------------------------------------------------------ events
  /** angle: 0 = front, positive = clockwise (to the right). */
  hurt(angle, amount) {
    let a = this.dmgArcs.find((d) => d.t <= 0);
    if (!a) {
      if (this.dmgArcs.length >= 6) a = this.dmgArcs[0];
      else {
        const el = document.createElement('i');
        this.dmg.appendChild(el);
        a = { el, t: 0, ang: 0 };
        this.dmgArcs.push(a);
      }
    }
    a.t = 1.3;
    a.ang = angle;
    a.el.style.transform = `rotate(${angle}rad)`;
    a.el.style.opacity = '1';
    a.amt = amount;
    a.str = arcStrength(amount); // U1: bigger hits light the arc more
  }

  hitmarker(kill, head) {
    this.hitT = kill ? 0.32 : 0.2;
    this.hit.className = kill ? 'kill' : head ? 'head' : '';
  }

  killfeed(attacker, victim, head, weapon) {
    const row = document.createElement('div');
    const a = attacker && attacker !== victim ? `<span class="${attacker.team}">${esc(attacker.name)}</span>` : '';
    row.innerHTML = `${a}<em>${esc(weapon ? weapon.name : '—')}${head ? ' <b>HS</b>' : ''}</em><span class="${victim.team}">${esc(victim.name)}</span>`;
    if (attacker && attacker.isPlayer) row.classList.add('mine');
    if (victim.isPlayer) row.classList.add('me');
    row._t = 0;
    this.feed.appendChild(row);
    while (this.feed.children.length > 5) this.feed.firstChild.remove();
  }

  popup(title, pts) {
    const row = document.createElement('div');
    row.innerHTML = `<b>+${pts}</b> ${esc(title)}`;
    row._t = 0;
    this.popups.appendChild(row);
    while (this.popups.children.length > 4) this.popups.firstChild.remove();
  }

  announce(title, sub = '') {
    this.ann.firstChild.textContent = title;
    this.ann.lastChild.textContent = sub;
    this.ann.classList.remove('on');
    void this.ann.offsetWidth;
    this.ann.classList.add('on');
  }

  setScope(k) {
    const v = k > 0.02 ? k : 0;
    if (v === this.last.scope) return;
    this.last.scope = v;
    this.scope.style.opacity = v;
  }

  scoreboard(show, game) {
    if (show !== this.last.board) {
      this.last.board = show;
      this.board.style.display = show ? 'flex' : 'none';
    }
    if (!show) return;
    const rows = (team) =>
      game.combatants
        .filter((c) => c.team === team)
        .sort((a, b) => b.score - a.score)
        .map((c) => `<tr class="${c.isPlayer ? 'me' : ''}"><td>${esc(c.name)}</td><td>${c.kills}</td><td>${c.deaths}</td><td>${c.score}</td></tr>`)
        .join('');
    const html = (team) => `<div class="col ${team}"><h3>${team === 'blue' ? 'BLUE' : 'RED'}<b>${game.match.score[team]}</b></h3><table><tr><th>SOLDIER</th><th>K</th><th>D</th><th>SCORE</th></tr>${rows(team)}</table></div>`;
    const key = game.combatants.map((c) => c.kills + c.deaths + c.score).join(',');
    if (key !== this.last.boardKey) {
      this.last.boardKey = key;
      this.board.innerHTML = html('blue') + html('red');
    }
  }

  // ------------------------------------------------------------------ per frame
  /** Feed rows and score popups age on game time, so they freeze while paused. */
  _age(el, dt, life) {
    for (let i = el.children.length - 1; i >= 0; i--) {
      const c = el.children[i];
      c._t = (c._t || 0) + dt;
      if (c._t > life + 0.6) c.remove();
      else if (c._t > life) c.classList.add('out');
    }
  }

  _set(key, el, prop, val) {
    if (this.last[key] !== val) {
      this.last[key] = val;
      el[prop] = val;
    }
  }

  update(dt, game) {
    const p = game.player;
    const ars = game.arsenal;
    this._age(this.feed, dt, 4.8);
    this._age(this.popups, dt, 1.7);
    const m = game.match;
    const w = ars.w;
    const def = w.def;
    const H = innerHeight;
    // scores / timer
    this._set('sb', this.sb, 'textContent', m.score.blue);
    this._set('sr', this.sr, 'textContent', m.score.red);
    const tl = Math.max(0, Math.ceil(m.timeLeft));
    this._set('timer', this.timer, 'textContent', `${(tl / 60) | 0}:${String(tl % 60).padStart(2, '0')}`);
    // compass
    const heading = (((-p.yaw * 180) / Math.PI) % 360 + 360) % 360;
    this.compass.style.transform = `translateX(${(180 - heading * PPD).toFixed(1)}px)`;
    // crosshair
    const fovK = H / 2 / Math.tan((game.camera.fov * Math.PI) / 360);
    const gap = Math.max(5, ars.spread * fovK);
    const vis = p.alive && !ars.scoped ? clamp(1 - ars.adsK * 1.6, 0, 1) * (1 - ars.sprintK * 0.8) : 0;
    this.cross.style.opacity = vis.toFixed(2);
    const g = gap.toFixed(1);
    if (g !== this.last.gap) {
      this.last.gap = g;
      this.crossParts[0].style.transform = `translate(-50%, ${-gap - 11}px)`;
      this.crossParts[1].style.transform = `translate(-50%, ${gap}px)`;
      this.crossParts[2].style.transform = `translate(${-gap - 11}px, -50%)`;
      this.crossParts[3].style.transform = `translate(${gap}px, -50%)`;
    }
    if (this.hitT > 0) {
      this.hitT -= dt;
      this.hit.style.opacity = clamp(this.hitT / 0.12, 0, 1).toFixed(2);
    } else if (this.last.hit !== 0) {
      this.hit.style.opacity = '0';
    }
    this.last.hit = this.hitT > 0 ? 1 : 0;
    for (const a of this.dmgArcs) {
      if (a.t > 0) {
        a.t -= dt;
        a.el.style.opacity = (clamp(a.t / 0.5, 0, 1) * (a.str ?? 1)).toFixed(2);
      }
    }
    // health
    const hp = Math.ceil(p.health);
    if (hp !== this.last.hp) {
      this.last.hp = hp;
      this.hp.style.width = hp + '%';
      this.hpn.textContent = hp;
      this.hp.parentNode.parentNode.classList.toggle('low', hp <= 35);
    }
    // ammo
    this._set('ammo', this.ammo, 'textContent', w.mag);
    this._set('reserve', this.reserve, 'textContent', w.reserve);
    this._set('wname', this.wname, 'textContent', def.name);
    this._set('wslot', this.wslot, 'textContent', `${ars.cur + 1} · ${def.cls}`);
    const low = w.mag <= Math.ceil(def.mag * 0.25);
    if (low !== this.last.low) {
      this.last.low = low;
      this.ammo.classList.toggle('low', low);
    }
    let hint = '';
    if (p.alive) {
      if (ars.reloading) hint = 'RELOADING';
      else if (w.mag === 0 && w.reserve === 0) hint = 'NO AMMO — SWITCH WEAPON';
      else if (low && w.reserve > 0) hint = 'RELOAD [R]';
      if (!hint && game.input.free) hint = 'CLICK TO CAPTURE MOUSE';
    }
    this._set('hint', this.hint, 'textContent', hint);
    // death overlay
    const dead = !p.alive && m.state === 'playing';
    if (dead !== this.last.dead) {
      this.last.dead = dead;
      this.death.style.display = dead ? 'flex' : 'none';
    }
    if (dead) {
      this._set('killer', this.killer, 'textContent', p.killer ? p.killer.name : '—');
      this._set('respawn', this.respawn, 'textContent', `RESPAWNING IN ${Math.max(0, p.respawnT).toFixed(1)}`);
    }
    this.scoreboard(game.input.down('Tab') && m.state === 'playing', game);
    this._minimap(game);
    this._tags(game);
  }

  /** Once per rendered frame (any state): frame-rate read-out and the lite-mode damage vignette. */
  fpsTick(dt, game) {
    if (game.settings.showFps) {
      this.fpsAcc += dt;
      this.fpsN++;
      if (this.fpsAcc > 0.5) {
        this.fps.textContent = `${Math.round(this.fpsN / this.fpsAcc)} FPS`;
        this.fpsAcc = 0;
        this.fpsN = 0;
      }
    } else if (this.fps.textContent) this.fps.textContent = '';
    // without the post-processing chain the red damage vignette is a DOM overlay
    const dmg = game.lite ? Math.round(game.fx.u.uDamage.value * 20) / 20 : 0;
    if (dmg !== this.hurtK) {
      this.hurtK = dmg;
      this.hurtEl.style.opacity = dmg;
    }
  }

  _minimap(game) {
    const g = this.mctx;
    const p = game.player;
    const S = this.map.width;
    const R = S / 2;
    const scale = 2.5; // px per metre on screen
    g.clearRect(0, 0, S, S);
    g.save();
    g.beginPath();
    g.arc(R, R, R - 2, 0, 6.2832);
    g.clip();
    g.fillStyle = 'rgba(14,16,18,0.55)';
    g.fillRect(0, 0, S, S);
    g.translate(R, R);
    g.rotate(p.yaw);
    g.scale(scale / this.mapPpm, scale / this.mapPpm);
    g.translate(-(p.pos.x - this.mapB.minX) * this.mapPpm, -(p.pos.z - this.mapB.minZ) * this.mapPpm);
    g.globalAlpha = 0.8;
    g.drawImage(this.mapImg, 0, 0);
    g.globalAlpha = 1;
    g.restore();
    // contacts
    const cs = Math.cos(p.yaw);
    const sn = Math.sin(p.yaw);
    for (const c of game.combatants) {
      if (c === p || !c.alive) continue;
      if (c.team !== p.team && !(game.time - (c.spotT || -100) < 2.5)) continue;
      const dx = (c.pos.x - p.pos.x) * scale;
      const dz = (c.pos.z - p.pos.z) * scale;
      let x = dx * cs - dz * sn;
      let y = dx * sn + dz * cs;
      const d = Math.hypot(x, y);
      const lim = R - 7;
      if (d > lim) {
        x *= lim / d;
        y *= lim / d;
      }
      g.fillStyle = c.team === p.team ? '#58a6ff' : '#ff4b3a';
      g.beginPath();
      g.arc(R + x, R + y, c.team === p.team ? 3.2 : 3.8, 0, 6.2832);
      g.fill();
    }
    // player arrow
    g.fillStyle = '#fff';
    g.beginPath();
    g.moveTo(R, R - 7);
    g.lineTo(R + 5, R + 5);
    g.lineTo(R, R + 2);
    g.lineTo(R - 5, R + 5);
    g.closePath();
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.35)';
    g.lineWidth = 2;
    g.beginPath();
    g.arc(R, R, R - 2, 0, 6.2832);
    g.stroke();
  }

  _tags(game) {
    const p = game.player;
    const cam = game.camera;
    const W = innerWidth;
    const H = innerHeight;
    let n = 0;
    if (p.alive) {
      for (const c of game.combatants) {
        if (c === p || c.team !== p.team || !c.alive) continue;
        const dx = c.pos.x - cam.position.x;
        const dy = c.pos.y + 0.38 + (c.eye ?? 1.62) - cam.position.y; // follows a teammate who kneels
        const dz = c.pos.z - cam.position.z;
        const d = Math.hypot(dx, dy, dz);
        if (d > 55) continue;
        const e = cam.matrixWorld.elements;
        const z = dx * e[8] + dy * e[9] + dz * e[10];
        if (z > -0.5) continue;
        const f = 1 / Math.tan((cam.fov * Math.PI) / 360);
        const sx = W / 2 + ((dx * e[0] + dy * e[1] + dz * e[2]) / -z) * f * (H / 2);
        const sy = H / 2 - ((dx * e[4] + dy * e[5] + dz * e[6]) / -z) * f * (H / 2);
        let el = this.tagEls[n];
        if (!el) {
          el = document.createElement('div');
          el.className = 'tag';
          this.tags.appendChild(el);
          this.tagEls.push(el);
        }
        n++;
        if (el._name !== c.name) {
          el._name = c.name;
          el.innerHTML = `<i></i>${esc(c.name)}`;
        }
        el.style.display = 'block';
        el.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -100%)`;
        el.style.opacity = clamp(1.15 - d / 55, 0.25, 0.9).toFixed(2);
      }
    }
    for (let i = n; i < this.tagEls.length; i++) this.tagEls[i].style.display = 'none';
  }
}

export { MATCH, wrapAngle };
