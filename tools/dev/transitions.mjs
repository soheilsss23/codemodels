// Headless numeric check of the planted-foot system while the soldier starts, stops, turns and aims.
//   node tools/dev/transitions.mjs
// Fails (exit 1) on a non-finite pose, a foot that teleports, a leg stretched past its length, or feet
// that are not back at rest after settling.
import * as THREE from 'three';
import { SoldierModel } from '../../src/game/soldier.js';
const std = () => new THREE.MeshStandardMaterial();
const lam = () => new THREE.MeshLambertMaterial();
const game = { tex: { surfaces: { camo: { map: null } } }, matsFull: { cloth: std(), gear: std(), gunPoly: std() }, matsLite: { cloth: lam(), gear: lam(), gunPoly: lam() }, lite: false };
const LEG_MAX = 0.435 * 2 * 0.992;
let bad = 0;

// each scenario drives the model for a list of segments: [seconds, { speed, vx, vz, yawRate, aim }]
const scenarios = {
  'stand -> run': [[0.6, { speed: 0 }], [1.6, { speed: 4.4, vz: -4.4 }]],
  'run -> stand': [[1.6, { speed: 4.4, vz: -4.4 }], [1.6, { speed: 0 }]],
  'walk -> stand': [[1.6, { speed: 1.7, vz: -1.7 }], [1.6, { speed: 0 }]],
  'stand -> strafe -> stand': [[0.5, { speed: 0 }], [1.2, { speed: 2.3, vx: 2.3, aim: 1 }], [1.6, { speed: 0, aim: 1 }]],
  'run -> back-pedal': [[1.2, { speed: 4.4, vz: -4.4 }], [1.2, { speed: 2.3, vz: 2.3, aim: 1 }], [1.4, { speed: 0, aim: 1 }]],
  'turn on the spot': [[0.5, { speed: 0 }], [0.5, { speed: 0, yawRate: (Math.PI / 2) / 0.5 }], [1.8, { speed: 0 }]],
  'turn while running': [[1.0, { speed: 4.4, vz: -4.4 }], [0.6, { speed: 4.4, vz: -4.4, yawRate: 3 }], [1.2, { speed: 0 }]],
  'raise the rifle': [[0.8, { speed: 0 }], [1.4, { speed: 0, aim: 1 }]],
};

for (const [name, segs] of Object.entries(scenarios)) {
  const m = new SoldierModel(game, 'blue');
  m.setWeapon('ar');
  const st = { x: 0, y: 0, z: 0, speed: 0, vx: 0, vz: 0, aim: 0, pitch: 0, yaw: 0 };
  const prev = [new THREE.Vector3(), new THREE.Vector3()];
  const hip = new THREE.Vector3(), tmp = new THREE.Vector3(), off = new THREE.Vector3(), q = new THREE.Quaternion();
  let first = true;
  let maxJump = 0, maxLeg = 0, finite = true, maxYaw = 0;
  for (const [secs, seg] of segs) {
    const n = Math.round(secs * 60);
    for (let i = 0; i < n; i++) {
      Object.assign(st, { speed: seg.speed || 0, vx: seg.vx || 0, vz: seg.vz || 0, aim: seg.aim || 0 }, {});
      st.yaw += (seg.yawRate || 0) / 60;
      // the travel direction is given in the body frame, so rotate it into the world
      const c = Math.cos(st.yaw), s = Math.sin(st.yaw);
      st.x += (st.vx * c + st.vz * s) / 60;
      st.z += (-st.vx * s + st.vz * c) / 60;
      m.animate(1 / 60, st);
      m.root.updateMatrixWorld(true);
      for (let k = 0; k < 2; k++) {
        const f = k ? m.footR : m.footL;
        f.getWorldPosition(tmp);
        if (![tmp.x, tmp.y, tmp.z].every(Number.isFinite)) finite = false;
        if (!first) maxJump = Math.max(maxJump, tmp.distanceTo(prev[k]));
        prev[k].copy(tmp);
        // hip joint -> ankle, in the hips' own frame
        m.hips.getWorldPosition(hip);
        hip.add(off.set((k ? 1 : -1) * 0.092, -0.02, 0).applyQuaternion(m.hips.getWorldQuaternion(q)));
        maxLeg = Math.max(maxLeg, hip.distanceTo(tmp));
        maxYaw = Math.max(maxYaw, Math.abs(m.feet[k].yaw));
      }
      first = false;
    }
  }
  // when the last segment is standing still the soldier must end at rest, feet in the neutral stance
  // (the firing stance puts the left foot 10 cm forward)
  const L = m.feet[0], R = m.feet[1];
  const last = segs[segs.length - 1][1];
  const still = !last.speed;
  const stag = last.aim ? 0.1 : 0;
  const rest = Math.max(Math.hypot(L.x + 0.092, L.z - 0.01 + stag), Math.hypot(R.x - 0.092, R.z - 0.01 - stag));
  const ok = finite && maxJump < 0.2 && maxLeg <= LEG_MAX + 0.002 && (!still || (rest < 0.09 && !L.swing && !R.swing)); // 9 cm is the distance that triggers a corrective step
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(28)} steps ${String(m.steps).padStart(3)} · fastest foot ${maxJump.toFixed(3)} m/frame · longest leg ${maxLeg.toFixed(3)} m (max ${LEG_MAX.toFixed(3)}) · toe twist ${maxYaw.toFixed(2)} rad · ${still ? `rest error ${(rest * 100).toFixed(1)} cm` : 'ends moving'}`);
}
console.log(bad ? `${bad} FAILED` : 'ALL OK');
process.exit(bad ? 1 : 0);
