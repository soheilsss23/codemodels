// Procedural audio: every sound is synthesised into AudioBuffers at start-up (filtered noise, sine
// sweeps, envelopes), then played back with distance attenuation, low-pass by distance / occlusion
// and a generated convolution reverb. No audio files.
const SR = 44100;
const TAU = Math.PI * 2;

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Filtered noise burst. o: {amp, attack, decay, lp, hp, bp:[f0,f1,q], len} */
function nz(out, r, o) {
  const n = Math.floor((o.len || o.decay * 5) * SR);
  const start = Math.floor((o.at || 0) * SR);
  let low = 0;
  let band = 0;
  const q = o.q || 0.9;
  const lp = o.lp ? 1 - Math.exp((-TAU * o.lp) / SR) : 0;
  let hpState = 0;
  const hp = o.hp ? 1 - Math.exp((-TAU * o.hp) / SR) : 0;
  for (let i = 0; i < n && start + i < out.length; i++) {
    const t = i / SR;
    const env = Math.min(1, t / (o.attack || 0.0005)) * Math.exp(-t / o.decay);
    let x = r() * 2 - 1;
    if (o.bp) {
      const f = o.bp[0] + (o.bp[1] - o.bp[0]) * Math.min(1, t / (o.len || o.decay * 3));
      const fc = 2 * Math.sin((Math.PI * Math.min(f, SR / 6.5)) / SR);
      low += fc * band;
      const high = x - low - (1 / q) * band;
      band += fc * high;
      x = band;
    }
    if (lp) {
      low = lp > 0 ? low + lp * (x - low) : x;
      x = low;
    }
    if (hp) {
      hpState += hp * (x - hpState);
      x -= hpState;
    }
    out[start + i] += x * env * (o.amp || 1);
  }
}

/** Sine (or soft-saw) sweep with exponential decay. o: {f0, f1, amp, decay, at, len, saw, vib} */
function tone(out, o) {
  const n = Math.floor((o.len || o.decay * 5) * SR);
  const start = Math.floor((o.at || 0) * SR);
  let ph = 0;
  for (let i = 0; i < n && start + i < out.length; i++) {
    const t = i / SR;
    const k = Math.min(1, t / (o.len || o.decay * 3));
    let f = o.f0 * Math.pow(o.f1 / o.f0, k);
    if (o.vib) f *= 1 + Math.sin(t * TAU * o.vib) * 0.03;
    ph += (TAU * f) / SR;
    let s = Math.sin(ph);
    if (o.saw) s = s * 0.6 + ((ph / TAU) % 1) * 0.4 - 0.2;
    out[start + i] += s * Math.min(1, t / (o.attack || 0.001)) * Math.exp(-t / o.decay) * (o.amp || 1);
  }
}

function finish(out, drive = 0, norm = 0.9, fade = 0.004) {
  let peak = 0;
  for (let i = 0; i < out.length; i++) {
    if (drive) out[i] = Math.tanh(out[i] * drive);
    const a = Math.abs(out[i]);
    if (a > peak) peak = a;
  }
  const k = peak > 0 ? norm / peak : 1;
  const f = Math.floor(fade * SR);
  for (let i = 0; i < out.length; i++) {
    out[i] *= k;
    if (i > out.length - f) out[i] *= (out.length - i) / f;
  }
  return out;
}
const buf = (sec) => new Float32Array(Math.floor(sec * SR));

function gunshot(seed, p) {
  const r = rng(seed);
  const o = buf(p.len);
  nz(o, r, { amp: p.crack, hp: p.crackHp, decay: p.crackD, len: p.crackD * 6 });
  nz(o, r, { amp: p.body, bp: [p.bodyF0, p.bodyF1, 0.8], decay: p.bodyD, len: p.bodyD * 6 });
  tone(o, { f0: p.thF0, f1: p.thF1, amp: p.thump, decay: p.thD, len: p.thD * 6 });
  nz(o, r, { amp: p.tail, lp: 1400, decay: p.tailD, len: p.len });
  return finish(o, p.drive || 2.4, 0.92);
}

const RECIPES = {
  ar: (s) => gunshot(s, { len: 0.7, crack: 0.9, crackHp: 2600, crackD: 0.03, body: 1.0, bodyF0: 1900, bodyF1: 520, bodyD: 0.085, thump: 1.0, thF0: 160, thF1: 46, thD: 0.085, tail: 0.3, tailD: 0.16 }),
  smg: (s) => gunshot(s, { len: 0.45, crack: 1.0, crackHp: 3200, crackD: 0.02, body: 0.8, bodyF0: 2300, bodyF1: 900, bodyD: 0.05, thump: 0.7, thF0: 200, thF1: 75, thD: 0.05, tail: 0.22, tailD: 0.1 }),
  shotgun: (s) => gunshot(s, { len: 1.1, crack: 0.7, crackHp: 1800, crackD: 0.05, body: 1.2, bodyF0: 1100, bodyF1: 280, bodyD: 0.16, thump: 1.3, thF0: 120, thF1: 34, thD: 0.17, tail: 0.5, tailD: 0.26, drive: 3.2 }),
  sniper: (s) => gunshot(s, { len: 1.6, crack: 1.1, crackHp: 2100, crackD: 0.04, body: 1.1, bodyF0: 1500, bodyF1: 300, bodyD: 0.14, thump: 1.3, thF0: 135, thF1: 30, thD: 0.2, tail: 0.6, tailD: 0.42, drive: 3 }),
  pistol: (s) => gunshot(s, { len: 0.5, crack: 1.0, crackHp: 2900, crackD: 0.024, body: 0.85, bodyF0: 1700, bodyF1: 700, bodyD: 0.06, thump: 0.8, thF0: 180, thF1: 62, thD: 0.06, tail: 0.25, tailD: 0.12 }),
  step: (s) => {
    const r = rng(s);
    const o = buf(0.16);
    nz(o, r, { amp: 0.9, lp: 700 + r() * 300, decay: 0.035 });
    nz(o, r, { amp: 0.3, bp: [2200 + r() * 900, 1500, 1.5], decay: 0.02 });
    tone(o, { f0: 110, f1: 60, amp: 0.5, decay: 0.03 });
    return finish(o, 0, 0.8);
  },
  step_sand: (s) => {
    const r = rng(s);
    const o = buf(0.2);
    nz(o, r, { amp: 1, bp: [1300 + r() * 600, 800, 0.7], decay: 0.05, attack: 0.008 });
    return finish(o, 0, 0.7);
  },
  jump: (s) => {
    const o = buf(0.2);
    nz(o, rng(s), { amp: 0.8, lp: 900, decay: 0.05, attack: 0.01 });
    return finish(o, 0, 0.5);
  },
  land: (s) => {
    const o = buf(0.3);
    nz(o, rng(s), { amp: 1, lp: 600, decay: 0.06 });
    tone(o, { f0: 95, f1: 45, amp: 1, decay: 0.07 });
    return finish(o, 1.5, 0.85);
  },
  slide: (s) => {
    const o = buf(0.8);
    nz(o, rng(s), { amp: 1, bp: [1400, 500, 0.6], decay: 0.3, attack: 0.04, len: 0.8 });
    return finish(o, 0, 0.7);
  },
  mantle: (s) => {
    const o = buf(0.4);
    nz(o, rng(s), { amp: 1, lp: 1100, decay: 0.1, attack: 0.04 });
    tone(o, { f0: 120, f1: 70, amp: 0.6, decay: 0.06, at: 0.1 });
    return finish(o, 0, 0.6);
  },
  magout: (s) => {
    const o = buf(0.3);
    const r = rng(s);
    nz(o, r, { amp: 1, hp: 2200, decay: 0.012 });
    tone(o, { f0: 340, f1: 190, amp: 0.7, decay: 0.035 });
    nz(o, r, { amp: 0.5, bp: [3200, 2000, 1.2], decay: 0.05, at: 0.04 });
    return finish(o, 0, 0.7);
  },
  magin: (s) => {
    const o = buf(0.3);
    const r = rng(s);
    tone(o, { f0: 250, f1: 150, amp: 0.9, decay: 0.04 });
    nz(o, r, { amp: 1, hp: 2400, decay: 0.012, at: 0.045 });
    tone(o, { f0: 1900, f1: 1500, amp: 0.25, decay: 0.03, at: 0.045 });
    return finish(o, 0, 0.75);
  },
  bolt: (s) => {
    const o = buf(0.4);
    const r = rng(s);
    for (const at of [0, 0.13]) {
      nz(o, r, { amp: 1, hp: 2000, decay: 0.014, at });
      tone(o, { f0: 2100, f1: 1700, amp: 0.3, decay: 0.04, at });
      tone(o, { f0: 3300, f1: 2900, amp: 0.18, decay: 0.03, at });
    }
    nz(o, r, { amp: 0.5, bp: [2600, 1500, 1], decay: 0.04, at: 0.02 });
    return finish(o, 0, 0.75);
  },
  pump: (s) => {
    const o = buf(0.4);
    const r = rng(s);
    nz(o, r, { amp: 1, bp: [1500, 700, 1], decay: 0.04, at: 0 });
    nz(o, r, { amp: 1, hp: 1800, decay: 0.015, at: 0.1 });
    nz(o, r, { amp: 0.9, bp: [900, 1500, 1], decay: 0.04, at: 0.16 });
    nz(o, r, { amp: 1, hp: 2000, decay: 0.015, at: 0.27 });
    return finish(o, 0, 0.8);
  },
  shell: (s) => {
    const o = buf(0.2);
    nz(o, rng(s), { amp: 1, hp: 1900, decay: 0.012 });
    tone(o, { f0: 420, f1: 260, amp: 0.6, decay: 0.03 });
    return finish(o, 0, 0.6);
  },
  dry: (s) => {
    const o = buf(0.1);
    nz(o, rng(s), { amp: 1, hp: 2600, decay: 0.008 });
    tone(o, { f0: 1400, f1: 1100, amp: 0.3, decay: 0.015 });
    return finish(o, 0, 0.5);
  },
  draw: (s) => {
    const o = buf(0.3);
    const r = rng(s);
    nz(o, r, { amp: 0.8, bp: [1800, 2600, 0.7], decay: 0.07, attack: 0.03 });
    nz(o, r, { amp: 0.8, hp: 2200, decay: 0.012, at: 0.16 });
    return finish(o, 0, 0.5);
  },
  imp_concrete: (s) => {
    const o = buf(0.2);
    const r = rng(s);
    nz(o, r, { amp: 1, bp: [3200 + r() * 800, 1800, 1], decay: 0.02 });
    nz(o, r, { amp: 0.7, lp: 900, decay: 0.04 });
    return finish(o, 0, 0.7);
  },
  imp_metal: (s) => {
    const o = buf(0.4);
    const r = rng(s);
    const f = 1500 + r() * 700;
    tone(o, { f0: f, f1: f * 0.97, amp: 0.7, decay: 0.09 });
    tone(o, { f0: f * 1.62, f1: f * 1.6, amp: 0.5, decay: 0.07 });
    tone(o, { f0: f * 2.41, f1: f * 2.38, amp: 0.3, decay: 0.05 });
    nz(o, r, { amp: 0.8, hp: 2500, decay: 0.01 });
    return finish(o, 0, 0.7);
  },
  imp_wood: (s) => {
    const o = buf(0.2);
    tone(o, { f0: 520 + rng(s)() * 150, f1: 280, amp: 1, decay: 0.035 });
    nz(o, rng(s + 1), { amp: 0.6, lp: 1600, decay: 0.03 });
    return finish(o, 0, 0.7);
  },
  imp_flesh: (s) => {
    const o = buf(0.2);
    nz(o, rng(s), { amp: 1, lp: 520, decay: 0.045 });
    tone(o, { f0: 170, f1: 80, amp: 0.7, decay: 0.04 });
    return finish(o, 1.5, 0.75);
  },
  imp_sand: (s) => {
    const o = buf(0.25);
    nz(o, rng(s), { amp: 1, lp: 2200, decay: 0.06, attack: 0.004 });
    return finish(o, 0, 0.6);
  },
  whiz: (s) => {
    const o = buf(0.26);
    nz(o, rng(s), { amp: 1, bp: [3400 + rng(s)() * 800, 900, 5], decay: 0.09, attack: 0.03, len: 0.24 });
    return finish(o, 0, 0.7);
  },
  ricochet: (s) => {
    const o = buf(0.5);
    tone(o, { f0: 2700 + rng(s)() * 600, f1: 900, amp: 1, decay: 0.16, vib: 28 });
    return finish(o, 0, 0.5);
  },
  explosion: (s) => {
    const o = buf(2.6);
    const r = rng(s);
    nz(o, r, { amp: 1, hp: 1500, decay: 0.05 });
    nz(o, r, { amp: 1.4, bp: [900, 120, 0.6], decay: 0.5, len: 2.4 });
    tone(o, { f0: 95, f1: 24, amp: 1.6, decay: 0.5, len: 2.4 });
    return finish(o, 3, 0.95, 0.05);
  },
  nade_bounce: (s) => {
    const o = buf(0.2);
    tone(o, { f0: 1500, f1: 1400, amp: 0.8, decay: 0.035 });
    tone(o, { f0: 2350, f1: 2250, amp: 0.5, decay: 0.025 });
    nz(o, rng(s), { amp: 0.6, lp: 900, decay: 0.03 });
    return finish(o, 0, 0.6);
  },
  pin: (s) => {
    const o = buf(0.3);
    nz(o, rng(s), { amp: 1, hp: 3000, decay: 0.01 });
    tone(o, { f0: 3100, f1: 2800, amp: 0.5, decay: 0.06, at: 0.02 });
    return finish(o, 0, 0.5);
  },
  hitmarker: (s) => {
    const o = buf(0.09);
    tone(o, { f0: 1900, f1: 1700, amp: 1, decay: 0.014 });
    tone(o, { f0: 2700, f1: 2500, amp: 0.8, decay: 0.02, at: 0.012 });
    return finish(o, 0, 0.6);
  },
  headshot: (s) => {
    const o = buf(0.3);
    tone(o, { f0: 3100, f1: 3050, amp: 1, decay: 0.07 });
    tone(o, { f0: 4650, f1: 4600, amp: 0.6, decay: 0.05 });
    return finish(o, 0, 0.55);
  },
  kill: (s) => {
    const o = buf(0.4);
    tone(o, { f0: 210, f1: 80, amp: 1, decay: 0.08 });
    tone(o, { f0: 880, f1: 870, amp: 0.5, decay: 0.12, at: 0.03 });
    return finish(o, 0, 0.6);
  },
  hurt: (s) => {
    const o = buf(0.25);
    nz(o, rng(s), { amp: 1, lp: 700, decay: 0.06 });
    tone(o, { f0: 130, f1: 70, amp: 0.9, decay: 0.07 });
    return finish(o, 2, 0.7);
  },
  death: (s) => {
    const o = buf(1.4);
    tone(o, { f0: 190, f1: 38, amp: 1, decay: 0.5, len: 1.3 });
    nz(o, rng(s), { amp: 0.4, lp: 500, decay: 0.4 });
    return finish(o, 0, 0.7, 0.1);
  },
  heartbeat: (s) => {
    const o = buf(0.5);
    tone(o, { f0: 62, f1: 40, amp: 1, decay: 0.06 });
    tone(o, { f0: 56, f1: 38, amp: 0.8, decay: 0.06, at: 0.17 });
    return finish(o, 0, 0.9);
  },
  ui_hover: (s) => {
    const o = buf(0.05);
    tone(o, { f0: 1500, f1: 1450, amp: 1, decay: 0.012 });
    return finish(o, 0, 0.25);
  },
  ui_click: (s) => {
    const o = buf(0.15);
    tone(o, { f0: 900, f1: 1350, amp: 1, decay: 0.03 });
    nz(o, rng(s), { amp: 0.5, hp: 2500, decay: 0.008 });
    return finish(o, 0, 0.45);
  },
  medal: (s) => {
    const o = buf(0.5);
    tone(o, { f0: 660, f1: 655, amp: 1, decay: 0.09 });
    tone(o, { f0: 990, f1: 985, amp: 1, decay: 0.16, at: 0.09 });
    return finish(o, 0, 0.5);
  },
  spawn: (s) => {
    const o = buf(0.6);
    nz(o, rng(s), { amp: 1, bp: [500, 2400, 1.2], decay: 0.2, attack: 0.1, len: 0.55 });
    return finish(o, 0, 0.4);
  },
  match_start: (s) => {
    const o = buf(2.2);
    for (const [f, at] of [[110, 0], [165, 0.12], [220, 0.24], [330, 0.4]]) tone(o, { f0: f, f1: f, amp: 0.6, decay: 0.7, saw: true, attack: 0.03, at, len: 1.7 });
    return finish(o, 1.2, 0.6, 0.2);
  },
  victory: (s) => {
    const o = buf(2.4);
    [262, 330, 392, 523].forEach((f, i) => tone(o, { f0: f, f1: f, amp: 0.7, decay: 0.6, saw: true, attack: 0.02, at: i * 0.16, len: 1.8 }));
    return finish(o, 1.2, 0.6, 0.2);
  },
  defeat: (s) => {
    const o = buf(2.4);
    [330, 262, 220, 165].forEach((f, i) => tone(o, { f0: f, f1: f * 0.98, amp: 0.7, decay: 0.6, saw: true, attack: 0.02, at: i * 0.22, len: 1.8 }));
    return finish(o, 1.2, 0.6, 0.2);
  },
  // soldier voices: a short grunt when he is hit, a longer cry when he goes down
  grunt: (s) => {
    const r = rng(s);
    const j = r();
    const o = buf(0.38);
    const f0 = 118 + j * 60;
    tone(o, { f0, f1: f0 * 0.6, amp: 1, decay: 0.13, saw: true, attack: 0.015, len: 0.34 });
    tone(o, { f0: f0 * 2.02, f1: f0 * 1.2, amp: 0.2, decay: 0.08, attack: 0.02, len: 0.24 });
    nz(o, r, { amp: 0.3, bp: [900 + j * 200, 620, 1.2], q: 1.3, decay: 0.1, attack: 0.012, len: 0.3 });
    return finish(o, 1.4, 0.78);
  },
  cry: (s) => {
    const r = rng(s);
    const j = r();
    const o = buf(1.15);
    const f0 = 140 + j * 50;
    tone(o, { f0, f1: f0 * 0.36, amp: 1, decay: 0.4, saw: true, attack: 0.02, len: 1.05 });
    tone(o, { f0: f0 * 2.01, f1: f0 * 0.75, amp: 0.17, decay: 0.24, attack: 0.03, len: 0.7 });
    nz(o, r, { amp: 0.34, bp: [1000, 650, 1.1], q: 1.1, decay: 0.3, attack: 0.02, len: 0.9 });
    return finish(o, 1.3, 0.8, 0.12);
  },
};
const VARIANTS = { ar: 3, smg: 3, shotgun: 2, sniper: 2, pistol: 3, step: 5, step_sand: 5, imp_concrete: 3, imp_metal: 3, imp_wood: 3, imp_flesh: 3, imp_sand: 2, whiz: 3, ricochet: 2, nade_bounce: 2, grunt: 3, cry: 2 };

function windLoop() {
  const len = 8;
  const o = buf(len);
  const r = rng(77);
  let low = 0;
  let low2 = 0;
  const a = 1 - Math.exp((-TAU * 320) / SR);
  for (let i = 0; i < o.length; i++) {
    const t = i / SR;
    low += a * (r() * 2 - 1 - low);
    low2 += a * (low - low2);
    const gust = 0.55 + 0.3 * Math.sin((t / len) * TAU) + 0.15 * Math.sin((t / len) * TAU * 3 + 1);
    o[i] = low2 * gust * 6;
  }
  const x = SR * 0.5;
  for (let i = 0; i < x; i++) {
    const k = i / x;
    o[i] = o[i] * k + o[o.length - x + i] * (1 - k);
  }
  return finish(o.subarray(0, o.length - x), 0, 0.5, 0.01);
}

/**
 * Au1: how walled-in the listener is, 0 (open street) .. 1 (alley or room). Eight horizontal rays of
 * 6 m from ear height: walls on two opposite sides (an alley) read ~0.25, four or more (a room) ~0.75+.
 */
export function enclosure(world, x, y, z) {
  let n = 0;
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * TAU;
    if (world.raycast(x, y, z, Math.cos(a), 0, Math.sin(a), 6, null)) n++;
  }
  const f = n / 8;
  return Math.min(1, Math.max(0, (f - 0.125) / 0.5));
}

/** Au1 wind shifts: a slow gust level (multiplier around 1) and a slow drift of the wind across the stereo field. */
export function windShape(t) {
  return {
    gain: 0.8 + 0.2 * Math.sin(t * 0.07) + 0.1 * Math.sin(t * 0.19 + 1.3),
    pan: clampPan(0.5 * Math.sin(t * 0.031 + 0.4) + 0.2 * Math.sin(t * 0.11)),
  };
}
const clampPan = (v) => Math.max(-1, Math.min(1, v));

/** Au2: a shot's sound takes distance / 343 m/s to arrive, capped at 1.5 s. */
export function soundDelay(dist) {
  return Math.min(1.5, Math.max(0, dist) / 343);
}

/**
 * Au2: how much of a sound is cut off between a and b, 0 (clear) .. 1 (fully behind cover). Three
 * parallel rays at low, mid and head height: a low wall clips one, a full wall clips all three.
 */
export function occlusionLevel(world, ax, ay, az, bx, by, bz) {
  let n = 0;
  for (const h of [0, 0.5, 1.0]) if (world.blocked(ax, ay + h, az, bx, by + h, bz)) n++;
  return n / 3;
}

/** Au2: the lowpass a sound gets when cut off by oc (0..1): from its base frequency down to 650 Hz. */
export function muffleFreq(base, oc) {
  return base * (1 - oc) + 650 * oc;
}

// Au1 distant battle bed: far-off shots and the odd thud, from the existing sample set
const BED_SHOTS = ['ar', 'smg', 'sniper', 'shotgun'];

export class AudioSys {
  constructor() {
    this.ctx = null;
    this.buffers = {};
    this.volume = 0.8;
    this.active = 0;
    this.lx = 0;
    this.ly = 0;
    this.lz = 0;
    this.loops = {};
    this.clock = 0; // Au1: time for the wind shifts
    this.enc = 0; // Au1: how walled-in the listener is, smoothed (see enclosure())
    this.encTarget = 0;
    this.encT = 0;
    this.bed = false; // Au1: the battle bed plays only during a match
    this.bedT = 1;
    this.revBase = 0.55;
  }

  /** Must be called from a user gesture. */
  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 12;
    comp.ratio.value = 5;
    comp.attack.value = 0.002;
    comp.release.value = 0.18;
    this.sfx = ctx.createGain();
    this.sfx.connect(comp);
    comp.connect(this.master);
    this.master.connect(ctx.destination);
    // generated impulse response: decaying low-passed noise
    const ir = ctx.createBuffer(2, SR * 1.5, SR);
    const r = rng(1234);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / SR;
        lp += 0.22 * (r() * 2 - 1 - lp);
        d[i] = lp * Math.exp(-t / 0.34) * (t < 0.004 ? t / 0.004 : 1);
      }
    }
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = ir;
    const rg = ctx.createGain();
    rg.gain.value = 0.55;
    this.reverb.connect(rg);
    rg.connect(comp);
    for (const name of Object.keys(RECIPES)) {
      const n = VARIANTS[name] || 1;
      this.buffers[name] = [];
      for (let i = 0; i < n; i++) {
        const data = RECIPES[name](name.length * 131 + i * 17 + 5);
        const b = ctx.createBuffer(1, data.length, SR);
        b.copyToChannel(data, 0);
        this.buffers[name].push(b);
      }
    }
    const w = windLoop();
    const wb = ctx.createBuffer(1, w.length, SR);
    wb.copyToChannel(w, 0);
    this.buffers.wind = [wb];
    this.loop('wind', 0.5);
    // Au1: the wind goes through a stereo panner so its direction can drift
    const wl = this.loops.wind;
    wl.g.disconnect();
    this.windG = wl.g;
    this.windPan = ctx.createStereoPanner();
    wl.g.connect(this.windPan);
    this.windPan.connect(this.sfx);
    this.revGain = rg;
  }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  loop(name, volume) {
    if (!this.ctx || this.loops[name]) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffers[name][0];
    src.loop = true;
    const g = this.ctx.createGain();
    g.gain.value = volume;
    src.connect(g);
    g.connect(this.sfx);
    src.start();
    this.loops[name] = { src, g };
  }

  stopLoop(name) {
    const l = this.loops[name];
    if (!l) return;
    try {
      l.src.stop();
    } catch {
      /* already stopped */
    }
    delete this.loops[name];
  }

  /**
   * Au1 per-frame update: reverb zones from the walls around the listener, wind shifts, and the distant
   * battle bed while a match runs. Interiors and alleys get more reverb and muffle the outside fight.
   */
  update(dt, cam, world, bed) {
    this.clock += dt;
    this.bed = !!bed;
    this.encT -= dt;
    if (this.encT <= 0 && cam && world) {
      this.encT = 0.25;
      this.encTarget = enclosure(world, cam.position.x, 1.6, cam.position.z);
    }
    this.enc += (this.encTarget - this.enc) * Math.min(1, dt * 2.5);
    // the bed's timing runs regardless of the audio context; play() drops shots while it is not running
    if (this.bed) {
      this.bedT -= dt;
      if (this.bedT <= 0) {
        this.bedT = 0.8 + Math.random() * 2.2;
        this.bedShot();
      }
    }
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const w = windShape(this.clock);
    if (this.windG) this.windG.gain.setTargetAtTime(0.5 * w.gain * (1 - 0.5 * this.enc), t, 0.6);
    if (this.windPan) this.windPan.pan.setTargetAtTime(w.pan, t, 0.8);
    if (this.revGain) this.revGain.gain.setTargetAtTime(this.revBase - 0.1 + 0.4 * this.enc, t, 0.3);
  }

  /** One far-off shot (70..140 m away, low-passed, a little reverb); the interior muffles it. */
  bedShot() {
    const a = Math.random() * TAU;
    const d = 70 + Math.random() * 70;
    const thud = Math.random() < 0.08;
    const name = thud ? 'explosion' : BED_SHOTS[(Math.random() * BED_SHOTS.length) | 0];
    this.play(name, {
      pos: [this.lx + Math.cos(a) * d, 1.5 + Math.random() * 6, this.lz + Math.sin(a) * d],
      volume: (thud ? 0.1 : 0.1 + Math.random() * 0.08) * (1 - 0.6 * this.enc),
      pitch: 0.82 + Math.random() * 0.2,
      reverb: 0.5,
      lp: 900,
      ref: 30,
    });
  }

  setListener(cam) {
    if (!this.ctx) return;
    const e = cam.matrixWorld.elements;
    const L = this.ctx.listener;
    this.lx = e[12];
    this.ly = e[13];
    this.lz = e[14];
    const fx = -e[8];
    const fy = -e[9];
    const fz = -e[10];
    if (L.positionX) {
      const t = this.ctx.currentTime;
      L.positionX.setValueAtTime(e[12], t);
      L.positionY.setValueAtTime(e[13], t);
      L.positionZ.setValueAtTime(e[14], t);
      L.forwardX.setValueAtTime(fx, t);
      L.forwardY.setValueAtTime(fy, t);
      L.forwardZ.setValueAtTime(fz, t);
      L.upX.setValueAtTime(e[4], t);
      L.upY.setValueAtTime(e[5], t);
      L.upZ.setValueAtTime(e[6], t);
    } else {
      L.setPosition(e[12], e[13], e[14]);
      L.setOrientation(fx, fy, fz, e[4], e[5], e[6]);
    }
  }

  /** o: { volume, pitch, jitter, pos:[x,y,z], reverb, occluded (boolean or 0..1), lp, ref, delay } */
  play(name, o = {}) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return null;
    const list = this.buffers[name];
    if (!list) return null;
    let vol = o.volume === undefined ? 1 : o.volume;
    let d = 0;
    if (o.pos) {
      d = Math.hypot(o.pos[0] - this.lx, o.pos[1] - this.ly, o.pos[2] - this.lz);
      if (d > 150) return null;
      if (this.active > 34 && d > 30) return null;
    } else if (this.active > 48) return null;
    const src = ctx.createBufferSource();
    src.buffer = list[(Math.random() * list.length) | 0];
    src.playbackRate.value = (o.pitch || 1) * (1 + (Math.random() - 0.5) * (o.jitter === undefined ? 0.07 : o.jitter));
    const g = ctx.createGain();
    g.gain.value = vol;
    let out = g;
    if (o.pos) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      // Au2: occlusion is graded (0..1): the lowpass moves down toward 650 Hz and the level drops
      const oc = typeof o.occluded === 'number' ? Math.min(1, Math.max(0, o.occluded)) : o.occluded ? 1 : 0;
      let f = o.lp || Math.max(900, 19000 / (1 + d * 0.05));
      if (oc > 0) f = muffleFreq(f, oc);
      lp.frequency.value = f;
      if (oc > 0) g.gain.value *= 1 - 0.5 * oc;
      const p = ctx.createPanner();
      p.panningModel = 'equalpower';
      p.distanceModel = 'inverse';
      p.refDistance = o.ref || 7;
      p.rolloffFactor = 1.1;
      p.maxDistance = 300;
      if (p.positionX) {
        p.positionX.value = o.pos[0];
        p.positionY.value = o.pos[1];
        p.positionZ.value = o.pos[2];
      } else p.setPosition(o.pos[0], o.pos[1], o.pos[2]);
      src.connect(lp);
      lp.connect(g);
      g.connect(p);
      out = p;
    } else src.connect(g);
    out.connect(this.sfx);
    if (o.reverb) {
      const s = ctx.createGain();
      s.gain.value = o.reverb;
      out.connect(s);
      s.connect(this.reverb);
    }
    this.active++;
    src.onended = () => {
      this.active--;
    };
    src.start(ctx.currentTime + (o.delay || 0));
    return src;
  }
}
