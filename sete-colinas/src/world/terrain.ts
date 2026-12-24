import * as THREE from "three";
import { CHUNK_SIZE, HEIGHT_RES, WORLD_D, WORLD_W, WORLD_X0, WORLD_X1, WORLD_Z0, WORLD_Z1 } from "../config";
import { gridH, heights, HS, HNX } from "./heightmap";
import { nightUniform } from "./night";
import { groundAt, districtAt, type DistrictId } from "./layout";
import { matTex, MAT_GLSL } from "./materials";
import { landTexture, LAND_COLORS } from "./raster";

export const CELLS = CHUNK_SIZE / HEIGHT_RES; // 32

const C = (hex: number) => new THREE.Color(hex);
const COL = { white: C(0xffffff), rock: C(0xb29a86), mud: C(0x8a8270) };

const SHADER_COMMON = `#include <common>
varying vec3 vWPos;
uniform sampler2D uLand;
#ifdef NEAR
uniform sampler2D uNear; uniform vec2 uNearO; uniform vec4 uPave;
#endif
${MAT_GLSL}
vec3 gBump = vec3(0.0); float gRough = 0.95; float gWet = 0.0; uniform float uWet; uniform vec2 uPour; uniform float uNight; float gRoad = 0.0;
float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
#ifdef NEAR
// grout mask of a grid cell (1 inside, 0 on the joint)
float joint(vec2 f, float w){ return smoothstep(0.0,w,f.x)*smoothstep(0.0,w,f.y)*smoothstep(1.0,1.0-w,f.x)*smoothstep(1.0,1.0-w,f.y); }
const vec3 LIME = vec3(0.60,0.555,0.475), BASALT = vec3(0.075,0.076,0.082);
// calçada portuguesa, stone by stone: hand-cut limestone cubes about 9 cm across, no two alike, set in sand,
// their tops rounded and polished by a century of shoes. Gives the colour factor, leaves bump and roughness in gBump / gRough
vec2 h22(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
vec3 setts(vec2 cp, float dark){
  float px = max(fwidth(cp.x), fwidth(cp.y)) * 11.0, k = 1.0 - smoothstep(0.35, 1.1, px);
  float worn = vnoise(cp*0.35)*0.6 + vnoise(cp*1.3)*0.4;
  vec3 far = mix(vec3(0.70,0.675,0.62), vec3(0.54,0.51,0.455), smoothstep(0.3,0.75,worn));
  gBump = vec3(0.0); gRough = mix(0.62, 0.45, worn);
  if (k <= 0.0) return far;
  vec2 p = cp * 11.0 + (vec2(vnoise(cp*2.3), vnoise(cp*2.3+17.0)) - 0.5) * 1.6; p.x += floor(p.y) * 0.37;
  vec2 c = floor(p), f = p - c; float d1 = 9.0, d2 = 9.0; vec2 id = c, v1 = vec2(0.0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = vec2(float(i), float(j)), o = g + 0.5 + (h22(c + g) - 0.5) * 0.42 - f, a = abs(o); float d = max(a.x, a.y) * 0.72 + length(o) * 0.28;
    if (d < d1) { d2 = d1; d1 = d; id = c + g; v1 = o; } else if (d < d2) d2 = d;
  }
  float e = smoothstep(0.02, 0.17 + px * 0.2, d2 - d1), r1 = h21(id), r2 = h21(id + 7.7);
  vec3 col = mix(vec3(0.93,0.90,0.83), vec3(0.70,0.68,0.65), r1); col = mix(col, vec3(0.86,0.76,0.58), step(0.8, r2) * 0.75); col *= 0.80 + 0.32 * h21(id + 3.1);
  col *= mix(1.0, 0.72, smoothstep(0.35, 0.8, worn)) * (0.9 + 0.2 * vnoise(cp * 60.0));
  vec3 sand = vec3(0.30,0.26,0.20) / max(dark, 0.6);
  col = mix(sand, col, e);
  vec2 tilt = (h22(id + 1.3) - 0.5) * 0.34;                         // each one sits a little crooked
  gBump = vec3((-v1 * 1.1 * smoothstep(0.2, 0.62, length(v1)) + tilt) * e, 0.95 * k); gBump.y = -gBump.y;
  gRough = mix(gRough, mix(0.95, 0.34 + 0.3 * r1, e), k);
  return mix(far, col, k);
}
vec3 paveStyle(float st, vec2 cp, float n){
  if (st < 0.5) { // plain calçada: small white limestone setts in staggered rows
    vec2 q = cp*vec2(4.5,4.5); q.x += step(1.0, mod(floor(q.y),2.0))*0.5;
    return LIME;
  }
  if (st < 1.5) { // Rossio waves: black basalt bands through the white
    vec2 q = cp*4.0; float w = sin(cp.x*0.7 + sin(cp.y*0.5)*2.4);
    float aa = max(fwidth(w), 0.012); float b = smoothstep(0.55-aa,0.55+aa,w)*(1.0-smoothstep(0.85-aa,0.85+aa,w));
    return mix(LIME, BASALT, b);
  }
  if (st < 2.5) { // leque: setts laid in fans
    vec2 c = cp*0.8; vec2 cell = floor(c); vec2 l = fract(c) - vec2(0.5,0.0); l.x += step(1.0,mod(cell.y,2.0))*0.5 - 0.25;
    float r = length(l)*9.0, a = atan(l.x,l.y)*r*0.9;
    vec2 q = vec2(a, r);
    return LIME*(0.93+0.07*sin(r*3.1));
  }
  if (st < 3.5) { // diamonds: black and white geometric pattern
    vec2 g = fract(cp*0.42)-0.5; float d = abs(g.x)+abs(g.y);
    float aa = max(fwidth(d), 0.006); float b = smoothstep(0.36-aa,0.36+aa,d)*(1.0-smoothstep(0.46-aa,0.46+aa,d)) + 1.0-smoothstep(0.08-aa,0.08+aa,d); b = mix(b, 0.26, smoothstep(0.1, 0.5, aa));
    vec2 q = cp*4.0;
    return mix(LIME, BASALT, clamp(b,0.0,1.0));
  }
  if (st < 4.5) { // concrete slabs, 60 cm
    vec2 q = cp/0.6;
    return vec3(0.40,0.39,0.37)*(0.9+0.1*h21(floor(q))+0.06*n)*(0.8+0.2*joint(fract(q),0.035));
  }
  if (st < 5.5) { // red brick pavers, stretcher bond (Cascais, the suburbs)
    vec2 q = cp*vec2(5.0,10.0); q.x += step(1.0,mod(floor(q.y),2.0))*0.5;
    vec3 brick = mix(vec3(0.34,0.13,0.085), vec3(0.42,0.19,0.12), h21(floor(q)));
    return brick*(0.9+0.08*n)*(0.72+0.28*joint(fract(q),0.08));
  }
  if (st < 6.5) { // grey granite setts in segmental arcs
    vec2 c = cp*0.55; vec2 l = fract(c)-0.5; float r = length(l + vec2(0.0,0.9))*7.0;
    vec2 q = vec2(atan(l.x, l.y+0.9)*r*1.1, r) + floor(c)*3.1;
    return vec3(0.21,0.205,0.2);
  }
  // asphalt pavement with a concrete kerb line
  return vec3(0.12,0.12,0.124)*(0.88+0.2*n);
}
vec3 pave(vec2 cp, float n, float plaza){
  // blocks ~60 m across, wobbly edges, each with one of the area's four styles (first is most common)
  vec2 b = floor((cp + vec2(vnoise(cp*0.05), vnoise(cp*0.05+7.0))*14.0)/60.0);
  float r = h21(b*0.137 + 3.1);
  float st = r < 0.45 ? uPave.x : r < 0.7 ? uPave.y : r < 0.88 ? uPave.z : uPave.w;
  if (plaza < 0.5 && st > 0.5 && st < 3.5) st = 0.0; // the waves and diamonds belong to the squares
  // masons chip each stone to the line, so an edge wanders by a finger's width and no more
  vec2 sp = st < 3.5 ? cp + (vec2(vnoise(cp*17.0), vnoise(cp*17.0+31.0))-0.5)*0.05 : cp;
  vec3 col = paveStyle(st, sp, n);
  if (st < 3.5) col *= setts(cp, dot(col, vec3(0.8)));
  else if (st < 4.5) { vec3 m = matS(3.0, cp*0.5); gBump = vec3(m.xy, 0.6); gRough = 0.85; col *= 0.3 + 0.7*m.z; }
  else if (st < 5.5) { vec3 m = matS(3.0, cp*0.9); gBump = vec3(m.xy, 0.5); col *= 0.4+0.6*m.z; }
  else if (st < 6.5) { vec3 m = matS(1.0, cp*0.46); gBump = vec3(m.xy, 1.0); gRough = 0.8; col *= m.z; }
  else { vec3 m = matS(2.0, cp*0.4); gBump = vec3(m.xy, 0.8); col *= m.z; }
  return col;
}
#endif`;

const SHADER_COLOR = `#include <color_fragment>
{
  vec4 land = texture2D(uLand, (vWPos.xz - vec2(${WORLD_X0.toFixed(1)}, ${WORLD_Z0.toFixed(1)})) / vec2(${WORLD_W.toFixed(1)}, ${WORLD_D.toFixed(1)}));
  gRoad = land.a;
  float n = vnoise(vWPos.xz*0.35)*0.5 + vnoise(vWPos.xz*2.1)*0.3;
  vec3 base = land.rgb * diffuseColor.rgb * (0.88 + 0.24*vnoise(vWPos.xz*0.05) + 0.08*n);
  vec3 asph = vec3(0.115,0.115,0.12) * (0.85 + 0.25*n);
#ifdef NEAR
  vec3 m = texture2D(uNear, (vWPos.xz - uNearO) / ${CHUNK_SIZE.toFixed(1)}).rgb;
  // grass and earth
  vec3 gr = matS(5.0, vWPos.xz*0.38), gr2 = matS(5.0, vWPos.zx*0.071);
  base *= (0.25 + 0.75*gr.z) * (0.6 + 0.4*gr2.z); gBump = vec3(gr.xy, 0.9);
  vec3 dirt = vec3(0.36,0.28,0.185) * (0.85 + 0.3*n) * (0.3 + 0.7*gr.z);
  base = mix(base, dirt, smoothstep(0.25,0.6,m.b) * (1.0 - smoothstep(0.3,0.6,m.g)));
  // pavements: which kind depends on the area (uPave: four styles) and changes block by block
  float ka = max(fwidth(m.r), 0.02), kg = smoothstep(0.3,0.65, m.g + m.r), kr = smoothstep(0.5 - ka, 0.5 + ka, m.r);
  if (kg > 0.0 && kr < 1.0) { vec3 b0 = gBump; vec3 calc = pave(vWPos.xz, n, step(0.5, m.b)); base = mix(base, calc * (0.86 + 0.22*vnoise(vWPos.xz*0.23)), kg); gBump = mix(b0, gBump, kg); gRough = mix(0.95, gRough, kg); }
  if (kr > 0.0) {
    // tarmac: worn pale where the wheels run, dark patches and repairs, oil down the middle
    vec3 a1 = matS(2.0, vWPos.xz*0.33), a2 = matS(2.0, vWPos.zx*0.047);
    asph *= (0.45 + 0.55*a1.z) * (0.62 + 0.38*a2.z);
    float patchy = smoothstep(0.62, 0.66, vnoise(vWPos.xz*0.11 + 40.0)); asph *= 1.0 - 0.22*patchy;
    base = mix(base, asph, kr); gBump = mix(gBump, vec3(a1.xy, 0.85), kr); gRough = mix(gRough, 0.82 - 0.1*patchy, kr);
  }
  { // the kerb: a row of long pale stones, a hand's breadth above the gutter
    float kb = smoothstep(0.17 - ka, 0.17 + ka, m.r) * (1.0 - kr) * kg;
    base = mix(base, vec3(0.36,0.345,0.31) * (0.7 + 0.45*vnoise(vWPos.xz*3.0)) * (0.85 + 0.15*vnoise(vWPos.xz*40.0)), kb * 0.95); gBump.z *= 1.0 - 0.8*kb; gRough = mix(gRough, 0.55, kb);
    base *= 1.0 - 0.45 * smoothstep(0.5, 0.56, m.r) * (1.0 - smoothstep(0.6, 0.85, m.r)); // the gutter
  }
  // it rained an hour ago: the tarmac is dark and shiny, water stands in the hollows and along the gutters
  if (uWet > 0.0 && kr + kg > 0.0) {
    float h = vnoise(vWPos.xz*0.16)*0.62 + vnoise(vWPos.xz*0.63 + 9.0)*0.28 + vnoise(vWPos.xz*2.9)*0.10;
    float gut = kr * (1.0 - smoothstep(0.72, 1.0, m.r)) * 0.22;
    float pud = smoothstep(0.60 - gut - uPour.x*0.13, 0.70 - gut - uPour.x*0.13, h + 0.10*uWet) * kr;
    float damp = uWet * mix(0.30 * smoothstep(0.35, 0.7, h), 0.55 + 0.45*smoothstep(0.3, 0.6, h), kr);
    base *= 1.0 - 0.38*damp; gRough = mix(gRough, 0.36, damp*0.8);
    base *= 1.0 - 0.25*pud*uWet; gRough = mix(gRough, 0.04, pud*uWet); gBump.z *= (1.0 - pud*uWet) * (1.0 - 0.45*damp);
    gWet = max(pud, damp*0.42) * uWet;
    // drops ringing on the standing water
    if (uPour.x > 0.02 && pud > 0.05) { vec2 rb = vec2(0.0); for (int i = 0; i < 2; i++) { vec2 q = vWPos.xz * (i == 0 ? 3.1 : 4.7) + float(i) * 7.3, c = floor(q); float id = fract(sin(dot(c, vec2(12.9, 78.2))) * 43758.5), t = fract(uPour.y * (1.3 + id) + id * 9.0); vec2 e = fract(q) - 0.3 - 0.4 * vec2(id, fract(id * 57.0)); float r = length(e); rb += e / (r + 0.01) * sin((r - t * 0.5) * 42.0) * smoothstep(0.12, 0.0, abs(r - t * 0.5)) * (1.0 - t); } gBump = vec3(rb * 0.9, uPour.x * pud); }
  }
  // a shadow line and grime where the kerb meets the road
  base *= 1.0 - 0.35*kr*smoothstep(0.02, 0.3, m.g)*(1.0-smoothstep(0.75,1.0,m.r));
#else
  base = mix(base, mix(asph, vec3(0.42,0.40,0.36), 0.35), smoothstep(0.15, 0.7, land.a) * 0.85);
#endif
  diffuseColor.rgb = base;
}`;

// pavement styles: 0 calçada, 1 Rossio waves, 2 fans, 3 diamonds, 4 concrete slabs, 5 red brick, 6 granite setts, 7 asphalt
const PAVE: Record<DistrictId, [number, number, number, number]> = {
  baixa: [0, 1, 3, 2], alfama: [0, 6, 2, 0], bairro: [0, 2, 6, 3], avenidas: [0, 4, 2, 1], belem: [1, 0, 3, 4],
  cascais: [5, 0, 1, 4], nacoes: [4, 1, 6, 0], alcantara: [4, 0, 7, 6], south: [4, 7, 5, 0],
  monsanto: [4, 7, 0, 5], river: [4, 0, 1, 6], airport: [4, 7, 4, 0],
};
function paveSet(x: number, z: number) {
  // the area's most common district over a few samples
  const n = new Map<DistrictId, number>();
  for (const [dx, dz] of [[0, 0], [-100, -100], [100, -100], [-100, 100], [100, 100]]) { const d = districtAt(x + dx, z + dz); n.set(d, (n.get(d) ?? 0) + 1); }
  const d = [...n.entries()].sort((a, b) => b[1] - a[1])[0][0];
  return new THREE.Vector4(...PAVE[d]);
}

/** how wet the streets are, 0…1 */
export const wetness = { value: 0.55 };
/** rain falling now, and a clock for its ripples */
export const pour = { value: new THREE.Vector2() };
/** The terrain material: `near` gives a chunk its sharp road/pavement mask. */
export function makeTerrainMaterial(near?: { tex: THREE.Texture; ox: number; oz: number }) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  if (near) m.defines = { NEAR: 1 };
  // the ground is not drawn where a hole mask marked the stencil (the metro stairwells)
  m.stencilWrite = true; m.stencilFunc = THREE.NotEqualStencilFunc; m.stencilRef = 1; m.stencilWriteMask = 0;
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uLand = { value: landTexture }; sh.uniforms.uMat = matTex; sh.uniforms.uWet = wetness; sh.uniforms.uPour = pour; sh.uniforms.uNight = nightUniform;
    if (near) { sh.uniforms.uNear = { value: near.tex }; sh.uniforms.uNearO = { value: new THREE.Vector2(near.ox, near.oz) }; sh.uniforms.uPave = { value: paveSet(near.ox + CHUNK_SIZE / 2, near.oz + CHUNK_SIZE / 2) }; }
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWPos;")
      .replace("#include <worldpos_vertex>", "#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed,1.0)).xyz;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", SHADER_COMMON).replace("#include <color_fragment>", SHADER_COLOR)
      .replace("#include <dithering_fragment>", "#include <dithering_fragment>\ngl_FragColor.a = 1.0 - gWet; // the lens reads this: how much of a mirror the ground is")
      // beyond the lamps near you, whole streets glow the colour of theirs
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n{ vec2 lb = (vWPos.xz - uLampBox.xy) * uLampBox.z, le = min(lb, 1.0 - lb); totalEmissiveRadiance += vec3(1.0, 0.56, 0.24) * uNight * gRoad * (1.0 - smoothstep(0.0, 0.1, min(le.x, le.y))) * (0.20 + 0.45 * smoothstep(0.55, 0.9, vnoise(vWPos.xz * 0.055))); }")
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = gRough;")
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        { // the ground lies in the world's x–z plane, so its bumps do too; they fade out before they shimmer
          float fd = gBump.z * (1.0 - smoothstep(25.0, 90.0, length(vViewPosition)));
          if (fd > 0.01) normal = normalize(normal + (viewMatrix * vec4(gBump.x, 0.0, -gBump.y, 0.0)).xyz * fd); }`);
    m.userData.shader = sh;
  };
  m.customProgramCacheKey = () => (near ? "terrain-near" : "terrain");
  return m;
}

/** Vertex tint: rock on steep slopes, silt under water (the land texture gives the base colour). */
export function vertexColor(_x: number, _z: number, h: number, slope: number, out: THREE.Color) {
  if (h < 0.2) { out.copy(COL.mud); return; }
  out.copy(COL.white).lerp(COL.rock, Math.min(1, Math.max(0, (slope - 0.5) * 2.2)));
}

/** Build the terrain mesh of chunk (ci, cj) with the given grid step (1, 2, 4… cells). */
/** `span`: how many chunks wide and deep the piece is (more than one for far land) */
export function buildTerrainGeometry(ci: number, cj: number, step: number, sx = 1, sz = 1) {
  const n = CELLS / step * sx, m = CELLS / step * sz;
  const verts = (n + 1) * (m + 1);
  const skirt = 2 * (n + 1) + 2 * (m + 1), deep = sx > 1 ? 10 + step * 2 : 6;
  const pos = new Float32Array((verts + skirt) * 3);
  const nor = new Float32Array((verts + skirt) * 3);
  const col = new Float32Array((verts + skirt) * 3);
  const gi0 = ci * CELLS, gj0 = cj * CELLS;
  const ox = WORLD_X0 + ci * CHUNK_SIZE, oz = WORLD_Z0 + cj * CHUNK_SIZE;
  const c = new THREE.Color();
  let k = 0;
  for (let j = 0; j <= m; j++) for (let i = 0; i <= n; i++, k++) {
    const gi = gi0 + i * step, gj = gj0 + j * step;
    const h = gridH(gi, gj);
    const x = i * step * HEIGHT_RES, z = j * step * HEIGHT_RES;
    pos[k * 3] = x; pos[k * 3 + 1] = h; pos[k * 3 + 2] = z;
    const dx = gridH(gi + step, gj) - gridH(gi - step, gj), dz = gridH(gi, gj + step) - gridH(gi, gj - step);
    const l = Math.hypot(dx, 2 * step * HEIGHT_RES, dz);
    nor[k * 3] = -dx / l; nor[k * 3 + 1] = (2 * step * HEIGHT_RES) / l; nor[k * 3 + 2] = -dz / l;
    vertexColor(ox + x, oz + z, h, 1 - nor[k * 3 + 1], c);
    col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
  }
  const idx: number[] = [];
  for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) {
    const a = j * (n + 1) + i, b = a + 1, cc = a + n + 1, d = cc + 1;
    idx.push(a, d, b, a, cc, d);
  }
  // skirts hide cracks between LODs
  const edge: number[] = [];
  for (let i = 0; i <= n; i++) edge.push(i);
  for (let j = 0; j <= m; j++) edge.push(j * (n + 1) + n);
  for (let i = n; i >= 0; i--) edge.push(m * (n + 1) + i);
  for (let j = m; j >= 0; j--) edge.push(j * (n + 1));
  let s = verts;
  const ring: number[] = [];
  for (const e of edge) {
    if (s >= verts + skirt) break;
    pos[s * 3] = pos[e * 3]; pos[s * 3 + 1] = pos[e * 3 + 1] - deep; pos[s * 3 + 2] = pos[e * 3 + 2];
    nor.copyWithin(s * 3, e * 3, e * 3 + 3); col.copyWithin(s * 3, e * 3, e * 3 + 3);
    ring.push(s); s++;
  }
  for (let r = 0; r < ring.length - 1; r++) {
    const a = edge[r], b = edge[r + 1], a2 = ring[r], b2 = ring[r + 1];
    idx.push(a, a2, b, b, a2, b2, a, b, a2, b, b2, a2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

export function makeTerrainMesh(ci: number, cj: number, step: number, material: THREE.Material) {
  const m = new THREE.Mesh(buildTerrainGeometry(ci, cj, step), material);
  m.position.set(WORLD_X0 + ci * CHUNK_SIZE, 0, WORLD_Z0 + cj * CHUNK_SIZE);
  m.receiveShadow = true;
  m.matrixAutoUpdate = false;
  m.updateMatrix();
  return m;
}

/** Heights of a chunk for a Rapier heightfield (column-major, (CELLS+1)^2). */
export function chunkHeightsForPhysics(ci: number, cj: number) {
  const n = CELLS + 1;
  const out = new Float32Array(n * n);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) out[i * n + j] = heights[(cj * CELLS + j) * HNX + (ci * CELLS + i)] * HS;
  return out;
}

/** Low-detail land beyond the map: the edge of the real terrain stretched outwards, so the city doesn't float. */
export function buildOuterLand() {
  const M = 16000, step = 400;
  const ax = WORLD_X0 - M, az = WORLD_Z0 - M;
  const nx = Math.ceil((WORLD_W + 2 * M) / step), nz = Math.ceil((WORLD_D + 2 * M) / step);
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const vid = new Int32Array((nx + 1) * (nz + 1)).fill(-1);
  const vert = (i: number, j: number) => {
    const k = j * (nx + 1) + i;
    if (vid[k] >= 0) return vid[k];
    const x = ax + i * step, z = az + j * step;
    const cx = Math.max(WORLD_X0, Math.min(WORLD_X1, x)), cz = Math.max(WORLD_Z0, Math.min(WORLD_Z1, z));
    const far = Math.max(Math.abs(x - cx), Math.abs(z - cz));
    // edge heights carried outwards, sinking slowly so the far horizon stays low
    let h = gridH(Math.round((cx - WORLD_X0) / HEIGHT_RES), Math.round((cz - WORLD_Z0) / HEIGHT_RES));
    h = h < 0 ? Math.min(h, -8) : h - far * 0.004 - 2.5;
    pos.push(x, h, z);
    const c = h < 0 ? COL.mud : LAND_COLORS[groundAt(cx + Math.sign(x - cx) * -1, cz + Math.sign(z - cz) * -1)] ?? LAND_COLORS[0];
    col.push(c.r, c.g, c.b);
    return (vid[k] = pos.length / 3 - 1);
  };
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x0 = ax + i * step, z0 = az + j * step;
    if (x0 >= WORLD_X0 && x0 + step <= WORLD_X1 && z0 >= WORLD_Z0 && z0 + step <= WORLD_Z1) continue;
    const a = vert(i, j), b = vert(i + 1, j), cc = vert(i, j + 1), d = vert(i + 1, j + 1);
    idx.push(a, d, b, a, cc, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  m.frustumCulled = false;
  m.matrixAutoUpdate = false;
  return m;
}
