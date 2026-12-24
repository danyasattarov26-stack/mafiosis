import { IS_TOUCH, LITE } from "../config";
import { TINY } from "../core/settings";
// The real Lisbon, baked offline from Overture Maps (OpenStreetMap) and Terrarium elevation by tools/osm/bake.py:
// height grid, ground cover raster, parish raster, road graph, building boxes and named places.
// Coordinates: x = east, z = south, metres from 38.735 N, 9.16 W.

export interface WorldJson {
  origin: { lat: number; lon: number; mLat: number; mLon: number; x0: number; z0: number; w: number; d: number };
  parishes: { name: string; poly: [number, number][][] }[];
  labels: { name: string; x: number; z: number; rank: number }[];
  stations: { name: string; x: number; z: number }[];
  landmarks: Record<string, { name: string; x: number; z: number }>;
  airport: { runways: [number, number][][][]; aprons: [number, number][][][]; taxiways?: [number, number][][][]; helipads?: unknown[] };
  tram28: [number, number][];
  tramStops: { name: string; s: number }[];
  trams: [number, number][][];
  funiculars: [number, number][][];
  rails: { pts: [number, number][] }[];
  piers: { poly?: [number, number][]; pts?: [number, number][] }[];
  lamps: [number, number][];
  benches: [number, number][];
  ferries: { name: string; x: number; z: number }[];
  named: { name: string; x: number; z: number; h: number; area: number }[];
}
export interface RoadsJson {
  nodes: ArrayLike<number>; deck: Record<string, number>; lights: number[]; kinds: string[];
  edges: ArrayLike<number>; names: string[]; foot: Float32Array[];
}

/** Ground cover codes in ground.png */
export const enum G { Land = 0, Water = 1, Park = 2, Forest = 3, Sand = 4, Pitch = 5, Plaza = 6, Apron = 7, Farm = 8, Cemetery = 9, Industrial = 10, AirGrass = 11 }
export const GROUND_RES = 10;
export const PARISH_RES = 40;

export const BCLS = ["", "house", "apartments", "residential", "commercial", "retail", "office", "industrial", "warehouse", "church", "cathedral", "chapel",
  "school", "university", "college", "hospital", "public", "civic", "government", "train_station", "transportation", "stadium", "sports_hall",
  "hotel", "garage", "garages", "roof", "service", "monastery", "castle", "kindergarten", "museum", "parking", "terrace", "semidetached_house", "detached"];

export const data = {
  heightNX: 0, heightNZ: 0, heightRes: 20, heightDm: new Int16Array(0),
  groundW: 0, groundH: 0, ground: new Uint8Array(0),
  parishW: 0, parishH: 0, parish: new Uint8Array(0),
  roads: null as unknown as RoadsJson,
  world: null as unknown as WorldJson,
  /** per building box: x, z, w, d, rot, h */
  bBoxes: new Float32Array(0), bName: new Uint16Array(0), bCls: new Uint8Array(0), bCount: 0,
};

/** the ground cover code of cell k (phones keep two cells to a byte) */
export const cover = LITE() ? (k: number) => (data.ground[k >> 1] >> ((k & 1) << 2)) & 15 : (k: number) => data.ground[k];

const url = (f: string) => `${import.meta.env.BASE_URL}data/${f}`;
export const binFile = (f: string) => bin(f);
async function bin(f: string) {
  // the build ships big binaries gzipped (hosts don't compress them); dev serves them raw
  if (typeof DecompressionStream !== "undefined" && !import.meta.env.DEV) {
    const z = await fetch(url(f + ".gz"));
    if (z.ok) {
      // some hosts send it with Content-Encoding: gzip (the browser already unpacked it), some as a plain file
      const buf = await z.arrayBuffer(), h = new Uint8Array(buf, 0, 2);
      if (h[0] !== 0x1f || h[1] !== 0x8b) return buf;
      return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
    }
  }
  const r = await fetch(url(f));
  if (!r.ok) throw new Error(`${f}: HTTP ${r.status}`);
  return r.arrayBuffer();
}
/** a raw byte raster (LXG1: width, height, then one byte per cell, row-major) */
async function grid(f: string) {
  const b = await bin(f), v = new DataView(b);
  const w = v.getUint32(4, true), h = v.getUint32(8, true);
  return { w, h, px: new Uint8Array(b, 12, w * h) };
}

/** Phones can't hold all of greater Lisbon: the city, the airport and the beaches are complete; beyond, only the big buildings,
 * the main roads and the streets round each station. */
const R = TINY ? 300 : 600; let towns: { x: number; z: number }[] = [];
const whole = (x: number, z: number) => !IS_TOUCH || Math.hypot(x - 1200, z - 2400) < (TINY ? 6000 : 9000) || towns.some((t) => Math.abs(t.x - x) < R && Math.abs(t.z - z) < R);

const unzig = (v: number) => (v >>> 1) ^ -(v & 1);

/** the phone's map: see tools/lite.cjs. One file at a time, and nothing is kept twice */
async function loadLite(tick: (n: string) => void) {
  const m = await fetch(url("m.json")).then((r) => r.json()) as { hx: number; hz: number; gw: number; gh: number; b: number; n: number; e: number; f: number; p: number; roads: RoadsJson };
  const h = new Int16Array(await bin("m_height.bin")); tick("terrain");
  for (let j = 0; j < m.hz; j++) for (let i = 1, k = j * m.hx + 1; i < m.hx; i++, k++) h[k] += h[k - 1];
  data.heightNX = m.hx; data.heightNZ = m.hz; data.heightDm = h;
  data.groundW = m.gw; data.groundH = m.gh; data.ground = new Uint8Array(await bin("m_ground.bin")); tick("ground");
  const sb = await bin("m_sea.bin"), sn = Math.ceil(m.hx / 2) * Math.ceil(m.hz / 2); lite.shore = new Int16Array(sb.slice(0, sn * 2)); lite.sea = new Uint8Array(sb.slice(sn * 2)); tick("coast");
  const pp = await grid("parish.bin"); data.parishW = pp.w; data.parishH = pp.h; data.parish = pp.px;
  const world = data.world = await fetch(url("world.json")).then((r) => r.json() as Promise<WorldJson>); tick("places");
  towns = [...world.stations, ...Object.values(world.landmarks)].filter((t) => Math.hypot(t.x - 1200, t.z - 2400) >= (TINY ? 6000 : 9000));
  const c = await bin("m_city.bin"), roads = data.roads = m.roads; let o = 0; const cut = (bytes: number) => { const s = c.slice(o, o + bytes); o += bytes; return s; };
  data.bCount = m.b; data.bBoxes = new Float32Array(cut(m.b * 24)); const N = new Float32Array(cut(m.n * 8)), E = new Int32Array(cut(m.e * 24)), len = new Uint32Array(cut(m.f * 4)), pts = new Float32Array(cut(m.p * 4));
  data.bName = new Uint16Array(cut(m.b * 2)); data.bCls = new Uint8Array(cut(m.b)); tick("buildings");
  roads.nodes = N; roads.edges = E; const foot: Float32Array[] = []; let q = 0; for (let k = 0; k < m.f; k++) { if (whole(pts[q], pts[q + 1])) foot.push(pts.slice(q, q + len[k])); q += len[k]; } roads.foot = foot;
  if (TINY) { fewer(); thin(roads, N, E); }
  tick("roads");
}
export const lite = { shore: null as Int16Array | null, sea: null as Uint8Array | null };
/** small buildings far from the city are left out on phones */
function fewer() {
  const B = data.bBoxes, n = data.bCount; let m = 0;
  for (let k = 0; k < n; k++) { const o = k * 6; if (B[o + 2] * B[o + 3] < 420 && !whole(B[o], B[o + 1])) continue; B.copyWithin(m * 6, o, o + 6); data.bName[m] = data.bName[k]; data.bCls[m++] = data.bCls[k]; }
  data.bCount = m; data.bBoxes = B.slice(0, m * 6); data.bName = data.bName.slice(0, m); data.bCls = data.bCls.slice(0, m);
}

export async function loadWorldData(onPart?: (name: string) => void) {
  if (LITE()) return loadLite((n) => onPart?.(n));
  const tick = (n: string) => <T>(v: T) => { onPart?.(n); return v; };
  const [hb, gp, pp, [roads, rb], world, bb] = await Promise.all([
    bin("height.bin").then(tick("terrain")), grid("ground.bin").then(tick("ground")), grid("parish.bin").then(tick("parishes")),
    Promise.all([fetch(url("roads.json")).then((r) => r.json() as Promise<RoadsJson>), bin("roads.bin")]).then(tick("roads")),
    fetch(url("world.json")).then((r) => r.json() as Promise<WorldJson>).then(tick("places")),
    bin("buildings.bin").then(tick("buildings")),
  ]);
  const hv = new DataView(hb);
  data.heightNX = hv.getUint32(4, true); data.heightNZ = hv.getUint32(8, true); data.heightRes = hv.getUint32(12, true);
  const hd = new Int16Array(hb, 24, data.heightNX * data.heightNZ);
  if (hv.getUint8(3) === 0x33) for (let j = 0; j < data.heightNZ; j++) for (let i = 1, k = j * data.heightNX + 1; i < data.heightNX; i++, k++) hd[k] += hd[k - 1]; // LXH3: rows delta-coded
  data.heightDm = hd;
  data.groundW = gp.w; data.groundH = gp.h; data.ground = gp.px;
  data.parishW = pp.w; data.parishH = pp.h; data.parish = pp.px;
  data.roads = roads; data.world = world;
  if (IS_TOUCH) towns = [...world.stations, ...Object.values(world.landmarks)].filter((t) => Math.hypot(t.x - 1200, t.z - 2400) >= (TINY ? 6000 : 9000));
  // LXB2: per column, sorted by chunk: x, z (zigzag deltas, dm), w, d (dm), rot (1e-4 rad), h (dm), name, class
  const n = new DataView(bb).getUint32(4, true);
  data.bCount = n;
  const dx = new Uint32Array(bb.slice(8, 8 + n * 4)), dz = new Uint32Array(bb.slice(8 + n * 4, 8 + n * 8));
  const u16 = new Uint16Array(bb.slice(8 + n * 8, 8 + n * 18));
  const B = (data.bBoxes = new Float32Array(n * 6));
  let x = 0, z = 0;
  for (let k = 0; k < n; k++) {
    x += unzig(dx[k]); z += unzig(dz[k]);
    B[k * 6] = x / 10; B[k * 6 + 1] = z / 10; B[k * 6 + 2] = u16[k] / 10; B[k * 6 + 3] = u16[n + k] / 10;
    B[k * 6 + 4] = u16[2 * n + k] / 10000; B[k * 6 + 5] = u16[3 * n + k] / 10;
  }
  data.bName = u16.slice(4 * n, 5 * n);
  data.bCls = new Uint8Array(bb.slice(8 + n * 18, 8 + n * 19)); // a copy, so the packed file can be freed
  if (IS_TOUCH) fewer();
  // LXR1: nodes x, z (zigzag deltas, dm); edges a (delta), b - a, kind, flags, width*10, name+1
  const rv = new DataView(rb), nn = rv.getUint32(4, true), ne = rv.getUint32(8, true);
  let o = 12;
  const u32 = (len: number) => { const a = new Uint32Array(rb.slice(o, o + len * 4)); o += len * 4; return a; };
  const nxs = u32(nn), nzs = u32(nn), ea = u32(ne), eb = u32(ne);
  const ek = new Uint8Array(rb, o, ne), ef = new Uint8Array(rb, o + ne, ne); o += ne * 2;
  const ew = new Uint16Array(rb.slice(o, o + ne * 2)), en = new Uint16Array(rb.slice(o + ne * 2, o + ne * 4));
  const N = new Float32Array(nn * 2);
  x = 0; z = 0;
  for (let i = 0; i < nn; i++) { x += unzig(nxs[i]); z += unzig(nzs[i]); N[i * 2] = x / 10; N[i * 2 + 1] = z / 10; }
  const E = new Int32Array(ne * 6);
  let a = 0;
  for (let i = 0; i < ne; i++) {
    a += unzig(ea[i]);
    E[i * 6] = a; E[i * 6 + 1] = a + unzig(eb[i]); E[i * 6 + 2] = ek[i]; E[i * 6 + 3] = ew[i]; E[i * 6 + 4] = ef[i]; E[i * 6 + 5] = en[i] - 1;
  }
  roads.nodes = N; roads.edges = E;
  if (IS_TOUCH) thin(roads, N, E);
  // footways as flat x,z float arrays (far smaller than arrays of pairs)
  roads.foot = (roads.foot as unknown as [number, number][][]).filter((pl) => whole(pl[0][0], pl[0][1])).map((pl) => { const f = new Float32Array(pl.length * 2); pl.forEach(([x, z], i) => { f[i * 2] = x; f[i * 2 + 1] = z; }); return f; });
  if (import.meta.env.DEV) (window as any).__bake?.("load", { data });
}

/** drop the side streets far from the city and number the road points that are left afresh */
function thin(roads: RoadsJson, N: Float32Array, E: Int32Array) {
  const id = new Int32Array(N.length / 2).fill(-1), main = [roads.kinds.indexOf("motorway"), roads.kinds.indexOf("avenue")];
  let m = 0, c = 0;
  const node = (i: number) => { if (id[i] < 0) id[i] = c++; return id[i]; };
  for (let o = 0; o < E.length; o += 6) {
    const a = E[o], b = E[o + 1];
    if (!main.includes(E[o + 2]) && !whole(N[a * 2], N[a * 2 + 1]) && !whole(N[b * 2], N[b * 2 + 1])) continue;
    const A = node(a), B = node(b); E.copyWithin(m, o, o + 6); E[m] = A; E[m + 1] = B; m += 6;
  }
  const P = new Float32Array(c * 2), deck: Record<string, number> = {};
  for (let i = 0; i < id.length; i++) if (id[i] >= 0) { P[id[i] * 2] = N[i * 2]; P[id[i] * 2 + 1] = N[i * 2 + 1]; const d = roads.deck[i]; if (d !== undefined) deck[id[i]] = d; }
  roads.nodes = P; roads.edges = E.slice(0, m); roads.deck = deck; roads.lights = roads.lights.map((i) => id[i]).filter((i) => i >= 0);
}
