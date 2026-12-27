import * as THREE from 'three';

/** what a surface is made of */
export const KIND = { other: 0, floor: 1, wall: 2, ceiling: 3, soft: 4, wood: 5, glass: 6, trim: 7 } as const;

/** a room as plain triangles, in real metres; small enough to send to a friend */
export interface RoomData { pos: Float32Array; idx: Uint32Array; /** per triangle */ kind: Uint8Array; tint: Uint8Array; spawn: [number, number, number]; /** what it really looks like, from a phone scan */ photo?: import('./photo').Photo; /** real furniture in place of scanned lumps */ things?: import('./fit').Thing[] }

export const K = 8; // one real metre is 8 game metres: a 1.7 m player is about 21 cm tall

export function kindOf(label = ''): number {
  const l = label.toLowerCase();
  if (l === 'floor') return KIND.floor;
  if (l === 'ceiling') return KIND.ceiling;
  if (l.includes('wall') && !l.includes('art')) return KIND.wall;
  if (/couch|sofa|bed|chair|seat/.test(l)) return KIND.soft;
  if (/table|desk|shelf|storage|cabinet|door/.test(l)) return KIND.wood;
  if (/window|screen/.test(l)) return KIND.glass;
  return KIND.other;
}

async function pipe(b: Uint8Array, s: any): Promise<Uint8Array> {
  return new Uint8Array(await new Response(new Blob([b as any]).stream().pipeThrough(s)).arrayBuffer());
}

const MAX_V = 200000, MAX_T = 400000;

/** quantised to 1 mm, delta coded and gzipped */
export async function pack(r: RoomData): Promise<Uint8Array> {
  const nv = r.pos.length / 3, nt = r.idx.length / 3;
  const min = [Infinity, Infinity, Infinity];
  for (let i = 0; i < r.pos.length; i++) min[i % 3] = Math.min(min[i % 3], r.pos[i]);
  const head = new Float64Array([0x524c31, nv, nt, ...min, ...r.spawn]);
  const p = new Int32Array(nv * 3), ix = new Int32Array(nt * 3);
  for (let i = 0; i < p.length; i++) p[i] = Math.round((r.pos[i] - min[i % 3]) * 1000);
  for (let i = p.length - 1; i >= 3; i--) p[i] -= p[i - 3];
  for (let i = 0; i < ix.length; i++) ix[i] = r.idx[i] - (i ? r.idx[i - 1] : 0);
  const out = new Uint8Array(head.byteLength + p.byteLength + ix.byteLength + nt * 2);
  let o = 0;
  for (const a of [head, p, ix, r.kind, r.tint]) { out.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), o); o += a.byteLength; }
  return pipe(out, new CompressionStream('gzip'));
}

/** throws on anything that isn't a sane room: this comes from another player */
export async function unpack(z: Uint8Array): Promise<RoomData> {
  if (z.byteLength > 12e6) throw new Error('room too big');
  // stop a small file that unpacks to something huge
  const rd = new Blob([z as any]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const parts: Uint8Array[] = []; let size = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; size += value.byteLength; if (size > 20e6) throw new Error('room too big'); parts.push(value); }
  const b = new Uint8Array(size); let o = 0;
  for (const p of parts) { b.set(p, o); o += p.byteLength; }
  if (size < 72) throw new Error('bad room');
  const head = new Float64Array(b.buffer, 0, 9);
  const nv = head[1], nt = head[2];
  if (head[0] !== 0x524c31 || !(nv > 2 && nv <= MAX_V) || !(nt > 0 && nt <= MAX_T) || !Number.isInteger(nv) || !Number.isInteger(nt)) throw new Error('bad room');
  if (size !== 72 + nv * 12 + nt * 12 + nt * 2) throw new Error('bad room');
  if (![...head].every(Number.isFinite)) throw new Error('bad room');
  const p = new Int32Array(b.buffer, 72, nv * 3).slice(), ix = new Int32Array(b.buffer, 72 + nv * 12, nt * 3).slice();
  const pos = new Float32Array(nv * 3), idx = new Uint32Array(nt * 3);
  for (let i = 0; i < p.length; i++) { if (i >= 3) p[i] += p[i - 3]; pos[i] = p[i] / 1000 + head[3 + (i % 3)]; if (Math.abs(pos[i]) > 100) throw new Error('bad room'); }
  for (let i = 0; i < ix.length; i++) { if (i) ix[i] += ix[i - 1]; if (ix[i] < 0 || ix[i] >= nv) throw new Error('bad room'); idx[i] = ix[i]; }
  const at = 72 + nv * 12 + nt * 12;
  return { pos, idx, kind: b.slice(at, at + nt), tint: b.slice(at + nt), spawn: [head[6], head[7], head[8]] };
}

export const toB64 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };
export const fromB64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));

/** collects triangles, welding equal points */
export class Tris {
  pos: number[] = []; idx: number[] = []; kind: number[] = []; tint: number[] = [];
  private seen = new Map<string, number>();
  v(p: THREE.Vector3, group: number): number {
    const k = group + ':' + Math.round(p.x * 500) + ',' + Math.round(p.y * 500) + ',' + Math.round(p.z * 500);
    let i = this.seen.get(k);
    if (i === undefined) { i = this.pos.length / 3; this.pos.push(p.x, p.y, p.z); this.seen.set(k, i); }
    return i;
  }
  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, kind: number, tint: number, group: number) {
    const i = this.v(a, group), j = this.v(b, group), k = this.v(c, group);
    if (i === j || j === k || i === k) return;
    this.idx.push(i, j, k); this.kind.push(kind); this.tint.push(tint);
  }
  /** split until no edge is longer than `edge`, so light can vary across big flat walls */
  fine(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, kind: number, tint: number, group: number, edge = 0.4, depth = 0) {
    const ab = a.distanceTo(b), bc = b.distanceTo(c), ca = c.distanceTo(a), m = Math.max(ab, bc, ca);
    if (m <= edge || depth > 12) return this.tri(a, b, c, kind, tint, group);
    const mid = (p: THREE.Vector3, q: THREE.Vector3) => p.clone().add(q).multiplyScalar(0.5);
    if (m === ab) { const x = mid(a, b); this.fine(a, x, c, kind, tint, group, edge, depth + 1); this.fine(x, b, c, kind, tint, group, edge, depth + 1); }
    else if (m === bc) { const x = mid(b, c); this.fine(a, b, x, kind, tint, group, edge, depth + 1); this.fine(a, x, c, kind, tint, group, edge, depth + 1); }
    else { const x = mid(c, a); this.fine(a, b, x, kind, tint, group, edge, depth + 1); this.fine(x, b, c, kind, tint, group, edge, depth + 1); }
  }
  /** a flat polygon; its corners are turned so the front faces `front` */
  poly(pts: THREE.Vector3[], front: THREE.Vector3, kind: number, tint: number, group: number, holes: THREE.Vector3[][] = []) {
    if (pts.length < 3) return;
    const n = front.clone().normalize();
    const u = Math.abs(n.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0).cross(n).normalize();
    const w = n.clone().cross(u).normalize();
    const on = (p: THREE.Vector3) => new THREE.Vector2(p.dot(u), p.dot(w)), flat = pts.map(on);
    if (THREE.ShapeUtils.isClockWise(flat)) { flat.reverse(); pts = [...pts].reverse(); }
    const all = [...pts, ...holes.flat()];
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(flat, holes.map(h => h.map(on)))) this.fine(all[a], all[b], all[c], kind, tint, group);
  }
  box(min: THREE.Vector3, max: THREE.Vector3, inward: boolean, kind: (axis: number, sign: number) => number, tint: number, group: number) {
    for (let a = 0; a < 3; a++) for (const s of [-1, 1]) {
      const b = (a + 1) % 3, c = (a + 2) % 3;
      const pts = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([i, j]) => {
        const p = new THREE.Vector3();
        p.setComponent(a, s < 0 ? min.getComponent(a) : max.getComponent(a));
        p.setComponent(b, i ? max.getComponent(b) : min.getComponent(b));
        p.setComponent(c, j ? max.getComponent(c) : min.getComponent(c));
        return p;
      });
      const n = new THREE.Vector3(); n.setComponent(a, inward ? -s : s);
      this.poly(pts, n, kind(a, s), tint, group * 8 + a * 2 + (s > 0 ? 1 : 0));
    }
  }
  done(spawn: THREE.Vector3): RoomData {
    return { pos: new Float32Array(this.pos), idx: new Uint32Array(this.idx), kind: new Uint8Array(this.kind), tint: new Uint8Array(this.tint), spawn: [spawn.x, spawn.y, spawn.z] };
  }
}
