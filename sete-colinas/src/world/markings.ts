// Road paint, built per chunk as the player comes near: dashed centre lines, lane and edge lines, zebra
// crossings at junctions, and the runway's markings at the airport. Draped over the terrain.
import * as THREE from "three";
import { CHUNK_SIZE, WORLD_X0, WORLD_Z0 } from "../config";
import { heightAt } from "./heightmap";
import { nodes, edgesNear } from "./roads";
import { AIRPORT } from "./layout";

const white = new THREE.Color(0xe8e6df), yellow = new THREE.Color(0xe2b53a);
let material: THREE.MeshStandardMaterial | null = null;

class Paint {
  pos: number[] = []; col: number[] = [];
  /** a flat quad centred at (x,z), `len` along (tx,tz), `wid` across */
  quad(x: number, z: number, tx: number, tz: number, len: number, wid: number, c: THREE.Color, lift = 0.07) {
    const nx = -tz, nz = tx, hl = len / 2, hw = wid / 2;
    const p = [
      [x - tx * hl - nx * hw, z - tz * hl - nz * hw], [x + tx * hl - nx * hw, z + tz * hl - nz * hw],
      [x + tx * hl + nx * hw, z + tz * hl + nz * hw], [x - tx * hl + nx * hw, z - tz * hl + nz * hw],
    ].map(([px, pz]) => [px, heightAt(px, pz) + lift, pz]);
    for (const k of [0, 2, 1, 0, 3, 2]) { this.pos.push(...p[k]); this.col.push(c.r, c.g, c.b); }
  }
}

export function buildChunkMarkings(ci: number, cj: number): THREE.Mesh | null {
  const x0 = WORLD_X0 + ci * CHUNK_SIZE, z0 = WORLD_Z0 + cj * CHUNK_SIZE, x1 = x0 + CHUNK_SIZE, z1 = z0 + CHUNK_SIZE;
  const P = new Paint();
  edgesNear(x0 + CHUNK_SIZE / 2, z0 + CHUNK_SIZE / 2, CHUNK_SIZE / 2, (e) => {
    if (e.bridge || e.kind === "dirt" || e.kind === "alley" || e.kind === "pedestrian" || e.len < 8) return;
    const a = nodes[e.a], b = nodes[e.b];
    const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
    if (mx < x0 || mx >= x1 || mz < z0 || mz >= z1) return; // each edge painted by one chunk
    const tx = (b.x - a.x) / e.len, tz = (b.z - a.z) / e.len, nx = -tz, nz = tx;
    const endA = a.edges.length > 2 ? 7 : 1, endB = b.edges.length > 2 ? 7 : 1;
    const t0 = endA, t1 = e.len - endB;
    if (t1 - t0 < 2) return;
    const L = t1 - t0, segs = Math.max(1, Math.ceil(L / 6));
    if (e.oneway) {
      // one-way carriageway: lane dashes and solid edge lines
      for (let k = 0; k < segs; k++) {
        const t = t0 + (k + 0.5) * (L / segs);
        if (e.width > 7 && k % 2 === 0) P.quad(a.x + tx * t, a.z + tz * t, tx, tz, 3, 0.13, white);
        for (const o of [-(e.width / 2 - 0.5), e.width / 2 - 0.5]) P.quad(a.x + tx * t + nx * o, a.z + tz * t + nz * o, tx, tz, L / segs + 0.05, 0.14, white);
      }
    } else if (e.kind === "street") {
      for (let t = t0 + 1.5; t < t1 - 1.5; t += 9) P.quad(a.x + tx * t, a.z + tz * t, tx, tz, 3, 0.15, white);
    } else {
      for (let k = 0; k < segs; k++) {
        const t = t0 + (k + 0.5) * (L / segs);
        for (const o of [-0.18, 0.18]) P.quad(a.x + tx * t + nx * o, a.z + tz * t + nz * o, tx, tz, L / segs + 0.05, 0.13, e.kind === "motorway" ? yellow : white);
        const lane = e.width / 4;
        if (k % 2 === 0 && e.width > 9) for (const o of [-lane, lane]) P.quad(a.x + tx * t + nx * o, a.z + tz * t + nz * o, tx, tz, 3, 0.13, white);
        for (const o of [-(e.width / 2 - 0.6), e.width / 2 - 0.6]) P.quad(a.x + tx * t + nx * o, a.z + tz * t + nz * o, tx, tz, L / segs + 0.05, 0.14, white);
      }
    }
    // zebra crossings before junctions on town streets
    if (e.kind !== "motorway") for (const [n, t, s] of [[a, endA - 3.5, 1], [b, e.len - endB + 3.5, -1]] as const) {
      if (n.edges.length < 3 || e.len < 24) continue;
      const cx = a.x + tx * t, cz = a.z + tz * t;
      for (let o = -e.width / 2 + 0.8; o <= e.width / 2 - 0.8; o += 1.1) P.quad(cx + nx * o, cz + nz * o, tx * s, tz * s, 3.2, 0.55, white);
    }
  });
  // runway 02/20: centre line, edge lines, threshold piano keys, touchdown zones
  const R = AIRPORT, L = R.len, tx = (R.b.x - R.a.x) / L, tz = (R.b.z - R.a.z) / L;
  const inChunk = (p: { x: number; z: number }) => p.x >= x0 && p.x < x1 && p.z >= z0 && p.z < z1;
  for (let t = 60; t < L - 60; t += 50) { const p = R.at(t); if (inChunk(p)) P.quad(p.x, p.z, tx, tz, 30, 0.9, white, 0.12); }
  for (let t = 5; t < L - 5; t += 20) for (const o of [-21, 21]) { const p = R.at(t + 10, o); if (inChunk(p)) P.quad(p.x, p.z, tx, tz, 20.2, 0.9, white, 0.12); }
  for (const [te, s] of [[8, 1], [L - 8, -1]] as const) {
    for (let o = -18; o <= 18; o += 3.4) if (Math.abs(o) > 2) { const p = R.at(te + s * 14, o); if (inChunk(p)) P.quad(p.x, p.z, tx, tz, 28, 1.8, white, 0.12); }
    for (const d of [150, 300, 450]) for (const o of [-8, 8]) { const p = R.at(te + s * d, o); if (inChunk(p)) P.quad(p.x, p.z, tx, tz, 22, 3.5, white, 0.12); }
  }
  if (!P.pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P.pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(P.col, 3));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  material ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const m = new THREE.Mesh(g, material);
  m.receiveShadow = true;
  m.matrixAutoUpdate = false;
  return m;
}
