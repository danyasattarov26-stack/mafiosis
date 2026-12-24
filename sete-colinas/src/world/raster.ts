// Ground textures. One city-wide land texture at 5 m/px (RGB = ground cover colour, A = road coverage) for
// distant terrain, and a sharp 0.5 m/px mask per chunk near the player (R = asphalt, G = calçada pavement,
// B = dirt) built on demand from the road graph, footways, plazas and aprons.
import { chunkData } from "./cityGen";
import * as THREE from "three";
import { CHUNKS_X, CHUNKS_Z, CHUNK_SIZE, IS_TOUCH, WORLD_X0, WORLD_Z0 } from "../config";
import { TINY } from "../core/settings";
import { data, G, GROUND_RES } from "./data";
import { edges, nodes, edgesNear, RoadEdge } from "./roads";

const LAND_HEX = [0xa8a297, 0x6c6650, 0x7d8a55, 0x55653a, 0xe9d9a8, 0x687f4b, 0xd6d0c2, 0x8f8f8c, 0xb5aa6a, 0x8c9a70, 0xa29c92, 0x92986a];
export const LAND_COLORS = LAND_HEX.map((h) => new THREE.Color(h));

export let landTexture: THREE.DataTexture;

/** pavement width each side of a road, by kind */
export const SIDEWALK: Record<string, number> = { motorway: 1.5, avenue: 3.2, street: 2.2, alley: 0.6, dirt: 0, pedestrian: 0 };

export function buildLandTexture(maxAniso: number, maxSize = 16384) {
  // phones (and GPUs with small textures) get it at half resolution
  const F = TINY ? 4 : IS_TOUCH ? 3 : data.groundW > maxSize ? 2 : 1;
  const GW = data.groundW, N = Math.floor(GW / F), NZ = Math.floor(data.groundH / F);
  const px = new Uint8Array(N * NZ * 4);
  const pal = LAND_COLORS.map((c) => [Math.round(c.r * 255), Math.round(c.g * 255), Math.round(c.b * 255)]);
  for (let k = 0; k < N * NZ; k++) {
    const p = pal[data.ground[F === 1 ? k : ((k / N) | 0) * F * GW + (k % N) * F]] ?? pal[0];
    px[k * 4] = p[0]; px[k * 4 + 1] = p[1]; px[k * 4 + 2] = p[2]; px[k * 4 + 3] = 0;
  }
  // road coverage into alpha: draw the network at 5 m/px into a scratch canvas
  const c = document.createElement("canvas");
  c.width = N; c.height = NZ;
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.fillStyle = "#000"; g.fillRect(0, 0, N, NZ);
  g.lineCap = "round";
  const S = 1 / (GROUND_RES * F), O = -WORLD_X0, OZ = -WORLD_Z0;
  for (const kind of ["dirt", "alley", "pedestrian", "street", "avenue", "motorway"]) {
    g.strokeStyle = kind === "dirt" ? "#555" : kind === "pedestrian" ? "#999" : "#fff";
    g.beginPath();
    let w = 0;
    for (const e of edges) {
      if (e.kind !== kind || e.bridge) continue;
      w = Math.max(w, e.width);
      const a = nodes[e.a], b = nodes[e.b];
      g.moveTo((a.x + O) * S, (a.z + OZ) * S); g.lineTo((b.x + O) * S, (b.z + OZ) * S);
    }
    g.lineWidth = Math.max(0.8, (kind === "motorway" ? 11 : kind === "avenue" ? 10 : kind === "street" ? 7.5 : 5) * S);
    g.stroke();
  }
  const rd = g.getImageData(0, 0, N, NZ).data;
  for (let k = 0; k < N * NZ; k++) px[k * 4 + 3] = rd[k * 4];
  c.width = c.height = 0; // free the scratch canvas
  landTexture = new THREE.DataTexture(px, N, NZ, THREE.RGBAFormat, THREE.UnsignedByteType);
  landTexture.flipY = false;
  landTexture.colorSpace = THREE.NoColorSpace;
  landTexture.magFilter = THREE.LinearFilter;
  landTexture.minFilter = THREE.LinearMipmapLinearFilter;
  landTexture.generateMipmaps = true;
  landTexture.anisotropy = Math.min(8, maxAniso);
  landTexture.needsUpdate = true;
  // once it's on the GPU, drop the CPU copy (150 MB on the big map)
  landTexture.onUpdate = () => { (landTexture.image as { data: Uint8Array | null }).data = null; };
  indexFootways();
  return landTexture;
}

// ---- footways bucketed per chunk ----
const CPS = CHUNKS_X, CPZ = CHUNKS_Z;
let footByChunk: number[][] = [];
/** footway polylines (indices into data.roads.foot) touching chunk k */
export const footwaysInChunk = (k: number) => footByChunk[k] ?? [];
function indexFootways() {
  footByChunk = Array.from({ length: CPS * CPZ }, () => []);
  data.roads.foot.forEach((pl, k) => {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let i = 0; i < pl.length; i += 2) { const x = pl[i], z = pl[i + 1]; x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
    const i0 = Math.max(0, Math.floor((x0 - 3 - WORLD_X0) / CHUNK_SIZE)), i1 = Math.min(CPS - 1, Math.floor((x1 + 3 - WORLD_X0) / CHUNK_SIZE));
    const j0 = Math.max(0, Math.floor((z0 - 3 - WORLD_Z0) / CHUNK_SIZE)), j1 = Math.min(CPZ - 1, Math.floor((z1 + 3 - WORLD_Z0) / CHUNK_SIZE));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) footByChunk[j * CPS + i].push(k);
  });
}

export const MASK_PX = IS_TOUCH ? 320 : 640; // 0.5 m per pixel over a 320 m chunk (1 m on phones)
const MRES = CHUNK_SIZE / MASK_PX;

/** The detailed ground mask of one chunk, as a texture (dispose it when the chunk leaves). */
export function buildChunkMask(ci: number, cj: number) {
  const c = document.createElement("canvas");
  c.width = c.height = MASK_PX;
  const g = c.getContext("2d")!;
  const ox = WORLD_X0 + ci * CHUNK_SIZE, oz = WORLD_Z0 + cj * CHUNK_SIZE;
  const X = (x: number) => (x - ox) / MRES, Z = (z: number) => (z - oz) / MRES;
  g.fillStyle = "#000"; g.fillRect(0, 0, MASK_PX, MASK_PX);
  // plazas (calçada) and aprons/runways (asphalt) from the ground raster, upscaled smoothly
  const GN = data.groundW, GNZ = data.groundH, n = CHUNK_SIZE / GROUND_RES + 2; // one texel border
  const gi0 = Math.round((ox - WORLD_X0) / GROUND_RES) - 1, gj0 = Math.round((oz - WORLD_Z0) / GROUND_RES) - 1;
  const img = new ImageData(n, n);
  let any = false;
  // in town, whatever the map leaves blank is paved: courtyards, quays, the ground around squares
  const town = (chunkData[cj * CPS + ci]?.buildings.length ?? 0) > 30, big = (x: number, z: number) => Math.hypot(x - 2045, z - 3030) < 105;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const gi = gi0 + i, gj = gj0 + j;
    const code = gi < 0 || gj < 0 || gi >= GN || gj >= GNZ ? 0 : data.ground[gj * GN + gi];
    const k = (j * n + i) * 4;
    img.data[k + 3] = 255;
    if (code === G.Plaza) { img.data[k + 1] = img.data[k + 2] = 255; // green + blue: a square, where the patterned paving goes
      any = true; }
    else if (code === G.Land && (town || big(WORLD_X0 + gi * GROUND_RES, WORLD_Z0 + gj * GROUND_RES))) { img.data[k + 1] = 255; if (big(WORLD_X0 + gi * GROUND_RES, WORLD_Z0 + gj * GROUND_RES)) img.data[k + 2] = 255; any = true; }
    else if (code === G.Apron) { img.data[k] = 255; any = true; }
  }
  if (any) {
    const t = document.createElement("canvas"); t.width = t.height = n;
    t.getContext("2d")!.putImageData(img, 0, 0);
    g.imageSmoothingEnabled = true;
    const s = GROUND_RES / MRES;
    g.drawImage(t, -s, -s, n * s, n * s);
  }
  g.lineCap = "round"; g.lineJoin = "round";
  const near: RoadEdge[] = [];
  edgesNear(ox + CHUNK_SIZE / 2, oz + CHUNK_SIZE / 2, CHUNK_SIZE / 2 + 20, (e) => { if (!e.bridge) near.push(e); });
  const strokeEdges = (list: RoadEdge[], w: (e: RoadEdge) => number, col: string) => {
    g.strokeStyle = col;
    // batch by width to keep the path count low
    const byW = new Map<number, RoadEdge[]>();
    for (const e of list) { const ww = Math.round(w(e) * 4) / 4; if (ww <= 0) continue; (byW.get(ww) ?? byW.set(ww, []).get(ww)!).push(e); }
    for (const [ww, l] of byW) {
      g.lineWidth = ww / MRES;
      g.beginPath();
      for (const e of l) { const a = nodes[e.a], b = nodes[e.b]; g.moveTo(X(a.x), Z(a.z)); g.lineTo(X(b.x), Z(b.z)); }
      g.stroke();
    }
  };
  // pavements (wider), footways, pedestrian streets: calçada
  g.globalCompositeOperation = "lighter";
  // town houses stand on paving, never straight on bare earth
  g.fillStyle = "#00ff00";
  for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
    const cd = ci + di < 0 || ci + di >= CPS ? null : chunkData[(cj + dj) * CPS + ci + di];
    if (cd) for (const b of cd.buildings) {
      const big = Math.max(b.w, b.d) / 2 + 6;
      if (b.h < 9 || Math.abs(b.x - ox - CHUNK_SIZE / 2) > CHUNK_SIZE / 2 + big || Math.abs(b.z - oz - CHUNK_SIZE / 2) > CHUNK_SIZE / 2 + big) continue;
      const cs = Math.cos(b.rot), sn = Math.sin(b.rot), hw = b.w / 2 + 4.5, hd = b.d / 2 + 4.5;
      g.beginPath();
      for (const [u, v] of [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]]) g.lineTo(X(b.x + u * cs + v * sn), Z(b.z - u * sn + v * cs));
      g.fill();
    }
  }
  strokeEdges(near.filter((e) => e.kind !== "dirt"), (e) => e.width + 2 * (SIDEWALK[e.kind] ?? 2), "#00ff00");
  g.strokeStyle = "#00ff00"; g.lineWidth = 2.6 / MRES;
  g.beginPath();
  for (const k of footByChunk[cj * CPS + ci] ?? []) {
    const pl = data.roads.foot[k];
    for (let i = 0; i < pl.length; i += 2) (i ? g.lineTo(X(pl[i]), Z(pl[i + 1])) : g.moveTo(X(pl[i]), Z(pl[i + 1])));
  }
  g.stroke();
  strokeEdges(near.filter((e) => e.kind === "dirt"), (e) => e.width, "#0000ff");
  // asphalt on top: pure red replaces pavement under the carriageway
  g.globalCompositeOperation = "source-over";
  strokeEdges(near.filter((e) => e.kind !== "dirt" && e.kind !== "pedestrian"), (e) => e.width, "#ff0000");
  const tex = new THREE.CanvasTexture(c);
  tex.flipY = false;
  tex.colorSpace = THREE.NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = 8;
  return tex;
}
