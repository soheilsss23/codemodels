// Match rules: team deathmatch (BLUE = you + 4 bots vs RED = 5 bots), scoring, respawns, spawn
// selection, kill feed and medals.
import { DIFFICULTY, LOADOUTS, MATCH, NAMES } from '../config.js';
import { Bot } from './bot.js';

/** U1 killstreak banner title for a streak length, or null between milestones. */
export function streakBanner(n) {
  return n === 3 ? 'ON A ROLL' : n === 5 ? 'KILLING SPREE' : n === 7 ? 'RAMPAGE' : n === 10 ? 'UNSTOPPABLE' : null;
}

const TOKENS = { recruit: 1, regular: 2, hardened: 3, veteran: 4 };

export class Match {
  constructor(game) {
    this.game = game;
    this.state = 'idle'; // idle | playing | ended
    this.score = { blue: 0, red: 0 };
    this.timeLeft = MATCH.timeLimit;
    this.tokens = new Set();
    this.maxTokens = 2;
    this.diff = DIFFICULTY.regular;
    this.intel = { blue: { x: 0, z: 0, t: -100 }, red: { x: 0, z: 0, t: -100 } };
    this.bots = [];
    this.winner = null;
  }

  clear() {
    const g = this.game;
    for (const b of this.bots) {
      if (b.model) g.pool.release(b.model);
      b.model = null;
      b.alive = false;
    }
    g.pool.clear();
    this.bots.length = 0;
    this.tokens.clear();
    g.effects.clear();
    g.grenades.clear();
    this.intel.blue.t = this.intel.red.t = -100;
    g.player.alive = false;
    g.combatants = [g.player];
    this.state = 'idle';
  }

  start(difficulty, loadout) {
    const g = this.game;
    this.clear();
    this.diff = DIFFICULTY[difficulty] || DIFFICULTY.regular;
    this.maxTokens = TOKENS[difficulty] || 2;
    this.score.blue = this.score.red = 0;
    this.timeLeft = MATCH.timeLimit;
    this.winner = null;
    this.state = 'playing';
    const pick = (list, n) => list.slice().sort(() => Math.random() - 0.5).slice(0, n);
    for (const n of pick(NAMES.blue, MATCH.teamSize - 1)) this.bots.push(new Bot(g, 'blue', n));
    for (const n of pick(NAMES.red, MATCH.teamSize)) this.bots.push(new Bot(g, 'red', n));
    g.combatants = [g.player, ...this.bots];
    // A4 squads: within a team, bots pair up in order — the first pins (cover & peek), the second flanks
    for (const b of this.bots) { b.partner = null; b.squadRole = 'solo'; }
    for (const team of ['blue', 'red']) {
      const mates = this.bots.filter((b) => b.team === team);
      for (let i = 0; i + 1 < mates.length; i += 2) {
        const a = mates[i];
        const c = mates[i + 1];
        a.partner = c;
        c.partner = a;
        a.squadRole = 'pin';
        c.squadRole = 'flank';
      }
    }
    // initial deployment: one soldier per spawn point, nobody on top of anybody
    const slots = { blue: g.level.spawns.blue.slice().sort(() => Math.random() - 0.5), red: g.level.spawns.red.slice().sort(() => Math.random() - 0.5) };
    let bi = 0;
    let ri = 0;
    for (const b of this.bots) {
      const p = slots[b.team][b.team === 'blue' ? bi++ : ri++];
      b.spawn(p.x, p.z, p.yaw);
    }
    const pl = g.player;
    pl.kills = pl.deaths = pl.score = pl.streak = pl.multi = 0;
    pl.lastKillT = -100;
    g.hud.reset();
    g.arsenal.setLoadout(LOADOUTS[loadout].weapons);
    this.respawn(g.player, true);
    g.hud.announce('TEAM DEATHMATCH', `FIRST TO ${MATCH.scoreLimit} ELIMINATIONS`);
    g.audio.play('match_start', { volume: 0.6 });
  }

  /** Choose a spawn far from enemies, out of their sight and not on top of a teammate. */
  pickSpawn(team) {
    const g = this.game;
    const pts = [...g.level.spawns[team], ...g.level.spawns.neutral];
    let best = pts[0];
    let bestS = -Infinity;
    for (const p of pts) {
      let md = Infinity;
      let near = Infinity;
      for (const c of g.combatants) {
        if (!c.alive) continue;
        const d = Math.hypot(c.pos.x - p.x, c.pos.z - p.z);
        if (c.team !== team) md = Math.min(md, d);
        else near = Math.min(near, d);
      }
      let s = Math.min(md, 45) + Math.random() * 6;
      if (md < 14) s -= 100;
      if (near < 1.5) s -= 40;
      if (md < 40) for (const c of g.combatants) if (c.alive && c.team !== team && !g.world.blocked(p.x, 1.6, p.z, c.pos.x, c.pos.y + 1.6, c.pos.z)) s -= 25;
      if (s > bestS) {
        bestS = s;
        best = p;
      }
    }
    return best;
  }

  respawn(c, initial) {
    const g = this.game;
    let p;
    if (initial) {
      const list = g.level.spawns[c.team].slice().sort(() => Math.random() - 0.5);
      p = list.find((s) => !g.combatants.some((o) => o.alive && o !== c && Math.hypot(o.pos.x - s.x, o.pos.z - s.z) < 2)) || list[0];
    } else p = this.pickSpawn(c.team);
    c.spawn(p.x, p.z, p.yaw);
    if (c.isPlayer) {
      g.arsenal.refill();
      g.audio.play('spawn', { volume: 0.4 });
    }
  }

  // A5 hearing: a sound reaches every enemy soldier within its range, through walls at half range.
  // Gunfire carries far, a footstep only a few metres. The listener does not see the source — it goes to look.
  hear(x, z, kind, team) {
    const g = this.game;
    const R = kind === 'gun' ? 42 : 11;
    for (const b of this.bots) {
      if (!b.alive || b.team === team) continue;
      const d = Math.hypot(b.pos.x - x, b.pos.z - z);
      if (d > R) continue;
      if (d > R * 0.5 && g.world.blocked(b.pos.x, b.pos.y + 1.4, b.pos.z, x, 1.4, z)) continue; // muffled behind cover
      b.hearSound(x, z, kind);
    }
  }

  report(team, x, z) {
    const it = this.intel[team];
    it.x = x;
    it.z = z;
    it.t = this.game.time;
  }

  onKill(attacker, victim, head, weapon) {
    if (this.state !== 'playing') return;
    const g = this.game;
    g.hud.killfeed(attacker, victim, head, weapon);
    if (attacker && attacker !== victim && attacker.team !== victim.team) {
      this.score[attacker.team]++;
      attacker.kills++;
      attacker.streak++;
      const multi = g.time - (attacker.lastKillT || -100) < 3.6;
      attacker.multi = multi ? (attacker.multi || 1) + 1 : 1;
      attacker.lastKillT = g.time;
      let pts = 100 + (head ? 25 : 0);
      let title = head ? 'HEADSHOT' : 'ELIMINATION';
      if (attacker.multi === 2) {
        title = 'DOUBLE KILL';
        pts += 50;
      } else if (attacker.multi >= 3) {
        title = 'MULTI KILL';
        pts += 100;
      } else if (attacker.streak === 5 || attacker.streak === 10) {
        title = attacker.streak === 5 ? 'KILLING SPREE' : 'UNSTOPPABLE';
        pts += 150;
      }
      attacker.score += pts;
      if (attacker.isPlayer) {
        g.hud.popup(title, pts);
        if (attacker.multi >= 2 || attacker.streak === 5 || attacker.streak === 10) g.audio.play('medal', { volume: 0.5 });
        // U1: a centred banner at each streak milestone (the popup above is small and can be missed)
        const sb = streakBanner(attacker.streak);
        if (sb) {
          g.hud.announce(sb, `${attacker.streak} ELIMINATIONS IN A ROW`);
          if (!(attacker.multi >= 2 || attacker.streak === 5 || attacker.streak === 10)) g.audio.play('medal', { volume: 0.5 });
        }
      }
      if (this.score[attacker.team] >= MATCH.scoreLimit) this.end(attacker.team);
    }
  }

  end(winner) {
    if (this.state !== 'playing') return;
    this.state = 'ended';
    this.winner = winner;
    this.game.onMatchEnd(winner);
  }

  update(dt) {
    if (this.state !== 'playing') return;
    const g = this.game;
    this.timeLeft -= dt;
    if (this.timeLeft <= 0) {
      this.timeLeft = 0;
      this.end(this.score.blue === this.score.red ? 'draw' : this.score.blue > this.score.red ? 'blue' : 'red');
      return;
    }
    for (const b of this.bots) b.update(dt);
    const p = g.player;
    if (!p.alive) {
      p.respawnT -= dt;
      if (p.respawnT <= 0) this.respawn(p);
    }
  }
}
