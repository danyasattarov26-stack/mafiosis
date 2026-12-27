import * as THREE from 'three';
import type { Collider } from '../sim/collider';
import { sized } from '../sim/scale';

export interface FlatInput { move: THREE.Vector2; yaw: number; pitch: number; jump: boolean; /** 1 while the grow key is held, -1 for shrink */ grow?: number }

export const FLAT = { run: 6, jump: 5, climb: 3, wallJump: 4.5, gravity: 9.8, r: 0.4, eye: 0.6, accel: 12, airAccel: 3 };

const _w = new THREE.Vector3(), _c = new THREE.Vector3();

/** walk, jump and climb for PC and phone players; pos is the body sphere centre */
export class FlatMover {
  pos: THREE.Vector3;
  vel = new THREE.Vector3();
  climbing = false;
  grounded = false;
  speedMul = 1;
  frozen = false;
  /** on a rope or zip line: legs do nothing and walls aren't climbed */
  tether = false;
  /** world normal of the wall being climbed */
  wallN = new THREE.Vector3();
  size = 1;
  get r() { return FLAT.r * this.size; }
  /** become s times the usual size without leaving the floor */
  resize(s: number) { this.pos.y += FLAT.r * (s - this.size); this.size = s; }
  private noClimb = 0;
  private jumpHeld = false;

  constructor(private world: Collider, start: THREE.Vector3) { this.pos = start.clone(); }

  teleport(p: THREE.Vector3) { this.pos.copy(p); this.vel.set(0, 0, 0); this.climbing = false; }

  step(dt: number, inp: FlatInput) {
    const z = sized(this.size), sm = this.speedMul * z.speed;
    // wish direction from the stick and yaw (forward is -z when yaw = 0)
    const sy = Math.sin(inp.yaw), cy = Math.cos(inp.yaw);
    _w.set(0, 0, 0);
    if (!this.frozen) {
      _w.x = -sy * inp.move.y + cy * inp.move.x;
      _w.z = -cy * inp.move.y - sy * inp.move.x;
      if (_w.lengthSq() > 1) _w.normalize();
    }
    const jumpNow = inp.jump && !this.jumpHeld;
    this.jumpHeld = inp.jump;
    this.noClimb = Math.max(0, this.noClimb - dt);

    if (this.tether) this.climbing = false;
    if (this.climbing) {
      if (jumpNow && !this.frozen) {
        this.climbing = false;
        this.noClimb = 0.4;
        this.vel.copy(this.wallN).multiplyScalar(FLAT.wallJump * sm);
        this.vel.y = FLAT.jump * sm;
      } else if (_w.dot(this.wallN) > -0.3) {
        this.climbing = false; // let go when not pushing into the wall
      } else {
        this.vel.set(-this.wallN.x * 2 * sm, FLAT.climb * sm, -this.wallN.z * 2 * sm);
      }
    }
    if (!this.climbing) {
      const k = this.tether ? (_w.lengthSq() > 0.01 ? 0.6 : 0) : this.grounded ? FLAT.accel : FLAT.airAccel;
      const f = 1 - Math.exp(-k * dt);
      this.vel.x += (_w.x * FLAT.run * sm - this.vel.x) * f;
      this.vel.z += (_w.z * FLAT.run * sm - this.vel.z) * f;
      this.vel.y -= FLAT.gravity * z.gravity * dt;
      if (jumpNow && this.grounded && !this.frozen) { this.vel.y = FLAT.jump * sm; this.grounded = false; }
    }

    // move in small pieces so nothing is tunnelled through
    const move = this.vel.clone().multiplyScalar(dt);
    const n = Math.max(1, Math.ceil(move.length() / (this.r * 0.5)));
    let ground = false, wall: THREE.Vector3 | null = null;
    for (let i = 0; i < n; i++) {
      this.pos.addScaledVector(move, 1 / n);
      for (let pass = 0; pass < 2; pass++) {
        _c.copy(this.pos);
        const hit = this.world.resolveSphere(this.pos, this.r);
        if (!hit) break;
        const corr = _c.subVectors(this.pos, _c);
        const nrm = corr.lengthSq() > 1e-12 ? corr.clone().normalize() : hit.normal.clone();
        if (nrm.y > 0.6) ground = true;
        else if (Math.abs(nrm.y) < 0.6) wall = new THREE.Vector3(nrm.x, 0, nrm.z).normalize();
        const into = this.vel.dot(nrm);
        if (into < 0 && !(this.climbing && Math.abs(nrm.y) < 0.6)) this.vel.addScaledVector(nrm, -into);
        if (nrm.y < -0.6 && this.vel.y > 0) this.vel.y = 0;
      }
    }
    this.grounded = ground;
    if (ground && this.climbing && !wall) this.climbing = false;
    if (wall && !this.tether && !this.climbing && this.noClimb <= 0 && !this.frozen && _w.dot(wall) < -0.5) {
      this.climbing = true;
      this.wallN.copy(wall);
      this.vel.set(-wall.x * 2 * sm, FLAT.climb * sm, -wall.z * 2 * sm);
    }
    if (this.climbing && wall) this.wallN.copy(wall);
    if (this.climbing && !wall && !ground) {
      // over the top edge: keep pushing forward onto the roof
      this.climbing = false;
      this.vel.set(-this.wallN.x * 3 * sm, Math.max(this.vel.y, 1.5 * sm), -this.wallN.z * 3 * sm);
    }
  }
}
