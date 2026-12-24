// The Atlantic, as one function. Swell is born far out in the west with a period, and that period is the only thing it
// keeps: as the bottom comes up each wave slows down, closes up on the one in front, turns to face the beach, stands up,
// throws its lip and collapses into white water that runs up the sand and drains back. Where a wave is at any moment
// comes from its real travel time over the sea bed (solved once at the start, see `solve`), not from a pattern sliding
// along. The water shader draws it and boats, boards and swimmers ride it, so both halves (GLSL and TypeScript) must say
// the same thing.
import * as THREE from "three";
import { LITE, WORLD_D, WORLD_W, WORLD_X0, WORLD_Z0 } from "../config";
import { preset } from "../core/settings";
import { heights, HS, HNX, HNZ } from "./heightmap";

const DX = 0.893, DZ = -0.45, GR = 9.81;
/** deepest water the waves can feel, metres */
export const DEEP = 48;
/** how many waves are in a set, before the pattern of big and small ones comes round again */
const SET = 10;
/** wave number at a depth, from the real dispersion relation w² = g k tanh(k d) */
function waveNo(w: number, d: number) { let k = Math.max((w * w) / GR, w / Math.sqrt(GR * Math.max(0.05, d))); for (let i = 0; i < 12; i++) { const th = Math.tanh(k * d), f = GR * k * th - w * w, g = GR * th + GR * k * d * (1 - th * th); k -= f / g; } return k; }
/** two swells share the ocean: the everyday one (10.6 s) and the long storm swell (16 s), nearly always asleep. Periods divide 5300 s, where the clock wraps */
export const TRAINS = [5300 / 500, 5300 / 330].map((t) => { const w = (Math.PI * 2) / t, k = waveNo(w, DEEP); return { t, w, k, speed: w / k, l: (Math.PI * 2) / k }; });
/** speed over the bottom, by depth */
const SPEED = TRAINS.map((a) => Float32Array.from({ length: 193 }, (_, i) => a.w / waveNo(a.w, Math.max(0.25, i / 4))));
const speedAt = (i: number, d: number) => { const u = Math.min(191.99, Math.max(0, d * 4)), a = Math.floor(u), T = SPEED[i]; return T[a] + (T[a + 1] - T[a]) * (u - a); };
/** which way the swell runs out at sea */
export const SWELL = { x: DX, z: DZ };
/** height of the swell out at sea, metres (they stand up to a third taller before they break); big: the storm swell; now: the clock the water runs on; wind: how rough the wind makes it, 1 on an ordinary day */
export const sea = { h: 4.4, big: 0, now: 0, wind: 1 };
/** the swell comes and goes over the days: hours since the first midnight → metres. `set` pins it (the phone's wave app) */
export const swell = { day: 0, set: 0 };
const dice = (d: number, k: number) => { const v = Math.sin(d * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };
/** a storm far out sends in giants: about one day in six, building and fading over some hours; most reach 9-13 m, one in a long while 20 */
export function storm(h: number) {
  let m = 0; for (let d = Math.max(1, Math.floor(h / 24) - 1), e = d + 3; d < e; d++) if (dice(d, 1) < 0.17) { const x = (h - d * 24 - 4 - dice(d, 3) * 18) / 5; m = Math.max(m, (6.8 + 10.4 * Math.pow(dice(d, 2), 2.2)) * Math.exp(-x * x)); }
  return m < 0.8 ? 0 : m;
}
const calm = (h: number) => Math.min(5.2, Math.max(0.6, 2.9 + 1.4 * Math.sin(h * 0.105 - 0.6) + 0.9 * Math.sin(h * 0.043 + 0.9) + 0.35 * Math.sin(h * 0.31)));
export const forecast = (h: number) => ({ h: calm(h), big: storm(h) });
/** the tallest wave a forecast makes at an open beach */
export const tallest = (f: { h: number; big: number }) => Math.min(20, Math.max(f.h, f.big) * 1.35);
/** water this deep holds a wave this tall, and no taller */
const HOLD = 0.62;
/** the sea floor's grid: every 20 m, or every 40 m on phones */
export const SQ = LITE() ? 2 : 1, SNX = Math.ceil(HNX / SQ), SNZ = Math.ceil(HNZ / SQ), SM = 20 * SQ;
/** how big waves get at a place, metres from trough to crest */
export function sizeAt(x: number, z: number) {
  const i = Math.round((x - WORLD_X0) / SM), j = Math.round((z - WORLD_Z0) / SM); if (i < 0 || j < 0 || i >= SNX || j >= SNZ) return sea.h * 0.5;
  const k = (j * SNX + i) * 2, d = seaData.px[k] / 255 * DEEP, w = Math.max(sea.h, sea.big) * seaData.px[k + 1] / 255, lim = HOLD * d + 0.02, st = ss(0.35, 0.95, w / lim); return Math.min(w * (1 + 0.35 * st), lim * 1.15, 20);
}
/** the wind sea that rides on the swell: direction, length, height, speed; peaked crests, crossing at all angles */
const CHOP = [[0.98, 0.18, 41, 0.42], [0.62, -0.78, 27, 0.30], [0.9, 0.44, 17, 0.20], [0.3, -0.95, 10.5, 0.125], [0.995, -0.1, 6.7, 0.075]].map(([x, z, l, h], i) => ({ x, z, k: Math.PI * 2 / l, h, w: Math.round(Math.sqrt(9.81 * Math.PI * 2 / l) * 5300 / (Math.PI * 2)) * Math.PI * 2 / 5300, p: i * 1.7 }));

// ---- the tsunami ----
/** seconds since the sea bed moved; below zero there is none. `at` holds when it reaches each place */
export const tsunami = { t: -1, amp: 9.5, field: null as Uint16Array | null };
export const TSU_LEN = 1500;
const EDGES = [-85, -12, 0, 9, 48, 110, 190, 215, 250, 420];
/** the water level at a place, `a` seconds after the front gets there: first the sea draws back, then it comes, and keeps coming; a second, smaller surge follows */
export function surge(a: number) { const s = (i: number) => ss(EDGES[i], EDGES[i + 1], a); return -0.42 * s(0) * (1 - ss(-3, 5, a)) + 0.5 * s(2) + 0.5 * s(3) - 0.72 * s(5) + 0.3 * s(7) - 0.58 * s(8); }
/** the highest it has been, `a` seconds after the front */
export const peakSurge = (a: number) => (a <= 0 ? 0 : a >= 48 ? 1 : surge(a));
const fade = (ta: number) => 0.55 + 0.45 * Math.exp(-ta / 420);
/** how far the tsunami lifts (or drops) the sea at (x,z), metres */
export function tideAt(x: number, z: number, t = tsunami.t) {
  if (t < 0 || !tsunami.field) return 0; const ta = sample(tsunami.field, 1, 0, x, z); return ta > 4000 ? 0 : tsunami.amp * fade(ta) * surge(t - ta);
}
/** when, on the tsunami's clock, the front gets to (x,z); Infinity where it never does */
export const arriveAt = (x: number, z: number) => { if (!tsunami.field) return Infinity; const ta = sample(tsunami.field, 1, 0, x, z); return ta > 4000 ? Infinity : ta; };
/** seconds until the front reaches (x,z), or Infinity where it never does */
export const arrival = (x: number, z: number) => { if (!tsunami.field) return Infinity; const ta = sample(tsunami.field, 1, 0, x, z); return ta > 4000 ? Infinity : ta - tsunami.t; };

/** depth (R, DEEP metres = 255) and how open the water is to the ocean swell (G) */
/** SQ: how many 20 m steps between its points (phones 2) */
export const seaData = { px: new Uint8Array(0) };
/** how much later than over deep water each swell gets there, seconds (R, G), and which way it is heading (B, A); half floats on a coarser grid */
export const route = { px: new Uint16Array(0), nx: 0, nz: 0, step: 40 };
const bed = (m: number) => 0.2 + m * 0.0215 + Math.max(0, m - 380) * 0.055; // a gentle beach, then it drops away: giants reach in close

/** first arrival over a grid where each cell takes `cost` seconds per metre (0: no way through): fast sweeping, each way in turn */
function solve(T: Float32Array, cost: Float32Array, nx: number, nz: number, step: number, rounds: number) {
  for (let r = 0; r < rounds * 4; r++) {
    const i0 = r & 1 ? nx - 2 : 1, i1 = r & 1 ? 0 : nx - 1, di = r & 1 ? -1 : 1, j0 = r & 2 ? nz - 2 : 1, j1 = r & 2 ? 0 : nz - 1, dj = r & 2 ? -1 : 1;
    for (let j = j0; j !== j1; j += dj) for (let i = i0, k = j * nx + i0; i !== i1; i += di, k += di) {
      const c = cost[k]; if (c === 0) continue; const a = Math.min(T[k - 1], T[k + 1]), b = Math.min(T[k - nx], T[k + nx]); if (a > 1e8 && b > 1e8) continue;
      const f = c * step, d = Math.abs(a - b), t = d >= f ? Math.min(a, b) + f : (a + b + Math.sqrt(2 * f * f - d * d)) / 2; if (t < T[k]) T[k] = t;
    }
  }
}
const half = THREE.DataUtils.toHalfFloat, unhalf = THREE.DataUtils.fromHalfFloat;
function floor() {
  // metres to the nearest land: the sea bed the waves feel slopes away gently, so they stand up a few hundred metres out
  const D = new Float32Array(HNX * HNZ), S1 = 20, S2 = 28.3;
  for (let k = 0; k < D.length; k++) D[k] = heights[k] > 0.3 ? 0 : 1e4;
  for (let j = 1, k; j < HNZ; j++) for (let i = 1; i < HNX - 1; i++) { k = j * HNX + i; if (D[k]) D[k] = Math.min(D[k], D[k - 1] + S1, D[k - HNX] + S1, D[k - HNX - 1] + S2, D[k - HNX + 1] + S2); }
  for (let j = HNZ - 2, k; j >= 0; j--) for (let i = HNX - 2; i > 0; i--) { k = j * HNX + i; if (D[k]) D[k] = Math.min(D[k], D[k + 1] + S1, D[k + HNX] + S1, D[k + HNX + 1] + S2, D[k + HNX - 1] + S2); }
  const px = seaData.px = new Uint8Array(HNX * HNZ * 2);
  // the swell runs in from the west-south-west: land in its way leaves calm water behind it, which fills in again slowly
  let prev = new Float32Array(HNZ).fill(1), cur = new Float32Array(HNZ);
  for (let i = 0; i < HNX; i++) {
    for (let j = 0; j < HNZ; j++) {
      const h = heights[j * HNX + i], b = prev[Math.min(HNZ - 1, j + (i & 1))], n = (prev[Math.max(0, j - 1)] + prev[Math.min(HNZ - 1, j + 1)]) * 0.5;
      cur[j] = h > 0.3 ? 0 : Math.min(1, Math.min(b, n * 0.5 + b * 0.5) + 0.0022);
      const k = (j * HNX + i) * 2; px[k] = Math.max(0, Math.min(255, Math.round((Math.min(h < -12 ? DEEP : -h, bed(D[k >> 1])) / DEEP) * 255))); px[k + 1] = cur[j] < 0.12 ? 0 : cur[j] * 255;
    }
    [prev, cur] = [cur, prev];
  }
}
export function buildSea() {
  if (!LITE()) floor();
  const px = seaData.px;
  // travel times of both swells
  const M = preset().quality === "low" ? 4 : 2, nx = Math.ceil(HNX / M), nz = Math.ceil(HNZ / M), n = nx * nz, step = M * 20; Object.assign(route, { nx, nz, step });
  const out = route.px = new Uint16Array(n * 4), cost = new Float32Array(n), T = new Float32Array(n), dir = new Float32Array(n * 2);
  for (let w = 0; w < 2; w++) {
    const c0 = TRAINS[w].speed; T.fill(1e9);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i, o = (Math.min(SNZ - 1, j * M / SQ) * SNX + Math.min(SNX - 1, i * M / SQ)) * 2; cost[k] = px[o + 1] ? 1 / speedAt(w, px[o] / 255 * DEEP) : 0; if (cost[k] && (i === 0 || j === nz - 1)) T[k] = ((WORLD_X0 + i * step) * DX + (WORLD_Z0 + j * step) * DZ) / c0; }
    solve(T, cost, nx, nz, step, 2);
    if (!w) for (let j = 1; j < nz - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const k = j * nx + i; if (T[k] > 1e8) continue; const g = (a: number, b: number) => (T[a] > 1e8 ? (T[b] > 1e8 ? 0 : T[b] - T[k]) : T[b] > 1e8 ? T[k] - T[a] : (T[b] - T[a]) / 2), x = g(k - 1, k + 1), z = g(k - nx, k + nx), l = Math.hypot(x, z) || 1; dir[k * 2] = x / l; dir[k * 2 + 1] = z / l;
    }
    // delay against the open sea; carried a few cells up the beach so nothing tears at the waterline
    for (let j = 0, k = 0; j < nz; j++) for (let i = 0; i < nx; i++, k++) T[k] = T[k] > 1e8 ? 1e9 : T[k] - ((WORLD_X0 + i * step) * DX + (WORLD_Z0 + j * step) * DZ) / c0;
    for (let pass = 0; pass < 3; pass++) { const add: number[] = []; for (let j = 1; j < nz - 1; j++) for (let i = 1; i < nx - 1; i++) { const k = j * nx + i; if (T[k] < 1e8) continue; let s = 0, m = 0, u = 0, v = 0; for (const q of [k - 1, k + 1, k - nx, k + nx, k - nx - 1, k - nx + 1, k + nx - 1, k + nx + 1]) if (T[q] < 1e8) { s += T[q]; u += dir[q * 2]; v += dir[q * 2 + 1]; m++; } if (m) add.push(k, s / m, u / m, v / m); } for (let a = 0; a < add.length; a += 4) { T[add[a]] = add[a + 1]; if (!w) { dir[add[a] * 2] = add[a + 2]; dir[add[a] * 2 + 1] = add[a + 3]; } } }
    for (let k = 0; k < n; k++) out[k * 4 + w] = T[k] > 1e8 ? 0 : half(T[k]);
  }
  for (let k = 0; k < n; k++) { let x = dir[k * 2], z = dir[k * 2 + 1]; const l = Math.hypot(x, z); if (l < 0.3) { x = DX; z = DZ; } else { x /= l; z /= l; } out[k * 4 + 2] = half(x); out[k * 4 + 3] = half(z); }
}
/** when a tsunami from the west would reach every place it can get to, streets included (it runs up to about ten metres above the sea) */
export function buildTsunami() {
  if (tsunami.field) return; const { nx, nz, step } = route, M = step / 20, n = nx * nz, cost = new Float32Array(n), T = new Float32Array(n).fill(1e9);
  for (let j = 0, k = 0; j < nz; j++) for (let i = 0; i < nx; i++, k++) { const o = Math.min(HNZ - 1, j * M) * HNX + Math.min(HNX - 1, i * M), h = heights[o] * HS, so = (Math.min(SNZ - 1, j * M / SQ) * SNX + Math.min(SNX - 1, i * M / SQ)) * 2; cost[k] = h > 10 ? 0 : h > 0.3 ? 1 / (9 - h * 0.45) : 1 / Math.max(17, 2.2 * Math.sqrt(GR * Math.min(DEEP, seaData.px[so] / 255 * DEEP + 2))); if (cost[k] && i === 0) T[k] = 0; }
  solve(T, cost, nx, nz, step, 4); let min = 1e9; for (let j = 0; j < nz; j++) { const k = j * nx + Math.floor((-9000 - WORLD_X0) / step); min = Math.min(min, T[k]); }
  // the clock starts when it is a minute and a half from the coast at Cascais
  const f = tsunami.field = new Uint16Array(n); for (let k = 0; k < n; k++) f[k] = half(T[k] > 1e8 ? 9000 : Math.max(0, T[k] - min + 90));
}
const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const soft = (s: number) => Math.sqrt(s * s + 0.03);
const TAU = Math.PI * 2, mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** waves come in sets: a few big ones after a run of small ones; and none is the same height all along its crest, which is where it starts to peel */
const tall = (n: number, q: number) => 0.6 + 0.2 * Math.cos(n * TAU / SET + 1.1 * Math.sin(q * 0.0017)) + 0.13 * Math.sin(n * TAU * 0.3 + q * 0.0165 + 1.4 * Math.sin(q * 0.0041)) + 0.07 * Math.sin(n * TAU * 0.7 - q * 0.041);
/** one value from a half-float grid, smoothed between cells */
function sample(px: Uint16Array, ch: number, o: number, x: number, z: number) {
  const { nx, nz, step } = route, u = Math.min(nx - 1.001, Math.max(0, (x - WORLD_X0) / step)), v = Math.min(nz - 1.001, Math.max(0, (z - WORLD_Z0) / step)), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = (j * nx + i) * ch + o, m = nx * ch;
  return (unhalf(px[k]) * (1 - a) + unhalf(px[k + ch]) * a) * (1 - b) + (unhalf(px[k + m]) * (1 - a) + unhalf(px[k + m + ch]) * a) * b;
}

export interface Wave { y: number; push: number; /** 0..1: how steep, how broken, how near the crest */ steep: number; broken: number; crest: number; /** where in the wave: 0 on the crest, + on the face in front of it, − on its back */ c: number; /** how fast this wave travels, how far to the next, how tall */ speed: number; len: number; size: number; /** which way it is heading here */ dx: number; dz: number }
const O: Wave = { y: 0, push: 0, steep: 0, broken: 0, crest: 0, c: 0, speed: 0, len: 0, size: 0, dx: DX, dz: DZ };
function wave(x: number, z: number, t: number): Wave {
  let d = DEEP, e = 0.5, d0 = 0, d1 = 0; const px = seaData.px; O.dx = DX; O.dz = DZ;
  if (px.length && x > WORLD_X0 && z > WORLD_Z0 && x < WORLD_X0 + WORLD_W && z < WORLD_Z0 + WORLD_D) {
    const u = Math.min(SNX - 1.001, Math.max(0, (x - WORLD_X0) / SM)), v = Math.min(SNZ - 1.001, Math.max(0, (z - WORLD_Z0) / SM)), i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = (j * SNX + i) * 2, m = SNX * 2, g = (o: number) => (px[k + o] * (1 - a) + px[k + 2 + o] * a) * (1 - b) + (px[k + m + o] * (1 - a) + px[k + m + 2 + o] * a) * b;
    d = g(0) / 255 * DEEP; e = g(1) / 255;
    if (e > 0.01) { d0 = sample(route.px, 4, 0, x, z); d1 = sea.big > 0.05 ? sample(route.px, 4, 1, x, z) : 0; O.dx = sample(route.px, 4, 2, x, z); O.dz = sample(route.px, 4, 3, x, z); const l = Math.hypot(O.dx, O.dz) || 1; O.dx /= l; O.dz /= l; }
  }
  const s = x * DX + z * DZ, q = -x * DZ + z * DX, tide = tsunami.t >= 0 ? tideAt(x, z) : 0;
  let y = 0, push = 0, run = 0; O.size = -1; O.steep = O.broken = 0;
  if (e > 0.004) for (let i = sea.big > 0.05 ? 1 : 0; i >= 0; i--) {
    const { t: per, speed: c0 } = TRAINS[i], ph = (s / c0 + (i ? d1 : d0) - t) / per + 0.05 * Math.sin(q * 0.011 + 0.4) + 0.03 * Math.sin(q * 0.027 + s * 0.0023), n = Math.floor(ph + 0.5), c = ph - n;
    const want = (i ? sea.big : sea.h * Math.max(0.25, 1 - sea.big * 0.08)) * e * mix(tall(n, q), tall(n + (c > 0 ? 1 : -1), q), 0.5 * ss(0.2, 0.5, Math.abs(c))), lim = HOLD * d + 0.02, r = want / lim, sp = speedAt(i, d), len = sp * per;
    const st = ss(0.35, 0.95, r), br = ss(0.86, 1.35, r), H = Math.min(want * (1 + 0.35 * st), lim * 1.15, 20), xs = Math.min(0.5, Math.abs(c) * (c > 0 ? mix(1, 2.6, st) : 1)), f = Math.pow(0.5 + 0.5 * Math.cos(TAU * xs), mix(1.15, 3.4, st));
    // near the beach both have broken down to what the depth allows: they don't add up there
    const share = i || O.size < 0 ? 1 : 1 - Math.min(1, O.size / (lim * 1.15)); y += share * H * (f - mix(0.44, 0.2, st));
    push += share * H * (f * f * st * (1 - 0.55 * br) * 1.15 - 0.5 * Math.sin(TAU * c) * (1 - 0.75 * st) * Math.min(1.8, c0 / sp));
    if (i || O.size < 0) { const u = -c < 0 ? 1 - c : -c; run = (u < 0.32 ? Math.sin(u / 0.32 * Math.PI / 2) : 1 - ss(0.32, 1, u)) * Math.min(1.5, 0.14 + 0.09 * (i ? sea.big : sea.h)) * tall(n, q); }
    if (H * share > O.size) { O.steep = st; O.broken = br; O.crest = f; O.c = c; O.speed = sp; O.len = len; O.size = H; }
  }
  let chop = 0; for (const c of CHOP) chop += c.h * (1 - 1.7 * soft(Math.sin((c.k * (x * c.x + z * c.z) - c.w * t) / 2 + c.p)) + 0.08);
  O.y = tide + y + run * e * (1 - ss(0.15, 1.3, d)) + chop * sea.wind * (0.22 + 0.78 * e) * (1 - 0.55 * O.steep) * Math.min(1, d * 0.3 + Math.max(0, tide) * 0.12); O.push = push; return O;
}
/** the water's surface over (x,z): undoes the lip's forward throw and the roll of the water under each wave */
export function seaAt(x: number, z: number, t = sea.now): Wave {
  let px = x, pz = z; for (let i = 0; i < (sea.big > 0.05 ? 5 : 3); i++) { const w = wave(px, pz, t); px = x - w.dx * w.push; pz = z - w.dz * w.push; } return wave(px, pz, t);
}
export const seaHeight = (x: number, z: number) => seaAt(x, z).y;
export function seaNormal(x: number, z: number, e = 0.8, out = { x: 0, y: 1, z: 0 }) {
  const dx = (seaHeight(x + e, z) - seaHeight(x - e, z)) / (2 * e), dz = (seaHeight(x, z + e) - seaHeight(x, z - e)) / (2 * e), l = Math.hypot(dx, 1, dz); out.x = -dx / l; out.y = 1 / l; out.z = -dz / l; return out;
}

const f = (n: number) => n.toFixed(6);
export const SEA_GLSL = () => `
uniform sampler2D uDepth, uRoute, uTide; uniform float uTime, uSwell, uBig, uWind, uTsu, uTsuAmp;
// far: metres from the eye, so waves smaller than the mesh out there fade away
float soft(float s){ return sqrt(s*s + 0.03); }
float seaChop(vec2 p, float far){ float y = 0.0;
${"".concat(...CHOP.map((c) => `  y += ${f(c.h)}*(1.08 - 1.7*soft(sin((${f(c.k)}*dot(p, vec2(${f(c.x)},${f(c.z)})) - ${f(c.w)}*uTime)*0.5 + ${f(c.p)}))) * (1.0 - smoothstep(${f(Math.PI * 2 / c.k * 7)}, ${f(Math.PI * 2 / c.k * 16)}, far));\n`))}  return y; }
vec2 seaFloor(vec2 p){ vec2 g = (p - vec2(${f(WORLD_X0)}, ${f(WORLD_Z0)})) / ${f(SM)}, uv = (g + 0.5) / vec2(${f(SNX)}, ${f(SNZ)}); return (uv.x<0.0||uv.y<0.0||uv.x>1.0||uv.y>1.0) ? vec2(1.0, 0.5) : texture2D(uDepth, uv).rg; }
vec4 seaRoute(vec2 p){ vec2 uv = ((p - vec2(${f(WORLD_X0)}, ${f(WORLD_Z0)})) / ${f(route.step)} + 0.5) / vec2(${f(route.nx)}, ${f(route.nz)}); return (uv.x<0.0||uv.y<0.0||uv.x>1.0||uv.y>1.0) ? vec4(0.0, 0.0, ${f(DX)}, ${f(DZ)}) : texture2D(uRoute, uv); }
float tall(float n, float q){ return 0.6 + 0.2*cos(n*${f(TAU / SET)} + 1.1*sin(q*0.0017)) + 0.13*sin(n*${f(TAU * 0.3)} + q*0.0165 + 1.4*sin(q*0.0041)) + 0.07*sin(n*${f(TAU * 0.7)} - q*0.041); }
float surge(float a){ return -0.42*smoothstep(${f(EDGES[0])}, ${f(EDGES[1])}, a)*(1.0 - smoothstep(-3.0, 5.0, a)) + 0.5*smoothstep(${f(EDGES[2])}, ${f(EDGES[3])}, a) + 0.5*smoothstep(${f(EDGES[3])}, ${f(EDGES[4])}, a) - 0.72*smoothstep(${f(EDGES[5])}, ${f(EDGES[6])}, a) + 0.3*smoothstep(${f(EDGES[7])}, ${f(EDGES[8])}, a) - 0.58*smoothstep(${f(EDGES[8])}, ${f(EDGES[9])}, a); }
// the tsunami here: how far it lifts the sea, and seconds since its front came by
vec2 seaTide(vec2 p){ if (uTsu < 0.0) return vec2(0.0, -1e4); vec2 uv = ((p - vec2(${f(WORLD_X0)}, ${f(WORLD_Z0)})) / ${f(route.step)} + 0.5) / vec2(${f(route.nx)}, ${f(route.nz)}); float ta = texture2D(uTide, clamp(uv, 0.0, 1.0)).r; return ta > 4000.0 ? vec2(0.0, -1e4) : vec2(uTsuAmp*(0.55 + 0.45*exp(-ta/420.0))*surge(uTsu - ta), uTsu - ta); }
// one swell: height, throw, breaking, crest; info: steepness, phase within the wave (front > 0), size; run: how far it has washed up the beach
vec4 seaTrain(float want0, float per, float c0, float late, float sp, float s, float q, float d, float e, out vec3 info, out float run){
  float ph = (s/c0 + late - uTime)/per + 0.05*sin(q*0.011 + 0.4) + 0.03*sin(q*0.027 + s*0.0023), n = floor(ph + 0.5), c = ph - n;
  float want = want0 * e * mix(tall(n, q), tall(n + (c > 0.0 ? 1.0 : -1.0), q), 0.5*smoothstep(0.2, 0.5, abs(c))), lim = ${f(HOLD)}*d + 0.02, r = want / lim;
  float st = smoothstep(0.35, 0.95, r), br = smoothstep(0.86, 1.35, r), H = min(min(want*(1.0 + 0.35*st), lim*1.15), 20.0);
  float xs = min(0.5, abs(c) * (c > 0.0 ? mix(1.0, 2.6, st) : 1.0)), f = pow(0.5 + 0.5*cos(6.2831853*xs), mix(1.15, 3.4, st));
  float u = c > 0.0 ? 1.0 - c : -c; run = (u < 0.32 ? sin(u/0.32*1.5707963) : 1.0 - smoothstep(0.32, 1.0, u)) * min(1.5, 0.14 + 0.09*want0) * tall(n, q);
  info = vec3(st, c, H); return vec4(H*(f - mix(0.44, 0.2, st)), H*(f*f*st*(1.0 - 0.55*br)*1.15 - 0.5*sin(6.2831853*c)*(1.0 - 0.75*st)*min(1.8, c0/sp)), br, f);
}
// how fast a swell runs over a depth (Fenton & McKee)
float seaSpeed(float d, float w2g, float cInf){ return cInf*pow(tanh(pow(w2g*max(d, 0.25), 0.75)), 0.6667); }
vec2 seaDir; float seaLen;
vec4 seaWave(vec2 p, float far, out vec3 info){
  vec2 de = seaFloor(p), td = seaTide(p); vec4 rt = seaRoute(p); seaDir = normalize(rt.ba + vec2(1e-5, 0.0)); float d = de.x * ${f(DEEP)}, e = de.y, s = dot(p, vec2(${f(DX)}, ${f(DZ)})), q = dot(p, vec2(${f(-DZ)}, ${f(DX)})), run, sp = seaSpeed(d, ${f(TRAINS[0].w ** 2 / GR)}, ${f(GR / TRAINS[0].w)}); seaLen = sp*${f(TRAINS[0].t)};
  vec4 a = seaTrain(uSwell * max(0.25, 1.0 - uBig*0.08), ${f(TRAINS[0].t)}, ${f(TRAINS[0].speed)}, rt.r, sp, s, q, d, e, info, run);
  if (uBig > 0.05) { vec3 i2; float r2, s2 = seaSpeed(d, ${f(TRAINS[1].w ** 2 / GR)}, ${f(GR / TRAINS[1].w)}); vec4 b = seaTrain(uBig, ${f(TRAINS[1].t)}, ${f(TRAINS[1].speed)}, rt.g, s2, s, q, d, e, i2, r2); run = r2; float share = 1.0 - min(1.0, i2.z / ((${f(HOLD)}*d + 0.02)*1.15)); a.xy = a.xy*share + b.xy; if (i2.z >= info.z*share) { a.zw = b.zw; info = i2; seaLen = s2*${f(TRAINS[1].t)}; } }
  a.x += td.x + run*e*(1.0 - smoothstep(0.15, 1.3, d)) + seaChop(p, far) * uWind * (0.22 + 0.78*e) * (1.0 - 0.55*info.x) * min(1.0, d*0.3 + max(0.0, td.x)*0.12); return a;
}
// the lip: the top of the wave runs faster than its foot, so it is thrown out ahead, arcs over and falls, with the hollow
// barrel under it. x: forward, y: up, z: 0 at the root .. 1 at the tip
vec3 seaLip(vec4 w, vec3 i, float cell){
  float st = i.x, c = i.y, H = i.z, a = 0.95*H/max(seaLen, 1.0); if (c <= 0.0 || c >= a || H < 0.9) return vec3(0.0);
  float go = smoothstep(0.02, 0.62, w.z)*st*(1.0 - smoothstep(0.86, 1.0, w.z)) * (1.0 - smoothstep(0.2, 0.42, cell/(0.95*H))), u = c/a, v = 1.0 - abs(2.0*u - 1.0), v2 = v*v;
  return vec3(H*0.95*go*v, H*(0.14*go*v - 0.86*go*go*v2 + (0.23*v*u)*go) - (u > 0.5 ? H*0.16*go*v*(1.0 - v)*2.0 : 0.0), v*go);
}
const vec2 SWELL = vec2(${f(DX)}, ${f(DZ)});`;
