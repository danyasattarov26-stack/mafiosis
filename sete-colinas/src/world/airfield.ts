// Behind the terminal: the apron levelled, three hangars you can walk into, the way there (security, passports,
// customs, a covered ramp) and a fence round the whole airfield, so on foot there is only the one way in.
import * as THREE from "three";
import { R, world, groups, G_STATIC } from "../core/physics";
import { HEIGHT_RES, IS_TOUCH, LITE, WORLD_X0, WORLD_Z0 } from "../config";
import { heightAt, heights, HNX, HNZ } from "./heightmap";
import { allBuildings, reserve } from "./cityGen";
import { addStaticBox } from "./chunks";
import { groundAt } from "./layout";
import { G, data, GROUND_RES } from "./data";
import { edges, nodes } from "./roads";
import { Builder } from "./monuments";
import { TERMINAL } from "./terminal";
import { sfx } from "../game/audio";

const { wx, wz, T, S, yaw: YAW, hv: HV } = TERMINAL;
/** world → hall frame: u along the runway, v away from it */
export const toHall = (x: number, z: number) => { const dx = x - TERMINAL.center.x, dz = z - TERMINAL.center.z; return { u: dx * T.x + dz * T.z, v: dx * S.x + dz * S.z }; };
export const APRON_Y = 96.6;
const HANGARS = [-92, 0, 92], HANGAR_V = -138, W = 28, D = 22, OUT = Math.atan2(-S.x, -S.z);
const PASS_V = -20, CUST_V = -29.5, SEC_V = 1, LANES = [-4, 4, 12];

/** level the ground the hangars stand on, easing back into the hill around it. Before anything is built */
export function levelApron() {
  // one clean apron from the terminal's gates to the grass
  if (!LITE()) for (let j = 0; j < data.groundH; j++) { const z = WORLD_Z0 + (j + 0.5) * GROUND_RES; if (Math.abs(z - TERMINAL.center.z) > 420) continue; for (let i = 0; i < data.groundW; i++) { const x = WORLD_X0 + (i + 0.5) * GROUND_RES; if (Math.abs(x - TERMINAL.center.x) > 420) continue; const { u, v } = toHall(x, z); if (Math.abs(u) < 205 && v < -26 && v > -245) data.ground[j * data.groundW + i] = G.Apron; } }
  // and the lanes the old map ran across it are gone
  { const R = data.roads, E = R.edges as unknown as number[], N = R.nodes as unknown as number[], keep: number[] = []; for (let k = 0; k < E.length; k += 6) { const a = toHall(N[E[k] * 2], N[E[k] * 2 + 1]), b = toHall(N[E[k + 1] * 2], N[E[k + 1] * 2 + 1]), on = (p: { u: number; v: number }) => Math.abs(p.u) < 200 && p.v < -26 && p.v > -245; if (!(on(a) || on(b) || on({ u: (a.u + b.u) / 2, v: (a.v + b.v) / 2 }))) for (let q = 0; q < 6; q++) keep.push(E[k + q]); } R.edges = Int32Array.from(keep) as unknown as typeof R.edges; }
  if (LITE()) return;
  const ss = (d: number) => { const t = Math.min(1, Math.max(0, 1 - d / 70)); return t * t * (3 - 2 * t); };
  for (let j = 0; j < HNZ; j++) { const z = WORLD_Z0 + j * HEIGHT_RES; if (Math.abs(z - TERMINAL.center.z) > 420) continue; for (let i = 0; i < HNX; i++) { const x = WORLD_X0 + i * HEIGHT_RES; if (Math.abs(x - TERMINAL.center.x) > 420) continue; const { u, v } = toHall(x, z), w = ss(Math.max(Math.abs(u) - 150, v + 84, -232 - v, 0)); if (w > 0) { const k = j * HNX + i; heights[k] += (APRON_Y - heights[k]) * w; } } }
}

// ---------------------------------------------------------------- the airfield's outline
const CELL = 12, U0 = -1920, V0 = -1260, NU = 410, NV = 104;
const mask = new Uint8Array(NU * NV);
type Pt = { u: number; v: number };
/** the fence itself, as closed loops */
let loops: Pt[][] = [];
/** is this spot behind the fence? */
export function airside(x: number, z: number) {
  const { u, v } = toHall(x, z); if (Math.abs(u) < 231 && v > -HV + 0.5) return false;
  if (u < U0 || v < V0 || u > U0 + NU * CELL || v > 0) return false; let on = false;
  for (const L of loops) for (let i = 0, j = L.length - 1; i < L.length; j = i++) { const a = L[i], b = L[j]; if (a.v > v !== b.v > v && u < ((b.u - a.u) * (v - a.v)) / (b.v - a.v) + a.u) on = !on; }
  return on;
}
function outline() {
  const core = new Uint8Array(NU * NV), big = new Uint8Array(NU * NV), at = (i: number, j: number) => j * NU + i;
  for (let j = 1; j < NV - 1; j++) for (let i = 1; i < NU - 1; i++) { const u = U0 + (i + 0.5) * CELL, v = V0 + (j + 0.5) * CELL, g = groundAt(wx(u, v), wz(u, v)); if (v < -20 && (g === G.Apron || g === G.AirGrass)) core[at(i, j)] = 1; if ((Math.abs(v + 878) < 95 && u > -1150 && u < 2810) || (Math.abs(u) < 240 && v < -20 && v > -300)) core[at(i, j)] = 2; }
  const r = 5; for (let j = r; j < NV - r; j++) for (let i = r; i < NU - r; i++) if (core[at(i, j)]) for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) if (a * a + b * b <= r * r && V0 + (j + b + 0.5) * CELL < -20) big[at(i + a, j + b)] = 1;
  // public roads keep to the outside
  for (const e of edges) { if (e.kind === "alley" || e.kind === "dirt" || e.kind === "pedestrian") continue; const a = toHall(nodes[e.a].x, nodes[e.a].z), b = toHall(nodes[e.b].x, nodes[e.b].z), n = Math.ceil(e.len / 6) + 1; for (let k = 0; k <= n; k++) { const u = a.u + ((b.u - a.u) * k) / n, v = a.v + ((b.v - a.v) * k) / n; for (const du of [-9, 0, 9]) for (const dv of [-9, 0, 9]) { const i = Math.floor((u + du - U0) / CELL), j = Math.floor((v + dv - V0) / CELL); if (i > 0 && j > 0 && i < NU - 1 && j < NV - 1 && core[at(i, j)] !== 2) big[at(i, j)] = 0; } } }
  const flood = (seed: number, of: (k: number) => boolean) => { const seen = new Uint8Array(NU * NV), q = [seed]; seen[seed] = 1; while (q.length) { const k = q.pop()!, i = k % NU; for (const n of [i > 0 ? k - 1 : -1, i < NU - 1 ? k + 1 : -1, k - NU, k + NU]) if (n >= 0 && n < NU * NV && !seen[n] && of(n)) { seen[n] = 1; q.push(n); } } return seen; };
  const field = flood(at(Math.floor((0 - U0) / CELL), Math.floor((-878 - V0) / CELL)), (k) => big[k] > 0), out = flood(0, (k) => !field[k]);
  for (let k = 0; k < NU * NV; k++) mask[k] = out[k] ? 0 : 1;
  // walk the edges between inside and outside into loops
  const next = new Map<number, number[]>(), P = (i: number, j: number) => j * (NU + 1) + i, link = (a: number, b: number) => { const l = next.get(a); if (l) l.push(b); else next.set(a, [b]); };
  for (let j = 1; j < NV - 1; j++) for (let i = 1; i < NU - 1; i++) if (mask[at(i, j)]) { if (!mask[at(i, j - 1)]) link(P(i, j), P(i + 1, j)); if (!mask[at(i + 1, j)]) link(P(i + 1, j), P(i + 1, j + 1)); if (!mask[at(i, j + 1)]) link(P(i + 1, j + 1), P(i, j + 1)); if (!mask[at(i - 1, j)]) link(P(i, j + 1), P(i, j)); }
  const raw: Pt[][] = [];
  for (const [a0] of next) { while (next.get(a0)?.length) { const L: number[] = [a0]; let a = a0; for (;;) { const n = next.get(a)?.pop(); if (n === undefined) break; a = n; if (a === a0) break; L.push(a); } if (L.length > 8) raw.push(L.map((p) => ({ u: U0 + (p % (NU + 1)) * CELL, v: V0 + Math.floor(p / (NU + 1)) * CELL }))); } }
  // straighten the staircase
  const dp = (L: { u: number; v: number }[], a: number, b: number, keep: Set<number>) => { let m = 0, k = -1; const A = L[a], B = L[b % L.length], l = Math.hypot(B.u - A.u, B.v - A.v) || 1; for (let i = a + 1; i < b; i++) { const d = Math.abs((B.u - A.u) * (A.v - L[i].v) - (A.u - L[i].u) * (B.v - A.v)) / l; if (d > m) { m = d; k = i; } } if (m > 10) { keep.add(k); dp(L, a, k, keep); dp(L, k, b, keep); } };
  return loops = raw.map((L) => { const h = L.length >> 1, keep = new Set([0, h]); dp(L, 0, h, keep); dp(L, h, L.length, keep); return [...keep].sort((a, b) => a - b).map((i) => L[i]); });
}

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb = true) { const c = document.createElement("canvas"), k = IS_TOUCH && Math.max(w, h) > 1024 ? 0.5 : 1; c.width = w * k; c.height = h * k; const g = c.getContext("2d")!; g.scale(k, k); draw(g); const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; }
const sign = (text: string, bg: string, fg: string, w = 1024, h = 128) => new THREE.MeshBasicMaterial({ map: canvasTex(w, h, (g) => { g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = fg; g.font = `800 ${Math.round(h * 0.5)}px 'Space Grotesk', sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(text, w / 2, h / 2 + 3, w * 0.94); }) });

function buildFence(group: THREE.Group) {
  const link = canvasTex(256, 256, (g) => { // 2.6 m: diamonds below, three barbed strands above
    g.clearRect(0, 0, 256, 256); g.strokeStyle = "#9aa3a8"; g.lineWidth = 2.2; for (let i = -256; i < 512; i += 16) { g.beginPath(); g.moveTo(i, 52); g.lineTo(i + 204, 256); g.moveTo(i + 204, 52); g.lineTo(i, 256); g.stroke(); }
    g.clearRect(0, 0, 256, 50); g.lineWidth = 3; for (const y of [6, 22, 38, 52, 250]) { g.beginPath(); g.moveTo(0, y); g.lineTo(256, y); g.stroke(); if (y < 40) for (let x = 8; x < 256; x += 32) { g.beginPath(); g.moveTo(x - 5, y - 6); g.lineTo(x + 5, y + 6); g.moveTo(x + 5, y - 6); g.lineTo(x - 5, y + 6); g.stroke(); } }
  });
  const wire = new THREE.MeshStandardMaterial({ map: link, transparent: true, alphaTest: 0.12, side: THREE.DoubleSide, roughness: 0.6, metalness: 0.4, depthWrite: false }), posts: THREE.Matrix4[] = [], plates: THREE.Matrix4[] = [];
  let pos: number[] = [], uv: number[] = [], idx: number[] = []; const flush = () => { if (!idx.length) return; const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); const m = new THREE.Mesh(g, wire); m.matrixAutoUpdate = false; group.add(m); pos = []; uv = []; idx = []; };
  let since = 0; const inHall = (p: { u: number; v: number }) => Math.abs(p.u) < 230.4 && Math.abs(p.v) < HV + 0.2, M = new THREE.Matrix4();
  for (const L of outline()) for (let s = 0; s < L.length; s++) {
    const A = L[s], B = L[(s + 1) % L.length], l = Math.hypot(B.u - A.u, B.v - A.v), n = Math.max(1, Math.ceil(l / 4)), pt = (k: number) => ({ u: A.u + ((B.u - A.u) * k) / n, v: A.v + ((B.v - A.v) * k) / n });
    for (let k = 0; k < n; k++) {
      const a = pt(k), b = pt(k + 1); if (inHall(a) || inHall(b)) { if (inHall(a) && inHall(b)) continue; for (const p of [a, b]) if (inHall(p)) p.u = Math.sign(p.u) * 230.2; }
      const ax = wx(a.u, a.v), az = wz(a.u, a.v), bx = wx(b.u, b.v), bz = wz(b.u, b.v), ay = heightAt(ax, az), by = heightAt(bx, bz), d = Math.hypot(bx - ax, bz - az), q = pos.length / 3, ry = Math.atan2(bx - ax, bz - az);
      pos.push(ax, ay - 0.05, az, bx, by - 0.05, bz, ax, ay + 2.6, az, bx, by + 2.6, bz); uv.push(0, 0, d / 2.6, 0, 0, 1, d / 2.6, 1); idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2);
      posts.push(new THREE.Matrix4().makeTranslation(ax, ay, az)); addStaticBox({ x: (ax + bx) / 2, y: (ay + by) / 2 + 1.3, z: (az + bz) / 2, hx: 0.1, hy: 2.6 + Math.abs(by - ay) / 2, hz: d / 2 + 0.05, rot: ry });
      if (++since > 14) { since = 0; plates.push(M.clone().makeRotationY(ry + Math.PI / 2).setPosition((ax + bx) / 2, (ay + by) / 2 + 1.45, (az + bz) / 2)); } if (idx.length > 900) flush();
    }
  } flush();
  const inst = (g: THREE.BufferGeometry, m: THREE.Material, L: THREE.Matrix4[]) => { for (let i = 0; i < L.length; i += 160) { const S = L.slice(i, i + 160), I = new THREE.InstancedMesh(g, m, S.length); S.forEach((x, k) => I.setMatrixAt(k, x)); I.computeBoundingSphere(); group.add(I); } };
  inst(new THREE.CylinderGeometry(0.035, 0.04, 2.75, 6).translate(0, 1.32, 0), new THREE.MeshStandardMaterial({ color: 0x8d9599, roughness: 0.5, metalness: 0.6 }), posts);
  const w = sign("ZONA RESTRITA · RESTRICTED AREA", "#f2c230", "#14161a", 768, 256); w.side = THREE.DoubleSide; inst(new THREE.PlaneGeometry(1.1, 0.37), w, plates);
}

/** one hangar in its own frame: +x is out of the big doors, z across, y = 0 the floor */
function hangar(n: number) {
  const g = new THREE.Group(), prof: [number, number][] = []; for (let i = 0; i <= 28; i++) { const a = Math.PI * (i / 28), c = -Math.cos(a), s = Math.sin(a); prof.push([W * Math.sign(c) * Math.pow(Math.abs(c), 0.8), 5.5 + 9 * Math.pow(s, 0.8)]); } prof.unshift([-W, 0]); prof.push([W, 0]);
  const rib = canvasTex(64, 64, (c) => { const q = c.createLinearGradient(0, 0, 64, 0); q.addColorStop(0, "#303030"); q.addColorStop(0.5, "#ffffff"); q.addColorStop(1, "#303030"); c.fillStyle = q; c.fillRect(0, 0, 64, 64); }, false);
  const shell = (x0: number, x1: number, nx: number, inset: number) => { const p: number[] = [], uv: number[] = [], ix: number[] = [], m = prof.length; for (let i = 0; i <= nx; i++) for (let j = 0; j < m; j++) { const [z, y] = prof[j], k = 1 - inset / W; p.push(x0 + ((x1 - x0) * i) / nx, y * (y > 5 ? 1 - inset / 14 : 1), z * k); uv.push(((x1 - x0) * i) / nx / 0.6, j / 4); } for (let i = 0; i < nx; i++) for (let j = 0; j < m - 1; j++) { const a = i * m + j, b = a + m; ix.push(a, a + 1, b, b, a + 1, b + 1); } const q = new THREE.BufferGeometry(); q.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); q.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); q.setIndex(ix); q.computeVertexNormals(); return q; };
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, sh = true) => { const o = new THREE.Mesh(geo, m); o.castShadow = o.receiveShadow = sh; g.add(o); return o; };
  const sheet = (color: number, e = 0) => new THREE.MeshStandardMaterial({ color, bumpMap: rib, bumpScale: 2, roughness: 0.55, metalness: 0.35, side: THREE.DoubleSide, emissive: 0xfff2da, emissiveIntensity: e });
  add(shell(-D, D, 1, 0), sheet(0xb4bcc0)); add(shell(-D + 0.05, D - 0.05, 1, 0.22), sheet(0xd8d5cc, 0.1), false);
  // back wall with the people's door, gable over the big doors
  const face = (hole: (s: THREE.Shape) => void, from = 0) => { const s = new THREE.Shape(); const P = prof.filter((q) => q[1] >= from); if (from) { const w = 27.6; s.moveTo(-w, from); for (const q of P) s.lineTo(q[0], q[1]); s.lineTo(w, from); } else { s.moveTo(prof[0][0], prof[0][1]); for (const q of prof.slice(1)) s.lineTo(q[0], q[1]); } s.closePath(); hole(s); return new THREE.ExtrudeGeometry(s, { depth: 0.25, bevelEnabled: false }).rotateY(Math.PI / 2); };
  const wall = new THREE.MeshStandardMaterial({ color: 0xa9b2b6, roughness: 0.6, metalness: 0.25, side: THREE.DoubleSide, emissive: 0xfff2da, emissiveIntensity: 0.05 });
  add(face((s) => { const rect = (z0: number, z1: number, y0: number, y1: number) => { const h = new THREE.Path(); h.moveTo(z0, y0); h.lineTo(z0, y1); h.lineTo(z1, y1); h.lineTo(z1, y0); h.closePath(); s.holes.push(h); }; rect(-2, 2, 0.01, 3.2); for (const z of [-18, -11, 7, 14]) rect(z, z + 4.5, 6.2, 8.4); }).translate(-D - 0.12, 0, 0), wall); add(face(() => {}, 9.8).translate(D - 0.12, 0, 0), wall);
  const B = new Builder(), L = new Builder(), box = (x: number, y: number, z: number, hx: number, hy: number, hz: number, c: number, yaw = 0) => B.box(x, y + hy, z, hx, hy, hz, yaw, 0, c);
  // sliding doors, run back to the sides
  for (const s of [-1, 1]) for (let k = 0; k < 3; k++) { box(D + 0.35 + k * 0.32, 0.05, s * (24.3 - k * 0.5), 0.12, 4.85, 3.6, [0x2f5f86, 0x376b94, 0x2a567a][k]); for (const y of [1.2, 4.6, 8]) box(D + 0.5 + k * 0.32, y, s * (24.3 - k * 0.5), 0.05, 0.08, 3.6, 0x1c3a54); }
  box(D + 0.7, 9.8, 0, 0.6, 0.25, 28, 0x2a3036); for (let k = 0; k < 3; k++) box(D + 0.35 + k * 0.32, 0, 0, 0.04, 0.02, 28, 0x33383c);
  // roof trusses and lamps
  for (let x = -D + 3; x <= D - 2; x += 6) for (let i = 1; i < prof.length - 2; i++) { const a = prof[i], b = prof[i + 1]; for (const [k, r] of [[0.965, 0.1], [0.9, 0.08]]) B.beam(x, a[1] * k, a[0] * k, x, b[1] * k, b[0] * k, r, 0x59636a); B.beam(x, a[1] * 0.965, a[0] * 0.965, x, b[1] * 0.9, b[0] * 0.9, 0.05, 0x59636a); }
  for (let x = -D + 6; x <= D - 5; x += 6) for (const z of [-15, -5, 5, 15]) { box(x, 11.35 - Math.abs(z) * 0.06, z, 0.35, 0.12, 1.5, 0x3a4046); L.box(x, 11.3 - Math.abs(z) * 0.06, z, 0.28, 0.03, 1.4, 0, 0, 0xfff4dc); }
  // the workshop along the walls
  for (const s of [-1, 1]) for (let k = 0; k < 4; k++) { const x = -17 + k * 8, z = s * 25.6; if ((k + n) % 3 === 0) { box(x, 0, z, 1.7, 0.45, 0.45, 0x51402e); box(x, 0.9, z, 1.8, 0.05, 0.55, 0x9a7a50); box(x - 0.9, 1, z, 0.25, 0.16, 0.2, 0x2a6b9c); box(x + 0.6, 1, z, 0.4, 0.08, 0.25, 0x8a8f94); box(x, 1.4, z + s * 0.6, 1.8, 0.7, 0.04, 0x2a3036); for (let q = 0; q < 9; q++) box(x - 1.5 + q * 0.37, 1.6 + (q % 3) * 0.12, z + s * 0.54, 0.03, 0.2 + (q % 2) * 0.08, 0.02, 0xb8bcc0); } else if ((k + n) % 3 === 1) { for (let q = 0; q < 2; q++) { box(x + q * 1.3, 0.1, z, 0.55, 0.5, 0.32, 0xb3201c); for (let d = 0; d < 4; d++) box(x + q * 1.3, 0.2 + d * 0.23, z - s * 0.33, 0.48, 0.08, 0.01, 0xd9dcdf); } } else for (let q = 0; q < 5; q++) { const c = [0x1f5fa8, 0xc8a01c, 0x8a2018][q % 3]; for (let a = 0; a < 3; a++) B.box(x + (q % 3) * 0.7, 0.45, z + s * 0.35 - s * Math.floor(q / 3) * 0.7, 0.2, 0.45, 0.28, (a * Math.PI) / 3, 0, c); } }
  // boarding steps, a power cart, chocks, extinguishers
  for (let k = 0; k < 7; k++) box(-6 + k * 0.32, 0, -17, 0.16, 0.14 + k * 0.14, 0.45, 0xd8a81c); for (const z of [-17.5, -16.5]) B.beam(-6.2, 1.1, z, -3.9, 3.0, z, 0.03, 0xe8c040); box(9, 0.25, 19, 1.3, 0.5, 0.7, 0xe0b020); box(9.4, 1.25, 19, 0.7, 0.18, 0.6, 0x2c3034); for (const [x, z] of [[8, 18.3], [10, 18.3], [8, 19.7], [10, 19.7]]) box(x, 0, z, 0.22, 0.22, 0.09, 0x15171a); for (const z of [-2.7, 2.7]) box(-D + 0.4, 0.5, z, 0.09, 0.32, 0.09, 0xd01818);
  // the desk where you choose a plane
  box(-13, 0, 9, 0.5, 0.52, 1.3, 0x2a4c6a); box(-13, 1.04, 9, 0.6, 0.03, 1.4, 0xd9d6cf); box(-13.2, 1.1, 9, 0.04, 0.35, 0.62, 0x101316);
  const m = B.mesh(); m.updateMatrix(); g.add(m); const lamp: THREE.Mesh = L.mesh(); lamp.material = new THREE.MeshBasicMaterial({ color: 0xfff1d0, toneMapped: false }); lamp.castShadow = false; lamp.updateMatrix(); g.add(lamp);
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(1.14, 0.6), new THREE.MeshBasicMaterial({ map: canvasTex(512, 270, (c) => { c.fillStyle = "#071a2c"; c.fillRect(0, 0, 512, 270); c.fillStyle = "#49c6ff"; c.font = "700 38px 'Space Grotesk', sans-serif"; c.fillText("FROTA · FLEET", 26, 54); c.fillStyle = "#ffffff"; c.font = "600 25px 'Space Grotesk', sans-serif"; ["Caça Falcão", "Avioneta", "Jato executivo", "Avião comercial"].forEach((t, i) => { c.fillStyle = i ? "#0f2d47" : "#1c76b4"; c.fillRect(22, 78 + i * 44, 468, 37); c.fillStyle = "#fff"; c.fillText(t, 36, 106 + i * 44); }); }) })); scr.position.set(-13.15, 1.45, 9); scr.rotation.y = Math.PI / 2; g.add(scr);
  // floor: worn concrete, a lead-in line, the bay number
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(2 * D + 52, 2 * W).rotateX(-Math.PI / 2).translate(26, 0.05, 0), new THREE.MeshStandardMaterial({ map: canvasTex(2048, 1194, (c) => { const sx = 2048 / 96, sz = 1194 / 56; c.fillStyle = "#8f8c85"; c.fillRect(0, 0, 2048, 1194); let s = 3; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647); c.fillStyle = "#a9a69e"; c.fillRect(0, 0, 44 * sx, 1194); for (let i = 0; i < 9000; i++) { c.fillStyle = r() < 0.5 ? "#0000000c" : "#ffffff0c"; const q = 2 + r() * 14; c.fillRect(r() * 2048, r() * 1194, q, q); } for (let i = 0; i < 26; i++) { const x = r() * 900, y = r() * 1194, q = 8 + r() * 40, k = c.createRadialGradient(x, y, 0, x, y, q); k.addColorStop(0, "#1a171444"); k.addColorStop(1, "#1a171400"); c.fillStyle = k; c.fillRect(x - q, y - q, q * 2, q * 2); } c.strokeStyle = "#5b595466"; c.lineWidth = 2; for (let x = 0; x < 96; x += 6) { c.beginPath(); c.moveTo(x * sx, 0); c.lineTo(x * sx, 1194); c.stroke(); } for (let z = 0; z < 56; z += 6) { c.beginPath(); c.moveTo(0, z * sz); c.lineTo(2048, z * sz); c.stroke(); } c.strokeStyle = "#e8b81c"; c.lineWidth = 6; c.beginPath(); c.moveTo(16 * sx, 597); c.lineTo(2048, 597); c.stroke(); c.strokeRect(5 * sx, 9 * sz, 37 * sx, 38 * sz); c.save(); c.translate(56 * sx, 597 + 9 * sz); c.rotate(Math.PI / 2); c.fillStyle = "#e8b81c"; c.font = "800 190px 'Space Grotesk', sans-serif"; c.textAlign = "center"; c.fillText(String(n), 0, 0); c.restore(); }), roughness: 0.62 })); floor.receiveShadow = true; g.add(floor);
  for (const [x, ry, w, h, y] of [[-D - 0.26, -Math.PI / 2, 9, 1.4, 4.6], [D + 1.35, Math.PI / 2, 22, 2.4, 11.4]]) { const q = new THREE.Mesh(new THREE.PlaneGeometry(w, h), sign(`HANGAR ${n}`, "#15324a", "#ffffff", 1024, Math.round((1024 * h) / w))); q.position.set(x, y, 0); q.rotation.y = ry; g.add(q); }
  return g;
}

// ---------------------------------------------------------------- the way through
interface Gate { stage: "sec" | "pass" | "cust"; u: number; v: number; open: boolean; t: number; hold: number; col: InstanceType<typeof R.Collider>; leaves: THREE.Mesh[] }
export interface AirDeps { stars(): number; armed(): boolean; takeArms(): void; giveArms(): void; notify(h: string, s?: number): void; alarm(): void; spawn(key: string, x: number, z: number, y: number, yaw: number, big: boolean): void }
export const FLEET: [string, string, string, boolean][] = [["fighterOrange", "Caça Falcão", "Fighter, grey · lock-on missiles", false], ["fighterSand", "Caça Duna", "Fighter, desert · lock-on missiles", false], ["ultralight", "Ultraleve", "Tiny and slow, lands anywhere", false], ["prop", "Avioneta", "Light propeller plane", false], ["bizjet", "Jato executivo", "Fast private jet", false], ["heli", "Helicóptero", "Up, down, hover", false], ["airliner", "Avião comercial", "38 m, waits outside", true], ["widebody", "Widebody", "62 m, waits outside", true], ["jumbo", "Jumbo", "72 m, waits outside", true]];

/** 0…1: how far inside the terminal or a hangar the camera is, where the eye opens up */
export function indoors(p: THREE.Vector3) {
  const { u, v } = toHall(p.x, p.z), s = (d: number) => Math.min(1, Math.max(0, d / 6 + 0.5));
  if (Math.abs(p.y - 105) > 32 || Math.abs(u) > 240) return 0;
  let k = p.y > TERMINAL.floor - 1 && p.y < TERMINAL.floor + 19 ? Math.min(s(230 - Math.abs(u)), s(HV - Math.abs(v))) : 0;
  for (const c of HANGARS) k = Math.max(k, Math.min(s(W - Math.abs(u - c)), s(D - Math.abs(v - HANGAR_V))) * (p.y < APRON_Y + 14 ? 1 : 0)); return k;
}

export class Airfield {
  group = new THREE.Group(); private near = new THREE.Group(); private gates: Gate[] = []; cleared = false; menuOpen = false;
  private busy: { g: Gate; t: number; dur: number; say: string; end: () => void } | null = null; private told = 0; private held = false; private menu: HTMLElement; private card: HTMLElement; private at = 0; private refused = 0; private stamp = false; deps!: AirDeps;
  constructor() {
    for (let i = allBuildings.length - 1; i >= 0; i--) { const b = allBuildings[i], p = toHall(b.x, b.z), r = Math.max(b.w, b.d) / 2; if (Math.abs(p.u) < 160 + r && p.v < -40 && p.v > -245 - r) allBuildings.splice(i, 1); }
    reserve(wx(0, -150), wz(0, -150), 200, 330, YAW);
    buildFence(this.group);
    HANGARS.forEach((u, i) => {
      const h = hangar(i + 1); h.position.set(wx(u, HANGAR_V), APRON_Y, wz(u, HANGAR_V)); h.rotation.y = YAW; this.group.add(h);
      const col = (x: number, z: number, hx: number, hy: number, hz: number) => addStaticBox({ x: wx(u + z, HANGAR_V - x), y: APRON_Y + hy, z: wz(u + z, HANGAR_V - x), hx, hy, hz, rot: YAW }); // +x is −v, z is u
      for (const s of [-1, 1]) { col(0, s * W, D, 6, 0.3); col(-D, s * (W / 2 + 1), 0.3, 6, W / 2 - 1); col(D + 0.7, s * 24.2, 0.6, 5, 3.9); } col(-13, 9, 0.6, 0.55, 1.4); for (const s of [-1, 1]) col(-5, s * 25.8, 15, 0.8, 0.7); col(9, 19, 1.3, 0.7, 0.7); col(-5, -17, 1.2, 1, 0.5);
    });
    this.way(); this.group.add(this.near);
    const ui = document.getElementById("ui")!; this.menu = document.createElement("div"); this.menu.className = "hud-time hud-spawn"; this.menu.style.display = "none"; ui.append(this.menu); this.card = document.createElement("div"); this.card.className = "air-card"; ui.append(this.card);
    this.menu.innerHTML = `<div class="tm-head"><b>FROTA · FLEET</b><span>F</span></div><div class="tm-row"></div><div class="tm-foot">Pick an aircraft: it rolls out in this hangar · <kbd>F</kbd> close</div>`; const row = this.menu.querySelector(".tm-row")!;
    for (const [key, name, about, big] of FLEET) { const b = document.createElement("button"); b.innerHTML = `${name}<small>${about}</small>`; b.onclick = () => { const u = HANGARS[this.at], v = big ? HANGAR_V - 66 : HANGAR_V; this.deps.spawn(key, wx(u, v), wz(u, v), APRON_Y, OUT, big); this.close(); this.deps.notify(`<b>${name}</b> is ready · <kbd>F</kbd> next to it to get in`); }; row.append(b); }
  }
  /** partitions, booths, gates and the ramp, in hall coordinates */
  private way() {
    const FY = TERMINAL.floor, B = new Builder(), Gl = new Builder(), box = (b: Builder, u: number, v: number, y: number, hu: number, hv: number, hy: number, c: number, solid = false) => { const x = wx(u, v), z = wz(u, v); b.box(x, FY + y + hy, z, hv, hy, hu, YAW, 0, c); if (solid) addStaticBox({ x, y: FY + y + hy, z, hx: hv, hy, hz: hu, rot: YAW }); };
    const DARK = 0x23272c, PALE = 0xe6e4de, BLUE = 0x1f5f9c, STEEL = 0x8d949a, pane = (mat: THREE.Material, u: number, v: number, y: number, w: number, h: number, f: 1 | -1) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat); m.position.set(wx(u, v), FY + y, wz(u, v)); m.rotation.y = Math.atan2(S.x * f, S.z * f); this.near.add(m); };
    // closed lanes at security
    for (let a = -52; a <= 52; a += 8) if (!LANES.includes(a)) { box(B, a, SEC_V, 0.55, 0.95, 0.05, 0.1, 0xc8281e, true); box(B, a, SEC_V, 0.95, 0.95, 0.05, 0.1, 0xf0f0ec, true); addStaticBox({ x: wx(a, SEC_V), y: FY + 1.2, z: wz(a, SEC_V), hx: 0.1, hy: 1.2, hz: 1, rot: YAW }); pane(sign("FECHADO", "#c8281e", "#ffffff", 512, 128), a, SEC_V + 0.42, 2.55, 1.9, 0.42, 1); } else { pane(sign("ABERTO", "#1f8a4a", "#ffffff", 512, 128), a, SEC_V + 0.42, 2.55, 1.9, 0.42, 1); for (let k = 0; k < 3; k++) { box(B, a + 3.2, SEC_V + 2 + k * 1.5, 0.92, 0.3, 0.42, 0.05, 0xb7bcc0); box(B, a + 3.2, SEC_V + 2 + k * 1.5, 1.0, 0.18, 0.28, 0.12, [0x3a3f58, 0x7a3b2a, 0x2f5a46][k]); } }
    // the passport and customs hall: glass walls 8 m either side of the way out
    const c = (-14.6 - HV) / 2, half = (HV - 14.6) / 2; for (const s of [-1, 1]) { box(Gl, s * 8, c, 0, 0.05, half, 1.6, 0xbcd6e6, true); box(B, s * 8, c, 3.2, 0.1, half, 0.08, DARK); for (let v = -14.6; v > -HV; v -= 3.2) box(B, s * 8, v, 0, 0.07, 0.07, 1.6, DARK); } box(B, 0, -14.6, 3.2, 8, 0.18, 0.3, DARK);
    pane(sign("PASSAPORTES · PASSPORT CONTROL", "#15324a", "#ffffff", 1400, 90), 0, -14.38, 3.5, 13, 0.62, 1); pane(sign("HANGARES · PRIVATE AVIATION  ↓", "#f2c230", "#14161a", 1024, 110), 0, -14.3, 5.0, 9, 0.97, 1); pane(sign("SAÍDA · EXIT", "#1f8a4a", "#ffffff", 512, 96), 0, -14.8, 3.5, 4, 0.62, -1);
    const wall = (v: number) => { for (const s of [-1, 1]) box(Gl, s * 4.6, v, 0, 3.4, 0.05, 1.15, 0xbcd6e6, true); };
    wall(PASS_V); for (const u of [-5.6, -2.7, 2.7, 5.6]) { box(B, u, PASS_V + 0.4, 0, 1.05, 0.95, 0.55, BLUE, true); box(B, u, PASS_V + 0.4, 1.1, 1.15, 1.05, 0.03, PALE); box(Gl, u, PASS_V + 1.3, 1.16, 1.05, 0.03, 0.5, 0xcfe4ee); box(B, u + 0.4, PASS_V + 0.7, 1.16, 0.25, 0.04, 0.2, DARK); box(B, u, PASS_V + 0.4, 2.35, 1.15, 1.1, 0.06, BLUE); for (const [a, b] of [[-1, -0.9], [1, -0.9], [-1, 0.9], [1, 0.9]]) box(B, u + a, PASS_V + 0.4 + b, 1.1, 0.04, 0.04, 0.63, DARK); }
    pane(sign("CIDADÃOS PORTUGUESES E UE", "#1f5f9c", "#ffffff", 700, 90), 0, PASS_V + 1.5, 2.65, 5.4, 0.62, 1);
    wall(CUST_V); for (const u of [-4.7, 4.7]) { box(B, u, CUST_V + 2.6, 0, 0.75, 2.2, 0.42, STEEL, true); box(B, u, CUST_V + 2.6, 0.84, 0.7, 2.2, 0.04, DARK); box(B, u, CUST_V + 1.6, 0.88, 0.75, 0.8, 0.5, 0xc9cdd0); box(B, u, CUST_V + 3.7, 0.92, 0.35, 0.5, 0.2, u < 0 ? 0x6a3a26 : 0x24405a); }
    pane(sign("ALFÂNDEGA · CUSTOMS", "#1f8a4a", "#ffffff", 900, 110), 0, CUST_V + 0.12, 2.75, 5.6, 0.7, 1); pane(sign("NADA A DECLARAR", "#1f8a4a", "#ffffff", 700, 100), 5, CUST_V + 0.13, 1.8, 3.4, 0.5, 1);
    for (const s of [-1, 1]) for (let k = 0; k < 4; k++) box(B, s * 1.5, -15.4 - k * 0.95, 0, 0.03, 0.03, 0.5, STEEL);
    // the ramp down to the apron: glass sides, a light roof
    const v0 = -HV - 0.2, v1 = -88, run = v0 - v1, drop = FY - APRON_Y, ang = Math.atan2(drop, run), hyp = Math.hypot(run, drop) / 2, mid = (v0 + v1) / 2, tilt = (b: Builder, u: number, y: number, hu: number, hy: number, c: number, solid: boolean, hz = hyp) => { const x = wx(u, mid), z = wz(u, mid), Y = FY - drop / 2 + y; b.box(x, Y, z, hu, hy, hz, YAW + Math.PI / 2, -ang, c); if (solid) addStaticBox({ x, y: Y, z, hx: hu, hy, hz, rot: YAW + Math.PI / 2, pitch: -ang }); };
    tilt(B, 0, -0.2, 2.5, 0.2, 0xb9b6ae, true, hyp + 0.3); for (const s of [-1, 1]) { tilt(Gl, s * 2.4, 1.4, 0.04, 1.4, 0xbcd6e6, true); tilt(B, s * 2.32, 1.05, 0.04, 0.04, 0xb8bcc0, false); tilt(B, s * 2.4, 2.8, 0.09, 0.09, DARK, false); } tilt(B, 0, 2.95, 2.7, 0.08, PALE, false);
    for (let k = 1; k < 7; k++) { const v = v0 - (run * k) / 7, h = drop * (1 - k / 7); if (h > 1) for (const s of [-1, 1]) box(B, s * 2.3, v, -(FY - APRON_Y), 0.16, 0.16, (h - 0.3) / 2, STEEL, true); }
    const mb = B.mesh(), mg: THREE.Mesh = Gl.mesh(); mg.material = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.26, roughness: 0.05, metalness: 0.4, depthWrite: false }); mg.castShadow = false; mg.renderOrder = 2; this.near.add(mb, mg);
    const leaf = new THREE.MeshStandardMaterial({ color: 0x9fd2ea, transparent: true, opacity: 0.45, roughness: 0.05, emissive: 0xb01812, emissiveIntensity: 0.35 });
    const gate = (stage: Gate["stage"], u: number, v: number, w: number) => { const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), YAW), col = world.createCollider(R.ColliderDesc.cuboid(0.12, 1.2, w).setTranslation(wx(u, v), FY + 1.2, wz(u, v)).setRotation(q).setCollisionGroups(groups(G_STATIC | 0x8000, 0xffff))); const leaves = [-1, 1].map((s) => { const m = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.25, w - 0.04), leaf.clone()); m.position.set(wx(u + (s * w) / 2, v), FY + 0.85, wz(u + (s * w) / 2, v)); m.rotation.y = YAW; m.userData.s = s; m.userData.w = w; this.near.add(m); return m; }); this.gates.push({ stage, u, v, open: false, t: 0, hold: 0, col, leaves }); };
    for (const a of LANES) gate("sec", a, SEC_V, 0.93); gate("pass", 0, PASS_V, 1.2); gate("cust", 0, CUST_V, 1.2);
  }
  close() { this.menuOpen = false; this.menu.style.display = "none"; }
  private setOpen(g: Gate, on: boolean) { if (g.open === on) return; g.open = on; g.hold = 9; g.col.setEnabled(!on); for (const m of g.leaves) { const M = m.material as THREE.MeshStandardMaterial; M.emissive.setHex(on ? 0x12b04a : 0xb01812); } }
  private run(g: Gate, dur: number, say: string, end: () => void) { this.busy = { g, t: 0, dur, say, end }; sfx.click(); }
  /** each frame. foot: where you stand (null when driving). Returns the prompt to show, or null */
  update(dt: number, foot: { x: number; y: number; z: number } | null, press: boolean, spot: { x: number; z: number }): string | null {
    const D0 = this.deps, far = toHall(spot.x, spot.z); this.near.visible = Math.hypot(far.u, far.v) < 700;
    for (const g of this.gates) { g.t += ((g.open ? 1 : 0) - g.t) * Math.min(1, dt * 7); for (const m of g.leaves) { const s = m.userData.s as number, w = m.userData.w as number, u = g.u + s * (w / 2 + g.t * w * 0.86); m.position.x = wx(u, g.v); m.position.z = wz(u, g.v); } if (g.open && (g.hold -= dt) < 0 && !(foot && Math.abs(far.v - g.v) < 0.9 && Math.abs(far.u - g.u) < 2)) this.setOpen(g, false); }
    this.told -= dt; this.refused -= dt; if (!foot) { this.busy = null; this.card.classList.remove("on"); if (this.menuOpen) this.close(); return null; }
    const { u, v } = far, inHall = Math.abs(u) < 231 && Math.abs(v) < HV + 0.4 && foot.y > TERMINAL.floor - 1.5;
    if (inHall ? v > SEC_V + 5 : !airside(foot.x, foot.z)) { this.cleared = false; if (this.held) { this.held = false; D0.giveArms(); } }
    else if (!inHall && !this.cleared) { if (this.told <= 0) { this.told = 12; D0.alarm(); D0.notify("🚨 <b>Restricted area!</b> The only way in is through the terminal: security, passports, customs", 6); } }
    // the desk in a hangar
    for (let i = 0; i < 3; i++) if (Math.hypot(u - (HANGARS[i] + 9), v - (HANGAR_V + 13)) < 3.2 && Math.abs(foot.y - APRON_Y) < 3) { this.at = i; if (press) { this.menuOpen = !this.menuOpen; this.menu.style.display = this.menuOpen ? "" : "none"; if (this.menuOpen) document.exitPointerLock?.(); } return this.menuOpen ? "Pick an aircraft · <kbd>F</kbd> close" : "<kbd>F</kbd> Choose a plane or a jet"; }
    if (this.menuOpen) this.close(); if (!inHall) return null;
    if (this.busy) { const b = this.busy; b.t += dt; if (Math.abs(u - b.g.u) > 2.6 || Math.abs(v - b.g.v) > 4.6) { this.busy = null; this.card.classList.remove("on"); return null; } if (b.t >= b.dur) { this.busy = null; b.end(); return null; } return `${b.say} <b>${"▮".repeat(Math.floor((b.t / b.dur) * 8))}${"▯".repeat(8 - Math.floor((b.t / b.dur) * 8))}</b>`; }
    for (const g of this.gates) {
      const dv = v - g.v, du = Math.abs(u - g.u); if (du > 1.9 || Math.abs(dv) > (g.stage === "sec" ? 2.4 : 3.4)) continue; if (g.open) return null;
      if (dv < 0) { this.setOpen(g, true); return null; } // the way out is always free
      if (this.refused > 0) return "Move along, please.";
      const no = (t: string) => { this.refused = 4; sfx.deny(); D0.notify(t, 4); };
      if (g.stage === "sec") {
        if (!press) return `<kbd>F</kbd> Put your things in the tray${D0.armed() ? " (weapons too: they travel sealed)" : ""}`;
        if (D0.stars()) { no("<b>Security:</b> “You're wanted. Not today.”"); return null; }
        this.run(g, 2.6, "Scanning your things…", () => { if (D0.armed()) { this.held = true; D0.takeArms(); D0.notify("<b>Security:</b> “These go in a sealed bag. You get them back after customs.”", 5); } else D0.notify("<b>Security:</b> “All clear. Go ahead.”", 3); sfx.pickup(); this.setOpen(g, true); });
      } else if (g.stage === "pass") {
        if (!press) return "<kbd>F</kbd> Show your passport";
        this.stamp = false; this.card.innerHTML = `<div class="ac-l"><b>PORTUGAL</b><span>PASSAPORTE</span></div><div class="ac-r"><i></i><dl><dt>Nome · Name</dt><dd>BERNARDO</dd><dt>Nacionalidade</dt><dd>PORTUGUESA</dd><dt>N.º</dt><dd>SC 007 1755</dd></dl><em>SAÍDA<br>LISBOA</em></div><p>P&lt;PRT&lt;BERNARDO&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;</p>`; this.card.className = "air-card on";
        this.run(g, 2.8, "The officer checks your face…", () => { this.card.classList.add("ok"); sfx.thud(); setTimeout(() => this.card.classList.remove("on"), 1300); D0.notify("<b>Officer:</b> “Boa viagem, Bernardo.”", 3); this.setOpen(g, true); });
      } else {
        if (!press) return "<kbd>F</kbd> Nothing to declare";
        const pick = Math.random() < 0.35; if (pick) D0.notify("<b>Customs:</b> “Random check. Open the bag, please.”", 4);
        this.run(g, pick ? 4.5 : 1.8, pick ? "Searching your bag…" : "Customs looks you over…", () => { this.cleared = true; if (this.held) { this.held = false; D0.giveArms(); D0.notify("<b>Customs:</b> “Your sealed bag. Hangars are down the ramp.”", 5); } else D0.notify("<b>Customs:</b> “Thank you. Hangars are down the ramp.”", 4); sfx.pickup(); this.setOpen(g, true); });
      }
      return null;
    }
    return null;
  }
}
