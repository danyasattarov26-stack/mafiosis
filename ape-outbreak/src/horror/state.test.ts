import { test, expect } from 'vitest';
import * as THREE from 'three';
import { HorrorState, unlocked, horrorRoom, randomCode, CLEAR_S, FAIL_S } from './state';
import type { ObjDef } from './levels';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const defs: ObjDef[] = [{ kind: 'button', at: V(0, 1, 0) }, { kind: 'hold', at: V(5, 1, 0) }, { kind: 'fuse', at: V(10, 0, 0), socket: V(20, 1, 0) }];
function playing(ids = ['a', 'b']) { const s = new HorrorState(); for (const id of ids) s.addPlayer(id); s.start(1, defs); return s; }
const kinds = (ev: { k: string }[]) => ev.map(e => e.k);

test('a button press marks it done', () => {
  const s = playing();
  expect(kinds(s.press(0, 'a'))).toContain('obj');
  expect(s.objs[0].done).toBe(true);
});

test('a hold needs 3 s in total', () => {
  const s = playing();
  for (let i = 0; i < 29; i++) s.hold(1, 'a', 0.1);
  expect(s.objs[1].done).toBe(false);
  s.hold(1, 'a', 0.15);
  expect(s.objs[1].done).toBe(true);
});

test('a fuse counts only when delivered within 1 m of its socket', () => {
  const s = playing();
  s.pickup(2, 'a');
  expect(s.objs[2].carrier).toBe('a');
  s.deliver('a', V(18, 1, 0));
  expect(s.objs[2].done).toBe(false);
  s.deliver('a', V(20.5, 1, 0));
  expect(s.objs[2].done).toBe(true);
  expect(s.objs[2].carrier).toBe('');
});

test('the exit opens only when all three are done', () => {
  const s = playing();
  s.press(0, 'a'); s.hold(1, 'a', 3.1);
  expect(s.exitOpen()).toBe(false);
  s.pickup(2, 'b');
  const ev = s.deliver('b', V(20, 1, 0));
  expect(kinds(ev)).toContain('open');
  expect(s.exitOpen()).toBe(true);
});

test('catching a carrier drops the fuse where they were', () => {
  const s = playing();
  s.pickup(2, 'a');
  s.catch('a', V(14, 0, 3));
  expect(s.objs[2].carrier).toBe('');
  expect(s.objs[2].pos.distanceTo(V(14, 0, 3))).toBeLessThan(0.01);
});

test('caught players cannot press, pick up or revive; a free player revives everyone', () => {
  const s = playing(['a', 'b', 'c']);
  s.catch('a'); s.catch('b');
  expect(s.press(0, 'a')).toEqual([]);
  expect(s.objs[0].done).toBe(false);
  s.pickup(2, 'a');
  expect(s.objs[2].carrier).toBe('');
  expect(s.revive('b')).toEqual([]);
  const ev = s.revive('c');
  expect(ev).toEqual([{ k: 'revived', ids: ['a', 'b'] }]);
  expect(s.caught.size).toBe(0);
});

test('catching the last free player fails the level; it restarts after 6 s with objectives reset', () => {
  const s = playing();
  s.press(0, 'b');
  s.catch('a');
  const ev = s.catch('b');
  expect(kinds(ev)).toEqual(['caught', 'failed']);
  expect(s.phase).toBe('failed');
  expect(kinds(s.step(FAIL_S - 0.1))).toEqual([]);
  const r = s.step(0.2);
  expect(r[0]).toEqual({ k: 'restart', level: 1 });
  expect(s.phase).toBe('playing');
  expect(s.objs[0].done).toBe(false);
  expect(s.caught.size).toBe(0);
});

test('two players caught in the same step give one failure', () => {
  const s = playing();
  const ev = [...s.catch('a'), ...s.catch('b'), ...s.catch('b')];
  expect(kinds(ev).filter(k => k === 'failed').length).toBe(1);
});

test('reaching the open exit clears the level with the time; 6 s later back to the lobby', () => {
  const s = playing();
  s.step(12.5);
  expect(s.reachExit('a')).toEqual([]);
  s.press(0, 'a'); s.hold(1, 'a', 3); s.pickup(2, 'a'); s.deliver('a', V(20, 1, 0));
  const ev = s.reachExit('a');
  expect(ev[0].k).toBe('cleared');
  expect((ev[0] as any).time).toBeCloseTo(12.5, 1);
  expect(s.cleared).toContain(1);
  expect(kinds(s.step(CLEAR_S + 0.1))).toEqual(['lobby']);
  expect(s.phase).toBe('lobby');
});

test('a player joining mid-level starts caged; a carrier leaving drops the fuse', () => {
  const s = playing();
  s.addPlayer('late');
  expect(s.caught.has('late')).toBe(true);
  s.pickup(2, 'a');
  s.removePlayer('a', V(3, 0, 3));
  expect(s.objs[2].carrier).toBe('');
  expect(s.objs[2].pos.x).toBeCloseTo(3);
});

test('snapshot round trip keeps every field', () => {
  const s = playing(['a', 'b', 'c']);
  s.press(0, 'a'); s.hold(1, 'b', 1.2); s.pickup(2, 'c'); s.catch('b'); s.step(4);
  const r = HorrorState.from(JSON.parse(JSON.stringify(s.snapshot())));
  expect(r.snapshot()).toEqual(s.snapshot());
  expect(r.objs[2].carrier).toBe('c');
  expect(r.caught.has('b')).toBe(true);
});

test('unlocks, room names and codes', () => {
  expect(unlocked([])).toEqual([1]);
  expect(unlocked([1, 2])).toEqual([1, 2, 3]);
  expect(unlocked([1, 2, 3, 4])).toEqual([1, 2, 3, 4]);
  expect(horrorRoom('ab1')).toBe('ape-horror-AB1');
  expect(() => horrorRoom('no way')).toThrow();
  let i = 0; const r = () => (i++ % 36) / 36;
  expect(randomCode(r)).toMatch(/^[A-Z0-9]{5}$/);
});
