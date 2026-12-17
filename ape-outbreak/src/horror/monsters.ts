import * as THREE from 'three';
import type { Collider } from '../sim/collider';
import type { Area, MonsterKind, LevelDef } from './levels';

type V3 = THREE.Vector3;
/** the spec's monster numbers */
export const MON = {
  stretcher: { patrol: 2.2, chase: 5.5, investigate: 3.5, sight: 16 },
  gulper: { patrol: 1.5, chase: 4.5, investigate: 3, sight: 12 },
  still: { move: 7, cone: (35 * Math.PI) / 180 },
  flicker: { min: 8, max: 20, dmin: 0.3, dmax: 0.8 },
  leviathan: { swim: 9, perNoise: 10, near: 20, drain: 4, full: 100, reset: 40, warn: 2, radius: 15, dash: 40 },
  colossus: { walk: 3, min: 12, max: 18, warn: 2, lanes: 8 },
  hear: 25,
  stun: { hits: 3, window: 4, dur: 4, immune: 10 },
  /** horizontal reach: the 0.45 m touch plus the body's 0.4 m */
  reach: 0.85,
  headH: 1.4,
  lose: 4,
};

export type MState = 'patrol' | 'investigate' | 'chase' | 'stunned';
export interface Monster { id: number; kind: MonsterKind; pos: V3; vel: V3; yaw: number; state: MState; wp: number; stunT: number; hits: number[]; immuneT: number; target: string; heard: V3 | null; lostT: number }
export interface Seen { id: string; pos: V3; look: V3; free: boolean }
export type MEvent = { k: 'catch'; id: string; by: number } | { k: 'warn'; at: V3; kind: 'surge' | 'sweep' } | { k: 'surge'; at: V3; victims: string[] } | { k: 'sweep'; lane: number; victims: string[] } | { k: 'blackout'; dur: number };
export type MLevel = Pick<LevelDef, 'monsters'> & { area: Area };

const _d = new THREE.Vector3(), _c = new THREE.Vector3();

/** clear line between two points? */
function sees(world: Collider, from: V3, to: V3): boolean {
  _d.copy(to).sub(from);
  const len = _d.length();
  if (len < 1e-6) return true;
  const hit = world.raycast(from, _d.divideScalar(len), len);
  return !hit || hit.dist >= len - 0.3;
}

/** a free player is looking at the monster: within 35° of their view, in line of sight */
export function watched(m: Monster, seen: Seen[], world: Collider): boolean {
  _c.copy(m.pos).y += 1;
  return seen.some(p => {
    if (!p.free) return false;
    const to = _c.clone().sub(p.pos);
    if (to.length() < 0.01) return true;
    return to.angleTo(p.look) <= MON.still.cone && sees(world, p.pos, _c);
  });
}

/** the host's monster simulation for one level */
export class Monsters {
  list: Monster[];
  /** the Leviathan's notice meter, 0..100 */
  meter = 0;
  /** seconds of darkness left (the hospital's flicker) */
  blackout = 0;
  t = 0;
  private flickerIn: number;
  private sweepIn: number;
  private pending: { kind: 'surge' | 'sweep'; in: number; at: V3; lane: number } | null = null;
  private loud: { at: V3; loud: number; t: number }[] = [];
  private center: V3;

  constructor(private world: Collider, private level: MLevel, private rnd: () => number = Math.random) {
    this.list = level.monsters.map((d, id) => ({ id, kind: d.kind, pos: d.at.clone(), vel: new THREE.Vector3(), yaw: 0, state: 'patrol', wp: 1 % d.path.length, stunT: 0, hits: [], immuneT: 0, target: '', heard: null, lostT: 0 }));
    this.flickerIn = this.nextFlicker();
    this.sweepIn = this.nextSweep();
    this.center = level.area.min.clone().add(level.area.max).multiplyScalar(0.5);
  }

  private nextFlicker() { return MON.flicker.min + this.rnd() * (MON.flicker.max - MON.flicker.min); }
  private nextSweep() { return MON.colossus.min + this.rnd() * (MON.colossus.max - MON.colossus.min); }
  private has(k: MonsterKind) { return this.list.some(m => m.kind === k); }

  noise(at: V3, loud: number) {
    for (const m of this.list) {
      if (m.kind === 'leviathan') {
        if (this.pending) continue;
        this.meter = Math.min(MON.leviathan.full, this.meter + loud * MON.leviathan.perNoise * (m.pos.distanceTo(at) <= MON.leviathan.near ? 2 : 1));
        this.loud.push({ at: at.clone(), loud, t: this.t });
      } else if ((m.kind === 'stretcher' || m.kind === 'gulper') && (m.state === 'patrol' || m.state === 'investigate') && m.pos.distanceTo(at) <= loud * MON.hear) {
        m.state = 'investigate'; m.heard = at.clone(); m.lostT = 0;
      }
    }
  }

  hit(id: number, now = this.t): 'stun' | 'hit' | 'immune' {
    const m = this.list[id];
    if (!m || m.kind === 'leviathan' || m.kind === 'colossus' || now < m.immuneT) return 'immune';
    m.hits = m.hits.filter(h => now - h < MON.stun.window);
    m.hits.push(now);
    if (m.hits.length < MON.stun.hits) return 'hit';
    m.hits = [];
    m.state = 'stunned'; m.stunT = MON.stun.dur; m.target = '';
    m.immuneT = now + MON.stun.dur + MON.stun.immune;
    return 'stun';
  }

  step(dt: number, seen: Seen[]): MEvent[] {
    this.t += dt;
    const ev: MEvent[] = [];
    if (this.has('still')) {
      if (this.blackout > 0) this.blackout = Math.max(0, this.blackout - dt);
      this.flickerIn -= dt;
      if (this.flickerIn <= 0) {
        const dur = MON.flicker.dmin + this.rnd() * (MON.flicker.dmax - MON.flicker.dmin);
        this.blackout = dur; this.flickerIn = this.nextFlicker();
        ev.push({ k: 'blackout', dur });
      }
    }
    for (const m of this.list) {
      if (m.kind === 'leviathan') this.leviathan(m, dt, seen, ev);
      else if (m.kind === 'colossus') this.colossus(m, dt, seen, ev);
      else if (m.kind === 'still') this.still(m, dt, seen, ev);
      else this.hunter(m, dt, seen, ev);
    }
    return ev;
  }

  private path(m: Monster) { return this.level.monsters[m.id].path; }

  /** move toward a point at a speed; ground monsters slide around boxes */
  private move(m: Monster, to: V3, speed: number, dt: number, solid: boolean): number {
    _d.copy(to).sub(m.pos);
    const dist = _d.length();
    const step = Math.min(dist, speed * dt);
    if (dist > 1e-6) {
      _d.multiplyScalar(1 / dist);
      m.vel.copy(_d).multiplyScalar(speed);
      m.pos.addScaledVector(_d, step);
      if (Math.abs(_d.x) + Math.abs(_d.z) > 1e-6) m.yaw = Math.atan2(_d.x, _d.z);
    }
    if (solid) {
      _c.copy(m.pos).y += 0.6;
      if (this.world.resolveSphere(_c, 0.4)) m.pos.copy(_c).y -= 0.6;
    }
    return dist - step;
  }

  private patrol(m: Monster, speed: number, dt: number, solid: boolean) {
    const p = this.path(m);
    if (p.length < 2) return;
    if (this.move(m, p[m.wp], speed, dt, solid) < 0.3) m.wp = (m.wp + 1) % p.length;
  }

  private catches(m: Monster, seen: Seen[], ev: MEvent[]) {
    for (const p of seen) {
      if (!p.free) continue;
      const dx = p.pos.x - m.pos.x, dz = p.pos.z - m.pos.z;
      if (Math.hypot(dx, dz) <= MON.reach && Math.abs(p.pos.y - (m.pos.y + MON.headH)) < 1.6) {
        ev.push({ k: 'catch', id: p.id, by: m.id });
        m.state = 'patrol'; m.target = ''; m.heard = null;
        return;
      }
    }
  }

  /** the Stretcher and the Gulpers: patrol, hear, see, chase */
  private hunter(m: Monster, dt: number, seen: Seen[], ev: MEvent[]) {
    const S = m.kind === 'gulper' ? MON.gulper : MON.stretcher;
    if (m.state === 'stunned') {
      m.vel.set(0, 0, 0);
      m.stunT -= dt;
      if (m.stunT <= 0) { m.state = 'patrol'; m.stunT = 0; }
      return;
    }
    // sight: the nearest free player in range and line of sight
    _c.copy(m.pos).y += 1.6;
    let best: Seen | null = null, bd = S.sight;
    for (const p of seen) {
      if (!p.free) continue;
      const d = p.pos.distanceTo(_c);
      if (d <= bd && sees(this.world, _c, p.pos)) { best = p; bd = d; }
    }
    if (best) { m.state = 'chase'; m.target = best.id; m.heard = best.pos.clone(); m.lostT = 0; }
    else if (m.state === 'chase') {
      m.lostT += dt;
      if (m.lostT > MON.lose) { m.state = 'investigate'; m.target = ''; }
    }
    if (m.state === 'chase' && m.heard) {
      const to = m.heard.clone(); to.y -= MON.headH;
      to.y = m.pos.y + THREE.MathUtils.clamp(to.y - m.pos.y, -3 * dt, 3 * dt);
      // aim horizontally at the target; height follows slowly
      const flat = to.clone(); flat.y = m.pos.y;
      this.move(m, flat, S.chase, dt, true);
      m.pos.y = to.y;
    } else if (m.state === 'investigate' && m.heard) {
      const to = m.heard.clone(); to.y = m.pos.y;
      if (this.move(m, to, S.investigate, dt, true) < 0.5) { m.lostT += dt; if (m.lostT > 2) { m.state = 'patrol'; m.heard = null; m.lostT = 0; } }
    } else {
      m.state = 'patrol';
      this.patrol(m, S.patrol, dt, true);
    }
    this.catches(m, seen, ev);
  }

  /** the Still One: frozen while watched (unless the lights are out), else it rushes the nearest player */
  private still(m: Monster, dt: number, seen: Seen[], ev: MEvent[]) {
    if (m.state === 'stunned') {
      m.vel.set(0, 0, 0);
      m.stunT -= dt;
      if (m.stunT <= 0) { m.state = 'patrol'; m.stunT = 0; }
      return;
    }
    m.vel.set(0, 0, 0);
    if (this.blackout <= 0 && watched(m, seen, this.world)) return;
    let best: Seen | null = null, bd = Infinity;
    for (const p of seen) if (p.free) { const d = p.pos.distanceTo(m.pos); if (d < bd) { bd = d; best = p; } }
    if (!best) return;
    m.state = 'chase'; m.target = best.id;
    const to = best.pos.clone(); to.y = m.pos.y;
    this.move(m, to, MON.still.move, dt, true);
    this.catches(m, seen, ev);
  }

  private leviathan(m: Monster, dt: number, seen: Seen[], ev: MEvent[]) {
    const L = MON.leviathan;
    this.loud = this.loud.filter(n => this.t - n.t < 5);
    if (this.pending?.kind === 'surge') {
      // the head rushes up beside the loudest player, eye first
      this.move(m, this.pending.at.clone().add(new THREE.Vector3(0, -2, 12)), L.dash, dt, false);
      this.pending.in -= dt;
      if (this.pending.in <= 0) {
        const at = this.pending.at;
        ev.push({ k: 'surge', at, victims: seen.filter(p => p.free && p.pos.distanceTo(at) <= L.radius).map(p => p.id) });
        this.pending = null; this.meter = L.reset; this.loud = [];
        m.state = 'patrol'; m.heard = null;
      }
      return;
    }
    this.patrol(m, L.swim, dt, false);
    if (this.meter < L.full - 1e-9) this.meter = Math.max(0, this.meter - L.drain * dt);
    else {
      const top = this.loud.reduce((a, b) => (b.loud >= a.loud ? b : a), this.loud[0] || { at: m.pos.clone(), loud: 0, t: 0 });
      this.pending = { kind: 'surge', in: L.warn, at: top.at.clone(), lane: -1 };
      m.state = 'investigate'; m.heard = top.at.clone();
      ev.push({ k: 'warn', at: top.at.clone(), kind: 'surge' });
    }
  }

  /** which lane of the arena a point is in: wedges around the centre */
  lane(p: V3): number {
    const n = MON.colossus.lanes, a = Math.atan2(p.z - this.center.z, p.x - this.center.x);
    return ((Math.round(a / ((Math.PI * 2) / n)) % n) + n) % n;
  }

  private colossus(m: Monster, dt: number, seen: Seen[], ev: MEvent[]) {
    const C = MON.colossus;
    this.patrol(m, C.walk, dt, false);
    if (this.pending?.kind === 'sweep') {
      this.pending.in -= dt;
      if (this.pending.in <= 0) {
        const lane = this.pending.lane;
        ev.push({ k: 'sweep', lane, victims: seen.filter(p => p.free && this.lane(p.pos) === lane).map(p => p.id) });
        this.pending = null;
      }
      return;
    }
    this.sweepIn -= dt;
    if (this.sweepIn <= C.warn) {
      const lane = this.lane(m.pos), a = (lane / C.lanes) * Math.PI * 2;
      const at = this.center.clone().add(new THREE.Vector3(Math.cos(a) * 30, 0, Math.sin(a) * 30));
      at.y = this.level.area.floorY;
      this.pending = { kind: 'sweep', in: this.sweepIn, at, lane };
      this.sweepIn = this.nextSweep();
      ev.push({ k: 'warn', at, kind: 'sweep' });
    }
  }

  snapshot() {
    const r = (v: V3) => v.toArray().map(x => Math.round(x * 1000) / 1000);
    return {
      t: this.t, meter: this.meter, blackout: this.blackout, flickerIn: this.flickerIn, sweepIn: this.sweepIn,
      pending: this.pending && { ...this.pending, at: r(this.pending.at) },
      loud: this.loud.map(n => ({ at: r(n.at), loud: n.loud, t: n.t })),
      list: this.list.map(m => ({ id: m.id, kind: m.kind, pos: r(m.pos), vel: r(m.vel), yaw: m.yaw, state: m.state, wp: m.wp, stunT: m.stunT, hits: [...m.hits], immuneT: m.immuneT, target: m.target, heard: m.heard && r(m.heard), lostT: m.lostT })),
    };
  }

  static from(world: Collider, level: MLevel, s: ReturnType<Monsters['snapshot']>, rnd?: () => number): Monsters {
    const m = new Monsters(world, level, rnd);
    const v = (a: number[]) => new THREE.Vector3().fromArray(a);
    Object.assign(m, { t: s.t, meter: s.meter, blackout: s.blackout, flickerIn: s.flickerIn, sweepIn: s.sweepIn });
    m.pending = s.pending && { ...s.pending, at: v(s.pending.at) };
    m.loud = s.loud.map(n => ({ at: v(n.at), loud: n.loud, t: n.t }));
    m.list = s.list.map(x => ({ ...x, pos: v(x.pos), vel: v(x.vel), heard: x.heard && v(x.heard) }));
    return m;
  }
}
