import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { GLTFLoader, GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";

/** meshopt files store positions as normalised integers: make every attribute float32 before transforming or merging */
export function dequantize(g: THREE.BufferGeometry) {
  for (const k of Object.keys(g.attributes)) {
    const a = g.attributes[k] as THREE.BufferAttribute;
    if (a.array instanceof Float32Array && !a.normalized && !(a as unknown as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) continue;
    const f = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) f[i * a.itemSize + c] = a.getComponent(i, c);
    g.setAttribute(k, new THREE.BufferAttribute(f, a.itemSize));
  }
  return g;
}
const loader = new GLTFLoader().setPath(import.meta.env.BASE_URL).setMeshoptDecoder(MeshoptDecoder); // works under a sub-path (db10.fun/gta7/)
const cache = new Map<string, Promise<GLTF>>();
export const loaded = new Map<string, GLTF>();

export const MODEL_FILES = {
  sedan: "models/cars/sedan.glb",
  sports: "models/cars/hatchback-sports.glb",
  taxi: "models/cars/taxi.glb",
  police: "models/cars/police.glb",
  van: "models/cars/van.glb",
  suv: "models/cars/suv.glb",
  coupe: "models/cars/coupe.glb",
  truck: "models/cars/truck.glb",
  delivery: "models/cars/delivery.glb",
  garbage: "models/cars/garbage-truck.glb",
  ambulance: "models/cars/ambulance.glb",
  race: "models/cars/race.glb",
  raceFuture: "models/cars/race-future.glb",
  sedan70: "models/cars/sedan70.glb",
  bus: "models/cars/bus.glb",
  boxvan: "models/cars/boxvan.glb",
  speedboat: "models/boats/boat-speed-a.glb",
  speedboat2: "models/boats/boat-speed-e.glb",
  tug: "models/boats/boat-tug-a.glb",
  liner: "models/boats/ship-ocean-liner-small.glb",
  buoy: "models/boats/buoy.glb",
  heli: "models/heli/helicopter-9d1986.glb",
  heliPolice: "models/heli/air-ambulance-helicopter-ed9acc.glb",
  propPlane: "models/planes/single-engine-light-aircraft-24478f.glb",
  jet: "models/planes/business-jet-684611.glb",
  airliner: "models/planes/narrow-body-airliner-619183.glb",
  motorbike: "models/bikes/touring-motorcycle-3b1ad3.glb",
  player: "models/people/criminalMaleA.glb",
  player2: "models/people/skaterMaleA.glb",
  p_humanMaleA: "models/people/humanMaleA.glb",
  p_humanFemaleA: "models/people/humanFemaleA.glb",
  p_skaterMaleA: "models/people/skaterMaleA.glb",
  p_skaterFemaleA: "models/people/skaterFemaleA.glb",
  p_survivorMaleB: "models/people/survivorMaleB.glb",
  p_survivorFemaleA: "models/people/survivorFemaleA.glb",
  p_cyborgFemaleA: "models/people/cyborgFemaleA.glb",
  fighterOrange: "models/jets/fighter-orange.glb",
  fighterSand: "models/jets/fighter-sand.glb",
  tram: "models/tram/train-tram-classic.glb",
} as const;
export type ModelKey = keyof typeof MODEL_FILES;

export function load(key: ModelKey) {
  let p = cache.get(key);
  if (!p) {
    p = loader.loadAsync(MODEL_FILES[key]).then((g) => { loaded.set(key, g); return g; });
    cache.set(key, p);
  }
  return p;
}

export async function loadAll(keys: ModelKey[], onProgress?: (f: number) => void) {
  let done = 0;
  await Promise.all(keys.map((k) => load(k).catch((e) => { console.warn("model failed", k, e); }).finally(() => onProgress?.(++done / keys.length))));
}

/** A fresh copy of a loaded model (materials shared), or null if it failed to load. */
export function instance(key: ModelKey): THREE.Object3D | null {
  const g = loaded.get(key);
  if (!g) return null;
  return SkeletonUtils.clone(g.scene);
}

/** Scale an object so its bounding box's largest horizontal extent (or height) equals `size`. Recentres on x/z, base at y=0. */
export function fitObject(o: THREE.Object3D, size: number, axis: "length" | "height" = "length") {
  o.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(o);
  const s = box.getSize(new THREE.Vector3());
  const k = size / (axis === "height" ? s.y : Math.max(s.x, s.z));
  o.scale.multiplyScalar(k);
  o.updateMatrixWorld(true);
  const b2 = new THREE.Box3().setFromObject(o);
  const c = b2.getCenter(new THREE.Vector3());
  o.position.x -= c.x; o.position.z -= c.z; o.position.y -= b2.min.y;
  return o;
}

export function wrap(o: THREE.Object3D) {
  const g = new THREE.Group();
  g.add(o);
  return g;
}

/**
 * Bake a model into as few meshes as possible: every mesh not under a node named in `keep`
 * is merged (per material) into one mesh. Kept nodes stay as separate, movable children.
 * Returns the new root and the kept nodes by name.
 */
export function flatten(src: THREE.Object3D, keep: string[] = []) {
  src.updateMatrixWorld(true);
  const rootInv = new THREE.Matrix4().copy(src.matrixWorld).invert();
  const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const kept = new Map<string, THREE.Object3D>();
  const out = new THREE.Group();
  const isKept = (o: THREE.Object3D | null): THREE.Object3D | null => {
    for (let p = o; p && p !== src; p = p.parent) if (keep.includes(p.name)) return p;
    return null;
  };
  src.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const k = isKept(m);
    if (k) return;
    const mat = Array.isArray(m.material) ? m.material[0] : m.material;
    const g = dequantize(m.geometry.clone());
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(rootInv, m.matrixWorld));
    for (const name of Object.keys(g.attributes)) if (!["position", "normal", "uv", "color"].includes(name)) g.deleteAttribute(name);
    let l = byMat.get(mat); if (!l) byMat.set(mat, (l = [])); l.push(g.index ? g : g);
  });
  for (const [mat, geos] of byMat) {
    const merged = mergeCompatible(geos);
    if (merged) out.add(new THREE.Mesh(merged, mat));
  }
  for (const name of keep) {
    const node = src.getObjectByName(name);
    if (!node) continue;
    // re-parent kept node under out, preserving its transform relative to the root
    const holder = new THREE.Group();
    holder.name = name;
    const local = new THREE.Matrix4().multiplyMatrices(rootInv, node.matrixWorld);
    local.decompose(holder.position, holder.quaternion, holder.scale);
    const clone = node.clone(true);
    clone.position.set(0, 0, 0); clone.quaternion.identity(); clone.scale.set(1, 1, 1);
    holder.add(clone);
    out.add(holder);
    kept.set(name, holder);
  }
  return { root: out, kept };
}

function mergeCompatible(geos: THREE.BufferGeometry[]) {
  // make attribute sets identical
  const names = ["position", "normal", "uv", "color"].filter((n) => geos.every((g) => g.attributes[n]));
  const fixed = geos.map((g) => {
    const ng = g.index ? g.toNonIndexed() : g;
    for (const n of Object.keys(ng.attributes)) if (!names.includes(n)) ng.deleteAttribute(n);
    return ng;
  });
  return mergeGeometries(fixed, false);
}

/** Kenney's animated people (as packed on Patch) animate with their arms held straight out. Work out, from the
 *  bind pose, the parent-space turn that drops each upper arm to the side, and apply it after every mixer.update(). */
export function armsDown(model: THREE.Object3D) {
  const fixes: { bone: THREE.Object3D; q: THREE.Quaternion }[] = [];
  model.updateMatrixWorld(true);
  for (const side of ["Left", "Right"]) {
    let arm: THREE.Object3D | undefined, fore: THREE.Object3D | undefined;
    model.traverse((o) => { if (o.name === side + "Arm") arm = o; else if (o.name === side + "ForeArm") fore = o; });
    if (!arm || !fore || !arm.parent) continue;
    const a = arm.getWorldPosition(new THREE.Vector3()), f = fore.getWorldPosition(new THREE.Vector3());
    const cur = f.sub(a).normalize();
    const out = new THREE.Vector3(cur.x, 0, cur.z).normalize().multiplyScalar(0.2);
    const target = new THREE.Vector3(0, -1, 0).add(out).normalize();
    const qW = new THREE.Quaternion().setFromUnitVectors(cur, target);
    const pq = arm.parent.getWorldQuaternion(new THREE.Quaternion());
    fixes.push({ bone: arm, q: pq.clone().invert().multiply(qW).multiply(pq) });
  }
  return () => { for (const f of fixes) f.bone.quaternion.premultiply(f.q); };
}

/** Seated pose for riders (bikes, boats): after the animation update, aim thighs forward, shins down and arms
 *  at the handlebars, in the model's own space. Returns a function to call after each mixer update. */
export function riderPose(model: THREE.Object3D, grip = 1) {
  const find = (n: string) => { let b: THREE.Object3D | undefined; model.traverse((o) => { if (o.name === n) b = o; }); return b; };
  const chain: { bone: THREE.Object3D; child: THREE.Object3D; dir: THREE.Vector3 }[] = [];
  const add = (b: string, c: string, d: [number, number, number]) => {
    const bone = find(b), child = find(c);
    if (bone && child) chain.push({ bone, child, dir: new THREE.Vector3(...d).normalize() });
  };
  for (const [s, sx] of [["Left", 1], ["Right", -1]] as const) {
    add(`${s}UpLeg`, `${s}Leg`, [sx * 0.25, -0.15, 1]);
    add(`${s}Leg`, `${s}Foot`, [sx * 0.05, -1, 0.1]);
    add(`${s}Arm`, `${s}ForeArm`, [sx * 0.3, -0.55 * grip, 0.8]);
    add(`${s}ForeArm`, `${s}Hand`, [sx * 0.05, -0.25 * grip, 1]);
  }
  const a = new THREE.Vector3(), b = new THREE.Vector3(), mq = new THREE.Quaternion(), wq = new THREE.Quaternion(), pq = new THREE.Quaternion(), d = new THREE.Vector3(), qd = new THREE.Quaternion();
  return () => {
    model.updateMatrixWorld(true);
    model.getWorldQuaternion(mq);
    for (const c of chain) {
      c.bone.getWorldPosition(a); c.child.getWorldPosition(b);
      const cur = b.sub(a).normalize();
      d.copy(c.dir).applyQuaternion(mq);
      qd.setFromUnitVectors(cur, d);
      c.bone.getWorldQuaternion(wq);
      c.bone.parent!.getWorldQuaternion(pq);
      c.bone.quaternion.copy(pq.invert().multiply(qd.multiply(wq)));
      c.bone.updateMatrixWorld(true);
    }
  };
}
