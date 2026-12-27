import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { PlaneCollider } from './collider';
import { Grapple } from './grapple';
import { checkLine, nearest, Ride } from './zip';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const ceiling = { resolveSphere: () => null, raycast: (f: THREE.Vector3, d: THREE.Vector3, m: number) => { if (d.y <= 0) return null; const t = (20 - f.y) / d.y; return t < m ? { dist: t, normal: V(0, -1, 0) } : null; } };
const run = (fps: number) => {
  const g = new Grapple(), p = V(0, 1, 0), v = V(0, 0, 0), dt = 1 / fps; let top = 0;
  expect(g.fire(ceiling, p, V(0.3, 1, 0).normalize())).toBe(true);
  for (let i = 0; i < fps * 6; i++) { g.step(dt, p, v); v.y -= 9.8 * dt; p.addScaledVector(v, dt); top = Math.max(top, v.length()); }
  return { g, p, v, top };
};
describe('grapple', () => {
  for (const fps of [60, 72, 90]) it(`pulls you up to the hook and holds you there at ${fps} fps`, () => {
    const { g, p, v, top } = run(fps);
    expect(g.state).toBe('on'); expect(p.distanceTo(g.anchor)).toBeLessThan(2.4); expect(v.length()).toBeLessThan(3); expect(top).toBeLessThan(18);
  });
  it('comes back empty when nothing is in reach', () => {
    const g = new Grapple(); expect(g.fire(new PlaneCollider(), V(0, 1, 0), V(0, 1, 0))).toBe(false);
    for (let i = 0; i < 60; i++) g.step(1 / 60, V(0, 1, 0), V(0, 0, 0)); expect(g.state).toBe('idle');
  });
});
describe('zip lines', () => {
  const zip = { id: 'a', a: V(0, 12, 0), b: V(20, 6, 0), hue: 0 };
  it('carries you downhill to the end and lets go', () => {
    const p = V(1, 11, 0.3), v = V(0, 0, 0), r = new Ride(zip, p, V(-1, 0, 0), v); let on = true, n = 0;
    while (on && n++ < 1000) { on = r.step(1 / 72, p, v); if (on) p.addScaledVector(v, 1 / 72); }
    expect(n).toBeLessThan(400); expect(p.x).toBeGreaterThan(18); expect(nearest(zip, p).d).toBeLessThan(0.5); expect(p.y).toBeLessThan(6.6); // hanging from the bar
  });
  it('lets go when something blocks you', () => {
    const p = V(1, 11.7, 0), v = V(0, 0, 0), r = new Ride(zip, p, V(1, 0, 0), v); let n = 0;
    while (r.step(1 / 72, p, v) && n++ < 1000); expect(n).toBeLessThan(100);
  });
  it('refuses lines through solid things and tiny ones', () => {
    const g = new PlaneCollider(0);
    expect(checkLine(g, V(0, 3, 0), V(5, 4, 0))).toBeNull(); expect(checkLine(g, V(0, 3, 0), V(5, -3, 0))).toBeTruthy(); expect(checkLine(g, V(0, 3, 0), V(0.5, 3, 0))).toBeTruthy();
  });
});
