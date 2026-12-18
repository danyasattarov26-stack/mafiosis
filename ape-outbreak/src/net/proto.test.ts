import { test, expect } from 'vitest';
import * as THREE from 'three';
import { encodePlayer, decodePlayer, encodeZombies, decodeZombies, decodePending } from './proto';
import type { Zombie } from '../sim/zombies';

test('player messages round-trip within 1 cm, quaternions within 0.01', () => {
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.3, -2.1, 0.2));
  const m = { head: [12.345, 15.678, -98.765] as [number, number, number], q: [q.x, q.y, q.z, q.w] as [number, number, number, number], l: [12.1, 15.2, -98.1] as [number, number, number], r: [-3.333, 0.5, 99.99] as [number, number, number], inf: true };
  const d = decodePlayer(encodePlayer(m));
  for (let i = 0; i < 3; i++) { expect(Math.abs(d.head[i] - m.head[i])).toBeLessThan(0.01); expect(Math.abs(d.l[i] - m.l[i])).toBeLessThan(0.01); expect(Math.abs(d.r[i] - m.r[i])).toBeLessThan(0.01); }
  for (let i = 0; i < 4; i++) expect(Math.abs(d.q[i] - m.q[i])).toBeLessThan(0.01);
  expect(d.inf).toBe(true);
});

test('zombie messages round-trip within 1 cm with ids, types, hp and the pending queue', () => {
  const z: Zombie[] = [
    { id: 70001, type: 'brute', pos: new THREE.Vector3(-55.55, 21.01, 77.77), vel: new THREE.Vector3(1.5, -2.25, 0.1), yaw: -2.9, hp: 11 },
    { id: 3, type: 'runner', pos: new THREE.Vector3(0.004, 0.4, -0.004), vel: new THREE.Vector3(), yaw: 1, hp: 2 },
  ];
  const buf = encodeZombies(z, ['leaper', 'shambler', 'shambler']);
  const d = decodeZombies(buf);
  expect(d.map(x => [x.id, x.type, x.hp])).toEqual([[70001, 'brute', 11], [3, 'runner', 2]]);
  for (let i = 0; i < 2; i++) {
    expect(d[i].pos.distanceTo(z[i].pos)).toBeLessThan(0.01 * Math.sqrt(3));
    expect(d[i].vel.distanceTo(z[i].vel)).toBeLessThan(0.02);
    expect(Math.abs(d[i].yaw - z[i].yaw)).toBeLessThan(0.01);
  }
  expect(decodePending(buf)).toEqual(['leaper', 'shambler', 'shambler']);
});

test('player messages far out in a horror area still round-trip within 1 cm', () => {
  for (const x of [1000.37, 1455.12, 2214.5, 2586.25, 3262.01, -12.5]) {
    const m = { head: [x, 41.2, -33.3] as [number, number, number], q: [0, 0, 0, 1] as [number, number, number, number], l: [x - 0.4, 40.8, -33] as [number, number, number], r: [x + 0.4, 40.8, -33] as [number, number, number], inf: true };
    const d = decodePlayer(encodePlayer(m));
    expect(Math.abs(d.head[0] - x)).toBeLessThan(0.01);
    expect(Math.abs(d.l[0] - (x - 0.4))).toBeLessThan(0.01);
    expect(Math.abs(d.r[0] - (x + 0.4))).toBeLessThan(0.01);
    expect(d.inf).toBe(true);
  }
});
