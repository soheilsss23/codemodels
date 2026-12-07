// Bot AI: perception (FOV + line of sight), memory, nav-grid path following, strafing, burst fire
// with a human-like aim error: first-shot / re-acquire reaction delay, per-burst re-sight and
// walk-off, and time-on-target convergence (a target that holds still gets walked onto).
// Attack tokens limit how many bots shoot the player at once.
import * as THREE from 'three';
import { MATCH, WEAPONS } from '../config.js';
import { clamp, damp, dampAngle, angleDelta } from '../engine/util.js';
import { raySphere, rayCylinder } from './hit.js';
import { fireBullet } from './combat.js';
import { occlusionLevel, soundDelay } from '../engine/audio.js';
import { NADE_G } from './grenade.js';

const EYE = 1.62;
const KNEEL_DROP = 0.44; // how far the eyes sink when the soldier kneels
const _m = new THREE.Vector3();
const _eye = new THREE.Vector3();
const gauss = () => (Math.random() + Math.random() + Math.random() + Math.random() - 2) * 0.87;
const BOT_DEFS = {
  ar: { ...WEAPONS.ar, pellets: 1 },
  smg: { ...WEAPONS.smg, pellets: 1 },
  shotgun: { ...WEAPONS.shotgun, pellets: 1, dmg: [46, 8], range: [6, 16] },
};
const RANGE = { ar: 24, smg: 13, shotgun: 6 };

export class Bot {
  constructor(game, team, name) {
    this.game = game;
    this.team = team;
    this.name = name;
    this.isPlayer = false;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.kills = 0;
    this.deaths = 0;
    this.score = 0;
    this.streak = 0;
    this.lastSeen = new THREE.Vector3();
    this.model = null;
    this.def = BOT_DEFS.ar;
    // A4 squads: set once per match by Match.startMatch (not cleared by reset, so it survives respawns)
    this.partner = null;
    this.squadRole = 'solo'; // 'pin' (cover & peek) | 'flank' (goes round the side) | 'solo'
    this.reset();
  }

  reset() {
    this.health = MATCH.health;
    this.alive = false;
    this.spawnProt = 0;
    this.lastHurt = -100;
    this.lastWeapon = null;
    this.attacker = null;
    this.target = null;
    this.visible = false;
    this.seenT = -100;
    this.react = 0;
    this.settle = 1;
    this.trackT = 0; // seconds the current target has been held in the sights while slow/still
    this.shotIdx = 0; // rounds fired in the current burst (later shots walk further off)
    this.state = 'roam';
    this.path = null;
    this.pi = 0;
    this.thinkT = Math.random() * 0.2;
    this.burst = 0;
    this.pauseT = 0;
    this.shotT = 0;
    this.strafe = Math.random() < 0.5 ? 1 : -1;
    this.strafeT = 0;
    this.speed = 0;
    this.respawnT = 0;
    this.token = false;
    this.stuckT = 0;
    this.stuckX = 0;
    this.stuckZ = 0;
    this.aimHead = false;
    this.kneel = false;
    this.crouchT = 0.5 + Math.random() * 2;
    this.idleT = 0; // stands at a finished roam goal and scans before picking the next one
    this.scanYaw = 0;
    this.scanPh = 0;
    this.ammo = 0;
    this.reloadT = 0;
    this.nades = 2; // A2: frags carried this life
    this.nadeCd = 8 + Math.random() * 14; // never opens a round with a grenade
    this.throwT = 0; // >0 while the arm comes over: no firing
    this._sw = [false, false]; // foot swing states, to hear the plant
    this.gruntT = -100;
    // A3 cover & peek: 'toCover' | 'hold' (kneeling, tucked) | 'peek' (step out and fire)
    this.coverPhase = 'none';
    this.coverPos = null;
    this.coverPeekA = null;
    this.coverPeekB = null;
    this.coverSide = 0;
    this.coverT = 0;
    this.coverSearched = false; // first-contact cover search done for this target
    this.supReq = false; // hit from out of sight: relocate
    this.coverCd = -100;
    this.flankT = 0; // >0 while a flanker is on its way round
    this.flankPos = null;
    this.flankCd = -100;
    this.calloutT = -100;
    this.followT = -100; // when a trailing flanker last re-aimed at its pin
    this.heardX = 0; // A5: where the last sound he couldn't see came from
    this.heardZ = 0;
    this.heardKind = null;
    this.heardT = -100;
    this.heardGo = 0; // reaction beat before he moves toward it
    this.heardPending = false;
  }

  /** Eye height above the feet (lower while kneeling). */
  get eye() {
    return EYE - (this.model ? KNEEL_DROP * this.model.crouchS : 0);
  }

  spawn(x, z, yaw) {
    const g = this.game;
    this.reset();
    this.pos.set(x, g.world.floorAt(x, z), z);
    this.yaw = yaw;
    this.pitch = 0;
    this.alive = true;
    this.spawnProt = MATCH.spawnProtect;
    const r = Math.random();
    this.def = BOT_DEFS[r < 0.5 ? 'ar' : r < 0.8 ? 'smg' : 'shotgun'];
    this.ammo = this.def.mag;
    this.model = g.pool.acquire(this.team);
    this.model.setWeapon(this.def.id);
    this.model.revive(x, this.pos.y, z, yaw);
    // fresh out of spawn: get your bearings before moving off
    this.idleT = 0.6 + Math.random() * 1.4;
    this.scanYaw = yaw;
    this.scanPh = Math.random() * 6.283;
    this.stuckX = x;
    this.stuckZ = z;
  }

  eyePos(out) {
    return out.set(this.pos.x, this.pos.y + this.eye, this.pos.z);
  }

  hitTest(ox, oy, oz, dx, dy, dz, maxT) {
    const p = this.pos;
    const drop = this.model ? KNEEL_DROP * this.model.crouchS : 0;
    const th = raySphere(ox, oy, oz, dx, dy, dz, p.x, p.y + 1.66 - drop, p.z, 0.16);
    if (th >= 0 && th < maxT) return { t: th, part: 'head' };
    const tb = rayCylinder(ox, oy, oz, dx, dy, dz, p.x, p.z, 0.25, p.y + 0.02, p.y + 1.52 - drop);
    if (tb >= 0 && tb < maxT) return { t: tb, part: oy + dy * tb < p.y + 0.8 - drop * 0.6 ? 'leg' : 'body' };
    return null;
  }

  damage(amount, attacker, fx, fz, part, def) {
    if (!this.alive || this.spawnProt > 0) return false;
    const g = this.game;
    this.health -= amount;
    this.lastHurt = g.time;
    this.lastWeapon = def || null;
    if (this.model) {
      // which side the hit came from, in the soldier's own frame
      const hx = this.pos.x - fx;
      const hz = this.pos.z - fz;
      const hl = Math.hypot(hx, hz) || 1;
      // (a round travelling toward the soldier's right came from the left)
      this.model.hit((hx * Math.cos(this.yaw) - hz * Math.sin(this.yaw)) / hl > 0 ? -1 : 1, part, amount >= 40); // C3: 40+ rocks him back (a close shotgun slug or a head shot)
    }
    if (this.health <= 0) {
      this.health = 0;
      this.die(attacker, part, fx, fz);
      return true;
    }
    // survived the hit: a grunt from where he stands (rate limited, so a burst is one voice)
    if (g.time > this.gruntT) {
      this.gruntT = g.time + 0.7 + Math.random() * 0.6;
      const cam = g.camera.position;
      g.audio.play('grunt', {
        pos: [this.pos.x, this.pos.y + 1.35, this.pos.z],
        volume: 0.6,
        ref: 5,
        occluded: g.world.blocked(this.pos.x, this.pos.y + 1.2, this.pos.z, cam.x, cam.y, cam.z),
      });
    }
    if (attacker && attacker.alive && attacker.team !== this.team && !this.visible) {
      this.attacker = attacker;
      this.target = attacker;
      this.seenT = g.time;
      // NB: Vector3.set is (x, y, z) — the 2-arg form used to drop world-z into .y and leave .z
      // pinned at 0, so hunt paths and remembered-position aim went to (x, 0).
      this.lastSeen.set(attacker.pos.x, attacker.pos.y, attacker.pos.z);
      this.react = Math.min(this.react || 9, g.match.diff.reaction * 0.7);
      this.path = null;
      this.supReq = true; // shot from where he can't see: suppressed, so relocate
    }
    return false;
  }

  die(attacker, part, fx = this.pos.x, fz = this.pos.z - 1) {
    const g = this.game;
    this.alive = false;
    this.deaths++;
    // the cry lands where he fell
    {
      const cam = g.camera.position;
      g.audio.play('cry', {
        pos: [this.pos.x, this.pos.y + 1.35, this.pos.z],
        volume: 0.7,
        ref: 6,
        occluded: g.world.blocked(this.pos.x, this.pos.y + 1.2, this.pos.z, cam.x, cam.y, cam.z),
      });
    }
    this.streak = 0;
    this.respawnT = MATCH.respawn * (0.85 + Math.random() * 0.4);
    this._release();
    if (this.model) {
      let dx = this.pos.x - fx;
      let dz = this.pos.z - fz;
      const l = Math.hypot(dx, dz) || 1;
      dx /= l;
      dz /= l;
      g.pool.kill(this.model, dx, dz, part, g.time);
      this.model = null;
    }
    g.match.onKill(attacker, this, part === 'head', this.lastWeapon);
  }

  _release() {
    if (this.token) {
      this.game.match.tokens.delete(this);
      this.token = false;
    }
  }

  // ------------------------------------------------------------------ perception
  _sense() {
    const g = this.game;
    const ex = this.pos.x;
    const ey = this.pos.y + this.eye;
    const ez = this.pos.z;
    const fx = -Math.sin(this.yaw);
    const fz = -Math.cos(this.yaw);
    let best = null;
    let bestD = Infinity;
    const list = g.combatants;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (!c.alive || c.team === this.team) continue;
      const dx = c.pos.x - ex;
      const dz = c.pos.z - ez;
      const d = Math.hypot(dx, dz);
      if (d > 78) continue;
      const dot = (dx * fx + dz * fz) / (d || 1);
      const aware = c === this.target || c === this.attacker || d < 6 || (dot > 0.3 && d < 62);
      if (!aware) continue;
      const top = c.pos.y + (c.eye || EYE); // bots report a lower eye while kneeling
      if (g.world.blocked(ex, ey, ez, c.pos.x, top, c.pos.z) && g.world.blocked(ex, ey, ez, c.pos.x, c.pos.y + 0.95, c.pos.z)) continue;
      const sc = d * (c === this.target ? 0.7 : 1);
      if (sc < bestD) {
        bestD = sc;
        best = c;
      }
    }
    if (best) {
      if (best !== this.target) {
        this.coverSearched = false;
        if (this.coverPhase !== 'none') this._dropCover();
        if (this._partnerLive() && this.partner.target !== best) this._callout(); // mate doesn't have him yet
        this.target = best;
        this.react = g.match.diff.reaction * (0.8 + Math.random() * 0.5);
        this.settle = 2.4;
        this.burst = 0;
        this.pauseT = 0;
        this.trackT = 0;
        this.shotIdx = 0;
        this.aimHead = Math.random() < (g.match.diff.aimErr < 0.035 ? 0.3 : 0.1);
      } else if (!this.visible) {
        // he stepped back out from cover: a shorter beat to find him again — never an instant laser
        this.react = Math.max(this.react, g.match.diff.reaction * (0.5 + Math.random() * 0.4));
        this.settle = Math.max(this.settle, 1.7);
        this.burst = 0;
        this.pauseT = 0;
        this.trackT = 0;
        this.shotIdx = 0;
      }
      this.visible = true;
      this.seenT = g.time;
      this.lastSeen.set(best.pos.x, best.pos.y, best.pos.z);
      g.match.report(this.team, best.pos.x, best.pos.z);
      if (best.isPlayer) {
        if (!this.token) {
          if (g.match.tokens.size < g.match.maxTokens) {
            g.match.tokens.add(this);
            this.token = true;
          }
        }
      } else this._release();
    } else {
      this.visible = false;
      if (this.token && g.time - this.seenT > 2.5) this._release();
    }
  }

  // ------------------------------------------------------------------ A3 cover & peek
  // Cover is a spot the threat can't see from a kneel (both his head and chest rays blocked),
  // with a lateral step-out that he can see from a standing eye. Searched only on first contact
  // or after a suppressing hit — never per frame.
  _seekCover() {
    const g = this.game;
    const nav = g.nav;
    const world = g.world;
    const t = this.target;
    if (!t) return null;
    const tx = t.pos.x;
    const tz = t.pos.z;
    const tEye = t.pos.y + (t.eye || EYE);
    const tChest = t.pos.y + 0.95;
    const old = this.coverPos;
    const sx = this.pos.x;
    const sz = this.pos.z;
    for (let ri = 0; ri < 3; ri++) {
      const r = [3, 4.5, 6][ri];
      for (let k = 0; k < 16; k++) {
        const a = ((k + ri * 0.31) / 16) * Math.PI * 2;
        const x = sx + Math.cos(a) * r;
        const z = sz + Math.sin(a) * r;
        if (!nav.isWalkable(x, z)) continue;
        if (old && Math.hypot(x - old.x, z - old.z) < 2) continue; // reposition: a genuinely new spot
        if (Math.hypot(x - tx, z - tz) < 4) continue;
        if (!nav.lineWalkable(sx, sz, x, z)) continue;
        const cy = world.floorAt(x, z) + EYE - KNEEL_DROP;
        if (!(world.blocked(x, cy, z, tx, tEye, tz) && world.blocked(x, cy, z, tx, tChest, tz))) continue;
        // lateral step-out points, perpendicular to the threat line
        const ux = tx - x;
        const uz = tz - z;
        const ul = Math.hypot(ux, uz) || 1;
        const px = (-uz / ul) * 1.8;
        const pz = (ux / ul) * 1.8;
        const pk = (sgn) => {
          const qx = x + px * sgn;
          const qz = z + pz * sgn;
          if (!nav.isWalkable(qx, qz) || !nav.lineWalkable(x, z, qx, qz)) return null;
          const sEye = world.floorAt(qx, qz) + EYE;
          if (world.blocked(qx, sEye, qz, tx, tEye, tz) && world.blocked(qx, sEye, qz, tx, tChest, tz)) return null;
          return { x: qx, z: qz };
        };
        const peekA = pk(1);
        const peekB = pk(-1);
        if (!peekA && !peekB) continue;
        return { x, z, peekA, peekB };
      }
    }
    return null;
  }

  _enterCover(c) {
    this.coverPos = { x: c.x, z: c.z };
    this.coverPeekA = c.peekA;
    this.coverPeekB = c.peekB;
    this.coverPhase = 'toCover';
    this.coverT = 6; // give-up timer: a cover run that stalls is abandoned
    this.kneel = false;
    if (!this._goto(c.x, c.z)) this._dropCover();
  }

  _endFlank() {
    this.flankT = 0;
    this.flankPos = null;
    this.path = null;
  }

  _dropCover() {
    this.coverPos = null;
    this.coverPeekA = null;
    this.coverPeekB = null;
    this.coverPhase = 'none';
    this.kneel = false;
    this.path = null;
  }

  // The step-out point with clear standing-eye LOS to the threat, preferring the side opposite the last peek.
  _peekPoint() {
    const t = this.target;
    if (!t || !this.coverPos) return null;
    const world = this.game.world;
    const tx = t.pos.x;
    const tz = t.pos.z;
    const tEye = t.pos.y + (t.eye || EYE);
    const tChest = t.pos.y + 0.95;
    const cands = this.coverSide > 0 ? [this.coverPeekB, this.coverPeekA] : [this.coverPeekA, this.coverPeekB];
    for (const q of cands) {
      if (!q) continue;
      const sEye = world.floorAt(q.x, q.z) + EYE;
      if (!world.blocked(q.x, sEye, q.z, tx, tEye, tz) || !world.blocked(q.x, sEye, q.z, tx, tChest, tz)) return q;
    }
    return null;
  }

  // ------------------------------------------------------------------ A4 squads
  _partnerLive() {
    const p = this.partner;
    return !!p && p.alive && p.team === this.team;
  }

  // A5: a sound from out of sight. Only an unaware soldier reacts (a fight or a memory of one wins).
  hearSound(x, z, kind) {
    const g = this.game;
    if (this.target || this.coverPhase !== 'none') return;
    if (this.heardT > -100 && g.time - this.heardT < 2 && this.heardKind === 'gun' && kind === 'step') return;
    this.heardX = x;
    this.heardZ = z;
    this.heardKind = kind;
    this.heardT = g.time;
    this.heardGo = g.time + 0.35 + Math.random() * 0.5; // a beat to turn his head
    this.heardPending = true;
  }

  // a flanker that is trailing its pin (on roam, not in a fight)
  _trailing() {
    return this.squadRole === 'flank' && this._partnerLive();
  }

  // a voice from the grunt bank, rate limited so a squad doesn't chatter
  _callout() {
    const g = this.game;
    if (g.time < this.calloutT) return;
    this.calloutT = g.time + 3.5 + Math.random() * 2;
    g.audio.play('grunt', { pos: [this.pos.x, this.pos.y + 1.35, this.pos.z], volume: 0.4, ref: 6, callout: true });
  }

  // A flank spot: 7–11 m round the target, 60°–140° off the pin's bearing, with a clear chest shot.
  _flankPoint() {
    const g = this.game;
    const nav = g.nav;
    const world = g.world;
    const t = this.target;
    const p = this.partner;
    const tx = t.pos.x;
    const tz = t.pos.z;
    const pbx = p.pos.x - tx;
    const pbz = p.pos.z - tz;
    const pbl = Math.hypot(pbx, pbz) || 1;
    const cands = [];
    for (const r of [7, 9, 11]) {
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2;
        const x = tx + Math.cos(a) * r;
        const z = tz + Math.sin(a) * r;
        if (!nav.isWalkable(x, z)) continue;
        const dx = x - tx;
        const dz = z - tz;
        const dl = Math.hypot(dx, dz);
        const ang = Math.acos(clamp((dx * pbx + dz * pbz) / (dl * pbl), -1, 1));
        if (ang < 1.0 || ang > 2.4) continue;
        const dB = Math.hypot(x - this.pos.x, z - this.pos.z);
        if (dB > 30) continue;
        const ey = world.floorAt(x, z) + EYE;
        if (world.blocked(x, ey, z, tx, t.pos.y + 0.95, tz)) continue; // no shot at his chest from there
        cands.push({ x, z, dB });
      }
    }
    cands.sort((a, b) => a.dB - b.dB);
    for (const c of cands.slice(0, 6)) {
      if (this._goto(c.x, c.z)) return { x: c.x, z: c.z };
    }
    return null;
  }

  // A pin on him and a live mate: go round. Returns true when a flank route was started.
  _tryFlank() {
    const g = this.game;
    const t = this.target;
    const p = this.partner;
    if (this.squadRole !== 'flank' || !t || !this._partnerLive() || this.flankT > 0 || g.time < this.flankCd) return false;
    if (!(p.target === t && (p.visible || p.coverPhase !== 'none'))) return false;
    this.flankCd = g.time + 12;
    const fp = this._flankPoint();
    if (!fp) return false;
    this.coverSearched = true; // the flank is this bot's answer to first contact
    this.coverCd = g.time + 2.5;
    this.flankT = 9;
    this.flankPos = fp;
    this._callout();
    return true;
  }

  _goto(x, z) {
    const g = this.game;
    const p = g.nav.findPath(this.pos.x, this.pos.z, x, z, 9000);
    this.path = p;
    this.pi = 0;
    return !!p;
  }

  _pickGoal() {
    const g = this.game;
    const intel = g.match.intel[this.team];
    if (intel && g.time - intel.t < 12 && Math.random() < 0.55) return { x: intel.x + (Math.random() - 0.5) * 6, z: intel.z + (Math.random() - 0.5) * 6 };
    const hs = g.level.hotspots;
    const front = this.team === 'blue' ? -1 : 1;
    for (let k = 0; k < 12; k++) {
      const h = hs[(Math.random() * hs.length) | 0];
      if (Math.random() < 0.7 ? Math.sign(h.z) === front || Math.abs(h.z) < 12 : true) return h;
    }
    return hs[(Math.random() * hs.length) | 0];
  }

  _think() {
    const g = this.game;
    this._sense();
    const t = this.target;
    if (t && !t.alive) {
      this.target = null;
      this.visible = false;
      this._release();
    }
    if (this.target) this.idleT = 0; // contact cancels the sightseeing pause
    // A3: a cover run ends when the fight does (no target, or nothing heard from him for 6 s)
    if (this.coverPhase !== 'none' && (!this.target || g.time - this.seenT > 4)) this._dropCover();
    // A3: a round from out of sight pins him down — get behind something else
    if (this.supReq) {
      this.supReq = false;
      if (this.target && g.time > this.coverCd) {
        this.coverCd = g.time + 2.5;
        const c = this._seekCover();
        if (c) this._enterCover(c);
      }
    }
    if (this.coverPhase === 'toCover' && this.target && (!this.path || this.pi >= this.path.length)) {
      const cp = this.coverPos;
      if (cp && Math.hypot(cp.x - this.pos.x, cp.z - this.pos.z) > 0.9 && !this._goto(cp.x, cp.z)) this._dropCover();
    }
    if (this.target && this.visible) {
      this.state = 'fight';
      const d = Math.hypot(this.target.pos.x - this.pos.x, this.target.pos.z - this.pos.z);
      const want = RANGE[this.def.id] || 20;
      if (d > want + 9) {
        if (this.coverPhase !== 'none') this._dropCover();
        this.coverSearched = false;
        this.flankT = 0;
        this.flankPos = null;
        this._goto(this.target.pos.x, this.target.pos.z);
      } else if (this.coverPhase !== 'none' || this.flankT > 0) {
        // tucked, running for cover, or going round the side: keep the route
      } else {
        this.path = null;
        // A4: a flanker goes round once its pin has him; otherwise first contact looks for a wall
        if (this._tryFlank()) {
          // route set
        } else if (!this.coverSearched && g.time > this.coverCd) {
          this.coverSearched = true;
          this.coverCd = g.time + 2.5;
          const c = this._seekCover();
          if (c) this._enterCover(c);
        }
      }
      if (this.def.id === 'shotgun' && d > 16) {
        this.target = null;
        this.state = 'hunt';
      }
    } else if (this.target && g.time - this.seenT < 5) {
      this.state = 'hunt';
      // A2: he ducked behind something solid — walk a frag over there instead of chasing blind.
      if (this.nades > 0 && this.nadeCd <= 0 && this.reloadT <= 0 && g.time - this.seenT < 3.5) {
        const lx = this.lastSeen.x - this.pos.x;
        const lz = this.lastSeen.z - this.pos.z;
        const ld = Math.hypot(lx, lz);
        if (ld > 9 && ld < 34 &&
            g.world.blocked(this.pos.x, this.pos.y + this.eye, this.pos.z, this.lastSeen.x, this.lastSeen.y + 1.15, this.lastSeen.z) &&
            Math.random() < 0.4) this._throwNade();
      }
      if (this.coverPhase === 'none' && (!this.path || this.pi >= this.path.length || Math.hypot(this.lastSeen.x - this.pos.x, this.lastSeen.z - this.pos.z) < 2.5)) {
        if (!this._goto(this.lastSeen.x, this.lastSeen.z)) this.target = null;
      }
    } else {
      this.state = 'roam';
      this.target = null;
      this.coverSearched = false;
      if (this.coverPhase !== 'none') this._dropCover();
      if (this.heardPending && g.time >= this.heardGo) {
        // A5: go and look where the noise came from (arrival → the usual scan pause)
        this.heardPending = false;
        if (g.time - this.heardT < 8 && this._goto(this.heardX, this.heardZ)) {
          // route set
        } else this.path = null;
      } else if (this._trailing()) {
        // A4: the flanker moves with its pin — trail within ~6 m instead of picking its own goal
        const pp = this.partner.pos;
        const dd = Math.hypot(pp.x - this.pos.x, pp.z - this.pos.z);
        const stale = !this.path || this.pi >= this.path.length || dd > 12 || (dd > 5 && g.time - this.followT > 0.6);
        if (dd > 5 && stale) {
          // pursue the pin's current spot, re-aimed often: a stale point is where he *was*
          this.followT = g.time;
          if (!this._goto(pp.x + (Math.random() - 0.5) * 3, pp.z + (Math.random() - 0.5) * 3)) this.path = null;
        }
      } else if (this.idleT <= 0 && (!this.path || this.pi >= this.path.length)) {
        const goal = this._pickGoal();
        if (!this._goto(goal.x, goal.z)) this.path = null;
      }
    }
  }

  // ------------------------------------------------------------------ actions
  _move(dt, wx, wz, speed) {
    const g = this.game;
    const nav = g.nav;
    const v = this.vel;
    // keep a little distance from other soldiers
    let px = 0;
    let pz = 0;
    const list = g.combatants;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (c === this || !c.alive) continue;
      const dx = this.pos.x - c.pos.x;
      const dz = this.pos.z - c.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < 0.64 && d2 > 1e-6) {
        const d = Math.sqrt(d2);
        px += (dx / d) * (0.8 - d) * 5;
        pz += (dz / d) * (0.8 - d) * 5;
      }
    }
    v.x = damp(v.x, wx * speed + px, 9, dt);
    v.z = damp(v.z, wz * speed + pz, 9, dt);
    const nx = this.pos.x + v.x * dt;
    const nz = this.pos.z + v.z * dt;
    if (nav.isWalkable(nx, nz)) {
      this.pos.x = nx;
      this.pos.z = nz;
    } else if (nav.isWalkable(nx, this.pos.z)) {
      this.pos.x = nx;
      v.z = 0;
    } else if (nav.isWalkable(this.pos.x, nz)) {
      this.pos.z = nz;
      v.x = 0;
    } else {
      v.x = 0;
      v.z = 0;
    }
    this.speed = Math.hypot(v.x, v.z);
    this.pos.y = g.world.floorAt(this.pos.x, this.pos.z, 0.6);
  }

  /** A foot plants: quiet, positional, muffled through walls. */
  _footstep() {
    const g = this.game;
    const p = this.pos;
    const cam = g.camera.position;
    if (Math.hypot(p.x - cam.x, p.z - cam.z) > 40) return;
    const fb = g.world.floorBox(p.x, p.z, p.y + 0.3);
    g.audio.play(fb && fb.surf === 'sand' ? 'step_sand' : 'step', {
      pos: [p.x, p.y + 0.1, p.z],
      volume: this.speed > 5 ? 0.5 : 0.34,
      ref: 4,
      occluded: g.world.blocked(p.x, p.y + 0.3, p.z, cam.x, cam.y, cam.z),
    });
    g.match.hear(p.x, p.z, 'step', this.team);
  }

  // ax/ay/az + errMul are optional: with no aim point the round goes at the current target
  // (the live fire-control path); with them it goes at a remembered spot with a wider spread
  // (A2 suppressive fire / pre-fire on the last-known position).
  _shoot(ax, ay, az, errMul) {
    const g = this.game;
    const t = this.target;
    const def = this.def;
    const diff = g.match.diff;
    const ex = this.pos.x;
    const ey = this.pos.y + this.eye;
    const ez = this.pos.z;
    let dx, dy, dz;
    if (ax === undefined) {
      const tDrop = t.model ? KNEEL_DROP * t.model.crouchS : 0;
      const ty = t.pos.y + (t.isPlayer ? t.eye * 0.8 : (this.aimHead ? 1.6 : 1.22) - tDrop * (this.aimHead ? 1 : 0.75));
      dx = t.pos.x - ex;
      dy = ty - ey;
      dz = t.pos.z - ez;
    } else {
      dx = ax - ex;
      dy = ay - ey;
      dz = az - ez;
    }
    let l = Math.hypot(dx, dy, dz) || 1;
    dx /= l;
    dy /= l;
    dz /= l;
    const tv = t ? Math.hypot(t.vel.x, t.vel.z) : 0;
    // A1 marksmanship: patient aim converges on a still target (trackT), each extra round in a
    // burst walks a little further off, and the per-difficulty aimErr is the floor underneath.
    // Spot shots (A2 suppress) never converge — there is nobody in the sights to walk onto.
    const conv = ax === undefined ? 1 - 0.45 * Math.min(1, this.trackT / 1.6) : 1;
    const drift = 1 + Math.min(0.6, this.shotIdx * 0.1);
    const err = diff.aimErr * this.settle * conv * drift * (1 + tv * 0.11) * (1 + this.speed * 0.14) * (def.id === 'shotgun' ? 1.5 : 1) * (errMul || 1);
    dx += gauss() * err;
    dy += gauss() * err * 0.7;
    dz += gauss() * err;
    l = Math.hypot(dx, dy, dz);
    dx /= l;
    dy /= l;
    dz /= l;
    const mul = t && t.isPlayer ? diff.dmgMul : 0.75;
    const res = fireBullet(g, this, ex, ey, ez, dx, dy, dz, def, mul);
    this.model.muzzleWorld(_m);
    g.effects.muzzle(_m.x, _m.y, _m.z, dx, dy, dz, def.id === 'shotgun' ? 1.3 : 0.9);
    g.effects.tracer(_m.x, _m.y, _m.z, res.x, res.y, res.z);
    const p = g.camera.position;
    // Au2: graded cover (0..1) and the time the sound takes to reach the listener
    const occ = occlusionLevel(g.world, _m.x, _m.y, _m.z, p.x, p.y, p.z);
    const delay = soundDelay(Math.hypot(p.x - _m.x, p.y - _m.y, p.z - _m.z));
    g.audio.play(def.sound, { pos: [_m.x, _m.y, _m.z], volume: 0.95, ref: 10, reverb: 0.3, occluded: occ, delay });
    g.match.hear(this.pos.x, this.pos.z, 'gun', this.team);
    this.model.fire();
    this.shotIdx++;
    this.spotT = g.time;
    // ammunition: an empty magazine means a real reload pause
    this.ammo--;
    if (this.ammo <= 0) {
      this.ammo = 0;
      this.reloadT = this.def.reloadEmpty || this.def.reload;
    }
  }

  // A2: a round at the remembered position — no line of sight, no convergence, wide spread.
  _suppress() {
    this._shoot(this.lastSeen.x, this.lastSeen.y + 1.15, this.lastSeen.z, 2.6);
  }

  // A2: lob a frag at the last-known position (ballistic arc solved for a fixed flight time).
  _throwNade() {
    const g = this.game;
    this.nades--;
    this.nadeCd = 14 + Math.random() * 12;
    this.throwT = 0.75; // the arm comes over: no firing for three quarters of a second
    const sx = this.pos.x;
    const sy = this.pos.y + this.eye - 0.1;
    const sz = this.pos.z;
    const tx = this.lastSeen.x + (Math.random() - 0.5) * 3; // ±1.5 m scatter
    const tz = this.lastSeen.z + (Math.random() - 0.5) * 3;
    const ty = g.world.floorAt(tx, tz);
    const dx = tx - sx;
    const dy = ty - sy;
    const dz = tz - sz;
    const T = clamp(Math.hypot(dx, dz) / 16, 0.7, 1.5); // flight time by distance
    g.grenades.spawn(this, sx, sy, sz, dx / T, (dy + 0.5 * NADE_G * T * T) / T, dz / T);
    g.audio.play('pin', { pos: [sx, sy, sz], volume: 0.6, ref: 6 });
  }

  update(dt) {
    const g = this.game;
    if (!this.alive) {
      this.respawnT -= dt;
      if (this.respawnT <= 0 && g.match.state === 'playing') g.match.respawn(this);
      return;
    }
    this.spawnProt = Math.max(0, this.spawnProt - dt);
    if (this.throwT > 0) this.throwT = Math.max(0, this.throwT - dt);
    if (this.nadeCd > 0) this.nadeCd = Math.max(0, this.nadeCd - dt);
    if (this.reloadT > 0) {
      this.reloadT -= dt;
      if (this.reloadT <= 0) {
        this.reloadT = 0;
        this.ammo = this.def.mag; // fresh magazine seated
      }
    }
    if (g.time - this.lastHurt > MATCH.regenDelay && this.health < MATCH.health) this.health = Math.min(MATCH.health, this.health + MATCH.regenRate * dt);
    this.thinkT -= dt;
    if (this.thinkT <= 0) {
      this.thinkT = 0.13 + Math.random() * 0.07;
      this._think();
    }
    const diff = g.match.diff;
    const t = this.target;
    // A3 cover machine: run to cover -> hold (kneel, tucked) -> peek (step out, fire) -> hold ...
    if (this.coverPhase !== 'none') {
      this.coverT -= dt;
      if (this.coverPhase === 'toCover') {
        const cp = this.coverPos;
        if (!cp) this._dropCover();
        else if (Math.hypot(cp.x - this.pos.x, cp.z - this.pos.z) < 0.9) {
          this.coverPhase = 'hold';
          this.coverT = 0.4 + Math.random() * 0.5;
          this.path = null;
          this.kneel = true;
          this.burst = 0; // tucked = silent: no round of an old burst goes off from cover
        } else if (this.coverT <= 0) this._dropCover();
      } else if (this.coverPhase === 'hold') {
        if (this.coverT <= 0) {
          const pk = this._peekPoint();
          if (pk) {
            this.coverSide = pk === this.coverPeekA ? 1 : -1; // next peek goes the other way
            this.coverPhase = 'peek';
            this.coverT = 2.2 + Math.random() * 1.0;
          } else this.coverT = 0.4;
        }
      } else if ((this.coverT <= 0 && this.burst <= 0) || this.coverT <= -1) {
        this.coverPhase = 'hold';
        this.coverT = 0.4 + Math.random() * 0.5;
        this.burst = 0;
      }
    }
    // A4 flank: ends on arrival, timeout, or when he's gone; re-route if a damage() nulled the path
    if (this.flankT > 0) {
      this.flankT -= dt;
      const fp = this.flankPos;
      if (!t || !t.alive || this.flankT <= 0 || !fp) this._endFlank();
      else if (Math.hypot(fp.x - this.pos.x, fp.z - this.pos.z) < 1.0) this._endFlank();
      else if ((!this.path || this.pi >= this.path.length) && !this._goto(fp.x, fp.z)) this._endFlank();
    }
    let wx = 0;
    let wz = 0;
    let speed = 0;
    let wantYaw = this.yaw;
    let wantPitch = 0;
    if (this.state === 'fight' && t) {
      const dx = t.pos.x - this.pos.x;
      const dz = t.pos.z - this.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      wantYaw = Math.atan2(-dx, -dz);
      wantPitch = Math.atan2(t.pos.y + (t.isPlayer ? t.eye * 0.8 : 1.22 - 0.75 * (t.model ? KNEEL_DROP * t.model.crouchS : 0)) - (this.pos.y + this.eye), d);
      // movement: path (closing in) or strafe
      this.strafeT -= dt;
      if (this.strafeT <= 0) {
        this.strafeT = 0.6 + Math.random() * 1.1;
        this.strafe = Math.random() < 0.5 ? 1 : -1;
      }
      const want = RANGE[this.def.id] || 20;
      let fwd = d > want + 3 ? 1 : d < want * 0.45 ? -0.8 : 0;
      if (this.path && this.pi < this.path.length) {
        const wp = this.path[this.pi];
        const px = wp.x - this.pos.x;
        const pz = wp.z - this.pos.z;
        const pd = Math.hypot(px, pz);
        if (pd < 0.4) this.pi++;
        else {
          wx = px / pd;
          wz = pz / pd;
          speed = 4.2 * diff.speed;
        }
      }
      if (speed === 0) {
        const sx = (-dz / d) * this.strafe;
        const sz = (dx / d) * this.strafe;
        wx = sx * 0.8 + (dx / d) * fwd;
        wz = sz * 0.8 + (dz / d) * fwd;
        const l = Math.hypot(wx, wz) || 1;
        wx /= l;
        wz /= l;
        speed = 2.3 * diff.speed;
        if (!g.nav.isWalkable(this.pos.x + wx * 0.8, this.pos.z + wz * 0.8)) {
          this.strafe = -this.strafe;
          this.strafeT = 0.5;
          speed = 0;
        }
      }
      // drop to a knee to shoot, then get up and move again
      const facing = Math.abs(angleDelta(this.yaw, wantYaw));
      const holding = !(this.path && this.pi < this.path.length) && d > 8;
      if (this.coverPhase === 'none') { // A3: cover owns the stance while tucked or peeking
        this.crouchT -= dt;
        if (this.visible && holding && facing < 0.5) {
          if (this.crouchT <= 0) {
            this.kneel = !this.kneel;
            this.crouchT = this.kneel ? 1.2 + Math.random() * 2.0 : 2.0 + Math.random() * 3.5;
          }
        } else if (this.kneel) {
          this.kneel = false;
          this.crouchT = 0.5 + Math.random() * 1.5;
        }
      }
      if (this.kneel) speed = 0;
      // aim convergence (A1): a target that holds still gets walked onto over ~1.6 s; movement
      // breaks the lock — standing still is punished instead of eating an instant laser
      const tgtSpd = Math.hypot(t.vel.x, t.vel.z);
      if (this.visible && tgtSpd < 1.5) this.trackT = Math.min(3, this.trackT + dt);
      else this.trackT = Math.max(0, this.trackT - dt * 1.5);
      // fire control
      this.react -= dt;
      this.settle = Math.max(1, this.settle - dt * 1.5);
      const mayFire = this.visible && this.coverPhase !== 'hold' && this.react <= 0 && facing < 0.22 && this.reloadT <= 0 && this.throwT <= 0 && (!t.isPlayer || this.token) && d < 72;
      if (mayFire) {
        if (this.burst <= 0) {
          this.pauseT -= dt;
          if (this.pauseT <= 0) {
            this.burst = diff.burst[0] + ((Math.random() * (diff.burst[1] - diff.burst[0] + 1)) | 0);
            this.shotT = 0;
            this.shotIdx = 0;
            this.settle = Math.max(this.settle, 1.3); // re-sight the picture after the pause
          }
        } else {
          this.shotT -= dt;
          if (this.shotT <= 0) {
            this._shoot();
            this.shotT += 60 / (this.def.rpm * 0.88);
            if (--this.burst <= 0) this.pauseT = diff.pause[0] + Math.random() * (diff.pause[1] - diff.pause[0]);
          }
        }
      }
    } else {
      // roam / hunt: follow the path
      if (this.path && this.pi < this.path.length) {
        const wp = this.path[this.pi];
        const px = wp.x - this.pos.x;
        const pz = wp.z - this.pos.z;
        const pd = Math.hypot(px, pz);
        if (pd < 0.45) {
          this.pi++;
          if (this.state === 'roam' && this.pi >= this.path.length && !this._trailing()) {
            // arrived: stand a moment and look around before moving on
            this.idleT = 1.2 + Math.random() * 1.8;
            this.scanYaw = this.yaw;
            this.scanPh = Math.random() * 6.283;
          }
        } else {
          wx = px / pd;
          wz = pz / pd;
          // sprint the long leg of a route (weapon in the sprint carry), jog the last stretch
          const lp = this.path[this.path.length - 1];
          const far = Math.hypot(lp.x - this.pos.x, lp.z - this.pos.z) > 8;
          // a trailing flanker sprints to close a gap its short catch-up paths would otherwise jog
          const catchUp = this._trailing() && Math.hypot(this.partner.pos.x - this.pos.x, this.partner.pos.z - this.pos.z) > 6;
          speed = (this.state === 'hunt' ? (far ? 5.4 : 4.6) : far || catchUp ? 6.2 : 3.7) * diff.speed;
          wantYaw = Math.atan2(-wx, -wz);
        }
      } else if (this.idleT > 0) {
        // holding at the goal: a slow sweep of the head, weapon still at the low ready
        this.idleT -= dt;
        speed = 0;
        wantYaw = this.scanYaw + Math.sin(g.time * 1.25 + this.scanPh) * 0.5;
      }
      // unstick
      this.stuckT += dt;
      if (this.stuckT > 2.5) {
        if (Math.hypot(this.pos.x - this.stuckX, this.pos.z - this.stuckZ) < 0.6) this.path = null;
        this.stuckT = 0;
        this.stuckX = this.pos.x;
        this.stuckZ = this.pos.z;
      }
      this.settle = Math.max(1, this.settle - dt);
    }
    // A2 tactical: suppressive fire on the last-known position while he's out of sight, and a
    // pre-fire as he closes on the corner where he vanished. Not aimed at HIM — aimed where he
    // was, wide (errMul), and only while the memory is fresh.
    if (this.state === 'hunt' && t && t.alive && !this.visible && g.time - this.seenT < 4.5 && this.coverPhase !== 'hold' &&
        this.reloadT <= 0 && this.ammo > 0 && this.throwT <= 0 && (!t.isPlayer || this.token)) {
      const lx = this.lastSeen.x - this.pos.x;
      const lz = this.lastSeen.z - this.pos.z;
      const ld = Math.hypot(lx, lz) || 1;
      if (ld < 48) {
        const aimYaw = Math.atan2(-lx, -lz);
        const facing = Math.abs(angleDelta(this.yaw, aimYaw));
        const prefire = ld < 13; // close: he's right around that corner — start spraying it now
        if (prefire) wantYaw = aimYaw; // swing onto the spot even mid-path
        else if (Math.abs(angleDelta(wantYaw, aimYaw)) < 1.0) wantYaw = aimYaw; // far: only if already heading that way
        wantPitch = clamp(Math.atan2(this.lastSeen.y + 1.15 - (this.pos.y + this.eye), ld), -1, 1);
        this.trackT = Math.max(0, this.trackT - dt * 1.5);
        const gate = prefire ? 1.0 : 0.6;
        if (facing < gate) {
          if (this.burst <= 0) {
            this.pauseT -= dt;
            if (this.pauseT <= 0) {
              this.burst = diff.burst[0] + ((Math.random() * (diff.burst[1] - diff.burst[0] + 1)) | 0);
              this.shotT = 0;
              this.shotIdx = 0;
              this.settle = Math.max(this.settle, 1.3);
            }
          } else {
            this.shotT -= dt;
            if (this.shotT <= 0) {
              this._suppress();
              this.shotT += 60 / (this.def.rpm * 0.88);
              if (--this.burst <= 0) this.pauseT = diff.pause[0] + Math.random() * (diff.pause[1] - diff.pause[0]);
            }
          }
        }
      }
    }
    // A3: from cover, face the threat; hold stays put, peek steps to the side-on point and back
    if ((this.coverPhase === 'hold' || this.coverPhase === 'peek') && t) {
      const dx = t.pos.x - this.pos.x;
      const dz = t.pos.z - this.pos.z;
      const d = Math.hypot(dx, dz) || 1;
      wantYaw = Math.atan2(-dx, -dz);
      wantPitch = Math.atan2(t.pos.y + (t.isPlayer ? t.eye * 0.8 : 1.22 - 0.75 * (t.model ? KNEEL_DROP * t.model.crouchS : 0)) - (this.pos.y + this.eye), d);
      const pt = this.coverPhase === 'peek' ? this._peekPoint() : this.coverPos;
      const mx = pt ? pt.x - this.pos.x : 0;
      const mz = pt ? pt.z - this.pos.z : 0;
      const md = Math.hypot(mx, mz);
      if (pt && md > 0.35) {
        wx = mx / md;
        wz = mz / md;
        speed = 3.0 * diff.speed;
        this.kneel = this.coverPhase === 'hold'; // back to cover ducked; a step out stands
      } else {
        wx = 0;
        wz = 0;
        speed = 0;
        this.kneel = this.coverPhase === 'hold';
      }
    }
    // turn like a person: quick, but never an instant snap (the feet have to follow)
    const turnMax = (this.kneel ? 3 : this.state === 'fight' ? 9.5 : 7.5) * (0.8 + 0.2 * diff.speed) * dt; // a kneeling soldier pivots slowly
    this.yaw += clamp(angleDelta(this.yaw, dampAngle(this.yaw, wantYaw, this.state === 'fight' ? 11 : 7, dt)), -turnMax, turnMax);
    this.pitch = damp(this.pitch, clamp(wantPitch, -1, 1), 9, dt);
    this._move(dt, wx, wz, speed);
    if (this.model) {
      this.model.animate(dt, { x: this.pos.x, y: this.pos.y, z: this.pos.z, speed: this.speed, vx: this.vel.x, vz: this.vel.z, aim: this.state === 'fight' && t && (this.visible || g.time - this.seenT < 1.5) ? 1 : 0, pitch: this.pitch, yaw: this.yaw, crouch: this.kneel ? 1 : 0, reload: this.reloadT > 0 ? 1 - this.reloadT / (this.def.reloadEmpty || this.def.reload) : 0 });
      // footsteps: play on the frame a swing plants (only while actually moving)
      const feet = this.model.feet;
      for (let i = 0; i < 2; i++) {
        const sw = !!feet[i].swing;
        if (this._sw[i] && !sw && this.speed > 0.8) this._footstep();
        this._sw[i] = sw;
      }
    }
  }
}
