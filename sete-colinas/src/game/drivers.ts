// What goes on in a traffic driver's head. Everyone has a temper and a reaction time: they brake for whatever is in
// their lane, honk when you cut in or shoot past too close, flash and swerve if you come at them head-on, lose
// patience behind a stopped car and squeeze round it, pull over for sirens, tap the brakes at tailgaters, and
// bolt (or turn round) when there's shooting.
import * as THREE from "three";
import { sfx } from "./audio";
import { nightUniform } from "../world/cityRender";

/** something on the road that isn't traffic: your car, you on foot, a loose or police car, the tram */
export interface Obstacle {
  x: number; z: number; vx: number; vz: number; yaw: number; hw: number; hl: number;
  kind: "you" | "foot" | "car" | "tram"; siren?: boolean;
}

/** the state of one driver; every traffic car carries one */
export class Mind {
  /** 0 placid … 1 hot-headed */
  temper = Math.random();
  /** seconds before they notice anything */
  react = 0.22 + Math.random() * 0.4;
  /** their horn's pitch */
  pitch = 0.82 + Math.random() * 0.4;
  /** sideways shift from the lane's centre, right positive: where they are and where they want to be (metres) */
  off = 0; want = 0;
  /** seconds stuck behind something that isn't a red light, and how many times they've honked at it */
  stuck = 0; honks = 0;
  /** seconds left of: panic, emergency braking, a brake tap, headlight flashing */
  fear = 0; brake = 0; tap = 0; flash = 0;
  /** you have been in their lane this long; tailgating them this long */
  inLane = 0; tail = 0;
  private cool = 0; private passCool = 0; private swerve = 0; private swerveT = 0;
  private due: { t: number; f: () => void }[] = [];

  reset() { this.off = this.want = this.stuck = this.honks = this.fear = this.brake = this.tap = this.flash = this.inLane = this.tail = this.swerveT = 0; this.due.length = 0; }
  /** do something once the reaction time has passed */
  private soon(f: () => void, extra = 0) { this.due.push({ t: this.react + extra, f }); }

  honk(x: number, z: number, how: "beep" | "long" | "angry", heavy: boolean) {
    if (this.cool > 0) return;
    const p = heavy ? this.pitch * 0.66 : this.pitch;
    if (how === "beep") { sfx.honk(x, z, 0.28, p); this.cool = 0.8; }
    else if (how === "long") { sfx.honk(x, z, 0.9 + this.temper * 0.9, p); this.cool = 2; }
    else { sfx.honk(x, z, 0.3, p); this.soon(() => sfx.honk(x, z, 0.3, p), 0.05); this.soon(() => sfx.honk(x, z, 1.1, p), 0.4); this.cool = 2.6; }
  }

  /**
   * One step of thinking. The car is at (x,z) in its lane, heading (dx,dz) at v; `half` is its half size.
   * Returns the speed to aim for (at most `target`) and how hard to brake if needed.
   */
  think(dt: number, c: { x: number; z: number; v: number; half: THREE.Vector3; heavy: boolean; bike: boolean }, dx: number, dz: number, target: number,
    obs: Obstacle[], o: { waiting: boolean; roomLeft: number; roomRight: number; clearLeft: () => boolean }) {
    let hard = 9;
    this.cool -= dt; this.passCool -= dt; this.fear = Math.max(0, this.fear - dt); this.brake -= dt; this.tap -= dt; this.flash -= dt;
    for (let i = this.due.length - 1; i >= 0; i--) if ((this.due[i].t -= dt) <= 0) this.due.splice(i, 1)[0].f();
    let blocked: Obstacle | null = null, past = true, tailing = false, inLane = false, siren = false;
    for (const b of obs) {
      const rx = b.x - c.x, rz = b.z - c.z;
      if (rx * rx + rz * rz > 4900) continue;
      const fx = Math.sin(b.yaw), fz = Math.cos(b.yaw), cs = Math.abs(fx * dx + fz * dz), sn = Math.sqrt(Math.max(0, 1 - cs * cs));
      const el = b.hl * cs + b.hw * sn, ew = b.hw * cs + b.hl * sn; // its size along and across our lane
      const along = rx * dx + rz * dz, lat = -rx * dz + rz * dx, bv = b.vx * dx + b.vz * dz, bs = -b.vx * dz + b.vz * dx;
      const gap = Math.abs(along) - el - c.half.z, ahead = along > 0;
      const side = lat + this.off - this.want; // where it is once we've finished shifting sideways
      const need = c.half.x + ew + 0.3, close = c.v - bv, ttc = ahead && close > 0.1 ? Math.max(0, gap) / close : 99;
      if (b.siren && !ahead && along > -70 && Math.hypot(b.vx, b.vz) > 6) siren = true;
      if (Math.abs(side) < need + 0.3 && along > -c.half.z - el - 2 && along < 14) past = false;
      const you = b.kind === "you", foot = b.kind === "foot";
      // where it will be when we get there: somebody stepping or turning into our path counts already
      const t = Math.min(1.1, ttc), hit = Math.abs(side) < need || (Math.abs(side + bs * t) < need && ahead && ttc < 2.5);
      if (ahead && hit && gap < 60) {
        if (bv < -4 && ttc < 3.4) {
          // coming straight at us
          if (this.passCool <= 0) {
            this.passCool = 4; this.flash = 1.6;
            this.soon(() => { this.honk(c.x, c.z, "long", c.heavy); this.brake = 1.6; if (c.v > 7) sfx.screech(c.x, c.z); });
            this.swerve = lat > 0.7 && o.clearLeft() ? -Math.min(1.6, o.roomLeft) : Math.min(1.5, o.roomRight); this.swerveT = 1.8;
          }
          target = Math.min(target, 4);
        } else {
          target = Math.min(target, Math.max(0, bv) + Math.sqrt(2 * 5.5 * Math.max(0, gap - (foot ? 2.2 : 1.7))));
          if (ttc < 1.1 && c.v > 5) {
            // cut in, pulled out or stepped out right in front of us
            hard = 12;
            if ((you || foot) && this.passCool <= 0) {
              this.passCool = 3.5;
              if (c.v > 9) sfx.screech(c.x, c.z);
              this.soon(() => this.honk(c.x, c.z, this.temper > 0.6 ? "angry" : "long", c.heavy)); if (this.temper > 0.45) this.flash = 1;
            }
          } else if (you && this.inLane < 0.7 && gap < 3 + c.v * 0.55 && c.v > 4 && bv > 1 && this.passCool <= 0) {
            this.passCool = 5; this.brake = 0.5; // squeezed in with no room to spare
            this.soon(() => this.honk(c.x, c.z, this.temper > 0.55 ? "long" : "beep", c.heavy));
          }
          if (gap < 7 && Math.abs(bv) < 0.8) blocked = b;
          if (you && gap < 25) inLane = true;
        }
      }
      if (you) {
        // shot past with a hair's breadth to spare
        const rel = Math.hypot(b.vx - dx * c.v, b.vz - dz * c.v), beside = Math.abs(lat) - ew - c.half.x;
        if (gap < 0.5 && beside > -0.2 && beside < 1.7 && rel > 11 && this.passCool <= 0) {
          this.passCool = 6;
          const s = lat > 0 ? -1 : 1, room = s < 0 ? (o.clearLeft() ? Math.min(0.45, o.roomLeft) : 0) : Math.min(0.5, o.roomRight);
          if (beside < 1) { this.swerve = s * room; this.swerveT = 0.7; }
          this.soon(() => { this.honk(c.x, c.z, rel > 20 || beside < 0.7 ? (this.temper > 0.65 ? "angry" : "long") : "beep", c.heavy); if (this.temper > 0.4) this.flash = 1.1; if (beside < 0.8) this.brake = 0.7; });
        }
        // sat on our back bumper
        if (!ahead && Math.abs(lat) < 1.4 && gap < 5 && bv > 7 && c.v > 6) tailing = true;
      }
    }
    this.inLane = inLane ? this.inLane + dt : 0;
    this.tail = tailing ? this.tail + dt : Math.max(0, this.tail - dt * 2);
    if (this.tail > 2.5 && this.tap < -4) { if (this.temper > 0.5) this.tap = 0.55; else if (this.temper < 0.25) this.want = Math.min(1.2, o.roomRight); }
    if (this.tap > 0) target *= 0.55;
    if (this.brake > 0) { target = Math.min(target, c.v * 0.35); hard = 12; }

    // stuck behind something: beep, then lean on the horn, then go round it
    if (blocked && c.v < 0.8) {
      if (!o.waiting) this.stuck += dt;
      const patience = 1.4 + (1 - this.temper) * 3.6;
      if (this.stuck > patience + this.honks * (1.8 + (1 - this.temper) * 2.5) && this.honks < 7) {
        if (blocked.kind !== "car" || this.honks < 2) this.honk(c.x, c.z, this.honks === 0 ? "beep" : this.temper > 0.5 && this.honks > 1 ? "angry" : "long", c.heavy);
        if (this.honks > 0) this.flash = 0.7;
        this.honks++;
      }
      if (this.stuck > patience * 1.6 + 1 && this.want === 0) {
        const lat = -(blocked.x - c.x) * dz + (blocked.z - c.z) * dx + this.off, cs = Math.abs(Math.sin(blocked.yaw) * dx + Math.cos(blocked.yaw) * dz);
        const ew = blocked.hw * cs + blocked.hl * Math.sqrt(Math.max(0, 1 - cs * cs)), left = lat - ew - c.half.x - 0.45, right = lat + ew + c.half.x + 0.45;
        if (right < o.roomRight) this.want = right;
        else if (-left < o.roomLeft && o.clearLeft()) this.want = left;
      }
    } else if (c.v > 2) { this.stuck = Math.max(0, this.stuck - dt); if (this.stuck === 0) this.honks = 0; }
    if (siren) { this.want = Math.max(this.want, Math.min(1.5, o.roomRight)); target = Math.min(target, 2.5); }
    else if (this.want !== 0 && past && this.stuck <= 0 && this.tail <= 0) this.want = 0;
    if (Math.abs(this.want) > 0.3 && !siren) target = Math.min(target, 6);

    // steer towards the wanted side shift: only while rolling, and no faster than wheels allow
    this.swerveT -= dt;
    const goal = this.swerveT > 0 ? this.swerve : this.want, rate = (this.swerveT > 0 ? 3.2 : 1.7) * Math.min(1, c.v / 3);
    this.off += Math.max(-rate * dt, Math.min(rate * dt, goal - this.off));
    return { target, hard };
  }
}

/** lights of all the traffic in one draw call: headlamps, brake lights, blinkers and the flash of an annoyed driver */
export class Lamps {
  private pos: THREE.BufferAttribute; private col: THREE.BufferAttribute; private dir: THREE.BufferAttribute;
  readonly points: THREE.Points;
  private n = 0;
  constructor(scene: THREE.Scene, private max: number) {
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(max * 3), 3); this.col = new THREE.BufferAttribute(new Float32Array(max * 4), 4); this.dir = new THREE.BufferAttribute(new Float32Array(max * 2), 2);
    for (const a of [this.pos, this.col, this.dir]) a.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute("position", this.pos); g.setAttribute("aCol", this.col); g.setAttribute("aDir", this.dir);
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `attribute vec4 aCol; attribute vec2 aDir; varying vec3 vC;
        void main(){ vec4 w = modelMatrix * vec4(position,1.0); vec3 e = cameraPosition - w.xyz; float d = length(e);
          float face = dot(normalize(e.xz), aDir); // lamps only shine the way they point
          vC = aCol.rgb * smoothstep(-0.05, 0.75, face) * min(1.0, 160.0 / d);
          w.xyz += e / d * 0.25; gl_Position = projectionMatrix * viewMatrix * w;
          gl_PointSize = clamp(aCol.a * projectionMatrix[1][1] * 420.0 / d, 2.0, 90.0); }`,
      fragmentShader: `varying vec3 vC;
        void main(){ float r = length(gl_PointCoord - 0.5) * 2.0; if (r > 1.0 || vC.r + vC.g + vC.b < 0.01) discard;
          float a = exp(-r * r * 22.0) + 0.22 * (1.0 - r) * (1.0 - r); gl_FragColor = vec4(vC * a, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.points = new THREE.Points(g, m); this.points.frustumCulled = false; this.points.renderOrder = 5; scene.add(this.points);
  }
  begin() { this.n = 0; }
  private add(x: number, y: number, z: number, dx: number, dz: number, r: number, g: number, b: number, size: number) {
    if (this.n >= this.max) return;
    const i = this.n++; this.pos.setXYZ(i, x, y, z); this.col.setXYZW(i, r, g, b, size); this.dir.setXY(i, dx, dz);
  }
  /** one car's lamps. blink: -1 left, 1 right, 2 hazards */
  car(x: number, y: number, z: number, yaw: number, half: THREE.Vector3, o: { brake: boolean; flash: boolean; blink: number; time: number }) {
    const s = Math.sin(yaw), c = Math.cos(yaw), night = nightUniform.value, h = y + Math.min(0.95, half.y * 0.9), w = half.x * 0.74, l = half.z * 0.97;
    const front = o.flash && Math.sin(o.time * 34) > 0 ? 3.2 : night * 1.5, back = o.brake ? 1.8 : night * 0.45;
    for (const k of [-1, 1]) { // k = +1 is the car's left
      const px = x + c * w * k, pz = z - s * w * k;
      if (front > 0.02) this.add(px + s * l, h, pz + c * l, s, c, front, front * 0.95, front * 0.82, 0.9);
      if (back > 0.02) this.add(px - s * l, h + 0.06, pz - c * l, -s, -c, back, back * 0.06, back * 0.03, 0.6);
      if ((o.blink === 2 || o.blink === -k) && o.time * 1.5 % 1 < 0.5) {
        const ex = x + c * half.x * 0.9 * k, ez = z - s * half.x * 0.9 * k;
        this.add(ex + s * l * 0.98, h, ez + c * l * 0.98, s, c, 1.6, 0.6, 0.03, 0.55); this.add(ex - s * l * 0.98, h, ez - c * l * 0.98, -s, -c, 1.6, 0.6, 0.03, 0.55);
      }
    }
  }
  /** a police car's blue lights, left and right by turns */
  beacon(x: number, y: number, z: number, yaw: number, time: number) {
    const s = Math.sin(yaw), c = Math.cos(yaw);
    for (const k of [-1, 1]) if ((time * 2.2 + (k > 0 ? 0.5 : 0)) % 1 < 0.42 && (time * 13) % 1 < 0.6) for (const d of [-1, 1]) this.add(x + c * 0.45 * k, y, z - s * 0.45 * k, s * d, c * d, 0.15, 0.5, 5.5, 1.5);
  }
  end() { this.points.geometry.setDrawRange(0, this.n); this.points.visible = this.n > 0; this.pos.needsUpdate = this.col.needsUpdate = this.dir.needsUpdate = true; }
}
