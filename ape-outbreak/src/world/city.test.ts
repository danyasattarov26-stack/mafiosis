import { test, expect } from 'vitest';
import * as THREE from 'three';
import { buildCity, needsRespawn } from './city';
import { BoxWorld } from '../sim/boxworld';

test('buildCity is deterministic', () => {
  expect(buildCity(1)).toEqual(buildCity(1));
});

test('at least 30 buildings of 4 to 8 storeys inside the fence', () => {
  const c = buildCity(1);
  const b = c.boxes.filter(x => x.kind === 'building');
  expect(b.length).toBeGreaterThanOrEqual(30);
  for (const x of b) {
    const h = x.max.y - x.min.y;
    expect(h).toBeGreaterThanOrEqual(12 - 1e-6);
    expect(h).toBeLessThanOrEqual(24 + 1e-6);
    expect(Math.abs(h / 3 - Math.round(h / 3))).toBeLessThan(1e-6);
    expect(Math.max(Math.abs(x.min.x), Math.abs(x.max.x), Math.abs(x.min.z), Math.abs(x.max.z))).toBeLessThanOrEqual(100);
  }
});

test('spawn rooftop is high and clear', () => {
  const c = buildCity(1);
  expect(c.spawn.y).toBeGreaterThanOrEqual(12);
  const roof = c.boxes.find(b => b.kind === 'building' && c.spawn.x > b.min.x && c.spawn.x < b.max.x && c.spawn.z > b.min.z && c.spawn.z < b.max.z && Math.abs(b.max.y - c.spawn.y) < 0.01);
  expect(roof).toBeTruthy();
  for (const b of c.boxes) {
    if (b === roof) continue;
    const q = c.spawn.clone().clamp(b.min, b.max);
    expect(q.distanceTo(c.spawn)).toBeGreaterThan(6);
  }
});

test('at least 6 rooftop gaps between 2 and 5 m', () => {
  const b = buildCity(1).boxes.filter(x => x.kind === 'building');
  let gaps = 0;
  for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) {
    const A = b[i], B = b[j];
    const gx = Math.max(B.min.x - A.max.x, A.min.x - B.max.x), gz = Math.max(B.min.z - A.max.z, A.min.z - B.max.z);
    const ox = Math.min(A.max.x, B.max.x) - Math.max(A.min.x, B.min.x), oz = Math.min(A.max.z, B.max.z) - Math.max(A.min.z, B.min.z);
    if ((gx >= 2 && gx <= 5 && oz > 2) || (gz >= 2 && gz <= 5 && ox > 2)) gaps++;
  }
  expect(gaps).toBeGreaterThanOrEqual(6);
});

test('at least 4 zombie gates at street level', () => {
  const c = buildCity(1);
  const w = new BoxWorld(c.boxes, 0, c.bounds);
  expect(c.zombieGates.length).toBeGreaterThanOrEqual(4);
  for (const g of c.zombieGates) {
    expect(g.y).toBe(0);
    expect(w.inside(new THREE.Vector3(g.x, 0.5, g.z))).toBe(false);
  }
});

test('needsRespawn after being stuck for over 1 s', () => {
  const c = buildCity(1);
  const w = new BoxWorld(c.boxes, 0, c.bounds);
  expect(needsRespawn(w, c.spawn, 1.1)).toBe(true);
  expect(needsRespawn(w, c.spawn, 0.5)).toBe(false);
  expect(needsRespawn(w, new THREE.Vector3(0, -20, 0), 0)).toBe(true);
});
