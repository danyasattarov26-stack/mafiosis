// The real road network (OpenStreetMap via Overture): a graph of nodes and edges with kinds, widths, names,
// bridge decks, one-way flags and traffic signals, plus a spatial grid for nearest-road queries.
import { WORLD_D, WORLD_W, WORLD_X0, WORLD_Z0 } from "../config";
import { data } from "./data";
import { heightAt } from "./heightmap";

export type RoadKind = "motorway" | "avenue" | "street" | "alley" | "dirt" | "pedestrian";
// Nodes and edges are thin views over typed arrays: the bigger map has ~660k nodes and ~680k edges, and plain
// objects with their own edge arrays cost ~180 MB of heap (too much for phones). Same fields as before.
let NX = new Float32Array(0), NZ = new Float32Array(0), NY = new Float32Array(0), NL = new Uint8Array(0);
let NES = new Int32Array(0), NEL = new Int32Array(0);
let EA = new Int32Array(0), EB = new Int32Array(0), EW = new Float32Array(0), ELEN = new Float32Array(0), EN = new Int32Array(0);
let EK = new Uint8Array(0), EF = new Uint8Array(0);
let KINDS: RoadKind[] = [], NAMES: string[] = [];
export class RoadNode {
  constructor(readonly id: number) {}
  get x() { return NX[this.id]; }
  get z() { return NZ[this.id]; }
  /** deck height on bridges, else NaN */
  get y() { return NY[this.id]; }
  set y(v: number) { NY[this.id] = v; }
  get edges() { return NEL.subarray(NES[this.id], NES[this.id + 1]); }
  get light() { return NL[this.id] === 1; }
}
export class RoadEdge {
  constructor(readonly id: number) {}
  get a() { return EA[this.id]; }
  get b() { return EB[this.id]; }
  get width() { return EW[this.id]; }
  get kind() { return KINDS[EK[this.id]]; }
  get len() { return ELEN[this.id]; }
  get tram() { return (EF[this.id] & 4) !== 0; }
  set tram(v: boolean) { EF[this.id] = v ? EF[this.id] | 4 : EF[this.id] & ~4; }
  get bridge() { return (EF[this.id] & 1) !== 0; }
  set bridge(v: boolean) { EF[this.id] = v ? EF[this.id] | 1 : EF[this.id] & ~1; }
  /** one-way, travel a → b */
  get oneway() { return (EF[this.id] & 2) !== 0; }
  get name() { return EN[this.id] >= 0 ? NAMES[EN[this.id]] ?? "" : ""; }
}

export const ROAD_WIDTH: Record<RoadKind, number> = { motorway: 11, avenue: 9.5, street: 7.5, alley: 4.5, dirt: 4, pedestrian: 7 };
/** kinds cars may use */
export const DRIVABLE: Record<RoadKind, boolean> = { motorway: true, avenue: true, street: true, alley: true, dirt: true, pedestrian: false };

export const nodes: RoadNode[] = [];
export const edges: RoadEdge[] = [];
/** Tram 28: Martim Moniz → Graça → Sé → Baixa → Chiado → Estrela → Prazeres */
export let TRAM_ROUTE: [number, number][] = [];

// ---- spatial grid of edges (64 m cells), CSR layout ----
const CELL = 64, GN = Math.ceil(WORLD_W / CELL), GNZ = Math.ceil(WORLD_D / CELL);
let cellStart = new Int32Array(0), cellEdges = new Int32Array(0);
const cellOf = (v: number) => Math.min(GN - 1, Math.max(0, Math.floor((v - WORLD_X0) / CELL)));
const cellOfZ = (v: number) => Math.min(GNZ - 1, Math.max(0, Math.floor((v - WORLD_Z0) / CELL)));

export function buildRoads() {
  const R = data.roads;
  nodes.length = 0; edges.length = 0;
  const nn = R.nodes.length / 2, ne = R.edges.length / 6, E = R.edges;
  NX = new Float32Array(nn); NZ = new Float32Array(nn); NY = new Float32Array(nn).fill(NaN); NL = new Uint8Array(nn);
  for (let i = 0; i < nn; i++) { NX[i] = R.nodes[i * 2]; NZ[i] = R.nodes[i * 2 + 1]; const d = R.deck[i]; if (d !== undefined) NY[i] = d; }
  for (const i of R.lights) NL[i] = 1;
  KINDS = R.kinds as RoadKind[]; NAMES = R.names;
  EA = new Int32Array(ne); EB = new Int32Array(ne); EW = new Float32Array(ne); ELEN = new Float32Array(ne); EN = new Int32Array(ne);
  EK = new Uint8Array(ne); EF = new Uint8Array(ne);
  NES = new Int32Array(nn + 1);
  for (let j = 0; j < ne; j++) {
    const k = j * 6, a = E[k], b = E[k + 1];
    EA[j] = a; EB[j] = b; EK[j] = E[k + 2]; EW[j] = E[k + 3] / 10; EF[j] = E[k + 4] & 3; EN[j] = E[k + 5];
    ELEN[j] = Math.max(0.01, Math.hypot(NX[b] - NX[a], NZ[b] - NZ[a]));
    NES[a + 1]++; NES[b + 1]++;
  }
  for (let i = 0; i < nn; i++) NES[i + 1] += NES[i];
  NEL = new Int32Array(NES[nn]);
  const fillN = NES.slice(0, nn);
  for (let j = 0; j < ne; j++) { NEL[fillN[EA[j]]++] = j; NEL[fillN[EB[j]]++] = j; }
  for (let i = 0; i < nn; i++) nodes.push(new RoadNode(i));
  for (let j = 0; j < ne; j++) edges.push(new RoadEdge(j));
  R.nodes = new Float32Array(0) as typeof R.nodes; R.edges = new Int32Array(0) as typeof R.edges; // copied above
  // the bridge flag on an edge whose ends are on the ground at both ends of a deck chain: give its nodes deck heights
  fixPonte25();
  for (const e of edges) if (e.bridge) for (const id of [e.a, e.b]) { const n = nodes[id]; if (Number.isNaN(n.y)) n.y = heightAt(n.x, n.z); }
  easeDecks();
  // spatial grid
  const counts = new Int32Array(GN * GNZ + 1);
  const cells = (e: RoadEdge, f: (c: number) => void) => {
    const A = nodes[e.a], B = nodes[e.b];
    const pad = e.width / 2 + 2;
    const i0 = cellOf(Math.min(A.x, B.x) - pad), i1 = cellOf(Math.max(A.x, B.x) + pad), j0 = cellOfZ(Math.min(A.z, B.z) - pad), j1 = cellOfZ(Math.max(A.z, B.z) + pad);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) f(j * GN + i);
  };
  for (const e of edges) cells(e, (c) => counts[c + 1]++);
  for (let c = 0; c < GN * GNZ; c++) counts[c + 1] += counts[c];
  cellStart = counts;
  cellEdges = new Int32Array(counts[GN * GNZ]);
  const fill = counts.slice(0, GN * GNZ);
  for (const e of edges) cells(e, (c) => { cellEdges[fill[c]++] = e.id; });
  // tram 28: mark the edges it runs along
  TRAM_ROUTE = data.world.tram28;
  for (let i = 0; i + 1 < TRAM_ROUTE.length; i++) {
    const [ax, az] = TRAM_ROUTE[i], [bx, bz] = TRAM_ROUTE[i + 1];
    edgesNear((ax + bx) / 2, (az + bz) / 2, 2, (e) => {
      const A = nodes[e.a], B = nodes[e.b];
      const same = (Math.hypot(A.x - ax, A.z - az) < 1 && Math.hypot(B.x - bx, B.z - bz) < 1) || (Math.hypot(A.x - bx, A.z - bz) < 1 && Math.hypot(B.x - ax, B.z - az) < 1);
      if (same) e.tram = true;
    });
  }
}

/** a deck has to meet the road it comes from: its ends lie on the ground, and the ramp between is no steeper than a
 * real one. Decks are only baked at some points, so without this a car hits a step at the foot of a bridge. */
function easeDecks() {
  const ends = new Set<number>(), E: RoadEdge[] = [], fixed = (e: RoadEdge) => e.name === "Ponte 25 de Abril";
  for (const e of edges) if (e.bridge) { if (fixed(e)) continue; E.push(e); for (const id of [e.a, e.b]) { let g = false, keep = false; for (const k of NEL.subarray(NES[id], NES[id + 1])) { const q = edges[k]; if (!q.bridge && DRIVABLE[q.kind]) g = true; if (q.bridge && fixed(q)) keep = true; } if (g && !keep) ends.add(id); else if (keep) ends.add(-id - 1); } }
  for (const id of ends) if (id >= 0) NY[id] = heightAt(NX[id], NZ[id]);
  for (let pass = 0; pass < 24; pass++) { let left = 0; for (const e of E) { const a = e.a, b = e.b, d = NY[b] - NY[a], over = Math.abs(d) - 0.085 * e.len; if (over <= 0.02) continue; left++; const A = !ends.has(a) && !ends.has(-a - 1), B = !ends.has(b) && !ends.has(-b - 1), s = Math.sign(d) * over; if (A && B) { NY[a] += s / 2; NY[b] -= s / 2; } else if (A) NY[a] += s; else if (B) NY[b] -= s; } if (!left) break; }
}

/** Ponte 25 de Abril: the baked deck heights sag into the river on one carriageway, so lay both on the real
 * profile (62–66 m over the water between the towers) from Alcântara to the Almada cliff. */
export const PONTE = { north: { x: -1653.8, z: 4073 }, south: { x: -1315.2, z: 6025 }, towers: [4551.6, 5549.8] as number[] };
const PONTE_PROFILE: [number, number][] = [[2940, 43.5], [3650, 47], [4075, 52], [4552, 62], [5550, 66], [6025, 61.5], [6170, 61.7]];
export function ponteDeck(z: number) {
  const P = PONTE_PROFILE;
  if (z <= P[0][0]) return P[0][1];
  for (let i = 1; i < P.length; i++) if (z <= P[i][0]) { const [z0, y0] = P[i - 1], [z1, y1] = P[i]; return y0 + ((y1 - y0) * (z - z0)) / (z1 - z0); }
  return P[P.length - 1][1];
}
/** x of the bridge's centre line at z */
export const ponteX = (z: number) => PONTE.north.x + ((z - PONTE.north.z) * (PONTE.south.x - PONTE.north.x)) / (PONTE.south.z - PONTE.north.z);
function fixPonte25() {
  for (const e of edges) {
    if (e.name !== "Ponte 25 de Abril") continue;
    const A = nodes[e.a], B = nodes[e.b];
    if (Math.max(A.z, B.z) > 6175 || Math.min(A.z, B.z) < 2930) continue;
    e.bridge = true;
    A.y = ponteDeck(A.z); B.y = ponteDeck(B.z);
  }
}

/** Call f for each edge whose padded bounds touch the square of half-size r around (x,z) (each edge at most once). */
const seenStamp = { v: 1, arr: new Uint32Array(0) };
export function edgesNear(x: number, z: number, r: number, f: (e: RoadEdge) => void) {
  if (seenStamp.arr.length !== edges.length) seenStamp.arr = new Uint32Array(edges.length);
  const stamp = ++seenStamp.v;
  const i0 = cellOf(x - r), i1 = cellOf(x + r), j0 = cellOfZ(z - r), j1 = cellOfZ(z + r);
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const c = j * GN + i;
    for (let k = cellStart[c]; k < cellStart[c + 1]; k++) {
      const id = cellEdges[k];
      if (seenStamp.arr[id] === stamp) continue;
      seenStamp.arr[id] = stamp;
      f(edges[id]);
    }
  }
}

/** Nearest point on the road network to (x,z), searching within `within` metres. */
export function nearestRoad(x: number, z: number, within = 200, filter?: (e: RoadEdge) => boolean) {
  let best = { d: 1e9, e: -1, t: 0, x: 0, z: 0 };
  for (let r = 40; r <= within * 2; r *= 2) {
    edgesNear(x, z, r, (e) => {
      if (filter && !filter(e)) return;
      const a = nodes[e.a], b = nodes[e.b];
      const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz || 1;
      let t = ((x - a.x) * dx + (z - a.z) * dz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const px = a.x + dx * t, pz = a.z + dz * t, d = Math.hypot(px - x, pz - z);
      if (d < best.d) best = { d, e: e.id, t, x: px, z: pz };
    });
    if (best.d <= r) break;
  }
  return best;
}

/** Surface height along an edge at fraction t (deck on bridges). */
export function roadY(e: RoadEdge, t: number, x: number, z: number) {
  if (!e.bridge) return heightAt(x, z);
  const ya = nodes[e.a].y, yb = nodes[e.b].y;
  return ya + (yb - ya) * t;
}

/** Is (x,z) on a bridge deck? Returns the deck height, or NaN. */
export function deckAt(x: number, z: number, y?: number) {
  let out = NaN, bestD = 1e9;
  edgesNear(x, z, 12, (e) => {
    if (!e.bridge) return;
    const a = nodes[e.a], b = nodes[e.b];
    const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz || 1;
    let t = ((x - a.x) * dx + (z - a.z) * dz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
    const d = Math.hypot(a.x + dx * t - x, a.z + dz * t - z);
    if (d > e.width / 2 + 0.5) return;
    const dy = a.y + (b.y - a.y) * t;
    // with a reference height, prefer the deck nearest to it (stacked interchanges)
    const score = y === undefined ? d : Math.abs(dy - y);
    if (score < bestD) { bestD = score; out = dy; }
  });
  return out;
}
