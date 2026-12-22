// A classic roadster, modelled part by part: drilled discs, a finned twin, twin shocks, chain, headers and silencer, a stitched seat.
// No real make: the badge says "Tejo 700". z forward, y up, x to the rider's left. The fork turns about its own raked axis.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { preset } from "../core/settings";

export type V = [number, number, number]; type G = THREE.BufferGeometry; type Mat = "paint" | "black" | "steel" | "alloy" | "rubber" | "seat" | "glass" | "red" | "amber" | "plate" | "gold" | "dark";
export const BIKE_PAINT = [0x8e1512, 0x12151a, 0x1d3f63, 0x20442f, 0xc9bda0, 0xb4560f];
const v = (p: V) => new THREE.Vector3(...p), UP = new THREE.Vector3(0, 1, 0);
export const bare = (g: G) => { const o = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(o.attributes)) if (k !== "position" && k !== "normal" && k !== "uv") o.deleteAttribute(k); return o; };
/** skin over closed rings of points */
function skin(rings: V[][], caps = true) {
  const n = rings[0].length, p: number[] = [], uv: number[] = [], ix: number[] = []; rings.forEach((r, i) => r.forEach((q, j) => { p.push(...q); uv.push(j / n * 6, i / rings.length * 3); }));
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < n; j++) { const a = i * n + j, b = i * n + (j + 1) % n; ix.push(a, a + n, b, b, a + n, b + n); }
  if (caps) for (const [i, s] of [[0, 1], [rings.length - 1, 0]]) { const r = rings[i], k = p.length / 3, c = [0, 1, 2].map((d) => r.reduce((t, q) => t + q[d], 0) / n); p.push(...c); uv.push(0, 0); for (let j = 0; j < n; j++) { const a = i * n + j, b = i * n + (j + 1) % n; s ? ix.push(k, a, b) : ix.push(k, b, a); } }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(ix); g.computeVertexNormals(); return g;
}
/** squarish oval across x; `belly` pulls the lower half in (or out) */
const ring = (z: number, w: number, y0: number, y1: number, pow = 2.6, belly = 0, n = 28): V[] => Array.from({ length: n }, (_, i) => { const a = i / n * 6.28319, c = Math.cos(a), s = Math.sin(a), k = Math.pow(Math.abs(c) ** pow + Math.abs(s) ** pow, -1 / pow); return [-c * k * w * (1 + belly * Math.max(0, -s * k)), (y0 + y1) / 2 + s * k * (y1 - y0) / 2, z]; });
const smooth = (keys: [number, number, number, number, number?, number?][], steps = 5) => { // Catmull-Rom through a few hand-placed sections
  const out: V[][] = []; const at = (i: number, k: number) => (keys[Math.max(0, Math.min(keys.length - 1, i))][k] ?? (k === 4 ? 2.6 : 0)) as number;
  for (let i = 0; i < keys.length - 1; i++) for (let s = 0; s < steps; s++) { const t = s / steps, q = [0, 1, 2, 3, 4, 5].map((k) => { const a = at(i - 1, k), b = at(i, k), c = at(i + 1, k), d = at(i + 2, k); return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a))); }); out.push(ring(q[0], Math.max(0.004, q[1]), q[2], q[3], q[4], q[5])); }
  const l = keys[keys.length - 1]; out.push(ring(l[0], l[1], l[2], l[3], l[4], l[5])); return skin(out);
};
export const tube = (pts: V[], r: number, seg = 8, len = pts.length * 6) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(v), false, "centripetal"), len, r, seg);
export function rod(a: V, b: V, r: number, r2 = r, seg = 10) { const A = v(a), d = v(b).sub(A), l = d.length(); return new THREE.CylinderGeometry(r2, r, l, seg).translate(0, l / 2, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize())).translate(...a); }
const box = (w: number, h: number, d: number, at: V, r = 0.008, rx = 0, ry = 0) => new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1)).rotateX(rx).rotateY(ry).translate(...at);
const lathe = (pts: [number, number][], seg = 40) => new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(p[0], p[1])), seg).rotateZ(-Math.PI / 2); // turned about the axle (x)
const mirror = (g: G) => { const o = bare(g.clone().scale(-1, 1, 1)); for (const k in o.attributes) { const a = o.attributes[k], s = a.itemSize; for (let i = 0; i < a.count; i += 3) for (let c = 0; c < s; c++) { const t = a.array[(i + 1) * s + c]; a.array[(i + 1) * s + c] = a.array[(i + 2) * s + c]; a.array[(i + 2) * s + c] = t; } } return o; };
const both = (f: () => G) => [f(), mirror(f())];

const R0 = 0.312, R1 = 0.318, ZF = 0.735, ZR = -0.715, HEAD: V = [0, 0.93, 0.41], RAKE = Math.atan2(ZF - 0.05 - HEAD[2], HEAD[1] - R0);
type Part = [Mat, G];

function wheel(rear: boolean): Part[] {
  const R = rear ? R1 : R0, W = rear ? 0.082 : 0.056, rim = 0.216, P: Part[] = [], tyre: [number, number][] = [];
  for (let i = 0; i <= 18; i++) { const a = -Math.PI * 0.5 - 0.42 + (Math.PI + 0.84) * (i / 18); tyre.push([R - 0.052 + Math.cos(a) * 0.052 + (Math.abs(i - 9) > 7 ? -0.03 : 0), Math.sin(a) * W]); }
  P.push(["rubber", lathe(tyre, 56)]);
  P.push(["alloy", lathe([[rim - 0.012, -W * 0.7], [rim + 0.022, -W * 0.82], [rim + 0.022, -W * 0.72], [rim + 0.004, -W * 0.55], [rim - 0.004, 0], [rim + 0.004, W * 0.55], [rim + 0.022, W * 0.72], [rim + 0.022, W * 0.82], [rim - 0.012, W * 0.7], [rim - 0.018, 0], [rim - 0.012, -W * 0.7]], 56)]);
  for (let i = 0; i < 5; i++) { const a = i / 5 * 6.28319; for (const s of [-1, 1]) { const c = a + s * 0.17, e = a + s * 0.07; const g = rod([s * 0.012, Math.cos(e) * 0.034, Math.sin(e) * 0.034], [s * 0.008, Math.cos(c) * (rim - 0.008), Math.sin(c) * (rim - 0.008)], 0.0125, 0.0085, 8); P.push(["alloy", g]); } }
  P.push(["alloy", lathe([[0.001, -0.052], [0.026, -0.052], [0.03, -0.045], [0.04, -0.03], [0.046, 0], [0.04, 0.03], [0.03, 0.045], [0.026, 0.052], [0.001, 0.052]], 24)], ["steel", rod([-0.12, 0, 0], [0.12, 0, 0], 0.009)]);
  const disc = (x: number, r: number) => { const s = new THREE.Shape(); s.absarc(0, 0, r, 0, 6.28319, false); const h = new THREE.Path(); h.absarc(0, 0, r * 0.69, 0, 6.28319, true); s.holes.push(h); for (let i = 0; i < 30; i++) { const a = i / 30 * 6.28319, q = r * (0.77 + (i % 3) * 0.075), o = new THREE.Path(); o.absarc(Math.cos(a) * q, Math.sin(a) * q, r * 0.022, 0, 6.28319, true); s.holes.push(o); }
    P.push(["steel", new THREE.ExtrudeGeometry(s, { depth: 0.005, bevelEnabled: false, curveSegments: 40 }).translate(0, 0, -0.0025).rotateY(Math.PI / 2).translate(x, 0, 0)]);
    for (let i = 0; i < 5; i++) { const a = i / 5 * 6.28319 + 0.3; P.push(["dark", rod([x, Math.cos(a) * 0.03, Math.sin(a) * 0.03], [x, Math.cos(a) * r * 0.72, Math.sin(a) * r * 0.72], 0.011, 0.007, 6)]); } };
  if (rear) { disc(-0.068, 0.11); const s: [number, number][] = [[0.045, 0.074], [0.102, 0.075], [0.106, 0.079], [0.102, 0.083], [0.045, 0.084]]; P.push(["gold", lathe(s, 42)]); for (let i = 0; i < 42; i++) { const a = i / 42 * 6.28319; P.push(["gold", box(0.006, 0.01, 0.006, [0.079, Math.cos(a) * 0.107, Math.sin(a) * 0.107], 0.001, a)]); } }
  else { disc(-0.062, 0.15); disc(0.062, 0.15); }
  return P;
}

/** arc of mudguard over a wheel */
function guard(cz: number, cy: number, r: number, w: number, a0: number, a1: number, drop = 0.35) {
  const out: V[][] = [], n = 14; for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n, e: V[] = []; for (const t of [0, 0.004]) for (let j = 0; j <= 8; j++) { const k = t ? 8 - j : j, x = (k / 4 - 1), q = r + t - Math.abs(x) ** 2.6 * w * drop; e.push([x * w, cy + Math.cos(a) * q, cz + Math.sin(a) * q]); } out.push(e.reverse()); } return skin(out);
}

function forkParts(): Part[] {
  const P: Part[] = [], dir = v([0, HEAD[1] - R0, HEAD[2] - ZF + 0.05]).normalize(), on = (t: number, x: number, off = 0): V => [x, R0 + dir.y * t + 0, ZF - 0.045 + dir.z * t + off]; // a point t metres up the leg
  const L = (HEAD[1] - R0) / dir.y;
  for (const s of [-1, 1]) {
    const x = s * 0.098; P.push(["dark", rod(on(-0.03, x), on(0.31, x), 0.0245, 0.0225, 14)], ["steel", rod(on(0.3, x), on(0.5, x), 0.0185, 0.0185, 14)], ["rubber", rod(on(0.3, x), on(0.325, x), 0.026, 0.024, 14)], ["black", rod(on(0.49, x), on(L + 0.05, x), 0.0245, 0.0245, 14)], ["alloy", rod(on(L + 0.05, x), on(L + 0.065, x), 0.02, 0.016, 14)]);
    P.push(["dark", box(0.034, 0.06, 0.05, on(-0.02, x, 0.03), 0.01)], ["gold", box(0.036, 0.085, 0.05, [s * 0.072, R0 + 0.092, ZF - 0.115], 0.012, -0.5)], ["black", tube([[s * 0.075, R0 + 0.13, ZF - 0.13], on(0.3, s * 0.12, -0.02), on(0.55, s * 0.09, 0.03), on(L + 0.02, s * 0.03, 0.02)], 0.0042, 6)]);
    P.push(["amber", new THREE.SphereGeometry(0.02, 12, 8).scale(1, 0.8, 1.3).translate(s * 0.19, 0.9, 0.5)], ["black", rod([s * 0.1, 0.895, 0.47], [s * 0.18, 0.9, 0.495], 0.007)], ["black", new THREE.SphereGeometry(0.0205, 12, 8, 0, 6.3, 0, 3.15).scale(1, 0.82, 1.2).translate(s * 0.19, 0.9, 0.492)]);
    // bars: risers, a gentle bend, rubber grip, bar-end weight, lever, perch, mirror
    P.push(["steel", tube([[0, 1.04, 0.36], [s * 0.09, 1.043, 0.36], [s * 0.17, 1.075, 0.35], [s * 0.25, 1.082, 0.32], [s * 0.41, 1.068, 0.262]], 0.011, 10, 24)], ["rubber", rod([s * 0.3, 1.0765, 0.302], [s * 0.415, 1.067, 0.26], 0.0165, 0.0165, 14)], ["alloy", rod([s * 0.415, 1.067, 0.26], [s * 0.432, 1.0655, 0.254], 0.0165, 0.013, 14)]);
    P.push(["black", box(0.05, 0.034, 0.04, [s * 0.265, 1.079, 0.317], 0.008, 0, s * 0.35)], ["alloy", tube([[s * 0.27, 1.074, 0.345], [s * 0.3, 1.07, 0.366], [s * 0.36, 1.066, 0.348], [s * 0.41, 1.062, 0.326]], 0.0055, 7, 14)], ["black", rod([s * 0.25, 1.09, 0.33], [s * 0.3, 1.2, 0.345], 0.0052)], ["black", new THREE.SphereGeometry(0.052, 20, 12).scale(1.12, 0.78, 0.26).translate(s * 0.315, 1.222, 0.352)], ["glass", new THREE.CircleGeometry(0.046, 22).scale(1.12, 0.78, 1).rotateY(Math.PI).translate(s * 0.315, 1.222, 0.3375)]);
    if (s < 0) P.push(["black", box(0.045, 0.035, 0.05, [s * 0.235, 1.115, 0.35], 0.008)]); // brake reservoir
  }
  P.push(["dark", box(0.24, 0.032, 0.075, on(L - 0.005, 0, -0.015), 0.012, RAKE)], ["dark", box(0.24, 0.036, 0.08, on(0.5, 0, -0.015), 0.012, RAKE)], ["dark", rod([-0.045, 0.95, 0.375], [-0.045, 1.045, 0.36], 0.014)], ["dark", rod([0.045, 0.95, 0.375], [0.045, 1.045, 0.36], 0.014)], ["steel", rod(on(0.5, 0, -0.04), on(L + 0.03, 0, -0.04), 0.02)]);
  // round headlamp: shell, chrome ring, lens; clock above it
  const lamp = (pts: [number, number][], seg = 32) => new THREE.LatheGeometry(pts.map((p) => new THREE.Vector2(p[0], p[1])), seg).rotateX(Math.PI / 2).translate(0, 0.905, 0.52);
  P.push(["black", lamp([[0.001, -0.085], [0.04, -0.08], [0.072, -0.055], [0.086, -0.01], [0.088, 0.018]])], ["steel", lamp([[0.088, 0.012], [0.093, 0.02], [0.091, 0.034], [0.082, 0.036]])], ["glass", lamp([[0.084, 0.032], [0.06, 0.044], [0.03, 0.049], [0.001, 0.05]])]);
  P.push(["black", new THREE.CylinderGeometry(0.042, 0.036, 0.04, 28).rotateX(0.62).translate(0, 1.055, 0.45)], ["steel", new THREE.TorusGeometry(0.041, 0.003, 6, 28).rotateX(Math.PI / 2 + 0.62).translate(0, 1.071, 0.4615 - 0.0)], ["dark", box(0.05, 0.02, 0.09, [0, 1.0, 0.43], 0.006, 0.3)]);
  P.push(["paint", guard(ZF, R0, 0.336, 0.062, -0.95, 0.62)], ...both(() => tube([[0.06, R0 + 0.26, ZF - 0.14], [0.085, R0 + 0.19, ZF - 0.12], [0.098, R0 + 0.12, ZF - 0.09]], 0.006, 6)).map((g) => ["dark", g] as Part));
  return P;
}

function bodyParts(): Part[] {
  const P: Part[] = [], add = (m: Mat, ...g: G[]) => { for (const x of g) P.push([m, x]); };
  // tank: broad shoulders, cut in for the knees; a cream-free, plain panel either side; filler cap
  add("paint", smooth([[0.375, 0.03, 0.86, 0.9, 2.2], [0.36, 0.085, 0.815, 0.95, 2.3], [0.29, 0.142, 0.775, 1.005, 2.5, -0.12], [0.19, 0.16, 0.765, 1.025, 2.6, -0.14], [0.08, 0.146, 0.765, 1.01, 2.5, -0.16], [-0.03, 0.112, 0.765, 0.955, 2.4, -0.1], [-0.105, 0.085, 0.765, 0.885, 2.3], [-0.13, 0.04, 0.785, 0.85, 2.2]], 6));
  add("steel", new THREE.CylinderGeometry(0.036, 0.038, 0.012, 28).rotateX(0.1).translate(0, 1.03, 0.17)); add("dark", new THREE.CylinderGeometry(0.018, 0.018, 0.006, 6).rotateX(0.1).translate(0, 1.037, 0.17));

  // seat: ribbed top, piped edge, a hump for the passenger
  add("seat", smooth([[-0.075, 0.05, 0.785, 0.835, 3], [-0.1, 0.085, 0.77, 0.848, 3], [-0.2, 0.122, 0.757, 0.822, 3.2], [-0.32, 0.142, 0.755, 0.815, 3.4], [-0.43, 0.14, 0.762, 0.832, 3.4], [-0.52, 0.125, 0.775, 0.862, 3.2], [-0.62, 0.105, 0.79, 0.872, 3], [-0.665, 0.06, 0.81, 0.86, 2.6]], 6));
  for (let i = 0; i < 12; i++) { const z = -0.16 - i * 0.038, y = z > -0.32 ? 0.8285 + (z + 0.32) * 0.06 : z > -0.43 ? 0.82 + (-0.32 - z) * 0.12 : 0.8335 + (-0.43 - z) * 0.24, w = 0.088; add("seat", tube([[-w, y - 0.007, z], [-w * 0.5, y, z], [w * 0.5, y, z], [w, y - 0.007, z]], 0.0052, 5, 6)); }
  add("black", smooth([[-0.1, 0.075, 0.745, 0.775, 3], [-0.32, 0.136, 0.735, 0.763, 3], [-0.5, 0.125, 0.75, 0.782, 3], [-0.68, 0.07, 0.785, 0.815, 3]], 4));
  // side covers and tail
  for (const s of [-1, 1]) add("paint", smooth([[-0.13, 0.008, 0.6, 0.7, 3], [-0.16, 0.014, 0.575, 0.742, 3], [-0.27, 0.017, 0.565, 0.748, 3], [-0.36, 0.014, 0.6, 0.745, 3], [-0.41, 0.007, 0.65, 0.735, 3]], 4).translate(s * 0.118, 0, 0));
  add("black", guard(ZR, R1, 0.372, 0.078, -0.72, 0.55, 0.3)); add("black", box(0.06, 0.02, 0.18, [0, 0.8, -0.73], 0.008, -0.12)); add("black", box(0.12, 0.05, 0.05, [0, 0.79, -0.82], 0.014)); add("red", box(0.105, 0.036, 0.02, [0, 0.792, -0.842], 0.008));
  add("black", tube([[0, 0.78, -0.82], [0, 0.72, -0.9], [0, 0.64, -0.965]], 0.011, 6)); add("plate", box(0.19, 0.15, 0.004, [0, 0.625, -0.975], 0.002, 0.18)); for (const s of [-1, 1]) { add("black", rod([0, 0.735, -0.88], [s * 0.13, 0.735, -0.885], 0.006)); add("amber", new THREE.SphereGeometry(0.018, 12, 8).scale(1, 0.8, 1.3).translate(s * 0.14, 0.735, -0.888)); }
  // frame
  add("black", tube([[0, 0.9, 0.4], [0, 0.82, 0.3], [0, 0.765, 0.05], [0, 0.75, -0.12]], 0.02, 10), rod([0, 0.84, 0.445], [0, 0.99, 0.385], 0.028, 0.028, 16));
  add("black", ...both(() => tube([[0.02, 0.87, 0.4], [0.05, 0.74, 0.32], [0.075, 0.5, 0.265], [0.085, 0.33, 0.21], [0.095, 0.265, 0.1], [0.105, 0.265, -0.1], [0.115, 0.33, -0.22], [0.115, 0.5, -0.215], [0.105, 0.72, -0.16]], 0.0135, 8, 48)), ...both(() => tube([[0.03, 0.79, 0.24], [0.085, 0.752, 0], [0.108, 0.738, -0.2], [0.115, 0.745, -0.42], [0.105, 0.775, -0.62], [0.05, 0.79, -0.72]], 0.0125, 8, 36)), ...both(() => rod([0.115, 0.4, -0.215], [0.112, 0.745, -0.47], 0.011)));
  // swingarm, chain, shocks
  add("dark", ...both(() => skin([[[0.105, 0.445, -0.18], [0.132, 0.445, -0.18], [0.132, 0.385, -0.18], [0.105, 0.385, -0.18]], [[0.102, 0.415, -0.45], [0.126, 0.415, -0.45], [0.126, 0.362, -0.45], [0.102, 0.362, -0.45]], [[0.1, 0.347, ZR - 0.05], [0.122, 0.347, ZR - 0.05], [0.122, 0.288, ZR - 0.05], [0.1, 0.288, ZR - 0.05]]] as V[][])), rod([-0.12, 0.415, -0.21], [0.12, 0.415, -0.21], 0.024, 0.024, 14));
  add("steel", ...both(() => rod([0.124, R1, ZR], [0.134, R1, ZR], 0.016, 0.014, 6)));
  for (const y of [0.104, -0.1]) for (let i = 0; i < 26; i++) { const t = (i + 0.5) / 26, z = -0.17 + (ZR + 0.17) * t, yy = 0.425 + (y > 0 ? 0.045 : -0.045) * (1 - t) + (R1 + y - 0.425) * t; add("steel", box(i % 2 ? 0.013 : 0.009, 0.011, 0.02, [0.079, yy, z], 0.003, Math.atan2(-(R1 + y - 0.47), 0.545))); }
  add("dark", box(0.016, 0.05, 0.36, [0.092, 0.455, -0.45], 0.008, -0.12));
  for (const s of [-1, 1]) { const a: V = [s * 0.142, 0.372, -0.6], b: V = [s * 0.138, 0.722, -0.44], A = v(a), d = v(b).sub(A), pts: V[] = [], u = d.clone().normalize(), n1 = new THREE.Vector3(1, 0, 0), n2 = u.clone().cross(n1); for (let i = 0; i <= 90; i++) { const t = 0.16 + 0.62 * i / 90, q = A.clone().addScaledVector(d, t).addScaledVector(n1, Math.cos(i * 0.62) * 0.027).addScaledVector(n2, Math.sin(i * 0.62) * 0.027); pts.push([q.x, q.y, q.z]); }
    const at = (t: number): V => { const q = A.clone().addScaledVector(d, t); return [q.x, q.y, q.z]; }; add("steel", new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(v)), 130, 0.0052, 6)); add("dark", rod(at(0), at(0.45), 0.017, 0.017, 12), rod(at(0.13), at(0.16), 0.034, 0.034, 16), rod(at(0.78), at(0.98), 0.024, 0.021, 14)); add("steel", rod(at(0.4), at(0.8), 0.008)); add("gold", rod(at(0.8), at(0.93), 0.0255, 0.0255, 16)); }
  // engine: crankcase, two finned barrels, head, covers with their screws
  add("dark", smooth([[0.215, 0.07, 0.34, 0.44, 3.4], [0.19, 0.108, 0.29, 0.5, 3.6], [0.08, 0.128, 0.265, 0.53, 4], [-0.06, 0.128, 0.265, 0.53, 4], [-0.17, 0.112, 0.31, 0.51, 3.6], [-0.2, 0.08, 0.36, 0.48, 3.2]], 4)); add("black", box(0.17, 0.05, 0.24, [0, 0.253, 0.02], 0.016));
  const tilt = 0.14, up = (y: number): V => [0, 0.525 + y * Math.cos(tilt), 0.055 + y * Math.sin(tilt)];
  add("dark", box(0.21, 0.2, 0.125, up(0.09), 0.02, tilt)); for (let i = 0; i < 9; i++) add("alloy", box(0.252 - (i > 6 ? 0.012 * (i - 6) : 0), 0.0052, 0.172, up(0.012 + i * 0.0165), 0.002, tilt)); add("dark", box(0.236, 0.07, 0.16, up(0.187), 0.022, tilt)); add("alloy", box(0.2, 0.018, 0.12, up(0.226), 0.008, tilt)); for (const x of [-0.05, 0.05]) add("black", rod(up(0.22).map((q, i) => (i ? q : x)) as V, up(0.262).map((q, i) => (i ? q : x)) as V, 0.012));
  for (const [s, y, z, r] of [[-1, 0.4, -0.045, 0.088], [1, 0.4, 0.075, 0.074], [1, 0.42, -0.13, 0.05]] as const) { add("alloy", lathe([[0.001, 0.034], [r * 0.7, 0.032], [r * 0.93, 0.022], [r, 0.004], [r, -0.012]], 34).scale(s, 1, 1).translate(s * 0.126, y, z)); if (s < 0) { const q = P.pop()!; P.push([q[0], flip(q[1])]); } for (let i = 0; i < 7; i++) { const a = i / 7 * 6.28; add("steel", rod([s * 0.135, y + Math.cos(a) * r * 0.86, z + Math.sin(a) * r * 0.86], [s * 0.154, y + Math.cos(a) * r * 0.86, z + Math.sin(a) * r * 0.86], 0.0048, 0.0048, 6)); } }
  add("dark", box(0.13, 0.075, 0.12, [0, 0.665, -0.075], 0.02)); for (const x of [-0.055, 0.055]) add("black", rod([x, 0.68, -0.02], [x, 0.69, 0.05], 0.022, 0.022, 14), rod([x, 0.66, -0.17], [x, 0.665, -0.12], 0.03, 0.026, 14)); // throttle bodies
  // oil cooler, horn
  add("black", box(0.2, 0.095, 0.022, [0, 0.655, 0.292], 0.005, -0.12)); for (let i = 0; i < 8; i++) add("alloy", box(0.176, 0.003, 0.026, [0, 0.618 + i * 0.0105, 0.292 - (i - 4) * 0.0012], 0.001, -0.12));
  // headers into one can on the right
  for (const x of [-0.055, 0.055]) { add("steel", tube([[x, 0.685, 0.15], [x * 1.1, 0.665, 0.225], [x * 1.25, 0.56, 0.285], [x * 1.3, 0.4, 0.275], [x * 1.2 - 0.02, 0.27, 0.2], [x * 0.6 - 0.05, 0.222, 0.06], [-0.1 + x * 0.3, 0.226, -0.1]], 0.0185, 12, 52)); add("dark", box(0.058, 0.014, 0.058, [x, 0.69, 0.142], 0.005, Math.PI / 2 + tilt)); }
  add("steel", tube([[-0.1, 0.226, -0.08], [-0.13, 0.24, -0.2], [-0.165, 0.3, -0.33], [-0.178, 0.345, -0.42]], 0.0235, 14, 26)); add("steel", rod([-0.178, 0.34, -0.41], [-0.182, 0.375, -0.48], 0.026, 0.05, 24), rod([-0.182, 0.375, -0.48], [-0.192, 0.505, -0.79], 0.05, 0.05, 28)); add("black", rod([-0.192, 0.505, -0.79], [-0.193, 0.52, -0.825], 0.0505, 0.042, 28), rod([-0.187, 0.44, -0.635], [-0.187, 0.443, -0.643], 0.052, 0.052, 28), box(0.014, 0.12, 0.02, [-0.147, 0.5, -0.63], 0.004)); add("dark", rod([-0.193, 0.518, -0.82], [-0.1932, 0.5215, -0.829], 0.026, 0.026, 20));
  // pegs, pedals, side stand
  for (const s of [-1, 1]) add("dark", box(0.012, 0.12, 0.05, [s * 0.13, 0.4, -0.235], 0.005, 0.4)); for (const s of [-1, 1]) { add("rubber", rod([s * 0.135, 0.365, -0.225], [s * 0.235, 0.36, -0.225], 0.0115, 0.0105)); add("rubber", rod([s * 0.13, 0.42, -0.53], [s * 0.2, 0.42, -0.53], 0.0095)); add("steel", tube([[s * 0.137, 0.36, -0.2], [s * 0.15, 0.345, -0.12], [s * 0.155, 0.37, -0.075]], 0.0055, 6), rod([s * 0.15, 0.37, -0.075], [s * 0.2, 0.37, -0.075], 0.0068)); }
  add("black", tube([[0.11, 0.28, -0.09], [0.135, 0.25, -0.2], [0.14, 0.235, -0.34]], 0.0085, 6));
  add("black", box(0.11, 0.14, 0.2, [0, 0.66, -0.28], 0.02)); // airbox
  return P;
}
/** turn a mirrored shape right side out */
function flip(g: G) { const o = bare(g); for (const k in o.attributes) { const a = o.attributes[k], s = a.itemSize; for (let i = 0; i < a.count; i += 3) for (let c = 0; c < s; c++) { const t = a.array[(i + 1) * s + c]; a.array[(i + 1) * s + c] = a.array[(i + 2) * s + c]; a.array[(i + 2) * s + c] = t; } } return o; }

let treads: THREE.Texture | null = null, plate: THREE.Texture | null = null;
function tread() { if (treads) return treads; const c = document.createElement("canvas"); c.width = 128; c.height = 128; const g = c.getContext("2d")!; g.fillStyle = "#fff"; g.fillRect(0, 0, 128, 128); g.strokeStyle = "#000"; g.lineWidth = 5; for (const [a, b, d, e] of [[8, 34, 58, 54], [70, 74, 120, 94], [70, 54, 120, 34], [8, 94, 58, 74]]) { g.beginPath(); g.moveTo(a, b); g.quadraticCurveTo((a + d) / 2, b, d, e); g.stroke(); } treads = new THREE.CanvasTexture(c); treads.wrapS = treads.wrapT = THREE.RepeatWrapping; treads.repeat.set(14, 1); return treads; }
function numberPlate() { if (plate) return plate; const c = document.createElement("canvas"); c.width = 256; c.height = 200; const g = c.getContext("2d")!; g.fillStyle = "#f4f4ef"; g.fillRect(0, 0, 256, 200); g.fillStyle = "#1c3f94"; g.fillRect(0, 0, 34, 200); g.fillStyle = "#fff"; g.font = "bold 22px sans-serif"; g.textAlign = "center"; g.fillText("P", 17, 180); g.fillStyle = "#111"; g.font = "bold 78px 'Space Grotesk', sans-serif"; g.fillText("TJ·70", 146, 90); g.fillText("AB", 146, 172); plate = new THREE.CanvasTexture(c); plate.colorSpace = THREE.SRGBColorSpace; return plate; }
const mats = new Map<string, THREE.Material>();
function material(m: Mat, colour: number): THREE.Material {
  const k = m === "paint" ? m + colour : m, hit = mats.get(k); if (hit) return hit; const S = (c: number, rough: number, metal: number, o: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: metal, ...o });
  const r = m === "paint" ? (preset().quality === "low" ? S(colour, 0.25, 0.1) : new THREE.MeshPhysicalMaterial({ color: colour, roughness: 0.38, metalness: 0.25, clearcoat: 1, clearcoatRoughness: 0.06 })) : m === "black" ? S(0x131416, 0.42, 0.1) : m === "steel" ? S(0xc4c7ca, 0.2, 1) : m === "alloy" ? S(0x8d9094, 0.38, 0.9) : m === "dark" ? S(0x2b2d30, 0.48, 0.6)
    : m === "rubber" ? S(0x151516, 0.88, 0, { bumpMap: tread(), bumpScale: 1.4 }) : m === "seat" ? S(0x38231a, 0.62, 0) : m === "glass" ? S(0xdfe8ee, 0.06, 0.75, { emissive: 0xfff2d8, emissiveIntensity: 0.12 }) : m === "red" ? S(0xa00d0a, 0.25, 0, { emissive: 0xff1a10, emissiveIntensity: 0.55 }) : m === "amber" ? S(0xe07a10, 0.25, 0, { emissive: 0x7a3a00, emissiveIntensity: 0.3 }) : m === "gold" ? S(0xb08a3c, 0.35, 0.85) : S(0xffffff, 0.5, 0, { map: numberPlate() });
  r.name = "mota_" + m; mats.set(k, r); return r;
}
interface Kit { body: Map<Mat, G>; fork: Map<Mat, G>; front: Map<Mat, G>; rear: Map<Mat, G> }
let kit: Kit | null = null;
const FORK = new THREE.Matrix4().compose(v(HEAD), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -RAKE), new THREE.Vector3(1, 1, 1));
function build(): Kit {
  const pack = (l: Part[], m?: THREE.Matrix4) => { const o = new Map<Mat, G[]>(); for (const [k, g] of l) (o.get(k) ?? o.set(k, []).get(k)!).push(bare(m ? g.applyMatrix4(m) : g)); return new Map([...o].map(([k, a]) => [k, mergeGeometries(a)!] as [Mat, G])); };
  const fix = (k: Map<Mat, G>) => { const p = k.get("plate"); if (p) { const a = p.attributes.position, u = p.attributes.uv; for (let i = 0; i < a.count; i++) u.setXY(i, 0.5 + a.getX(i) / 0.19, (a.getY(i) - 0.55) / 0.15); } return k; };
  return { body: fix(pack(bodyParts())), fork: pack(forkParts(), FORK.clone().invert()), front: pack(wheel(false)), rear: pack(wheel(true)) };
}
/** one motorbike; userData.fork turns (rotation.y), userData.wheels spin (rotation.x) */
export function mota(colour = BIKE_PAINT[0]) {
  kit ??= build(); const root = new THREE.Group(), put = (k: Map<Mat, G>, to: THREE.Object3D) => { for (const [m, g] of k) { const o = new THREE.Mesh(g, material(m, colour)); o.castShadow = m !== "glass" && m !== "amber" && m !== "plate"; o.receiveShadow = true; to.add(o); } };
  const base = new THREE.Group(), fork = new THREE.Group(), front = new THREE.Group(), rear = new THREE.Group(); base.applyMatrix4(FORK); base.add(fork); front.position.set(0, R0, ZF).applyMatrix4(FORK.clone().invert()); front.rotation.order = "XYZ"; rear.position.set(0, R1, ZR); fork.name = "fork";
  put(kit.body, root); put(kit.fork, fork); put(kit.front, front); put(kit.rear, rear); fork.add(front); root.add(base, rear); root.userData = { fork, wheels: [front, rear] }; root.name = "mota"; return root;
}
/** full-face helmet, centred on the head, facing +z */
export function helmet(colour = 0x15171a) {
  const g = new THREE.Group(); g.scale.setScalar(1.03); const shell = new THREE.SphereGeometry(0.15, 32, 24), p = shell.attributes.position; for (let i = 0; i < p.count; i++) { let x = p.getX(i) * 0.9, y = p.getY(i), z = p.getZ(i) * 1.06; if (y < -0.02) { const t = Math.min(1, (-0.02 - y) / 0.13); y = -0.02 - t * 0.125; const r = Math.hypot(x, z) || 1, q = 0.128 - 0.018 * t; x = x / r * q * 0.92; z = z / r * q * (z > 0 ? 1.18 : 1); } p.setXYZ(i, x, y, z); } shell.computeVertexNormals();
  const M = (m: Mat) => material(m, colour), add = (q: G, m: THREE.Material) => { const o = new THREE.Mesh(q, m); o.castShadow = true; g.add(o); }; add(shell, M("paint"));
  add(new THREE.SphereGeometry(0.1535, 28, 10, Math.PI / 2 - 1.12, 2.24, 1.16, 0.62).scale(0.915, 1, 1.085), (mats.get("visor") ?? mats.set("visor", new THREE.MeshStandardMaterial({ color: 0x08090b, roughness: 0.05, metalness: 0.7 })).get("visor"))!);
  add(new THREE.TorusGeometry(0.108, 0.008, 8, 28).rotateX(Math.PI / 2).scale(0.92, 1, 1.06).translate(0, -0.144, 0.004), M("rubber")); add(box(0.06, 0.016, 0.012, [0, -0.085, 0.147], 0.004), M("black")); return g;
}
