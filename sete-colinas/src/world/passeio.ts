// The pavement as a real thing rather than paint: a kerb of separate stones you step up on to, paving that roots
// have pushed up and rain has sunk, and patches where the little stones have worked loose and stick out.
// Built in 16 m tiles round the player, with colliders, so feet, wheels and café tables all feel it.
import * as THREE from "three";
import type RAPIER from "@dimforge/rapier3d-compat";
import { CHUNK_SIZE, CHUNKS_X, WORLD_X0, WORLD_Z0 } from "../config";
import { preset } from "../core/settings";
import { G_STATIC, groups, R, world } from "../core/physics";
import { heightAt, normalAt } from "./heightmap";
import { inAirfield, landDistance } from "./layout";
import { edgesNear, nodes, type RoadEdge } from "./roads";
import { SIDEWALK } from "./raster";
import { vertexColor } from "./terrain";
import { metroStations } from "./metro";
import type { ChunkManager } from "./chunks";
import { stone } from "./materials";

const TILE = 16, KERB = 0.11, LINE = 0.2; // the paving starts under the kerb stones, 20 cm in from the road
const on = preset().maxRes > 0.8; // not on Potato
const CELL = preset().quality === "low" ? 0.5 : 0.25, NEAR = preset().quality === "high" ? 46 : preset().quality === "medium" ? 34 : 24, PN = 32;
const hash = (a: number, b: number) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
const sm = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const noise = (x: number, z: number) => { const i = Math.floor(x), j = Math.floor(z), u = sm(0, 1, x - i), v = sm(0, 1, z - j); return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v; };

/** lumps and hollows, metres */
function bumps(x: number, z: number) {
  let h = (noise(x * 0.42, z * 0.42) - 0.5) * 0.085 + (noise(x * 1.3 + 7, z * 1.3) - 0.5) * 0.04;
  const C = 6.5, i = Math.floor(x / C), j = Math.floor(z / C), k = hash(i + 0.3, j * 1.7);
  if (k < 0.42) { // roots under the paving, or a hollow where the bed has washed out
    const cx = (i + 0.3 + 0.4 * hash(i, j + 9)) * C, cz = (j + 0.3 + 0.4 * hash(i + 9, j)) * C, a = hash(j, i) * 3.14, dx = x - cx, dz = z - cz, c = Math.cos(a), s = Math.sin(a);
    const d = Math.hypot((dx * c + dz * s) / 1.75, (dx * s - dz * c) / 0.95); h += (k < 0.24 ? 0.09 + 0.07 * hash(i * 3, j) : -0.075) * (1 - sm(0, 1, d));
  }
  const w = patch(x, z); if (w) h -= 0.028 * (1 - sm(w.r * 0.5, w.r, Math.hypot(x - w.x, z - w.z)));
  return h;
}
/** where the stones have come loose */
function patch(x: number, z: number) {
  const C = 5.2, i = Math.floor(x / C), j = Math.floor(z / C); if (hash(i * 2.3, j + 40) > 0.42) return null;
  return { x: (i + 0.25 + 0.5 * hash(i + 50, j)) * C, z: (j + 0.25 + 0.5 * hash(i, j + 50)) * C, r: 0.4 + 0.5 * hash(i, j + 60), id: i * 7919 + j };
}

interface Seg { ax: number; az: number; tx: number; tz: number; len: number; hw: number; sw: number; road: boolean; e: RoadEdge }
function segs(x: number, z: number, r: number) {
  const l: Seg[] = [];
  edgesNear(x, z, r + 14, (e) => {
    if (e.kind === "dirt") return; const a = nodes[e.a], b = nodes[e.b];
    l.push({ ax: a.x, az: a.z, tx: (b.x - a.x) / e.len, tz: (b.z - a.z) / e.len, len: e.len, hw: e.width / 2, sw: e.bridge || e.kind === "motorway" || e.kind === "pedestrian" ? -9 : (SIDEWALK[e.kind] ?? 2), road: e.kind !== "pedestrian", e });
  });
  return l;
}
/** metres from the nearest road's edge (negative on the road), and how much pavement there is here */
const O = { sd: 0, cover: 0 };
function field(L: Seg[], x: number, z: number) {
  let sd = 99, cover = 0;
  for (const s of L) {
    if (!s.road) continue;
    const dx = x - s.ax, dz = z - s.az, t = Math.min(s.len, Math.max(0, dx * s.tx + dz * s.tz)), d = Math.hypot(dx - s.tx * t, dz - s.tz * t) - s.hw;
    if (d < sd) sd = d; if (s.sw > 0) cover = Math.max(cover, 1 - sm(s.sw + 3, s.sw + 6, d));
  }
  O.sd = sd; O.cover = cover; return O;
}
function off(x: number, z: number) {
  if (landDistance(x, z) < 3 || inAirfield(x, z)) return 0;
  let k = 1; for (const s of metroStations) if (s.ent) k = Math.min(k, sm(6, 9, Math.hypot(x - s.ent.x, z - s.ent.z)));
  return k;
}
const rise = (cover: number, k: number, x: number, z: number) => cover * k <= 0 ? 0 : cover * k * Math.max(0.015, KERB + bumps(x, z));
/** how far the pavement stands above the bare ground here: worked out from scratch, for placing things once */
export function liftAt(x: number, z: number) {
  if (!on) return 0; const f = field(segs(x, z, 1), x, z); if (f.sd < 0) return 0;
  const c = f.cover; return c > 0 ? rise(c, off(x, z), x, z) : 0;
}

interface Tile { i: number; j: number; mesh: THREE.Mesh | null; kerb: THREE.Mesh | null; col: RAPIER.Collider | null; h: Float32Array; loose: THREE.Matrix4[]; chunk: number }
const tiles = new Map<number, Tile>();
const key = (i: number, j: number) => i * 100003 + j;
/** the ground under somebody's feet: the terrain, plus the pavement if it's near enough to be built */
export function groundAt(x: number, z: number) {
  const y = heightAt(x, z), fx = (x - WORLD_X0) / TILE, fz = (z - WORLD_Z0) / TILE, t = tiles.get(key(Math.floor(fx), Math.floor(fz))); if (!t?.col) return y;
  const u = (fx - Math.floor(fx)) * PN, v = (fz - Math.floor(fz)) * PN, i = Math.min(PN - 1, Math.floor(u)), j = Math.min(PN - 1, Math.floor(v)), a = u - i, b = v - j, n = PN + 1, H = t.h;
  return y + Math.max(0, (H[i * n + j] * (1 - a) + H[(i + 1) * n + j] * a) * (1 - b) + (H[i * n + j + 1] * (1 - a) + H[(i + 1) * n + j + 1] * a) * b);
}

export const oddities = { bumps, patch };
export class Pavement {
  private stones: THREE.InstancedMesh; private kerbMat: THREE.Material; private at = { x: 1e9, z: 0 }; private dirty = false;
  constructor(private scene: THREE.Scene, private chunks: ChunkManager, shadows: boolean) {
    this.kerbMat = stone(new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.75 }), 0.8);
    this.kerbMat.stencilWrite = true; this.kerbMat.stencilFunc = THREE.NotEqualStencilFunc; this.kerbMat.stencilRef = 1; this.kerbMat.stencilWriteMask = 0; // not over the metro stairs
    // one little limestone block, its edges worn round
    const g = new THREE.BoxGeometry(1, 1, 1, 3, 2, 3), p = g.attributes.position, V = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) { V.fromBufferAttribute(p, i); const l = Math.pow(Math.abs(V.x * 2) ** 5 + Math.abs(V.y * 2) ** 5 + Math.abs(V.z * 2) ** 5, 0.2); if (l > 0) V.multiplyScalar(Math.max(Math.abs(V.x), Math.abs(V.y), Math.abs(V.z)) * 2 / l); p.setXYZ(i, V.x, V.y, V.z); }
    g.computeVertexNormals();
    this.stones = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55 }), preset().quality === "high" ? 2600 : 900);
    this.stones.count = 0; this.stones.frustumCulled = false; this.stones.castShadow = shadows; this.stones.receiveShadow = true; this.stones.setColorAt(0, new THREE.Color(1, 1, 1)); scene.add(this.stones);
  }

  update(x: number, z: number) {
    if (!on) return;
    const ci = Math.floor((x - WORLD_X0) / TILE), cj = Math.floor((z - WORLD_Z0) / TILE), n = Math.ceil(NEAR / TILE);
    let best: [number, number] | null = null, bd = NEAR;
    for (let j = cj - n; j <= cj + n; j++) for (let i = ci - n; i <= ci + n; i++) {
      const t = tiles.get(key(i, j)); if (t) { const m = this.mat(t); if (t.mesh && m && t.mesh.material !== m) t.mesh.material = m; continue; }
      const d = Math.hypot(Math.max(0, Math.abs(WORLD_X0 + (i + 0.5) * TILE - x) - TILE / 2), Math.max(0, Math.abs(WORLD_Z0 + (j + 0.5) * TILE - z) - TILE / 2));
      if (d < bd) { bd = d; best = [i, j]; }
    }
    if (best && this.build(best[0], best[1]) && bd < 12) this.update(x, z); // what's underfoot at once, the rest one a frame
    if (Math.hypot(x - this.at.x, z - this.at.z) > 6 || this.dirty) {
      this.at = { x, z }; this.dirty = false;
      for (const [k, t] of tiles) if (Math.max(Math.abs(WORLD_X0 + (t.i + 0.5) * TILE - x), Math.abs(WORLD_Z0 + (t.j + 0.5) * TILE - z)) > NEAR + TILE * 1.5) { this.drop(t); tiles.delete(k); }
      let c = 0; const C = new THREE.Color(); const near = [...tiles.values()].sort((a, b) => Math.hypot(WORLD_X0 + (a.i + 0.5) * TILE - x, WORLD_Z0 + (a.j + 0.5) * TILE - z) - Math.hypot(WORLD_X0 + (b.i + 0.5) * TILE - x, WORLD_Z0 + (b.j + 0.5) * TILE - z));
      for (const t of near) for (const m of t.loose) { if (c >= this.stones.instanceMatrix.count) break; const e = m.elements, k = 0.5 + 0.5 * hash(e[12], e[14]); this.stones.setMatrixAt(c, m); this.stones.setColorAt(c++, C.setRGB(0.36 * k + 0.08, 0.335 * k + 0.075, 0.285 * k + 0.065)); }
      this.stones.count = c; this.stones.instanceMatrix.needsUpdate = true; this.stones.instanceColor!.needsUpdate = true;
    }
  }
  private mat(t: Tile) { const c = this.chunks.chunks[t.chunk]; return c?.step === 1 ? c.terrain?.material as THREE.Material : null; }
  private drop(t: Tile) { if (t.mesh) { this.scene.remove(t.mesh); t.mesh.geometry.dispose(); } if (t.kerb) { this.scene.remove(t.kerb); t.kerb.geometry.dispose(); } if (t.col) world.removeCollider(t.col, false); t.col = null; }

  private build(i: number, j: number) {
    const ox = WORLD_X0 + i * TILE, oz = WORLD_Z0 + j * TILE, n = PN + 1, per = CHUNK_SIZE / TILE;
    const t: Tile = { i, j, mesh: null, kerb: null, col: null, h: new Float32Array(n * n), loose: [], chunk: Math.floor(j / per) * CHUNKS_X + Math.floor(i / per) };
    const m = this.mat(t); if (!m) return false; // the street itself isn't here yet
    tiles.set(key(i, j), t); this.dirty = true;
    const L = segs(ox + TILE / 2, oz + TILE / 2, TILE * 0.75); if (!L.some((s) => s.road && s.sw > 0)) return true;
    const N = Math.round(TILE / CELL) + 1, pos = new Float32Array(N * N * 3), nor = new Float32Array(N * N * 3), col = new Float32Array(N * N * 3), up = new Uint8Array(N * N), C = new THREE.Color(), nn = { x: 0, y: 1, z: 0 };
    let any = false;
    for (let b = 0, k = 0; b < N; b++) for (let a = 0; a < N; a++, k++) {
      let x = ox + a * CELL, z = oz + b * CELL, f = field(L, x, z), sd = f.sd;
      if (Math.abs(sd - LINE) < CELL * 0.56) { // on to the kerb line, so the edge is a line and not a staircase
        const gx = field(L, x + 0.05, z).sd - sd, gz = field(L, x, z + 0.05).sd - sd, l = Math.hypot(gx, gz) || 1; x += gx / l * (LINE - sd); z += gz / l * (LINE - sd); f = field(L, x, z); sd = LINE;
      }
      const lift = sd >= LINE - 0.01 && f.cover > 0 ? rise(f.cover, off(x, z), x, z) : 0, h = heightAt(x, z); if (lift > 0.004) { up[k] = 1; any = true; }
      pos[k * 3] = x; pos[k * 3 + 1] = h + (lift > 0.004 ? lift : -0.05); pos[k * 3 + 2] = z;
      normalAt(x, z, nn); const e = 0.12, dx = lift ? (bumps(x + e, z) - bumps(x - e, z)) / (2 * e) : 0, dz = lift ? (bumps(x, z + e) - bumps(x, z - e)) / (2 * e) : 0, nx = nn.x / nn.y - dx, nz = nn.z / nn.y - dz, l = Math.hypot(nx, 1, nz);
      nor[k * 3] = nx / l; nor[k * 3 + 1] = 1 / l; nor[k * 3 + 2] = nz / l; vertexColor(x, z, h, 1 - nn.y, C); col[k * 3] = C.r; col[k * 3 + 1] = C.g; col[k * 3 + 2] = C.b;
    }
    if (!any) return true;
    const idx: number[] = []; for (let b = 0; b < N - 1; b++) for (let a = 0; a < N - 1; a++) { const p = b * N + a, q = p + 1, r = p + N, s = r + 1; if (up[p] || up[s] || up[q]) idx.push(p, s, q); if (up[p] || up[r] || up[s]) idx.push(p, r, s); }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("normal", new THREE.BufferAttribute(nor, 3)); g.setAttribute("color", new THREE.BufferAttribute(col, 3)); g.setIndex(idx);
    t.mesh = new THREE.Mesh(g, m); t.mesh.receiveShadow = true; t.mesh.matrixAutoUpdate = false; this.scene.add(t.mesh);
    // what feet and wheels feel
    const H = new Float32Array(n * n);
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) { const x = ox + a * TILE / PN, z = oz + b * TILE / PN, f = field(L, x, z), l = f.sd > 0.12 && f.cover > 0 ? rise(f.cover, off(x, z), x, z) : 0; t.h[a * n + b] = l; H[a * n + b] = heightAt(x, z) + (l || -0.04); }
    t.col = world.createCollider(R.ColliderDesc.heightfield(PN, PN, H, { x: TILE, y: 1, z: TILE }).setTranslation(ox + TILE / 2, 0, oz + TILE / 2).setFriction(0.9).setCollisionGroups(groups(G_STATIC, 0xffff)));
    this.kerbs(t, L, ox, oz); this.loose(t, L, ox, oz); return true;
  }

  /** a line of long limestone blocks along every road, and round the corners */
  private kerbs(t: Tile, L: Seg[], ox: number, oz: number) {
    const pos: number[] = [], nor: number[] = [], col: number[] = [];
    const block = (x: number, z: number, ux: number, uz: number, nx: number, nz: number, len: number) => { // (x,z) on the road's edge, n pointing at the houses
      if (x < ox || z < oz || x >= ox + TILE || z >= oz + TILE) return;
      const f = field(L, x + nx * 0.02, z + nz * 0.02); if (f.sd < -0.005 || f.cover <= 0) return; const k = off(x, z); if (k < 0.6) return;
      const r = hash(x * 1.3, z * 1.7), W = 0.27, d = (hash(z, x) - 0.5) * 0.016 - (r < 0.07 ? 0.035 : 0), tip = (hash(x + 3, z) - 0.5) * (r > 0.86 ? 0.05 : 0.012), hl = len / 2 - 0.006, sh = 0.42 + 0.26 * hash(x * 5, z * 3), out = (hash(x, z + 8) - 0.5) * 0.02;
      const P = (u: number, w: number, y: number) => { const px = x + ux * u + nx * (w + out), pz = z + uz * u + nz * (w + out); return [px, y < 0 ? heightAt(px, pz) - 0.12 : heightAt(px, pz) + KERB * k + Math.max(-0.09, bumps(x + nx * LINE, z + nz * LINE) * 0.8) + 0.008 + d + tip * u / hl - (1 - y), pz]; };
      const b = 0.022, prof: [number, number][] = [[-0.012, -1], [0, 1 - b], [b, 1], [W - b, 1], [W, 1 - b], [W, -1]];
      const A = prof.map(([w, y]) => P(-hl, w, y)), B = prof.map(([w, y]) => P(hl, w, y));
      const quad = (a: number[], c: number[], e: number[], g: number[], q: number[]) => { for (const v of [a, c, e, a, e, g]) { pos.push(v[0], v[1], v[2]); nor.push(q[0], q[1], q[2]); col.push(sh, sh * 0.95, sh * 0.84); } };
      const N = [[-nx, 0.05, -nz], [-nx * 0.7, 0.7, -nz * 0.7], [0, 1, 0], [nx * 0.7, 0.7, nz * 0.7], [nx, 0, nz]], turn = ux * nz - uz * nx > 0;
      for (let i = 0; i < 5; i++) turn ? quad(A[i], A[i + 1], B[i + 1], B[i], N[i]) : quad(A[i], B[i], B[i + 1], A[i + 1], N[i]);
      for (const [E, s] of [[A, -1], [B, 1]] as const) for (let i = 1; i < 5; i++) for (const v of (s > 0) === turn ? [E[0], E[i], E[i + 1 > 5 ? 5 : i + 1]] : [E[0], E[i + 1 > 5 ? 5 : i + 1], E[i]]) { pos.push(v[0], v[1], v[2]); nor.push(ux * s, 0, uz * s); col.push(sh * 0.7, sh * 0.66, sh * 0.58); }
    };
    const ends = new Map<number, { x: number; z: number; r: number; road: boolean }>();
    for (const s of L) {
      if (!s.road || s.sw <= 0) continue; const c = Math.max(1, Math.round(s.len / 0.82)), len = s.len / c;
      for (const g of [1, -1]) for (let i = 0; i < c; i++) { const u = (i + 0.5) * len, x = s.ax + s.tx * u - s.tz * s.hw * g, z = s.az + s.tz * u + s.tx * s.hw * g; block(x, z, s.tx, s.tz, -s.tz * g, s.tx * g, len); }
      for (const id of [s.e.a, s.e.b]) { const q = ends.get(id); if (!q || q.r < s.hw) ends.set(id, { x: nodes[id].x, z: nodes[id].z, r: s.hw, road: true }); }
    }
    for (const q of ends.values()) { const c = Math.max(8, Math.round(6.283 * q.r / 0.6)); for (let i = 0; i < c; i++) { const a = i / c * 6.283, nx = Math.cos(a), nz = Math.sin(a); if (field(L, q.x + nx * (q.r + 0.05), q.z + nz * (q.r + 0.05)).sd < 0.03) continue; block(q.x + nx * q.r, q.z + nz * q.r, -nz, nx, nx, nz, 6.283 * (q.r + 0.1) / c); } }
    if (!pos.length) return;
    const g = new THREE.BufferGeometry(); for (const [k, a] of [["position", pos], ["normal", nor], ["color", col]] as const) g.setAttribute(k, new THREE.Float32BufferAttribute(a, 3));
    t.kerb = new THREE.Mesh(g, this.kerbMat); t.kerb.receiveShadow = t.kerb.castShadow = true; t.kerb.matrixAutoUpdate = false; this.scene.add(t.kerb);
  }

  /** stones that stick up, lean, or have come right out and lie about */
  private loose(t: Tile, L: Seg[], ox: number, oz: number) {
    const Q = new THREE.Quaternion(), E = new THREE.Euler(), P = new THREE.Vector3(), S = new THREE.Vector3();
    const put = (x: number, z: number, proud: number, tilt: number, id: number) => {
      const f = field(L, x, z); if (f.sd < 0.42 || f.cover < 0.95 || f.sd > 5 || off(x, z) < 1) return; const s = 0.085 + 0.03 * hash(id, 4);
      t.loose.push(new THREE.Matrix4().compose(P.set(x, heightAt(x, z) + rise(1, 1, x, z) + proud - s * 0.45, z), Q.setFromEuler(E.set((hash(id, 1) - 0.5) * tilt, hash(id, 2) * 6.28, (hash(id, 3) - 0.5) * tilt)), S.set(s, s * 0.9, s * (0.85 + 0.3 * hash(id, 5)))));
    };
    const C = 5.2;
    for (let j = Math.floor(oz / C); j <= Math.floor((oz + TILE) / C); j++) for (let i = Math.floor(ox / C); i <= Math.floor((ox + TILE) / C); i++) {
      const w = patch((i + 0.5) * C, (j + 0.5) * C); if (!w || w.x < ox || w.z < oz || w.x >= ox + TILE || w.z >= oz + TILE) continue;
      const c = Math.round(w.r * 44); for (let k = 0; k < c; k++) { const a = hash(w.id, k) * 6.283, r = w.r * (0.45 + 0.7 * hash(k, w.id)); put(w.x + Math.cos(a) * r, w.z + Math.sin(a) * r, 0.012 + 0.03 * hash(k + 3, w.id), 0.5, w.id + k * 13); }
      for (let k = 0; k < 7; k++) { const a = hash(w.id + 1, k) * 6.283, r = w.r * (0.2 + 2.2 * hash(k, w.id + 1)); put(w.x + Math.cos(a) * r, w.z + Math.sin(a) * r, 0.075, 1.6, w.id + 900 + k * 17); }
    }
    for (let k = 0; k < 60; k++) put(ox + hash(t.i * 3 + k, t.j) * TILE, oz + hash(t.i, t.j * 3 + k) * TILE, 0.008 + 0.016 * hash(k, t.i + t.j), 0.35, t.i * 31 + t.j * 17 + k); // and one here and there that sticks up just enough to catch a toe
  }
}
