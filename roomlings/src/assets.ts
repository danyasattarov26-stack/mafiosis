import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const cache = new Map<string, Promise<THREE.Group>>();
export function model(name: string): Promise<THREE.Group> {
  let p = cache.get(name);
  if (!p) cache.set(name, (p = loader.loadAsync(`models/${name}.glb`).then(g => { g.scene.updateMatrixWorld(true); return g.scene; })));
  return p;
}

const texs = new Map<string, THREE.Texture>();
export function tex(name: string, srgb = false): THREE.Texture {
  let t = texs.get(name);
  if (!t) {
    t = new THREE.TextureLoader().load(`tex/${name}.webp`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    texs.set(name, t);
  }
  return t;
}
