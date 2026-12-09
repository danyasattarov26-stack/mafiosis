import { describe, it, expect } from 'vitest';
import { existsSync } from 'node:fs';
import * as P from './game/progress';
import { ALL, VINES, VINE_ORDER, MODELS, voiceLines, chain, BY_KEY } from './data/tree';

const SOUNDS = new Set(['bug', 'flutter', 'parrot', 'owl', 'ptero', 'snail', 'turtle', 'herb', 'giant', 'frog', 'small', 'croc', 'raptor', 'rex']);

describe('the tree', () => {
  it('has two bugs and three vines of twelve', () => {
    expect(chain(null).map(a => a.key)).toEqual(['ant', 'beetle']);
    for (const v of VINE_ORDER) expect(VINES[v]).toHaveLength(12);
    expect(new Set(ALL.map(a => a.key)).size).toBe(ALL.length);
  });
  it('gives every animal a model file, a known sound, a name, a fact and voice lines', () => {
    const lines = voiceLines();
    for (const a of ALL) {
      expect(MODELS[a.model], a.key).toBeTruthy();
      expect(existsSync(`public/models/${a.model}.glb`), a.model).toBe(true);
      expect(SOUNDS.has(a.sound), a.key + ' ' + a.sound).toBe(true);
      for (const k of ['name-', 'as-', 'fact-']) expect(lines[k + a.key], k + a.key).toBeTruthy();
    }
  });
});

describe('growing', () => {
  it('ant → beetle → asks for a vine', () => {
    const p = P.fresh();
    let ev: P.Event = 'none', n = 0;
    while (ev !== 'evolve' && n++ < 1000) ev = P.eat(p);
    expect(P.current(p).key).toBe('beetle');
    while (ev !== 'pick' && n++ < 2000) ev = P.eat(p);
    expect(P.mustPick(p)).toBe(true);
    expect(P.eat(p)).toBe('pick'); // still waiting
    P.pick(p, 'plant');
    expect(P.current(p).key).toBe('snail');
    expect(p.seen).toContain('snail');
  });
  it('only ever grows, and reaches the top of a vine', () => {
    const p = P.fresh(); P.pick(p, 'omni');
    let last = P.sizeOf(p), ev: P.Event = 'none', n = 0;
    while (ev !== 'top' && n++ < 20000) { ev = P.eat(p); const s = P.sizeOf(p); expect(s).toBeGreaterThanOrEqual(last - 1e-9); last = s; }
    expect(ev).toBe('top');
    expect(P.current(p).key).toBe('kingrex');
    expect(p.done).toEqual(['omni']);
    expect(P.eat(p)).toBe('none');
  });
  it('takes a long time: hundreds of bites per vine', () => {
    const p = P.fresh(); P.pick(p, 'fly');
    let n = 0; while (P.eat(p) !== 'top') n++;
    expect(n).toBeGreaterThan(400);
  });
  it('all three vines done', () => {
    const p = P.fresh();
    for (const v of VINE_ORDER) { P.pick(p, v); while (P.eat(p) !== 'top'); }
    expect(P.allDone(p)).toBe(true);
  });
  it('can become any animal it has been', () => {
    const p = P.fresh(); P.pick(p, 'omni'); for (let i = 0; i < 200; i++) P.eat(p);
    expect(P.become(p, 'frog')).toBe(true);
    expect(P.current(p).key).toBe('frog');
    expect(P.become(p, 'kingrex')).toBe(false);
  });
});

describe('saves', () => {
  it('loads junk as a fresh start', () => {
    for (const raw of [null, 5, 'x', {}, { stage: 'a' }]) expect(P.current(P.load(raw)).key).toBe('ant');
  });
  it('round-trips and fixes odd values', () => {
    const p = P.fresh(); P.pick(p, 'fly'); for (let i = 0; i < 100; i++) P.eat(p);
    expect(P.load(JSON.parse(JSON.stringify(p)))).toEqual(p);
    const odd = P.load({ vine: 'fly', stage: 99, grow: 7, food: -3, seen: ['nope', 'owl'], done: ['plant', 'x'] });
    expect(P.current(odd).key).toBe('skyking');
    expect(odd.grow).toBe(2); expect(odd.food).toBe(0); expect(odd.done).toEqual(['plant']);
    expect(odd.seen).toContain('ant'); expect(odd.seen).toContain('skyking'); expect(odd.seen).not.toContain('nope');
    expect(BY_KEY[P.current(P.load({ vine: 'bad', stage: 5 })).key].key).toBe('beetle');
  });
});
