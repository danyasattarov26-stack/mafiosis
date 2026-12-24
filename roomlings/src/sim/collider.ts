import * as THREE from 'three';

export interface Hit { normal: THREE.Vector3; depth: number }
export interface RayHit { dist: number; normal: THREE.Vector3 }
export interface Collider {
  /** push sphere centre c (mutated) out of the world; null if not touching */
  resolveSphere(c: THREE.Vector3, r: number): Hit | null;
  raycast(from: THREE.Vector3, dir: THREE.Vector3, max: number): RayHit | null;
}

/** flat ground only; used by tests */
export class PlaneCollider implements Collider {
  constructor(public y = 0) {}
  resolveSphere(c: THREE.Vector3, r: number): Hit | null {
    const d = this.y + r - c.y;
    if (d <= 0) return null;
    c.y += d;
    return { normal: new THREE.Vector3(0, 1, 0), depth: d };
  }
  raycast(from: THREE.Vector3, dir: THREE.Vector3, max: number): RayHit | null {
    if (dir.y >= 0) return null;
    const t = (from.y - this.y) / -dir.y;
    return t >= 0 && t <= max ? { dist: t, normal: new THREE.Vector3(0, 1, 0) } : null;
  }
}
