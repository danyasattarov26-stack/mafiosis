import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** dev only: a bumpy fake scan of a living room, shaped like what a Quest 3 reports; `turn` stands it at an angle to the headset's own axes */
export function fakeScan(turn = 0, walls = false) {
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, seg = 0.09) => new THREE.BoxGeometry(w, h, d, Math.ceil(w / seg), Math.ceil(h / seg), Math.ceil(d / seg)).translate(x, y + h / 2, z);
  const things: [string, THREE.BufferGeometry[], number[]][] = [
    // an L-shaped couch in the corner, its long seat on the right as you face it
    ['couch', [box(2.3, 0.42, 0.9, -0.8, 0, -1.5), box(0.9, 0.42, 0.75, -1.5, 0, -0.7), box(2.3, 0.45, 0.22, -0.8, 0.4, -1.84), box(0.2, 0.22, 0.9, 0.25, 0.4, -1.5)], [2.3, 0.87, 1.65, -0.8, 0, -1.12]],
    ['table', [box(1.1, 0.05, 0.6, 0.3, 0.38, -0.2), ...[-1, 1].flatMap(i => [-1, 1].map(j => box(0.06, 0.38, 0.06, 0.3 + i * 0.48, 0, -0.2 + j * 0.24, 0.06)))], [1.1, 0.43, 0.6, 0.3, 0, -0.2]],
    ['shelf', [box(0.03, 1.9, 1.1, 1.95, 0, 0.6), ...[0, 0.38, 0.76, 1.14, 1.52, 1.87].map(y => box(0.33, 0.03, 1.1, 1.8, y, 0.6)), ...[-1, 1].map(i => box(0.33, 1.9, 0.03, 1.8, 0, 0.6 + i * 0.53))], [0.35, 1.9, 1.1, 1.8, 0, 0.6]],
    ['storage', [box(1.5, 0.5, 0.4, 0, 0, 1.79)], [1.5, 0.5, 0.4, 0, 0, 1.79]],
    ['lamp', [box(0.35, 1.6, 0.35, 0.75, 0, -1.7)], [0.35, 1.6, 0.35, 0.75, 0, -1.7]],
    ['plant', [box(0.4, 0.9, 0.4, 1.7, 0, -1.7)], [0.4, 0.9, 0.4, 1.7, 0, -1.7]],
  ];
  const g = mergeGeometries([...things.flatMap(t => t[1]), new THREE.IcosahedronGeometry(0.16, 3).translate(0.4, 0.58, -0.2), box(0.5, 0.45, 0.5, -1.5, 0, 1.3), box(4, 2.5, 4, 0, 0, 0, 0.2).scale(-1, 1, 1)].map(x => { const n = x.index ? x.toNonIndexed() : x; n.deleteAttribute('uv'); n.deleteAttribute('normal'); return n; }))!;
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = (a: number) => Math.sin(a * 53.7 + x * 9 + y * 13 + z * 11) * 0.03; p.setXYZ(i, x + k(x + 1), y + k(y + 2) * 0.5, z + k(z + 3)); }
  const R = new THREE.Matrix4().makeRotationY(turn);
  const mesh = (label: string, geo: THREE.BufferGeometry) => { geo.applyMatrix4(R); const n = geo.index ? geo.index.array : Array.from({ length: geo.getAttribute('position').count }, (_, i) => i); return { label, vertices: new Float32Array(geo.getAttribute('position').array), indices: new Uint32Array(n) }; };
  // flat things: middle, size, which way they face
  const flat = (label: string, x: number, y: number, z: number, w: number, h: number, face: number) => ({ label, m: R.clone().multiply(new THREE.Matrix4().makeRotationY(face)).setPosition(new THREE.Vector3(x, y, z).applyMatrix4(R)).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)), polygon: [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => ({ x: (a * w) / 2, y: 0, z: (b * h) / 2 })) });
  const planes = [flat('window', -1.98, 1.5, 0.3, 1.6, 1.2, Math.PI / 2), flat('window', 0.9, 1.6, -1.98, 0.7, 1, 0), flat('door', 1.1, 1.02, 1.98, 0.85, 2.04, Math.PI), flat('wall art', -0.9, 1.6, -1.98, 0.9, 0.6, 0), flat('screen', 0, 1.15, 1.9, 1.2, 0.7, Math.PI)];
  if (walls) for (let i = 0; i < 4; i++) { const a = (i * Math.PI) / 2; planes.push(flat('wall', -Math.sin(a) * 2, 1.25, -Math.cos(a) * 2, 4, 2.5, a)); }
  return { meshes: [mesh('global mesh', g), ...things.map(([l, , b]) => mesh(l, new THREE.BoxGeometry(b[0], b[1], b[2]).translate(b[3], b[4] + b[1] / 2, b[5])))], planes };
}

export async function install(dev: any) {
  const q = new URLSearchParams(location.search);
  if (q.has('noscan')) return;
  const { NativeMesh, NativePlane, XRRigidTransform } = await import('iwer') as any;
  const s = fakeScan(Number(q.get('turn')) || 0, q.has('walls'));
  const list = new Set(s.meshes.map(m => new NativeMesh(new XRRigidTransform(), m.vertices, m.indices, m.label)));
  const flats = new Set(s.planes.map(p => { const at = new THREE.Vector3(), r = new THREE.Quaternion(), k = new THREE.Vector3(); p.m.decompose(at, r, k); return new NativePlane(new XRRigidTransform(at, r), p.polygon, p.label); }));
  // stand in for the emulator's own fake environment
  const key = Object.getOwnPropertySymbols(dev).find(s => s.description === '@iwer/xr-device')!;
  const env = { trackedMeshes: list, trackedPlanes: flats, render() {}, computeHitTestResults: () => [] };
  Object.defineProperty(dev[key], 'sem', { get: () => env, configurable: true });
}
