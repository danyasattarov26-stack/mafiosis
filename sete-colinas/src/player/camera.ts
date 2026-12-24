import * as THREE from "three";
import { Input } from "../core/input";
import { clamp, damp, wrapAngle } from "../core/math";
import { heightAt } from "../world/heightmap";
import { seaHeight, tsunami } from "../world/sea";
import { R, world, groups, G_STATIC } from "../core/physics";

export interface CamProfile {
  dist: number; height: number; lookHeight: number; fov: number; fovSpeed: number;
  /** how strongly the camera swings behind the vehicle's heading */
  follow: number; roll: number; lookAhead: number; minDist?: number;
}
export const CAM: Record<string, CamProfile> = {
  foot: { dist: 3.1, height: 1.62, lookHeight: 1.5, fov: 68, fovSpeed: 0.5, follow: 0, roll: 0, lookAhead: 0 },
  car: { dist: 5.9, height: 1.95, lookHeight: 1.15, fov: 68, fovSpeed: 0.28, follow: 3.5, roll: 0, lookAhead: 0.05 },
  bike: { dist: 5.2, height: 2.0, lookHeight: 1.2, fov: 66, fovSpeed: 0.35, follow: 4.5, roll: 0.35, lookAhead: 0.04 },
  heli: { dist: 16, height: 5, lookHeight: 1.5, fov: 62, fovSpeed: 0.1, follow: 1.6, roll: 0, lookAhead: 0 },
  plane: { dist: 22, height: 5, lookHeight: 2, fov: 64, fovSpeed: 0.08, follow: 5, roll: 0.6, lookAhead: 0 },
  boat: { dist: 11, height: 4, lookHeight: 1.5, fov: 64, fovSpeed: 0.18, follow: 2.5, roll: 0, lookAhead: 0 },
  ski: { dist: 5.6, height: 1.9, lookHeight: 1.0, fov: 66, fovSpeed: 0.35, follow: 3.2, roll: 0.15, lookAhead: 0 },
  surf: { dist: 5.2, height: 1.7, lookHeight: 1.0, fov: 64, fovSpeed: 0.4, follow: 2, roll: 0, lookAhead: 0 },
  sky: { dist: 15, height: 3.2, lookHeight: 2.6, fov: 64, fovSpeed: 0.1, follow: 1.6, roll: 0, lookAhead: 0 },
  ferry: { dist: 32, height: 12, lookHeight: 4, fov: 60, fovSpeed: 0, follow: 1.2, roll: 0, lookAhead: 0 },
  metro: { dist: 11, height: 1.2, lookHeight: 1.0, fov: 64, fovSpeed: 0.1, follow: 3, roll: 0, lookAhead: 0 },
  coaster: { dist: 5.5, height: 1.9, lookHeight: 1.1, fov: 72, fovSpeed: 0.3, follow: 5, roll: 0, lookAhead: 0 },
  tram: { dist: 14, height: 4.5, lookHeight: 2.5, fov: 62, fovSpeed: 0.1, follow: 2.5, roll: 0, lookAhead: 0 },
};

export class CameraRig {
  cam: THREE.PerspectiveCamera;
  yaw = 0; pitch = -0.15;
  profile = CAM.foot;
  /** in the metro: no terrain or water clamp */
  underground = false;
  private manualT = 0;
  private dist = 4.2;
  private pos = new THREE.Vector3();
  private look = new THREE.Vector3();
  private rollV = 0;
  shake = 0; private swayT = 0;
  zoom = 1;
  /** 0..1 blend into the over-the-shoulder aiming view */
  aim = 0; aimTarget = 0;
  constructor(cam: THREE.PerspectiveCamera) { this.cam = cam; }

  setProfile(p: CamProfile) { this.profile = p; }

  /** target: point to follow; heading: yaw of the vehicle (or null on foot); speed m/s; roll: vehicle roll */
  update(dt: number, input: Input, target: THREE.Vector3, heading: number | null, speed: number, roll = 0, pitchHint = 0) {
    const p = this.profile;
    const mdx = input.mouseDX * 0.0022 * input.lookSens, mdy = input.mouseDY * 0.0022 * input.lookSens;
    const rs = input.rightStick;
    const sdx = Math.sign(rs[0]) * rs[0] * rs[0] * 2.6 * dt * input.padLookSens, sdy = Math.sign(rs[1]) * rs[1] * rs[1] * 1.8 * dt * input.padLookSens;
    if (Math.abs(mdx) + Math.abs(mdy) + Math.abs(sdx) + Math.abs(sdy) > 0.0001) this.manualT = 1.6;
    this.yaw -= mdx + sdx;
    this.pitch = clamp(this.pitch - mdy - sdy, -1.2, 0.6);
    if (input.wheel) this.zoom = clamp(this.zoom + input.wheel * 0.1, 0.6, 2);
    this.manualT -= dt;
    if (heading !== null && this.manualT <= 0 && speed > 1.5) {
      // swing behind the vehicle
      const behind = heading + Math.PI;
      this.yaw += wrapAngle(behind - this.yaw) * Math.min(1, dt * p.follow * clamp(speed / 12, 0.3, 1));
      this.pitch = damp(this.pitch, -0.18 + pitchHint, 2, dt);
    }
    this.aim = damp(this.aim, this.aimTarget, 10, dt);
    const wantDist = (p.dist * this.zoom * (1 + clamp(speed / 60, 0, 0.35))) * (1 - this.aim) + 2.1 * this.aim;
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const dirX = Math.sin(this.yaw) * cp, dirZ = Math.cos(this.yaw) * cp, dirY = -sp;
    const pivot = this.look.set(target.x, target.y + p.lookHeight + this.aim * 0.1, target.z);
    // aiming: shift the view over the right shoulder
    const over = p === CAM.foot ? 0.38 + 0.24 * this.aim : 0.6 * this.aim; // walking, too, he stands a little left of the middle
    if (over > 0.001) { pivot.x += Math.cos(this.yaw) * over; pivot.z -= Math.sin(this.yaw) * over; }
    // collide the boom with static geometry
    let d = wantDist;
    const ray = new R.Ray({ x: pivot.x, y: pivot.y, z: pivot.z }, { x: dirX, y: dirY + (p.height - p.lookHeight) / Math.max(1, wantDist), z: dirZ });
    const rl = Math.hypot(ray.dir.x, ray.dir.y, ray.dir.z);
    ray.dir = { x: ray.dir.x / rl, y: ray.dir.y / rl, z: ray.dir.z / rl };
    const hit = world.castRay(ray, wantDist, true, undefined, groups(0x8000, G_STATIC));
    if (hit) d = Math.max(1.2, hit.timeOfImpact - 0.35);
    this.dist = d < this.dist ? d : damp(this.dist, d, 3, dt);
    this.pos.set(pivot.x + ray.dir.x * this.dist, pivot.y + ray.dir.y * this.dist, pivot.z + ray.dir.z * this.dist);
    if (!this.underground) {
      const gh = heightAt(this.pos.x, this.pos.z) + 0.6;
      if (this.pos.y < gh) this.pos.y = gh;
      const wy = gh < 0.6 || tsunami.t >= 0 ? seaHeight(this.pos.x, this.pos.z) + 0.55 : 0.4; if (this.pos.y < wy) this.pos.y = wy;
    }
    this.cam.position.copy(this.pos);
    if (this.shake > 0) {
      this.cam.position.x += (Math.random() - 0.5) * this.shake;
      this.cam.position.y += (Math.random() - 0.5) * this.shake;
      this.shake = Math.max(0, this.shake - dt * 2);
    }
    // held by a person, not nailed to the sky: it breathes, and buzzes a little at speed
    this.swayT += dt; const sw = this.swayT, k = 0.012 + clamp(speed / 60, 0, 1) * 0.02, bz = clamp((speed - 14) / 40, 0, 1) * 0.012;
    this.cam.position.y += Math.sin(sw * 0.9) * k + (Math.random() - 0.5) * bz; this.cam.position.x += Math.sin(sw * 0.63 + 1) * k;
    this.cam.lookAt(pivot);
    this.rollV = damp(this.rollV, -roll * p.roll, 4, dt);
    this.cam.rotateZ(this.rollV);
    const fov = (p.fov + clamp(speed * p.fovSpeed, 0, 18)) * (1 - this.aim * 0.22);
    if (Math.abs(this.cam.fov - fov) > 0.05) { this.cam.fov = damp(this.cam.fov, fov, 3, dt); this.cam.updateProjectionMatrix(); }
  }
}
