import { test, expect } from 'vitest';
import * as THREE from 'three';
import { Locomotion, LOCO } from './locomotion';
import { PlaneCollider, Collider, Hit } from './collider';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const DT = 1 / 72;
// a crouched gorilla: head 0.9 m above the rig origin, so the hands reach the ground
const HEAD = V(0, 0.9, 0);

/** ground plane plus one thin wall at x in [3, 3.3] */
class WallStub implements Collider {
  ground = new PlaneCollider(0);
  resolveSphere(c: THREE.Vector3, r: number): Hit | null {
    let hit = this.ground.resolveSphere(c, r);
    const minX = 3, maxX = 3.3;
    if (c.x + r > minX && c.x - r < maxX && c.y < 10) {
      const left = c.x + r - minX, right = maxX - (c.x - r);
      if (left < right) { c.x -= left; hit = { normal: V(-1, 0, 0), depth: left }; }
      else { c.x += right; hit = { normal: V(1, 0, 0), depth: right }; }
    }
    return hit;
  }
  raycast() { return null; }
}

test('hands resting on the ground hold the body still', () => {
  const l = new Locomotion(new PlaneCollider(0), V(0, 0, 0));
  const start = l.origin.clone();
  for (let i = 0; i < 72; i++) l.step(DT, HEAD, [V(-0.3, 0, -0.3), V(0.3, 0, -0.3)]);
  expect(l.origin.distanceTo(start)).toBeLessThan(0.001);
});

test('pushing a touching hand down lifts the body by the same amount', () => {
  const l = new Locomotion(new PlaneCollider(0), V(0, 0, 0));
  l.step(DT, HEAD, [V(-0.3, 0, -0.3), V(0.3, 1.0, -0.3)]);
  const y0 = l.origin.y;
  for (let i = 1; i <= 10; i++) l.step(DT, HEAD, [V(-0.3, -0.02 * i, -0.3), V(0.3, 1.0, -0.3)]);
  expect(l.origin.y - y0).toBeCloseTo(0.2, 1);
  expect(Math.abs(l.origin.y - y0 - 0.2)).toBeLessThan(0.01);
});

test('a slap backwards then release flings forward', () => {
  const l = new Locomotion(new PlaneCollider(0), V(0, 0, 0));
  const up = V(0.3, 1.2, -0.3);
  l.step(DT, HEAD, [V(-0.3, 0, -0.3), up]);
  for (let i = 1; i <= 4; i++) l.step(DT, HEAD, [V(-0.3, 0, -0.3 + 0.1 * i), up]);
  l.step(DT, HEAD, [V(-0.3, 1, 0.1), up]);
  expect(l.vel.z).toBeLessThan(-2);
  expect(l.vel.length()).toBeLessThanOrEqual(8.5 + 1e-6);
});

test('fling speed is capped at maxSpeed * speedMul', () => {
  const l = new Locomotion(new PlaneCollider(0), V(0, 0, 0));
  const up = V(0.3, 1.2, -0.3);
  l.step(DT, HEAD, [V(-0.3, 0, -1), up]);
  l.step(DT, HEAD, [V(-0.3, 0, 0.4), up]);
  l.step(DT, HEAD, [V(-0.3, 1.2, 0.4), up]);
  expect(l.vel.length()).toBeLessThanOrEqual(LOCO.maxSpeed + 1e-6);
});

test('a hand never ends further than maxArm from the head', () => {
  const l = new Locomotion(new PlaneCollider(0), V(0, 0, 0));
  l.step(DT, HEAD, [V(5, 0.9, 0), V(0.3, 1.2, -0.3)]);
  expect(l.hands[0].distanceTo(l.head)).toBeLessThanOrEqual(1.4 + 1e-6);
});

test('with no hand touching, the body falls and lands on the ground', () => {
  const l = new Locomotion(new PlaneCollider(0), V(0, 3, 0));
  let minHead = Infinity;
  for (let i = 0; i < 72 * 3; i++) {
    l.step(DT, HEAD, [V(-0.3, 1.5, -0.3), V(0.3, 1.5, -0.3)]);
    minHead = Math.min(minHead, l.head.y);
  }
  // body sphere (r 0.3, 0.55 below the head) rests on the ground: head at 0.85
  expect(Math.abs(l.head.y - 0.85)).toBeLessThan(0.05);
  expect(minHead).toBeGreaterThanOrEqual(0.85 - 0.05);
});

test('a fling at maxSpeed into a 0.3 m wall does not pass through', () => {
  const l = new Locomotion(new WallStub(), V(0, 0, 0));
  l.vel.set(LOCO.maxSpeed, 0, 0);
  for (let i = 0; i < 10; i++) l.step(0.1, HEAD, [V(-0.3, 1.5, -0.3), V(0.3, 1.5, -0.3)]);
  expect(l.head.x).toBeLessThan(3);
  expect(l.origin.x).toBeLessThan(3);
});
