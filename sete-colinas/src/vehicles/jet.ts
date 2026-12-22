// Aircraft that fly like their weight: the stick asks for a roll or pitch rate and the airframe takes a moment to
// follow, the nose leads and the flight path comes after it, a banked wing turns you only as fast as the g-force it
// can pull, and hard turns, flaps, gear and air brakes all cost speed.
// Controls: Shift/Ctrl throttle, W/S pitch, A/D roll (steer on the ground), Q/E rudder, Space air brakes (wheel brakes
// on the ground), V flaps, G landing gear, F exit (landed) or bail out.
import * as THREE from "three";
import type RAPIER from "@dimforge/rapier3d-compat";
import { R, world, groups, G_VEHICLE, G_PLAYER, G_PED, G_STATIC, retire } from "../core/physics";
import { heightAt } from "../world/heightmap";
import { instance, fitObject, ModelKey } from "../core/assets";
import { fighter, type Surfaces } from "./fighter";
import type { Input } from "../core/input";
import { clamp, damp } from "../core/math";
import { downed } from "./wreck";

/** a fixed-wing type: the fighters, the light prop plane and the airliner */
export interface PlaneSpec { name: string; length: number; noseYaw: number; stall: number; rotate: number; maxV: number; cruise: number; gear: number; burner: boolean; roll: number; pitch: number; accel: number; box: [number, number, number];
  /** the model to use (default: the one passed in); twin: two fuselages this far apart (m), joined by one wing */
  model?: ModelKey; twin?: number }
export const PLANES: Record<string, PlaneSpec> = {
  fighter: { name: "Fighter jet", length: 15, noseYaw: Math.PI / 2, stall: 62, rotate: 72, maxV: 300, cruise: 190, gear: 0.02, burner: true, roll: 2.6, pitch: 1.5, accel: 0.35, box: [4.5, 1.3, 7] },
  prop: { name: "Light aircraft", length: 11, noseYaw: 0, stall: 28, rotate: 33, maxV: 75, cruise: 62, gear: 0.05, burner: false, roll: 1.6, pitch: 1.1, accel: 0.3, box: [5, 1.2, 3.6] },
  ultralight: { name: "Ultraleve", model: "propPlane", length: 6.5, noseYaw: 0, stall: 18, rotate: 22, maxV: 48, cruise: 40, gear: 0.03, burner: false, roll: 2.0, pitch: 1.4, accel: 0.45, box: [3, 0.8, 2.2] },
  bizjet: { name: "Jato executivo", model: "jet", length: 21, noseYaw: 0, stall: 55, rotate: 62, maxV: 260, cruise: 210, gear: 0.05, burner: false, roll: 1.3, pitch: 0.9, accel: 0.2, box: [5, 1.8, 10] },
  widebody: { name: "Widebody", model: "airliner", length: 62, noseYaw: 0, stall: 72, rotate: 82, maxV: 255, cruise: 225, gear: 0.08, burner: false, roll: 0.5, pitch: 0.42, accel: 0.09, box: [8, 5, 30] },
  jumbo: { name: "Jumbo", model: "airliner", length: 72, noseYaw: 0, stall: 75, rotate: 85, maxV: 255, cruise: 228, gear: 0.09, burner: false, roll: 0.42, pitch: 0.36, accel: 0.08, box: [9, 6, 35] },
  colosso: { name: "Colosso (recorde de carga)", model: "airliner", length: 92, noseYaw: 0, stall: 74, rotate: 82, maxV: 235, cruise: 210, gear: 0.12, burner: false, roll: 0.32, pitch: 0.28, accel: 0.06, box: [11, 8, 45] },
  tita: { name: "Titã (dois corpos, a maior envergadura do mundo)", model: "airliner", twin: 34, length: 76, noseYaw: 0, stall: 70, rotate: 78, maxV: 200, cruise: 180, gear: 0.1, burner: false, roll: 0.25, pitch: 0.24, accel: 0.05, box: [26, 7, 37] },
  airliner: { name: "Airliner", length: 38, noseYaw: 0, stall: 70, rotate: 78, maxV: 250, cruise: 220, gear: 0.05, burner: false, roll: 0.7, pitch: 0.55, accel: 0.12, box: [5, 3, 18] },
};
const _f = new THREE.Vector3(), _r = new THREE.Vector3(), _u = new THREE.Vector3(), _dq = new THREE.Quaternion(), _e = new THREE.Euler();
const Y = new THREE.Vector3(0, 1, 0);
/** where a model's wing is, found once by dropping rays on it: at each station the front, the back and the height */
interface Station { x: number; z0: number; z1: number; y: number }
const wings = new Map<string, { span: number; wing: Station[]; tail: Station | null; spine: Station | null }>();
function survey(key: string, o: THREE.Object3D, len: number) {
  let w = wings.get(key); if (w) return w; o.updateMatrixWorld(true); const box = new THREE.Box3().setFromObject(o), span = box.max.x - box.min.x, rc = new THREE.Raycaster(), D = new THREE.Vector3(0, -1, 0);
  const probe = (x: number, a: number, b: number, n: number): Station | null => { let s: Station | null = null; for (let i = 0; i <= n; i++) { const z = a + ((b - a) * i) / n; rc.set(new THREE.Vector3(x, box.max.y + 1, z), D); const h = rc.intersectObject(o, true).find((q) => (q.object as THREE.Mesh).visible && !((q.object as THREE.Mesh).material as THREE.Material).transparent); if (h) { if (!s) s = { x, z0: z, z1: z, y: h.point.y }; else { s.z1 = z; if (i % 2) s.y += (h.point.y - s.y) * 0.3; } } } return s; };
  w = { span, wing: [0.17, 0.27, 0.38].map((k) => probe(span * k, len * 0.3, -len * 0.33, 26)).filter((q): q is Station => !!q && q.z0 - q.z1 > len * 0.02), tail: probe(span * 0.08, -len * 0.36, -len * 0.52, 10), spine: null }; wings.set(key, w); return w;
}

/** ground level enough ahead to slide along */
const hm_flat = (p: THREE.Vector3, f: THREE.Vector3) => Math.abs(heightAt(p.x + f.x * 40, p.z + f.z * 40) - heightAt(p.x, p.z)) < 5;

export class Jet {
  root = new THREE.Group();
  pos = new THREE.Vector3();
  q = new THREE.Quaternion();
  speed = 0; throttle = 0; vy = 0;
  onGround = true;
  driven = false;
  crashed = 0;
  private home: { x: number; z: number; yaw: number };
  private flame: THREE.Mesh;
  private body: RAPIER.RigidBody;
  private flash: THREE.Mesh;
  length: number;
  spec: PlaneSpec;
  private prop: THREE.Object3D | null = null;
  private surf: Surfaces | null = null; private ctl = { p: 0, r: 0, y: 0, f: 0, w: 0, t: 0 };
  /** landing gear: down, and how far down it is (1 down, 0 up), and the model's gear parts */
  gearDown = true; gearT = 1; belly = false;
  private gearParts: { o: THREE.Object3D; p: THREE.Vector3; s: THREE.Vector3; up: THREE.Vector3 }[] = [];
  private lastVs = 0;
  /** flaps 0, 1 or 2 notches; the air brake 0..1; the g you're pulling; angle between nose and flight path */
  flaps = 0; brake = 0; n = 1; aoa = 0; span = 10; private flapT = 0; private spool = 0; private rate = new THREE.Vector3(); private dir = new THREE.Vector3(0, 0, 1); private panels: { o: THREE.Object3D; k: "air" | "flap" | "ail" | "elev"; s: number }[] = [];
  /** which way it's really going, m/s */
  get velocity() { return this.dir.clone().multiplyScalar(this.speed).add(new THREE.Vector3(0, this.vy, 0)); }
  get stallV() { return this.spec.stall * (1 - 0.11 * this.flapT); }
  get wingTip() { return this.span * 0.47; }
  get name() { return this.spec.name; }

  constructor(scene: THREE.Scene, key: ModelKey, x: number, z: number, yaw: number, kind: keyof typeof PLANES = "fighter") {
    this.spec = PLANES[kind];
    this.length = this.spec.length;
    this.home = { x, z, yaw };
    const mk = this.spec.model ?? key, tw = this.spec.twin ?? 0;
    const holder = new THREE.Group();
    if (this.spec.burner) { const f = fighter(key === "fighterSand" ? 1 : 0); this.surf = f.surfaces; holder.add(f); } else for (const side of tw ? [-1, 1] : [0]) {
      const m = instance(mk);
      if (!m) continue;
      fitObject(m, this.length, "length");
      m.rotation.y = this.spec.noseYaw; // model's nose → local +z
      m.position.x += side * tw / 2;
      holder.add(m);
      this.prop ??= m.getObjectByName("propeller") ?? null;
    }
    if (tw) {
      // the twin-body giant: one long centre wing joining the two fuselages, with its own engines
      const mat = new THREE.MeshStandardMaterial({ color: 0xeef0f2, roughness: 0.5, metalness: 0.2 });
      const wing = new THREE.Mesh(new THREE.BoxGeometry(tw, 0.9, this.length * 0.16), mat);
      wing.position.set(0, this.length * 0.075, this.length * 0.02); holder.add(wing);
      const tail = new THREE.Mesh(new THREE.BoxGeometry(tw, 0.5, this.length * 0.07), mat);
      tail.position.set(0, this.length * 0.16, -this.length * 0.43); holder.add(tail);
      const eng = new THREE.CylinderGeometry(1.6, 1.4, 7, 14); eng.rotateX(Math.PI / 2);
      const em = new THREE.MeshStandardMaterial({ color: 0x9aa0a8, roughness: 0.4, metalness: 0.6 });
      for (const x of [-tw * 0.28, -tw * 0.12, tw * 0.12, tw * 0.28]) { const e = new THREE.Mesh(eng, em); e.position.set(x, this.length * 0.05, this.length * 0.08); holder.add(e); }
    }
    // the parts that move: spoilers on top of the wing, flaps and ailerons behind it, elevators on the tail
    {
      const w = survey(`${mk}${this.length}${tw}`, holder, this.length), mat = new THREE.MeshStandardMaterial({ color: this.surf ? 0x6d757c : 0xc9cdd1, roughness: 0.55, metalness: 0.25, side: THREE.DoubleSide }), panel = (k: "air" | "flap" | "ail" | "elev", x: number, y: number, z: number, wide: number, deep: number, s: number) => { const g = new THREE.Group(), m = new THREE.Mesh(new THREE.BoxGeometry(wide, Math.max(0.02, this.length * 0.0018), deep).translate(0, 0, -deep / 2), mat); g.position.set(x, y, z); g.add(m); this.root.add(g); this.panels.push({ o: g, k, s }); };
      this.span = w.span;
      if (this.surf) panel("air", 0, 2.02 + 0.62, 0.35, 0.95, 1.5, 1);
      else {
        for (const q of w.wing) for (const s of [-1, 1]) { const c = q.z0 - q.z1, out = q === w.wing[w.wing.length - 1] && w.wing.length > 1; if (!out) panel("air", q.x * s, q.y + 0.03, q.z0 - c * 0.55, w.span * 0.075, c * 0.26, 1); panel(out ? "ail" : "flap", q.x * s, q.y - this.length * 0.003, q.z1 + c * 0.05, w.span * 0.085, c * 0.24, s); }
        if (w.tail && w.tail.z0 - w.tail.z1 > this.length * 0.015) for (const s of [-1, 1]) panel("elev", w.tail.x * s, w.tail.y - 0.02, w.tail.z1 + (w.tail.z0 - w.tail.z1) * 0.1, w.span * 0.09, (w.tail.z0 - w.tail.z1) * 0.4, s);
      }
    }
    if (!this.surf) holder.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.root.add(holder);
    // the gear legs and wheels (not their doors), topmost of each, to fold up into the belly
    this.root.updateMatrixWorld(true);
    const isGear = (o: THREE.Object3D | null) => !!o && /^(gear|wheel)/.test(o.name) && !/door/.test(o.name);
    holder.traverse((o) => {
      if (!isGear(o) || isGear(o.parent) || !o.parent) return;
      const bb = new THREE.Box3().setFromObject(o), hgt = bb.max.y - bb.min.y;
      const a = o.parent.worldToLocal(new THREE.Vector3(0, 0, 0)), b = o.parent.worldToLocal(new THREE.Vector3(0, hgt * 0.9, 0));
      this.gearParts.push({ o, p: o.position.clone(), s: o.scale.clone(), up: b.sub(a) });
    });
    const fg = new THREE.ConeGeometry(0.55, 5, 10, 1, true); fg.rotateX(-Math.PI / 2); fg.translate(0, 0.9, -this.length / 2 - 2.2);
    this.flame = new THREE.Mesh(fg, new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.root.add(this.flame);
    this.flash = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffb060, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.flash.visible = false;
    scene.add(this.root, this.flash);
    this.body = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased());
    const [bx, by, bz] = this.spec.box;
    world.createCollider(R.ColliderDesc.cuboid(bx, by, bz).setTranslation(0, by + 0.1, 0).setCollisionGroups(groups(G_VEHICLE, G_PLAYER | G_PED | G_VEHICLE)), this.body);
    this.reset();
  }

  reset() {
    this.pos.set(this.home.x, heightAt(this.home.x, this.home.z) + this.spec.gear, this.home.z);
    this.q.setFromAxisAngle(Y, this.home.yaw);
    this.speed = 0; this.throttle = 0; this.vy = 0; this.onGround = true; this.crashed = 0; this.gearDown = true; this.gearT = 1; this.belly = false; this.flaps = 0; this.flapT = 0; this.brake = 0; this.spool = 0; this.n = 1; this.aoa = 0; this.rate.set(0, 0, 0); this.poseGear();
    this.root.visible = true;
    this.sync();
  }

  dispose(scene: THREE.Scene) { scene.remove(this.root, this.flash); this.body = retire(this.body); }
  get forward() { return _f.set(0, 0, 1).applyQuaternion(this.q); }
  get heading() { const f = this.forward; return Math.atan2(f.x, f.z); }
  get roll() { _r.set(-1, 0, 0).applyQuaternion(this.q); return Math.asin(clamp(_r.y, -1, 1)); }
  get pitch() { return Math.asin(clamp(this.forward.y, -1, 1)); }
  get canExit() { return this.onGround && this.speed < 8; }
  stats() {
    const alt = Math.max(0, Math.round(this.pos.y - heightAt(this.pos.x, this.pos.z)));
    return { name: this.spec.name, kmh: this.speed * 3.6, max: this.spec.maxV * 3.6, extra: `ALT <b>${alt}</b> m · V/S <b>${this.lastVs.toFixed(1)}</b> · THR <b>${Math.round(this.throttle * 100)}%</b> ${this.onGround ? "" : `· <b>${this.n.toFixed(1)}</b> G `}${this.flaps ? `· FLAPS <b>${this.flaps}</b> ` : ""}${this.brake > 0.1 && !this.onGround ? "· <b style='color:#ffd75a'>AIR BRAKE</b> " : ""}· GEAR <b>${this.gearDown ? (this.gearT > 0.98 ? "DOWN" : "…") : this.gearT > 0.02 ? "…" : "UP"}</b>${!this.onGround && !this.gearDown && alt < 150 && this.lastVs < -1 ? " · <b style='color:#ff6b5b'>GEAR!</b>" : ""}${this.throttle > 0.85 && this.spec.burner ? " · <b style='color:#ffa040'>AFTERBURNER</b>" : ""}${!this.onGround && this.speed < this.stallV ? " · <b style='color:#ff6b5b'>STALL</b>" : ""}` };
  }
  hud() {
    return `<b>${Math.round(this.speed * 3.6)}</b> km/h · ALT <b>${Math.max(0, Math.round(this.pos.y - heightAt(this.pos.x, this.pos.z)))}</b> m · THR <b>${Math.round(this.throttle * 100)}%</b>${this.throttle > 0.85 ? " · AFTERBURNER" : ""}${!this.onGround && this.speed < this.spec.stall ? " · <span style='color:#ff6b5b'>STALL</span>" : ""}`;
  }

  /** fold the gear: legs slide up into the belly and shrink away */
  private poseGear() {
    const t = this.gearT, e = t * t * (3 - 2 * t);
    for (const g of this.gearParts) {
      g.o.position.copy(g.p).addScaledVector(g.up, 1 - e);
      g.o.scale.copy(g.s).multiplyScalar(0.25 + 0.75 * e);
      g.o.visible = t > 0.03;
    }
  }
  private shade = true;
  private sync() {
    // at speed the shadow map lags a frame behind and the aircraft would stand in its own shadow
    const s = this.speed < 30; if (s !== this.shade) { this.shade = s; this.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.receiveShadow = s; }); }
    this.root.position.copy(this.pos);
    this.root.quaternion.copy(this.q);
    this.body.setNextKinematicTranslation(this.pos);
    this.body.setNextKinematicRotation(this.q);
  }

  /** returns "crash" when the jet is destroyed this frame */
  update(dt: number, input: Input | null): "crash" | "hard" | null {
    let hard = false;
    if (this.crashed > 0) {
      this.crashed -= dt;
      const k = 1;
      this.flash.scale.setScalar(4 + k * 40);
      (this.flash.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - k * 4);
      if (this.crashed <= 0) { this.flash.visible = false; this.reset(); }
      return null;
    }
    const c = input && this.driven ? input : null;
    if (c && c.hit("KeyG") && (!this.onGround || this.speed < 1)) { this.gearDown = !this.gearDown; if (this.onGround) this.belly = !this.gearDown; }
    const gt = this.gearDown ? 1 : 0;
    if (this.gearT !== gt) { this.gearT = clamp(this.gearT + Math.sign(gt - this.gearT) * dt / 3, 0, 1); this.poseGear(); }
    const gearH = this.belly ? Math.min(0.5, this.spec.gear) : this.spec.gear;
    const thrUp = c ? (c.sprint || c.up > 0.5 ? 1 : 0) : 0, thrDn = c ? (c.down_ > 0.5 ? 1 : 0) : 0;
    this.throttle = clamp(this.throttle + (thrUp - thrDn) * 0.55 * dt, 0, 1);
    if (!c) this.throttle = 0;
    const pitchIn = c ? c.forward : 0, rollIn = c ? c.steer : 0, yawIn = c ? c.yaw : 0;
    const brake = c?.handbrake ? 1 : 0;
    const f = this.forward;
    const sp = this.spec;
    if (c && c.hit("KeyV")) this.flaps = (this.flaps + 1) % 3;
    this.flapT = clamp(this.flapT + clamp(this.flaps - this.flapT, -1, 1) * dt * 0.9, 0, 2);
    this.brake = damp(this.brake, brake, brake ? 5 : 7, dt);
    // engines take time to spin up, big ones longest; below idle thrust the air slows you, the more the faster you go
    const big = clamp(this.length / 60, 0, 1.3); this.spool += (this.throttle - this.spool) * (1 - Math.exp(-dt / (sp.burner ? 0.25 : 0.35 + big * 1.1)));
    const target = this.spool * (this.spool > 0.85 && sp.burner ? sp.maxV : sp.cruise), air = this.speed / sp.cruise;
    if (this.onGround) this.speed += ((target - this.speed) * (target > this.speed ? sp.accel : 0.12 + brake * (0.35 + 9 / Math.max(this.speed, 6)) + (this.belly ? 0.5 : 0))) * dt;
    else {
      const load = Math.max(0, this.n - 1);
      this.speed += ((target - this.speed) * (target > this.speed ? sp.accel : sp.burner ? 0.05 : this.length < 14 ? 0.12 : 0.035) - 9.8 * this.dir.y
        - this.brake * (2.2 + 15 * air * air) - (this.flapT * 1.1 + this.gearT * 1.3) * air * air * 2 - (sp.burner ? 0.09 : 0.5) * load * load) * dt;
    }
    this.speed = clamp(this.speed, 0, sp.maxV * 1.18);
    const stall = this.stallV, auth = clamp((this.speed / stall - 0.3) / 0.9, 0.06, 1);

    if (this.onGround) {
      // taxi: steer with A/D, rotate with S (nose up) above rotation speed
      const yawRate = -rollIn * clamp(this.speed / 12, 0, 1) * (this.speed > 40 ? 0.25 : 0.9) - yawIn * 0.3;
      this.q.premultiply(_dq.setFromAxisAngle(Y, yawRate * dt));
      // keep level on the ground
      _e.setFromQuaternion(this.q, "YXZ");
      let pitchUp = -_e.x;
      if (this.speed > this.spec.rotate && pitchIn < -0.2) pitchUp = Math.min(0.35, pitchUp + 0.6 * dt);
      else pitchUp = damp(pitchUp, 0, 4, dt);
      this.q.setFromEuler(_e.set(-pitchUp, _e.y, 0, "YXZ"));
      const gh = heightAt(this.pos.x, this.pos.z) + gearH;
      // walls, fences and hangars stop you on the ground
      if (this.speed > 0.5) { const h = world.castRay(new R.Ray({ x: this.pos.x, y: this.pos.y + 1.8, z: this.pos.z }, _u.copy(this.forward).setY(0).normalize()), this.length * 0.42 + this.speed * dt, true, undefined, groups(0x8000, G_STATIC)); if (h) { if (this.speed > 28) return this.crash(); this.speed = 0; } }
      this.pos.addScaledVector(this.forward, this.speed * dt);
      if (pitchUp > 0.12 && this.speed > this.spec.rotate && !this.belly) { this.onGround = false; this.vy = 0; this.n = 1; this.rate.set(0, 0, 0); this.dir.copy(this.forward); }
      else this.pos.y = gh;
    } else {
      // the stick asks for a rate; the airframe gets there in its own time, and never past the g it can take
      const G = sp.burner ? 9 : this.length < 14 ? 4.2 : 2.5, lag = sp.burner ? 0.13 : 0.16 + big * 0.5, k = 1 - Math.exp(-dt / lag), v0 = Math.max(this.speed, 25), pull = Math.min(sp.pitch * auth, (G * 9.8) / v0), W = this.rate;
      W.x += (pitchIn * pull * (pitchIn > 0 ? 0.6 : 1) - W.x) * k; W.z += (rollIn * sp.roll * auth - W.z) * k; W.y += (-yawIn * 0.2 * auth - W.y) * k;
      const bad = clamp((stall * 1.08 - this.speed) / stall, 0, 1); // buffet, then a wing drops
      if (bad > 0) { W.z += (Math.random() - 0.5) * bad * 9 * dt * 6; W.x += (Math.random() - 0.5) * bad * 5 * dt * 6; }
      _dq.setFromEuler(_e.set(W.x * dt, W.y * dt, W.z * dt, "XYZ"));
      this.q.multiply(_dq);
      // a banked wing pulls you round: g·tan(bank)/v, so slow and steep turns tightest
      _r.set(-1, 0, 0).applyQuaternion(this.q); const upY = new THREE.Vector3(0, 1, 0).applyQuaternion(this.q).y;
      if (upY > 0) this.q.premultiply(_dq.setFromAxisAngle(Y, ((9.8 * clamp(_r.y / Math.max(upY, 0.2), -2.6, 2.6)) / v0) * 1.3 * auth * dt));
      // stall: the wing lets go, you sink and the nose drops
      if (this.speed < stall) {
        this.vy -= 9.8 * (1 - this.speed / stall) * dt * 1.6;
        this.q.multiply(_dq.setFromAxisAngle(_u.set(1, 0, 0), 0.55 * (1 - this.speed / stall) * dt));
      } else this.vy = damp(this.vy, 0, 1.5, dt);
      this.q.normalize();
      // the flight path follows the nose; the angle between them is what the wing is working with
      const nose = this.forward.clone(), old = this.dir.clone(); this.dir.lerp(nose, 1 - Math.exp(-dt * (sp.burner ? 3.2 : 2.6 - big * 1.1) * clamp(this.speed / stall, 0.3, 1.4))).normalize();
      this.aoa = nose.angleTo(this.dir); { const turn = (old.angleTo(this.dir) / Math.max(dt, 1e-3)) * this.speed / 9.8; this.n = damp(this.n, Math.min(G * 1.1, Math.hypot(turn, upY * Math.sqrt(Math.max(0, 1 - nose.y * nose.y)))), 6, dt); }
      const v = this.dir.clone().multiplyScalar(this.speed);
      v.y += this.vy;
      // ground effect: close to the runway the air cushions the sink, so a careful approach floats down
      const agl = this.pos.y - heightAt(this.pos.x, this.pos.z) - this.spec.gear;
      if (agl < 14 && v.y < 0 && this.pitch > -0.12) v.y *= 0.45 + 0.55 * clamp(agl / 14, 0, 1);
      this.lastVs = v.y;
      // obstacle ahead (buildings, towers, bridge)
      const dist = v.length() * dt + 4;
      const dir = v.clone().normalize();
      let hit = world.castRay(new R.Ray(this.pos, dir), dist, true, undefined, groups(0x8000, G_STATIC));
      // the wings hit things too
      if (!hit && this.pos.y < 400) for (const s of [-1, 1]) { _u.set(this.wingTip * s, this.length * 0.05, -this.length * 0.05).applyQuaternion(this.q).add(this.pos); hit ??= world.castRay(new R.Ray(_u, dir), dist, true, undefined, groups(0x8000, G_STATIC)); }
      this.pos.addScaledVector(v, dt);
      const gh = heightAt(this.pos.x, this.pos.z) + this.spec.gear;
      if (hit) return this.crash();
      if (this.pos.y <= gh) {
        // touchdown: gentle enough, wings level, nose not down; gear up, only a very soft belly landing survives
        const sink = -v.y, down = this.gearT > 0.95;
        if (down && sink < 9 && Math.abs(this.roll) < 0.45 && this.pitch > -0.16 && gh > 1) { this.onGround = true; this.belly = false; this.pos.y = gh; this.vy = 0; }
        else if (!down && sink < 3 && Math.abs(this.roll) < 0.25 && this.pitch > -0.1 && gh > 1) { this.onGround = true; this.belly = true; this.vy = 0; this.pos.y = heightAt(this.pos.x, this.pos.z) + Math.min(0.5, this.spec.gear); }
        // too hard for the gear but flat enough: the legs fold and it slides on its belly
        else if (sink < 17 && Math.abs(this.roll) < 0.6 && this.pitch > -0.3 && gh > 1 && hm_flat(this.pos, this.forward)) { this.onGround = hard = true; this.belly = true; this.gearDown = false; this.gearT = 0; this.poseGear(); this.vy = 0; this.speed *= 0.8; this.pos.y = heightAt(this.pos.x, this.pos.z) + Math.min(0.5, this.spec.gear); }
        else return this.crash();
      }
      if (this.pos.y < 0.6 && gh < 0.6) return this.crash();
      this.pos.y = Math.min(this.pos.y, 2200);
    }
    const fl = this.flame.material as THREE.MeshBasicMaterial;
    fl.opacity = 0; this.flame.visible = false;
    if (this.surf) { // the surfaces go where the stick sends them, flaps come out slow with the gear
      const C = this.ctl, k = 1 - Math.exp(-dt * 9); C.p += (pitchIn - C.p) * k; C.r += (rollIn - C.r) * k; C.y += (yawIn - C.y) * k; C.f += (this.flapT / 2 - C.f) * dt * 2; C.w += (this.throttle - C.w) * dt * 2; C.t = (C.t + dt) % 1000;
      this.surf.set(-C.p, C.r, C.y, C.f, brake, C.w, C.t);
    }
    for (const p of this.panels) { const w = p.k === "air" ? -this.brake * 0.95 : p.k === "flap" ? this.flapT * 0.36 : p.k === "ail" ? clamp(-p.s * rollIn, -1, 1) * 0.3 : -pitchIn * 0.32; p.o.rotation.x = p.k === "air" ? w : damp(p.o.rotation.x, -w, 7, dt); p.o.visible = p.k !== "air" || this.brake > 0.03; }
    if (this.prop) this.prop.rotation.z += this.throttle * 60 * dt;
    this.flame.scale.set(1, 1, 0.4 + this.throttle);
    this.sync();
    return hard ? "hard" : null;
  }

  crash(): "crash" {
    this.flame.visible = false; for (const p of this.panels) p.o.visible = p.k !== "air";
    this.root.position.copy(this.pos); this.root.quaternion.copy(this.q); downed.hook?.(this.root, this.velocity, this.length);
    this.crashed = 75;
    this.flash.visible = false; // main.ts sets off a real explosion
    this.root.visible = false;
    this.speed = 0; this.throttle = 0;
    this.body.setNextKinematicTranslation({ x: 0, y: -900, z: 0 });
    return "crash";
  }
}
