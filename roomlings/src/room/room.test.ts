import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { fakeScan } from '../dev/fakeRoom';
import { MeshWorld } from '../sim/meshworld';
import { K, KIND, pack, unpack, fromB64, toB64 } from './data';
import { buildRoom, Scan } from './scan';

const scan = (): Scan => ({ meshes: fakeScan().meshes.map(m => ({ ...m, m: new THREE.Matrix4() })), planes: [] });
const solid = (d: any) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(d.pos.map((v: number) => v * K), 3)); g.setIndex(new THREE.BufferAttribute(d.idx.slice(), 1)); return new MeshWorld(g); };

describe('scanned rooms', () => {
  it('becomes a closed room with its furniture labelled', () => {
    const d = buildRoom(scan(), new THREE.Vector3(0.8, 0, 1));
    const kinds = new Set(d.kind);
    for (const k of [KIND.floor, KIND.wall, KIND.ceiling, KIND.soft, KIND.wood]) expect(kinds.has(k)).toBe(true);
    const w = solid(d);
    // from the middle, every direction hits something: nobody can fall out
    for (let i = 0; i < 400; i++) { const v = new THREE.Vector3().randomDirection(); expect(w.raycast(new THREE.Vector3(0.8 * K, 1.2 * K, 1.2 * K), v, 60)).not.toBeNull(); }
    const down = new THREE.Vector3(0, -1, 0);
    expect(w.raycast(new THREE.Vector3(-0.5 * K, 1.5 * K, -1.4 * K), down, 60)!.dist).toBeCloseTo((1.5 - 0.42) * K, 0); // the couch seat
  });
  it('stands the player on open floor even when the start is inside furniture', () => {
    const w = solid(buildRoom(scan(), new THREE.Vector3()));
    const p = w.freeSpot(new THREE.Vector3(-0.9 * K, 0, -1.5 * K));
    const c = p.clone(); c.y += 0.75;
    expect(w.resolveSphere(c, 0.45)).toBeNull();
  });
  it('works from flat planes alone, and from furniture boxes alone', () => {
    const m = new THREE.Matrix4(), poly = (w: number, h: number) => [[-w, -h], [w, -h], [w, h], [-w, h]].map(([x, z]) => ({ x, y: 0, z }));
    const planes = [{ label: 'floor', m, polygon: poly(2, 2) }, { label: 'table', m: new THREE.Matrix4().makeTranslation(0, 0.7, 0), polygon: poly(0.5, 0.4) }];
    const w = solid(buildRoom({ meshes: [], planes }, new THREE.Vector3(1, 0, 1)));
    expect(w.raycast(new THREE.Vector3(0, 2 * K, 0), new THREE.Vector3(0, -1, 0), 60)!.dist).toBeCloseTo(1.3 * K, 1);
    expect(w.raycast(new THREE.Vector3(1 * K, K, 0), new THREE.Vector3(1, 0, 0), 60)).not.toBeNull();
    const s = scan(); s.meshes.shift();
    expect(new Set(buildRoom(s, new THREE.Vector3()).kind).has(KIND.soft)).toBe(true);
  });
  it('survives being sent to a friend, and refuses junk', async () => {
    const d = buildRoom(scan(), new THREE.Vector3(0.8, 0, 1)), z = await pack(d), e = await unpack(fromB64(toB64(z)));
    expect([...e.idx]).toEqual([...d.idx]); expect([...e.kind]).toEqual([...d.kind]);
    for (let i = 0; i < d.pos.length; i += 97) expect(e.pos[i]).toBeCloseTo(d.pos[i], 2);
    console.log('room to send:', Math.round(z.length / 1024), 'KB,', d.idx.length / 3, 'triangles');
    await expect(unpack(new Uint8Array([1, 2, 3]))).rejects.toThrow();
    await expect(unpack(z.slice(0, z.length / 2))).rejects.toThrow();
  });
});
