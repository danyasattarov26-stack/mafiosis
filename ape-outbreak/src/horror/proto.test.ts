import { test, expect } from 'vitest';
import * as THREE from 'three';
import { encodeMonsters, decodeMonsters } from './proto';
import type { Monster } from './monsters';

test('monster messages round-trip within 1 cm, with kinds, states, meter and blackout', () => {
  const mk = (id: number, kind: Monster['kind'], state: Monster['state'], p: [number, number, number], yaw: number): Monster =>
    ({ id, kind, state, pos: new THREE.Vector3(...p), vel: new THREE.Vector3(), yaw, wp: 0, stunT: 0, hits: [], immuneT: 0, target: '', heard: state === 'investigate' ? new THREE.Vector3(2214.25, 40, 3) : null, lostT: 0 });
  const list = [mk(0, 'stretcher', 'chase', [1455.123, 1.05, -9.004], 2.5), mk(1, 'leviathan', 'investigate', [2250.5, 30.25, -44.1], -1), mk(2, 'colossus', 'patrol', [3268, 0, 0.5], 0.1), mk(3, 'still', 'stunned', [1790, 0, 20], -3)];
  const d = decodeMonsters(encodeMonsters(list, 63.5, 0.42));
  expect(d.meter).toBeCloseTo(63.5, 1);
  expect(d.blackout).toBeCloseTo(0.42, 2);
  expect(d.list.length).toBe(4);
  d.list.forEach((m, i) => {
    expect(m.id).toBe(list[i].id);
    expect(m.kind).toBe(list[i].kind);
    expect(m.state).toBe(list[i].state);
    expect(m.pos.distanceTo(list[i].pos)).toBeLessThan(0.01);
    expect(Math.abs(m.yaw - list[i].yaw)).toBeLessThan(0.001);
  });
  expect(d.list[1].heard!.distanceTo(new THREE.Vector3(2214.25, 40, 3))).toBeLessThan(0.01);
});
