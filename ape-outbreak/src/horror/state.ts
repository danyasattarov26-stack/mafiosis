import * as THREE from 'three';
import type { ObjDef } from './levels';

export type HPhase = 'lobby' | 'playing' | 'cleared' | 'failed';
export interface ObjState { done: boolean; progress: number; carrier: string; pos: THREE.Vector3 }
export type HEvent = { k: 'start'; level: number } | { k: 'obj'; i: number } | { k: 'open' } | { k: 'caught'; id: string } | { k: 'revived'; ids: string[] }
  | { k: 'cleared'; level: number; time: number } | { k: 'failed' } | { k: 'restart'; level: number } | { k: 'lobby' };
export interface HSnap { level: number; phase: HPhase; timer: number; clock: number; objs: { done: boolean; progress: number; carrier: string; pos: number[] }[]; caught: string[]; players: string[]; cleared: number[]; defs: { kind: string; at: number[]; socket?: number[] }[] }

export const HOLD_S = 3, FAIL_S = 6, CLEAR_S = 6, SOCKET_R = 1;

/** the horror level's rules; the room's host runs it */
export class HorrorState {
  level = 0;
  phase: HPhase = 'lobby';
  /** failed/cleared: seconds left; playing: seconds since the start */
  timer = 0;
  objs: ObjState[] = [];
  caught = new Set<string>();
  players = new Set<string>();
  cleared: number[] = [];
  private defs: ObjDef[] = [];

  addPlayer(id: string) {
    if (this.players.has(id)) return;
    this.players.add(id);
    if (this.phase === 'playing') this.caught.add(id);
  }

  removePlayer(id: string, at?: THREE.Vector3) {
    this.drop(id, at);
    this.players.delete(id);
    this.caught.delete(id);
  }

  private drop(id: string, at?: THREE.Vector3) {
    for (const o of this.objs) if (o.carrier === id) { o.carrier = ''; if (at) o.pos.copy(at); }
  }

  private free(id: string) { return this.phase === 'playing' && this.players.has(id) && !this.caught.has(id); }

  start(level: number, defs: ObjDef[]): HEvent[] {
    this.level = level;
    this.defs = defs;
    this.phase = 'playing';
    this.timer = 0;
    this.caught.clear();
    this.objs = defs.map(d => ({ done: false, progress: 0, carrier: '', pos: d.at.clone() }));
    return [{ k: 'start', level }];
  }

  exitOpen() { return this.phase === 'playing' && this.objs.length > 0 && this.objs.every(o => o.done); }

  private done(i: number): HEvent[] {
    const o = this.objs[i];
    if (o.done) return [];
    o.done = true; o.carrier = '';
    const ev: HEvent[] = [{ k: 'obj', i }];
    if (this.exitOpen()) ev.push({ k: 'open' });
    return ev;
  }

  press(i: number, by: string): HEvent[] {
    if (!this.free(by) || this.defs[i]?.kind !== 'button') return [];
    return this.done(i);
  }

  hold(i: number, by: string, dt: number): HEvent[] {
    if (!this.free(by) || this.defs[i]?.kind !== 'hold' || this.objs[i].done) return [];
    this.objs[i].progress = Math.min(HOLD_S, this.objs[i].progress + dt);
    return this.objs[i].progress >= HOLD_S - 1e-9 ? this.done(i) : [];
  }

  pickup(i: number, by: string): HEvent[] {
    const o = this.objs[i];
    if (!this.free(by) || this.defs[i]?.kind !== 'fuse' || !o || o.done || o.carrier) return [];
    if (this.objs.some(q => q.carrier === by)) return [];
    o.carrier = by;
    return [];
  }

  deliver(by: string, at: THREE.Vector3): HEvent[] {
    if (!this.free(by)) return [];
    const i = this.objs.findIndex(o => o.carrier === by);
    if (i < 0) return [];
    // any empty socket will do: fuses are interchangeable
    const d = this.defs[i];
    if (d.kind !== 'fuse') return [];
    const near = this.defs.some((q, j) => q.kind === 'fuse' && !this.objs[j].done && q.socket.distanceTo(at) <= SOCKET_R) || d.socket.distanceTo(at) <= SOCKET_R;
    return near ? this.done(i) : [];
  }

  catch(id: string, at?: THREE.Vector3): HEvent[] {
    if (!this.free(id)) return [];
    this.caught.add(id);
    this.drop(id, at);
    const ev: HEvent[] = [{ k: 'caught', id }];
    if ([...this.players].every(p => this.caught.has(p))) {
      this.phase = 'failed';
      this.timer = FAIL_S;
      ev.push({ k: 'failed' });
    }
    return ev;
  }

  revive(by: string): HEvent[] {
    if (!this.free(by) || this.caught.size === 0) return [];
    const ids = [...this.caught].sort();
    this.caught.clear();
    return [{ k: 'revived', ids }];
  }

  reachExit(by: string): HEvent[] {
    if (!this.free(by) || !this.exitOpen()) return [];
    const time = this.timer;
    this.phase = 'cleared';
    this.timer = CLEAR_S;
    if (!this.cleared.includes(this.level)) this.cleared.push(this.level);
    this.cleared.sort();
    return [{ k: 'cleared', level: this.level, time }];
  }

  step(dt: number): HEvent[] {
    if (this.phase === 'playing') { this.timer += dt; return []; }
    if (this.phase === 'lobby') return [];
    this.timer -= dt;
    if (this.timer > 0) return [];
    if (this.phase === 'failed') { this.start(this.level, this.defs); return [{ k: 'restart', level: this.level }]; }
    this.phase = 'lobby';
    this.timer = 0;
    this.objs = [];
    this.caught.clear();
    return [{ k: 'lobby' }];
  }

  snapshot(): HSnap {
    return {
      level: this.level, phase: this.phase, timer: Math.round(this.timer * 100) / 100, clock: 0,
      objs: this.objs.map(o => ({ done: o.done, progress: Math.round(o.progress * 100) / 100, carrier: o.carrier, pos: o.pos.toArray().map(v => Math.round(v * 100) / 100) })),
      caught: [...this.caught].sort(), players: [...this.players].sort(), cleared: [...this.cleared],
      defs: this.defs.map(d => ({ kind: d.kind, at: d.at.toArray(), socket: d.kind === 'fuse' ? d.socket.toArray() : undefined })),
    };
  }

  static from(s: HSnap): HorrorState {
    const h = new HorrorState();
    h.level = s.level; h.phase = s.phase; h.timer = s.timer;
    h.objs = s.objs.map(o => ({ done: o.done, progress: o.progress, carrier: o.carrier, pos: new THREE.Vector3().fromArray(o.pos) }));
    h.caught = new Set(s.caught); h.players = new Set(s.players); h.cleared = [...s.cleared];
    h.defs = s.defs.map(d => d.kind === 'fuse' ? { kind: 'fuse', at: new THREE.Vector3().fromArray(d.at), socket: new THREE.Vector3().fromArray(d.socket!) } : { kind: d.kind as 'button' | 'hold', at: new THREE.Vector3().fromArray(d.at) });
    return h;
  }
}

/** the levels you may start: level 1, and the one after each cleared level */
export function unlocked(cleared: number[]): number[] {
  const out = [1];
  for (let n = 2; n <= 4; n++) if (cleared.includes(n - 1)) out.push(n);
  return out;
}

export function horrorRoom(code: string): string {
  const c = String(code).toUpperCase();
  if (!/^[A-Z0-9]{1,8}$/.test(c)) throw new Error('bad room code');
  return 'ape-horror-' + c;
}

const CH = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
export function randomCode(rnd: () => number = Math.random): string {
  let s = '';
  for (let i = 0; i < 5; i++) s += CH[Math.floor(rnd() * CH.length) % CH.length];
  return s;
}
