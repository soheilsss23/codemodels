// First-person character controller: movement state machine (walk / sprint / crouch / slide / jump /
// mantle / lean), AABB collision with step-up, camera feel, health and regeneration.
import * as THREE from 'three';
import { clamp, damp, lerp, wrapAngle, easeInOut, easeOutCubic } from '../engine/util.js';
import { MATCH } from '../config.js';
import { rayCylinder, raySphere } from './hit.js';

export const P_R = 0.32;
const STAND = 1.8;
const CROUCH = 1.15;
const EYE_STAND = 1.64;
const EYE_CROUCH = 1.02;
const STEP = 0.45;
const WALK = 4.6;
const SPRINT = 6.8;
const CROUCH_SPEED = 2.5;
const JUMP = 5.4;
const GRAVITY = 16;

export class Player {
  constructor(game) {
    this.game = game;
    this.isPlayer = true;
    this.name = 'YOU';
    this.team = 'blue';
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.kills = 0;
    this.deaths = 0;
    this.score = 0;
    this.streak = 0;
    this.lastKillT = -100;
    this.multi = 0;
    this._q = [];
    this.reset();
  }

  reset() {
    this.health = MATCH.health;
    this.alive = false;
    this.height = STAND;
    this.eye = EYE_STAND;
    this.eyeOff = 0;
    this.grounded = true;
    this.airT = 0;
    this.crouching = false;
    this.sprinting = false;
    this.slideT = 0;
    this.mantle = null;
    this.lean = 0;
    this.leanTarget = 0;
    this.bobT = 0;
    this.bobK = 0;
    this.stepDist = 0;
    this.landDip = 0;
    this.shake = 0;
    this.fovKick = 0;
    this.lastHurt = -100;
    this.lastShot = -100;
    this.spawnProt = 0;
    this.deadT = 0;
    this.respawnT = 0;
    this.killer = null;
    this.speed = 0;
    this.recoil = { p: 0, y: 0, tp: 0, ty: 0 };
    this.surf = 'concrete';
  }

  spawn(x, z, yaw) {
    this.reset();
    this.pos.set(x, this.game.world.floorAt(x, z), z);
    this.vel.set(0, 0, 0);
    this.yaw = yaw;
    this.pitch = 0;
    this.alive = true;
    this.spawnProt = MATCH.spawnProtect;
  }

  eyePos(out) {
    return out.set(this.pos.x, this.pos.y + this.eye, this.pos.z);
  }

  /** Hit test for enemy bullets: body cylinder + head sphere. */
  hitTest(ox, oy, oz, dx, dy, dz, maxT) {
    const p = this.pos;
    const th = raySphere(ox, oy, oz, dx, dy, dz, p.x, p.y + this.eye + 0.03, p.z, 0.17);
    if (th >= 0 && th < maxT) return { t: th, part: 'head' };
    const tb = rayCylinder(ox, oy, oz, dx, dy, dz, p.x, p.z, 0.3, p.y + 0.05, p.y + this.height - 0.1);
    if (tb >= 0 && tb < maxT) return { t: tb, part: tb > 0 && oy + dy * tb < p.y + 0.75 ? 'leg' : 'body' };
    return null;
  }

  damage(amount, attacker, fx, fz, part, def) {
    if (!this.alive || this.spawnProt > 0) return false;
    const g = this.game;
    this.lastWeapon = def || null;
    this.health -= amount;
    this.lastHurt = g.time;
    this.recoil.tp += 0.012 + amount * 0.0004;
    this.recoil.ty += (Math.random() - 0.5) * 0.02;
    this.shake = Math.min(1, this.shake + 0.12 + amount * 0.006);
    g.hud.hurt(wrapAngle(Math.atan2(fx - this.pos.x, -(fz - this.pos.z)) + this.yaw), amount);
    g.audio.play('hurt', { volume: 0.55 });
    if (this.health <= 0) {
      this.health = 0;
      this.die(attacker, part);
      return true;
    }
    return false;
  }

  die(attacker, part) {
    this.alive = false;
    this.deaths++;
    this.streak = 0;
    this.deadT = 0;
    this.respawnT = MATCH.respawn;
    this.killer = attacker;
    this.deathPart = part;
    this.game.match.onKill(attacker, this, part === 'head', this.lastWeapon);
    this.game.audio.play('death', { volume: 0.7 });
  }

  // ------------------------------------------------------------------ collision
  _axis(axis, delta) {
    if (delta === 0) return false;
    const p = this.pos;
    const r = P_R;
    const h = this.height;
    const w = this.game.world;
    p[axis] += delta;
    const hits = w.query(p.x - r, p.z - r, p.x + r, p.z + r, this._q);
    let blocked = false;
    let yTop = -Infinity;
    let yBot = Infinity;
    for (let i = 0; i < hits.length; i++) {
      const b = hits[i];
      if (p.y + h <= b.y0 + 1e-4 || p.y >= b.y1 - 1e-4) continue;
      if (p.x + r <= b.x0 || p.x - r >= b.x1 || p.z + r <= b.z0 || p.z - r >= b.z1) continue;
      if (axis === 'y') {
        if (delta < 0) yTop = Math.max(yTop, b.y1);
        else yBot = Math.min(yBot, b.y0);
        blocked = true;
        continue;
      }
      const step = b.y1 - p.y;
      if (this.grounded && step <= STEP && !w.overlaps(p.x - r, b.y1 + 0.01, p.z - r, p.x + r, b.y1 + h, p.z + r)) {
        p.y = b.y1;
        this.eyeOff -= step;
        continue;
      }
      blocked = true;
      if (axis === 'x') p.x = delta > 0 ? b.x0 - r - 1e-3 : b.x1 + r + 1e-3;
      else p.z = delta > 0 ? b.z0 - r - 1e-3 : b.z1 + r + 1e-3;
    }
    if (axis === 'y' && blocked) {
      if (delta < 0) {
        p.y = yTop;
        this.grounded = true;
      } else p.y = yBot - h - 1e-3;
      this.vel.y = 0;
    }
    return blocked;
  }

  _snapDown() {
    const p = this.pos;
    const r = P_R;
    const hits = this.game.world.query(p.x - r, p.z - r, p.x + r, p.z + r, this._q);
    let top = -Infinity;
    for (let i = 0; i < hits.length; i++) {
      const b = hits[i];
      if (p.x + r <= b.x0 || p.x - r >= b.x1 || p.z + r <= b.z0 || p.z - r >= b.z1) continue;
      if (b.y1 <= p.y + 0.02 && b.y1 >= p.y - STEP && b.y1 > top) top = b.y1;
    }
    if (top > -Infinity) {
      this.eyeOff += p.y - top;
      p.y = top;
      this.grounded = true;
      this.vel.y = 0;
    }
  }

  _tryMantle() {
    const p = this.pos;
    const w = this.game.world;
    const r = P_R;
    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    const px = p.x + fx * (r + 0.3);
    const pz = p.z + fz * (r + 0.3);
    const hits = w.query(px - 0.22, pz - 0.22, px + 0.22, pz + 0.22, this._q);
    let top = -1;
    for (let i = 0; i < hits.length; i++) {
      const b = hits[i];
      if (b.y1 > p.y + 0.55 && b.y1 <= p.y + 2.05 && b.y0 < p.y + 1.3 && b.y1 > top) top = b.y1;
    }
    if (top < 0) return false;
    const dx = p.x + fx * (r + 0.6);
    const dz = p.z + fz * (r + 0.6);
    if (w.overlaps(dx - r, top + 0.02, dz - r, dx + r, top + CROUCH, dz + r)) return false;
    const standOk = !w.overlaps(dx - r, top + 0.02, dz - r, dx + r, top + STAND, dz + r);
    this.mantle = { t: 0, dur: 0.34 + (top - p.y) * 0.14, x0: p.x, y0: p.y, z0: p.z, x1: dx, y1: top, z1: dz, standOk };
    this.vel.set(0, 0, 0);
    this.slideT = 0;
    this.game.audio.play('mantle', { volume: 0.5 });
    return true;
  }

  _mantleStep(dt) {
    const m = this.mantle;
    m.t += dt / m.dur;
    const t = Math.min(1, m.t);
    const up = easeOutCubic(Math.min(1, t / 0.7));
    const fw = easeInOut(Math.max(0, (t - 0.3) / 0.7));
    this.pos.set(lerp(m.x0, m.x1, fw), lerp(m.y0, m.y1, up), lerp(m.z0, m.z1, fw));
    if (t >= 1) {
      this.mantle = null;
      this.grounded = true;
      this.vel.set(-Math.sin(this.yaw) * 2.2, 0, -Math.cos(this.yaw) * 2.2);
      if (!m.standOk) this.crouching = true;
    }
  }

  // ------------------------------------------------------------------ update
  update(dt, input) {
    const g = this.game;
    const w = g.world;
    const p = this.pos;
    this.spawnProt = Math.max(0, this.spawnProt - dt);
    if (!this.alive) {
      this.deadT += dt;
      this._deadCam(dt);
      return;
    }
    // regen
    if (g.time - this.lastHurt > MATCH.regenDelay && this.health < MATCH.health) this.health = Math.min(MATCH.health, this.health + MATCH.regenRate * dt);

    const ars = g.arsenal;
    const wdef = ars.def;
    const adsK = ars.adsK;
    const sens = g.settings.sens * 0.0021 * lerp(1, wdef.adsFov / g.settings.fov, adsK);
    this.yaw = wrapAngle(this.yaw - input.mouseDX * sens);
    this.pitch = clamp(this.pitch - input.mouseDY * sens * (g.settings.invertY ? -1 : 1), -1.5, 1.5);

    let strafe = 0;
    if (this.mantle) this._mantleStep(dt);
    else {
      const f = (input.down('KeyW') || input.down('ArrowUp') ? 1 : 0) - (input.down('KeyS') || input.down('ArrowDown') ? 1 : 0);
      const s = (input.down('KeyD') || input.down('ArrowRight') ? 1 : 0) - (input.down('KeyA') || input.down('ArrowLeft') ? 1 : 0);
      strafe = s;
      const sn = Math.sin(this.yaw);
      const cs = Math.cos(this.yaw);
      let wx = -sn * f + cs * s;
      let wz = -cs * f - sn * s;
      const wl = Math.hypot(wx, wz);
      if (wl > 0) {
        wx /= wl;
        wz /= wl;
      }
      const hs = Math.hypot(this.vel.x, this.vel.z);
      const crouchKey = input.down('KeyC') || input.down('ControlLeft');
      if ((input.hit('KeyC') || input.hit('ControlLeft')) && this.sprinting && this.grounded && hs > 5.4) {
        this.slideT = 0.8;
        const k = 8.6 / hs;
        this.vel.x *= k;
        this.vel.z *= k;
        g.audio.play('slide', { volume: 0.5 });
      }
      if (crouchKey || this.slideT > 0) this.crouching = true;
      else if (this.crouching && !w.overlaps(p.x - P_R, p.y + CROUCH, p.z - P_R, p.x + P_R, p.y + STAND, p.z + P_R)) this.crouching = false;
      this.height = this.crouching ? CROUCH : STAND;
      this.sprinting = input.down('ShiftLeft') && f > 0 && !this.crouching && adsK < 0.2 && this.grounded && ars.sprintOut <= 0;

      if (this.slideT > 0) {
        this.slideT -= dt;
        const sp = Math.hypot(this.vel.x, this.vel.z);
        const ns = Math.max(0, sp - 6.5 * dt);
        if (sp > 0) {
          this.vel.x = (this.vel.x / sp) * ns + wx * 0.6 * dt;
          this.vel.z = (this.vel.z / sp) * ns + wz * 0.6 * dt;
        }
        if (ns < 3 || !this.grounded) this.slideT = 0;
      } else {
        let max = this.sprinting ? SPRINT : WALK;
        if (this.crouching) max = CROUCH_SPEED;
        max *= lerp(1, 0.55, adsK) * wdef.move;
        const acc = this.grounded ? 11 : 2.2;
        this.vel.x = damp(this.vel.x, wx * max, acc, dt);
        this.vel.z = damp(this.vel.z, wz * max, acc, dt);
      }

      if (input.hit('Space') && (this.grounded || this.airT < 0.12)) {
        if (!(f > 0 && this._tryMantle())) {
          if (!this.crouching || !w.overlaps(p.x - P_R, p.y + CROUCH, p.z - P_R, p.x + P_R, p.y + STAND, p.z + P_R)) {
            this.vel.y = JUMP;
            this.grounded = false;
            this.airT = 1;
            this.crouching = false;
            this.slideT = 0;
            g.audio.play('jump', { volume: 0.35 });
          }
        }
      } else if (!this.grounded && f > 0 && this.vel.y < 3 && hs > 1 && this._tryMantle()) {
        // chained mantle while airborne
      }

      if (!this.mantle) {
        this.vel.y = Math.max(-40, this.vel.y - GRAVITY * dt);
        const wasGrounded = this.grounded;
        const vyBefore = this.vel.y;
        const dist = Math.hypot(this.vel.x, this.vel.z) * dt;
        const n = Math.max(1, Math.ceil(dist / 0.2));
        this.grounded = false;
        for (let i = 0; i < n; i++) {
          if (this._axis('x', (this.vel.x * dt) / n)) this.vel.x = 0;
          if (this._axis('z', (this.vel.z * dt) / n)) this.vel.z = 0;
          this._axis('y', (this.vel.y * dt) / n);
        }
        if (!this.grounded && wasGrounded && this.vel.y <= 0) this._snapDown();
        if (this.grounded) {
          if (!wasGrounded && vyBefore < -5) {
            this.landDip = Math.min(0.28, -vyBefore * 0.022);
            g.audio.play('land', { volume: clamp(-vyBefore / 14, 0.25, 0.9) });
          }
          this.airT = 0;
        } else this.airT += dt;
      }
      this.speed = Math.hypot(this.vel.x, this.vel.z);

      // lean (Q / E)
      const wantLean = (input.down('KeyE') ? 1 : 0) - (input.down('KeyQ') ? 1 : 0);
      let leanMax = 1;
      if (wantLean !== 0) {
        const sn = Math.sin(this.yaw);
        const cs = Math.cos(this.yaw);
        const ex = p.x + cs * wantLean * 0.5;
        const ez = p.z - sn * wantLean * 0.5;
        const ey = p.y + this.eye;
        if (w.overlaps(ex - 0.16, ey - 0.2, ez - 0.16, ex + 0.16, ey + 0.2, ez + 0.16)) leanMax = 0;
      }
      this.leanTarget = wantLean * leanMax * (1 - adsK * 0.5);

      // footsteps
      if (this.grounded && this.slideT <= 0 && this.speed > 1) {
        this.bobT += this.speed * dt * 1.75;
        this.stepDist += this.speed * dt;
        const stride = this.sprinting ? 2.5 : this.crouching ? 1.5 : 2.0;
        if (this.stepDist > stride) {
          this.stepDist = 0;
          const fb = w.floorBox(p.x, p.z, p.y + 0.3);
          this.surf = fb ? fb.surf : 'sand';
          g.audio.play(this.surf === 'sand' ? 'step_sand' : 'step', { volume: this.crouching ? 0.12 : this.sprinting ? 0.42 : 0.26 });
          if (!this.crouching) g.match.hear(p.x, p.z, 'step', this.team);
        }
      }
    }
    this._camera(dt, strafe);
  }

  _camera(dt, strafe) {
    const g = this.game;
    const cam = g.camera;
    const p = this.pos;
    const ars = g.arsenal;
    const adsK = ars.adsK;
    this.eye = damp(this.eye, this.crouching ? EYE_CROUCH : EYE_STAND, 14, dt);
    this.eyeOff = damp(this.eyeOff, 0, 16, dt);
    this.landDip = damp(this.landDip, 0, 9, dt);
    const k = this.grounded && this.slideT <= 0 ? clamp(this.speed / WALK, 0, 1.5) * (1 - adsK * 0.85) : 0;
    this.bobK = damp(this.bobK, k, 10, dt);
    const by = Math.sin(this.bobT * 2) * 0.03 * this.bobK;
    const bx = Math.cos(this.bobT) * 0.02 * this.bobK;
    this.lean = damp(this.lean, this.leanTarget, 11, dt);
    const sn = Math.sin(this.yaw);
    const cs = Math.cos(this.yaw);
    const slideDrop = this.slideT > 0 ? 0.12 : 0;
    cam.position.set(p.x + cs * bx + cs * this.lean * 0.42, p.y + this.eye + this.eyeOff + by - this.landDip - slideDrop, p.z - sn * bx - sn * this.lean * 0.42);

    const r = this.recoil;
    // per-weapon kick attack: how hard the camera snaps up to the kick angle
    const kr = ars.def.kickRate || 30;
    r.p = damp(r.p, r.tp, kr, dt);
    r.y = damp(r.y, r.ty, kr, dt);
    const since = g.time - this.lastShot;
    // two-phase recovery: hard pull-back while the sight is far off target, gentle
    // settle near zero — per-weapon delay + rate (pairs with G7 patterns)
    const amp = clamp(Math.max(Math.abs(r.tp), Math.abs(r.ty)) / 0.05, 0, 1);
    const rate = (since > (ars.def.recoverDelay ?? 0.1)
      ? ars.def.recover * (1 + 1.3 * amp)
      : ars.def.recover * 0.1) * (1 + ars.adsK * 0.9);
    r.tp = damp(r.tp, 0, rate, dt);
    r.ty = damp(r.ty, 0, rate, dt);
    this.shake = damp(this.shake, 0, 6, dt);
    const t = g.time * 38;
    const sp = Math.sin(t * 1.3) * 0.012 * this.shake;
    const sy = Math.sin(t * 1.7 + 2) * 0.012 * this.shake;
    const sr = Math.sin(t * 1.1 + 4) * 0.014 * this.shake;
    const mant = this.mantle ? Math.sin(Math.min(1, this.mantle.t) * Math.PI) : 0;
    cam.rotation.set(this.pitch + r.p + sp - mant * 0.12, this.yaw + r.y + sy, -this.lean * 0.2 - strafe * 0.01 * clamp(this.speed / WALK, 0, 1) + sr + mant * 0.06, 'YXZ');

    this.fovKick = damp(this.fovKick, this.sprinting ? 5 : this.slideT > 0 ? 7 : 0, 8, dt);
    const fov = lerp(g.settings.fov + this.fovKick, ars.def.adsFov, adsK);
    if (Math.abs(cam.fov - fov) > 0.01) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
    cam.updateMatrixWorld();
  }

  _deadCam(dt) {
    const cam = this.game.camera;
    const p = this.pos;
    const k = Math.min(1, this.deadT / 0.7);
    const e = easeOutCubic(k);
    this.eye = lerp(this.eye, 0.28, Math.min(1, dt * 6));
    let yaw = this.yaw;
    if (this.killer && this.killer !== this) {
      const want = Math.atan2(-(this.killer.pos.x - p.x), -(this.killer.pos.z - p.z));
      this.yaw = wrapAngle(this.yaw + wrapAngle(want - this.yaw) * Math.min(1, dt * 2.5));
      yaw = this.yaw;
    }
    cam.position.set(p.x, p.y + this.eye, p.z);
    cam.rotation.set(lerp(this.pitch, 0.25, e), yaw, e * 0.55, 'YXZ');
    if (Math.abs(cam.fov - this.game.settings.fov) > 0.01) {
      cam.fov = this.game.settings.fov;
      cam.updateProjectionMatrix();
    }
    cam.updateMatrixWorld();
  }
}
