// 3D facade detail on the buildings around you: stone window surrounds (jambs, lintel, sill), a cornice under
// the roof line and wrought-iron balconies, placed exactly on the windows the building shader paints (same
// grid, same per-building layout from its seed). Two instanced meshes, rebuilt as you move.
import { collapsed, gutted, ruin } from "./ruin";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Building, ChunkData } from "./cityGen";
import { SETTINGS } from "../core/settings";
import { heightAt } from "./heightmap";
import { stone } from "./materials";
import { isWing } from "./praca";
import { ShopFronts } from "./shopfront";
import { lampField } from "./lampfield";

// [box instances, railing instances, radius m] per graphics preset
const BUDGET: Record<string, [number, number, number]> = {
  potato: [0, 0, 0], low: [6000, 900, 45], medium: [18000, 2500, 65], high: [36000, 4500, 85],
  ultra: [56000, 7000, 115], ultimate: [80000, 9000, 150],
};
const TRIM = new THREE.Color(0xcfc6b2), IRON = new THREE.Color(0x1e2225);
// Lisbon shutter and door colours: bottle green, oxblood, brown, faded blue, white
const SHUTTER = [0x2f5a3a, 0x6b2a22, 0x5a3b26, 0x4d6c86, 0xe8e4da].map((c) => new THREE.Color(c));
const DOOR = [0x3b2618, 0x5a3b26, 0x22402c, 0x2a2f38, 0x6b2a22].map((c) => new THREE.Color(c));
const BLIND = new THREE.Color(0xf2f0ea);
const AWNING = [0xb23a2e, 0x2d5f8a, 0x2f6b45, 0xc99a2e].map((c) => new THREE.Color(c));
const fract = (x: number) => x - Math.floor(x);
const hash = (a: number, b: number) => fract(Math.sin(a * 127.1 + b * 311.7) * 43758.5453);

/** a box with its back face left off (it sits against the wall), centred, unit size */
function trimBox() {
  const g = new THREE.BoxGeometry(1, 1, 1);
  const idx = g.index!.array as Uint16Array, keep: number[] = [];
  // BoxGeometry face order: +x, -x, +y, -y, +z, -z; the back (-z) is the last 6 indices
  for (let i = 0; i < idx.length - 6; i++) keep.push(idx[i]);
  g.setIndex(keep);
  return g;
}
/** a casement window in face space (unit size): two leaves, each with glazing bars, and a fanlight above */
function sashGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  const bar = (x: number, y: number, sx: number, sy: number, z = 1) => { const b = trimBox(); b.scale(sx, sy, z); b.translate(x, y, z / 2); parts.push(b); };
  for (const x of [-0.465, 0.465]) bar(x, 0, 0.07, 1);
  bar(0, 0.475, 0.9, 0.05); bar(0, -0.465, 0.9, 0.07); bar(0, 0.25, 0.9, 0.05); // head, foot, transom
  bar(0, -0.11, 0.1, 0.72, 1.25); // where the leaves meet
  for (const x of [-0.24, 0.24]) { bar(x, 0.36, 0.022, 0.2, 0.6); for (const y of [0.02, -0.21]) bar(x, y, 0.4, 0.018, 0.6); }
  return mergeGeometries(parts)!;
}
const LAUNDRY = [0xe8e6e0, 0xd9dde4, 0x5f7fa8, 0xb2453c, 0xe3c65a, 0x3c4a63, 0x9fc0b0, 0xd98f9c, 0x2b2b30].map((c) => new THREE.Color(c));
const PIPE = [0x6f7478, 0x4a4037, 0x8b8f86].map((c) => new THREE.Color(c)), AC = new THREE.Color(0xd9dbd8), DARK = new THREE.Color(0x24272a), PANE = new THREE.Color(0x0c1013), CLAY = new THREE.Color(0x9a4f33);
const WINDOW = [0xf0eee6, 0xf0eee6, 0x2f4f3a, 0x5a3b26, 0xe4e0d2].map((c) => new THREE.Color(c));

/** railing in face space: x across (-0.5..0.5), y up (0..1), z out from the wall (0..1) */
function railGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  const bar = (x: number, y: number, z: number, sx: number, sy: number, sz: number) => { const b = new THREE.BoxGeometry(sx, sy, sz); b.translate(x, y, z); parts.push(b); };
  bar(0, 1, 1, 1, 0.05, 0.05); bar(-0.5, 1, 0.5, 0.05, 0.05, 1); bar(0.5, 1, 0.5, 0.05, 0.05, 1); // hand rails
  bar(0, 0.12, 1, 1, 0.03, 0.03);
  // balusters: three-sided and open-ended, since nobody can count the faces of a finger-wide bar
  const rod = (x: number, z: number) => { const b = new THREE.CylinderGeometry(0.014, 0.014, 1, 3, 1, true); b.translate(x, 0.5, z); parts.push(b); };
  for (let i = 0; i <= 12; i++) rod(-0.5 + i / 12, 1);
  for (let i = 1; i < 4; i++) { rod(-0.5, i / 4); rod(0.5, i / 4); }
  const g = mergeGeometries(parts)!;
  return g;
}

/** a panelled front door (unit size): two leaves, raised panels, a glazed fanlight, a knocker */
function doorGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  const bar = (x: number, y: number, sx: number, sy: number, z: number) => { const b = trimBox(); b.scale(sx, sy, z); b.translate(x, y, z / 2); parts.push(b); };
  bar(0, 0.4, 1, 0.8, 0.45);
  for (const s of [-1, 1]) { for (const [y, h] of [[0.12, 0.14], [0.36, 0.24], [0.63, 0.22]]) { bar(s * 0.25, y, 0.36, h, 0.7); bar(s * 0.25, y, 0.24, h - 0.06, 1); } bar(s * 0.48, 0.5, 0.05, 1, 1); bar(s * 0.17, 0.88, 0.03, 0.18, 0.7); }
  bar(0, 0.4, 0.035, 0.8, 1.1); bar(0, 0.79, 1, 0.045, 1.1); bar(0, 0.985, 1, 0.035, 1); bar(0.07, 0.45, 0.045, 0.02, 1.9);
  return mergeGeometries(parts)!;
}
/** how far out (m) the 3D ground floors reach: the wall shader leaves its painted ones out up to there */
export const facadeDetail = { value: 0 };

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);

/** the doors you can really walk through: no painted-on shop fronts next to them */
export const doors: { x: number; z: number }[] = [];
export class Facades {
  trim: THREE.InstancedMesh; rail: THREE.InstancedMesh; sash: THREE.InstancedMesh; door: THREE.InstancedMesh; private nd = 0; private busy: [number, number, number][] = [];
  shops: ShopFronts;
  private ns = 0; private nt = 0; private nr = 0; private last = { x: 1e9, z: 1e9 };
  private chunks: ChunkData[] = []; private around: Building[] = [];
  private budget: [number, number, number];
  constructor(scene: THREE.Scene, shadows: boolean) {
    this.budget = BUDGET[SETTINGS.preset] ?? BUDGET.high;
    const [nt, nr] = this.budget;
    this.trim = new THREE.InstancedMesh(trimBox(), stone(new THREE.MeshStandardMaterial({ roughness: 0.8 }), 0.6), Math.max(1, nt));
    this.rail = new THREE.InstancedMesh(railGeometry(), new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.5, color: IRON }), Math.max(1, nr));
    this.sash = new THREE.InstancedMesh(sashGeometry(), new THREE.MeshStandardMaterial({ roughness: 0.55 }), Math.max(1, nt / 14 | 0));
    this.sash.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, nt / 14 | 0) * 3), 3);
    this.door = new THREE.InstancedMesh(doorGeometry(), new THREE.MeshStandardMaterial({ roughness: 0.5 }), Math.max(1, nt / 60 | 0));
    this.door.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, nt / 60 | 0) * 3), 3);
    facadeDetail.value = this.budget[2] * 0.7;
    for (const m of [this.trim, this.rail, this.sash, this.door]) { m.count = 0; m.frustumCulled = false; m.matrixAutoUpdate = false; m.castShadow = shadows; m.receiveShadow = true; scene.add(m); }
    this.sash.castShadow = this.door.castShadow = false;
    this.shops = new ShopFronts(scene, Math.max(1, nt / 120 | 0), shadows);
    this.trim.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, nt) * 3), 3);
  }

  setChunks(near: ChunkData[]) { this.chunks = near; this.last.x = 1e9; }

  again() { this.last.x = 1e9; }
  /** rebuild around (x, z) once you've moved far enough */
  update(x: number, z: number) {
    const R = this.budget[2];
    if (!R || Math.hypot(x - this.last.x, z - this.last.z) < R * 0.3) return;
    this.last.x = x; this.last.z = z;
    const list: [Building, number][] = []; this.around.length = 0;
    for (const c of this.chunks) for (const b of c.buildings) {
      if (ruin.on && collapsed(b) > 0) continue;
      if (Math.abs(b.x - x) < R + 60 && Math.abs(b.z - z) < R + 60) this.around.push(b);
      if (b.model || !(b.style <= 2 || b.style >= 6) || b.h < 6) continue;
      const d = Math.hypot(b.x - x, b.z - z) - Math.max(b.w, b.d) / 2;
      if (d < R) list.push([b, d]);
    }
    list.sort((a, b) => a[1] - b[1]);
    this.fronts = []; this.papers = [];
    this.nt = 0; this.nr = 0; this.ns = 0; this.nd = 0; this.shops.begin();
    for (const [b] of list) { if (!this.building(b)) break; }
    this.version++;
    this.shops.end(); lampField.set("shops", this.shops.glow); this.door.count = this.nd; this.door.instanceMatrix.needsUpdate = true; this.door.instanceColor!.needsUpdate = true;
    this.trim.count = this.nt; this.rail.count = this.nr; this.sash.count = this.ns; this.sash.instanceMatrix.needsUpdate = true; this.sash.instanceColor!.needsUpdate = true;
    this.trim.instanceMatrix.needsUpdate = true; this.trim.instanceColor!.needsUpdate = true; this.rail.instanceMatrix.needsUpdate = true;
  }

  /** shop fronts round you, and bare stretches of wall where posters and paint end up */
  fronts: { x: number; y: number; z: number; yaw: number; seed: number }[] = [];
  papers: { x: number; y: number; z: number; yaw: number; w: number; seed: number }[] = [];
  version = 0;
  /** a box in face space: across u, up y (from the building's base), out from the wall `out`, size sx × sy × sz */
  private box(b: Building, a: number, D: number, u: number, y: number, sx: number, sy: number, sz: number, out = 0, col = TRIM) {
    if (this.nt >= this.trim.instanceMatrix.count) return false;
    const t = b.rot + a, c = Math.cos(t), s = Math.sin(t), lz = D + out + sz / 2;
    P.set(b.x + u * c + lz * s, b.y0 + y, b.z - u * s + lz * c);
    Q.setFromAxisAngle(Y, t); S.set(sx, sy, sz);
    M.compose(P, Q, S);
    this.trim.setMatrixAt(this.nt, M); this.trim.setColorAt(this.nt, col);
    this.nt++;
    return true;
  }
  private balcony(b: Building, a: number, D: number, u: number, y: number, w: number, depth: number) {
    if (this.nr >= this.rail.instanceMatrix.count) return;
    this.box(b, a, D, u, y - 0.07, w, 0.14, depth);
    const t = b.rot + a, c = Math.cos(t), s = Math.sin(t);
    P.set(b.x + u * c + D * s, b.y0 + y, b.z - u * s + D * c);
    Q.setFromAxisAngle(Y, t); S.set(w, 1.0, depth);
    M.compose(P, Q, S);
    this.rail.setMatrixAt(this.nr++, M);
  }

  private window(b: Building, a: number, D: number, u: number, y: number, w: number, h: number, col: THREE.Color) {
    if (this.ns >= this.sash.instanceMatrix.count) return;
    const t = b.rot + a, c = Math.cos(t), s = Math.sin(t), lz = D + 0.005;
    P.set(b.x + u * c + lz * s, b.y0 + y, b.z - u * s + lz * c);
    Q.setFromAxisAngle(Y, t); S.set(w, h, 0.055); M.compose(P, Q, S);
    this.sash.setMatrixAt(this.ns, M); this.sash.setColorAt(this.ns++, col);
  }

  /** what gathers on a house over the years: rain pipes, air-conditioning, washing, chimneys, a parapet */
  private lived(b: Building, a: number, D: number, half: number, f: number) {
    const col = PIPE[Math.floor(hash(b.seed, 21) * PIPE.length)], h = b.h - 0.5;
    if (hash(b.seed, f + 31) < 0.75) {
      const u = (hash(b.seed, f) < 0.5 ? -1 : 1) * (half - 0.16); if (this.covered(b, a, D, u) < 2) {
      this.box(b, a, D, u, h / 2, 0.1, h, 0.1, 0.04, col);
      for (let y = 2; y < h; y += 3) this.box(b, a, D, u, y, 0.16, 0.06, 0.15, 0, col);
      this.box(b, a, D, u, h - 0.1, 0.26, 0.26, 0.2, 0.02, col); }
    }
    if (!b.roof) { this.box(b, a, D, 0, b.h + 0.42, half * 2, 0.84, 0.16, -0.16); this.box(b, a, D, 0, b.h + 0.88, half * 2 + 0.1, 0.1, 0.28, -0.2); }
    if (f < 2) for (let k = 0; k < 2; k++) if (hash(b.seed * 5 + f, k + 41) < 0.6) {
      const u = (hash(b.seed + k, f + 51) - 0.5) * half * 1.3, top = b.roof ? b.h + b.roof * 0.55 : b.h, out = -D * (0.55 + 0.3 * hash(k, b.seed));
      this.box(b, a, D, u, top + 0.8, 0.95, 1.9, 0.5, out); this.box(b, a, D, u, top + 1.8, 1.15, 0.14, 0.7, out - 0.1, CLAY);
      for (const s of [-0.25, 0.25]) this.box(b, a, D, u + s, top + 2.05, 0.22, 0.4, 0.22, out + 0.14, CLAY);
      if (k) { this.box(b, a, D, u + 1.2, top + 1.6, 0.04, 3.2, 0.04, out, DARK); for (const y of [2.5, 2.8, 3.1]) this.box(b, a, D, u + 1.2, top + y, 0.9 - (y - 2.5), 0.025, 0.025, out, DARK); }
    }
  }

  /** street level: front doors with deep stone frames, and shop fronts with awnings */
  private groundFloor(b: Building, a: number, D: number, half: number, f: number) {
    const dead = gutted(b);
    const cw = 3.1, k0 = Math.floor(half / cw - 0.5); this.busy.length = 0;
    for (let k = -k0; k <= k0; k++) {
      const u = k * cw, r = hash(b.seed * 7 + f, k + 11);
      if (Math.abs(u) > half - 1.4 || this.covered(b, a, D, u) > 3) continue;
      const t = b.rot + a, c = Math.cos(t), s = Math.sin(t);
      const y = Math.max(0, heightAt(b.x + u * c + D * s, b.z - u * s + D * c) - b.y0);
      if (y > 4.5) continue; // the wall's foot is buried on this slope
      if (r > 0.66 || (r >= 0.3 && (b.style > 2 || y > 3))) { // a ground-floor window behind iron bars
        const lay = Math.abs(hash(b.seed, 77)) < 0.5 ? 1.15 : 0.95;
        for (const e of [-1, 1]) this.box(b, a, D, u + e * (lay / 2 + 0.07), y + 1.95, 0.14, 1.64, 0.2);
        this.box(b, a, D, u, y + 2.8, lay + 0.42, 0.2, 0.26); this.box(b, a, D, u, y + 1.1, lay + 0.34, 0.12, 0.24);
        this.box(b, a, D, u, y + 1.95, lay, 1.6, 0.03, 0, hash(k, b.seed + f) < 0.35 ? BLIND : PANE); this.window(b, a, D + 0.02, u, y + 1.95, lay, 1.6, WINDOW[Math.floor(hash(b.seed, 15) * WINDOW.length)]);
        if (hash(b.seed, 78) < 0.6) this.bars(b, a, D + 0.08, u, y + 1.16, lay, 1.58);
        this.busy.push([u - lay / 2 - 0.3, u + lay / 2 + 0.3, y + 3]);
        continue;
      }
      this.busy.push([u - 1.45, u + 1.45, y + 3.7]);
      if (doors.length && doors.some((q) => Math.abs(q.x - (b.x + u * c + D * s)) < 5 && Math.abs(q.z - (b.z - u * s + D * c)) < 5)) continue; // a real shop is here
      if (r < 0.3) {
        // front door: stone surround, a panelled door set back, a step
        const sd0 = hash(k + 3, b.seed * 5), dw = 1.15 + hash(b.seed, k) * 0.4, dh = 2.5 + hash(k, b.seed) * 0.5, col = DOOR[Math.floor(hash(b.seed * 3, k) * DOOR.length)];
        this.box(b, a, D, u - dw / 2 - 0.12, y + dh / 2, 0.24, dh + 0.1, 0.3);
        this.box(b, a, D, u + dw / 2 + 0.12, y + dh / 2, 0.24, dh + 0.1, 0.3);
        this.box(b, a, D, u, y + dh + 0.16, dw + 0.7, 0.3, 0.36);
        this.box(b, a, D, u, y + dh / 2, dw, dh, 0.02, 0, PANE); if (!dead || sd0 < 0.35) this.frontDoor(b, a, D, u, y + 0.1, dw, dh - 0.1, col);
        this.box(b, a, D, u, y + 0.08, dw + 0.8, 0.16, 0.55);               // step
      } else if (b.style <= 2) {
        // a shop you can look into, with its name board and (often) an awning
        const lx = u * c + D * s, lz = -u * s + D * c, sd = hash(b.seed * 11 + k, f + 9);
        for (const e of [-1, 1]) this.box(b, a, D, u + e * 1.3, y + 1.3, 0.2, 2.7, 0.16);
        this.fronts.push({ x: b.x + lx, y: b.y0 + y, z: b.z + lz, yaw: t, seed: sd });
        this.shops.add(b.x + lx, b.y0 + y, b.z + lz, t, sd, dead ? "gutted" : hash(sd, k) < 0.6 ? AWNING[Math.floor(hash(b.seed, f + 9) * AWNING.length)] : null);
      }
    }
    // bare wall between the doors
    if (this.papers.length < 400) {
      const e = [...this.busy].sort((p, q) => p[0] - q[0]); let from = -half + 0.5;
      for (let i = 0; i <= e.length; i++) {
        const to = i < e.length ? e[i][0] : half - 0.5, w = to - from;
        if (w > 0.8) for (let u = from + Math.min(w / 2, 1.6), n = 0; u < to - 0.35 && n < 12; u += 3.2, n++) {
          if (this.covered(b, a, D, u) > 1) continue;
          const t = b.rot + a, c = Math.cos(t), S1 = Math.sin(t), x = b.x + u * c + D * S1, z = b.z - u * S1 + D * c, y = Math.max(b.y0, heightAt(x, z));
          this.papers.push({ x, y, z, yaw: t, w: Math.min(3.2, w), seed: hash(b.seed * 13 + f, n + i * 7) });
        }
        if (i < e.length) from = Math.max(from, e[i][1]);
      }
    }
  }

  private place(I: THREE.InstancedMesh, i: number, b: Building, a: number, D: number, u: number, y: number, w: number, h: number, d: number) {
    const t = b.rot + a, c = Math.cos(t), s = Math.sin(t);
    P.set(b.x + u * c + D * s, b.y0 + y, b.z - u * s + D * c); Q.setFromAxisAngle(Y, t); I.setMatrixAt(i, M.compose(P, Q, S.set(w, h, d)));
  }
  private frontDoor(b: Building, a: number, D: number, u: number, y: number, w: number, h: number, col: THREE.Color) {
    if (this.nd >= this.door.instanceMatrix.count) return;
    this.place(this.door, this.nd, b, a, D + 0.01, u, y, w, h, 0.09); this.door.setColorAt(this.nd++, col);
  }
  private bars(b: Building, a: number, D: number, u: number, y: number, w: number, h: number) {
    if (this.nr < this.rail.instanceMatrix.count) this.place(this.rail, this.nr++, b, a, D, u, y, w, h, 0.12);
  }

  private near: Building[] = [];
  /** houses that touch this one: their walls hide parts of its faces */
  private neighbours(b: Building) {
    this.near.length = 0; const r = Math.hypot(b.w, b.d) / 2 + 0.6;
    for (const o of this.around) { if (o === b) continue; const q = r + Math.hypot(o.w, o.d) / 2, dx = o.x - b.x, dz = o.z - b.z; if (dx * dx + dz * dz < q * q) this.near.push(o); }
  }
  /** how high (above this house's foot) another house covers the wall at u; 0 = open air */
  private covered(b: Building, a: number, D: number, u: number) {
    const t = b.rot + a, c = Math.cos(t), s = Math.sin(t), x = b.x + u * c + (D + 0.45) * s, z = b.z - u * s + (D + 0.45) * c; let h = 0;
    for (const o of this.near) { const oc = Math.cos(o.rot), os = Math.sin(o.rot), dx = x - o.x, dz = z - o.z; if (Math.abs(dx * oc - dz * os) < o.w / 2 && Math.abs(dx * os + dz * oc) < o.d / 2) h = Math.max(h, o.y0 + o.h - b.y0); }
    return h;
  }

  /** false once the budget is spent */
  private building(b: Building) {
    const cap = this.trim.instanceMatrix.count;
    if (this.nt > cap - 40) return false;
    // the same window layout as the facade shader
    let lay = Math.floor(fract(b.seed * 7.13) * 4);
    if (b.style > 5.5) lay = b.style > 6.5 ? 2 : 3;
    const fh = 3.3, cw = 3.1;
    const wr = lay === 1 ? [0.3, 0.7, 0.05, 0.86] : lay === 2 ? [0.03, 0.97, 0.3, 0.72] : lay === 3 ? [0.22, 0.78, 0.2, 0.8] : [0.27, 0.73, 0.18, 0.78];
    const oldTown = b.style <= 2;
    const balconyRows = oldTown && lay === 0 && hash(b.seed, 1) < 0.55;
    this.neighbours(b);
    for (let f = 0; f < 4; f++) {
      const a = f * Math.PI / 2;
      const half = f % 2 === 0 ? b.w / 2 : b.d / 2, D = f % 2 === 0 ? b.d / 2 : b.w / 2;
      if (half < 1.6) continue;
      // a wall shared with the house next door has nothing on it
      if ([-0.8, -0.4, 0, 0.4, 0.8].every((k) => this.covered(b, a, D, k * half) > b.h - 1)) continue;
      // cornice under the roof line
      if (oldTown) this.box(b, a, D, 0, b.h - 0.28, half * 2 + 0.3, 0.32, 0.3);
      const wing = isWing(b.x, b.z, b.w, b.d);
      this.busy.length = 0;
      if (b.h > 7 && half > 2.4 && !wing) this.groundFloor(b, a, D, half, f);
      this.lived(b, a, D, half, f);
      for (let r = 0; ; r++) {
        const yTop = b.h - (0.5 + (r + wr[2]) * fh), yBot = b.h - (0.5 + (r + wr[3]) * fh);
        if (yBot < 4.2) break;
        const wh = yTop - yBot;
        if (lay === 2) { this.box(b, a, D, 0, yBot - 0.05, half * 2 - 0.2, 0.12, 0.16); continue; } // ribbon windows: one long sill
        const centres: number[] = [], ww = lay === 3 ? (wr[1] - wr[0]) * cw / 2 : (wr[1] - wr[0]) * cw;
        const k0 = Math.ceil(half / cw) + 1;
        for (let k = -k0; k <= k0; k++) {
          if (lay === 3) { centres.push((k + 0.25) * cw, (k + 0.75) * cw); } else centres.push((k + 0.5) * cw);
        }
        const rowBalcony = lay === 1 ? hash(b.seed, r + 7) < 0.8 : balconyRows && (r === Math.floor(hash(b.seed, 3) * 2) || hash(b.seed + f, r) < 0.25);
        for (const u of centres) {
          if (this.near.length && this.covered(b, a, D, u) > yBot + 0.5) continue;
          if (Math.abs(u) + ww / 2 > half - 0.35 || this.busy.some((q) => u + ww / 2 + 0.2 > q[0] && u - ww / 2 - 0.2 < q[1] && yBot < q[2])) continue;
          if (this.nt > cap - 8) return false;
          const yc = (yTop + yBot) / 2;
          // deep reveals: the frame stands 0.2 m proud, so the glass reads as set back into the wall
          this.box(b, a, D, u - ww / 2 - 0.07, yc, 0.14, wh + 0.04, 0.2);    // jambs
          this.box(b, a, D, u + ww / 2 + 0.07, yc, 0.14, wh + 0.04, 0.2);
          this.box(b, a, D, u, yTop + 0.1, ww + 0.46, 0.2, 0.26);            // lintel
          // shutters: some closed, some folded open against the wall, the rest just glass
          const sh = hash(b.seed * 13 + f * 3 + r, u), col = SHUTTER[wing ? 0 : Math.floor(hash(b.seed, 5) * SHUTTER.length)];
          if (oldTown && sh < 0.22) this.box(b, a, D, u, yc, ww, wh, 0.12, 0, col);
          else if (oldTown && sh < 0.5) { this.box(b, a, D, u - ww * 0.75 - 0.16, yc, ww / 2, wh, 0.05, 0, col); this.box(b, a, D, u + ww * 0.75 + 0.16, yc, ww / 2, wh, 0.05, 0, col); }
          if (!(oldTown && sh < 0.22)) this.window(b, a, D, u, yc, ww, wh, WINDOW[Math.floor(hash(b.seed, 15) * WINDOW.length)]);
          if (oldTown && sh < 0.5) { /* shutters did it */ }
          else if (sh < 0.7) { const bh = wh * (0.15 + hash(u, b.seed + r) * 0.6); this.box(b, a, D, u, yTop - bh / 2, ww - 0.02, bh, 0.09, 0, BLIND); } // a roller blind part way down
          const pr = hash(b.seed * 3 + r * 1.7 + f, u * 1.3);
          if (wing) { /* the ministries keep their fronts tidy */ }
          else if (pr < 0.09) { // an air conditioner bolted under the window
            this.box(b, a, D, u + ww * 0.5 + 0.5, yBot - 0.45, 0.8, 0.56, 0.3, 0.08, AC); this.box(b, a, D, u + ww * 0.5 + 0.4, yBot - 0.45, 0.44, 0.44, 0.02, 0.38, DARK);
          } else if (oldTown && pr > 0.88 && !rowBalcony) { // washing on the line
            this.box(b, a, D, u, yBot - 0.2, ww + 0.5, 0.02, 0.02, 0.42, DARK);
            for (const e of [-1, 1]) this.box(b, a, D, u + e * (ww / 2 + 0.24), yBot - 0.2, 0.03, 0.03, 0.44, 0, DARK);
            let x = u - ww / 2 - 0.1; for (let q = 0; x < u + ww / 2; q++) { const w = 0.22 + hash(q, u + r) * 0.34, l = 0.35 + hash(u, q + r) * 0.55; this.box(b, a, D, x + w / 2, yBot - 0.2 - l / 2, w, l, 0.02, 0.42, LAUNDRY[Math.floor(hash(q + r, u + b.seed) * LAUNDRY.length)]); x += w + 0.06; }
          }
          if (rowBalcony) this.balcony(b, a, D, u, yBot, ww + (lay === 1 ? 0.5 : 0.7), lay === 1 ? 0.45 : 0.75);
          else this.box(b, a, D, u, yBot - 0.04, ww + 0.3, 0.08, 0.2);       // sill
        }
      }
    }
    return true;
  }
}
