// Bailing out of a plane in flight: free fall (steer with WASD relative to the camera), then F / Space opens
// the parachute (it opens by itself low down). A ram-air wing: it flies forward at ~10 m/s, banks and swings out in
// turns, surges when it's let go, and S pulls both brakes for the flare. The air is never still, so nor is it.
// Landing in free fall is fatal.
import * as THREE from "three";
import { clamp, damp } from "../core/math";
import type { Input } from "../core/input";
import { heightAt } from "../world/heightmap";
import { canopyWind, harness, ramAir } from "../vehicles/shapes";
import type { Player } from "./player";

/** harness to wing, and the shoulders above the feet */
const LINE = 6.4, SHOULDER = 1.42;
const _e = new THREE.Euler(0, 0, 0, "YXZ"), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _f = new THREE.Vector3();

export class Skydive {
  active = false;
  open = false;
  /** the feet */
  pos = new THREE.Vector3();
  vel = new THREE.Vector3();
  heading = 0;
  steer = 0; brake = 0;
  private canopy = ramAir();
  private pack = harness();
  private deployT = 0; private t = 0; private bank = 0; private bankV = 0; private surge = 0; private surgeV = 0; private lastV = 0;
  constructor(scene: THREE.Scene) { this.canopy.visible = this.pack.visible = false; scene.add(this.canopy, this.pack); }

  start(p: THREE.Vector3, v: THREE.Vector3, heading: number) {
    this.active = true; this.open = false; this.deployT = 0; this.bank = this.bankV = this.surge = this.surgeV = this.steer = this.brake = 0;
    this.pos.copy(p); this.vel.copy(v); this.heading = heading;
  }
  get agl() { return this.pos.y - Math.max(0, heightAt(this.pos.x, this.pos.z)); }

  /** per frame: "land" on a soft landing, "dead" if you hit the ground without a canopy */
  update(dt: number, input: Input, camYaw: number): "land" | "dead" | null {
    const agl = this.agl; this.t += dt;
    // gusts: slow swells of wind with sharper bumps on them, rougher near the ground
    const g = 1 + 0.45 * Math.sin(this.t * 0.61) * Math.sin(this.t * 0.37 + 1) + 0.35 * Math.sin(this.t * 1.9 + Math.sin(this.t * 0.8)) + (agl < 60 ? 0.25 : 0);
    if (!this.open && (input.enterHit || input.jumpHit || agl < 90)) { this.open = true; this.deployT = 0; }
    this.steer = damp(this.steer, clamp(input.steer, -1, 1), this.open ? 3.2 : 5, dt);
    this.brake = damp(this.brake, clamp(-input.forward, 0, 1), 4, dt);
    if (!this.open) {
      // free fall: gravity to ~55 m/s terminal, the plane's speed bleeds off, WASD tracks across the sky
      this.vel.y = Math.max(-55, this.vel.y - 9.8 * dt);
      const f = input.forward, st = input.steer, yaw = camYaw + Math.PI;
      const ax = (Math.sin(yaw) * f - Math.cos(yaw) * st) * 12, az = (Math.cos(yaw) * f + Math.sin(yaw) * st) * 12;
      this.vel.x += (ax - this.vel.x * 0.35) * dt; this.vel.z += (az - this.vel.z * 0.35) * dt;
      if (Math.hypot(this.vel.x, this.vel.z) > 3) this.heading = Math.atan2(this.vel.x, this.vel.z);
    } else {
      this.deployT += dt;
      const full = clamp((this.deployT - 0.5) / 1.9, 0, 1), fly = full * full;
      this.heading -= this.steer * (0.35 + 0.75 * Math.abs(this.steer)) * fly * dt;
      const fast = clamp(input.forward, 0, 1), fwd = (10 + fast * 4) * (1 - this.brake * 0.62), sink = 4.9 + fast * 2.6 + Math.abs(this.steer) * 2.6;
      // the flare: pulled brakes turn speed into lift for a moment, then the wing just sinks
      const speed = Math.hypot(this.vel.x, this.vel.z), flare = this.brake * clamp((speed - 4) / 6, 0, 1) * 4.2, k = 1 - Math.exp(-dt * (full < 1 ? 1.1 + full : 1.3));
      this.vel.x += (Math.sin(this.heading) * fwd * fly + 1.2 * (g - 1) - this.vel.x) * k;
      this.vel.z += (Math.cos(this.heading) * fwd * fly - this.vel.z) * k;
      this.vel.y += (-(sink - flare) * (1 + (1 - fly) * 3) + (g - 1) * 0.9 - this.vel.y) * (1 - Math.exp(-dt * (0.5 + full * 2.2)));
      // the body hangs 6 m under the wing: a pendulum pushed out by turns, by speeding up and slowing down, and by gusts
      const w2 = 9.8 / LINE, acc = (speed - this.lastV) / Math.max(dt, 1e-3); this.lastV = speed;
      this.bankV += (-w2 * (this.bank - this.steer * 0.62) - 1.1 * this.bankV + (g - 1) * 0.16 * Math.sin(this.t * 2.3)) * dt; this.bank += this.bankV * dt;
      this.surgeV += (-w2 * (this.surge - clamp(acc, -4, 4) * 0.05 - (1 - fly) * -0.25) - 1.2 * this.surgeV + (g - 1) * 0.12 * Math.cos(this.t * 1.7)) * dt; this.surge += this.surgeV * dt;
    }
    this.pos.addScaledVector(this.vel, dt);
    const ground = Math.max(0, heightAt(this.pos.x, this.pos.z));
    if (this.pos.y <= ground + 0.05) {
      this.pos.y = ground;
      const hard = !this.open && this.vel.y < -18;
      this.end();
      return hard ? "dead" : "land";
    }
    canopyWind.uT.value = this.t % 600; canopyWind.uGust.value = Math.max(0.5, g) * (1 + 1.4 * (1 - clamp(this.deployT / 3, 0, 1)));
    canopyWind.uBrakeL.value = Math.max(this.brake, Math.max(0, -this.steer)); canopyWind.uBrakeR.value = Math.max(this.brake, Math.max(0, this.steer)); canopyWind.uFull.value = this.open ? clamp((this.deployT - 0.35) / 1.9, 0, 1) : 0;
    return null;
  }
  /** put the jumper, the pack and the wing where they are now */
  place(player: Player, dt: number) {
    const p = this.pack; p.visible = true;
    if (!this.open) {
      // belly to earth, leaning into the slide; feet trail behind the head
      _q.setFromEuler(_e.set(Math.PI / 2 - 0.12 + 0.05 * Math.sin(this.t * 2.1), this.heading, 0)).multiply(new THREE.Quaternion().setFromAxisAngle(_f.set(0, 1, 0), this.steer * 0.3 + 0.05 * Math.sin(this.t * 1.7)));
      _v.set(0, -0.95, 0).applyQuaternion(_q).add(this.pos).setY(_v.y + 0.9);
      player.stunt(dt, "fall", _v, _q, this.steer, 0); this.canopy.visible = false;
    } else {
      // the wing leads, the body swings below it
      const c = this.canopy, wing = _f.set(this.pos.x, this.pos.y + SHOULDER + LINE, this.pos.z), up = clamp(this.deployT / 0.7, 0.12, 1);
      _q.setFromEuler(_e.set(this.surge, this.heading, this.bank));
      _v.set(0, -(LINE + SHOULDER), 0).applyQuaternion(_q).add(wing);
      player.stunt(dt, "canopy", _v, _q, this.steer, this.brake);
      c.visible = true; c.quaternion.copy(_q); c.position.set(0, SHOULDER, 0).applyQuaternion(_q).add(_v); c.scale.set(0.35 + 0.65 * up, up, 0.35 + 0.65 * up);
    }
    p.quaternion.copy(_q); p.position.set(0, 0.92, 0).applyQuaternion(_q).add(_v);
  }
  end() { this.active = false; this.open = false; this.canopy.visible = this.pack.visible = false; }
}
