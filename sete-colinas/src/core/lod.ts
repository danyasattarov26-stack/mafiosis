// Lighter copies of a model for when it's far away: fewer triangles over the same vertices, made while loading.
import * as THREE from "three";
import { MeshoptSimplifier } from "meshoptimizer";

export const lodReady = MeshoptSimplifier.ready;
/** the triangles of `g` cut down to about `ratio` of what they were; `err` is how far the surface may move, relative to its size */
export function coarseIndex(g: THREE.BufferGeometry, ratio: number, err: number, weld = false): Uint32Array {
  const p = g.attributes.position, pos = new Float32Array(p.count * 3), idx = g.index ? new Uint32Array(g.index.array) : Uint32Array.from({ length: p.count }, (_, i) => i);
  for (let i = 0; i < p.count; i++) { pos[i * 3] = p.getX(i); pos[i * 3 + 1] = p.getY(i); pos[i * 3 + 2] = p.getZ(i); }
  if (idx.length < 60) return idx;
  // corners that share a place (and a colour) count as one, or every seam in the model would be held open
  const col = g.attributes.color, seen = new Map<string, number>(), to = new Uint32Array(p.count);
  for (let i = 0; i < p.count; i++) { const k = `${Math.round(pos[i * 3] * 2e3)},${Math.round(pos[i * 3 + 1] * 2e3)},${Math.round(pos[i * 3 + 2] * 2e3)}${col ? `,${(col.getX(i) * 20) | 0},${(col.getY(i) * 20) | 0},${(col.getZ(i) * 20) | 0}` : ""}`; let n = seen.get(k); if (n === undefined) seen.set(k, (n = i)); to[i] = n; }
  if (weld) for (let i = 0; i < idx.length; i++) idx[i] = to[idx[i]];
  const goal = Math.max(12, Math.floor(idx.length * ratio / 3) * 3), out = MeshoptSimplifier.simplify(idx, pos, 3, goal, err)[0];
  // hundreds of loose little parts can't be merged edge by edge: snap them together instead (only ever seen from afar)
  return weld && out.length > goal * 1.6 ? MeshoptSimplifier.simplifySloppy(idx, pos, 3, null, goal, Math.max(err, 0.1))[0] : out;
}
/** the same vertices, fewer triangles */
export function coarseShared(g: THREE.BufferGeometry, ratio: number, err: number, weld = false) {
  const o = new THREE.BufferGeometry(); for (const n in g.attributes) o.setAttribute(n, g.attributes[n]);
  o.setIndex(new THREE.BufferAttribute(coarseIndex(g, ratio, err, weld), 1)); o.boundingSphere = g.boundingSphere; o.boundingBox = g.boundingBox; return o;
}
/** its own, smaller set of vertices (for batches) */
export function coarseCopy(g: THREE.BufferGeometry, ratio: number, err: number) {
  const ix = coarseIndex(g, ratio, err), map = new Map<number, number>(), out = new THREE.BufferGeometry(), idx: number[] = [];
  for (const v of ix) { let n = map.get(v); if (n === undefined) map.set(v, (n = map.size)); idx.push(n); }
  for (const n in g.attributes) { const a = g.attributes[n], k = a.itemSize, f = new Float32Array(map.size * k); for (const [v, i] of map) for (let j = 0; j < k; j++) f[i * k + j] = a.getComponent(v, j); out.setAttribute(n, new THREE.BufferAttribute(f, k)); }
  out.setIndex(idx); return out;
}
