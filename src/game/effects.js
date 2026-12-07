// Visual effects: tracers, bullet-hole / scorch decals, impact dust and sparks, blood, explosions,
// and a small pool of point lights for muzzle flashes and blasts.
import * as THREE from 'three';
import { ParticleSystem } from '../engine/particles.js';
import { skyVisify } from '../engine/skyvis.js';

const MAX_TRACERS = 48;
const SURF = {
  concrete: { dust: [0.62, 0.58, 0.5], sparks: 0.15, chips: [0.55, 0.52, 0.46] },
  sand: { dust: [0.72, 0.62, 0.46], sparks: 0, chips: [0.6, 0.5, 0.36] },
  metal: { dust: [0.5, 0.5, 0.5], sparks: 1, chips: [0.3, 0.3, 0.3] },
  wood: { dust: [0.6, 0.48, 0.32], sparks: 0, chips: [0.55, 0.4, 0.24] },
  fabric: { dust: [0.66, 0.58, 0.44], sparks: 0, chips: [0.6, 0.52, 0.38] },
};

const _v = new THREE.Vector3();
const _n = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _s = new THREE.Vector3();
const Z = new THREE.Vector3(0, 0, 1);

export class Effects {
  constructor(scene, sprites, audio) {
    this.scene = scene;
    this.audio = audio;
    this.glow = new ParticleSystem(scene, sprites.glow, 700, true);
    this.flash = new ParticleSystem(scene, sprites.flash, 40, true);
    this.ring = new ParticleSystem(scene, sprites.ring, 8, true);
    this.smoke = new ParticleSystem(scene, sprites.smoke, 500, false);
    this.chunk = new ParticleSystem(scene, sprites.chunk, 400, false);
    this.systems = [this.glow, this.flash, this.ring, this.smoke, this.chunk];

    // ---- tracers: camera-facing ribbons rebuilt every frame
    const tg = new THREE.BufferGeometry();
    this.tPos = new Float32Array(MAX_TRACERS * 4 * 3);
    this.tUv = new Float32Array(MAX_TRACERS * 4 * 2);
    const idx = [];
    for (let i = 0; i < MAX_TRACERS; i++) {
      const b = i * 4;
      this.tUv.set([0, 0, 1, 0, 1, 1, 0, 1], i * 8);
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    tg.setAttribute('position', new THREE.BufferAttribute(this.tPos, 3).setUsage(THREE.DynamicDrawUsage));
    tg.setAttribute('uv', new THREE.BufferAttribute(this.tUv, 2));
    tg.setIndex(idx);
    tg.setDrawRange(0, 0);
    this.tracerMesh = new THREE.Mesh(
      tg,
      new THREE.ShaderMaterial({
        vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
        fragmentShader:
          'varying vec2 vUv; void main(){ float a = (1.0 - abs(vUv.x - 0.5) * 2.0); a *= smoothstep(0.0, 0.5, vUv.y); gl_FragColor = vec4(vec3(1.0, 0.82, 0.45) * 3.0, a * a); }',
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        fog: false,
      })
    );
    this.tracerMesh.frustumCulled = false;
    this.tracerMesh.renderOrder = 7;
    scene.add(this.tracerMesh);
    this.tracers = [];

    // ---- decals (ring buffers of instanced quads)
    const dm = (map, cap, order) => {
      const mesh = new THREE.InstancedMesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, fog: true }),
        cap
      );
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      _m.makeScale(0, 0, 0);
      for (let i = 0; i < cap; i++) mesh.setMatrixAt(i, _m);
      scene.add(mesh);
      return { mesh, cap, next: 0 };
    };
    this.holes = dm(sprites.hole, 180, 1);
    this.scorch = dm(sprites.scorch, 10, 1);

    // ---- spent casings (tiny pool of meshes with simple ballistic motion)
    this.shells = [];
    const sg = new THREE.CylinderGeometry(0.006, 0.006, 0.03, 6);
    const sm = skyVisify(new THREE.MeshStandardMaterial({ color: 0xb8893a, roughness: 0.35, metalness: 1 }));
    const sg2 = new THREE.CylinderGeometry(0.0105, 0.0105, 0.06, 6);
    const sm2 = skyVisify(new THREE.MeshStandardMaterial({ color: 0x8a1c16, roughness: 0.5, metalness: 0.1 }));
    for (let i = 0; i < 14; i++) {
      const mesh = new THREE.Mesh(sg, sm);
      mesh.visible = false;
      scene.add(mesh);
      this.shells.push({ mesh, sg, sm, sg2, sm2, t: 0, vx: 0, vy: 0, vz: 0, sx: 0, sy: 0, sz: 0, floor: 0, rest: false });
    }
    this.shellNext = 0;

    // ---- lights (always present so the shader light count never changes)
    this.lights = [];
    for (let i = 0; i < 3; i++) {
      const l = new THREE.PointLight(0xffc27a, 0, 12, 1.6);
      l.userData = { t: 0, dur: 1, peak: 0 };
      scene.add(l);
      this.lights.push(l);
    }
  }

  light(x, y, z, color, peak, dist, dur) {
    let best = this.lights[0];
    for (const l of this.lights) if (l.userData.t >= l.userData.dur) best = l;
    best.position.set(x, y, z);
    best.color.setHex(color);
    best.distance = dist;
    best.userData.t = 0;
    best.userData.dur = dur;
    best.userData.peak = peak;
    best.intensity = peak;
  }

  tracer(ax, ay, az, bx, by, bz) {
    if (this.tracers.length >= MAX_TRACERS) this.tracers.shift();
    const len = Math.hypot(bx - ax, by - ay, bz - az);
    if (len < 2) return;
    this.tracers.push({ ax, ay, az, dx: (bx - ax) / len, dy: (by - ay) / len, dz: (bz - az) / len, len, t: 0 });
  }

  _decal(d, x, y, z, nx, ny, nz, size, spin) {
    _n.set(nx, ny, nz);
    _q.setFromUnitVectors(Z, _n);
    _v.set(0, 0, 0);
    _m.compose(_v.set(x + nx * 0.012, y + ny * 0.012, z + nz * 0.012), _q.multiply(new THREE.Quaternion().setFromAxisAngle(Z, spin)), _s.set(size, size, 1));
    d.mesh.setMatrixAt(d.next, _m);
    d.mesh.instanceMatrix.needsUpdate = true;
    d.next = (d.next + 1) % d.cap;
  }

  /** Bullet impact on world geometry. */
  impact(x, y, z, nx, ny, nz, surf) {
    const S = SURF[surf] || SURF.concrete;
    const rnd = Math.random;
    this._decal(this.holes, x, y, z, nx, ny, nz, surf === 'sand' ? 0.1 : 0.13 + rnd() * 0.06, rnd() * 6.28);
    const n = surf === 'sand' ? 4 : 3;
    for (let i = 0; i < n; i++) {
      const sp = 0.6 + rnd() * 1.6;
      this.smoke.emit({
        x: x + nx * 0.05, y: y + ny * 0.05, z: z + nz * 0.05,
        vx: nx * sp + (rnd() - 0.5) * 0.9, vy: ny * sp + rnd() * 0.6, vz: nz * sp + (rnd() - 0.5) * 0.9,
        life: 0.5 + rnd() * 0.7, size: 0.12, size1: 0.6 + rnd() * 0.5, color: S.dust, alpha: 0.5, alpha1: 0, drag: 2.5, rot: rnd() * 6, spin: (rnd() - 0.5) * 2,
      });
    }
    for (let i = 0; i < 4; i++) {
      const sp = 1.5 + rnd() * 3;
      this.chunk.emit({
        x, y, z, vx: nx * sp + (rnd() - 0.5) * 2.5, vy: ny * sp + rnd() * 2, vz: nz * sp + (rnd() - 0.5) * 2.5,
        life: 0.5 + rnd() * 0.5, size: 0.025 + rnd() * 0.035, color: S.chips, alpha: 1, alpha1: 0.8, grav: 9.8, drag: 0.4, rot: rnd() * 6, spin: (rnd() - 0.5) * 20, bounce: true,
      });
    }
    const ns = Math.round(S.sparks * 5);
    for (let i = 0; i < ns; i++) {
      const sp = 3 + rnd() * 6;
      this.glow.emit({
        x, y, z, vx: nx * sp + (rnd() - 0.5) * 6, vy: ny * sp + (rnd() - 0.5) * 6, vz: nz * sp + (rnd() - 0.5) * 6,
        life: 0.12 + rnd() * 0.25, size: 0.05, size1: 0.015, color: [3, 2, 0.8], color1: [2, 0.6, 0.1], alpha: 1, alpha1: 0, grav: 9.8, drag: 1,
      });
    }
    if (S.sparks > 0.5) this.glow.emit({ x: x + nx * 0.03, y: y + ny * 0.03, z: z + nz * 0.03, life: 0.06, size: 0.3, size1: 0.1, color: [3, 2.2, 1.2], alpha: 1, alpha1: 0 });
  }

  blood(x, y, z, dx, dy, dz) {
    const rnd = Math.random;
    for (let i = 0; i < 3; i++) {
      this.smoke.emit({
        x, y, z, vx: dx * (0.5 + rnd()) + (rnd() - 0.5), vy: dy * 0.5 + rnd() * 0.5, vz: dz * (0.5 + rnd()) + (rnd() - 0.5),
        life: 0.35 + rnd() * 0.3, size: 0.08, size1: 0.4, color: [0.32, 0.02, 0.02], alpha: 0.7, alpha1: 0, drag: 3, rot: rnd() * 6,
      });
    }
    for (let i = 0; i < 4; i++) {
      this.chunk.emit({
        x, y, z, vx: dx * 2 + (rnd() - 0.5) * 2.5, vy: rnd() * 2, vz: dz * 2 + (rnd() - 0.5) * 2.5,
        life: 0.4 + rnd() * 0.3, size: 0.03, color: [0.35, 0.01, 0.01], alpha: 1, alpha1: 0.6, grav: 9.8, bounce: true,
      });
    }
  }

  /** World-space muzzle flash (used for bots; the player's own flash lives in the viewmodel). */
  muzzle(x, y, z, dx, dy, dz, scale = 1) {
    this.flash.emit({ x: x + dx * 0.12, y: y + dy * 0.12, z: z + dz * 0.12, life: 0.05, size: 0.55 * scale, size1: 0.7 * scale, color: [2.2, 1.8, 1.2], alpha: 1, alpha1: 0, rot: Math.random() * 6 });
    this.glow.emit({ x: x + dx * 0.2, y: y + dy * 0.2, z: z + dz * 0.2, life: 0.05, size: 0.9 * scale, size1: 0.5, color: [1.2, 0.8, 0.4], alpha: 0.7, alpha1: 0 });
    this.smoke.emit({ x: x + dx * 0.25, y: y + dy * 0.25, z: z + dz * 0.25, vx: dx * 1.5, vy: 0.4, vz: dz * 1.5, life: 0.5, size: 0.1, size1: 0.5, color: [0.7, 0.7, 0.7], alpha: 0.22, alpha1: 0, drag: 3 });
    this.light(x + dx * 0.3, y + dy * 0.3, z + dz * 0.3, 0xffb866, 26 * scale, 9, 0.06);
  }

  explosion(x, y, z) {
    const rnd = Math.random;
    this.light(x, y + 0.6, z, 0xffa040, 420, 26, 0.35);
    this.glow.emit({ x, y: y + 0.5, z, life: 0.16, size: 3, size1: 9, color: [6, 4.5, 2.5], alpha: 1, alpha1: 0 });
    this.ring.emit({ x, y: y + 0.25, z, life: 0.4, size: 1, size1: 16, color: [1.2, 1.1, 1], alpha: 0.7, alpha1: 0 });
    for (let i = 0; i < 26; i++) {
      const a = rnd() * 6.28;
      const e = rnd() * 1.2;
      const sp = 2 + rnd() * 7;
      this.glow.emit({
        x, y: y + 0.3, z, vx: Math.cos(a) * Math.cos(e) * sp, vy: Math.sin(e) * sp + 1, vz: Math.sin(a) * Math.cos(e) * sp,
        life: 0.3 + rnd() * 0.45, size: 0.9 + rnd() * 0.9, size1: 2.2, color: [4, 2.4, 0.9], color1: [1.2, 0.25, 0.05], alpha: 0.9, alpha1: 0, drag: 3.2, rot: rnd() * 6, spin: (rnd() - 0.5) * 3,
      });
    }
    for (let i = 0; i < 30; i++) {
      const a = rnd() * 6.28;
      const sp = 1 + rnd() * 5;
      const g = 0.16 + rnd() * 0.2;
      this.smoke.emit({
        x: x + Math.cos(a) * 0.5, y: y + 0.3 + rnd(), z: z + Math.sin(a) * 0.5, vx: Math.cos(a) * sp, vy: 1 + rnd() * 3.5, vz: Math.sin(a) * sp,
        life: 1.6 + rnd() * 2.2, size: 1.2, size1: 4.5 + rnd() * 2.5, color: [g, g, g], color1: [g * 1.6, g * 1.6, g * 1.6], alpha: 0.75, alpha1: 0, drag: 1.6, grav: -0.5, rot: rnd() * 6, spin: (rnd() - 0.5) * 0.8,
      });
    }
    for (let i = 0; i < 46; i++) {
      const a = rnd() * 6.28;
      const sp = 4 + rnd() * 12;
      this.glow.emit({
        x, y: y + 0.3, z, vx: Math.cos(a) * sp, vy: 2 + rnd() * 9, vz: Math.sin(a) * sp,
        life: 0.5 + rnd() * 0.9, size: 0.09, size1: 0.02, color: [4, 2.4, 0.8], color1: [2, 0.5, 0.1], alpha: 1, alpha1: 0, grav: 12, drag: 0.6, bounce: true,
      });
    }
    for (let i = 0; i < 30; i++) {
      const a = rnd() * 6.28;
      const sp = 3 + rnd() * 9;
      const g = 0.25 + rnd() * 0.25;
      this.chunk.emit({
        x, y: y + 0.2, z, vx: Math.cos(a) * sp, vy: 3 + rnd() * 8, vz: Math.sin(a) * sp,
        life: 1 + rnd() * 1.2, size: 0.06 + rnd() * 0.12, color: [g, g * 0.9, g * 0.75], alpha: 1, alpha1: 0.9, grav: 14, drag: 0.3, rot: rnd() * 6, spin: (rnd() - 0.5) * 20, bounce: true,
      });
    }
    this._decal(this.scorch, x, 0.02, z, 0, 1, 0, 5.5, rnd() * 6);
  }

  /** Eject a spent casing (scale 1 = rifle brass, 1.8 = shotgun hull). */
  shell(x, y, z, vx, vy, vz, scale = 1) {
    const s = this.shells[this.shellNext];
    this.shellNext = (this.shellNext + 1) % this.shells.length;
    const big = scale > 1.5;
    s.mesh.geometry = big ? s.sg2 : s.sg;
    s.mesh.material = big ? s.sm2 : s.sm;
    s.mesh.scale.setScalar(big ? 1 : scale);
    s.mesh.position.set(x, y, z);
    s.mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    s.mesh.visible = true;
    s.t = 0;
    s.rest = false;
    s.vx = vx;
    s.vy = vy;
    s.vz = vz;
    s.sx = (Math.random() - 0.5) * 30;
    s.sy = (Math.random() - 0.5) * 30;
    s.sz = (Math.random() - 0.5) * 30;
    s.floor = this.floorY ? this.floorY(x, z) : 0;
  }

  update(dt, camera) {
    for (const s of this.systems) s.update(dt);
    for (const s of this.shells) {
      if (!s.mesh.visible) continue;
      s.t += dt;
      if (s.t > 2.2) {
        s.mesh.visible = false;
        continue;
      }
      if (s.rest) continue;
      s.vy -= 9.8 * dt;
      const p = s.mesh.position;
      p.x += s.vx * dt;
      p.y += s.vy * dt;
      p.z += s.vz * dt;
      s.mesh.rotation.x += s.sx * dt;
      s.mesh.rotation.y += s.sy * dt;
      s.mesh.rotation.z += s.sz * dt;
      if (p.y < s.floor + 0.008 && s.vy < 0) {
        p.y = s.floor + 0.008;
        if (s.vy > -1.2) {
          s.rest = true;
          s.mesh.rotation.x = Math.PI / 2;
        } else {
          s.vy *= -0.35;
          s.vx *= 0.5;
          s.vz *= 0.5;
          s.sx *= 0.5;
          s.sy *= 0.5;
          s.sz *= 0.5;
          if (s.t > 0.1) this.audio.play('nade_bounce', { pos: [p.x, p.y, p.z], volume: 0.12, ref: 2 });
        }
      }
    }
    for (const l of this.lights) {
      const u = l.userData;
      if (u.t < u.dur) {
        u.t += dt;
        const k = Math.max(0, 1 - u.t / u.dur);
        l.intensity = u.peak * k * k;
      } else l.intensity = 0;
    }
    // tracers
    const T = this.tracers;
    const P = this.tPos;
    const cx = camera.position.x;
    const cy = camera.position.y;
    const cz = camera.position.z;
    let n = 0;
    for (let i = 0; i < T.length; i++) {
      const t = T[i];
      t.t += dt * 260;
      const head = Math.min(t.len, t.t);
      const tail = Math.max(0, t.t - 9);
      if (tail >= t.len) {
        T.splice(i--, 1);
        continue;
      }
      const hx = t.ax + t.dx * head;
      const hy = t.ay + t.dy * head;
      const hz = t.az + t.dz * head;
      const tx = t.ax + t.dx * tail;
      const ty = t.ay + t.dy * tail;
      const tz = t.az + t.dz * tail;
      // side = dir x toCamera
      const vx = cx - hx;
      const vy = cy - hy;
      const vz = cz - hz;
      let sx = t.dy * vz - t.dz * vy;
      let sy = t.dz * vx - t.dx * vz;
      let sz = t.dx * vy - t.dy * vx;
      const sl = Math.hypot(sx, sy, sz) || 1;
      const w = (0.012 + Math.hypot(vx, vy, vz) * 0.0011) / sl;
      sx *= w;
      sy *= w;
      sz *= w;
      const b = n * 12;
      P[b] = tx - sx;
      P[b + 1] = ty - sy;
      P[b + 2] = tz - sz;
      P[b + 3] = tx + sx;
      P[b + 4] = ty + sy;
      P[b + 5] = tz + sz;
      P[b + 6] = hx + sx;
      P[b + 7] = hy + sy;
      P[b + 8] = hz + sz;
      P[b + 9] = hx - sx;
      P[b + 10] = hy - sy;
      P[b + 11] = hz - sz;
      n++;
    }
    this.tracerMesh.geometry.setDrawRange(0, n * 6);
    this.tracerMesh.geometry.attributes.position.needsUpdate = true;
  }

  clear() {
    for (const s of this.systems) s.clear();
    this.tracers.length = 0;
  }
}
