// Procedural weapon geometry. Each builder returns GeoBuilders (metal + polymer + moving parts) and
// the anchor points the viewmodel rig needs (sights, hands, muzzle, ejection port).
// Convention: barrel points to -Z, +Y is up, +X is the shooter's right. Units are metres.
import { GeoBuilder } from '../engine/geo.js';

const PI = Math.PI;
const BLK = [0.05, 0.052, 0.058];
const STL = [0.12, 0.12, 0.13];
const FDE = [0.42, 0.33, 0.21];
const OD = [0.2, 0.23, 0.15];
const WOOD = [0.36, 0.21, 0.1];
const T = { tile: 0.3 };

/** Cylinder whose axis runs along Z (barrels, tubes, suppressors). */
function tube(g, x, y, z, r0, r1, len, seg = 10, color = STL) {
  g.cyl(x, y, z, r0, r1, len, { color, rx: PI / 2, seg, tile: 0.3 });
}

function ar() {
  const M = new GeoBuilder();
  const P = new GeoBuilder();
  // upper + lower receiver
  M.rbox(0, 0, -0.06, 0.044, 0.07, 0.24, { color: BLK, ...T });
  M.rbox(0, -0.045, -0.03, 0.04, 0.03, 0.16, { color: BLK, ...T });
  M.rbox(0.0225, 0.012, -0.05, 0.002, 0.02, 0.06, { color: [0.015, 0.015, 0.015] }); // ejection port
  M.rbox(0, -0.068, -0.02, 0.012, 0.006, 0.07, { color: BLK }); // trigger guard
  // handguard, rail, barrel, muzzle device, gas block
  P.rbox(0, 0.004, -0.31, 0.05, 0.056, 0.26, { color: FDE, ...T });
  for (let i = 0; i < 5; i++) M.rbox(0.0255, 0.006, -0.4 + i * 0.045, 0.002, 0.014, 0.028, { color: [0.03, 0.03, 0.03] });
  for (let i = 0; i < 5; i++) M.rbox(-0.0255, 0.006, -0.4 + i * 0.045, 0.002, 0.014, 0.028, { color: [0.03, 0.03, 0.03] });
  M.rbox(0, 0.041, -0.2, 0.022, 0.012, 0.46, { color: BLK, ...T });
  tube(M, 0, 0.004, -0.54, 0.0105, 0.0105, 0.2);
  tube(M, 0, 0.004, -0.665, 0.016, 0.016, 0.055, 10, BLK);
  M.rbox(0, 0.03, -0.47, 0.02, 0.03, 0.03, { color: BLK });
  // buffer tube, stock, butt pad, pistol grip
  tube(M, 0, 0, 0.13, 0.016, 0.016, 0.14, 8, BLK);
  P.rbox(0, -0.014, 0.2, 0.038, 0.044, 0.15, { color: FDE, ...T });
  P.rbox(0, -0.058, 0.225, 0.03, 0.03, 0.13, { color: FDE, rx: 0.5, ...T });
  P.rbox(0, -0.04, 0.285, 0.04, 0.115, 0.022, { color: BLK });
  P.rbox(0, -0.085, 0.035, 0.034, 0.095, 0.042, { color: FDE, rx: -0.32, ...T });
  // holographic-style optic (wide window, mounted on the rear of the receiver)
  M.rbox(0, 0.052, 0.0, 0.034, 0.012, 0.075, { color: BLK });
  M.rbox(-0.021, 0.085, 0.0, 0.004, 0.056, 0.045, { color: BLK });
  M.rbox(0.021, 0.085, 0.0, 0.004, 0.056, 0.045, { color: BLK });
  M.rbox(0, 0.113, 0.0, 0.046, 0.004, 0.045, { color: BLK });
  M.rbox(0, 0.062, 0.045, 0.022, 0.016, 0.02, { color: BLK });
  // backup front sight post
  M.rbox(0, 0.055, -0.42, 0.006, 0.018, 0.008, { color: BLK });
  const mag = new GeoBuilder();
  mag.rbox(0, 0, 0, 0.03, 0.17, 0.058, { color: [0.07, 0.07, 0.075], rx: 0.12, ...T });
  mag.rbox(0, -0.088, 0.012, 0.034, 0.012, 0.062, { color: [0.05, 0.05, 0.055], rx: 0.12 });
  return {
    metal: M, poly: P, mag, magPos: [0, -0.125, -0.085],
    sightY: 0.085, dot: [0, 0.085, 0], lens: [0.038, 0.052, 0, 0.085, 0],
    grip: [0, -0.085, 0.035], gripRot: -0.32, support: [0, -0.026, -0.31], muzzle: [0, 0.004, -0.7], eject: [0.03, 0.012, -0.05],
    hip: [0.13, -0.14, -0.46, 0.04], adsZ: -0.24, kind: 'mag', flash: 1,
  };
}

function smg() {
  const M = new GeoBuilder();
  const P = new GeoBuilder();
  M.rbox(0, 0, -0.05, 0.042, 0.065, 0.22, { color: BLK, ...T });
  M.rbox(0.0215, 0.012, -0.04, 0.002, 0.018, 0.05, { color: [0.015, 0.015, 0.015] });
  P.rbox(0, -0.045, -0.03, 0.038, 0.03, 0.14, { color: [0.075, 0.075, 0.08], ...T });
  tube(M, 0, 0.005, -0.27, 0.021, 0.021, 0.22, 12, [0.07, 0.07, 0.075]);
  for (let i = 0; i < 4; i++) M.rbox(0, 0.005, -0.34 + i * 0.04, 0.044, 0.01, 0.012, { color: [0.03, 0.03, 0.03] });
  M.rbox(0, 0.038, -0.1, 0.02, 0.01, 0.3, { color: BLK });
  tube(M, 0, 0.005, -0.4, 0.011, 0.011, 0.06, 8, BLK);
  P.rbox(0, -0.035, -0.21, 0.044, 0.04, 0.17, { color: [0.075, 0.075, 0.08], ...T }); // lower handguard
  P.rbox(0, -0.08, 0.035, 0.032, 0.09, 0.04, { color: [0.075, 0.075, 0.08], rx: -0.3 });
  M.rbox(0, -0.066, -0.015, 0.01, 0.005, 0.06, { color: BLK });
  M.rbox(0, 0.01, 0.14, 0.012, 0.012, 0.16, { color: STL });
  M.rbox(0, -0.03, 0.225, 0.03, 0.09, 0.02, { color: BLK });
  // iron sights
  M.rbox(-0.01, 0.058, 0.02, 0.004, 0.03, 0.012, { color: BLK });
  M.rbox(0.01, 0.058, 0.02, 0.004, 0.03, 0.012, { color: BLK });
  M.rbox(0, 0.074, 0.02, 0.024, 0.004, 0.012, { color: BLK });
  M.rbox(0, 0.058, -0.15, 0.004, 0.03, 0.008, { color: BLK });
  const mag = new GeoBuilder();
  mag.rbox(0, 0, 0, 0.026, 0.19, 0.036, { color: [0.06, 0.06, 0.065], ...T });
  return {
    metal: M, poly: P, mag, magPos: [0, -0.145, -0.06],
    sightY: 0.071, grip: [0, -0.08, 0.035], gripRot: -0.3, support: [0, -0.057, -0.21], muzzle: [0, 0.005, -0.43], eject: [0.028, 0.012, -0.03],
    hip: [0.125, -0.135, -0.42, 0.04], adsZ: -0.2, kind: 'mag', flash: 0.7,
  };
}

function shotgun() {
  const M = new GeoBuilder();
  const P = new GeoBuilder();
  M.rbox(0, 0, -0.04, 0.044, 0.07, 0.2, { color: BLK, ...T });
  M.rbox(0.0225, 0.012, -0.05, 0.002, 0.02, 0.07, { color: [0.015, 0.015, 0.015] });
  tube(M, 0, 0.018, -0.42, 0.0135, 0.0135, 0.56);
  tube(M, 0, -0.012, -0.36, 0.013, 0.013, 0.44);
  M.rbox(0, 0.003, -0.585, 0.012, 0.04, 0.014, { color: BLK });
  P.rbox(0, -0.025, 0.17, 0.04, 0.07, 0.22, { color: WOOD, rx: 0.12, ...T });
  P.rbox(0, -0.035, 0.285, 0.044, 0.11, 0.02, { color: BLK });
  P.rbox(0, -0.085, 0.04, 0.034, 0.09, 0.042, { color: WOOD, rx: -0.35, ...T });
  M.rbox(0, -0.066, -0.01, 0.01, 0.005, 0.06, { color: BLK });
  M.sphere(0, 0.036, -0.69, 0.005, 0.005, 0.005, { color: [0.8, 0.6, 0.2] });
  M.rbox(0, 0.037, 0.03, 0.03, 0.004, 0.04, { color: BLK });
  const fore = new GeoBuilder();
  fore.rbox(0, 0, 0, 0.052, 0.05, 0.17, { color: [0.22, 0.13, 0.07], ...T });
  for (let i = -3; i <= 3; i++) fore.rbox(0, -0.002, i * 0.022, 0.056, 0.04, 0.006, { color: [0.12, 0.08, 0.05] });
  const mag = new GeoBuilder();
  mag.cyl(0, 0, 0, 0.0105, 0.0105, 0.06, { color: [0.55, 0.06, 0.05], seg: 8, rx: PI / 2 });
  mag.cyl(0, 0, 0.034, 0.011, 0.011, 0.012, { color: [0.7, 0.55, 0.2], seg: 8, rx: PI / 2 });
  return {
    metal: M, poly: P, mag, magPos: [0, -0.05, -0.05], fore, forePos: [0, -0.012, -0.33],
    sightY: 0.047, grip: [0, -0.085, 0.04], gripRot: -0.35, support: [0, -0.039, -0.33], muzzle: [0, 0.018, -0.71], eject: [0.03, 0.01, -0.05],
    hip: [0.13, -0.14, -0.42, 0.04], adsZ: -0.25, adsY: -0.105, adsPitch: 0.105, kind: 'shell', flash: 1.5,
  };
}

function sniper() {
  const M = new GeoBuilder();
  const P = new GeoBuilder();
  P.rbox(0, -0.01, -0.02, 0.048, 0.06, 0.34, { color: OD, ...T });
  tube(M, 0, 0.012, -0.5, 0.012, 0.011, 0.62);
  tube(M, 0, 0.012, -0.83, 0.018, 0.018, 0.05, 10, BLK);
  P.rbox(0, -0.035, 0.25, 0.044, 0.1, 0.24, { color: OD, ...T });
  P.rbox(0, 0.03, 0.22, 0.036, 0.03, 0.14, { color: BLK });
  P.rbox(0, -0.085, 0.05, 0.034, 0.09, 0.042, { color: OD, rx: -0.3 });
  M.rbox(0, -0.066, 0.0, 0.01, 0.005, 0.06, { color: BLK });
  // scope
  tube(M, 0, 0.085, -0.07, 0.0165, 0.0165, 0.26, 12, BLK);
  tube(M, 0, 0.085, -0.24, 0.0165, 0.027, 0.08, 12, BLK);
  tube(M, 0, 0.085, -0.285, 0.027, 0.027, 0.012, 12, BLK);
  tube(M, 0, 0.085, 0.09, 0.021, 0.021, 0.06, 12, BLK);
  M.cyl(0, 0.11, -0.07, 0.011, 0.011, 0.025, { color: BLK, seg: 8 });
  M.cyl(0.022, 0.085, -0.07, 0.011, 0.011, 0.025, { color: BLK, seg: 8, rz: PI / 2 });
  M.rbox(0, 0.05, -0.02, 0.02, 0.03, 0.02, { color: BLK });
  M.rbox(0, 0.05, -0.14, 0.02, 0.03, 0.02, { color: BLK });
  // bipod
  M.cyl(0.016, -0.04, -0.42, 0.005, 0.005, 0.2, { color: STL, seg: 5, rx: PI / 2 });
  M.cyl(-0.016, -0.04, -0.42, 0.005, 0.005, 0.2, { color: STL, seg: 5, rx: PI / 2 });
  const bolt = new GeoBuilder();
  bolt.cyl(0.022, 0, 0, 0.0055, 0.0055, 0.044, { color: STL, seg: 6, rz: PI / 2 });
  bolt.sphere(0.05, 0, 0, 0.011, 0.011, 0.011, { color: BLK });
  bolt.cyl(0, 0, 0.03, 0.011, 0.011, 0.1, { color: STL, seg: 8, rx: PI / 2 });
  const mag = new GeoBuilder();
  mag.rbox(0, 0, 0, 0.03, 0.07, 0.08, { color: BLK, ...T });
  return {
    metal: M, poly: P, mag, magPos: [0, -0.075, -0.06], bolt, boltPos: [0.012, 0.012, 0.03],
    sightY: 0.085, grip: [0, -0.085, 0.05], gripRot: -0.3, support: [0, -0.042, -0.13], muzzle: [0, 0.012, -0.86], eject: [0.03, 0.02, 0.0],
    hip: [0.135, -0.145, -0.4, 0.04], adsZ: -0.12, kind: 'mag', scope: true, flash: 1.4,
  };
}

function pistol() {
  const M = new GeoBuilder();
  const P = new GeoBuilder();
  P.rbox(0, -0.012, -0.035, 0.026, 0.028, 0.15, { color: BLK, ...T });
  P.rbox(0, -0.075, 0.03, 0.03, 0.105, 0.046, { color: [0.085, 0.08, 0.075], rx: -0.22, ...T });
  M.rbox(0, -0.042, -0.03, 0.01, 0.005, 0.055, { color: BLK });
  const slide = new GeoBuilder();
  slide.rbox(0, 0.02, -0.04, 0.028, 0.034, 0.19, { color: [0.08, 0.082, 0.09], ...T });
  slide.cyl(0, 0.02, -0.14, 0.0065, 0.0065, 0.012, { color: STL, seg: 8, rx: PI / 2 });
  slide.rbox(0.0145, 0.022, -0.03, 0.002, 0.012, 0.04, { color: [0.015, 0.015, 0.015] });
  slide.rbox(-0.008, 0.041, 0.045, 0.005, 0.008, 0.008, { color: BLK });
  slide.rbox(0.008, 0.041, 0.045, 0.005, 0.008, 0.008, { color: BLK });
  slide.rbox(0, 0.041, -0.125, 0.004, 0.008, 0.008, { color: BLK });
  const mag = new GeoBuilder();
  mag.rbox(0, 0, 0, 0.022, 0.1, 0.034, { color: [0.06, 0.06, 0.065] });
  return {
    metal: M, poly: P, mag, magPos: [0, -0.085, 0.035], slide, slidePos: [0, 0, 0],
    sightY: 0.045, grip: [0, -0.075, 0.03], gripRot: -0.22, support: [0, -0.075, 0.03], wrap: true, muzzle: [0, 0.02, -0.15], eject: [0.02, 0.03, -0.02],
    hip: [0.09, -0.105, -0.42, 0.04], adsZ: -0.34, kind: 'mag', flash: 0.6,
  };
}

const BUILDERS = { ar, smg, shotgun, sniper, pistol };
const cache = {};
export function buildGun(id) {
  if (!cache[id]) cache[id] = BUILDERS[id]();
  return cache[id];
}

/** Simplified one-mesh rifle carried by the bots. */
export function botGunGeometry() {
  const g = new GeoBuilder();
  const c = [0.06, 0.06, 0.065];
  const f = [0.2, 0.17, 0.12];
  g.rbox(0, 0, -0.06, 0.045, 0.07, 0.26, { color: c });
  g.rbox(0, 0.005, -0.32, 0.05, 0.055, 0.26, { color: f });
  g.cyl(0, 0.005, -0.55, 0.012, 0.012, 0.22, { color: c, rx: PI / 2, seg: 6 });
  g.rbox(0, -0.01, 0.2, 0.04, 0.08, 0.18, { color: f });
  g.rbox(0, -0.085, 0.035, 0.034, 0.095, 0.042, { color: f, rx: -0.32 });
  g.rbox(0, -0.125, -0.085, 0.03, 0.17, 0.058, { color: c, rx: 0.12 });
  g.rbox(0, 0.05, -0.07, 0.03, 0.035, 0.06, { color: c });
  return g.build();
}
