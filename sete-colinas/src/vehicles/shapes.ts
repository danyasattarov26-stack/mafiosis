// Things nobody had a model for, built from cross-sections: a jet ski, a surfboard, a ram-air parachute.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

type P3 = [number, number, number];
/** skin a row of rings (each the same number of points); ends are closed */
function loft(rings: P3[][], color: number, closed = true, caps = true) {
  const n = rings[0].length, pos: number[] = [], idx: number[] = [], C = new THREE.Color(color), col: number[] = [];
  for (const r of rings) for (const p of r) pos.push(...p);
  const m = closed ? n : n - 1;
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < m; j++) { const a = i * n + j, b = i * n + (j + 1) % n, c = a + n, d = b + n; idx.push(a, c, b, b, c, d); }
  if (caps) for (const [i, s] of [[0, 1], [rings.length - 1, -1]] as const) { const r = rings[i], k = pos.length / 3; let x = 0, y = 0, z = 0; for (const p of r) { x += p[0] / n; y += p[1] / n; z += p[2] / n; } pos.push(x, y, z); for (let j = 0; j < m; j++) { const a = i * n + j, b = i * n + (j + 1) % n; s > 0 ? idx.push(k, a, b) : idx.push(k, b, a); } }
  for (let i = 0; i < pos.length / 3; i++) col.push(C.r, C.g, C.b);
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g.toNonIndexed();
}
/** a rounded-box ring across x at depth z */
const oval = (z: number, w: number, y0: number, y1: number, pow = 3, n = 20): P3[] => Array.from({ length: n }, (_, i) => { const a = i / n * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), k = Math.pow(Math.pow(Math.abs(c), pow) + Math.pow(Math.abs(s), pow), -1 / pow); return [-c * k * w, (y0 + y1) / 2 + s * k * (y1 - y0) / 2, z] as P3; });
function rod(a: P3, b: P3, r: number, color: number, seg = 8) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), l = d.length(), g = new THREE.CylinderGeometry(r, r, l, seg, r < 0.012 ? Math.ceil(l * 2.5) : 1).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2).toNonIndexed();
  g.deleteAttribute("uv"); const C = new THREE.Color(color), c: number[] = []; for (let i = 0; i < g.attributes.position.count; i++) c.push(C.r, C.g, C.b); g.setAttribute("color", new THREE.Float32BufferAttribute(c, 3)); return g;
}
const crease = (g: THREE.BufferGeometry) => { g.computeVertexNormals(); return g; };

const PAINT = [[0xd8231c, 0xf2f2ee], [0x0d5fb8, 0xf2f2ee], [0x14161a, 0xc6e01c], [0xf08a12, 0x20242a]];
export function jetski(kind = 0) {
  const [main, second] = PAINT[kind % PAINT.length], black = 0x0b0c0e, grey = 0x24272b;
  // hull: keel, chine, gunwale. z from stern to bow
  const hull: [number, number, number, number, number][] = [[-1.58, 0.5, 0.0, 0.16, 0.4], [-1.2, 0.56, -0.02, 0.15, 0.41], [-0.5, 0.59, -0.03, 0.16, 0.43], [0.3, 0.58, -0.02, 0.18, 0.47], [0.9, 0.49, 0.03, 0.25, 0.53], [1.3, 0.34, 0.13, 0.35, 0.59], [1.56, 0.17, 0.27, 0.45, 0.63], [1.68, 0.04, 0.42, 0.53, 0.64]];
  const low = hull.map(([z, w, k, c, g]) => { const r: P3[] = [[0, k, z], [w * 0.45, k + (c - k) * 0.42, z], [w * 0.92, c, z], [w, c + 0.05, z], [w * 1.03, g - 0.08, z]]; return [...r.slice(1).reverse().map(([x, y, q]) => [-x, y, q] as P3), ...r]; });
  const side = hull.map(([z, w, , , g]) => { const r: P3[] = [[w * 1.035, g - 0.09, z], [w * 1.08, g - 0.05, z], [w * 1.06, g - 0.01, z], [w * 0.98, g + 0.04, z], [w * 0.86, g + 0.045, z], [w * 0.8, g + 0.01, z], [w * 0.74, g - 0.07, z], [0, g - 0.08, z]]; return [...r.slice(0, -1).map(([x, y, q]) => [-x, y, q] as P3), ...r.reverse()]; });
  const parts = [
    loft(low, second, false, false), loft([low[0], low[0].map(([x, y, z]) => [x * 0.98, y, z - 0.01] as P3)], black, false), loft(side, main, false, false),
    // engine cover and the long nose
    loft([oval(-1.45, 0.24, 0.3, 0.55), oval(-1.2, 0.27, 0.3, 0.63), oval(-0.6, 0.27, 0.3, 0.66), oval(0.0, 0.25, 0.3, 0.7), oval(0.3, 0.27, 0.32, 0.84), oval(0.55, 0.31, 0.36, 0.95), oval(0.85, 0.33, 0.4, 0.88), oval(1.15, 0.27, 0.46, 0.79), oval(1.42, 0.15, 0.55, 0.7), oval(1.55, 0.04, 0.6, 0.65)], main),
    loft([oval(0.52, 0.2, 0.8, 1.0, 2.4), oval(0.72, 0.23, 0.78, 0.985, 2.4), oval(0.98, 0.18, 0.76, 0.89, 2.4), oval(1.2, 0.09, 0.72, 0.8, 2.4)], black),
    // a two-step saddle
    loft([oval(-1.32, 0.14, 0.62, 0.78, 2.6), oval(-1.2, 0.19, 0.6, 0.85, 2.6), oval(-0.85, 0.2, 0.6, 0.845, 2.6), oval(-0.62, 0.19, 0.6, 0.8, 2.6), oval(-0.3, 0.17, 0.6, 0.775, 2.6), oval(0.05, 0.14, 0.62, 0.8, 2.6), oval(0.26, 0.1, 0.66, 0.84, 2.6)], black),
    loft([oval(-0.98, 0.202, 0.7, 0.852, 2.6), oval(-0.92, 0.202, 0.7, 0.85, 2.6)], second),
    // footwell mats, bumper, jet nozzle
    ...[-1, 1].flatMap((s) => [loft([[-1.4, 0.35], [0.45, 0.39]].map(([z, y]) => [[s * 0.28, y, z], [s * 0.44, y + 0.005, z], [s * 0.44, y - 0.02, z], [s * 0.28, y - 0.02, z]] as P3[]), grey), loft([oval(-1.62, 0.09, 0.3, 0.38).map(([x, y, z]) => [x + s * 0.42, y, z] as P3), oval(-1.55, 0.09, 0.3, 0.38).map(([x, y, z]) => [x + s * 0.42, y, z] as P3)], black)]),
    rod([0, 0.17, -1.72], [0, 0.18, -1.5], 0.095, black, 16), rod([0, 0.17, -1.73], [0, 0.17, -1.69], 0.075, grey, 16),
    // steering column, pad, bars, grips, levers, mirrors
    rod([0, 0.9, 0.52], [0, 1.03, 0.36], 0.05, black, 10), loft([oval(0.28, 0.07, 1.0, 1.07, 2.5), oval(0.42, 0.1, 0.99, 1.08, 2.5), oval(0.5, 0.06, 0.98, 1.05, 2.5)], grey),
    ...[-1, 1].flatMap((s) => [rod([0, 1.04, 0.37], [s * 0.2, 1.07, 0.33], 0.014, grey), rod([s * 0.2, 1.07, 0.33], [s * 0.4, 1.05, 0.24], 0.018, black, 10), rod([s * 0.2, 1.06, 0.38], [s * 0.36, 1.045, 0.32], 0.006, 0x8a8d92),
      loft([oval(0.8, 0.03, 0.88, 0.93).map(([x, y, z]) => [x + s * 0.34, y + 0.05, z] as P3), oval(0.72, 0.075, 0.86, 0.97).map(([x, y, z]) => [x + s * 0.38, y + 0.05, z] as P3)], main), rod([s * 0.28, 0.86, 0.82], [s * 0.35, 0.95, 0.77], 0.014, black)]),
    // a stripe along the flank and a grab rail aft
    ...[-1, 1].map((s) => loft([[-1.3, 0.55, 0.3], [-0.4, 0.61, 0.32], [0.5, 0.585, 0.36], [1.1, 0.445, 0.45]].map(([z, x, y]) => [[s * (x + 0.012), y + 0.035, z], [s * (x + 0.012), y - 0.03, z], [s * x, y - 0.03, z], [s * x, y + 0.035, z]] as P3[]), black)),
    rod([-0.16, 0.66, -1.46], [0.16, 0.66, -1.46], 0.016, grey), rod([-0.16, 0.66, -1.46], [-0.18, 0.52, -1.36], 0.016, grey), rod([0.16, 0.66, -1.46], [0.18, 0.52, -1.36], 0.016, grey),
  ];
  const m = new THREE.Mesh(crease(mergeGeometries(parts)!), new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.05, clearcoat: 0.8, clearcoatRoughness: 0.12, side: THREE.DoubleSide }));
  smooth(m.geometry); m.castShadow = m.receiveShadow = true; const g = new THREE.Group(); g.add(m); return g;
}
/** average the normals of points that share a place and nearly a direction (soft skin, hard edges) */
function smooth(g: THREE.BufferGeometry, cos = 0.72) {
  const p = g.attributes.position, n = g.attributes.normal, map = new Map<string, number[]>(), out = new Float32Array(n.count * 3);
  for (let i = 0; i < p.count; i++) { const k = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`; (map.get(k) ?? map.set(k, []).get(k)!).push(i); }
  for (const l of map.values()) for (const i of l) { let x = 0, y = 0, z = 0; for (const j of l) if (n.getX(i) * n.getX(j) + n.getY(i) * n.getY(j) + n.getZ(i) * n.getZ(j) > cos) { x += n.getX(j); y += n.getY(j); z += n.getZ(j); } const d = Math.hypot(x, y, z) || 1; out.set([x / d, y / d, z / d], i * 3); }
  g.setAttribute("normal", new THREE.BufferAttribute(out, 3));
}

/** 6'4" thruster: rocker, soft rails, a stringer and three fins; deck at y = 0 */
export function surfboard(color = 0xf4efe2, band = 0xd8492f) {
  const L = 1.96, S = 24, rings: P3[][] = [];
  const wide = (u: number) => 0.255 * Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(u, 0.86))), 0.55) * (u > 0.5 ? 1 - 0.12 * (u - 0.5) : 1), rock = (u: number) => 0.13 * Math.pow(Math.max(0, (u - 0.45) / 0.55), 2.3) + 0.045 * Math.pow(Math.max(0, (0.35 - u) / 0.35), 2);
  for (let i = 0; i <= S; i++) { const u = 0.012 + 0.976 * i / S, w = Math.max(0.012, wide(u)), y = rock(u), t = 0.034 * Math.pow(Math.sin(Math.PI * u), 0.5) + 0.004; rings.push(oval((u - 0.5) * L, w, y - t * 1.5, y + t * 0.5, 2.5, 18)); }
  const g = loft(rings, color), p = g.attributes.position, c = g.attributes.color, B = new THREE.Color(band), K = new THREE.Color(0x6b4a2c), D = new THREE.Color(0x202326);
  for (let i = 0; i < p.count; i++) { const z = p.getZ(i), x = p.getX(i); const q = Math.floor(i / 3) * 3, mz = (p.getZ(q) + p.getZ(q + 1) + p.getZ(q + 2)) / 3; if (mz > 0.34 && mz < 0.6) c.setXYZ(i, B.r, B.g, B.b); if (Math.abs(x) < 0.004 && mz <= 0.34) c.setXYZ(i, K.r, K.g, K.b); if (mz < -0.62 && mz > -0.88 && p.getY(i) > 0.02) c.setXYZ(i, D.r, D.g, D.b); void z; }
  const fin = (x: number, z: number, lean: number) => { const s = new THREE.Shape(); s.moveTo(0.06, 0); s.quadraticCurveTo(-0.01, -0.07, -0.075, -0.115); s.quadraticCurveTo(-0.055, -0.05, -0.05, 0); const f = new THREE.ExtrudeGeometry(s, { depth: 0.006, bevelEnabled: false }).rotateY(-Math.PI / 2).rotateZ(lean).translate(x, -0.035, z).toNonIndexed(); f.deleteAttribute("uv"); const a: number[] = []; for (let i = 0; i < f.attributes.position.count; i++) a.push(D.r, D.g, D.b); f.setAttribute("color", new THREE.Float32BufferAttribute(a, 3)); return f; };
  const all = mergeGeometries([g, fin(0, -0.86, 0), fin(0.13, -0.68, 0.12), fin(-0.13, -0.68, -0.12)])!; all.computeVertexNormals(); smooth(all, 0.5);
  const m = new THREE.Mesh(all, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.32, clearcoat: 0.6, clearcoatRoughness: 0.2 })); m.castShadow = m.receiveShadow = true; const o = new THREE.Group(); o.add(m); return o;
}

/** what the air is doing to the wing; t in seconds, gust 0.5..2, brakes and inflation 0..1 */
export const canopyWind = { uT: { value: 0 }, uGust: { value: 1 }, uBrakeL: { value: 0 }, uBrakeR: { value: 0 }, uFull: { value: 1 } };
// every point of the wing, its lines and its slider moves: cells breathe, the cloth ripples from nose to tail, the tail
// flutters, brakes bend it down, the lines hum and the slider flaps. One field for all, so nothing comes apart.
const BLOW = `uniform float uT, uGust, uBrakeL, uBrakeR, uFull;
vec3 blow(vec3 p){
  float h = smoothstep(1.7, 6.2, p.y), c = clamp((0.99 - p.z)/3.1, 0.0, 1.0), s = atan(p.x, max(p.y, 0.5))*1.49, w = smoothstep(5.0, 5.9, length(p.xy)), g = uGust, ln = h*(1.0 - w);
  vec3 d = vec3(0.0); vec2 up = normalize(vec2(p.x, max(p.y, 0.6)));
  float lift = sin(uT*2.1 + s*2.6)*0.055 + sin(uT*1.27 - s*1.7)*0.06 + sin(uT*3.7 + s*7.0)*0.022;
  float rip = sin(uT*13.0 - c*19.0 + s*27.0)*0.014 + sin(uT*9.0 - c*11.0 - s*14.0)*0.016;
  float tail = smoothstep(0.55, 1.0, c), flut = tail*(sin(uT*19.0 + s*23.0 - c*6.0)*0.045 + sin(uT*12.5 - s*15.0)*0.04);
  float br = s > 0.0 ? uBrakeL : uBrakeR; br *= smoothstep(0.05, 0.4, abs(s));
  float tip = smoothstep(0.75, 1.0, abs(s));
  d.xy += up*(h*lift*g + w*((rip + flut)*g - tail*tail*br*0.62 + tip*sin(uT*7.3 + c*5.0 + s*3.0)*0.05*g));
  d.z += h*(s*sin(uT*1.7)*0.07 + sin(uT*0.9)*0.05)*g + w*tail*br*0.16;
  d.xz += ln*(1.0 - ln)*4.0*0.02*g*vec2(sin(uT*31.0 + p.x*7.0 + p.y*2.0), cos(uT*27.0 + p.z*9.0 + p.y*2.0));
  float sl = exp(-pow((p.y - 1.57)/0.05, 2.0)); d.y += sl*sin(uT*24.0 + p.z*15.0 + p.x*7.0)*0.035*g;
  float pil = smoothstep(6.95, 7.5, p.y); d += pil*vec3(sin(uT*4.1)*0.22, sin(uT*6.3)*0.1, cos(uT*3.3)*0.12)*g;
  // half open: the cells hang slack and bunched together
  float sh = 1.0 - uFull; d.x -= p.x*h*sh*0.72; d.y += w*sh*(sin(s*31.0 + uT*16.0)*0.32 - 0.25 + sin(c*9.0 + uT*21.0)*0.16);
  return p + d;
}`;
function blown(m: THREE.Material, glow = "") {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, canopyWind);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\n" + BLOW)
      .replace("#include <beginnormal_vertex>", "#include <beginnormal_vertex>\n{ vec3 t1 = normalize(abs(objectNormal.x) > 0.8 ? cross(objectNormal, vec3(0.0,0.0,1.0)) : cross(objectNormal, vec3(1.0,0.0,0.0))), t2 = cross(objectNormal, t1), o = blow(position); objectNormal = normalize(cross(blow(position + t1*0.03) - o, blow(position + t2*0.03) - o)); }")
      .replace("#include <begin_vertex>", "vec3 transformed = blow(position);");
    if (glow) sh.fragmentShader = sh.fragmentShader.replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n" + glow);
  };
  return m;
}
const blownDepth = () => blown(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }));

/** a nine-cell ram-air canopy, 8.6 m across: ribs, open noses, bulging cells, all its lines. The harness is at the origin (the shoulders), the wing 6.4 m up. */
export function ramAir() {
  const CELLS = 9, SPAN = 8.6, CHORD = 3.1, R = 6.4, group = new THREE.Group();
  const cols = [0xd42f22, 0xf3efe4, 0x123f7d, 0xf3efe4, 0xd42f22, 0xf3efe4, 0x123f7d, 0xf3efe4, 0xd42f22];
  const upper = (u: number) => 0.46 * (1.4845 * Math.sqrt(u) - 0.63 * u - 1.758 * u * u + 1.4215 * u ** 3 - 0.5075 * u ** 4) * 1.18, lower = (u: number) => -0.05 * Math.sin(Math.PI * Math.min(1, u * 1.3));
  // a point on the wing: s across (−1..1), u along the chord from the nose, y above the bottom skin
  const at = (s: number, u: number, y: number): P3 => { const a = s * SPAN / 2 / R, r = R + y - Math.max(0, u - 0.55) * 0.25, taper = 1 - 0.1 * s ** 4; return [Math.sin(a) * r, Math.cos(a) * r, (0.32 - u) * CHORD * taper]; };
  const parts: THREE.BufferGeometry[] = [], U = [0.0, 0.02, 0.05, 0.1, 0.16, 0.22, 0.28, 0.34, 0.4, 0.46, 0.52, 0.58, 0.64, 0.7, 0.76, 0.82, 0.88, 0.94, 1], dark = 0x14161c;
  for (let c = 0; c < CELLS; c++) {
    const s0 = -1 + 2 * c / CELLS, s1 = -1 + 2 * (c + 1) / CELLS, N = 12;
    const skin = (top: boolean) => U.map((u) => Array.from({ length: N + 1 }, (_, i) => { const k = i / N, b = Math.pow(Math.sin(Math.PI * k), 0.75); const y = top ? upper(u) + b * 0.13 * Math.min(1, u * 9 + 0.25) * (1 - u * 0.55) : lower(u) - b * 0.05 * (1 - u); return at(s0 + (s1 - s0) * k, u, y + (top ? 0 : 0)); }));
    parts.push(loft(skin(true), cols[c], false, false), loft(skin(false).map((r) => r.reverse()), new THREE.Color(cols[c]).multiplyScalar(0.8).getHex(), false, false));
    // the dark mouth: air goes in here and holds the wing open
    parts.push(loft([[...Array(N + 1)].map((_, i) => at(s0 + (s1 - s0) * i / N, 0.06, 0.03 + 0.0)), [...Array(N + 1)].map((_, i) => at(s0 + (s1 - s0) * i / N, 0.09, upper(0.09) * 0.95))], dark, false, false));
    // half ribs
    for (const s of c === CELLS - 1 ? [s0, s1] : [s0]) parts.push(loft([U.map((u) => at(s, u, lower(u))), U.map((u) => at(s, u, upper(u)))], s === -1 || s === 1 ? cols[c] : 0xd8d4c8, false, false));
  }
  const wing = new THREE.Mesh(mergeGeometries(parts)!, new THREE.MeshPhysicalMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.62, sheen: 0.5, sheenRoughness: 0.5, emissive: 0xffffff, emissiveIntensity: 0 }));
  smooth(wing.geometry, 0.55); wing.castShadow = wing.receiveShadow = true;
  blown(wing.material as THREE.Material, "totalEmissiveRadiance += vColor.rgb * vec3(0.20, 0.17, 0.14);"); // sunlight comes through the cloth
  wing.customDepthMaterial = blownDepth(); wing.frustumCulled = false;
  group.add(wing);
  // lines: A B C D on every other rib, cascading into four risers; brakes to the tail
  const ln: THREE.BufferGeometry[] = [], slider: P3 = [0, 1.55, 0.02];
  for (let i = 0; i <= CELLS; i++) {
    const s = -1 + 2 * i / CELLS, h = s < 0 ? -1 : 1; if (i % 2 && i !== CELLS) continue;
    const knots: P3[] = [[h * 0.2, slider[1], 0.13], [h * 0.2, slider[1], -0.12]];
    [0.09, 0.32, 0.56, 0.8].forEach((u, k) => { const top = at(s, u, lower(u)), kn = knots[k >> 1]; const mid: P3 = [kn[0] + (top[0] - kn[0]) * 0.62, kn[1] + (top[1] - kn[1]) * 0.62, kn[2] + ((at(s, k < 2 ? 0.2 : 0.68, 0)[2]) - kn[2]) * 0.62]; ln.push(rod(mid, top, 0.004, 0xe9e6dc, 3)); if (!(k % 2)) ln.push(rod(kn, mid, 0.0045, 0xe9e6dc, 3)); });
    if (Math.abs(s) > 0.3) { const t = at(s, 1, 0); ln.push(rod([h * 0.22, 1.5, -0.13], t, 0.0035, 0xe0a83a, 3)); }
  }
  for (const h of [-1, 1]) for (const z of [0.1, -0.09]) { ln.push(rod([h * 0.17, 0.0, z * 0.5], [h * 0.2, slider[1], z * 1.3], 0.011, 0x17191d, 4)); } // risers
  const sl = loft([[[-0.27, 1.56, 0.2], [0.27, 1.56, 0.2]], [[-0.27, 1.6, 0.0], [0.27, 1.6, 0.0]], [[-0.27, 1.56, -0.2], [0.27, 1.56, -0.2]]] as P3[][], 0x123f7d, false, false);
  const lines = new THREE.Mesh(mergeGeometries([...ln, sl])!, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide })); blown(lines.material as THREE.Material); lines.customDepthMaterial = wing.customDepthMaterial; lines.castShadow = true; lines.frustumCulled = false; group.add(lines);
  // the little pilot chute, still trailing from the top
  const tp = at(0, 0.55, upper(0.55) + 0.1), pc: P3 = [0.25, tp[1] + 0.75, tp[2] - 1.9], dome = new THREE.SphereGeometry(0.34, 14, 7, 0, 7, 0, 1.45).rotateX(-1.1).translate(...pc).toNonIndexed(); dome.deleteAttribute("uv");
  dome.setAttribute("color", new THREE.Float32BufferAttribute(new Float32Array(dome.attributes.position.count * 3).fill(0.05), 3));
  const pilot = new THREE.Mesh(mergeGeometries([dome, rod(tp, pc, 0.008, 0x17191d, 3)])!, (lines.material as THREE.Material)); pilot.customDepthMaterial = wing.customDepthMaterial; pilot.frustumCulled = false; pilot.castShadow = true; group.add(pilot);
  return group;
}
/** the container on the back with its straps, laid out round a torso: hips at y = 0, shoulders at y = 0.5 */
export function harness() {
  const k = 0x15171b, r = 0xb8281e;
  const strap = (p: P3[]) => p.slice(1).map((b, i) => rod(p[i], b, 0.017, k, 5));
  const g = mergeGeometries([loft([oval(-0.12, 0.155, -0.02, 0.5, 4), oval(-0.19, 0.17, -0.04, 0.52, 4), oval(-0.27, 0.15, 0.0, 0.5, 4), oval(-0.31, 0.1, 0.05, 0.44, 4)], k), loft([oval(-0.285, 0.12, 0.3, 0.43, 4), oval(-0.325, 0.09, 0.32, 0.41, 4)], r), loft([oval(-0.285, 0.12, 0.05, 0.2, 4), oval(-0.325, 0.09, 0.07, 0.18, 4)], r),
    ...[-1, 1].flatMap((s) => [...strap([[s * 0.11, 0.52, -0.13], [s * 0.13, 0.555, -0.02], [s * 0.125, 0.46, 0.125], [s * 0.13, 0.2, 0.145], [s * 0.16, -0.02, 0.1], [s * 0.19, -0.12, -0.02], [s * 0.14, -0.1, -0.13]]), rod([s * 0.13, 0.33, 0.15], [0, 0.33, 0.16], 0.014, k, 5), rod([s * 0.128, 0.36, 0.14], [s * 0.128, 0.31, 0.155], 0.026, 0xb9bdc2, 8)])])!;
  g.computeVertexNormals(); smooth(g, 0.6); const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 })); m.castShadow = m.receiveShadow = true; return m;
}
