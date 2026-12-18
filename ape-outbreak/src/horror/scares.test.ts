import { test, expect } from 'vitest';
import * as THREE from 'three';
import { ScareZones } from './scares';
import { buildLevel } from './levels';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

test('a scare zone fires once when entered, and not again until reset', () => {
  const z = new ScareZones([{ at: V(10, 0, 0), r: 2, kind: 'slam' }, { at: V(30, 0, 0), r: 3, kind: 'face' }]);
  expect(z.check(V(0, 1, 0))).toEqual([]);
  expect(z.check(V(9, 1, 0)).map(s => s.kind)).toEqual(['slam']);
  expect(z.check(V(10, 1, 0))).toEqual([]);
  expect(z.check(V(28, 1, 1)).map(s => s.kind)).toEqual(['face']);
  z.reset();
  expect(z.check(V(10.5, 1, 0)).map(s => s.kind)).toEqual(['slam']);
});

test('a zone is a cylinder: 3 m of height counts, 6 m above does not', () => {
  const z = new ScareZones([{ at: V(0, 40, 0), r: 2, kind: 'eye' }]);
  expect(z.check(V(0, 47, 0))).toEqual([]);
  expect(z.check(V(1, 42.5, 0)).length).toBe(1);
});

test('every level has 3 to 5 scares', () => {
  for (const n of [1, 2, 3, 4] as const) {
    const l = buildLevel(n);
    expect(l.scares.length, l.name).toBeGreaterThanOrEqual(3);
    expect(l.scares.length, l.name).toBeLessThanOrEqual(5);
  }
});
