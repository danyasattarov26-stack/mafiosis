import { BREAK_S } from './zombies';

export type Phase = 'break' | 'wave' | 'over';
export const OVER_S = 10, INFECTED_SPEED = 1.15;
export type RoundEvent = { k: 'waveStart'; wave: number } | { k: 'waveClear'; wave: number } | { k: 'infected'; id: string } | { k: 'over'; wave: number; last: string } | { k: 'reset' };
export interface RoundState { wave: number; phase: Phase; timer: number; infected: string[]; known?: string[] }

/** waves, infection and the end of a round; the host runs it */
export class Round {
  wave = 1;
  phase: Phase = 'break';
  /** break and over: seconds left; wave: seconds since it started */
  timer = BREAK_S;
  players = new Map<string, { infected: boolean; since: number; infectedAt?: number }>();
  lastSurvivor = '';
  private clock = 0;
  /** players a snapshot says are infected, applied when they are added */
  private pendingInfected = new Set<string>();
  private known = new Set<string>();

  addPlayer(id: string) {
    if (this.players.has(id)) return;
    const fresh = this.phase === 'break' && this.wave === 1;
    let infected = this.pendingInfected.has(id) ? true : this.known.has(id) ? false : !fresh;
    if (this.phase === 'over') infected = true;
    this.pendingInfected.delete(id);
    this.known.add(id);
    this.players.set(id, { infected, since: this.clock, infectedAt: infected ? this.clock : undefined });
  }

  removePlayer(id: string) {
    const p = this.players.get(id);
    if (p && !p.infected) this.lastSurvivor = id;
    this.players.delete(id);
  }

  infect(id: string): RoundEvent | null {
    const p = this.players.get(id);
    if (!p || p.infected || this.phase === 'over') return null;
    p.infected = true;
    p.infectedAt = this.clock;
    this.lastSurvivor = id;
    return { k: 'infected', id };
  }

  survivors(): string[] { return [...this.players].filter(([, p]) => !p.infected).map(([id]) => id); }

  step(dt: number, live: number, pending: number): RoundEvent[] {
    this.clock += dt;
    const ev: RoundEvent[] = [];
    if (this.phase !== 'over' && this.players.size > 0 && this.survivors().length === 0) {
      this.phase = 'over';
      this.timer = OVER_S;
      ev.push({ k: 'over', wave: this.wave, last: this.lastSurvivor });
      return ev;
    }
    if (this.phase === 'break') {
      this.timer -= dt;
      if (this.timer <= 0) { this.phase = 'wave'; this.timer = 0; ev.push({ k: 'waveStart', wave: this.wave }); }
    } else if (this.phase === 'wave') {
      this.timer += dt;
      if (this.timer > 1 && live + pending === 0) {
        ev.push({ k: 'waveClear', wave: this.wave });
        this.wave++;
        this.phase = 'break';
        this.timer = BREAK_S;
      }
    } else {
      this.timer -= dt;
      if (this.timer <= 0) {
        this.wave = 1;
        this.phase = 'break';
        this.timer = BREAK_S;
        for (const p of this.players.values()) { p.infected = false; p.infectedAt = undefined; }
        ev.push({ k: 'reset' });
      }
    }
    return ev;
  }

  state(): RoundState {
    const infected = [...this.players].filter(([, p]) => p.infected).map(([id]) => id);
    for (const id of this.pendingInfected) if (!infected.includes(id)) infected.push(id);
    const known = [...new Set([...this.known, ...this.players.keys()])].sort();
    return { wave: this.wave, phase: this.phase, timer: Math.round(this.timer * 100) / 100, infected: infected.sort(), known };
  }

  static from(s: RoundState): Round {
    const r = new Round();
    r.wave = s.wave; r.phase = s.phase; r.timer = s.timer;
    for (const id of s.infected) r.pendingInfected.add(id);
    for (const id of s.known || []) r.known.add(id);
    return r;
  }
}
