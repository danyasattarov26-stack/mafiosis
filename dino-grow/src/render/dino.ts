/*
  Dinosaurs built in code, so every species gets its own body: a theropod, a long-necked sauropod,
  a horned ceratopsian, a plated stegosaur, an armoured ankylosaur, a duck-billed hadrosaur, a dome-headed
  pachycephalosaur, a pterosaur with wings, a feathered dino-bird.
  Each one is a single skinned mesh (one draw call) on a skeleton of bones: a bendy spine (tail, body, neck),
  a head with a jaw that opens, legs, arms or wings. Horns, frills, plates, spikes, sails, crests, domes,
  armour, clubs and feathers ride on the bones. Walking, running, flying, biting and roaring are all
  worked out each frame from the bones (no animation files).
  Built facing +Z, standing on y = 0, scaled to one body length (or one wingspan for flyers).
*/
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type Plan = 'theropod' | 'sauropod' | 'ceratops' | 'stego' | 'ankylo' | 'hadro' | 'pachy' | 'ornitho' | 'ptero' | 'bird';
export type Crest = 'tube' | 'helmet' | 'hatchet' | 'double' | 'fan' | 'blade' | 'sail' | 'antler' | 'bump' | 'keel' | 'tuft';

export interface DinoSpec {
  plan: Plan;
  /** fractions of body length (nose to tail tip) */
  tail?: number; neck?: number; head?: number;
  /** neck angle up from level (radians) */
  neckUp?: number;
  /** head tilt, nose down (radians) */
  headTilt?: number;
  /** body thickness (half height) */
  girth?: number;
  /** body width / height */
  wide?: number;
  /** hip and shoulder height (0 = from the plan) */
  hip?: number; shoulder?: number;
  /** arm length (bipeds) */
  arms?: number;
  /** head height / head length */
  headH?: number;
  /** how much the snout narrows (0 blunt … 1 pointed) */
  snout?: number;
  /** a long low snout like a crocodile's */
  longSnout?: boolean;
  /** beak: 'duck' (wide bill), 'parrot' (hooked), 'bird' (toothless point) */
  beak?: 'duck' | 'parrot' | 'bird';
  teeth?: boolean;
  back: string; belly: string;
  stripes?: string; spots?: string; accent?: string;
  horns?: { nose?: number; brow?: number; cheek?: number; color?: string };
  frill?: { size: number; spikes?: number; color?: string; up?: number };
  plates?: { size: number; n?: number; color?: string };
  spikes?: { tail?: number; shoulder?: number; color?: string };
  sail?: { h: number; color?: string; from?: number; to?: number };
  club?: number;
  armor?: number;
  crest?: { kind: Crest; size: number; color?: string };
  dome?: number;
  feathers?: { color: string; arms?: boolean; tail?: boolean; legs?: boolean };
  claws?: number;
  sickle?: boolean;
  /** pterosaurs and dino-birds: how wide the wings are, as body lengths */
  wings?: { span: number; color?: string; feathered?: boolean };
  gold?: boolean;
  /** a diamond at the tail tip (rhamphorhynchus) */
  vane?: string;
  /** the king of the vine wears a crown */
  crown?: boolean;
}

// ---------------------------------------------------------------- the build

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const C = (s: string) => new THREE.Color(s);
type Paint = THREE.Color | ((p: THREE.Vector3, n: THREE.Vector3) => THREE.Color);

interface Piece { g: THREE.BufferGeometry }
class Kit {
  pieces: THREE.BufferGeometry[] = [];
  bones: THREE.Bone[] = [];
  /** world (model-space) position of each bone in the bind pose */
  at: THREE.Vector3[] = [];
  bone(name: string, pos: THREE.Vector3, parent: number | null): number {
    const b = new THREE.Bone(); b.name = name;
    const i = this.bones.length; this.bones.push(b); this.at.push(pos.clone());
    if (parent === null) b.position.copy(pos); else { b.position.copy(pos).sub(this.at[parent]); this.bones[parent].add(b); }
    return i;
  }
  /** a rigid piece riding on one bone (geometry already in model space) */
  add(g: THREE.BufferGeometry, paint: Paint, bone: number, smooth = true) {
    if (smooth) g.computeVertexNormals();
    if (g.index) g = g.toNonIndexed();
    if (!smooth) g.computeVertexNormals();
    g.deleteAttribute('uv');
    const pos = g.getAttribute('position'), nor = g.getAttribute('normal'), n = pos.count;
    const col = new Float32Array(n * 3), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    const p = V(), q = V();
    for (let i = 0; i < n; i++) {
      const c = typeof paint === 'function' ? paint(p.fromBufferAttribute(pos, i), q.fromBufferAttribute(nor, i)) : paint;
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
      si[i * 4] = bone; sw[i * 4] = 1;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
    this.pieces.push(g);
  }
  /** a piece whose vertices are already weighted (the bendy body) */
  addWeighted(g: THREE.BufferGeometry) { this.pieces.push(g); }
}

const xf = (g: THREE.BufferGeometry, pos: THREE.Vector3, rot: THREE.Euler | THREE.Quaternion = new THREE.Euler(), scale: THREE.Vector3 | number = 1) => {
  const q = rot instanceof THREE.Quaternion ? rot : new THREE.Quaternion().setFromEuler(rot);
  return g.applyMatrix4(new THREE.Matrix4().compose(pos, q, typeof scale === 'number' ? V(scale, scale, scale) : scale));
};
/** a quaternion turning +Y to point along dir */
const along = (dir: THREE.Vector3) => new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), dir.clone().normalize());
/** a tapered limb from a to b (radius ra at a, rb at b) */
function limb(a: THREE.Vector3, b: THREE.Vector3, ra: number, rb: number, seg = 7) {
  const d = b.clone().sub(a), L = d.length();
  const g = new THREE.CylinderGeometry(rb, ra, L, seg, 1, false);
  g.translate(0, L / 2, 0);
  // round the ends a little
  return xf(g, a, along(d));
}
function blob(c: THREE.Vector3, r: [number, number, number], rot: THREE.Euler = new THREE.Euler(), detail = 1) {
  return xf(new THREE.IcosahedronGeometry(1, detail), c, rot, V(...r));
}
function cone(base: THREE.Vector3, dir: THREE.Vector3, len: number, r: number, seg = 6) {
  const g = new THREE.ConeGeometry(r, len, seg); g.translate(0, len / 2, 0);
  return xf(g, base, along(dir));
}
/** a flat shape (drawn in x = forward, y = up) standing upright, thickness t, turned to face sideways */
function fin(pts: [number, number][], t: number) {
  const s = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: false, curveSegments: 4 });
  g.translate(0, 0, -t / 2); g.rotateY(-Math.PI / 2); // drawing x → +Z
  return g;
}

/** the body plans: where the parts sit, before a species changes them */
const PLANS: Record<Plan, Required<Pick<DinoSpec, 'tail' | 'neck' | 'head' | 'neckUp' | 'headTilt' | 'girth' | 'wide' | 'hip' | 'shoulder' | 'arms' | 'headH' | 'snout'>> & { legs: 2 | 4; tip: number }> = {
  theropod: { tail: 0.46, neck: 0.1, head: 0.16, neckUp: 0.55, headTilt: 0.05, girth: 0.085, wide: 0.85, hip: 0.3, shoulder: 0, arms: 0.1, headH: 0.62, snout: 0.45, legs: 2, tip: 0.55 },
  ornitho: { tail: 0.46, neck: 0.13, head: 0.11, neckUp: 0.6, headTilt: 0.15, girth: 0.08, wide: 0.85, hip: 0.3, shoulder: 0, arms: 0.14, headH: 0.55, snout: 0.5, legs: 2, tip: 0.5 },
  pachy: { tail: 0.42, neck: 0.1, head: 0.13, neckUp: 0.5, headTilt: 0.1, girth: 0.095, wide: 0.9, hip: 0.3, shoulder: 0, arms: 0.07, headH: 0.7, snout: 0.45, legs: 2, tip: 0.5 },
  sauropod: { tail: 0.4, neck: 0.33, head: 0.05, neckUp: 0.35, headTilt: 0.3, girth: 0.09, wide: 0.9, hip: 0.22, shoulder: 0.22, arms: 0, headH: 0.6, snout: 0.25, legs: 4, tip: 0.2 },
  ceratops: { tail: 0.24, neck: 0.04, head: 0.22, neckUp: 0.1, headTilt: 0.15, girth: 0.13, wide: 0.95, hip: 0.2, shoulder: 0.16, arms: 0, headH: 0.55, snout: 0.5, legs: 4, tip: 0.3 },
  stego: { tail: 0.4, neck: 0.08, head: 0.09, neckUp: -0.1, headTilt: 0.25, girth: 0.12, wide: 0.75, hip: 0.25, shoulder: 0.15, arms: 0, headH: 0.5, snout: 0.6, legs: 4, tip: 0.35 },
  ankylo: { tail: 0.38, neck: 0.05, head: 0.1, neckUp: 0, headTilt: 0.1, girth: 0.11, wide: 1.6, hip: 0.13, shoulder: 0.12, arms: 0, headH: 0.6, snout: 0.25, legs: 4, tip: 0.3 },
  hadro: { tail: 0.42, neck: 0.13, head: 0.13, neckUp: 0.55, headTilt: 0.35, girth: 0.11, wide: 0.75, hip: 0.27, shoulder: 0.17, arms: 0, headH: 0.5, snout: 0.35, legs: 4, tip: 0.35 },
  ptero: { tail: 0.08, neck: 0.22, head: 0.33, neckUp: 0.75, headTilt: 0.35, girth: 0.07, wide: 0.9, hip: 0.16, shoulder: 0, arms: 0, headH: 0.25, snout: 0.85, legs: 2, tip: 0.5 },
  bird: { tail: 0.45, neck: 0.12, head: 0.13, neckUp: 0.7, headTilt: 0.1, girth: 0.085, wide: 0.9, hip: 0.27, shoulder: 0, arms: 0.2, headH: 0.6, snout: 0.6, legs: 2, tip: 0.6 },
};

export interface Rig {
  mesh: THREE.SkinnedMesh;
  mat: THREE.MeshStandardMaterial;
  spec: DinoSpec;
  b: Record<string, THREE.Bone>;
  /** bones of the spine, tail tip → head */
  tail: THREE.Bone[]; neck: THREE.Bone[];
  legs: { root: THREE.Bone; knee: THREE.Bone; ankle: THREE.Bone; front: boolean; side: number }[];
  arms: { root: THREE.Bone; elbow: THREE.Bone; hand: THREE.Bone; side: number }[];
  wings: { root: THREE.Bone; elbow: THREE.Bone; wrist: THREE.Bone; side: number }[];
  rootY: number;
}

const cache = new Map<string, { geo: THREE.BufferGeometry; build: () => Omit<Rig, 'mesh' | 'mat' | 'spec'> & { skeletonBones: THREE.Bone[] } }>();

/** build (or copy) a dinosaur; `key` caches the geometry for the species */
export function makeDino(key: string, s: DinoSpec): Rig {
  let hit = cache.get(key);
  if (!hit) { const g = build(s); hit = g; cache.set(key, g); }
  const r = hit.build();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: s.gold ? 0.35 : 0.72, metalness: s.gold ? 0.55 : 0, side: THREE.DoubleSide });
  if (s.gold) mat.emissive = C('#3a2400');
  const mesh = new THREE.SkinnedMesh(hit.geo, mat);
  mesh.add(r.skeletonBones[0]);
  mesh.bind(new THREE.Skeleton(r.skeletonBones));
  mesh.frustumCulled = false;
  return { mesh, mat, spec: s, b: r.b, tail: r.tail, neck: r.neck, legs: r.legs, arms: r.arms, wings: r.wings, rootY: r.rootY };
}

function build(s: DinoSpec) {
  const P = PLANS[s.plan];
  const tail = s.tail ?? P.tail, neck = s.neck ?? P.neck, head = s.head ?? P.head, up = s.neckUp ?? P.neckUp;
  const g = s.girth ?? P.girth, wide = s.wide ?? P.wide, legs4 = P.legs === 4;
  const hip = s.hip || P.hip, sh = s.shoulder || P.shoulder || hip;
  const headH = s.headH ?? P.headH, snout = s.snout ?? P.snout, tilt = s.headTilt ?? P.headTilt;
  const flyer = s.plan === 'ptero' || s.plan === 'bird';
  const body = Math.max(0.12, 1 - tail - neck * Math.cos(up) - head * Math.cos(tilt));
  const back = C(s.back), belly = C(s.belly), accent = C(s.accent ?? s.back).lerp(C('#ffffff'), s.accent ? 0 : 0.25);
  const stripe = s.stripes ? C(s.stripes) : null, spot = s.spots ? C(s.spots) : null;
  const k = new Kit();

  // ---- the spine: key points from the tail tip to the end of the neck
  const hipZ = -body / 2, shZ = body / 2;
  const spineHip = hip + g * 0.2, spineSh = (legs4 ? sh : hip + body * 0.25) + g * 0.2;
  const tipY = spineHip * P.tip;
  interface Key { p: THREE.Vector3; w: number; h: number }
  const keys: Key[] = [];
  for (const t of [1, 0.8, 0.6, 0.4, 0.2]) {
    const y = spineHip + (tipY - spineHip) * Math.pow(t, 1.4);
    const r = g * 0.78 * Math.pow(1 - t, 0.85) + 0.004;
    keys.push({ p: V(0, y, hipZ - tail * t), w: r * Math.min(wide, 1.2), h: r });
  }
  keys.push({ p: V(0, spineHip, hipZ), w: g * wide * 0.9, h: g * 0.95 });           // hip
  keys.push({ p: V(0, (spineHip + spineSh) / 2 + (s.plan === 'sauropod' ? g * 0.15 : 0), 0), w: g * wide, h: g * (s.plan === 'hadro' ? 1.1 : 1) }); // belly
  keys.push({ p: V(0, spineSh, shZ), w: g * wide * 0.85, h: g * 0.85 });             // shoulders
  const neckR0 = g * 0.62, neckR1 = Math.max(head * headH * 0.32, g * 0.22);
  const nEnd = V(0, spineSh + neck * Math.sin(up), shZ + neck * Math.cos(up));
  const nMid1 = V(0, spineSh + neck * Math.sin(up) * 0.36, shZ + neck * Math.cos(up) * 0.34);
  const nMid2 = V(0, spineSh + neck * Math.sin(up) * 0.7, shZ + neck * Math.cos(up) * 0.67);
  keys.push({ p: nMid1, w: (neckR0 * 0.65 + neckR1 * 0.35) * 0.9, h: neckR0 * 0.65 + neckR1 * 0.35 });
  keys.push({ p: nMid2, w: (neckR0 * 0.35 + neckR1 * 0.65) * 0.9, h: neckR0 * 0.35 + neckR1 * 0.65 });
  keys.push({ p: nEnd, w: neckR1 * 0.9, h: neckR1 });

  // ---- bones along the spine
  const root = k.bone('root', keys[6].p, null);
  const bHip = k.bone('hip', keys[5].p, root);
  const tb: number[] = []; let par = bHip;
  for (let i = 4; i >= 1; i--) { par = k.bone('tail' + (5 - i), keys[i].p, par); tb.push(par); }
  const bChest = k.bone('chest', keys[7].p, root);
  const bN1 = k.bone('neck1', keys[8].p, bChest), bN2 = k.bone('neck2', keys[9].p, bN1);
  const bHead = k.bone('head', keys[10].p, bN2);
  // key → bone, for weighting the skin
  const keyBone = [tb[3], tb[3], tb[2], tb[1], tb[0], bHip, root, bChest, bN1, bN2, bHead];

  // ---- the body tube, bending with the spine
  const curve = new THREE.CatmullRomCurve3(keys.map(k2 => k2.p), false, 'centripetal');
  const RING = 12, segs: { p: THREE.Vector3; w: number; h: number; kf: number }[] = [];
  const total = keys.reduce((a, k2, i) => i ? a + k2.p.distanceTo(keys[i - 1].p) : 0, 0);
  for (let i = 0; i < keys.length - 1; i++) {
    const n = Math.max(2, Math.round(keys[i].p.distanceTo(keys[i + 1].p) / total * 44));
    for (let j = 0; j < n; j++) {
      const f = j / n, kf = i + f;
      segs.push({ p: curve.getPoint(kf / (keys.length - 1)), w: THREE.MathUtils.lerp(keys[i].w, keys[i + 1].w, f), h: THREE.MathUtils.lerp(keys[i].h, keys[i + 1].h, f), kf });
    }
  }
  const last = keys.length - 1; segs.push({ p: keys[last].p.clone(), w: keys[last].w, h: keys[last].h, kf: last });
  {
    const pos: number[] = [], col: number[] = [], si: number[] = [], sw: number[] = [], idx: number[] = [];
    const tang = V(), side = V(1, 0, 0), upv = V();
    segs.forEach((sg, i) => {
      const a = segs[Math.max(0, i - 1)].p, b = segs[Math.min(segs.length - 1, i + 1)].p;
      tang.copy(b).sub(a).normalize(); upv.crossVectors(tang, side).normalize().negate();
      if (upv.y < 0) upv.negate();
      const b0 = keyBone[Math.floor(sg.kf)], b1 = keyBone[Math.min(last, Math.ceil(sg.kf))], f = sg.kf - Math.floor(sg.kf);
      for (let r = 0; r < RING; r++) {
        const ang = r / RING * Math.PI * 2, ca = Math.cos(ang), sa = Math.sin(ang);
        // a little flatter belly than back
        const yy = sa > 0 ? sa : sa * 0.85;
        const p = sg.p.clone().addScaledVector(side, ca * sg.w).addScaledVector(upv, yy * sg.h);
        pos.push(p.x, p.y, p.z);
        const c = back.clone().lerp(belly, THREE.MathUtils.smoothstep(-sa, -0.1, 0.55));
        if (stripe && sa > -0.1 && Math.sin(sg.kf * 5.5) > 0.45) c.lerp(stripe, 0.8);
        if (spot && sa > 0 && hash(i * 31 + r * 7) > 0.8) c.lerp(spot, 0.85);
        col.push(c.r, c.g, c.b);
        si.push(b0, b1, 0, 0); sw.push(1 - f, f, 0, 0);
      }
    });
    for (let i = 0; i < segs.length - 1; i++) for (let r = 0; r < RING; r++) {
      const a = i * RING + r, b = i * RING + (r + 1) % RING, c2 = (i + 1) * RING + r, d = (i + 1) * RING + (r + 1) % RING;
      idx.push(a, b, c2, b, d, c2);
    }
    // close the tail tip
    const tipI = pos.length / 3, tp = segs[0].p.clone().add(V(0, 0, -0.01));
    pos.push(tp.x, tp.y, tp.z); col.push(back.r, back.g, back.b); si.push(keyBone[0], 0, 0, 0); sw.push(1, 0, 0, 0);
    for (let r = 0; r < RING; r++) idx.push(tipI, (r + 1) % RING, r);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx); geo.computeVertexNormals();
    const ng = geo.toNonIndexed();
    // carry the other attributes through the un-indexing
    const un = (arr: number[], size: number) => { const out = new Float32Array(idx.length * size); idx.forEach((v, i) => { for (let c3 = 0; c3 < size; c3++) out[i * size + c3] = arr[v * size + c3]; }); return out; };
    ng.setAttribute('color', new THREE.BufferAttribute(un(col, 3), 3));
    ng.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(Uint16Array.from(un(si, 4)), 4));
    ng.setAttribute('skinWeight', new THREE.BufferAttribute(un(sw, 4), 4));
    k.addWeighted(ng);
  }
  const spineAt = (kf: number) => { const i = Math.min(segs.length - 1, segs.findIndex(sg => sg.kf >= kf)); return segs[i < 0 ? segs.length - 1 : i]; };
  const boneAt = (kf: number) => keyBone[Math.round(Math.min(last, Math.max(0, kf)))];

  // ---- the head (skull, jaw, eyes) on the head bone
  const hp = keys[10].p, HL = head, HH = head * headH;
  const headQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt, 0, 0));
  const toHead = (v: THREE.Vector3) => v.clone().applyQuaternion(headQ).add(hp);
  const lng = s.longSnout ? 1 : 0;
  const skullAt = (u0: number) => {
    const u = Math.max(0, Math.min(1.1, u0));
    // height, width and centre of the skull at u (0 back … 1 nose)
    let h = HH * (1 - (0.45 + 0.3 * lng) * Math.pow(u, 1.3) * (0.4 + snout * 0.9));
    let w = HH * (0.95 - 0.25 * lng) * (1 - 0.5 * Math.pow(u, 1.1) * (0.3 + snout * 0.8));
    if (s.beak === 'duck') { w = HH * 0.7 * (1 - 0.15 * u); h *= u > 0.55 ? 0.75 : 1; }
    const yc = -(HH - h) * 0.35;
    return { h: Math.max(h, HH * 0.12), w: Math.max(w, HH * 0.12), yc };
  };
  {
    const N = 9, R = 12, pos: number[] = [], idx: number[] = [];
    const z0 = -HL * 0.08;
    for (let i = 0; i <= N; i++) {
      const u = i / N, { h, w, yc } = skullAt(u), z = z0 + u * (HL + HL * 0.08);
      for (let r = 0; r < R; r++) { const a = r / R * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a); pos.push(ca * w * 0.5, yc + (sa > 0 ? sa : sa * 0.7) * h * 0.5, z); }
    }
    for (let i = 0; i < N; i++) for (let r = 0; r < R; r++) { const a = i * R + r, b = i * R + (r + 1) % R, c2 = (i + 1) * R + r, d = (i + 1) * R + (r + 1) % R; idx.push(a, b, c2, b, d, c2); }
    const cb = pos.length / 3; pos.push(0, skullAt(0).yc, z0 - HL * 0.06); for (let r = 0; r < R; r++) idx.push(cb, r, (r + 1) % R);
    const cn = pos.length / 3; const tip = skullAt(1); pos.push(0, tip.yc, z0 + HL * 1.1); for (let r = 0; r < R; r++) idx.push(cn, N * R + (r + 1) % R, N * R + r);
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); sg.setIndex(idx);
    sg.applyQuaternion(headQ); sg.translate(hp.x, hp.y, hp.z);
    const beakC = s.beak === 'duck' ? C('#d9b36a') : C('#3b3530').lerp(back, 0.35);
    k.add(sg, (p, n) => {
      const local = p.clone().sub(hp).applyQuaternion(headQ.clone().invert());
      const u = (local.z - z0) / HL;
      let c = back.clone().lerp(belly, THREE.MathUtils.smoothstep(-n.y, 0.1, 0.6));
      if (s.beak && u > 0.72) c = beakC.clone();
      return c;
    }, bHead);
  }
  // jaw, hinged at the back
  const jawPivot = toHead(V(0, -HH * 0.18, HL * 0.05));
  const bJaw = k.bone('jaw', jawPivot, bHead);
  {
    const N = 6, R = 8, pos: number[] = [], idx: number[] = [];
    for (let i = 0; i <= N; i++) {
      const u = 0.08 + i / N * 0.85, { w } = skullAt(u), h = HH * (0.3 - 0.15 * u), z = u * HL;
      for (let r = 0; r < R; r++) { const a = r / R * Math.PI * 2; pos.push(Math.cos(a) * w * 0.42, -HH * 0.28 + Math.sin(a) * h * 0.5, z); }
    }
    for (let i = 0; i < N; i++) for (let r = 0; r < R; r++) { const a = i * R + r, b = i * R + (r + 1) % R, c2 = (i + 1) * R + r, d = (i + 1) * R + (r + 1) % R; idx.push(a, b, c2, b, d, c2); }
    const jg = new THREE.BufferGeometry(); jg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); jg.setIndex(idx);
    jg.applyQuaternion(headQ); jg.translate(hp.x, hp.y, hp.z);
    k.add(jg, (_p, n) => belly.clone().lerp(back, THREE.MathUtils.smoothstep(n.y, 0.3, 0.9) * 0.5), bJaw);
    // a pink mouth inside
    k.add(xf(new THREE.BoxGeometry(skullAt(0.5).w * 0.6, HH * 0.04, HL * 0.7), toHead(V(0, -HH * 0.2, HL * 0.48)), new THREE.Euler(tilt, 0, 0)), C('#d8566a'), bJaw);
    if (s.teeth) for (const sd of [1, -1]) for (let i = 0; i < 5; i++) {
      const u = 0.42 + i * 0.11, { w, yc, h } = skullAt(u);
      k.add(cone(toHead(V(sd * w * 0.38, yc - h * 0.32, u * HL)), V(0, -1, 0).applyQuaternion(headQ), HH * 0.14, HH * 0.04, 4), C('#fffbea'), bHead);
    }
  }
  // eyes: big and friendly
  {
    const u = s.plan === 'ptero' ? 0.18 : 0.26, sk = skullAt(u);
    const er = Math.min(HH * (s.plan === 'sauropod' ? 0.2 : 0.17), HL * 0.12) * (s.plan === 'ptero' ? 1.6 : 1);
    for (const sd of [1, -1]) {
      const c = toHead(V(sd * sk.w * 0.43, sk.yc + sk.h * 0.2, u * HL));
      const out = V(sd, 0.25, 0.35).normalize().applyQuaternion(headQ);
      k.add(blob(c, [er, er, er]), C('#ffffff'), bHead);
      k.add(blob(c.clone().addScaledVector(out, er * 0.55), [er * 0.58, er * 0.62, er * 0.58]), C('#1d1a24'), bHead);
      k.add(blob(c.clone().addScaledVector(out, er * 0.95).add(V(0, er * 0.25, 0)), [er * 0.16, er * 0.16, er * 0.16], undefined, 0), C('#ffffff'), bHead);
    }
  }

  // ---- head decorations
  const top = (u: number) => { const sk = skullAt(u); return toHead(V(0, sk.yc + sk.h * 0.48, u * HL)); };
  const hornC = C(s.horns?.color ?? '#f3e9d2');
  if (s.horns?.nose) k.add(cone(top(0.78), V(0, 1, 0.45).applyQuaternion(headQ), HL * s.horns.nose, HL * s.horns.nose * 0.22), hornC, bHead);
  if (s.horns?.brow) for (const sd of [1, -1]) { const sk = skullAt(0.3); k.add(cone(toHead(V(sd * sk.w * 0.3, sk.yc + sk.h * 0.45, 0.3 * HL)), V(sd * 0.25, 1, 0.55).applyQuaternion(headQ), HL * s.horns.brow, HL * s.horns.brow * 0.2), hornC, bHead); }
  if (s.horns?.cheek) for (const sd of [1, -1]) { const sk = skullAt(0.2); k.add(cone(toHead(V(sd * sk.w * 0.48, sk.yc - sk.h * 0.1, 0.2 * HL)), V(sd, -0.2, 0.1).applyQuaternion(headQ), HL * s.horns.cheek, HL * s.horns.cheek * 0.25), hornC, bHead); }
  if (s.frill) {
    const F = s.frill, fc = C(F.color ?? s.accent ?? s.back), R0 = HH * F.size * 1.1;
    const shape: [number, number][] = []; const n = 14;
    for (let i = 0; i <= n; i++) { const a = -Math.PI * 0.55 + Math.PI * 1.1 * i / n; shape.push([Math.sin(a) * R0, Math.cos(a) * R0 + R0 * 0.1]); }
    shape.push([0, -R0 * 0.2]);
    // the fan stands across the neck: drawn in x/y, faces backwards
    const s2 = new THREE.Shape(shape.map(([x, y]) => new THREE.Vector2(x, y)));
    const fg = new THREE.ExtrudeGeometry(s2, { depth: HL * 0.05, bevelEnabled: false });
    const fq = new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt - (F.up ?? 0.55), 0, 0));
    xf(fg, toHead(V(0, skullAt(0).yc + HH * 0.15, -HL * 0.02)), fq);
    k.add(fg, (_p, nn) => fc.clone().lerp(back, Math.abs(nn.z) > 0.5 ? 0 : 0.4), bHead);
    if (F.spikes) for (let i = 0; i < F.spikes; i++) {
      const a = -Math.PI * 0.5 + Math.PI * i / (F.spikes - 1);
      const p = V(Math.sin(a) * R0, Math.cos(a) * R0 + R0 * 0.1, 0).applyQuaternion(fq).add(toHead(V(0, skullAt(0).yc + HH * 0.15, -HL * 0.02)));
      k.add(cone(p, V(Math.sin(a), Math.cos(a), 0).applyQuaternion(fq), R0 * 0.55, R0 * 0.09, 5), hornC, bHead);
    }
  }
  if (s.crest) {
    const cc = C(s.crest.color ?? s.accent ?? '#e8643a'), S = s.crest.size * HL;
    const sk0 = skullAt(0.35), base = top(0.35);
    const put = (g2: THREE.BufferGeometry, at: THREE.Vector3, rx = 0) => xf(g2, at, new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt + rx, 0, 0)));
    switch (s.crest.kind) {
      case 'tube': k.add(limb(top(0.4), toHead(V(0, sk0.yc + sk0.h * 0.5 + S * 0.35, -S)), HH * 0.13, HH * 0.09), cc, bHead); break;
      case 'helmet': k.add(put(fin(Array.from({ length: 11 }, (_, i) => { const a = Math.PI * i / 10; return [Math.cos(a) * S * 0.5, Math.sin(a) * S * 0.55] as [number, number]; }), HH * 0.25), top(0.3)), cc, bHead); break;
      case 'hatchet': k.add(put(fin([[S * 0.3, 0], [S * 0.1, S * 0.6], [-S * 0.5, S * 0.7], [-S * 0.35, 0]], HH * 0.12), top(0.3)), cc, bHead); break;
      case 'double': for (const sd of [1, -1]) k.add(put(fin([[S * 0.6, 0], [S * 0.4, S * 0.35], [-S * 0.2, S * 0.5], [-S * 0.4, 0]], HH * 0.06), top(0.45).add(V(sd * sk0.w * 0.18, 0, 0))), cc, bHead); break;
      case 'fan': k.add(put(fin([[S * 0.2, 0], [0, S * 0.8], [-S * 0.6, S * 0.6], [-S * 0.4, 0]], HH * 0.06), top(0.2)), cc, bHead); break;
      case 'blade': k.add(put(fin([[S * 0.15, 0], [-S * 1.1, S * 0.35], [-S * 1.2, S * 0.2], [-S * 0.2, -S * 0.05]], HH * 0.08), top(0.15)), cc, bHead); break;
      case 'sail': k.add(put(fin([[S * 0.5, 0], [S * 0.1, S * 0.9], [-S * 0.6, S * 1.1], [-S * 0.8, S * 0.5], [-S * 0.4, 0]], HH * 0.04), top(0.35)), cc, bHead); break;
      case 'antler': { const a0 = top(0.1); const a1 = toHead(V(0, sk0.yc + S * 1.1, -S * 0.25)); k.add(limb(a0, a1, HH * 0.06, HH * 0.035), cc, bHead); k.add(limb(a1.clone().lerp(a0, 0.35), toHead(V(0, sk0.yc + S * 0.8, -S * 0.9)), HH * 0.04, HH * 0.02), cc, bHead); break; }
      case 'bump': k.add(blob(top(0.55), [HH * 0.2 * s.crest.size * 3, HH * 0.18 * s.crest.size * 3, HH * 0.3 * s.crest.size * 3]), cc, bHead); break;
      case 'keel': for (const u of [0.85]) k.add(put(fin([[S * 0.3, 0], [0, -S * 0.4], [-S * 0.3, 0]], HH * 0.05), top(u).add(V(0, -HH * 0.45, 0))), cc, bHead); break;
      case 'tuft': for (let i = 0; i < 4; i++) k.add(cone(top(0.2 - i * 0.08), V(0, 1, -0.6 - i * 0.3).applyQuaternion(headQ), S * (0.7 - i * 0.1), HH * 0.05, 4), cc, bHead); break;
    }
  }
  if (s.dome) {
    const sk = skullAt(0.25), dc = C(s.accent ?? '#d9c4a0');
    k.add(blob(toHead(V(0, sk.yc + sk.h * 0.45, 0.25 * HL)), [sk.w * 0.55 * s.dome, sk.h * 0.55 * s.dome, HL * 0.3 * s.dome], new THREE.Euler(tilt, 0, 0), 2), dc, bHead);
    for (let i = 0; i < 7; i++) { const a = -Math.PI / 2 + Math.PI * i / 6; k.add(cone(toHead(V(Math.sin(a) * sk.w * 0.5, sk.yc + sk.h * 0.25, (0.1 + Math.cos(a) * -0.12) * HL)), V(Math.sin(a), 0.4, -0.5), HH * 0.18, HH * 0.05, 4), C('#efe5cf'), bHead); }
  }

  // ---- along the back
  const backTop = (kf: number, extra = 0) => { const sg = spineAt(kf); return sg.p.clone().add(V(0, sg.h * 0.92 + extra, 0)); };
  if (s.plates) {
    const n = s.plates.n ?? 13, pc = C(s.plates.color ?? s.accent ?? '#d8723a');
    for (let i = 0; i < n; i++) {
      const kf = 1.2 + (9.2 - 1.2) * i / (n - 1), sz = s.plates.size * g * (0.45 + Math.sin(Math.PI * i / (n - 1)) * 1.1);
      const sd = i % 2 ? 1 : -1;
      const pl = fin([[sz * 0.45, 0], [0, sz], [-sz * 0.45, 0], [0, -sz * 0.2]], sz * 0.1);
      xf(pl, backTop(kf, -sz * 0.15).add(V(sd * g * 0.12, 0, 0)), new THREE.Euler(0, 0, sd * 0.12));
      k.add(pl, (_p, nn) => pc.clone().lerp(C('#ffffff'), Math.max(0, nn.y) * 0.15), boneAt(kf));
    }
  }
  if (s.sail) {
    const sc = C(s.sail.color ?? s.accent ?? '#e85a3a'), from = s.sail.from ?? 4.5, to = s.sail.to ?? 8;
    const pts = segs.filter(sg => sg.kf >= from && sg.kf <= to);
    const pos: number[] = [], si: number[] = [], sw: number[] = [], col: number[] = [], idx: number[] = [];
    pts.forEach((sg, i) => {
      const f = (sg.kf - from) / (to - from), hh = s.sail!.h * Math.sin(Math.PI * Math.min(1, Math.max(0, f)) * 0.98 + 0.03) * (1 + 0.15 * Math.sin(f * 18));
      const b0 = keyBone[Math.floor(sg.kf)], b1 = keyBone[Math.min(last, Math.ceil(sg.kf))], w = sg.kf - Math.floor(sg.kf);
      for (const yy of [sg.h * 0.8, sg.h * 0.8 + hh]) { pos.push(0, sg.p.y + yy, sg.p.z); si.push(b0, b1, 0, 0); sw.push(1 - w, w, 0, 0); const c = yy > sg.h ? sc.clone().lerp(C('#ffffff'), 0.1) : sc.clone().lerp(back, 0.4); col.push(c.r, c.g, c.b); }
      if (i) { const a = (i - 1) * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    });
    if (pts.length > 1) {
      const sg2 = new THREE.BufferGeometry(); sg2.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); sg2.setIndex(idx); sg2.computeVertexNormals();
      const ng = sg2.toNonIndexed();
      const un = (arr: number[], size: number) => { const out = new Float32Array(idx.length * size); idx.forEach((v, i) => { for (let c3 = 0; c3 < size; c3++) out[i * size + c3] = arr[v * size + c3]; }); return out; };
      ng.setAttribute('color', new THREE.BufferAttribute(un(col, 3), 3)); ng.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(Uint16Array.from(un(si, 4)), 4)); ng.setAttribute('skinWeight', new THREE.BufferAttribute(un(sw, 4), 4));
      k.addWeighted(ng);
    }
  }
  if (s.armor) {
    const ac = C(s.accent ?? '#8a7a5a');
    for (let kf = 3.2; kf <= 8.2; kf += 0.42) for (const off of [-0.75, -0.35, 0, 0.35, 0.75]) {
      const sg = spineAt(kf), a = off * 1.3, p = sg.p.clone().add(V(Math.sin(a) * sg.w * 0.98, Math.cos(a) * sg.h * 0.95, 0));
      k.add(cone(p, V(Math.sin(a) * 1.2, Math.cos(a), 0), g * 0.22 * s.armor, g * 0.1 * s.armor, 5), ac, boneAt(kf));
    }
    for (const sd of [1, -1]) for (let kf = 4.5; kf <= 7.6; kf += 0.6) { const sg = spineAt(kf); k.add(cone(sg.p.clone().add(V(sd * sg.w * 0.95, 0, 0)), V(sd, 0.1, 0), g * 0.35 * s.armor, g * 0.08 * s.armor, 4), ac, boneAt(kf)); }
  }
  if (s.club) { const tp = spineAt(0.3).p; for (const sd of [1, -1]) k.add(blob(tp.clone().add(V(sd * g * 0.22 * s.club, 0, 0)), [g * 0.32 * s.club, g * 0.22 * s.club, g * 0.3 * s.club]), C(s.accent ?? '#8a7a5a'), tb[3]); }
  if (s.spikes?.tail) {
    const sc = C(s.spikes.color ?? '#efe5cf');
    for (const kf of [0.4, 0.9]) for (const sd of [1, -1]) { const sg = spineAt(kf); k.add(cone(sg.p.clone().add(V(sd * sg.w * 0.6, sg.h * 0.5, 0)), V(sd * 0.9, 0.7, -0.45), g * s.spikes.tail, g * s.spikes.tail * 0.15, 5), sc, boneAt(kf)); }
  }
  if (s.spikes?.shoulder) {
    const sc = C(s.spikes.color ?? '#efe5cf');
    for (const kf of [6.8, 7.3, 7.8]) for (const sd of [1, -1]) { const sg = spineAt(kf); k.add(cone(sg.p.clone().add(V(sd * sg.w * 0.85, sg.h * 0.1, 0)), V(sd, 0.35, -0.2), g * s.spikes.shoulder, g * s.spikes.shoulder * 0.17, 5), sc, boneAt(kf)); }
  }
  if (s.vane) { const sg = spineAt(0.05); k.add(xf(fin([[g * 0.9, 0], [0, g * 0.7], [-g * 0.9, 0], [0, -g * 0.7]], g * 0.08), sg.p.clone().add(V(0, 0, -g * 0.5))), C(s.vane), tb[3]); }
  if (s.crown) {
    const sk = skullAt(0.3), c0 = toHead(V(0, sk.yc + sk.h * 0.5, 0.3 * HL)), R = Math.max(sk.w * 0.45, HH * 0.3), gc = C('#ffd23a');
    k.add(xf(new THREE.CylinderGeometry(R, R * 0.92, R * 0.6, 12, 1, true), c0.clone().add(V(0, R * 0.25, 0))), gc, bHead);
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; k.add(cone(c0.clone().add(V(Math.cos(a) * R, R * 0.5, Math.sin(a) * R)), V(0, 1, 0), R * 0.7, R * 0.22, 4), gc, bHead); }
    k.add(blob(c0.clone().add(V(0, R * 0.25, R * 0.98)), [R * 0.2, R * 0.2, R * 0.12], undefined, 0), C('#e8304a'), bHead);
  }
  if (s.feathers?.tail) { const fc = C(s.feathers.color); for (let i = 0; i < 7; i++) { const a = (i - 3) * 0.28, sg = spineAt(0.2 + i * 0.12); k.add(cone(sg.p, V(Math.sin(a), 0.05, -1), tail * 0.28, g * 0.12, 3), fc, tb[3]); } }

  // ---- legs
  const legInfo: Rig['legs'] = [] as any, legIdx: { root: number; knee: number; ankle: number; front: boolean; side: number }[] = [];
  const legKinds: { front: boolean; z: number; y: number; at: number }[] = [{ front: false, z: hipZ, y: hip, at: bHip }];
  if (legs4) legKinds.push({ front: true, z: shZ - g * 0.2, y: sh, at: bChest });
  const theropodLeg = !legs4;
  for (const L of legKinds) for (const sd of [1, -1]) {
    const H = L.y, xw = (L.front ? keys[7].w : keys[5].w) * 0.78 * sd;
    let pts: THREE.Vector3[];
    if (theropodLeg) {
      // thigh forward, shin back, foot forward: a bird's leg
      const raw = [V(0, 0, 0), V(0, -0.42, 0.2), V(0, -0.8, 0.02), V(0, -1.02, 0.1)];
      const scale = H / 1.02; pts = raw.map(p => p.multiplyScalar(scale).add(V(xw, H, L.z)));
    } else {
      const bend = L.front ? -0.04 : 0.06;
      pts = [V(0, 0, 0), V(0, -0.5, bend), V(0, -0.94, 0), V(0, -1, 0.02)].map(p => p.multiplyScalar(H).add(V(xw, H, L.z)));
    }
    const r0 = (L.front ? g * 0.42 : g * 0.62) * (s.plan === 'sauropod' ? 1.15 : 1), r1 = r0 * (theropodLeg ? 0.48 : 0.62), r2 = r1 * 0.85;
    const bRoot = k.bone((L.front ? 'arm' : 'leg') + sd, pts[0], L.at), bKnee = k.bone('knee' + sd, pts[1], bRoot), bAnkle = k.bone('ankle' + sd, pts[2], bKnee);
    const legPaint: Paint = (_p, n) => back.clone().lerp(belly, THREE.MathUtils.smoothstep(-n.y, 0, 0.8) * 0.5).multiplyScalar(0.95);
    k.add(blob(pts[0].clone().lerp(pts[1], 0.3).add(V(-xw * 0.15, 0, 0)), [r0 * 0.85, pts[0].distanceTo(pts[1]) * 0.75, r0 * 1.1], new THREE.Euler(Math.atan2(pts[1].z - pts[0].z, pts[0].y - pts[1].y), 0, 0), 1), legPaint, bRoot);
    k.add(limb(pts[1], pts[2], r1, r2), legPaint, bKnee);
    if (theropodLeg) {
      k.add(limb(pts[2], pts[3], r2, r2 * 0.8, 5), legPaint, bAnkle);
      for (const a of [-0.45, 0, 0.45]) k.add(cone(pts[3], V(Math.sin(a), -0.05, Math.cos(a)), H * 0.16, r2 * 0.32, 4), C(s.back).multiplyScalar(0.7), bAnkle);
      if (s.sickle) k.add(cone(pts[3].clone().add(V(0, H * 0.04, 0.02)), V(0, 0.8, 0.6), H * 0.12, r2 * 0.25, 4), C('#f0e8dc'), bAnkle);
    } else {
      k.add(xf(new THREE.CylinderGeometry(r2 * 1.15, r2 * 1.3, H * 0.08, 8), pts[3].clone().add(V(0, H * 0.04, 0.01))), C(s.back).multiplyScalar(0.75), bAnkle);
      for (const a of [-0.5, 0, 0.5]) k.add(blob(pts[3].clone().add(V(Math.sin(a) * r2 * 1.05, H * 0.025, Math.cos(a) * r2 * 1.05)), [r2 * 0.28, r2 * 0.2, r2 * 0.3], undefined, 0), C('#efe5cf'), bAnkle);
    }
    if (s.feathers?.legs) k.add(cone(pts[1], V(0, -0.3, -1), H * 0.4, r1, 3), C(s.feathers.color), bKnee);
    legIdx.push({ root: bRoot, knee: bKnee, ankle: bAnkle, front: L.front, side: sd });
  }
  // the lowest foot point is the ground
  // ---- arms (bipeds) and wings
  const armIdx: { root: number; elbow: number; hand: number; side: number }[] = [], wingIdx: { root: number; elbow: number; wrist: number; side: number }[] = [];
  const arms = s.arms ?? P.arms;
  if (!legs4 && !s.wings && arms > 0) for (const sd of [1, -1]) {
    const a0 = keys[7].p.clone().add(V(sd * keys[7].w * 0.8, -keys[7].h * 0.45, -g * 0.1));
    const a1 = a0.clone().add(V(sd * arms * 0.1, -arms * 0.5, arms * 0.2)), a2 = a1.clone().add(V(0, -arms * 0.15, arms * 0.45));
    const bR = k.bone('sh' + sd, a0, bChest), bE = k.bone('el' + sd, a1, bR), bH = k.bone('hand' + sd, a2, bE);
    const ar = Math.max(g * 0.12, arms * 0.12);
    k.add(limb(a0, a1, ar, ar * 0.75), back, bR); k.add(limb(a1, a2, ar * 0.75, ar * 0.55), back, bE);
    const cl = s.claws ?? 0.25;
    for (const a of [-0.3, 0.3]) k.add(cone(a2, V(Math.sin(a), -0.6, 0.6), arms * cl, ar * 0.3, 4), C('#efe5cf'), bH);
    if (s.feathers?.arms) for (let i = 0; i < 4; i++) k.add(cone(a1.clone().lerp(a2, i / 3), V(sd * 0.2, -0.4, -1), arms * 0.45, ar * 0.6, 3), C(s.feathers.color), i < 2 ? bE : bH);
    armIdx.push({ root: bR, elbow: bE, hand: bH, side: sd });
  }
  if (s.wings) {
    const span = s.wings.span / 2, wc = C(s.wings.color ?? s.belly), fe = !!s.wings.feathered;
    for (const sd of [1, -1]) {
      const a0 = keys[7].p.clone().add(V(sd * keys[7].w * 0.6, keys[7].h * 0.3, 0));
      const a1 = a0.clone().add(V(sd * span * 0.3, span * 0.05, -span * 0.05)), a2 = a1.clone().add(V(sd * span * 0.32, 0, span * 0.02)), a3 = a2.clone().add(V(sd * span * 0.4, -span * 0.03, -span * 0.12));
      const bR = k.bone('wing' + sd, a0, bChest), bE = k.bone('welb' + sd, a1, bR), bW = k.bone('wrist' + sd, a2, bE);
      const ar = g * 0.22;
      k.add(limb(a0, a1, ar, ar * 0.7, 5), back, bR); k.add(limb(a1, a2, ar * 0.7, ar * 0.5, 5), back, bE); k.add(limb(a2, a3, ar * 0.4, ar * 0.1, 4), back, bW);
      const trail = (p: THREE.Vector3, back2: number) => p.clone().add(V(0, -g * 0.05, -back2));
      const memb = (pts: THREE.Vector3[], bone: number) => {
        const geo = new THREE.BufferGeometry(); const arr: number[] = [];
        for (let i = 1; i < pts.length - 1; i++) arr.push(...pts[0].toArray(), ...pts[i].toArray(), ...pts[i + 1].toArray());
        geo.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
        k.add(geo, (p) => wc.clone().lerp(back, Math.min(1, Math.abs(p.x) / (span * 1.2)) * 0.25), bone, false);
      };
      if (fe) {
        // feathers: long flat blades fanning back from the arm
        for (let i = 0; i < 9; i++) { const f = i / 8, at = f < 0.5 ? a1.clone().lerp(a2, f * 2) : a2.clone().lerp(a3, (f - 0.5) * 2); k.add(xf(new THREE.BoxGeometry(span * 0.15, g * 0.03, span * (0.35 - f * 0.12)), at.clone().add(V(0, 0, -span * (0.17 - f * 0.05))), new THREE.Euler(0, sd * f * 0.4, 0)), wc.clone().lerp(C(s.feathers?.color ?? s.back), f * 0.6), f < 0.5 ? bE : bW); }
        memb([a0, a1, trail(a1, span * 0.3), trail(a0, span * 0.25)], bR);
      } else {
        memb([a0, a1, trail(a1, span * 0.32), keys[5].p.clone().add(V(sd * keys[5].w, 0, 0))], bR);
        memb([a1, a2, trail(a2, span * 0.25), trail(a1, span * 0.32)], bE);
        memb([a2, a3, trail(a2, span * 0.25)], bW);
      }
      wingIdx.push({ root: bR, elbow: bE, wrist: bW, side: sd });
    }
  }

  // ---- put it together, normalised to one body length (or one wingspan) and standing on the ground
  const geo = mergeGeometries(k.pieces, false)!;
  geo.computeBoundingBox();
  const bb = geo.boundingBox!;
  let minY = Infinity; for (const L of legIdx) minY = Math.min(minY, 0); minY = Math.min(bb.min.y, 0);
  const lift = -bb.min.y; // feet (or the lowest point) on y = 0
  const L = Math.max(bb.max.z - bb.min.z, bb.max.x - bb.min.x) || 1, cz = (bb.max.z + bb.min.z) / 2;
  const m = new THREE.Matrix4().makeScale(1 / L, 1 / L, 1 / L).multiply(new THREE.Matrix4().makeTranslation(0, lift, -cz));
  geo.applyMatrix4(m);
  const at = k.at.map(p => p.clone().add(V(0, lift, -cz)).multiplyScalar(1 / L));
  geo.computeBoundingSphere();

  return {
    geo,
    build: () => {
      // a fresh skeleton for each creature that shares this geometry
      const bones = k.bones.map(b0 => { const b = new THREE.Bone(); b.name = b0.name; return b; });
      k.bones.forEach((b0, i) => {
        const pi = k.bones.indexOf(b0.parent as THREE.Bone);
        bones[i].position.copy(pi >= 0 ? at[i].clone().sub(at[pi]) : at[i]);
        if (pi >= 0) bones[pi].add(bones[i]);
      });
      const byName: Record<string, THREE.Bone> = {}; bones.forEach(b => { byName[b.name] = b; });
      return {
        skeletonBones: bones, b: byName,
        tail: tb.map(i => bones[i]).reverse(), neck: [bones[bN1], bones[bN2], bones[bHead]],
        legs: legIdx.map(l => ({ root: bones[l.root], knee: bones[l.knee], ankle: bones[l.ankle], front: l.front, side: l.side })),
        arms: armIdx.map(a => ({ root: bones[a.root], elbow: bones[a.elbow], hand: bones[a.hand], side: a.side })),
        wings: wingIdx.map(w => ({ root: bones[w.root], elbow: bones[w.elbow], wrist: bones[w.wrist], side: w.side })),
        rootY: at[0].y,
      };
    },
  };
}
const hash = (n: number) => { const x = Math.sin(n * 127.1) * 43758.5453; return x - Math.floor(x); };

// ---------------------------------------------------------------- moving

export type Gait = 'idle' | 'walk' | 'run' | 'fly' | 'flyFast';
export class DinoMotion {
  phase = Math.random() * 10;
  t = Math.random() * 10;
  gait: Gait = 'idle';
  rate = 1;
  /** 0..1: mouth open for a bite */
  bite = 0;
  /** seconds left of a roar */
  roar = 0;
  private w = { walk: 0, run: 0, fly: 0, idle: 1 };
  constructor(public r: Rig) {}
  chomp() { this.bite = 1; }
  shout(s = 1.2) { this.roar = s; }
  update(dt: number) {
    const r = this.r, s = r.spec, flyer = !!s.wings;
    this.t += dt;
    const g = this.gait, target = { walk: g === 'walk' ? 1 : 0, run: g === 'run' ? 1 : 0, fly: g === 'fly' || g === 'flyFast' ? 1 : 0, idle: g === 'idle' ? 1 : 0 };
    for (const k of Object.keys(this.w) as (keyof typeof this.w)[]) this.w[k] += (target[k] - this.w[k]) * Math.min(1, dt * 6);
    const W = this.w, move = W.walk + W.run;
    const hz = (W.walk * 1.4 + W.run * 2.3 + W.fly * (g === 'flyFast' ? 2.8 : 1.6) + W.idle * 0.5) * this.rate;
    this.phase += dt * hz * Math.PI * 2;
    const ph = this.phase, legs4 = r.legs.length === 4;
    const amp = W.walk * 0.45 + W.run * 0.75;
    // legs
    for (const L of r.legs) {
      const off = legs4 ? (L.front ? (L.side > 0 ? Math.PI : 0) : (L.side > 0 ? 0 : Math.PI)) : (L.side > 0 ? 0 : Math.PI);
      const sw = Math.sin(ph + off), lift = Math.max(0, Math.cos(ph + off));
      let x = -sw * amp * (L.front ? 0.8 : 1), knee = lift * amp * 1.1, ankle = -lift * amp * 0.6;
      if (flyer && W.fly > 0.01) { x = x * (1 - W.fly) - 1.0 * W.fly; knee = knee * (1 - W.fly) + 0.9 * W.fly; ankle *= 1 - W.fly; }
      L.root.rotation.x = x; L.knee.rotation.x = knee; L.ankle.rotation.x = ankle;
    }
    // body bob and sway
    const bob = move * Math.abs(Math.sin(ph)) * 0.012 * (1 + W.run) - (legs4 ? 0 : move * 0.006);
    const b = r.b.root;
    b.position.y = r.rootY + bob + W.idle * Math.sin(this.t * 1.6) * 0.003;
    b.rotation.z = move * Math.sin(ph) * (legs4 ? 0.015 : 0.035);
    b.rotation.x = -W.run * 0.06 + (flyer ? W.fly * 0.1 : 0);
    // tail: a slow wave, faster when running
    r.tail.forEach((tb, i) => {
      tb.rotation.y = Math.sin(this.t * (1.1 + move) - i * 0.7) * (0.06 + move * 0.05) * (1 + i * 0.25);
      tb.rotation.x = Math.sin(ph * 2 - i) * move * 0.02 - W.run * 0.03;
    });
    // neck and head: a bob when walking, a look around when standing
    const look = W.idle * Math.sin(this.t * 0.35) * 0.35;
    r.neck[0].rotation.y = look * 0.4; r.neck[1].rotation.y = look * 0.4; r.neck[2].rotation.y = look * 0.4;
    r.neck[0].rotation.x = Math.sin(ph * 2) * move * 0.04 + W.run * 0.12;
    // a roar: head up, mouth wide; a bite: a quick snap
    this.roar = Math.max(0, this.roar - dt); this.bite = Math.max(0, this.bite - dt * 4);
    const ro = this.roar > 0 ? Math.min(1, this.roar * 3, (1.2 - this.roar) * 6 + 0.3) : 0;
    r.neck[1].rotation.x = -ro * 0.35; r.neck[2].rotation.x = -ro * 0.2 + Math.sin(this.t * 0.9) * 0.03 * W.idle;
    const jaw = r.b.jaw; if (jaw) jaw.rotation.x = Math.max(ro * 0.75, Math.sin(this.bite * Math.PI) * 0.6, W.idle * Math.max(0, Math.sin(this.t * 0.5) - 0.9) * 2);
    // arms
    for (const a of r.arms) { a.root.rotation.x = Math.sin(ph + (a.side > 0 ? Math.PI : 0)) * move * 0.25 - ro * 0.4; a.elbow.rotation.x = -0.3 - ro * 0.3; }
    // wings: flap in the air, folded on the ground
    for (const w of r.wings) {
      const flap = Math.sin(ph) * (g === 'flyFast' ? 0.5 : 0.85), glide = g === 'flyFast' ? 0.5 + 0.5 * Math.sign(Math.sin(this.t * 0.7)) : 0;
      const air = W.fly, sd = w.side;
      const fold = 1 - air;
      w.root.rotation.z = sd * (air * flap * (1 - glide * 0.85) - fold * 0.35);
      w.root.rotation.y = sd * fold * 0.8;
      w.root.scale.setScalar(1 - fold * (s.wings!.feathered ? 0.45 : 0.62));
      w.elbow.rotation.z = sd * air * Math.sin(ph - 0.6) * 0.25;
      w.elbow.rotation.y = sd * fold * 0.5;
      w.wrist.rotation.y = sd * fold * 0.6;
      w.wrist.rotation.z = sd * air * Math.sin(ph - 1.1) * 0.35;
    }
  }
}
