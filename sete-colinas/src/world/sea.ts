// The Atlantic, as one function: swell that comes in from the west, stands up as the bottom shoals, throws its lip
// and breaks. The water shader draws it and boats, boards and swimmers ride it, so both halves (GLSL and
// TypeScript) must say the same thing.
import { WORLD_D, WORLD_W, WORLD_X0, WORLD_Z0 } from "../config";
import { heights, HNX, HNZ } from "./heightmap";

const DX = 0.893, DZ = -0.45, L = 92, T = 10.6, K = (Math.PI * 2) / L, W = (Math.PI * 2) / T;
export const SWELL = { x: DX, z: DZ, speed: L / T };
/** height of the swell out at sea, metres; now: the clock the water runs on */
export const sea = { h: 4.4, now: 0 };
/** the wind sea that rides on the swell: direction, length, height, speed; peaked crests, crossing at all angles */
const CHOP = [[0.98, 0.18, 41, 0.42], [0.62, -0.78, 27, 0.30], [0.9, 0.44, 17, 0.20], [0.3, -0.95, 10.5, 0.125], [0.995, -0.1, 6.7, 0.075]].map(([x, z, l, h], i) => ({ x, z, k: Math.PI * 2 / l, h, w: Math.round(Math.sqrt(9.81 * Math.PI * 2 / l) * 5300 / (Math.PI * 2)) * Math.PI * 2 / 5300, p: i * 1.7 }));

/** depth (R, 16 m = 255) and how open the water is to the ocean swell (G) */
export const seaData = { px: new Uint8Array(0) };
export function buildSea() {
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
      const k = (j * HNX + i) * 2; px[k] = Math.max(0, Math.min(255, (Math.min(-h, 0.2 + D[k >> 1] * 0.0215) / 16) * 255)); px[k + 1] = cur[j] < 0.12 ? 0 : cur[j] * 255;
    }
    [prev, cur] = [cur, prev];
  }
}
const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const soft = (s: number) => Math.sqrt(s * s + 0.03);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export interface Wave { y: number; push: number; /** 0..1: how steep, how broken, how near the crest */ steep: number; broken: number; crest: number }
const O: Wave = { y: 0, push: 0, steep: 0, broken: 0, crest: 0 };
function wave(x: number, z: number, t: number): Wave {
  let d = 16, e = 0.5; const px = seaData.px;
  const u = Math.min(HNX - 1.001, Math.max(0, (x - WORLD_X0) / WORLD_W * HNX - 0.5)), v = Math.min(HNZ - 1.001, Math.max(0, (z - WORLD_Z0) / WORLD_D * HNZ - 0.5));
  if (px.length && x > WORLD_X0 && z > WORLD_Z0 && x < WORLD_X0 + WORLD_W && z < WORLD_Z0 + WORLD_D) {
    const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j, k = (j * HNX + i) * 2, m = HNX * 2, g = (o: number) => (px[k + o] * (1 - a) + px[k + 2 + o] * a) * (1 - b) + (px[k + m + o] * (1 - a) + px[k + m + 2 + o] * a) * b;
    d = g(0) / 255 * 16; e = g(1) / 255;
  }
  const s = x * DX + z * DZ, q = -x * DZ + z * DX;
  const ph = (K * s - W * t + 0.6 * Math.sin(q * 0.011 + 0.4) + 0.3 * Math.sin(q * 0.031 + s * 0.004)) / (Math.PI * 2), n = Math.floor(ph + 0.5), c = ph - n;
  const want = sea.h * e * (0.66 + 0.22 * Math.sin(n * 1.9 + q * 0.007) + 0.12 * Math.sin(n * 4.3 + q * 0.023)), lim = 0.5 * d + 0.02, r = want / lim;
  const st = ss(0.35, 0.95, r), br = ss(0.86, 1.35, r), H = Math.min(want * (1 + 0.35 * st), lim * 1.15);
  const xs = Math.min(0.5, Math.abs(c) * (c > 0 ? mix(1, 3, st) : 1)), f = Math.pow(0.5 + 0.5 * Math.cos(Math.PI * 2 * xs), mix(1.4, 3.6, st));
  let chop = 0; for (const c of CHOP) chop += c.h * (1 - 1.7 * soft(Math.sin((c.k * (x * c.x + z * c.z) - c.w * t) / 2 + c.p)) + 0.08);
  O.y = H * (f - mix(0.4, 0.2, st)) + chop * (0.22 + 0.78 * e) * (1 - 0.55 * st) * Math.min(1, d * 0.3);
  O.push = H * f * f * st * (1 - 0.55 * br) * 1.15; O.steep = st; O.broken = br; O.crest = c > 0 ? f : Math.max(f, 0); return O;
}
/** the water's surface over (x,z): undoes the lip's forward throw */
export function seaAt(x: number, z: number, t = sea.now): Wave {
  let px = x, pz = z; for (let i = 0; i < 3; i++) { const p = wave(px, pz, t).push; px = x - DX * p; pz = z - DZ * p; } return wave(px, pz, t);
}
export const seaHeight = (x: number, z: number) => seaAt(x, z).y;
export function seaNormal(x: number, z: number, e = 0.8, out = { x: 0, y: 1, z: 0 }) {
  const dx = (seaHeight(x + e, z) - seaHeight(x - e, z)) / (2 * e), dz = (seaHeight(x, z + e) - seaHeight(x, z - e)) / (2 * e), l = Math.hypot(dx, 1, dz); out.x = -dx / l; out.y = 1 / l; out.z = -dz / l; return out;
}

const f = (n: number) => n.toFixed(6);
export const SEA_GLSL = `
uniform sampler2D uDepth; uniform float uTime; uniform float uSwell;
// far: metres from the eye, so waves smaller than the mesh out there fade away
float soft(float s){ return sqrt(s*s + 0.03); }
float seaChop(vec2 p, float far){ float y = 0.0;
${"".concat(...CHOP.map((c) => `  y += ${f(c.h)}*(1.08 - 1.7*soft(sin((${f(c.k)}*dot(p, vec2(${f(c.x)},${f(c.z)})) - ${f(c.w)}*uTime)*0.5 + ${f(c.p)}))) * (1.0 - smoothstep(${f(Math.PI * 2 / c.k * 7)}, ${f(Math.PI * 2 / c.k * 16)}, far));\n`))}  return y; }
vec2 seaFloor(vec2 p){ vec2 uv = (p - vec2(${f(WORLD_X0)}, ${f(WORLD_Z0)})) / vec2(${f(WORLD_W)}, ${f(WORLD_D)}); return (uv.x<0.0||uv.y<0.0||uv.x>1.0||uv.y>1.0) ? vec2(1.0, 0.5) : texture2D(uDepth, uv).rg; }
// height, forward throw, breaking, crest; info: steepness, phase within the wave (front > 0)
vec4 seaWave(vec2 p, float far, out vec3 info){
  vec2 de = seaFloor(p); float d = de.x * 16.0, e = de.y, s = dot(p, vec2(${f(DX)}, ${f(DZ)})), q = dot(p, vec2(${f(-DZ)}, ${f(DX)}));
  float ph = (${f(K)}*s - ${f(W)}*uTime + 0.6*sin(q*0.011 + 0.4) + 0.3*sin(q*0.031 + s*0.004)) / 6.2831853, n = floor(ph + 0.5), c = ph - n;
  float want = uSwell * e * (0.66 + 0.22*sin(n*1.9 + q*0.007) + 0.12*sin(n*4.3 + q*0.023)), lim = 0.5*d + 0.02, r = want / lim;
  float st = smoothstep(0.35, 0.95, r), br = smoothstep(0.86, 1.35, r), H = min(want*(1.0 + 0.35*st), lim*1.15);
  float xs = min(0.5, abs(c) * (c > 0.0 ? mix(1.0, 3.0, st) : 1.0)), f = pow(0.5 + 0.5*cos(6.2831853*xs), mix(1.4, 3.6, st));
  float y = H*(f - mix(0.4, 0.2, st)) + seaChop(p, far) * (0.22 + 0.78*e) * (1.0 - 0.55*st) * min(1.0, d*0.3);
  info = vec3(st, c, H); return vec4(y, H*f*f*st*(1.0 - 0.55*br)*1.15, br, f);
}
const vec2 SWELL = vec2(${f(DX)}, ${f(DZ)});`;
