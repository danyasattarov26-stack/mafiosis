// A fighter of our own, no real type: one big engine, cheek intakes, cropped delta wing, all-moving tail, two canted
// fins. Built from cross-sections, with every control surface on its own hinge. Nose +z, wheels on y = 0, 15.6 m long.
import { IS_TOUCH } from "../config";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

type P3 = [number, number, number];
const V = (p: P3) => new THREE.Vector3(...p);
const CY = 1.95; // height of the fuselage line
/** rings along z → skin; uv: metres along and around, so the panel sheet lies true */
function skin(rings: P3[][], caps = true, uv: "wrap" | "top" = "wrap") {
  const n = rings[0].length, pos: number[] = [], uvs: number[] = [], idx: number[] = [];
  for (const r of rings) { let d = 0; for (let j = 0; j <= n; j++) { const p = r[j % n], q = r[(j + n - 1) % n]; if (j) d += Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); pos.push(...p); uvs.push(...(uv === "wrap" ? [p[2] / 8, j / n] : [p[2] / 8, p[0] / 8])); } }
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < n; j++) { const a = i * (n + 1) + j, c = a + n + 1; idx.push(a, a + 1, c, a + 1, c + 1, c); }
  if (caps) for (const [i, s] of [[0, 1], [rings.length - 1, 0]] as const) { const k = pos.length / 3, r = rings[i], m = r.reduce((a, p) => [a[0] + p[0] / n, a[1] + p[1] / n, a[2] + p[2] / n], [0, 0, 0]); pos.push(...m); uvs.push(m[2] / 8, 0.5); for (let j = 0; j < n; j++) { const a = i * (n + 1) + j; idx.push(...(s ? [k, a + 1, a] : [k, a, a + 1])); } }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx); g.computeVertexNormals();
  // the seam where a ring closes: same normal on both sides
  const N = g.attributes.normal; for (let i = 0; i < rings.length; i++) { const a = i * (n + 1), b = a + n, v = new THREE.Vector3(N.getX(a) + N.getX(b), N.getY(a) + N.getY(b), N.getZ(a) + N.getZ(b)).normalize(); N.setXYZ(a, v.x, v.y, v.z); N.setXYZ(b, v.x, v.y, v.z); }
  return g;
}
const ring = (z: number, w: number, h: number, y = 0, pow = 2, x = 0, n = 40): P3[] => Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); return [x + Math.sign(c) * Math.pow(Math.abs(c), 2 / pow) * w, CY + y + Math.sign(s) * Math.pow(Math.abs(s), 2 / pow) * h, z]; });
const smooth = (S: number[][], per = 5) => { // Catmull-Rom between the sections
  const O: number[][] = []; for (let i = 0; i < S.length - 1; i++) for (let q = 0; q < per; q++) { const t = q / per, a = S[Math.max(0, i - 1)], b = S[i], c = S[i + 1], d = S[Math.min(S.length - 1, i + 2)]; O.push(b.map((_, k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t))); } O.push(S[S.length - 1]); return O;
};
/** a flying surface between a root and a tip chord, from chord fraction c0 to c1; up: which way its thickness goes */
function foil(rl: P3, rt: P3, tl: P3, tt: P3, thick: number, up: P3, c0 = 0, c1 = 1, s0 = 0, s1 = 1) {
  const RL = V(rl), RT = V(rt), TL = V(tl), TT = V(tt), U = V(up).normalize(), m = 9, rings: P3[][] = [];
  const th = (c: number) => 2.6 * thick * (0.2969 * Math.sqrt(c) - 0.126 * c - 0.3516 * c * c + 0.2843 * c ** 3 - 0.1015 * c ** 4) + 0.006 / 2;
  for (let i = 0; i <= 6; i++) { const s = s0 + ((s1 - s0) * i) / 6, L = RL.clone().lerp(TL, s), T = RT.clone().lerp(TT, s), len = L.distanceTo(T), r: P3[] = []; for (let k = 0; k <= m * 2; k++) { const top = k <= m, f = top ? k / m : (m * 2 - k) / m, q = c0 === 0 ? 1 - Math.cos((f * Math.PI) / 2) : f, c = c0 + (c1 - c0) * q, p = L.clone().lerp(T, c).addScaledVector(U, (top ? 1 : -1) * th(c) * len * (s > 0.995 ? 0.5 : 1)); r.push([p.x, p.y, p.z]); } rings.push(r); }
  const g = skin(rings, true, "top"); if (V(tl).sub(RL).cross(V(rt).sub(RL)).dot(U) > 0) { const a = g.index!.array; for (let i = 0; i < a.length; i += 3) { const t = a[i]; a[i] = a[i + 1]; a[i + 1] = t; } g.computeVertexNormals(); } if (Math.abs(up[0]) > 0.7) { const P = g.attributes.position, u = g.attributes.uv; for (let i = 0; i < P.count; i++) u.setXY(i, P.getZ(i) / 8, P.getY(i) / 8); } return g;
}
const rod = (a: P3, b: P3, r: number, r2 = r, seg = 10) => { const A = V(a), B = V(b), d = B.clone().sub(A), l = d.length(); return new THREE.CylinderGeometry(r2, r, l, seg).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2); };

const LOOK = [{ a: "#8a949c", b: "#6c7780", c: "#a0a9af", accent: "#c4501c", n: "07" }, { a: "#a8926f", b: "#80694a", c: "#bca985", accent: "#22384a", n: "21" }];
/** painted panels: two-tone, seams, rivets, streaks of use. Also returns the grooves as a bump map */
function sheet(kind: number) {
  const N = 2048, L = LOOK[kind], c = document.createElement("canvas"), b = document.createElement("canvas"); c.width = c.height = b.width = b.height = IS_TOUCH ? 512 : N; const g = c.getContext("2d")!, h = b.getContext("2d")!; g.scale(c.width / N, c.width / N); h.scale(c.width / N, c.width / N); let s = 7 + kind; const R = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  g.fillStyle = L.a; g.fillRect(0, 0, N, N); g.filter = "blur(26px)"; for (const col of [L.b, L.c, L.b]) for (let i = 0; i < 9; i++) { g.fillStyle = col; const x = R() * N, y = R() * N; for (const [ox, oy] of [[0, 0], [N, 0], [-N, 0], [0, N], [0, -N]]) { g.beginPath(); g.ellipse(x + ox, y + oy, 120 + R() * 40, 60 + R() * 60, 0.5, 0, 7); g.fill(); g.beginPath(); g.ellipse(x + ox + 130, y + oy + 60, 110, 80, -0.4, 0, 7); g.fill(); } } g.filter = "none";
  h.fillStyle = "#808080"; h.fillRect(0, 0, N, N); const box = (x: number, y: number, w: number, k: number, d = 0) => {
    if (w > 150 && (d < 2 || R() < 0.75) || k > 150 && d < 5 && R() < 0.8) { if (w > k) { const m = Math.round(w * (0.35 + R() * 0.3)); box(x, y, m, k, d + 1); box(x + m, y, w - m, k, d + 1); } else { const m = Math.round(k * (0.35 + R() * 0.3)); box(x, y, w, m, d + 1); box(x, y + m, w, k - m, d + 1); } return; }
    g.fillStyle = `rgba(${R() < 0.5 ? "255,255,255" : "0,0,0"},${R() * 0.07})`; g.fillRect(x, y, w, k); g.strokeStyle = "#1c222899"; g.lineWidth = 2; g.strokeRect(x, y, w, k); h.strokeStyle = "#202020"; h.lineWidth = 3; h.strokeRect(x, y, w, k);
    g.fillStyle = "#2a303644"; for (let i = 14; i < w - 8; i += 15) { g.fillRect(x + i, y + 7, 2.5, 2.5); g.fillRect(x + i, y + k - 9, 2.5, 2.5); } for (let i = 14; i < k - 8; i += 15) { g.fillRect(x + 7, y + i, 2.5, 2.5); g.fillRect(x + w - 9, y + i, 2.5, 2.5); }
    if (R() < 0.4) { const q = g.createLinearGradient(x, 0, x - 110, 0); q.addColorStop(0, "#2a262238"); q.addColorStop(1, "#2a262200"); g.fillStyle = q; for (let i = 0; i < 4; i++) g.fillRect(x - 110, y + R() * k, 110, 2 + R() * 7); }
  }; box(0, 0, N, N);
  const T = (k: HTMLCanvasElement, srgb: boolean) => { const t = new THREE.CanvasTexture(k); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; }; return [T(c, true), T(b, false)];
}
/** turns where the air hits the wing, and how hard; all -1..1 (flap, brake 0..1) */
export interface Surfaces { set(pitch: number, roll: number, yaw: number, flap: number, brake: number, power: number, t: number): void }
const kits: { skin: THREE.Material; accent: THREE.Material }[] = [];
export function fighter(kind = 0): THREE.Group & { surfaces: Surfaces } {
  const L = LOOK[kind], kit = (kits[kind] ??= (() => { const [map, bumpMap] = sheet(kind); return { skin: new THREE.MeshStandardMaterial({ map, bumpMap, bumpScale: 0.6, roughness: 0.5, metalness: 0.05, side: THREE.DoubleSide }), accent: new THREE.MeshStandardMaterial({ color: L.accent, roughness: 0.45, metalness: 0.15 }) }; })());
  const metal = new THREE.MeshStandardMaterial({ color: 0x5a5754, roughness: 0.34, metalness: 0.92, side: THREE.DoubleSide }), dark = new THREE.MeshStandardMaterial({ color: 0x0b0c0e, roughness: 0.8, side: THREE.DoubleSide }), white = new THREE.MeshStandardMaterial({ color: 0xd9dcdc, roughness: 0.4 }), rubber = new THREE.MeshStandardMaterial({ color: 0x121314, roughness: 0.9 });
  const root = new THREE.Group() as THREE.Group & { surfaces: Surfaces }, add = (g: THREE.BufferGeometry | THREE.BufferGeometry[], m: THREE.Material, to: THREE.Object3D = root) => { const x = new THREE.Mesh(Array.isArray(g) ? mergeGeometries(g.map((q) => { const n = q.index ? q.toNonIndexed() : q; if (!n.attributes.uv) n.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(n.attributes.position.count * 2), 2)); return n; }))! : g, m); x.castShadow = x.receiveShadow = true; to.add(x); return x; };
  // z, half width, half height, centre, squareness: from the tail forward
  const body = smooth([[-6.5, 0.74, 0.72, 0.02, 2], [-5.4, 0.86, 0.82, 0.02, 2.1], [-3.6, 1.0, 0.86, 0.0, 2.4], [-1.4, 1.02, 0.86, 0.02, 2.5], [0.6, 0.9, 0.82, 0.06, 2.4], [2.4, 0.72, 0.74, 0.08, 2.2], [4.0, 0.58, 0.62, 0.02, 2.05], [5.6, 0.41, 0.44, -0.05, 2], [7.0, 0.2, 0.21, -0.11, 2], [7.75, 0.045, 0.045, -0.14, 2]]).map(([z, w, h, y, p]) => ring(z, w, h, y, p)).reverse();
  const parts = [skin(body)];
  // spine behind the cockpit, fairing down to the engine
  parts.push(skin(smooth([[-5.6, 0.1, 0.08, 0.72, 2], [-3.4, 0.3, 0.26, 0.76, 2], [-0.8, 0.4, 0.42, 0.72, 2], [1.0, 0.42, 0.6, 0.66, 2], [1.75, 0.4, 0.62, 0.62, 2]]).map(([z, w, h, y, p]) => ring(z, w, h, y, p, 0, 24)).reverse()));
  const ail: [THREE.Group, string][] = [], hinge = (geo: THREE.BufferGeometry, a: P3, b: P3, tag: string) => { const p = new THREE.Group(), A = V(a), ax = V(b).sub(A).normalize(), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), ax); p.position.copy(A); p.quaternion.copy(q); const s = new THREE.Group(); p.add(s); geo.translate(-A.x, -A.y, -A.z).applyQuaternion(q.clone().invert()); add(geo, kit.skin, s); root.add(p); ail.push([s, tag]); return s; };
  const at = (a: P3, b: P3, t: number): P3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  for (const g of [1, -1]) {
    // cheek intake: a square mouth with a splitter gap, blending into the hip
    const duct = smooth([[-4.4, 0.3, 0.5, -0.02, 2.4], [-2.2, 0.5, 0.62, -0.06, 3], [0.2, 0.46, 0.6, -0.1, 4], [2.35, 0.36, 0.52, -0.12, 5]]).map(([z, w, h, y, p], i, A) => ring(z + (i === A.length - 1 ? 0 : 0), w, h, y, p, g * (0.72 + 0.35 * Math.min(1, (z + 4.4) / 3.2) - Math.max(0, z) * 0.045), 28)).reverse();
    for (const p of duct[0]) p[2] += (p[1] - CY) * 0.35; // raked lip
    parts.push(skin(duct, false)); const mouth = duct[0].map((p) => [p[0], p[1], p[2] - 0.18] as P3), deep = duct[0].map((p) => [g * 0.98 + (p[0] - g * 0.98) * 0.7, p[1], p[2] - 1.7] as P3); add(skin([mouth.map((p) => [p[0] * 0.995, p[1], p[2] + 0.17] as P3), deep]), dark);
    // wing with leading-edge root extension; slim, a touch of anhedral
    const y = CY + 0.1, rl: P3 = [g * 1.05, y, 0.9], rt: P3 = [g * 1.05, y, -4.5], tl: P3 = [g * 4.75, y - 0.18, -2.95], tt: P3 = [g * 4.75, y - 0.18, -4.6], H = 0.8;
    parts.push(foil(rl, rt, tl, tt, 0.045, [0, 1, 0], 0, H), foil(rl, rt, tl, tt, 0.045, [0, 1, 0], H, 1, 0, 0.06), foil([g * 0.55, y + 0.06, 4.1], [g * 0.55, y + 0.02, 0], [g * 1.3, y + 0.02, 1.3], [g * 1.3, y, 0], 0.03, [0, 1, 0]));
    for (const [s0, s1, tag] of [[0.065, 0.52, "flap"], [0.53, 0.95, g > 0 ? "ailL" : "ailR"]] as const) { const a = at(at(rl, rt, H), at(tl, tt, H), s0), b = at(at(rl, rt, H), at(tl, tt, H), s1); const [A, B] = g > 0 ? [a, b] : [b, a]; hinge(foil(rl, rt, tl, tt, 0.045, [0, 1, 0], H + 0.004, 1, s0, s1), A, B, tag); }
    // all-moving tailplane
    const hl: P3 = [g * 0.92, CY - 0.08, -4.9], ht: P3 = [g * 0.92, CY - 0.08, -7.0], kl: P3 = [g * 3.05, CY - 0.2, -6.55], kt: P3 = [g * 3.05, CY - 0.2, -7.6]; hinge(foil(hl, ht, kl, kt, 0.04, [0, 1, 0]), g > 0 ? [0.92, CY - 0.08, -6.1] : [-2, CY - 0.08, -6.1], g > 0 ? [2, CY - 0.08, -6.1] : [-0.92, CY - 0.08, -6.1], g > 0 ? "tailL" : "tailR");
    // canted fin and its rudder
    const fl: P3 = [g * 0.72, CY + 0.55, -3.5], ft: P3 = [g * 0.72, CY + 0.55, -6.0], vl: P3 = [g * 1.5, CY + 2.55, -5.55], vt: P3 = [g * 1.5, CY + 2.55, -6.7], n: P3 = [1, -g * 0.39, 0];
    parts.push(foil(fl, ft, vl, vt, 0.045, n, 0, 0.72), foil(fl, ft, vl, vt, 0.045, n, 0.72, 1, 0.82, 1)); hinge(foil(fl, ft, vl, vt, 0.045, n, 0.725, 1, 0.08, 0.81), at(at(fl, ft, 0.72), at(vl, vt, 0.72), 0.08), at(at(fl, ft, 0.72), at(vl, vt, 0.72), 0.8), "rud");
    add(foil(fl, ft, vl, vt, 0.052, n, 0.02, 0.7, 0.86, 0.95), kit.accent);
    // a missile on the wingtip and one under the wing, on its pylon
    for (const [x, yy, z] of [[4.86, y - 0.18, -3.4], [2.9, y - 0.62, -1.9]]) { const m: THREE.BufferGeometry[] = [rod([g * x, yy, z - 1.4], [g * x, yy, z + 1.3], 0.065), rod([g * x, yy, z + 1.3], [g * x, yy, z + 1.62], 0.065, 0.012)]; for (let f = 0; f < 4; f++) { const a = f * Math.PI / 2 + 0.785, c = Math.cos(a), s = Math.sin(a); for (const [q, w, l] of [[-1.38, 0.24, 0.34], [0.95, 0.15, 0.16]]) m.push(foil([g * x + c * 0.05, yy + s * 0.05, z + q + l], [g * x + c * 0.05, yy + s * 0.05, z + q], [g * x + c * w, yy + s * w, z + q + l * 0.35], [g * x + c * w, yy + s * w, z + q], 0.05, [-s, c, 0])); } add(m, white); if (x < 4) parts.push(foil([g * x, y - 0.03, -0.9], [g * x, y - 0.03, -2.9], [g * x, yy + 0.05, -1.1], [g * x, yy + 0.05, -2.8], 0.04, [1, 0, 0])); }
    // exhaust-side fairings carry the tail
    parts.push(skin(smooth([[-6.9, 0.05, 0.05, -0.06, 2], [-5.8, 0.2, 0.15, -0.05, 2], [-4.2, 0.26, 0.24, 0, 2], [-2.8, 0.05, 0.1, 0, 2]]).map(([z, w, h, yy, p]) => ring(z, w, h, yy, p, g * 0.86, 16)).reverse()));
  }
  add(parts, kit.skin);
  // radome tip, probe
  add([rod([0, CY - 0.14, 7.7], [0, CY - 0.14, 8.6], 0.022, 0.008), rod([-0.4, CY - 0.1, 5.2], [-0.52, CY - 0.13, 5.45], 0.012), rod([0.4, CY - 0.1, 5.2], [0.52, CY - 0.13, 5.45], 0.012)], metal);
  // cockpit: tub, seat, pilot, glass and its frame
  const tub = smooth([[1.7, 0.36, 0.3, 0.6, 3], [4.3, 0.3, 0.2, 0.46, 3]], 3).map(([z, w, h, y, p]) => ring(z, w, h, y, p, 0, 20)).reverse(); add(skin(tub), dark);
  const suit = new THREE.MeshStandardMaterial({ color: 0x3f4a36, roughness: 0.85 }), helm = new THREE.MeshStandardMaterial({ color: 0xe4e4df, roughness: 0.25 }), visor = new THREE.MeshStandardMaterial({ color: 0x0c0a08, roughness: 0.05, metalness: 0.9 });
  const ball = (r: number, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) => new THREE.SphereGeometry(r, 20, 14).scale(sx, sy, sz).translate(x, y, z);
  add([ball(0.24, 0, CY + 0.72, 2.42, 1.05, 1.25, 0.72), rod([0.24, CY + 0.86, 2.45], [0.3, CY + 0.62, 2.8], 0.07), rod([-0.24, CY + 0.86, 2.45], [-0.3, CY + 0.62, 2.8], 0.07)], suit); const head = new THREE.Group(); head.position.set(0, CY + 1.1, 2.5); add(ball(0.15, 0, 0.03, 0, 0.95, 1.05, 1.08), helm, head); add(ball(0.145, 0, 0.03, 0.035, 0.92, 0.62, 1), visor, head); add(ball(0.075, 0, -0.07, 0.11, 0.9, 1, 1), dark, head); root.add(head);
  add([new THREE.BoxGeometry(0.46, 0.95, 0.16).rotateX(-0.25).translate(0, CY + 0.78, 2.08), new THREE.BoxGeometry(0.34, 0.24, 0.16).translate(0, CY + 1.16, 2.14), new THREE.BoxGeometry(0.62, 0.22, 0.3).translate(0, CY + 0.66, 3.55)], dark);
  add(new THREE.BoxGeometry(0.16, 0.2, 0.02).rotateX(-0.6).translate(0, CY + 0.92, 3.5), new THREE.MeshStandardMaterial({ color: 0x88ffb0, transparent: true, opacity: 0.18 }));
  const cs = smooth([[0.95, 0.12, 0.1, 1.15, 2], [1.5, 0.37, 0.5, 0.78, 2], [2.3, 0.44, 0.78, 0.62, 2], [3.2, 0.42, 0.7, 0.55, 2], [4.1, 0.31, 0.4, 0.46, 2], [4.85, 0.06, 0.08, 0.44, 2]], 6), cut = (r: P3[]) => r.map(([x, y, z]) => [x, Math.max(y, CY + 0.38), z] as P3);
  const glass = add(skin(cs.map(([z, w, h, y, p]) => cut(ring(z, w, h, y, p, 0, 36))).reverse(), false), new THREE.MeshPhysicalMaterial({ color: 0x3a3320, transparent: true, opacity: 0.32, roughness: 0.03, metalness: 0.1, clearcoat: 1, envMapIntensity: 1.8, side: THREE.DoubleSide, depthWrite: false })); glass.castShadow = false; glass.renderOrder = 3;
  for (const z0 of [1.62, 3.55]) { const f = cs.reduce((a, b) => (Math.abs(b[0] - z0) < Math.abs(a[0] - z0) ? b : a)); add(skin([ring(f[0] + 0.045, f[1] * 1.015, f[2] * 1.012, f[3], 2, 0, 36), ring(f[0] - 0.045, f[1] * 1.015, f[2] * 1.012, f[3], 2, 0, 36)].map(cut), false), dark); }
  // nozzle: overlapping petals, a glowing throat, the plume with its shock diamonds
  const petals: THREE.BufferGeometry[] = []; for (let i = 0; i < 18; i++) petals.push(new THREE.BoxGeometry(0.27, 0.03, 0.95).rotateX(0.13).translate(0, 0.66, -6.92).rotateZ((i / 18) * Math.PI * 2).translate(0, CY + 0.02, 0)); add(petals, metal); add(new THREE.CylinderGeometry(0.69, 0.6, 0.9, 28, 1, true).rotateX(Math.PI / 2).translate(0, CY + 0.02, -6.9), dark);
  const glow = new THREE.MeshBasicMaterial({ color: 0x000000, toneMapped: false }); const throat = add(new THREE.CircleGeometry(0.62, 28).rotateY(Math.PI).translate(0, CY + 0.02, -6.55), glow); throat.castShadow = false;
  const U = { uP: { value: 0 }, uT: { value: 0 } }, plume = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.12, 7, 28, 40, true).rotateX(Math.PI / 2).translate(0, CY + 0.02, -10.7), new THREE.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: "varying vec3 n, v; varying float d; uniform float uP, uT; void main(){ d = (-7.2 - position.z)/7.0; vec3 p = position; float r = 1.0 + 0.10*sin(d*34.0)*(1.0 - d) + 0.05*sin(d*60.0 - uT*70.0); p.xy = (p.xy - vec2(0.0, 1.97))*r + vec2(0.0, 1.97); p.z = -7.2 - d*7.0*(0.25 + 0.75*uP); n = normalize(normalMatrix*vec3(position.x, position.y - 1.97, 0.0)); vec4 m = modelViewMatrix*vec4(p, 1.0); v = -normalize(m.xyz); gl_Position = projectionMatrix*m; }",
    fragmentShader: "varying vec3 n, v; varying float d; uniform float uP, uT; void main(){ float f = pow(abs(dot(normalize(n), v)), 1.6), k = pow(max(0.0, 0.5 + 0.5*sin(d*34.0 + 1.2)), 5.0)*(1.0 - d); vec3 c = mix(vec3(0.35,0.5,1.4), vec3(1.7,0.55,0.16), smoothstep(0.0, 0.55, d)); gl_FragColor = vec4((c*(1.0 - d)*(1.0 - d)*0.5 + vec3(1.0,0.6,0.35)*k*0.7)*f*uP, 1.0); }" })); plume.frustumCulled = false; plume.renderOrder = 4; root.add(plume);
  // legs: named so the jet folds them away
  const gear = (name: string, x: number, z: number, r: number, w: number, lean: number) => { const o = new THREE.Group(); o.name = name; o.position.set(x, 0, z); const top = CY - 0.6; add([rod([-lean, top, 0], [0, r, 0], 0.06), rod([-lean * 0.6, top, 0.6], [-lean * 0.35, top * 0.55, 0], 0.03), rod([-w, r, 0], [w, r, 0], 0.04)], metal, o); add(new THREE.TorusGeometry(r - 0.1, 0.1, 10, 24).rotateY(Math.PI / 2).scale(1.25, 1, 1).translate(0, r, 0), rubber, o); add(new THREE.CylinderGeometry(r - 0.11, r - 0.11, 0.12, 18).rotateZ(Math.PI / 2).translate(0, r, 0), white, o); root.add(o); };
  gear("gear_nose", 0, 3.7, 0.29, 0.1, 0); gear("gear_l", 1.35, -2.3, 0.4, 0.12, 0.45); gear("gear_r", -1.35, -2.3, 0.4, 0.12, -0.45);
  // navigation lights: red left, green right, white tail
  for (const [x, y, z, col] of [[4.95, CY - 0.02, -2.2, 0xff2211], [-4.95, CY - 0.02, -2.2, 0x18ff55], [0, CY + 0.75, -5.7, 0xffffff]] as const) { const m = add(ball(0.045, x, y, z), new THREE.MeshBasicMaterial({ color: col, toneMapped: false })); m.castShadow = false; }
  root.surfaces = { set(p, r, y, flap, brake, power, t) {
    const A: Record<string, number> = { ailL: r * 0.42 + flap * 0.15, ailR: -r * 0.42 + flap * 0.15, flap: flap * 0.6, tailL: p * 0.34 + r * 0.14, tailR: p * 0.34 - r * 0.14, rud: y * 0.45 };
    for (const [s, k] of ail) s.rotation.x = -A[k]; head.rotation.set(-p * 0.12, y * 0.3 - r * 0.25, -r * 0.12);
    const ab = Math.max(0, (power - 0.8) / 0.2); U.uP.value = ab; U.uT.value = t; plume.visible = ab > 0.02; glow.color.setRGB(0.25 * power + 1.5 * ab, 0.07 * power + 0.62 * ab, 0.02 * power + 0.2 * ab); void brake;
  } };
  root.surfaces.set(0, 0, 0, 0, 0, 0, 0); return root;
}
