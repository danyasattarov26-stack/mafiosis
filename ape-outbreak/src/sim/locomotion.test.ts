import { test, expect } from 'vitest';
import * as THREE from 'three';
import { Locomotion, LOCO, nextStanding } from './locomotion';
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

/** a relaxed, upright player of eye height h walking: arms swing on an arc round the shoulder */
function walkSpeed(l: Locomotion, h: number): number {
  const arm = 0.4 * h, sh = 0.82 * h;
  for (let i = 0; i < 144; i++) l.step(DT, V(0, h, 0), [V(-0.2, sh - arm + 0.2, 0), V(0.2, sh - arm + 0.2, 0)]);
  const z0 = l.head.z;
  for (let f = 0; f < 72 * 4; f++) {
    const t = f * DT;
    const hand = (side: number, ph: number) => {
      const p = (t / 0.5 + ph) % 1;
      const a = p < 0.5 ? -0.6 + 2.4 * p : 0.6 - 2.4 * (p - 0.5);
      const r = p < 0.5 ? arm : arm - 0.15;
      return V(side * 0.2, sh - r * Math.cos(a), -0.1 + r * Math.sin(a));
    };
    l.step(DT, V(0, h, 0), [hand(-1, 0), hand(1, 0.5)]);
  }
  return (z0 - l.head.z) / 4;
}

test('a short player (eyes 1.25 m up) reaches the ground and walks once fitted to their height', () => {
  const l = new Locomotion(new PlaneCollider(0), V(0, 0, 0));
  l.fitHeight(1.25);
  expect(walkSpeed(l, 1.25)).toBeGreaterThan(1.5);
});

test('a tall player (eyes 1.75 m up) walks at least as well once fitted', () => {
  const l = new Locomotion(new PlaneCollider(0), V(0, 0, 0));
  l.fitHeight(1.75);
  expect(walkSpeed(l, 1.75)).toBeGreaterThan(2.5);
});

test('an adult (eyes 1.65 m up) walks faster than 2.5 m/s with relaxed arm swings: hands stay planted as the stroke rises', () => {
  const l = new Locomotion(new PlaneCollider(0), V(0, 0, 0));
  expect(walkSpeed(l, 1.65)).toBeGreaterThan(2.5);
});

test('standing height follows the tallest recent eye height and only creeps down slowly', () => {
  let s = nextStanding(0, 1.6, DT);
  expect(s).toBeCloseTo(1.6);
  s = nextStanding(s, 1.7, DT);
  expect(s).toBeCloseTo(1.7);
  // ducking for a second barely moves it
  for (let i = 0; i < 72; i++) s = nextStanding(s, 1.0, DT);
  expect(s).toBeGreaterThan(1.69);
});
