// Surfing: lie down and paddle (W, A/D), let a wave pick you up, Space to stand, then trim along the face with A/D.
// The board runs on the real sea surface: gravity down the face drives it, water drag holds it back, so the speed is
// where the wave is steep and it dies on the flat. Get caught under the lip and you go over the falls.
import * as THREE from "three";
import { clamp, damp } from "../core/math";
import type { Input } from "../core/input";
import { heightAt } from "../world/heightmap";
import { seaAt, seaNormal, SWELL } from "../world/sea";
import { surfboard } from "../vehicles/shapes";
import type { Player } from "./player";

const _at = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _n = new THREE.Vector3(), _f = new THREE.Vector3(), _r = new THREE.Vector3(), _m = new THREE.Matrix4(), _v = new THREE.Vector3();
const PAINT = [[0xf4efe2, 0xd8492f], [0xf4efe2, 0x1f6fb5], [0xf0d060, 0x20242a], [0xe9f2f0, 0x1c8a76]];
const grabbed = (w: { steep: number; crest: number }) => w.steep * clamp(w.crest * 4, 0, 1);
export type Spray = (x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number) => void;

export class Surf {
  /** boards standing in the sand, free to borrow */
  racks: { x: number; z: number; o: THREE.Object3D }[] = [];
  active = false; up = false; down = 0;
  pos = new THREE.Vector3(); yaw = 0; speed = 0; steer = 0;
  /** metres ridden on this wave, and the best so far */
  ride = 0; best = 0; /** a wave has you: stand now */ can = false;
  private board: THREE.Object3D | null = null; private lean = 0; private stroke = 0; private under = 0; private carry = 0; private low = 0;
  constructor(private scene: THREE.Scene, private spray: Spray) {}
  addBoard(x: number, z: number, yaw: number) {
    const c = PAINT[this.racks.length % PAINT.length], o = surfboard(c[0], c[1]); this.plant(o, x, z, yaw); this.scene.add(o); this.racks.push({ x, z, o });
  }
  private plant(o: THREE.Object3D, x: number, z: number, yaw: number) { o.position.set(x, heightAt(x, z) + 0.78, z); o.rotation.set(-Math.PI / 2 + 0.12, yaw, 0, "YXZ"); }
  near(x: number, z: number) { return this.racks.find((r) => Math.hypot(r.x - x, r.z - z) < 1.8) ?? null; }
  take(r: { x: number; z: number; o: THREE.Object3D }) {
    // walk it out past the shallows, nose to the sea
    this.racks.splice(this.racks.indexOf(r), 1); this.board = r.o; let { x, z } = r;
    for (let i = 0; i < 200 && heightAt(x, z) > -0.9; i++) { x -= SWELL.x; z -= SWELL.z; }
    this.start(x, z, Math.atan2(-SWELL.x, -SWELL.z));
  }
  start(x: number, z: number, yaw: number) { if (!this.board) { this.board = surfboard(); this.scene.add(this.board); } this.active = true; this.up = false; this.down = 0; this.speed = 0; this.yaw = yaw; this.pos.set(x, 0, z); this.ride = 0; }
  /** back to the beach: the board goes in the sand beside you */
  leave() {
    let { x, z } = this.pos; for (let i = 0; i < 400 && heightAt(x, z) < 0.7; i++) { x += SWELL.x; z += SWELL.z; }
    this.active = this.up = false; if (this.board) { this.plant(this.board, x + 1.2, z, this.yaw); this.racks.push({ x: x + 1.2, z, o: this.board }); this.board = null; }
    return { x, z };
  }
  get canLeave() { return !this.up && heightAt(this.pos.x, this.pos.z) > -2.6; }
  stand() { if (this.down <= 0) { this.up = true; this.ride = 0; } }
  fall() { this.up = false; this.down = 2.6; this.speed = 1; this.best = Math.max(this.best, this.ride); for (let i = 0; i < 60; i++) this.spray(this.pos.x + Math.random() - 0.5, this.pos.y + 0.2, this.pos.z + Math.random() - 0.5, (Math.random() - 0.5) * 6, 2 + Math.random() * 4, (Math.random() - 0.5) * 6, 0.18); }

  update(dt: number, input: Input, player: Player) {
    const p = this.pos, w = { ...seaAt(p.x, p.z) }, n = seaNormal(p.x, p.z, 0.7), sn = Math.sin(this.yaw), cs = Math.cos(this.yaw), depth = -heightAt(p.x, p.z), along = sn * SWELL.x + cs * SWELL.z;
    this.steer = damp(this.steer, clamp(input.steer, -1, 1), 5, dt);
    const down = (n.x * sn + n.z * cs) / Math.max(0.3, n.y); // how much the water falls away ahead
    this.speed += 9.8 * clamp(down, -0.7, 0.9) * dt * (this.up ? 1 : 0.55);
    this.can = !this.up && this.down <= 0 && this.speed > 3.2 && w.steep > 0.25 && w.c > -0.08 && w.c < 0.3 && along > 0.2 && w.crest > 0.12;
    if (this.up) {
      this.speed -= ((w.speed > 12 ? 0.012 : 0.032) * this.speed * this.speed + 0.25 + Math.abs(this.steer) * 0.8) * dt;
      this.yaw -= this.steer * (0.9 + 5 / (4 + this.speed)) * dt; this.ride += this.speed * dt;
      if (input.forward > 0) this.speed += 1.6 * dt; // pumping
      if (input.forward < 0) this.speed -= 3 * dt; // back foot down: stall into the pocket
      this.under = w.broken > 0.75 && w.crest > 0.55 && along < 0.8 ? this.under + dt : Math.max(0, this.under - dt);
      if ((this.speed < 1.4 && grabbed(w) < 0.2) || this.under > 1.1) this.under > 1.1 ? this.fall() : (this.up = false, this.best = Math.max(this.best, this.ride));
      if (input.jumpHit && this.ride > 3) this.up = false;
    } else {
      this.down -= dt; const go = this.down > 0 ? 0 : clamp(input.forward, 0, 1); this.stroke = damp(this.stroke, go, 4, dt);
      this.speed += (go * (input.sprint ? 2.1 : 1.4) - this.speed * (this.speed > 3 ? 0.35 : 0.8)) * dt; this.yaw -= this.steer * 1.1 * dt;
      if (w.broken > 0.5 && w.crest > 0.3) this.speed += (along * 7 - this.speed) * dt * 1.2; // white water shoves you in
      if (w.steep > 0.25 && w.c > -0.06 && w.c < 0.28 && go > 0 && along > 0.4) this.speed += (w.speed * along - this.speed) * dt * w.crest * 1.5; // paddling hard: it takes you
      if (input.jumpHit && this.can) this.stand();
    }
    this.speed = clamp(this.speed, -2, 27);
    if (depth < 0.45 && along > 0) { this.speed = Math.min(this.speed, 0.4); this.up = false; }
    // the lip's throw carries the board, and a set wave takes hold of it once it's running
    // the feel of it: the face draws you along with the wave. S sits deep under the lip, W runs out on the shoulder; point
    // the board out to sea and it lets go over the back
    const want = input.forward > 0 ? 0.1 : input.forward < 0 ? 0.03 : 0.062, grab = this.up ? w.steep * clamp(w.crest * 4, 0, 1) * clamp((along + 0.05) / 0.3, 0, 1) * (w.c > -0.1 && w.c < 0.3 ? 1 : 0) : 0;
    const hold = grab * clamp(w.speed + (want - w.c) * w.len * 0.9 - this.speed * along, -5, 6);
    p.x += (sn * this.speed + SWELL.x * hold) * dt; p.z += (cs * this.speed + SWELL.z * hold) * dt;
    const s = seaAt(p.x, p.z); p.y = damp(p.y, s.y + 0.03, 22, dt); if (Math.abs(p.y - s.y) > 1) p.y = s.y;
    // the board lies on the water, and leans into its turns
    this.lean = damp(this.lean, this.up ? this.steer * 0.5 : 0, 6, dt); this.low = damp(this.low, Math.abs(this.steer), 4, dt);
    const m = seaNormal(p.x, p.z, 0.9); _n.set(m.x, m.y, m.z);
    // on a steep face the inside rail bites and the board stays flatter than the water; it rides on the surface, not in it
    const at = _at.copy(p).addScaledVector(_n, 0.05 + 0.3 * (1 - m.y)); _n.y += 0.75 * (1 - m.y); _n.normalize(); _f.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)).addScaledVector(_n, -(_n.x * Math.sin(this.yaw) + _n.z * Math.cos(this.yaw))).normalize(); _r.crossVectors(_n, _f);
    _q.setFromRotationMatrix(_m.makeBasis(_r, _n, _f)).multiply(_q2.setFromAxisAngle(_v.set(0, 0, 1), this.lean)).multiply(_q2.setFromAxisAngle(_v.set(1, 0, 0), this.up ? -0.05 : -0.02));
    if (this.board) { this.board.visible = true; this.board.position.copy(at); this.board.quaternion.copy(_q); }
    if (this.up) { _v.set(0, 0.02, -0.12).applyQuaternion(_q).add(at); player.stunt(dt, "surf", _v, _q2.copy(_q).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2)), this.steer, this.low); }
    else { _v.set(0, 0.14, -1.12).applyQuaternion(_q).add(at); player.stunt(dt, "prone", _v, _q2.copy(_q).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2)), 0, this.stroke); }
    player.pos.copy(p);
    // the rail throws water off the tail
    const v = this.speed; if (v > 3) for (let k = dt * (this.up ? 26 + 120 * this.low : 14) * (v / 8) + this.carry; ; k--) {
      if (k < 1) { this.carry = k; break; } const g = this.steer < 0 ? -1 : 1, a = Math.random(), S = Math.sin(this.yaw), C = Math.cos(this.yaw), o = (0.6 + 3.4 * this.low) * (0.4 + a);
      this.spray(p.x - S * (0.5 + a * 0.5) + C * g * 0.2, p.y + 0.03, p.z - C * (0.5 + a * 0.5) - S * g * 0.2, S * v * 0.35 + C * g * o, (0.7 + 2.6 * this.low) * (0.4 + Math.random()), C * v * 0.35 - S * g * o, 0.07 + 0.05 * this.low);
    }
  }
}
