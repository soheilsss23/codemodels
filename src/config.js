// Tunables: weapons, loadouts, difficulty, match rules.
export const WEAPONS = {
  ar: {
    id: 'ar', name: 'KR-7', cls: 'ASSAULT RIFLE', auto: true, rpm: 700, mag: 30, reserve: 150,
    dmg: [30, 21], range: [22, 55], head: 1.7, limb: 0.85, pellets: 1,
    spreadHip: 0.034, spreadAds: 0.0028, spreadMove: 0.02, spreadAir: 0.07, bloom: 0.005, bloomMax: 0.04,
    adsFov: 48, adsTime: 0.22, reload: 2.0, reloadEmpty: 2.5, draw: 0.5,
    kickUp: 0.0105, kickSide: 0.0045, recover: 6, kickRate: 30, recoverDelay: 0.1, move: 0.96, sound: 'ar', tracer: 0.7, shell: 0.9,
    // signed horizontal drift per shot within a burst (CoD-style climb pattern)
    pattern: [0, 0.15, 0.45, 0.8, 1, 0.85, 0.5, 0.1, -0.3, -0.7, -1, -0.8, -0.4, 0.2, 0.6, 1],
  },
  smg: {
    id: 'smg', name: 'VESPER-9', cls: 'SUBMACHINE GUN', auto: true, rpm: 900, mag: 32, reserve: 160,
    dmg: [24, 14], range: [11, 30], head: 1.5, limb: 0.9, pellets: 1,
    spreadHip: 0.026, spreadAds: 0.0045, spreadMove: 0.012, spreadAir: 0.05, bloom: 0.0035, bloomMax: 0.035,
    adsFov: 56, adsTime: 0.16, reload: 1.7, reloadEmpty: 2.1, draw: 0.4,
    kickUp: 0.0075, kickSide: 0.005, recover: 7, kickRate: 36, recoverDelay: 0.08, move: 1.0, sound: 'smg', tracer: 0.6, shell: 0.7,
    pattern: [0, 0.4, 0.9, 1, 0.5, -0.3, -0.9, -1, -0.5, 0.3, 0.9, 1],
  },
  shotgun: {
    id: 'shotgun', name: 'BREACHER 12', cls: 'SHOTGUN', auto: false, rpm: 70, mag: 7, reserve: 35,
    dmg: [19, 5], range: [7, 19], head: 1.25, limb: 0.9, pellets: 8,
    spreadHip: 0.062, spreadAds: 0.046, spreadMove: 0.01, spreadAir: 0.03, bloom: 0, bloomMax: 0,
    adsFov: 60, adsTime: 0.24, reload: 0.5, reloadEmpty: 0.5, draw: 0.55,
    kickUp: 0.06, kickSide: 0.012, recover: 5, kickRate: 44, recoverDelay: 0.14, move: 0.94, sound: 'shotgun', tracer: 0.25, shell: 1.0, pump: true, shellReload: true,
    pattern: [0, 0.3, -0.25],
  },
  sniper: {
    id: 'sniper', name: 'LONGBOW .308', cls: 'SNIPER RIFLE', auto: false, rpm: 46, mag: 5, reserve: 25,
    dmg: [125, 95], range: [70, 130], head: 2.0, limb: 0.8, pellets: 1,
    spreadHip: 0.085, spreadAds: 0.0004, spreadMove: 0.04, spreadAir: 0.12, bloom: 0, bloomMax: 0,
    adsFov: 15, adsTime: 0.36, reload: 2.7, reloadEmpty: 3.1, draw: 0.7,
    kickUp: 0.055, kickSide: 0.01, recover: 4, kickRate: 34, recoverDelay: 0.16, move: 0.88, sound: 'sniper', tracer: 1, shell: 1.2, bolt: true, scope: true,
    pattern: [0, 0.4, -0.3],
  },
  pistol: {
    id: 'pistol', name: 'P-45', cls: 'HANDGUN', auto: false, rpm: 420, mag: 12, reserve: 60,
    dmg: [36, 20], range: [14, 34], head: 1.6, limb: 0.9, pellets: 1,
    spreadHip: 0.02, spreadAds: 0.004, spreadMove: 0.01, spreadAir: 0.05, bloom: 0.008, bloomMax: 0.04,
    adsFov: 60, adsTime: 0.13, reload: 1.45, reloadEmpty: 1.75, draw: 0.3,
    kickUp: 0.017, kickSide: 0.006, recover: 8, kickRate: 40, recoverDelay: 0.09, move: 1.04, sound: 'pistol', tracer: 0.5, shell: 0.6,
    pattern: [0, 0.5, -0.4, 0.6, -0.5],
  },
};

export const LOADOUTS = [
  { id: 'assault', name: 'ASSAULT', desc: 'KR-7 rifle. Reliable at every range.', weapons: ['ar', 'pistol'] },
  { id: 'cqb', name: 'RUSHER', desc: 'VESPER-9 SMG. Fast hands, close quarters.', weapons: ['smg', 'pistol'] },
  { id: 'breacher', name: 'BREACHER', desc: 'BREACHER 12 pump shotgun. One shot, one room.', weapons: ['shotgun', 'pistol'] },
  { id: 'marksman', name: 'MARKSMAN', desc: 'LONGBOW .308 bolt action. Stay off the street.', weapons: ['sniper', 'pistol'] },
];

export const DIFFICULTY = {
  recruit: { name: 'RECRUIT', reaction: 0.8, aimErr: 0.075, dmgMul: 0.5, burst: [2, 4], pause: [0.5, 1.1], speed: 0.9 },
  regular: { name: 'REGULAR', reaction: 0.52, aimErr: 0.048, dmgMul: 0.72, burst: [3, 5], pause: [0.35, 0.8], speed: 1.0 },
  hardened: { name: 'HARDENED', reaction: 0.34, aimErr: 0.03, dmgMul: 0.92, burst: [3, 6], pause: [0.25, 0.6], speed: 1.05 },
  veteran: { name: 'VETERAN', reaction: 0.2, aimErr: 0.018, dmgMul: 1.1, burst: [4, 7], pause: [0.15, 0.45], speed: 1.1 },
};

export const MATCH = {
  teamSize: 5,
  scoreLimit: 30,
  timeLimit: 8 * 60,
  respawn: 3.2,
  spawnProtect: 1.6,
  health: 100,
  regenDelay: 4.5,
  regenRate: 32,
};

export const NAMES = {
  blue: ['Mako', 'Reyes', 'Okafor', 'Lindqvist', 'Tanaka', 'Novak', 'Ibarra', 'Hale'],
  red: ['Varga', 'Kessler', 'Dragan', 'Moreau', 'Sokolov', 'Rook', 'Castell', 'Brandt'],
};

export const DEFAULT_SETTINGS = {
  sens: 1.0,
  fov: 80,
  volume: 0.8,
  quality: 'auto',
  invertY: false,
  showFps: true,
  // touch controls (CoD-M style) — only used on coarse-pointer devices
  tSens: 2.5, // look drag sensitivity
  tAdsSens: 1.8, // look sensitivity while aiming down sights
  tBtnScale: 1.0, // 0.7 … 1.4
  tAlpha: 0.65, // button opacity
  tHand: 'right', // 'right' | 'left' (mirrors the whole layout)
  tJoy: 'float', // 'float' (stick where you touch) | 'fixed'
};
export const QUALITY = {
  // "lite": Lambert materials, no post-processing, no point lights (software renderers / very weak GPUs)
  minimal: { pixelRatio: 0.6, shadow: 1024, samples: 0, bloom: false, tex: 0.5, ao: 0, aoScale: 0.5, aoSamples: 8, lite: true, lamps: 0, flashes: 0 },
  low: { pixelRatio: 0.8, shadow: 1024, samples: 0, bloom: false, tex: 0.5, ao: 0, aoScale: 0.5, aoSamples: 8, lite: false, lamps: 2, flashes: 1 },
  medium: { pixelRatio: 1.0, shadow: 2048, samples: 2, bloom: true, tex: 1, ao: 1, aoScale: 0.5, aoSamples: 8, lite: false, lamps: 4, flashes: 2 },
  high: { pixelRatio: 1.0, shadow: 4096, samples: 4, bloom: true, tex: 1, ao: 2, aoScale: 1, aoSamples: 16, lite: false, lamps: 6, flashes: 3 },
};
// Automatic quality ladder, best first: [preset, extra render-scale factor]. The governor walks it
// until the frame rate holds; see engine/governor.js.
export const LADDER = [
  ['high', 1],
  ['medium', 1],
  ['medium', 0.85],
  ['low', 1],
  ['low', 0.7],
  ['minimal', 1],
  ['minimal', 0.6],
];
