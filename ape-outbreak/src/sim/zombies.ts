import * as THREE from 'three';
import type { BoxWorld } from './boxworld';

export type ZType = 'shambler' | 'runner' | 'climber' | 'leaper' | 'brute';
export const ZTYPES: Record<ZType, { hp: number; speed: number; climb: number; from: number; r: number; leap?: number }> = {
  shambler: { hp: 3, speed: 2.2, climb: 0.6, from: 1, r: 0.45 },
  runner: { hp: 2, speed: 5.0, climb: 0.8, from: 3, r: 0.4 },
  climber: { hp: 3, speed: 2.5, climb: 3.0, from: 4, r: 0.4 },
  leaper: { hp: 3, speed: 3.0, climb: 1.0, from: 6, r: 0.45, leap: 9 },
  brute: { hp: 12, speed: 2.0, climb: 0.4, from: 8, r: 0.8 },
};
export const ZLIST: ZType[] = ['shambler', 'runner', 'climber', 'leaper', 'brute'];
export const MAX_LIVE = 24, BREAK_S = 8;
const GRAVITY = 9.8, SPAWN_GAP = 0.35, LEAP_COOL = 2.5;

export function waveSize(wave: number, survivors: number): number {
  return Math.min(120, Math.round((4 + 3 * wave) * (0.6 + 0.4 * Math.min(survivors, 10))));
}

/** which zombies make up a wave of n: more of the special kinds as the waves go on */
export function waveMix(wave: number, n: number, rnd: () => number): ZType[] {
  const w: [ZType, number][] = [['shambler', 1]];
  if (wave >= 3) w.push(['runner', Math.min(0.5, 0.15 + 0.04 * (wave - 3))]);
  if (wave >= 4) w.push(['climber', Math.min(0.4, 0.12 + 0.03 * (wave - 4))]);
  if (wave >= 6) w.push(['leaper', Math.min(0.3, 0.1 + 0.03 * (wave - 6))]);
  if (wave >= 8) w.push(['brute', Math.min(0.12, 0.05 + 0.01 * (wave - 8))]);
  const total = w.reduce((a, [, x]) => a + x, 0);
  const out: ZType[] = [];
  for (let i = 0; i < n; i++) {
    let x = rnd() * total, t: ZType = 'shambler';
    for (const [k, p] of w) { if (x < p) { t = k; break; } x -= p; }
    out.push(t);
  }
  // every kind that has unlocked shows up at least once in a big enough wave
  let slot = n - 1;
  for (const [k] of w.slice(1)) if (!out.includes(k) && slot > 0) out[slot--] = k;
  return out;
}

export interface Zombie { id: number; type: ZType; pos: THREE.Vector3; vel: THREE.Vector3; yaw: number; hp: number }
export interface Target { id: string; pos: THREE.Vector3 }

interface ZState { climbing: boolean; leapCool: number; grounded: boolean; wallN: THREE.Vector3 }

const _d = new THREE.Vector3(), _c = new THREE.Vector3();

export class Horde {
  list: Zombie[] = [];
  pending: ZType[] = [];
  private st = new Map<number, ZState>();
  private nextId = 1;
  private spawnT = 0;
  private gateI = 0;

  constructor(private world: BoxWorld) {}

  queue(types: ZType[]) { this.pending.push(...types); }

  private state(z: Zombie): ZState {
    let s = this.st.get(z.id);
    if (!s) this.st.set(z.id, (s = { climbing: false, leapCool: 0.5, grounded: false, wallN: new THREE.Vector3() }));
    return s;
  }

  step(dt: number, targets: Target[], gates: THREE.Vector3[]) {
    // spawn from the gates while there is room
    this.spawnT -= dt;
    while (this.pending.length && this.list.length < MAX_LIVE && this.spawnT <= 0 && gates.length) {
      const type = this.pending.shift()!;
      const g = gates[this.gateI++ % gates.length];
      const r = ZTYPES[type].r;
      const jitter = new THREE.Vector3((this.nextId * 0.37) % 1 - 0.5, 0, (this.nextId * 0.61) % 1 - 0.5).multiplyScalar(2);
      this.list.push({ id: this.nextId++, type, pos: new THREE.Vector3(g.x, g.y + r, g.z).add(jitter), vel: new THREE.Vector3(), yaw: 0, hp: ZTYPES[type].hp });
      this.spawnT += SPAWN_GAP / Math.max(1, gates.length / 2);
    }
    if (this.spawnT < 0) this.spawnT = 0;
    for (const z of this.list) this.move(z, dt, targets);
    // keep apart from each other
    for (let i = 0; i < this.list.length; i++) for (let j = i + 1; j < this.list.length; j++) {
      const a = this.list[i], b = this.list[j];
      const min = ZTYPES[a.type].r + ZTYPES[b.type].r;
      _d.subVectors(a.pos, b.pos); _d.y = 0;
      const l = _d.length();
      if (l < min && l > 1e-6) {
        _d.multiplyScalar((min - l) / l * 0.5);
        a.pos.add(_d); b.pos.sub(_d);
      }
    }
  }

  private move(z: Zombie, dt: number, targets: Target[]) {
    const T = ZTYPES[z.type], s = this.state(z);
    s.leapCool = Math.max(0, s.leapCool - dt);
    let tgt: Target | null = null, best = Infinity;
    for (const t of targets) { const d = t.pos.distanceToSquared(z.pos); if (d < best) { best = d; tgt = t; } }
    const want = new THREE.Vector3();
    if (tgt) {
      want.subVectors(tgt.pos, z.pos); want.y = 0;
      const hd = want.length();
      if (hd > 0.05) { want.divideScalar(hd); z.yaw = Math.atan2(-want.x, -want.z); }
      else want.set(0, 0, 0);
      // leapers jump at close targets they can see
      if (T.leap && s.grounded && s.leapCool <= 0 && Math.sqrt(best) < T.leap && Math.sqrt(best) > 1.5) {
        const to = _c.subVectors(tgt.pos, z.pos);
        const dist = to.length();
        const hit = this.world.raycast(z.pos, to.clone().divideScalar(dist), dist);
        if (!hit) {
          const flat = Math.min(T.leap, hd * 2.2);
          z.vel.set(want.x * flat, 4 + Math.max(0, tgt.pos.y - z.pos.y) * 0.8, want.z * flat);
          s.leapCool = LEAP_COOL;
          s.grounded = false;
        }
      }
    }
    const higher = tgt ? tgt.pos.y > z.pos.y + 0.6 : false;
    if (s.climbing) {
      if (!higher || want.dot(s.wallN) > -0.3) s.climbing = false;
      else z.vel.set(-s.wallN.x * 1.5, T.climb, -s.wallN.z * 1.5);
    }
    if (!s.climbing) {
      const f = 1 - Math.exp(-(s.grounded ? 8 : 1) * dt);
      z.vel.x += (want.x * T.speed - z.vel.x) * f;
      z.vel.z += (want.z * T.speed - z.vel.z) * f;
      z.vel.y -= GRAVITY * dt;
    }
    const move = z.vel.clone().multiplyScalar(dt);
    const n = Math.max(1, Math.ceil(move.length() / (T.r * 0.5)));
    let ground = false, wall: THREE.Vector3 | null = null;
    for (let i = 0; i < n; i++) {
      z.pos.addScaledVector(move, 1 / n);
      _c.copy(z.pos);
      const hit = this.world.resolveSphere(z.pos, T.r);
      if (!hit) continue;
      const corr = _c.subVectors(z.pos, _c);
      const nrm = corr.lengthSq() > 1e-12 ? corr.normalize() : hit.normal;
      if (nrm.y > 0.6) ground = true;
      else if (Math.abs(nrm.y) < 0.6) wall = new THREE.Vector3(nrm.x, 0, nrm.z).normalize();
      const into = z.vel.dot(nrm);
      if (into < 0 && !(s.climbing && Math.abs(nrm.y) < 0.6)) z.vel.addScaledVector(nrm, -into);
    }
    s.grounded = ground;
    if (wall && !s.climbing && higher && want.dot(wall) < -0.4) { s.climbing = true; s.wallN.copy(wall); }
    if (s.climbing && wall) s.wallN.copy(wall);
    if (s.climbing && !wall && !ground) { s.climbing = false; z.vel.set(-s.wallN.x * 2.5, Math.max(z.vel.y, 1.5), -s.wallN.z * 2.5); }
  }

  hit(id: number, dmg: number, push: THREE.Vector3): 'hit' | 'burst' | 'gone' {
    const i = this.list.findIndex(z => z.id === id);
    if (i < 0) return 'gone';
    const z = this.list[i];
    z.hp -= dmg;
    const mass = z.type === 'brute' ? 0.3 : 1;
    z.vel.addScaledVector(push, mass);
    if (z.hp <= 0) { this.list.splice(i, 1); this.st.delete(id); return 'burst'; }
    return 'hit';
  }

  touching(p: THREE.Vector3, r: number): Zombie | null {
    for (const z of this.list) if (z.pos.distanceTo(p) < r + ZTYPES[z.type].r) return z;
    return null;
  }

  snapshot(): Zombie[] {
    return this.list.map(z => ({ id: z.id, type: z.type, pos: z.pos.clone(), vel: z.vel.clone(), yaw: z.yaw, hp: z.hp }));
  }

  static from(world: BoxWorld, snap: Zombie[], pending: ZType[]): Horde {
    const h = new Horde(world);
    h.list = snap.map(z => ({ id: z.id, type: z.type, pos: z.pos.clone(), vel: z.vel.clone(), yaw: z.yaw, hp: z.hp }));
    h.pending = pending.slice();
    h.nextId = snap.reduce((m, z) => Math.max(m, z.id), 0) + 1;
    return h;
  }

  /** ids handed out by a new host must not clash with the old host's */
  bumpIds(min: number) { this.nextId = Math.max(this.nextId, min); }
}
