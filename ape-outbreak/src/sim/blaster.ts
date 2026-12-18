import * as THREE from 'three';
import type { Collider } from './collider';

export const BLAST = { rate: 6, heatPerShot: 0.08, coolPerS: 0.5, overheatRate: 2, range: 40, zombiePush: 4, playerPush: 6, stunS: 1.0, dmg: 1 };

/** one wrist blaster: fire rate and heat */
export class Blaster {
  heat = 0;
  overheated = false;
  private wait = 0;

  /** true when a shot leaves this frame */
  update(dt: number, held: boolean): boolean {
    this.wait = Math.max(0, this.wait - dt);
    if (!held || this.overheated) this.heat = Math.max(0, this.heat - BLAST.coolPerS * dt);
    if (this.overheated && this.heat < 0.5) this.overheated = false;
    if (!held || this.wait > 0) return false;
    this.wait += 1 / (this.overheated ? BLAST.overheatRate : BLAST.rate);
    this.heat = Math.min(1, this.heat + BLAST.heatPerShot);
    if (this.heat >= 1) this.overheated = true;
    return true;
  }
}

export interface ShotTarget { id: string; pos: THREE.Vector3; r: number }

const _o = new THREE.Vector3();

/** the nearest target the ray hits before a wall and within range */
export function shoot(from: THREE.Vector3, dir: THREE.Vector3, targets: ShotTarget[], world: Collider): { id: string; point: THREE.Vector3; dist: number } | null {
  const d = dir.clone().normalize();
  const wall = world.raycast(from, d, BLAST.range);
  const max = wall ? wall.dist : BLAST.range;
  let best: { id: string; point: THREE.Vector3; dist: number } | null = null;
  for (const t of targets) {
    _o.subVectors(from, t.pos);
    const b = _o.dot(d), c = _o.lengthSq() - t.r * t.r;
    const disc = b * b - c;
    if (disc < 0) continue;
    let s = -b - Math.sqrt(disc);
    if (s < 0) s = -b + Math.sqrt(disc);
    if (s < 0 || s > max) continue;
    if (!best || s < best.dist) best = { id: t.id, point: from.clone().addScaledVector(d, s), dist: s };
  }
  return best;
}
