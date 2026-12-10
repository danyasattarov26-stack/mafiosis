/*
  The island: hills, a jungle in the west, a meadow in the middle, a pond, a sandy beach all round,
  and a friendly smoking volcano in the north. The sea stops anyone from wandering off.
  Plants and rocks come in every size, so an ant walks through a grass jungle
  and a giant steps over the ferns.
*/
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { NATURE, type NatureKind } from './nature';
import { Grass } from './grass';

export const R = 360;                       // island radius
export const VOLCANO = new THREE.Vector2(0, -175);
export const POND = new THREE.Vector2(95, 55);
export const SPAWN = new THREE.Vector2(30, 120);
/** open glades in the jungle (no trees), where big animals like to stand */
export const GLADES = [{ x: -140, z: 40, r: 45 }, { x: -200, z: 160, r: 35 }, { x: -110, z: -60, r: 30 }, { x: 60, z: 20, r: 30 }];
const inGlade = (x: number, z: number) => GLADES.some(g => Math.hypot(x - g.x, z - g.z) < g.r);

// ---------- shape of the land ----------
const ss = THREE.MathUtils.smoothstep;
/** height of the ground (the sea is at 0) */
export function height(x: number, z: number): number {
  const d = Math.hypot(x, z);
  let h = 7 * (1 - ss(d, R * 0.72, R * 0.97)) - 5 * ss(d, R * 0.9, R * 1.15) + 0.6;
  h += (2.6 * Math.sin(x * 0.013 + 1.3) * Math.cos(z * 0.011 - 0.4) + 1.4 * Math.sin((x + z) * 0.027) + 0.6 * Math.cos(x * 0.06 - z * 0.045)) * (1 - ss(d, R * 0.75, R * 0.95));
  const dv = Math.hypot(x - VOLCANO.x, z - VOLCANO.y);
  h += 52 * Math.pow(Math.max(0, 1 - dv / 105), 1.7) - 14 * Math.pow(Math.max(0, 1 - dv / 16), 1.5);
  const dp = Math.hypot(x - POND.x, z - POND.y);
  // the pond: a real bowl of water (about 3 m deep in the middle, 30 m across) with gently sloping banks
  const k = 1 - ss(dp, 16, 62);
  h = h * (1 - k) + (-3.2 + dp * dp * 0.004) * k;
  return h;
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
  private t = 0;
  /** shared clock for the plants swaying in the wind */
  private sway = { value: 0 };

  constructor(quality: 'low' | 'medium' | 'high' = 'high', keepOut: { x: number; z: number; r: number }[] = []) {
    // ground
    const seg = quality === 'low' ? 160 : 240;
    const geo = new THREE.PlaneGeometry(R * 2.4, R * 2.4, seg, seg); geo.rotateX(-Math.PI / 2);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute, cols = new Float32Array(pos.count * 3), c = new THREE.Color();
    const sand = new THREE.Color('#f0d99a'), grassC = new THREE.Color('#7fc94f'), lushC = new THREE.Color('#62b041'), sunC = new THREE.Color('#a3d25c'), jungleC = new THREE.Color('#3f9a3e'), rockC = new THREE.Color('#8a7464'), ash = new THREE.Color('#5e524c'), mud = new THREE.Color('#9c8a5a'), lavaC = new THREE.Color('#ff6a1a');
    // a little map of the island for the grass: height, how grassy, how jungly
    const E = R * 2.4, N = seg + 1, map = new Uint16Array(N * N * 4);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i), h = height(x, z);
      pos.setY(i, h);
      const dv = Math.hypot(x - VOLCANO.x, z - VOLCANO.y), dp = Math.hypot(x - POND.x, z - POND.y);
      // meadow in patches: lush dark green, fresh green and sunny yellow-green, so far-off ground reads as grass too
      const pn = Math.sin(x * 0.045 + Math.sin(z * 0.03) * 2) * Math.cos(z * 0.05 - x * 0.012) + Math.sin((x - z) * 0.11) * 0.35 + Math.sin(x * 0.31 + z * 0.27) * 0.15;
      c.copy(grassC).lerp(pn > 0 ? lushC : sunC, Math.min(1, Math.abs(pn) * 0.9));
      c.lerp(jungleC, jungle(x, z));
      c.lerp(rockC, ss(h, 9, 18) * (1 - ss(dv, 60, 120))); c.lerp(ash, 1 - ss(dv, 18, 40));
      c.lerp(mud, (1 - ss(dp, 36, 46)) * ss(dp, 20, 30));
      c.lerp(sand, 1 - ss(h, 0.9, 2.2));
      // lava streaks running down the volcano
      const va = Math.atan2(z - VOLCANO.y, x - VOLCANO.x), streak = Math.pow(Math.max(0, Math.sin(va * 7 + Math.sin(dv * 0.08) * 0.6)), 24);
      c.lerp(lavaC, streak * (1 - ss(dv, 20, 75)) * ss(dv, 12, 18));
      const k = 0.93 + Math.sin(x * 1.7 + z * 2.3) * 0.04; cols.set([c.r * k, c.g * k, c.b * k], i * 3);
      const gi = Math.round((x / E + 0.5) * seg), gj = Math.round((z / E + 0.5) * seg);
      if (gi >= 0 && gi < N && gj >= 0 && gj < N) {
        const dens = ss(h, 1.0, 1.9) * ss(dv, 42, 75) * (1 - 0.7 * (1 - ss(dp, 38, 50))) * (1 - 0.35 * jungle(x, z)) * (1 - ss(h, 13, 20) * (1 - ss(dv, 60, 120)));
        map.set([THREE.DataUtils.toHalfFloat(h), THREE.DataUtils.toHalfFloat(dens), THREE.DataUtils.toHalfFloat(jungle(x, z)), 0], (gj * N + gi) * 4);
      }
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3)); geo.computeVertexNormals();
    const ground = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
    ground.receiveShadow = true; ground.name = 'ground'; this.group.add(ground);

    // sea and pond (one water sheet)
    // shallow water is clear turquoise, deep water is blue
    const wg = new THREE.PlaneGeometry(E, E, 120, 120).rotateX(-Math.PI / 2);
    const wp = wg.getAttribute('position'), wc = new Float32Array(wp.count * 4), shallow = new THREE.Color('#6fe6e0'), deep = new THREE.Color('#1f86cc');
    for (let i = 0; i < wp.count; i++) {
      const depth = -height(wp.getX(i), wp.getZ(i)), f = ss(depth, 0, 7);
      c.copy(shallow).lerp(deep, f); wc.set([c.r, c.g, c.b, depth < -0.6 ? 0 : 0.45 + 0.45 * f], i * 4);
    }
    wg.setAttribute('color', new THREE.BufferAttribute(wc, 4));
    this.water = new THREE.Mesh(wg, new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, roughness: 0.12, metalness: 0.1, depthWrite: false }));
    this.water.position.y = 0; this.water.renderOrder = 1; this.group.add(this.water);
    const ocean = new THREE.Mesh(new THREE.RingGeometry(E * 0.45, 4000, 64, 1).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#1f86cc', roughness: 0.15, metalness: 0.1 }));
    ocean.position.y = -0.03; this.group.add(ocean);
    const foam = new THREE.Mesh(new THREE.RingGeometry(R * 0.93, R * 0.99, 96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.25 }));
    foam.position.y = 0.05; this.group.add(foam);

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
    const scatter = (kind: string, geo: THREE.BufferGeometry, n: number, size: [number, number], where: (x: number, z: number, h: number) => number, o: { bend?: number; tree?: boolean; block?: boolean; colorize?: (m: THREE.InstancedMesh, i: number) => void; minH?: number; near?: number } = {}) => {
      const spots: Scatter['spots'] = [];
      for (let tries = 0; spots.length < n && tries < n * 30; tries++) {
        const a = r() * Math.PI * 2, d = Math.sqrt(r()) * R, x = Math.cos(a) * d, z = Math.sin(a) * d, h = height(x, z);
        if (h < (o.minH ?? 0.8) || r() > where(x, z, h)) continue;
        if (Math.hypot(x - SPAWN.x, z - SPAWN.y) < 6 && size[0] > 2) continue;
        if (size[0] > 4 && inGlade(x, z)) continue;
        if (size[1] > 1.5 && keepOut.some(k => Math.hypot(x - k.x, z - k.z) < k.r)) continue;
        spots.push({ x, z, s: size[0] + (size[1] - size[0]) * Math.pow(r(), 1.5), ry: r() * Math.PI * 2, tilt: (r() - 0.5) * 0.15 });
      }
      const mesh = new THREE.InstancedMesh(geo, mat(o.bend ?? 0), spots.length);
      const m = new THREE.Matrix4(), mats = new Float32Array(spots.length * 16);
      spots.forEach((s, i) => { m.compose(new THREE.Vector3(s.x, height(s.x, s.z) - 0.04 * s.s, s.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(s.tilt, s.ry, s.tilt * 0.5)), new THREE.Vector3(s.s, s.s, s.s)); m.toArray(mats, i * 16); });
      mesh.castShadow = size[1] > 3; mesh.receiveShadow = false; mesh.frustumCulled = false;
      if (o.colorize) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(spots.length * 3), 3);
      this.group.add(mesh);
      const base = o.near ?? 120;
      const sc: Scatter & { colorize?: typeof o.colorize } = { kind, mesh, spots, mats, near: sz => Math.max(base, sz * base * 0.15), hidden: new Set(), colorize: o.colorize };
      this.scatters.push(sc); if (o.tree) this.trees.push(sc); if (o.block) this.blockers.push(sc);
      return sc;
    };
    const nat = (k: NatureKind, fallback: keyof typeof SHAPES) => NATURE[k] ?? SHAPES[fallback]();
    const tint = (cols: string[]) => (m: THREE.InstancedMesh, i: number) => m.setColorAt(i, new THREE.Color(cols[i % cols.length]));
    const notVolcano = (x: number, z: number) => ss(Math.hypot(x - VOLCANO.x, z - VOLCANO.y), 60, 95);
    const dry = (x: number, z: number) => ss(Math.hypot(x - POND.x, z - POND.y), 34, 44);
    const beach = (h: number) => 1 - ss(h, 1.6, 2.8);
    const mul = quality === 'low' ? 0.5 : quality === 'medium' ? 0.75 : 1;
    scatter('palm', nat('chileanPalm', 'palm'), 380 * mul, [8, 15], (x, z, h) => (0.12 + jungle(x, z) * 0.8) * notVolcano(x, z) * dry(x, z) * (h < 2.2 ? 1.4 : 1), { bend: 0.025, tree: true, near: 420 });
    scatter('treefern', nat('treeFern', 'broadleaf'), 320 * mul, [4.5, 9], (x, z) => (0.05 + jungle(x, z) * 0.9) * notVolcano(x, z) * dry(x, z), { bend: 0.03, tree: true, near: 380 });
    scatter('beachpalm', nat('palmTree', 'palm'), 160 * mul, [4.5, 8], (_x, _z, h) => beach(h) * 0.9 + 0.03, { bend: 0.035, tree: true, minH: 0.7, near: 380 });
    scatter('cycad', nat('cycad', 'fern'), 420 * mul, [1.4, 3.6], (x, z) => (0.2 + jungle(x, z) * 0.6) * notVolcano(x, z), { bend: 0.04, near: 160 });
    scatter('fern', nat('fernClump', 'fern'), 1300 * mul, [0.45, 1.5], (x, z) => (0.15 + jungle(x, z)) * notVolcano(x, z), { bend: 0.08, near: 90 });
    scatter('bush', nat('tropicalFernBush', 'bush'), 600 * mul, [0.7, 2.2], (x, z) => (0.35 + jungle(x, z) * 0.45) * notVolcano(x, z), { bend: 0.06, near: 100 });
    scatter('flower', SHAPES.flower(), 2600 * mul, [0.35, 1.4], (x, z) => (1 - jungle(x, z) * 0.7) * notVolcano(x, z), { bend: 0.1, colorize: tint(['#ffffff', '#ff8fb5', '#ffd84a', '#9fd0ff', '#ff7a4a', '#c99bff']), near: 70 });
    scatter('rock', nat('basaltBoulder', 'rock'), 360 * mul, [0.5, 6.5], (x, z) => 0.4 + (1 - notVolcano(x, z)) * 1.5, { near: 220, block: true });
    scatter('mossrock', nat('fernCoveredBoulder', 'rock'), 160 * mul, [0.8, 3.5], (x, z) => (0.2 + jungle(x, z) * 0.8) * notVolcano(x, z), { near: 140 });
    scatter('beachgrass', nat('beachGrassTuft', 'grass'), 1100 * mul, [0.3, 0.9], (_x, _z, h) => beach(h), { bend: 0.15, minH: 0.6, near: 70 });
    scatter('mushroom', SHAPES.mushroom(), 700 * mul, [0.25, 1.1], (x, z) => 0.15 + jungle(x, z), { near: 60 });
    scatter('log', SHAPES.log(), 90 * mul, [0.6, 1.4], (x, z) => 0.2 + jungle(x, z), { near: 120 });
    scatter('nest', nat('dinosaurNest', 'rock'), 14, [0.45, 0.7], (x, z) => (inGlade(x, z) ? 1 : 0.02) * notVolcano(x, z), { near: 200 });

    // grass everywhere near him
    const mapTex = new THREE.DataTexture(map, N, N, THREE.RGBAFormat, THREE.HalfFloatType);
    mapTex.magFilter = THREE.LinearFilter; mapTex.minFilter = THREE.LinearFilter; mapTex.needsUpdate = true;
    const blades = quality === 'low' ? 12000 : quality === 'medium' ? 24000 : 40000;
    this.grass = new Grass(blades, mapTex, E, seg);
    this.farGrass = new Grass(Math.round(blades * 0.6), mapTex, E, seg, true);
    this.group.add(this.grass.mesh, this.farGrass.mesh);

    // a glowing lava lake in the crater
    const ch = height(VOLCANO.x, VOLCANO.y);
    this.lava = new THREE.Mesh(new THREE.CircleGeometry(9.5, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ff7a1a' }));
    this.lava.position.set(VOLCANO.x, ch + 3, VOLCANO.y); this.group.add(this.lava);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: softDot(), color: '#ff9a40', transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
    glow.scale.setScalar(60); glow.position.set(VOLCANO.x, ch + 12, VOLCANO.y); this.group.add(glow);

    // the volcano's friendly smoke
    const sn = 90, sp = new Float32Array(sn * 3);
    this.smoke = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(sp, 3)),
      new THREE.PointsMaterial({ color: '#e8e4e0', size: 34, transparent: true, opacity: 0.5, depthWrite: false, map: softDot() }));
    for (let i = 0; i < sn; i++) sp.set([VOLCANO.x, height(VOLCANO.x, VOLCANO.y) + i * 2.5, VOLCANO.y], i * 3);
    this.smoke.frustumCulled = false; this.group.add(this.smoke);
  }

  /** put the plants near (px,pz) into their meshes (only those in range, and not tucked away) */
  private refill(sc: World['scatters'][number], px: number, pz: number, size: number) {
    const r2 = sc.near(size) ** 2, m = sc.mesh, arr = m.instanceMatrix.array as Float32Array;
    let k = 0;
    const tmpC = new THREE.Color();
    for (let i = 0; i < sc.spots.length; i++) {
      const s = sc.spots[i], dx = s.x - px, dz = s.z - pz;
      if (dx * dx + dz * dz > r2 || sc.hidden.has(i)) continue;
      for (let j = 0; j < 16; j++) arr[k * 16 + j] = sc.mats[i * 16 + j];
      if (sc.colorize) { sc.colorize(m, i); m.getColorAt(i, tmpC); m.setColorAt(k, tmpC); }
      k++;
    }
    m.count = k; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true;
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
    this.sway.value = this.t;
    this.grass.update(this.t, px, py, pz, size);
    this.farGrass.update(this.t, px, py, pz, size);
    // bring the plants around him into view as he moves (and as he grows)
    const moved = Math.hypot(px - this.fillAt.x, pz - this.fillAt.z), grew = Math.abs(size - this.fillAt.y) / Math.max(0.01, this.fillAt.y);
    if (moved > Math.max(8, size * 3) || grew > 0.15) this.refillAll(px, pz, size);
    (this.lava.material as THREE.MeshBasicMaterial).color.setHSL(0.06 + Math.sin(this.t * 1.3) * 0.015, 1, 0.52 + Math.sin(this.t * 2.1) * 0.06);
    const p = this.smoke.geometry.getAttribute('position') as THREE.BufferAttribute, top = height(VOLCANO.x, VOLCANO.y) - 4;
    for (let i = 0; i < p.count; i++) {
      const k = ((this.t * 0.06 + i / p.count) % 1);
      p.setXYZ(i, VOLCANO.x + Math.sin(i * 3.1 + this.t * 0.3) * (4 + k * 30), top + k * 140, VOLCANO.y + Math.cos(i * 1.7) * (4 + k * 25) + k * 20);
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
