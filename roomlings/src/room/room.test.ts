import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { fakeScan } from '../dev/fakeRoom';
import { MeshWorld } from '../sim/meshworld';
import { K, KIND, pack, unpack, fromB64, toB64 } from './data';
import { inside, readThings } from './fit';
import { buildRoom, Scan } from './scan';

const scan = (turn = 0, walls = false): Scan => { const f = fakeScan(turn, walls); return { meshes: f.meshes.map(m => ({ ...m, m: new THREE.Matrix4() })), planes: f.planes }; };
const solid = (d: any) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(d.pos.map((v: number) => v * K), 3)); g.setIndex(new THREE.BufferAttribute(d.idx.slice(), 1)); return new MeshWorld(g); };

describe('scanned rooms', () => {
  for (const [turn, walls] of [[0, true], [0.42, false], [-1.1, false]] as [number, boolean][]) it(`becomes a closed room with real furniture (turned ${turn}, walls named: ${walls})`, () => {
    const at = (x: number, z: number) => new THREE.Vector3(x, 0, z).applyAxisAngle(new THREE.Vector3(0, 1, 0), turn);
    const d = buildRoom(scan(turn, walls), at(0.8, 1)), got = d.things!.map(t => t.m).sort();
    expect(got).toEqual(['art', 'chaise', 'coffee', 'door', 'dresser', 'floorLamp', 'plant', 'shelf', 'tv', 'window', 'window']);
    const w = solid(d);
    // from the middle, every direction hits something: nobody can fall out
    for (let i = 0; i < 400; i++) { const v = new THREE.Vector3().randomDirection(), o = at(0.8, 1.2).setY(1.2); if (w.raycast(o.clone().multiplyScalar(K), v, 60)) continue;
      // or goes out of a window, where the glass is
      expect(d.things!.some(t => { if (!t.h) return false; const n = new THREE.Vector3(Math.sin(t.r), 0, Math.cos(t.r)), p = new THREE.Vector3(...t.p), k = p.clone().sub(o).dot(n) / v.dot(n); return k > 0 && inside(o.clone().addScaledVector(v, k), t, 0.01, 0.01); })).toBe(true); }
    expect(d.things!.filter(t => t.h).length).toBe(2);
    // no furniture and no leftover scan pokes through a wall
    for (let i = 0; i < d.pos.length; i += 3) { const p = new THREE.Vector3(d.pos[i], 0, d.pos[i + 2]).applyAxisAngle(new THREE.Vector3(0, 1, 0), -turn); if (d.pos[i + 1] > 0.1 && d.pos[i + 1] < 2.4) expect(Math.max(Math.abs(p.x), Math.abs(p.z))).toBeLessThan(2.06); }
    const boards = d.things!.find(t => t.m === 'shelf')!.b!; expect(boards.length).toBe(4); [0.38, 0.76, 1.14, 1.52].forEach((y, i) => expect(Math.abs(boards[i] - y)).toBeLessThan(0.06)); // as scanned
    // walls sit where the real ones are, and are clean paint, not leftover scan
    for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) expect(w.raycast(at(0, 0.6).setY(2.2).multiplyScalar(K), at(x, z), 60)!.dist / K).toBeCloseTo(2 - 0.6 * z, 0.8);
    let left = 0; for (let t = 0; t < d.kind.length; t++) if (d.kind[t] === KIND.other) left++;
    expect(left / d.kind.length).toBeLessThan(0.2); expect(left).toBeGreaterThan(20); // the box and the ball are still there
    const local = (t: any) => new THREE.Vector3(...(t.p as [number, number, number])).applyAxisAngle(new THREE.Vector3(0, 1, 0), -turn);
    const faces = (t: any) => new THREE.Vector3(0, 0, 1).applyAxisAngle(new THREE.Vector3(0, 1, 0), t.r - turn);
    const couch = d.things!.find(t => t.m === 'chaise')!, shelf = d.things!.find(t => t.m === 'shelf')!, tv = d.things!.find(t => t.m === 'tv')!;
    expect(faces(couch).z).toBeGreaterThan(0.95); expect(couch.f).toBe(true); expect(couch.s[0]).toBeCloseTo(2.3, 1); // back to the wall, long seat on the left
    expect(faces(shelf).x).toBeLessThan(-0.95); expect(faces(tv).z).toBeLessThan(-0.95);
    for (const t of d.things!.filter(t => t.m === 'window')) { const p = local(t), f = faces(t); expect(Math.max(Math.abs(p.x), Math.abs(p.z))).toBeCloseTo(2, 1); expect(p.x * f.x + p.z * f.z).toBeLessThan(-1.5); }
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
    const r = buildRoom({ meshes: [], planes }, new THREE.Vector3(1, 0, 1)), w = solid(r);
    expect(r.things!.map(t => [/table|desk/.test(t.m), +(t.p[1] + t.s[1]).toFixed(2)])).toEqual([[true, 0.7]]);
    expect(w.raycast(new THREE.Vector3(1 * K, K, 0), new THREE.Vector3(1, 0, 0), 60)).not.toBeNull();
    const s = scan(); s.meshes.shift();
    expect(buildRoom(s, new THREE.Vector3()).things!.length).toBeGreaterThan(8);
  });
  it('refuses furniture lists that make no sense', () => {
    const d = buildRoom(scan(), new THREE.Vector3()); expect(readThings(JSON.parse(JSON.stringify(d.things)))).toEqual(d.things);
    for (const bad of [{ m: 'constructor' }, { m: 'sofa', r: 0, p: [0, 0, NaN], s: [1, 1, 1] }, { m: 'sofa', r: 0, p: [0, 0, 0], s: [1, 99, 1] }, null]) expect(readThings([bad])).toBeNull();
    expect(readThings(new Array(999).fill(d.things![0]))).toBeNull();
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
