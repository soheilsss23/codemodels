// Shared hitscan ballistics: one bullet (or pellet) from `shooter` against the static world and
// every enemy combatant. Applies damage and spawns the matching impact / blood effects.
import { lerp, saturate } from '../engine/util.js';

const _hit = { t: 0, box: null, nx: 0, ny: 0, nz: 0 };
const IMPACT_SND = { metal: 'imp_metal', wood: 'imp_wood', sand: 'imp_sand', fabric: 'imp_wood', concrete: 'imp_concrete' };

/**
 * @returns {{t:number, victim:object|null, part:string|null, killed:boolean, x:number, y:number, z:number}}
 */
export function fireBullet(game, shooter, ox, oy, oz, dx, dy, dz, def, dmgMul) {
  const w = game.world;
  let t = 400;
  let solid = false;
  if (w.raycast(ox, oy, oz, dx, dy, dz, 400, _hit)) {
    t = _hit.t;
    solid = true;
  }
  let victim = null;
  let part = null;
  const list = game.combatants;
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if (!c.alive || c === shooter || c.team === shooter.team) continue;
    const h = c.hitTest(ox, oy, oz, dx, dy, dz, t);
    if (h && h.t < t) {
      t = h.t;
      victim = c;
      part = h.part;
    }
  }
  const ex = ox + dx * t;
  const ey = oy + dy * t;
  const ez = oz + dz * t;
  const res = { t, victim, part, killed: false, x: ex, y: ey, z: ez };
  if (victim) {
    const k = saturate((t - def.range[0]) / (def.range[1] - def.range[0]));
    const dmg = lerp(def.dmg[0], def.dmg[1], k) * (part === 'head' ? def.head : part === 'leg' ? def.limb : 1) * dmgMul;
    game.effects.blood(ex, ey, ez, -dx, -dy, -dz);
    game.audio.play('imp_flesh', { pos: [ex, ey, ez], volume: 0.5, ref: 4 });
    res.killed = victim.damage(dmg, shooter, ox, oz, part, def);
  } else if (solid) {
    const surf = _hit.box.surf;
    game.effects.impact(ex, ey, ez, _hit.nx, _hit.ny, _hit.nz, surf);
    game.audio.play(IMPACT_SND[surf] || 'imp_concrete', { pos: [ex, ey, ez], volume: 0.5, ref: 5 });
    if (surf === 'metal' && Math.random() < 0.15) game.audio.play('ricochet', { pos: [ex, ey, ez], volume: 0.3, ref: 6 });
  }
  // near miss: let the player hear rounds snapping past
  const pl = game.player;
  if (shooter !== pl && pl.alive && victim !== pl) {
    const hx = pl.pos.x - ox;
    const hy = pl.pos.y + pl.eye - oy;
    const hz = pl.pos.z - oz;
    const tc = hx * dx + hy * dy + hz * dz;
    if (tc > 2 && tc < t) {
      const d = Math.hypot(hx - dx * tc, hy - dy * tc, hz - dz * tc);
      if (d < 1.7) {
        game.audio.play('whiz', { pos: [ox + dx * tc, oy + dy * tc, oz + dz * tc], volume: 0.25 + 0.9 * (1 - d / 1.7), ref: 2 });
        if (game.fx && game.fx.u) game.fx.u.uDirt.value = Math.min(1, game.fx.u.uDirt.value + (d < 1.0 ? 0.35 : 0.18));
      } else if (d < 6) {
        // Au2: a supersonic crack at a distance: quieter and duller the further the round passed
        const k = (d - 1.7) / 4.3;
        game.audio.play('whiz', { pos: [ox + dx * tc, oy + dy * tc, oz + dz * tc], volume: 0.55 * (1 - k), ref: 2, lp: 1200 + 2600 * k });
      }
    }
  }
  return res;
}
