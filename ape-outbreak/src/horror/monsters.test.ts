import { test, expect } from 'vitest';
import * as THREE from 'three';
import { BoxWorld, Box } from '../sim/boxworld';
import { Monsters, MON, watched, Seen, MLevel } from './monsters';
import type { MonsterKind } from './levels';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const area = { id: 'l1' as const, min: V(-100, -1, -100), max: V(100, 80, 100), spawn: V(0, 0, 0), floorY: 0, dark: true, fog: ['#000', 1, 2] as [string, number, number] };
function lvl(kind: MonsterKind, at = V(0, 0, 0), path = [V(0, 0, 0), V(40, 0, 0)]): MLevel { return { area, monsters: [{ kind, at, path }] }; }
const open = (boxes: Box[] = []) => new BoxWorld(boxes, 0, 4000);
const player = (id: string, pos: THREE.Vector3, look = V(0, 0, -1), free = true): Seen => ({ id, pos, look, free });
const run = (m: Monsters, s: number, seen: Seen[] = [], dt = 0.05) => { const ev = []; for (let t = 0; t < s - 1e-9; t += dt) ev.push(...m.step(dt, seen)); return ev; };
const rnd = () => 0.5;

test('the stretcher patrols its path at no more than 2.2 m/s', () => {
  const m = new Monsters(open(), lvl('stretcher'), rnd);
  run(m, 5);
  expect(m.list[0].state).toBe('patrol');
  expect(m.list[0].pos.x).toBeGreaterThan(9);
  expect(m.list[0].pos.x).toBeLessThanOrEqual(2.2 * 5 + 0.01);
});

test('the stretcher sees a free player 10 m away and chases at 5.5 m/s', () => {
  const m = new Monsters(open(), lvl('stretcher', V(0, 0, 0), [V(0, 0, 0), V(0, 0, -40)]), rnd);
  const p = player('a', V(10, 1.5, 0));
  run(m, 0.1, [p]);
  expect(m.list[0].state).toBe('chase');
  expect(m.list[0].target).toBe('a');
  const x0 = m.list[0].pos.x;
  run(m, 1, [p]);
  expect(m.list[0].pos.x - x0).toBeGreaterThan(5);
  expect(m.list[0].pos.x - x0).toBeLessThanOrEqual(MON.stretcher.chase + 0.01);
});

test('the stretcher does not see through a box, and ignores caught players', () => {
  const m = new Monsters(open([{ min: V(4, 0, -3), max: V(5, 4, 3), kind: 'wall' }]), lvl('stretcher', V(0, 0, 0), [V(0, 0, 0), V(0, 0, -40)]), rnd);
  run(m, 0.5, [player('a', V(10, 1.5, 0))]);
  expect(m.list[0].state).toBe('patrol');
  const m2 = new Monsters(open(), lvl('stretcher', V(0, 0, 0), [V(0, 0, 0), V(0, 0, -40)]), rnd);
  run(m2, 0.5, [player('a', V(10, 1.5, 0), V(0, 0, -1), false)]);
  expect(m2.list[0].state).toBe('patrol');
});

test('a noise of loudness 1 at 20 m brings it to investigate; at 30 m it does not', () => {
  const m = new Monsters(open(), lvl('stretcher'), rnd);
  m.noise(V(0, 0, 20), 1);
  expect(m.list[0].state).toBe('investigate');
  expect(m.list[0].heard!.z).toBe(20);
  const m2 = new Monsters(open(), lvl('stretcher'), rnd);
  m2.noise(V(0, 0, 30), 1);
  expect(m2.list[0].state).toBe('patrol');
});

test('reaching a player gives catch', () => {
  const m = new Monsters(open(), lvl('stretcher', V(0, 0, 0), [V(0, 0, 0), V(0, 0, -40)]), rnd);
  const ev = run(m, 3, [player('a', V(6, 1.5, 0))]);
  expect(ev).toContainEqual({ k: 'catch', id: 'a', by: 0 });
});

test('3 hits within 4 s stun for 4 s without moving; then 10 s of immunity', () => {
  const m = new Monsters(open(), lvl('stretcher'), rnd);
  expect(m.hit(0, 0)).toBe('hit');
  expect(m.hit(0, 1)).toBe('hit');
  expect(m.hit(0, 2)).toBe('stun');
  const at = m.list[0].pos.clone();
  run(m, 3.9);
  expect(m.list[0].state).toBe('stunned');
  expect(m.list[0].pos.distanceTo(at)).toBe(0);
  run(m, 0.2);
  expect(m.list[0].state).not.toBe('stunned');
  expect(m.hit(0, 10)).toBe('immune');
  expect(m.hit(0, 15.9)).toBe('immune');
  expect(m.hit(0, 16.5)).toBe('hit');
});

test('hits spread over more than 4 s do not stun', () => {
  const m = new Monsters(open(), lvl('stretcher'), rnd);
  m.hit(0, 0); m.hit(0, 2.5);
  expect(m.hit(0, 4.6)).toBe('hit');
});

test('the still one does not move while watched, and moves when nobody looks', () => {
  const m = new Monsters(open(), lvl('still', V(10, 0, 0), [V(10, 0, 0)]), () => 0.99);
  const looking = player('a', V(0, 1.5, 0), V(1, 0, 0));
  run(m, 1, [looking]);
  expect(m.list[0].pos.x).toBeCloseTo(10);
  const away = player('a', V(0, 1.5, 0), V(-1, 0, 0));
  run(m, 0.5, [away]);
  expect(m.list[0].pos.x).toBeLessThan(10 - 3);
});

test('looking 40° away counts as not watched; 30° counts as watched', () => {
  const m = new Monsters(open(), lvl('still', V(10, 0, 0), [V(10, 0, 0)]), rnd);
  const at = (deg: number) => { const r = (deg * Math.PI) / 180; return player('a', V(0, 1, 0), V(Math.cos(r), 0, Math.sin(r))); };
  expect(watched(m.list[0], [at(30)], open())).toBe(true);
  expect(watched(m.list[0], [at(40)], open())).toBe(false);
  expect(watched(m.list[0], [at(0)], open([{ min: V(4, 0, -3), max: V(5, 4, 3), kind: 'wall' }]))).toBe(false);
});

test('the still one moves in a blackout even while watched', () => {
  const m = new Monsters(open(), lvl('still', V(10, 0, 0), [V(10, 0, 0)]), () => 0);
  const looking = player('a', V(0, 1.5, 0), V(1, 0, 0));
  const ev = run(m, MON.flicker.min + 0.2, [looking]);
  expect(ev.some(e => e.k === 'blackout')).toBe(true);
  expect(m.list[0].pos.x).toBeLessThan(10);
});

test('the leviathan meter fills with noise, doubles near the head, and drains at 4/s', () => {
  const m = new Monsters(open(), lvl('leviathan', V(0, 20, 0), [V(0, 20, 0), V(300, 20, 0)]), rnd);
  m.noise(V(0, 40, 60), 1);
  expect(m.meter).toBeCloseTo(MON.leviathan.perNoise);
  m.noise(V(5, 22, 0), 1);
  expect(m.meter).toBeCloseTo(MON.leviathan.perNoise * 3);
  const before = m.meter;
  run(m, 1);
  expect(m.meter).toBeCloseTo(before - 4, 1);
});

test('a full meter warns, then surges 2 s later on the loudest spot, then resets to 40', () => {
  const m = new Monsters(open(), lvl('leviathan', V(0, 20, 0), [V(0, 20, 0), V(300, 20, 0)]), rnd);
  for (let i = 0; i < 6; i++) m.noise(V(-100, 40, 50), 0.5);
  m.noise(V(-150, 40, 0), 7);
  const seen = [player('near', V(-145, 41, 5)), player('far', V(-100, 41, 50)), player('caught', V(-150, 41, 0), V(0, 0, -1), false)];
  const ev = run(m, 0.1, seen);
  const warn = ev.find(e => e.k === 'warn') as any;
  expect(warn.kind).toBe('surge');
  expect(warn.at.x).toBe(-150);
  expect(run(m, 1.8, seen).some(e => e.k === 'surge')).toBe(false);
  const surge = run(m, 0.2, seen).find(e => e.k === 'surge') as any;
  expect(surge.victims).toEqual(['near']);
  expect(m.meter).toBeGreaterThan(39); expect(m.meter).toBeLessThanOrEqual(40);
});

test('the colossus warns 2 s before each sweep, 12–18 s apart, catching free players in the lane', () => {
  const m = new Monsters(open(), lvl('colossus', V(68, 0, 0), [V(68, 0, 0), V(0, 0, 68), V(-68, 0, 0), V(0, 0, -68)]), rnd);
  const seen = [player('in', V(30, 1, 2)), player('out', V(-30, 1, 0)), player('caged', V(31, 1, 0), V(0, 0, -1), false)];
  const ev: any[] = [];
  let t = 0;
  for (; t < 40; t += 0.05) for (const e of m.step(0.05, seen)) ev.push({ ...e, t });
  const warns = ev.filter(e => e.k === 'warn'), sweeps = ev.filter(e => e.k === 'sweep');
  expect(sweeps.length).toBeGreaterThanOrEqual(2);
  expect(sweeps[0].t - warns[0].t).toBeCloseTo(2, 1);
  const gap = sweeps[1].t - sweeps[0].t;
  expect(gap).toBeGreaterThanOrEqual(12); expect(gap).toBeLessThanOrEqual(18.1);
  const first = sweeps[0];
  // the lane is where the colossus stood when it warned; anyone free in it is caught
  expect(first.victims).not.toContain('caged');
  expect(first.victims.includes('in') !== first.victims.includes('out') || first.victims.length === 0).toBe(true);
});

test('the colossus sweep lane holds the player standing on its side', () => {
  const m = new Monsters(open(), lvl('colossus', V(68, 0, 0), [V(68, 0, 0), V(68, 0, 0.01)]), rnd);
  const seen = [player('in', V(30, 1, 2)), player('out', V(-30, 1, 0))];
  const ev = run(m, 20, seen).filter(e => e.k === 'sweep') as any[];
  expect(ev[0].victims).toEqual(['in']);
});

test('the leviathan and colossus cannot be stunned', () => {
  const m = new Monsters(open(), lvl('colossus', V(68, 0, 0)), rnd);
  expect(m.hit(0, 0)).toBe('immune');
});

test('snapshot round trip keeps positions, states and timers', () => {
  const m = new Monsters(open(), { area, monsters: [lvl('stretcher').monsters[0], lvl('leviathan', V(0, 20, 0)).monsters[0]] }, rnd);
  run(m, 2, [player('a', V(8, 1.5, 0))]);
  m.noise(V(0, 20, 5), 1); m.hit(0, m.t);
  const snap = JSON.parse(JSON.stringify(m.snapshot()));
  const r = Monsters.from(open(), { area, monsters: [lvl('stretcher').monsters[0], lvl('leviathan', V(0, 20, 0)).monsters[0]] }, snap, rnd);
  expect(r.snapshot()).toEqual(m.snapshot());
  expect(r.list[0].state).toBe(m.list[0].state);
  expect(r.meter).toBeCloseTo(m.meter);
});
