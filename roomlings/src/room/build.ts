import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { tex } from '../assets';
import { MeshWorld } from '../sim/meshworld';
import { K, KIND, RoomData } from './data';
import type { RoomLight } from './lit';
import { Look, seenColour, wear } from './photo';

export interface Room3D {
  group: THREE.Group;
  world: MeshWorld;
  /** floor point players start around, in game units */
  spawn: THREE.Vector3;
  /** how high the floor is, in game units */
  floor: number;
  /** seconds of light baking per frame; call each frame until it returns true */
  bake: (ms: number) => boolean;
  /** put the real room's picture on its surfaces */
  dress: (look: Look) => void;
  /** its worked-out light, once asked for */
  light?: RoomLight;
}

// tints for scanned things: cloth and paint colours from a real home (the wall texture is a mid beige, so white is above 1)
const PALETTE = ['#d8d2c6', '#8a8f96', '#a89880', '#5d6b7c', '#b9b3a6', '#7c6a58', '#6f7a68', '#c9c2b4', '#4f5661', '#9c8a74', '#8795a1', '#a7a08f', '#6b5d52'].map(c => new THREE.Color(c));
const WALL = new THREE.Color(1.28, 1.27, 1.27), CEIL = new THREE.Color(1.4, 1.42, 1.46), TRIM = new THREE.Color(1.42, 1.46, 1.55), WHITE = new THREE.Color('#ffffff'), GLASS = new THREE.Color('#2b3a4c');

type Mat = { map: string; size: number; rough: number };
const MATS: Record<number, Mat> = {
  [KIND.floor]: { map: 'wood', size: 1.1, rough: 0.6 },
  [KIND.wall]: { map: 'paint', size: 1.4, rough: 0.92 },
  [KIND.ceiling]: { map: 'paint', size: 1.8, rough: 1 },
  [KIND.soft]: { map: 'linen', size: 0.6, rough: 1 },
  [KIND.wood]: { map: 'veneer', size: 0.9, rough: 0.55 },
  [KIND.other]: { map: 'linen', size: 0.8, rough: 0.9 },
  [KIND.glass]: { map: 'paint', size: 1, rough: 0.15 },
  [KIND.trim]: { map: 'paint', size: 1, rough: 0.45 },
};

const mats = new Map<string, THREE.MeshStandardMaterial>();
function material(kind: number) {
  const m = MATS[kind] || MATS[0], key = m.map + m.rough;
  let x = mats.get(key);
  if (!x) mats.set(key, (x = new THREE.MeshStandardMaterial({ map: tex(m.map, true), normalMap: tex(m.map + '_n'), roughness: m.rough, vertexColors: true, side: THREE.DoubleSide })));
  return x;
}
const colour = (kind: number, tint: number) => kind === KIND.floor ? WHITE : kind === KIND.wall ? WALL : kind === KIND.ceiling ? CEIL : kind === KIND.trim ? TRIM : kind === KIND.glass ? GLASS : kind === KIND.wood ? WHITE : PALETTE[tint % PALETTE.length];

const DIRS = Array.from({ length: 14 }, (_, i) => { // points spread over a hemisphere around +z, more of them near the pole
  const u = (i + 0.5) / 14, r = Math.sqrt(u), a = i * 2.39996;
  return new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, Math.sqrt(1 - u));
});

/** just the triangles of a mesh, in the given place */
export function bare(g: THREE.BufferGeometry, m?: THREE.Matrix4): THREE.BufferGeometry {
  const src = g.index ? g.toNonIndexed() : g, p = src.getAttribute('position'), out = new Float32Array(p.count * 3), v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); if (m) v.applyMatrix4(m); v.toArray(out, i * 3); }
  const r = new THREE.BufferGeometry(); r.setAttribute('position', new THREE.BufferAttribute(out, 3)); return r;
}

/** triangles to a lit, textured, solid room */
export function buildRoom3D(d: RoomData, more: THREE.BufferGeometry[] = []): Room3D {
  const group = new THREE.Group();
  const nv = d.pos.length / 3, nt = d.idx.length / 3;
  const pos = new Float32Array(d.pos.length);
  for (let i = 0; i < pos.length; i++) pos[i] = d.pos[i] * K;

  const solid = new THREE.BufferGeometry();
  solid.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  solid.setIndex(new THREE.BufferAttribute(d.idx.slice(), 1));
  solid.computeVertexNormals();
  const nrm = solid.getAttribute('normal').array as Float32Array;
  // whatever else is solid (furniture) counts for bumping into and for soft shadows
  const world = new MeshWorld(more.length ? mergeGeometries([bare(solid), ...more], false)! : solid);

  // one mesh per material, each corner with its own texture spot (projected from the side it faces)
  const by = new Map<number, number[]>();
  for (let t = 0; t < nt; t++) (by.get(d.kind[t]) || by.set(d.kind[t], []).get(d.kind[t])!).push(t);
  const parts: { col: THREE.BufferAttribute; base: Float32Array; src: Uint32Array; mesh: THREE.Mesh; kind: number; list: number[] }[] = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  for (const [kind, list] of by) {
    const m = MATS[kind] || MATS[0], s = 1 / (m.size * K), N = list.length * 3;
    const P = new Float32Array(N * 3), Q = new Float32Array(N * 3), U = new Float32Array(N * 2), C = new Float32Array(N * 3), src = new Uint32Array(N);
    let o = 0;
    for (const t of list) {
      a.fromArray(pos, d.idx[t * 3] * 3); b.fromArray(pos, d.idx[t * 3 + 1] * 3); c.fromArray(pos, d.idx[t * 3 + 2] * 3);
      n.crossVectors(b.sub(a), c.sub(a));
      const x = Math.abs(n.x), y = Math.abs(n.y), z = Math.abs(n.z), ax = y >= x && y >= z ? 1 : x >= z ? 0 : 2;
      const col = colour(kind, d.tint[t]);
      for (let k = 0; k < 3; k++, o++) {
        const v = d.idx[t * 3 + k];
        src[o] = v;
        for (let j = 0; j < 3; j++) { P[o * 3 + j] = pos[v * 3 + j]; Q[o * 3 + j] = nrm[v * 3 + j]; }
        U[o * 2] = (ax === 0 ? pos[v * 3 + 2] : pos[v * 3]) * s;
        U[o * 2 + 1] = (ax === 1 ? pos[v * 3 + 2] : pos[v * 3 + 1]) * s;
        C[o * 3] = col.r; C[o * 3 + 1] = col.g; C[o * 3 + 2] = col.b;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(Q, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(U, 2));
    const ca = new THREE.BufferAttribute(C, 3);
    g.setAttribute('color', ca);
    const mesh = new THREE.Mesh(g, material(kind));
    mesh.userData.kind = kind;
    group.add(mesh);
    parts.push({ col: ca, base: C.slice(), src, mesh, kind, list });
  }

  // soft contact shadows: how much of the space around each point is blocked, worked out a little each frame
  const ao = new Float32Array(nv).fill(1);
  const rays = Math.max(5, Math.min(DIRS.length, Math.floor(260000 / nv)));
  let at = 0, done = false;
  const up = new THREE.Vector3(0, 0, 1), q = new THREE.Quaternion(), o = new THREE.Vector3(), dir = new THREE.Vector3(), ray = new THREE.Ray();
  const reach = 0.7 * K;
  const bake = (ms: number) => {
    if (done) return true;
    const end = performance.now() + ms;
    while (at < nv && performance.now() < end) {
      for (let e = Math.min(nv, at + 32); at < e; at++) {
        n.fromArray(nrm, at * 3);
        q.setFromUnitVectors(up, n);
        o.fromArray(pos, at * 3).addScaledVector(n, 0.06);
        let open = 0;
        for (let i = 0; i < rays; i++) {
          dir.copy(DIRS[Math.floor((i * DIRS.length) / rays)]).applyQuaternion(q);
          ray.set(o, dir);
          const h = world.bvh.raycastFirst(ray, THREE.DoubleSide, 0, reach);
          open += h ? Math.min(1, h.distance / reach) : 1;
        }
        ao[at] = 0.32 + 0.68 * Math.pow(open / rays, 1.1);
      }
    }
    if (at < nv) return false;
    done = true;
    for (const p of parts) {
      const C = p.col.array as Float32Array;
      for (let i = 0; i < p.src.length; i++) { const k = ao[p.src[i]]; C[i * 3] = p.base[i * 3] * k; C[i * 3 + 1] = p.base[i * 3 + 1] * k; C[i * 3 + 2] = p.base[i * 3 + 2] * k; }
      p.col.needsUpdate = true;
    }
    return true;
  };
  const dress = (look: Look) => {
    for (const p of parts) {
      p.mesh.material = wear(material(p.kind), look);
      const by = new Map<number, number[]>();
      p.list.forEach((t, i) => (by.get(d.tint[t]) || by.set(d.tint[t], []).get(d.tint[t])!).push(i));
      const C = p.col.array as Float32Array;
      for (const at of by.values()) {
        const col = seenColour(look, pos, at.flatMap(i => [p.src[i * 3], p.src[i * 3 + 1], p.src[i * 3 + 2]])); if (!col) continue;
        for (const i of at) for (let k = i * 3; k < i * 3 + 3; k++) { col.toArray(p.base, k * 3); col.toArray(C, k * 3); }
      }
      p.col.needsUpdate = true;
    }
  };
  let floor = Infinity; for (let t = 0; t < nt; t++) if (d.kind[t] === KIND.floor) floor = Math.min(floor, pos[d.idx[t * 3] * 3 + 1]);
  if (!Number.isFinite(floor)) floor = world.bounds.min.y;
  return { group, world, dress, floor, spawn: world.freeSpot(new THREE.Vector3(...d.spawn).multiplyScalar(K)), bake };
}
