import * as THREE from 'three';
import type { Collider } from './collider';
import { sized } from './scale';

export interface LocoOpts { handR: number; headR: number; bodyR: number; bodyDrop: number; maxArm: number; flingMul: number; maxSpeed: number; gravity: number; airDrag: number; velFrames: number; speedMul: number; release: number }
export const LOCO: LocoOpts = { handR: 0.08, headR: 0.25, bodyR: 0.3, bodyDrop: 0.55, maxArm: 1.4, flingMul: 1.1, maxSpeed: 8.5, gravity: 9.8, airDrag: 0.15, velFrames: 6, speedMul: 1, release: 0.015 };

/** body drop that puts the ground just inside a relaxed arm swing for a player whose eyes are `standing` m up */
export function fitDrop(standing: number, bodyR = LOCO.bodyR): number {
  const h = Math.min(2.1, Math.max(0.9, standing));
  // relaxed hands hang near 0.47 h; rest the head so the ground sits about 8 cm above that
  return Math.min(0.6, Math.max(0.15, 0.53 * h - 0.08 - bodyR));
}

const SUB = 1 / 120;

const _t = new THREE.Vector3(), _d = new THREE.Vector3(), _c = new THREE.Vector3(), _p = new THREE.Vector3();

/**
 * Arm-driven movement: a hand touching the world stays put, so moving it moves the body
 * the opposite way; letting go flings with the recent body speed.
 */
export class Locomotion {
  origin: THREE.Vector3;
  vel = new THREE.Vector3();
  head = new THREE.Vector3();
  hands: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(), new THREE.Vector3()];
  touching: [boolean, boolean] = [false, false];
  /** surface normal under each touching hand (for sounds and effects) */
  normals: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 1, 0)];
  speedMul: number;
  /** set from outside to freeze arm input (stun) */
  frozen = false;
  /** true while on a rope or zip line: hands slide instead of gripping, so they can't hold you down */
  slip = false;
  /** true when the head or body rested on something in the last step */
  grounded = false;
  opts: LocoOpts;
  /** callback when a hand starts touching: (hand index, normal, speed into the surface) */
  onTouch: ((i: number, n: THREE.Vector3, speed: number) => void) | null = null;

  private anchor: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(), new THREE.Vector3()];
  private ring: THREE.Vector3[] = [];
  private prevHead = new THREE.Vector3();
  private prevHands: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(), new THREE.Vector3()];
  private fresh = true;

  constructor(private world: Collider, start: THREE.Vector3, opts?: Partial<LocoOpts>) {
    this.opts = { ...LOCO, ...opts };
    this.origin = start.clone();
    this.speedMul = this.opts.speedMul;
  }

  size = 1;
  /** fit the body to the player's standing eye height, so every player's hands reach the ground */
  fitHeight(standing: number) { this.opts.bodyDrop = fitDrop(standing, LOCO.bodyR) * this.size; }
  /** how far the floor is below the head when standing on it */
  get clearance() { return this.opts.bodyDrop + this.opts.bodyR; }
  /** become s times the usual size, with the point on the floor below the head staying put; head and hands given to step are then s times bigger too */
  resize(s: number, head: THREE.Vector3) {
    const k = s / this.size, z = sized(s), o = this.opts, floor = head.clone(); floor.y -= this.clearance;
    this.size = s; this.origin.sub(floor).multiplyScalar(k).add(floor);
    for (const v of [this.prevHead, ...this.prevHands]) v.multiplyScalar(k);
    for (const h of [...this.hands, ...this.anchor]) h.sub(floor).multiplyScalar(k).add(floor);
    this.touching = [false, false]; this.ring.length = 0;
    o.handR = LOCO.handR * s; o.headR = LOCO.headR * s; o.bodyR = LOCO.bodyR * s; o.bodyDrop *= k; o.maxArm = LOCO.maxArm * s; o.release = LOCO.release * s; o.maxSpeed = LOCO.maxSpeed * z.speed; o.gravity = LOCO.gravity * z.gravity;
  }

  /** just put somewhere else, which is no movement of the hands */
  moved = false;
  teleport(p: THREE.Vector3) {
    this.moved = true;
    this.origin.copy(p);
    this.vel.set(0, 0, 0);
    this.touching = [false, false];
    this.ring.length = 0;
    this.fresh = true;
  }

  private target(out: THREE.Vector3, headL: THREE.Vector3, handL: THREE.Vector3) {
    out.copy(this.origin).add(handL);
    _c.copy(this.origin).add(headL);
    _d.subVectors(out, _c);
    const len = _d.length();
    if (len > this.opts.maxArm) out.copy(_c).addScaledVector(_d, this.opts.maxArm / len);
    return out;
  }

  /** move the origin by d, sweeping the head sphere so nothing is tunnelled through */
  private moveOrigin(d: THREE.Vector3, headL: THREE.Vector3) {
    const len = d.length();
    const k = Math.max(1, Math.ceil(len / (this.opts.headR * 0.5)));
    for (let s = 0; s < k; s++) {
      this.origin.addScaledVector(d, 1 / k);
      this.resolveHead(headL);
    }
    if (len === 0) this.resolveHead(headL);
  }

  /** the head sphere, and a body sphere hanging below it, are pushed out of the world */
  private resolveHead(headL: THREE.Vector3) {
    for (let pass = 0; pass < 2; pass++) {
      const drop = pass === 0 ? 0 : this.opts.bodyDrop;
      const r = pass === 0 ? this.opts.headR : this.opts.bodyR;
      _c.copy(this.origin).add(headL);
      _c.y -= drop;
      _p.copy(_c);
      const hit = this.world.resolveSphere(_c, r);
      if (!hit) continue;
      _p.subVectors(_c, _p);
      this.origin.add(_p);
      this.grounded = this.grounded || _p.y > 0.0001;
      const n = _p.normalize();
      const into = this.vel.dot(n);
      if (into < 0) this.vel.addScaledVector(n, -into);
    }
  }

  step(dt: number, headLocal: THREE.Vector3, handLocal: [THREE.Vector3, THREE.Vector3]) {
    if (this.fresh) {
      this.prevHead.copy(headLocal);
      this.prevHands[0].copy(handLocal[0]);
      this.prevHands[1].copy(handLocal[1]);
    }
    const n = Math.max(1, Math.ceil(dt / SUB - 1e-9));
    const sub = dt / n;
    const hl = new THREE.Vector3();
    const hh: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(), new THREE.Vector3()];
    const o = this.opts;
    const cap = o.maxSpeed * this.speedMul;

    this.grounded = false;
    for (let s = 1; s <= n; s++) {
      const f = s / n;
      hl.lerpVectors(this.prevHead, headLocal, f);
      hh[0].lerpVectors(this.prevHands[0], handLocal[0], f);
      hh[1].lerpVectors(this.prevHands[1], handLocal[1], f);
      if (this.frozen) { hh[0].copy(this.prevHands[0]); hh[1].copy(this.prevHands[1]); }
      if (this.fresh) {
        for (let i = 0; i < 2; i++) this.target(this.hands[i], hl, hh[i]);
        this.fresh = false;
      }

      if (this.slip) { this.touching[0] = this.touching[1] = false; this.ring.length = 0; }
      const wasTouching = this.touching[0] || this.touching[1];
      // touching hands: release when lifted off, else find the strongest push
      let best = -1, bestLen = -1;
      const corr: THREE.Vector3[] = [new THREE.Vector3(), new THREE.Vector3()];
      for (let i = 0; i < 2; i++) {
        if (!this.touching[i]) continue;
        this.target(_t, hl, hh[i]);
        if (_t.clone().sub(this.anchor[i]).dot(this.normals[i]) > this.opts.release) { this.touching[i] = false; continue; }
        corr[i].subVectors(this.anchor[i], _t);
        const l = corr[i].lengthSq();
        if (l > bestLen) { bestLen = l; best = i; }
      }

      if (best >= 0) {
        const d = corr[best];
        const before = this.origin.clone();
        this.moveOrigin(d, hl);
        const moved = this.origin.clone().sub(before).divideScalar(sub);
        this.ring.push(moved);
        if (this.ring.length > o.velFrames) this.ring.shift();
        this.vel.copy(moved);
        if (this.vel.length() > cap) this.vel.setLength(cap);
        // the other touching hand slides along with the body
        for (let i = 0; i < 2; i++) if (this.touching[i] && i !== best) this.target(this.anchor[i], hl, hh[i]);
      } else {
        if (wasTouching) {
          // let go: fling with the recent body speed
          const v = new THREE.Vector3();
          for (const r of this.ring) v.add(r);
          if (this.ring.length) v.divideScalar(this.ring.length);
          v.multiplyScalar(o.flingMul);
          if (v.length() > cap) v.setLength(cap);
          this.vel.copy(v);
          this.ring.length = 0;
        }
        this.vel.y -= o.gravity * sub;
        this.vel.multiplyScalar(1 - o.airDrag * sub);
        if (this.grounded) { const f = Math.exp(-3 * sub); this.vel.x *= f; this.vel.z *= f; } // body sliding on the ground slows down
        const top = Math.max(cap, 20 * sized(this.size).speed); if (this.vel.length() > top) this.vel.setLength(top);
        _d.copy(this.vel).multiplyScalar(sub);
        this.moveOrigin(_d.clone(), hl);
      }

      // hands: touching ones stay on their anchor; free ones sweep toward their target
      for (let i = 0; i < 2; i++) {
        if (this.touching[i]) {
          this.hands[i].copy(this.anchor[i]);
          this.world.resolveSphere(this.hands[i], o.handR);
          continue;
        }
        const tgt = this.target(new THREE.Vector3(), hl, hh[i]);
        const from = this.hands[i].clone();
        const dist = from.distanceTo(tgt);
        const k = Math.max(1, Math.ceil(dist / o.handR));
        let hit = false;
        for (let j = 1; j <= k; j++) {
          _p.lerpVectors(from, tgt, j / k);
          _c.copy(_p);
          const h = this.world.resolveSphere(_c, o.handR);
          if (h && this.slip) { _p.copy(_c); this.hands[i].copy(_c); hit = true; break; }
          if (h) {
            this.touching[i] = true;
            this.anchor[i].copy(_p);
            this.normals[i].copy(h.normal);
            this.hands[i].copy(_c);
            hit = true;
            if (this.onTouch) this.onTouch(i, h.normal, Math.max(0, -this.vel.dot(h.normal)) + dist / sub / k);
            break;
          }
        }
        if (!hit) this.hands[i].copy(tgt);
      }
    }

    this.prevHead.copy(headLocal);
    this.prevHands[0].copy(handLocal[0]);
    this.prevHands[1].copy(handLocal[1]);
    this.head.copy(this.origin).add(headLocal);
  }
}

/** the player's standing eye height: the tallest recent head height, creeping down 3 mm a second (so sitting down later adapts) */
export function nextStanding(prev: number, headY: number, dt: number): number {
  return Math.max(headY, prev - 0.003 * dt);
}
