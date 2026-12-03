// Automatic quality: watches the real frame rate and walks a ladder of quality levels (preset + render
// scale) until the game holds a playable frame rate. It steps down quickly when frames are slow and
// probes upwards only when there is clear headroom, with a growing cool-down after a failed probe.
export class Governor {
  constructor(levels, start, onChange) {
    this.levels = levels;
    this.level = start;
    this.onChange = onChange;
    this.enabled = true;
    this.acc = 0;
    this.n = 0;
    this.wait = 3; // seconds to ignore after start-up or a change (shader compiles)
    this.peak = 0;
    this.cap = 0; // best frame rate seen so far: an estimate of the display's refresh rate
    this.probe = 0;
    this.block = 90;
    this.upAt = 0;
    this.t = 0;
  }

  set(level) {
    this.level = Math.max(0, Math.min(this.levels.length - 1, level));
    this.acc = 0;
    this.n = 0;
    this.peak = 0;
    this.wait = 1.2;
    this.onChange(this.level);
  }

  /** Call once per rendered frame with the real time since the previous frame (seconds). */
  frame(dt) {
    if (!this.enabled) return;
    if (dt > 1.5) {
      // tab switch or a long stall: not a measurement
      this.acc = 0;
      this.n = 0;
      this.wait = Math.max(this.wait, 0.6);
      return;
    }
    this.t += dt;
    if (this.wait > 0) {
      this.wait -= dt;
      return;
    }
    this.acc += dt;
    this.n++;
    if (this.acc < 1) return;
    const fps = this.n / this.acc;
    this.acc = 0;
    this.n = 0;
    const last = this.levels.length - 1;
    // aim for 45 fps on a 60 Hz or faster display, but not below 80 % of a 30 Hz (power saving) one
    this.cap = Math.max(this.cap, fps);
    const target = Math.min(45, Math.max(24, this.cap * 0.8));
    if (this.probe > 0) {
      // we stepped up recently: did the frame rate hold?
      this.probe--;
      if (fps < target) {
        this.probe = 0;
        this.upAt = this.t + this.block;
        this.block = Math.min(1800, this.block * 2);
        if (this.level < last) this.set(this.level + 1);
        return;
      }
      if (this.probe === 0) this.block = 90;
    }
    if (fps < target * 0.55 && this.level < last) {
      this.set(this.level + 2);
      return;
    }
    if (fps < target && this.level < last) {
      this.set(this.level + 1);
      return;
    }
    this.peak = Math.max(fps, this.peak * 0.99);
    if (fps > this.peak * 0.95 && this.level > 0 && this.t > this.upAt) {
      this.probe = 2;
      this.set(this.level - 1);
    }
  }
}
