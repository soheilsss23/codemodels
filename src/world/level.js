// The map: "Dustline" - a ~110 x 110 m desert market district. Three lanes (west alley, main street,
// east warehouse lane) meet at a central plaza. Team BLUE spawns south, team RED spawns north.
import * as THREE from 'three';
import { Kit, PAL } from './kit.js';
import * as P from './props.js';
import { World } from './collision.js';
import { NavGrid } from './navgrid.js';
import { RNG, lin } from '../engine/util.js';

export const BOUNDS = { minX: -56, maxX: 56, minZ: -56, maxZ: 56 };
const H = Math.PI / 2;

export function buildLevel(scene, mats) {
  const world = new World(BOUNDS.minX - 4, BOUNDS.minZ - 4, BOUNDS.maxX + 4, BOUNDS.maxZ + 4, 4);
  const k = new Kit(mats, world, 20240607);
  const rng = new RNG(99);
  const T = P.TINT;

  // ---------------------------------------------------------------- ground
  k.g('sand').boxB(-320, -1, -320, 320, 0, 320, { tile: 4.5 });
  world.addBox(-320, -3, -320, 320, 0, 320, 'sand');
  const roadRects = [];
  const road = (x0, z0, x1, z1) => {
    k.g('asphalt').boxB(x0, -0.1, z0, x1, 0.02, z1, { tile: 3.6 });
    roadRects.push([x0, z0, x1, z1]);
  };
  road(-4.5, -46, 4.5, 46);
  road(-54, -3.5, -4.5, 3.5);
  road(4.5, -3.5, 54, 3.5);
  k.g('paving').boxB(-15, -0.1, -11, 15, 0.035, 11, { tile: 3 });
  roadRects.push([-15, -11, 15, 11]);
  // sidewalk with a raised kerb stone along the road edge (e / w / n / s)
  // E6: the kerb is laid as individual stones — joints, sunken/chipped ones, the odd
  // missing stone with rubble — instead of one perfect extruded strip. Own seed so the
  // original rng99 sequence (oil stains, banks, grass) stays untouched.
  const G = new RNG(610);
  const kerbRun = (a0, a1, c0, c1, alongX) => {
    const g = k.g('concrete');
    const c = { color: lin(0xd6d0c2), tile: 2 };
    const rub = { color: lin(0xbdb7aa), tile: 1 };
    const L = a1 - a0;
    let t = 0;
    while (t < L - 0.05) {
      const seg = Math.min(G.range(1.0, 1.8), L - t);
      const b0 = a0 + t;
      const b1 = b0 + seg;
      if (!G.chance(0.09)) {
        const chip = G.chance(0.26);
        const h = chip ? G.range(0.055, 0.105) : G.range(0.128, 0.14);
        const j = G.range(-0.008, 0.008);
        if (alongX) g.boxB(b0, 0, c0 + j, b1, h, c1, c);
        else g.boxB(c0 + j, 0, b0, c1, h, b1, c);
        if (chip && G.chance(0.55)) {
          const s = G.range(0.09, 0.18);
          const ra = G.range(b0, Math.max(b0 + 0.01, b1 - s));
          const rc = (c0 + c1) / 2 + (G.chance(0.5) ? -1 : 1) * G.range(0.2, 0.45);
          const rh = G.range(0.03, 0.07);
          if (alongX) g.boxB(ra, 0, rc - s / 2, ra + s, rh, rc + s / 2, rub);
          else g.boxB(rc - s / 2, 0, ra, rc + s / 2, rh, ra + s, rub);
        }
      } else if (G.chance(0.7)) {
        const s = G.range(0.12, 0.26);
        const ra = G.range(b0, Math.max(b0 + 0.01, b1 - s));
        const rc = (c0 + c1) / 2 + (G.chance(0.5) ? -1 : 1) * G.range(0.15, 0.4);
        const rh = G.range(0.03, 0.06);
        if (alongX) g.boxB(ra, 0, rc - s / 2, ra + s, rh, rc + s / 2, rub);
        else g.boxB(rc - s / 2, 0, ra, rc + s / 2, rh, ra + s, rub);
      }
      t += seg + G.range(0.015, 0.035);
    }
  };
  const walk = (x0, z0, x1, z1, edge) => {
    k.g('paving').boxB(x0, -0.1, z0, x1, 0.12, z1, { tile: 3 });
    k.col(x0, 0, z0, x1, 0.12, z1, 'concrete');
    roadRects.push([x0, z0, x1, z1]);
    if (edge === 'e') kerbRun(z0, z1, x1 - 0.16, x1 + 0.02, false);
    else if (edge === 'w') kerbRun(z0, z1, x0 - 0.02, x0 + 0.16, false);
    else if (edge === 's') kerbRun(x0, x1, z1 - 0.16, z1 + 0.02, true);
    else kerbRun(x0, x1, z0 - 0.02, z0 + 0.16, true);
  };
  walk(-6.5, -44, -4.5, -11, 'e');
  walk(4.5, -44, 6.5, -11, 'w');
  walk(-6.5, 11, -4.5, 44, 'e');
  walk(4.5, 11, 6.5, 44, 'w');
  walk(-54, -5, -15, -3.5, 's');
  walk(-54, 3.5, -15, 5, 'n');
  walk(15, -5, 54, -3.5, 's');
  walk(15, 3.5, 54, 5, 'n');
  const line = k.g('line');
  for (let z = -44; z < 44; z += 4) if (Math.abs(z) > 12) line.boxB(-0.08, 0.02, z, 0.08, 0.028, z + 2, { tile: 1 });
  for (let x = -52; x < 52; x += 4) if (Math.abs(x) > 16) line.boxB(x, 0.02, -0.08, x + 2, 0.028, 0.08, { tile: 1 });
  // zebra crossings and stop lines around the plaza
  for (const s of [-1, 1]) {
    for (let i = -4; i <= 4; i++) line.boxB(i * 0.95 - 0.25, 0.02, s * 12.8 - 1.3, i * 0.95 + 0.25, 0.028, s * 12.8 + 1.3, { tile: 1 });
    line.boxB(-4.3, 0.02, s * 15 - 0.17, 4.3, 0.028, s * 15 + 0.17, { tile: 1 });
    for (let i = -3; i <= 3; i++) line.boxB(s * 17.2 - 1.3, 0.02, i * 0.95 - 0.25, s * 17.2 + 1.3, 0.028, i * 0.95 + 0.25, { tile: 1 });
    line.boxB(s * 19.4 - 0.17, 0.02, -3.3, s * 19.4 + 0.17, 0.028, 3.3, { tile: 1 });
  }
  // ---------------------------------------------------------------- road wear
  // wheel tracks along each lane (uvOff locks the sprite phase so both bands sit at 0.2 / 0.8)
  const tire = k.g('tire');
  const tireH = k.g('tireH');
  const vTire = (cx, z0, z1) => {
    const x0 = cx - 1.15;
    const w = 2.3;
    tire.boxB(x0, 0.0185, z0, x0 + w, 0.024, z1, { tile: w, uvOff: [-x0 / w, 0] });
  };
  const hTire = (cz, x0, x1) => {
    const z0 = cz - 1.15;
    const w = 2.3;
    tireH.boxB(x0, 0.0185, z0, x1, 0.024, z0 + w, { tile: w, uvOff: [0, -z0 / w] });
  };
  vTire(-2.2, -46, -11);
  vTire(2.2, -46, -11);
  vTire(-2.2, 11, 46);
  vTire(2.2, 11, 46);
  hTire(-1.7, -54, -15);
  hTire(1.7, -54, -15);
  hTire(-1.7, 15, 54);
  hTire(1.7, 15, 54);
  // oil blobs near stops and lane centres, repair patches scattered along the asphalt
  const oil = k.g('oil');
  const stain = (gx, cz2, s) => {
    const x0 = gx - s / 2;
    const z0 = cz2 - s / 2;
    oil.boxB(x0, 0.0205, z0, x0 + s, 0.0245, z0 + s, { tile: s, uvOff: [-x0 / s, -z0 / s] });
  };
  for (const [ox, oz] of [[-1.9, -14.6], [1.9, 14.3], [-2.0, 30], [2.0, -33], [-30, 1.7], [30, -1.7], [-45, -1.7], [44, 1.7], [2.0, -19.5]]) {
    stain(ox, oz, rng.range(0.9, 1.4));
  }
  const patch = k.g('patch');
  for (const [px, pz, ps] of [[-2.0, -26, 2.6], [2.1, 24, 2.2], [-34, 1.6, 2.4], [37, -1.8, 2.8], [2.0, 40, 2.0], [-47, -1.6, 2.2]]) {
    const x0 = px - ps / 2;
    const z0 = pz - ps / 2;
    patch.boxB(x0, 0.0195, z0, x0 + ps, 0.024, z0 + ps, { tile: ps, uvOff: [-x0 / ps, -z0 / ps] });
  }

  // ---------------------------------------------------------------- perimeter
  const pw = (x0, z0, x1, z1) => {
    k.g('concrete').boxB(x0, 0, z0, x1, 6, z1, { tile: 4, ao: 0.7, color: PAL.grey });
    k.col(x0, 0, z0, x1, 6, z1, 'concrete');
  };
  pw(-56, -56, 56, -55);
  pw(-56, 55, 56, 56);
  pw(-56, -56, -55, 56);
  pw(55, -56, 56, 56);

  // ---------------------------------------------------------------- buildings (solid blocks)
  const BUILDINGS = [];
  const B = (x0, z0, x1, z1, h, o) => {
    k.building((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, h, o);
    BUILDINGS.push([x0, z0, x1, z1, h, o]);
  };
  // north-west
  B(-30, -30, -6.5, -13, 10, { tint: PAL.ochre, doors: [{ face: 'e', at: 8.5, kind: 'shop' }, { face: 's', at: 14 }] });
  B(-30, -44, -8, -34, 7.5, { mat: 'brick', tint: PAL.white, doors: [{ face: 'n', at: 11 }, { face: 'e', at: 5, kind: 'shop' }] });
  B(-54, -30, -38, -8, 8.5, { tint: PAL.white, doors: [{ face: 'e', at: 11 }, { face: 's', at: 8, kind: 'shop' }] });
  B(-54, -48, -38, -34, 6.5, { tint: PAL.terracotta, doors: [{ face: 'n', at: 8 }, { face: 'e', at: 7 }] });
  // north-east
  B(6.5, -30, 28, -13, 9, { tint: PAL.cream, doors: [{ face: 'w', at: 4.2, kind: 'shop' }, { face: 's', at: 15 }], stairs: { face: 'w', u: 3, dir: 1 } });
  B(6.5, -44, 28, -34, 12, { mat: 'concrete', tint: PAL.grey, doors: [{ face: 'n', at: 10 }, { face: 'w', at: 5, kind: 'shop' }] });
  B(32, -48, 52, -36, 7.5, { mat: 'brick', tint: PAL.white, doors: [{ face: 'n', at: 10 }, { face: 'w', at: 6 }] });
  // south-west
  B(-30, 13, -6.5, 30, 8.5, { tint: PAL.sand, doors: [{ face: 'e', at: 8.5, kind: 'shop' }, { face: 'n', at: 19 }], stairs: { face: 'n', u: 3, dir: 1 } });
  B(-30, 34, -8, 44, 6.5, { mat: 'brick', tint: PAL.rose, doors: [{ face: 's', at: 11 }, { face: 'e', at: 5, kind: 'shop' }] });
  B(-54, 8, -38, 30, 7.5, { tint: PAL.cream, doors: [{ face: 'e', at: 11 }, { face: 'n', at: 8, kind: 'shop' }] });
  B(-54, 34, -38, 48, 9.5, { tint: PAL.paleBlue, doors: [{ face: 's', at: 8 }, { face: 'e', at: 7 }] });
  // south-east
  B(6.5, 13, 28, 28, 11, { mat: 'concrete', tint: PAL.sand, doors: [{ face: 'w', at: 7.5, kind: 'shop' }, { face: 'n', at: 10 }] });
  B(6.5, 34, 28, 44, 7, { tint: PAL.ochre, doors: [{ face: 's', at: 10 }, { face: 'w', at: 5, kind: 'shop' }] });
  B(32, 34, 52, 48, 8, { tint: PAL.white, doors: [{ face: 's', at: 10 }, { face: 'w', at: 7 }] });

  // ---------------------------------------------------------------- wind-blown sand banked against the walls
  for (const [x0, z0, x1, z1] of BUILDINGS) {
    const sand = k.g('sand');
    for (const [ax, az, bx, bz, nx, nz] of [[x0, z1, x1, z1, 0, 1], [x0, z0, x1, z0, 0, -1], [x1, z0, x1, z1, 1, 0], [x0, z0, x0, z1, -1, 0]]) {
      const n = rng.int(1, 3);
      const L = Math.hypot(bx - ax, bz - az);
      for (let i = 0; i < n; i++) {
        const t = rng.range(0.15, 0.85);
        const len = rng.range(0.9, 2.6);
        const dep = rng.range(0.45, 1.0);
        if (L < len * 1.4) continue;
        const cx = ax + (bx - ax) * t + nx * dep * 0.25;
        const cz = az + (bz - az) * t + nz * dep * 0.25;
        const fy = world.floorAt(cx, cz, 0.6);
        const a = len / 2;
        sand.sphere(cx, fy - 0.02, cz, nx ? dep : a, rng.range(0.1, 0.24), nx ? a : dep, { detail: 1, uvScale: 2 });
      }
    }
  }

  // ---------------------------------------------------------------- wall details (AC units, cables, lamps)
  const facesOf = (x0, z0, x1, z1) => [
    { dir: 'x', ox: x0, oz: z1, L: x1 - x0, sign: 1 },
    { dir: 'x', ox: x0, oz: z0, L: x1 - x0, sign: -1 },
    { dir: 'z', ox: x1, oz: z0, L: z1 - z0, sign: 1 },
    { dir: 'z', ox: x0, oz: z0, L: z1 - z0, sign: -1 },
  ];
  const decorate = (x0, z0, x1, z1, h, o) => {
    const rng = k.rng;
    for (const f of facesOf(x0, z0, x1, z1)) {
      const n = rng.int(0, 2);
      for (let i = 0; i < n; i++) {
        const u = rng.range(1.2, f.L - 1.2);
        const v = rng.range(2.9, Math.max(3.0, h - 1.3));
        if (rng.chance(0.6)) {
          P.acUnit(k, f, u, v);
          if (rng.chance(0.7)) P.wallCable(k, f, u + 0.3, v - 0.3, u + 0.3, 0.1);
        } else P.wallLamp(k, f, u, Math.min(h - 0.6, 3.1));
      }
      if (rng.chance(0.5)) {
        const u = rng.range(0.6, f.L - 0.6);
        P.wallCable(k, f, u, 0.05, u, Math.min(h - 0.4, rng.range(3, 6)));
      }
    }
  };
  for (const b of BUILDINGS) decorate(...b);

  // ---------------------------------------------------------------- enterable halls
  k.hall(32, -30, 52, -8, 7, [{ face: 'w', at: 11, w: 5, h: 4.2 }, { face: 's', at: 10, w: 5, h: 4.2 }, { face: 'n', at: 8, w: 3.5, h: 3.2 }], {
    mat: 'corr',
    tint: lin(0x9aa7ad),
    tile: 2,
  });
  k.hall(32, 8, 52, 28, 5.5, [{ face: 'w', at: 5.5, w: 6, h: 3.8 }, { face: 'w', at: 14.5, w: 6, h: 3.8 }, { face: 'n', at: 10, w: 4, h: 3.2 }], {
    mat: 'concrete',
    tint: PAL.grey,
  });

  // ---------------------------------------------------------------- hanging lamps in the halls
  for (const [x, z] of [[38, -23], [46, -23], [38, -14], [46, -14]]) P.hangLamp(k, x, z, 7, 1.5, 17);
  for (const [x, z] of [[38, 14], [46, 22]]) P.hangLamp(k, x, z, 5.5, 1.1, 13);

  // ---------------------------------------------------------------- street clutter
  for (const [x, z, n] of [[-6.0, -22, 3], [6.1, 15, 2], [-5.9, 27, 3], [6.0, -33, 2], [-30.6, 12, 3], [29.4, -21, 2], [-15.5, 4.4, 3], [16.5, -4.4, 2], [31.0, 19, 3], [-37.4, -6, 2]]) P.trashBags(k, x, z, n);
  for (const [x, z] of [[-2.6, -14.5], [2.8, -15.4], [2.5, 14.6], [-2.9, 15.2], [-11, 2.6], [12, -2.5]]) P.cone(k, x, z);
  for (const [x, z] of [[2.2, -28], [-2.3, 22], [-21, -1.6], [23, 1.7], [2.1, 40], [-2.2, -40]]) P.manhole(k, x, z);

  // ---------------------------------------------------------------- plaza
  k.g('concrete').boxB(-2.2, 0, -2.2, 2.2, 0.6, 2.2, { color: PAL.grey, tile: 3, ao: 0.8 });
  k.g('concrete').frustum(0, 0.6, 0, 1.3, 1.3, 0.7, 0.7, 3.8, { color: PAL.cream, tile: 3 });
  k.g('concrete').sphere(0, 4.75, 0, 0.42, 0.42, 0.42, { color: PAL.cream, detail: 2 });
  k.col(-2.2, 0, -2.2, 2.2, 0.6, 2.2, 'concrete');
  k.col(-0.65, 0.6, -0.65, 0.65, 5.1, 0.65, 'concrete');
  P.stall(k, -10, -7.5, 0, T.awnings[0]);
  P.stall(k, 10, -7.5, 0, T.awnings[1]);
  P.stall(k, -10, 7.5, Math.PI, T.awnings[2]);
  P.stall(k, 10, 7.5, Math.PI, T.awnings[3]);
  P.pickup(k, 8, 3, 0, T.cars[4]);
  P.planter(k, -12.5, 9.8);
  P.planter(k, 12.5, -9.8);
  P.sandbags(k, 0, -8.5, 0);
  P.sandbags(k, 0, 8.5, 0);
  P.crateStack(k, -7, -9.6, 0.2, 2);
  P.crateStack(k, 7.5, 9.6, 0.1, 3);
  P.barrel(k, 13.6, 8, T.barrels[1]);
  P.barrel(k, 14.1, 8.7, T.barrels[3]);
  P.bench(k, -14.2, -6, H);
  P.bench(k, 14.2, 6, -H);
  P.barrier(k, -4.5, -3.2, 0.25);
  P.barrier(k, 4.6, 3.4, 0.2);
  P.rubble(k, -13.5, -3.5, 1.3, 9);

  // ---------------------------------------------------------------- main street
  P.car(k, -3.3, -31, H, T.cars[0]);
  P.car(k, 3.3, -39, H, T.cars[1]);
  P.car(k, 3.3, 31, H, T.cars[2]);
  P.car(k, -3.3, 38, H, T.cars[4]);
  P.barrier(k, -1.4, -20, 0);
  P.barrier(k, 1.9, -18.2, 0.3);
  P.barrier(k, 1.4, 20, 0);
  P.barrier(k, -1.9, 18, 0.2);
  P.crateStack(k, 2.9, -26, 0.3, 3);
  P.crateStack(k, -2.9, 26, 0.2, 2);
  P.barrel(k, -3.7, -24, T.barrels[0]);
  P.barrel(k, -3.6, -24.8, T.barrels[2]);
  P.barrel(k, 3.7, 24, T.barrels[4]);
  for (const z of [-36, -18, 18, 36]) {
    P.lamp(k, -5.4, z, 1);
    P.lamp(k, 5.4, z, -1);
  }

  // ---------------------------------------------------------------- cross street (west / east)
  P.sandbags(k, -20, -1.2, H);
  P.sandbags(k, -26, 1.6, H);
  P.container(k, -46, -2.2, 0, T.containers[0]);
  P.car(k, -34, -2.4, 0, T.cars[3]);
  P.barrier(k, -41, 1.6, 0);
  P.barrier(k, -50, 1.3, 0.2);
  P.dumpster(k, -48, -6.8, 0);
  P.tires(k, -17, 5.9, 3);
  P.pipe(k, -44, 6.5, true, 2.4, 0.55);
  P.rubble(k, -36, -6.5, 1.5, 10);
  P.rubble(k, -22, 6.5, 1.2, 8);
  P.palm(k, -24, -6.3, 6.2);
  P.palm(k, -24, 6.3, 6.8);
  P.container(k, 40, 2.3, 0, T.containers[1]);
  P.container(k, 47.5, -2.2, 0, T.containers[2]);
  P.sandbags(k, 22, 1.4, H);
  P.sandbags(k, 30, -1.5, H);
  P.pickup(k, 36, -2.3, 0, T.cars[0]);
  P.barrier(k, 26, -2.2, 0);
  P.barrier(k, 52, 1.5, 0.3);
  P.barrel(k, 18, -6.3, T.barrels[1]);
  P.barrel(k, 18.7, -6.7, T.barrels[1]);
  P.tires(k, 53, -6.5, 4);
  P.dumpster(k, 50, 6.8, 0, lin(0x5a4a3a));
  P.palm(k, 24, -6.3, 6.6);
  P.palm(k, 24, 6.3, 6.0);

  // ---------------------------------------------------------------- west alley
  P.crateStack(k, -31.2, -22, 0.1, 3);
  P.crateStack(k, -36.8, -12, 0.2, 2);
  P.dumpster(k, -37.2, -27, H);
  P.barrel(k, -31, -8, T.barrels[3]);
  P.barrel(k, -31.1, -8.7, T.barrels[0]);
  P.car(k, -36.6, 14, H, T.cars[5]);
  P.crateStack(k, -31.3, 20, 0, 2);
  P.pipe(k, -36.9, 26, false, 2.4, 0.55);
  P.barrier(k, -33.5, 36, 0);
  P.sandbags(k, -34, -38, H);
  P.pallet(k, -31, 30, 0.1);
  P.rubble(k, -37, 4.6, 1.0, 7);
  // side alleys
  P.crate(k, -12, -32, 1, 0, 0.3);
  P.barrel(k, -22, -33.3, T.barrels[2]);
  P.dumpster(k, -27.5, -30.8, 0);
  P.crateStack(k, -14, 32, 0.2, 2);
  P.dumpster(k, -26, 30.8, 0, lin(0x3a4a5a));
  P.barrel(k, -20, 33.4, T.barrels[1]);
  P.crate(k, 12, -32.5, 1, 0, 0.2);
  P.car(k, 20, -32, 0, T.cars[3]);
  P.barrel(k, 26, -33.2, T.barrels[4]);
  P.dumpster(k, 10, 29, 0);
  P.crateStack(k, 20, 30.5, 0.1, 2);
  P.car(k, 24.5, 32.8, 0, T.cars[1]);
  // back yards
  P.dumpster(k, -50, -32.8, 0);
  P.rubble(k, -42, -32, 1.2, 8);
  P.pipe(k, -47, -31.3, true, 2.4, 0.5);
  P.dumpster(k, -50, 32.8, 0, lin(0x5a4a3a));
  P.tires(k, -42, 31.2, 3);
  P.pallet(k, 46, -33, 0.2);
  P.crateStack(k, 36, -33.2, 0, 2);
  P.tires(k, 50, 31, 4);
  P.crate(k, 38, 31.2, 1, 0, 0.4);

  // ---------------------------------------------------------------- east lane
  P.crateStack(k, 31.2, -26, 0, 2);
  P.barrel(k, 28.6, -16, T.barrels[0]);
  P.barrel(k, 28.7, -15.3, T.barrels[0]);
  P.pallet(k, 31.3, -10.5, 0);
  P.dumpster(k, 28.7, 16, H);
  P.crateStack(k, 31.3, 24, 0.1, 3);
  P.tires(k, 28.6, 31.5, 3);
  P.barrier(k, 30, 38, 0);

  // ---------------------------------------------------------------- warehouse interior
  P.crateStack(k, 34.6, -27.2, 0, 3);
  P.crateStack(k, 36.6, -27.3, 0.1, 2);
  P.crateStack(k, 44.5, -27.2, 0, 3);
  P.crateStack(k, 46.6, -27.0, 0.1, 2);
  P.crateStack(k, 40, -20, 0, 3);
  P.crateStack(k, 44, -17, 0.2, 2);
  P.crateStack(k, 48.5, -13.5, 0, 3);
  P.crate(k, 37, -13, 1, 0, 0.2);
  P.crate(k, 38.1, -12.9, 1, 0, -0.1, T.crateDark);
  P.container(k, 47, -22, H, T.containers[3]);
  P.barrel(k, 34, -10, T.barrels[2]);
  P.barrel(k, 34.7, -10.2, T.barrels[2]);
  P.barrel(k, 50.5, -29, T.barrels[4]);
  P.pallet(k, 46.5, -10.2, 0);
  P.pallet(k, 47.8, -10.3, 0.1);

  // ---------------------------------------------------------------- garage interior
  P.car(k, 42, 13.5, 0, T.cars[1]);
  P.pickup(k, 43, 22.5, 0, T.cars[2]);
  P.crate(k, 50.6, 10, 1.2, 0, 0, T.crateDark);
  P.tires(k, 34, 26.6, 4);
  P.tires(k, 35, 26.9, 2);
  P.barrel(k, 50.8, 20, T.barrels[3]);
  P.barrel(k, 50.8, 20.8, T.barrels[3]);
  P.dumpster(k, 37.5, 27, 0);
  P.crateStack(k, 49, 15.5, 0.2, 2);
  P.pallet(k, 36.5, 18, 0.3);

  // ---------------------------------------------------------------- spawn yards
  for (const s of [1, -1]) {
    P.sandbags(k, -18, 46.5 * s, 0);
    P.sandbags(k, 0, 46.5 * s, 0);
    P.sandbags(k, 18, 46.5 * s, 0);
    P.barrier(k, -8, 47 * s, 0.2);
    P.barrier(k, 9, 47 * s, -0.1);
    P.crateStack(k, -28, 47.2 * s, 0.2, 2);
    P.barrel(k, 28, 47.5 * s, T.barrels[s > 0 ? 1 : 0]);
    P.barrel(k, 28.7, 47.9 * s, T.barrels[s > 0 ? 1 : 0]);
    P.car(k, -36, 51 * s, 0, T.cars[s > 0 ? 2 : 5]);
    P.container(k, 37, 51.2 * s, 0, T.containers[s > 0 ? 3 : 4]);
    P.fence(k, -30, 53.5 * s, -18, 53.5 * s);
    P.fence(k, 18, 53.5 * s, 30, 53.5 * s);
  }

  // ---------------------------------------------------------------- power lines
  const poles = [P.powerPole(k, -17, -4.6, H), P.powerPole(k, -35, -4.6, H), P.powerPole(k, -52.5, -4.6, H)];
  P.wires(k, poles);
  const poles2 = [P.powerPole(k, -7.2, 44.5, 0), P.powerPole(k, -7.2, 30.5, 0)];
  P.wires(k, poles2);

  // ---------------------------------------------------------------- dry grass along walls
  for (let i = 0; i < 520; i++) {
    const x = rng.range(-54, 54);
    const z = rng.range(-54, 54);
    if (roadRects.some((r) => x > r[0] - 0.3 && x < r[2] + 0.3 && z > r[1] - 0.3 && z < r[3] + 0.3)) continue;
    if (world.overlaps(x - 0.25, 0.02, z - 0.25, x + 0.25, 0.4, z + 0.25)) continue;
    P.grass(k, x, z, rng.range(0.5, 1.1));
  }

  // ---------------------------------------------------------------- skyline (outside the walls, no collision)
  const sky = new RNG(4242);
  const tints = [PAL.sand, PAL.cream, PAL.ochre, PAL.white, PAL.grey, PAL.rose, PAL.terracotta];
  const far = (x, z, w, d, h) => k.building(x, z, w, d, h, { lod: true, noCollide: true, tint: sky.pick(tints), mat: sky.chance(0.3) ? 'brick' : 'plaster', floors: Math.round(h / 3.4) });
  for (let i = -3; i <= 3; i++) {
    const o = i * 17 + sky.range(-2, 2);
    far(o, -66 - sky.range(0, 4), sky.range(13, 17), 12, sky.range(7, 15));
    far(o, 66 + sky.range(0, 4), sky.range(13, 17), 12, sky.range(7, 15));
    far(-66 - sky.range(0, 4), o, 12, sky.range(13, 17), sky.range(7, 15));
    far(66 + sky.range(0, 4), o, 12, sky.range(13, 17), sky.range(7, 15));
  }
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.3;
    far(Math.cos(a) * 104, Math.sin(a) * 104, sky.range(14, 22), sky.range(14, 22), sky.range(16, 30));
  }

  // ---------------------------------------------------------------- E1 street clutter pass 1
  // Seeded props hugging walls and kerbs. Lanes, crossings and the middle of every walkway
  // stay clear so bots keep their paths; everything here sits at the wall side or half on the kerb.
  {
    const C = new RNG(9911);
    const WY = 0.12; // sidewalk top
    const tb = () => T.barrels[C.int(0, T.barrels.length - 1)];
    const spots = [
      // main avenue, west walk (wall fronts)
      [-6.05, -16, WY, 0, 'pallet'], [-6.05, -26, WY, 0, 'tires'], [-6.05, -38, WY, 0, 'trash'],
      [-6.05, -42, WY, 0, 'barrel'], [-6.05, 18, WY, H, 'sandbags'], [-6.05, 23, WY, 0, 'tires'],
      [-6.05, 31, WY, 0, 'pallet'], [-6.05, 40, WY, 0, 'barrel'],
      // main avenue, east walk
      [6.05, -17, WY, H, 'dumpster'], [6.05, -24, WY, 0, 'barrel2'], [6.05, -39, WY, 0, 'tires'],
      [6.05, -43, WY, 0, 'pallet'], [6.05, 20, WY, H, 'sandbags'], [6.05, 26, WY, 0, 'trash'],
      [6.05, 34, WY, 0, 'barrel'], [6.05, 42, WY, 0, 'tires'],
      // west road, building strip just off the kerb (ground level)
      [-18, -5.7, 0, 0, 'dumpster'], [-32, -5.7, 0, 0, 'tires'], [-46, -5.7, 0, 0, 'trash'],
      [-16, 5.7, 0, 0, 'pallet'], [-28, 5.7, 0, 0, 'barrel'], [-44, 5.7, 0, 0, 'sandbags'],
      // east road walks
      [17, -4.25, WY, 0, 'pallet'], [27, -4.25, WY, 0, 'tires'], [37, -4.25, WY, 0, 'trash'],
      [47, -4.25, WY, 0, 'barrel'], [19, 4.25, WY, 0, 'sandbags'], [29, 4.25, WY, 0, 'dumpster'],
      [41, 4.25, WY, 0, 'pallet'], [51, 4.25, WY, 0, 'tires'],
      // kerbside accents on the asphalt (cones have no collider)
      [-4.05, -30, 0, 0, 'cone'], [4.05, 44, 0, 0, 'tires'], [-4.05, 36, 0, 0, 'cone'],
    ];
    for (const [x, z, y, ry0, kind] of spots) {
      const ry = ry0 + C.range(-0.1, 0.1);
      if (kind === 'pallet') P.pallet(k, x, z, ry, y);
      else if (kind === 'tires') P.tires(k, x, z, C.int(2, 4), y);
      else if (kind === 'trash') P.trashBags(k, x, z, C.int(2, 4), y);
      else if (kind === 'sandbags') P.sandbags(k, x, z, ry, C.range(2.2, 3.0), C.int(3, 4), y);
      else if (kind === 'dumpster') P.dumpster(k, x, z, ry, C.chance(0.5) ? lin(0x3f5a44) : lin(0x6a4a36), y);
      else if (kind === 'barrel') P.barrel(k, x, z, tb(), y);
      else if (kind === 'barrel2') {
        P.barrel(k, x, z, tb(), y);
        P.barrel(k, x + 0.6, z + 0.45, tb(), y);
      } else if (kind === 'cone') P.cone(k, x, z, y);
    }
  }

  // ---------------------------------------------------------------- E2 building detail
  // Cables strung across the streets + the east road finally gets poles and wires.
  {
    P.spanCable(k, -6.5, 7.5, -20, 6.5, 7, -20, 1.3);
    P.spanCable(k, -8, 6.5, -36, 6.5, 8, -36, 1.5);
    P.spanCable(k, -6.5, 7, 20, 6.5, 7.5, 20, 1.3);
    P.spanCable(k, -8, 5.5, 38, 6.5, 6, 38, 1.4);
    P.spanCable(k, -45, 7, -8, -45, 6.5, 8, 1.2);
    P.spanCable(k, -26, 7, -13, -26, 7, 13, 1.8);
    P.spanCable(k, 20, 7, -13, 20, 7.5, 13, 1.8);
    P.spanCable(k, 44, 6, -36, 44, 7, 34, 2.6);
    const ep = [P.powerPole(k, 22, -4.6, H), P.powerPole(k, 40, -4.6, H), P.powerPole(k, 52, -4.6, H)];
    P.wires(k, ep);
  }

  // ---------------------------------------------------------------- E3 vegetation
  // More palms on the avenues and sand strips, dry bushes in the alleys, grass along the
  // border sand. Own RNG so the original map sequence stays untouched.
  {
    const V = new RNG(3311);
    for (const [x, z] of [
      [-5.7, -32], [-5.7, 14], [-5.7, 36], [5.7, -14],
      [-40, -6.3], [-40, 6.3], [34, -6.3], [40, 6.3],
    ]) P.palm(k, x, z, V.range(5.6, 7.2));
    for (const [x, z] of [
      [-16.5, -6.8], [16.5, 6.8], [-36, -6.8], [36, 6.8], [-48, -7], [48, 7],
      [-20, -32], [-12, -32], [16, -32], [-20, 32], [-12, 32], [16, 31], [-46, -32], [44, -32],
    ]) P.dryBush(k, x, z, V.range(0.8, 1.3));
    // dense grass band along the border sand and through the building alleys
    for (let i = 0; i < 160; i++) {
      let x, z;
      if (V.chance(0.6)) {
        const side = V.int(0, 3);
        const t = V.range(-54, 54);
        const d = V.range(51.5, 55);
        if (side === 0) { x = t; z = -d; } else if (side === 1) { x = t; z = d; } else if (side === 2) { x = -d; z = t; } else { x = d; z = t; }
      } else {
        x = V.range(-30, 30);
        z = V.chance(0.5) ? V.range(-34, -30) : V.range(30, 34);
      }
      if (roadRects.some((r) => x > r[0] - 0.3 && x < r[2] + 0.3 && z > r[1] - 0.3 && z < r[3] + 0.3)) continue;
      if (world.overlaps(x - 0.25, 0.02, z - 0.25, x + 0.25, 0.4, z + 0.25)) continue;
      P.grass(k, x, z, V.range(0.5, 1.1));
    }
  }

  // ---------------------------------------------------------------- E4 vehicles: wrecks + battle damage
  {
    P.car(k, -3.3, -44, H, T.cars[3], { wreck: true, flat: [[1, -1]] });
    P.car(k, -3.3, 44, H, T.cars[5], { door: 'l' });
    P.car(k, -44, 2.4, 0, T.cars[0], { wreck: true, door: 'r', flat: [[1, 1], [-1, 1]] });
    P.car(k, 44, -2.4, 0, T.cars[4], { flat: [[-1, -1]] });
    P.car(k, 13, -32, 0, T.cars[2], { wreck: true, door: 'r' });
  }

  // ---------------------------------------------------------------- E6 ground blending: wind-blown sand
  // spilling over the hard edges — road ends onto the border sand, alley mouths onto the
  // walks/avenue, plaza corners. Own seed; floorAt puts each dome on whatever it overlaps.
  {
    const D = new RNG(610);
    const sand = k.g('sand');
    const drift = (cx, cz, rx, rz, h) => {
      const fy = world.floorAt(cx, cz, 0.6);
      sand.sphere(cx, fy - 0.015, cz, rx, h, rz, { detail: 1, uvScale: 2 });
      if (D.chance(0.5)) sand.sphere(cx + D.range(-0.8, 0.8), fy - 0.02, cz + D.range(-0.7, 0.7), rx * 0.55, h * 0.7, rz * 0.55, { detail: 1, uvScale: 2 });
    };
    // N-S avenue ends
    drift(-2.6, 45.3, 2.4, 1.7, 0.11);
    drift(2.5, -45.5, 2.6, 1.6, 0.12);
    drift(-1.7, -45.1, 1.8, 1.4, 0.09);
    drift(2.9, 45.7, 2.1, 1.8, 0.1);
    // E-W road ends
    drift(-53.3, -1.6, 1.7, 2.3, 0.11);
    drift(-53.5, 1.5, 1.5, 1.9, 0.09);
    drift(53.4, -1.5, 1.8, 2.1, 0.1);
    drift(53.3, 1.7, 1.5, 2.0, 0.09);
    // sand alleys spilling onto the walks and the avenue (both rows)
    drift(6.3, -31.7, 1.6, 1.9, 0.12);
    drift(4.8, -32.3, 1.7, 1.5, 0.1);
    drift(-6.3, -31.9, 1.5, 1.8, 0.12);
    drift(-4.8, -32.2, 1.6, 1.4, 0.1);
    drift(6.3, 31.8, 1.5, 1.7, 0.11);
    drift(-6.3, 31.6, 1.6, 1.8, 0.11);
    drift(4.8, 31.9, 1.5, 1.4, 0.1);
    drift(-4.8, 31.7, 1.6, 1.3, 0.1);
    // plaza paving meeting the border sand
    drift(15.5, 7.6, 2.0, 1.6, 0.1);
    drift(-15.5, -7.4, 2.1, 1.5, 0.1);
    drift(15.4, -7.8, 1.8, 1.6, 0.09);
    drift(-15.4, 7.5, 1.9, 1.5, 0.1);
  }

  const group = k.build(scene);
  const nav = new NavGrid(world, BOUNDS, 0.5, 0.38);

  const spawns = {
    blue: [-25, -15, -5, 5, 15, 25].map((x) => ({ x, z: 50.5, yaw: 0 })),
    red: [-25, -15, -5, 5, 15, 25].map((x) => ({ x, z: -50.5, yaw: Math.PI })),
    neutral: [
      [-50, -32],
      [-50, 32],
      [50, -33],
      [50, 31],
      [-34, -42],
      [-34, 42],
      [30, -42],
      [30, 42],
    ].map(([x, z]) => ({ x, z, yaw: z > 0 ? 0 : Math.PI })),
  };
  const hotspots = [
    [0, -6], [0, 6], [-10, 0], [10, 0], [-34, -20], [-34, 20], [-34, 0], [30, -20], [30, 20], [30, 0],
    [-18, -32], [18, -32], [-18, 32], [18, 32], [0, -35], [0, 35], [-45, 0], [45, 0], [42, -19], [42, 18],
    [-46, -32], [-46, 32], [42, -33], [42, 31], [0, -47], [0, 47], [-20, 47], [20, 47], [-20, -47], [20, -47],
  ].map(([x, z]) => ({ x, z }));

  return { group, world, nav, spawns, hotspots, bounds: BOUNDS, lamps: k.lamps, interiors: k.interiors };
}

export { THREE };
