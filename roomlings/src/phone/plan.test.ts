import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MeshWorld } from '../sim/meshworld';
import { goodPhoto, jpgSize, uvOf, dirOf } from '../room/photo';
import { area, camPos, footprint, hitFloor, hitUpright, hitWall, planRoom, phonePose, square } from './plan';
const V = (x: number, y: number) => new THREE.Vector2(x, y);
const solid = (d: any) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(d.pos.slice(), 3)); g.setIndex(new THREE.BufferAttribute(d.idx.slice(), 1)); return new MeshWorld(g); };
const aim = (p: THREE.Vector3, eye: number) => new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.atan2(p.y - eye, Math.hypot(p.x, p.z) - 0.25), Math.atan2(-p.x, -p.z), 0, 'YXZ'));

describe('marking out a room with a phone', () => {
  it('reads the phone right way up in both sideways grips and upright', () => {
    const f = (a: number, b: number, g: number, s: number) => { const q = phonePose(a, b, g, s); return [new THREE.Vector3(0, 0, -1).applyQuaternion(q), new THREE.Vector3(0, 1, 0).applyQuaternion(q)]; };
    for (const [b, g, s] of [[90, 0, 0], [0, -90, 90], [0, 90, -90], [0, 90, 270]]) { const [fw, up] = f(0, b, g, s); expect(Math.abs(fw.y)).toBeLessThan(1e-6); expect(up.y).toBeCloseTo(1); }
    expect(f(0, 45, 0, 0)[0].y).toBeLessThan(-0.6); // tipped forward looks at the floor
  });
  it('finds floor points, ceiling height and furniture tops', () => {
    for (const [x, z] of [[2, 1], [-1.5, 2.5], [0.4, -3]]) { const h = hitFloor(aim(new THREE.Vector3(x, 0, z), 1.5), 1.5)!; expect(h.x).toBeCloseTo(x, 5); expect(h.y).toBeCloseTo(z, 5); }
    const c = [V(-2, -2), V(2, -2), V(2, 2), V(-2, 2)];
    expect(hitWall(aim(new THREE.Vector3(0.3, 2.6, -2), 1.5), 1.5, c)).toBeCloseTo(2.6, 5);
    expect(hitUpright(aim(new THREE.Vector3(1.5, 0.7, 0.2), 1.5), 1.5, V(1.5, -1), V(1.5, 1))).toBeCloseTo(0.7, 5);
    expect(hitFloor(aim(new THREE.Vector3(0, 1.6, -2), 1.5), 1.5)).toBeNull();
    expect(camPos(new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.5, 0, 0)), 1.5).z).toBeCloseTo(-0.25, 3);
  });
  it('straightens shaky corners, in any order, including an L-shaped room, and leaves odd rooms alone', () => {
    const s = square([V(2.1, 1.95), V(-1.9, -2.05), V(2, -2.1), V(-2.05, 2)]); expect(s.length).toBe(4);
    for (let i = 0; i < 4; i++) { const a = s[(i + 3) % 4].clone().sub(s[i]), b = s[(i + 1) % 4].clone().sub(s[i]); expect(Math.abs(a.dot(b))).toBeLessThan(1e-6); }
    expect(area(s)).toBeCloseTo(16.4, 0);
    const L = square([V(-1, -1.05), V(3, -1), V(3.05, 1), V(1, 1.05), V(1.04, 3), V(-1, 3)]); expect(L.length).toBe(6); expect(area(L)).toBeCloseTo(12.2, 0);
    const odd = [V(3, 0), V(0, 2), V(-3, 0), V(0, -2)]; expect(square(odd)).toEqual(expect.arrayContaining(odd));
  });
  it('builds a closed room, with furniture backed up to the wall', () => {
    const corners = [V(-2, -2), V(2, -2), V(2, 2), V(-2, 2)], bed = { type: 'bed' as const, a: V(-0.6, 0.2), b: V(-1.8, 0.2), h: 0.5 };
    expect(footprint({ ...bed, a: V(-0.6, 0.1) , b: V(-1.8, 0.1) }, corners).depth).toBeGreaterThan(1.8);
    const w = solid(planRoom({ corners, height: 2.5, things: [bed, { type: 'table', a: V(1.3, -0.5), b: V(1.3, 0.5), h: 0.75 }] }));
    for (let i = 0; i < 400; i++) expect(w.raycast(new THREE.Vector3(0, 1.5, 0), new THREE.Vector3().randomDirection(), 20)).not.toBeNull();
    expect(w.raycast(new THREE.Vector3(1.6, 2, 0), new THREE.Vector3(0, -1, 0), 9)!.dist).toBeCloseTo(1.25, 2);
    expect(w.raycast(new THREE.Vector3(1.1, 0.3, 0), new THREE.Vector3(1, 0, 0), 9)!.dist).toBeCloseTo(0.9, 2); // open under the table
  });
  it('maps directions to the picture and back, and refuses bad pictures', () => {
    for (let i = 0; i < 50; i++) { const d = new THREE.Vector3().randomDirection(), [u, v] = uvOf(d); expect(dirOf(u, v).distanceTo(d)).toBeLessThan(1e-5); }
    const jpg = (w: number, h: number) => new Uint8Array([255, 216, 255, 224, 0, 4, 0, 0, 255, 192, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255, 1, 1, 17, 0]);
    expect(jpgSize(jpg(4096, 2048))).toEqual([4096, 2048]); expect(goodPhoto({ jpg: jpg(4096, 2048), eye: [0, 1.5, 0] })).not.toBeNull();
    expect(goodPhoto({ jpg: jpg(60000, 60000), eye: [0, 1.5, 0] })).toBeNull(); expect(goodPhoto({ jpg: jpg(10, 10), eye: [0, NaN, 0] })).toBeNull(); expect(goodPhoto({ jpg: new Uint8Array([1, 2]), eye: [0, 1, 0] })).toBeNull();
  });
});
