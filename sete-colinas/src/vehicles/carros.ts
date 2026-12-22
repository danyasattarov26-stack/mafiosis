// The realistic cars: bodies split into the parts that move, light up or break off, and one shared set of
// materials (every car uses the same tyres, interiors and lamps, so traffic draws in a few batches).
// Nose +z, left +x, y 0 = the road.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { IS_TOUCH } from "../config";
import { gltf, ktx2, trim } from "../core/gltf";
import { preset } from "../core/settings";

interface MatDef { color: number[]; metal: number; rough: number; alpha: string; map?: string; mr?: string; ao?: string; aoUv: number; mrUv: number; normal?: string; paint: boolean }
interface Info { size: [number, number, number]; r: number; wheels: number }
let defs: { mats: Record<string, MatDef>; info: Record<string, Info> } | null = null;
const mats = new Map<string, THREE.MeshStandardMaterial>(), texs = new Map<string, Promise<THREE.Texture>>(), models = new Map<string, THREE.Object3D>();
const BASE = import.meta.env.BASE_URL + "models/carros/";
export const carroInfo = (k: string) => defs?.info[k];
export const carroLoaded = (k: string) => models.has(k);
/** all wheels share this: spins and steers are set on the nodes */
export const WHEEL_NODES = ["wheel_FL", "wheel_FR", "wheel_RL", "wheel_RR"] as const;
/** parts that can come off in a crash */
export const LOOSE = ["hood", "bumperF", "bumperR"] as const;

function tex(id: string | undefined | null, srgb: boolean, uv = 0) {
  if (!id) return Promise.resolve(null);
  let p = texs.get(id);
  if (!p) texs.set(id, (p = ktx2.loadAsync(BASE + "tex/" + id + ".ktx2").then((t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; trim(t, preset().quality === "low" ? 1 : 0); if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; })));
  return p.then((t) => { t.channel = uv; return t; });
}
async function material(name: string) {
  const d = defs!.mats[name] ?? { color: [0.5, 0.5, 0.5, 1], metal: 0, rough: 0.6, alpha: "OPAQUE", aoUv: 0, mrUv: 0, paint: false };
  const fine = preset().quality === "high", low = preset().quality === "low";
  const [map, mr, normal] = await Promise.all([tex(d.map, true), low && !isPaint(name) ? null : tex(d.mr, false, d.mrUv), low ? null : tex(d.normal, false)]);
  const M = isPaint(name) && fine ? new THREE.MeshPhysicalMaterial({ clearcoat: 1, clearcoatRoughness: 0.04 }) : new THREE.MeshStandardMaterial();
  M.name = name; M.color.setRGB(d.color[0], d.color[1], d.color[2]);
  M.map = map; M.roughnessMap = M.metalnessMap = mr; M.normalMap = normal;
  M.aoMap = d.ao ? await tex(d.ao, false, d.aoUv) : null;
  M.metalness = low ? Math.min(0.3, d.metal) : isPaint(name) ? 0.55 : d.metal; M.roughness = isPaint(name) ? 0.42 : Math.max(0.05, d.rough);
  if (d.alpha === "BLEND" || /glass$/i.test(name) || /Transp/.test(name)) { M.transparent = true; M.depthWrite = false; if (!map) M.opacity = Math.max(0.35, d.color[3]); M.color.multiplyScalar(0.35); M.metalness = 0; M.roughness = 0.04; M.envMapIntensity = 1.6; }
  mats.set(name, M);
}

// ---------------------------------------------------------------- liveries: painted on by position, in metres
/** taxi: black under a green roof. police: white, blue band, POLÍCIA on the sides. ambulance: yellow, blue band. */
export type Livery = "taxi" | "police" | "ambulance";
const LIV: Record<Livery, { base: string; shift?: number; draw: (g: CanvasRenderingContext2D, W: number, H: number, px: number) => void }> = {
  taxi: { base: "#0a0b0d", draw: (g, W, H, px) => { g.fillStyle = "#1c7a45"; g.fillRect(0, 0, W, H - 1.12 * px); } },
  police: { base: "#eceef0", draw: (g, W, H, px) => {
    g.fillStyle = "#123f9c"; g.fillRect(0, H - 0.8 * px, W, 0.24 * px); g.fillStyle = "#d8232a"; g.fillRect(0, H - 0.54 * px, W, 0.035 * px);
    g.fillStyle = "#fff"; g.font = `bold ${0.19 * px}px Arial, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("POLÍCIA", W * 0.5, H - 0.675 * px); } },
  ambulance: { base: "#f3c613", shift: 0.75, draw: (g, W, H, px) => {
    g.fillStyle = "#123f9c"; g.fillRect(0, H - 1.05 * px, W, 0.16 * px); g.fillStyle = "#d8232a"; g.fillRect(0, H - 0.84 * px, W, 0.07 * px);
    g.fillStyle = "#123f9c"; g.font = `bold ${0.3 * px}px Arial, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("AMBULÂNCIA", W * 0.5, H - 1.42 * px); } },
};
const LEN = 6, TALL = 3;
function withLivery(src: THREE.MeshStandardMaterial, l: Livery) {
  const M = src.clone(), px = IS_TOUCH ? 170 : 340, c = document.createElement("canvas"); c.width = LEN * px; c.height = TALL * px;
  const g = c.getContext("2d")!; g.fillStyle = LIV[l].base; g.fillRect(0, 0, c.width, c.height); LIV[l].draw(g, c.width, c.height, px);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  M.map = null; M.color.set(0xffffff);
  M.onBeforeCompile = (sh) => {
    sh.uniforms.uLiv = { value: t };
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vLp;").replace("#include <begin_vertex>", `#include <begin_vertex>
      vLp = position;`);
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nuniform sampler2D uLiv; varying vec3 vLp;")
      .replace("#include <map_fragment>", `{ // read left to right on both sides of the car
        float s = vLp.x > 0.0 ? -1.0 : 1.0; diffuseColor.rgb *= texture2D(uLiv, vec2(0.5 + s * (vLp.z + ${(LIV[l].shift ?? 0).toFixed(2)}) / ${LEN}.0, vLp.y / ${TALL}.0)).rgb; }`);
  };
  M.customProgramCacheKey = () => "livery" + M.type + (LIV[l].shift ?? 0);
  return M;
}
const liveried = new Map<string, THREE.MeshStandardMaterial>();
const livery = (src: THREE.MeshStandardMaterial, l: Livery) => { let m = liveried.get(src.name + l); if (!m) { m = withLivery(src, l); m.name = src.name; liveried.set(src.name + l, m); } return m; };

const isPaint = (name: string) => !!defs?.mats[name]?.paint || /\d_Body$/.test(name);
const pending = new Map<string, Promise<void>>();
export function loadCarro(key: string): Promise<void> {
  let p = pending.get(key);
  if (!p) pending.set(key, (p = (async () => {
    defs ??= await fetch(BASE + "mats.json").then((r) => r.json());
    const g = (await gltf.loadAsync(`models/carros/${key}.glb`)).scene, names = new Set<string>();
    g.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) names.add((m.material as THREE.Material).name); });
    await Promise.all([...names].filter((n) => !mats.has(n)).map(material));
    g.traverse((o) => {
      const m = o as THREE.Mesh; if (!m.isMesh) return;
      m.material = mats.get((m.material as THREE.Material).name)!;
      const t = (m.material as THREE.Material).transparent; m.castShadow = !t; m.receiveShadow = true; if (t) m.renderOrder = 2;
    });
    models.set(key, g);
  })().catch((e) => { console.warn("[carros] could not load", key, e); })));
  return p;
}
export const loadCarros = (keys: readonly string[]) => Promise.all([...new Set(keys)].map(loadCarro));

export interface CarroModel { root: THREE.Object3D; paint: THREE.MeshStandardMaterial | null; brake: THREE.MeshStandardMaterial | null; head: THREE.MeshStandardMaterial | null }
/** a car of its own (its paint and lamps are its own too), or null if the model isn't there */
export function makeCarro(key: string, paint: number, liv?: Livery): CarroModel | null {
  const src = models.get(key); if (!src) return null;
  const root = src.clone(true), own: CarroModel = { root, paint: null, brake: null, head: null };
  const lamp = (part: string, col: number) => {
    let M: THREE.MeshStandardMaterial | null = null;
    root.getObjectByName(part)?.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; const b = m.material as THREE.MeshStandardMaterial; M ??= b.clone(); M.emissive = new THREE.Color(col); M.emissiveMap = M.map; M.emissiveIntensity = 0; m.material = M; });
    return M;
  };
  own.brake = lamp("brake", 0xff2010); own.head = lamp("head", 0xfff4dd);
  root.traverse((o) => {
    const m = o as THREE.Mesh; if (!m.isMesh || !isPaint((m.material as THREE.Material).name)) return;
    if (!own.paint) { own.paint = liv ? livery(m.material as THREE.MeshStandardMaterial, liv) : (m.material as THREE.MeshStandardMaterial).clone(); if (!liv) own.paint.color.setHex(paint); }
    m.material = own.paint;
  });
  return own;
}

/** the geometry of a car merged per material, for batching: [material, geometry, wheel hub or null] */
export function carroGeometry(key: string, spinWheels: boolean, liv?: Livery) {
  const src = models.get(key); if (!src) return null;
  src.updateMatrixWorld(true);
  const fixed = new Map<THREE.Material, THREE.BufferGeometry[]>(), out: { mat: THREE.MeshStandardMaterial; geo: THREE.BufferGeometry; hub: THREE.Vector3 | null; paint: boolean }[] = [];
  const plain = (g: THREE.BufferGeometry) => { // batches want the same attributes everywhere, as plain floats
    const r = new THREE.BufferGeometry();
    for (const [n, k] of [["position", 3], ["normal", 3], ["uv", 2], ["uv1", 2]] as const) {
      const a = g.attributes[n], c = g.attributes.position.count, f = new Float32Array(c * k);
      if (a) for (let i = 0; i < c; i++) for (let j = 0; j < k; j++) f[i * k + j] = a.getComponent(i, j);
      r.setAttribute(n, new THREE.BufferAttribute(f, k));
    }
    r.setIndex([...g.index!.array]); return r;
  };
  src.traverse((o) => {
    const m = o as THREE.Mesh; if (!m.isMesh) return;
    const mat = m.material as THREE.MeshStandardMaterial, g = plain(m.geometry);
    let w: THREE.Object3D | null = m; while (w && !/^wheel_/.test(w.name)) w = w.parent;
    if (w && spinWheels) out.push({ mat, geo: g, hub: w.position.clone(), paint: false });
    else { g.applyMatrix4(m.matrixWorld); const l = fixed.get(mat); l ? l.push(g) : fixed.set(mat, [g]); }
  });
  for (const [mat, l] of fixed) out.push({ mat: liv && isPaint(mat.name) ? livery(mat as THREE.MeshStandardMaterial, liv) : (mat as THREE.MeshStandardMaterial), geo: l.length > 1 ? mergeGeometries(l)! : l[0], hub: null, paint: !liv && isPaint(mat.name) });
  return out;
}
