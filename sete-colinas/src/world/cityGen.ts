// The real city: every building footprint from OpenStreetMap (via Overture) as boxes with real heights,
// coloured by the style of its part of town; trees in parks, forests and along avenues; street lamps.
// Everything is bucketed into streaming chunks.
import { isWing, notAHouse } from "./praca";
import { CHUNKS_X, CHUNKS_Z, CHUNK_COUNT, CHUNK_SIZE, WORLD_D, WORLD_W, WORLD_X0, WORLD_Z0 } from "../config";
import { mulberry32, hash2 } from "../core/math";
import { heightAt } from "./heightmap";
import { districtAt, DistrictId, landDistance, groundAt, CASTLE } from "./layout";
import { edges, nodes, edgesNear, RoadKind } from "./roads";
import { data, BCLS, G } from "./data";
import { footwaysInChunk } from "./raster";

export const enum Style { Plain = 0, AzulejoBlue = 1, AzulejoGreen = 2, Glass = 3, Stone = 4, Hangar = 5 }

/** Buildings live in typed arrays (the big map has ~900k: plain objects cost ~150 MB); a Building is a view. */
export interface BuildingInit {
  x: number; z: number; w: number; d: number; rot: number; y0: number; h: number;
  color: number; style: Style; roof: number; roofColor: number; seed: number;
  model?: string; ms?: number; my?: number; tint?: number; always?: boolean; name?: number;
}
let BF = new Float32Array(8 * 1024), BU = new Uint32Array(3 * 1024), BS = new Uint8Array(2 * 1024), bN = 0;
export class Building {
  readonly i: number;
  /** Patch model drawn up close (kits.ts), its uniform scale, base height and wall tint */
  declare model?: string; declare ms?: number; declare my?: number; declare tint?: number; declare always?: boolean;
  constructor(b: BuildingInit) {
    if (bN * 8 >= BF.length) {
      const f = new Float32Array(BF.length * 2); f.set(BF); BF = f;
      const u = new Uint32Array(BU.length * 2); u.set(BU); BU = u;
      const t = new Uint8Array(BS.length * 2); t.set(BS); BS = t;
    }
    this.i = bN++;
    this.x = b.x; this.z = b.z; this.w = b.w; this.d = b.d; this.rot = b.rot; this.y0 = b.y0; this.h = b.h; this.seed = b.seed;
    this.color = b.color; this.roofColor = b.roofColor; this.name = b.name ?? -1; this.style = b.style; this.roof = b.roof;
    if (b.model !== undefined) this.model = b.model;
    if (b.ms !== undefined) this.ms = b.ms;
    if (b.my !== undefined) this.my = b.my;
    if (b.tint !== undefined) this.tint = b.tint;
    if (b.always !== undefined) this.always = b.always;
  }
  get x() { return BF[this.i * 8]; } set x(v: number) { BF[this.i * 8] = v; }
  get z() { return BF[this.i * 8 + 1]; } set z(v: number) { BF[this.i * 8 + 1] = v; }
  get w() { return BF[this.i * 8 + 2]; } set w(v: number) { BF[this.i * 8 + 2] = v; }
  get d() { return BF[this.i * 8 + 3]; } set d(v: number) { BF[this.i * 8 + 3] = v; }
  get rot() { return BF[this.i * 8 + 4]; } set rot(v: number) { BF[this.i * 8 + 4] = v; }
  get y0() { return BF[this.i * 8 + 5]; } set y0(v: number) { BF[this.i * 8 + 5] = v; }
  get h() { return BF[this.i * 8 + 6]; } set h(v: number) { BF[this.i * 8 + 6] = v; }
  get seed() { return BF[this.i * 8 + 7]; } set seed(v: number) { BF[this.i * 8 + 7] = v; }
  get color() { return BU[this.i * 3]; } set color(v: number) { BU[this.i * 3] = v; }
  /** 0 flat, 1 hip */
  get roof() { return BS[this.i * 2 + 1]; } set roof(v: number) { BS[this.i * 2 + 1] = v; }
  get roofColor() { return BU[this.i * 3 + 1]; } set roofColor(v: number) { BU[this.i * 3 + 1] = v; }
  get style(): Style { return BS[this.i * 2] as Style; } set style(v: Style) { BS[this.i * 2] = v; }
  /** index into data.world.named, or -1 */
  get name() { return BU[this.i * 3 + 2] | 0; } set name(v: number) { BU[this.i * 3 + 2] = v; }
}
export interface Prop { key: string; x: number; y: number; z: number; rot: number; s: number; tint?: number; always?: boolean; }
export type TreeType = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export interface Tree { x: number; y: number; z: number; type: TreeType; s: number; rot: number; } // 0 pine, 1 broadleaf/jacaranda, 2 palm, 3 beach parasol, 4 bush, 5 flower bed, 6 bench
export interface Lamp { x: number; y: number; z: number; rot: number; }

export interface ChunkData { buildings: Building[]; trees: Tree[]; lamps: Lamp[]; props: Prop[]; }
export const allProps: Prop[] = [];
export function addProp(p: Prop) { allProps.push(p); }
export const chunkData: ChunkData[] = [];
export const allBuildings: Building[] = [];
export function addBuilding(init: BuildingInit) { const b = new Building(init); allBuildings.push(b); markFootprint(b.x, b.z, b.w, b.d, b.rot); }

// ---- occupancy: 2 m bitset, allocated per chunk on first write ----
const OCC_RES = 2, OCC_C = CHUNK_SIZE / OCC_RES, OCC_GX = WORLD_W / OCC_RES, OCC_GZ = WORLD_D / OCC_RES;
const occ = new Map<number, Uint8Array>();
let occKey = 0, occBit = 0, lastKey = -1, lastArr: Uint8Array | undefined;
const occLocate = (x: number, z: number) => {
  const gi = Math.floor((x - WORLD_X0) / OCC_RES), gj = Math.floor((z - WORLD_Z0) / OCC_RES);
  if (gi < 0 || gj < 0 || gi >= OCC_GX || gj >= OCC_GZ) return false;
  const ci = (gi / OCC_C) | 0, cj = (gj / OCC_C) | 0;
  occKey = cj * CHUNKS_X + ci; occBit = (gj - cj * OCC_C) * OCC_C + (gi - ci * OCC_C);
  return true;
};
export const occAt = (x: number, z: number) => {
  if (!occLocate(x, z)) return 1;
  const a = occ.get(occKey);
  return a ? (a[occBit >> 3] >> (occBit & 7)) & 1 : 0;
};
const setOcc = (x: number, z: number) => {
  if (!occLocate(x, z)) return;
  let a = occKey === lastKey ? lastArr : occ.get(occKey);
  if (!a) occ.set(occKey, (a = new Uint8Array((OCC_C * OCC_C) >> 3)));
  lastKey = occKey; lastArr = a;
  a[occBit >> 3] |= 1 << (occBit & 7);
};

function markFootprint(cx: number, cz: number, w: number, d: number, rot: number, pad = 0) {
  const c = Math.cos(rot), s = Math.sin(rot);
  const hw = w / 2 + pad, hd = d / 2 + pad;
  for (let u = -hw; u <= hw + 0.01; u += 1.4) for (let v = -hd; v <= hd + 0.01; v += 1.4) setOcc(cx + u * c + v * s, cz - u * s + v * c);
}
/** Reserve an area so nothing generated is put there (landmarks, metro entrances). */
export function reserve(cx: number, cz: number, w: number, d: number, rot = 0) { markFootprint(cx, cz, w, d, rot, 1); }

/** distance from (x,z) to the nearest carriageway edge (negative inside a road), within 12 m */
export function roadClearance(x: number, z: number, kinds?: (k: RoadKind) => boolean) {
  let best = 12;
  edgesNear(x, z, 12, (e) => {
    if (kinds && !kinds(e.kind)) return;
    const a = nodes[e.a], b = nodes[e.b];
    const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz || 1;
    let t = ((x - a.x) * dx + (z - a.z) * dz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
    best = Math.min(best, Math.hypot(a.x + dx * t - x, a.z + dz * t - z) - e.width / 2);
  });
  return best;
}

/** Is a w×d footprint free of buildings, water and roads? Returns the ground's min/max height under it. */
export function footprintFree(cx: number, cz: number, w: number, d: number, rot: number, roadGap = 0.5) {
  const c = Math.cos(rot), s = Math.sin(rot);
  let minH = 1e9, maxH = -1e9;
  for (let u = -w / 2; u <= w / 2 + 0.01; u += Math.max(1.5, w / 6)) {
    for (let v = -d / 2; v <= d / 2 + 0.01; v += Math.max(1.5, d / 6)) {
      const x = cx + u * c + v * s, z = cz - u * s + v * c;
      if (occAt(x, z) || landDistance(x, z) < 3) return null;
      const h = heightAt(x, z);
      minH = Math.min(minH, h); maxH = Math.max(maxH, h);
    }
  }
  if (roadGap >= 0 && roadClearance(cx, cz) < Math.max(w, d) / 2 + roadGap) return null;
  if (maxH - minH > 14) return null;
  return { minH, maxH };
}
export const blockedZone = (x: number, z: number) => occAt(x, z) === 1;

// ---- looks per part of town ----
interface DStyle { colors: number[]; azulejo: number; roof: number; glass: number; }
const STYLES: Record<DistrictId, DStyle> = {
  baixa: { colors: [0xf0c95c, 0xedd38a, 0xe8b8a0, 0xf1ece0, 0xd8a77f, 0xe9d6a6], azulejo: 0.12, roof: 0.9, glass: 0 },
  alfama: { colors: [0xf2c14e, 0xe98f6f, 0xf4efe4, 0x9cc3d5, 0xe3b5b8, 0xb8d3a2, 0xf0a868], azulejo: 0.25, roof: 1, glass: 0 },
  bairro: { colors: [0xe9b8a6, 0xf2ede1, 0xf1d27a, 0x9fb9d6, 0xd7a2b8, 0xc6d9b8, 0xe6c79a], azulejo: 0.3, roof: 0.85, glass: 0 },
  alcantara: { colors: [0xf1d27a, 0xe9b8a6, 0xf2ede1, 0xd9e3ea, 0xf0c9a0, 0xe5d3b3, 0xc9d8c3], azulejo: 0.15, roof: 0.5, glass: 0.05 },
  avenidas: { colors: [0xe8e0d0, 0xf3efe6, 0xd6cbb5, 0xc9c3b8, 0xe6d3a6, 0xd9c4b0, 0xf0e2c8], azulejo: 0.08, roof: 0.15, glass: 0.12 },
  belem: { colors: [0xf4f1ea, 0xf3e6c4, 0xeadfcf, 0xf2e8d5], azulejo: 0.1, roof: 0.9, glass: 0 },
  cascais: { colors: [0xfbf8f2, 0xf6efe0, 0xf2e2b6], azulejo: 0.05, roof: 0.9, glass: 0 },
  nacoes: { colors: [0xdfe7ec, 0xc8d4dc, 0xf0f0ee, 0xe4e4df], azulejo: 0, roof: 0, glass: 0.55 },
  south: { colors: [0xe6dccb, 0xf0ead8, 0xd9c7a8, 0xe9c9a5, 0xcfd6db, 0xf2efe6], azulejo: 0.06, roof: 0.3, glass: 0.05 },
  monsanto: { colors: [0xe9e2d2, 0xd9cdb6], azulejo: 0, roof: 0.6, glass: 0 },
  airport: { colors: [0xdfe3e6, 0xcfd3d6, 0xe8e8e2], azulejo: 0, roof: 0, glass: 0.4 },
  river: { colors: [0xd6d0c4], azulejo: 0, roof: 0, glass: 0 },
};
const ROOF_COLORS = [0xb8532d, 0xc2643a, 0xa8482a, 0xcc6f42];
const STONE = new Set(["church", "cathedral", "chapel", "monastery", "castle", "museum", "civic", "government"]);
const HOUSE = new Set(["house", "detached", "semidetached_house", "garage", "garages", "roof"]);
const GLASSY = new Set(["office", "commercial", "hotel", "hospital", "university"]);
const SHED = new Set(["industrial", "warehouse", "train_station", "transportation", "sports_hall", "stadium", "parking"]);

export function generateCity() {
  const rnd = mulberry32(1755); // the year of the great earthquake that made the Baixa grid
  const B = data.bBoxes;
  for (let k = 0; k < data.bCount; k++) {
    const x = B[k * 6], z = B[k * 6 + 1], w = B[k * 6 + 2], d = B[k * 6 + 3], rot = B[k * 6 + 4], h = B[k * 6 + 5];
    if (w < 1 || d < 1 || notAHouse(x, z, w, d)) continue;
    const cls = BCLS[data.bCls[k]] ?? "";
    // ground under the footprint: corners and centre
    const c = Math.cos(rot), s = Math.sin(rot);
    let minH = heightAt(x, z), maxH = minH;
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const gh = heightAt(x + (u * w / 2) * c + (v * d / 2) * s, z - (u * w / 2) * s + (v * d / 2) * c);
      minH = Math.min(minH, gh); maxH = Math.max(maxH, gh);
    }
    if (maxH < -0.5 && h < 12) continue; // under the river
    const dist = districtAt(x, z);
    const st = STYLES[dist];
    const wing = isWing(x, z, w, d), seed = wing ? 0.021 : hash2(x * 0.37, z * 0.71);
    const r1 = hash2(z * 1.3, x * 0.9), r2 = hash2(x * 2.1 + 5, z * 1.7);
    let style = Style.Plain, color = st.colors[Math.floor(seed * st.colors.length)];
    let roof = 0;
    const small = w < 32 && d < 32;
    // the Baixa's civic buildings (Praça do Comércio's ministry wings and the like) are Pombaline: yellow, windowed
    if (STONE.has(cls) && dist === "baixa") color = [0xf0c95c, 0xedd38a][Math.floor(seed * 2)];
    else if (STONE.has(cls)) { style = Style.Stone; color = 0xe6dcc8; }
    else if (SHED.has(cls) && !small) { style = Style.Hangar; color = [0xcfd3d6, 0xbfc5c9, 0xd8d0c0][Math.floor(seed * 3)]; }
    else if ((h > 38 && r1 < 0.75) || (GLASSY.has(cls) && r1 < st.glass * 2) || r1 < st.glass * (h > 18 ? 1 : 0.2)) { style = Style.Glass; color = 0x8fb8cc; }
    else if (r1 < st.azulejo) style = r2 < 0.7 ? Style.AzulejoBlue : Style.AzulejoGreen;
    if (style !== Style.Glass && style !== Style.Hangar && small && h < 26 && (HOUSE.has(cls) || r2 < st.roof)) roof = 1;
    if (wing) { style = Style.Plain; color = 0xe3b23c; roof = 1; }
    const name = data.bName[k] === 0xffff ? -1 : data.bName[k];
    allBuildings.push(new Building({
      x, z, w, d, rot, y0: minH - 1.5, h: maxH - minH + 1.5 + h, color, style, roof,
      roofColor: ROOF_COLORS[Math.floor(r2 * ROOF_COLORS.length * 0.999)], seed, name,
    }));
    markFootprint(x, z, w, d, rot);
  }
  data.bBoxes = new Float32Array(0); // all in allBuildings now
  void rnd; void CASTLE;
}

const ciOf = (x: number, z: number) => {
  const i = Math.min(CHUNKS_X - 1, Math.max(0, Math.floor((x - WORLD_X0) / CHUNK_SIZE)));
  const j = Math.min(CHUNKS_Z - 1, Math.max(0, Math.floor((z - WORLD_Z0) / CHUNK_SIZE)));
  return j * CHUNKS_X + i;
};
let populated = new Uint8Array(0);
let mappedLamps: [number, number][][] = [];

/** Buildings and props into chunks. Call after landmarks and props are placed; trees and lamps come per chunk in chunkAt. */
export function populateAndBucket() {
  chunkData.length = 0;
  for (let i = 0; i < CHUNK_COUNT; i++) chunkData.push({ buildings: [], trees: [], lamps: [], props: [] });
  populated = new Uint8Array(CHUNK_COUNT);
  mappedLamps = Array.from({ length: CHUNK_COUNT }, () => []);
  for (const b of allBuildings) chunkData[ciOf(b.x, b.z)].buildings.push(b);
  for (const p of allProps) chunkData[ciOf(p.x, p.z)].props.push(p);
  for (const l of data.world.lamps) mappedLamps[ciOf(l[0], l[1])].push(l);
}

/** A chunk's contents, growing its trees and street lamps the first time it is asked for. */
/** smooth value noise in [0,1] (bilinear over a hashed lattice) */
function smoothNoise(x: number, z: number) {
  const ix = Math.floor(x), iz = Math.floor(z); let fx = x - ix, fz = z - iz;
  fx = fx * fx * (3 - 2 * fx); fz = fz * fz * (3 - 2 * fz);
  const h = (a: number, b: number) => hash2(a * 1.7 + 0.3, b * 2.3 + 0.7);
  return (h(ix, iz) * (1 - fx) + h(ix + 1, iz) * fx) * (1 - fz) + (h(ix, iz + 1) * (1 - fx) + h(ix + 1, iz + 1) * fx) * fz;
}

export function chunkAt(k: number): ChunkData {
  const cd = chunkData[k];
  if (populated[k]) return cd;
  populated[k] = 1;
  const ci = k % CHUNKS_X, cj = (k / CHUNKS_X) | 0;
  const X0 = WORLD_X0 + ci * CHUNK_SIZE, Z0 = WORLD_Z0 + cj * CHUNK_SIZE, X1 = X0 + CHUNK_SIZE, Z1 = Z0 + CHUNK_SIZE;
  const mine = (x: number, z: number) => x >= X0 && x < X1 && z >= Z0 && z < Z1;
  // footways in this chunk that run through parks/plazas: keep trees off them, line them with benches
  const paths = footwaysInChunk(k).filter((fk) => { const pl = data.roads.foot[fk]; const m = (pl.length >> 2) << 1; const g = groundAt(pl[m], pl[m + 1]); return g === G.Park || g === G.Plaza || g === G.Cemetery; });
  const segs: number[] = [];
  for (const fk of paths) { const pl = data.roads.foot[fk]; for (let i = 2; i < pl.length; i += 2) segs.push(pl[i - 2], pl[i - 1], pl[i], pl[i + 1]); }
  const nearPath = (x: number, z: number, r: number) => {
    for (let i = 0; i < segs.length; i += 4) {
      const ax = segs[i], az = segs[i + 1], dx = segs[i + 2] - ax, dz = segs[i + 3] - az, l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
      if (Math.hypot(ax + dx * t - x, az + dz * t - z) < r) return true;
    }
    return false;
  };
  const addTree = (x: number, z: number, type: TreeType, s: number, roadGap = 1.5, rot?: number) => {
    if (!mine(x, z)) return;
    if (occAt(x, z) || occAt(x + 2, z) || occAt(x - 2, z) || occAt(x, z + 2) || occAt(x, z - 2)) return;
    if (landDistance(x, z) < 4) return;
    if (roadClearance(x, z) < roadGap) return;
    cd.trees.push({ x, y: heightAt(x, z), z, type, s, rot: rot ?? hash2(x * 0.7, z * 1.3) * 6.28 });
  };
  // parks, forests (umbrella pines), cemeteries; a 10 m lattice, jittered
  const STEP = 10;
  for (let z = Z0 - STEP + 5; z < Z1 + STEP; z += STEP) for (let x = X0 - STEP + 5; x < X1 + STEP; x += STEP) {
    const g = groundAt(x, z);
    // beaches: parasols in summer clusters near the water line
    if (g === G.Sand) {
      const ld = landDistance(x, z);
      if (ld > 6 && ld < 70 && hash2(x * 0.21, z * 0.17) < 0.22) addTree(x + (hash2(z, x) - 0.5) * 8, z + (hash2(x * 3, z) - 0.5) * 8, 3, 1, 0);
      continue;
    }
    // parks: groves and open lawns (smooth noise), shrubs at the grove edges, flower beds on the lawns
    let p = g === G.Forest ? 0.55 : g === G.Cemetery ? 0.25 : g === G.Farm ? 0.03 : 0;
    let grove = 0;
    if (g === G.Park) { grove = smoothNoise(x / 45, z / 45); p = 0.1 + 0.78 * Math.min(1, Math.max(0, (grove - 0.35) / 0.35)); }
    if (!p) continue;
    const h = hash2(x * 0.13, z * 0.29);
    const jx = x + (hash2(z, x) - 0.5) * 8, jz = z + (hash2(x * 3, z) - 0.5) * 8;
    if (nearPath(jx, jz, 2.2)) continue;
    if (h > p) {
      if (g === G.Park) {
        const h2 = hash2(x * 0.51, z * 0.37);
        if (grove > 0.4 && h2 < 0.45) addTree(jx, jz, 4, 0.7 + hash2(jz * 3, jx) * 0.8, 1);
        else if (grove < 0.38 && h2 < 0.06) addTree(jx, jz, 5, 0.8 + hash2(jz, jx * 2) * 0.6, 1.5);
      }
      continue;
    }
    const type: 0 | 1 | 2 = g === G.Forest ? (h < p * 0.7 ? 0 : 1) : g === G.Cemetery ? 1 : h < p * 0.25 ? 0 : h < p * 0.32 && landDistance(x, z) < 400 ? 2 : 1;
    addTree(jx, jz, type, 0.8 + hash2(jz, jx * 5) * 0.6);
    // a second, smaller tree in thick groves
    if (g === G.Park && grove > 0.6 && hash2(jx, jz * 7) < 0.5) addTree(jx + 4, jz - 3, 1, 0.6 + hash2(jx * 2, jz) * 0.4);
  }
  const lampAt = (x: number, z: number, rot: number) => {
    if (!mine(x, z) || occAt(x, z) || landDistance(x, z) < 2) return;
    cd.lamps.push({ x, y: heightAt(x, z), z, rot });
  };
  // along park and plaza paths: benches facing the path, bins, lamps
  for (const fk of paths) {
    const pl = data.roads.foot[fk];
    let acc = 0, n = 0;
    for (let i = 2; i < pl.length; i += 2) {
      const ax = pl[i - 2], az = pl[i - 1], bx = pl[i], bz = pl[i + 1], L = Math.hypot(bx - ax, bz - az);
      if (L < 0.5) continue;
      const tx = (bx - ax) / L, tz = (bz - az) / L;
      for (let t = (14 - acc % 14) % 14; t < L; t += 14) {
        const x = ax + tx * t, z = az + tz * t, g = groundAt(x, z);
        if (g !== G.Park && g !== G.Plaza && g !== G.Cemetery) { n++; continue; }
        const side = n % 2 ? 1 : -1, off = 2.1;
        const bx2 = x - tz * off * side, bz2 = z + tx * off * side;
        if (n % 4 === 3) lampAt(x + tz * 1.6 * side, z - tx * 1.6 * side, Math.atan2(tx, tz));
        else if (n % 7 === 5) { if (mine(bx2, bz2) && !occAt(bx2, bz2)) cd.props.push({ key: "kTrash", x: bx2, y: heightAt(bx2, bz2), z: bz2, rot: 0, s: 1 }); }
        else if (!occAt(bx2, bz2) && landDistance(bx2, bz2) > 3 && mine(bx2, bz2)) cd.trees.push({ x: bx2, y: heightAt(bx2, bz2), z: bz2, type: 6, s: 1, rot: Math.atan2(tz * side, -tx * side) });
        n++;
      }
      acc += L;
    }
  }
  for (const [x, z] of mappedLamps[k]) lampAt(x, z, hash2(x, z) * 6.28);
  edgesNear(X0 + CHUNK_SIZE / 2, Z0 + CHUNK_SIZE / 2, CHUNK_SIZE / 2 + 4, (e) => {
    if (e.bridge || e.len < 20) return;
    const a = nodes[e.a], b = nodes[e.b];
    const tx = (b.x - a.x) / e.len, tz = (b.z - a.z) / e.len;
    // avenue trees (jacarandas, planes), palms along the water
    if (e.kind === "avenue") {
      const coastal = landDistance(a.x, a.z) < 120;
      const spacing = coastal ? 20 : 13;
      for (let t = 6; t < e.len - 6; t += spacing) for (const side of [-1, 1]) {
        const off = e.width / 2 + 2.2;
        const x = a.x + tx * t - tz * off * side, z = a.z + tz * t + tx * off * side;
        addTree(x, z, coastal ? 2 : 1, 0.85 + hash2(z * 2, x) * 0.3, 1);
      }
    }
    // street lamps along every street
    if (e.kind === "dirt" || e.kind === "pedestrian") return;
    const spacing = e.kind === "alley" ? 30 : e.kind === "motorway" ? 50 : 36;
    let side = e.oneway ? 1 : -1;
    for (let t = 8; t < e.len - 8; t += spacing) {
      if (!e.oneway) side = -side;
      const off = e.width / 2 + (e.kind === "alley" ? 0.7 : 1.4);
      lampAt(a.x + tx * t - tz * off * side, a.z + tz * t + tx * off * side, Math.atan2(tz * side, -tx * side));
    }
  });
  return cd;
}

export function chunkIndexAt(x: number, z: number) {
  const i = Math.floor((x - WORLD_X0) / CHUNK_SIZE), j = Math.floor((z - WORLD_Z0) / CHUNK_SIZE);
  return { i, j };
}
export type { RoadKind };
