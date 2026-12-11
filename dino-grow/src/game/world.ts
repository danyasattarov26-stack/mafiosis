/*
  The island: hills, a jungle in the west, a forest of giant monkey-puzzle trees in the north-west,
  a meadow in the middle, a pond, a river from the volcano down to a big lagoon, a rocky ridge in the east,
  caves to explore, a sandy beach all round, the deep sea beyond, and a friendly smoking volcano in the north.
  Plants and rocks come in every size, so an ant walks through a grass jungle
  and a giant steps over the ferns.
*/
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { NATURE, NATURE_FAR, type NatureKind } from './nature';
import { Grass } from './grass';
import { CAVES, Caves, caveFlat, caveBlocks, nearCave, roofAt } from './caves';

export const R = 560;                       // island radius
export const VOLCANO = new THREE.Vector2(0, -270);
export const POND = new THREE.Vector2(150, 85);
export const LAGOON = new THREE.Vector2(365, 325);
/** two little islands out at sea */
export const ISLETS = [new THREE.Vector2(-470, -420), new THREE.Vector2(130, 640)];
export const SPAWN = new THREE.Vector2(45, 185);
/** the forest of giant monkey-puzzle trees */
export const FOREST = new THREE.Vector2(-300, -230);
/** the river: from the volcano's foot, through the pond, down to the lagoon; it's shallow at two fords */
const RIVER = [[70, -150], [110, -40], [150, 85], [230, 170], [365, 325]].map(([x, z]) => new THREE.Vector2(x, z));
const FORDS = [[92, -95], [190, 128]];
/** the rocky ridge along the east coast */
const RIDGE = [new THREE.Vector2(360, -280), new THREE.Vector2(450, -40)];
/** open glades in the jungle (no trees), where big animals like to stand */
export const GLADES = [{ x: -218, z: 62, r: 70 }, { x: -311, z: 249, r: 54 }, { x: -171, z: -93, r: 47 }, { x: 93, z: 31, r: 47 }];
const inGlade = (x: number, z: number) => GLADES.some(g => Math.hypot(x - g.x, z - g.z) < g.r);

// ---------- shape of the land ----------
const ss = THREE.MathUtils.smoothstep;
/** distance to a segment, and how far along it */
function seg(x: number, z: number, a: THREE.Vector2, b: THREE.Vector2): [number, number] {
  const ex = b.x - a.x, ez = b.y - a.y, L2 = ex * ex + ez * ez, t = THREE.MathUtils.clamp(((x - a.x) * ex + (z - a.y) * ez) / L2, 0, 1);
  return [Math.hypot(x - a.x - ex * t, z - a.y - ez * t), t * Math.sqrt(L2)];
}
/** distance to the river, and how far down it */
function river(x: number, z: number): [number, number] {
  let best = Infinity, along = 0, run = 0;
  for (let i = 0; i < RIVER.length - 1; i++) {
    const [q, t] = seg(x, z, RIVER[i], RIVER[i + 1]);
    if (q < best) { best = q; along = run + t; }
    run += RIVER[i].distanceTo(RIVER[i + 1]);
  }
  return [best, along];
}
/** 0..1: the east ridge */
export function ridge(x: number, z: number) { const [q] = seg(x, z, RIDGE[0], RIDGE[1]); return Math.exp(-((q / 52) ** 2)); }
/** 0..1: the monkey-puzzle forest */
export const forest = (x: number, z: number) => 1 - ss(Math.hypot(x - FOREST.x, z - FOREST.y), 70, 175);
/** 0..1: close to the pond, the river or the lagoon (for horsetails and reeds) */
export function nearWater(x: number, z: number) {
  const [q] = river(x, z);
  return Math.max(1 - ss(q, 10, 45), 1 - ss(Math.hypot(x - POND.x, z - POND.y), 50, 120), 1 - ss(Math.hypot(x - LAGOON.x, z - LAGOON.y), 95, 170));
}
/** the land before the caves level their floors */
function landHeight(x: number, z: number): number {
  // the coast wobbles in and out (bays and headlands); past the beach the sea floor drops away fast
  const a = Math.atan2(z, x), d = Math.hypot(x, z) * (1 - 0.07 * Math.sin(3 * a + 1) - 0.045 * Math.sin(5 * a + 2.3) - 0.025 * Math.sin(11 * a + 0.5));
  const inland = 1 - ss(d, R * 0.75, R * 0.95);
  let h = 8 * (1 - ss(d, R * 0.72, R * 0.97)) - 6 * ss(d, R * 0.9, R * 1.05) - 18 * ss(d, R * 1.0, R * 1.3) + 0.6;
  for (const p of ISLETS) { const di = Math.hypot(x - p.x, z - p.y); if (di < 120) h += 26 * Math.exp(-((di / 48) ** 2)); }
  h += (2.6 * Math.sin(x * 0.013 + 1.3) * Math.cos(z * 0.011 - 0.4) + 1.4 * Math.sin((x + z) * 0.027) + 0.6 * Math.cos(x * 0.06 - z * 0.045) + 2.5 * Math.sin(x * 0.0061 + 0.7) * Math.cos(z * 0.0053 - 1.1)) * inland;
  // the east ridge: rocky hills by the sea
  const rg = ridge(x, z);
  if (rg > 0.001) h += rg * (34 + 8 * Math.sin(x * 0.045) * Math.cos(z * 0.05) + 4 * Math.sin(x * 0.13 + z * 0.11)) * (1 - ss(d, R * 0.9, R * 1.04));
  // the volcano, with a crater on top
  const dv = Math.hypot(x - VOLCANO.x, z - VOLCANO.y);
  h += 70 * Math.pow(Math.max(0, 1 - dv / 163), 1.7) - 22 * Math.pow(Math.max(0, 1 - dv / 25), 1.5);
  // water: the pond (a bowl about 3 m deep), the lagoon (12 m deep, open to the sea), and the river
  const dp = Math.hypot(x - POND.x, z - POND.y);
  let k = 1 - ss(dp, 25, 96);
  if (k > 0) h = h * (1 - k) + Math.min(h, -3.2 + (dp / 1.556) ** 2 * 0.004) * k;
  const dl = Math.hypot(x - LAGOON.x, z - LAGOON.y);
  k = 1 - ss(dl, 80, 150);
  if (k > 0) h = h * (1 - k) + Math.min(h, -12 + (dl / 95) ** 2 * 12) * k;
  const [q, along] = river(x, z);
  if (q < 40) {
    const hw = 9 * Math.min(1, 0.45 + along / 60);
    let tgt = -3.2 + (q / hw) ** 2 * 3;
    for (const [fx, fz] of FORDS) { const f = 1 - ss(Math.hypot(x - fx, z - fz), 5, 12); if (f > 0) tgt = tgt + (Math.max(tgt, -0.06) - tgt) * f; }
    k = 1 - ss(q, hw, hw + 18);
    h = h * (1 - k) + Math.min(h, tgt) * k;
  }
  return h;
}
for (const c of CAVES) c.floor = Math.max(1.5, landHeight(c.x, c.z));
/** height of the ground (the sea is at 0) */
export function height(x: number, z: number): number {
  const h = landHeight(x, z), [k, floor] = caveFlat(x, z);
  return k > 0 ? h + (floor - h) * k : h;
}
/** how jungly a place is (0 meadow → 1 deep jungle) */
export function jungle(x: number, z: number): number {
  const n = Math.sin(x * 0.02) * Math.cos(z * 0.017) * 0.3 + Math.sin((x - z) * 0.009) * 0.2;
  return THREE.MathUtils.clamp(ss(-x + n * 120, -60, 60), 0, 1);
}
export function normalAt(x: number, z: number, out = new THREE.Vector3()) {
  const e = 0.5;
  return out.set(height(x - e, z) - height(x + e, z), 2 * e, height(x, z - e) - height(x, z + e)).normalize();
}
/** on dry land (with a margin) */
export const isLand = (x: number, z: number, margin = 0.3) => height(x, z) > margin;
/** how something gets about: walking, swimming near the shore, living in the sea, or flying */
export type Mode = 'land' | 'swim' | 'sea' | 'air';
/** how deep the water must be for a sea animal this size */
export const seaDepth = (size: number) => Math.max(0.06, Math.min(size * 0.22, 7));
/** can a body this size be here? (big land animals wade into shallow water; caves have solid walls) */
export function passable(x: number, z: number, mode: Mode, size: number): boolean {
  const d = Math.hypot(x, z);
  if (mode === 'air') return d < R * 1.3;
  const h = height(x, z);
  if (mode === 'sea') return d < R * 1.38 && h < -seaDepth(size);
  if (caveBlocks(x, z, size)) return false;
  if (mode === 'swim') return d < R * 1.3 && h > -14;
  return d < R * 1.25 && h > -Math.max(0.12, size * 0.3);
}
/** the highest thing underfoot: the ground, or a cave's rocky top */
export const topAt = (x: number, z: number) => Math.max(height(x, z), roofAt(x, z));

// ---------- a seeded random ----------
export function rng(seed: number) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ---------- little low-poly builders (each part carries its own colour) ----------
function paint(g: THREE.BufferGeometry, color: string | THREE.Color, jitter = 0, r = Math.random) {
  g = g.index ? g.toNonIndexed() : g;
  const c = new THREE.Color(color), n = g.getAttribute('position').count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i += 3) {
    const k = 1 + (r() - 0.5) * jitter;
    for (let j = 0; j < 3; j++) { a[(i + j) * 3] = c.r * k; a[(i + j) * 3 + 1] = c.g * k; a[(i + j) * 3 + 2] = c.b * k; }
  }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  g.deleteAttribute('uv');
  return g;
}
const merge = (gs: THREE.BufferGeometry[]) => { const g = mergeGeometries(gs, false)!; g.computeVertexNormals(); return g; };
const at = (g: THREE.BufferGeometry, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, s: number | [number, number, number] = 1) => {
  const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), typeof s === 'number' ? new THREE.Vector3(s, s, s) : new THREE.Vector3(...s));
  return g.applyMatrix4(m);
};

/** all shapes are one unit tall, standing on 0 */
export const SHAPES = {
  palm() {
    const r = rng(11), parts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 6; i++) parts.push(paint(at(new THREE.CylinderGeometry(0.028 - i * 0.002, 0.034 - i * 0.002, 0.16, 6), 0.012 * i * i * 0.5, 0.08 + i * 0.15, 0), '#8a6236', 0.2, r));
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * Math.PI * 2;
      parts.push(paint(at(new THREE.ConeGeometry(0.07, 0.55, 3), 0.18 + Math.cos(a) * 0.25, 0.92, Math.sin(a) * 0.25, 0, -a, Math.PI / 2 + 0.45, [1, 1, 0.25]), i % 2 ? '#2f9a3a' : '#3bb14a', 0.2, r));
    }
    parts.push(paint(at(new THREE.IcosahedronGeometry(0.05, 0), 0.12, 0.88, 0.03), '#6b4a22', 0.1, r));
    return merge(parts);
  },
  broadleaf() {
    const r = rng(12), parts = [paint(at(new THREE.CylinderGeometry(0.04, 0.07, 0.55, 7), 0, 0.27, 0), '#7a5532', 0.2, r)];
    for (const [x, y, z, s] of [[0, 0.68, 0, 0.3], [0.17, 0.6, 0.05, 0.22], [-0.15, 0.62, -0.08, 0.23], [0.03, 0.83, 0.1, 0.2]]) parts.push(paint(at(new THREE.IcosahedronGeometry(1, 0), x, y, z, 0, 0, 0, s), '#2e8b3a', 0.3, r));
    return merge(parts);
  },
  fern() {
    const r = rng(13), parts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2; parts.push(paint(at(new THREE.ConeGeometry(0.12, 0.9, 3), Math.cos(a) * 0.32, 0.45, Math.sin(a) * 0.32, 0, -a, Math.PI / 2 - 0.8, [1, 1, 0.3]), '#3f9e3a', 0.25, r)); }
    return merge(parts);
  },
  bush() {
    const r = rng(14), parts: THREE.BufferGeometry[] = [];
    for (const [x, y, z, s] of [[0, 0.45, 0, 0.5], [0.35, 0.35, 0.1, 0.38], [-0.3, 0.35, -0.12, 0.4], [0.05, 0.4, 0.33, 0.35]]) parts.push(paint(at(new THREE.IcosahedronGeometry(1, 0), x, y, z, 0, 0, 0, s), '#3a9a40', 0.3, r));
    for (let i = 0; i < 6; i++) parts.push(paint(at(new THREE.IcosahedronGeometry(0.06, 0), (r() - 0.5) * 0.8, 0.5 + r() * 0.3, 0.3 + r() * 0.2), '#e8304a', 0.1, r));
    return merge(parts);
  },
  grass() {
    const r = rng(15), parts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI; parts.push(paint(at(new THREE.ConeGeometry(0.06, 1, 3), (r() - 0.5) * 0.2, 0.5, (r() - 0.5) * 0.2, (r() - 0.5) * 0.4, a, (r() - 0.5) * 0.4, [1, 0.6 + r() * 0.5, 0.2]), '#55b43c', 0.35, r)); }
    return merge(parts);
  },
  flower() {
    const r = rng(16), parts = [paint(at(new THREE.CylinderGeometry(0.02, 0.025, 0.8, 4), 0, 0.4, 0), '#3a8a30', 0.1, r)];
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; parts.push(paint(at(new THREE.SphereGeometry(0.09, 5, 3), Math.cos(a) * 0.11, 0.85, Math.sin(a) * 0.11, 0, 0, 0, [1, 0.35, 1]), '#ffffff', 0.05, r)); }
    parts.push(paint(at(new THREE.SphereGeometry(0.07, 6, 4), 0, 0.87, 0), '#ffd23a', 0.05, r));
    return merge(parts);
  },
  rock() { const r = rng(17); return merge([paint(at(new THREE.DodecahedronGeometry(0.6, 0), 0, 0.35, 0, 0.3, 0.2, 0, [1, 0.7, 0.85]), '#8d8a84', 0.25, r)]); },
  mushroom() {
    const r = rng(18);
    return merge([paint(at(new THREE.CylinderGeometry(0.1, 0.13, 0.55, 6), 0, 0.27, 0), '#f4ead6', 0.1, r),
      paint(at(new THREE.SphereGeometry(0.35, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), 0, 0.5, 0), '#e2382c', 0.15, r),
      ...[0, 1, 2, 3].map(i => paint(at(new THREE.IcosahedronGeometry(0.05, 0), Math.cos(i * 1.6) * 0.2, 0.72, Math.sin(i * 1.6) * 0.2), '#ffffff', 0, r))]);
  },
  log() {
    const r = rng(19);
    return merge([paint(at(new THREE.CylinderGeometry(0.5, 0.55, 6, 8), 0, 0.5, 0, 0, 0, Math.PI / 2), '#7b5432', 0.25, r),
      paint(at(new THREE.CylinderGeometry(0.42, 0.42, 6.02, 8), 0, 0.5, 0, 0, 0, Math.PI / 2), '#c9a877', 0.1, r)]);
  },
};

export interface Scatter {
  kind: string; mesh: THREE.InstancedMesh; spots: { x: number; z: number; s: number; ry: number; tilt: number }[];
  /** world matrix of each spot */
  mats: Float32Array;
  /** drawn only this far from him (grows with his size), so the iPad isn't drawing the whole island */
  near: (size: number) => number;
  /** past this, the plant is drawn as its cheap copy (far) without a shadow */
  full: (size: number) => number;
  far?: THREE.InstancedMesh;
  /** spots tucked away (trees in front of the camera, trees a giant knocked over) */
  hidden: Set<number>;
}

export class World {
  group = new THREE.Group();
  water: THREE.Mesh;
  smoke: THREE.Points;
  trees: Scatter[] = [];
  /** big rocks: they step out of the camera's way too, but nothing knocks them over */
  blockers: Scatter[] = [];
  scatters: (Scatter & { colorize?: (m: THREE.InstancedMesh, i: number) => void })[] = [];
  private fillAt = new THREE.Vector3(1e9, 0, 1e9);
  grass: Grass;
  farGrass: Grass;
  private lava: THREE.Mesh;
  caves: Caves;
  private waterT = { value: 0 };
  private t = 0;
  /** shared clock for the plants swaying in the wind */
  private sway = { value: 0 };

  constructor(quality: 'low' | 'medium' | 'high' = 'high', keepOut: { x: number; z: number; r: number }[] = []) {
    // ground
    const seg = quality === 'low' ? 220 : quality === 'medium' ? 300 : 340;
    const E = R * 2.9, N = seg + 1;
    const geo = new THREE.PlaneGeometry(E, E, seg, seg); geo.rotateX(-Math.PI / 2);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute, cols = new Float32Array(pos.count * 3), c = new THREE.Color();
    const sand = new THREE.Color('#f0d99a'), grassC = new THREE.Color('#7fc94f'), lushC = new THREE.Color('#62b041'), sunC = new THREE.Color('#a3d25c'), jungleC = new THREE.Color('#3f9a3e'), rockC = new THREE.Color('#8a7464'), ash = new THREE.Color('#5e524c'), mud = new THREE.Color('#9c8a5a'), lavaC = new THREE.Color('#ff6a1a'), seabed = new THREE.Color('#3d7d8a'), caveC = new THREE.Color('#7a6e66'), forestC = new THREE.Color('#4a7a36');
    // a little map of the island for the grass: height, how grassy, how jungly
    const map = new Uint16Array(N * N * 4);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i), h = height(x, z);
      pos.setY(i, h);
      const dv = Math.hypot(x - VOLCANO.x, z - VOLCANO.y), dp = Math.hypot(x - POND.x, z - POND.y);
      // meadow in patches: lush dark green, fresh green and sunny yellow-green, so far-off ground reads as grass too
      const pn = Math.sin(x * 0.045 + Math.sin(z * 0.03) * 2) * Math.cos(z * 0.05 - x * 0.012) + Math.sin((x - z) * 0.11) * 0.35 + Math.sin(x * 0.31 + z * 0.27) * 0.15;
      c.copy(grassC).lerp(pn > 0 ? lushC : sunC, Math.min(1, Math.abs(pn) * 0.9));
      c.lerp(jungleC, jungle(x, z)); c.lerp(forestC, forest(x, z) * 0.6);
      const rg = ridge(x, z), [ck] = caveFlat(x, z);
      c.lerp(rockC, ss(h, 12, 24) * (1 - ss(dv, 93, 187))); c.lerp(rockC, ss(h, 10, 22) * rg); c.lerp(ash, 1 - ss(dv, 28, 62));
      c.lerp(mud, (1 - ss(dp, 56, 72)) * ss(dp, 31, 47));
      c.lerp(caveC, ck * 0.85);
      c.lerp(sand, 1 - ss(h, 0.9, 2.2));
      c.lerp(seabed, ss(-h, 0.4, 9));
      // lava streaks running down the volcano
      const va = Math.atan2(z - VOLCANO.y, x - VOLCANO.x), streak = Math.pow(Math.max(0, Math.sin(va * 7 + Math.sin(dv * 0.08) * 0.6)), 24);
      c.lerp(lavaC, streak * (1 - ss(dv, 31, 117)) * ss(dv, 19, 28));
      const k = 0.93 + Math.sin(x * 1.7 + z * 2.3) * 0.04; cols.set([c.r * k, c.g * k, c.b * k], i * 3);
      const gi = Math.round((x / E + 0.5) * seg), gj = Math.round((z / E + 0.5) * seg);
      if (gi >= 0 && gi < N && gj >= 0 && gj < N) {
        const dens = ss(h, 1.0, 1.9) * ss(dv, 65, 117) * (1 - 0.7 * (1 - ss(dp, 59, 78))) * (1 - 0.35 * jungle(x, z)) * (1 - ss(h, 12, 24) * (1 - ss(dv, 93, 187))) * (1 - ss(h, 12, 22) * rg) * (1 - ck);
        map.set([THREE.DataUtils.toHalfFloat(h), THREE.DataUtils.toHalfFloat(dens), THREE.DataUtils.toHalfFloat(jungle(x, z)), 0], (gj * N + gi) * 4);
      }
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3)); geo.computeVertexNormals();
    const ground = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
    ground.receiveShadow = true; ground.name = 'ground'; this.group.add(ground);

    // a little map of the island (height, how grassy, how jungly): the grass and the water read it
    const mapTex = new THREE.DataTexture(map, N, N, THREE.RGBAFormat, THREE.HalfFloatType);
    mapTex.magFilter = THREE.LinearFilter; mapTex.minFilter = THREE.LinearFilter; mapTex.needsUpdate = true;

    // the water: one sheet over everything. Its colour comes from how deep it is underneath:
    // clear turquoise in the shallows, blue further out, dark blue over the deep sea, with foam at the shore
    const wmat = new THREE.MeshStandardMaterial({ transparent: true, roughness: 0.12, metalness: 0.1, depthWrite: false });
    const wu = { uMap: { value: mapTex }, uE: { value: E }, uSeg: { value: seg }, uT: this.waterT,
      uShallow: { value: new THREE.Color('#4fd2e8') }, uDeep: { value: new THREE.Color('#1878cc') }, uAbyss: { value: new THREE.Color('#0d4f8c') } };
    wmat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, wu);
      sh.vertexShader = 'varying vec2 vW;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xz;');
      sh.fragmentShader = 'varying vec2 vW;\nuniform sampler2D uMap; uniform float uE; uniform float uSeg; uniform float uT; uniform vec3 uShallow; uniform vec3 uDeep; uniform vec3 uAbyss;\n' +
        sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        vec2 wuv = (vW / uE + 0.5) * (uSeg / (uSeg + 1.0)) + 0.5 / (uSeg + 1.0);
        float dep = (abs(vW.x) < uE * 0.5 && abs(vW.y) < uE * 0.5) ? -texture2D(uMap, wuv).r : 30.0;
        vec3 wc = mix(mix(uShallow, uDeep, smoothstep(0.0, 7.0, dep)), uAbyss, smoothstep(7.0, 22.0, dep));
        wc *= 0.94 + 0.06 * sin(vW.x * 0.31 + uT * 1.1) * sin(vW.y * 0.27 - uT * 1.4);
        float foam = (1.0 - smoothstep(0.05, 0.6, dep)) * (0.55 + 0.3 * sin(uT * 2.0 + vW.x * 0.5 + vW.y * 0.4));
        diffuseColor.rgb = mix(wc, vec3(1.0), foam);
        diffuseColor.a = mix(0.4, 0.62, smoothstep(0.0, 9.0, dep)) + foam * 0.3;`);
    };
    this.water = new THREE.Mesh(new THREE.PlaneGeometry(E, E, 8, 8).rotateX(-Math.PI / 2), wmat);
    this.water.renderOrder = 1; this.group.add(this.water);
    const ocean = new THREE.Mesh(new THREE.RingGeometry(E * 0.45, 5000, 64, 1).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#0d4f8c', roughness: 0.15, metalness: 0.1 }));
    ocean.position.y = -0.03; this.group.add(ocean);

    // the caves
    this.caves = new Caves({ mushroom: SHAPES.mushroom(), dot: softDot(), shadows: quality !== 'low' });
    this.group.add(this.caves.group);

    // plants and rocks: Polyfork's prehistoric plants where they loaded, simple shapes otherwise
    const r = rng(42);
    const sway = this.sway;
    const mat = (bend: number) => {
      const m = new THREE.MeshLambertMaterial({ vertexColors: true });
      if (bend > 0) m.onBeforeCompile = sh => {
        sh.uniforms.uSway = sway;
        sh.vertexShader = 'uniform float uSway;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
          float ph = instanceMatrix[3].x * 0.13 + instanceMatrix[3].z * 0.11;
          float bw = ${bend.toFixed(3)} * transformed.y * transformed.y;
          transformed.x += sin(uSway * 1.3 + ph) * bw; transformed.z += cos(uSway * 1.1 + ph * 1.7) * bw * 0.6;`);
      };
      return m;
    };
    const farOf = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();
    const scatter = (kind: string, geo: THREE.BufferGeometry, n: number, size: [number, number], where: (x: number, z: number, h: number) => number, o: { bend?: number; tree?: boolean; block?: boolean; colorize?: (m: THREE.InstancedMesh, i: number) => void; minH?: number; near?: number } = {}) => {
      const spots: Scatter['spots'] = [];
      for (let tries = 0; spots.length < n && tries < n * 30; tries++) {
        const a = r() * Math.PI * 2, d = Math.sqrt(r()) * R * 1.25, x = Math.cos(a) * d, z = Math.sin(a) * d, h = height(x, z);
        if (h < (o.minH ?? 0.8) || r() > where(x, z, h)) continue;
        if (Math.hypot(x - SPAWN.x, z - SPAWN.y) < 6 && size[0] > 2) continue;
        if (size[0] > 4 && inGlade(x, z)) continue;
        if (size[1] > 1.5 && keepOut.some(k => Math.hypot(x - k.x, z - k.z) < k.r)) continue;
        if (nearCave(x, z, 2 + size[1] * 0.3)) continue;
        spots.push({ x, z, s: size[0] + (size[1] - size[0]) * Math.pow(r(), 1.5), ry: r() * Math.PI * 2, tilt: (r() - 0.5) * 0.15 });
      }
      const mesh = new THREE.InstancedMesh(geo, mat(o.bend ?? 0), spots.length);
      const m = new THREE.Matrix4(), mats = new Float32Array(spots.length * 16);
      spots.forEach((s, i) => { m.compose(new THREE.Vector3(s.x, height(s.x, s.z) - 0.04 * s.s, s.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(s.tilt, s.ry, s.tilt * 0.5)), new THREE.Vector3(s.s, s.s, s.s)); m.toArray(mats, i * 16); });
      mesh.castShadow = size[1] > 3; mesh.receiveShadow = false; mesh.frustumCulled = false;
      if (o.colorize) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(spots.length * 3), 3);
      this.group.add(mesh);
      const base = o.near ?? 120;
      // the far ones are a cheap copy with no shadow: the whole island of trees in full detail is
      // millions of triangles, far too many for an iPad
      const fg = !o.colorize ? farOf.get(geo) : undefined;
      let far: THREE.InstancedMesh | undefined;
      if (fg) { far = new THREE.InstancedMesh(fg, mesh.material, spots.length); far.castShadow = false; far.receiveShadow = false; far.frustumCulled = false; far.count = 0; this.group.add(far); }
      const near = (sz: number) => Math.max(base, Math.min(sz * base * 0.15, base * 3));
      const full = (sz: number) => !fg ? near(sz) : Math.min(near(sz), base >= 140 ? THREE.MathUtils.clamp(sz * 8, 50, 140) : THREE.MathUtils.clamp(sz * 5, 15, 110));
      const sc: Scatter & { colorize?: typeof o.colorize } = { kind, mesh, far, spots, mats, near, full, hidden: new Set(), colorize: o.colorize };
      this.scatters.push(sc); if (o.tree) this.trees.push(sc); if (o.block) this.blockers.push(sc);
      return sc;
    };
    const nat = (k: NatureKind, fallback: keyof typeof SHAPES) => { const g = NATURE[k]; if (!g) return SHAPES[fallback](); const f = NATURE_FAR[k]; if (f) farOf.set(g, f); return g; };
    const tint = (cols: string[]) => (m: THREE.InstancedMesh, i: number) => m.setColorAt(i, new THREE.Color(cols[i % cols.length]));
    const notVolcano = (x: number, z: number) => ss(Math.hypot(x - VOLCANO.x, z - VOLCANO.y), 93, 148);
    const dry = (x: number, z: number) => 1 - 0.85 * ss(nearWater(x, z), 0.75, 1);
    const rocky = (x: number, z: number) => 1 - ridge(x, z) * 0.8;
    const beach = (h: number) => 1 - ss(h, 1.6, 2.8);
    const mul = quality === 'low' ? 0.5 : quality === 'medium' ? 0.75 : 1;
    scatter('araucaria', nat('araucaria', 'palm'), 300 * mul, [16, 30], (x, z) => (0.02 + forest(x, z) * 1.2 + jungle(x, z) * 0.05) * notVolcano(x, z) * dry(x, z), { bend: 0.008, tree: true, near: 700 });
    scatter('palm', nat('chileanPalm', 'palm'), 800 * mul, [8, 15], (x, z, h) => (0.2 + jungle(x, z) * 0.75) * (1 - forest(x, z) * 0.7) * notVolcano(x, z) * dry(x, z) * rocky(x, z) * (h < 2.2 ? 1.4 : 1), { bend: 0.025, tree: true, near: 340 });
    scatter('ginkgo', nat('ginkgo', 'broadleaf'), 320 * mul, [7, 13], (x, z) => (0.12 + (1 - jungle(x, z)) * 0.5 + forest(x, z) * 0.3) * notVolcano(x, z) * dry(x, z) * rocky(x, z), { bend: 0.02, tree: true, near: 420 });
    scatter('treefern', nat('treeFern', 'broadleaf'), 720 * mul, [4.5, 9], (x, z) => (0.05 + jungle(x, z) * 0.9 + forest(x, z) * 0.4) * notVolcano(x, z) * dry(x, z), { bend: 0.03, tree: true, near: 300 });
    scatter('beachpalm', nat('palmTree', 'palm'), 260 * mul, [4.5, 8], (_x, _z, h) => beach(h) * 0.9 + 0.03, { bend: 0.035, tree: true, minH: 0.7, near: 380 });
    scatter('horsetail', nat('horsetail', 'grass'), 700 * mul, [2, 5], (x, z) => 0.02 + nearWater(x, z) * 1.3, { bend: 0.05, near: 160, minH: 0.5 });
    scatter('cycad', nat('cycad', 'fern'), 950 * mul, [1.4, 3.6], (x, z) => (0.2 + jungle(x, z) * 0.6 + forest(x, z) * 0.3) * notVolcano(x, z), { bend: 0.04, near: 160 });
    scatter('fern', nat('fernClump', 'fern'), 2900 * mul, [0.45, 1.5], (x, z) => (0.15 + jungle(x, z) + forest(x, z) * 0.6) * notVolcano(x, z), { bend: 0.08, near: 90 });
    scatter('bush', nat('tropicalFernBush', 'bush'), 1350 * mul, [0.7, 2.2], (x, z) => (0.35 + jungle(x, z) * 0.45) * notVolcano(x, z), { bend: 0.06, near: 100 });
    scatter('flower', SHAPES.flower(), 5500 * mul, [0.35, 1.4], (x, z) => (1 - jungle(x, z) * 0.7) * (1 - forest(x, z) * 0.6) * notVolcano(x, z) * rocky(x, z), { bend: 0.1, colorize: tint(['#ffffff', '#ff8fb5', '#ffd84a', '#9fd0ff', '#ff7a4a', '#c99bff']), near: 70 });
    scatter('rock', nat('basaltBoulder', 'rock'), 800 * mul, [0.5, 6.5], (x, z) => 0.4 + (1 - notVolcano(x, z)) * 1.5 + ridge(x, z) * 2, { near: 220, block: true });
    scatter('mossrock', nat('fernCoveredBoulder', 'rock'), 380 * mul, [0.8, 3.5], (x, z) => (0.2 + jungle(x, z) * 0.8 + forest(x, z) * 0.5) * notVolcano(x, z), { near: 140 });
    scatter('beachgrass', nat('beachGrassTuft', 'grass'), 1800 * mul, [0.3, 0.9], (_x, _z, h) => beach(h), { bend: 0.15, minH: 0.6, near: 70 });
    scatter('mushroom', SHAPES.mushroom(), 1500 * mul, [0.25, 1.1], (x, z) => 0.15 + jungle(x, z) + forest(x, z) * 0.5, { near: 60 });
    scatter('log', SHAPES.log(), 200 * mul, [0.6, 1.4], (x, z) => 0.2 + jungle(x, z) + forest(x, z), { near: 120 });
    scatter('nest', nat('dinosaurNest', 'rock'), 24, [0.45, 0.7], (x, z) => (inGlade(x, z) ? 1 : 0.02) * notVolcano(x, z), { near: 200 });

    // grass everywhere near him
    const blades = quality === 'low' ? 12000 : quality === 'medium' ? 22000 : 32000;
    this.grass = new Grass(blades, mapTex, E, seg);
    this.farGrass = new Grass(Math.round(blades * 0.6), mapTex, E, seg, true);
    this.group.add(this.grass.mesh, this.farGrass.mesh);

    // a glowing lava lake in the crater
    const ch = height(VOLCANO.x, VOLCANO.y);
    this.lava = new THREE.Mesh(new THREE.CircleGeometry(14, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ff7a1a' }));
    this.lava.position.set(VOLCANO.x, ch + 3, VOLCANO.y); this.group.add(this.lava);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: softDot(), color: '#ff9a40', transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.scale.setScalar(90); glow.position.set(VOLCANO.x, ch + 16, VOLCANO.y); this.group.add(glow);

    // the volcano's friendly smoke
    const sn = 90, sp = new Float32Array(sn * 3);
    this.smoke = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(sp, 3)),
      new THREE.PointsMaterial({ color: '#e8e4e0', size: 48, transparent: true, opacity: 0.5, depthWrite: false, map: softDot() }));
    for (let i = 0; i < sn; i++) sp.set([VOLCANO.x, height(VOLCANO.x, VOLCANO.y) + i * 2.5, VOLCANO.y], i * 3);
    this.smoke.frustumCulled = false; this.group.add(this.smoke);
  }

  /** put the plants near (px,pz) into their meshes (only those in range, and not tucked away) */
  private refill(sc: World['scatters'][number], px: number, pz: number, size: number) {
    const r2 = sc.near(size) ** 2, f2 = sc.full(size) ** 2, m = sc.mesh, arr = m.instanceMatrix.array as Float32Array;
    const fm = sc.far, farr = fm?.instanceMatrix.array as Float32Array | undefined;
    let k = 0, kf = 0;
    const tmpC = new THREE.Color();
    for (let i = 0; i < sc.spots.length; i++) {
      const s = sc.spots[i], dx = s.x - px, dz = s.z - pz, d2 = dx * dx + dz * dz;
      if (d2 > r2 || sc.hidden.has(i)) continue;
      if (farr && d2 > f2) { for (let j = 0; j < 16; j++) farr[kf * 16 + j] = sc.mats[i * 16 + j]; kf++; continue; }
      for (let j = 0; j < 16; j++) arr[k * 16 + j] = sc.mats[i * 16 + j];
      if (sc.colorize) { sc.colorize(m, i); m.getColorAt(i, tmpC); m.setColorAt(k, tmpC); }
      k++;
    }
    m.count = k; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true;
    if (fm) { fm.count = kf; fm.instanceMatrix.needsUpdate = true; }
  }
  private refillAll(px: number, pz: number, size: number) {
    this.fillAt.set(px, size, pz);
    for (const sc of this.scatters) this.refill(sc, px, pz, size);
  }

  /** tuck away the trees standing between the camera and him, so he's never lost behind one */
  clearView(cx: number, cz: number, px: number, pz: number, size: number): THREE.Vector3[] {
    const knocked: THREE.Vector3[] = [];
    const dx = px - cx, dz = pz - cz, L2 = dx * dx + dz * dz || 1;
    for (const sc of [...this.trees, ...this.blockers]) {
      const tree = this.trees.includes(sc);
      const was = sc.hidden, now = new Set<number>();
      sc.spots.forEach((s, i) => {
        // a giant knocks over the trees he walks into
        const near = Math.hypot(s.x - px, s.z - pz);
        if (tree && size > 10 && near < size * 0.35 + s.s * 0.15) { now.add(i); if (!was.has(i)) knocked.push(new THREE.Vector3(s.x, height(s.x, s.z) + s.s * 0.6, s.z)); return; }
        const t = THREE.MathUtils.clamp(((s.x - cx) * dx + (s.z - cz) * dz) / L2, 0, 1);
        if (t >= 1) return;
        const qx = cx + dx * t - s.x, qz = cz + dz * t - s.z;
        // the crown is wide (about half its height), and he needs a little room around him too
        if (qx * qx + qz * qz < (s.s * 0.45 + size * 0.5) ** 2 && Math.hypot(s.x - px, s.z - pz) > size * 0.2) now.add(i);
      });
      let same = now.size === was.size; if (same) for (const i of now) if (!was.has(i)) { same = false; break; }
      if (!same) { sc.hidden = now; this.refill(sc, this.fillAt.x, this.fillAt.z, this.fillAt.y); }
    }
    return knocked;
  }

  /** move the grass to the player, and animate water, wind, lava and smoke */
  update(dt: number, px: number, pz: number, size: number, py = height(px, pz)) {
    this.t += dt;
    this.sway.value = this.t; this.waterT.value = this.t;
    this.grass.update(this.t, px, py, pz, size);
    this.farGrass.update(this.t, px, py, pz, size);
    // bring the plants around him into view as he moves (and as he grows)
    const moved = Math.hypot(px - this.fillAt.x, pz - this.fillAt.z), grew = Math.abs(size - this.fillAt.y) / Math.max(0.01, this.fillAt.y);
    if (moved > Math.max(8, size * 3) || grew > 0.15) this.refillAll(px, pz, size);
    (this.lava.material as THREE.MeshBasicMaterial).color.setHSL(0.06 + Math.sin(this.t * 1.3) * 0.015, 1, 0.52 + Math.sin(this.t * 2.1) * 0.06);
    const p = this.smoke.geometry.getAttribute('position') as THREE.BufferAttribute, top = height(VOLCANO.x, VOLCANO.y) - 4;
    for (let i = 0; i < p.count; i++) {
      const k = ((this.t * 0.06 + i / p.count) % 1);
      p.setXYZ(i, VOLCANO.x + Math.sin(i * 3.1 + this.t * 0.3) * (6 + k * 45), top + k * 200, VOLCANO.y + Math.cos(i * 1.7) * (6 + k * 38) + k * 30);
    }
    p.needsUpdate = true;
  }
}
let dot: THREE.Texture | null = null;
export function softDot() {
  if (dot) return dot;
  const cv = document.createElement('canvas'); cv.width = cv.height = 64; const x = cv.getContext('2d')!;
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return (dot = new THREE.CanvasTexture(cv));
}
