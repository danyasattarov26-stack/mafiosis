import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { readState, readToy, readZip } from '../net/online';
import { FlatMover } from '../player/flat';
import type { Collider } from './collider';
import { Grapple } from './grapple';
import { Locomotion } from './locomotion';
import { BIG, clampSize, sizeName, SMALL } from './scale';
import { Ride } from './zip';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
/** a floor at 0 and a ceiling at 20 */
const hall: Collider = {
  resolveSphere(c, r) { if (c.y < r) { const depth = r - c.y; c.y = r; return { normal: V(0, 1, 0), depth }; } if (c.y > 20 - r) { const depth = c.y - 20 + r; c.y = 20 - r; return { normal: V(0, -1, 0), depth }; } return null; },
  raycast(from, dir, max) { const t = dir.y < 0 ? -from.y / dir.y : dir.y > 0 ? (20 - from.y) / dir.y : Infinity; return t >= 0 && t <= max ? { dist: t, normal: V(0, dir.y < 0 ? 1 : -1, 0) } : null; },
};
const SIZES = [SMALL, 0.3, 1, BIG];

describe('sizes', () => {
  it('reads well and stays between 0.01x and 0.5x', () => { expect([0.08, 0.4, 1, 4].map(sizeName)).toEqual(['0.01x', '0.05x', '0.125x', '0.5x']); expect(clampSize(0.0001)).toBe(SMALL); expect(clampSize(99)).toBe(BIG); });
  it.each(SIZES)('stands, falls and jumps in the headset at %f', s => {
    const L = new Locomotion(hall, V(0, 0, 0)); L.fitHeight(1.6); L.resize(s, V(0, L.clearance, 0));
    const head = V(0, 1.6 * s, 0), hands: [THREE.Vector3, THREE.Vector3] = [V(-0.3, 1.3, 0).multiplyScalar(s), V(0.3, 1.3, 0).multiplyScalar(s)];
    L.teleport(V(0, 2 * s, 0)); for (let i = 0; i < 300; i++) L.step(1 / 60, head, hands);
    expect(L.grounded).toBe(true); expect(L.head.y).toBeCloseTo(L.clearance, 1); expect(L.head.y / s).toBeGreaterThan(0.5); expect(L.head.y / s).toBeLessThan(1.7);
  });
  it('keeps the feet in place when resizing', () => {
    const L = new Locomotion(hall, V(0, 0, 0)); L.fitHeight(1.6); const head = V(0.2, 1.6, 0.1), hands: [THREE.Vector3, THREE.Vector3] = [V(-0.3, 1.3, 0), V(0.3, 1.3, 0)];
    for (let i = 0; i < 200; i++) L.step(1 / 60, head, hands); const x = L.head.x;
    let s = 1; for (let i = 0; i < 60; i++) { s *= 0.96; L.resize(s, L.head); L.step(1 / 60, head.clone().multiplyScalar(s), [hands[0].clone().multiplyScalar(s), hands[1].clone().multiplyScalar(s)]); }
    expect(L.head.x).toBeCloseTo(x, 2); expect(L.head.y).toBeCloseTo(L.clearance, 1);
  });
  it.each(SIZES)('walks and jumps on a screen at %f', s => {
    const f = new FlatMover(hall, V(0, 1, 0)); f.resize(s); const inp = { move: { x: 0, y: 0 }, yaw: 0, pitch: 0, jump: false } as any; for (let i = 0; i < 200; i++) f.step(1 / 60, inp);
    expect(f.pos.y).toBeCloseTo(f.r, 2); inp.jump = true; let top = 0; for (let i = 0; i < 60; i++) { f.step(1 / 60, inp); inp.jump = false; top = Math.max(top, f.pos.y - f.r); } expect(top / s).toBeGreaterThan(0.6); expect(top).toBeLessThan(8);
  });
  it.each(SIZES)('grapples up to the ceiling at %f', s => {
    const g = new Grapple(), p = V(0, 1, 0), v = V(0, 0, 0); expect(g.fire(hall, p, V(0, 1, 0))).toBe(true);
    for (let i = 0; i < 1800; i++) { g.step(1 / 60, p, v, s); p.addScaledVector(v, 1 / 60); } expect(p.y).toBeGreaterThan(20 - 5 * Math.max(1, s)); expect(Number.isFinite(v.length())).toBe(true);
  });
  it.each(SIZES)('rides down a line at %f', s => {
    const r = new Ride({ id: 'a', a: V(0, 10, 0), b: V(20, 5, 0), hue: 0, k: s }, V(4, 9, 0), V(1, 0, 0), V(0, 0, 0), s); expect(r).toBeTruthy();
  });
});
describe('toy messages', () => {
  it('takes good ones and nothing else', () => {
    const t = { id: 'ab12', m: 'buggy', k: 0.5, by: 'x', v: 3 }, s = { id: 'ab12', n: 2, p: [1, 2, 3], q: [0, 0, 0, 1], v: [0, 0, 0], w: [0, 0, 0], s: 0, u: 0 };
    expect(readToy(t)).toEqual(t); expect(readState(s)).toEqual(s);
    for (const bad of [null, {}, { ...t, m: 'constructor' }, { ...t, m: '__proto__' }, { ...t, k: 50 }, { ...t, k: NaN }, { ...t, id: 'A B' }, { ...t, by: 5 }]) expect(readToy(bad)).toBeNull();
    for (const bad of [null, { ...s, p: [1, 2] }, { ...s, p: [1, NaN, 2] }, { ...s, q: [0, 0, 0, 0] }, { ...s, n: 1.5 }, { ...s, n: 1e9 }]) expect(readState(bad)).toBeNull();
    const z = readZip({ id: 'z', a: [0, 5, 0], b: [9, 3, 0], hue: 5, k: 900 }); expect(z?.k).toBe(1);
  });
});
