import * as THREE from 'three';

/** a real piece of furniture standing in for something the headset scanned; metres */
export interface Thing { m: string; /** middle of its underside */ p: [number, number, number]; /** width, height, depth */ s: [number, number, number]; /** turn around the up axis */ r: number; /** mirrored left to right */ f?: boolean; /** a shelf's boards: heights above its underside */ b?: number[]; /** a window set into a hole in its wall */ h?: boolean }

/** each model's own size, and an 8x8 picture of its height from above (0-9, back row first) */
export const MODELS: Record<string, { size: [number, number, number]; top: string }> = {
  sofa: { size: [1.85, 0.8, 0.93], top: '7777777799999999999999997777777775444457744444477444444774444447' },
  loveseat: { size: [1.5, 0.97, 0.99], top: '9999999999999999999999986777777665555556655555566555555665555556' },
  chaise: { size: [2.32, 1.06, 1.86], top: '9999999999999999655555566555555665555556000005550000055500000555' },
  corner: { size: [2.99, 0.86, 1.99], top: '9999999999989999966666579666665796500555965005559650055566500000' },
  armchair: { size: [1.27, 0.97, 1.04], top: '9999999999999999999999996666666666555566665555665555555555555555' },
  chair: { size: [0.7, 1.28, 0.7], top: '7899998778999987566666655455555555444455554444555544445504444440' },
  bed: { size: [2.12, 1.1, 2.17], top: '9999999944444444444444444444444444444444444444444444444444444444' },
  coffee: { size: [0.6, 0.44, 1.2], top: '' }, table: { size: [1.13, 0.8, 0.71], top: '' }, desk: { size: [1.4, 0.76, 0.55], top: '' },
  shelf: { size: [0.66, 1.07, 0.3], top: '' }, dresser: { size: [1.66, 0.93, 0.56], top: '' }, nightstand: { size: [0.55, 0.59, 0.4], top: '' }, wardrobe: { size: [1.29, 1.91, 0.51], top: '' },
  floorLamp: { size: [0.32, 1.62, 0.9], top: '' }, tableLamp: { size: [0.33, 0.62, 0.33], top: '' }, pendant: { size: [0.37, 0.7, 0.37], top: '' }, plant: { size: [0.17, 0.27, 0.18], top: '' },
  // made in code, flat against a wall
  window: { size: [1.2, 1.2, 0.1], top: '' }, door: { size: [0.9, 2, 0.1], top: '' }, art: { size: [0.8, 0.6, 0.04], top: '' }, tv: { size: [1.2, 0.7, 0.05], top: '' },
};
export const FLAT_THINGS = ['window', 'door', 'art'];

/** which models could stand in for a label, or none */
function choices(label: string): string[] {
  const l = label.toLowerCase();
  if (/couch|sofa/.test(l)) return ['sofa', 'loveseat', 'chaise', 'corner', 'armchair'];
  if (/bed/.test(l)) return ['bed'];
  if (/chair|seat/.test(l)) return ['chair', 'armchair'];
  if (/window/.test(l)) return ['window'];
  if (/door/.test(l) && !/frame/.test(l)) return ['door'];
  if (/art|picture|painting/.test(l)) return ['art'];
  if (/screen|tv|monitor/.test(l)) return ['tv'];
  if (/table|desk/.test(l)) return ['coffee', 'table', 'desk'];
  if (/shelf|bookcase/.test(l)) return ['shelf']; // whatever its size, a shelf looks like a shelf
  if (/storage|cabinet/.test(l)) return ['shelf', 'dresser', 'nightstand', 'wardrobe'];
  if (/lamp|light/.test(l)) return ['floorLamp', 'tableLamp', 'pendant'];
  if (/plant/.test(l)) return ['plant'];
  return [];
}

export interface Upright { c: THREE.Vector3; w: number; d: number; r: number; lo: number; hi: number }
/** the tightest upright box around some points */
export function upright(pts: THREE.Vector3[]): Upright {
  let best: Upright | null = null, area = Infinity, lo = Infinity, hi = -Infinity;
  for (const p of pts) { lo = Math.min(lo, p.y); hi = Math.max(hi, p.y); }
  for (let i = 0; i < 90; i++) {
    const r = (i * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r); let a = Infinity, b = -Infinity, e = Infinity, f = -Infinity;
    for (const p of pts) { const x = p.x * c - p.z * s, z = p.x * s + p.z * c; a = Math.min(a, x); b = Math.max(b, x); e = Math.min(e, z); f = Math.max(f, z); }
    const k = (b - a + 0.01) * (f - e + 0.01); if (k >= area) continue;
    area = k; const x = (a + b) / 2, z = (e + f) / 2;
    best = { c: new THREE.Vector3(x * c + z * s, lo, -x * s + z * c), w: b - a, d: f - e, r, lo, hi };
  }
  return best!;
}
/** a point in the box's own frame: x across, z toward its front, from its middle */
const local = (p: THREE.Vector3, c: THREE.Vector3, r: number): [number, number] => { const x = p.x - c.x, z = p.z - c.z; return [x * Math.cos(r) - z * Math.sin(r), x * Math.sin(r) + z * Math.cos(r)]; };
export const inside = (p: THREE.Vector3, t: Thing, side: number, up: number) => { const [x, z] = local(p, new THREE.Vector3(...t.p), t.r); return Math.abs(x) < t.s[0] / 2 + side && Math.abs(z) < t.s[2] / 2 + side && p.y > t.p[1] - side && p.y < t.p[1] + t.s[1] + up; };

/** how high the scan reaches in each of 8x8 cells, as a share of the box; -1 where it saw nothing */
function heights(pts: THREE.Vector3[], c: THREE.Vector3, r: number, w: number, d: number, lo: number, hi: number): number[] {
  const h = new Array(64).fill(-1);
  for (const p of pts) {
    const [x, z] = local(p, c, r), i = Math.floor((x / w + 0.5) * 8), j = Math.floor((z / d + 0.5) * 8);
    if (i < 0 || j < 0 || i > 7 || j > 7 || p.y > hi + 0.15) continue;
    h[j * 8 + i] = Math.max(h[j * 8 + i], Math.min(1, (p.y - lo) / (hi - lo)));
  }
  return h;
}

export interface Wall { n: THREE.Vector3; at: THREE.Vector3; /** ends, for how far it reaches */ pts: THREE.Vector3[] }

/** the model, turn and mirroring that match a scanned thing best; seen is the scanned surface near it */
export function fit(label: string, box: Upright, seen: THREE.Vector3[], walls: Wall[], floorY: number, mid: THREE.Vector3, boards: number[] = []): Thing | null {
  let all = choices(label); if (!all.length || (box.hi - box.lo < 0.03 && all[0] !== 'shelf')) return null;
  if (all.includes('shelf') && boards.length > 1) all = ['shelf']; // the scan shows its boards
  const lo = box.lo - floorY < 0.12 ? floorY : box.lo, h = Math.max(0.02, box.hi - lo), c = box.c.clone();
  if (FLAT_THINGS.includes(all[0]) || all[0] === 'tv') {
    const tv = all[0] === 'tv';
    let { r, w, d } = box; if (d > w) { r += Math.PI / 2; [w, d] = [d, w]; }
    if (d > 0.45 || w < 0.15 || h < 0.15) return null;
    const n = new THREE.Vector3(Math.sin(r), 0, Math.cos(r));
    if (n.dot(mid.clone().sub(c)) < 0) { r += Math.PI; n.negate(); }
    // flat on the wall it belongs to
    let near = tv ? 0.1 : 0.35, on: Wall | null = null;
    for (const x of walls) { const gap = c.clone().sub(x.at).dot(x.n); if (Math.abs(n.dot(x.n)) > 0.9 && Math.abs(gap) < near) { near = Math.abs(gap); on = x; } }
    if (on) { c.addScaledVector(on.n, -c.clone().sub(on.at).dot(on.n) + (tv ? 0.03 * Math.sign(mid.clone().sub(on.at).dot(on.n)) : 0)); const s = Math.sign(n.dot(on.n)) || 1; r = Math.atan2(on.n.x * s, on.n.z * s); }
    return { m: all[0], p: [c.x, lo, c.z], s: [w, h, MODELS[all[0]].size[2]], r };
  }
  // how far the wall is behind the thing, for each way it could face
  const behind = (r: number, d: number) => { const dir = new THREE.Vector3(-Math.sin(r), 0, -Math.cos(r)); let g = 2; for (const x of walls) { const k = -dir.dot(x.n); if (k < 0.8) continue; g = Math.min(g, Math.max(0, c.clone().sub(x.at).dot(x.n) / k - d / 2)); } return g; };
  let best: Thing | null = null, low = Infinity;
  for (const m of all) {
    if (m === 'pendant' && box.lo - floorY < 1.2) continue;
    if (m === 'floorLamp' && (h < 0.95 || box.lo - floorY > 0.3)) continue;
    if (m === 'tableLamp' && h >= 0.95 && lo === floorY) continue;
    const M = MODELS[m];
    for (let k = 0; k < 4; k++) {
      const r = box.r + (k * Math.PI) / 2, w = k % 2 ? box.d : box.w, d = k % 2 ? box.w : box.d;
      const g = M.top ? heights(seen, c, r, w, d, lo, box.hi) : [], known = g.filter(x => x >= 0).length;
      for (const f of /chaise|corner/.test(m) ? [false, true] : [false]) {
        let diff = 0; if (known >= 20) { g.forEach((x, i) => { if (x >= 0) diff += Math.abs(x - Number(M.top[f ? i - (i % 8) + 7 - (i % 8) : i]) / 9); }); diff /= known; } else if (M.top) diff = /chaise|corner/.test(m) ? 0.35 : 0.2;
        const size = (Math.abs(Math.log(w / M.size[0])) + Math.abs(Math.log(d / M.size[2])) + 0.7 * Math.abs(Math.log(h / M.size[1]))) / 3;
        const cost = diff * 2.2 + size * 0.55 + Math.min(1, behind(r, d)) * (known >= 20 ? 0.12 : 0.45);
        if (cost < low) { low = cost; best = { m, p: [c.x, lo, c.z], s: [w, h, d], r, ...(f ? { f: true } : {}) }; }
      }
    }
  }
  if (best?.m === 'shelf' && boards.length) best.b = boards.map(y => y - lo).filter(y => y > 0.1 && y < h - 0.1).slice(0, 12);
  // lamps and plants keep their shape
  if (best && /lamp|plant|pendant/i.test(best.m)) { const M = MODELS[best.m].size, k = best.m === 'pendant' ? 1 : h / M[1]; const top = lo + h; best.s = [M[0] * k, M[1] * k, M[2] * k]; if (best.m === 'pendant') best.p[1] = top - M[1]; }
  return best;
}

/** things sent by another player: null if anything about them is off */
export function readThings(d: any): Thing[] | null {
  if (!Array.isArray(d) || d.length > 80) return null;
  const n = (x: any, k: number) => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) <= k, out: Thing[] = [];
  for (const t of d) {
    if (!t || !Object.hasOwn(MODELS, t.m) || !n(t.r, 20) || !Array.isArray(t.p) || !Array.isArray(t.s) || t.p.length !== 3 || t.s.length !== 3 || !t.p.every((x: any) => n(x, 100)) || !t.s.every((x: any) => n(x, 12) && x > 0.005)) return null;
    out.push({ m: t.m, p: [t.p[0], t.p[1], t.p[2]], s: [t.s[0], t.s[1], t.s[2]], r: t.r, ...(t.f === true ? { f: true } : {}), ...(t.h === true ? { h: true } : {}), ...(Array.isArray(t.b) && t.b.length <= 12 && t.b.every((x: any) => n(x, 12) && x > 0) ? { b: [...t.b] } : {}) });
  }
  return out;
}
