/*
  A creature on screen: one of the animal models, made into its cousin if it is one
  (new colours, bigger or smaller bones, added horns, crests, frills, spikes, sails, crowns),
  sized to one body length, facing +Z, standing on y = 0, and animated.
*/
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { MODELS, type Animal, type Look, type Part } from '../data/tree';
import { SPECIES } from '../data/species';
import { makeDino, DinoMotion } from './dino';

const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
interface Base { gltf: GLTF; len: number; center: THREE.Vector3 }
const bases = new Map<string, Promise<Base | null>>();

export function loadBase(model: string): Promise<Base | null> {
  if (model === 'gen') return Promise.resolve(null);
  let p = bases.get(model);
  if (!p) {
    p = loader.loadAsync(`./models/${model}.glb`).then(gltf => {
      gltf.scene.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(gltf.scene), size = box.getSize(new THREE.Vector3());
      return { gltf, len: Math.max(size.x, size.y, size.z) || 1, center: box.getCenter(new THREE.Vector3()) };
    }).catch(e => { console.warn('model', model, e); return null; });
    bases.set(model, p);
  }
  return p;
}

// ---------- colours ----------
const recolored = new Map<string, THREE.BufferGeometry>();
const lum = (c: THREE.Color) => c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722;

/** paint a cousin's colours onto a copy of the model's vertex colours, keeping its shading and dark details */
function recolor(geo: THREE.BufferGeometry, look: Look, key: string): THREE.BufferGeometry {
  const hit = recolored.get(key); if (hit) return hit;
  const col = geo.getAttribute('color') as THREE.BufferAttribute | undefined;
  if (!col) return geo;
  const g = geo.clone();
  const out = new THREE.Float32BufferAttribute(new Float32Array(col.count * 3), 3);
  const nor = g.getAttribute('normal'), pos = g.getAttribute('position');
  const c = new THREE.Color(), back = new THREE.Color(look.back ?? '#888'), belly = new THREE.Color(look.belly ?? look.back ?? '#aaa');
  const stripe = look.stripes ? new THREE.Color(look.stripes) : null;
  let mean = 0; for (let i = 0; i < col.count; i++) { c.setRGB(col.getX(i), col.getY(i), col.getZ(i)); mean += lum(c); }
  mean = Math.max(0.02, mean / col.count);
  let zmin = Infinity, zmax = -Infinity; for (let i = 0; i < pos.count; i++) { zmin = Math.min(zmin, pos.getZ(i)); zmax = Math.max(zmax, pos.getZ(i)); }
  const t = new THREE.Color();
  for (let i = 0; i < col.count; i++) {
    c.setRGB(col.getX(i), col.getY(i), col.getZ(i));
    const l = lum(c);
    if (l < mean * 0.3 || l > mean * 2.4) { out.setXYZ(i, c.r, c.g, c.b); continue; } // eyes, claws, teeth
    const ny = nor ? nor.getY(i) : 0;
    t.copy(back).lerp(belly, THREE.MathUtils.smoothstep(-ny, 0.1, 0.7));
    if (stripe && ny > -0.2) {
      const z = (pos.getZ(i) - zmin) / Math.max(1e-6, zmax - zmin);
      if (Math.sin(z * 40) > 0.55) t.lerp(stripe, 0.75);
    }
    const k = THREE.MathUtils.clamp(0.55 + 0.45 * (l / mean), 0.45, 1.35);
    out.setXYZ(i, Math.min(1, t.r * k), Math.min(1, t.g * k), Math.min(1, t.b * k));
  }
  g.setAttribute('color', out);
  recolored.set(key, g);
  return g;
}

// ---------- parts ----------
const partMat = new Map<string, THREE.Material>();
function mat(color: string, gold = false) {
  const k = color + gold; let m = partMat.get(k);
  if (!m) { m = new THREE.MeshStandardMaterial({ color, flatShading: true, roughness: gold ? 0.3 : 0.7, metalness: gold ? 0.7 : 0, emissive: gold ? new THREE.Color('#5a3a00') : new THREE.Color(0) }); partMat.set(k, m); }
  return m;
}
/** a thin flat shape standing upright along the body (x = forward, y = up in the drawing) */
function fin(points: [number, number][], thick = 0.08) {
  const s = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false });
  g.translate(0, 0, -thick / 2); g.rotateY(-Math.PI / 2); // drawing x → body forward (+Z)
  return g;
}
function partMesh(p: Part): THREE.Object3D {
  const m = mat(p.color, p.kind === 'crown');
  const g = new THREE.Group();
  switch (p.kind) {
    case 'horn': { const c = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1, 6), m); c.position.y = 0.5; c.rotation.x = 0.35; g.add(c); break; }
    case 'crest': g.add(new THREE.Mesh(fin([[-0.6, 0], [-0.4, 0.45], [0, 0.6], [0.4, 0.45], [0.6, 0]], 0.1), m)); break;
    case 'helmet': g.add(new THREE.Mesh(fin(Array.from({ length: 9 }, (_, i) => { const a = Math.PI * i / 8; return [Math.cos(a) * 0.55, Math.sin(a) * 0.6] as [number, number]; }), 0.14), m)); break;
    case 'sail': g.add(new THREE.Mesh(fin([[0.35, 0], [0.1, 0.9], [-0.35, 1.0], [-0.55, 0.55], [-0.3, 0]], 0.06), m)); break;
    case 'vane': g.add(new THREE.Mesh(fin([[0.5, 0], [0, 0.4], [-0.5, 0], [0, -0.4]], 0.06), m)); break;
    case 'spikes': {
      const n = p.n ?? 4;
      for (let i = 0; i < n; i++) { const c = new THREE.Mesh(new THREE.ConeGeometry(0.22, 1, 5), m); c.position.set(0.15, 0.45, -i * 0.9); c.rotation.z = -0.5; c.rotation.x = -0.3; g.add(c); }
      break;
    }
    case 'frill': {
      const n = p.n ?? 6;
      for (let i = 0; i < n; i++) {
        const a = -Math.PI / 2 + Math.PI * (i + 0.5) / n; // from one side over the top to the other
        const c = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.9, 5), m);
        c.position.set(Math.sin(a) * 0.55, Math.cos(a) * 0.55, -0.1);
        c.rotation.set(-0.5, 0, -a); g.add(c);
      }
      break;
    }
    case 'crown': {
      const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.45, 0.35, 10, 1, true), m); ring.position.y = 0.18; g.add(ring);
      for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; const c = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.45, 4), m); c.position.set(Math.cos(a) * 0.48, 0.55, Math.sin(a) * 0.48); g.add(c); }
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.12), mat('#e8304a')); gem.position.set(0, 0.2, 0.5); g.add(gem);
      ring.material = m; (ring.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
      break;
    }
  }
  g.traverse(o => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; } });
  return g;
}

// ---------- the creature ----------
export type Motion = 'idle' | 'walk' | 'run' | 'fly' | 'flyFast';

export class Creature {
  /** sized to one body length; scale this to resize */
  obj = new THREE.Group();
  ready: Promise<void>;
  loaded = false;
  private mixer: THREE.AnimationMixer | null = null;
  private actions = new Map<string, THREE.AnimationAction>();
  private cur: THREE.AnimationAction | null = null;
  private curName = '';
  private mats: THREE.MeshStandardMaterial[] = [];
  flash = 0;

  constructor(public animal: Animal, opts: { shadows?: boolean } = {}) {
    this.ready = this.build(opts.shadows ?? true);
  }

  private dino: DinoMotion | null = null;

  private async build(shadows: boolean) {
    const spec = this.animal.model === 'gen' ? SPECIES[this.animal.key] : null;
    if (spec) {
      const rig = makeDino(this.animal.key, spec);
      rig.mesh.castShadow = shadows;
      this.obj.add(rig.mesh); this.mats.push(rig.mat);
      this.dino = new DinoMotion(rig);
      this.loaded = true;
      return;
    }
    const base = await loadBase(this.animal.model);
    if (!base) return;
    const look = this.animal.look;
    const scene = cloneSkinned(base.gltf.scene);
    const inner = new THREE.Group(); inner.add(scene);
    inner.scale.setScalar(1 / base.len);
    this.obj.add(inner);
    scene.traverse((o: any) => {
      if (!o.isMesh) return;
      o.frustumCulled = false; o.castShadow = shadows; o.receiveShadow = false;
      if (look && (look.back || look.gold)) o.geometry = recolor(o.geometry, look, this.animal.key + ':' + o.name);
      const m = (o.material as THREE.MeshStandardMaterial).clone();
      m.vertexColors = !!o.geometry.getAttribute('color'); m.flatShading = false;
      if (look?.gold) { m.metalness = 0.55; m.roughness = 0.35; m.emissive = new THREE.Color('#3a2400'); }
      else { m.roughness = Math.max(0.55, m.roughness ?? 1); m.metalness = 0; }
      o.material = m; this.mats.push(m);
    });
    // bones: reshape
    const bone = (name: string) => { let f: THREE.Object3D | null = null; scene.traverse(o => { if (!f && (o as any).isBone && o.name === name) f = o; }); return f as THREE.Object3D | null; };
    for (const [name, s] of Object.entries(look?.bones ?? {})) {
      const b = bone(name); if (!b) continue;
      if (typeof s === 'number') b.scale.multiplyScalar(s); else b.scale.multiply(new THREE.Vector3(...s));
      // keep the head the same size when the neck grows
      if (name.startsWith('Neck') && typeof s === 'number') { let h: THREE.Object3D | null = null; b.traverse(o => { if (!h && o !== b && o.name === 'Head') h = o; }); if (h && !look?.bones?.Head) (h as THREE.Object3D).scale.multiplyScalar(1 / s); }
    }
    // parts: placed in body space, then hung on their bone so they move with it
    this.obj.updateMatrixWorld(true);
    const toBody = this.obj.matrixWorld.clone().invert();
    for (const p of look?.parts ?? []) {
      const b = bone(p.bone); if (!b) continue;
      const bw = toBody.clone().multiply(b.matrixWorld); // the bone, in body space
      const bp = new THREE.Vector3().setFromMatrixPosition(bw);
      for (const side of p.pair ? [1, -1] : [1]) {
        const mesh = partMesh(p);
        const want = new THREE.Matrix4().compose(
          bp.clone().add(new THREE.Vector3(p.at[0] * side, p.at[1], p.at[2])),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(...(p.rot ?? [0, 0, 0]))),
          new THREE.Vector3(side * p.size, p.size, p.size));
        mesh.applyMatrix4(bw.clone().invert().multiply(want));
        b.add(mesh);
      }
    }
    // animation
    this.mixer = new THREE.AnimationMixer(scene);
    for (const clip of base.gltf.animations) this.actions.set(clip.name, this.mixer.clipAction(clip));
    this.loaded = true;
    this.setMotion('idle');
  }

  private info() { return MODELS[this.animal.model] ?? { idle: 'Idle', walk: 'Walk', run: 'Run' }; }
  /** what it's doing; speed scales the clip so feet keep up */
  setMotion(m: Motion, speed = 1) {
    if (this.dino) { this.dino.gait = m; this.dino.rate = speed; this.curName = m; return; }
    if (!this.mixer) return;
    const i = this.info();
    const name = m === 'fly' ? i.fly ?? i.walk : m === 'flyFast' ? i.flyFast ?? i.fly ?? i.run : m === 'walk' ? i.walk : m === 'run' ? i.run : i.idle;
    const a = this.actions.get(name) ?? this.actions.get(i.idle) ?? [...this.actions.values()][0];
    if (!a) return;
    a.timeScale = speed;
    if (a === this.cur) return;
    a.reset().fadeIn(0.2).play();
    this.cur?.fadeOut(0.2);
    this.cur = a; this.curName = name;
  }
  get motionClip() { return this.curName; }
  /** snap the jaws (dinosaurs built in code) */
  chomp() { this.dino?.chomp(); }
  /** head up, mouth wide */
  shout() { this.dino?.shout(); }
  update(dt: number) {
    this.mixer?.update(dt);
    this.dino?.update(dt);
    if (this.flash > 0) {
      this.flash = Math.max(0, this.flash - dt * 2);
      const base = this.animal.look?.gold || (this.dino?.r.spec.gold) ? 0.23 : 0;
      for (const m of this.mats) m.emissive.setRGB(base + this.flash * 0.6, base * 0.65 + this.flash * 0.5, this.flash * 0.2);
    }
  }
  dispose() { this.obj.removeFromParent(); this.mixer?.stopAllAction(); }
}
