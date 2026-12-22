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
for (const k of ["physical", "standard", "lambert", "phong"] as const) { const L = THREE.ShaderLib[k]; if (L) { L.uniforms.uLampMap = { value: tex }; L.uniforms.uLampBox = { value: box }; } }
THREE.ShaderChunk.lights_pars_begin = "uniform sampler2D uLampMap; uniform highp vec4 uLampBox;\n" + THREE.ShaderChunk.lights_pars_begin;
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
}
#endif
`;

export interface Glow { x: number; y: number; z: number; r: number; c: THREE.Color; k: number; }
export class LampField {
  private cx = 1e9; private cz = 1e9; private dirty = true;
  private sets = new Map<string, Glow[]>();
  set(name: string, list: Glow[]) { this.sets.set(name, list); this.dirty = true; }
  update(x: number, z: number, night: number) {
    box.w = night;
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
