// The six cars from Road Dodger 3D (same author), rebuilt from their polygon data: flat-shaded faces, one
// colour per face group (paint, glass, tyres, lamps...). Real size: 4.25 m long, front towards +z.
import * as THREE from "three";

interface RdModel { v: number[]; f: number[]; n: number[]; g: number[]; s: number; size: number[]; min: number[] }
export const RD_NAMES = ["super", "wedge", "muscle", "hatch", "volt", "pickup"] as const;
export type RdName = (typeof RD_NAMES)[number];
let data: Record<string, RdModel> | null = null;

export async function loadRdCars() {
  try { data = await (await fetch(`${import.meta.env.BASE_URL}models/rd/cars.json`)).json(); } catch (e) { console.warn("[rd] cars", e); }
}
export const rdReady = () => !!data;

const FIXED: Record<number, number[]> = { 1: [36, 38, 44], 3: [26, 32, 42], 4: [22, 22, 24], 5: [150, 152, 158], 6: [255, 240, 205], 7: [255, 46, 40], 8: [16, 17, 20], 9: [26, 28, 32], 11: [118, 120, 126] };
const cache = new Map<string, THREE.BufferGeometry>();
const C = new THREE.Color();

/** indexed geometry with position/normal/color; paint as 0xRRGGBB */
export function rdGeometry(name: RdName, paint: number): THREE.BufferGeometry | null {
  const key = name + paint;
  if (cache.has(key)) return cache.get(key)!;
  const m = data?.[name];
  if (!m) return null;
  const P = m.v.map((x) => x / m.s);
  const pc = new THREE.Color(paint), dark = pc.clone().multiplyScalar(0.58);
  const pos: number[] = [], nor: number[] = [], col: number[] = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), nw = new THREE.Vector3(), t = new THREE.Vector3();
  let o = 0;
  for (let fi = 0; fi < m.n.length; fi++) {
    const k = m.n[fi], g = m.g[fi];
    // Newell normal of the polygon
    nw.set(0, 0, 0);
    for (let q = 0; q < k; q++) {
      const i = m.f[o + q] * 3, j = m.f[o + (q + 1) % k] * 3;
      nw.x += (P[i + 1] - P[j + 1]) * (P[i + 2] + P[j + 2]); nw.y += (P[i + 2] - P[j + 2]) * (P[i] + P[j]); nw.z += (P[i] - P[j]) * (P[i + 1] + P[j + 1]);
    }
    nw.normalize();
    if (g === 0 || g === 10) C.copy(pc); else if (g === 2) C.copy(dark);
    else { const f = FIXED[g] ?? FIXED[1]; C.setRGB(f[0] / 255, f[1] / 255, f[2] / 255, THREE.SRGBColorSpace); }
    for (let q = 1; q < k - 1; q++) {
      const ia = m.f[o] * 3, ib = m.f[o + q] * 3, ic = m.f[o + q + 1] * 3;
      a.set(P[ia], P[ia + 1], P[ia + 2]); b.set(P[ib], P[ib + 1], P[ib + 2]); c.set(P[ic], P[ic + 1], P[ic + 2]);
      t.subVectors(b, a).cross(c.clone().sub(a));
      const tri = t.dot(nw) < 0 ? [a, c, b] : [a, b, c];
      for (const p of tri) { pos.push(p.x, p.y - m.min[1], p.z); nor.push(nw.x, nw.y, nw.z); col.push(C.r, C.g, C.b); }
    }
    o += k;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex([...Array(pos.length / 3).keys()]);
  geo.computeBoundingBox(); geo.computeBoundingSphere();
  cache.set(key, geo);
  return geo;
}

let mat: THREE.MeshStandardMaterial | null = null;
/** a standalone mesh (drivable cars) */
export function rdObject(name: RdName, paint: number): THREE.Object3D | null {
  const g = rdGeometry(name, paint);
  if (!g) return null;
  mat ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.2 });
  const mesh = new THREE.Mesh(g, mat);
  const root = new THREE.Group(); root.add(mesh);
  return root;
}
