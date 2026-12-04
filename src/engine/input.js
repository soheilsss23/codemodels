// Keyboard / mouse state with pointer lock. `hit()` reports presses of the current frame only.
// When the browser refuses pointer lock (embedded frame, lock requested too soon after Esc) the
// input falls back to "free" mode: the view follows the unlocked cursor and Esc pauses the game.
export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.pressed = new Set();
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.buttons = 0;
    this.wheel = 0;
    this.locked = false;
    this.free = false;
    this.touch = false; // set by TouchControls: pointer lock is meaningless on touch devices
    this.onLockChange = null;
    this._hadLock = false;
    this._retry = 0;
    this._pending = false;
    this._lastFail = -1e9;

    addEventListener('keydown', (e) => {
      if (!e.repeat) this.pressed.add(e.code);
      this.keys.add(e.code);
      if (this.active && (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow') || e.code === 'KeyQ' || e.code === 'KeyE')) e.preventDefault();
      if (e.code === 'Escape') {
        if (this.locked) this.unlock();
        else if (this.free) this._setFree(false);
      }
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => {
      this.keys.clear();
      this.buttons = 0;
      if (this.free) this._setFree(false);
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.active) return;
      this.mouseDX += e.movementX || 0;
      this.mouseDY += e.movementY || 0;
    });
    canvas.addEventListener('mousedown', (e) => {
      if (!this.active) return;
      if (this.free) this.lock(); // try to upgrade to a real pointer lock
      this.buttons |= 1 << e.button;
      this.pressed.add('Mouse' + e.button);
    });
    addEventListener('mouseup', (e) => {
      this.buttons &= ~(1 << e.button);
    });
    addEventListener(
      'wheel',
      (e) => {
        if (this.active) this.wheel += Math.sign(e.deltaY);
      },
      { passive: true },
    );
    addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', () => {
      const was = this.locked;
      this.locked = document.pointerLockElement === canvas;
      if (this.locked) {
        this._hadLock = true;
        this._retry = 0;
        this._pending = false;
        this.free = false;
        canvas.style.cursor = '';
      } else if (was) {
        this.keys.clear();
        this.buttons = 0;
      }
      if (this.onLockChange && (was || this.locked)) this.onLockChange(this.locked || this.free);
    });
    document.addEventListener('pointerlockerror', () => this._fail());
  }

  /** True while the game receives mouse input (real pointer lock or the free-cursor fallback). */
  get active() {
    return this.locked || this.free;
  }

  down(code) {
    return this.keys.has(code);
  }

  hit(code) {
    return this.pressed.has(code);
  }

  get fire() {
    return (this.buttons & 1) !== 0;
  }

  get ads() {
    return (this.buttons & 4) !== 0;
  }

  endFrame() {
    this.pressed.clear();
    this.mouseDX = 0;
    this.mouseDY = 0;
    this.wheel = 0;
  }

  _setFree(v) {
    if (this.free === v) return;
    this.free = v;
    this.canvas.style.cursor = v ? 'none' : '';
    if (!v) {
      this.keys.clear();
      this.buttons = 0;
    }
    if (this.onLockChange) this.onLockChange(this.locked || this.free);
  }

  _fail() {
    const now = performance.now();
    if (now - this._lastFail < 80) return; // promise rejection and pointerlockerror for the same request
    this._lastFail = now;
    // Browsers refuse a new lock for about a second after Esc: retry once inside the user-activation window.
    if (this._hadLock && this._retry++ < 1) {
      setTimeout(() => {
        if (!this.locked) this._request();
      }, 1100);
      return;
    }
    this._setFree(true);
  }

  _request() {
    if (this._pending || this.locked) return;
    this._pending = true;
    let p;
    try {
      p = this.canvas.requestPointerLock && this.canvas.requestPointerLock();
    } catch {
      this._pending = false;
      this._fail();
      return;
    }
    if (p && p.then) {
      p.then(
        () => {
          this._pending = false;
        },
        () => {
          this._pending = false;
          this._fail();
        },
      );
    } else setTimeout(() => (this._pending = false), 400); // older API: no promise, rely on the events
  }

  lock() {
    if (this.touch) {
      // no pointer lock on touch devices — the free-cursor path keeps `active` true so the
      // touch layer can drive input, while touch look writes mouseDX directly
      this._retry = 0;
      this._setFree(true);
      return;
    }
    this._retry = 0;
    this._request();
  }

  unlock() {
    if (this.touch) {
      this._setFree(false);
      return;
    }
    if (document.pointerLockElement) document.exitPointerLock();
    else this._setFree(false);
  }
}
