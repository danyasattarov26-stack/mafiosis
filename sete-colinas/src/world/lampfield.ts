// Street lighting for the price of one texture read: every lamp and shop window near you is splatted into a small
// top-down light map that follows you, and every lit material in the game adds it (patched into three's own light
// code, so people, cars, walls and paving all catch the same pools of light). Hundreds of lamps cost what one does.
import * as THREE from "three";

const N = 128, SPAN = 288, CELL = SPAN / N;
/** uniform values that every material shares instead of cloning */
class SharedTex extends THREE.DataTexture { clone(): this { return this; } }
class SharedVec extends THREE.Vector4 { clone(): this { return this; } }
const px = new Uint16Array(N * N * 4), acc = new Float32Array(N * N * 4);
const tex = new SharedTex(px, N, N, THREE.RGBAFormat, THREE.HalfFloatType);
tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.needsUpdate = true;
/** x0, z0, 1/span, how much night there is */
const box = new SharedVec(0, 0, 1 / SPAN, 0);
/** floodlit landmarks near you: x, z, radius, top height above sea; and their light: colour, height of the foot */
class SharedFloods extends Array<THREE.Vector4> { clone() { return this; } }
const NF = 4;
const floodP = Object.setPrototypeOf(Array.from({ length: NF }, () => new SharedVec(0, 0, 0, 0)), SharedFloods.prototype), floodC = Object.setPrototypeOf(Array.from({ length: NF }, () => new SharedVec(0, 0, 0, 0)), SharedFloods.prototype);
export interface Flood { x: number; z: number; r: number; y0: number; y1: number; c: [number, number, number] }
export const floods: Flood[] = [];
let floodAt = 0;
function updateFloods(x: number, z: number, night: number) {
  if (night < 0.01) { for (const v of floodP) v.z = 0; return; }
  if (floodAt-- > 0) return; floodAt = 30;
  floods.sort((a, b) => Math.hypot(a.x - x, a.z - z) - a.r * 4 - Math.hypot(b.x - x, b.z - z) + b.r * 4);
  for (let i = 0; i < NF; i++) { const f = floods[i]; if (f) { floodP[i].set(f.x, f.z, f.r, f.y1); floodC[i].set(f.c[0] * night, f.c[1] * night, f.c[2] * night, f.y0); } else floodP[i].z = 0; }
}
for (const k of ["physical", "standard", "lambert", "phong"] as const) { const L = THREE.ShaderLib[k]; if (L) { L.uniforms.uLampMap = { value: tex }; L.uniforms.uLampBox = { value: box }; L.uniforms.uFloodP = { value: floodP }; L.uniforms.uFloodC = { value: floodC }; } }
/** after a flood: the height the water stood at (above sea), and how much of the mud is left */
export const mud = new SharedVec(0, 0, 0, 0);
for (const k of ["physical", "standard", "lambert", "phong"] as const) { const L = THREE.ShaderLib[k]; if (L) L.uniforms.uMud = { value: mud }; }
THREE.ShaderChunk.lights_fragment_begin = `
#if defined( RE_IndirectDiffuse ) && !defined( NOMUD ) && !defined( USE_CLEARCOAT )
if (uMud.y > 0.01) {
  vec3 mP = cameraPosition - (vec4(vViewPosition, 0.0) * viewMatrix).xyz; float mU = (vec4(normal, 0.0) * viewMatrix).y;
  float mN = sin(mP.x * 1.9 + 2.0 * sin(mP.z * 0.7)) * sin(mP.z * 2.3 + 2.0 * sin(mP.x * 0.9)), mF = sin(mP.x * 7.1 + 3.0 * mN) * sin(mP.z * 6.3 - 2.0 * mN);
  float mD = uMud.x - 0.15 + 0.1 * mN - mP.y, mK = smoothstep(-0.05, 0.12, mD) * uMud.y;
  // thick on the ground, a film on the walls with a dark tide line along the top
  mK *= mU > 0.45 ? clamp(0.66 + 0.24 * mN + 0.14 * mF, 0.25, 0.94) : 0.36 + 0.2 * mF * mN + 0.34 * exp(-mD * 2.6) + 0.12 * exp(-mD * 0.5);
  vec3 mC = mix(vec3(0.105, 0.075, 0.046), vec3(0.17, 0.128, 0.084), 0.5 + 0.35 * mN + 0.25 * mF);
  material.diffuseColor = mix(material.diffuseColor, mC, clamp(mK, 0.0, 0.96));
  #ifdef STANDARD
  material.roughness = mix(material.roughness, mU > 0.45 ? 0.32 + 0.3 * clamp(mN + mF, 0.0, 1.0) : 0.75, mK * uMud.y);
  #endif
}
#endif
` + THREE.ShaderChunk.lights_fragment_begin;
THREE.ShaderChunk.lights_pars_begin = "uniform highp vec4 uMud; uniform sampler2D uLampMap; uniform highp vec4 uLampBox; uniform highp vec4 uFloodP[4]; uniform highp vec4 uFloodC[4];\n" + THREE.ShaderChunk.lights_pars_begin;
THREE.ShaderChunk.lights_fragment_begin += `
#if defined( RE_IndirectDiffuse )
if (uLampBox.w > 0.01) {
  vec3 lampP = cameraPosition - (vec4(vViewPosition, 0.0) * viewMatrix).xyz; // back to world space
  vec2 lampUv = (lampP.xz - uLampBox.xy) * uLampBox.z;
  if (min(lampUv.x, lampUv.y) > 0.0 && max(lampUv.x, lampUv.y) < 1.0) {
    vec4 lm = texture2D(uLampMap, lampUv); vec3 ln = (vec4(geometryNormal, 0.0) * viewMatrix).xyz;
    vec2 g = vec2(dot(texture2D(uLampMap, lampUv + vec2(${(1.5 / N).toFixed(5)}, 0.0)).rgb, vec3(1.0)), dot(texture2D(uLampMap, lampUv + vec2(0.0, ${(1.5 / N).toFixed(5)})).rgb, vec3(1.0))) - dot(lm.rgb, vec3(1.0));
    float up = lampP.y - lm.a, side = dot(ln.xz, normalize(g + 1e-5)); // walls facing the lamp get the light
    float k = (max(ln.y, 0.0) * 0.9 + 0.12 + max(side, 0.0) * 0.75) * (1.0 - smoothstep(3.6, 8.5, up)) * smoothstep(-3.0, -1.0, up);
    vec2 e = min(lampUv, 1.0 - lampUv); k *= smoothstep(0.0, 0.08, min(e.x, e.y));
    irradiance += lm.rgb * k * uLampBox.w;
  }
  // floodlights around the foot of the landmarks, washing up the stone and fading towards the top
  for (int i = 0; i < 4; i++) {
    vec4 fp = uFloodP[i]; vec2 fd = lampP.xz - fp.xy; float far = dot(fd, fd); if (fp.z < 0.5 || far > fp.z * fp.z * 1.5) continue;
    vec4 fc = uFloodC[i]; vec3 wn = (vec4(geometryNormal, 0.0) * viewMatrix).xyz; float h = (lampP.y - fc.w) / (fp.w - fc.w);
    float up2 = lampP.y - fc.w; vec3 toL = normalize(vec3(normalize(fd + 1e-3) * fp.z * 0.45, -max(up2, 0.0) * 0.55 - 1.0).xzy);
    irradiance += fc.rgb * max(0.0, dot(wn, toL) * 0.85 + 0.15) * step(-0.5, up2) * smoothstep(1.25, 0.9, h) * mix(1.25, 0.6, clamp(h, 0.0, 1.0)) * (1.0 - smoothstep(fp.z * 0.95, fp.z * 1.2, sqrt(far))) * smoothstep(-0.5, 2.0, up2);
  }
}
#endif
`;

export interface Glow { x: number; y: number; z: number; r: number; c: THREE.Color; k: number; }
export class LampField {
  private cx = 1e9; private cz = 1e9; private dirty = true;
  private sets = new Map<string, Glow[]>();
  set(name: string, list: Glow[]) { this.sets.set(name, list); this.dirty = true; }
  update(x: number, z: number, night: number) {
    box.w = night; updateFloods(x, z, night);
    if (night < 0.01 || (!this.dirty && Math.abs(x - this.cx) < 24 && Math.abs(z - this.cz) < 24)) return;
    this.dirty = false;
    this.cx = Math.round(x / CELL) * CELL; this.cz = Math.round(z / CELL) * CELL;
    const x0 = this.cx - SPAN / 2, z0 = this.cz - SPAN / 2; box.x = x0; box.y = z0;
    acc.fill(0); const w = new Float32Array(N * N);
    for (const l of this.sets.values()) for (const g of l) {
      const R = Math.ceil(g.r / CELL) + 1, ci = (g.x - x0) / CELL - 0.5, cj = (g.z - z0) / CELL - 0.5;
      if (ci < -R || cj < -R || ci > N + R || cj > N + R) continue;
      for (let j = Math.max(0, Math.ceil(cj - R)); j <= Math.min(N - 1, cj + R); j++) for (let i = Math.max(0, Math.ceil(ci - R)); i <= Math.min(N - 1, ci + R); i++) {
        const d2 = ((i - ci) * (i - ci) + (j - cj) * (j - cj)) * CELL * CELL, f = 1 - d2 / (g.r * g.r); if (f <= 0) continue;
        const q = f * f * g.k / (1 + d2 * 0.035), o = (j * N + i) * 4;
        acc[o] += g.c.r * q; acc[o + 1] += g.c.g * q; acc[o + 2] += g.c.b * q; acc[o + 3] += g.y * q; w[j * N + i] += q;
      }
    }
    for (let i = 0; i < N * N; i++) { const o = i * 4, h = w[i] > 0 ? acc[o + 3] / w[i] : 0; for (let c = 0; c < 3; c++) px[o + c] = THREE.DataUtils.toHalfFloat(Math.min(60, acc[o + c])); px[o + 3] = THREE.DataUtils.toHalfFloat(h); }
    // heights spread outwards a little so the edge of a pool doesn't blend towards sea level
    for (let pass = 0; pass < 2; pass++) for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) { const k = j * N + i; if (w[k]) continue; for (const d of [1, -1, N, -N]) if (w[k + d] > 0) { px[k * 4 + 3] = px[(k + d) * 4 + 3]; w[k] = 1e-9; break; } }
    tex.needsUpdate = true;
  }
}
export const lampField = new LampField();
