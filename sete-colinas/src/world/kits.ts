// Catalogue of Patch models used to build the city: buildings, landmarks and street props.
// Each model is baked into one geometry and drawn through one BatchedMesh per kit (one texture atlas each).
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { DistrictId } from "./layout";

export type Group = "kaykit" | "modular" | "commercial" | "suburban" | "poly" | "castle" | "roads" | "town" | "metro" | "cars";

export interface ModelDef {
  key: string; file: string; group: Group;
  /** target height in metres (uniform scale), or `scale` */
  height?: number; scale?: number;
  /** recolour: tint light walls per instance */
  tint?: boolean;
}

export const CAR_SCALE = 1.25;
const M = (key: string, file: string, group: Group, height?: number, tint = true, scale?: number): ModelDef => ({ key, file, group, height, tint, scale });

export const MODELS: ModelDef[] = [
  // KayKit City Builder: colourful row buildings with shop awnings (Baixa, Bairro Alto)
  ...["A", "B", "C", "D", "E", "F", "G", "H"].map((l, i) => M(`kk${l}`, `kaykit/building_${l}.glb`, "kaykit", [9, 10, 15, 15, 13, 13, 15, 16][i], false)),
  // Kenney modular sample buildings: narrow pastel towers and gabled houses (Alfama, Baixa)
  M("mhA", "modular/building-sample-house-a.glb", "modular", 9), M("mhB", "modular/building-sample-house-b.glb", "modular", 10), M("mhC", "modular/building-sample-house-c.glb", "modular", 10),
  M("mtA", "modular/building-sample-tower-a.glb", "modular", 15), M("mtB", "modular/building-sample-tower-b.glb", "modular", 13),
  M("mtC", "modular/building-sample-tower-c.glb", "modular", 18), M("mtD", "modular/building-sample-tower-d.glb", "modular", 20),
  // Kenney commercial: offices and apartments (Avenidas, Alcântara, south bank), skyscrapers (Parque das Nações)
  ...["a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l", "m", "n"].map((l, i) => M(`co${l}`, `commercial/building-${l}.glb`, "commercial", [14, 15, 12, 12, 11, 19, 19, 15, 16, 17, 14, 22, 30, 28][i])),
  ...["a", "b", "c", "d", "e"].map((l, i) => M(`sk${l}`, `commercial/building-skyscraper-${l}.glb`, "commercial", [55, 80, 62, 95, 70][i])),
  // Kenney suburban: villas and houses (Belém, Restelo, Cascais, south bank) – green roofs become terracotta
  ..."abcdefghijklmnopqrstu".split("").map((l) => M(`su${l}`, `suburban/building-type-${l}.glb`, "suburban", 8)),
  // Polyfork: apartment blocks, churches, kiosks, fountains, airport
  M("pPrewar", "poly/prewar-apartment-house-1081a6.glb", "poly", 30, false), M("pBlock", "poly/apartment-block-6445af.glb", "poly", 11, false),
  M("pSlab", "poly/slab-apartment-block-1b02a2.glb", "poly", 32, false), M("pPostwar", "poly/postwar-apartment-slab-cee5f9.glb", "poly", 45, false),
  M("pTownhouse", "poly/townhouse-row-unit-b9544b.glb", "poly", 9, false), M("pBrown", "poly/brownstone-row-house-1b84fd.glb", "poly", 16, false),
  M("pChurch", "poly/parish-church-543cf8.glb", "poly", 22, false), M("pBrickChurch", "poly/brick-church-322885.glb", "poly", 20, false),
  M("pLighthouse", "poly/old-lighthouse-48ca6c.glb", "poly", 22, false), M("pFountain", "poly/plaza-fountain-5a5f6e.glb", "poly", 3.2, false),
  M("pCafe", "poly/beach-cafe-kiosk-9e8f6d.glb", "poly", 3.6, false), M("pCoffee", "poly/coffee-kiosk-406d3e.glb", "poly", 3.3, false),
  M("pIce", "poly/ice-cream-kiosk-on-40a568.glb", "poly", 2.9, false), M("pGate", "poly/castle-gatehouse-4ed5c6.glb", "poly", 11, false),
  M("pArch", "poly/arched-passage-56393e.glb", "poly", 5, false),
  M("aTowerBig", "airport/control-tower-c95a65.glb", "poly", 46, false), M("aTowerSmall", "airport/airfield-control-tower-ab8d3e.glb", "poly", 10, false),
  M("aHangar", "airport/vehicle-depot-hangar-6adb80.glb", "poly", 16, false), M("aHangar2", "airport/shuttle-hangar-8ff9a3.glb", "poly", 11, false),
  M("aWindsock", "airport/windsock-d5df79.glb", "poly", 6.3, false), M("aWidebody", "airport/widebody-airliner-ae0a5a.glb", "poly", undefined, false, 1),
  M("aTwin", "airport/twin-engine-piston-light-f417c7.glb", "poly", undefined, false, 1), M("aGuard", "airport/runway-guard-light-5a6541.glb", "poly", undefined, false, 1),
  M("aLiner", "planes/narrow-body-airliner-619183.glb", "poly", undefined, false, 1),
  // Kenney castle kit (Castelo de São Jorge)
  M("cWall", "castle/wall.glb", "castle", undefined, false, 4), M("cCorner", "castle/wall-corner.glb", "castle", undefined, false, 4),
  M("cTower", "castle/tower-square.glb", "castle", undefined, false, 4), M("cTowerTop", "castle/tower-square-top-color.glb", "castle", undefined, false, 4),
  M("cHexBase", "castle/tower-hexagon-base.glb", "castle", undefined, false, 4), M("cHexMid", "castle/tower-hexagon-mid.glb", "castle", undefined, false, 4),
  M("cHexTop", "castle/tower-hexagon-top.glb", "castle", undefined, false, 4), M("cGate", "castle/gate.glb", "castle", undefined, false, 4),
  M("cFlag", "castle/flag.glb", "castle", undefined, false, 4), M("cDoor", "castle/wall-doorway.glb", "castle", undefined, false, 4),
  // Kenney roads kit: traffic lights, street lights, signs
  M("rLight", "roads/traffic-light.glb", "roads", 4.6, false), M("rLamp", "roads/light-curved.glb", "roads", 6.5, false),
  M("rLamp2", "roads/light-square-double.glb", "roads", 7, false), M("rStop", "roads/road-sign-stop.glb", "roads", 2.4, false),
  M("rSign", "roads/road-sign-street.glb", "roads", 2.6, false), M("rHwy", "roads/sign-highway-wide.glb", "roads", 7, false),
  M("rCone", "roads/construction-cone.glb", "roads", 0.7, false), M("rBarrier", "roads/construction-barrier.glb", "roads", 1.1, false),
  M("rDumpster", "roads/dumpster.glb", "roads", 1.5, false), M("rPillar", "roads/bridge-pillar-wide.glb", "roads", undefined, false, 1),
  // KayKit props
  M("kBench", "kaykit/bench.glb", "kaykit", 0.9, false), M("kHydrant", "kaykit/firehydrant.glb", "kaykit", 0.8, false),
  M("kTrash", "kaykit/trash_A.glb", "kaykit", 1.0, false), M("kBush", "kaykit/bush.glb", "kaykit", 1.2, false),
  // Kenney fantasy town: market stalls, lanterns, banners for the Alfama festas
  M("tStallR", "town/stall-red.glb", "town", 3, false), M("tStallG", "town/stall-green.glb", "town", 3, false),
  M("tLantern", "town/lantern.glb", "town", 2.6, false), M("tBanner", "town/banner-red.glb", "town", 3, false),
  M("tFountain", "town/fountain-round-detail.glb", "town", 2, false),
  // Kenney train kit (metro) and car kit (traffic), already real-size from Patch
  M("metroA", "metro/train-electric-subway-a.glb", "metro", undefined, false, 0.85), M("metroC", "metro/train-electric-subway-c.glb", "metro", undefined, false, 0.85),
  ...["sedan", "hatchback-sports", "taxi", "police", "van", "suv"].map((f) => M(`car_${f}`, `cars/${f}.glb`, "cars", undefined, false, CAR_SCALE)),
  M("car_truck", "cars/truck.glb", "cars", undefined, false, CAR_SCALE * 1.45), M("car_delivery", "cars/delivery.glb", "cars", undefined, false, CAR_SCALE * 1.3),
  M("car_garbage-truck", "cars/garbage-truck.glb", "cars", undefined, false, CAR_SCALE * 1.5), M("car_ambulance", "cars/ambulance.glb", "cars", undefined, false, CAR_SCALE * 1.2),
  M("car_race", "cars/race.glb", "cars", undefined, false, CAR_SCALE * 1.15), M("car_race-future", "cars/race-future.glb", "cars", undefined, false, CAR_SCALE * 1.15),
  M("trBike", "bikes/touring-motorcycle-3b1ad3.glb", "poly", undefined, false, 1),
];
export const MODEL_BY_KEY = new Map(MODELS.map((m) => [m.key, m]));

/** Building pools per district: [model keys, chance weight]. */
export const POOLS: Partial<Record<DistrictId, string[]>> = {
  baixa: ["kkC", "kkD", "kkE", "kkF", "kkG", "kkH", "mtA", "mtB", "mtC", "mtD", "coa", "cob", "coi", "cok"],
  alfama: ["mhA", "mhB", "mhC", "mtA", "mtB", "mtC", "pTownhouse", "suk", "sur", "kkC"],
  bairro: ["kkC", "kkD", "kkF", "kkG", "kkH", "mtA", "mtC", "mtD", "pBrown", "pTownhouse", "coa", "coc"],
  alcantara: ["coa", "cob", "coc", "cod", "coh", "coi", "kkE", "kkF", "pBlock", "pBrown", "mtD"],
  avenidas: ["coe", "cof", "cog", "coh", "coi", "coj", "cok", "col", "com", "pPrewar", "pSlab", "pBlock"],
  nacoes: ["ska", "skb", "skc", "skd", "ske", "com", "con", "pPostwar", "pSlab"],
  belem: ["sua", "sub", "suc", "sud", "sue", "suf", "sug", "suh", "sui", "suj", "mhA", "mhB"],
  cascais: ["sua", "sub", "suc", "sud", "sue", "suf", "sug", "suh", "sui", "suj", "sul", "sum", "sun", "suo", "sup", "suq", "sus", "sut", "suu"],
  south: ["coa", "cob", "cof", "cog", "coj", "col", "pSlab", "pPostwar", "pBlock", "sua", "suc", "sue"],
};

/** Lisbon façade colours (multiplied into light wall texels). */
export const FACADE_TINTS: Partial<Record<DistrictId, number[]>> = {
  baixa: [0xf6d67a, 0xf2e3b0, 0xf0c2a8, 0xfaf3e6, 0xe9b98d, 0xe8d29a],
  alfama: [0xf6c35a, 0xf3a07c, 0xfaf3e6, 0xa9cfe2, 0xf0bfc2, 0xc9e0b4, 0xf7b46d, 0xe7d3f0],
  bairro: [0xf0c2a8, 0xfaf3e6, 0xf6d67a, 0xb3c9e6, 0xe9b4c8, 0xd2e6c4],
  alcantara: [0xf2e3b0, 0xfaf3e6, 0xf0c2a8, 0xd9e6ef, 0xe9d3b0],
  avenidas: [0xffffff, 0xf3ecdc, 0xe9e1cf, 0xf6e7c4, 0xe6e9ee],
  nacoes: [0xffffff, 0xe8f2f8, 0xf0f0f0],
  belem: [0xffffff, 0xfbf3dc, 0xf6ead0],
  cascais: [0xffffff, 0xfdf8ee, 0xf8eccd],
  south: [0xffffff, 0xf3ecdc, 0xf2e3b0, 0xf0c2a8],
};

export interface Prepared {
  def: ModelDef;
  geometry: THREE.BufferGeometry; // scaled, base at y=0, centred on x/z
  size: THREE.Vector3;
  avgColor: THREE.Color;
  batchGeomId: number;
}
export const prepared = new Map<string, Prepared>();
export const groupMaterial = new Map<Group, THREE.Material>();
const groupTexture = new Map<Group, THREE.Texture>();

const loader = new GLTFLoader().setPath(import.meta.env.BASE_URL).setMeshoptDecoder(MeshoptDecoder);

export async function loadKits(onProgress?: (f: number) => void) {
  let done = 0;
  await Promise.all(MODELS.map(async (def) => {
    try {
      const g = await loader.loadAsync(`models/${def.file}`);
      prepare(def, g.scene);
    } catch (e) {
      console.warn("[kits] could not load", def.file, e);
    }
    onProgress?.(++done / MODELS.length);
  }));
}

function prepare(def: ModelDef, scene: THREE.Object3D) {
  scene.updateMatrixWorld(true);
  const parts: THREE.BufferGeometry[] = [];
  const textured = def.group !== "poly";
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    const mat = mats[0] as THREE.MeshStandardMaterial;
    let g = m.geometry.clone();
    // de-quantize: every attribute as plain float32 so kits merge into one batch
    for (const k of Object.keys(g.attributes)) {
      const a = g.attributes[k] as THREE.BufferAttribute;
      const f = new Float32Array(a.count * a.itemSize);
      for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) f[i * a.itemSize + c] = a.getComponent(i, c);
      g.setAttribute(k, new THREE.BufferAttribute(f, a.itemSize));
    }
    g.applyMatrix4(m.matrixWorld);
    if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
    const n = g.attributes.position.count;
    if (!g.attributes.normal) g.computeVertexNormals();
    if (textured) {
      if (mat.map && !groupTexture.has(def.group)) groupTexture.set(def.group, mat.map);
      if (!g.attributes.uv) g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(n * 2), 2));
      for (const k of Object.keys(g.attributes)) if (!["position", "normal", "uv"].includes(k)) g.deleteAttribute(k);
    } else {
      const c = mat.color ?? new THREE.Color(1, 1, 1);
      const col = new Float32Array(n * 3);
      const vc = g.attributes.color;
      for (let i = 0; i < n; i++) {
        col[i * 3] = c.r * (vc ? vc.getX(i) : 1); col[i * 3 + 1] = c.g * (vc ? vc.getY(i) : 1); col[i * 3 + 2] = c.b * (vc ? vc.getZ(i) : 1);
      }
      for (const k of Object.keys(g.attributes)) if (!["position", "normal"].includes(k)) g.deleteAttribute(k);
      g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    }
    parts.push(g);
  });
  if (!parts.length) return;
  const geo = parts.length === 1 ? parts[0] : mergeGeometries(parts, false);
  if (!geo) { console.warn("[kits] merge failed", def.key); return; }
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  const size = bb.getSize(new THREE.Vector3());
  const s = def.scale ?? (def.height ? def.height / size.y : 1);
  const cx = (bb.min.x + bb.max.x) / 2, cz = (bb.min.z + bb.max.z) / 2;
  geo.translate(-cx, -bb.min.y, -cz);
  geo.scale(s, s, s);
  geo.computeBoundingBox(); geo.computeBoundingSphere();
  const avg = averageColor(def, geo);
  prepared.set(def.key, { def, geometry: geo, size: size.multiplyScalar(s), avgColor: avg, batchGeomId: -1 });
}

function averageColor(def: ModelDef, geo: THREE.BufferGeometry) {
  const c = new THREE.Color(0, 0, 0);
  const n = geo.attributes.position.count;
  const step = Math.max(1, Math.floor(n / 200));
  let k = 0;
  if (def.group === "poly") {
    const col = geo.attributes.color;
    for (let i = 0; i < n; i += step) { c.r += col.getX(i); c.g += col.getY(i); c.b += col.getZ(i); k++; }
  } else {
    const px = texturePixels(def.group);
    const uv = geo.attributes.uv;
    if (!px) return new THREE.Color(0.85, 0.82, 0.76);
    for (let i = 0; i < n; i += step) {
      const u = ((uv.getX(i) % 1) + 1) % 1, v = ((uv.getY(i) % 1) + 1) % 1;
      const x = Math.floor(u * (px.w - 1)), y = Math.floor(v * (px.h - 1));
      const o = (y * px.w + x) * 4;
      c.r += px.d[o] / 255; c.g += px.d[o + 1] / 255; c.b += px.d[o + 2] / 255; k++;
    }
    c.convertSRGBToLinear();
    c.multiplyScalar(1 / Math.max(1, k));
    return c;
  }
  return c.multiplyScalar(1 / Math.max(1, k));
}

const pixelCache = new Map<Group, { d: Uint8ClampedArray; w: number; h: number } | null>();
function texturePixels(group: Group) {
  if (pixelCache.has(group)) return pixelCache.get(group)!;
  const t = groupTexture.get(group);
  const img = t?.image as (CanvasImageSource & { width: number; height: number }) | undefined;
  if (!img) { pixelCache.set(group, null); return null; }
  const cv = document.createElement("canvas");
  cv.width = Math.min(256, img.width); cv.height = Math.min(256, img.height);
  const g = cv.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(img, 0, 0, cv.width, cv.height);
  const r = { d: g.getImageData(0, 0, cv.width, cv.height).data, w: cv.width, h: cv.height };
  pixelCache.set(group, r);
  return r;
}

/** Material for a kit: texture atlas (or vertex colours) with per-instance wall tint and terracotta roofs. */
export function makeGroupMaterial(group: Group) {
  const tex = groupTexture.get(group) ?? null;
  const mat = new THREE.MeshStandardMaterial({ map: tex, vertexColors: group === "poly", roughness: 0.82, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <color_fragment>", "")
      .replace("#include <map_fragment>", `#include <map_fragment>
      {
        vec3 base = diffuseColor.rgb;
        ${group === "poly" ? `
          #ifdef USE_COLOR
            diffuseColor.rgb = base * vColor;
          #endif
        ` : `
          float lum = dot(base, vec3(0.299, 0.587, 0.114));
          float minc = min(base.r, min(base.g, base.b));
          float wall = smoothstep(0.42, 0.7, minc);
          #ifdef USE_COLOR
            diffuseColor.rgb = mix(base, base * vColor, wall);
          #endif
          // green roofs (suburban kit) become Lisbon terracotta
          float green = smoothstep(0.04, 0.12, base.g - max(base.r, base.b));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.23, 0.12) * (0.75 + lum * 0.6), green);
        `}
      }`);
  };
  mat.customProgramCacheKey = () => "kit-" + group;
  groupMaterial.set(group, mat);
  return mat;
}

export function groupsInUse() {
  const s = new Set<Group>();
  for (const p of prepared.values()) s.add(p.def.group);
  return [...s];
}
