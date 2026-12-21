// Tram 28: a yellow Kenney tram running the TRAM_ROUTE back and forth on the right-hand lane, stopping at
// stops. Ride it as a passenger (F), take the controls (G) to drive it along the rails yourself.
import { sfx } from "../game/audio";
import * as THREE from "three";
import type RAPIER from "@dimforge/rapier3d-compat";
import { R, world, groups, G_VEHICLE, G_PLAYER, G_PED } from "../core/physics";
import { TRAM_ROUTE } from "../world/roads";
import { data } from "../world/data";
import { heightAt } from "../world/heightmap";
import { instance } from "../core/assets";
import { clamp, damp } from "../core/math";
import type { Input } from "../core/input";

const LANE = 1.5, VMAX = 11, ACC = 1.4, DWELL = 7, GAUGE = 0.5;
let STOP_NAMES: string[] = [];

interface Path { pts: THREE.Vector2[]; cum: number[]; len: number; }

/** offset a polyline sideways (+ = right of travel) */
function offsetPath(src: [number, number][], off: number): Path {
  const pts = src.map((p, i) => {
    const a = src[Math.max(0, i - 1)], b = src[Math.min(src.length - 1, i + 1)];
    const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
    // right of travel in x-east/z-south: (-dz, dx)
    return new THREE.Vector2(p[0] - (dz / l) * off, p[1] + (dx / l) * off);
  });
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + pts[i].distanceTo(pts[i - 1]));
  return { pts, cum, len: cum[cum.length - 1] };
}

function sample(p: Path, s: number, out: THREE.Vector3) {
  s = clamp(s, 0, p.len);
  let i = 1;
  while (i < p.cum.length - 1 && p.cum[i] < s) i++;
  const a = p.pts[i - 1], b = p.pts[i], k = (s - p.cum[i - 1]) / Math.max(1e-6, p.cum[i] - p.cum[i - 1]);
  out.set(a.x + (b.x - a.x) * k, 0, a.y + (b.y - a.y) * k);
  return Math.atan2(b.x - a.x, b.y - a.y);
}

export class Tram {
  root = new THREE.Group();
  /** forward (route order) and back paths, each on its own right-hand lane */
  private paths: Path[];
  private dir = 0;
  s = 30;
  v = 0;
  private dwell = 0;
  stops: number[] = [];
  private nextStop = 0;
  private body: RAPIER.RigidBody;
  pos = new THREE.Vector3();
  heading = 0;
  passenger = false;
  driving = false;
  stopName = "";
  bell = false;

  constructor(scene: THREE.Scene) {
    this.paths = [offsetPath(TRAM_ROUTE, LANE), offsetPath([...TRAM_ROUTE].reverse(), LANE)];
    const L = this.paths[0].len;
    // the real stops, at their distance along the route
    const raw = data.world.tramStops, RL = raw[raw.length - 1]?.s || L;
    STOP_NAMES = raw.map((t) => t.name);
    for (const t of raw) this.stops.push(clamp((t.s / RL) * L, 40, L - 40));
    const m = instance("tram");
    if (m) {
      m.updateMatrixWorld(true);
      const size = new THREE.Box3().setFromObject(m).getSize(new THREE.Vector3());
      m.scale.multiply(new THREE.Vector3(2.4 / size.x, 4.6 / size.y, 8.2 / size.z));
      m.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.castShadow = true; mesh.receiveShadow = true;
        // Carris yellow: push the light body texels towards yellow, keep dark trim
        const mat = (mesh.material as THREE.MeshStandardMaterial).clone();
        mat.onBeforeCompile = (sh) => {
          sh.fragmentShader = sh.fragmentShader.replace("#include <map_fragment>", `#include <map_fragment>
            { vec3 c = diffuseColor.rgb; float lum = dot(c, vec3(0.33)); float sat = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
              float k = smoothstep(0.35, 0.6, lum) * (1.0 - smoothstep(0.25, 0.4, sat) * step(c.b, c.r));
              diffuseColor.rgb = mix(c, vec3(0.98, 0.75, 0.08) * (0.55 + 0.55 * lum), k); }`);
        };
        mat.customProgramCacheKey = () => "tram-yellow";
        mesh.material = mat;
      });
      this.root.add(m);
    } else this.root.add(new THREE.Mesh(new THREE.BoxGeometry(2.5, 3, 8.6).translate(0, 1.6, 0), new THREE.MeshStandardMaterial({ color: 0xf5c018 })));
    const sign = this.makeSign();
    sign.position.set(0, 3.0, 4.12);
    this.root.add(sign);
    scene.add(this.root);
    scene.add(this.makeRails());
    this.body = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased());
    world.createCollider(R.ColliderDesc.cuboid(1.25, 1.5, 4.3).setTranslation(0, 1.6, 0).setCollisionGroups(groups(G_VEHICLE, G_PLAYER | G_PED | G_VEHICLE)), this.body);
    this.place();
  }

  private makeSign() {
    const c = document.createElement("canvas"); c.width = 128; c.height = 48;
    const g = c.getContext("2d")!;
    g.fillStyle = "#111"; g.fillRect(0, 0, 128, 48);
    g.fillStyle = "#ffcf3a"; g.font = "bold 34px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("28", 64, 26);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    return new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.34), new THREE.MeshBasicMaterial({ map: tex }));
  }

  /** two steel rails per track, draped on the terrain */
  private makeRails() {
    const pos: number[] = [], idx: number[] = [];
    const quad = (ax: number, az: number, bx: number, bz: number, w: number) => {
      const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz) || 1, nx = (-dz / l) * w, nz = (dx / l) * w;
      const i = pos.length / 3;
      pos.push(ax - nx, heightAt(ax, az) + 0.05, az - nz, ax + nx, heightAt(ax, az) + 0.05, az + nz, bx + nx, heightAt(bx, bz) + 0.05, bz + nz, bx - nx, heightAt(bx, bz) + 0.05, bz - nz);
      idx.push(i, i + 2, i + 1, i, i + 3, i + 2);
    };
    const a = new THREE.Vector3(), b = new THREE.Vector3();
    for (const p of this.paths) {
      for (let s = 0; s < p.len; s += 2) {
        const h = sample(p, s, a); sample(p, s + 2, b);
        for (const side of [-GAUGE, GAUGE]) {
          const ox = Math.cos(h) * side, oz = -Math.sin(h) * side;
          quad(a.x + ox, a.z + oz, b.x + ox, b.z + oz, 0.085);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx); g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xb4bac0, metalness: 0.7, roughness: 0.35, polygonOffset: true, polygonOffsetFactor: -2 }));
    mesh.receiveShadow = true;
    return mesh;
  }

  private place() {
    const p = this.paths[this.dir];
    const h0 = sample(p, this.s, this.pos);
    const back = new THREE.Vector3(), front = new THREE.Vector3();
    sample(p, this.s - 3.5, back); sample(p, this.s + 3.5, front);
    const hb = heightAt(back.x, back.z), hf = heightAt(front.x, front.z);
    this.pos.y = (hb + hf) / 2;
    const yaw = Math.atan2(front.x - back.x, front.z - back.z) || h0;
    let dy = yaw - this.heading; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.heading += dy;
    const pitch = Math.atan2(hb - hf, 7);
    this.root.position.copy(this.pos);
    this.root.rotation.set(pitch, this.heading, 0, "YXZ");
    this.body.setNextKinematicTranslation(this.pos);
    this.body.setNextKinematicRotation(this.root.quaternion);
  }

  /** stop distance along the current direction's path */
  private stopAt(k: number) { return this.dir === 0 ? this.stops[k] : this.paths[0].len - this.stops[this.stops.length - 1 - k]; }

  /** blocked: something in front (car/ped/player) — the tram brakes */
  update(dt: number, input: Input | null, blocked: boolean) {
    const p = this.paths[this.dir];
    let target = VMAX;
    if (this.driving && input) {
      target = input.throttle > 0 ? VMAX * 1.6 : input.brake > 0 ? 0 : this.v;
      if (input.horn && !this.bell) sfx.bell(this.pos.x, this.pos.z);
      this.bell = input.horn;
      if (this.s >= p.len - 2 && input.throttle > 0) this.turnAround();
    } else {
      if (this.dwell > 0) { this.dwell -= dt; target = 0; this.stopName = STOP_NAMES[this.dir === 0 ? this.nextStop : STOP_NAMES.length - 1 - this.nextStop] ?? ""; if (this.dwell <= 0) this.nextStop++; }
      else if (this.nextStop < this.stops.length) {
        const left = this.stopAt(this.nextStop) - this.s;
        target = Math.min(target, Math.sqrt(2 * ACC * Math.max(0, left)));
        if (left < 0.6) { this.dwell = DWELL; this.v = 0; }
      } else {
        const left = p.len - this.s;
        target = Math.min(target, Math.sqrt(2 * ACC * Math.max(0, left - 1)));
        if (left < 1.5 && this.v < 0.3) this.turnAround();
      }
      if (this.dwell <= 0) this.stopName = "";
    }
    if (blocked) target = 0;
    this.v += clamp(target - this.v, -3.5 * dt, ACC * dt);
    this.v = Math.max(0, this.v);
    this.s = Math.min(p.len, this.s + this.v * dt);
    this.place();
  }

  private turnAround() {
    const L = this.paths[this.dir].len;
    this.dir ^= 1;
    this.s = Math.max(0, this.paths[this.dir].len - L) + 2;
    this.nextStop = 1; this.dwell = DWELL; this.v = 0;
  }

  get stopped() { return this.v < 1.2; }
  /** seat/door positions */
  doorPoint() { return new THREE.Vector3(-1.9, 0, 1.5).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.heading).add(this.pos); }
  stats() { return { name: "Elétrico 28", kmh: this.v * 3.6, max: 70, extra: this.driving ? "W/S speed · H bell" : this.stopName ? `Stop: <b>${this.stopName}</b>` : `Next: ${STOP_NAMES[Math.min(STOP_NAMES.length - 1, this.dir === 0 ? this.nextStop : STOP_NAMES.length - 1 - this.nextStop)]}` }; }
  hud() {
    return this.driving ? `Tram 28 · <b>${Math.round(this.v * 3.6)}</b> km/h · W/S speed · H bell · <kbd>F</kbd> Exit`
      : `Tram 28 · ${this.stopName ? `stop: <b>${this.stopName}</b>` : `next: ${STOP_NAMES[Math.min(STOP_NAMES.length - 1, this.dir === 0 ? this.nextStop : STOP_NAMES.length - 1 - this.nextStop)]}`} · <kbd>G</kbd> Take the controls · <kbd>F</kbd> Get off`;
  }
}
