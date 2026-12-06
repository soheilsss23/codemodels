// C3 check, headless: hit reactions depend on where the round lands (a head hit snaps the head back,
// a leg hit dips the hip on that side, a body hit only flinches), a heavy round staggers him back,
// and a head death drops at once while a body death folds down slowly.
//   node tools/dev/c3check.mjs
import * as THREE from 'three';
import { SoldierModel } from '../../src/game/soldier.js';
const std = () => new THREE.MeshStandardMaterial();
const lam = () => new THREE.MeshLambertMaterial();
const mats = () => ({ cloth: std(), gear: std(), gunPoly: std(), skin: std(), glass: std(), lens: std() });
const matsL = () => ({ cloth: lam(), gear: lam(), gunPoly: lam(), skin: lam(), glass: lam(), lens: lam() });
const game = { tex: { surfaces: { camo: { map: null } } }, matsFull: mats(), matsLite: matsL(), lite: false };
let failed = false;
const check = (name, ok, detail) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} — ${detail}`); if (!ok) failed = true; };
const still = { x: 0, y: 0, z: 0, speed: 0, vx: 0, vz: 0, aim: 0, pitch: 0, yaw: 0, crouch: 0 };
const fresh = () => {
  const m = new SoldierModel(game, 'blue');
  m.setWeapon('ar');
  for (let i = 0; i < 60; i++) m.animate(1 / 60, still);
  return m;
};
const step = (m, n, s = still) => { for (let i = 0; i < n; i++) m.animate(1 / 60, s); m.root.updateMatrixWorld(true); };

// ---- 1. head hit: snaps back and aside; body hit: only the flinch
// each soldier is measured against its own pose just before the hit (idle sway is random per model)
const hitAndMeasure = (part, dir) => {
  const m = fresh();
  const p0 = m.head.rotation.x; const y0 = m.head.rotation.y;
  m.hit(dir, part, false);
  step(m, 2);
  return { m, dPitch: m.head.rotation.x - p0, dYaw: m.head.rotation.y - y0 };
};
const H = hitAndMeasure('head', 1);
const B = hitAndMeasure('body', 1);
const base = fresh();
const legM = fresh();
legM.hit(1, 'leg', false);
step(base, 2); step(legM, 2);
check('C3 head hit snaps the head back', -H.dPitch > 0.2, `head pitch moved ${(-H.dPitch).toFixed(3)} rad back`);
check('C3 head hit turns the head aside', Math.abs(H.dYaw) > 0.1, `yaw change ${H.dYaw.toFixed(3)} rad`);
check('C3 a body hit does not snap the head (snap state stays 0)', B.m.snapK === 0 && H.m.snapK > 0.5,
  `snapK body ${B.m.snapK}, head ${H.m.snapK.toFixed(2)}`);
check('C3 the head snap is larger than a body flinch moves the head', -H.dPitch > -B.dPitch + 0.15,
  `head ${(-H.dPitch).toFixed(3)} vs body ${(-B.dPitch).toFixed(3)} rad`);

// ---- 2. leg hit: the hip drops and tilts toward the struck side
check('C3 a leg hit drops the hip on that side', legM.hips.position.y < base.hips.position.y - 0.012,
  `hip ${(legM.hips.position.y - base.hips.position.y).toFixed(3)} m`);
check('C3 a leg hit tilts the hips toward the struck side', Math.abs(legM.hips.rotation.z - base.hips.rotation.z) > 0.02,
  `hip roll ${(legM.hips.rotation.z - base.hips.rotation.z).toFixed(3)}`);

// ---- 3. heavy round staggers, a light one does not
const light = fresh();
const heavy = fresh();
light.hit(1, 'body', false);
heavy.hit(1, 'body', true);
check('C3 a heavy round sets a stagger beat', heavy.staggerT > 0.3 && light.staggerT === 0,
  `heavy ${heavy.staggerT.toFixed(2)} s, light ${light.staggerT}`);
step(light, 12); step(heavy, 12); // mid-beat
const dStag = heavy.chest.rotation.x - light.chest.rotation.x;
check('C3 a heavy round rocks the chest back', dStag < -0.15, `chest pitch ${dStag.toFixed(3)} rad vs a light hit`);
step(heavy, 40); // beat over
check('C3 the stagger beat ends', heavy.staggerT === 0, `staggerT ${heavy.staggerT}`);

// ---- 4. deaths: head = snap, body = collapse
const dieAndWait = (m, part) => {
  m.die(1, 0, part);
  const r = { snapFlag: m.dead.snap, hipAt: null, hipAt2: null, done: false, t: 0 };
  for (let i = 0; i < 720 && !r.done; i++) {
    r.done = !!m.animate(1 / 60, null);
    if (Math.abs(m.dead.t - 0.3) < 1e-3 || (i === 18)) { if (r.hipAt === null) r.hipAt = m.hips.position.y; }
  }
  r.t = m.dead.t;
  return r;
};
const snapM = fresh();
const collapseM = fresh();
const sn = dieAndWait(snapM, 'head');
const co = dieAndWait(collapseM, 'body');
check('C3 a head death is flagged as a snap', sn.snapFlag === true && co.snapFlag === false, `snap=${sn.snapFlag}, body=${co.snapFlag}`);
// hips at ~0.3 s into the fall: the snap is down, the collapse is still folding
const hipSnap = (() => { const m = fresh(); m.die(1, 0, 'head'); for (let i = 0; i < 18; i++) m.animate(1 / 60, null); return m.hips.position.y; })();
const hipCollapse = (() => { const m = fresh(); m.die(1, 0, 'body'); for (let i = 0; i < 18; i++) m.animate(1 / 60, null); return m.hips.position.y; })();
check('C3 a head death drops at once; a body death folds down slowly', hipSnap < hipCollapse - 0.12,
  `hip at 0.3 s: snap ${hipSnap.toFixed(3)} m, collapse ${hipCollapse.toFixed(3)} m`);
check('C3 both deaths finish and the body settles', sn.done && co.done, `snap ${sn.t.toFixed(2)} s, collapse ${co.t.toFixed(2)} s`);

console.log(failed ? 'C3 NUMERIC: FAIL' : 'C3 NUMERIC: PASS');
process.exit(failed ? 1 : 0);
