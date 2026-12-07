// Menus (DOM): loading, main menu (loadout / difficulty / settings), pause, results.
import { LOADOUTS, DIFFICULTY, DEFAULT_SETTINGS, MATCH } from '../config.js';
import { isTouchPreferred } from './touch.js';

const KEY = 'dustline.settings.v1';
export function loadSettings() {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(KEY) || '{}') };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}
export function saveSettings(s) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable */
  }
}

const CONTROLS = [
  ['W A S D', 'Move'],
  ['MOUSE', 'Aim'],
  ['LEFT CLICK', 'Fire'],
  ['RIGHT CLICK', 'Aim down sights'],
  ['R', 'Reload'],
  ['1 / 2 · WHEEL', 'Switch weapon'],
  ['SHIFT', 'Sprint'],
  ['C / CTRL', 'Crouch · slide while sprinting'],
  ['SPACE', 'Jump · mantle over cover'],
  ['Q / E', 'Lean'],
  ['TAB', 'Scoreboard'],
  ['ESC', 'Pause'],
];

const TOUCH_CONTROLS = [
  ['LEFT THUMB', 'Move — stick floats where you touch'],
  ['RIGHT DRAG', 'Look around'],
  ['FIRE', 'Shoot (hold)'],
  ['ADS', 'Aim down sights (toggle)'],
  ['JUMP', 'Jump · mantle over cover'],
  ['CROUCH', 'Crouch · slide while sprinting'],
  ['RELOAD', 'Reload'],
  ['SPRINT', 'Sprint (toggle)'],
  ['SWAP', 'Switch weapon'],
  ['II', 'Pause'],
];

export class Menu {
  constructor(root, handlers, settings) {
    this.h = handlers;
    this.s = settings;
    this.loadout = 0;
    this.difficulty = 'regular';
    this.prev = 'main';
    const el = document.createElement('div');
    el.id = 'menu';
    el.innerHTML = `
      <div class="screen" id="s-loading">
        <div class="brand"><h1>DUSTLINE</h1><p>generating the world…</p></div>
        <div class="loadbar"><i id="loadfill"></i></div><small id="loadlabel">starting</small>
      </div>
      <div class="screen" id="s-main">
        <div class="brand"><h1>DUSTLINE</h1><p>A browser FPS where every model, texture, sound and animation is generated in code.</p></div>
        <div class="cols">
          <div class="col">
            <h2>LOADOUT</h2>
            <div class="cards" id="loadouts"></div>
            <h2>DIFFICULTY</h2>
            <div class="seg" id="difficulty"></div>
            <button class="primary" id="deploy">DEPLOY</button>
            <div class="row"><button id="open-settings">SETTINGS</button></div>
          </div>
          <div class="col side">
            <h2>CONTROLS</h2>
            <table class="keys">${(isTouchPreferred() ? TOUCH_CONTROLS : CONTROLS).map(([k, v]) => `<tr><td><kbd>${k}</kbd></td><td>${v}</td></tr>`).join('')}</table>
            <p class="note">Team deathmatch · 5 v 5 · first to ${MATCH.scoreLimit} eliminations. You fight with BLUE.</p>
          </div>
        </div>
        <footer id="stats"></footer>
        <div class="site">Play online<a id="site-link" href="https://soheilsss23.github.io/codemodels/" target="_blank" rel="noopener">soheilsss23.github.io/codemodels</a></div>
      </div>
      <div class="screen" id="s-pause">
        <div class="brand small"><h1>PAUSED</h1></div>
        <div class="stack">
          <button class="primary" id="resume">RESUME</button>
          <button id="pause-settings">SETTINGS</button>
          <button id="quit">QUIT TO MENU</button>
        </div>
        <p class="note">Click RESUME to capture the mouse again.</p>
      </div>
      <div class="screen" id="s-settings">
        <div class="brand small"><h1>SETTINGS</h1></div>
        <div class="form">
          <label>MOUSE SENSITIVITY <output id="o-sens"></output><input type="range" id="i-sens" min="0.2" max="3" step="0.05"></label>
          <label>FIELD OF VIEW <output id="o-fov"></output><input type="range" id="i-fov" min="60" max="110" step="1"></label>
          <label>VOLUME <output id="o-volume"></output><input type="range" id="i-volume" min="0" max="1" step="0.05"></label>
          <label>QUALITY
            <select id="i-quality"><option value="auto">AUTOMATIC</option><option value="low">LOW</option><option value="medium">MEDIUM</option><option value="high">HIGH</option></select><output id="o-quality"></output>
          </label>
          <label class="chk"><input type="checkbox" id="i-invert"> INVERT Y</label>
          <label class="chk"><input type="checkbox" id="i-fps"> SHOW FPS</label>
          ${
            isTouchPreferred()
              ? `<div class="tsection">TOUCH CONTROLS</div>
          <label>LOOK SENSITIVITY <output id="o-tSens"></output><input type="range" id="i-tSens" min="0.5" max="6" step="0.1"></label>
          <label>ADS SENSITIVITY <output id="o-tAdsSens"></output><input type="range" id="i-tAdsSens" min="0.3" max="4" step="0.1"></label>
          <label>BUTTON SIZE <output id="o-tBtnScale"></output><input type="range" id="i-tBtnScale" min="0.7" max="1.4" step="0.05"></label>
          <label>BUTTON OPACITY <output id="o-tAlpha"></output><input type="range" id="i-tAlpha" min="0.3" max="1" step="0.05"></label>
          <label>THUMB HAND
            <select id="i-tHand"><option value="right">RIGHT</option><option value="left">LEFT</option></select><output id="o-tHand"></output>
          </label>
          <label>JOYSTICK
            <select id="i-tJoy"><option value="float">FLOATING</option><option value="fixed">FIXED</option></select><output id="o-tJoy"></output>
          </label>`
              : ''
          }
          <button class="primary" id="settings-back">BACK</button>
        </div>
      </div>
      <div class="screen" id="s-end">
        <div class="brand small"><h1 id="end-title">VICTORY</h1><p id="end-sub"></p></div>
        <div class="endboard" id="endboard"></div>
        <div class="row"><button class="primary" id="again">PLAY AGAIN</button><button id="end-menu">MAIN MENU</button></div>
      </div>`;
    root.appendChild(el);
    this.el = el;
    const $ = (id) => el.querySelector('#' + id);
    this.$ = $;
    // loadouts
    const cards = $('loadouts');
    LOADOUTS.forEach((l, i) => {
      const b = document.createElement('button');
      b.className = 'card';
      b.innerHTML = `<b>${l.name}</b><span>${l.desc}</span>`;
      b.onclick = () => {
        this.loadout = i;
        this._sel();
        this.h.click();
      };
      cards.appendChild(b);
    });
    const seg = $('difficulty');
    for (const id of Object.keys(DIFFICULTY)) {
      const b = document.createElement('button');
      b.textContent = DIFFICULTY[id].name;
      b.dataset.id = id;
      b.onclick = () => {
        this.difficulty = id;
        this._sel();
        this.h.click();
      };
      seg.appendChild(b);
    }
    this._sel();
    $('deploy').onclick = () => this.h.deploy(this.loadout, this.difficulty);
    $('resume').onclick = () => this.h.resume();
    $('quit').onclick = () => this.h.quit();
    $('open-settings').onclick = () => this.settings('main');
    $('pause-settings').onclick = () => this.settings('pause');
    $('settings-back').onclick = () => this.screen(this.prev);
    $('again').onclick = () => this.h.deploy(this.loadout, this.difficulty);
    $('end-menu').onclick = () => this.h.quit();
    for (const b of el.querySelectorAll('button')) b.addEventListener('mouseenter', () => this.h.hover());
    // settings form
    const s = this.s;
    const bind = (id, key, out, fmt) => {
      const inp = $('i-' + id);
      const show = () => {
        if (out) $(out).textContent = fmt(s[key]);
      };
      if (inp.type === 'checkbox') inp.checked = !!s[key];
      else inp.value = s[key];
      show();
      inp.addEventListener('input', () => {
        s[key] = inp.type === 'checkbox' ? inp.checked : inp.type === 'range' ? parseFloat(inp.value) : inp.value;
        show();
        saveSettings(s);
        this.h.settings(s);
      });
    };
    bind('sens', 'sens', 'o-sens', (v) => v.toFixed(2));
    bind('fov', 'fov', 'o-fov', (v) => v.toFixed(0) + '°');
    bind('volume', 'volume', 'o-volume', (v) => Math.round(v * 100) + '%');
    bind('quality', 'quality');
    bind('invert', 'invertY');
    bind('fps', 'showFps');
    if (isTouchPreferred()) {
      bind('tSens', 'tSens', 'o-tSens', (v) => v.toFixed(1));
      bind('tAdsSens', 'tAdsSens', 'o-tAdsSens', (v) => v.toFixed(1));
      bind('tBtnScale', 'tBtnScale', 'o-tBtnScale', (v) => Math.round(v * 100) + '%');
      bind('tAlpha', 'tAlpha', 'o-tAlpha', (v) => Math.round(v * 100) + '%');
      bind('tHand', 'tHand', 'o-tHand', (v) => (v === 'left' ? 'LEFT' : 'RIGHT'));
      bind('tJoy', 'tJoy', 'o-tJoy', (v) => (v === 'fixed' ? 'FIXED' : 'FLOATING'));
    }
    this.screen('loading');
  }

  _sel() {
    [...this.$('loadouts').children].forEach((b, i) => b.classList.toggle('on', i === this.loadout));
    [...this.$('difficulty').children].forEach((b) => b.classList.toggle('on', b.dataset.id === this.difficulty));
  }

  screen(name) {
    for (const s of this.el.querySelectorAll('.screen')) s.classList.toggle('on', s.id === 's-' + name);
    this.el.classList.add('on');
  }

  settings(from) {
    this.prev = from;
    this.screen('settings');
  }

  hide() {
    this.el.classList.remove('on');
  }

  loading(p, label) {
    this.$('loadfill').style.width = Math.round(p * 100) + '%';
    if (label) this.$('loadlabel').textContent = label;
  }

  /** Live quality read-out next to the selector (the governor changes it while playing). */
  setQualityInfo(text) {
    this.$('o-quality').textContent = text;
  }

  main(stats) {
    if (stats) this.$('stats').textContent = stats;
    this.screen('main');
  }

  pause() {
    this.screen('pause');
  }

  end(winner, game) {
    const title = this.$('end-title');
    title.textContent = winner === 'blue' ? 'VICTORY' : winner === 'red' ? 'DEFEAT' : 'DRAW';
    title.className = winner;
    this.$('end-sub').textContent = `BLUE ${game.match.score.blue}  —  ${game.match.score.red} RED`;
    const rows = (team) =>
      game.combatants
        .filter((c) => c.team === team)
        .sort((a, b) => b.score - a.score)
        .map((c) => `<tr class="${c.isPlayer ? 'me' : ''}"><td>${c.name}</td><td>${c.kills}</td><td>${c.deaths}</td><td>${c.score}</td></tr>`)
        .join('');
    const col = (team) => `<div class="col ${team}"><h3>${team.toUpperCase()}<b>${game.match.score[team]}</b></h3><table><tr><th>SOLDIER</th><th>K</th><th>D</th><th>SCORE</th></tr>${rows(team)}</table></div>`;
    this.$('endboard').innerHTML = col('blue') + col('red');
    this.screen('end');
  }
}
