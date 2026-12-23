// The people of Lisbon: Microsoft Rocketbox avatars (MIT), all on one skeleton, moved by motion capture.
// Walking, running, standing, talking and phoning are recorded clips, blended by speed. Aiming, punching,
// driving, swimming and going limp are posed on top with a two-bone solver that keeps every elbow and knee
// on its own hinge, so a limb can only fold the way a real one does.
// Character space: +z forward, +x the character's left, +y up.
import { coarseShared, lodReady } from "../core/lod";
import * as THREE from "three";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import { gltf, trim } from "../core/gltf";
import { preset } from "../core/settings";
import { IS_TOUCH } from "../config";

export const CIVILIANS = ["m02", "f01", "m04", "f02", "m06", "f05", "f07", "bm2", "f09", "m09", "f14", "m10", "f15", "bf1", "m17", "f17", "bm7"] as const;
export const COPS = ["psp1", "psp2", "psp3"] as const;
export const STAFF = ["piloto", "bf1", "guarda", "bm7", "medico", "entregas", "obras"] as const;
/** outfits the player can wear (the first is the default) */
export const HERO = "bernardo";
export const OUTFITS = ["bernardo", "m13", "m05", "m02", "m06", "m10", "bm2", "entregas", "obras"] as const;

const protos = new Map<string, THREE.Object3D>();
const pending = new Map<string, Promise<THREE.Object3D | null>>();

// ---------------------------------------------------------------- recorded motion
interface Clip { off: number; frames: number; dur: number; travel: number; phase0: number }
let clipData: Float32Array | null = null, clipBones: string[] = [], STRIDE = 0;
const clips = new Map<string, Clip>();
let clipsP: Promise<void> | null = null;
function loadClips() {
  return (clipsP ??= (async () => {
    const base = import.meta.env.BASE_URL + "models/pessoas/";
    const [m, b] = await Promise.all([fetch(base + "clips.json").then((r) => r.json()), fetch(base + "clips.bin").then((r) => r.arrayBuffer())]);
    clipBones = (m.bones as string[]).map((n) => n.replace(/ /g, "_"));
    STRIDE = 3 + clipBones.length * 4;
    clipData = new Float32Array(b);
    for (const k in m.clips) clips.set(k, { ...m.clips[k], phase0: 0 });
  })());
}

export function loadFolk(key: string): Promise<THREE.Object3D | null> {
  let p = pending.get(key);
  if (p) return p;
  p = Promise.all([gltf.loadAsync(`models/pessoas/${key}.glb`), loadClips(), lodReady]).then(([g]) => { const o = prepare(g.scene); protos.set(key, o); return o; })
    .catch((e) => { console.warn("[folk] could not load", key, e); return null; });
  pending.set(key, p);
  return p;
}
export const folkLoaded = (key: string) => protos.has(key);
export async function loadFolkAll(keys: readonly string[]) {
  if (IS_TOUCH) { for (const k of new Set(keys)) await loadFolk(k); return; } // one at a time: unpacking them all at once is what phones run out of memory on
  await Promise.all([...new Set(keys)].map(loadFolk)); }

function prepare(root: THREE.Object3D) {
  const box = new THREE.Box3();
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh) return;
    m.castShadow = m.receiveShadow = true; m.frustumCulled = false;
    m.geometry.computeBoundingSphere();
    const mat = m.material as THREE.MeshStandardMaterial;
    const q = preset().quality;
    if (q === "low") { mat.normalMap = null; mat.roughnessMap = mat.metalnessMap = null; mat.metalness = 0; mat.roughness = 0.8; }
    for (const t of [mat.map, mat.normalMap, mat.roughnessMap]) if (t) { t.anisotropy = q === "low" ? 1 : 4; trim(t, q === "low" ? 2 : q === "medium" ? 1 : 0); }
    if (mat.alphaTest > 0) mat.shadowSide = THREE.DoubleSide;
    mat.envMapIntensity = 0.8; mat.defines = { ...mat.defines, NOMUD: "" };
    if (m.geometry.index && m.geometry.index.count > 600) m.geometry.userData.lod = coarseShared(m.geometry, 0.2, 0.05);
    box.expandByObject(m);
  });
  root.updateMatrixWorld(true);
  return root;
}

/** a fresh, independently posable copy of a loaded character, or null */
export function makeFolk(key: string): THREE.Object3D | null {
  // phones carry a smaller cast: someone else stands in
  const p = protos.get(key) ?? (protos.size ? [...protos.values()][(key.charCodeAt(0) * 7 + key.charCodeAt(key.length - 1)) % protos.size] : undefined);
  if (!p) return null;
  const c = SkeletonUtils.clone(p);
  let sk: THREE.Skeleton | null = null; // head, body and hair share one skeleton
  c.traverse((o) => { const m = o as THREE.SkinnedMesh; if (m.isSkinnedMesh) { if (sk) m.skeleton = sk; else sk = m.skeleton; } });
  return c;
}

// ---------------------------------------------------------------- the rig
export type Hold = "none" | "pistol" | "rifle" | "melee" | "play";
export interface PoseIn {
  /** cycle phase, radians */
  phase: number;
  /** ground speed, m/s (smoothed) */
  gait: number;
  /** which way the feet travel compared with where the body faces (strafing), radians */
  moveYaw: number;
  hold: Hold;
  aiming: boolean;
  /** aim pitch, radians (+ up) */
  aimPitch: number;
  /** 0..1 progress of a punch (fists) or swing (melee); <0 none */
  strike: number;
  /** which hand punches */
  lefty: boolean;
  /** seated on a bike/boat/heli: 0..1 */
  sit: number;
  /** hands up (surrender / scared) */
  handsUp: number;
  /** recoil kick 0..1 */
  recoil: number;
  /** knocked down / thrown: limbs go loose and flail (0..1) */
  limp?: number;
  /** 0..1 through a kick with the right foot */
  kick?: number;
  /** off the ground: 0..1 */
  air?: number;
  swim?: number;
  /** a recorded gesture to play when standing: "talk", "phone", "listen", "wave", "photo", "text", "sit" */
  act?: string | null;
  /** whole-body riding pose: "ski" (jet ski), "prone" (paddling a board), "surf", "canopy" (under a parachute), "fall" (free fall) */
  stunt?: Stunt | null;
  /** −1..1: leaning into a turn, pulling a brake line; 0..1: stroke, flare or crouch */
  steer?: number; drive?: number;
  /** looking at a phone in the right hand */
  device?: boolean;
  /** holding an umbrella up in the right hand */
  brolly?: boolean;
}
export type Stunt = "ski" | "moto" | "prone" | "surf" | "canopy" | "fall" | "rod" | "mic" | "dance";
export const poseIn = (): PoseIn => ({ phase: 0, gait: 0, moveYaw: 0, hold: "none", aiming: false, aimPitch: 0, strike: -1, lefty: false, sit: 0, handsUp: 0, recoil: 0 });

const B = {
  Hips: "Bip01", Pelvis: "Bip01_Pelvis", Spine: "Bip01_Spine", Spine1: "Bip01_Spine1", Spine2: "Bip01_Spine2", Neck: "Bip01_Neck", Head: "Bip01_Head",
  LeftShoulder: "Bip01_L_Clavicle", LeftArm: "Bip01_L_UpperArm", LeftForeArm: "Bip01_L_Forearm", LeftHand: "Bip01_L_Hand",
  RightShoulder: "Bip01_R_Clavicle", RightArm: "Bip01_R_UpperArm", RightForeArm: "Bip01_R_Forearm", RightHand: "Bip01_R_Hand",
  LeftUpLeg: "Bip01_L_Thigh", LeftLeg: "Bip01_L_Calf", LeftFoot: "Bip01_L_Foot", LeftToeBase: "Bip01_L_Toe0",
  RightUpLeg: "Bip01_R_Thigh", RightLeg: "Bip01_R_Calf", RightFoot: "Bip01_R_Foot", RightToeBase: "Bip01_R_Toe0",
} as const;
type BoneName = keyof typeof B;
const NAMES = Object.keys(B) as BoneName[];
type V3 = THREE.Vector3; type Q4 = THREE.Quaternion;
const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const _m = new THREE.Matrix4(), _x = v3(), _y = v3(), _z = v3(), _a = v3(), _b = v3(), _c = v3(), _d1 = v3(), _d2 = v3(), _n = v3(), _iq = new THREE.Quaternion();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _hq = new THREE.Quaternion(), _cq = new THREE.Quaternion(), ONE = new THREE.Quaternion();
const X = v3(1), Yv = v3(0, 1), Z = v3(0, 0, 1);
/** the rotation whose x axis is d and whose z axis is as near n as it can be */
function frame(d: V3, n: V3, out: Q4) {
  _x.copy(d).normalize(); _z.copy(n).addScaledVector(_x, -n.dot(_x));
  if (_z.lengthSq() < 1e-6) _z.set(-_x.y, _x.x, 0).addScaledVector(_x, 0);
  _z.normalize(); _y.crossVectors(_z, _x);
  return out.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
}
const smooth = (t: number) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };

/** rest-pose measurements, the same for every copy of a character */
interface Rest { w: Map<string, Q4>; p: Map<string, V3>; frame: Map<string, Q4>; hinge: Map<string, V3>; grip: { R: THREE.Matrix4 } }
const rests = new Map<string, Rest>();
const SIDES = [["Left", 1], ["Right", -1]] as const;

export class Rig {
  b = {} as Record<BoneName, THREE.Object3D>;
  /** the bone a weapon is held in */
  hand: THREE.Object3D;
  leftHand: THREE.Object3D;
  rest: Rest;
  sex: "m" | "f";
  private all: THREE.Object3D[] = [];
  private inv = 1;
  private act = ""; private actT = 0; private prevAct = ""; private prevT = 0; private fade = 1;
  private idleSwap = 4 + Math.random() * 10;
  private w = { dev: 0, brl: 0, ski: 0, moto: 0, prone: 0, surf: 0, canopy: 0, fall: 0, rod: 0, mic: 0, dance: 0, arm: 0, sit: 0, up: 0, air: 0, swim: 0, limp: 0, legs: 0, strike: 0 };
  private yawS = 0;
  constructor(public model: THREE.Object3D, public key = "") {
    const byName = new Map<string, THREE.Object3D>();
    model.traverse((o) => { if (!byName.has(o.name)) byName.set(o.name, o); });
    for (const n of NAMES) this.b[n] = byName.get(B[n])!;
    this.all = clipBones.map((n) => byName.get(n)!);
    this.hand = this.b.RightHand; this.leftHand = this.b.LeftHand;
    this.sex = /^(f|bf|psp2)/.test(key) ? "f" : "m";
    let r = rests.get(key);
    if (!r) rests.set(key, (r = this.measure()));
    this.rest = r;
    if (!synced) { synced = true; this.syncFeet(); }
    this.actT = Math.random() * 10;
  }

  private measure(): Rest {
    const r: Rest = { w: new Map(), p: new Map(), frame: new Map(), hinge: new Map(), grip: { R: new THREE.Matrix4() } };
    for (const o of this.all) if (o) { r.w.set(o.name, this.charQ(o, new THREE.Quaternion())); r.p.set(o.name, this.charP(o, v3())); }
    const P = (n: BoneName) => r!.p.get(B[n])!, W = (n: BoneName) => r!.w.get(B[n])!;
    for (const [s] of SIDES) for (const [a, c, e] of [["Arm", "ForeArm", "Hand"], ["UpLeg", "Leg", "Foot"]] as const) {
      // bipeds fold elbows and knees about the bone's own z axis, negative way round
      const hinge = v3(0, 0, -1).applyQuaternion(W(`${s}${c}` as BoneName));
      for (const [p, q] of [[a, c], [c, e]] as const) {
        r.frame.set(B[`${s}${p}` as BoneName], frame(v3().subVectors(P(`${s}${q}` as BoneName), P(`${s}${p}` as BoneName)), hinge, new THREE.Quaternion()).clone());
        r.hinge.set(B[`${s}${p}` as BoneName], hinge.clone());
      }
    }
    // hands: x along the fingers, z out of the palm's edge on the thumb side
    for (const s of ["L", "R"] as const) {
      const h = `Bip01_${s}_Hand`, along = v3().subVectors(r.p.get(`Bip01_${s}_Finger2`)!, r.p.get(h)!), thumb = v3().subVectors(r.p.get(`Bip01_${s}_Finger1`)!, r.p.get(`Bip01_${s}_Finger4`)!);
      r.frame.set(h, frame(along, thumb, new THREE.Quaternion()).clone());
    }
    {
      // what's held: +z along the fingers, +y towards the thumb, sitting in the palm
      const h = "Bip01_R_Hand", f = r.frame.get(h)!, zz = v3(1).applyQuaternion(f), yy = v3(0, 0, 1).applyQuaternion(f), xx = v3().crossVectors(yy, zz);
      const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(xx, yy, zz)), wi = r.w.get(h)!.clone().invert();
      const palm = v3().subVectors(r.p.get("Bip01_R_Finger2")!, r.p.get(h)!).multiplyScalar(0.85).addScaledVector(xx, 0.025);
      r.grip.R.compose(palm.applyQuaternion(wi), wi.multiply(q), v3(1, 1, 1));
    }
    return r;
  }

  /** line up the clips so the same foot lands at the same phase in walk, run and sprint */
  private syncFeet() {
    const keep = this.all.map((o) => o?.quaternion.clone()), hp = this.b.Hips.position.clone();
    for (const [n, c] of clips) {
      if (!c.travel) continue;
      let best = -9;
      for (let i = 0; i < c.frames - 1; i++) {
        this.base([[n, i / (c.frames - 1), 1]]);
        const z = this.charP(this.b.LeftFoot, _a).z - this.charP(this.b.RightFoot, _b).z;
        if (z > best) { best = z; c.phase0 = i / (c.frames - 1); }
      }
    }
    this.all.forEach((o, i) => o?.quaternion.copy(keep[i]!)); this.b.Hips.position.copy(hp);
  }

  /** a bone's rotation and position in character space, from the pose as it stands */
  private charQ(o: THREE.Object3D, out: Q4) { out.copy(o.quaternion); for (let p = o.parent; p && p !== this.model; p = p.parent) out.premultiply(p.quaternion); return out; }
  private charP(o: THREE.Object3D, out: V3) { out.copy(o.position); for (let p = o.parent; p && p !== this.model; p = p.parent) out.applyQuaternion(p.quaternion).add(p.position); return out; }
  /** turn a bone to character-space rotation q, by weight w */
  private to(n: BoneName, q: Q4, w = 1) {
    const o = this.b[n];
    o.parent === this.model ? _q3.copy(q) : _q3.copy(this.charQ(o.parent!, _iq)).invert().multiply(q);
    w >= 0.999 ? o.quaternion.copy(_q3) : o.quaternion.slerp(_q3, w);
  }
  /** turn a bone by d from its rest rotation */
  private delta(n: BoneName, d: Q4, w = 1) { this.to(n, _q.copy(d).multiply(this.rest.w.get(B[n])!), w); }
  private rotate(n: BoneName, axis: V3, a: number) { if (!a) return; const o = this.b[n]; this.charQ(o, _q); _q2.setFromAxisAngle(axis, a); this.to(n, _hq.copy(_q2).multiply(_q)); }
  /** point a limb bone along d, folding about hinge n */
  private limb(n: BoneName, d: V3, hinge: V3, w = 1) { frame(d, hinge, _q); _q.multiply(_q2.copy(this.rest.frame.get(B[n])!).invert()).multiply(this.rest.w.get(B[n])!); this.to(n, _hq.copy(_q), w); }
  /** the hand (or foot) reaches `target`; the elbow (or knee) sits on the `pole` side */
  private reach(a: BoneName, b: BoneName, e: BoneName, target: V3, pole: V3, w: number) {
    if (w <= 0.001) return;
    const p = this.charP(this.b[a], _a), l1 = this.b[b].position.length(), l2 = this.b[e].position.length();
    const to = _b.subVectors(target, p), len = Math.max(0.12, Math.min(to.length(), (l1 + l2) * 0.985)); to.normalize();
    const side = _c.copy(pole).addScaledVector(to, -pole.dot(to)).normalize();
    const ca = Math.max(-1, Math.min(1, (l1 * l1 + len * len - l2 * l2) / (2 * l1 * len))), sa = Math.sqrt(1 - ca * ca);
    _d1.copy(to).multiplyScalar(ca).addScaledVector(side, sa);
    _d2.copy(to).multiplyScalar(len).addScaledVector(_d1, -l1).normalize();
    _n.crossVectors(_d1, _d2).normalize();
    const d2 = _d2.clone(), n = _n.clone();
    this.limb(a, _d1, n, w); this.limb(b, d2, n, w);
  }
  private handTo(s: "Left" | "Right", along: V3, thumb: V3, w: number) { this.limb(`${s}Hand`, along, thumb, w); }

  /** the recorded pose: a weighted mix of [clip, position 0..1, weight] */
  private base(mix: [string, number, number][]) {
    const D = clipData!; let wSum = 0, first = true, px = 0, py = 0, pz = 0;
    for (const [name, t, w] of mix) {
      const c = clips.get(name); if (!c || w <= 0.001) continue;
      wSum += w; const k = w / wSum, f = (t - Math.floor(t)) * (c.frames - 1), i = Math.floor(f), g = f - i, o = c.off + i * STRIDE, o2 = c.off + Math.min(i + 1, c.frames - 1) * STRIDE;
      px += (D[o] + (D[o2] - D[o]) * g - px) * k; py += (D[o + 1] + (D[o2 + 1] - D[o + 1]) * g - py) * k; pz += (D[o + 2] + (D[o2 + 2] - D[o + 2]) * g - pz) * k;
      for (let b = 0, j = o + 3, l = o2 + 3; b < this.all.length; b++, j += 4, l += 4) {
        const q = this.all[b]?.quaternion; if (!q) continue;
        _q.set(D[j] + (D[l] - D[j]) * g, D[j + 1] + (D[l + 1] - D[j + 1]) * g, D[j + 2] + (D[l + 2] - D[j + 2]) * g, D[j + 3] + (D[l + 3] - D[j + 3]) * g).normalize();
        first ? q.copy(_q) : q.slerp(_q, k);
      }
      first = false;
    }
    const scale = this.rest.p.get("Bip01")?.y ?? 0.9; // taller or shorter than the actor
    this.b.Hips.position.set(px, py * (scale / 0.9), pz);
  }

  endRag() { /* the next pose() writes every bone again */ }
  /** ragdoll: lay every bone along the simulated joints (world positions, in RAG_BONES order) */
  rag(J: THREE.Vector3[]) {
    const par = this.b.Hips.parent!; par.updateWorldMatrix(true, false); par.getWorldQuaternion(_iq).invert();
    const L: V3[] = J.map((j) => par.worldToLocal(j.clone()));
    const basis = (left: V3, up: V3, out: Q4) => { _y.copy(up).normalize(); _x.copy(left).addScaledVector(_y, -left.dot(_y)).normalize(); _z.crossVectors(_x, _y); return out.setFromRotationMatrix(_m.makeBasis(_x, _y, _z)); };
    this.b.Hips.position.copy(L[0]);
    const chestUp = v3().addVectors(L[3], L[6]).multiplyScalar(0.5).sub(L[0]);
    const hq = basis(v3().subVectors(L[9], L[12]), v3().subVectors(L[1], L[0]), new THREE.Quaternion()), cq = basis(v3().subVectors(L[3], L[6]), chestUp, new THREE.Quaternion());
    const mid = hq.clone().slerp(cq, 0.5);
    this.delta("Hips", hq); this.delta("Pelvis", hq); this.delta("Spine", hq); this.delta("Spine1", mid); this.delta("Spine2", cq);
    const headUp = v3().subVectors(L[2], L[1]).normalize(), cu = v3(0, 1, 0).applyQuaternion(cq), tilt = new THREE.Quaternion().setFromUnitVectors(cu, headUp).multiply(cq);
    this.delta("Neck", cq.clone().slerp(tilt, 0.5)); this.delta("Head", tilt);
    for (const [s, o, a, b, e, body] of [["Left", 3, "Arm", "ForeArm", "Hand", cq], ["Right", 6, "Arm", "ForeArm", "Hand", cq], ["Left", 9, "UpLeg", "Leg", "Foot", hq], ["Right", 12, "UpLeg", "Leg", "Foot", hq]] as const) {
      if (a === "Arm") this.delta(`${s}Shoulder`, body);
      const d1 = v3().subVectors(L[o + 1], L[o]).normalize(), d2 = v3().subVectors(L[o + 2], L[o + 1]).normalize(), n = v3().crossVectors(d1, d2), bend = n.length();
      const natural = this.rest.hinge.get(B[`${s}${a}` as BoneName])!.clone().applyQuaternion(body);
      n.lerp(natural, bend > 0.25 ? 0 : 1 - bend * 4).normalize();
      this.limb(`${s}${a}` as BoneName, d1, n); this.limb(`${s}${b}` as BoneName, d2, n);
      const f = this.b[`${s}${e}` as BoneName]; f.quaternion.slerp(this.restLocal(`${s}${e}` as BoneName), 0.3);
    }
  }
  private actS = 0;
  private rl = new Map<string, Q4>();
  private restLocal(n: BoneName) {
    let q = this.rl.get(n);
    if (!q) { const o = this.b[n]; this.rl.set(n, (q = this.rest.w.get(o.parent!.name)!.clone().invert().multiply(this.rest.w.get(o.name)!))); }
    return q;
  }

  pose(p: PoseIn, dt: number) {
    if (!clipData) return;
    const S = this.sex, ph = p.phase / (Math.PI * 2), v = p.gait, k = 1 - Math.exp(-dt * 12), W = this.w;
    const ease = (n: keyof typeof W, to: number, f = k) => (W[n] += (to - W[n]) * f);
    // ---- standing: breathe, look round, shift weight, or do something
    let want = p.act ?? "";
    if (!want) { this.idleSwap -= dt; if (this.idleSwap < 0 || !/^(idle|idle2|look)$/.test(this.act)) { this.idleSwap = 5 + Math.random() * 9; const o = ["idle", "idle2", "look"]; want = o[Math.floor(Math.random() * 3)]; } else want = this.act; }
    if (!clips.has(`${S}_${want}`) && !clips.has(`m_${want}`)) want = "idle";
    if (want !== this.act) { this.prevAct = this.act; this.prevT = this.actT; this.act = want; this.actT = p.act ? 0 : Math.random() * 3; this.fade = this.prevAct ? 0 : 1; }
    this.fade = Math.min(1, this.fade + dt / 0.45);
    const cn = (a: string) => (clips.has(`${S}_${a}`) ? `${S}_${a}` : `m_${a}`), mix: [string, number, number][] = [];
    const adv = (a: string, t: number) => { const c = clips.get(cn(a)); return c ? t / c.dur : 0; };
    this.actT += dt; this.prevT += dt;
    const move = smooth(v / 0.7), stand = 1 - move;
    if (stand > 0.001) { const f = smooth(this.fade); mix.push([cn(this.act), adv(this.act, this.actT), stand * f]); if (f < 1) mix.push([cn(this.prevAct), adv(this.prevAct, this.prevT), stand * (1 - f)]); }
    // ---- moving: walk → run → sprint, feet in step
    if (move > 0.001) {
      const r = smooth((v - 1.9) / 1.3), sp = smooth((v - 3.6) / 2.6), back = Math.cos(this.yawS) < -0.17 ? -1 : 1;
      for (const [n, w] of [[cn("walk"), 1 - r], [cn("run"), r * (1 - sp)], ["m_sprint", r * sp]] as [string, number][]) { const c = clips.get(n); if (c) mix.push([n, back * ph + c.phase0, move * w]); }
    }
    this.base(mix);
    // ---- strafing: the hips turn into the stride, the chest keeps facing ahead
    this.yawS += (((p.moveYaw - this.yawS + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * k;
    let ys = this.yawS; if (Math.cos(ys) < -0.17) ys = ys > 0 ? ys - Math.PI : ys + Math.PI;
    ys = Math.max(-1.05, Math.min(1.05, ys)) * move;
    if (Math.abs(ys) > 0.01) { this.rotate("Hips", Yv, ys); this.rotate("Spine1", Yv, -ys * 0.5); this.rotate("Spine2", Yv, -ys * 0.5); }
    if (p.kick && p.kick > 0) { const u = p.kick, back = Math.sin(Math.min(1, u / 0.4) * 1.57), a = u < 0.4 ? back * 0.75 : 0.75 - 2.2 * smooth((u - 0.4) / 0.25) + 1.45 * smooth((u - 0.65) / 0.35), kn = u < 0.45 ? back * 1.3 : 1.3 * (1 - smooth((u - 0.45) / 0.18)); this.rotate("RightUpLeg", X, a); this.rotate("RightLeg", X, kn); this.rotate("Spine1", X, 0.12 * Math.sin(u * 3.14)); this.rotate("LeftArm", X, -0.7 * Math.sin(u * 3.14)); this.rotate("RightArm", X, 0.6 * Math.sin(u * 3.14)); }
    // ---- sitting, flying through the air, swimming
    const sit = ease("sit", p.sit), air = ease("air", p.air ?? 0), swim = ease("swim", p.swim ?? 0), limp = ease("limp", p.limp ?? 0, 1 - Math.exp(-dt * 20));
    const H = this.rest.p.get("Bip01")!.y, side = (s: number, x: number, yy: number, z: number) => v3(s * x, yy, z);
    if (sit > 0.01) {
      this.b.Hips.position.lerp(_a.set(0, H, 0), sit);
      for (const [s, g] of SIDES) { this.reach(`${s}UpLeg`, `${s}Leg`, `${s}Foot`, side(g, 0.17, H - 0.42, 0.5), v3(g * 0.25, 0.7, 1), sit); this.to(`${s}Foot`, _hq.copy(this.rest.w.get(B[`${s}Foot`])!), sit * 0.8); }
    }
    if (air > 0.01) for (const [s, g] of SIDES) {
      const f = s === "Left" ? 1 : 0;
      this.reach(`${s}UpLeg`, `${s}Leg`, `${s}Foot`, side(g, 0.13, 0.22 + f * 0.16, -0.12 + f * 0.34), v3(g * 0.1, 0, 1), air * 0.85);
      if (p.hold === "none") this.reach(`${s}Arm`, `${s}ForeArm`, `${s}Hand`, side(g, 0.48, H + 0.28, 0.18 - f * 0.2), v3(g * 0.6, -0.4, -1), air * 0.7);
    }
    if (swim > 0.01) for (const [s, g] of SIDES) { // front crawl: the body lies forward, arms wheel over, legs flutter
      const a = p.phase * 0.5 + (g > 0 ? 0 : Math.PI), fl = Math.sin(p.phase * 2 + (g > 0 ? 0 : Math.PI)) * 0.16;
      this.reach(`${s}Arm`, `${s}ForeArm`, `${s}Hand`, side(g, 0.2 + 0.1 * Math.max(0, -Math.cos(a)), H + 0.52 + Math.cos(a) * 0.52, 0.05 - Math.sin(a) * 0.42), v3(g * 1, -0.1, -0.4), swim);
      this.reach(`${s}UpLeg`, `${s}Leg`, `${s}Foot`, side(g, 0.1, 0.12, fl), v3(0, 0, 1), swim);
    }
    if (limp > 0.01) for (const [s, g] of SIDES) {
      const t = p.phase * 1.3 + (g > 0 ? 0 : 2.1);
      this.reach(`${s}Arm`, `${s}ForeArm`, `${s}Hand`, side(g, 0.55 + 0.08 * Math.sin(t), H + 0.62 + 0.22 * Math.sin(t * 1.3), 0.12 + 0.2 * Math.cos(t)), v3(g * 0.2, -0.5, -1), limp);
      this.reach(`${s}UpLeg`, `${s}Leg`, `${s}Foot`, side(g, 0.24, 0.2 + 0.12 * Math.sin(t), -0.1 + 0.25 * Math.cos(t * 0.8)), v3(g * 0.3, 0, 1), limp);
    }
    this.stunts(p, dt, H);
    const dv = ease("dev", p.device ? 1 : 0, 1 - Math.exp(-dt * 7));
    if (dv > 0.01) {
      this.rotate("Head", X, 0.34 * dv); this.rotate("Spine2", X, 0.05 * dv);
      this.reach("RightArm", "RightForeArm", "RightHand", v3(-0.1, H + 0.27, 0.3), v3(-0.7, -1, -0.3), dv); this.handTo("Right", v3(0.35, 0.8, 0.5).normalize(), v3(0.75, -0.1, -0.5).normalize(), dv); this.grip("R", dv * 0.75);
    }
    const br = ease("brl", p.brolly ? 1 : 0, 1 - Math.exp(-dt * 8));
    if (br > 0.01) { this.reach("RightArm", "RightForeArm", "RightHand", v3(-0.17, H + 0.3, 0.27), v3(-0.6, -1, -0.4), br); this.handTo("Right", v3(0.5, 0.1, 0.85).normalize(), v3(0, 1, 0), br); this.grip("R", br); }
    // ---- arms: weapons, fists, handlebars, surrender
    const aimW = ease("arm", p.aiming || p.recoil > 0.3 ? 1 : 0, 1 - Math.exp(-dt * 16)), ap = p.aimPitch * aimW;
    const gun = p.hold === "pistol" || p.hold === "rifle";
    if (gun && aimW > 0.01) { // the back takes part of the pitch; a rifle turns the chest side-on
      const tw = p.hold === "rifle" ? -0.45 : -0.12;
      this.rotate("Spine1", X, -ap * 0.3); this.rotate("Spine2", X, -ap * 0.3); this.rotate("Spine1", Yv, tw * aimW);
      this.to("Head", _hq.copy(_q2.setFromAxisAngle(X, -ap)).multiply(this.rest.w.get(B.Head)!), aimW * 0.85);
    }
    const upD = v3(0, Math.sin(ap), Math.cos(ap)), upU = v3(0, Math.cos(ap), -Math.sin(ap));
    if (p.hold === "pistol") {
      const eye = v3(-0.03, H + 0.62, 0.04), g = eye.clone().addScaledVector(upD, 0.52 - p.recoil * 0.07).addScaledVector(upU, -0.05 + p.recoil * 0.05);
      const d = upD.clone().addScaledVector(upU, p.recoil * 0.25).normalize();
      this.reach("RightArm", "RightForeArm", "RightHand", g, v3(-0.75, -1, -0.2), aimW); this.handTo("Right", d, upU, aimW);
      this.reach("LeftArm", "LeftForeArm", "LeftHand", g.clone().add(v3(0.055, -0.035, 0.0)), v3(0.75, -1, -0.2), aimW); this.handTo("Left", d.clone().add(v3(-0.45, 0, 0)).normalize(), upU, aimW);
      this.grip("R", 1); this.grip("L", aimW);
    } else if (p.hold === "rifle") {
      const A = aimW, dir = upD.clone().lerp(v3(0.62, -0.42, 0.66).normalize(), 1 - A).normalize(), u = v3(0, 1, 0).addScaledVector(dir, -dir.y).normalize();
      const g = v3(-0.12, H + 0.5, 0.2).lerp(v3(-0.13, H + 0.22, 0.24), 1 - A).addScaledVector(dir, 0.05 - p.recoil * 0.05).addScaledVector(upU, (ap * 0.1));
      const keep = 1 - swim;
      this.reach("RightArm", "RightForeArm", "RightHand", g, v3(-1, -0.8, -0.35), keep); this.handTo("Right", dir.clone().add(v3(0.12, 0, 0)).normalize(), u, keep);
      this.reach("LeftArm", "LeftForeArm", "LeftHand", g.clone().addScaledVector(dir, 0.33).addScaledVector(u, 0.0).add(v3(0.03, 0, 0)), v3(0.7, -1, 0), keep); this.handTo("Left", dir.clone().add(v3(-0.5, 0, 0)).normalize(), u.clone().add(v3(0.5, 0, 0)).normalize(), keep);
      this.grip("R", 1); this.grip("L", 0.75);
    } else if (p.hold === "play") { // cavaquinho: the left hand on the neck, the right strumming over the strings
      this.actS += dt; const t = this.actS, st = Math.sin(t * 9.4) * (0.55 + 0.45 * Math.sin(t * 1.17)), chord = Math.floor(t * 0.8) % 3;
      this.rotate("Spine1", X, 0.06); this.rotate("Head", X, 0.16 + 0.05 * Math.sin(t * 2.35)); this.rotate("Spine2", Yv, 0.05 * Math.sin(t * 2.35));
      this.reach("RightArm", "RightForeArm", "RightHand", v3(-0.03, H + 0.255 + st * 0.045, 0.245), v3(-1, -0.7, -0.1), 1); this.handTo("Right", v3(0.95, -0.25, 0.1).normalize(), v3(0, 0.2, 1).normalize(), 1);
      this.reach("LeftArm", "LeftForeArm", "LeftHand", v3(0.235 + chord * 0.022, H + 0.33 + chord * 0.008, 0.225), v3(0.8, -1, 0), 1); this.handTo("Left", v3(-0.35, 0.75, 0.5).normalize(), v3(-0.6, 0, -0.6).normalize(), 1);
      this.grip("R", 0.55); this.grip("L", 0.7);
    } else if (p.hold === "melee") this.grip("R", 1);
    const st = ease("strike", p.strike >= 0 ? 1 : 0, 1 - Math.exp(-dt * 25));
    if (!gun && (aimW > 0.01 || st > 0.01)) {
      const guard = Math.max(aimW, st);
      const t = Math.max(0, p.strike);
      if (p.hold === "melee") {
        const back = v3(-0.3, H + 0.78, -0.12), hit = v3(0.12, H + 0.32, 0.55), end = v3(0.3, H + 0.02, 0.3);
        const h = t < 0.35 ? v3(-0.25, H + 0.35, 0.2).lerp(back, smooth(t / 0.35)) : t < 0.6 ? back.lerp(hit, smooth((t - 0.35) / 0.25)) : hit.lerp(end, smooth((t - 0.6) / 0.4));
        this.rotate("Spine2", Yv, (t < 0.35 ? -0.5 * smooth(t / 0.35) : -0.5 + 1.1 * smooth((t - 0.35) / 0.3)) * st);
        this.reach("RightArm", "RightForeArm", "RightHand", h, v3(-1, -0.6, -0.5), guard);
      } else {
        // a jab from the shoulder: the chest turns with it, the other fist guards the chin
        const e = t < 0.18 ? -0.25 * smooth(t / 0.18) : t < 0.42 ? smooth((t - 0.18) / 0.24) * 1.25 - 0.25 : 1 - smooth((t - 0.42) / 0.58), hs = p.lefty ? 1 : -1, x = Math.max(0, e) * st;
        this.rotate("Spine2", Yv, -hs * 0.55 * e * st);
        for (const [s, g] of SIDES) {
          const punch = g === hs ? x : 0, h = v3(g * 0.13, H + 0.47, 0.27).lerp(v3(-g * 0.02, H + 0.52, 0.72), punch);
          this.reach(`${s}Arm`, `${s}ForeArm`, `${s}Hand`, h, v3(g * 0.55, -1, 0), guard); this.handTo(s, v3(-g * 0.12, 0.55 * (1 - punch), 0.6).normalize(), v3(-g, 0.3, 0).normalize(), guard);
        }
        this.fist("R", guard); this.fist("L", guard);
      }
    }
    if (sit > 0.01 && p.hold === "none") for (const [s, g] of SIDES) { this.reach(`${s}Arm`, `${s}ForeArm`, `${s}Hand`, v3(g * 0.21, H + 0.24, 0.46), v3(g * 0.9, -1, -0.2), sit); this.handTo(s, v3(-g * 0.25, 0.25, 1).normalize(), v3(-g * 0.4, 1, 0).normalize(), sit); this.fist(s === "Left" ? "L" : "R", sit * 0.75); }
    const up = ease("up", p.handsUp);
    if (up > 0.01) for (const [s, g] of SIDES) { this.reach(`${s}Arm`, `${s}ForeArm`, `${s}Hand`, v3(g * 0.33, H + 0.82, 0.1), v3(g, -0.4, 0.1), up); this.handTo(s, v3(0, 1, 0), v3(-g, 0, 0.2).normalize(), up); }
  }

  private st = 0; private lean = 0;
  private stunts(p: PoseIn, dt: number, H: number) {
    const W = this.w, f = 1 - Math.exp(-dt * 7); this.st += dt; const t = this.st;
    this.lean += ((p.stunt ? p.steer ?? 0 : 0) - this.lean) * (1 - Math.exp(-dt * 6)); const L = this.lean, D = p.drive ?? 0;
    for (const n of ["ski", "moto", "prone", "surf", "canopy", "fall", "rod", "mic", "dance"] as const) {
      const w = (W[n] += ((p.stunt === n ? 1 : 0) - W[n]) * f); if (w < 0.01) continue;
      const hips = this.b.Hips.position, arm = (s: "Left" | "Right", at: V3, pole: V3) => this.reach(`${s}Arm`, `${s}ForeArm`, `${s}Hand`, at, pole, w), leg = (s: "Left" | "Right", at: V3, pole: V3) => this.reach(`${s}UpLeg`, `${s}Leg`, `${s}Foot`, at, pole, w);
      const flat = (s: "Left" | "Right", a = 0) => this.to(`${s}Foot`, _hq.setFromAxisAngle(X, a).multiply(this.rest.w.get(B[`${s}Foot`])!), w);
      if (n === "ski") { // astride, chest over the bars, knees gripping the saddle, soaking up the bumps
        const b = D * 0.12; hips.lerp(_a.set(-L * 0.07, H + b, -b * 0.4), w);
        this.rotate("Hips", X, 0.2 * w); this.rotate("Spine1", X, (0.2 + b) * w); this.rotate("Spine2", X, (0.12 + b) * w); this.rotate("Spine1", Z, L * 0.22 * w); this.rotate("Head", X, -(0.42 + b) * w); this.rotate("Head", Yv, -L * 0.35 * w);
        for (const [s, g] of SIDES) {
          leg(s, v3(g * 0.33, H - 0.44, 0.24), v3(g * 0.55, 0.5, 1)); flat(s);
          arm(s, v3(g * 0.31, H + 0.155, 0.6 + g * L * 0.05), v3(g * 0.9, -0.55, -0.25)); this.handTo(s, v3(-g * 0.3, -0.2, 1).normalize(), v3(-g * 0.9, 0.35, 0).normalize(), w); this.grip(s === "Left" ? "L" : "R", w);
        }
      } else if (n === "moto") { // in the saddle: feet on the pegs, knees on the tank, hands on the bars, leaning with the bike and looking through the bend
        hips.lerp(_a.set(-L * 0.05, 0.915 + D * 0.012 * Math.sin(t * 19), -0.29 - D * 0.05), w);
        this.rotate("Hips", X, (0.2 + D * 0.06) * w); this.rotate("Spine1", X, (0.16 + D * 0.14) * w); this.rotate("Spine2", X, (0.1 + D * 0.1) * w); this.rotate("Spine1", Z, L * 0.1 * w); this.rotate("Head", X, -(0.34 + D * 0.26) * w); this.rotate("Head", Yv, -L * 0.4 * w);
        for (const [s, g] of SIDES) {
          leg(s, v3(g * 0.196, 0.44, -0.27), v3(g * 0.3, 0.3, 1)); flat(s, 0.18);
          arm(s, v3(g * 0.352, 1.1, 0.215), v3(g * 0.9, -0.6, -0.2)); this.handTo(s, v3(-g * 0.25, -0.2, 1).normalize(), v3(-g * 0.9, 0.35, 0).normalize(), w); this.grip(s === "Left" ? "L" : "R", w);
        }
      } else if (n === "prone") { // on the belly, chest arched up, long strokes down both sides
        hips.lerp(_a.set(0, H, 0), w); this.rotate("Spine1", X, -0.2 * w); this.rotate("Spine2", X, -0.24 * w); this.rotate("Head", X, -0.55 * w);
        for (const [s, g] of SIDES) {
          const a = t * 4.4 + (g > 0 ? 0 : Math.PI), out = Math.max(0, -Math.cos(a));
          const rest = v3(g * 0.33, H + 0.55, 0.06), go = v3(g * (0.36 + out * 0.08), H + 0.42 + Math.sin(a) * 0.5, 0.12 + Math.cos(a) * 0.3);
          arm(s, rest.lerp(go, D), v3(g, 0, -0.6)); leg(s, v3(g * 0.09, 0.1, -0.02 - g * 0.02), v3(0, 0, 1)); this.to(`${s}Foot`, _hq.setFromAxisAngle(X, 1.1).multiply(this.rest.w.get(B[`${s}Foot`])!), w);
        }
      } else if (n === "surf") { // sideways on the board, low, the front arm leading; left foot forward, eyes down the line
        const low = 0.27 + D * 0.12 + 0.015 * Math.sin(t * 2.3); hips.lerp(_a.set(-0.02, H - low, -0.09 - L * 0.05), w);
        this.rotate("Hips", X, (0.3 + L * 0.12) * w); this.rotate("Hips", Yv, 0.3 * w); this.rotate("Spine1", X, (0.16 + D * 0.12) * w); this.rotate("Spine2", Yv, 0.42 * w); this.rotate("Spine2", X, 0.1 * w); this.rotate("Head", Yv, 0.55 * w); this.rotate("Head", X, -0.25 * w);
        leg("Left", v3(0.4, 0.075, 0.03), v3(0.45, 0, 1)); leg("Right", v3(-0.4, 0.075, -0.03), v3(0.12, 0, 1)); flat("Left"); flat("Right");
        const sway = 0.04 * Math.sin(t * 1.9);
        arm("Left", v3(0.62, H + 0.1 - low * 0.35 + sway - L * 0.14, 0.34), v3(0.1, -1, -0.3)); arm("Right", v3(-0.52, H + 0.34 - low * 0.35 - sway + L * 0.16, 0.12), v3(-0.3, -0.8, -0.6));
        this.handTo("Left", v3(0.9, 0.05, 0.3).normalize(), v3(0, 0.5, 0.8).normalize(), w); this.handTo("Right", v3(-0.85, 0.25, 0.2).normalize(), v3(0, 0.5, 0.8).normalize(), w);
      } else if (n === "canopy") { // hanging in the harness, a hand in each toggle, legs loose and swinging a little
        hips.lerp(_a.set(0, H, 0), w); this.rotate("Hips", X, -0.1 * w); this.rotate("Head", X, 0.14 * w); this.rotate("Head", Yv, -L * 0.4 * w);
        for (const [s, g] of SIDES) {
          const pull = Math.max(D, Math.max(0, -g * L)), sw = 0.04 * Math.sin(t * 1.6 + g);
          leg(s, v3(g * 0.15, 0.16 + 0.03 * g, 0.2 + sw + g * 0.06), v3(g * 0.25, 0.2, 1)); this.to(`${s}Foot`, _hq.setFromAxisAngle(X, 0.5).multiply(this.rest.w.get(B[`${s}Foot`])!), w);
          arm(s, v3(g * 0.25, H + 0.86 - pull * 0.5 + 0.012 * Math.sin(t * 5.3 + g * 2), 0.13 - pull * 0.02), v3(g, -0.55, -0.1)); this.handTo(s, v3(g * 0.1, 1, 0.05).normalize(), v3(-g * 0.3, 0, -1).normalize(), w); this.grip(s === "Left" ? "L" : "R", w);
        }
      } else if (n === "rod") { // the rod held low in both hands; D bends the back into it, L casts it over the shoulder
        const cast = Math.max(0, L), y = H + 0.12 + D * 0.12 + cast * 0.42; this.rotate("Spine1", X, (-0.12 * D - 0.1 * cast) * w);
        arm("Right", v3(-0.1 - cast * 0.1, y, 0.34 - cast * 0.3), v3(-0.8, -0.7, -0.4)); arm("Left", v3(0.03, y + 0.17, 0.46 - cast * 0.34 + 0.03 * Math.sin(t * 9) * D), v3(0.8, -0.7, -0.3));
      } else if (n === "mic") { // the microphone at the mouth, the other hand telling the story
        this.rotate("Head", X, (-0.14 - D * 0.16) * w); this.rotate("Spine2", X, -0.08 * D * w); arm("Right", v3(-0.03, H + 0.44, 0.4), v3(-0.8, -0.8, -0.1)); this.grip("R", w); arm("Left", v3(0.36 + 0.1 * Math.sin(t * 0.9), H + 0.12 + D * 0.42 + 0.05 * Math.sin(t * 1.4), 0.26 + D * 0.12), v3(0.9, -0.5, -0.4)); this.handTo("Left", v3(0.35, 0.3, 0.9).normalize(), v3(0, 1, -0.2).normalize(), w);
      } else if (n === "dance") { // step and sway, arms up when the song says so
        const b = t * 6.6; hips.lerp(_a.set(0.05 * Math.sin(b / 2), H - 0.035 + 0.03 * Math.abs(Math.sin(b / 2)), 0), w); this.rotate("Hips", Z, 0.09 * Math.sin(b / 2) * w); this.rotate("Spine1", Yv, 0.2 * Math.sin(b / 2) * w);
        for (const [s, g] of SIDES) { const u = Math.max(0, Math.sin(b / 2) * g); leg(s, v3(g * (0.1 + u * 0.06), 0.09 + u * 0.1, 0.05 * u), v3(g * 0.2, 0.1, 1)); flat(s, -0.25 * u); arm(s, v3(g * (0.34 + 0.06 * Math.sin(b)), H + 0.12 + D * 0.62 + 0.08 * Math.sin(b + g), 0.26), v3(g * 0.9, -0.5, -0.3)); }
      } else { // belly to earth, arched: hips forward, arms and shins up in the wind
        hips.lerp(_a.set(0, H, 0), w); this.rotate("Spine1", X, -0.18 * w); this.rotate("Spine2", X, -0.2 * w); this.rotate("Head", X, -0.45 * w);
        for (const [s, g] of SIDES) {
          const sh = 0.015 * Math.sin(t * 17 + g * 2);
          arm(s, v3(g * 0.55, H + 0.72 + sh, -0.1 + sh - g * L * 0.1), v3(g * 0.8, -0.8, -0.35)); this.handTo(s, v3(g * 0.25, 0.95, 0.05).normalize(), v3(-g, 0.2, 0).normalize(), w);
          leg(s, v3(g * 0.27, 0.36 + sh, -0.4), v3(g * 0.3, -0.35, 1)); this.to(`${s}Foot`, _hq.setFromAxisAngle(X, 1.5).multiply(this.rest.w.get(B[`${s}Foot`])!), w);
        }
      }
    }
  }

  /** curl the fingers (the four fingers fold about their own z) */
  private curl(s: "L" | "R", a: [number, number, number], thumb: number, w: number) {
    if (w <= 0.01) return;
    for (let f = 0; f < 5; f++) for (let j = 0; j < 3; j++) {
      const n = `Bip01_${s}_Finger${f}${j || ""}`, i = clipBones.indexOf(n), o = this.all[i]; if (!o) continue;
      let r = this.rl.get(n); if (!r) this.rl.set(n, (r = this.rest.w.get(o.parent!.name)!.clone().invert().multiply(this.rest.w.get(n)!)));
      _q.copy(r).multiply(_q2.setFromAxisAngle(Z, f === 0 ? thumb * (j ? 0.6 : 0.3) : a[j])); o.quaternion.slerp(_q, w);
    }
  }
  private grip(s: "L" | "R", w: number) { this.curl(s, [0.75, 1.1, 0.7], 0.8, w); }
  private fist(s: "L" | "R", w: number) { this.curl(s, [1.25, 1.55, 1.0], 1.0, w); }
}
let synced = false;

/** A posable person in the world: model + rig + a pivot for falls; feet at root origin. */
export class Person {
  root = new THREE.Group();
  pivot = new THREE.Group();
  model: THREE.Object3D;
  rig: Rig | null;
  pose = poseIn();
  /** what's in the right hand */
  held: THREE.Object3D | null = null;
  private holder = new THREE.Group();
  constructor(public key: string, scale = 1) {
    const m = makeFolk(key);
    if (m) {
      this.model = m;
      this.rig = new Rig(m, key);
      m.scale.setScalar(scale);
    } else {
      const fb = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 1.1, 4, 8).translate(0, 0.85, 0), new THREE.MeshStandardMaterial({ color: 0x6688aa }));
      this.model = new THREE.Group().add(fb);
      this.rig = null;
    }
    this.pivot.add(this.model);
    this.root.add(this.pivot);
    if (this.rig) {
      this.rig.rest.grip.R.decompose(this.holder.position, this.holder.quaternion, this.holder.scale);
      this.rig.hand.add(this.holder);
    }
  }
  private rough = false; private skins: { m: THREE.SkinnedMesh; full: THREE.BufferGeometry }[] | null = null;
  /** far away: a model with a fifth of the triangles, and only the nearest cast shadows */
  detail(full: boolean, shadow = full) {
    if (!this.skins) { this.skins = []; this.model.traverse((o) => { const m = o as THREE.SkinnedMesh; if (m.isSkinnedMesh) this.skins!.push({ m, full: m.geometry }); }); }
    for (const s of this.skins) s.m.castShadow = shadow;
    if (this.rough === !full) return; this.rough = !full;
    for (const s of this.skins) s.m.geometry = full ? s.full : s.full.userData.lod ?? s.full;
  }
  private hat: THREE.Object3D | null = null;
  /** something worn on the head (centred on it, facing forward); null takes it off */
  wear(o: THREE.Object3D | null) {
    if (this.hat) { this.hat.removeFromParent(); this.hat = null; } if (!o || !this.rig) return;
    const r = this.rig.rest, q = r.w.get(B.Head)!.clone().invert(), at = r.p.get(B.Head)!; this.hat = o; o.quaternion.copy(q); o.position.set(-at.x, 0.12, 0.022).applyQuaternion(q); this.rig.b.Head.add(o);
  }
  get hatted() { return !!this.hat; }
  /** frozen in a pose, as plain meshes that cost nothing to move about */
  statue(stunt: Stunt, hat?: THREE.Object3D) {
    this.pose.stunt = stunt; this.pose.drive = 0.35; this.pose.steer = 0; for (let i = 0; i < 60; i++) this.animate(0.05, 0); if (hat) this.wear(hat); this.root.updateMatrixWorld(true);
    const g = new THREE.Group(), a = new THREE.Vector3(), b = new THREE.Vector3();
    this.model.traverse((o) => { const m = o as THREE.SkinnedMesh; if (!m.isSkinnedMesh) return; m.skeleton.update(); const src: THREE.BufferGeometry = m.geometry.userData.lod ?? m.geometry, P = m.geometry.attributes.position, N = m.geometry.attributes.normal, p = new Float32Array(P.count * 3), n = new Float32Array(P.count * 3);
      for (let i = 0; i < P.count; i++) { a.fromBufferAttribute(P, i); b.fromBufferAttribute(N, i).multiplyScalar(0.01).add(a); m.applyBoneTransform(i, a); m.applyBoneTransform(i, b); a.applyMatrix4(m.matrixWorld); b.applyMatrix4(m.matrixWorld); b.sub(a).normalize(); a.toArray(p, i * 3); b.toArray(n, i * 3); }
      const q = new THREE.BufferGeometry(); q.setAttribute("position", new THREE.BufferAttribute(p, 3)); q.setAttribute("normal", new THREE.BufferAttribute(n, 3)); q.setAttribute("uv", m.geometry.attributes.uv); q.setIndex(src.index); const s = new THREE.Mesh(q, m.material); s.castShadow = s.receiveShadow = true; g.add(s); });
    if (hat) { hat.updateMatrixWorld(true); const w = hat.matrixWorld.clone(); hat.removeFromParent(); this.hat = null; w.decompose(hat.position, hat.quaternion, hat.scale); g.add(hat); } return g;
  }
  hold(o: THREE.Object3D | null) {
    if (this.held) this.holder.remove(this.held);
    this.held = o;
    if (o) this.holder.add(o);
  }
  /** advance the stride for a ground speed (m/s) and pose */
  animate(dt: number, speed: number) {
    const p = this.pose;
    p.gait += (speed - p.gait) * Math.min(1, dt * 9);
    if (p.gait < 0.02) p.gait = 0;
    // stride length follows the clips in use, so feet stay planted
    const v = p.gait, f = this.rig?.sex === "f", r = smooth((v - 1.9) / 1.3), s = smooth((v - 3.6) / 2.6);
    const stride = ((f ? 1.46 : 1.21) * (1 - r) + 2.11 * r * (1 - s) + 3.5 * r * s) * (v < 0.7 ? 0.55 + 0.45 * (v / 0.7) : 1);
    p.phase += dt * (v > 0.02 ? (Math.PI * 2 * v) / stride : p.swim || p.limp ? 5 : 0);
    this.rig?.pose(p, dt);
  }
  /** world position of the muzzle/tip of what's held (or the hand) */
  tip(out: THREE.Vector3, len = 0.25) {
    if (!this.held) return (this.rig ? this.rig.hand : this.root).getWorldPosition(out);
    return out.set(0, 0.05, len).applyMatrix4(this.held.matrixWorld);
  }
}
