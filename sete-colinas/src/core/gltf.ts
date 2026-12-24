// One GLTF loader for the realistic assets: meshopt geometry and GPU-compressed (KTX2) textures.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";

import { IS_TOUCH } from "../config";

const BASE = import.meta.env.BASE_URL;
export const ktx2 = new KTX2Loader().setTranscoderPath(BASE + "basis/");
if (IS_TOUCH) ktx2.setWorkerLimit(1); // one unpacker at a time: phones have little memory to spare
if (IS_TOUCH) { // the unpacker holds on to all the memory it ever used: close it when there is nothing left to do (it starts again by itself)
  let n = 0, w = 0; const rest = () => { n--; clearTimeout(w); w = window.setTimeout(() => { if (!n) (ktx2 as unknown as { workerPool: { dispose(): void } }).workerPool.dispose(); }, 1500); };
  // once a picture is on the graphics card, let go of our copy
  const load = ktx2.load.bind(ktx2) as (u: string, ok: (t: THREE.CompressedTexture) => void, p?: (e: ProgressEvent) => void, bad?: (e: unknown) => void) => unknown;
  (ktx2 as unknown as { load: unknown }).load = (u: string, ok: (t: THREE.CompressedTexture) => void, p?: (e: ProgressEvent) => void, bad?: (e: unknown) => void) => { n++; return load(u, (t) => { t.onUpdate = () => { t.mipmaps = []; }; rest(); ok(t); }, p, (e) => { rest(); bad?.(e); }); };
}
{ // which compressed formats this graphics card reads (a throwaway context: the game's own is made later)
  const r = new THREE.WebGLRenderer({ canvas: document.createElement("canvas") });
  ktx2.detectSupport(r); r.dispose(); r.forceContextLoss();
}
/** older computers: drop the sharpest mip levels of a texture before it reaches the graphics card (each one is 4× less memory) */
export function trim(t: THREE.Texture | null, levels: number) {
  const m = t?.mipmaps as unknown as { width: number; height: number }[] | undefined;
  if (!t || !m || t.userData.trimmed) return;
  t.userData.trimmed = true;
  let n = levels; while (n-- > 0 && m.length > 4 && m[0].width > 256) m.shift();
  const im = t.image as { width: number; height: number }; t.image = { ...im, width: m[0].width, height: m[0].height };
}
export const gltf = new GLTFLoader().setPath(BASE).setMeshoptDecoder(MeshoptDecoder).setKTX2Loader(ktx2);
