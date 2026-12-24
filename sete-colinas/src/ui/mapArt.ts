import { WONDERLAND } from "../world/wonderland";
// The city map, drawn once into a canvas: hill-shaded land coloured by ground cover, the river, buildings,
// roads, bridges and the tram line. Shared by the minimap and the full-screen map, which draw the roads near
// the view as vectors on top so they stay sharp. Also road-graph routing for the GPS line.
import { TINY } from "../core/settings";
import { IS_TOUCH, HEIGHT_RES, WORLD_D, WORLD_W, WORLD_X0, WORLD_Z0 } from "../config";
import { heights, HS, HNX, HNZ } from "../world/heightmap";
import { nodes, edges, edgesNear, TRAM_ROUTE, RoadEdge } from "../world/roads";
import { allBuildings } from "../world/cityGen";
import { cover, data, GROUND_RES } from "../world/data";
import { LAND_COLORS } from "../world/raster";

export const MAP_PX = TINY ? 1024 : IS_TOUCH ? 1536 : 4096;
export const MAP_PZ = Math.round((MAP_PX * WORLD_D) / WORLD_W);
const S = MAP_PX / WORLD_W;
/** world → map pixel */
export const mx = (x: number) => (x - WORLD_X0) * S;
export const mz = (z: number) => (z - WORLD_Z0) * S;

export let mapCanvas: HTMLCanvasElement | null = null;

/** place names: rank 0 = freguesia, 2 = neighbourhood */
export const districtLabels: { name: string; x: number; z: number; rank: number }[] = [];

const ROAD_FILL: Record<string, string> = { motorway: "#f2c14e", avenue: "#fff4dc", street: "#fbfaf6", alley: "#f1ede4", dirt: "#c9b48c", pedestrian: "#e9e1d0" };
const ROAD_ORDER = ["dirt", "pedestrian", "alley", "street", "avenue", "motorway"];

// ---- buildings as vector footprints for the zoomed-in map, bucketed in 200 m cells
let bGrid: Map<number, number[]> | null = null, bCount = 0;
const bCell = (x: number, z: number) => Math.floor((x - WORLD_X0) / 200) * 4096 + Math.floor((z - WORLD_Z0) / 200);
function buildingGrid() {
  if (bGrid && bCount === allBuildings.length) return bGrid;
  bGrid = new Map(); bCount = allBuildings.length;
  allBuildings.forEach((b, i) => { const k = bCell(b.x, b.z); (bGrid!.get(k) ?? bGrid!.set(k, []).get(k)!).push(i); });
  return bGrid;
}
/** fill building footprints within the rectangle around (x, z) */
export function fillBuildings(g: CanvasRenderingContext2D, x: number, z: number, hw: number, hh: number, X: (x: number) => number, Z: (z: number) => number, ppm: number, fill?: string) {
  const grid = buildingGrid();
  const i0 = Math.floor((x - hw - WORLD_X0) / 200), i1 = Math.floor((x + hw - WORLD_X0) / 200);
  const j0 = Math.floor((z - hh - WORLD_Z0) / 200), j1 = Math.floor((z + hh - WORLD_Z0) / 200);
  g.beginPath();
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    const l = grid.get(i * 4096 + j);
    if (!l) continue;
    for (const k of l) {
      const b = allBuildings[k];
      const c = Math.cos(b.rot), s = Math.sin(b.rot), hx = b.w / 2, hz = b.d / 2;
      // corners: local (±hx, ±hz) rotated about y (three.js: x' = x c + z s, z' = −x s + z c)
      const px = (u: number, v: number) => X(b.x + u * c + v * s), pz = (u: number, v: number) => Z(b.z - u * s + v * c);
      g.moveTo(px(-hx, -hz), pz(-hx, -hz)); g.lineTo(px(hx, -hz), pz(hx, -hz)); g.lineTo(px(hx, hz), pz(hx, hz)); g.lineTo(px(-hx, hz), pz(-hx, hz)); g.closePath();
    }
  }
  g.fillStyle = fill ?? "#d8c7ad"; g.fill();
  if (!fill && ppm > 1.2) { g.strokeStyle = "#b8a486"; g.lineWidth = 1; g.stroke(); }
}

/** a short form of a place name for the map: no parentheses, first of a "X e Y" union */
export const shortName = (n: string) => n.split(/[(,]/)[0].split(/ e (?=[A-ZÁÉÍÓÚ])/)[0].trim();

/** Draw road edges as strokes: casing then fill, grouped by kind. */
export function strokeRoads(g: CanvasRenderingContext2D, list: RoadEdge[], X: (x: number) => number, Z: (z: number) => number, ppm: number, minW = 0.8) {
  g.lineCap = "round"; g.lineJoin = "round";
  const byKind = new Map<string, RoadEdge[]>();
  for (const e of list) (byKind.get(e.kind) ?? byKind.set(e.kind, []).get(e.kind)!).push(e);
  for (const pass of [0, 1]) for (const kind of ROAD_ORDER) {
    const l = byKind.get(kind);
    if (!l) continue;
    const w = Math.max(minW, (kind === "motorway" ? 13 : kind === "avenue" ? 11 : kind === "street" ? 8 : 5) * ppm);
    if (pass === 0 && w < 2) continue;
    g.lineWidth = pass === 0 ? w + Math.max(1.2, w * 0.25) : w;
    g.strokeStyle = pass === 0 ? (kind === "dirt" ? "rgba(120,96,60,.5)" : "#8d8577") : ROAD_FILL[kind];
    g.beginPath();
    for (const e of l) { const a = nodes[e.a], b = nodes[e.b]; g.moveTo(X(a.x), Z(a.z)); g.lineTo(X(b.x), Z(b.z)); }
    g.stroke();
    if (pass === 1) {
      // bridges over the river in Lisbon red
      const br = l.filter((e) => e.bridge && e.name.startsWith("Ponte"));
      if (br.length) {
        g.strokeStyle = "#c8412b"; g.lineWidth = Math.max(w, 3);
        g.beginPath();
        for (const e of br) { const a = nodes[e.a], b = nodes[e.b]; g.moveTo(X(a.x), Z(a.z)); g.lineTo(X(b.x), Z(b.z)); }
        g.stroke();
      }
    }
  }
}
/** the road edges within r of (x,z) */
export function roadsNear(x: number, z: number, r: number) {
  const out: RoadEdge[] = [];
  edgesNear(x, z, r, (e) => out.push(e));
  return out;
}

export function buildMapArt() {
  const c = document.createElement("canvas");
  c.width = MAP_PX; c.height = MAP_PZ;
  const g = c.getContext("2d")!;
  // ---- land cover, hill-shaded, and water, at the ground raster's 5 m ----
  const F = TINY ? 4 : IS_TOUCH ? 3 : 1, GW = data.groundW, N = Math.floor(GW / F), NZ = Math.floor(data.groundH / F);
  const img = g.createImageData(N, NZ);
  const d = img.data;
  const pal = LAND_COLORS.map((col) => [col.r, col.g, col.b].map((v) => Math.round(Math.pow(v, 1 / 2.2) * 255)));
  const hAt = (i: number, j: number) => heights[Math.min(HNZ - 1, Math.round((j * F * GROUND_RES) / HEIGHT_RES)) * HNX + Math.min(HNX - 1, Math.round((i * F * GROUND_RES) / HEIGHT_RES))] * HS;
  for (let j = 0; j < NZ; j++) for (let i = 0; i < N; i++) {
    const k = (j * N + i) * 4, code = cover(j * F * GW + i * F);
    const h = hAt(i, j);
    if (code === 1 || h < 0.2) {
      const depth = Math.min(1, Math.max(0, -h / 14));
      d[k] = 60 - depth * 22; d[k + 1] = 116 - depth * 30; d[k + 2] = 160 - depth * 30;
    } else {
      const hx = hAt(i + 2, j) - h, hz = hAt(i, j + 2) - h;
      const shade = Math.max(-1, Math.min(1, (hx + hz) * 0.16));
      const p = code === 0 ? [236, 228, 212] : pal[code] ?? pal[0];
      const lift = code === 0 ? 0 : 0.25; // lighten cover colours towards paper
      for (let q = 0; q < 3; q++) d[k + q] = (p[q] + (240 - p[q]) * lift) - shade * 26 - Math.min(18, h * 0.12);
    }
    d[k + 3] = 255;
  }
  const tmp = document.createElement("canvas");
  tmp.width = N; tmp.height = NZ;
  tmp.getContext("2d")!.putImageData(img, 0, 0);
  g.imageSmoothingEnabled = true;
  g.drawImage(tmp, 0, 0, MAP_PX, MAP_PZ);
  // ---- buildings: small ones straight into pixels, big ones as one path ----
  const bi = g.getImageData(0, 0, MAP_PX, MAP_PZ), bd = bi.data;
  const big: typeof allBuildings = [];
  for (const b of allBuildings) {
    if (b.w * S > 3 || b.d * S > 3) { big.push(b); continue; }
    const px = Math.floor(mx(b.x)), pz = Math.floor(mz(b.z));
    if (px < 0 || pz < 0 || px >= MAP_PX || pz >= MAP_PZ) continue;
    const k = (pz * MAP_PX + px) * 4, f = Math.min(0.9, 0.35 + b.w * b.d * S * S * 0.6);
    bd[k] += (190 - bd[k]) * f; bd[k + 1] += (146 - bd[k + 1]) * f; bd[k + 2] += (116 - bd[k + 2]) * f;
  }
  g.putImageData(bi, 0, 0);
  g.fillStyle = "rgba(190,146,116,0.9)";
  g.beginPath();
  for (const b of big) {
    const c0 = Math.cos(b.rot), s0 = Math.sin(b.rot), hw = b.w / 2, hd = b.d / 2;
    // local +x → (cos, -sin), local +z → (sin, cos)
    g.moveTo(mx(b.x - hw * c0 - hd * s0), mz(b.z + hw * s0 - hd * c0)); g.lineTo(mx(b.x + hw * c0 - hd * s0), mz(b.z - hw * s0 - hd * c0));
    g.lineTo(mx(b.x + hw * c0 + hd * s0), mz(b.z - hw * s0 + hd * c0)); g.lineTo(mx(b.x - hw * c0 + hd * s0), mz(b.z + hw * s0 + hd * c0)); g.closePath();
  }
  g.fill();
  // ---- roads ----
  strokeRoads(g, edges, mx, mz, S, 0.7);
  // tram 28
  g.setLineDash([6, 5]); g.strokeStyle = "#e0a800"; g.lineWidth = 2;
  g.beginPath(); TRAM_ROUTE.forEach((p, i) => (i ? g.lineTo(mx(p[0]), mz(p[1])) : g.moveTo(mx(p[0]), mz(p[1])))); g.stroke();
  g.setLineDash([]);
  mapCanvas = c;
  districtLabels.length = 0;
  for (const l of data.world.labels) districtLabels.push({ name: l.name, x: l.x, z: l.z, rank: l.rank });
  districtLabels.push({ name: "Cascais Wonderland", x: WONDERLAND.park.x, z: WONDERLAND.park.z - 120, rank: 2 });
  return c;
}

// ---------- routing (A* on the road graph) ----------
const drivable = (k: string) => k !== "alley" && k !== "pedestrian";
export function nearestNode(x: number, z: number) {
  let best = -1, bd = 1e18;
  for (const n of nodes) {
    if (!n.edges.some((e) => drivable(edges[e].kind))) continue;
    const d = (n.x - x) ** 2 + (n.z - z) ** 2;
    if (d < bd) { bd = d; best = n.id; }
  }
  return best;
}

/** shortest road route between two points, as world points (start → goal) */
export function route(x0: number, z0: number, x1: number, z1: number): { x: number; z: number }[] {
  const a = nearestNode(x0, z0), b = nearestNode(x1, z1);
  if (a < 0 || b < 0) return [];
  const N = nodes.length;
  const gScore = new Float64Array(N).fill(Infinity), from = new Int32Array(N).fill(-1), closed = new Uint8Array(N);
  const h = (i: number) => Math.hypot(nodes[i].x - nodes[b].x, nodes[i].z - nodes[b].z);
  // binary heap of [f, node]
  const heap: [number, number][] = [];
  const push = (f: number, i: number) => {
    heap.push([f, i]);
    let k = heap.length - 1;
    while (k > 0) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; }
  };
  const pop = () => {
    const top = heap[0], last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let k = 0;
      for (;;) {
        const l = 2 * k + 1, r = l + 1;
        let m = k;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === k) break;
        [heap[m], heap[k]] = [heap[k], heap[m]]; k = m;
      }
    }
    return top;
  };
  gScore[a] = 0; push(h(a), a);
  while (heap.length) {
    const [, i] = pop();
    if (closed[i]) continue;
    if (i === b) break;
    closed[i] = 1;
    for (const ei of nodes[i].edges) {
      const e = edges[ei];
      if (!drivable(e.kind) || (e.oneway && e.a !== i)) continue;
      const j = e.a === i ? e.b : e.a;
      // prefer big roads a little
      const cost = e.len * (e.kind === "motorway" ? 0.8 : e.kind === "avenue" ? 0.9 : e.kind === "dirt" ? 1.6 : 1);
      const ng = gScore[i] + cost;
      if (ng < gScore[j]) { gScore[j] = ng; from[j] = i; push(ng + h(j) * 0.8, j); }
    }
  }
  if (from[b] < 0 && a !== b) return [];
  const out: { x: number; z: number }[] = [{ x: x1, z: z1 }];
  for (let i = b; i >= 0; i = from[i]) { out.push({ x: nodes[i].x, z: nodes[i].z }); if (i === a) break; }
  out.push({ x: x0, z: z0 });
  return out.reverse();
}

// ---------- sharp map tiles ----------
// The big map and the minimap are drawn from 256 px tiles rendered at the zoom you're looking at: ground cover
// with smooth edges (each pixel takes the cover that wins the bilinear vote of the 10 m raster), hill shading,
// water, every building footprint and the roads, all as vectors. Tiles are cached and built a few per frame;
// until one is ready the coarse whole-city picture shows through underneath.
const TILE = 256;
const tiles = new Map<string, { c: HTMLCanvasElement; used: number }>();
// phones: Safari kills the tab when canvases pile up, so keep few and free them for real (width 0)
const TILE_CAP = IS_TOUCH ? 64 : 200;
let IMG: ImageData | null = null;
let tileClock = 0;
const levelPpm = (z: number) => Math.pow(2, z) / 16;
let PAL: number[][] | null = null;
const WX = new Float32Array(4), WZ = new Float32Array(4), VOTE = new Float32Array(16);
function bspline(t: number, w: Float32Array) {
  const t2 = t * t, t3 = t2 * t;
  w[0] = (1 - 3 * t + 3 * t2 - t3) / 6; w[1] = (4 - 6 * t2 + 3 * t3) / 6; w[2] = (1 + 3 * t + 3 * t2 - 3 * t3) / 6; w[3] = t3 / 6;
}

function groundCode(i: number, j: number) {
  i = Math.max(0, Math.min(data.groundW - 1, i)); j = Math.max(0, Math.min(data.groundH - 1, j));
  return cover(j * data.groundW + i);
}
function heightBil(x: number, z: number) {
  const fx = Math.max(0, Math.min(HNX - 1.001, (x - WORLD_X0) / HEIGHT_RES)), fz = Math.max(0, Math.min(HNZ - 1.001, (z - WORLD_Z0) / HEIGHT_RES));
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * HNX + i;
  return ((heights[k] * (1 - u) + heights[k + 1] * u) * (1 - v) + (heights[k + HNX] * (1 - u) + heights[k + HNX + 1] * u) * v) * HS;
}

function renderTile(z: number, tx: number, tz: number) {
  const ppm = levelPpm(z), m = TILE / ppm, x0 = WORLD_X0 + tx * m, z0 = WORLD_Z0 + tz * m;
  const c = document.createElement("canvas"); c.width = c.height = TILE;
  const g = c.getContext("2d")!;
  PAL ??= LAND_COLORS.map((col) => [col.r, col.g, col.b].map((v) => Math.round(Math.pow(v, 1 / 2.2) * 255)));
  // ---- ground: smooth cover edges, water, hill shade ----
  const img = (IMG ??= g.createImageData(TILE, TILE)), d = img.data;
  const step = 1 / ppm, sh = Math.max(4, step * 2);
  for (let py = 0; py < TILE; py++) {
    const wz = z0 + (py + 0.5) * step;
    const gz = (wz - WORLD_Z0) / GROUND_RES - 0.5, j = Math.floor(gz);
    bspline(gz - j, WZ);
    for (let px = 0; px < TILE; px++) {
      const wx = x0 + (px + 0.5) * step;
      const gx = (wx - WORLD_X0) / GROUND_RES - 0.5, i = Math.floor(gx);
      // cubic B-spline vote over the 4×4 cells around: the cover with the most weight wins, so the 10 m
      // raster's stair-steps come out as smooth curves
      let code = groundCode(i, j), same = true;
      for (let q = 0; q < 16 && same; q++) if (groundCode(i - 1 + (q & 3), j - 1 + (q >> 2)) !== code) same = false;
      if (!same) {
        bspline(gx - i, WX); VOTE.fill(0);
        for (let q = 0; q < 16; q++) VOTE[groundCode(i - 1 + (q & 3), j - 1 + (q >> 2))] += WX[q & 3] * WZ[q >> 2];
        let best = -1; for (let c = 0; c < VOTE.length; c++) if (VOTE[c] > best) { best = VOTE[c]; code = c; }
      }
      const h = heightBil(wx, wz), k = (py * TILE + px) * 4;
      if (code === 1 || h < 0.2) {
        const depth = Math.min(1, Math.max(0, -h / 14));
        d[k] = 60 - depth * 22; d[k + 1] = 116 - depth * 30; d[k + 2] = 160 - depth * 30;
      } else {
        const hx = heightBil(wx + sh, wz) - h, hz = heightBil(wx, wz + sh) - h;
        const shade = Math.max(-1, Math.min(1, (hx + hz) * 0.16 * (20 / sh)));
        const p = code === 0 ? [236, 228, 212] : PAL[code] ?? PAL[0];
        const lift = code === 0 ? 0 : 0.25;
        for (let q = 0; q < 3; q++) d[k + q] = (p[q] + (240 - p[q]) * lift) - shade * 26 - Math.min(18, h * 0.12);
      }
      d[k + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const X = (x: number) => (x - x0) * ppm, Z = (zz: number) => (zz - z0) * ppm;
  const cx = x0 + m / 2, cz = z0 + m / 2;
  // ---- buildings ----
  if (ppm >= 0.06) fillBuildings(g, cx, cz, m / 2 + 40, m / 2 + 40, X, Z, ppm, ppm < 0.3 ? "rgba(190,146,116,0.85)" : undefined);
  else { // far out: one soft dot per building
    g.fillStyle = "rgba(190,146,116,0.35)";
    for (const b of allBuildings) { if (b.x < x0 || b.x > x0 + m || b.z < z0 || b.z > z0 + m) continue; const s = Math.max(0.8, Math.sqrt(b.w * b.d) * ppm); g.fillRect(X(b.x) - s / 2, Z(b.z) - s / 2, s, s); }
  }
  // ---- roads and the tram ----
  const minor = ppm > 0.55 ? 0 : ppm > 0.2 ? 1 : 2;
  const list = roadsNear(cx, cz, m * 0.75).filter((e) => minor === 0 || (minor === 1 ? e.kind !== "alley" && e.kind !== "dirt" && e.kind !== "pedestrian" : e.kind === "motorway" || e.kind === "avenue" || ppm > 0.1));
  strokeRoads(g, list, X, Z, ppm, ppm < 0.1 ? 0.7 : 1);
  g.setLineDash([6, 5]); g.strokeStyle = "#e0a800"; g.lineWidth = 2;
  g.beginPath(); TRAM_ROUTE.forEach((p, i) => (i ? g.lineTo(X(p[0]), Z(p[1])) : g.moveTo(X(p[0]), Z(p[1])))); g.stroke();
  g.setLineDash([]);
  return c;
}

/**
 * Draw the map around world (cx, cz) at `ppm` screen px per metre, with (cx, cz) at screen (ox, oy) in the
 * context's current transform, covering hw × hh metres either side. Builds missing tiles within `budget` ms.
 * Returns true when everything visible was sharp.
 */
export function drawTiles(g: CanvasRenderingContext2D, cx: number, cz: number, ppm: number, ox: number, oy: number, hw: number, hh: number, dpr: number, budget: number) {
  const z = Math.max(0, Math.min(8, Math.ceil(Math.log2(ppm * dpr * 16) - 0.15)));
  // zoomed out this far the whole-map picture is already as sharp as a tile would be: no tiles at all
  if (levelPpm(z) <= (MAP_PX / WORLD_W) * 1.6) return true;
  const tp = levelPpm(z), m = TILE / tp, t0 = performance.now();
  const i0 = Math.floor((cx - hw - WORLD_X0) / m), i1 = Math.floor((cx + hw - WORLD_X0) / m);
  const j0 = Math.floor((cz - hh - WORLD_Z0) / m), j1 = Math.floor((cz + hh - WORLD_Z0) / m);
  const maxI = Math.ceil(WORLD_W / m) - 1, maxJ = Math.ceil(WORLD_D / m) - 1;
  // build the ones nearest the centre first
  const want: [number, number, number][] = [];
  for (let j = Math.max(0, j0); j <= Math.min(maxJ, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(maxI, i1); i++) {
    want.push([i, j, Math.hypot(WORLD_X0 + (i + 0.5) * m - cx, WORLD_Z0 + (j + 0.5) * m - cz)]);
  }
  want.sort((a, b) => a[2] - b[2]);
  let done = true; tileClock++;
  g.imageSmoothingEnabled = true;
  const size = m * ppm + 0.6; // a hair of overlap hides seams
  for (const [i, j] of want) {
    const key = `${z}/${i}/${j}`;
    let t = tiles.get(key);
    if (!t && performance.now() - t0 < budget) { t = { c: renderTile(z, i, j), used: 0 }; tiles.set(key, t); }
    const sx = ox + (WORLD_X0 + i * m - cx) * ppm, sy = oy + (WORLD_Z0 + j * m - cz) * ppm;
    if (t) { t.used = tileClock; g.drawImage(t.c, sx, sy, size, size); continue; }
    done = false;
    // a coarser tile already made stands in, scaled up
    for (let zz = z - 1; zz >= Math.max(0, z - 4); zz--) {
      const f = Math.pow(2, z - zz), pt = tiles.get(`${zz}/${Math.floor(i / f)}/${Math.floor(j / f)}`);
      if (!pt) continue;
      const s = TILE / f;
      g.drawImage(pt.c, (i % f) * s, (j % f) * s, s, s, sx, sy, size, size);
      pt.used = tileClock;
      break;
    }
  }
  if (tiles.size > TILE_CAP) {
    const old = [...tiles.entries()].sort((a, b) => a[1].used - b[1].used);
    for (let k = 0, n = tiles.size - TILE_CAP; k < n; k++) if (old[k][1].used < tileClock) { old[k][1].c.width = old[k][1].c.height = 0; tiles.delete(old[k][0]); }
  }
  return done;
}
