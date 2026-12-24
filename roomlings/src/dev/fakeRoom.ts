import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** dev only: a bumpy fake scan of a living room, shaped like what a Quest 3 reports */
export function fakeScan() {
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, seg = 0.12) => new THREE.BoxGeometry(w, h, d, Math.ceil(w / seg), Math.ceil(h / seg), Math.ceil(d / seg)).translate(x, y + h / 2, z);
  const things: [string, THREE.BufferGeometry[], number[]][] = [
    ['couch', [box(2, 0.42, 0.85, -0.9, 0, -1.5), box(2, 0.45, 0.22, -0.9, 0.4, -1.85), box(0.2, 0.22, 0.85, -1.85, 0.4, -1.5), box(0.2, 0.22, 0.85, 0.05, 0.4, -1.5)], [2, 0.9, 0.95, -0.9, 0, -1.52]],
    ['table', [box(1.1, 0.05, 0.6, -0.7, 0.4, -0.1), ...[-1, 1].flatMap(i => [-1, 1].map(j => box(0.06, 0.4, 0.06, -0.7 + i * 0.48, 0, -0.1 + j * 0.24, 0.06)))], [1.1, 0.45, 0.6, -0.7, 0, -0.1]],
    ['shelf', [box(0.35, 1.9, 1.1, 1.8, 0, 0.6)], [0.35, 1.9, 1.1, 1.8, 0, 0.6]],
  ];
  const g = mergeGeometries([...things.flatMap(t => t[1]), new THREE.IcosahedronGeometry(0.16, 3).translate(-0.6, 0.6, -0.1), box(4, 2.5, 4, 0, 0, 0, 0.25).scale(-1, 1, 1)].map(x => { const n = x.index ? x.toNonIndexed() : x; n.deleteAttribute('uv'); n.deleteAttribute('normal'); return n; }))!;
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = (a: number) => Math.sin(a * 53.7 + x * 9 + y * 13 + z * 11) * 0.012; p.setXYZ(i, x + k(x + 1), y + k(y + 2), z + k(z + 3)); }
  const mesh = (label: string, geo: THREE.BufferGeometry) => { const n = geo.index ? geo.index.array : Array.from({ length: geo.getAttribute('position').count }, (_, i) => i); return { label, vertices: new Float32Array(geo.getAttribute('position').array), indices: new Uint32Array(n) }; };
  return { meshes: [mesh('global mesh', g), ...things.map(([l, , b]) => mesh(l, new THREE.BoxGeometry(b[0], b[1], b[2]).translate(b[3], b[4] + b[1] / 2, b[5])))] };
}

export async function install(dev: any) {
  if (new URLSearchParams(location.search).has('noscan')) return;
  const { NativeMesh, XRRigidTransform } = await import('iwer');
  const list = new Set(fakeScan().meshes.map(m => new NativeMesh(new XRRigidTransform(), m.vertices, m.indices, m.label as any)));
  // stand in for the emulator's own fake environment
  const key = Object.getOwnPropertySymbols(dev).find(s => s.description === '@iwer/xr-device')!;
  const env = { trackedMeshes: list, trackedPlanes: new Set(), render() {}, computeHitTestResults: () => [] };
  Object.defineProperty(dev[key], 'sem', { get: () => env, configurable: true });
}
