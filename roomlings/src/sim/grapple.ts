import * as THREE from 'three';
import type { Collider } from './collider';
import { sized } from './scale';

export const GRAPPLE = { range: 45, hookSpeed: 70, reel: 7.5, minLen: 1, pull: 9, maxPull: 13 };
const _d = new THREE.Vector3();

/** one hand's grapple: fire a hook, then the rope shortens and swings you */
export class Grapple {
  state: 'idle' | 'flying' | 'on' = 'idle';
  hook = new THREE.Vector3();
  anchor = new THREE.Vector3();
  len = 0;
  private dir = new THREE.Vector3();
  private left = 0;
  private hits = false;

  /** returns false when nothing is in reach (the hook still flies out, then comes back) */
  fire(world: Collider, from: THREE.Vector3, dir: THREE.Vector3): boolean {
    const h = world.raycast(from, dir, GRAPPLE.range);
    this.state = 'flying';
    this.hook.copy(from);
    this.dir.copy(dir).normalize();
    this.hits = !!h;
    this.left = h ? h.dist : 12;
    this.anchor.copy(from).addScaledVector(this.dir, this.left);
    return this.hits;
  }

  release() { this.state = 'idle'; }

  /** move the hook and pull vel; returns 'hit' on the frame the hook bites */
  step(dt: number, hand: THREE.Vector3, vel: THREE.Vector3, size = 1): 'hit' | 'miss' | null {
    const z = sized(size);
    if (this.state === 'idle') return null;
    if (this.state === 'flying') {
      const m = GRAPPLE.hookSpeed * Math.max(0.5, z.speed) * dt;
      this.left -= m;
      if (this.left > 0) { this.hook.addScaledVector(this.dir, m); return null; }
      if (!this.hits) { this.state = 'idle'; return 'miss'; }
      this.hook.copy(this.anchor);
      this.state = 'on';
      this.len = hand.distanceTo(this.anchor);
      return 'hit';
    }
    _d.subVectors(this.anchor, hand);
    const d = _d.length();
    this.len = Math.max(GRAPPLE.minLen * size, Math.min(this.len, d + 0.6 * size) - GRAPPLE.reel * z.rope * dt);
    if (d < 1e-4) return null;
    _d.divideScalar(d);
    if (d > this.len) {
      // taut: at least this fast toward the hook; sideways speed is kept, so you swing
      const want = Math.min(GRAPPLE.maxPull * z.rope, ((d - this.len) / size) * GRAPPLE.pull * z.rope + 2 * z.rope);
      const v = vel.dot(_d);
      if (v < want) vel.addScaledVector(_d, Math.min(want - v, 70 * z.gravity * dt));
    }
    // calm the swing close to the hook, so you hang still
    if (d < (GRAPPLE.minLen + 0.8) * size) vel.multiplyScalar(Math.exp(-3 * dt));
    return null;
  }
}
