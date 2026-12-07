// Frag grenades: thrown projectiles with bounce physics, a short fuse and a radial blast that
// respects line of sight. Bots lob them at the last-known position when the target is behind
// cover (A2 tactical tools).
import * as THREE from 'three';
import { skyVisify } from '../engine/skyvis.js';

export const NADE_G = 18; // m/s² — snappier than real gravity, reads better in flight
const FUSE = 2.2; // seconds from release to detonation
const RADIUS = 7; // metres of lethal blast
const MAX_DMG = 130; // damage at the epicentre (health = 100 → dead close up)
export const GRENADE = { id: 'grenade', name: 'FRAG' };

export class Grenades {
  constructor(game) {
    this.game = game;
    this.list = [];
    this.next = 0;
    const geo = new THREE.BoxGeometry(0.055, 0.13, 0.055);
    const mat = skyVisify(new THREE.MeshStandardMaterial({ color: 0x39422f, roughness: 0.5, metalness: 0.3 }));
    for (let i = 0; i < 8; i++) {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      game.scene.add(mesh);
      this.list.push({ mesh, live: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, t: 0, owner: null, team: 'red', lastB: -100 });
    }
  }

  clear() {
    for (const n of this.list) {
      n.live = false;
      n.mesh.visible = false;
    }
  }

  spawn(owner, x, y, z, vx, vy, vz) {
    const n = this.list[this.next];
    this.next = (this.next + 1) % this.list.length;
    if (n.live) this._boom(n); // recycling a live one: it goes off rather than vanishing
    n.live = true;
    n.x = x;
    n.y = y;
    n.z = z;
    n.vx = vx;
    n.vy = vy;
    n.vz = vz;
    n.t = 0;
    n.lastB = -100;
    n.owner = owner;
    n.team = owner ? owner.team : 'red';
    n.mesh.visible = true;
    n.mesh.position.set(x, y, z);
    n.mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    return n;
  }

  update(dt) {
    const g = this.game;
    for (const n of this.list) {
      if (!n.live) continue;
      n.t += dt;
      n.vy -= NADE_G * dt;
      // move with a wall check along the step: bounce off whatever the segment hits
      const ox = n.x;
      const oy = n.y;
      const oz = n.z;
      const nx = ox + n.vx * dt;
      const ny = oy + n.vy * dt;
      const nz = oz + n.vz * dt;
      const dx = nx - ox;
      const dy = ny - oy;
      const dz = nz - oz;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > 1e-5) {
        const hit = { t: 0, box: null, nx: 0, ny: 0, nz: 0 };
        if (g.world.raycast(ox, oy, oz, dx / dist, dy / dist, dz / dist, dist + 0.05, hit)) {
          const tt = Math.max(0, hit.t - 0.02);
          n.x = ox + (dx / dist) * tt;
          n.y = oy + (dy / dist) * tt;
          n.z = oz + (dz / dist) * tt;
          const vn = n.vx * hit.nx + n.vy * hit.ny + n.vz * hit.nz;
          n.vx = (n.vx - 2 * vn * hit.nx) * 0.45;
          n.vy = (n.vy - 2 * vn * hit.ny) * 0.45;
          n.vz = (n.vz - 2 * vn * hit.nz) * 0.45;
          if (vn < -1.5) this._bounce(n);
        } else {
          n.x = nx;
          n.y = ny;
          n.z = nz;
        }
      }
      // floor: any box top at or below the nade counts as ground under it
      const fl = g.world.floorAt(n.x, n.z, n.y + 0.06);
      if (n.y < fl + 0.03) {
        n.y = fl + 0.03;
        if (n.vy < -1.2) {
          n.vy = -n.vy * 0.42;
          n.vx *= 0.6;
          n.vz *= 0.6;
          this._bounce(n);
        } else {
          n.vy = 0;
          const f = Math.max(0, 1 - 6 * dt); // rolling friction
          n.vx *= f;
          n.vz *= f;
        }
      }
      n.mesh.position.set(n.x, n.y, n.z);
      n.mesh.rotation.x += dt * 9;
      n.mesh.rotation.z += dt * 7;
      if (n.t >= FUSE) {
        this._boom(n);
      } else if (n.y < -8) {
        n.live = false;
        n.mesh.visible = false;
      }
    }
  }

  _bounce(n) {
    const g = this.game;
    if (g.time - n.lastB <= 0.12) return;
    n.lastB = g.time;
    g.audio.play('nade_bounce', { pos: [n.x, n.y, n.z], volume: 0.4, ref: 5 });
  }

  _boom(n) {
    const g = this.game;
    n.live = false;
    n.mesh.visible = false;
    g.effects.explosion(n.x, n.y, n.z);
    const cam = g.camera.position;
    const occ = g.world.blocked(n.x, n.y + 0.5, n.z, cam.x, cam.y, cam.z);
    g.audio.play('explosion', { pos: [n.x, n.y, n.z], volume: 1, ref: 26, reverb: 0.6, occluded: occ });
    const list = g.combatants;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (!c || !c.alive || c.team === n.team) continue; // no friendly fire, like the bullets
      const cy = c.pos.y + (c.isPlayer ? c.eye : 1.0);
      const d = Math.hypot(c.pos.x - n.x, cy - n.y, c.pos.z - n.z);
      if (d > RADIUS) continue;
      // cover eats the blast: a wall between you and the nade leaves you concussed, not dead
      const blocked = g.world.blocked(n.x, n.y + 0.4, n.z, c.pos.x, c.pos.y + 1.0, c.pos.z);
      let dmg = MAX_DMG * Math.pow(1 - d / RADIUS, 1.2);
      if (blocked) dmg *= 0.3;
      if (dmg < 1) continue;
      c.damage(dmg, n.owner, n.x, n.z, 'body', GRENADE);
    }
    // concussion: anyone close feels it, even behind cover
    const p = g.player;
    if (p.alive) {
      const pd = Math.hypot(p.pos.x - n.x, p.pos.z - n.z);
      if (pd < 14) p.shake = Math.min(1, p.shake + 0.5 * (1 - pd / 14));
    }
  }
}
