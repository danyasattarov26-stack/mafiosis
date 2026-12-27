import * as THREE from 'three';
import { TessellateModifier } from 'three/addons/modifiers/TessellateModifier.js';
import { K, KIND } from './data';
import { Chart, LightJob, SKY } from './light';

const shell = (k: number) => k === KIND.wall || k === KIND.floor || k === KIND.ceiling;
const blank = () => { const t = new THREE.DataTexture(new Uint16Array([0, 0, 0, 15360]), 1, 1, THREE.RGBAFormat, THREE.HalfFloatType); t.needsUpdate = true; return t; };

const split = new Map<string, THREE.BufferGeometry>();
/** light is worked out per corner, so big flat parts need corners in between */
function finer(g: THREE.BufferGeometry, scale: number): THREE.BufferGeometry {
  const edge = (0.14 * K) / scale, key = g.uuid + Math.round(edge * 50), P = g.getAttribute('position'), I = g.index, n = I ? I.count : P.count, a = new THREE.Vector3(), b = new THREE.Vector3(), old = split.get(key); if (old) return old;
  let big = 0; for (let i = 0; i < n; i += 3) { a.fromBufferAttribute(P, I ? I.getX(i) : i); b.fromBufferAttribute(P, I ? I.getX(i + 1) : i + 1); let l = a.distanceTo(b); b.fromBufferAttribute(P, I ? I.getX(i + 2) : i + 2); l = Math.max(l, a.distanceTo(b)); if (l > edge * 1.4) big++; }
  let out = g; if (big && n / 3 < 9000) { const src = new THREE.BufferGeometry(); // plain numbers: compressed models store theirs as scaled integers
    for (const k of ['position', 'normal', 'uv', 'color']) { const at = g.getAttribute(k); if (!at) continue; const s = at.itemSize, o = new Float32Array(n * s); for (let i = 0; i < n; i++) for (let j = 0; j < s; j++) o[i * s + j] = at.getComponent(I ? I.getX(i) : i, j); src.setAttribute(k, new THREE.BufferAttribute(o, s)); }
    out = new TessellateModifier(edge, 4).modify(src); if (out.getAttribute('position').count > 60000) out = g; } split.set(key, out); return out;
}

interface Flat { n: THREE.Vector3; d: number; u: THREE.Vector3; v: THREE.Vector3; lo: THREE.Vector2; hi: THREE.Vector2; at: number[]; c: Chart }

let grainMap: THREE.DataTexture | null = null;
/** repeating fine noise: layers of smooth bumps from 16 down to 1 pixel wide */
function grain() {
  if (grainMap) return grainMap; const N = 256, a = new Float32Array(N * N); let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (const [cell, amp] of [[16, 0.5], [8, 0.6], [4, 0.6], [2, 0.5], [1, 0.35]]) {
    const n = N / cell, g = Float32Array.from({ length: n * n }, () => rnd() - 0.5);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const u = x / cell, v = y / cell, i = Math.floor(u), j = Math.floor(v), f = u - i, h = v - j, i1 = (i + 1) % n, j1 = (j + 1) % n; a[y * N + x] += amp * ((g[j * n + i] * (1 - f) + g[j * n + i1] * f) * (1 - h) + (g[j1 * n + i] * (1 - f) + g[j1 * n + i1] * f) * h); }
  }
  const d = new Uint8Array(N * N * 4); for (let i = 0; i < N * N; i++) { d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = Math.min(255, Math.max(0, 127.5 + a[i] * 190)); d[i * 4 + 3] = 255; }
  const t = new THREE.DataTexture(d, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return (grainMap = t);
}

/**
 * A room lit the way a real one is: daylight through the windows, a lamp, and light bouncing around,
 * worked out once in a worker and then painted on. Until it's ready the scene's plain lights are used.
 */
export class RoomLight {

  private u = { uBake: { value: 0 }, uMix: { value: 0 }, uMapA: { value: blank() as THREE.Texture }, uMapB: { value: blank() as THREE.Texture }, uSide: { value: new THREE.Vector3(0.3, 0.9, 0.3).normalize() } };
  private workers: Worker[] = []; private x = 0; private pts: Float32Array | null = null; private halves = 0; private lit: { mesh: THREE.Mesh; from: number; n: number }[] = []; private want = 0; private got = 0; private patched = new Map<string, THREE.Material>(); private dead = false;
  /** where to stand to see the room for its reflections, in game units */
  eye = new THREE.Vector3(); ready = false; onReady: () => void = () => {};

  constructor(private group: THREE.Group, middle: THREE.Vector3) { this.eye.copy(middle); this.start(); }

  private start() {
    this.group.updateMatrixWorld(true);
    const tris: number[][] = [], kinds: number[] = [], pts: number[] = [], nrm: number[] = [], bulbs: number[] = [], flats: Flat[] = [], shells: THREE.Mesh[] = [];
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), N = new THREE.Matrix3();
    this.group.traverse((m: any) => {
      if (m.userData.bulb) { m.getWorldPosition(a); bulbs.push(a.x, a.y, a.z); }
      if (!m.isMesh || m.userData.ghost && m.material.transparent) return;
      if (!m.userData.sky && !m.userData.plain && !m.userData.ghost && !shell(m.userData.kind)) m.geometry = finer(m.geometry, m.matrixWorld.getMaxScaleOnAxis());
      const g: THREE.BufferGeometry = m.geometry, P = g.getAttribute('position'), I = g.index, count = I ? I.count : P.count, k: number = m.userData.sky ? SKY : m.userData.kind ?? KIND.wood;
      if (!m.userData.ghost) for (let i = 0; i < count; i += 3) { const t: number[] = []; for (let j = 0; j < 3; j++) { a.fromBufferAttribute(P as any, I ? I.getX(i + j) : i + j).applyMatrix4(m.matrixWorld); t.push(a.x, a.y, a.z); } tris.push(t); kinds.push(k); }
      if (m.userData.sky || !(m.material as any).isMeshStandardMaterial || m.material.transparent) return;
      if (shell(k)) { shells.push(m); return; }
      const Q = g.getAttribute('normal'); if (!Q) return;
      this.lit.push({ mesh: m, from: pts.length, n: P.count }); N.getNormalMatrix(m.matrixWorld);
      for (let i = 0; i < P.count; i++) { a.fromBufferAttribute(P as any, i).applyMatrix4(m.matrixWorld); n.fromBufferAttribute(Q as any, i).applyMatrix3(N).normalize(); if (m.userData.lift) a.addScaledVector(n, m.userData.lift); // thin trim takes the light just in front of it
        pts.push(a.x, a.y, a.z); nrm.push(n.x, n.y, n.z); }
    });
    // the shell's flat pieces, big triangles first so each piece starts from a good one
    const all: { m: number; i: number; area: number }[] = [];
    shells.forEach((m, k) => { const P = m.geometry.getAttribute('position'); for (let i = 0; i < P.count; i += 3) { a.fromBufferAttribute(P, i); b.fromBufferAttribute(P, i + 1).sub(a); c.fromBufferAttribute(P, i + 2).sub(a); all.push({ m: k, i, area: b.cross(c).length() }); } });
    all.sort((x, y) => y.area - x.area); const owner = shells.map(m => new Int32Array(m.geometry.getAttribute('position').count / 3));
    for (const t of all) {
      const P = shells[t.m].geometry.getAttribute('position'), Q = shells[t.m].geometry.getAttribute('normal'); a.fromBufferAttribute(P, t.i); b.fromBufferAttribute(P, t.i + 1); c.fromBufferAttribute(P, t.i + 2); n.fromBufferAttribute(Q, t.i);
      let f = flats.find(f => f.n.dot(n) > 0.9 && [a, b, c].every(p => Math.abs(p.dot(f.n) - f.d) < 0.05));
      if (!f) { const nn = b.clone().sub(a).cross(c.clone().sub(a)).normalize(); if (nn.dot(n) < 0) nn.negate(); const u = Math.abs(nn.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0).cross(nn).normalize(), v = nn.clone().cross(u).normalize(); u.crossVectors(v, nn).normalize(); f = { n: nn, d: a.dot(nn), u, v, lo: new THREE.Vector2(Infinity, Infinity), hi: new THREE.Vector2(-Infinity, -Infinity), at: [], c: null! }; flats.push(f); }
      for (const p of [a, b, c]) { const x = p.dot(f.u), y = p.dot(f.v); f.lo.x = Math.min(f.lo.x, x); f.lo.y = Math.min(f.lo.y, y); f.hi.x = Math.max(f.hi.x, x); f.hi.y = Math.max(f.hi.y, y); }
      owner[t.m][t.i / 3] = flats.indexOf(f);
    }
    const S = 1024; let texel = 0.05 * K;
    for (; ; texel *= 1.15) { // rows of pieces, tallest first
      let x = 0, y = 0, row = 0, ok = true;
      for (const f of [...flats].sort((p, q) => q.hi.y - q.lo.y - p.hi.y + p.lo.y)) {
        const w = Math.max(4, Math.ceil((f.hi.x - f.lo.x) / texel) + 2), h = Math.max(4, Math.ceil((f.hi.y - f.lo.y) / texel) + 2);
        if (x + w > S) { x = 0; y += row; row = 0; } if (w > S || y + h > S) { ok = false; break; }
        const o = f.n.clone().multiplyScalar(f.d).addScaledVector(f.u, f.lo.x - texel).addScaledVector(f.v, f.lo.y - texel);
        f.c = { o: o.toArray(), u: f.u.clone().multiplyScalar(texel).toArray(), v: f.v.clone().multiplyScalar(texel).toArray(), n: f.n.toArray(), w, h, x, y }; x += w; row = Math.max(row, h);
      }
      if (ok) break;
    }
    shells.forEach((m, k) => {
      const P = m.geometry.getAttribute('position'), uv = new Float32Array(P.count * 2);
      for (let i = 0; i < P.count; i++) { const f = flats[owner[k][Math.floor(i / 3)]]; a.fromBufferAttribute(P, i); uv[i * 2] = (f.c.x + 1 + (a.dot(f.u) - f.lo.x) / texel) / S; uv[i * 2 + 1] = (f.c.y + 1 + (a.dot(f.v) - f.lo.y) / texel) / S; }
      m.geometry.setAttribute('aLuv', new THREE.BufferAttribute(uv, 2)); m.material = this.patch(m.material as any, true);
    });
    for (const l of this.lit) {
      const g = l.mesh.geometry, own = new THREE.BufferGeometry(); own.index = g.index; for (const k in g.attributes) own.setAttribute(k, g.attributes[k]); own.groups = g.groups; own.boundingBox = g.boundingBox; own.boundingSphere = g.boundingSphere;
      own.setAttribute('aLight', new THREE.BufferAttribute(new Float32Array(l.n * 3), 3)); l.mesh.geometry = own; l.mesh.material = this.patch(l.mesh.material as any, false);
    }
    const job: LightJob = { tris: new Float32Array(tris.flat()), kind: new Uint8Array(kinds), charts: flats.map(f => f.c), size: S, texel, pts: new Float32Array(pts), nrm: new Float32Array(nrm), bulbs };
    try {
      for (const part of ['map', 'pts0', 'pts1']) {
        const w = new Worker(new URL('./light.worker.ts', import.meta.url), { type: 'module' }); this.workers.push(w);
        w.onmessage = e => { this.take(e.data, S); if (part !== 'map' || this.got > 1) w.terminate(); }; w.onerror = e => { console.warn('no baked light', e.message); w.terminate(); };
        w.postMessage({ ...job, part, ...(part === 'map' ? { pts: new Float32Array(0), nrm: new Float32Array(0) } : {}) });
      }
    } catch (e) { console.warn('no baked light', e); }
  }

  /** the material, lit by what was worked out instead of by the scene's lamps */
  private patch(m: THREE.MeshStandardMaterial, map: boolean): THREE.Material {
    const key = m.uuid + map; let x = this.patched.get(key) as THREE.MeshStandardMaterial | undefined; if (x) return x;
    x = m.clone(); this.patched.set(key, x);
    x.onBeforeCompile = s => {
      Object.assign(s.uniforms, this.u, { uGrain: { value: grain() } });
      s.vertexShader = s.vertexShader.replace('void main() {', map ? 'attribute vec2 aLuv; varying vec2 vLuv;\nvoid main() {\nvLuv = aLuv;' : 'attribute vec3 aLight; varying vec3 vLight;\nvoid main() {\nvLight = aLight;').replace('void main() {', 'varying vec3 vAt;\nvoid main() {').replace('#include <project_vertex>', '#include <project_vertex>\nvAt = (modelMatrix * vec4(transformed, 1.)).xyz;');
      s.fragmentShader = s.fragmentShader.replace('void main() {', `uniform float uBake; uniform vec3 uSide; uniform sampler2D uGrain; varying vec3 vAt; ${map ? 'varying vec2 vLuv; uniform sampler2D uMapA; uniform sampler2D uMapB; uniform float uMix;' : 'varying vec3 vLight;'}\nvoid main() {`)
        .replace('#include <map_fragment>', `#include <map_fragment>
          { // the finest grain, which only the smallest players get close enough to see
            vec3 gx = dFdx(vAt), gy = dFdy(vAt), gn = abs(cross(gx, gy)); float near = 1. - smoothstep(0.5, 2.5, distance(cameraPosition, vAt));
            vec2 g = gn.y > gn.x && gn.y > gn.z ? vAt.xz : gn.x > gn.z ? vAt.zy : vAt.xy, dx = gn.y > gn.x && gn.y > gn.z ? gx.xz : gn.x > gn.z ? gx.zy : gx.xy, dy = gn.y > gn.x && gn.y > gn.z ? gy.xz : gn.x > gn.z ? gy.zy : gy.xy;
            if (near > 0.) { float a = textureGrad(uGrain, g * 2.3, dx * 2.3, dy * 2.3).r, b = textureGrad(uGrain, g.yx * 13.7, dx.yx * 13.7, dy.yx * 13.7).r; diffuseColor.rgb *= 1. + near * ((a - 0.5) * 0.42 + (b - 0.5) * 0.5); }
          }`)
        .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>
          vec3 litB = ${map ? 'mix(texture2D(uMapA, vLuv).rgb, texture2D(uMapB, vLuv).rgb, uMix)' : 'vLight'};
          vec3 sideV = normalize((viewMatrix * vec4(uSide, 0.)).xyz);
          float relief = clamp(1. + 0.9 * dot(normal - nonPerturbedNormal, sideV), 0.5, 1.5);
          float shine = clamp(dot(litB, vec3(0.3, 0.5, 0.2)) * 1.1, 0., 1.);
          irradiance = mix(irradiance, litB * relief * 3.14159265, uBake);
          iblIrradiance *= 1. - uBake; radiance *= mix(1., shine, uBake);
          reflectedLight.directDiffuse *= 1. - uBake; reflectedLight.directSpecular *= 1. - uBake;`);
    };
    x.customProgramCacheKey = () => 'room-lit' + map; return x;
  }

  private take(d: { k: string; a: Float32Array; x: number }, S: number) {
    if (this.dead) return;
    if (d.k === 'map') {
      const px = new Uint16Array(S * S * 4), one = THREE.DataUtils.toHalfFloat(1); for (let i = 0; i < S * S; i++) { for (let j = 0; j < 3; j++) px[i * 4 + j] = THREE.DataUtils.toHalfFloat(Math.min(20, d.a[i * 3 + j] * d.x)); px[i * 4 + 3] = one; }
      const t = new THREE.DataTexture(px, S, S, THREE.RGBAFormat, THREE.HalfFloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
      if (!this.got++) this.u.uMapA.value = t; else this.u.uMapB.value = t; this.x = d.x;
    } else { this.pts ||= new Float32Array(d.a.length); for (let i = 0; i < d.a.length; i++) this.pts[i] += d.a[i]; this.halves++; }
    if (this.pts && this.halves === 2 && this.x && !this.want) {
      for (const l of this.lit) { const at = l.mesh.geometry.getAttribute('aLight') as THREE.BufferAttribute, o = at.array as Float32Array; for (let i = 0; i < o.length; i++) o[i] = Math.min(20, this.pts[l.from + i] * this.x); at.needsUpdate = true; }
      this.want = 1;
    }
    this.ready = this.want === 1 && this.got > 1;
  }
  /** fades the light in; nothing ever jumps */
  step(dt: number) {
    const u = this.u; if (u.uBake.value < this.want) u.uBake.value = Math.min(1, u.uBake.value + dt / 0.9);
    if (this.ready && u.uMix.value < 1 && u.uBake.value === 1) { u.uMix.value = Math.min(1, u.uMix.value + dt / 0.9); if (u.uMix.value === 1) this.onReady(); }
  }
  /** skip the fades (for pictures) */
  finish() { this.u.uBake.value = 1; this.u.uMix.value = 1; }
  dispose() { this.dead = true; this.workers.forEach(w => w.terminate()); this.u.uMapA.value.dispose(); this.u.uMapB.value.dispose(); for (const m of this.patched.values()) m.dispose(); }
}
