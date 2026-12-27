import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';

/** what a room's light is worked out from; plain arrays, so a worker can do it. Game units. */
export interface LightJob {
  /** loose triangles (9 numbers each), and what each one is: a KIND, or SKY for a window */
  tris: Float32Array; kind: Uint8Array;
  /** flat pieces of the room's shell: a corner, two directions, texels across and up, where they go in the picture, and the way they face */
  charts: Chart[]; size: number; texel: number;
  /** points on the furniture, with the way they face */
  pts: Float32Array; nrm: Float32Array;
  /** lamps standing in the room, three numbers each */
  bulbs: number[];
}
export interface Chart { o: number[]; u: number[]; v: number[]; n: number[]; w: number; h: number; x: number; y: number }
export const SKY = 255;
/** how much of the light each kind of surface sends back: other, floor, wall, ceiling, soft, wood, glass, trim */
const BACK = [[0.4, 0.38, 0.35], [0.42, 0.3, 0.2], [0.74, 0.72, 0.68], [0.8, 0.79, 0.77], [0.45, 0.42, 0.37], [0.42, 0.32, 0.22], [0.1, 0.1, 0.12], [0.8, 0.8, 0.78]];
const DAY = [1, 1.06, 1.16], LAMP = [1.1, 0.98, 0.8], SUN = [1.3, 1.12, 0.86];

const hash = (i: number) => { let x = Math.imul(i ^ (i >>> 15), 0x2c1b3c6d); x = Math.imul(x ^ (x >>> 12), 0x297a2d39); return ((x ^ (x >>> 15)) >>> 0) / 4294967296; };

export class Lighter {
  private bvh: MeshBVH; private idx: ArrayLike<number>; private ray = new THREE.Ray(); private skies: { a: THREE.Vector3; b: THREE.Vector3; c: THREE.Vector3; n: THREE.Vector3; to: number }[] = []; private area = 0;
  private lamp = new THREE.Vector3(); private sun: THREE.Vector3 | null = null; private reach: number;
  private o = new THREE.Vector3(); private d = new THREE.Vector3(); private s = new THREE.Vector3(); private t1 = new THREE.Vector3(); private t2 = new THREE.Vector3(); private hitN = new THREE.Vector3(); private hitP = new THREE.Vector3();
  private seed = 1;
  constructor(private job: LightJob) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(job.tris, 3));
    this.bvh = new MeshBVH(g, { verbose: false } as any); this.idx = g.index!.array; g.computeBoundingBox();
    const b = g.boundingBox!, at = b.getCenter(new THREE.Vector3()); let big = 0; const size = b.getSize(new THREE.Vector3()); this.reach = Math.max(size.x, size.z);
    for (let i = 0; i < job.kind.length; i++) if (job.kind[i] === SKY) {
      const v = [0, 3, 6].map(k => new THREE.Vector3().fromArray(job.tris, i * 9 + k)), n = v[1].clone().sub(v[0]).cross(v[2].clone().sub(v[0])), a = n.length() / 2; if (a < 1e-6) continue; n.normalize();
      if (n.dot(at.clone().sub(v[0])) < 0) n.negate();
      this.area += a; this.skies.push({ a: v[0], b: v[1].clone().sub(v[0]), c: v[2].clone().sub(v[0]), n, to: this.area });
      // the sun comes in through the biggest window, from the side and above
      if (a > big) { big = a; this.sun = n.clone().negate().applyAxisAngle(new THREE.Vector3(0, 1, 0), 0.45).setY(0.72).normalize(); }
    }
    // a soft ceiling light in the middle, so no room is a cave
    this.lamp.set(at.x, b.max.y, at.z); const h = this.bvh.raycastFirst(new THREE.Ray(at, new THREE.Vector3(0, 1, 0)), THREE.DoubleSide); if (h) this.lamp.y = at.y + h.distance; this.lamp.y -= size.y * 0.05;
  }
  private rnd() { return hash(this.seed++); }
  private cast(o: THREE.Vector3, d: THREE.Vector3, far = Infinity) { this.ray.origin.copy(o); this.ray.direction.copy(d); return this.bvh.raycastFirst(this.ray, THREE.DoubleSide, 0, far); }
  private kindAt(face: number) { return this.job.kind[Math.floor(this.idx[face * 3] / 3)]; }

  /** light that reaches a point straight from a window or the lamp, added to out */
  private direct(p: THREE.Vector3, n: THREE.Vector3, out: number[], windows: number, lamps: number) {
    const { s, d } = this;
    if (this.area) for (let i = 0; i < windows; i++) {
      const r = ((i + this.rnd()) / windows) * this.area, w = this.skies.find(x => r <= x.to) || this.skies[0]; let u = this.rnd(), v = this.rnd(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
      s.copy(w.a).addScaledVector(w.b, u).addScaledVector(w.c, v); d.subVectors(s, p); const l = d.length(); d.divideScalar(l);
      const c = d.dot(n), k = -d.dot(w.n); if (c <= 0 || k <= 0) continue;
      const h = this.cast(p, d, l * 0.999); if (h && this.kindAt(h.faceIndex!) !== SKY) continue;
      const e = (c * k * this.area) / Math.max(l * l, 0.3) / windows; for (let j = 0; j < 3; j++) out[j] += e * DAY[j] * 1.9;
    }
    const R = this.reach * 0.06;
    for (let i = 0; i < lamps; i++) {
      s.copy(this.lamp); s.x += (this.rnd() - 0.5) * 2 * R; s.z += (this.rnd() - 0.5) * 2 * R; d.subVectors(s, p); const l = d.length(); d.divideScalar(l);
      const c = d.dot(n) * Math.min(1, 0.12 + Math.max(0, d.y) * 1.3); if (c <= 0 || this.cast(p, d, l * 0.98)) continue;
      const e = (c * this.reach * this.reach * (this.area ? 0.05 : 0.14)) / Math.max(l * l, 6) / lamps; for (let j = 0; j < 3; j++) out[j] += e * LAMP[j];
    }
    const B = this.job.bulbs;
    const N = Math.max(1, lamps); for (let i = 0; i < B.length; i += 3) for (let k = 0; k < N; k++) { s.set(B[i] + (this.rnd() - 0.5) * 0.8, B[i + 1] + (this.rnd() - 0.5) * 0.8, B[i + 2] + (this.rnd() - 0.5) * 0.8); d.subVectors(s, p); const l = d.length(); d.divideScalar(l); const c = d.dot(n); if (c <= 0 || l > 40 || this.cast(p, d, l * 0.98)) continue; const e = (c * 14) / Math.max(l * l, 5) / N; out[0] += e; out[1] += e * 0.72; out[2] += e * 0.42; }
  }

  /** all the light at a point (every point uses the same spread of rays, so neighbours agree and nothing looks blotchy): straight, sunbeams, and what the rest of the room sends back */
  at(p: THREE.Vector3, n: THREE.Vector3, straight: number, rays: number, out: number[], from: number, seed: number) {
    this.seed = seed; const sum = [0, 0, 0], o = this.o.copy(p).addScaledVector(n, 0.02).clone();
    if (straight) this.direct(o, n, sum, straight, straight > 6 ? 5 : 3);
    if (straight && this.sun && this.sun.dot(n) > 0.02) { let on = 0; const N = Math.max(2, straight >> 1); for (let i = 0; i < N; i++) { this.d.copy(this.sun); this.d.x += (this.rnd() - 0.5) * 0.03; this.d.z += (this.rnd() - 0.5) * 0.03; this.d.normalize(); const h = this.cast(o, this.d); if (h && this.kindAt(h.faceIndex!) === SKY) on++; } const e = (on / N) * this.sun.dot(n) * 2.6; for (let j = 0; j < 3; j++) sum[j] += e * SUN[j]; }
    this.t1.set(Math.abs(n.x) > 0.7 ? 0 : 1, Math.abs(n.x) > 0.7 ? 1 : 0, 0).cross(n).normalize(); this.t2.crossVectors(n, this.t1); const t1 = this.t1.clone(), t2 = this.t2.clone(), spin = this.rnd() * 6.283, back = [0, 0, 0], hit = [0, 0, 0], dir = new THREE.Vector3();
    for (let i = 0; i < rays; i++) {
      const u = (i + this.rnd()) / rays, r = Math.sqrt(u), a = i * 2.39996 + spin;
      dir.copy(t1).multiplyScalar(Math.cos(a) * r).addScaledVector(t2, Math.sin(a) * r).addScaledVector(n, Math.sqrt(1 - u));
      const h = this.cast(o, dir); if (!h) { for (let j = 0; j < 3; j++) back[j] += 0.3; continue; }
      const k = this.kindAt(h.faceIndex!); if (k === SKY) continue; // counted above
      this.hitN.copy(h.face!.normal); if (this.hitN.dot(dir) > 0) this.hitN.negate(); this.hitP.copy(o).addScaledVector(dir, h.distance).addScaledVector(this.hitN, 0.02);
      const near = Math.min(1, h.distance / (this.reach * 0.12)); hit[0] = hit[1] = hit[2] = 0.05 + 0.2 * near; // later bounces, less in tight corners
      this.direct(this.hitP, this.hitN, hit, 1, 1);
      const b = BACK[k] || BACK[0]; for (let j = 0; j < 3; j++) back[j] += Math.min(1.6, hit[j]) * b[j]; // one lucky ray must not leave a bright dot
    }
    for (let j = 0; j < 3; j++) out[from + j] = sum[j] + (rays ? back[j] / rays : 0);
  }

  /** where a texel is, kept just inside its piece so nothing is measured from behind the next wall */
  private spot(c: Chart, x: number, y: number, p: THREE.Vector3) { const m = 0.12 / this.job.texel, u = Math.min(c.w - 1 - m, Math.max(1 + m, x + 0.5)), v = Math.min(c.h - 1 - m, Math.max(1 + m, y + 0.5)); return p.set(c.o[0] + c.u[0] * u + c.v[0] * v, c.o[1] + c.u[1] * u + c.v[1] * v, c.o[2] + c.u[2] * u + c.v[2] * v); }

  /** the picture for the shell, every `step` texels: light straight from windows and lamps, light that bounced, or both */
  map(step: number, straight: number, rays: number): Float32Array {
    const S = this.job.size, out = new Float32Array(S * S * 3), p = new THREE.Vector3(), n = new THREE.Vector3(), q = [0, 0, 0];
    for (const c of this.job.charts) {
      n.fromArray(c.n); const W = Math.ceil((c.w - 1) / step) + 1, H = Math.ceil((c.h - 1) / step) + 1, raw = new Float32Array(W * H * 3);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { this.at(this.spot(c, Math.min(c.w - 1, x * step), Math.min(c.h - 1, y * step), p), n, straight, rays, q, 0, 13); raw.set(q, (y * W + x) * 3); }
      // even out the speckle, but keep the edges of shadows and sunbeams
      const soft = new Float32Array(raw.length);
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 3, l0 = raw[i + 1]; let w = 0, r = 0, g = 0, b = 0; for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) { const X = x + u, Y = y + v; if (X < 0 || Y < 0 || X >= W || Y >= H) continue; const j = (Y * W + X) * 3, e = (raw[j + 1] - l0) / (0.12 + l0 * 0.35), k = Math.exp(-(u * u + v * v) / 4 - e * e); w += k; r += raw[j] * k; g += raw[j + 1] * k; b += raw[j + 2] * k; } soft[i] = r / w; soft[i + 1] = g / w; soft[i + 2] = b / w; }
      for (let y = 0; y < c.h; y++) for (let x = 0; x < c.w; x++) {
        const fx = Math.min(W - 1.001, x / step), fy = Math.min(H - 1.001, y / step), a = Math.max(0, Math.floor(fx)), b = Math.max(0, Math.floor(fy)), u = fx - a, v = fy - b, k = ((c.y + y) * S + c.x + x) * 3, A = Math.min(W - 1, a + 1), B = Math.min(H - 1, b + 1);
        for (let j = 0; j < 3; j++) out[k + j] = (soft[(b * W + a) * 3 + j] * (1 - u) + soft[(b * W + A) * 3 + j] * u) * (1 - v) + (soft[(B * W + a) * 3 + j] * (1 - u) + soft[(B * W + A) * 3 + j] * u) * v;
      }
    }
    return out;
  }
  /** the furniture's corners; `half` 0 or 1 does its half and leaves the rest at nought */
  points(rays: number, half: number): Float32Array {
    const { pts, nrm } = this.job, out = new Float32Array(pts.length), p = new THREE.Vector3(), n = new THREE.Vector3(), seen = new Map<string, number>();
    const mid = Math.floor(pts.length / 6) * 3;
    for (let i = half ? mid : 0; i < (half ? pts.length : mid); i += 3) {
      const key = Math.round(pts[i] * 6) + ',' + Math.round(pts[i + 1] * 6) + ',' + Math.round(pts[i + 2] * 6) + ',' + Math.round(nrm[i] * 2) + ',' + Math.round(nrm[i + 1] * 2) + ',' + Math.round(nrm[i + 2] * 2), was = seen.get(key);
      if (was !== undefined) { out[i] = out[was]; out[i + 1] = out[was + 1]; out[i + 2] = out[was + 2]; continue; }
      seen.set(key, i); this.at(p.fromArray(pts, i), n.fromArray(nrm, i), 4, rays, out as any, i, 13);
    }
    return out;
  }
}

/** how much to multiply by so the room as a whole is neither dark nor washed out, like a camera's exposure */
export function exposure(m: Float32Array, charts: Chart[], S: number): number {
  let s = 0, n = 0; for (const c of charts) for (let y = 1; y < c.h - 1; y += 2) for (let x = 1; x < c.w - 1; x += 2) { s += Math.log(0.02 + m[((c.y + y) * S + c.x + x) * 3 + 1]); n++; }
  return n ? 0.8 / Math.exp(s / n) : 1;
}
