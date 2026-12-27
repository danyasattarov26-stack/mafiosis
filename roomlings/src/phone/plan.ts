import * as THREE from 'three';
import { KIND, RoomData, Tris } from '../room/data';

/** a room marked out with a phone: metres, floor at y = 0, the person standing at x = z = 0 */
export type Thing = 'bed' | 'couch' | 'table' | 'cupboard' | 'other';
export interface Furniture { type: Thing; a: THREE.Vector2; b: THREE.Vector2; h: number }
export interface Plan { corners: THREE.Vector2[]; height: number; things: Furniture[] }
export const ARM = 0.25; // the phone swings round you about this far out
const V2 = THREE.Vector2, V3 = THREE.Vector3;

/** where the camera is and looks, from how the phone is turned */
export function phonePose(alpha: number, beta: number, gamma: number, screen: number, out = new THREE.Quaternion()): THREE.Quaternion {
  const d = Math.PI / 180;
  return out.setFromEuler(new THREE.Euler(beta * d, alpha * d, -gamma * d, 'YXZ'))
    .multiply(new THREE.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2))
    .multiply(new THREE.Quaternion().setFromAxisAngle(new V3(0, 0, 1), -screen * d));
}
/** turning on the spot carries the camera round in a small circle */
export function camPos(q: THREE.Quaternion, eye: number): THREE.Vector3 {
  const f = new V3(0, 0, -1).applyQuaternion(q), u = new V3(0, 1, 0).applyQuaternion(q);
  const h = new V3(f.x - u.x * f.y, 0, f.z - u.z * f.y);
  if (h.lengthSq() < 1e-6) return new V3(0, eye, 0);
  return h.normalize().multiplyScalar(ARM).setY(eye);
}
export function hitFloor(q: THREE.Quaternion, eye: number): THREE.Vector2 | null {
  const o = camPos(q, eye), f = new V3(0, 0, -1).applyQuaternion(q);
  if (f.y > -0.09) return null;
  const t = -o.y / f.y;
  return t > 12 ? null : new V2(o.x + f.x * t, o.z + f.z * t);
}
/** how high the camera is pointing on the upright plane through a and b */
export function hitUpright(q: THREE.Quaternion, eye: number, a: THREE.Vector2, b: THREE.Vector2): number | null {
  const o = camPos(q, eye), f = new V3(0, 0, -1).applyQuaternion(q);
  const n = new V2(b.y - a.y, a.x - b.x).normalize(), dn = f.x * n.x + f.z * n.y;
  if (Math.abs(dn) < 0.03) return null;
  const t = ((a.x - o.x) * n.x + (a.y - o.z) * n.y) / dn;
  return t > 0 ? o.y + f.y * t : null;
}
/** the wall the camera faces, and how high up it points */
export function hitWall(q: THREE.Quaternion, eye: number, c: THREE.Vector2[]): number | null {
  const o = camPos(q, eye), f = new V3(0, 0, -1).applyQuaternion(q);
  let best = Infinity;
  for (let i = 0; i < c.length; i++) { const t = rayEdge(new V2(o.x, o.z), new V2(f.x, f.z), c[i], c[(i + 1) % c.length]); if (t !== null && t < best) best = t; }
  return best < Infinity ? o.y + f.y * best : null;
}
function rayEdge(o: THREE.Vector2, d: THREE.Vector2, a: THREE.Vector2, b: THREE.Vector2): number | null {
  const ex = b.x - a.x, ey = b.y - a.y, det = d.x * ey - d.y * ex;
  if (Math.abs(det) < 1e-9) return null;
  const t = ((a.x - o.x) * ey - (a.y - o.y) * ex) / det, s = ((a.x - o.x) * d.y - (a.y - o.y) * d.x) / det;
  return t > 1e-4 && s >= -1e-6 && s <= 1 + 1e-6 ? t : null;
}

/** distance from o along unit d to the room's walls, floor or ceiling */
export function hitRoom(o: THREE.Vector3, d: THREE.Vector3, c: THREE.Vector2[], H: number): number {
  let best = d.y < -1e-6 ? -o.y / d.y : d.y > 1e-6 ? (H - o.y) / d.y : 50;
  for (let i = 0; i < c.length; i++) { // walls, written out because this runs a lot
    const a = c[i], b = c[(i + 1) % c.length], ex = b.x - a.x, ey = b.y - a.y, det = d.x * ey - d.z * ex;
    if (Math.abs(det) < 1e-9) continue;
    const t = ((a.x - o.x) * ey - (a.y - o.z) * ex) / det, s = ((a.x - o.x) * d.z - (a.y - o.z) * d.x) / det;
    if (t > 1e-4 && t < best && s >= 0 && s <= 1) best = t;
  }
  return best;
}

export const area = (c: THREE.Vector2[]) => Math.abs(THREE.ShapeUtils.area(c));
/** marks in order around you, so it doesn't matter which corner came first */
export const around = (c: THREE.Vector2[]) => [...c].sort((p, q) => Math.atan2(p.y, p.x) - Math.atan2(q.y, q.x));

/** rooms are nearly always square-cornered: straighten the walls when the marks say so */
export function square(c0: THREE.Vector2[]): THREE.Vector2[] {
  const c = around(c0), n = c.length;
  if (n < 4 || n % 2) return c;
  // the direction most of the wall length runs in, ignoring quarter turns
  let sx = 0, sy = 0;
  const dir = c.map((p, i) => { const q = c[(i + 1) % n], a = Math.atan2(q.y - p.y, q.x - p.x), l = p.distanceTo(q); sx += Math.cos(4 * a) * l; sy += Math.sin(4 * a) * l; return a; });
  const base = Math.atan2(sy, sx) / 4;
  const ax = dir.map(a => { const k = (a - base) / (Math.PI / 2), r = Math.round(k); return Math.abs(k - r) * 90 > 10 ? -1 : ((r % 2) + 2) % 2; });
  if (ax.some((a, i) => a < 0 || a === ax[(i + 1) % n])) return c;
  const u = new V2(Math.cos(base), Math.sin(base)), w = new V2(-u.y, u.x);
  // each wall keeps the average of its two ends, then corners are where walls meet
  const off = c.map((p, i) => { const q = c[(i + 1) % n], k = ax[i] ? u : w; return (p.dot(k) + q.dot(k)) / 2; });
  return c.map((_, i) => { const j = (i + n - 1) % n, x = ax[i] ? off[i] : off[j], y = ax[i] ? off[j] : off[i]; return u.clone().multiplyScalar(x).addScaledVector(w, y); });
}

const DEPTH: Record<Thing, number> = { bed: 2, couch: 0.9, table: 0.75, cupboard: 0.5, other: 0.5 };
/** from the two front floor corners: which way is back, and how deep it is (up to the wall if that's close) */
export function footprint(f: Furniture, corners: THREE.Vector2[]): { a: THREE.Vector2; u: THREE.Vector2; w: THREE.Vector2; len: number; depth: number } {
  let { a, b } = f;
  let u = b.clone().sub(a); const len = u.length(); u.divideScalar(len || 1);
  let w = new V2(-u.y, u.x);
  if (w.dot(a.clone().add(b)) < 0) { [a, b] = [b, a]; u.negate(); w.negate(); }
  let wall = Infinity;
  for (const k of [0.15, 0.5, 0.85]) for (let i = 0; i < corners.length; i++) { const t = rayEdge(a.clone().addScaledVector(u, len * k), w, corners[i], corners[(i + 1) % corners.length]); if (t !== null) wall = Math.min(wall, t); }
  // a bed can be seen end-on or from the side
  let depth = f.type === 'bed' && len > 1.75 ? 1.4 : DEPTH[f.type];
  if (wall < depth + 0.45) depth = Math.max(0.15, wall - 0.005);
  return { a, u, w, len, depth };
}

/** the marked-out room as triangles */
export function planRoom(p: Plan): RoomData {
  const T = new Tris(), c = p.corners, H = p.height;
  const at = (v: THREE.Vector2, y: number) => new V3(v.x, y, v.y);
  T.poly(c.map(v => at(v, 0)), new V3(0, 1, 0), KIND.floor, 0, 1);
  T.poly(c.map(v => at(v, H)), new V3(0, -1, 0), KIND.ceiling, 0, 2);
  const turn = THREE.ShapeUtils.isClockWise(c) ? -1 : 1;
  c.forEach((a, i) => { const b = c[(i + 1) % c.length]; T.poly([at(a, 0), at(b, 0), at(b, H), at(a, H)], new V3(-(b.y - a.y) * turn, 0, (b.x - a.x) * turn), KIND.wall, 0, 3 + i); });
  let g = 100;
  p.things.forEach((t, i) => {
    const f = footprint(t, c), h = Math.min(t.h, H - 0.02), kind = t.type === 'bed' || t.type === 'couch' ? KIND.soft : t.type === 'other' ? KIND.other : KIND.wood;
    const X = new V3(f.u.x, 0, f.u.y), Z = new V3(f.w.x, 0, f.w.y), Y = new V3(0, 1, 0), O = at(f.a, 0);
    const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => {
      const v = (x: number, y: number, z: number) => O.clone().addScaledVector(X, x).addScaledVector(Y, y).addScaledVector(Z, z);
      const face = (pts: number[][], n: THREE.Vector3) => T.poly(pts.map(q => v(q[0], q[1], q[2])), n, kind, 1 + i, g++);
      face([[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], Z.clone().negate()); face([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], Z);
      face([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], X.clone().negate()); face([[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]], X);
      face([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], Y); if (y0 > 0.01) face([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], Y.clone().negate());
    };
    const L = f.len, D = f.depth;
    if (t.type === 'table' && L > 0.3 && D > 0.25 && h > 0.25) {
      const s = 0.05; box(0, L, h - 0.04, h, 0, D);
      for (const x of [0, L - s]) for (const z of [0, D - s]) box(x, x + s, 0, h - 0.04, z, z + s);
    } else if (t.type === 'couch' && L > 0.7 && D > 0.5 && h > 0.5) {
      const arm = 0.16; box(arm, L - arm, 0, h * 0.52, 0, D - 0.22); box(0, L, 0, h, D - 0.22, D); box(0, arm, 0, h * 0.72, 0, D - 0.22); box(L - arm, L, 0, h * 0.72, 0, D - 0.22);
    } else box(0, L, 0, h, 0, D);
  });
  return T.done(new V3(0, 0, 0));
}
