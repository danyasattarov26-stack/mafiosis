import { test, expect } from 'vitest';
import * as THREE from 'three';
import { BoxWorld, Box } from './boxworld';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const box = (a: THREE.Vector3, b: THREE.Vector3): Box => ({ min: a, max: b, kind: 'building' });

test('a sphere overlapping a box face is pushed out along the shallowest axis', () => {
  const w = new BoxWorld([box(V(0, 0, 0), V(2, 2, 2))]);
  const c = V(1, 1, 2.1);
  const hit = w.resolveSphere(c, 0.25);
  expect(hit).not.toBeNull();
  expect(c.z).toBeCloseTo(2.25, 5);
  expect(c.x).toBeCloseTo(1, 5);
  expect(hit!.normal.z).toBeCloseTo(1, 5);
  const deep = V(1, 1, 1.9);
  w.resolveSphere(deep, 0.25);
  expect(deep.z).toBeCloseTo(2.25, 5);
});

test('a sphere on the ground is lifted to its radius', () => {
  const w = new BoxWorld([]);
  const c = V(5, 0.1, 5);
  w.resolveSphere(c, 0.25);
  expect(c.y).toBeCloseTo(0.25, 6);
});

test('raycasts hit a box near face at the right distance and miss past max', () => {
  const w = new BoxWorld([box(V(10, 0, -1), V(12, 5, 1))]);
  const h = w.raycast(V(0, 1, 0), V(1, 0, 0), 40);
  expect(h).not.toBeNull();
  expect(h!.dist).toBeCloseTo(10, 5);
  expect(h!.normal.x).toBeCloseTo(-1, 5);
  expect(w.raycast(V(0, 1, 0), V(1, 0, 0), 9)).toBeNull();
});

test('outOfBounds past the fence or below y = -10', () => {
  const w = new BoxWorld([]);
  expect(w.outOfBounds(V(101, 1, 0))).toBe(true);
  expect(w.outOfBounds(V(0, -11, 0))).toBe(true);
  expect(w.outOfBounds(V(50, 3, -50))).toBe(false);
});
