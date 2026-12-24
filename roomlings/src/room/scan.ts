import * as THREE from 'three';
import { KIND, kindOf, RoomData, Tris } from './data';

export interface ScanMesh { label: string; m: THREE.Matrix4; vertices: Float32Array; indices: Uint32Array }
export interface ScanPlane { label: string; m: THREE.Matrix4; /** in the plane's own space, y is up from the surface */ polygon: { x: number; y: number; z: number }[] }
export interface Scan { meshes: ScanMesh[]; planes: ScanPlane[] }

/** read what the headset knows about the room, in real metres in the given space */
export function readScan(frame: any, space: any): { scan: Scan; stamp: string; first: any } {
  const scan: Scan = { meshes: [], planes: [] };
  let stamp = '', first: any = null;
  const mat = (s: any) => { const p = frame.getPose(s, space); return p ? new THREE.Matrix4().fromArray(p.transform.matrix) : null; };
  let set: any;
  try { set = frame.detectedMeshes; } catch { set = null; }
  for (const x of set || []) {
    const m = mat(x.meshSpace);
    if (!m || !x.vertices?.length) continue;
    scan.meshes.push({ label: x.semanticLabel || '', m, vertices: x.vertices, indices: x.indices });
    stamp += 'm' + x.vertices.length + (x.semanticLabel || '');
    first = first || { space: x.meshSpace, m };
  }
  try { set = frame.detectedPlanes; } catch { set = null; }
  for (const x of set || []) {
    const m = mat(x.planeSpace);
    if (!m || x.polygon.length < 3) continue;
    scan.planes.push({ label: x.semanticLabel || '', m, polygon: [...x.polygon] });
    stamp += 'p' + x.polygon.length + (x.semanticLabel || '');
    first = first || { space: x.planeSpace, m };
  }
  return { scan, stamp, first };
}

export const hasRoom = (s: Scan) => s.meshes.length > 0 || s.planes.length > 1;
/** the furniture and things the headset named, for the "found" line */
export const thingsIn = (s: Scan) => s.meshes.filter(m => !isGlobal(m.label) && ![KIND.wall, KIND.floor, KIND.ceiling].includes(kindOf(m.label) as any)).length;
const isGlobal = (l: string) => /global/i.test(l);

interface Flat { n: THREE.Vector3; d: number; kind: number; box: THREE.Box3; pts: THREE.Vector3[] }

/** drop detail until a mesh is light enough for the headset: points in the same small cell become one */
function thin(v: THREE.Vector3[], idx: ArrayLike<number>, maxTris: number): { v: THREE.Vector3[]; idx: number[] } {
  // join corners that sit in the same place, in case the headset reports loose triangles
  const same = new Map<string, number>(), wv: THREE.Vector3[] = [];
  const to = v.map(p => { const k = Math.round(p.x * 500) + ',' + Math.round(p.y * 500) + ',' + Math.round(p.z * 500); let i = same.get(k); if (i === undefined) { i = wv.length; same.set(k, i); wv.push(p); } return i; });
  v = wv; idx = Array.from(idx, i => to[i]);
  let out = { v, idx: Array.from(idx) };
  for (let cell = 0.03; out.idx.length / 3 > maxTris && cell < 0.3; cell *= 1.35) {
    const map = new Map<string, number>(), nv: THREE.Vector3[] = [], cnt: number[] = [];
    const re = v.map(p => {
      const k = Math.round(p.x / cell) + ',' + Math.round(p.y / cell) + ',' + Math.round(p.z / cell);
      let i = map.get(k);
      if (i === undefined) { i = nv.length; map.set(k, i); nv.push(p.clone()); cnt.push(1); } else { nv[i].add(p); cnt[i]++; }
      return i;
    });
    nv.forEach((p, i) => p.divideScalar(cnt[i]));
    const ni: number[] = [];
    for (let t = 0; t < idx.length; t += 3) { const a = re[idx[t]], b = re[idx[t + 1]], c = re[idx[t + 2]]; if (a !== b && b !== c && a !== c) ni.push(a, b, c); }
    out = { v: nv, idx: ni };
  }
  return out;
}

/** turn a headset scan into a clean, closed room: flat walls and floor, and everything else as scanned */
export function buildRoom(scan: Scan, spawn: THREE.Vector3, maxTris = 60000): RoomData {
  const T = new Tris();
  const all = new THREE.Box3();
  const flats: Flat[] = [];
  const props: ScanPlane[] = [];
  let group = 1;

  const globals = scan.meshes.filter(m => isGlobal(m.label)), named = scan.meshes.filter(m => !isGlobal(m.label));
  const world = (m: ScanMesh) => { const o: THREE.Vector3[] = []; for (let i = 0; i < m.vertices.length; i += 3) o.push(new THREE.Vector3(m.vertices[i], m.vertices[i + 1], m.vertices[i + 2]).applyMatrix4(m.m)); return o; };
  const boxes = named.map(m => {
    const v = world(m), kind = kindOf(m.label);
    // the box in the mesh's own space, so turned furniture is still matched tightly
    const local = new THREE.Box3().setFromArray(m.vertices as any).expandByScalar(0.05);
    return { v, kind, local, inv: m.m.clone().invert(), idx: m.indices, label: m.label };
  });
  const gv = globals.map(g => ({ v: world(g), idx: g.indices }));
  for (const g of gv) for (const p of g.v) all.expandByPoint(p);
  for (const b of boxes) for (const p of b.v) all.expandByPoint(p);

  for (const p of scan.planes) {
    const pts = p.polygon.map(q => new THREE.Vector3(q.x, q.y, q.z).applyMatrix4(p.m));
    for (const q of pts) all.expandByPoint(q);
    let kind = kindOf(p.label);
    const n = new THREE.Vector3(0, 1, 0).transformDirection(p.m);
    if (kind === KIND.floor || kind === KIND.ceiling || kind === KIND.wall) flats.push({ n, d: 0, kind, box: new THREE.Box3().setFromPoints(pts), pts });
    else props.push(p);
  }
  if (all.isEmpty()) throw new Error('empty scan');
  const mid = all.getCenter(new THREE.Vector3());

  // make sure there is a floor under everything, a ceiling, and walls to stop you falling out
  const floors = flats.filter(f => f.kind === KIND.floor);
  const floorY = floors.length ? Math.min(...floors.map(f => f.box.min.y)) : all.min.y;
  const ceils = flats.filter(f => f.kind === KIND.ceiling);
  const ceilY = ceils.length ? Math.max(...ceils.map(f => f.box.max.y)) : Math.max(all.max.y, floorY + 2.4);
  const rect = (y: number, m = 0.02) => [[all.min.x - m, all.min.z - m], [all.max.x + m, all.min.z - m], [all.max.x + m, all.max.z + m], [all.min.x - m, all.max.z + m]].map(([x, z]) => new THREE.Vector3(x, y, z));
  const add = (pts: THREE.Vector3[], n: THREE.Vector3, kind: number) => flats.push({ n, d: 0, kind, box: new THREE.Box3().setFromPoints(pts), pts });
  if (!floors.length) add(rect(floorY), new THREE.Vector3(0, 1, 0), KIND.floor);
  else T.poly(rect(floorY - 0.02, 0.3), new THREE.Vector3(0, 1, 0), KIND.floor, 0, group++);
  if (!ceils.length) add(rect(ceilY), new THREE.Vector3(0, -1, 0), KIND.ceiling);
  if (!flats.some(f => f.kind === KIND.wall)) {
    const r = rect(floorY);
    for (let i = 0; i < 4; i++) {
      const a = r[i], b = r[(i + 1) % 4];
      const n = new THREE.Vector3().subVectors(mid, a.clone().add(b).multiplyScalar(0.5)); n.y = 0;
      if (Math.abs(n.x * (b.x - a.x) + n.z * (b.z - a.z)) > 0) { const e = new THREE.Vector3().subVectors(b, a).normalize(); n.addScaledVector(e, -n.dot(e)); }
      add([a, b, b.clone().setY(ceilY), a.clone().setY(ceilY)], n.normalize(), KIND.wall);
    }
  }
  for (const f of flats) {
    f.d = -f.n.dot(f.pts[0]);
    T.poly(f.pts, f.n, f.kind, 0, group++);
  }

  // the scanned surfaces, without the parts the flat walls and floor already cover
  const near = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, n: THREE.Vector3) => flats.some(f => {
    if (Math.abs(n.dot(f.n)) < 0.75) return false;
    const e = f.kind === KIND.floor ? 0.045 : 0.07;
    for (const p of [a, b, c]) if (Math.abs(f.n.dot(p) + f.d) > e) return false;
    return f.box.clone().expandByScalar(0.12).containsPoint(a);
  });
  const q = new THREE.Vector3(), n = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  const total = gv.reduce((s, g) => s + g.idx.length / 3, 0);
  for (const g0 of gv) {
    const g = thin(g0.v, g0.idx, Math.max(500, (maxTris * (g0.idx.length / 3)) / Math.max(1, total)));
    const keep: number[] = [];
    for (let t = 0; t < g.idx.length; t += 3) {
      const a = g.v[g.idx[t]], b = g.v[g.idx[t + 1]], c = g.v[g.idx[t + 2]];
      n.crossVectors(e1.subVectors(b, a), e2.subVectors(c, a)).normalize();
      if (!near(a, b, c, n)) keep.push(t);
    }
    // with the walls gone, each separate thing gets its own colour
    const par = Int32Array.from(g.v, (_, i) => i);
    const find = (x: number) => { while (par[x] !== x) x = par[x] = par[par[x]]; return x; };
    for (const t of keep) { par[find(g.idx[t])] = find(g.idx[t + 1]); par[find(g.idx[t + 1])] = find(g.idx[t + 2]); }
    const size = new Map<number, number>();
    for (const t of keep) { const r = find(g.idx[t]); size.set(r, (size.get(r) || 0) + 1); }
    const tint = new Map<number, number>();
    for (const t of keep) {
      const r = find(g.idx[t]);
      if (size.get(r)! < 6) continue; // specks of scan noise
      if (!tint.has(r)) tint.set(r, 1 + (tint.size % 12));
      const a = g.v[g.idx[t]], b = g.v[g.idx[t + 1]], c = g.v[g.idx[t + 2]];
      q.copy(a).add(b).add(c).divideScalar(3);
      let kind: number = KIND.other, tn = tint.get(r)!;
      for (let i = 0; i < boxes.length; i++) {
        const x = boxes[i];
        if (x.kind === KIND.floor || x.kind === KIND.wall || x.kind === KIND.ceiling) continue;
        if (x.local.containsPoint(e1.copy(q).applyMatrix4(x.inv))) { kind = x.kind; tn = 1 + (i % 12); break; }
      }
      T.tri(a, b, c, kind, tn, 0);
    }
  }
  // no full mesh (older headsets): use the furniture boxes, then flat tables and seats
  if (!gv.length) {
    boxes.forEach((b, i) => {
      if (b.kind === KIND.floor || b.kind === KIND.wall || b.kind === KIND.ceiling) return;
      const gr = group++;
      for (let t = 0; t < b.idx.length; t += 3) T.fine(b.v[b.idx[t]], b.v[b.idx[t + 1]], b.v[b.idx[t + 2]], b.kind, 1 + (i % 12), gr * 1000 + t);
    });
    if (!boxes.length) props.forEach((p, i) => {
      const pts = p.polygon.map(v => new THREE.Vector3(v.x, v.y, v.z).applyMatrix4(p.m));
      const up = new THREE.Vector3(0, 1, 0).transformDirection(p.m), kind = kindOf(p.label);
      T.poly(pts, up, kind, 1 + (i % 12), group++);
      if (up.y < 0.8) return;
      const low = kind === KIND.soft ? floorY : pts[0].y - 0.05;
      const c = pts.reduce((s, v) => s.add(v), new THREE.Vector3()).divideScalar(pts.length);
      pts.forEach((a, j) => {
        const b = pts[(j + 1) % pts.length], out = a.clone().add(b).multiplyScalar(0.5).sub(c).setY(0);
        T.poly([a, b, b.clone().setY(low), a.clone().setY(low)], out, kind, 1 + (i % 12), group++);
      });
      if (kind !== KIND.soft) T.poly(pts.map(v => v.clone().setY(low)), new THREE.Vector3(0, -1, 0), kind, 1 + (i % 12), group++);
    });
  }
  const s = spawn.clone();
  s.x = THREE.MathUtils.clamp(s.x, all.min.x + 0.2, all.max.x - 0.2);
  s.z = THREE.MathUtils.clamp(s.z, all.min.z + 0.2, all.max.z - 0.2);
  s.y = floorY;
  return T.done(s);
}
