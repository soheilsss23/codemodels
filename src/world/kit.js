// Kit: the construction toolkit for the level. It writes visuals into per-material GeoBuilders
// (merged later into a few meshes) and registers AABB colliders in the collision World.
import * as THREE from 'three';
import { GeoBuilder } from '../engine/geo.js';
import { RNG, lin, mulc } from '../engine/util.js';
import { makeSign } from '../engine/textures.js';
import { skyVisify } from '../engine/skyvis.js';

export const F_NOBULLET = 1; // blocks movement but not bullets / line of sight (chain-link fences)
const WHITE = [1, 1, 1];
const FRAME = lin(0x3a322b);
const SILL = lin(0xb8b0a0);

export const PAL = {
  sand: lin(0xd8c7a0),
  cream: lin(0xe6dcc4),
  ochre: lin(0xc9a66b),
  rose: lin(0xcfa58c),
  white: lin(0xefeadc),
  grey: lin(0xb9b4a8),
  terracotta: lin(0xb9785a),
  paleBlue: lin(0xa9bcc4),
  olive: lin(0xa7a57e),
  rust: lin(0x9a5a3c),
  steel: lin(0x8d9499),
  dark: lin(0x2a2622),
};
const SHUTTERS = [lin(0x4f6b5a), lin(0x3f5f78), lin(0x6b4a34), lin(0x7a6a3e), lin(0x5a3a34)];
const DOORS = [lin(0x5a4030), lin(0x3f5a52), lin(0x40506a), lin(0x6a2f28), lin(0x4a4a48)];
const AWNINGS = [lin(0xa8452f), lin(0x2f6a78), lin(0xc9a23a), lin(0x4f7a45), lin(0xd8d0c0), lin(0x8a3a5a)];
const SIGNS = [
  ['MARKET', '#7a2e22', '#e9dcc0'],
  ['CAFE', '#234a52', '#f0e2c0'],
  ['HOTEL', '#3a2f5a', '#f2e6c8'],
  ['BAKERY', '#8a5a1e', '#fff2d0'],
  ['BOOKS', '#2f4a2f', '#e8e0c0'],
  ['TEA HOUSE', '#6a2a3a', '#f4e4c4'],
  ['PHARMACY', '#1f5a4a', '#f4f4e8'],
  ['GARAGE', '#33373b', '#e8b23a'],
  ['TAILOR', '#5a3a6a', '#f0dcc0'],
  ['RADIO', '#7a3a1a', '#f4e8c8'],
];

export const SURF = {
  plaster: 'concrete',
  concrete: 'concrete',
  brick: 'concrete',
  sand: 'sand',
  asphalt: 'concrete',
  paving: 'concrete',
  corr: 'metal',
  paint: 'metal',
  wood: 'wood',
  burlap: 'fabric',
  fabric: 'fabric',
};

/** wbox with chamfered edges (doors, shutters, steps, boards). */
export function wboxR(g, f, u0, u1, v0, v1, d0, d1, opt) {
  wbox(g, f, u0, u1, v0, v1, d0, d1, { bevel: 0.012, ...opt });
}
/** Box given in wall coordinates: u along the wall, v up, d = depth measured inward from the outer face. */
export function wbox(g, f, u0, u1, v0, v1, d0, d1, opt) {
  let x0;
  let x1;
  let z0;
  let z1;
  if (f.dir === 'x') {
    x0 = f.ox + u0;
    x1 = f.ox + u1;
    z0 = f.oz - f.sign * d0;
    z1 = f.oz - f.sign * d1;
  } else {
    z0 = f.oz + u0;
    z1 = f.oz + u1;
    x0 = f.ox - f.sign * d0;
    x1 = f.ox - f.sign * d1;
  }
  const xa = Math.min(x0, x1);
  const za = Math.min(z0, z1);
  const xb = Math.max(x0, x1);
  const zb = Math.max(z0, z1);
  // rbox wants a CENTRE and positive sizes — passing the min-corner as cy drew every
  // bevelled fixture (shutters, doors, steps, treads) half-buried below the floor.
  if (opt && opt.bevel !== undefined) g.rbox((xa + xb) / 2, (v0 + v1) / 2, (za + zb) / 2, xb - xa, v1 - v0, zb - za, opt);
  else g.boxB(xa, v0, za, xb, v1, zb, opt);
}

/**
 * Split a merged geometry into spatial chunks (grid cells on the XZ plane) so the renderer can frustum-cull
 * the parts of the map that are off screen. Vertices are copied, so each chunk is self-contained.
 */
export function chunkGeometry(geo, cell = 32, half = 112) {
  const pos = geo.attributes.position.array;
  const idx = geo.index.array;
  const n = Math.round((half * 2) / cell);
  const buckets = new Map();
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3;
    const b = idx[t + 1] * 3;
    const c = idx[t + 2] * 3;
    const cx = (pos[a] + pos[b] + pos[c]) / 3;
    const cz = (pos[a + 2] + pos[b + 2] + pos[c + 2]) / 3;
    const kx = Math.min(n - 1, Math.max(0, Math.floor((cx + half) / cell)));
    const kz = Math.min(n - 1, Math.max(0, Math.floor((cz + half) / cell)));
    const key = kz * n + kx;
    let arr = buckets.get(key);
    if (!arr) buckets.set(key, (arr = []));
    arr.push(idx[t], idx[t + 1], idx[t + 2]);
  }
  const names = Object.keys(geo.attributes);
  const remap = new Int32Array(geo.attributes.position.count).fill(-1);
  const out = [];
  for (const arr of buckets.values()) {
    let count = 0;
    const index = new Uint32Array(arr.length);
    for (let i = 0; i < arr.length; i++) {
      const v = arr[i];
      if (remap[v] < 0) remap[v] = count++;
      index[i] = remap[v];
    }
    const g = new THREE.BufferGeometry();
    for (const name of names) {
      const src = geo.attributes[name].array;
      const size = geo.attributes[name].itemSize;
      const dst = new Float32Array(count * size);
      for (let v = 0; v < remap.length; v++) {
        const r = remap[v];
        if (r < 0) continue;
        for (let k = 0; k < size; k++) dst[r * size + k] = src[v * size + k];
      }
      g.setAttribute(name, new THREE.BufferAttribute(dst, size));
    }
    g.setIndex(new THREE.BufferAttribute(count > 65535 ? index : new Uint16Array(index), 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    out.push(g);
    for (let i = 0; i < arr.length; i++) remap[arr[i]] = -1;
  }
  return out;
}

export class Kit {
  constructor(mats, world, seed = 7) {
    this.mats = mats;
    this.world = world;
    this.rng = new RNG(seed);
    this.geo = {};
    this.extras = [];
    this.lamps = [];
    this.interiors = []; // enterable halls: bounds for the rain-wetness check
  }

  g(name) {
    return (this.geo[name] ||= new GeoBuilder());
  }

  col(x0, y0, z0, x1, y1, z1, surf = 'concrete', flags = 0) {
    return this.world.addBox(Math.min(x0, x1), y0, Math.min(z0, z1), Math.max(x0, x1), y1, Math.max(z0, z1), surf, flags);
  }

  /** Merge everything into meshes per material and map cell (frustum-cullable chunks). */
  build(scene) {
    const group = new THREE.Group();
    group.name = 'level';
    let chunks = 0;
    for (const name of Object.keys(this.geo)) {
      const gb = this.geo[name];
      if (gb.empty) continue;
      const mat = this.mats[name];
      if (!mat) throw new Error('unknown material ' + name);
      const full = gb.build();
      const noShadow = name === 'line' || name === 'grass';
      for (const g of chunkGeometry(full)) {
        const mesh = new THREE.Mesh(g, mat);
        mesh.name = 'level:' + name;
        mesh.castShadow = !noShadow;
        mesh.receiveShadow = true;
        if (name === 'line' || name === 'grass' || name === 'frond') mesh.renderOrder = 2;
        group.add(mesh);
        chunks++;
      }
      full.dispose();
    }
    for (const e of this.extras) group.add(e);
    scene.add(group);
    group.userData.chunks = chunks;
    return group;
  }

  /**
   * Wall slab with rectangular holes. `f` = {dir, ox, oz, L, sign}; openings = [{u0,u1,v0,v1,kind}].
   * o: { d0 (outer face depth offset), tile, ao, collide, surf }
   */
  wall(mat, tint, f, H, T, openings, o = {}) {
    const g = this.g(mat);
    const d0 = o.d0 || 0;
    const us = new Set([0, f.L]);
    for (const op of openings) {
      us.add(Math.min(f.L, Math.max(0, op.u0)));
      us.add(Math.min(f.L, Math.max(0, op.u1)));
    }
    const U = [...us].sort((a, b) => a - b);
    const opt = { color: tint, tile: o.tile || 2.4, ao: o.ao === undefined ? 0.78 : o.ao };
    const emit = (ua, ub, va, vb) => {
      if (ub - ua < 1e-3 || vb - va < 1e-3) return;
      wbox(g, f, ua, ub, va, vb, d0, d0 + T, { ...opt, noBottom: va <= 0.001 });
      if (o.collide) {
        let x0;
        let x1;
        let z0;
        let z1;
        if (f.dir === 'x') {
          x0 = f.ox + ua;
          x1 = f.ox + ub;
          z0 = f.oz - f.sign * d0;
          z1 = f.oz - f.sign * (d0 + T);
        } else {
          z0 = f.oz + ua;
          z1 = f.oz + ub;
          x0 = f.ox - f.sign * d0;
          x1 = f.ox - f.sign * (d0 + T);
        }
        this.col(x0, va, z0, x1, vb, z1, o.surf || SURF[mat] || 'concrete');
      }
    };
    for (let i = 0; i < U.length - 1; i++) {
      const ua = U[i];
      const ub = U[i + 1];
      const mid = (ua + ub) / 2;
      const ops = openings.filter((op) => op.u0 <= mid && op.u1 >= mid).sort((a, b) => a.v0 - b.v0);
      let cur = 0;
      for (const op of ops) {
        if (op.v0 > cur + 1e-3) emit(ua, ub, cur, op.v0);
        cur = Math.max(cur, op.v1);
      }
      if (cur < H - 1e-3) emit(ua, ub, cur, H);
    }
  }

  _window(f, op, o) {
    const D = 0.2;
    const t = 0.055;
    const fr = this.g('wood');
    const fc = o.frame || FRAME;
    const curtain = this.rng.chance(0.22);
    const lit = !curtain && this.rng.chance(0.12);
    // a dim room behind the glass: back wall, optional furniture mass, curtain or lamplight
    const v = this.rng.range(0.035, 0.1);
    const room = curtain ? [0.5, 0.4, 0.31] : lit ? [0.52, 0.38, 0.22] : [v, v * 1.05, v * 1.3];
    const dk = this.g('dark');
    wbox(dk, f, op.u0 - 0.05, op.u1 + 0.05, op.v0 - 0.05, op.v1 + 0.05, 0.265, 0.285, { color: room, ao: 1 });
    if (!curtain && !lit && this.rng.chance(0.45)) {
      const fv = v * 0.55;
      wbox(dk, f, op.u0, op.u1, op.v0, op.v0 + this.rng.range(0.35, 0.7), 0.238, 0.262, { color: [fv, fv * 1.05, fv * 1.2], ao: 1 });
    }
    if (curtain) wbox(dk, f, op.u0 - 0.02, op.u1 + 0.02, op.v0 - 0.02, op.v1 + 0.02, 0.24, 0.256, { color: [0.46, 0.36, 0.27], ao: 1 });
    const gTint = this.rng.range(0.86, 1.04);
    wbox(this.g('glass'), f, op.u0 - 0.02, op.u1 + 0.02, op.v0 - 0.02, op.v1 + 0.02, D, D + 0.03, { color: [gTint * 0.95, gTint * 0.98, gTint * 1.04] });
    const fo = { color: fc, tile: 1, ao: 1 };
    wbox(fr, f, op.u0, op.u1, op.v0, op.v0 + t, D - 0.05, D, fo);
    wbox(fr, f, op.u0, op.u1, op.v1 - t, op.v1, D - 0.05, D, fo);
    wbox(fr, f, op.u0, op.u0 + t, op.v0, op.v1, D - 0.05, D, fo);
    wbox(fr, f, op.u1 - t, op.u1, op.v0, op.v1, D - 0.05, D, fo);
    const um = (op.u0 + op.u1) / 2;
    const vm = (op.v0 + op.v1) / 2;
    wbox(fr, f, um - 0.02, um + 0.02, op.v0, op.v1, D - 0.04, D, fo);
    wbox(fr, f, op.u0, op.u1, vm - 0.02, vm + 0.02, D - 0.04, D, fo);
    wbox(this.g('concrete'), f, op.u0 - 0.1, op.u1 + 0.1, op.v0 - 0.07, op.v0, -0.09, D, { color: SILL, tile: 2 });
    if (o.shutters) {
      const sw = (op.u1 - op.u0) / 2;
      const so = { color: o.shutters, tile: 1.5, ao: 1 };
      wboxR(fr, f, op.u0 - sw - 0.02, op.u0 - 0.02, op.v0, op.v1, -0.05, 0, so);
      wboxR(fr, f, op.u1 + 0.02, op.u1 + sw + 0.02, op.v0, op.v1, -0.05, 0, so);
    }
    if (this.rng.chance(0.12)) {
      wbox(this.g('paint'), f, op.u0 + 0.1, op.u0 + 0.95, op.v0 - 0.72, op.v0 - 0.18, -0.42, 0, { color: lin(0xc9c7c0), tile: 2, ao: 1 });
    }
  }

  /** Security bars over a ground-floor window. */
  _grille(f, op) {
    const dk = this.g('dark');
    const o = { color: PAL.dark, ao: 1 };
    const n = 4;
    for (let i = 0; i <= n; i++) {
      const u = op.u0 + (i / n) * (op.u1 - op.u0);
      wbox(dk, f, u - 0.008, u + 0.008, op.v0, op.v1, -0.03, -0.014, o);
    }
    for (const v of [op.v0 + 0.25, op.v1 - 0.25]) wbox(dk, f, op.u0, op.u1, v - 0.008, v + 0.008, -0.034, -0.018, o);
  }

  /** Small balcony with a slab and a barred railing under an upper-floor window. */
  _balcony(f, op) {
    const c = this.g('concrete');
    const dk = this.g('dark');
    const u0 = op.u0 - 0.35;
    const u1 = op.u1 + 0.35;
    const v = op.v0 - 0.12;
    const out = 0.85;
    const top = v + 0.95;
    const o = { color: PAL.dark, ao: 1 };
    wbox(c, f, u0, u1, v - 0.1, v, -out, 0, { color: PAL.grey, tile: 2, ao: 1 });
    wbox(dk, f, u0 + 0.03, u1 - 0.03, top - 0.03, top, -out + 0.02, -out + 0.06, o);
    for (const uu of [u0 + 0.03, u1 - 0.07]) wbox(dk, f, uu, uu + 0.04, top - 0.03, top, -out + 0.02, 0, o);
    const n = Math.round((u1 - u0) / 0.14);
    for (let i = 0; i <= n; i++) {
      const uu = u0 + 0.03 + (i / n) * (u1 - u0 - 0.06);
      wbox(dk, f, uu, uu + 0.02, v, top - 0.03, -out + 0.03, -out + 0.05, o);
    }
    for (const uu of [u0 + 0.03, u1 - 0.05]) for (const d of [-0.45, -0.02]) wbox(dk, f, uu, uu + 0.02, v, top - 0.03, d, d + 0.02, o);
  }

  _door(f, op, o) {
    const fr = this.g('wood');
    const col = o.door || this.rng.pick(DOORS);
    // recessed leaf: frame lines a 17 cm reveal, dark room seals behind it
    wboxR(fr, f, op.u0 + 0.06, op.u1 - 0.06, 0, op.v1 - 0.06, 0.165, 0.215, { color: col, tile: 1.5, ao: 0.85 });
    const roomCol = this.rng.chance(0.1) ? [0.4, 0.28, 0.16] : [0.045, 0.04, 0.05];
    wbox(this.g('dark'), f, op.u0 - 0.05, op.u1 + 0.05, -0.02, op.v1 + 0.05, 0.176, 0.278, { color: roomCol, ao: 1 });
    const fo = { color: FRAME, tile: 1, ao: 1 };
    wboxR(fr, f, op.u0, op.u0 + 0.07, 0, op.v1, 0.02, 0.175, fo);
    wboxR(fr, f, op.u1 - 0.07, op.u1, 0, op.v1, 0.02, 0.175, fo);
    wboxR(fr, f, op.u0, op.u1, op.v1 - 0.07, op.v1, 0.02, 0.175, fo);
    wbox(this.g('concrete'), f, op.u0 - 0.25, op.u1 + 0.25, 0, 0.16, -0.55, 0, { color: SILL, tile: 2, ao: 1 });
    const cx = f.dir === 'x' ? f.ox + (op.u0 + op.u1) / 2 : f.ox - f.sign * 0.27;
    const cz = f.dir === 'x' ? f.oz - f.sign * 0.27 : f.oz + (op.u0 + op.u1) / 2;
    const hx = f.dir === 'x' ? (op.u1 - op.u0) / 2 + 0.25 : 0.27;
    const hz = f.dir === 'x' ? 0.27 : (op.u1 - op.u0) / 2 + 0.25;
    this.col(cx - hx, 0, cz - hz, cx + hx, 0.16, cz + hz, 'concrete');
  }

  _shop(f, op, o) {
    const dd = op.dd || {};
    wboxR(this.g('corr'), f, op.u0, op.u1, 0, op.v1, 0.1, 0.16, { color: dd.col || lin(0x8d989c), tile: 1.2, ao: 0.8 });
    // dark interior behind the shutter (seals the wall cut at grazing angles)
    wbox(this.g('dark'), f, op.u0 - 0.05, op.u1 + 0.05, -0.02, op.v1 + 0.05, 0.176, 0.278, { color: [0.05, 0.045, 0.05], ao: 1 });
    const s = dd.sign || this.rng.pick(SIGNS);
    this.sign(f, (op.u0 + op.u1) / 2, op.v1 + 0.6, op.u1 - op.u0 + 0.4, 0.72, s[0], s[1], s[2]);
    this.awning(f, op.u0 - 0.25, op.u1 + 0.25, op.v1 + 0.2, dd.awning || this.rng.pick(AWNINGS));
    // projecting blade sign at the shop edge (half the storefronts get one)
    if (this.rng.chance(0.55)) {
      const side = op.u1 + 0.52 <= f.L - 0.1 ? op.u1 + 0.52 : op.u0 - 0.52;
      if (side >= 0.1) this.bladeSign(f, side, op.v1 + 0.5, 0.6, 0.88, s[0], s[1], s[2]);
    }
  }

  /** Slanted cloth canopy above a door / shop. */
  awning(f, u0, u1, v, color) {
    const um = (u0 + u1) / 2;
    const out = 0.75;
    const g = this.g('fabric');
    const tilt = 0.32;
    if (f.dir === 'x') {
      g.box(f.ox + um, v + 0.18, f.oz + f.sign * out, u1 - u0, 0.04, 1.7, { color, tile: 0.5, rx: f.sign * tilt, ao: 1 });
    } else {
      g.box(f.ox + f.sign * out, v + 0.18, f.oz + um, 1.7, 0.04, u1 - u0, { color, tile: 0.5, rz: -f.sign * tilt, ao: 1 });
    }
  }

  /** Projecting blade sign hung perpendicular to the wall — readable from both directions. */
  bladeSign(f, u, v, proj, h, text, bg, fg) {
    const tex = makeSign(text, bg, fg);
    const nx = f.dir === 'x' ? 0 : f.sign;
    const nz = f.dir === 'x' ? f.sign : 0;
    const wx = f.dir === 'x' ? f.ox + u : f.ox;
    const wz = f.dir === 'x' ? f.oz : f.oz + u;
    const cx = wx + nx * (proj / 2 + 0.05);
    const cz = wz + nz * (proj / 2 + 0.05);
    const yaw = f.dir === 'x' ? Math.PI / 2 : 0;
    for (const s of [0, 1]) {
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(proj, h),
        skyVisify(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.75, metalness: 0 }))
      );
      mesh.position.set(cx, v, cz);
      mesh.rotation.y = yaw + s * Math.PI;
      mesh.receiveShadow = true;
      this.extras.push(mesh);
    }
    // top and bottom rails double as the brackets back to the wall
    const fr = this.g('dark');
    const o = { color: PAL.dark, tile: 1, ao: 1 };
    if (f.dir === 'x') {
      fr.box(wx, v + h / 2 + 0.03, cz, 0.06, 0.06, proj + 0.12, o);
      fr.box(wx, v - h / 2 - 0.03, cz, 0.06, 0.06, proj + 0.12, o);
    } else {
      fr.box(cx, v + h / 2 + 0.03, wz, proj + 0.12, 0.06, 0.06, o);
      fr.box(cx, v - h / 2 - 0.03, wz, proj + 0.12, 0.06, 0.06, o);
    }
  }

  /** Textured sign board on a wall face. */
  sign(f, u, v, w, h, text, bg, fg) {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      skyVisify(new THREE.MeshStandardMaterial({ map: makeSign(text, bg, fg), roughness: 0.75, metalness: 0 }))
    );
    const yaw = f.dir === 'x' ? (f.sign > 0 ? 0 : Math.PI) : f.sign > 0 ? Math.PI / 2 : -Math.PI / 2;
    const nx = f.dir === 'x' ? 0 : f.sign;
    const nz = f.dir === 'x' ? f.sign : 0;
    const px = (f.dir === 'x' ? f.ox + u : f.ox) + nx * 0.08;
    const pz = (f.dir === 'x' ? f.oz : f.oz + u) + nz * 0.08;
    mesh.position.set(px, v, pz);
    mesh.rotation.y = yaw;
    mesh.receiveShadow = true;
    this.extras.push(mesh);
    wboxR(this.g('wood'), f, u - w / 2 - 0.04, u + w / 2 + 0.04, v - h / 2 - 0.04, v + h / 2 + 0.04, -0.07, 0, { color: FRAME, tile: 1, ao: 1 });
  }

  /**
   * Solid building: four wall shells with recessed windows, plinth, cornice, parapet, roof clutter.
   * o: { mat, tint, floors, doors:[{face,at,kind,w,h,sign,col}], shutters, frame, lod, noCollide, roof, stairs:{face,u,dir} }
   */
  building(cx, cz, w, d, h, o = {}) {
    const rng = this.rng;
    const x0 = cx - w / 2;
    const x1 = cx + w / 2;
    const z0 = cz - d / 2;
    const z1 = cz + d / 2;
    const mat = o.mat || 'plaster';
    const tint = o.tint || PAL.sand;
    const floors = o.floors || Math.max(1, Math.round(h / 3.3));
    const fh = h / floors;
    const lod = !!o.lod;
    const shutters = o.shutters === undefined ? (rng.chance(0.55) ? rng.pick(SHUTTERS) : null) : o.shutters;
    const faces = [
      { name: 's', dir: 'x', ox: x0, oz: z1, L: w, sign: 1 },
      { name: 'n', dir: 'x', ox: x0, oz: z0, L: w, sign: -1 },
      { name: 'e', dir: 'z', ox: x1, oz: z0, L: d, sign: 1 },
      { name: 'w', dir: 'z', ox: x0, oz: z0, L: d, sign: -1 },
    ];
    if (!o.noCollide) this.col(x0, 0, z0, x1, h, z1, SURF[mat] || 'concrete');
    for (const f of faces) {
      const ops = [];
      const gf = (o.doors || []).filter((dd) => dd.face === f.name);
      for (const dd of gf) {
        const hw = (dd.w || (dd.kind === 'shop' ? 2.8 : 1.25)) / 2;
        ops.push({ u0: dd.at - hw, u1: dd.at + hw, v0: 0, v1: dd.h || (dd.kind === 'shop' ? 2.7 : 2.25), kind: dd.kind || 'door', dd });
      }
      const cols = Math.max(1, Math.floor((f.L - 1.8) / 2.6));
      const pitch = (f.L - 1.8) / cols;
      for (let fl = 0; fl < floors; fl++) {
        for (let c = 0; c < cols; c++) {
          const u = 0.9 + pitch * (c + 0.5);
          if (fl === 0 && gf.some((dd) => Math.abs(dd.at - u) < (dd.w || 1.25) / 2 + 0.95)) continue;
          if (rng.chance(lod ? 0.1 : 0.14)) continue;
          const v0 = fl * fh + (fl === 0 ? 1.05 : 1.0);
          ops.push({ u0: u - 0.58, u1: u + 0.58, v0, v1: v0 + 1.4, kind: 'window' });
        }
      }
      this.wall(mat, tint, f, h, 0.28, lod ? [] : ops, { tile: o.tile || 2.4 });
      if (lod) {
        for (const op of ops) {
          if (op.kind === 'window') {
            wbox(this.g('glass'), f, op.u0, op.u1, op.v0, op.v1, -0.03, 0, { color: [0.8, 0.85, 0.9] });
            wbox(this.g('dark'), f, op.u0 - 0.02, op.u1 + 0.02, op.v0 - 0.02, op.v1 + 0.02, 0.01, 0.05, { color: [0.05, 0.055, 0.075], ao: 1 });
          }
        }
        continue;
      }
      const gops = ops
        .filter((p) => p.kind !== 'window')
        .map((p) => ({ u0: p.u0 - 0.05, u1: p.u1 + 0.05, v0: 0, v1: 0.9 }));
      this.wall(o.base || 'concrete', mulc(tint, 0.62), f, 0.9, 0.07, gops, { d0: -0.07, tile: 3, ao: 0.7 });
      wbox(this.g('concrete'), f, -0.09, f.L + 0.09, h - 0.22, h - 0.04, -0.09, 0.05, { color: mulc(tint, 0.8), tile: 3 });
      for (const op of ops) {
        if (op.kind === 'window') {
          this._window(f, op, { shutters, frame: o.frame });
          if (op.v0 < fh + 0.1) {
            if (rng.chance(0.45)) this._grille(f, op);
          } else if (rng.chance(0.3)) this._balcony(f, op);
        } else if (op.kind === 'door') this._door(f, op, o);
        else this._shop(f, op, o);
      }
      // string course between the floors
      if (floors > 1 && rng.chance(0.6)) {
        for (let fl = 1; fl < floors; fl++) {
          if (fl * fh > 3.85 && fl * fh < h - 0.6) wbox(this.g('concrete'), f, -0.04, f.L + 0.04, fl * fh - 0.07, fl * fh + 0.03, -0.05, 0.02, { color: mulc(tint, 0.85), tile: 3 });
        }
      }
    }
    // rain-water pipe down one corner
    if (rng.chance(0.65)) {
      const f = faces[rng.int(0, 3)];
      const u = rng.chance(0.5) ? 0.35 : f.L - 0.35;
      const dk = this.g('dark');
      wbox(dk, f, u - 0.05, u + 0.05, 0.1, h - 0.3, -0.11, -0.02, { color: mulc(PAL.steel, 0.7), ao: 0.9 });
      for (const v of [0.6, h * 0.5, h - 0.6]) wbox(dk, f, u - 0.07, u + 0.07, v, v + 0.04, -0.125, 0, { color: PAL.dark });
    }
    const rf = this.g('concrete');
    rf.boxB(x0, h - 0.3, z0, x1, h, z1, { color: mulc(tint, 0.7), tile: 4 });
    if (lod) return;
    // parapet (with a gap where an exterior staircase reaches the roof)
    const gap = {};
    if (o.stairs) {
      const n = Math.ceil(h / 0.25);
      const top = o.stairs.u + o.stairs.dir * (n - 1.5) * 0.3;
      gap[o.stairs.face] = [top - 1.0, top + 1.0];
      this._stairs(faces.find((f) => f.name === o.stairs.face), o.stairs.u, o.stairs.dir, h);
    }
    const po = { color: mulc(tint, 0.9), tile: 4, ao: 0.85 };
    for (const f of faces) {
      const gp = gap[f.name];
      if (!gp) wbox(rf, f, 0, f.L, h, h + 0.55, 0, 0.25, po);
      else {
        wbox(rf, f, 0, Math.max(0, gp[0]), h, h + 0.55, 0, 0.25, po);
        wbox(rf, f, Math.min(f.L, gp[1]), f.L, h, h + 0.55, 0, 0.25, po);
      }
    }
    if (o.roof !== false) this.roofClutter(x0 + 1.5, z0 + 1.5, x1 - 1.5, z1 - 1.5, h);
  }

  _stairs(f, u, dir, h) {
    const n = Math.ceil(h / 0.25);
    const g = this.g('concrete');
    const dk = this.g('dark');
    for (let i = 0; i < n; i++) {
      const ua = u + dir * i * 0.3;
      const ub = ua + dir * 0.3;
      const top = (i + 1) * 0.25;
      wboxR(g, f, ua, ub, 0, top, -1.15, 0, { color: PAL.grey, tile: 3, ao: 0.8 });
      let x0;
      let x1;
      let z0;
      let z1;
      if (f.dir === 'x') {
        x0 = f.ox + ua;
        x1 = f.ox + ub;
        z0 = f.oz;
        z1 = f.oz + f.sign * 1.15;
      } else {
        z0 = f.oz + ua;
        z1 = f.oz + ub;
        x0 = f.ox;
        x1 = f.ox + f.sign * 1.15;
      }
      this.col(x0, 0, z0, x1, top, z1, 'concrete');
      if (i % 3 === 0 || i === n - 1) wbox(dk, f, ua + dir * 0.14 - 0.02, ua + dir * 0.14 + 0.02, top, top + 0.95, -1.13, -1.09, { color: PAL.dark, ao: 1 });
    }
    // sloped hand rail
    const uEnd = u + dir * n * 0.3;
    const len = Math.hypot(n * 0.3, h);
    const ang = Math.atan2(h, n * 0.3);
    const uc = (u + uEnd) / 2;
    if (f.dir === 'x') dk.box(f.ox + uc, h / 2 + 0.95, f.oz + f.sign * 1.11, len, 0.045, 0.045, { color: PAL.dark, rz: dir * ang, ao: 1 });
    else dk.box(f.ox + f.sign * 1.11, h / 2 + 0.95, f.oz + uc, 0.045, 0.045, len, { color: PAL.dark, rx: -dir * ang, ao: 1 });
  }

  roofClutter(x0, z0, x1, z1, h) {
    const rng = this.rng;
    const n = rng.int(1, 3);
    for (let i = 0; i < n; i++) {
      const x = rng.range(x0 + 1, x1 - 1);
      const z = rng.range(z0 + 1, z1 - 1);
      const k = rng.next();
      if (k < 0.3) {
        this.g('paint').cyl(x, h + 1.15, z, 0.62, 0.62, 1.3, { color: lin(0x3c4a55), seg: 12 });
        this.g('dark').cyl(x, h + 1.84, z, 0.64, 0.3, 0.12, { color: PAL.dark, seg: 12 });
        for (const [dx, dz] of [[0.4, 0.4], [-0.4, 0.4], [0.4, -0.4], [-0.4, -0.4]]) this.g('dark').box(x + dx, h + 0.25, z + dz, 0.06, 0.5, 0.06, { color: PAL.dark });
      } else if (k < 0.6) {
        this.g('paint').rbox(x, h + 0.35, z, 1.1, 0.7, 0.8, { color: lin(0xc2c0b8), ry: rng.range(0, 3), tile: 2 });
      } else if (k < 0.78) {
        const hh = rng.range(1.6, 2.3);
        this.g('dark').cyl(x, h + hh / 2, z, 0.025, 0.02, hh, { color: PAL.dark, seg: 5 });
        this.g('dark').box(x, h + hh * 0.8, z, 0.7, 0.02, 0.02, { color: PAL.dark });
        this.g('dark').box(x, h + hh * 0.65, z, 0.5, 0.02, 0.02, { color: PAL.dark });
      } else if (k < 0.9) {
        // satellite dish on a short mast
        const ry = rng.range(0, 6.28);
        this.g('dark').cyl(x, h + 0.5, z, 0.025, 0.025, 1.0, { color: PAL.dark, seg: 5 });
        this.g('paint').cyl(x, h + 1.05, z, 0.38, 0.38, 0.03, { color: lin(0xcfcbc0), seg: 14, rx: 1.0, ry });
        this.g('dark').cyl(x + Math.sin(ry) * 0.2, h + 1.15, z + Math.cos(ry) * 0.2, 0.01, 0.01, 0.3, { color: PAL.dark, seg: 5, rx: 1.0, ry });
      } else {
        this.g('plaster').rbox(x, h + 1.1, z, 2.4, 2.2, 2.4, { color: PAL.grey, tile: 4, ao: 0.85 });
      }
    }
  }

  /**
   * Enterable hall: real (colliding) walls with door gaps, roof slab, floor.
   * doors: [{face, at, w, h}], o: { mat, tint, tile, plinth }
   */
  hall(x0, z0, x1, z1, h, doors, o = {}) {
    this.interiors.push({ min: { x: x0, z: z0 }, max: { x: x1, z: z1, y: h } });
    const mat = o.mat || 'concrete';
    const tint = o.tint || PAL.grey;
    const T = 0.35;
    const faces = [
      { name: 's', dir: 'x', ox: x0, oz: z1, L: x1 - x0, sign: 1 },
      { name: 'n', dir: 'x', ox: x0, oz: z0, L: x1 - x0, sign: -1 },
      { name: 'e', dir: 'z', ox: x1, oz: z0, L: z1 - z0, sign: 1 },
      { name: 'w', dir: 'z', ox: x0, oz: z0, L: z1 - z0, sign: -1 },
    ];
    for (const f of faces) {
      const ops = doors
        .filter((dd) => dd.face === f.name)
        .map((dd) => ({ u0: dd.at - dd.w / 2, u1: dd.at + dd.w / 2, v0: 0, v1: dd.h, kind: 'gap' }));
      this.wall(mat, tint, f, h, T, ops, { collide: true, tile: o.tile || 2.4, surf: SURF[mat] });
      const gops = ops.map((p) => ({ u0: p.u0 - 0.08, u1: p.u1 + 0.08, v0: 0, v1: 1.0 }));
      this.wall('concrete', mulc(tint, 0.6), f, 1.0, 0.08, gops, { d0: -0.08, tile: 3, ao: 0.7 });
      // steel door frame
      for (const op of ops) {
        const fo = { color: PAL.dark, ao: 1 };
        wbox(this.g('dark'), f, op.u0 - 0.12, op.u0, 0, op.v1 + 0.12, -0.1, T + 0.04, fo);
        wbox(this.g('dark'), f, op.u1, op.u1 + 0.12, 0, op.v1 + 0.12, -0.1, T + 0.04, fo);
        wbox(this.g('dark'), f, op.u0, op.u1, op.v1, op.v1 + 0.12, -0.1, T + 0.04, fo);
      }
    }
    this.g('concrete').boxB(x0 - 0.35, h, z0 - 0.35, x1 + 0.35, h + 0.3, z1 + 0.35, { color: mulc(tint, 0.7), tile: 4 });
    this.col(x0 - 0.35, h, z0 - 0.35, x1 + 0.35, h + 0.3, z1 + 0.35, 'concrete');
    this.g('concrete').boxB(x0 + T, 0, z0 + T, x1 - T, 0.03, z1 - T, { color: lin(0x8f8a80), tile: 4 });
    this.col(x0 + T, -0.5, z0 + T, x1 - T, 0.03, z1 - T, 'concrete');
    // roof beams
    const dk = this.g('dark');
    const alongX = x1 - x0 > z1 - z0;
    const span = alongX ? x1 - x0 : z1 - z0;
    const n = Math.floor(span / 5);
    for (let i = 1; i < n; i++) {
      if (alongX) dk.boxB(x0 + (span / n) * i - 0.1, h - 0.45, z0 + T, x0 + (span / n) * i + 0.1, h, z1 - T, { color: PAL.dark, ao: 1 });
      else dk.boxB(x0 + T, h - 0.45, z0 + (span / n) * i - 0.1, x1 - T, h, z0 + (span / n) * i + 0.1, { color: PAL.dark, ao: 1 });
    }
  }
}

export { WHITE };
