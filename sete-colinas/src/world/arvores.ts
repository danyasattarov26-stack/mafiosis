// The trees: jacarandas, street trees and olives baked from scans (real leaf clusters photographed onto cards on
// their own trunks), plus the umbrella pine and the date palm. Full detail near you, light copies beyond, wind in both.
import { smaller } from "../core/oneByOne";
import * as THREE from "three";
import type { Tree } from "./cityGen";
import { preset } from "../core/settings";
import { felled, ruin, runs } from "./ruin";

const KINDS = ["pine", "street", "palm", "jacaranda", "olive"] as const;
const SECTORS = 8;
type Lod = { geo: THREE.BufferGeometry };
const lib: { near: Lod; far: Lod; tiny: Lod; map: THREE.Texture; alpha: THREE.Texture }[] = [];
const time = { value: 0 };

/** for trees way down the street: one leaf card in three, grown to fill the gaps, on the thickest bits of trunk */
function thin(g: THREE.BufferGeometry): Lod {
  const P = g.attributes.position, U = g.attributes.uv, n = P.count; let leaf = 0; while (leaf < n && Math.max(U.getX(leaf), U.getY(leaf)) <= 0.505) leaf += 3;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), wood: { i: number; s: number }[] = []; for (let i = 0; i < leaf; i += 3) { a.fromBufferAttribute(P, i); b.fromBufferAttribute(P, i + 1).sub(a); c.fromBufferAttribute(P, i + 2).sub(a); wood.push({ i, s: b.cross(c).length() }); }
  wood.sort((p, q) => q.s - p.s); const keep: number[] = []; for (const w of wood.slice(0, 26)) keep.push(w.i, w.i + 1, w.i + 2); const first = keep.length, step = n - leaf > 700 ? 18 : n - leaf > 400 ? 12 : 6; for (let i = leaf; i + 5 < n; i += step) for (let k = 0; k < 6; k++) keep.push(i + k);
  const o = new THREE.BufferGeometry(); for (const name in g.attributes) { const s = g.attributes[name], k = s.itemSize, A = new Float32Array(keep.length * k); keep.forEach((v, i) => { for (let j = 0; j < k; j++) A[i * k + j] = s.getComponent(v, j); }); o.setAttribute(name, new THREE.BufferAttribute(A, k)); }
  const p = o.attributes.position, grow = step === 18 ? 1.65 : step === 12 ? 1.38 : 1; for (let i = first; i < keep.length; i += 6) { a.set(0, 0, 0); for (let k = 0; k < 6; k++) a.add(b.fromBufferAttribute(p, i + k)); a.multiplyScalar(1 / 6); for (let k = 0; k < 6; k++) { b.fromBufferAttribute(p, i + k).sub(a).multiplyScalar(grow).add(a); p.setXYZ(i + k, b.x, b.y, b.z); } }
  return { geo: o };
}

export async function loadArvores() {
  const base = `${import.meta.env.BASE_URL}models/arvores/`;
  const [idx, buf] = await Promise.all([fetch(`${base}arvores.json`).then((r) => r.json()), fetch(`${base}arvores.bin`).then((r) => r.arrayBuffer())]);
  const tl = new THREE.TextureLoader(), tex = new Map<string, Promise<THREE.Texture>>();
  const get = (n: string, srgb: boolean) => { let p = tex.get(n); if (!p) { p = tl.loadAsync(`${base}${n}.webp`).then((t) => { t.flipY = false; t.anisotropy = 4; smaller(t); if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; }); tex.set(n, p); } return p; };
  const geo = ([o, n]: [number, number]): Lod => {
    const g = new THREE.BufferGeometry(), c = new Uint8Array(buf, o + n * 13, n), rgb = new Uint8Array(n * 3);
    const p = new Int16Array(buf, o, n * 3), pos = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i++) { pos[i] = p[i] / 2000; rgb[i] = c[(i / 3) | 0]; }
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.BufferAttribute(new Int16Array(buf, o + n * 6, n * 2), 2, true));
    g.setAttribute("normal", new THREE.BufferAttribute(new Int8Array(buf, o + n * 10, n * 3), 3, true));
    g.setAttribute("color", new THREE.BufferAttribute(rgb, 3, true));
    return { geo: g };
  };
  for (const k of KINDS) { const e = idx[k]; lib.push({ near: geo(e.near), far: geo(e.far), tiny: thin(geo(e.far).geo), map: await get(e.tex, true), alpha: await get(`${e.tex}_a`, false) }); }
}

/** cards are lit as one round crown: no flipped backs, half-soft shade inside, and alpha that holds up far away */
function material(map: THREE.Texture, alpha: THREE.Texture) {
  const m = new THREE.MeshStandardMaterial({ map, alphaMap: alpha, alphaTest: 0.4, side: THREE.DoubleSide, vertexColors: true, roughness: 0.78 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = time;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nvarying float vLeaf; uniform float uTime;")
      .replace("#include <color_vertex>", "#include <color_vertex>\nvLeaf = step(0.505, max(uv.x, uv.y));\n#ifdef USE_INSTANCING_COLOR\nvColor.xyz = color.xyz * 1.27 * mix(vec3(1.0), instanceColor.xyz, vLeaf);\n#endif")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        #ifdef USE_INSTANCING
        { vec3 o = instanceMatrix[3].xyz; float g = 0.5 + 0.5 * sin(uTime * 0.31 + o.x * 0.012 + o.z * 0.009), b = position.y * position.y * 0.0011 * (0.4 + g);
          transformed.x += b * (0.8 + sin(uTime * 1.3 + o.x)); transformed.z += b * sin(uTime * 1.1 + o.z);
          float l = step(0.505, max(uv.x, uv.y)); transformed += l * (0.015 + 0.03 * g) * vec3(sin(uTime * 3.1 + position.x * 2.0 + position.y * 3.0), sin(uTime * 2.7 + position.z * 2.6), cos(uTime * 3.4 + position.z * 2.0 + o.x)); }
        #endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vLeaf;")
      .replace("#include <alphamap_fragment>", "{ vec2 q = vAlphaMapUv * 1024.0, dx = dFdx(q), dy = dFdy(q); float lod = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy)))); diffuseColor.a *= texture2D(alphaMap, vAlphaMapUv).g * (1.0 + lod * 0.28); }")
      .replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\nnormal = normalize(vNormal);")
      .replace("#include <lights_fragment_begin>", THREE.ShaderChunk.lights_fragment_begin.replace(/directLight\.color \*= \( directLight\.visible && receiveShadow \) \? (getShadow\( directionalShadowMap[^:]*) : 1\.0;/, "directLight.color *= ( directLight.visible && receiveShadow ) ? mix(1.0, $1, mix(1.0, 0.5, vLeaf)) : 1.0;"))
      // the sun coming through the leaves
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n#if NUM_DIR_LIGHTS > 0\n{ float back = pow(max(0.0, dot(normalize(vViewPosition), -directionalLights[0].direction)), 3.0); totalEmissiveRadiance += vLeaf * diffuseColor.rgb * directionalLights[0].color * back * 0.10; }\n#endif");
  };
  return m;
}

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), C = new THREE.Color(), AX = new THREE.Vector3(), TQ = new THREE.Quaternion();
/** how well each kind stands up to a flood */
const HOLD = [0.45, 0.5, 0.72, 0.4, 0.55];
export class Arvores {
  private near: THREE.InstancedMesh[] = [];
  /** beyond the near ring: kind × (light, lightest) × compass slice, so what's behind you isn't drawn */
  private far: { m: THREE.InstancedMesh; n: number; box: THREE.Box3 }[][] = [];
  private list: Tree[] = []; private ax = 1e9; private az = 0; private mats: THREE.Material[] = [];
  private R = preset().quality === "low" ? 26 : preset().quality === "medium" ? 60 : 76; private R2 = preset().quality === "low" ? 120 : preset().quality === "medium" ? 190 : 280;
  constructor(private scene: THREE.Scene, private shadows: boolean) {
    lib.forEach((l, i) => {
      this.mats.push(material(l.map, l.alpha)); this.near.push(this.mk(l.near.geo, i, 900, shadows));
      this.far.push(Array.from({ length: SECTORS * 2 }, (_, s) => ({ m: this.mk(s < SECTORS ? l.far.geo : l.tiny.geo, i, 64, false), n: 0, box: new THREE.Box3() })));
    });
  }
  private mk(g: THREE.BufferGeometry, kind: number, cap: number, cast: boolean) {
    const m = new THREE.InstancedMesh(g, this.mats[kind], cap); m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3); m.count = 0; m.frustumCulled = cast ? false : true; m.matrixAutoUpdate = false; m.castShadow = cast; m.receiveShadow = this.shadows; m.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9); this.scene.add(m); return m;
  }
  private rv = 0; private falling = false; private wait = 0;
  set(list: Tree[]) { this.list = list; this.ax = 1e9; }
  /** moves the detailed ring along with you */
  update(dt: number, x: number, z: number) {
    time.value += dt;
    this.wait -= dt; const more = this.rv !== ruin.v || this.falling;
    if (!lib.length || (Math.hypot(x - this.ax, z - this.az) < 10 && !(more && this.wait <= 0))) return;
    this.ax = x; this.az = z; this.rv = ruin.v; this.falling = false; this.wait = 0.06;
    const n = [0, 0, 0, 0, 0], N2 = this.R * this.R, F2 = this.R2 * this.R2; for (const k of this.far) for (const s of k) { s.n = 0; s.box.makeEmpty(); }
    for (const t of this.list) {
      const h = (t.rot * 7.31) % 1;
      // jacarandas among the street trees, olives among the pines
      const k = t.type === 0 ? (h < 0.24 ? 4 : 0) : t.type === 1 ? (h < 0.3 ? 3 : 1) : 2;
      const dx = t.x - x, dz = t.z - z, d2 = dx * dx + dz * dz; let m: THREE.InstancedMesh, i: number;
      if (d2 < N2 && n[k] < 900) { m = this.near[k]; i = n[k]++; }
      else {
        const s = this.far[k][(d2 < F2 ? 0 : SECTORS) + Math.min(SECTORS - 1, Math.floor(((Math.atan2(dx, dz) + Math.PI) / (Math.PI * 2)) * SECTORS))]; i = s.n++; s.box.expandByPoint(P.set(t.x, t.y, t.z));
        const cap = s.m.instanceMatrix.count; if (i >= cap) { const o = s.m, b = this.mk(o.geometry, k, cap * 2, false); (b.instanceMatrix.array as Float32Array).set(o.instanceMatrix.array); (b.instanceColor!.array as Float32Array).set(o.instanceColor!.array); this.scene.remove(o); o.dispose(); s.m = b; }
        m = s.m;
      }
      Q.setFromAxisAngle(Y, t.rot); let sunk = 0.15;
      if (ruin.on && t.y < 11) { // torn half out of the ground and laid down the way the water ran
        const f = felled(t.x, t.z, HOLD[k], 1.6 + t.s); if (f > 0) { if (f < 1 && d2 < 40000) this.falling = true; const [a, b] = runs(t.x, t.z), o = (h - 0.5) * 0.9, c = Math.cos(o), s = Math.sin(o); Q.premultiply(TQ.setFromAxisAngle(AX.set(b * c + a * s, 0, -a * c + b * s).normalize(), f * (1.34 + h * 0.16))); sunk -= f * 0.35 * t.s; }
      }
      M.compose(P.set(t.x, t.y - sunk, t.z), Q, S.set(t.s, t.s * (0.92 + h * 0.2), t.s));
      m.setMatrixAt(i, M);
      const v = 0.86 + ((h * 13.7) % 1) * 0.28;
      if (k === 0) C.setRGB(0.6 * v, 0.72 * v, 0.42 * v); else if (k === 1) C.setRGB(0.86 * v, 0.95 * v, 0.7 * v);
      else if (k === 3) { if (t.rot > 3.4) C.setRGB(1.12 * v, 0.72 * v, 1.9 * v); else C.setRGB(0.8 * v, 0.95 * v, 0.72 * v); } // some in lilac bloom
      else C.setRGB(v, v, v);
      m.setColorAt(i, C);
    }
    this.near.forEach((m, k) => { m.count = n[k]; m.visible = n[k] > 0; m.instanceMatrix.needsUpdate = true; m.instanceColor!.needsUpdate = true; });
    for (const k of this.far) for (const s of k) { s.m.count = s.n; s.m.visible = s.n > 0; if (!s.n) continue; s.box.getBoundingSphere(s.m.boundingSphere!); s.m.boundingSphere!.radius += 18; s.m.instanceMatrix.needsUpdate = true; s.m.instanceColor!.needsUpdate = true; }
  }
}
