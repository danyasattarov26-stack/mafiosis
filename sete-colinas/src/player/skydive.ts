// Bailing out of a plane in flight: free fall (steer with WASD relative to the camera), then F / Space opens
// the parachute (it opens by itself low down). Under the canopy you drift down at ~5 m/s and turn with A/D.
// Landing in free fall is fatal.
import * as THREE from "three";
import { heightAt } from "../world/heightmap";
import type { Input } from "../core/input";

function canopyMesh() {
  const g = new THREE.Group();
  const c = document.createElement("canvas"); c.width = 256; c.height = 8;
  const x = c.getContext("2d")!;
  const cols = ["#e8452c", "#f4f1ea", "#1f6fb5", "#f4f1ea"];
  for (let i = 0; i < 16; i++) { x.fillStyle = cols[i % 4]; x.fillRect(i * 16, 0, 16, 8); }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(4.2, 24, 6, 0, Math.PI * 2, 0, 1.05), new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide, roughness: 0.9 }));
  dome.scale.set(1.25, 0.55, 0.85); dome.position.y = 5.2; dome.castShadow = true;
  g.add(dome);
  // suspension lines: rim to harness
  const pts: number[] = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2, r = 4.2 * Math.sin(1.05);
    pts.push(Math.cos(a) * r * 1.25, 5.2 + 4.2 * Math.cos(1.05) * 0.55, Math.sin(a) * r * 0.85, 0, 1.4, 0);
  }
  const lg = new THREE.BufferGeometry(); lg.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
  g.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x333333 })));
  g.visible = false;
  return g;
}

export class Skydive {
  active = false;
  open = false;
  pos = new THREE.Vector3();
  vel = new THREE.Vector3();
  heading = 0;
  private canopy: THREE.Group;
  private deployT = 0;
  constructor(scene: THREE.Scene) { this.canopy = canopyMesh(); scene.add(this.canopy); }

  start(p: THREE.Vector3, v: THREE.Vector3, heading: number) {
    this.active = true; this.open = false; this.deployT = 0;
    this.pos.copy(p); this.vel.copy(v); this.heading = heading;
  }
  get agl() { return this.pos.y - Math.max(0, heightAt(this.pos.x, this.pos.z)); }

  /** per frame: "land" on a soft landing, "dead" if you hit the ground without a canopy */
  update(dt: number, input: Input, camYaw: number): "land" | "dead" | null {
    const agl = this.agl;
    if (!this.open && (input.enterHit || input.jumpHit || agl < 90)) { this.open = true; this.deployT = 0; }
    if (!this.open) {
      // free fall: gravity to ~55 m/s terminal, the plane's speed bleeds off, WASD tracks across the sky
      this.vel.y = Math.max(-55, this.vel.y - 9.8 * dt);
      const f = input.forward, st = input.steer, yaw = camYaw + Math.PI;
      const ax = (Math.sin(yaw) * f - Math.cos(yaw) * st) * 12, az = (Math.cos(yaw) * f + Math.sin(yaw) * st) * 12;
      this.vel.x += (ax - this.vel.x * 0.35) * dt; this.vel.z += (az - this.vel.z * 0.35) * dt;
      if (Math.hypot(this.vel.x, this.vel.z) > 3) this.heading = Math.atan2(this.vel.x, this.vel.z);
    } else {
      // canopy: a hard tug as it opens, then a slow glide; A/D turn, W faster, S flare
      this.deployT += dt;
      this.heading -= input.steer * 0.9 * dt;
      const fwd = 9 + input.forward * 4;
      const k = Math.min(1, dt * (this.deployT < 1 ? 2.5 : 1.2));
      this.vel.x += (Math.sin(this.heading) * fwd - this.vel.x) * k;
      this.vel.z += (Math.cos(this.heading) * fwd - this.vel.z) * k;
      this.vel.y += (-5 - this.vel.y) * k;
    }
    this.pos.addScaledVector(this.vel, dt);
    const c = this.canopy;
    c.visible = this.open;
    if (this.open) {
      const s = Math.min(1, 0.2 + this.deployT * 1.6);
      c.scale.set(s, Math.min(1, 0.4 + this.deployT), s);
      c.position.copy(this.pos);
      c.rotation.set(0, this.heading, -input.steer * 0.25);
    }
    const ground = Math.max(0, heightAt(this.pos.x, this.pos.z));
    if (this.pos.y <= ground + 0.05) {
      this.pos.y = ground;
      const hard = !this.open && this.vel.y < -18;
      this.end();
      return hard ? "dead" : "land";
    }
    return null;
  }
  end() { this.active = false; this.open = false; this.canopy.visible = false; }
}
