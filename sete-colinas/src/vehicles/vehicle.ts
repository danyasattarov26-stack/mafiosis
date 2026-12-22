import * as THREE from "three";
import type RAPIER from "@dimforge/rapier3d-compat";
import { R, world, impactHandlers, retire } from "../core/physics";
import { CamProfile } from "../player/camera";
import { Input } from "../core/input";

export type VClass = "car" | "bike" | "heli" | "plane" | "boat" | "tram";

/** What drives a vehicle each frame: the player's input, or AI intent. */
export interface Controls {
  throttle: number; brake: number; steer: number; handbrake: boolean;
  pitch: number; roll: number; yaw: number; lift: number; lean: number; horn: boolean;
}
export const noControls = (): Controls => ({ throttle: 0, brake: 0, steer: 0, handbrake: false, pitch: 0, roll: 0, yaw: 0, lift: 0, lean: 0, horn: false });
export function controlsFromInput(i: Input, c = noControls()) {
  c.throttle = i.throttle; c.brake = i.brake; c.steer = i.steer; c.handbrake = i.handbrake;
  c.pitch = i.forward; c.roll = i.steer; c.yaw = i.yaw; c.lift = i.up - i.down_; c.lean = i.lean; c.horn = i.horn;
  return c;
}

const _q = new THREE.Quaternion(), _v = new THREE.Vector3();

export abstract class Vehicle {
  abstract readonly cls: VClass;
  abstract readonly cam: CamProfile;
  name = "";
  root = new THREE.Group();
  body: RAPIER.RigidBody | null = null;
  colliders: RAPIER.Collider[] = [];
  health = 100;
  driver: "player" | "ai" | null = null;
  police = false;
  /** where the player stands after getting out, in local space */
  exitOffset = new THREE.Vector3(-1.6, 0, 0);
  /** pose kept while the body is asleep (no physics) */
  pose = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
  controls = noControls();
  speed = 0;
  lastImpact = 0;
  onImpact: ((v: Vehicle, force: number, other: number) => void) | null = null;
  wrecked = false;

  constructor(protected scene: THREE.Scene) { scene.add(this.root); }

  /** Create the rigid body at the current pose. */
  protected abstract makeBody(): void;
  /** Per-frame simulation (body exists). */
  abstract simulate(dt: number): void;
  /** Visual-only update (wheels, rotors…). */
  animate(_dt: number) {}

  place(x: number, y: number, z: number, heading: number) {
    this.pose.p.set(x, y, z);
    this.pose.q.setFromAxisAngle(_v.set(0, 1, 0), heading);
    if (this.body) {
      this.body.setTranslation({ x, y, z }, true);
      this.body.setRotation(this.pose.q, true);
      this.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    }
    this.syncVisual();
  }

  get active() { return !!this.body; }
  wake() {
    if (this.body) return;
    this.makeBody();
    for (const c of this.colliders) {
      c.setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS);
      c.setContactForceEventThreshold(this.impactThreshold);
      impactHandlers.set(c.handle, (f, other) => this.handleImpact(f, other));
    }
  }
  /** Drop the physics body; keep the pose. Used beyond the physics radius. */
  sleep() {
    if (!this.body) return;
    this.readPose();
    for (const c of this.colliders) impactHandlers.delete(c.handle);
    this.body = retire(this.body);
    this.body = null;
    this.colliders = [];
    this.onSleep();
  }
  protected onSleep() {}
  protected impactThreshold = 25000;
  protected handleImpact(force: number, other: number) {
    const now = performance.now();
    if (now - this.lastImpact < 120) return;
    this.lastImpact = now;
    const dmg = (force - this.impactThreshold) / 2500;
    if (dmg > 0) this.damage(Math.min(40, dmg));
    this.onImpact?.(this, force, other);
  }
  damage(n: number) {
    this.health = Math.max(0, this.health - n);
  }

  readPose() {
    if (!this.body) return;
    const t = this.body.translation(), r = this.body.rotation();
    this.pose.p.set(t.x, t.y, t.z);
    this.pose.q.set(r.x, r.y, r.z, r.w);
  }
  syncVisual() {
    this.readPose();
    this.root.position.copy(this.pose.p);
    this.root.quaternion.copy(this.pose.q);
  }
  get position() { return this.pose.p; }
  get forward() { return _v.set(0, 0, 1).applyQuaternion(this.pose.q); }
  get heading() { const f = this.forward; return Math.atan2(f.x, f.z); }
  get velocity() { const v = this.body?.linvel(); return v ? new THREE.Vector3(v.x, v.y, v.z) : new THREE.Vector3(); }
  /** Roll angle for the camera. */
  get roll() {
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.pose.q);
    return Math.asin(Math.max(-1, Math.min(1, right.y)));
  }
  exitPoint() { return this.exitOffset.clone().applyQuaternion(_q.copy(this.pose.q)).add(this.pose.p); }
  /** HUD line: speed, altitude etc. */
  hud(): string { return `${Math.round(this.speed * 3.6)} km/h`; }
  dispose() { this.sleep(); this.scene.remove(this.root); }
}
