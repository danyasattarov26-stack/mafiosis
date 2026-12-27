import * as THREE from 'three';
import { KIND, kindOf, RoomData, Tris } from './data';
import { fit, FLAT_THINGS, inside, Thing, upright, Wall } from './fit';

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

/** big upright surfaces around the edge of a scan, for headsets that don't say where the walls are: four lines, or fewer */
function findWalls(gv: { v: THREE.Vector3[]; idx: ArrayLike<number> }[], mid: THREE.Vector3): { turn: number; walls: { n: THREE.Vector3; d: number }[] } {
  const hist = new Float32Array(90), tris: { a: number; at: THREE.Vector3; n: THREE.Vector3 }[] = [], n = new THREE.Vector3(), e = new THREE.Vector3();
  for (const g of gv) for (let t = 0; t < g.idx.length; t += 3) {
    const a = g.v[g.idx[t]], b = g.v[g.idx[t + 1]], c = g.v[g.idx[t + 2]];
    n.crossVectors(n.subVectors(b, a), e.subVectors(c, a)); const area = n.length() / 2; if (area < 1e-6) continue;
    n.divideScalar(area * 2); if (Math.abs(n.y) > 0.3) continue;
    const deg = Math.round(THREE.MathUtils.radToDeg(Math.atan2(n.x, n.z)) + 360) % 90;
    for (let k = -2; k <= 2; k++) hist[(deg + k + 90) % 90] += area / (1 + Math.abs(k));
    tris.push({ a: area, at: a.clone().add(b).add(c).divideScalar(3), n: n.clone() });
  }
  let turn = THREE.MathUtils.degToRad(hist.indexOf(Math.max(...hist))), walls: { n: THREE.Vector3; d: number }[] = [];
  // first from the way surfaces face, then from the line each wall actually follows, which bumps can't throw off
  for (let pass = 0; pass < 4; pass++) {
    walls = []; let lean = 0, weight = 0;
    for (let k = 0; k < 4; k++) {
      const r = turn + (k * Math.PI) / 2, out = new THREE.Vector3(Math.sin(r), 0, Math.cos(r)), side = new THREE.Vector3(out.z, 0, -out.x), bins = new Map<number, number>();
      const mine = tris.filter(t => Math.abs(t.n.dot(out)) > 0.8).map(t => { const q = t.at.clone().sub(mid); return { a: t.a, d: q.dot(out), s: q.dot(side) }; });
      for (const t of mine) { const i = Math.round(t.d / 0.05); if (i > 0) bins.set(i, (bins.get(i) || 0) + t.a); }
      const near = (i: number) => { let x = 0; for (let j = -2; j <= 2; j++) x += bins.get(i + j) || 0; return x; };
      let at = 0, most = 0; for (const i of bins.keys()) most = Math.max(most, near(i));
      // the outermost surface that's at least half as big as the biggest one facing this way
      for (const i of bins.keys()) if (near(i) > Math.max(1, most * 0.5) && i > at) at = i;
      if (!at) continue;
      while (near(at - 1) > near(at)) at--;
      let w = 0, md = 0, ms = 0, ss = 0, sd = 0; const on = mine.filter(t => Math.abs(t.d - at * 0.05) < (pass ? 0.1 : 0.2));
      for (const t of on) { w += t.a; md += t.a * t.d; ms += t.a * t.s; } md /= w; ms /= w;
      for (const t of on) { ss += t.a * (t.s - ms) ** 2; sd += t.a * (t.s - ms) * (t.d - md); }
      lean += sd; weight += ss; walls.push({ n: out.negate(), d: md });
    }
    if (weight > 0 && pass < 3) turn -= THREE.MathUtils.clamp(lean / weight, -0.1, 0.1);
  }
  return { turn, walls };
}

/** triangles of upright surfaces that run most of the way from floor to ceiling: walls the headset didn't name */
function tallWalls(g: { v: THREE.Vector3[]; idx: ArrayLike<number> }, keep: number[], lo: number, hi: number): Set<number> {
  const cell = new Map<string, { min: number; max: number; t: number[] }>(), n = new THREE.Vector3(), e = new THREE.Vector3(), out = new Set<number>();
  for (const t of keep) {
    const a = g.v[g.idx[t]], b = g.v[g.idx[t + 1]], c = g.v[g.idx[t + 2]];
    n.crossVectors(n.subVectors(b, a), e.subVectors(c, a)).normalize(); if (Math.abs(n.y) > 0.35) continue;
    const k = Math.round((a.x + b.x + c.x) / 0.9) + ',' + Math.round((a.z + b.z + c.z) / 0.9), x = cell.get(k) || cell.set(k, { min: Infinity, max: -Infinity, t: [] }).get(k)!;
    x.min = Math.min(x.min, a.y, b.y, c.y); x.max = Math.max(x.max, a.y, b.y, c.y); x.t.push(t);
  }
  for (const x of cell.values()) if (x.max - x.min > (hi - lo) * 0.8) for (const t of x.t) out.add(t);
  return out;
}

/** even out the bumps of a scan without shrinking it */
function smooth(v: THREE.Vector3[], idx: ArrayLike<number>) {
  const sum = v.map(() => new THREE.Vector3()), cnt = new Float32Array(v.length);
  for (const k of [0.5, -0.53, 0.5, -0.53]) {
    sum.forEach(s => s.set(0, 0, 0)); cnt.fill(0);
    for (let t = 0; t < idx.length; t += 3) for (let j = 0; j < 3; j++) { const a = idx[t + j], b = idx[t + ((j + 1) % 3)]; sum[a].add(v[b]); sum[b].add(v[a]); cnt[a]++; cnt[b]++; }
    v.forEach((p, i) => { if (cnt[i]) p.lerp(sum[i].divideScalar(cnt[i]), k); });
  }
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
  if (!floors.length) add(rect(floorY, 0.3), new THREE.Vector3(0, 1, 0), KIND.floor);
  else T.poly(rect(floorY - 0.02, 0.3), new THREE.Vector3(0, 1, 0), KIND.floor, 0, group++);
  if (!ceils.length) add(rect(ceilY, 0.3), new THREE.Vector3(0, -1, 0), KIND.ceiling);
  // walls the headset gave as thin blocks
  if (!flats.some(f => f.kind === KIND.wall)) for (const b of boxes) if (b.kind === KIND.wall) {
    const u = upright(b.v); let { r, w, d } = u; if (d > w) { r += Math.PI / 2; [w, d] = [d, w]; } if (d > 0.4 || w < 0.2) continue;
    const n = new THREE.Vector3(Math.sin(r), 0, Math.cos(r)); if (n.dot(mid.clone().sub(u.c)) < 0) n.negate();
    const x = new THREE.Vector3(n.z, 0, -n.x).multiplyScalar(w / 2), a = u.c.clone().addScaledVector(n, d / 2).sub(x), e = a.clone().addScaledVector(x, 2);
    add([a.setY(floorY), e.setY(floorY), e.clone().setY(ceilY), a.clone().setY(ceilY)], n, KIND.wall);
  }
  // or didn't give at all: find them in the scan
  if (!flats.some(f => f.kind === KIND.wall)) {
    const { walls } = findWalls(gv, mid);
    if (walls.length === 4) walls.forEach((w, i) => {
      const l = walls[(i + 1) % 4], q = walls[(i + 3) % 4], c = mid.clone().addScaledVector(w.n, -w.d);
      const a = c.clone().addScaledVector(l.n, -l.d).setY(floorY), b = c.clone().addScaledVector(q.n, -q.d).setY(floorY);
      add([a, b, b.clone().setY(ceilY), a.clone().setY(ceilY)], w.n, KIND.wall);
    });
  }
  // last resort: a box well outside everything that was scanned, so it can never show through a real wall
  if (!flats.some(f => f.kind === KIND.wall)) {
    const r = rect(floorY, gv.length ? 0.3 : 0.02);
    for (let i = 0; i < 4; i++) {
      const a = r[i], b = r[(i + 1) % 4];
      const n = new THREE.Vector3().subVectors(mid, a.clone().add(b).multiplyScalar(0.5)); n.y = 0;
      const e = new THREE.Vector3().subVectors(b, a).normalize(); n.addScaledVector(e, -n.dot(e));
      add([a, b, b.clone().setY(ceilY), a.clone().setY(ceilY)], n.normalize(), KIND.wall);
    }
  }

  // every wall faces into the room, and a wall that was reported twice counts once: two on top of each other flicker
  const ground = flats.filter(f => f.kind === KIND.floor).map(f => f.pts), over = (p: THREE.Vector3) => ground.some(g => { let c = false; for (let i = 0, j = g.length - 1; i < g.length; j = i++) if (g[i].z > p.z !== g[j].z > p.z && p.x < ((g[j].x - g[i].x) * (p.z - g[i].z)) / (g[j].z - g[i].z) + g[i].x) c = !c; return c; });
  const upWall = (f: Flat) => f.kind === KIND.wall && Math.abs(f.n.y) < 0.3, size = (f: Flat) => { const s = f.box.getSize(new THREE.Vector3()); return Math.hypot(s.x, s.z) * s.y; };
  for (const f of flats) if (upWall(f)) {
    const c = f.box.getCenter(new THREE.Vector3()), a = over(c.clone().addScaledVector(f.n, 0.25)), b = over(c.clone().addScaledVector(f.n, -0.25));
    if (a === b ? f.n.dot(mid.clone().sub(c)) < 0 : b) f.n.negate();
  }
  for (const a of flats.filter(upWall).sort((x, y) => size(y) - size(x))) for (let i = flats.length - 1; i >= 0; i--) {
    const b = flats[i]; if (b === a || !flats.includes(a) || !upWall(b) || size(b) > size(a) || b.n.dot(a.n) < 0.98) continue;
    if (b.pts.every(p => Math.abs(p.clone().sub(a.pts[0]).dot(a.n)) < 0.12) && a.box.clone().expandByScalar(0.15).containsBox(b.box)) flats.splice(i, 1);
  }

  // real furniture, windows and doors in place of what the headset named
  const things: Thing[] = [], walls: Wall[] = flats.filter(f => f.kind === KIND.wall && Math.abs(f.n.y) < 0.3).map(f => ({ n: f.n.clone().setY(0).normalize(), at: f.pts[0], pts: f.pts }));
  const seen = (u: { c: THREE.Vector3; w: number; d: number }) => { const k = Math.hypot(u.w, u.d) / 2, o: THREE.Vector3[] = []; for (const g of gv) for (const p of g.v) if (Math.hypot(p.x - u.c.x, p.z - u.c.z) < k) o.push(p); return o; };
  /** the heights where a shelf's scan has level surfaces as wide as the shelf */
  const boards = (u: { c: THREE.Vector3; w: number; d: number; r: number; lo: number; hi: number }) => {
    const box: Thing = { m: '', p: [u.c.x, u.lo, u.c.z], s: [u.w, u.hi - u.lo, u.d], r: u.r }, by = new Map<number, number>(), n = new THREE.Vector3(), e = new THREE.Vector3(), q = new THREE.Vector3();
    for (const g of gv) for (let t = 0; t < g.idx.length; t += 3) {
      const a = g.v[g.idx[t]], b = g.v[g.idx[t + 1]], c = g.v[g.idx[t + 2]]; if (!inside(q.copy(a).add(b).add(c).divideScalar(3), box, 0.02, 0.02)) continue;
      n.crossVectors(n.subVectors(b, a), e.subVectors(c, a)); const area = n.length() / 2; if (area < 1e-7 || Math.abs(n.y) / (area * 2) < 0.88) continue;
      const k = Math.round(q.y / 0.03); by.set(k, (by.get(k) || 0) + area);
    }
    const near = (k: number) => (by.get(k - 1) || 0) + (by.get(k) || 0) + (by.get(k + 1) || 0), out: number[] = [];
    for (const k of [...by.keys()].sort((a, b) => near(b) - near(a))) if (near(k) > u.w * u.d * 0.3 && out.every(y => Math.abs(y - k * 0.03) > 0.14)) out.push(k * 0.03);
    return out.sort((a, b) => a - b).filter(y => y > u.lo + 0.12 && y < u.hi - 0.12);
  };
  /** nothing pokes through a wall: whatever does is moved back into the room */
  const indoors = (t: Thing) => {
    for (const w of walls) {
      const x = new THREE.Vector3(w.n.z, 0, -w.n.x), on = w.pts.map(p => p.clone().sub(w.at).dot(x)), c = new THREE.Vector3(...t.p).sub(w.at), k = c.dot(x);
      if (k < Math.min(...on) || k > Math.max(...on) || t.p[1] > Math.max(...w.pts.map(p => p.y))) continue;
      const a = Math.atan2(w.n.x, w.n.z) - t.r, half = (Math.abs(Math.cos(a)) * t.s[2] + Math.abs(Math.sin(a)) * t.s[0]) / 2, gap = c.dot(w.n) - half;
      if (gap < 0.012 && gap > -0.45) { t.p[0] += w.n.x * (0.012 - gap); t.p[2] += w.n.z * (0.012 - gap); }
    }
  };
  const put = (label: string, pts: THREE.Vector3[]) => {
    const u = upright(pts), t = fit(label, u, seen(u), walls, floorY, mid, /shelf|storage|bookcase/i.test(label) ? boards(u) : []);
    if (!t) return false;
    if (!FLAT_THINGS.includes(t.m) && t.m !== 'tv') indoors(t);
    if (!things.some(o => o.m === t.m && Math.hypot(o.p[0] - t.p[0], o.p[2] - t.p[2]) < 0.4 && Math.abs(o.p[1] - t.p[1]) < 0.4)) things.push(t);
    return true;
  };
  const made = new Set<object>();
  for (const b of boxes) if (put(b.label, b.v)) made.add(b);
  for (const p of props) {
    const pts = p.polygon.map(v => new THREE.Vector3(v.x, v.y, v.z).applyMatrix4(p.m)), k = kindOf(p.label), n = new THREE.Vector3(0, 1, 0).transformDirection(p.m);
    if (n.y > 0.8 && !things.some(t => inside(pts.reduce((s, v) => s.add(v), new THREE.Vector3()).divideScalar(pts.length), t, 0.1, 0.1))) {
      // only its top was found: reach down to the floor, and up for the back of a seat
      const y = pts[0].y; for (const q of [...pts]) pts.push(q.clone().setY(k === KIND.soft ? Math.max(y, floorY + 0.85) : floorY), q.clone().setY(floorY));
      if (k === KIND.soft || k === KIND.wood) { if (put(p.label, pts)) made.add(p); }
    } else if (Math.abs(n.y) < 0.3 && put(p.label, pts)) made.add(p);
  }
  const covered = (q: THREE.Vector3) => things.some(t => FLAT_THINGS.includes(t.m) ? inside(q, { ...t, s: [t.s[0], t.s[1], 0.5] }, 0.04, 0.04) : /sofa|seat|chaise|corner|chair|bed/.test(t.m) ? inside(q, t, 0.12, 0.18) : t.m === 'tv' ? inside(q, { ...t, s: [t.s[0], t.s[1], 0.3] }, 0.05, 0.05) : inside(q, t, 0.06, 0.03));

  for (const f of flats) {
    f.d = -f.n.dot(f.pts[0]);
    // windows sit in real holes, so there's no wall right behind the glass
    const holes: THREE.Vector3[][] = [];
    if (upWall(f)) {
      const x = new THREE.Vector3(f.n.z, 0, -f.n.x).normalize(), on = f.pts.map(p => p.clone().sub(f.pts[0]).dot(x)), l = Math.min(...on) + 0.02, r = Math.max(...on) - 0.02, lo = f.box.min.y + 0.02, hi = f.box.max.y - 0.02;
      const taken: number[][] = [];
      for (const t of things) {
        const q = new THREE.Vector3(...t.p).sub(f.pts[0]); if (t.m !== 'window' || t.h || f.pts.length > 5 || Math.abs(q.dot(f.n)) > 0.02 || Math.abs(Math.sin(t.r) * f.n.x + Math.cos(t.r) * f.n.z) < 0.98) continue;
        const k = q.dot(x), a = Math.max(l, k - t.s[0] / 2), b = Math.min(r, k + t.s[0] / 2), c = Math.max(lo, t.p[1]), d = Math.min(hi, t.p[1] + t.s[1]);
        if (b - a < 0.2 || d - c < 0.2 || taken.some(z => a < z[1] + 0.02 && b > z[0] - 0.02 && c < z[3] + 0.02 && d > z[2] - 0.02)) continue;
        taken.push([a, b, c, d]);
        const m = f.pts[0].clone().addScaledVector(x, (a + b) / 2); t.p = [m.x, c, m.z]; t.s = [b - a, d - c, t.s[2]]; t.h = true; t.r = Math.atan2(f.n.x, f.n.z);
        holes.push([[a, c], [b, c], [b, d], [a, d]].map(([u, y]) => { const s = u === a ? 1 : -1, o = y === c ? 1 : -1; return f.pts[0].clone().addScaledVector(x, u + s * 0.012).setY(y + o * 0.012); }));
      }
    }
    T.poly(f.pts, f.n, f.kind, 0, group++, holes);
  }
  // skirting boards, except across doors
  for (const w of walls) {
    const x = new THREE.Vector3(w.n.z, 0, -w.n.x), on = w.pts.map(p => p.clone().sub(w.at).dot(x)), end = Math.max(...on);
    const gaps = things.filter(t => t.m === 'door' && Math.abs(new THREE.Vector3(...t.p).sub(w.at).dot(w.n)) < 0.1).map(t => { const m = new THREE.Vector3(...t.p).sub(w.at).dot(x); return [m - t.s[0] / 2, m + t.s[0] / 2]; }).sort((a, b) => a[0] - b[0]);
    if (Math.min(...w.pts.map(p => p.y)) > floorY + 0.15) continue;
    let from = Math.min(...on);
    for (const [a, b] of [...gaps, [end, end]]) {
      if (a - from > 0.05) {
        const P = (k: number, out: number, y: number) => w.at.clone().addScaledVector(x, k).addScaledVector(w.n, out).setY(floorY + y);
        T.poly([P(from, 0.014, 0), P(a, 0.014, 0), P(a, 0.014, 0.085), P(from, 0.014, 0.085)], w.n, KIND.trim, 0, group++);
        T.poly([P(from, 0, 0.085), P(a, 0, 0.085), P(a, 0.014, 0.085), P(from, 0.014, 0.085)], new THREE.Vector3(0, 1, 0), KIND.trim, 0, group++);
      }
      from = Math.max(from, b);
    }
  }

  // the scanned surfaces, without the parts the flat walls and floor already cover
  const near = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, n: THREE.Vector3) => flats.some(f => {
    // on the wall itself, whichever way its bumps face
    const e = f.kind === KIND.floor ? 0.045 : Math.abs(n.dot(f.n)) < 0.5 ? 0.09 : 0.15;
    for (const p of [a, b, c]) if (Math.abs(f.n.dot(p) + f.d) > e) return false;
    return f.box.clone().expandByScalar(0.2).containsPoint(a);
  });
  /** behind a wall, where nothing of this room can be */
  const beyond = (p: THREE.Vector3) => p.y > ceilY - 0.02 || walls.some(w => { const c = e1.subVectors(p, w.at), out = c.dot(w.n); if (out > 0.015 || out < -0.6) return false; const k = c.x * w.n.z - c.z * w.n.x; let lo = Infinity, hi = -Infinity; for (const o of w.pts) { const j = (o.x - w.at.x) * w.n.z - (o.z - w.at.z) * w.n.x; lo = Math.min(lo, j); hi = Math.max(hi, j); } return k > lo && k < hi; });
  const q = new THREE.Vector3(), n = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  const total = gv.reduce((s, g) => s + g.idx.length / 3, 0);
  for (const g0 of gv) {
    const g = thin(g0.v, g0.idx, Math.max(500, (maxTris * (g0.idx.length / 3)) / Math.max(1, total)));
    const keep: number[] = [];
    for (let t = 0; t < g.idx.length; t += 3) {
      const a = g.v[g.idx[t]], b = g.v[g.idx[t + 1]], c = g.v[g.idx[t + 2]];
      n.crossVectors(e1.subVectors(b, a), e2.subVectors(c, a)).normalize();
      if (!near(a, b, c, n) && !beyond(a) && !beyond(b) && !beyond(c) && !covered(q.copy(a).add(b).add(c).divideScalar(3))) keep.push(t);
    }
    smooth(g.v, keep.flatMap(t => [g.idx[t], g.idx[t + 1], g.idx[t + 2]]));
    const tall = tallWalls(g, keep, floorY, ceilY);
    // with the walls gone, each separate thing gets its own colour
    const par = Int32Array.from(g.v, (_, i) => i);
    const find = (x: number) => { while (par[x] !== x) x = par[x] = par[par[x]]; return x; };
    for (const t of keep) { par[find(g.idx[t])] = find(g.idx[t + 1]); par[find(g.idx[t + 1])] = find(g.idx[t + 2]); }
    // scraps that never leave the wall (its own bumps, a curtain, a radiator) would only look like peeling paint
    const off = new Map<number, number>(), size = new Map<number, number>(), clear = new Map<number, number>();
    // and scraps around real furniture are only the edges of what it replaced
    for (const t of keep) { const r = find(g.idx[t]), p = g.v[g.idx[t]]; if (!things.some(o => inside(p, o, 0.3, 0.3))) clear.set(r, (clear.get(r) || 0) + 1); }
    for (const t of keep) { const r = find(g.idx[t]); let d = off.get(r) || 0; if (d < 0.25) for (let j = 0; j < 3; j++) { const p = g.v[g.idx[t + j]]; let m = 9; for (const w of walls) m = Math.min(m, Math.abs(e1.subVectors(p, w.at).dot(w.n))); d = Math.max(d, m); } off.set(r, d); }
    for (const t of keep) { const r = find(g.idx[t]); size.set(r, (size.get(r) || 0) + 1); }
    const tint = new Map<number, number>();
    for (const t of keep) {
      const r = find(g.idx[t]);
      if (size.get(r)! < 14 || off.get(r)! < 0.25 || (size.get(r)! < 400 && (clear.get(r) || 0) < size.get(r)! * 0.1)) continue; // specks of scan noise
      if (!tint.has(r)) tint.set(r, 1 + (tint.size % 12));
      const a = g.v[g.idx[t]], b = g.v[g.idx[t + 1]], c = g.v[g.idx[t + 2]];
      q.copy(a).add(b).add(c).divideScalar(3);
      let kind: number = KIND.other, tn = tint.get(r)!;
      for (let i = 0; i < boxes.length; i++) {
        const x = boxes[i];
        if (x.kind === KIND.floor || x.kind === KIND.wall || x.kind === KIND.ceiling) continue;
        if (x.local.containsPoint(e1.copy(q).applyMatrix4(x.inv))) { kind = x.kind; tn = 1 + (i % 12); break; }
      }
      if (kind === KIND.other && tall.has(t)) kind = KIND.wall;
      T.tri(a, b, c, kind, tn, 0);
    }
  }
  // no full mesh (older headsets): use the furniture boxes, then flat tables and seats
  if (!gv.length) {
    boxes.forEach((b, i) => {
      if (made.has(b) || b.kind === KIND.floor || b.kind === KIND.wall || b.kind === KIND.ceiling) return;
      const gr = group++;
      for (let t = 0; t < b.idx.length; t += 3) T.fine(b.v[b.idx[t]], b.v[b.idx[t + 1]], b.v[b.idx[t + 2]], b.kind, 1 + (i % 12), gr * 1000 + t);
    });
    if (!boxes.length) props.forEach((p, i) => {
      if (made.has(p)) return;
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
  return { ...T.done(s), things };
}
