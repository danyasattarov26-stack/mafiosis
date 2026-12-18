/*
  A creature on screen: one of the animal models, made into its cousin if it is one
  (new colours, bigger or smaller bones, added horns, crests, frills, spikes, sails, crowns),
  sized to one body length, facing +Z, standing on y = 0, and animated.
*/
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { MODELS, type Animal, type Look, type Part, type ModelInfo } from '../data/tree';
import { dropStrays, standingBox } from './fit';

const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
interface Base { gltf: GLTF; len: number; center: THREE.Vector3; clips: Map<string, Clip>; floor: number }
const bases = new Map<string, Promise<Base | null>>();

/** a clip as the game plays it: a part of a track, or one pose held still */
interface Clip { clip: THREE.AnimationClip; still: number | null }
function clipOf(gltf: GLTF, spec: string): Clip | null {
  const [name, range] = spec.split('@');
  const src = gltf.animations.find(c => c.name === name) ?? gltf.animations[0];
  if (!src) return null;
  if (!range) return { clip: src, still: null };
  const [a, b] = range.split('-').map(Number);
  if (b === undefined || isNaN(b)) return { clip: src, still: a };
  const fps = 30, part = THREE.AnimationUtils.subclip(src, spec, Math.round(a * fps), Math.round(b * fps), fps);
  return { clip: part, still: null };
}

export function loadBase(model: string): Promise<Base | null> {
  let p = bases.get(model);
  if (!p) {
    p = loader.loadAsync(`./models/${model}.glb`).then(gltf => {
      const info = MODELS[model] ?? { idle: 'Idle', walk: 'Walk', run: 'Run' };
      const clips = new Map<string, Clip>();
      for (const k of ['idle', 'walk', 'run', 'fly', 'flyFast', 'bite', 'roar'] as const) {
        const spec = info[k]; if (spec && !clips.has(spec)) { const c = clipOf(gltf, spec); if (c) clips.set(spec, c); }
      }
      const fit = info.fit;
      if (!fit) {
        gltf.scene.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(gltf.scene), size = box.getSize(new THREE.Vector3());
        return { gltf, clips, floor: 0, len: Math.max(size.x, size.y, size.z) || 1, center: box.getCenter(new THREE.Vector3()) };
      }
      // a model from elsewhere: drop strays, turn it to face +Z, and measure it as it stands (or flies)
      const scene = gltf.scene;
      dropStrays(scene);
      scene.rotation.set(fit.pitch ?? 0, fit.yaw, fit.roll ?? 0, 'YXZ');
      const pose = (spec: string) => {
        const c = clips.get(spec) ?? clipOf(gltf, spec); if (!c) return;
        const mx = new THREE.AnimationMixer(scene); mx.clipAction(c.clip).play(); mx.setTime(c.still ?? c.clip.duration * 0.3);
        return mx;
      };
      const stand = pose(info.idle); scene.updateMatrixWorld(true);
      const box = standingBox(scene);
      stand?.stopAllAction(); stand?.uncacheRoot(scene);
      let len = Math.max(...box.getSize(new THREE.Vector3()).toArray());
      if (fit.measure) { const m = pose(fit.measure); scene.updateMatrixWorld(true); len = Math.max(...standingBox(scene).getSize(new THREE.Vector3()).toArray()); m?.stopAllAction(); m?.uncacheRoot(scene); }
      return { gltf, clips, len: len || 1, floor: box.min.y, center: box.getCenter(new THREE.Vector3()) };
    }).catch(e => { console.warn('model', model, e); return null; });
    bases.set(model, p);
  }
  return p;
}

// ---------- tint: a new colour over a texture, keeping its detail ----------
function tintMaterial(m: THREE.MeshStandardMaterial, color: string, gold: boolean) {
  const tint = new THREE.Color(color);
  m.onBeforeCompile = sh => {
    sh.uniforms.uTint = { value: tint };
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uTint;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        { float l = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
          diffuseColor.rgb = mix(diffuseColor.rgb, uTint * (0.25 + l * ${gold ? '2.4' : '1.9'}), ${gold ? '0.9' : '0.75'}); }`);
  };
  m.customProgramCacheKey = () => 'tint' + color + gold;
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

  private base: Base | null = null;
  /** bones swung by hand for models with no walk of their own */
  private legs: { b: THREE.Object3D; rest: THREE.Quaternion; phase: number }[] = [];
  private step = 0;
  private moving = 0;
  private once: THREE.AnimationAction | null = null;

  private async build(shadows: boolean) {
    const base = await loadBase(this.animal.model);
    if (!base) return;
    this.base = base;
    const look = this.animal.look;
    const info = this.info();
    const scene = cloneSkinned(base.gltf.scene);
    const inner = new THREE.Group(); inner.add(scene);
    inner.scale.setScalar(1 / base.len);
    if (info.fit) inner.position.set(-base.center.x / base.len, -base.floor / base.len, -base.center.z / base.len);
    this.obj.add(inner);
    scene.traverse((o: any) => {
      if (!o.isMesh) return;
      o.frustumCulled = false; o.castShadow = shadows; o.receiveShadow = false;
      if (look && (look.back || look.gold)) o.geometry = recolor(o.geometry, look, this.animal.key + ':' + o.name);
      const src = o.material as THREE.MeshStandardMaterial;
      // some models come unlit (flat colour): give them light and shade like the rest
      const m = src.isMeshStandardMaterial ? src.clone()
        : new THREE.MeshStandardMaterial({ map: src.map ?? null, color: src.color ?? 0xffffff, transparent: src.transparent, alphaTest: src.alphaTest, side: src.side });
      m.vertexColors = !!o.geometry.getAttribute('color'); m.flatShading = false;
      if (look?.gold) { m.metalness = 0.55; m.roughness = 0.35; m.emissive = new THREE.Color('#3a2400'); }
      else { m.roughness = Math.max(0.55, m.roughness ?? 1); m.metalness = 0; }
      if (look?.tint && !o.geometry.getAttribute('color')) tintMaterial(m, look.tint, !!look.gold);
      if (!m.emissive) m.emissive = new THREE.Color(0);
      // see-through ones (the jellyfish) stay easy to see
      if (m.transparent && m.opacity < 0.6) m.opacity = 0.6;
      o.material = m; this.mats.push(m);
    });
    // bones: reshape
    const bone = (name: string) => {
      const want = THREE.PropertyBinding.sanitizeNodeName(name);
      let f: THREE.Object3D | null = null;
      scene.traverse(o => { if (!f && (o as any).isBone && (o.name === want || (info.fit && o.name.startsWith(want)))) f = o; });
      return f as THREE.Object3D | null;
    };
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
    // legs to swing by hand
    for (const [name, phase] of info.fit?.legs ?? []) {
      const b = bone(name); if (b) this.legs.push({ b, rest: b.quaternion.clone(), phase });
      else console.warn('no leg bone', this.animal.model, name);
    }
    if (info.fit?.wave) this.bakeWave(scene);
    // animation
    this.mixer = new THREE.AnimationMixer(scene);
    if (info.fit) for (const [spec, c] of base.clips) {
      const a = this.mixer.clipAction(c.clip);
      if (c.still !== null) { a.time = c.still; a.timeScale = 0; }
      this.actions.set(spec, a);
    }
    else for (const clip of base.gltf.animations) this.actions.set(clip.name, this.mixer.clipAction(clip));
    this.loaded = true;
    this.setMotion('idle');
  }

  /** a model with no swim of its own: its meshes move into body space, and the tail swings side to side */
  private waveU: { value: THREE.Vector2 } | null = null;
  private bakeWave(scene: THREE.Object3D) {
    this.obj.updateMatrixWorld(true);
    const toBody = this.obj.matrixWorld.clone().invert(), meshes: THREE.Mesh[] = [];
    scene.traverse(o => { if ((o as THREE.Mesh).isMesh && !(o as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(o as THREE.Mesh); });
    const u = this.waveU = { value: new THREE.Vector2(0, 0) };
    for (const m of meshes) {
      const g = m.geometry.clone();
      // plain floats first: the files keep them packed in 16 bits, which would clamp once moved
      for (const k of ['position', 'normal']) {
        const a = g.getAttribute(k); if (!a) continue;
        const f = new Float32Array(a.count * 3);
        for (let i = 0; i < a.count; i++) { f[i * 3] = a.getX(i); f[i * 3 + 1] = a.getY(i); f[i * 3 + 2] = a.getZ(i); }
        g.setAttribute(k, new THREE.BufferAttribute(f, 3));
      }
      g.applyMatrix4(toBody.clone().multiply(m.matrixWorld));
      m.geometry = g; m.removeFromParent(); m.position.set(0, 0, 0); m.quaternion.identity(); m.scale.setScalar(1);
      this.obj.add(m);
      const mat = m.material as THREE.Material, prev = mat.onBeforeCompile.bind(mat), key = mat.customProgramCacheKey.bind(mat);
      mat.onBeforeCompile = (sh, r) => {
        prev(sh, r);
        sh.uniforms.uWave = u;
        sh.vertexShader = 'uniform vec2 uWave;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
          { float k = clamp(0.45 - transformed.z, 0.0, 1.2); transformed.x += sin(transformed.z * 7.0 - uWave.x) * uWave.y * k * k; }`);
      };
      mat.customProgramCacheKey = () => key() + 'wave';
      mat.needsUpdate = true;
    }
  }

  private info(): ModelInfo { return MODELS[this.animal.model] ?? { idle: 'Idle', walk: 'Walk', run: 'Run' }; }
  /** what it's doing; speed scales the clip so feet keep up */
  setMotion(m: Motion, speed = 1) {
    this.moving = m === 'idle' ? 0 : m === 'run' || m === 'flyFast' ? 1.6 : 1;
    this.rate = speed;
    if (!this.mixer) return;
    const i = this.info();
    const name = m === 'fly' ? i.fly ?? i.walk : m === 'flyFast' ? i.flyFast ?? i.fly ?? i.run : m === 'walk' ? i.walk : m === 'run' ? i.run : i.idle;
    const a = this.actions.get(name) ?? this.actions.get(i.idle) ?? [...this.actions.values()][0];
    if (!a) return;
    const still = !!i.fit && this.base?.clips.get(name)?.still != null;
    a.timeScale = still ? 0 : speed;
    if (a === this.cur) return;
    if (this.once) return; // a bite or a roar is playing; it hands back when done
    a.reset(); if (still) a.time = this.base!.clips.get(name)!.still!;
    a.fadeIn(0.2).play();
    this.cur?.fadeOut(0.2);
    this.cur = a; this.curName = name;
  }
  private rate = 1;
  get motionClip() { return this.curName; }
  /** play a clip once (a bite, a roar), then go back */
  private playOnce(spec: string | undefined) {
    if (!spec || !this.mixer || this.once) return false;
    const a = this.actions.get(spec); if (!a) return false;
    a.reset(); a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; a.timeScale = 1.3;
    a.fadeIn(0.15).play(); this.cur?.fadeOut(0.15);
    this.once = a;
    const back = (e: { action: THREE.AnimationAction }) => {
      if (e.action !== a) return;
      this.mixer!.removeEventListener('finished', back as any);
      this.once = null; a.fadeOut(0.25);
      const prev = this.cur; this.cur = null;
      if (prev) { prev.reset().fadeIn(0.25).play(); this.cur = prev; }
    };
    this.mixer.addEventListener('finished', back as any);
    return true;
  }
  /** snap the jaws */
  chomp() { this.playOnce(this.info().bite); }
  /** a big roar */
  shout() { this.playOnce(this.info().roar ?? this.info().bite); }
  update(dt: number) {
    for (const l of this.legs) l.b.quaternion.copy(l.rest);
    this.mixer?.update(dt);
    if (this.legs.length) this.swingLegs(dt);
    if (this.waveU) {
      const w = this.info().fit?.wave ?? 0.1;
      this.waveU.value.x += dt * (3 + 4 * this.moving * this.rate);
      this.waveU.value.y += (w * (0.45 + 0.4 * Math.min(1.6, this.moving)) - this.waveU.value.y) * Math.min(1, dt * 3);
    }
    if (this.flash > 0) {
      this.flash = Math.max(0, this.flash - dt * 2);
      const base = this.animal.look?.gold ? 0.23 : 0;
      for (const m of this.mats) m.emissive.setRGB(base + this.flash * 0.6, base * 0.65 + this.flash * 0.5, this.flash * 0.2);
    }
  }
  private sw = 0;
  /** swing the legs about the body's side-to-side axis, in step */
  private swingLegs(dt: number) {
    this.sw += ((this.moving ? 1 : 0) - this.sw) * Math.min(1, dt * 6);
    if (this.sw < 0.01) return;
    this.step += dt * this.rate * (this.moving > 1 ? 1.7 : 1.1);
    const amp = (this.info().fit?.swing ?? 0.38) * (this.moving > 1 ? 1.4 : 1) * this.sw;
    this.obj.updateMatrixWorld(true);
    const side = new THREE.Vector3(1, 0, 0).transformDirection(this.obj.matrixWorld);
    const pq = new THREE.Quaternion(), ax = new THREE.Vector3(), q = new THREE.Quaternion();
    for (const l of this.legs) {
      l.b.parent!.getWorldQuaternion(pq);
      ax.copy(side).applyQuaternion(pq.invert());
      q.setFromAxisAngle(ax, Math.sin((this.step + l.phase) * Math.PI * 2) * amp);
      l.b.quaternion.premultiply(q);
    }
  }
  dispose() { this.obj.removeFromParent(); this.mixer?.stopAllAction(); }
}
