import * as THREE from 'three';
import type { Collider, Hit, RayHit } from './collider';

export type BoxKind = 'building' | 'car' | 'bus' | 'wall' | 'ledge' | 'tower' | 'prop' | 'floor' | 'ceil' | 'metal' | 'cage' | 'glass';
export interface Box { min: THREE.Vector3; max: THREE.Vector3; kind: BoxKind }

const CELL = 8;
const key = (ix: number, iz: number) => (ix + 512) * 1024 + (iz + 512);
const _q = new THREE.Vector3(), _n = new THREE.Vector3();

/** axis-aligned boxes over flat ground, with an 8 m grid for lookups */
export class BoxWorld implements Collider {
  private grid = new Map<number, number[]>();
  private stamp: Uint32Array;
  private tick = 0;
  /** the kind of the last box resolveSphere touched ('ground' for the ground) */
  lastKind: BoxKind | 'ground' = 'ground';

  constructor(public boxes: Box[], public groundY = 0, public bounds = 100) {
    this.stamp = new Uint32Array(boxes.length);
    boxes.forEach((b, i) => {
      for (let ix = Math.floor(b.min.x / CELL); ix <= Math.floor(b.max.x / CELL); ix++)
        for (let iz = Math.floor(b.min.z / CELL); iz <= Math.floor(b.max.z / CELL); iz++) {
          const k = key(ix, iz);
          let l = this.grid.get(k);
          if (!l) this.grid.set(k, (l = []));
          l.push(i);
        }
    });
  }

  /** visit each box whose cells overlap the xz rectangle once */
  private each(x0: number, z0: number, x1: number, z1: number, fn: (b: Box, i: number) => void) {
    this.tick = (this.tick + 1) >>> 0;
    if (this.tick === 0) { this.stamp.fill(0); this.tick = 1; }
    for (let ix = Math.floor(x0 / CELL); ix <= Math.floor(x1 / CELL); ix++)
      for (let iz = Math.floor(z0 / CELL); iz <= Math.floor(z1 / CELL); iz++) {
        const l = this.grid.get(key(ix, iz));
        if (!l) continue;
        for (const i of l) {
          if (this.stamp[i] === this.tick) continue;
          this.stamp[i] = this.tick;
          fn(this.boxes[i], i);
        }
      }
  }

  resolveSphere(c: THREE.Vector3, r: number): Hit | null {
    let hit: Hit | null = null;
    const d = this.groundY + r - c.y;
    if (d > 0) { c.y += d; hit = { normal: new THREE.Vector3(0, 1, 0), depth: d }; this.lastKind = 'ground'; }
    const list: Box[] = [];
    this.each(c.x - r, c.z - r, c.x + r, c.z + r, b => {
      if (c.y + r > b.min.y && c.y - r < b.max.y) list.push(b);
    });
    for (let pass = 0; pass < 2 && list.length; pass++) {
      for (const b of list) {
        _q.copy(c).clamp(b.min, b.max);
        const dist = _q.distanceTo(c);
        if (dist >= r) continue;
        let depth: number;
        if (dist > 1e-9) {
          _n.subVectors(c, _q).divideScalar(dist);
          depth = r - dist;
        } else {
          // centre inside: leave along the shallowest axis
          const faces = [c.x - b.min.x, b.max.x - c.x, c.y - b.min.y, b.max.y - c.y, c.z - b.min.z, b.max.z - c.z];
          let m = 0;
          for (let i = 1; i < 6; i++) if (faces[i] < faces[m]) m = i;
          _n.set(0, 0, 0);
          (_n as any).setComponent(m >> 1, m & 1 ? 1 : -1);
          depth = faces[m] + r;
        }
        c.addScaledVector(_n, depth);
        if (!hit || depth > hit.depth) hit = { normal: _n.clone(), depth };
        this.lastKind = b.kind;
      }
    }
    return hit;
  }

  raycast(from: THREE.Vector3, dir: THREE.Vector3, max: number): RayHit | null {
    let best: RayHit | null = null;
    if (dir.y < 0) {
      const t = (from.y - this.groundY) / -dir.y;
      if (t >= 0 && t <= max) best = { dist: t, normal: new THREE.Vector3(0, 1, 0) };
    }
    const end = from.clone().addScaledVector(dir, best ? best.dist : max);
    const x0 = Math.min(from.x, end.x), x1 = Math.max(from.x, end.x), z0 = Math.min(from.z, end.z), z1 = Math.max(from.z, end.z);
    // walk the ray in chunks so long rays do not scan huge rectangles
    const len = best ? best.dist : max;
    const steps = Math.max(1, Math.ceil(len / CELL));
    const seen = new Set<Box>();
    for (let s = 0; s < steps; s++) {
      const a = from.clone().addScaledVector(dir, (len * s) / steps), b = from.clone().addScaledVector(dir, (len * (s + 1)) / steps);
      this.each(Math.min(a.x, b.x), Math.min(a.z, b.z), Math.max(a.x, b.x), Math.max(a.z, b.z), bx => seen.add(bx));
    }
    void x0; void x1; void z0; void z1;
    for (const b of seen) {
      let tmin = 0, tmax = best ? best.dist : max, axis = -1, sign = 0;
      let ok = true;
      for (let a = 0; a < 3; a++) {
        const o = from.getComponent(a), d = dir.getComponent(a), lo = b.min.getComponent(a), hi = b.max.getComponent(a);
        if (Math.abs(d) < 1e-12) { if (o < lo || o > hi) { ok = false; break; } continue; }
        let t1 = (lo - o) / d, t2 = (hi - o) / d, s = -1;
        if (t1 > t2) { const t = t1; t1 = t2; t2 = t; s = 1; }
        if (t1 > tmin) { tmin = t1; axis = a; sign = s; }
        if (t2 < tmax) tmax = t2;
        if (tmin > tmax) { ok = false; break; }
      }
      if (!ok || axis < 0) continue;
      const n = new THREE.Vector3();
      n.setComponent(axis, sign);
      if (!best || tmin < best.dist) best = { dist: tmin, normal: n };
    }
    return best;
  }

  /** true when p is inside any box */
  inside(p: THREE.Vector3): boolean {
    let yes = false;
    this.each(p.x, p.z, p.x, p.z, b => {
      if (p.x > b.min.x && p.x < b.max.x && p.y > b.min.y && p.y < b.max.y && p.z > b.min.z && p.z < b.max.z) yes = true;
    });
    return yes;
  }

  /** true when p is outside the city fence or below y = -10 */
  outOfBounds(p: THREE.Vector3): boolean {
    return Math.abs(p.x) > this.bounds || Math.abs(p.z) > this.bounds || p.y < -10;
  }
}
