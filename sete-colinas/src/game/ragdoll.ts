// A real ragdoll for people who get hit: 15 point masses at the joints (Verlet), held together only by
// bone lengths, with no muscles or stiffness, so a body folds, tumbles, slides and goes limp the way a real
// one does. The rig's bones are then aimed along the simulated limbs every frame.
import * as THREE from "three";
import { groundAt as heightAt } from "../world/passeio";
import type { Person } from "./folk";
import { G_DEBRIS, G_STATIC, groups, R, world } from "../core/physics";

/** something hard and moving that bodies hit: a car, with a low bonnet and a cabin. Filled in every frame by the game */
export interface Solid { x: number; y: number; z: number; yaw: number; hw: number; hl: number; hood: number; roof: number; vx: number; vy: number; vz: number; hitBy?: (nx: number, nz: number, dv: number) => void }
export const solids: Solid[] = [];
/** how high a car is `f` of the way from its tail (−1) to its nose (1): boot, back window, roof, windscreen, bonnet */
const profile = (s: Solid, f: number) => { const w = f > 0.5 ? 0 : f > 0.12 ? (0.5 - f) / 0.38 : f > -0.55 ? 1 : f > -0.8 ? (f + 0.8) / 0.25 : 0; return s.hood + (s.roof - s.hood) * (s.roof - s.hood < 0.25 ? 1 : w); };

export const RAG_BONES = ["Hips", "Spine2", "Head", "LeftArm", "LeftForeArm", "LeftHand", "RightArm", "RightForeArm", "RightHand",
  "LeftUpLeg", "LeftLeg", "LeftFoot", "RightUpLeg", "RightLeg", "RightFoot"] as const;
const N = RAG_BONES.length;
const RAD = [0.12, 0.13, 0.11, 0.07, 0.05, 0.05, 0.07, 0.05, 0.05, 0.08, 0.06, 0.06, 0.08, 0.06, 0.06];
const TORSO = [0, 1, 3, 6, 9, 12];
// [a, b, kind]: 0 exact length, 1 never shorter than (factor × length), 2 never longer
const LIMBS: [number, number][] = [[1, 2], [3, 4], [4, 5], [6, 7], [7, 8], [9, 10], [10, 11], [12, 13], [13, 14]];
const MINS: [number, number, number][] = [
  [2, 3, 0.88], [2, 6, 0.88], [2, 0, 0.93], // the neck flops but the head can't fold into the chest
  [3, 5, 0.3], [6, 8, 0.3], // elbows fold, not through themselves
  [9, 11, 0.55], [12, 14, 0.55], // knees bend, legs don't fold flat
  [1, 10, 0.75], [1, 13, 0.75], [1, 11, 0.6], [1, 14, 0.6], // thighs don't swing up through the chest
  [5, 8, 0.0], [10, 13, 0.0], [11, 14, 0.0],
];
const G = -9.8, SUB = 2, ITER = 6;
const _v = new THREE.Vector3(), _u = new THREE.Vector3();
/** [upper, middle, end, left side, right side, which way the middle joint points (+ forward)] */
const HINGES = ([[9, 10, 11, 9, 12, 1], [12, 13, 14, 9, 12, 1], [3, 4, 5, 3, 6, -1], [6, 7, 8, 3, 6, -1]] as const).map(([a, b, e, l, r, s]) => [a * 3, b * 3, e * 3, l * 3, r * 3, s]);

export class Ragdoll {
  /** joint positions (world) and their previous positions */
  p = new Float32Array(N * 3);
  o = new Float32Array(N * 3);
  pts: THREE.Vector3[] = Array.from({ length: N }, () => new THREE.Vector3());
  private cons: { a: number; b: number; d: number; k: number }[] = [];
  /** standing pose (character space, feet at 0) for getting back up */
  private stand = new Float32Array(N * 3);
  private from = new Float32Array(N * 3);
  /** seconds lying still; < 0 while still moving */
  still = 0;
  sleeping = false;
  /** getting up: 0..1, or -1 */
  up = -1;
  yaw = 0;
  /** hardest knock since it was last read: metres a second lost at once by the head or the trunk */
  impact = 0;
  /** what they stand on: the ground, unless they're somewhere below or above it */
  floor: (x: number, z: number) => number = heightAt;
  /** how much they brace: a living body holds itself together a little, a dead one doesn't */
  tone = 1;

  constructor(person: Person, x: number, y: number, z: number, yaw: number) {
    const rig = person.rig!;
    person.root.updateMatrixWorld(true);
    const c = Math.cos(-yaw), s = Math.sin(-yaw);
    for (let i = 0; i < N; i++) {
      rig.b[RAG_BONES[i]].getWorldPosition(_v);
      // tiny jitter so a perfectly symmetric body still picks a way to fall
      this.p[i * 3] = this.o[i * 3] = _v.x + (Math.random() - 0.5) * 0.01;
      this.p[i * 3 + 1] = this.o[i * 3 + 1] = _v.y;
      this.p[i * 3 + 2] = this.o[i * 3 + 2] = _v.z + (Math.random() - 0.5) * 0.01;
      const lx = _v.x - x, lz = _v.z - z;
      this.stand[i * 3] = lx * c + lz * s; this.stand[i * 3 + 1] = _v.y - y; this.stand[i * 3 + 2] = -lx * s + lz * c;
    }
    const d = (a: number, b: number) => Math.hypot(this.p[a * 3] - this.p[b * 3], this.p[a * 3 + 1] - this.p[b * 3 + 1], this.p[a * 3 + 2] - this.p[b * 3 + 2]);
    // the torso is one rigid box; limbs hang off it by fixed-length bones
    for (let i = 0; i < TORSO.length; i++) for (let j = i + 1; j < TORSO.length; j++) this.cons.push({ a: TORSO[i], b: TORSO[j], d: d(TORSO[i], TORSO[j]), k: 0 });
    for (const [a, b] of LIMBS) this.cons.push({ a, b, d: d(a, b), k: 0 });
    for (const [a, b, f] of MINS) this.cons.push({ a, b, d: f > 0 ? d(a, b) * f : 0.16, k: 1 });
    this.yaw = yaw;
  }

  /** height of joint i above the feet, 0..1 */
  private h(i: number) { return Math.max(0, Math.min(1, this.stand[i * 3 + 1] / 1.7)); }

  /** add velocity to every joint: `vel` at the feet blending to `velTop` at the head (m/s) */
  push(vx: number, vy: number, vz: number, topX: number, topY: number, topZ: number, dt = 1 / 60) {
    for (let i = 0; i < N; i++) {
      const t = this.h(i), r = 0.9 + Math.random() * 0.2;
      this.o[i * 3] -= (vx + (topX - vx) * t) * r * dt / SUB;
      this.o[i * 3 + 1] -= (vy + (topY - vy) * t) * dt / SUB;
      this.o[i * 3 + 2] -= (vz + (topZ - vz) * t) * r * dt / SUB;
    }
    this.sleeping = false; this.still = 0; this.up = -1;
  }
  /** afloat: water at height `y` holds the body up and carries it along */
  float(y: number, fx: number, fz: number, dt: number) {
    const P = this.p, O = this.o, h = this.lastH; this.sleeping = false; this.still = 0; if (this.up >= 0) this.up = -1;
    for (let j = 0; j < N * 3; j += 3) { const sub = Math.min(1, Math.max(0, (y - P[j + 1] + 0.05) / 0.3)); if (!sub) continue; const k = Math.min(1, dt * 3 * sub); O[j] += (P[j] - O[j] - fx * h) * k; O[j + 2] += (P[j + 2] - O[j + 2] - fz * h) * k; O[j + 1] += (P[j + 1] - O[j + 1]) * k - 10.6 * sub * dt * h; }
  }
  private lastH = 1 / 120;

  step(dt: number) {
    if (this.up >= 0) return this.rise(dt);
    if (this.sleeping) { this.still += dt; return; }
    const h = Math.min(dt, 1 / 30) / SUB, P = this.p, O = this.o;
    // keep velocities right when the step size changes
    let ratio = h / this.lastH; this.lastH = h;
    let vmax = 0;
    for (let s = 0; s < SUB; s++) {
      for (let i = 0; i < N * 3; i += 3) {
        const vx = (P[i] - O[i]) * ratio * 0.999, vy = (P[i + 1] - O[i + 1]) * ratio * 0.999, vz = (P[i + 2] - O[i + 2]) * ratio * 0.999;
        O[i] = P[i]; O[i + 1] = P[i + 1]; O[i + 2] = P[i + 2];
        P[i] += vx; P[i + 1] += vy + G * h * h; P[i + 2] += vz;
      }
      ratio = 1;
      // joints are not oiled hinges: neighbours drag each other along, so limbs swing heavily instead of flapping
      const drag = 0.035 + 0.05 * this.tone;
      for (const [a, b] of LIMBS) { const i = a * 3, j = b * 3; for (let k = 0; k < 3; k++) { const va = P[i + k] - O[i + k], vb = P[j + k] - O[j + k], d = (vb - va) * drag; O[i + k] -= d * 0.5; O[j + k] += d; } }
      for (let it = 0; it < ITER; it++) {
        for (const c of this.cons) {
          const a = c.a * 3, b = c.b * 3;
          const dx = P[b] - P[a], dy = P[b + 1] - P[a + 1], dz = P[b + 2] - P[a + 2];
          const l = Math.hypot(dx, dy, dz) || 1e-6;
          if (c.k === 1 && l >= c.d) continue;
          const f = (l - c.d) / l * 0.5;
          P[a] += dx * f; P[a + 1] += dy * f; P[a + 2] += dz * f;
          P[b] -= dx * f; P[b + 1] -= dy * f; P[b + 2] -= dz * f;
        }
        this.hinges();
        if (it === 2 || it === ITER - 1) { this.ground(h, it === ITER - 1); if (solids.length) this.cars(h); }
      }
      for (let i = 0; i < N * 3; i += 3) vmax = Math.max(vmax, Math.hypot(P[i] - O[i], P[i + 1] - O[i + 1], P[i + 2] - O[i + 2]) / h);
    }
    this.walls(h);
    if (vmax < 0.35) { this.still += dt; if (this.still > 1.2) this.sleeping = true; } else this.still = 0;
  }

  /** cars: the bumper takes the legs, the body folds onto the bonnet, slides up the windscreen or is thrown off the side */
  private cars(h: number) {
    const P = this.p, O = this.o;
    for (const s of solids) {
      if (Math.abs(P[0] - s.x) > s.hl + 2.2 || Math.abs(P[2] - s.z) > s.hl + 2.2 || P[1] > s.y + s.roof + 2) continue;
      const sn = Math.sin(s.yaw), cs = Math.cos(s.yaw); let worst = 0, wx = 0, wz = 0;
      for (let i = 0; i < N; i++) {
        const j = i * 3, r = RAD[i], dx = P[j] - s.x, dz = P[j + 2] - s.z, u = dx * cs - dz * sn, f = dx * sn + dz * cs, y = P[j + 1] - s.y;
        const pu = s.hw + r - Math.abs(u), pf = s.hl + r - Math.abs(f); if (pu <= 0 || pf <= 0 || y < 0.2) continue; // (flat on the road, it goes over them)
        const top = profile(s, f / s.hl) + r, pt = top - y; if (pt <= 0) continue;
        let nx = 0, ny = 0, nz = 0, d = 0;
        if (pt < pu && pt < pf * 1.6) { // on top: the windscreen leans, so it pushes back as well as up
          const g = (profile(s, f / s.hl + 0.06) - profile(s, f / s.hl - 0.06)) / (0.12 * s.hl), l = Math.hypot(g, 1); ny = 1 / l; nx = -g / l * sn; nz = -g / l * cs; d = pt * ny;
        } else if (pu < pf) { const k = Math.sign(u) || 1; nx = cs * k; nz = -sn * k; d = pu; } else { const k = Math.sign(f) || 1; nx = sn * k; nz = cs * k; d = pf; }
        const vx = (P[j] - O[j]) / h - s.vx, vy = (P[j + 1] - O[j + 1]) / h - s.vy, vz = (P[j + 2] - O[j + 2]) / h - s.vz, vn = vx * nx + vy * ny + vz * nz;
        d = Math.min(d, 0.12); P[j] += nx * d; P[j + 1] += ny * d; P[j + 2] += nz * d;
        // the part of the speed that goes into the metal is gone (it dents); along it the body slides
        const slip = vn < 0 ? 0.88 : 0.97, out = vn < 0 ? -vn * 0.12 : vn, tx = (vx - vn * nx) * slip, ty = (vy - vn * ny) * slip, tz = (vz - vn * nz) * slip;
        O[j] = P[j] - (s.vx + tx + nx * out) * h; O[j + 1] = P[j + 1] - (s.vy + ty + ny * out) * h; O[j + 2] = P[j + 2] - (s.vz + tz + nz * out) * h;
        if (-vn > worst) { worst = -vn; wx = nx; wz = nz; } if (i < 3 && -vn > this.impact) this.impact = -vn;
      }
      if (worst > 2) s.hitBy?.(wx, wz, worst);
      if (worst > 0) { this.sleeping = false; }
    }
  }
  private last = new Float32Array(N * 3); private seen = false;
  /** walls, steps, decks and floors: no joint may pass through the city between one frame and the next */
  private walls(h: number) {
    const P = this.p, O = this.o, A = this.last; if (!this.seen) { this.seen = true; A.set(P); return; }
    for (let i = 0; i < N; i++) {
      const j = i * 3; let dx = P[j] - A[j], dy = P[j + 1] - A[j + 1], dz = P[j + 2] - A[j + 2]; const l = Math.hypot(dx, dy, dz);
      if (l > 0.002 && l < 6) {
        dx /= l; dy /= l; dz /= l; const r = RAD[i], hit = world.castRayAndGetNormal(new R.Ray({ x: A[j], y: A[j + 1], z: A[j + 2] }, { x: dx, y: dy, z: dz }), l + r, false, undefined, groups(G_DEBRIS, G_STATIC));
        if (hit) {
          const n = hit.normal, t = Math.max(0, hit.timeOfImpact), vx = (P[j] - O[j]) / h, vy = (P[j + 1] - O[j + 1]) / h, vz = (P[j + 2] - O[j + 2]) / h, vn = vx * n.x + vy * n.y + vz * n.z;
          const over = r - ((P[j] - A[j] - dx * t) * n.x + (P[j + 1] - A[j + 1] - dy * t) * n.y + (P[j + 2] - A[j + 2] - dz * t) * n.z);
          if (over > 0 && vn < 0.5) { P[j] += n.x * over; P[j + 1] += n.y * over; P[j + 2] += n.z * over; const k = n.y > 0.5 ? 0.8 : 0.93, o = vn < 0 ? -vn * 0.15 : vn; O[j] = P[j] - ((vx - vn * n.x) * k + n.x * o) * h; O[j + 1] = P[j + 1] - ((vy - vn * n.y) * k + n.y * o) * h; O[j + 2] = P[j + 2] - ((vz - vn * n.z) * k + n.z * o) * h; if (i < 3 && -vn > this.impact) this.impact = -vn; }
        }
      }
      A[j] = P[j]; A[j + 1] = P[j + 1]; A[j + 2] = P[j + 2];
    }
  }

  /** knees only fold back and elbows only fold forward: a joint on the wrong side of its limb is put right */
  private hinges() {
    const P = this.p, u = _u.set(P[3] - P[0], P[4] - P[1], P[5] - P[2]).normalize();
    for (const [a, b, e, l, r, sg] of HINGES) {
      const f = _v.set(P[l] - P[r], P[l + 1] - P[r + 1], P[l + 2] - P[r + 2]).cross(u).normalize(); // the way the body faces
      const dx = P[e] - P[a], dy = P[e + 1] - P[a + 1], dz = P[e + 2] - P[a + 2], L = dx * dx + dy * dy + dz * dz || 1;
      const t = ((P[b] - P[a]) * dx + (P[b + 1] - P[a + 1]) * dy + (P[b + 2] - P[a + 2]) * dz) / L;
      const o = ((P[b] - P[a] - dx * t) * f.x + (P[b + 1] - P[a + 1] - dy * t) * f.y + (P[b + 2] - P[a + 2] - dz * t) * f.z) * sg;
      if (o >= 0.012) continue;
      const k = (0.012 - o) * sg; // moves the joint one way and its ends the other, so it adds no push
      P[b] += f.x * k * 0.5; P[b + 1] += f.y * k * 0.5; P[b + 2] += f.z * k * 0.5;
      for (const i of [a, e]) { P[i] -= f.x * k * 0.25; P[i + 1] -= f.y * k * 0.25; P[i + 2] -= f.z * k * 0.25; }
    }
  }

  /** joints can't go under the ground; touching it, they slide to a stop (Coulomb friction) and barely bounce */
  private ground(h: number, friction: boolean) {
    const P = this.p, O = this.o;
    for (let i = 0; i < N; i++) {
      const j = i * 3, g = this.floor(P[j], P[j + 2]) + RAD[i];
      if (P[j + 1] >= g + (friction ? 0.02 : 0)) continue;
      P[j + 1] = Math.max(P[j + 1], g);
      if (!friction) continue;
      const vy = P[j + 1] - O[j + 1];
      if (vy < 0) { O[j + 1] = P[j + 1] + vy * 0.15; if (i < 3 && -vy / h > this.impact) this.impact = -vy / h; }
      const dx = P[j] - O[j], dz = P[j + 2] - O[j + 2], sp = Math.hypot(dx, dz);
      const k = sp > 0 ? Math.max(0, sp - 8.5 * h * h) / sp : 0;
      O[j] = P[j] - dx * k; O[j + 2] = P[j + 2] - dz * k;
    }
  }

  /** start getting up: the body turns to face the way it lies and rises, feet first */
  getUp() {
    const P = this.p;
    // facing from the hips: character left is +x
    const lx = P[27] - P[36], lz = P[29] - P[38];
    this.yaw = Math.atan2(-lz, lx);
    this.from.set(P); this.seen = false;
    { const y = Math.min(P[1], P[34], P[43]) + 0.3, hit = world.castRay(new R.Ray({ x: P[0], y: Math.max(P[1], y) + 0.2, z: P[2] }, { x: 0, y: -1, z: 0 }), 1.6, false, undefined, groups(G_DEBRIS, G_STATIC)); this.base = hit ? Math.max(P[1], y) + 0.2 - hit.timeOfImpact : -1e9; }
    this.up = 0;
  }
  private base = -1e9;
  private rise(dt: number) {
    this.up = Math.min(1, this.up + dt / 1.5);
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw), P = this.p;
    const px = this.from[0], pz = this.from[2], gy = Math.max(this.floor(px, pz), this.base);
    const sx = this.stand[0], sz = this.stand[2];
    for (let i = 0; i < N; i++) {
      const j = i * 3, t = this.h(i);
      // legs gather first, then the torso pushes up, the head comes last
      let e = Math.max(0, Math.min(1, (this.up - t * 0.35) / 0.65));
      e = e * e * (3 - 2 * e);
      const lx = this.stand[j] - sx, lz = this.stand[j + 2] - sz;
      const tx = px + lx * c + lz * s, tz = pz - lx * s + lz * c, ty = gy + this.stand[j + 1];
      P[j] = this.from[j] + (tx - this.from[j]) * e;
      P[j + 1] = this.from[j + 1] + (ty - this.from[j + 1]) * e;
      P[j + 2] = this.from[j + 2] + (tz - this.from[j + 2]) * e;
    }
    this.o.set(P);
  }

  /** the joints as vectors (for the rig) */
  points() {
    for (let i = 0; i < N; i++) this.pts[i].set(this.p[i * 3], this.p[i * 3 + 1], this.p[i * 3 + 2]);
    return this.pts;
  }
}
