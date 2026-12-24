import * as THREE from "three";
import type RAPIER from "@dimforge/rapier3d-compat";
import { R, world, groups, G_PLAYER, G_STATIC, G_VEHICLE, G_PED } from "../core/physics";
import { Ragdoll } from "../game/ragdoll";
import { seaHeight, tsunami } from "../world/sea";
import { Person, Hold, Stunt } from "../game/folk";
import { Input } from "../core/input";
import { groundAt as heightAt } from "../world/passeio";
import { WATER_LEVEL } from "../config";
import { damp, wrapAngle } from "../core/math";

const RADIUS = 0.34, HALF = 0.56; // capsule: 1.8 m tall

export type PlayerState = "foot" | "swim" | "climb" | "vehicle" | "down";

export class Player {
  root = new THREE.Group();
  person: Person;
  get model() { return this.person.model; }
  get pivot() { return this.person.pivot; }
  /** weapon pose, set by the combat code */
  hold: Hold = "none"; aiming = false; aimPitch = 0; recoil = 0;
  /** melee/punch in progress: seconds left of `strikeDur` */
  strikeT = 0; strikeDur = 0.4; lefty = false;
  armour = 0;
  body!: RAPIER.RigidBody;
  collider!: RAPIER.Collider;
  ctrl!: RAPIER.KinematicCharacterController;
  pos = new THREE.Vector3();
  vel = new THREE.Vector3();
  facing = 0;
  state: PlayerState = "foot";
  grounded = false;
  health = 100;
  money = 250;
  speed = 0;
  /** barbed wire ahead: not something to climb */
  barred: ((x: number, z: number, dx: number, dz: number) => boolean) | null = null;
  private climbFrom = new THREE.Vector3(); private climbTo = new THREE.Vector3(); private climbT = 0;
  private downT = 0; private airT = 0;
  /** limp: knocked over, thrown or fallen; the same simulated body everybody else has */
  rag: Ragdoll | null = null; private wasY = 0;
  /** landed: how fast, metres a second */
  onLand: ((v: number) => void) | null = null;
  punchT = 0;
  /** set by the game: called when a punch lands, with the point in front of the player */
  onPunch: ((p: THREE.Vector3, dir: THREE.Vector3) => void) | null = null;

  constructor(private scene: THREE.Scene, x: number, z: number, outfit = "bernardo") {
    this.person = new Person(outfit);
    this.root.add(this.person.root);
    scene.add(this.root);
    this.spawn(x, z);
  }

  /** change clothes: swap the character model, keeping what's in hand */
  setOutfit(key: string) {
    const held = this.person.held;
    this.person.hold(null);
    this.root.remove(this.person.root);
    this.person = new Person(key);
    this.root.add(this.person.root);
    this.person.hold(held);
  }

  spawn(x: number, z: number, y?: number) {
    const gy = y ?? heightAt(x, z) + 0.2;
    if (this.body) world.removeRigidBody(this.body);
    this.body = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(x, gy + RADIUS + HALF, z));
    this.collider = world.createCollider(
      R.ColliderDesc.capsule(HALF, RADIUS).setCollisionGroups(groups(G_PLAYER, G_STATIC | G_PED)) /* cars go through this capsule: what they do to a body is worked out in main.ts, or they'd stop dead against it */,
      this.body,
    );
    if (!this.ctrl) {
      this.ctrl = world.createCharacterController(0.05);
      this.ctrl.setUp({ x: 0, y: 1, z: 0 });
      this.ctrl.setMaxSlopeClimbAngle((50 * Math.PI) / 180);
      this.ctrl.setMinSlopeSlideAngle((60 * Math.PI) / 180);
      this.ctrl.enableAutostep(0.45, 0.25, true);
      this.ctrl.enableSnapToGround(0.4);
      this.ctrl.setApplyImpulsesToDynamicBodies(true);
      this.ctrl.setCharacterMass(80);
    }
    this.pos.set(x, gy, z);
    this.vel.set(0, 0, 0);
    this.unrag(); this.state = "foot"; this.wasY = 0;
    this.root.visible = true;
  }

  /** in the metro: no terrain clamp, no swimming */
  underground = false;

  /** kept for older callers: animation comes from the procedural rig */
  play(_name: string, _fade = 0.2, _timeScale = 1) { /* no clips */ }

  /** Ride visibly on a bike/boat/heli seat: the root follows the seat, seated pose. */
  ride(dt: number, seat: THREE.Vector3, q: THREE.Quaternion, _grip = 1) {
    this.root.visible = true;
    const P = this.person;
    P.pose.sit = 1; P.pose.aiming = false; P.pose.strike = -1; P.pose.handsUp = 0;
    P.animate(dt, 0);
    P.pivot.rotation.set(0, 0, 0); P.pivot.position.set(0, 0, 0);
    this.root.quaternion.copy(q);
    this.root.position.copy(seat).add(new THREE.Vector3(0, -0.95 + 0.12, -0.1).applyQuaternion(q));
  }

  /** the whole body posed on something that moves (jet ski, board, parachute): feet origin and orientation in the world */
  stunt(dt: number, name: Stunt, at: THREE.Vector3, q: THREE.Quaternion, steer: number, drive: number) {
    this.root.visible = true; this.pos.copy(at); this.vel.set(0, 0, 0); this.speed = 0;
    this.body?.setNextKinematicTranslation({ x: at.x, y: at.y + RADIUS + HALF, z: at.z });
    const P = this.person, o = P.pose; o.sit = 0; o.air = 0; o.swim = 0; o.limp = 0; o.aiming = false; o.strike = -1; o.handsUp = 0; o.stunt = name; o.steer = steer; o.drive = drive;
    P.animate(dt, 0);
    P.pivot.rotation.set(0, 0, 0); P.pivot.position.set(0, 0, 0);
    this.root.quaternion.copy(q); this.root.position.copy(at);
  }
  /** back on his own feet */
  unstunt() { this.person.pose.stunt = null; this.person.pose.steer = this.person.pose.drive = 0; this.root.quaternion.identity(); }

  /** Remove from physics while driving. */
  setInVehicle(inside: boolean) {
    this.unrag(); this.state = inside ? "vehicle" : "foot";
    this.root.visible = !inside;
    if (!inside) { this.root.quaternion.identity(); this.person.pose.stunt = null; }
    this.collider.setEnabled(!inside);
  }

  /** damage: body armour soaks most of it first */
  hurt(dmg: number) {
    const a = Math.min(this.armour, dmg * 0.75);
    this.armour -= a; this.health = Math.max(0, this.health - (dmg - a));
    this.hurtT = 0.35;
  }
  /** what you carry slows you: 0…1 */
  slow = 0;
  /** a current that carries you: flood water */
  current = { x: 0, z: 0 };
  /** a slow car nudging you along, for this frame */
  shove = { x: 0, z: 0 };
  /** getting out of a car's box: seconds left in which cars don't hold you */
  freed = 0;
  /** seconds of the red hurt flash left */
  hurtT = 0;

  knockDown(impulse: THREE.Vector3, t = 2.2) {
    this.state = "down";
    this.downT = t;
    this.vel.copy(impulse);
    if (!this.person.rig) return;
    if (!this.rag || this.rag.up >= 0) {
      this.pivot.rotation.set(0, 0, 0); this.pivot.position.set(0, 0, 0); this.root.position.copy(this.pos); this.root.rotation.set(0, this.facing, 0);
      this.rag = new Ragdoll(this.person, this.pos.x, this.pos.y, this.pos.z, this.facing); if (this.underground) this.rag.floor = () => -1e9;
    }
    // a blow tips you over: the chest goes with it, the feet are left behind
    const v = Math.hypot(impulse.x, impulse.z), k = v > 0.5 ? 1.15 : 1; this.rag.push(impulse.x * 0.75, impulse.y, impulse.z * 0.75, impulse.x * k + (v < 0.5 ? (Math.random() - 0.5) * 1.4 : 0), impulse.y * 0.9, impulse.z * k + (v < 0.5 ? (Math.random() - 0.5) * 1.4 : 0));
  }
  private unrag() { if (!this.rag) return; this.person.rig?.endRag(); this.rag = null; }
  /** the limp body, until it has come to rest and got up again */
  private limp(dt: number) {
    const r = this.rag!; r.tone = this.health > 0 ? 1 : 0; this.downT -= dt;
    const w = this.underground ? -1e9 : heightAt(this.pos.x, this.pos.z) < 0 || tsunami.t >= 0 ? seaHeight(this.pos.x, this.pos.z) : -1e9; if (w > r.p[1] - 0.4) { r.float(w, this.current.x, this.current.z, dt); if (this.downT < 0 && this.health > 0) { this.unrag(); this.state = "swim"; return; } }
    r.step(dt); if (r.impact > 3.5) { this.onLand?.(r.impact); } r.impact = 0;
    const J = r.points(); this.pos.set(J[0].x, r.up > 0 ? Math.min(J[0].y, J[11].y + 0.1, J[14].y + 0.1) - 0.08 : J[0].y - 0.12, J[0].z); this.speed = 0;
    this.body.setNextKinematicTranslation({ x: this.pos.x, y: this.pos.y + RADIUS + HALF, z: this.pos.z });
    if (r.up >= 1) { this.facing = r.yaw; this.root.rotation.set(0, r.yaw, 0); this.root.position.copy(this.pos); this.unrag(); this.state = "foot"; this.vel.set(0, 0, 0); this.wasY = 0; return; }
    if (this.health > 0 && r.up < 0 && this.downT <= 0 && (r.still > 0.25 || this.downT < -6)) r.getUp();
    this.root.position.copy(this.pos); this.root.rotation.set(0, 0, 0); this.pivot.rotation.set(0, 0, 0); this.pivot.position.set(0, 0, 0); this.person.rig!.rag(J);
  }

  update(dt: number, input: Input | null, camYaw: number) {
    if (this.state === "vehicle") return;
    this.punchT = Math.max(0, this.punchT - dt);
    this.strikeT = Math.max(0, this.strikeT - dt);
    this.recoil = Math.max(0, this.recoil - dt * 8);
    if (this.rag) { if (this.state === "down") return this.limp(dt); this.unrag(); }
    const t = this.body.translation();
    const feetY = t.y - RADIUS - HALF;

    if (this.state === "climb") {
      this.climbT += dt / 0.55;
      const k = Math.min(1, this.climbT);
      const p = new THREE.Vector3().lerpVectors(this.climbFrom, this.climbTo, k);
      p.y = this.climbFrom.y + (this.climbTo.y - this.climbFrom.y) * Math.min(1, k * 1.6);
      this.body.setNextKinematicTranslation({ x: p.x, y: p.y + RADIUS + HALF, z: p.z });
      this.pos.copy(p);
      this.syncModel(dt);
      this.person.pose.handsUp = 1 - k; this.person.animate(dt, 0);
      if (k >= 1) { this.state = "foot"; this.vel.set(0, 0, 0); this.person.pose.handsUp = 0; }
      return;
    }

    // input → desired horizontal velocity
    let mx = 0, mz = 0, sprint = false;
    if (input && this.state !== "down") {
      const f = input.forward, s = input.steer;
      const sn = Math.sin(camYaw), cs = Math.cos(camYaw);
      // camera looks along -z when yaw = 0
      mx = s * cs - f * sn; mz = -s * sn - f * cs;
      const m = Math.hypot(mx, mz);
      if (m > 1) { mx /= m; mz /= m; }
      sprint = input.sprint;
    }
    const water = this.underground ? 0 : (heightAt(t.x, t.z) < 0 || tsunami.t >= 0 ? seaHeight(t.x, t.z) : WATER_LEVEL) - feetY;
    const swimming = water > 1.35;
    if (this.state !== "down") this.state = swimming ? "swim" : "foot";
    const maxSpeed = (this.state === "swim" ? (sprint ? 3.6 : 2.2) : sprint ? 7.2 : 3.4) * (1 - this.slow);
    const accel = this.grounded || this.state === "swim" ? 14 : 3;
    if (this.state === "down") {
      this.vel.x = damp(this.vel.x, 0, 3, dt); this.vel.z = damp(this.vel.z, 0, 3, dt);
      this.downT -= dt;
      if (this.downT <= 0 && this.health > 0) { this.state = "foot"; }
    } else {
      this.vel.x = damp(this.vel.x, mx * maxSpeed, accel, dt);
      this.vel.z = damp(this.vel.z, mz * maxSpeed, accel, dt);
    }

    if (this.state === "swim") {
      // float with the head above water
      const target = seaHeight(t.x, t.z) - 1.25;
      this.vel.y = (target - feetY) * 3;
      if (input?.jumpHit) this.vel.y = 3;
    } else {
      this.vel.y -= 13 * dt;
      if (this.grounded && this.vel.y < 0) this.vel.y = -1;
      if (input && this.grounded && input.jumpHit && this.state === "foot") { this.vel.y = 4.6; this.grounded = false; }
    }

    this.wasY = this.vel.y;
    const desired = { x: (this.vel.x + this.current.x + this.shove.x) * dt, y: this.vel.y * dt, z: (this.vel.z + this.current.z + this.shove.z) * dt }; this.shove.x = this.shove.z = 0;
    this.ctrl.computeColliderMovement(this.collider, desired, undefined, groups(G_PLAYER, (this.freed = Math.max(0, this.freed - dt)) > 0 ? G_STATIC : G_STATIC | G_VEHICLE));
    const mv = this.ctrl.computedMovement();
    this.grounded = this.ctrl.computedGrounded();
    let nx = t.x + mv.x, ny = t.y + mv.y, nz = t.z + mv.z;
    // never fall through the terrain
    const gh = heightAt(nx, nz);
    if (!this.underground && ny - RADIUS - HALF < gh - 0.6) { ny = gh + RADIUS + HALF; this.vel.y = 0; this.grounded = true; }
    // coming down hard: knees first, then the rest of you
    if (this.grounded && this.wasY < -7.2 && this.state === "foot") { const v = -this.wasY; this.onLand?.(v); if (v > 8.6) { this.pos.set(nx, ny - RADIUS - HALF, nz); this.knockDown(new THREE.Vector3(this.vel.x, -1.5, this.vel.z), 0.8 + Math.min(2.5, (v - 8) * 0.25)); return; } }
    if (this.grounded && this.vel.y < 0) this.vel.y = 0;
    if (mv.y > desired.y + 0.001 && this.vel.y > 0 && Math.abs(mv.y) < 1e-4) this.vel.y = 0; // hit a ceiling

    // short ledge climb: blocked while pushing forward
    const want = Math.hypot(desired.x, desired.z), got = Math.hypot(mv.x, mv.z);
    if (input && this.state === "foot" && want > 0.02 && got < want * 0.3 && (input.jumpHit || input.forward > 0.5) && !this.barred?.(t.x, t.z, mx, mz)) this.tryClimb(t.x, feetY, t.z, mx, mz, !!input.jumpHit);

    this.body.setNextKinematicTranslation({ x: nx, y: ny, z: nz });
    this.pos.set(nx, ny - RADIUS - HALF, nz);
    this.speed = Math.hypot(mv.x, mv.z) / Math.max(dt, 1e-4);
    if (this.aiming && this.state === "foot") this.facing = camYaw + Math.PI; // face the crosshair, strafe
    else if (Math.hypot(mx, mz) > 0.1 && this.state !== "down") this.facing = Math.atan2(mx, mz);
    this.syncModel(dt);
    // animation: the procedural rig
    const P = this.person.pose;
    P.sit = 0; P.hold = this.hold; P.aiming = this.aiming && this.state === "foot"; P.aimPitch = this.aimPitch; P.recoil = this.recoil;
    P.strike = this.strikeT > 0 ? 1 - this.strikeT / this.strikeDur : -1; P.lefty = this.lefty;
    P.handsUp = 0;
    P.swim = this.state === "swim" ? 1 : 0;
    this.airT = this.grounded || this.state !== "foot" ? 0 : this.airT + dt;
    P.air = this.airT > 0.12 ? 1 : 0;
    P.moveYaw = P.aiming && this.speed > 0.3 ? wrapAngle(Math.atan2(this.vel.x, this.vel.z) - this.facing) : 0;
    const sp = this.state === "swim" ? Math.max(4.2, this.speed) : this.state === "down" || !this.grounded ? 0 : this.speed;
    this.person.animate(dt, sp);
  }

  /** moved by a script (walking down metro stairs): place, face and animate a walk, no physics */
  puppet(x: number, y: number, z: number, facing: number, dt: number, speed: number) {
    this.pos.set(x, y, z); this.facing = facing; this.vel.set(0, 0, 0); this.speed = speed;
    this.body?.setNextKinematicTranslation({ x, y: y + RADIUS + HALF, z });
    this.syncModel(dt);
    const P = this.person.pose; P.sit = 0; P.aiming = false; P.handsUp = 0; P.strike = -1;
    this.person.animate(dt, speed);
  }

  private tryClimb(x: number, feetY: number, z: number, mx: number, mz: number, jumped: boolean) {
    const m = Math.hypot(mx, mz) || 1;
    const fx = mx / m, fz = mz / m;
    const probeX = x + fx * 0.75, probeZ = z + fz * 0.75;
    const top = feetY + (jumped ? 2.1 : 1.35);
    const ray = new R.Ray({ x: probeX, y: top + 0.2, z: probeZ }, { x: 0, y: -1, z: 0 });
    const hit = world.castRay(ray, top - feetY, true, undefined, groups(G_PLAYER, G_STATIC), undefined, this.body);
    if (!hit) return;
    const ledgeY = top + 0.2 - hit.timeOfImpact;
    if (ledgeY - feetY < 0.5) return;
    // headroom check
    const up = world.castShape({ x: probeX, y: ledgeY + RADIUS + HALF + 0.05, z: probeZ }, { x: 0, y: 0, z: 0, w: 1 }, { x: 0, y: 0, z: 0 }, new R.Capsule(HALF, RADIUS * 0.9), 0, 0, true, undefined, groups(G_PLAYER, G_STATIC), undefined, this.body);
    if (up) return;
    this.state = "climb";
    this.climbT = 0;
    this.climbFrom.set(x, feetY, z);
    this.climbTo.set(probeX, ledgeY + 0.02, probeZ);

  }

  private syncModel(dt: number) {
    this.root.position.copy(this.pos);
    const cur = this.root.rotation.y;
    this.root.rotation.y = cur + wrapAngle(this.facing - cur) * Math.min(1, dt * 12);
    // swimming: lie forward in the water
    this.pivot.rotation.x = damp(this.pivot.rotation.x, this.state === "swim" ? 1.25 : this.state === "down" ? -1.45 : 0, 6, dt);
    this.pivot.position.y = damp(this.pivot.position.y, this.state === "swim" ? 0.85 : 0, 6, dt);
  }
}
