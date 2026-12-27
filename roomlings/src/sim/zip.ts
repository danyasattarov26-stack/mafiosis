import * as THREE from 'three';
import type { Collider } from './collider';
import { sized } from './scale';

export interface Zip { id: string; a: THREE.Vector3; b: THREE.Vector3; hue: number; /** its maker's size: hardware for a giant is bigger */ k?: number }
export const ZIP = { reach: 0.95, min: 4, max: 13, gravity: 8, minLen: 2, maxLen: 70, limit: 24 };
const _p = new THREE.Vector3(), _ab = new THREE.Vector3();

/** how far the middle of a cable hangs below a straight line */
export const sag = (z: { a: THREE.Vector3; b: THREE.Vector3 }) => Math.min(0.9, z.a.distanceTo(z.b) * 0.028);
/** the cable at t, 0 to 1 */
export function along(z: { a: THREE.Vector3; b: THREE.Vector3 }, t: number, out: THREE.Vector3): THREE.Vector3 { out.lerpVectors(z.a, z.b, t); out.y -= sag(z) * 4 * t * (1 - t); return out; }
/** how far below the cable the trolley's bar hangs, where your hand goes */
export const HANG = 0.46;

/** where on a line p is nearest: t 0..1 and the distance to the cable, or to a trolley's bar there */
export function nearest(z: { a: THREE.Vector3; b: THREE.Vector3; k?: number }, p: THREE.Vector3): { t: number; d: number } {
  _ab.subVectors(z.b, z.a);
  const t = THREE.MathUtils.clamp(_p.subVectors(p, z.a).dot(_ab) / _ab.lengthSq(), 0, 1);
  along(z, t, _p); const d = _p.distanceTo(p); _p.y -= HANG * (z.k || 1);
  return { t, d: Math.min(d, _p.distanceTo(p)) };
}

/** why a line can't go here, or null when it can */
export function checkLine(world: Collider, a: THREE.Vector3, b: THREE.Vector3, k = 1): string | null {
  const d = new THREE.Vector3().subVectors(b, a), len = d.length();
  if (len < ZIP.minLen * k) return 'Too short';
  if (len > ZIP.maxLen) return 'Too long';
  const h = world.raycast(a, d.divideScalar(len), len);
  return h && h.dist < len - 0.3 * k ? 'Something is in the way' : null;
}

export class Ride {
  t: number;
  speed = ZIP.min;
  private dir = new THREE.Vector3();
  private len: number;
  private sign: number;
  private off = 0; private z: ReturnType<typeof sized>; private near: number;
  constructor(public zip: Zip, at: THREE.Vector3, look: THREE.Vector3, vel: THREE.Vector3, size = 1) {
    this.z = sized(size); this.near = Math.max(size, zip.k || 1);
    this.dir.subVectors(zip.b, zip.a);
    this.len = this.dir.length();
    this.dir.divideScalar(this.len);
    this.t = nearest(zip, at).t;
    // downhill, or the way you look when it's nearly level
    this.sign = Math.abs(this.dir.y) > 0.08 ? (this.dir.y < 0 ? 1 : -1) : look.dot(this.dir) >= 0 ? 1 : -1;
    this.speed = Math.max(ZIP.min * this.z.rope, vel.dot(this.dir) * this.sign);
  }

  /** where the riding hand is: on the bar */
  point(out: THREE.Vector3) { along(this.zip, this.t, out); out.y -= HANG * (this.zip.k || 1); return out; }

  /** sets vel so the hand follows the line; false when the ride is over (vel is then the exit speed) */
  step(dt: number, hand: THREE.Vector3, vel: THREE.Vector3): boolean {
    this.speed = Math.min(ZIP.max * this.z.rope, this.speed + Math.abs(this.dir.y) * ZIP.gravity * this.z.rope * dt);
    this.t += (this.sign * this.speed * dt) / this.len;
    const done = this.sign > 0 ? this.t >= 1 - (0.5 * this.near) / this.len : this.t <= (0.5 * this.near) / this.len;
    this.t = THREE.MathUtils.clamp(this.t, 0, 1);
    this.point(_p).sub(hand);
    this.off = _p.length() > 1.4 * this.near ? this.off + dt : 0;
    if (done || this.off > 0.35) {
      vel.copy(this.dir).multiplyScalar(this.sign * this.speed * 0.45);
      vel.y = Math.max(vel.y, 1.5 * this.z.speed);
      return false;
    }
    vel.copy(_p).multiplyScalar(Math.min(1 / dt, 14));
    vel.addScaledVector(this.dir, this.sign * this.speed);
    if (vel.length() > 18) vel.setLength(18);
    return true;
  }
}
