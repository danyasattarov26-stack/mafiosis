// Phones: unpack at most two models at a time, and let go of the files as soon as they are read. three keeps every
// file and its loader alive for as long as a promise remembers them, which adds up to more than a phone has.
import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { IS_TOUCH } from "../config";
import { TINY } from "./settings";

// Many models carry the same palette picture, each unpacked again at full size: keep one of each, and no bigger than a phone shows.
const seen = new Map<string, THREE.Texture>(), CAP = TINY ? 256 : 512;
let probe: CanvasRenderingContext2D | null = null;
type Pic = { width: number; height: number; close?: () => void };
/** a phone-sized copy of a picture; the big one is let go */
export function smaller(t: THREE.Texture, cap = CAP) {
  const im = t.image as Pic | null; if (!IS_TOUCH || !im?.width || (t as THREE.CompressedTexture).isCompressedTexture || (t as THREE.DataTexture).isDataTexture) return;
  const k = Math.min(1, cap / Math.max(im.width, im.height)); if (k === 1 && !im.close) return;
  const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(im.width * k)); c.height = Math.max(1, Math.round(im.height * k));
  const g = c.getContext("2d")!; g.imageSmoothingQuality = "high"; g.drawImage(im as unknown as CanvasImageSource, 0, 0, c.width, c.height);
  t.image = c; t.needsUpdate = true; im.close?.();
}
function print(t: THREE.Texture) {
  const im = t.image as Pic; if (!probe) { const c = document.createElement("canvas"); c.width = c.height = 48; probe = c.getContext("2d", { willReadFrequently: true })!; }
  probe.clearRect(0, 0, 48, 48); probe.drawImage(im as unknown as CanvasImageSource, 0, 0, 48, 48); const d = probe.getImageData(0, 0, 48, 48).data; let a = 7, b = 11;
  for (let i = 0; i < d.length; i++) { a = Math.imul(a ^ d[i], 16777619); b = (Math.imul(b, 31) + d[i]) | 0; }
  return [im.width, im.height, a, b, t.colorSpace, t.wrapS, t.wrapT, t.minFilter, t.magFilter, t.flipY, t.channel, t.offset.x, t.offset.y, t.repeat.x, t.repeat.y, t.rotation].join();
}
function slim(root: THREE.Object3D) {
  const mats = new Set<THREE.Material>(), done = new Map<THREE.Texture, THREE.Texture>();
  root.traverse((o) => { const m = (o as THREE.Mesh).material; for (const x of Array.isArray(m) ? m : m ? [m] : []) mats.add(x); });
  for (const m of mats) for (const [k, v] of Object.entries(m)) {
    const t = v as THREE.Texture; if (!t?.isTexture || !(t.image as Pic | null)?.width || (t as THREE.CompressedTexture).isCompressedTexture) continue;
    let u = done.get(t);
    if (!u) { const id = print(t); u = seen.get(id); if (u) (t.image as Pic).close?.(); else { smaller(t); seen.set(id, (u = t)); } done.set(t, u); done.set(u, u); }
    (m as unknown as Record<string, unknown>)[k] = u;
  }
}

if (IS_TOUCH) {
  const plain = GLTFLoader.prototype.loadAsync, wait: (() => void)[] = []; let busy = 0;
  const next = () => { busy--; wait.shift()?.(); };
  GLTFLoader.prototype.loadAsync = async function (this: GLTFLoader, url: string, p?: (e: ProgressEvent) => void) {
    if (busy >= 2) await new Promise<void>((r) => wait.push(r));
    busy++;
    try {
      const g = (await plain.call(this, url, p)) as GLTF, q = g.parser as unknown as Record<string, any>;
      q.cache?.removeAll(); q.extensions = {}; q.json = {}; q.sourceCache = {}; q.textureCache = {}; q.nodeCache = {}; q.primitiveCache = {}; q.associations = new Map();
      slim(g.scene);
      return g;
    } finally { next(); }
  };
}

/** once a big, unchanging shape is on the graphics card, only its corners are still needed here (to bump into and to aim at) */
export function shed(root: THREE.Object3D) {
  if (!IS_TOUCH) return;
  root.traverse((o) => {
    const m = o as THREE.Mesh & { isInstancedMesh?: boolean; isBatchedMesh?: boolean; isSkinnedMesh?: boolean };
    if (!m.isMesh || m.isInstancedMesh || m.isBatchedMesh || m.isSkinnedMesh) return;
    for (const k of ["normal", "color", "uv", "uv1"]) {
      const a = m.geometry.attributes[k] as THREE.BufferAttribute | undefined;
      if (a?.isBufferAttribute && a.array.length > 12000 && a.usage === 35044) a.onUpload(function (this: THREE.BufferAttribute) { this.array = this.array.slice(0, 0); });
    }
  });
}
