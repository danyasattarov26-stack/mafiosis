// The trees: jacarandas, street trees and olives baked from scans (real leaf clusters photographed onto cards on
// their own trunks), plus the umbrella pine and the date palm. Full detail near you, light copies beyond, wind in both.
import * as THREE from "three";
import type { Tree } from "./cityGen";
import { preset } from "../core/settings";

const KINDS = ["pine", "street", "palm", "jacaranda", "olive"] as const;
const CAP = [16000, 20000, 6000, 8000, 6000];
type Lod = { geo: THREE.BufferGeometry };
const lib: { near: Lod; far: Lod; map: THREE.Texture; alpha: THREE.Texture }[] = [];
const time = { value: 0 };

export async function loadArvores() {
  const base = `${import.meta.env.BASE_URL}models/arvores/`;
  const [idx, buf] = await Promise.all([fetch(`${base}arvores.json`).then((r) => r.json()), fetch(`${base}arvores.bin`).then((r) => r.arrayBuffer())]);
  const tl = new THREE.TextureLoader(), tex = new Map<string, Promise<THREE.Texture>>();
  const get = (n: string, srgb: boolean) => { let p = tex.get(n); if (!p) { p = tl.loadAsync(`${base}${n}.webp`).then((t) => { t.flipY = false; t.anisotropy = 4; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; }); tex.set(n, p); } return p; };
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
  for (const k of KINDS) { const e = idx[k]; lib.push({ near: geo(e.near), far: geo(e.far), map: await get(e.tex, true), alpha: await get(`${e.tex}_a`, false) }); }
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

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), C = new THREE.Color();
export class Arvores {
  private near: THREE.InstancedMesh[] = []; private far: THREE.InstancedMesh[] = [];
  private list: Tree[] = []; private ax = 1e9; private az = 0;
  private R = preset().quality === "low" ? 26 : preset().quality === "medium" ? 48 : 75;
  constructor(scene: THREE.Scene, shadows: boolean) {
    lib.forEach((l, i) => {
      const mat = material(l.map, l.alpha);
      const mk = (g: THREE.BufferGeometry, cap: number) => { const m = new THREE.InstancedMesh(g, mat, cap); m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3); m.count = 0; m.frustumCulled = false; m.matrixAutoUpdate = false; m.castShadow = shadows; m.receiveShadow = shadows; scene.add(m); return m; };
      this.near.push(mk(l.near.geo, 900)); this.far.push(mk(l.far.geo, CAP[i]));
    });
  }
  set(list: Tree[]) { this.list = list; this.ax = 1e9; }
  /** moves the detailed ring along with you */
  update(dt: number, x: number, z: number) {
    time.value += dt;
    if (!lib.length || Math.hypot(x - this.ax, z - this.az) < 10) return;
    this.ax = x; this.az = z;
    const n = [0, 0, 0, 0, 0], f = [0, 0, 0, 0, 0], R2 = this.R * this.R;
    for (const t of this.list) {
      const h = (t.rot * 7.31) % 1;
      // jacarandas among the street trees, olives among the pines
      const k = t.type === 0 ? (h < 0.24 ? 4 : 0) : t.type === 1 ? (h < 0.3 ? 3 : 1) : 2;
      const near = (t.x - x) ** 2 + (t.z - z) ** 2 < R2 && n[k] < 900, m = near ? this.near[k] : this.far[k], i = near ? n[k]++ : f[k]++;
      if (!near && i >= CAP[k]) continue;
      Q.setFromAxisAngle(Y, t.rot);
      M.compose(P.set(t.x, t.y - 0.15, t.z), Q, S.set(t.s, t.s * (0.92 + h * 0.2), t.s));
      m.setMatrixAt(i, M);
      const v = 0.86 + ((h * 13.7) % 1) * 0.28;
      if (k === 0) C.setRGB(0.6 * v, 0.72 * v, 0.42 * v); else if (k === 1) C.setRGB(0.86 * v, 0.95 * v, 0.7 * v);
      else if (k === 3) { if (t.rot > 3.4) C.setRGB(1.12 * v, 0.72 * v, 1.9 * v); else C.setRGB(0.8 * v, 0.95 * v, 0.72 * v); } // some in lilac bloom
      else C.setRGB(v, v, v);
      m.setColorAt(i, C);
    }
    this.near.forEach((m, k) => { m.count = n[k]; m.instanceMatrix.needsUpdate = true; m.instanceColor!.needsUpdate = true; });
    this.far.forEach((m, k) => { m.count = Math.min(f[k], CAP[k]); m.instanceMatrix.needsUpdate = true; m.instanceColor!.needsUpdate = true; });
  }
}
