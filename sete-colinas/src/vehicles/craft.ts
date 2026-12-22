// Arcade vehicles that aren't cars: motorbikes (lean, wheelspin, thrown off in a hard crash), boats
// (water only, bob and wake, bounce off the shore) and helicopters (rotor spin-up, hover, climb, strafe,
// land on the ground or on roofs). Kinematic, moved by a Rapier character controller so they slide
// along walls. The police helicopter flies itself (autopilot).
import * as THREE from "three";
import { downed } from "./wreck";
import type RAPIER from "@dimforge/rapier3d-compat";
import { R, world, groups, G_VEHICLE, G_PLAYER, G_PED, G_STATIC, retire } from "../core/physics";
import { heightAt } from "../world/heightmap";
import { groundAt } from "../world/layout";
import { G } from "../world/data";
import { WATER_LEVEL } from "../config";
import { instance, fitObject, ModelKey } from "../core/assets";
import type { Input } from "../core/input";
import { clamp, damp } from "../core/math";
import { seaHeight } from "../world/sea";
import { BIKE_PAINT, mota } from "./mota";
import { jetski } from "./shapes";

export type CraftKind = "bike" | "boat" | "heli";
export interface CraftSpec { name: string; model: ModelKey; kind: CraftKind; length: number; maxV: number; accel: number; turn: number; box: [number, number, number]; ski?: boolean }
export const CRAFTS: Record<string, CraftSpec> = {
  motorbike: { name: "Mota", model: "jet", kind: "bike", length: 2.3, maxV: 55, accel: 13, turn: 2.0, box: [0.4, 0.6, 1.05] },
  speedboat: { name: "Lancha", model: "speedboat", kind: "boat", length: 6.5, maxV: 32, accel: 7, turn: 0.95, box: [1.5, 0.8, 3.1] },
  speedboat2: { name: "Semirrígido", model: "speedboat2", kind: "boat", length: 5.5, maxV: 26, accel: 8, turn: 1.1, box: [1.6, 0.7, 2.6] },
  jetski: { name: "Mota de água", model: "speedboat", kind: "boat", length: 3.3, maxV: 31, accel: 13, turn: 1.7, box: [0.6, 0.45, 1.6], ski: true },
  tug: { name: "Rebocador", model: "tug", kind: "boat", length: 13, maxV: 13, accel: 2.5, turn: 0.45, box: [3.2, 1.5, 6.3] },
  heli: { name: "Helicóptero", model: "heli", kind: "heli", length: 12, maxV: 62, accel: 1.6, turn: 1.3, box: [1.3, 1.4, 4.5] },
  heliPolice: { name: "Helicóptero da PSP", model: "heliPolice", kind: "heli", length: 13, maxV: 66, accel: 1.7, turn: 1.3, box: [1.3, 1.4, 4.8] },
};

let skis = 0;
const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, "YXZ");
/** where the camera is: boats further off just lie flat */
export const cam = { x: 0, z: 0 };
export const isWater = (x: number, z: number) => groundAt(x, z) === G.Water && heightAt(x, z) < WATER_LEVEL + 0.4;

let bikes = 0;
export class Craft {
  root = new THREE.Group();
  private model = new THREE.Group();
  spec: CraftSpec;
  pos = new THREE.Vector3();
  yaw = 0;
  /** forward speed (bikes, boats); helicopters use vel */
  speed = 0;
  vel = new THREE.Vector3();
  driven = false;
  grounded = true;
  health = 100;
  crashed = 0;
  /** helicopter rotor speed 0..1 */
  rpm = 0;
  /** how fast it was going when it threw you off */
  impact = 0;
  private lean = 0; private pitchV = 0; private rollV = 0; private bob = Math.random() * 6;
  private body: RAPIER.RigidBody;
  private collider: RAPIER.Collider;
  private ctrl: RAPIER.KinematicCharacterController;
  private rotors: { o: THREE.Object3D; axis: "y" | "x" }[] = [];
  private wheels: THREE.Object3D[] = []; private fork: THREE.Object3D | null = null;
  private home: { x: number; z: number; yaw: number };
  /** set by the game: white spray for wakes */
  wake: ((x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number) => void) | null = null;

  constructor(scene: THREE.Scene, key: keyof typeof CRAFTS, x: number, z: number, yaw: number) {
    this.spec = CRAFTS[key];
    this.home = { x, z, yaw };
    const m = this.spec.ski ? jetski(skis++) : this.spec.kind === "bike" ? mota(BIKE_PAINT[bikes++ % BIKE_PAINT.length]) : instance(this.spec.model);
    if (m) {
      if (this.spec.kind === "bike") { this.fork = m.userData.fork; this.wheels.push(...m.userData.wheels); } else if (!this.spec.ski) fitObject(m, this.spec.length, "length");
      this.model.add(m);
      m.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; }
        if (/^rotor-tail$/i.test(o.name)) this.rotors.push({ o, axis: "x" });
        else if (/^rotor(-main)?$/i.test(o.name)) this.rotors.push({ o, axis: "y" });
        if (/^wheel-[fr]$/i.test(o.name)) this.wheels.push(o);
      });
    }
    this.root.add(this.model);
    scene.add(this.root);
    const [bx, by, bz] = this.spec.box;
    this.body = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased());
    this.collider = world.createCollider(R.ColliderDesc.cuboid(bx, by, bz).setTranslation(0, by + 0.15, 0)
      .setCollisionGroups(groups(G_VEHICLE, G_PLAYER | G_PED | G_VEHICLE)), this.body);
    this.ctrl = world.createCharacterController(0.05);
    this.ctrl.setUp({ x: 0, y: 1, z: 0 });
    if (this.spec.kind === "bike") { this.ctrl.enableAutostep(0.35, 0.3, true); this.ctrl.enableSnapToGround(0.5); this.ctrl.setMaxSlopeClimbAngle(0.8); }
    this.reset();
  }
  get kind() { return this.spec.kind; }
  get name() { return this.spec.name; }
  get heading() { return this.yaw; }
  get roll() { return this.rollV; }
  get pitch() { return this.pitchV; }
  get position() { return this.pos; }
  get groundSpeed() { return this.kind === "heli" ? Math.hypot(this.vel.x, this.vel.z) : Math.abs(this.speed); }
  get canExit() {
    if (this.kind === "heli") return this.grounded && this.groundSpeed < 3;
    return this.kind === "bike" || Math.abs(this.speed) < 5;
  }
  get seat() { return this.spec.box[1] * 2 + 0.2; }

  reset() {
    const { x, z, yaw } = this.home;
    this.yaw = yaw; this.speed = 0; this.vel.set(0, 0, 0); this.rpm = 0; this.crashed = 0; this.health = 100;
    this.pos.set(x, this.kind === "boat" ? WATER_LEVEL : this.groundY(x, z, heightAt(x, z) + 20), z);
    this.grounded = true;
    this.root.visible = true; this.collider.setEnabled(true);
    this.sync();
  }

  /** highest walkable surface under (x,z) below y: roofs, decks, or the terrain */
  private groundY(x: number, z: number, from: number) {
    const ray = new R.Ray({ x, y: from, z }, { x: 0, y: -1, z: 0 });
    const hit = world.castRay(ray, 400, true, undefined, groups(0x8000, G_STATIC));
    const t = heightAt(x, z);
    return hit ? Math.max(t, from - hit.timeOfImpact) : t;
  }

  stats() {
    const extra = this.kind === "heli" ? `ALT <b>${Math.max(0, Math.round(this.pos.y - heightAt(this.pos.x, this.pos.z)))}</b> m · ROTOR <b>${Math.round(this.rpm * 100)}%</b>` : undefined;
    return { name: this.spec.name, kmh: this.groundSpeed * 3.6, max: this.spec.maxV * 3.6, health: this.health, extra };
  }

  private sync() {
    this.root.position.copy(this.pos);
    this.root.rotation.set(0, this.yaw, 0);
    this.model.rotation.set(this.pitchV, 0, this.rollV, "YXZ");
    this.body.setNextKinematicTranslation(this.pos);
    _q.setFromAxisAngle(_v.set(0, 1, 0), this.yaw);
    this.body.setNextKinematicRotation(_q);
  }

  /** slide the collider by (dx, dz); returns the fraction of the move it managed */
  private move(dx: number, dy: number, dz: number) {
    this.collider.setTranslation({ x: this.pos.x, y: this.pos.y + this.spec.box[1] + 0.15, z: this.pos.z });
    this.ctrl.computeColliderMovement(this.collider, { x: dx, y: dy, z: dz }, undefined, groups(G_VEHICLE, G_STATIC | G_VEHICLE), (c) => c.handle !== this.collider.handle);
    const m = this.ctrl.computedMovement();
    this.pos.x += m.x; this.pos.y += m.y; this.pos.z += m.z;
    const want = Math.hypot(dx, dz);
    return want < 1e-5 ? 1 : Math.hypot(m.x, m.z) / want;
  }

  /** per frame. Returns "crash" (destroyed) or "eject" (rider thrown off) or null */
  update(dt: number, input: Input | null): "crash" | "eject" | null {
    if (this.crashed > 0) { this.crashed -= dt; if (this.crashed <= 0) this.reset(); return null; }
    const c = this.driven ? input : null;
    if (this.driven) this.fallen = false;
    if (!c && this.kind !== "heli" && Math.abs(this.speed) < 0.05 && this.kind !== "boat" && !(this.fallen && Math.abs(this.lean) < 1.3) && !(!this.fallen && Math.abs(this.lean) > 0.02)) return null;
    let r: "crash" | "eject" | null = null;
    if (this.kind === "bike") r = this.bike(dt, c);
    else if (this.kind === "boat") this.boat(dt, c);
    else r = this.heli(dt, c);
    this.sync();
    return r;
  }

  /** lying on its side after throwing you off */
  fallen = false; private turnV = 0;
  private bike(dt: number, c: Input | null) {
    const s = this.spec;
    const thr = c ? c.throttle : 0, brk = c ? c.brake : 0, steer = c ? c.steer : 0;
    if (thr > 0) this.speed += (this.speed < 0 ? 25 : s.accel * (1 - Math.max(0, this.speed) / s.maxV)) * thr * dt;
    if (brk > 0) this.speed -= (this.speed > 0.5 ? 26 : 5) * brk * dt;
    if (c?.handbrake) this.speed = damp(this.speed, 0, 2.5, dt);
    this.speed = clamp(this.speed - this.speed * 0.15 * dt * (thr > 0 ? 0 : 1), -6, s.maxV);
    if (!c) this.speed = damp(this.speed, 0, 1.5, dt);
    // the bars answer quickly but not at once, and the tyres only hold so much: about 50 degrees of lean
    this.turnV = damp(this.turnV, steer, 6, dt); const sp = Math.abs(this.speed), grip = clamp(sp / 6, 0, 1) / (1 + sp / 28), rate = this.turnV * Math.min(s.turn * grip, 11.4 / Math.max(sp, 1)) * Math.sign(this.speed || 1);
    if (!this.fallen) this.yaw -= rate * dt; else { this.speed = damp(this.speed, 0, 1.4, dt); this.yaw += this.speed * 0.12 * dt; }
    const f = this.speed * dt;
    const gy = heightAt(this.pos.x, this.pos.z);
    const fall = this.pos.y > gy + 0.05 ? -Math.min(1, 9.8 * dt) * dt * 40 : -0.05;
    const got = this.move(Math.sin(this.yaw) * f, fall, Math.cos(this.yaw) * f);
    this.pos.y = Math.max(this.pos.y, heightAt(this.pos.x, this.pos.z));
    // hit a wall at speed: off you go
    if (got < 0.35 && Math.abs(this.speed) > 9 && !this.fallen) { this.impact = Math.abs(this.speed); this.speed *= -0.22; this.fallen = true; return "eject" as const; }
    if (got < 0.35) this.speed *= 0.5;
    this.lean = damp(this.lean, this.fallen ? 1.42 : clamp(Math.atan((sp * rate) / 9.8), -0.88, 0.88), this.fallen ? 5 : 9, dt);
    this.rollV = this.lean; this.model.position.y = this.fallen ? 0.22 * Math.sin(Math.min(1.57, Math.abs(this.lean))) : 0;
    this.pitchV = damp(this.pitchV, c?.sprint && this.speed > 3 && this.speed < 20 ? -0.35 : 0, 5, dt); // wheelie on Shift
    for (const w of this.wheels) w.rotation.x += (this.speed / 0.315) * dt;
    if (this.fork) this.fork.rotation.y = this.fallen ? damp(this.fork.rotation.y, 0.5, 4, dt) : -this.turnV * 0.5 / (1 + Math.abs(this.speed) / 5);
    return null;
  }

  private boat(dt: number, c: Input | null) {
    const s = this.spec;
    const thr = c ? c.throttle : 0, brk = c ? c.brake : 0, steer = c ? c.steer : 0;
    this.speed += (thr * s.accel * (1 - Math.max(0, this.speed) / s.maxV) - brk * s.accel * 0.8) * dt;
    this.speed = clamp(this.speed - this.speed * 0.35 * dt, -5, s.maxV);
    const turn = clamp(Math.abs(this.speed) / 4, 0, 1);
    this.yaw -= steer * s.turn * turn * Math.sign(this.speed || 1) * dt;
    const dx = Math.sin(this.yaw) * this.speed * dt, dz = Math.cos(this.yaw) * this.speed * dt;
    const ahead = this.spec.box[2] * Math.sign(this.speed || 1);
    if (!isWater(this.pos.x + dx + Math.sin(this.yaw) * ahead, this.pos.z + dz + Math.cos(this.yaw) * ahead)) this.speed *= -0.3; // the shore: bounce off
    else { const got = this.move(dx, 0, dz); if (got < 0.4) this.speed *= -0.3; }
    // it floats on the real surface: four points of the hull on the water, gravity when a crest drops away beneath it
    const [bx, , bz] = s.box, sn = Math.sin(this.yaw), cs = Math.cos(this.yaw), sit = s.ski ? 0.24 - 0.1 * clamp(this.speed / 14, 0, 1) : 0.15;
    const near = Math.abs(this.pos.x - cam.x) + Math.abs(this.pos.z - cam.z) < 900, at = (l: number, w: number) => (near ? seaHeight(this.pos.x + sn * l + cs * w, this.pos.z + cs * l - sn * w) : 0);
    const bow = at(bz * 0.8, 0), aft = at(-bz * 0.8, 0), lf = at(0, bx), rt = at(0, -bx), sea = WATER_LEVEL + (bow + aft + lf + rt) / 4 - sit;
    this.vy -= 9.8 * dt; this.pos.y += this.vy * dt;
    const rise = clamp((sea - this.lastSea) / Math.max(dt, 1e-3), -9, 9); this.lastSea = sea; this.flying = this.pos.y > sea + 0.12;
    if (this.pos.y <= sea + 0.02) {
      if (rise - this.vy > 3.2 && this.speed > 4) { this.slam = Math.min(1, (rise - this.vy) / 7); this.speed *= 1 - 0.12 * this.slam; }
      this.pos.y = sea + (this.pos.y - sea) * Math.exp(-dt * 12); this.vy = rise;
    } else if (!this.flying) this.vy = Math.min(this.vy, rise);
    this.slam = Math.max(0, this.slam - dt * 3);
    const k = this.flying ? 0.7 : s.ski ? 9 : 4;
    if (!this.flying) this.speed -= clamp((bow - aft) / (bz * 1.6), -0.6, 0.6) * 7 * dt; // up a face is hard work, down it is free
    this.pitchV = damp(this.pitchV, (this.flying ? 0.1 : -Math.atan2(bow - aft, bz * 1.6)) - clamp(this.speed / s.maxV, 0, 1) * (s.ski ? 0.1 : 0.12), k, dt);
    this.rollV = damp(this.rollV, (this.flying ? 0 : Math.atan2(lf - rt, bx * 2) * 0.8) + steer * turn * (s.ski ? 0.42 : 0.12), k * 0.8, dt);
    this.steer = damp(this.steer, steer, 7, dt);
    if (this.wake && !this.flying && Math.abs(this.speed) > 3) {
      const v = Math.abs(this.speed) / s.maxV, sy = this.pos.y + sit, w = this.wake;
      for (let n = dt * (s.ski ? 130 : 60) * (0.3 + v) + this.carry; ; n--) { if (n < 1) { this.carry = n; break; }
        const r = Math.random(), e = (Math.random() - 0.5) * bx, j = Math.random() < 0.45;
        if (j) w(this.pos.x - sn * (bz + r * 0.6) + cs * e, sy + 0.05, this.pos.z - cs * (bz + r * 0.6) - sn * e, sn * this.speed * (0.25 + r * 0.15) + cs * e * 2, (s.ski ? 2.2 + 3.6 * v : 1.2) * (0.5 + r), cs * this.speed * (0.25 + r * 0.15) - sn * e * 2, 0.16);
        else { const g = Math.random() < 0.5 - this.steer * 0.42 ? 1 : -1, l = bz * (0.7 - 1.1 * Math.random()), o = (1.6 + 3 * v) * (0.5 + r) * (1 + this.slam); // sheets off both chines, more on the inside of a turn
          w(this.pos.x + sn * l + cs * g * bx, sy + 0.02, this.pos.z + cs * l - sn * g * bx, sn * this.speed * 0.45 + cs * g * o, (0.7 + 2 * v) * (0.5 + Math.random()) * (1 + this.slam * 1.5), cs * this.speed * 0.45 - sn * g * o, 0.1); }
      }
    }
  }
  private vy = 0; private lastSea = 0; private carry = 0; slam = 0; flying = false; steer = 0;
  /** orientation of the hull in the world */
  quat(out: THREE.Quaternion) { return out.setFromEuler(_e.set(this.pitchV, this.yaw, this.rollV, "YXZ")); }

  private heli(dt: number, c: Input | null) {
    const s = this.spec;
    this.rpm = damp(this.rpm, this.driven ? 1 : 0, this.driven ? 0.8 : 0.4, dt);
    for (const r of this.rotors) r.o.rotation[r.axis] += this.rpm * (r.axis === "y" ? 28 : 40) * dt;
    const lift = c ? c.up - c.down_ : 0, fwd = c ? c.forward : 0, turn = c ? c.steer : 0, strafe = c ? c.yaw : 0;
    const power = this.rpm > 0.85 ? 1 : 0;
    this.yaw -= turn * s.turn * (this.grounded ? 0 : 1) * dt;
    // velocity towards what the stick asks for, in the heli's frame
    const sn = Math.sin(this.yaw), cs = Math.cos(this.yaw);
    const tx = (sn * fwd * s.maxV - cs * strafe * 18) * power * (this.grounded ? 0 : 1);
    const tz = (cs * fwd * s.maxV + sn * strafe * 18) * power * (this.grounded ? 0 : 1);
    this.vel.x = damp(this.vel.x, tx, s.accel, dt);
    this.vel.z = damp(this.vel.z, tz, s.accel, dt);
    const ty = power ? lift * 14 : -9;
    this.vel.y = damp(this.vel.y, ty, power ? 2.5 : 1, dt);
    if (!c && !this.grounded) this.vel.y = Math.min(this.vel.y, -3); // nobody flying it: it settles
    // a cushion near the ground: a held descent touches down gently; only a dead drop crashes
    if (power && !this.grounded) {
      const above = this.pos.y - this.groundY(this.pos.x, this.pos.z, this.pos.y + 2);
      if (above < 12) this.vel.y = Math.max(this.vel.y, -2.5 - above * 0.5);
    }
    // obstacles: fast into a wall is a crash
    const sp = Math.hypot(this.vel.x, this.vel.z);
    if (sp > 1) {
      _v.set(this.vel.x, 0, this.vel.z).normalize();
      const hit = world.castRay(new R.Ray({ x: this.pos.x, y: this.pos.y + 1.6, z: this.pos.z }, _v), sp * dt + 4.5, true, undefined, groups(0x8000, G_STATIC));
      if (hit) { if (sp > 18) return this.crash(); this.vel.x *= -0.3; this.vel.z *= -0.3; }
    }
    this.pos.addScaledVector(this.vel, dt);
    const gy = this.groundY(this.pos.x, this.pos.z, this.pos.y + 2);
    if (this.pos.y <= gy) {
      if (this.vel.y < -12) return this.crash();
      this.pos.y = gy; this.vel.y = Math.max(0, this.vel.y);
      this.grounded = true;
      this.vel.x = damp(this.vel.x, 0, 4, dt); this.vel.z = damp(this.vel.z, 0, 4, dt);
    } else if (this.pos.y > gy + 0.3) this.grounded = false;
    if (this.pos.y < WATER_LEVEL - 0.5 && isWater(this.pos.x, this.pos.z)) return this.crash();
    this.pos.y = Math.min(this.pos.y, 1500);
    // tilt with the motion
    const lf = this.vel.x * sn + this.vel.z * cs, ls = this.vel.x * cs - this.vel.z * sn;
    this.pitchV = damp(this.pitchV, clamp(lf / s.maxV, -1, 1) * 0.3, 3, dt);
    this.rollV = damp(this.rollV, clamp(-ls / 18, -1, 1) * 0.25 + turn * 0.1 * (this.grounded ? 0 : 1), 3, dt);
    return null;
  }

  /** the police helicopter: hold a point above and beside the target, nose towards it */
  autopilot(dt: number, tx: number, ty: number, tz: number, lookX: number, lookZ: number) {
    this.rpm = damp(this.rpm, 1, 1, dt);
    for (const r of this.rotors) r.o.rotation[r.axis] += this.rpm * 28 * dt;
    this.grounded = false;
    _v.set(tx - this.pos.x, ty - this.pos.y, tz - this.pos.z);
    const d = _v.length();
    const want = Math.min(this.spec.maxV, d * 0.6);
    if (d > 0.1) _v.multiplyScalar(want / d);
    this.vel.x = damp(this.vel.x, _v.x, 0.9, dt); this.vel.y = damp(this.vel.y, _v.y, 0.9, dt); this.vel.z = damp(this.vel.z, _v.z, 0.9, dt);
    this.pos.addScaledVector(this.vel, dt);
    this.pos.y = Math.max(this.pos.y, heightAt(this.pos.x, this.pos.z) + 25);
    let dy = Math.atan2(lookX - this.pos.x, lookZ - this.pos.z) - this.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.yaw += dy * Math.min(1, dt * 1.5);
    const sn = Math.sin(this.yaw), cs = Math.cos(this.yaw);
    this.pitchV = damp(this.pitchV, clamp((this.vel.x * sn + this.vel.z * cs) / this.spec.maxV, -1, 1) * 0.3, 2, dt);
    this.rollV = damp(this.rollV, clamp(-(this.vel.x * cs - this.vel.z * sn) / 25, -1, 1) * 0.3, 2, dt);
    this.sync();
  }

  crash(): "crash" {
    downed.hook?.(this.root, this.kind === "heli" ? this.vel.clone() : new THREE.Vector3(Math.sin(this.yaw) * this.speed, 0, Math.cos(this.yaw) * this.speed), this.spec.length);
    this.crashed = 40; this.speed = 0; this.vel.set(0, 0, 0); this.rpm = 0;
    this.root.visible = false; this.collider.setEnabled(false);
    return "crash";
  }

  /** where the rider gets off (left side), on land for boats if there's any close */
  exitPoint() {
    const side = this.spec.box[0] + 1.0;
    const x = this.pos.x - Math.cos(this.yaw) * side, z = this.pos.z + Math.sin(this.yaw) * side;
    if (this.kind !== "boat") return new THREE.Vector3(x, this.kind === "heli" ? this.pos.y : heightAt(x, z), z);
    for (let r = 2; r <= 14; r += 2) for (let a = 0; a < 12; a++) {
      const px = this.pos.x + Math.cos(a * 0.52) * (side + r), pz = this.pos.z + Math.sin(a * 0.52) * (side + r);
      if (!isWater(px, pz) && heightAt(px, pz) < 6) return new THREE.Vector3(px, heightAt(px, pz), pz);
    }
    return new THREE.Vector3(x, WATER_LEVEL, z);
  }

  dispose(scene: THREE.Scene) {
    scene.remove(this.root);
    this.body = retire(this.body);
  }
}

/** a good spot for a boat near (x,z): open water a little off the shore */
export function waterSpot(x: number, z: number) {
  for (let r = 4; r <= 60; r += 4) for (let a = 0; a < 16; a++) {
    const px = x + Math.cos(a * 0.39) * r, pz = z + Math.sin(a * 0.39) * r;
    if (isWater(px, pz) && isWater(px + 6, pz) && isWater(px - 6, pz) && isWater(px, pz + 6) && isWater(px, pz - 6)) return { x: px, z: pz };
  }
  return null;
}
