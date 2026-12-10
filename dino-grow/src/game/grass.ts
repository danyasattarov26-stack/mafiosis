/*
  Grass: tens of thousands of blades drawn in one go, worked out on the graphics chip.
  The patch follows him and reaches further as he grows (a lawn for a giant, a jungle for an ant),
  fades out softly at its edge, sways in the wind, and bends away around his feet.
  Ground height and where grass grows come from a small texture baked from the island.
*/
import * as THREE from 'three';

const VS = /* glsl */`
uniform vec2 uCenter; uniform vec2 uAnchor; uniform float uIn; uniform float uWide; uniform float uR; uniform sampler2D uMap; uniform float uE; uniform float uSeg;
attribute vec4 aTuft;
uniform float uTime; uniform float uBlade; uniform vec3 uPlayer; uniform float uPR;
attribute vec4 aRand;
varying vec3 vColor;
#include <fog_pars_vertex>
void main() {
  float tile = uR * 2.0;
  // laid out from an anchor that only moves when he grows (and then scales around him), so the blades
  // stay put on the ground while he walks or eats
  vec2 p = uAnchor + aRand.xy * tile;
  p += tile * floor((uCenter - p) / tile + 0.5);
  float d = length(p - uCenter);
  vec2 uv = (p / uE + 0.5) * (uSeg / (uSeg + 1.0)) + 0.5 / (uSeg + 1.0);
  vec4 m = texture2D(uMap, uv);
  float keep = step(aRand.z, m.g);
  float fade = (1.0 - smoothstep(uR * 0.55, uR, d)) * smoothstep(uIn * 0.6, uIn, d);
  vec2 away = p - uPlayer.xz; float pd = length(away);
  float tramp = smoothstep(uPR * 0.45, uPR * 1.3, pd);
  float h = uBlade * (0.5 + aRand.w * 0.9) * fade * keep * (0.35 + 0.65 * tramp) * (0.6 + 0.4 * m.g);
  float ang = aRand.w * 37.7 + aTuft.z;
  h *= aTuft.w;
  vec2 dir = vec2(cos(ang), sin(ang));
  float y = position.y;
  vec3 pos = vec3(p.x, m.r - 0.02 * uBlade, p.y);
  pos.xz += aTuft.xy * uBlade * 0.35;
  pos.xz += dir * position.x * (h * 0.055 + uBlade * 0.012) * uWide * (1.0 - y * 0.6);
  pos.y += y * h;
  // wind, in gusts that roll across the meadow
  float gust = sin(uTime * 0.8 + p.x * 0.05 + p.y * 0.04) * 0.5 + 0.5;
  float w = sin(uTime * 2.1 + p.x * 0.9 / max(uBlade, 0.05) + p.y * 0.7 / max(uBlade, 0.05)) * (0.25 + 0.55 * gust);
  pos.xz += vec2(0.8, 0.55) * w * y * y * h * 0.45;
  // pushed aside around his feet
  pos.xz += away / max(pd, 1e-4) * (1.0 - tramp) * y * h * 0.8;
  vec3 root = mix(vec3(0.10, 0.30, 0.05), vec3(0.05, 0.20, 0.04), m.b);
  vec3 tip = mix(vec3(0.45, 0.78, 0.16), vec3(0.22, 0.55, 0.10), m.b);
  tip = mix(tip, vec3(0.75, 0.78, 0.25), step(0.93, fract(aRand.w * 13.1)) * 0.6);
  vColor = mix(root, tip, y) * (0.85 + 0.3 * fract(aRand.w * 7.3));
  vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const FS = /* glsl */`
varying vec3 vColor;
#include <common>
#include <fog_pars_fragment>
void main() {
  gl_FragColor = vec4(vColor, 1.0);
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export class Grass {
  mesh: THREE.Mesh;
  private u: Record<string, THREE.IUniform>;
  private tile = 0;
  /**
   * far: the outer ring, three times wider, with fewer, bigger blades, so the meadow reaches the
   * distance instead of ending in a circle around him
   */
  constructor(count: number, map: THREE.Texture, extent: number, seg: number, private far = false) {
    // a tuft of three blades (thin tapering strips, 0..1 tall), each leaning its own way, so the meadow looks full
    const one = [-1, 0, 0, 1, 0, 0, -0.75, 0.4, 0, 0.75, 0.4, 0, -0.4, 0.75, 0, 0.4, 0.75, 0, 0, 1, 0], oneIdx = [0, 1, 2, 2, 1, 3, 2, 3, 4, 4, 3, 5, 4, 5, 6];
    const TUFT = [[0, 0, 0, 1], [0.8, 0.3, 2.1, 0.8], [-0.5, 0.7, 4.2, 0.65]];
    const pos: number[] = [], tuft: number[] = [], idx: number[] = [];
    TUFT.forEach((t, k) => { pos.push(...one); for (let v = 0; v < 7; v++) tuft.push(...t); idx.push(...oneIdx.map(i => i + k * 7)); });
    const blade = new THREE.BufferGeometry();
    blade.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    blade.setAttribute('aTuft', new THREE.Float32BufferAttribute(tuft, 4));
    blade.setIndex(idx);
    const g = new THREE.InstancedBufferGeometry().copy(blade as unknown as THREE.InstancedBufferGeometry);
    const r = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) r.set([Math.random(), Math.random(), Math.random(), Math.random()], i * 4);
    g.setAttribute('aRand', new THREE.InstancedBufferAttribute(r, 4));
    g.instanceCount = count;
    this.u = {
      uCenter: { value: new THREE.Vector2() }, uR: { value: 10 }, uMap: { value: map }, uE: { value: extent }, uSeg: { value: seg },
      uTime: { value: 0 }, uBlade: { value: 0.3 }, uPlayer: { value: new THREE.Vector3() }, uPR: { value: 1 },
      uAnchor: { value: new THREE.Vector2() }, uIn: { value: 0 }, uWide: { value: far ? 2.2 : 1 },
    };
    const mat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {}]), fog: true, side: THREE.DoubleSide });
    Object.assign(mat.uniforms, this.u);
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
  }
  /** follow him: the patch reaches further, and blades stand taller, as he grows */
  update(t: number, px: number, py: number, pz: number, size: number) {
    const u = this.u;
    u.uTime.value = t;
    // about two layers of blades over any patch of ground, whatever his size (cheap on the iPad)
    const R = size < 3 ? Math.max(1, size * 12) : Math.min(70, 36 + (size - 3) * 4);
    u.uR.value = this.far ? R * 3 : R;
    u.uIn.value = this.far ? R * 0.8 : 0;
    // ant-high for the ant; knee-high for the big ones (the far ring a little taller, so it reads from afar)
    u.uBlade.value = (size < 0.75 ? Math.max(0.012, size * 0.6) : 0.45 + (size - 0.75) * 0.05) * (this.far ? 1.3 : 1);
    // when he grows, scale the layout around him rather than around the middle of the island:
    // the blades near him then barely move (before, the whole field slid past him at every bite)
    const tile = u.uR.value * 2, a = u.uAnchor.value as THREE.Vector2;
    if (this.tile > 0 && tile !== this.tile) a.set(px + (a.x - px) * tile / this.tile, pz + (a.y - pz) * tile / this.tile);
    else if (this.tile === 0) a.set(px, pz);
    this.tile = tile;
    (u.uCenter.value as THREE.Vector2).set(px, pz);
    (u.uPlayer.value as THREE.Vector3).set(px, py, pz);
    u.uPR.value = size * 0.9;
  }
}
