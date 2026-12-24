// The real city's layout, read from the baked rasters: water, ground cover, parishes (freguesias), the
// architectural style of each part of town, neighbourhood names, the airport runway and landmark anchors.
// Coordinates: x = east, z = south (north is -z), metres. Water level is y = 0.
import { clamp } from "../core/math";
import { HEIGHT_RES, WORLD_D, WORLD_W, WORLD_X0, WORLD_X1, WORLD_Z0, WORLD_Z1 } from "../config";
import { cover, data, G, GROUND_RES, PARISH_RES } from "./data";
import { heights, HNX, HNZ } from "./heightmap";

// ---------- architectural styles ----------
export type DistrictId =
  | "baixa" | "alfama" | "bairro" | "belem" | "cascais" | "monsanto" | "nacoes"
  | "airport" | "south" | "alcantara" | "avenidas" | "river";

export interface DistrictInfo { id: DistrictId; name: string; mapColor: string; }
export const DISTRICTS: Record<DistrictId, DistrictInfo> = {
  baixa: { id: "baixa", name: "Baixa", mapColor: "#e8cf7a" },
  alfama: { id: "alfama", name: "Alfama", mapColor: "#e0a070" },
  bairro: { id: "bairro", name: "Bairro Alto", mapColor: "#e2a9b5" },
  belem: { id: "belem", name: "Belém", mapColor: "#d9d6c3" },
  cascais: { id: "cascais", name: "Costa", mapColor: "#efe2b8" },
  monsanto: { id: "monsanto", name: "Monsanto", mapColor: "#7ea866" },
  nacoes: { id: "nacoes", name: "Parque das Nações", mapColor: "#9fc6d6" },
  airport: { id: "airport", name: "Aeroporto", mapColor: "#bcbcbc" },
  south: { id: "south", name: "Margem Sul", mapColor: "#d4c09a" },
  alcantara: { id: "alcantara", name: "Alcântara", mapColor: "#d8b48e" },
  avenidas: { id: "avenidas", name: "Avenidas Novas", mapColor: "#d9cdb6" },
  river: { id: "river", name: "Rio Tejo", mapColor: "#3d7fa6" },
};

/** freguesia → the look of its buildings */
const PARISH_STYLE: Record<string, DistrictId> = {
  "Santa Maria Maior": "baixa", "São Vicente": "alfama", "Misericórdia": "bairro", "Estrela": "bairro", "Campo de Ourique": "bairro",
  "Penha de França": "bairro", "Santo António": "avenidas", "Arroios": "avenidas", "Avenidas Novas": "avenidas", "Areeiro": "avenidas",
  "Alvalade": "avenidas", "São Domingos de Benfica": "avenidas", "Campolide": "avenidas", "Lumiar": "avenidas", "Benfica": "avenidas",
  "Alcântara": "alcantara", "Ajuda": "alcantara", "Beato": "alcantara", "Marvila": "alcantara", "Belém": "belem",
  "Parque das Nações": "nacoes", "Moscavide e Portela": "nacoes", "Caparica e Trafaria": "cascais",
  // the Linha: Cascais, Estoril, Sintra's old town, Ericeira: white houses and tile roofs
  "Cascais e Estoril": "cascais", "São João do Estoril": "cascais", "São Pedro do Estoril": "cascais", "Carcavelos e Parede": "cascais", "Carcavelos": "cascais",
  "Costa de Caparica": "cascais", "Ericeira": "cascais", "Colares": "cascais", "Alcabideche": "cascais",
  "Sintra (Santa Maria e São Miguel, São Martinho e São Pedro de Penaferrim)": "bairro", "Mafra": "bairro", "Alcochete": "bairro",
  "Oeiras e São Julião da Barra, Paço de Arcos e Caxias": "belem", "Algés, Linda-a-Velha e Cruz Quebrada-Dafundo": "avenidas",
  // dormitory towns: apartment blocks
  "Odivelas": "avenidas", "Queluz": "avenidas", "Massamá e Monte Abraão": "avenidas", "Agualva e Mira-Sintra": "avenidas", "Cacém e São Marcos": "avenidas",
  "Algueirão-Mem Martins": "avenidas", "Rio de Mouro": "avenidas", "Venteira": "avenidas", "Águas Livres": "avenidas", "Falagueira-Venda Nova": "avenidas",
  "Carnaxide e Queijas": "avenidas", "Póvoa de Santo Adrião e Olival Basto": "avenidas", "Ramada e Caneças": "avenidas", "Pontinha e Famões": "avenidas",
  // south bank and the river towns: mixed, some industry
  "Barreiro e Lavradio": "alcantara", "Alto do Seixalinho, Santo André e Verderena": "south", "Montijo e Afonsoeiro": "south", "Moita": "south",
  "Seixal": "south", "Amora": "south", "Corroios": "south", "Almada, Cova da Piedade, Pragal e Cacilhas": "south", "Laranjeiro e Feijó": "south",
  "Alverca do Ribatejo e Sobralinho": "alcantara", "Sacavém e Prior Velho": "alcantara", "Santa Iria de Azoia, São João da Talha e Bobadela": "alcantara",
};

// ---------- raster lookups ----------
export function groundAt(x: number, z: number): number {
  const n = data.groundW;
  const i = Math.floor((x - WORLD_X0) / GROUND_RES), j = Math.floor((z - WORLD_Z0) / GROUND_RES);
  if (i < 0 || j < 0 || i >= n || j >= data.groundH) return G.Water;
  return cover(j * n + i);
}
/** index into data.world.parishes, or -1 (none / water) */
export function parishAt(x: number, z: number) {
  const n = data.parishW;
  const i = clamp(Math.floor((x - WORLD_X0) / PARISH_RES), 0, n - 1), j = clamp(Math.floor((z - WORLD_Z0) / PARISH_RES), 0, data.parishH - 1);
  const p = data.parish[j * n + i];
  return p === 0 || p === 255 || p > data.world.parishes.length ? -1 : p - 1;
}
export const parishName = (x: number, z: number) => { const p = parishAt(x, z); return p < 0 ? "" : (data.world.parishes[p]?.name ?? "").replace(/\s*\(.*\)$/, ""); };

export const CASTLE = { x: 2305.5, z: 2342.8 };

export function districtAt(x: number, z: number): DistrictId {
  if (landDistance(x, z) < 0) return "river";
  const g = groundAt(x, z);
  if (g === G.Apron || g === G.AirGrass) return "airport";
  if (g === G.Forest) return "monsanto";
  const p = parishName(x, z);
  if (p === "Santa Maria Maior") return Math.hypot(x - CASTLE.x, z - CASTLE.z) < 420 && x > 2150 ? "alfama" : "baixa";
  const s = PARISH_STYLE[p];
  if (s) return s;
  return "south"; // suburbs and the south bank: modern blocks
}

// ---------- names on screen ----------
let nameGrid: Int16Array | null = null;
const NGS = 160, NG = WORLD_W / NGS, NGZ = WORLD_D / NGS; // 160 m cells
/** The place you're in: a neighbourhood (Alfama, Chiado…) when one is close, else the freguesia. */
export function districtName(x: number, z: number) {
  if (landDistance(x, z) < -30) return "Rio Tejo";
  if (!nameGrid) {
    const grid = (nameGrid = new Int16Array(NG * NGZ).fill(-1));
    // each label stamps the cells within 420 m of it, nearest label wins
    const near = new Float32Array(NG * NGZ).fill(420);
    data.world.labels.forEach((l, k) => {
      if (l.rank < 2) return;
      const i0 = Math.max(0, Math.floor((l.x - 420 - WORLD_X0) / NGS)), i1 = Math.min(NG - 1, Math.floor((l.x + 420 - WORLD_X0) / NGS));
      const j0 = Math.max(0, Math.floor((l.z - 420 - WORLD_Z0) / NGS)), j1 = Math.min(NGZ - 1, Math.floor((l.z + 420 - WORLD_Z0) / NGS));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const d = Math.hypot(l.x - (WORLD_X0 + (i + 0.5) * NGS), l.z - (WORLD_Z0 + (j + 0.5) * NGS));
        if (d < near[j * NG + i]) { near[j * NG + i] = d; grid[j * NG + i] = k; }
      }
    });
  }
  const i = clamp(Math.floor((x - WORLD_X0) / NGS), 0, NG - 1), j = clamp(Math.floor((z - WORLD_Z0) / NGS), 0, NGZ - 1);
  const k = nameGrid[j * NG + i];
  return k >= 0 ? data.world.labels[k].name : parishName(x, z) || "Lisboa";
}

// ---------- water: signed distance to the shore (m), + on land ----------
let shore: Int16Array | null = null;
/** Chamfer distance transform over the height grid; water is ground below 0.3 m. */
/** sand runs down into the sea in a slope, not in 20 m steps */
export function smoothBeaches() {
  const N = HNX, R = HEIGHT_RES, on: number[] = [];
  for (let j = 3; j < HNZ - 3; j++) for (let i = 3; i < N - 3; i++) {
    const h = heights[j * N + i]; if (h > 7 || h < -9) continue;
    const x = WORLD_X0 + i * R, z = WORLD_Z0 + j * R; let sand = false; for (let a = -2; a <= 2 && !sand; a++) for (let b = -2; b <= 2; b++) if (groundAt(x + a * R, z + b * R) === G.Sand) { sand = true; break; }
    if (sand) on.push(j * N + i);
  }
  const t = new Float32Array(on.length);
  for (let p = 0; p < 4; p++) { for (let q = 0; q < on.length; q++) { const k = on[q]; t[q] = heights[k] * 0.25 + (heights[k - 1] + heights[k + 1] + heights[k - N] + heights[k + N]) * 0.125 + (heights[k - N - 1] + heights[k - N + 1] + heights[k + N - 1] + heights[k + N + 1]) * 0.0625; } for (let q = 0; q < on.length; q++) heights[on[q]] = t[q]; }
}
/** the riverbank follows a clean line instead of the 20 m steps of the map: the water's edge is moved to where a
 *  softened land/water map says it is */
export function smoothQuays() {
  const N = HNX, NZ = HNZ; let b = new Float32Array(N * NZ), t = new Float32Array(N * NZ); const edge: number[] = [];
  for (let k = 0; k < N * NZ; k++) b[k] = heights[k] < 0.3 ? 0 : 1;
  const land = b.slice();
  for (let j = 4; j < NZ - 4; j++) for (let i = 4; i < N - 4; i++) { const k = j * N + i; let s = 0; for (let y = -3; y <= 3; y += 3) for (let x = -3; x <= 3; x += 3) s += land[k + y * N + x]; if (s > 0 && s < 9 || land[k] !== land[k + 1] || land[k] !== land[k + N]) edge.push(k); }
  for (let p = 0; p < 5; p++) { t.set(b); for (const k of edge) t[k] = b[k] * 0.25 + (b[k - 1] + b[k + 1] + b[k - N] + b[k + N]) * 0.125 + (b[k - N - 1] + b[k - N + 1] + b[k + N - 1] + b[k + N + 1]) * 0.0625; [b, t] = [t, b]; }
  for (const k of edge) {
    const x = WORLD_X0 + (k % N) * HEIGHT_RES, z = WORLD_Z0 + Math.floor(k / N) * HEIGHT_RES, h = heights[k]; if (groundAt(x, z) === G.Sand || h > 8) continue;
    const want = (b[k] - 0.5) * 26;
    heights[k] = land[k] ? Math.max(Math.min(h, want), Math.min(h, 1.1)) : Math.max(h, Math.min(want, 1.4));
  }
}
export function buildShore() {
  const N = HNX, NZ = HNZ, INF = 1e6;
  const din = new Float32Array(N * NZ), dout = new Float32Array(N * NZ);
  for (let k = 0; k < N * NZ; k++) { const w = heights[k] < 0.3; din[k] = w ? 0 : INF; dout[k] = w ? INF : 0; }
  const pass = (d: Float32Array) => {
    const a = 1, b = Math.SQRT2;
    for (let j = 0; j < NZ; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i; let v = d[k];
      if (i > 0) v = Math.min(v, d[k - 1] + a);
      if (j > 0) { v = Math.min(v, d[k - N] + a); if (i > 0) v = Math.min(v, d[k - N - 1] + b); if (i < N - 1) v = Math.min(v, d[k - N + 1] + b); }
      d[k] = v;
    }
    for (let j = NZ - 1; j >= 0; j--) for (let i = N - 1; i >= 0; i--) {
      const k = j * N + i; let v = d[k];
      if (i < N - 1) v = Math.min(v, d[k + 1] + a);
      if (j < NZ - 1) { v = Math.min(v, d[k + N] + a); if (i < N - 1) v = Math.min(v, d[k + N + 1] + b); if (i > 0) v = Math.min(v, d[k + N - 1] + b); }
      d[k] = v;
    }
  };
  pass(din); pass(dout); SQ = 1; SX = HNX;
  shore = new Int16Array(N * NZ); // quarter metres
  for (let k = 0; k < N * NZ; k++) shore[k] = Math.max(-32000, Math.min(32000, (din[k] > 0 ? din[k] - 0.5 : -(dout[k] - 0.5)) * HEIGHT_RES * 4));
}
/** phones have it every 40 m */
let SQ = 2, SX = Math.ceil(HNX / 2);
export const setShore = (s: Int16Array) => { shore = s; };
export const getShore = () => shore!;
export function landDistance(x: number, z: number) {
  if (!shore) return heights.length ? 1 : 1;
  const fx = clamp((x - WORLD_X0) / HEIGHT_RES / SQ, 0, SX - 1.001), fz = clamp((z - WORLD_Z0) / HEIGHT_RES / SQ, 0, Math.ceil(HNZ / SQ) - 1.001);
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * SX + i;
  return ((shore[k] * (1 - u) + shore[k + 1] * u) * (1 - v) + (shore[k + SX] * (1 - u) + shore[k + SX + 1] * u) * v) / 4;
}
export const isBeach = (x: number, z: number) => groundAt(x, z) === G.Sand;

// ---------- the airport: runway 02/20 at Humberto Delgado ----------
export const AIRPORT = {
  a: { x: 1365.9, z: -3407.8 }, b: { x: 2833.9, z: -6913.0 }, width: 45,
  get len() { return Math.hypot(this.b.x - this.a.x, this.b.z - this.a.z); },
  /** heading (yaw) from a → b */
  get yaw() { return Math.atan2(this.b.x - this.a.x, this.b.z - this.a.z); },
  /** a point along the runway (t in metres from the south-west end a) with a sideways offset (+ = right of a→b) */
  at(t: number, side = 0) {
    const L = this.len, tx = (this.b.x - this.a.x) / L, tz = (this.b.z - this.a.z) / L;
    return { x: this.a.x + tx * t - tz * side, z: this.a.z + tz * t + tx * side };
  },
};
export const inAirfield = (x: number, z: number) => { const g = groundAt(x, z); return g === G.Apron || g === G.AirGrass; };

export const clampX = (v: number) => clamp(v, WORLD_X0 + 1, WORLD_X1 - 1);
export const clampZ = (v: number) => clamp(v, WORLD_Z0 + 1, WORLD_Z1 - 1);
