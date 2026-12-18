import { describe, it, expect } from 'vitest';
import { existsSync } from 'node:fs';
import * as P from './game/progress';
import { ALL, VINES, VINE_ORDER, MODELS, voiceLines, chain, BY_KEY, WILD_ONLY, OLD_VINES, RETIRED } from './data/tree';

const SOUNDS = new Set(['bug', 'flutter', 'parrot', 'owl', 'ptero', 'snail', 'turtle', 'herb', 'giant', 'frog', 'small', 'croc', 'raptor', 'rex', 'bubble', 'sea']);

describe('the tree', () => {
  it('has two bugs and three long vines, each animal bigger than the last', () => {
    expect(chain(null).map(a => a.key)).toEqual(['ant', 'beetle']);
    for (const v of VINE_ORDER) {
      expect(VINES[v].length).toBeGreaterThanOrEqual(12);
      const road = chain(v);
      for (let i = 1; i < road.length; i++) expect(road[i].len, road[i].key).toBeGreaterThan(road[i - 1].len * 1.04);
    }
    const keys = [...ALL, ...WILD_ONLY].map(a => a.key);
    expect(new Set(keys).size).toBe(keys.length);
  });
  it('has lots of different-looking dinosaurs', () => {
    const looks = new Set([...ALL, ...WILD_ONLY].map(a => a.model + (a.look ? ':' + JSON.stringify(a.look) : '')));
    expect(looks.size).toBeGreaterThanOrEqual(36);
    const models = new Set([...ALL, ...WILD_ONLY].filter(a => a.len > 1.5 && a.move !== 'swim').map(a => a.model));
    expect(models.size).toBeGreaterThanOrEqual(18);
  });
  it('real sizes: a triceratops is as long as a bus, not a turtle', () => {
    const p = P.fresh(); P.pick(p, 'plant');
    expect(P.become(p, 'triceratops')).toBe(false);
    p.seen.push('triceratops', 'turtle'); P.become(p, 'triceratops');
    const trike = P.sizeOf(p); P.become(p, 'turtle');
    expect(trike).toBeGreaterThan(8); expect(trike / P.sizeOf(p)).toBeGreaterThan(8);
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
  it('moves first-version saves onto the new vines by animal', () => {
    for (const v of VINE_ORDER) OLD_VINES[v].forEach((key, i) => {
      const p = P.load({ v: 1, vine: v, stage: i + 2, grow: 1, food: 3, seen: ['ant', key] });
      const want = BY_KEY[key] && chain(v).some(a => a.key === key) ? key : null;
      if (want) expect(P.current(p).key).toBe(want);
      else expect(P.current(p).len, key).toBeGreaterThanOrEqual(Math.min(BY_KEY[key]?.len ?? RETIRED[key], chain(v).at(-1)!.len));
      expect(p.v).toBe(2);
    });
  });
  it('a save on an animal that has left the island lands on the next one up', () => {
    for (const [key, len] of Object.entries(RETIRED)) for (const v of VINE_ORDER) {
      const p = P.load({ v: 2, key, vine: v, stage: 7, grow: 1, food: 2, seen: ['ant', 'beetle', key] });
      expect(P.current(p).len, key + ' on ' + v).toBeGreaterThanOrEqual(Math.min(len, chain(v).at(-1)!.len));
      expect(p.seen).not.toContain(key);
    }
  });
  it('a bite hurts only on normal and hard, and never takes an animal away', () => {
    const p = P.fresh(); P.pick(p, 'omni'); p.grow = 1; p.food = 1;
    expect(P.hurt(p, 3)).toBe('none');
    p.level = 'normal'; expect(P.hurt(p, 3)).toBe('ouch'); expect(p.grow).toBe(1); expect(p.food).toBe(0);
    p.level = 'hard'; p.food = 1; expect(P.hurt(p, 3)).toBe('shrink'); expect(p.grow).toBe(0);
    expect(P.hurt(p, 99)).toBe('ouch'); expect(p.grow).toBe(0); expect(P.current(p).key).toBe('frog');
  });
});

describe('the island', async () => {
  const W = await import('./game/world');
  const C = await import('./game/caves');
  it('starts him on dry land, with the caves on dry, level ground', () => {
    expect(W.passable(W.SPAWN.x, W.SPAWN.y, 'land', 0.02)).toBe(true);
    for (const c of C.CAVES) {
      expect(c.floor, `${c.x},${c.z}`).toBeGreaterThan(1);
      expect(W.height(c.x, c.z)).toBeCloseTo(c.floor, 1);
      // a small animal walks right through; something far too big can't get in; the rock beside the tunnel is solid
      expect(W.passable(c.x, c.z, 'land', Math.min(0.5, c.w))).toBe(true);
      expect(W.passable(c.x, c.z, 'land', c.H * 3)).toBe(false);
      const [x, z] = [c.x - (c.w + c.thick * 0.5) * c.s, c.z + (c.w + c.thick * 0.5) * c.c];
      expect(W.passable(x, z, 'land', 0.1)).toBe(false);
    }
  });
  it('has water for every sea animal: the pond and river for little ones, the open sea for giants', () => {
    expect(W.passable(W.POND.x, W.POND.y, 'sea', 0.25)).toBe(true);
    expect(W.passable(W.LAGOON.x, W.LAGOON.y, 'sea', 17)).toBe(true);
    for (const a of VINES.sea) if (a.aquatic) {
      let found = false;
      for (let k = 0; k < 64 && !found; k++) { const t = k / 64 * Math.PI * 2; found = W.passable(Math.cos(t) * 700, Math.sin(t) * 700, 'sea', a.len); }
      expect(found, a.key).toBe(true);
    }
    // no one walks on the sea, and sea animals don't come out on land
    expect(W.passable(700, 0, 'land', 1)).toBe(false);
    expect(W.passable(W.SPAWN.x, W.SPAWN.y, 'sea', 0.25)).toBe(false);
  });
});
