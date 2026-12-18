import { test, expect } from 'vitest';
import * as THREE from 'three';
import { FlatMover, FlatInput } from './flat';
import { BoxWorld } from '../sim/boxworld';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const world = () => new BoxWorld([{ min: V(5, 0, -5), max: V(15, 10, 5), kind: 'building' }]);
const inp = (yaw: number, fwd = 1, jump = false): FlatInput => ({ move: new THREE.Vector2(0, fwd), yaw, pitch: 0, jump });
const EAST = -Math.PI / 2, WEST = Math.PI / 2;
const DT = 1 / 60;

test('running forward on the ground reaches 6 m/s within 0.5 s', () => {
  const m = new FlatMover(world(), V(0, 0.4, 0));
  for (let i = 0; i < 30; i++) m.step(DT, inp(WEST));
  const v = Math.hypot(m.vel.x, m.vel.z);
  expect(Math.abs(v - 6)).toBeLessThan(0.3);
  expect(m.vel.x).toBeLessThan(-5);
});

test('jump gives an upward velocity of 5 m/s', () => {
  const m = new FlatMover(world(), V(0, 0.4, 0));
  m.step(DT, inp(WEST, 0));
  m.step(DT, inp(WEST, 0, true));
  expect(Math.abs(m.vel.y - 5)).toBeLessThan(0.2);
});

test('holding forward against the wall while airborne climbs at 3 m/s', () => {
  const m = new FlatMover(world(), V(4.2, 3, 0));
  for (let i = 0; i < 20; i++) m.step(DT, inp(EAST));
  expect(m.climbing).toBe(true);
  expect(Math.abs(m.vel.y - 3)).toBeLessThan(0.05);
});

test('climbing past the top lands the player on the roof', () => {
  const m = new FlatMover(world(), V(4.5, 0.4, 0));
  for (let i = 0; i < 60 * 3.6; i++) m.step(DT, inp(EAST));
  for (let i = 0; i < 60; i++) m.step(DT, inp(EAST, 0));
  expect(m.pos.y).toBeGreaterThan(10);
  expect(m.pos.x).toBeGreaterThan(5.4);
  expect(m.climbing).toBe(false);
});

test('jumping while climbing pushes away from the wall', () => {
  const m = new FlatMover(world(), V(4.2, 3, 0));
  for (let i = 0; i < 20; i++) m.step(DT, inp(EAST));
  expect(m.climbing).toBe(true);
  m.step(DT, inp(EAST, 1, true));
  expect(m.climbing).toBe(false);
  expect(m.vel.x).toBeLessThan(-2);
  expect(m.vel.y).toBeGreaterThan(3);
});
