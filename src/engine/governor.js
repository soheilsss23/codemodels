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
    this.cap = 0; // frame rate the display can show, once it is known
    this.lowN = 0;
    this.lowMin = 0;
    this.lowMax = 0;
    this.probe = 0;
    this.block = 90;
    this.upAt = 0;
    this.t = 0;
    this.good = 0; // consecutive seconds with clear headroom
    this.capped = false; // the display (or the machine) cannot go faster than this.cap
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
    // The target is 45 fps on a display that can show it. A display capped lower (30 Hz power saving)
    // or a machine that cannot go faster even on the lowest level is only recognised once the frame
    // rate has sat there unchanged for a few seconds; then the target drops to 80 % of that rate.
    if (fps >= 45) this.cap = Math.max(this.cap, fps);
    else if (this.level === last) {
      this.lowN = this.lowN ? this.lowN + 1 : 1;
      this.lowMin = this.lowN === 1 ? fps : Math.min(this.lowMin, fps);
      this.lowMax = this.lowN === 1 ? fps : Math.max(this.lowMax, fps);
      if (this.lowN >= 3 && this.lowMax < this.lowMin * 1.06) {
        this.cap = Math.max(this.cap, fps);
        this.capped = true;
      }
    } else this.lowN = 0;
    const target = this.cap ? Math.min(45, Math.max(24, this.cap * 0.8)) : 45;
    // clear headroom for a while (e.g. after a throttled period ended, or a display cap was just
    // recognised) shortens the cool-down that a failed probe left behind
    if (fps > 50 || (this.capped && fps >= target * 1.15)) {
      if (++this.good >= 3 && this.t < this.upAt) this.upAt = Math.min(this.upAt, this.t + 20);
    } else this.good = 0;
    if (this.probe > 0) {
      // we stepped up recently: did the frame rate hold?
      this.probe--;
      if (fps < target) {
        this.probe = 0;
        this.upAt = this.t + this.block;
        this.block = Math.min(300, this.block * 2);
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
