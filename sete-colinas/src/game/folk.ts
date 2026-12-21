// Lisbon's people: Polyfork characters (all on one 31-bone humanoid skeleton, bound in a T-pose with
// every bone unrotated), merged into one skinned mesh each and animated procedurally: walk, run, idle,
// aim a pistol or a rifle, punch, swing, sit. The pose is built in character space (+z forward, +x the
// character's left, +y up) from limb directions, so one rig fits every body.
import * as THREE from "three";
import { GLTFLoader, GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";

export const CIVILIANS = [
  "cafeCustomer", "backpacker", "salarymanCommuter", "holidaymakerInASunHat", "studentInAHoodie",
  "suburbanResident", "townswoman", "streetSkater", "deliveryCourier", "graduateStudent", "slotTourist", "schoolTeacher", "hikerVisitor",
] as const;
export const COPS = ["policeOfficer", "highwayPatrolOfficer"] as const;
export const STAFF = ["aircrewPilot", "frontDeskClerk", "uniformedFloorGuard", "shopkeeper"] as const;
/** outfits the player can wear (the first is the default) */
export const OUTFITS = ["graffitiArtist", "playerInFlannel", "backpacker", "salarymanCommuter", "streetSkater", "hikerVisitor", "deliveryCourier", "studentInAHoodie"] as const;
export type FolkKey = (typeof CIVILIANS)[number] | (typeof COPS)[number] | (typeof STAFF)[number] | (typeof OUTFITS)[number];

const loader = new GLTFLoader().setPath(import.meta.env.BASE_URL).setMeshoptDecoder(MeshoptDecoder);
const protos = new Map<string, THREE.Object3D>();
const pending = new Map<string, Promise<THREE.Object3D | null>>();
let material: THREE.MeshStandardMaterial | null = null;

/** load (once) and prepare a character: all its garment meshes merged into one skinned mesh */
export function loadFolk(key: string): Promise<THREE.Object3D | null> {
  let p = pending.get(key);
  if (p) return p;
  p = loader.loadAsync(`models/folk/${key}.glb`).then((g) => { const o = prepare(g); protos.set(key, o); return o; })
    .catch((e) => { console.warn("[folk] could not load", key, e); return null; });
  pending.set(key, p);
  return p;
}
export const folkLoaded = (key: string) => protos.has(key);
export async function loadFolkAll(keys: readonly string[]) { await Promise.all([...new Set(keys)].map(loadFolk)); }

function prepare(g: GLTF) {
  const root = g.scene;
  root.updateMatrixWorld(true);
  const skinned: THREE.SkinnedMesh[] = [];
  root.traverse((o) => { if ((o as THREE.SkinnedMesh).isSkinnedMesh) skinned.push(o as THREE.SkinnedMesh); });
  const first = skinned[0];
  // every garment is skinned to the same bones: remap joint indices to the first mesh's skeleton, merge
  const bones = first.skeleton.bones;
  const geos: THREE.BufferGeometry[] = [];
  for (const m of skinned) {
    const remap = m.skeleton.bones.map((b) => bones.indexOf(b));
    const src = m.geometry;
    const g2 = new THREE.BufferGeometry();
    const n = src.attributes.position.count;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    const P = src.attributes.position, N = src.attributes.normal, C = src.attributes.color, I = src.attributes.skinIndex, W = src.attributes.skinWeight;
    for (let i = 0; i < n; i++) {
      pos[i * 3] = P.getX(i); pos[i * 3 + 1] = P.getY(i); pos[i * 3 + 2] = P.getZ(i);
      if (N) { nor[i * 3] = N.getX(i); nor[i * 3 + 1] = N.getY(i); nor[i * 3 + 2] = N.getZ(i); }
      if (C) { col[i * 3] = C.getX(i); col[i * 3 + 1] = C.getY(i); col[i * 3 + 2] = C.getZ(i); } else col.fill(1, i * 3, i * 3 + 3);
      for (let k = 0; k < 4; k++) { si[i * 4 + k] = Math.max(0, remap[I.getComponent(i, k)]); sw[i * 4 + k] = W.getComponent(i, k); }
    }
    g2.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g2.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
    g2.setAttribute("color", new THREE.BufferAttribute(col, 3));
    g2.setAttribute("skinIndex", new THREE.BufferAttribute(si, 4));
    g2.setAttribute("skinWeight", new THREE.BufferAttribute(sw, 4));
    if (src.index) g2.setIndex(Array.from(src.index.array as ArrayLike<number>));
    else g2.setIndex([...Array(n).keys()]);
    // quantized files keep their dequantization in each garment's inverse bind matrices: recover it
    // (bone rest world × that garment's inverse bind) and bake it into the vertices
    const k = m.skeleton.bones.findIndex((b) => b.name === "Hips");
    const deq = new THREE.Matrix4().multiplyMatrices(m.skeleton.bones[k].matrixWorld, m.skeleton.boneInverses[k]).multiply(m.bindMatrix);
    g2.applyMatrix4(deq);
    if (!N) g2.computeVertexNormals();
    geos.push(g2);
  }
  const merged = mergeGeometries(geos, false)!;
  merged.computeBoundingSphere();
  merged.boundingSphere!.radius = Math.max(merged.boundingSphere!.radius, 1.2);
  material ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0 });
  const mesh = new THREE.SkinnedMesh(merged, material);
  mesh.name = "folk-body";
  mesh.castShadow = true; mesh.frustumCulled = false;
  // rebuild a clean hierarchy: the bones (from Hips down) and the one merged mesh
  const hips = bones.find((b) => b.name === "Hips")!;
  const out = new THREE.Group();
  hips.parent?.remove(hips);
  out.add(hips, mesh);
  hips.updateMatrixWorld(true);
  out.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones), new THREE.Matrix4()); // inverses from the rest pose
  for (const m of skinned) m.geometry.dispose();
  return out;
}

/** a fresh, independently posable copy of a loaded character, or null */
export function makeFolk(key: string): THREE.Object3D | null {
  const p = protos.get(key);
  return p ? SkeletonUtils.clone(p) : null;
}

// ---------------------------------------------------------------- the rig
export type Hold = "none" | "pistol" | "rifle" | "melee";
export interface PoseIn {
  /** cycle phase, radians */
  phase: number;
  /** 0 idle … 1 walking … 2 sprinting */
  gait: number;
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
}
export const poseIn = (): PoseIn => ({ phase: 0, gait: 0, hold: "none", aiming: false, aimPitch: 0, strike: -1, lefty: false, sit: 0, handsUp: 0, recoil: 0 });

const NAMES = ["Hips", "Spine", "Spine1", "Spine2", "Neck", "Head", "LeftShoulder", "LeftArm", "LeftForeArm", "LeftHand", "RightShoulder", "RightArm", "RightForeArm", "RightHand",
  "LeftUpLeg", "LeftLeg", "LeftFoot", "LeftToeBase", "RightUpLeg", "RightLeg", "RightFoot", "RightToeBase"] as const;
type BoneName = (typeof NAMES)[number];

const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _d = new THREE.Vector3(), _e = new THREE.Euler();
const DOWN = new THREE.Vector3(0, -1, 0), LEFTX = new THREE.Vector3(1, 0, 0), RIGHTX = new THREE.Vector3(-1, 0, 0);
const dir = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).normalize();
/** direction at angle `a` (forward positive) in the y-z plane, pointing down when a = 0, with sideways x */
const swingDir = (a: number, x = 0, out = new THREE.Vector3()) => out.set(x, -Math.cos(a), Math.sin(a)).normalize();

export class Rig {
  b = {} as Record<BoneName, THREE.Object3D>;
  /** the bone a weapon is held in */
  hand: THREE.Object3D;
  leftHand: THREE.Object3D;
  private hipsY: number;
  private cq = new Map<THREE.Object3D, THREE.Quaternion>();
  constructor(public model: THREE.Object3D) {
    model.traverse((o) => { if ((NAMES as readonly string[]).includes(o.name) && !this.b[o.name as BoneName]) this.b[o.name as BoneName] = o; });
    this.hand = this.b.RightHand; this.leftHand = this.b.LeftHand;
    this.hipsY = this.b.Hips.position.y;
    for (const n of NAMES) this.cq.set(this.b[n], new THREE.Quaternion());
  }

  /** set a bone's character-space rotation; its parent's must already be set */
  private set(n: BoneName, q: THREE.Quaternion) {
    const bone = this.b[n];
    this.cq.get(bone)!.copy(q);
    const pq = this.cq.get(bone.parent!) ?? _q2.identity();
    bone.quaternion.copy(pq).invert().multiply(q);
  }
  /** aim a limb bone from its bind direction to `d` (character space), with an optional twist about `d` */
  private aim(n: BoneName, bind: THREE.Vector3, d: THREE.Vector3, twist = 0) {
    _q.setFromUnitVectors(bind, d);
    if (twist) _q.premultiply(_q2.setFromAxisAngle(d, twist));
    this.set(n, _q);
  }
  private follow(n: BoneName) { this.set(n, this.cq.get(this.b[n].parent!) ?? _q2.identity()); }

  private hipsRest: THREE.Vector3 | null = null;
  /** back to normal posing after a ragdoll */
  endRag() { if (this.hipsRest) this.b.Hips.position.copy(this.hipsRest); }
  private loc(a: THREE.Vector3, b: THREE.Vector3, out: THREE.Vector3) { return out.subVectors(b, a).applyQuaternion(_iq).normalize(); }
  rag(J: THREE.Vector3[]) {
    const hips = this.b.Hips, par = hips.parent!;
    this.hipsRest ??= hips.position.clone();
    par.updateWorldMatrix(true, false);
    par.getWorldQuaternion(_iq).invert();
    hips.position.copy(par.worldToLocal(_a.copy(J[0])));
    // pelvis: up along the spine, left from hip to hip
    this.loc(J[12], J[9], _x); this.loc(J[0], J[1], _y);
    _y.addScaledVector(_x, -_y.dot(_x)).normalize(); _z.crossVectors(_x, _y);
    _hq.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
    this.set("Hips", _hq); this.set("Spine", _hq); this.follow("Spine1");
    // chest: up to between the shoulders, left from shoulder to shoulder
    this.loc(J[6], J[3], _x); _a.addVectors(J[3], J[6]).multiplyScalar(0.5); this.loc(J[0], _a, _y);
    _y.addScaledVector(_x, -_y.dot(_x)).normalize(); _z.crossVectors(_x, _y);
    _cq.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
    this.set("Spine2", _cq); this.follow("Neck");
    // head: tipped from the chest's up towards where the head joint actually is
    this.loc(J[1], J[2], _a);
    this.set("Head", _q.setFromUnitVectors(_y, _a).multiply(_cq));
    for (const [side, o, bind] of [["Left", 3, LEFTX], ["Right", 6, RIGHTX]] as const) {
      this.follow(`${side}Shoulder`);
      this.aim(`${side}Arm`, bind, this.loc(J[o], J[o + 1], _a));
      this.aim(`${side}ForeArm`, bind, this.loc(J[o + 1], J[o + 2], _a));
      this.follow(`${side}Hand`);
    }
    for (const [side, o] of [["Left", 9], ["Right", 12]] as const) {
      this.aim(`${side}UpLeg`, DOWN, this.loc(J[o], J[o + 1], _a));
      this.aim(`${side}Leg`, DOWN, this.loc(J[o + 1], J[o + 2], _a));
      this.follow(`${side}Foot`); this.follow(`${side}ToeBase`);
    }
  }

  pose(p: PoseIn) {
    const { phase: ph, gait } = p;
    const walk = Math.min(1, gait), run = Math.max(0, Math.min(1, gait - 1));
    const s = Math.sin(ph), c = Math.cos(ph);
    // ---- body: bob, lean, sway
    const lean = 0.05 * walk + 0.22 * run - (p.aiming ? 0.04 : 0);
    const bob = gait > 0.05 ? -(0.025 * walk + 0.05 * run) * Math.abs(c) : Math.sin(ph * 0.5) * 0.004;
    this.b.Hips.position.y = this.hipsY + bob - p.sit * 0.0;
    // idle: slow weight shift; walking: hips roll over the standing leg
    const idle = 1 - Math.min(1, gait * 4);
    const shift = Math.sin(ph * 0.21) * 0.035 * idle;
    this.set("Hips", _q.setFromEuler(_e.set(lean, s * 0.08 * walk, c * 0.045 * walk + shift)));
    this.set("Spine", _q.setFromEuler(_e.set(lean * 0.4, -s * 0.12 * walk, 0)).premultiply(_q2.copy(this.cq.get(this.b.Hips)!)));
    this.follow("Spine1");
    const twist = p.aiming && p.hold === "rifle" ? 0.35 : 0;
    this.set("Spine2", _q.setFromEuler(_e.set(-lean * 0.3, twist, 0)).premultiply(_q2.copy(this.cq.get(this.b.Spine1)!)));
    this.follow("Neck");
    const look = idle * Math.sin(ph * 0.13) * Math.sin(ph * 0.07) * 0.5; // idle: glance around now and then
    this.set("Head", _q.setFromEuler(_e.set(p.aiming ? -p.aimPitch * 0.5 : -lean * 0.6, -twist + look, -shift * 0.6)).premultiply(_q2.copy(this.cq.get(this.b.Spine2)!)));
    // ---- legs
    for (const [side, sg] of [["Left", 1], ["Right", -1]] as const) {
      const legPh = side === "Left" ? 0 : Math.PI;
      const ls = Math.sin(ph + legPh), lc = Math.cos(ph + legPh);
      const amp = 0.42 * walk + 0.4 * run;
      let thigh = ls * amp, knee = (0.12 + Math.max(0, lc) * (0.55 * walk + 0.9 * run)) * (gait > 0.05 ? 1 : 0.3);
      if (p.sit > 0) { thigh = thigh * (1 - p.sit) + 1.45 * p.sit; knee = knee * (1 - p.sit) + 1.35 * p.sit; }
      const lp = p.limp ?? 0;
      if (lp > 0) { // thrown or lying: legs loose, bent at odd angles
        thigh = thigh * (1 - lp) + (0.2 + 0.55 * Math.sin(ph * 1.3 + legPh * 0.7)) * lp;
        knee = knee * (1 - lp) + (0.35 + 0.45 * Math.cos(ph * 1.1 + legPh)) * lp;
      }
      const spread = sg * (0.04 + 0.1 * p.sit + 0.18 * lp);
      this.aim(`${side}UpLeg`, DOWN, swingDir(thigh, spread));
      this.aim(`${side}Leg`, DOWN, swingDir(thigh - knee, spread * 0.5));
      // heel strike → flat → toe-off
      const roll = p.sit > 0 ? 0 : (-ls * 0.22 * walk + Math.max(0, lc) * 0.35 * (walk * 0.5 + run)) * (gait > 0.05 ? 1 : 0);
      this.set(`${side}Foot`, _q.setFromEuler(_e.set(roll, 0, 0)));
      this.follow(`${side}ToeBase`);
    }
    // ---- arms
    const ap = p.aimPitch;
    const aimD = new THREE.Vector3(0, Math.sin(ap), Math.cos(ap));
    for (const [side, sg] of [["Left", 1], ["Right", -1]] as const) {
      const bind = side === "Left" ? LEFTX : RIGHTX;
      const legPh = side === "Left" ? Math.PI : 0; // arms swing against the legs
      const as = Math.sin(ph + legPh);
      const shoulderSet = () => this.follow(`${side}Shoulder`);
      shoulderSet();
      let up: THREE.Vector3, fore: THREE.Vector3;
      const swingA = as * (0.32 * walk + 0.5 * run);
      up = swingDir(swingA, sg * 0.16);
      fore = swingDir(swingA + 0.18 + 1.1 * run, sg * 0.1);
      const strikeSide = p.lefty ? "Left" : "Right";
      if (p.handsUp > 0) {
        up = up.clone().lerp(dir(sg * 0.7, 0.7, 0.1), p.handsUp).normalize();
        fore = fore.clone().lerp(dir(sg * 0.1, 1, 0.1), p.handsUp).normalize();
      } else if (p.hold === "pistol" && p.aiming) {
        // two-handed pistol grip, both arms towards a point ahead of the chest
        const k = p.recoil * 0.25;
        const target = new THREE.Vector3(-0.05, 1.35 + Math.sin(ap) * 0.55 + k * 0.1, Math.cos(ap) * 0.55);
        const sh = new THREE.Vector3(sg * 0.2, 1.35, 0);
        up = target.clone().sub(sh).normalize().lerp(aimD, side === "Right" ? 0.6 : 0.2).normalize();
        fore = aimD.clone().add(new THREE.Vector3(-sg * 0.35, k, 0)).normalize();
        if (side === "Right") fore = aimD.clone().add(new THREE.Vector3(0, k, 0)).normalize();
      } else if (p.hold === "rifle") {
        const ready = p.aiming ? 1 : 0.55;
        const a = p.aiming ? ap : -0.6;
        const ad = new THREE.Vector3(0, Math.sin(a), Math.cos(a));
        if (side === "Right") { up = dir(-0.25, -0.75 * ready - (1 - ready), 0.35); fore = ad.clone().add(new THREE.Vector3(0.35, p.recoil * 0.2, 0)).normalize(); }
        else { up = ad.clone().add(new THREE.Vector3(-0.3, -0.35, 0)).normalize(); fore = ad.clone().add(new THREE.Vector3(-0.55, 0.05, 0)).normalize(); }
      } else if (p.hold === "pistol" && side === "Right") {
        up = swingDir(swingA * 0.4, -0.12); fore = swingDir(swingA * 0.4 + 0.6, -0.05);
      }
      if (p.strike >= 0 && side === strikeSide) {
        const t = p.strike;
        if (p.hold === "melee") {
          // overhead-to-forward swing
          const a = t < 0.35 ? 0.3 + 2.5 * (t / 0.35) : t < 0.65 ? 2.8 - 2.0 * ((t - 0.35) / 0.3) : 0.8 - 0.5 * ((t - 0.65) / 0.35);
          up = swingDir(a, sg * 0.18);
          fore = swingDir(a + 0.35, -sg * 0.1);
        } else {
          // jab: wind back, punch out, recover
          const k = t < 0.25 ? -t / 0.25 * 0.3 : t < 0.5 ? (t - 0.25) / 0.25 : 1 - (t - 0.5) / 0.5;
          const out = Math.max(0, k);
          up = up.clone().lerp(dir(-sg * 0.15, 0.05, 1), out).normalize();
          fore = fore.clone().lerp(dir(-sg * 0.1, 0.08, 1), out).normalize();
        }
      } else if (p.strike < 0 && p.hold === "none" && p.aiming) {
        // fists up: guard
        up = dir(sg * 0.25, -0.75, 0.6); fore = dir(-sg * 0.25, 0.85, 0.45);
      }
      if (p.sit > 0 && p.handsUp <= 0) {
        // hands forward on the bars
        up = up.clone().lerp(dir(sg * 0.25, -0.55, 0.8), p.sit).normalize();
        fore = fore.clone().lerp(dir(sg * 0.05, -0.25, 1), p.sit).normalize();
      }
      if ((p.limp ?? 0) > 0) { // arms flung out
        const lp = p.limp!, k = side === "Left" ? 0 : 2.1;
        up = up.clone().lerp(dir(sg * 0.85, 0.35 * Math.sin(ph * 1.7 + k), 0.4 * Math.cos(ph * 1.3 + k)).normalize(), lp).normalize();
        fore = fore.clone().lerp(dir(sg * 0.5, 0.5 * Math.sin(ph * 2.1 + k), 0.6).normalize(), lp).normalize();
      }
      this.aim(`${side}Arm`, bind, up);
      this.aim(`${side}ForeArm`, bind, fore);
      this.follow(`${side}Hand`);
    }
  }
}

/** ragdoll: aim every bone along the simulated joints (world positions, in RAG_BONES order) */
const _m = new THREE.Matrix4(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _a = new THREE.Vector3(), _iq = new THREE.Quaternion();
const _hq = new THREE.Quaternion(), _cq = new THREE.Quaternion(), UPV = new THREE.Vector3(0, 1, 0);
// small helpers for anyone holding a Rig
export const _tmp = { v: _d };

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
      this.rig = new Rig(m);
      m.scale.setScalar(scale);
    } else {
      const fb = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 1.1, 4, 8).translate(0, 0.85, 0), new THREE.MeshStandardMaterial({ color: 0x6688aa }));
      this.model = new THREE.Group().add(fb);
      this.rig = null;
    }
    this.model.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
    this.pivot.add(this.model);
    this.root.add(this.pivot);
    if (this.rig) {
      // weapons sit in the palm, their forward (+z) along the hand's bind direction (−x for the right hand)
      this.holder.rotation.y = -Math.PI / 2;
      this.holder.position.x = -0.06;
      this.rig.hand.add(this.holder);
    }
  }
  hold(o: THREE.Object3D | null) {
    if (this.held) this.holder.remove(this.held);
    this.held = o;
    if (o) this.holder.add(o);
  }
  /** advance the walk cycle for a ground speed (m/s) and pose */
  animate(dt: number, speed: number) {
    const p = this.pose;
    // cadence grows slower than speed: running lengthens the stride instead of shuffling faster
    p.phase += dt * (speed < 3.6 ? speed * 3.9 : 14 + (speed - 3.6) * 1.6);
    const g = speed < 0.15 ? 0 : speed < 3.6 ? Math.min(1, speed / 1.6) : 1 + Math.min(1, (speed - 3.6) / 3);
    p.gait += (g - p.gait) * Math.min(1, dt * 8);
    if (p.gait < 0.05) p.phase += dt * 1.2; // idle breathing
    this.rig?.pose(p);
  }
  /** world position of the muzzle/tip of what's held (or the hand) */
  tip(out: THREE.Vector3, len = 0.25) {
    if (!this.held) return (this.rig ? this.rig.hand : this.root).getWorldPosition(out);
    return out.set(0, 0.05, len).applyMatrix4(this.held.matrixWorld);
  }
}
