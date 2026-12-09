/*
  The island: hills, a jungle in the west, a meadow in the middle, a pond, a sandy beach all round,
  and a friendly smoking volcano in the north. The sea stops anyone from wandering off.
  Plants and rocks come in every size, so an ant walks through a grass jungle
  and a giant steps over the ferns.
*/
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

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
  h -= 6.5 * (1 - ss(dp, 18, 44));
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

export interface Scatter { kind: keyof typeof SHAPES; mesh: THREE.InstancedMesh; spots: { x: number; z: number; s: number; ry: number; tilt: number }[] }

export class World {
  group = new THREE.Group();
  water: THREE.Mesh;
  smoke: THREE.Points;
  trees: Scatter[] = [];
  private grass: THREE.InstancedMesh;
  private grassBase: Float32Array;
  private grassCenter = new THREE.Vector2(1e9, 1e9);
  private t = 0;

  constructor(quality: 'low' | 'medium' | 'high' = 'high', keepOut: { x: number; z: number; r: number }[] = []) {
    // ground
    const seg = quality === 'low' ? 160 : 240;
    const geo = new THREE.PlaneGeometry(R * 2.4, R * 2.4, seg, seg); geo.rotateX(-Math.PI / 2);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute, cols = new Float32Array(pos.count * 3), c = new THREE.Color();
    const sand = new THREE.Color('#f0d99a'), grassC = new THREE.Color('#78c850'), jungleC = new THREE.Color('#3f9a3e'), rockC = new THREE.Color('#8a7464'), ash = new THREE.Color('#5e524c'), mud = new THREE.Color('#9c8a5a');
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i), h = height(x, z);
      pos.setY(i, h);
      const dv = Math.hypot(x - VOLCANO.x, z - VOLCANO.y), dp = Math.hypot(x - POND.x, z - POND.y);
      c.copy(grassC).lerp(jungleC, jungle(x, z));
      c.lerp(rockC, ss(h, 9, 18) * (1 - ss(dv, 60, 120))); c.lerp(ash, 1 - ss(dv, 18, 40));
      c.lerp(mud, (1 - ss(dp, 36, 46)) * ss(dp, 20, 30));
      c.lerp(sand, 1 - ss(h, 0.9, 2.2));
      const k = 0.93 + Math.sin(x * 1.7 + z * 2.3) * 0.04; cols.set([c.r * k, c.g * k, c.b * k], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(cols, 3)); geo.computeVertexNormals();
    const ground = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }));
    ground.receiveShadow = true; ground.name = 'ground'; this.group.add(ground);

    // sea and pond (one water sheet)
    this.water = new THREE.Mesh(new THREE.CircleGeometry(4000, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#3ab7e0', transparent: true, opacity: 0.82, roughness: 0.15, metalness: 0.1 }));
    this.water.position.y = 0; this.group.add(this.water);
    const foam = new THREE.Mesh(new THREE.RingGeometry(R * 0.93, R * 0.99, 96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.25 }));
    foam.position.y = 0.05; this.group.add(foam);

    // plants and rocks
    const r = rng(42);
    const scatter = (kind: keyof typeof SHAPES, n: number, size: [number, number], where: (x: number, z: number, h: number) => number, colorize?: (m: THREE.InstancedMesh, i: number) => void) => {
      const spots: Scatter['spots'] = [];
      for (let tries = 0; spots.length < n && tries < n * 30; tries++) {
        const a = r() * Math.PI * 2, d = Math.sqrt(r()) * R, x = Math.cos(a) * d, z = Math.sin(a) * d, h = height(x, z);
        if (h < 0.8 || r() > where(x, z, h)) continue;
        if (Math.hypot(x - SPAWN.x, z - SPAWN.y) < 6 && size[0] > 2) continue;
        if (size[0] > 10 && inGlade(x, z)) continue;
        if (size[1] > 1.5 && keepOut.some(k => Math.hypot(x - k.x, z - k.z) < k.r)) continue;
        spots.push({ x, z, s: size[0] + (size[1] - size[0]) * Math.pow(r(), 1.5), ry: r() * Math.PI * 2, tilt: (r() - 0.5) * 0.15 });
      }
      const mesh = new THREE.InstancedMesh(SHAPES[kind](), new THREE.MeshLambertMaterial({ vertexColors: true }), spots.length);
      const m = new THREE.Matrix4();
      spots.forEach((s, i) => { m.compose(new THREE.Vector3(s.x, height(s.x, s.z) - 0.05 * s.s, s.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(s.tilt, s.ry, s.tilt * 0.5)), new THREE.Vector3(s.s, s.s, s.s)); mesh.setMatrixAt(i, m); colorize?.(mesh, i); });
      mesh.castShadow = size[1] > 3; mesh.receiveShadow = false;
      this.group.add(mesh);
      const sc = { kind, mesh, spots }; if (kind === 'palm' || kind === 'broadleaf') this.trees.push(sc);
      return sc;
    };
    const tint = (cols: string[]) => (m: THREE.InstancedMesh, i: number) => m.setColorAt(i, new THREE.Color(cols[i % cols.length]));
    const notVolcano = (x: number, z: number) => ss(Math.hypot(x - VOLCANO.x, z - VOLCANO.y), 60, 95);
    const dry = (x: number, z: number) => ss(Math.hypot(x - POND.x, z - POND.y), 44, 52);
    const mul = quality === 'low' ? 0.5 : quality === 'medium' ? 0.75 : 1;
    scatter('palm', 420 * mul, [10, 20], (x, z, h) => (0.12 + jungle(x, z) * 0.9) * notVolcano(x, z) * dry(x, z) * (h < 2.2 ? 1.4 : 1));
    scatter('broadleaf', 300 * mul, [8, 17], (x, z) => (0.06 + jungle(x, z) * 0.7) * notVolcano(x, z) * dry(x, z));
    scatter('fern', 1400 * mul, [1.8, 5], (x, z) => (0.15 + jungle(x, z)) * notVolcano(x, z));
    scatter('bush', 500 * mul, [1.8, 3.8], (x, z) => (0.4 + jungle(x, z) * 0.4) * notVolcano(x, z));
    scatter('flower', 2600 * mul, [0.35, 1.4], (x, z) => (1 - jungle(x, z) * 0.7) * notVolcano(x, z), tint(['#ffffff', '#ff8fb5', '#ffd84a', '#9fd0ff', '#ff7a4a', '#c99bff']));
    scatter('rock', 380 * mul, [0.8, 9], (x, z) => 0.4 + (1 - notVolcano(x, z)) * 1.5);
    scatter('mushroom', 700 * mul, [0.25, 1.1], (x, z) => 0.15 + jungle(x, z));
    scatter('log', 90 * mul, [0.6, 1.4], (x, z) => 0.2 + jungle(x, z));

    // grass that follows you around (only matters while you're small)
    const gn = quality === 'low' ? 900 : 1800;
    this.grass = new THREE.InstancedMesh(SHAPES.grass(), new THREE.MeshLambertMaterial({ vertexColors: true }), gn);
    this.grassBase = new Float32Array(gn * 3);
    for (let i = 0; i < gn; i++) this.grassBase.set([r() * 40, r() * 40, 0.3 + Math.pow(r(), 2) * 1.1], i * 3);
    this.grass.frustumCulled = false; this.group.add(this.grass);

    // the volcano's friendly smoke
    const sn = 60, sp = new Float32Array(sn * 3);
    this.smoke = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(sp, 3)),
      new THREE.PointsMaterial({ color: '#f2f2f2', size: 26, transparent: true, opacity: 0.55, depthWrite: false, map: softDot() }));
    for (let i = 0; i < sn; i++) sp.set([VOLCANO.x, height(VOLCANO.x, VOLCANO.y) + i * 2.5, VOLCANO.y], i * 3);
    this.smoke.frustumCulled = false; this.group.add(this.smoke);
  }

  private hidden = new Map<THREE.InstancedMesh, Set<number>>();
  private orig = new Map<THREE.InstancedMesh, Float32Array>();
  /** tuck away the trees standing between the camera and him, so he's never lost behind one */
  clearView(cx: number, cz: number, px: number, pz: number, size: number): THREE.Vector3[] {
    const knocked: THREE.Vector3[] = [];
    const m = new THREE.Matrix4(), zero = new THREE.Matrix4().makeScale(0, 0, 0);
    const dx = px - cx, dz = pz - cz, L2 = dx * dx + dz * dz || 1;
    for (const sc of this.trees) {
      let orig = this.orig.get(sc.mesh);
      if (!orig) { orig = sc.mesh.instanceMatrix.array.slice() as Float32Array; this.orig.set(sc.mesh, orig); }
      const was = this.hidden.get(sc.mesh) ?? new Set<number>(), now = new Set<number>();
      sc.spots.forEach((s, i) => {
        // a giant knocks over the trees he walks into
        const near = Math.hypot(s.x - px, s.z - pz);
        if (size > 10 && near < size * 0.35 + s.s * 0.15) { now.add(i); if (!was.has(i)) knocked.push(new THREE.Vector3(s.x, height(s.x, s.z) + s.s * 0.6, s.z)); return; }
        const t = THREE.MathUtils.clamp(((s.x - cx) * dx + (s.z - cz) * dz) / L2, 0, 1);
        if (t >= 1) return;
        const qx = cx + dx * t - s.x, qz = cz + dz * t - s.z;
        // the crown is wide (about half its height), and he needs a little room around him too
        if (qx * qx + qz * qz < (s.s * 0.45 + size * 0.5) ** 2 && Math.hypot(s.x - px, s.z - pz) > size * 0.2) now.add(i);
      });
      let dirty = false;
      for (const i of now) if (!was.has(i)) { sc.mesh.setMatrixAt(i, zero); dirty = true; }
      for (const i of was) if (!now.has(i)) { m.fromArray(orig, i * 16); sc.mesh.setMatrixAt(i, m); dirty = true; }
      if (dirty) sc.mesh.instanceMatrix.needsUpdate = true;
      this.hidden.set(sc.mesh, now);
    }
    return knocked;
  }

  /** move the grass patch to the player, and animate water and smoke */
  update(dt: number, px: number, pz: number, size: number) {
    this.t += dt;
    this.grass.visible = size < 8;
    if (this.grass.visible && Math.hypot(px - this.grassCenter.x, pz - this.grassCenter.y) > 1) {
      this.grassCenter.set(px, pz);
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), T = 40;
      for (let i = 0; i < this.grass.count; i++) {
        const ox = this.grassBase[i * 3], oz = this.grassBase[i * 3 + 1], s = this.grassBase[i * 3 + 2];
        const x = ox + T * Math.round((px - ox) / T), z = oz + T * Math.round((pz - oz) / T), h = height(x, z);
        const hide = h < 0.9 || jungle(x, z) > 0.98 ? 0.001 : 1;
        q.setFromAxisAngle(UP, ox * 7.1);
        m.compose(new THREE.Vector3(x, h - 0.03, z), q, new THREE.Vector3(s, s * hide, s)); this.grass.setMatrixAt(i, m);
      }
      this.grass.instanceMatrix.needsUpdate = true;
    }
    const p = this.smoke.geometry.getAttribute('position') as THREE.BufferAttribute, top = height(VOLCANO.x, VOLCANO.y) - 4;
    for (let i = 0; i < p.count; i++) {
      const k = ((this.t * 0.06 + i / p.count) % 1);
      p.setXYZ(i, VOLCANO.x + Math.sin(i * 3.1 + this.t * 0.3) * (4 + k * 30), top + k * 140, VOLCANO.y + Math.cos(i * 1.7) * (4 + k * 25) + k * 20);
    }
    p.needsUpdate = true;
    (this.water.material as THREE.MeshStandardMaterial).color.setHSL(0.54, 0.7, 0.55 + Math.sin(this.t * 0.5) * 0.015);
  }
}
const UP = new THREE.Vector3(0, 1, 0);
let dot: THREE.Texture | null = null;
export function softDot() {
  if (dot) return dot;
  const cv = document.createElement('canvas'); cv.width = cv.height = 64; const x = cv.getContext('2d')!;
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return (dot = new THREE.CanvasTexture(cv));
}
