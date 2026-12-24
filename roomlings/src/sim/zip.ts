import * as THREE from 'three';
import type { Collider } from './collider';

export interface Zip { id: string; a: THREE.Vector3; b: THREE.Vector3; hue: number }
export const ZIP = { reach: 0.95, min: 4, max: 13, gravity: 8, minLen: 2, maxLen: 70, limit: 24 };
const _p = new THREE.Vector3(), _ab = new THREE.Vector3();

/** where on a line p is nearest: t 0..1 and the distance */
export function nearest(z: { a: THREE.Vector3; b: THREE.Vector3 }, p: THREE.Vector3): { t: number; d: number } {
  _ab.subVectors(z.b, z.a);
  const t = THREE.MathUtils.clamp(_p.subVectors(p, z.a).dot(_ab) / _ab.lengthSq(), 0, 1);
  return { t, d: _p.copy(z.a).addScaledVector(_ab, t).distanceTo(p) };
}

/** why a line can't go here, or null when it can */
export function checkLine(world: Collider, a: THREE.Vector3, b: THREE.Vector3): string | null {
  const d = new THREE.Vector3().subVectors(b, a), len = d.length();
  if (len < ZIP.minLen) return 'Too short';
  if (len > ZIP.maxLen) return 'Too long';
  const h = world.raycast(a, d.divideScalar(len), len);
  return h && h.dist < len - 0.3 ? 'Something is in the way' : null;
}

export class Ride {
  t: number;
  speed = ZIP.min;
  private dir = new THREE.Vector3();
  private len: number;
  private sign: number;
  private off = 0;
  constructor(public zip: Zip, at: THREE.Vector3, look: THREE.Vector3, vel: THREE.Vector3) {
    this.dir.subVectors(zip.b, zip.a);
    this.len = this.dir.length();
    this.dir.divideScalar(this.len);
    this.t = nearest(zip, at).t;
    // downhill, or the way you look when it's nearly level
    this.sign = Math.abs(this.dir.y) > 0.08 ? (this.dir.y < 0 ? 1 : -1) : look.dot(this.dir) >= 0 ? 1 : -1;
    this.speed = Math.max(ZIP.min, vel.dot(this.dir) * this.sign);
  }

  point(out: THREE.Vector3) { return out.copy(this.zip.a).addScaledVector(this.dir, this.t * this.len); }

  /** sets vel so the hand follows the line; false when the ride is over (vel is then the exit speed) */
  step(dt: number, hand: THREE.Vector3, vel: THREE.Vector3): boolean {
    this.speed = Math.min(ZIP.max, this.speed + Math.abs(this.dir.y) * ZIP.gravity * dt);
    this.t += (this.sign * this.speed * dt) / this.len;
    const done = this.sign > 0 ? this.t >= 1 - 0.5 / this.len : this.t <= 0.5 / this.len;
    this.t = THREE.MathUtils.clamp(this.t, 0, 1);
    this.point(_p).sub(hand);
    this.off = _p.length() > 1.4 ? this.off + dt : 0;
    if (done || this.off > 0.35) {
      vel.copy(this.dir).multiplyScalar(this.sign * this.speed * 0.45);
      vel.y = Math.max(vel.y, 1.5);
      return false;
    }
    vel.copy(_p).multiplyScalar(Math.min(1 / dt, 14));
    vel.addScaledVector(this.dir, this.sign * this.speed);
    if (vel.length() > 18) vel.setLength(18);
    return true;
  }
}
