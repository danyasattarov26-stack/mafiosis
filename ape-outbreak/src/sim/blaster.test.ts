import { test, expect } from 'vitest';
import * as THREE from 'three';
import { Blaster, shoot, BLAST } from './blaster';
import { BoxWorld } from './boxworld';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

test('holding for 1 s fires 6 shots', () => {
  const b = new Blaster();
  let n = 0;
  for (let i = 0; i < 60; i++) if (b.update(1 / 60, true)) n++;
  expect(Math.abs(n - BLAST.rate)).toBeLessThanOrEqual(1);
});

test('overheating drops the rate to 2 a second until heat < 0.5', () => {
  const b = new Blaster();
  let t = 0;
  while (b.heat < 1 && t < 10) { b.update(1 / 60, true); t += 1 / 60; }
  expect(b.heat).toBeGreaterThanOrEqual(1);
  expect(b.overheated).toBe(true);
  let n = 0;
  for (let i = 0; i < 60; i++) if (b.update(1 / 60, true)) n++;
  expect(Math.abs(n - BLAST.overheatRate)).toBeLessThanOrEqual(1);
  for (let i = 0; i < 600 && b.overheated; i++) b.update(1 / 60, false);
  expect(b.heat).toBeLessThan(0.5);
  expect(b.overheated).toBe(false);
});

test('shoot returns the nearest target on the ray', () => {
  const w = new BoxWorld([]);
  const hit = shoot(V(0, 1, 0), V(0, 0, -1), [{ id: 'far', pos: V(0, 1, -20), r: 0.5 }, { id: 'near', pos: V(0, 1, -8), r: 0.5 }, { id: 'off', pos: V(5, 1, -4), r: 0.5 }], w);
  expect(hit?.id).toBe('near');
  expect(hit!.dist).toBeCloseTo(7.5, 3);
});

test('a wall between the shooter and the target blocks the shot', () => {
  const w = new BoxWorld([{ min: V(-2, 0, -5), max: V(2, 5, -4), kind: 'building' }]);
  expect(shoot(V(0, 1, 0), V(0, 0, -1), [{ id: 'z', pos: V(0, 1, -8), r: 0.5 }], w)).toBeNull();
});

test('nothing is hit beyond 40 m', () => {
  const w = new BoxWorld([]);
  expect(shoot(V(0, 1, 0), V(0, 0, -1), [{ id: 'z', pos: V(0, 1, -41), r: 0.5 }], w)).toBeNull();
});
