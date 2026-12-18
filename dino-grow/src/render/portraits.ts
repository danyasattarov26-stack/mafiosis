/*
  A picture of every animal, drawn from its own 3D model, so the tree, the book and the ring
  show exactly the animal he plays. Also a dark silhouette of it, for animals still to come.
  Drawn once, one at a time, and kept.
*/
import * as THREE from 'three';
import { BY_KEY } from '../data/tree';
import { Creature } from './creature';

const SIZE = 256;
let r: THREE.WebGLRenderer | null = null;
const scene = new THREE.Scene();
const cam = new THREE.PerspectiveCamera(28, 1, 0.01, 20);
scene.add(new THREE.HemisphereLight('#ffffff', '#88aa77', 2.2));
const sun = new THREE.DirectionalLight('#fff2dd', 2.2); sun.position.set(2, 3, 3); scene.add(sun);
const dark = new THREE.MeshBasicMaterial({ color: '#2d3a52' });

export interface Portrait { color: string; shadow: string }
const done = new Map<string, Portrait>();
const waiting = new Map<string, Promise<Portrait>>();
let chain: Promise<unknown> = Promise.resolve();

function renderer() {
  if (!r) {
    r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    r.setPixelRatio(1); r.setSize(SIZE, SIZE, false); r.setClearColor(0x000000, 0);
    r.outputColorSpace = THREE.SRGBColorSpace;
  }
  return r;
}

/** the picture, once drawn (or undefined) */
export const portraitNow = (key: string) => done.get(key);

/** draw (or get) the picture of an animal */
export function portrait(key: string): Promise<Portrait> {
  const have = done.get(key); if (have) return Promise.resolve(have);
  let p = waiting.get(key);
  if (!p) {
    p = new Promise<Portrait>(resolve => { chain = chain.then(() => draw(key).then(v => { done.set(key, v); resolve(v); })); });
    waiting.set(key, p);
  }
  return p;
}

async function draw(key: string): Promise<Portrait> {
  const a = BY_KEY[key]; const empty = { color: '', shadow: '' };
  if (!a) return empty;
  const c = new Creature(a, { shadows: false });
  await c.ready; if (!c.loaded) return empty;
  c.setMotion(a.move === 'fly' && key !== 'butterfly' ? 'fly' : 'idle'); c.update(0.4);
  c.obj.rotation.y = -0.65;
  scene.add(c.obj); c.obj.updateMatrixWorld(true);
  // frame it: fit the box in view
  const box = new THREE.Box3().setFromObject(c.obj, true), ctr = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3());
  const rad = Math.max(sz.x, sz.y, sz.z) * 0.6;
  const dist = rad / Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
  cam.position.copy(ctr).add(new THREE.Vector3(0.25, 0.32, 1).normalize().multiplyScalar(dist));
  cam.lookAt(ctr); cam.near = dist / 20; cam.far = dist * 4; cam.updateProjectionMatrix();
  const rr = renderer();
  rr.render(scene, cam); const color = rr.domElement.toDataURL('image/png');
  scene.overrideMaterial = dark; rr.render(scene, cam); scene.overrideMaterial = null;
  const shadow = rr.domElement.toDataURL('image/png');
  c.dispose();
  await new Promise(res => setTimeout(res, 0));
  return { color, shadow };
}
