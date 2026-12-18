import { test, expect } from 'vitest';
import * as THREE from 'three';
import { Horde, MAX_LIVE, ZTYPES } from './zombies';
import { BoxWorld } from './boxworld';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const DT = 1 / 30;
const gates = [V(0, 0, 0)];

test('a shambler closes distance on open ground at about 2.2 m/s', () => {
  const h = new Horde(new BoxWorld([]));
  h.queue(['shambler']);
  const tgt = [{ id: 'p', pos: V(30, 1, 0) }];
  h.step(DT, tgt, gates);
  const z = h.list[0];
  for (let i = 0; i < 30; i++) h.step(DT, tgt, gates); // settle and get up to speed
  const d0 = z.pos.distanceTo(tgt[0].pos);
  for (let i = 0; i < 60; i++) h.step(DT, tgt, gates);
  const closed = d0 - z.pos.distanceTo(tgt[0].pos);
  expect(Math.abs(closed - 2 * ZTYPES.shambler.speed)).toBeLessThan(0.4);
});

test('a climber reaches a target on a 12 m roof within 10 s', () => {
  const h = new Horde(new BoxWorld([{ min: V(5, 0, -5), max: V(15, 12, 5), kind: 'building' }]));
  h.queue(['climber']);
  const tgt = [{ id: 'p', pos: V(10, 12.8, 0) }];
  let best = Infinity;
  for (let i = 0; i < 300; i++) { h.step(DT, tgt, gates); best = Math.min(best, h.list[0].pos.distanceTo(tgt[0].pos)); }
  expect(best).toBeLessThan(1.5);
});

test('live zombies never exceed MAX_LIVE', () => {
  const h = new Horde(new BoxWorld([]));
  h.queue(new Array(100).fill('shambler'));
  const tgt = [{ id: 'p', pos: V(50, 1, 0) }];
  let most = 0;
  for (let i = 0; i < 600; i++) { h.step(DT, tgt, [V(0, 0, 0), V(0, 0, 20)]); most = Math.max(most, h.list.length); }
  expect(most).toBe(MAX_LIVE);
  expect(h.list.length + h.pending.length).toBe(100);
});

test('hit to hp 0 bursts and removes the zombie', () => {
  const h = new Horde(new BoxWorld([]));
  h.queue(['runner']);
  h.step(DT, [{ id: 'p', pos: V(10, 1, 0) }], gates);
  const id = h.list[0].id;
  expect(h.hit(id, 1, V(1, 0, 0))).toBe('hit');
  expect(h.hit(id, 1, V(1, 0, 0))).toBe('burst');
  expect(h.list.length).toBe(0);
  expect(h.hit(id, 1, V(1, 0, 0))).toBe('gone');
});

test('Horde.from resumes a snapshot with the same ids, hp and pending queue', () => {
  const w = new BoxWorld([]);
  const h = new Horde(w);
  h.queue(['shambler', 'runner', 'brute', 'shambler']);
  for (let i = 0; i < 60; i++) h.step(DT, [{ id: 'p', pos: V(10, 1, 0) }], gates);
  h.hit(h.list[0].id, 1, V(0, 0, 0));
  const snap = h.snapshot();
  const h2 = Horde.from(w, snap, h.pending.slice());
  expect(h2.list.map(z => [z.id, z.type, z.hp])).toEqual(h.list.map(z => [z.id, z.type, z.hp]));
  expect(h2.pending).toEqual(h.pending);
  h2.queue(['shambler']);
  for (let i = 0; i < 60; i++) h2.step(DT, [{ id: 'p', pos: V(10, 1, 0) }], gates);
  const ids = h2.list.map(z => z.id);
  expect(new Set(ids).size).toBe(ids.length);
  snap[0].pos.x = 999;
  expect(h2.list[0].pos.x).not.toBe(999);
});

test('a leaper within 9 m and in line of sight jumps', () => {
  const h = new Horde(new BoxWorld([]));
  h.queue(['leaper']);
  const far = [{ id: 'p', pos: V(30, 1, 0) }];
  for (let i = 0; i < 15; i++) h.step(DT, far, gates);
  const z = h.list[0];
  expect(z.vel.y).toBeLessThan(1);
  const near = [{ id: 'p', pos: z.pos.clone().add(V(6, 0.5, 0)) }];
  let jumped = false;
  for (let i = 0; i < 10; i++) { h.step(DT, near, gates); if (z.vel.y > 2) jumped = true; }
  expect(jumped).toBe(true);
});
