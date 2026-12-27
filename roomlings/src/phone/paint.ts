import * as THREE from 'three';
import { buildRoom3D } from '../room/build';
import type { RoomData } from '../room/data';
import { distances, PANO_H, PANO_W, Photo } from '../room/photo';
import { camPos, hitRoom, Plan } from './plan';

/** one camera picture: which way the phone faced, and the picture's focal length as a share of its long side */
export interface Shot { jpg: Blob; q: THREE.Quaternion }

/** lay every picture onto the room, seen from the middle, and blend them into one */
export async function paint(room: RoomData, shots: Shot[], focal: number, eyeY: number, progress: (k: number) => void = () => {}): Promise<Photo | null> {
  if (!shots.length) return null;
  const eye: [number, number, number] = [0, eyeY, 0];
  const world = buildRoom3D(room).world, dist = distances(world, eye);
  const canvas = document.createElement('canvas');
  const r = new THREE.WebGLRenderer({ canvas, preserveDrawingBuffer: true, antialias: false });
  try {
    const W = Math.min(PANO_W, r.capabilities.maxTextureSize), H = (W * PANO_H) / PANO_W;
    r.setPixelRatio(1); r.setSize(W, H, false); r.autoClear = false; r.outputColorSpace = THREE.LinearSRGBColorSpace;
    const acc = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.RepeatWrapping });
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), scene = new THREE.Scene();
    const vertexShader = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';
    const add = new THREE.ShaderMaterial({ vertexShader, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation,
      uniforms: { pic: { value: null }, dist: { value: dist }, eye: { value: new THREE.Vector3(...eye) }, pos: { value: new THREE.Vector3() }, inv: { value: new THREE.Matrix3() }, f: { value: new THREE.Vector2() } },
      fragmentShader: `varying vec2 vUv; uniform sampler2D pic, dist; uniform vec3 eye, pos; uniform mat3 inv; uniform vec2 f;
        void main(){ float a = (vUv.x - .5) * 6.2831853, b = (vUv.y - .5) * 3.14159265; vec3 d = vec3(sin(a) * cos(b), sin(b), -cos(a) * cos(b));
          vec3 p = inv * (eye + d * texture2D(dist, vUv).r - pos); if (p.z > -.05) discard;
          vec2 q = f * p.xy / -p.z; vec2 e = 1. - abs(q); if (min(e.x, e.y) <= 0.) discard;
          float w = smoothstep(0., .5, e.x) * smoothstep(0., .5, e.y); w = w * w * w + 1e-4;
          gl_FragColor = vec4(texture2D(pic, q * .5 + .5).rgb * w, w); }` });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), add); quad.frustumCulled = false; scene.add(quad);
    r.setRenderTarget(acc); r.setClearColor(0, 0); r.clear();
    acc.texture.generateMipmaps = false;
    for (let i = 0; i < shots.length; i++) {
      const s = shots[i], img = new Image(), url = URL.createObjectURL(s.jpg);
      try { img.src = url; await img.decode(); } catch { continue; } finally { URL.revokeObjectURL(url); }
      const t = new THREE.Texture(img); t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
      const long = Math.max(img.width, img.height), U = add.uniforms;
      U.pic.value = t; U.pos.value.copy(camPos(s.q, eyeY)); U.inv.value.setFromMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(s.q.clone().invert()));
      U.f.value.set((focal * long * 2) / img.width, (focal * long * 2) / img.height);
      if (i === shots.length - 1) acc.texture.generateMipmaps = true;
      r.setRenderTarget(acc); r.render(scene, cam); t.dispose();
      progress((i + 1) / shots.length);
      await new Promise(f => setTimeout(f));
    }
    // places no picture reached borrow colour from their surroundings
    quad.material = new THREE.ShaderMaterial({ vertexShader, depthTest: false, uniforms: { acc: { value: acc.texture } },
      fragmentShader: `varying vec2 vUv; uniform sampler2D acc; void main(){ vec4 c = vec4(0.);
        for (int l = 0; l < 13; l++) { vec4 s = textureLod(acc, vUv, float(l)); float a = clamp(s.a * 400., 0., 1.); if (s.a > 0.) c += (1. - c.a) * a * vec4(s.rgb / s.a, 1.); }
        gl_FragColor = vec4(c.a > 0. ? c.rgb / c.a : vec3(.8), 1.); }` });
    r.setRenderTarget(null); r.render(scene, cam);
    const blob = await new Promise<Blob | null>(f => canvas.toBlob(f, 'image/jpeg', 0.8));
    acc.dispose(); dist.dispose();
    return blob ? { jpg: new Uint8Array(await blob.arrayBuffer()), eye } : null;
  } finally { r.dispose(); r.forceContextLoss(); }
}

/** works out the camera's zoom by checking how far the picture moves when the phone turns by a known amount,
 *  allowing for the small circle the camera travels as you turn */
export class FocalFinder {
  private cost: number[]; private n = 0; private prev: { q: THREE.Quaternion; g: Float32Array; w: number; h: number } | null = null;
  static F = Array.from({ length: 19 }, (_, i) => 0.55 + i * 0.05);
  constructor() { this.cost = FocalFinder.F.map(() => 0); }
  get pairs() { return this.n; }
  add(rgba: Uint8ClampedArray, w: number, h: number, q: THREE.Quaternion, plan: Plan, eye: number) {
    const g = new Float32Array(w * h); let m = 0;
    for (let i = 0; i < g.length; i++) { g[i] = rgba[i * 4] * 0.3 + rgba[i * 4 + 1] * 0.6 + rgba[i * 4 + 2] * 0.1; m += g[i]; }
    m /= g.length; for (let i = 0; i < g.length; i++) g[i] -= m;
    const now = { q: q.clone(), g, w, h }, p = this.prev, turn = p ? THREE.MathUtils.radToDeg(p.q.angleTo(q)) : 99;
    if (p && turn < 4) return;
    this.prev = now;
    if (!p || turn > 18 || p.w !== w || p.h !== h) return;
    const inv = q.clone().invert(), from = camPos(p.q, eye), to = camPos(q, eye), v = new THREE.Vector3(), long = Math.max(w, h), out: number[] = [];
    for (const F of FocalFinder.F) {
      const f = F * long; let s = 0, k = 0;
      for (let y = 2; y < h - 2; y += 3) for (let x = 2; x < w - 2; x += 3) {
        v.set((x + 0.5 - w / 2) / f, -(y + 0.5 - h / 2) / f, -1).normalize().applyQuaternion(p.q);
        v.multiplyScalar(hitRoom(from, v, plan.corners, plan.height)).add(from).sub(to).applyQuaternion(inv);
        const X = (v.x / -v.z) * f + w / 2 - 0.5, Y = -(v.y / -v.z) * f + h / 2 - 0.5;
        if (v.z > -0.1 || X < 0 || Y < 0 || X >= w - 1 || Y >= h - 1) continue;
        const i = Math.floor(X), j = Math.floor(Y), a = X - i, b = Y - j, B = now.g, o = j * w + i;
        s += Math.abs(p.g[y * w + x] - ((B[o] * (1 - a) + B[o + 1] * a) * (1 - b) + (B[o + w] * (1 - a) + B[o + w + 1] * a) * b)); k++;
      }
      if (k < 60) return;
      out.push(s / k);
    }
    const lo = Math.min(...out); if (lo < 1e-3) return;
    out.forEach((c, i) => { this.cost[i] += c / lo; }); this.n++;
  }
  /** null until it's sure */
  get focal(): number | null {
    if (this.n < 6) return null;
    const c = this.cost; let i = 0; for (let k = 1; k < c.length; k++) if (c[k] < c[i]) i = k;
    if (i === 0 || i === c.length - 1 || c[i] / this.n > 1.35) return null;
    const a = c[i - 1], b = c[i], d = c[i + 1], den = a - 2 * b + d;
    return FocalFinder.F[i] + (den > 0 ? ((a - d) / (2 * den)) * 0.05 : 0);
  }
}
