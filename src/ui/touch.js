// Touch controls, Call-of-Duty-Mobile style: a floating left joystick for movement, a right-side
// drag area for looking, and a cluster of thumb buttons (fire, ADS, jump, crouch, reload, sprint,
// weapon swap, pause). Active on coarse-pointer devices, or forced with ?touch=1 / disabled with
// ?touch=0. Everything writes straight into the existing Input state (keys / buttons / pressed /
// mouseDX), so the game code does not know it is being touched.

export function isTouchPreferred() {
  const p = new URLSearchParams(location.search);
  if (p.get('touch') === '1') return true;
  if (p.get('touch') === '0') return false;
  return (navigator.maxTouchPoints || 0) > 0 && matchMedia('(pointer: coarse)').matches;
}

const R = 54; // joystick knob travel radius, px (before button scale)
const DEAD = 0.25;

export class TouchControls {
  constructor(game) {
    this.g = game;
    this.active = false;
    this.leftHand = false;
    this.joy = { id: -1, sx: 0, sy: 0, x: 0, y: 0 };
    this.look = { id: -1, x: 0, y: 0 };
    this._keys = new Set(); // movement keys currently held by the stick
    this._toggles = { ads: false, crouch: false, sprint: false };
    if (!isTouchPreferred()) return;
    this.active = true;
    game.input.touch = true;
    document.body.classList.add('touch-mode');
    this._build();
    this.apply(game.settings);
    this.setVisible(false);
  }

  // ------------------------------------------------------------------ DOM
  _build() {
    const el = document.createElement('div');
    el.id = 'tcontrols';
    el.innerHTML = `
      <div id="tlook">
        <div id="tjoy"><i class="base"></i><i class="knob"></i></div>
      </div>
      <div class="tbtn t-fire" data-b="fire">FIRE</div>
      <div class="tbtn t-ads" data-b="ads">ADS</div>
      <div class="tbtn t-jump" data-b="jump">JUMP</div>
      <div class="tbtn t-crouch" data-b="crouch">CROUCH</div>
      <div class="tbtn t-reload" data-b="reload">RELOAD</div>
      <div class="tbtn t-sprint" data-b="sprint">SPRINT</div>
      <div class="tbtn t-switch" data-b="switch">SWAP</div>
      <div class="tbtn t-pause" data-b="pause">II</div>
      <div class="t-rotate"><b>ROTATE YOUR DEVICE</b><span>landscape only</span></div>`;
    this.g.ui.appendChild(el);
    this.el = el;
    this.lookEl = el.querySelector('#tlook');
    this.joyEl = el.querySelector('#tjoy');
    this.knob = this.joyEl.querySelector('.knob');
    this.btn = {};
    for (const b of el.querySelectorAll('.tbtn')) this.btn[b.dataset.b] = b;

    // look + joystick layer
    this.lookEl.addEventListener('pointerdown', (e) => this._down(e));
    this.lookEl.addEventListener('pointermove', (e) => this._move(e));
    this.lookEl.addEventListener('pointerup', (e) => this._up(e));
    this.lookEl.addEventListener('pointercancel', (e) => this._up(e));

    // buttons
    this._bind('fire', {
      down: () => (this.g.input.buttons |= 1),
      up: () => (this.g.input.buttons &= ~1),
    });
    this._bind('ads', {
      toggle: true,
      down: () => this._toggle('ads', () => (this.g.input.buttons ^= 4)),
    });
    this._bind('jump', { down: () => this._jump() });
    this._bind('crouch', {
      toggle: true,
      down: () =>
        this._toggle('crouch', () => {
          this._hold('KeyC', this._toggles.crouch);
          if (this._toggles.crouch) this.g.input.pressed.add('KeyC'); // slide if sprinting
        }),
    });
    this._bind('reload', { down: () => this.g.input.pressed.add('KeyR') });
    this._bind('sprint', {
      toggle: true,
      down: () => this._toggle('sprint', () => this._hold('ShiftLeft', this._toggles.sprint)),
    });
    this._bind('switch', { down: () => this._switch() });
    this._bind('pause', { down: () => this.g.pause() });
    for (const b of Object.values(this.btn)) b.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  _bind(name, { down, up, toggle }) {
    const el = this.btn[name];
    el.addEventListener('pointerdown', (e) => {
      if (!this._go()) return;
      e.preventDefault();
      e.stopPropagation();
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* synthetic events */
      }
      el.classList.add('on');
      if (down) down();
    });
    const end = () => {
      // toggle buttons own their highlight (set by _toggle); hold/tap buttons release it here
      if (toggle) return;
      if (!el.classList.contains('on')) return;
      el.classList.remove('on');
      if (up) up();
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('lostpointercapture', end);
  }

  _go() {
    return this.active && this.g.state === 'playing';
  }

  // ------------------------------------------------------------------ actions
  _toggle(name, fn) {
    this._toggles[name] = !this._toggles[name];
    fn();
    this.btn[name].classList.toggle('on', this._toggles[name]);
  }

  _hold(code, on) {
    if (on) this.g.input.keys.add(code);
    else this.g.input.keys.delete(code);
  }

  _jump() {
    this.g.input.pressed.add('Space');
    if (this._toggles.crouch) {
      // jumping stands you up
      this._toggles.crouch = false;
      this._hold('KeyC', false);
      this.btn.crouch.classList.remove('on');
    }
  }

  _switch() {
    const cur = this.g.arsenal ? this.g.arsenal.cur : 0;
    this.g.input.pressed.add(cur === 0 ? 'Digit2' : 'Digit1');
  }

  // ------------------------------------------------------------------ joystick + look
  _down(e) {
    if (!this._go()) return;
    e.preventDefault();
    try {
      this.lookEl.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic */
    }
    const stickSide = this.leftHand ? e.clientX > innerWidth / 2 : e.clientX < innerWidth / 2;
    if (stickSide && this.joy.id < 0) {
      this.joy.id = e.pointerId;
      this.joy.sx = e.clientX;
      this.joy.sy = e.clientY;
      this._positionJoy(e.clientX, e.clientY);
      this.joyEl.classList.add('on');
      this._applyJoy(0, 0);
    } else if (!stickSide && this.look.id < 0) {
      this.look.id = e.pointerId;
      this.look.x = e.clientX;
      this.look.y = e.clientY;
    }
  }

  _positionJoy(x, y) {
    const fixed = this.g.settings.tJoy === 'fixed';
    const r = this.lookEl.getBoundingClientRect();
    let ax;
    let ay;
    if (fixed) {
      const pad = 16 + R;
      ax = this.leftHand ? r.right - pad : r.left + pad;
      ay = r.bottom - pad;
    } else {
      ax = x;
      ay = y;
    }
    this.joyEl.style.left = ax - r.left + 'px';
    this.joyEl.style.top = ay - r.top + 'px';
    this.joy.fx = ax;
    this.joy.fy = ay;
  }

  _move(e) {
    if (!this._go()) return;
    if (e.pointerId === this.joy.id) {
      const fixed = this.g.settings.tJoy === 'fixed';
      const dx = e.clientX - (fixed ? this.joy.fx : this.joy.sx);
      const dy = e.clientY - (fixed ? this.joy.fy : this.joy.sy);
      const r = R * (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tscale')) || 1);
      const len = Math.hypot(dx, dy);
      const cl = len > r ? r / len : 1;
      this.knob.style.transform = `translate(${(dx * cl).toFixed(1)}px, ${(dy * cl).toFixed(1)}px)`;
      this._applyJoy(dx / r, dy / r);
    } else if (e.pointerId === this.look.id) {
      const dx = e.clientX - this.look.x;
      const dy = e.clientY - this.look.y;
      this.look.x = e.clientX;
      this.look.y = e.clientY;
      const s = this.g.input.ads ? this.g.settings.tAdsSens : this.g.settings.tSens;
      this.g.input.mouseDX += dx * s;
      this.g.input.mouseDY += dy * s;
    }
  }

  _up(e) {
    if (e.pointerId === this.joy.id) {
      this.joy.id = -1;
      this.joyEl.classList.remove('on');
      this.knob.style.transform = 'translate(0px, 0px)';
      this._applyJoy(0, 0);
    }
    if (e.pointerId === this.look.id) this.look.id = -1;
  }

  _applyJoy(nx, ny) {
    const mag = Math.hypot(nx, ny);
    const zone = (code, on) => {
      if (on === this._keys.has(code)) return;
      if (on) {
        this._keys.add(code);
        this.g.input.keys.add(code);
      } else {
        this._keys.delete(code);
        this.g.input.keys.delete(code);
      }
    };
    if (mag < DEAD) {
      zone('KeyW', false);
      zone('KeyS', false);
      zone('KeyA', false);
      zone('KeyD', false);
      return;
    }
    zone('KeyW', ny < -DEAD);
    zone('KeyS', ny > DEAD);
    zone('KeyA', nx < -DEAD);
    zone('KeyD', nx > DEAD);
  }

  // ------------------------------------------------------------------ plumbing
  setVisible(v) {
    if (this.active) this.el.style.display = v ? 'block' : 'none';
  }

  apply(s) {
    if (!this.active) return;
    const st = document.documentElement.style;
    st.setProperty('--tscale', String(s.tBtnScale || 1));
    st.setProperty('--talpha', String(s.tAlpha ?? 0.65));
    this.leftHand = s.tHand === 'left';
    this.el.classList.toggle('t-left', this.leftHand);
    // settings may have changed while a stick was held — resync toggles with reality
    const inp = this.g.input;
    this._toggles.ads = (inp.buttons & 4) !== 0;
    this.btn.ads.classList.toggle('on', this._toggles.ads);
  }

  /** Release everything when the match ends or the game loses focus. */
  clear() {
    if (!this.active) return;
    this.g.input.buttons &= ~5; // fire + ads
    for (const k of this._keys) this.g.input.keys.delete(k);
    this._keys.clear();
    this._hold('ShiftLeft', false);
    this._hold('KeyC', false);
    this._toggles = { ads: false, crouch: false, sprint: false };
    for (const n of ['ads', 'crouch', 'sprint']) this.btn[n].classList.remove('on');
    if (this.joy.id >= 0) this._up({ pointerId: this.joy.id });
    if (this.look.id >= 0) this.look.id = -1;
  }
}
