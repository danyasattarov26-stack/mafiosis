import { test, expect, beforeEach } from 'vitest';
import * as THREE from 'three';
import { nearestVoices, volumeAt, Voice, VOICE } from './voice';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as any).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) };
});

test('nearestVoices: at most 4, nearest first, within 25 m, skipping muted and blocked', () => {
  const others = [
    { id: 'a', pos: V(3, 0, 0) }, { id: 'b', pos: V(1, 0, 0) }, { id: 'c', pos: V(24, 0, 0) }, { id: 'd', pos: V(26, 0, 0) },
    { id: 'e', pos: V(5, 0, 0) }, { id: 'f', pos: V(6, 0, 0) }, { id: 'm', pos: V(0.5, 0, 0) },
  ];
  const got = nearestVoices(V(0, 0, 0), others, new Set(['m']));
  expect(got).toEqual(['b', 'a', 'e', 'f']);
  expect(got.length).toBeLessThanOrEqual(VOICE.max);
  expect(nearestVoices(V(0, 0, 0), [{ id: 'c', pos: V(24, 0, 0) }, { id: 'd', pos: V(26, 0, 0) }], new Set())).toEqual(['c']);
});

test('volume falls off linearly to 0 at 25 m', () => {
  expect(volumeAt(0)).toBe(1);
  expect(volumeAt(12.5)).toBeCloseTo(0.5, 6);
  expect(volumeAt(30)).toBe(0);
});

const fakeRoom = () => ({ trysteroRoom: null, peers: new Map() });

test('start() is listen-only when the microphone is refused', async () => {
  Object.defineProperty(globalThis, 'navigator', { value: { mediaDevices: { getUserMedia: () => Promise.reject(new Error('NotAllowedError')) } }, configurable: true });
  const v = new Voice(fakeRoom() as any);
  expect(await v.start()).toBe('listen-only');
  Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
  expect(await new Voice(fakeRoom() as any).start()).toBe('listen-only');
});

test('blocks persist across new Voice instances', () => {
  const v = new Voice(fakeRoom() as any);
  v.block('p1', 'GRIEFER');
  expect(v.muted.has('p1')).toBe(true);
  const v2 = new Voice(fakeRoom() as any);
  expect(v2.isBlocked('GRIEFER')).toBe(true);
  expect(JSON.parse(store.get('ape:blocked')!)).toEqual(['GRIEFER']);
});
