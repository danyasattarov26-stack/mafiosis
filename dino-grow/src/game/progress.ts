/*
  How he grows. Pure logic (no drawing), so it can be tested.
  Every animal has three sizes (baby, young, big). Each size needs a number of bites.
  A full big animal turns into the next one; a full beetle asks which vine; a full last animal is the top.
*/
import { chain, vineOf, BY_KEY, ALL, VINE_ORDER, OLD_VINES, BUGS, RETIRED, type Vine } from '../data/tree';

export const SIZES = 3;
/** how hard the island is: easy (nothing hurts), normal (meat-eaters chase and bite), hard (they hunt; a bite can shrink you) */
export type Level = 'easy' | 'normal' | 'hard';
export const LEVELS: Level[] = ['easy', 'normal', 'hard'];

export interface Progress {
  v: 2;
  /** the animal he is (kept with the stage so saves survive new animals on the vines) */
  key: string;
  level: Level;
  vine: Vine | null;
  /** index along the road (0 = ant) */
  stage: number;
  /** 0, 1 or 2 */
  grow: number;
  /** bites so far in this size */
  food: number;
  /** every animal he has been */
  seen: string[];
  /** vines he finished */
  done: Vine[];
  /** he reached the top of his current vine and is just playing */
  top: boolean;
  /** time spent playing (s), for the grown-ups */
  played: number;
}

export function fresh(): Progress {
  return { v: 2, key: 'ant', level: 'easy', vine: null, stage: 0, grow: 0, food: 0, seen: ['ant'], done: [], top: false, played: 0 };
}

/** step number along the road: 0 for a baby ant */
export const stepOf = (p: Pick<Progress, 'stage' | 'grow'>) => p.stage * SIZES + p.grow;
/** real body length (metres) of his animal at this size; the fraction is how full the ring is */
export function lenOf(p: Pick<Progress, 'vine' | 'stage' | 'grow'>, frac = 0): number {
  const road = chain(p.vine), a = road[p.stage], prev = road[p.stage - 1];
  const a0 = Math.max(prev ? prev.len * 1.04 : a.len * 0.5, a.len * 0.35);
  const t = Math.min(1, (p.grow + frac * 0.6) / (SIZES - 1 + 0.6));
  return a0 * Math.pow(a.len / a0, t);
}
export const sizeOf = (p: Progress) => lenOf(p, p.top ? 1 : Math.min(1, p.food / need(p)));
const LEVEL_NEED: Record<Level, number> = { easy: 0.7, normal: 1, hard: 1.2 };
/** bites needed for this size: a little more each time */
export function need(p: Pick<Progress, 'stage' | 'grow'> & { level?: Level }): number {
  return Math.max(4, Math.round((8 + stepOf(p) * 0.4) * LEVEL_NEED[p.level ?? 'easy']));
}

export const current = (p: Progress) => chain(p.vine)[p.stage];
export const next = (p: Progress) => chain(p.vine)[p.stage + 1] ?? null;
export const lastStage = (p: Progress) => chain(p.vine).length - 1;
/** at the beetle and full: time to pick a vine */
export const mustPick = (p: Progress) => p.vine === null && p.stage === 1 && p.grow === SIZES - 1 && p.food >= need(p);

export type Event = 'none' | 'bite' | 'grow' | 'evolve' | 'pick' | 'top';

/** a bite of food (worth may be more than 1 for big treats); answers what happened */
export function eat(p: Progress, worth = 1): Event {
  if (p.top) return 'none';
  if (mustPick(p)) return 'pick';
  p.food += worth;
  if (p.food < need(p)) return 'bite';
  if (p.grow < SIZES - 1) { p.grow++; p.food = 0; return 'grow'; }
  // a full big animal
  if (p.vine === null && p.stage === 1) { p.food = need(p); return 'pick'; }
  if (p.stage >= lastStage(p)) {
    p.top = true; p.food = need(p);
    if (p.vine && !p.done.includes(p.vine)) p.done.push(p.vine);
    return 'top';
  }
  p.stage++; p.grow = 0; p.food = 0;
  const k = current(p).key; p.key = k; if (!p.seen.includes(k)) p.seen.push(k);
  return 'evolve';
}

/** a bite from a meat-eater (normal and hard): he loses food; on hard an empty ring shrinks him a size, never an animal */
export function hurt(p: Progress, bites: number): 'none' | 'ouch' | 'shrink' {
  if (p.level === 'easy' || p.top && p.level !== 'hard') return 'none';
  if (p.top) { p.top = false; p.food = need(p); }
  p.food -= bites;
  if (p.food >= 0) return 'ouch';
  if (p.level === 'hard' && p.grow > 0) { p.grow--; p.food = Math.round(need(p) * 0.5); return 'shrink'; }
  p.food = 0; return 'ouch';
}

/** he picked a vine at the full beetle */
export function pick(p: Progress, vine: Vine) {
  p.vine = vine; p.stage = 2; p.grow = 0; p.food = 0; p.top = false;
  const k = current(p).key; p.key = k; if (!p.seen.includes(k)) p.seen.push(k);
}

/** play as an animal he has been before (from the dino book) */
export function become(p: Progress, key: string): boolean {
  if (!p.seen.includes(key) || !BY_KEY[key]) return false;
  const v = vineOf(key);
  const road = chain(v), i = road.findIndex(a => a.key === key);
  p.vine = v; p.stage = i; p.grow = SIZES - 1; p.food = 0; p.key = key;
  p.top = v !== null && i === road.length - 1;
  if (p.top) p.food = need(p);
  return true;
}

/** a vine he may pick: the first time any; after that, any (finished ones too, to play them again) */
export const vineOpen = (_p: Progress, _v: Vine) => true;
/** all three done */
export const allDone = (p: Progress) => VINE_ORDER.every(v => p.done.includes(v));

/** read a save from any version, fixing what's odd */
export function load(raw: unknown): Progress {
  const f = fresh();
  if (!raw || typeof raw !== 'object') return f;
  const r = raw as Partial<Progress> & { v?: number };
  const vine = VINE_ORDER.includes(r.vine as Vine) ? r.vine as Vine : null;
  const road = chain(vine);
  // which animal: by its key (version 2), else by its place on the old vines (version 1)
  let stage = Math.floor(Number(r.stage) || 0);
  const oldRoad = vine ? [...BUGS.map(a => a.key), ...OLD_VINES[vine]] : BUGS.map(a => a.key);
  const key = r.v === 2 && typeof r.key === 'string' ? r.key : oldRoad[Math.max(0, Math.min(oldRoad.length - 1, stage))];
  let at = road.findIndex(a => a.key === key);
  // an animal that has left the vine: the next one up in size
  const was = BY_KEY[key]?.len ?? RETIRED[key];
  if (at < 0 && was && vine) { const up = road.findIndex(a => a.len >= was); at = up < 0 ? road.length - 1 : Math.max(2, up); }
  if (at >= 0) stage = at;
  stage = Math.max(0, Math.min(road.length - 1, stage));
  const p: Progress = {
    v: 2, key: '', level: LEVELS.includes(r.level as Level) ? r.level as Level : 'easy',
    vine, stage: vine ? Math.max(2, stage) : Math.min(stage, 1),
    grow: Math.max(0, Math.min(SIZES - 1, Math.floor(Number(r.grow) || 0))),
    food: Math.max(0, Number(r.food) || 0),
    seen: Array.isArray(r.seen) ? r.seen.filter(k => typeof k === 'string' && BY_KEY[k]) : [],
    done: Array.isArray(r.done) ? r.done.filter(v => VINE_ORDER.includes(v as Vine)) as Vine[] : [],
    top: !!r.top, played: Number(r.played) || 0,
  };
  // a save that was at the top of an old vine stays at the top of the new one
  if (p.top && vine) p.stage = road.length - 1;
  if (!p.seen.includes('ant')) p.seen.unshift('ant');
  const k = current(p).key; p.key = k; if (!p.seen.includes(k)) p.seen.push(k);
  p.food = Math.min(p.food, need(p));
  return p;
}

export const allKeys = () => ALL.map(a => a.key);
