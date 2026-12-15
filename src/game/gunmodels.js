// Procedural weapon geometry. Each builder returns GeoBuilders (metal + polymer + moving parts) and
// the anchor points the viewmodel rig needs (sights, hands, muzzle, ejection port).
// Receivers, stocks, grips and magazines are side profiles extruded across the weapon (GeoBuilder.prism),
// then dressed with rails, slots, pins, controls and optics.
// Convention: barrel points to -Z, +Y is up, +X is the shooter's right. Units are metres.
import { GeoBuilder, xform } from '../engine/geo.js';
import { mulc } from '../engine/util.js';
import { buildSalRifleParts, SAL_RIFLE } from './salrifle.js';

const PI = Math.PI;
const BLK = [0.085, 0.088, 0.096]; // black anodised / phosphated steel
const BLK2 = [0.022, 0.022, 0.025]; // recesses, slots, rubber
const STL = [0.3, 0.3, 0.315]; // bare steel
const FDE = [0.42, 0.33, 0.21]; // flat dark earth polymer
const OD = [0.2, 0.23, 0.15];
const POLY = [0.075, 0.075, 0.08];
const WOOD = [0.95, 0.82, 0.7]; // tints the wood-grain map
const WOOD2 = [0.8, 0.66, 0.55];
const GLASS = [0.02, 0.04, 0.07];
const T = { tile: 0.3 };

/** Cylinder whose axis runs along Z (barrels, tubes): r0 is the radius at the muzzle (-Z) end. */
function tube(g, x, y, z, r0, r1, len, seg = 10, color = STL) {
  g.cyl(x, y, z, r0, r1, len, { color, rx: PI / 2, seg, tile: 0.3 });
}
/** Cylinder whose axis runs along X (pins, cross bolts, turrets). */
function xcyl(g, x, y, z, r, len, seg = 8, color = BLK) {
  g.cyl(x, y, z, r, r, len, { color, rz: PI / 2, seg, tile: 0.3 });
}
/** Picatinny rail along Z from z0 to z1 with its base at height y. */
function rail(g, z0, z1, y, w = 0.021) {
  g.box(0, y + 0.0035, (z0 + z1) / 2, w - 0.004, 0.007, z0 - z1, { color: BLK, tile: 0.3 });
  for (let z = z0 - 0.006; z > z1 + 0.004; z -= 0.02) g.box(0, y + 0.0085, z, w, 0.004, 0.0105, { color: BLK, tile: 0.3 });
}
/** Profile given in gun coordinates, moved into the local frame of a moving part. */
function rel(profile, pos) {
  return profile.map((p) => [p[0] - pos[2], p[1] - pos[1]]);
}
function triggerGroup(M, z, y) {
  // trigger guard: bottom bar + front upright, curved trigger blade
  M.rbox(0, y - 0.037, z - 0.02, 0.011, 0.004, 0.078, { color: BLK, bevel: 0.0015 });
  M.rbox(0, y - 0.02, z - 0.058, 0.011, 0.036, 0.004, { color: BLK, bevel: 0.0015 });
  M.prism([[z + 0.004, y], [z + 0.011, y], [z + 0.009, y - 0.02], [z + 0.003, y - 0.03], [z - 0.002, y - 0.021]], -0.003, 0.003, { color: STL, bevel: 0.001, tile: 0.3 });
}
function gripGrooves(g, z0, y0, n, dx = 0.0148, color = BLK2) {
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    for (const sx of [-1, 1]) g.box(sx * dx, y0 - t * 0.075, z0 + t * 0.022, 0.0012, 0.006, 0.034, { color, tile: 0.3 });
  }
}

// ------------------------------------------------------------------------------------------ assault rifle
// Saltline PAC-9 Longshore (assault-rifle slot). Geometry from src/game/salrifle.js; hands are posed
// by arsenal.js from G.salHands (Saltline grip transform, Saltline glove and sleeve).
function arSal() {
  const p = buildSalRifleParts();
  const M = SAL_RIFLE;
  return {
    metal: null,
    metalParts: [p.ano, p.gun, p.plain],
    metalMats: ['anodised', 'phosphate', 'matte'],
    poly: { empty: true },
    polyParts: [p.poly],
    polyMats: ['polymer'],
    mag: { build: () => p.mag, empty: false },
    magMat: 'polymer_tan',
    round: { build: () => p.round, empty: false },
    bolt: { build: () => p.bolt, empty: false },
    boltMat: 'phosphate',
    boltPos: [0, 0, 0],
    magPos: M.magPos.slice(),
    dot: null,
    lens: null,
    sightY: M.sightY,
    grip: M.grip.slice(),
    gripRot: -0.3,
    support: [0, -0.026, -0.31],
    muzzle: M.muzzle.slice(),
    eject: M.eject.slice(),
    // hip and ADS poses from the reference (camera-relative): hip p (.118,-.122,-.275) r (.034,.085,-.03);
    // ADS p (0,-sightY,-.135) r 0
    hip: [0.118, -0.122, -0.275, 0.085],
    hipRx: 0.034,
    hipRz: -0.03,
    adsZ: -0.135,
    kind: 'mag',
    flash: 1,
    salHands: true,
  };
}

function arKR7() {
  const M = new GeoBuilder();
  const P = new GeoBuilder();
  const W = 0.019;
  // upper receiver, lower receiver with magazine well
  M.prism([[0.07, -0.014], [0.07, 0.03], [0.056, 0.038], [-0.185, 0.038], [-0.185, -0.014]], -W, W, { color: BLK, ...T });
  M.prism([[0.07, -0.012], [-0.19, -0.012], [-0.19, -0.048], [-0.155, -0.06], [-0.15, -0.078], [-0.062, -0.078], [-0.056, -0.05], [0.022, -0.05], [0.036, -0.04], [0.07, -0.04]], -0.0165, 0.0165, { color: BLK, ...T });
  // ejection port, dust cover, brass deflector, forward assist, charging handle
  M.rbox(0.0196, 0.014, -0.05, 0.0012, 0.02, 0.062, { color: BLK2 });
  M.rbox(0.0206, -0.003, -0.05, 0.002, 0.012, 0.066, { color: BLK, bevel: 0.0008 });
  M.prism([[-0.012, 0.004], [0.012, 0.01], [0.012, 0.028], [-0.012, 0.028]], 0.0185, 0.0255, { color: BLK, bevel: 0.0015, ...T });
  xcyl(M, 0.0235, 0.018, 0.05, 0.0062, 0.01, 8, BLK);
  // charging handle rides as its own part so it can rack on reload and jitter with blowback
  const bolt = new GeoBuilder();
  bolt.rbox(0, 0.0335, 0, 0.036, 0.006, 0.014, { color: BLK, bevel: 0.002 });
  bolt.rbox(-0.012, 0.0335, 0.008, 0.01, 0.007, 0.01, { color: BLK, bevel: 0.002 });
  // controls and pins (left side: selector, bolt catch; right side: magazine release)
  xcyl(M, -0.0178, -0.022, 0.022, 0.0052, 0.004, 8, BLK2);
  M.rbox(-0.0186, -0.02, 0.014, 0.003, 0.006, 0.02, { color: BLK, bevel: 0.001 });
  M.rbox(-0.0178, -0.004, -0.092, 0.003, 0.022, 0.012, { color: BLK, bevel: 0.001 });
  xcyl(M, 0.0176, -0.03, -0.076, 0.0052, 0.004, 8, BLK2);
  for (const z of [0.048, -0.165]) xcyl(M, 0, -0.021, z, 0.0036, 0.036, 8, BLK2);
  // free-float handguard with M-LOK slots, full-length top rail
  P.prism([[-0.185, 0.036], [-0.185, -0.032], [-0.43, -0.032], [-0.452, -0.014], [-0.452, 0.036]], -0.0215, 0.0215, { color: FDE, bevel: 0.006, ...T });
  for (let i = 0; i < 5; i++) {
    const z = -0.215 - i * 0.045;
    for (const sx of [-1, 1]) M.box(sx * 0.0218, 0.004, z, 0.001, 0.011, 0.03, { color: BLK2, tile: 0.3 });
    M.box(0, -0.0324, z, 0.009, 0.001, 0.03, { color: BLK2, tile: 0.3 });
  }
  rail(M, 0.05, -0.45, 0.038);
  // barrel, muzzle device with ports, folded backup sights
  tube(M, 0, 0.004, -0.535, 0.0092, 0.0092, 0.17, 10, STL);
  tube(M, 0, 0.004, -0.648, 0.0125, 0.0115, 0.058, 10, BLK);
  for (let i = 0; i < 3; i++) for (const sx of [-1, 1]) M.box(sx * 0.0124, 0.004, -0.632 - i * 0.012, 0.001, 0.005, 0.007, { color: BLK2, tile: 0.3 });
  M.rbox(0, 0.053, -0.435, 0.012, 0.008, 0.024, { color: BLK, bevel: 0.002 });
  M.rbox(0, 0.061, -0.435, 0.004, 0.01, 0.006, { color: BLK });
  M.rbox(0, 0.053, 0.045, 0.014, 0.008, 0.03, { color: BLK, bevel: 0.002 });
  // buffer tube, castle nut, collapsible stock, butt pad, latch
  tube(M, 0, 0.006, 0.14, 0.0145, 0.0145, 0.15, 10, BLK);
  xcyl(M, 0, 0.006, 0.078, 0.019, 0.01, 10, BLK2);
  P.prism([[0.1, 0.032], [0.262, 0.032], [0.272, 0.022], [0.272, -0.086], [0.256, -0.092], [0.214, -0.05], [0.125, -0.018], [0.1, -0.018]], -0.017, 0.017, { color: BLK, bevel: 0.004, ...T });
  for (const sx of [-1, 1]) P.box(sx * 0.0172, -0.022, 0.205, 0.001, 0.03, 0.07, { color: BLK2, tile: 0.3 });
  P.rbox(0, -0.03, 0.279, 0.036, 0.12, 0.014, { color: BLK2, bevel: 0.004 });
  M.rbox(0, -0.03, 0.152, 0.012, 0.012, 0.04, { color: BLK, bevel: 0.003 });
  // pistol grip, trigger group
  P.prism([[0.028, -0.04], [0.066, -0.038], [0.092, -0.128], [0.054, -0.14], [0.03, -0.078]], -0.0145, 0.0145, { color: FDE, bevel: 0.005, ...T });
  gripGrooves(P, 0.051, -0.062, 5, 0.0148, mulc(FDE, 0.6));
  triggerGroup(M, 0.0, -0.05);
  // holographic sight: base, hood, battery tube, rear housing
  M.rbox(0, 0.056, 0.0, 0.034, 0.014, 0.075, { color: BLK, bevel: 0.003 });
  for (const sx of [-1, 1]) M.rbox(sx * 0.0205, 0.089, 0.0, 0.004, 0.054, 0.046, { color: BLK, bevel: 0.0015 });
  M.rbox(0, 0.117, 0.0, 0.045, 0.004, 0.046, { color: BLK, bevel: 0.0015 });
  M.rbox(0, 0.057, 0.04, 0.03, 0.014, 0.022, { color: BLK, bevel: 0.004 });
  xcyl(M, 0, 0.064, -0.03, 0.009, 0.036, 8, BLK);
  // magazine: curved 30-round polymer magazine with floor plate
  const magPos = [0, -0.125, -0.085];
  const mag = new GeoBuilder();
  mag.prism(rel([[-0.146, -0.03], [-0.066, -0.03], [-0.064, -0.11], [-0.05, -0.2], [-0.118, -0.212], [-0.14, -0.12]], magPos), -0.012, 0.012, { color: [0.07, 0.07, 0.075], bevel: 0.003, ...T });
  mag.prism(rel([[-0.122, -0.206], [-0.046, -0.194], [-0.044, -0.212], [-0.12, -0.226]], magPos), -0.0145, 0.0145, { color: [0.045, 0.045, 0.05], bevel: 0.002, ...T });
  for (let i = 0; i < 4; i++) for (const sx of [-1, 1]) mag.box(sx * 0.0124, 0.03 - i * 0.032, 0.0 + i * 0.003, 0.001, 0.02, 0.04, { color: [0.045, 0.045, 0.05], tile: 0.3 });
  return {
    metal: M, poly: P, mag, magPos, bolt, boltPos: [0, 0, 0.068],
    sightY: 0.085, dot: [0, 0.085, 0], lens: [0.038, 0.052, 0, 0.085, 0],
    grip: [0, -0.085, 0.035], gripRot: -0.32, support: [0, -0.026, -0.31],
    supportCurl: [2.1, 1.5, 0.9], supportFore: [-0.55, -0.5, 0.67], supportFingers: [0.1, 0.45, -0.88],
    muzzle: [0, 0.004, -0.7], eject: [0.03, 0.012, -0.05],
    hip: [0.155, -0.19, -0.5, 0.05], adsZ: -0.24, kind: 'mag', flash: 1,
  };
}

// ------------------------------------------------------------------------------------------ submachine gun
function smg() {
  const M = new GeoBuilder();
  const P = new GeoBuilder();
  const W = 0.019;
  // receiver, cocking tube, polymer trigger housing
  M.prism([[0.085, -0.02], [0.085, 0.03], [0.07, 0.038], [-0.15, 0.038], [-0.15, -0.022], [-0.105, -0.046], [0.04, -0.046], [0.06, -0.036]], -W, W, { color: BLK, ...T });
  tube(M, 0, 0.021, -0.235, 0.0125, 0.0125, 0.17, 10, BLK);
  M.prism([[-0.15, 0.038], [-0.32, 0.038], [-0.32, 0.027], [-0.15, 0.027]], -0.012, 0.012, { color: BLK, bevel: 0.002, ...T });
  P.prism([[0.062, -0.02], [0.04, -0.048], [-0.108, -0.048], [-0.108, -0.03], [0.062, -0.03]], -0.0185, 0.0185, { color: POLY, bevel: 0.003, ...T });
  // handguard with vents and a hand stop
  P.prism([[-0.15, 0.006], [-0.15, -0.03], [-0.3, -0.03], [-0.325, -0.016], [-0.325, 0.006]], -0.02, 0.02, { color: POLY, bevel: 0.005, ...T });
  for (let i = 0; i < 4; i++) for (const sx of [-1, 1]) M.box(sx * 0.0204, -0.012, -0.178 - i * 0.036, 0.001, 0.012, 0.022, { color: BLK2, tile: 0.3 });
  P.prism([[-0.268, -0.03], [-0.3, -0.03], [-0.286, -0.064], [-0.268, -0.064]], -0.012, 0.012, { color: POLY, bevel: 0.003, ...T });
  // barrel, three-lug muzzle
  tube(M, 0, 0.004, -0.36, 0.0085, 0.0085, 0.08, 8, STL);
  tube(M, 0, 0.004, -0.405, 0.0115, 0.0115, 0.03, 8, BLK);
  for (const a of [0, 1, 2]) M.box(Math.cos(a * 2.094) * 0.0118, 0.004 + Math.sin(a * 2.094) * 0.0118, -0.398, 0.004, 0.004, 0.008, { color: BLK, tile: 0.3 });
  rail(M, 0.06, -0.31, 0.038);
  // iron sights: rear aperture with ears, hooded front post
  M.rbox(0, 0.053, 0.03, 0.024, 0.008, 0.016, { color: BLK, bevel: 0.002 });
  for (const sx of [-1, 1]) M.rbox(sx * 0.0095, 0.066, 0.03, 0.003, 0.024, 0.012, { color: BLK, bevel: 0.001 });
  tube(M, 0, 0.071, 0.03, 0.0052, 0.0052, 0.004, 10, BLK2);
  M.rbox(0, 0.053, -0.29, 0.02, 0.008, 0.02, { color: BLK, bevel: 0.002 });
  M.rbox(0, 0.063, -0.29, 0.003, 0.018, 0.004, { color: BLK });
  for (const sx of [-1, 1]) M.rbox(sx * 0.008, 0.064, -0.29, 0.002, 0.02, 0.012, { color: BLK });
  // micro red-dot on the rail: base, hooded window, bridge — irons stay as co-witness
  M.rbox(0, 0.048, -0.05, 0.026, 0.018, 0.056, { color: BLK, bevel: 0.003 });
  for (const sx of [-1, 1]) M.rbox(sx * 0.014, 0.068, -0.05, 0.003, 0.024, 0.046, { color: BLK, bevel: 0.001 });
  M.rbox(0, 0.081, -0.05, 0.03, 0.005, 0.05, { color: BLK, bevel: 0.001 });
  // ejection port, cocking handle, selector, magazine release paddle
  M.rbox(0.0196, 0.014, -0.04, 0.0012, 0.018, 0.05, { color: BLK2 });
  // cocking handle rides as its own part so it racks on reload and jitters with blowback
  const bolt = new GeoBuilder();
  xcyl(bolt, 0, 0, 0, 0.0042, 0.018, 6, STL);
  xcyl(M, -0.0205, -0.03, 0.03, 0.005, 0.004, 8, BLK2);
  M.rbox(0, -0.056, -0.05, 0.012, 0.014, 0.005, { color: BLK, bevel: 0.001 });
  // grip, trigger group, skeleton stock
  P.prism([[0.028, -0.044], [0.062, -0.04], [0.086, -0.128], [0.05, -0.138], [0.03, -0.078]], -0.0145, 0.0145, { color: POLY, bevel: 0.005, ...T });
  gripGrooves(P, 0.051, -0.064, 5);
  triggerGroup(M, 0.0, -0.048);
  M.rbox(0, 0.012, 0.175, 0.01, 0.012, 0.18, { color: STL, bevel: 0.003 });
  M.rbox(0, -0.026, 0.17, 0.008, 0.01, 0.17, { color: STL, bevel: 0.003, rx: -0.24 });
  xcyl(M, 0, 0.008, 0.088, 0.011, 0.024, 8, BLK);
  P.rbox(0, -0.022, 0.266, 0.03, 0.104, 0.016, { color: POLY, bevel: 0.004 });
  // curved 9 mm stick magazine
  const magPos = [0, -0.145, -0.06];
  const mag = new GeoBuilder();
  mag.prism(rel([[-0.1, -0.04], [-0.064, -0.04], [-0.058, -0.13], [-0.04, -0.225], [-0.078, -0.232], [-0.096, -0.14]], magPos), -0.011, 0.011, { color: [0.06, 0.06, 0.065], bevel: 0.003, ...T });
  mag.prism(rel([[-0.082, -0.228], [-0.036, -0.22], [-0.034, -0.234], [-0.08, -0.243]], magPos), -0.0125, 0.0125, { color: [0.04, 0.04, 0.045], bevel: 0.002, ...T });
  return {
    metal: M, poly: P, mag, magPos, bolt, boltPos: [-0.024, 0.021, -0.2],
    sightY: 0.069, dot: [0, 0.069, -0.05], lens: [0.022, 0.026, 0, 0.069, -0.05],
    grip: [0, -0.08, 0.035], gripRot: -0.3, support: [0, -0.057, -0.21],
    supportCurl: [1.48, 0.85, 0.45], supportFore: [-0.5, -0.62, 0.6], supportFingers: [0.05, 0.35, -0.93],
    muzzle: [0, 0.005, -0.43], eject: [0.028, 0.012, -0.03],
    hip: [0.15, -0.18, -0.47, 0.05], adsZ: -0.2, kind: 'mag', flash: 0.7,
  };
}

// ------------------------------------------------------------------------------------------ pump shotgun
function shotgun() {
  const M = new GeoBuilder();
  const P = new GeoBuilder();
  // receiver, barrel, magazine tube, clamp, bead, perforated heat shield
  M.prism([[0.075, -0.03], [0.075, 0.03], [0.055, 0.037], [-0.15, 0.037], [-0.15, -0.03], [-0.06, -0.046], [0.03, -0.046], [0.052, -0.036]], -0.02, 0.02, { color: BLK, ...T });
  tube(M, 0, 0.02, -0.425, 0.0128, 0.0128, 0.55, 12, STL);
  tube(M, 0, -0.012, -0.385, 0.0122, 0.0122, 0.47, 12, STL);
  tube(M, 0, -0.012, -0.63, 0.0135, 0.0135, 0.022, 12, BLK);
  M.rbox(0, 0.004, -0.6, 0.012, 0.046, 0.016, { color: BLK, bevel: 0.003 });
  M.sphere(0, 0.036, -0.69, 0.004, 0.004, 0.004, { color: [0.85, 0.65, 0.2] });
  M.rbox(0, 0.0345, -0.33, 0.024, 0.004, 0.3, { color: BLK, bevel: 0.0015 });
  for (let i = 0; i < 10; i++) M.box(0, 0.0368, -0.2 - i * 0.029, 0.012, 0.001, 0.015, { color: BLK2, tile: 0.3 });
  for (const sx of [-1, 1]) M.rbox(sx * 0.0125, 0.026, -0.33, 0.002, 0.014, 0.3, { color: BLK });
  // ejection port, loading port, safety, action release
  M.rbox(0.0206, 0.014, -0.05, 0.0012, 0.022, 0.075, { color: BLK2 });
  M.rbox(0, -0.0468, -0.05, 0.024, 0.001, 0.07, { color: BLK2 });
  xcyl(M, 0, -0.03, 0.062, 0.004, 0.044, 8, BLK2);
  M.rbox(-0.0206, -0.03, -0.012, 0.002, 0.008, 0.016, { color: BLK });
  // wooden stock with pistol grip and recoil pad
  const Wd = new GeoBuilder();
  Wd.prism([[0.075, 0.022], [0.075, -0.036], [0.13, -0.05], [0.31, -0.092], [0.318, -0.01], [0.305, 0.022], [0.13, 0.03]], -0.019, 0.019, { color: WOOD, bevel: 0.006, tile: 0.5 });
  Wd.prism([[0.072, -0.036], [0.112, -0.04], [0.132, -0.105], [0.092, -0.112], [0.062, -0.052]], -0.016, 0.016, { color: WOOD, bevel: 0.005, tile: 0.5 });
  P.rbox(0, -0.04, 0.325, 0.04, 0.118, 0.016, { color: BLK2, bevel: 0.004 });
  triggerGroup(M, 0.012, -0.046);
  // pump fore-end with grooves and action bars
  const fore = new GeoBuilder();
  fore.prism([[-0.09, 0.022], [-0.09, -0.03], [-0.07, -0.036], [0.07, -0.036], [0.09, -0.03], [0.09, 0.022]], -0.026, 0.026, { color: WOOD2, bevel: 0.007, tile: 0.5 });
  for (let i = -4; i <= 4; i++) fore.rbox(0, -0.004, i * 0.02, 0.055, 0.036, 0.006, { color: mulc(WOOD2, 0.55), bevel: 0.002, tile: 0.5 });
  for (const sx of [-1, 1]) fore.box(sx * 0.0145, 0.0, 0.13, 0.002, 0.007, 0.1, { color: STL, tile: 0.3 });
  const mag = new GeoBuilder();
  mag.cyl(0, 0, 0, 0.0105, 0.0105, 0.06, { color: [0.55, 0.06, 0.05], seg: 8, rx: PI / 2 });
  mag.cyl(0, 0, 0.034, 0.011, 0.011, 0.012, { color: [0.7, 0.55, 0.2], seg: 8, rx: PI / 2 });
  return {
    metal: M, poly: P, wood: Wd, mag, magPos: [0, -0.05, -0.05], fore, forePos: [0, -0.012, -0.33],
    sightY: 0.047, grip: [0, -0.085, 0.04], gripRot: -0.35, support: [0, -0.039, -0.33], muzzle: [0, 0.018, -0.71], eject: [0.03, 0.01, -0.05],
    hip: [0.155, -0.19, -0.48, 0.05], adsZ: -0.25, adsY: -0.105, adsPitch: 0.105, kind: 'shell', flash: 1.5,
  };
}

// ------------------------------------------------------------------------------------------ bolt-action sniper rifle
function sniper() {
  const M = new GeoBuilder();
  const P = new GeoBuilder();
  // chassis, fore-end with slots, skeleton buttstock with cheek riser
  P.prism([[0.1, -0.02], [0.1, 0.03], [0.08, 0.04], [-0.26, 0.04], [-0.26, -0.02], [-0.2, -0.04], [0.02, -0.04], [0.04, -0.03]], -0.021, 0.021, { color: OD, bevel: 0.004, ...T });
  P.prism([[-0.26, 0.04], [-0.26, -0.03], [-0.5, -0.03], [-0.52, -0.015], [-0.52, 0.04]], -0.02, 0.02, { color: OD, bevel: 0.005, ...T });
  for (let i = 0; i < 4; i++) for (const sx of [-1, 1]) M.box(sx * 0.0204, -0.005, -0.3 - i * 0.05, 0.001, 0.011, 0.032, { color: BLK2, tile: 0.3 });
  rail(M, 0.06, -0.5, 0.04);
  P.prism([[0.1, 0.03], [0.36, 0.03], [0.37, 0.02], [0.37, -0.09], [0.35, -0.095], [0.33, -0.05], [0.2, -0.035], [0.1, -0.03]], -0.02, 0.02, { color: OD, bevel: 0.005, ...T });
  for (const sx of [-1, 1]) P.box(sx * 0.0204, -0.02, 0.275, 0.001, 0.036, 0.07, { color: BLK2, tile: 0.3 });
  P.rbox(0, 0.048, 0.22, 0.034, 0.026, 0.15, { color: BLK, bevel: 0.006 });
  P.rbox(0, -0.035, 0.378, 0.042, 0.128, 0.018, { color: BLK2, bevel: 0.005 });
  // heavy barrel, muzzle brake with ports
  tube(M, 0, 0.012, -0.545, 0.0092, 0.0118, 0.57, 12, STL);
  M.rbox(0, 0.012, -0.845, 0.03, 0.022, 0.06, { color: BLK, bevel: 0.004 });
  for (let i = 0; i < 3; i++) for (const sx of [-1, 1]) M.box(sx * 0.0152, 0.012, -0.83 - i * 0.014, 0.001, 0.012, 0.007, { color: BLK2, tile: 0.3 });
  // grip, trigger group
  P.prism([[0.03, -0.04], [0.065, -0.035], [0.09, -0.13], [0.055, -0.14], [0.035, -0.075]], -0.015, 0.015, { color: OD, bevel: 0.005, ...T });
  gripGrooves(P, 0.052, -0.062, 5, 0.0153);
  triggerGroup(M, 0.01, -0.04);
  // scope: tube, objective bell, eyepiece, turrets, rings, lenses
  const SY = 0.085;
  tube(M, 0, SY, -0.07, 0.0155, 0.0155, 0.26, 14, BLK);
  tube(M, 0, SY, -0.24, 0.0265, 0.0155, 0.08, 14, BLK);
  tube(M, 0, SY, -0.287, 0.0275, 0.0275, 0.014, 14, BLK);
  tube(M, 0, SY, 0.09, 0.0205, 0.0205, 0.06, 14, BLK);
  tube(M, 0, SY, 0.123, 0.0215, 0.0215, 0.014, 14, BLK2);
  tube(M, 0, SY, -0.2935, 0.0245, 0.0245, 0.002, 14, GLASS);
  tube(M, 0, SY, 0.1295, 0.0185, 0.0185, 0.002, 14, GLASS);
  M.cyl(0, SY + 0.024, -0.07, 0.0115, 0.0115, 0.024, { color: BLK, seg: 10 });
  M.cyl(0, SY + 0.039, -0.07, 0.0125, 0.0125, 0.006, { color: BLK2, seg: 10 });
  xcyl(M, 0.024, SY, -0.07, 0.0115, 0.024, 10, BLK);
  xcyl(M, -0.024, SY, -0.07, 0.0125, 0.02, 10, BLK);
  for (const z of [-0.02, -0.14]) {
    M.rbox(0, 0.056, z, 0.022, 0.03, 0.02, { color: BLK, bevel: 0.003 });
    tube(M, 0, SY, z, 0.0188, 0.0188, 0.018, 14, BLK);
  }
  // folded bipod
  for (const sx of [-1, 1]) {
    M.cyl(sx * 0.017, -0.042, -0.43, 0.005, 0.005, 0.22, { color: STL, seg: 6, rx: PI / 2 });
    M.rbox(sx * 0.017, -0.042, -0.545, 0.014, 0.012, 0.02, { color: BLK, bevel: 0.003 });
  }
  M.rbox(0, -0.036, -0.33, 0.04, 0.014, 0.03, { color: BLK, bevel: 0.003 });
  // bolt: body, shroud, handle and knob
  const bolt = new GeoBuilder();
  bolt.cyl(0, 0, 0.03, 0.0095, 0.0095, 0.1, { color: STL, seg: 10, rx: PI / 2 });
  bolt.cyl(0, 0, 0.085, 0.011, 0.011, 0.03, { color: BLK, seg: 10, rx: PI / 2 });
  bolt.cyl(0.022, 0, 0, 0.0055, 0.0055, 0.044, { color: STL, seg: 6, rz: PI / 2 });
  bolt.cyl(0.046, -0.012, 0, 0.0055, 0.0055, 0.04, { color: STL, seg: 6, rz: 0.6 });
  bolt.sphere(0.058, -0.03, 0, 0.0115, 0.0115, 0.0115, { color: BLK, detail: 1 });
  // box magazine
  const magPos = [0, -0.075, -0.06];
  const mag = new GeoBuilder();
  mag.prism(rel([[-0.115, -0.04], [-0.035, -0.04], [-0.035, -0.105], [-0.115, -0.105]], magPos), -0.014, 0.014, { color: BLK, bevel: 0.003, ...T });
  return {
    metal: M, poly: P, mag, magPos, bolt, boltPos: [0.012, 0.012, 0.03],
    sightY: SY, grip: [0, -0.085, 0.05], gripRot: -0.3, support: [0, -0.042, -0.13],
    supportCurl: [0.9, 0.45, 0.25], supportFore: [-0.6, -0.45, 0.66], supportFingers: [0.05, 0.1, -0.99],
    muzzle: [0, 0.012, -0.88], eject: [0.03, 0.02, 0.0],
    hip: [0.16, -0.195, -0.46, 0.05], adsZ: -0.12, kind: 'mag', scope: true, flash: 1.4,
  };
}

// ------------------------------------------------------------------------------------------ pistol
function pistol() {
  const M = new GeoBuilder();
  const P = new GeoBuilder();
  // polymer frame with dust cover, beavertail and trigger guard
  P.prism([[-0.14, -0.004], [0.05, -0.004], [0.056, -0.02], [0.048, -0.035], [0.05, -0.07], [0.068, -0.132], [0.022, -0.14], [0.004, -0.075], [-0.012, -0.05], [-0.012, -0.032], [-0.14, -0.03]], -0.0135, 0.0135, { color: BLK, bevel: 0.003, ...T });
  P.prism([[0.05, -0.036], [0.05, -0.07], [0.068, -0.132], [0.022, -0.14], [0.004, -0.076], [0.0, -0.04]], -0.0155, 0.0155, { color: [0.085, 0.08, 0.075], bevel: 0.005, ...T });
  gripGrooves(P, 0.036, -0.066, 5, 0.0158);
  for (let i = 0; i < 3; i++) P.box(0, -0.0335, -0.125 + i * 0.014, 0.02, 0.004, 0.006, { color: BLK2, tile: 0.3 });
  P.rbox(0, -0.064, -0.045, 0.011, 0.005, 0.062, { color: BLK, bevel: 0.0015 });
  P.rbox(0, -0.047, -0.076, 0.011, 0.036, 0.005, { color: BLK, bevel: 0.0015 });
  M.prism([[-0.03, -0.032], [-0.023, -0.032], [-0.026, -0.05], [-0.032, -0.058], [-0.036, -0.05]], -0.003, 0.003, { color: STL, bevel: 0.001, tile: 0.3 });
  xcyl(M, 0.014, -0.022, 0.03, 0.004, 0.004, 8, BLK2);
  M.rbox(-0.0142, -0.03, -0.004, 0.002, 0.006, 0.02, { color: BLK });
  // slide with serrations, ejection port, barrel hood, sights, barrel and guide rod
  const slide = new GeoBuilder();
  slide.prism([[-0.14, 0.0], [0.05, 0.0], [0.05, 0.03], [0.04, 0.034], [-0.14, 0.034]], -0.0135, 0.0135, { color: [0.12, 0.123, 0.135], bevel: 0.003, ...T });
  for (let i = 0; i < 6; i++) for (const sx of [-1, 1]) {
    slide.box(sx * 0.0137, 0.017, 0.042 - i * 0.007, 0.001, 0.026, 0.003, { color: BLK2, tile: 0.3 });
    slide.box(sx * 0.0137, 0.017, -0.108 - i * 0.005, 0.001, 0.026, 0.0025, { color: BLK2, tile: 0.3 });
  }
  slide.rbox(0.0137, 0.024, -0.03, 0.001, 0.014, 0.042, { color: BLK2 });
  slide.rbox(0.004, 0.0335, -0.03, 0.018, 0.002, 0.04, { color: STL });
  slide.rbox(0, 0.0385, 0.043, 0.022, 0.009, 0.01, { color: BLK, bevel: 0.002 });
  for (const sx of [-1, 1]) slide.rbox(sx * 0.0075, 0.046, 0.043, 0.005, 0.008, 0.008, { color: BLK });
  slide.rbox(0, 0.042, -0.128, 0.004, 0.008, 0.008, { color: BLK });
  for (const [x, z] of [[-0.0075, 0.047], [0.0075, 0.047], [0, -0.132]]) slide.box(x, 0.0475, z, 0.002, 0.002, 0.001, { color: [0.85, 0.85, 0.8], tile: 0.3 });
  slide.cyl(0, 0.02, -0.143, 0.0065, 0.0065, 0.014, { color: STL, seg: 10, rx: PI / 2 });
  slide.cyl(0, -0.008, -0.142, 0.004, 0.004, 0.01, { color: BLK, seg: 8, rx: PI / 2 });
  const magPos = [0, -0.085, 0.035];
  const mag = new GeoBuilder();
  mag.prism(rel([[0.008, -0.045], [0.046, -0.045], [0.066, -0.136], [0.024, -0.142]], magPos), -0.0105, 0.0105, { color: [0.06, 0.06, 0.065], bevel: 0.002, ...T });
  mag.prism(rel([[0.02, -0.14], [0.07, -0.132], [0.072, -0.146], [0.022, -0.154]], magPos), -0.0155, 0.0155, { color: [0.04, 0.04, 0.045], bevel: 0.002, ...T });
  return {
    metal: M, poly: P, mag, magPos, slide, slidePos: [0, 0, 0],
    sightY: 0.045, grip: [0, -0.075, 0.03], gripRot: -0.22, support: [0, -0.075, 0.03], wrap: true, muzzle: [0, 0.02, -0.15], eject: [0.02, 0.03, -0.02],
    hip: [0.115, -0.15, -0.46, 0.04], adsZ: -0.34, kind: 'mag', flash: 0.6,
  };
}

const BUILDERS = { ar: arSal, smg, shotgun, sniper, pistol };
const cache = {};
export function buildGun(id) {
  if (!cache[id]) cache[id] = BUILDERS[id]();
  return cache[id];
}

/** BufferGeometry -> the GeoBuilder layout (p, n, uv, c, i, count) used by GeoBuilder.append. */
function geoToBuilder(geo) {
  const pos = geo.attributes.position;
  const count = pos.count;
  const nrm = geo.attributes.normal ? geo.attributes.normal.array : new Float32Array(count * 3);
  const uv = geo.attributes.uv ? geo.attributes.uv.array : new Float32Array(count * 2);
  const col = geo.attributes.color ? geo.attributes.color.array : new Float32Array(count * 3).fill(1);
  const idx = geo.index ? Array.from(geo.index.array) : Array.from({ length: count }, (_, k) => k);
  return { count, p: Array.from(pos.array), n: Array.from(nrm), uv: Array.from(uv), c: Array.from(col), i: idx };
}

const botCache = {};
/** Weapon carried by the bots: the full-detail model merged into one mesh, plus the hand / muzzle anchors. */
export function botGun(id) {
  if (!botCache[id]) {
    const G = buildGun(id);
    if (G.salHands) {
      // Saltline: one mesh per material group, so the bots carry the reference finishes
      const parts = [];
      G.metalParts.forEach((geo, i) => parts.push({ geometry: geo, mat: G.metalMats[i] }));
      G.polyParts.forEach((geo, i) => parts.push({ geometry: geo, mat: G.polyMats[i] }));
      parts.push({ geometry: G.bolt.build(), mat: G.boltMat });
      parts.push({ geometry: G.mag.build().clone().translate(G.magPos[0], G.magPos[1], G.magPos[2]), mat: G.magMat });
      botCache[id] = { geometry: parts[0].geometry, parts, grip: G.grip, support: G.support, muzzle: G.muzzle, sightY: G.sightY, magPos: G.magPos };
      return botCache[id];
    }
    const g = new GeoBuilder();
    // Saltline rifle parts are BufferGeometries: convert them to the builder layout for the merge
    if (G.metalParts) for (const x of G.metalParts) g.append(geoToBuilder(x));
    else g.append(G.metal);
    if (G.polyParts) for (const x of G.polyParts) g.append(geoToBuilder(x));
    if (G.bolt && G.bolt.build) g.append(geoToBuilder(G.bolt.build()));
    else g.append(G.poly);
    if (G.wood) g.append(G.wood);
    if (G.kind === 'mag') g.append(G.mag.p ? G.mag : geoToBuilder(G.mag.build()), xform(G.magPos[0], G.magPos[1], G.magPos[2]));
    if (G.fore) g.append(G.fore, xform(G.forePos[0], G.forePos[1], G.forePos[2]));
    botCache[id] = { geometry: g.build(), grip: G.grip, support: G.support, muzzle: G.muzzle, sightY: G.sightY, magPos: G.magPos };
  }
  return botCache[id];
}
