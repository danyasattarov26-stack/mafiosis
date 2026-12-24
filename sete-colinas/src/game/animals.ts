// Lisbon's animals: pigeons pecking about the squares that burst into the air when you run at them, dogs out for
// a walk with their owners, cats that watch you from the pavement and bolt, and gulls gliding over the rooftops.
// The walking ones are Polyfork models (public/models/bichos); birds on the wing are our own, one draw call for all.
import * as THREE from "three";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import { gltf } from "../core/gltf";
import { preset } from "../core/settings";
import { inView } from "../core/view";
import { IS_TOUCH } from "../config";
import { groundAt } from "../world/passeio";
import { groundAt as landAt } from "../world/layout";
import { G } from "../world/data";
import { edges, nearestRoad } from "../world/roads";
import { occAt } from "../world/cityGen";
import { sfx } from "./audio";
import type { Ped, Peds } from "./peds";

type Key = "pigeon" | "dog" | "farmdog" | "cat" | "blackcat";
const protos = new Map<Key, { o: THREE.Object3D; clips: THREE.AnimationClip[] }>(), asked = new Map<Key, Promise<void>>();
function fetchAnimal(k: Key) {
  let p = asked.get(k);
  if (!p) asked.set(k, (p = gltf.loadAsync(`models/bichos/${k}.glb`).then((g) => {
    g.scene.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; m.castShadow = preset().quality === "high"; m.frustumCulled = false; const t = m.material as THREE.MeshStandardMaterial; t.roughness = Math.max(0.75, t.roughness ?? 1); t.metalness = 0; });
    protos.set(k, { o: g.scene, clips: g.animations });
  }).catch((e) => console.warn("[animals]", k, e))));
  return p;
}

/** one walking animal: its model, and Idle, Walk and Run blended by speed */
class Beast {
  root = new THREE.Group(); x = 0; y = 0; z = 0; yaw = 0; v = 0; on = false;
  private mix: THREE.AnimationMixer; private act: Partial<Record<"Idle" | "Walk" | "Run", THREE.AnimationAction>> = {}; private lag = 0;
  constructor(scene: THREE.Scene, public key: Key, scale: number, private walkV: number, private runV: number) {
    const p = protos.get(key)!, m = SkeletonUtils.clone(p.o); m.scale.setScalar(scale); this.root.add(m); this.root.visible = false; scene.add(this.root);
    this.mix = new THREE.AnimationMixer(m);
    for (const n of ["Idle", "Walk", "Run"] as const) { const c = p.clips.find((q) => new RegExp(n, "i").test(q.name)); if (!c) continue; const a = (this.act[n] = this.mix.clipAction(c)); a.play(); a.time = Math.random() * c.duration; a.setEffectiveWeight(n === "Idle" ? 1 : 0); }
  }
  put(x: number, z: number, yaw: number) { this.x = x; this.z = z; this.yaw = yaw; this.y = groundAt(x, z); this.v = 0; this.on = this.root.visible = true; }
  off() { this.on = this.root.visible = false; }
  /** walk towards a heading at a speed */
  go(dt: number, yaw: number, v: number, turn = 7) {
    this.v += (v - this.v) * Math.min(1, dt * 6); let d = yaw - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); this.yaw += d * Math.min(1, dt * turn);
    this.x += Math.sin(this.yaw) * this.v * dt; this.z += Math.cos(this.yaw) * this.v * dt; this.y += (groundAt(this.x, this.z) - this.y) * Math.min(1, dt * 14);
  }
  draw(dt: number, dist: number) {
    this.root.position.set(this.x, this.y, this.z); this.root.rotation.y = this.yaw;
    if ((this.lag += dt) < (dist < 18 ? 0 : dist < 45 ? 0.05 : 0.14)) return;
    const v = this.v, run = Math.max(0, Math.min(1, (v - this.walkV * 1.3) / (this.runV - this.walkV * 1.3))), mv = Math.min(1, v / (this.walkV * 0.5));
    this.act.Idle?.setEffectiveWeight(1 - mv); this.act.Walk?.setEffectiveWeight(mv * (1 - run)).setEffectiveTimeScale(Math.max(0.4, v / this.walkV)); this.act.Run?.setEffectiveWeight(mv * run).setEffectiveTimeScale(Math.max(0.5, v / this.runV));
    this.mix.update(this.lag); this.lag = 0;
  }
}

/** a bird on the wing: body, tail and two wings that beat in the vertex shader (aFlap: phase, how hard, bank) */
function birdGeometry() {
  const P: number[] = [], W: number[] = [], tri = (a: number[], b: number[], c: number[]) => { for (const q of [a, b, c]) { P.push(q[0], q[1], q[2]); W.push(Math.max(0, Math.abs(q[0]) - 0.045)); } };
  const ring: [number, number, number][] = [[-0.30, 0.012, 0.02], [-0.16, 0.055, 0.0], [0.02, 0.075, 0], [0.16, 0.055, 0.015], [0.22, 0.042, 0.035], [0.28, 0.034, 0.04], [0.335, 0.004, 0.03]];
  for (let i = 0; i < ring.length - 1; i++) for (let k = 0; k < 6; k++) { const at = (r: [number, number, number], a: number) => [Math.cos(a) * r[1], Math.sin(a) * r[1] + r[2], r[0]], a = k * 1.0472, b = a + 1.0472, A = at(ring[i], a), B = at(ring[i], b), C = at(ring[i + 1], a), D = at(ring[i + 1], b); tri(A, C, B); tri(B, C, D); }
  for (const s of [-1, 1]) { const q = [[0.04, 0.03, 0.13], [0.04, 0.03, -0.08], [0.3, 0.035, 0.17], [0.29, 0.03, -0.05], [0.62, 0.03, 0.0]].map((v) => [v[0] * s, v[1], v[2]]); tri(q[0], q[1], q[2]); tri(q[1], q[3], q[2]); tri(q[2], q[3], q[4]); }
  tri([-0.03, 0.02, -0.26], [0.03, 0.02, -0.26], [0.09, 0.02, -0.42]); tri([-0.03, 0.02, -0.26], [0.09, 0.02, -0.42], [-0.09, 0.02, -0.42]);
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); g.setAttribute("aWing", new THREE.Float32BufferAttribute(W, 1)); g.computeVertexNormals(); return g;
}
interface Flyer { x: number; y: number; z: number; vx: number; vy: number; vz: number; t: number; flap: number; scale: number; gull: boolean; cx: number; cz: number; r: number; w: number; a: number; on: boolean; home: Flock | null }
interface Flock { x: number; z: number; birds: { b: Beast; tx: number; tz: number; wait: number; up: boolean }[]; live: boolean; scared: number }

export class Animals {
  private flocks: Flock[] = []; private dogs: { b: Beast; owner: Ped | null; side: number; barkT: number; lead: THREE.Line }[] = []; private cats: { b: Beast; state: "sit" | "walk" | "bolt"; t: number; yaw: number }[] = [];
  private fly: Flyer[] = []; private mesh: THREE.InstancedMesh; private flap: THREE.InstancedBufferAttribute; private placeT = 0; private gullT = 6; private q = new THREE.Quaternion(); private e = new THREE.Euler(0, 0, 0, "YXZ"); private m = new THREE.Matrix4(); private s = new THREE.Vector3(); private p = new THREE.Vector3();
  private ready = false;
  constructor(private scene: THREE.Scene) {
    const hi = preset().quality === "high", lo = preset().quality === "low", nf = hi ? 3 : lo ? 1 : 2, per = hi ? 11 : lo ? 5 : 8, gulls = hi ? 9 : lo ? 4 : 6, max = nf * per + gulls;
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.85, side: THREE.DoubleSide });
    mat.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float aWing; attribute vec2 aFlap;").replace("#include <begin_vertex>", "#include <begin_vertex>\n{ float k = sin(aFlap.x) * aFlap.y; transformed.y += aWing * k + aWing * aWing * k * 0.7; transformed.x *= 1.0 - aWing * abs(k) * 0.3; }"); };
    this.mesh = new THREE.InstancedMesh(birdGeometry(), mat, max); this.mesh.frustumCulled = false; this.flap = new THREE.InstancedBufferAttribute(new Float32Array(max * 2), 2); this.mesh.geometry.setAttribute("aFlap", this.flap); this.mesh.count = 0; scene.add(this.mesh);
    const c = new THREE.Color(); for (let i = 0; i < max; i++) this.mesh.setColorAt(i, c.setHex(0xffffff));
    for (let i = 0; i < gulls; i++) { const a = Math.random() * 6.28; this.fly.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, t: Math.random() * 9, flap: 0, scale: 1.05, gull: true, cx: 1e9, cz: 0, r: 25 + Math.random() * 60, w: (Math.random() < 0.5 ? -1 : 1) * (7 + Math.random() * 3), a, on: true, home: null }); }
    const start = async () => {
      const L: Key[] = lo && IS_TOUCH ? ["pigeon", "dog"] : ["pigeon", "dog", "cat", "farmdog", "blackcat"]; for (const k of L) await fetchAnimal(k);
      if (protos.has("pigeon")) for (let f = 0; f < nf; f++) this.flocks.push({ x: 1e9, z: 0, live: false, scared: 0, birds: Array.from({ length: per }, () => ({ b: new Beast(scene, "pigeon", 1, 0.35, 1.3), tx: 0, tz: 0, wait: Math.random() * 3, up: false })) });
      for (const k of (lo ? ["dog"] : hi ? ["dog", "farmdog", "dog"] : ["dog", "farmdog"]) as Key[]) if (protos.has(k)) { const g = new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(15), 3)), lead = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0x5a1c1c })); lead.frustumCulled = false; lead.visible = false; scene.add(lead); this.dogs.push({ b: new Beast(scene, k, k === "dog" ? 0.92 : 0.8, 1.3, 4.6), owner: null, side: Math.random() < 0.5 ? 1 : -1, barkT: 5 + Math.random() * 10, lead }); }
      for (const k of (lo ? [] : ["cat", "blackcat"]) as Key[]) if (protos.has(k)) this.cats.push({ b: new Beast(scene, k, 1, 0.7, 4.8), state: "sit", t: 3, yaw: 0 });
      this.ready = true;
    };
    setTimeout(() => void start(), IS_TOUCH ? 9000 : 2500); // after everything that matters
  }
  /** something loud or fast at (x,z): birds go up, cats bolt, dogs bark */
  scare(x: number, z: number, r: number) {
    for (const f of this.flocks) if (f.live && Math.hypot(f.x - x, f.z - z) < r + 5) this.launch(f, x, z);
    for (const c of this.cats) if (c.b.on && c.state !== "bolt" && Math.hypot(c.b.x - x, c.b.z - z) < r) { c.state = "bolt"; c.t = 3; c.yaw = Math.atan2(c.b.x - x, c.b.z - z); }
    for (const d of this.dogs) if (d.b.on && Math.hypot(d.b.x - x, d.b.z - z) < r) d.barkT = Math.min(d.barkT, 0.3);
  }
  private launch(f: Flock, x: number, z: number) {
    if (f.scared > 0) return; f.scared = 26; sfx.wings(f.x, f.z);
    for (const q of f.birds) {
      if (q.up || !q.b.on) continue; const a = Math.atan2(q.b.x - x, q.b.z - z) + (Math.random() - 0.5) * 1.1, v = 4 + Math.random() * 3; q.up = true; q.b.off();
      this.fly.push({ x: q.b.x, y: q.b.y + 0.15, z: q.b.z, vx: Math.sin(a) * v, vy: 3.2 + Math.random() * 1.8, vz: Math.cos(a) * v, t: -Math.random() * 0.25, flap: Math.random() * 6, scale: 0.62, gull: false, cx: 0, cz: 0, r: 0, w: 0, a: (Math.random() - 0.5) * 0.7, on: true, home: f });
    }
  }
  private open(x: number, z: number) { const g = landAt(x, z); return (g === G.Plaza || g === G.Park) && !occAt(x, z) && groundAt(x, z) > 0.8; }
  /** find new places for whatever has been left behind */
  private settle(fx: number, fz: number, far: (x: number, z: number) => boolean) {
    for (const f of this.flocks) {
      if (f.live && Math.hypot(f.x - fx, f.z - fz) < 130) continue; if (f.scared > 0 && f.live) continue; f.live = false; for (const q of f.birds) { q.b.off(); q.up = false; }
      for (let k = 0; k < 10; k++) {
        const a = Math.random() * 6.283, r = 12 + Math.random() * 60, x = fx + Math.cos(a) * r, z = fz + Math.sin(a) * r; if (!this.open(x, z) || !far(x, z) || this.flocks.some((o) => o !== f && o.live && Math.hypot(o.x - x, o.z - z) < 18)) continue;
        f.x = x; f.z = z; f.live = true; f.scared = 0; for (const q of f.birds) { const b = Math.random() * 6.283, s = Math.sqrt(Math.random()) * 4; const px = x + Math.cos(b) * s, pz = z + Math.sin(b) * s; if (occAt(px, pz)) continue; q.b.put(px, pz, Math.random() * 6.283); q.tx = px; q.tz = pz; q.wait = Math.random() * 4; } break;
      }
    }
    for (const c of this.cats) {
      if (c.b.on && Math.hypot(c.b.x - fx, c.b.z - fz) < 90) continue; c.b.off();
      for (let k = 0; k < 5; k++) { const a = Math.random() * 6.283, r = 18 + Math.random() * 45, n = nearestRoad(fx + Math.cos(a) * r, fz + Math.sin(a) * r, 40); if (n.e < 0) continue; const w = edges[n.e].width, dx = fx + Math.cos(a) * r - n.x, dz = fz + Math.sin(a) * r - n.z, l = Math.hypot(dx, dz) || 1, x = n.x + dx / l * (w / 2 + 1.6), z = n.z + dz / l * (w / 2 + 1.6); if (occAt(x, z) || !far(x, z) || groundAt(x, z) < 0.8) continue; c.b.put(x, z, Math.random() * 6.283); c.state = "sit"; c.t = 5 + Math.random() * 20; break; }
    }
  }
  /** the animal within reach of your hand, if any */
  near(x: number, z: number): { name: string; pet(): void } | null {
    for (const d of this.dogs) if (d.b.on && Math.hypot(d.b.x - x, d.b.z - z) < 1.7) return { name: "dog", pet: () => { sfx.bark(d.b.x, d.b.z, 1.15); d.b.v = 0; d.barkT = 12; } };
    for (const c of this.cats) if (c.b.on && c.state !== "bolt" && Math.hypot(c.b.x - x, c.b.z - z) < 1.5) return { name: "cat", pet: () => { sfx.meow(c.b.x, c.b.z); c.state = "sit"; c.t = 10; } };
    return null;
  }

  update(dt: number, focus: THREE.Vector3, me: { x: number; z: number; v: number; car: boolean }, peds: Peds, rain: number, out: boolean) {
    if (!this.ready) return;
    const fx = focus.x, fz = focus.z, low = out && focus.y < 160, dist = (b: Beast) => Math.hypot(b.x - fx, b.z - fz);
    if ((this.placeT -= dt) < 0) { this.placeT = 1.2; if (low) this.settle(fx, fz, (x, z) => Math.hypot(x - fx, z - fz) > 16 && (Math.hypot(x - fx, z - fz) > 45 || !inView(x, focus.y + 0.3, z, 2))); }
    // ---- pigeons
    for (const f of this.flocks) {
      f.scared -= dt; if (!f.live) continue;
      if (Math.hypot(f.x - me.x, f.z - me.z) < (me.car ? 7 + me.v * 0.5 : 4.4 + (me.v > 3 ? 1.8 : 0)) && (me.car || me.v > 1.9 || Math.hypot(f.x - me.x, f.z - me.z) < 1.6)) this.launch(f, me.x, me.z);
      for (const q of f.birds) {
        if (!q.b.on) continue; const near = Math.hypot(q.b.x - me.x, q.b.z - me.z), dx = q.tx - q.b.x, dz = q.tz - q.b.z, d = Math.hypot(dx, dz);
        if (near < 1.7 && !me.car) { q.tx = q.b.x + (q.b.x - me.x) / (near || 1) * 2; q.tz = q.b.z + (q.b.z - me.z) / (near || 1) * 2; q.wait = 0; q.b.go(dt, Math.atan2(q.tx - q.b.x, q.tz - q.b.z), 1.2, 10); } // hops out of your way
        else if (q.wait > 0) { q.wait -= dt; q.b.go(dt, q.b.yaw, 0); }
        else if (d < 0.15) { q.wait = 1 + Math.random() * 5; const a = Math.random() * 6.283, r = Math.random() * 4; q.tx = f.x + Math.cos(a) * r; q.tz = f.z + Math.sin(a) * r; if (occAt(q.tx, q.tz)) { q.tx = q.b.x; q.tz = q.b.z; } }
        else q.b.go(dt, Math.atan2(dx, dz), 0.35);
        q.b.draw(dt, dist(q.b));
      }
    }
    // ---- dogs, each with somebody out for a stroll
    for (const d of this.dogs) {
      const o = d.owner; if (!o || !o.alive || o.dead || o.post || Math.hypot(o.x - fx, o.z - fz) > 95) {
        d.owner = null; d.b.off(); d.lead.visible = false;
        if (low && rain < 0.7) { const c = peds.peds.find((p) => p.alive && !p.dead && !p.post && !p.role && !p.rag && p.flee <= 0 && !this.dogs.some((q) => q.owner === p) && Math.hypot(p.x - fx, p.z - fz) > 14 && Math.hypot(p.x - fx, p.z - fz) < 80 && !inView(p.x, p.y + 1, p.z, 2)); if (c) { d.owner = c; d.b.put(c.x + Math.cos(c.yaw) * 0.8 * d.side, c.z - Math.sin(c.yaw) * 0.8 * d.side, c.yaw); } }
        continue;
      }
      // trots just ahead, to one side; hangs back to sniff and catches up
      const t = performance.now() / 1000 + d.side * 40, ah = 0.75 + Math.sin(t * 0.37) * 0.7, tx = o.x + Math.sin(o.yaw) * ah + Math.cos(o.yaw) * 0.75 * d.side, tz = o.z + Math.cos(o.yaw) * ah - Math.sin(o.yaw) * 0.75 * d.side, dx = tx - d.b.x, dz = tz - d.b.z, gap = Math.hypot(dx, dz);
      if (gap > 12) d.b.put(tx, tz, o.yaw); d.b.go(dt, gap > 0.25 ? Math.atan2(dx, dz) : o.yaw, gap < 0.3 ? 0 : Math.min(5.4, gap * 1.9), 6); d.b.draw(dt, dist(d.b));
      if ((d.barkT -= dt) < 0) { const n = Math.hypot(d.b.x - me.x, d.b.z - me.z); d.barkT = n < 6 && me.v > 3 ? 1.6 : 9 + Math.random() * 16; if (n < 30) sfx.bark(d.b.x, d.b.z, d.b.key === "dog" ? 1.08 : 0.9); }
      const near = dist(d.b) < 40; d.lead.visible = near && !o.rag; if (near) { // the lead sags between hand and collar
        const a = d.lead.geometry.attributes.position as THREE.BufferAttribute, hx = o.x + Math.cos(o.yaw) * 0.24 * d.side + Math.sin(o.yaw) * 0.12, hz = o.z - Math.sin(o.yaw) * 0.24 * d.side + Math.cos(o.yaw) * 0.12, hy = o.y + 0.86, L = d.b.key === "dog" ? 0.36 : 0.33, cx = d.b.x + Math.sin(d.b.yaw) * L, cz = d.b.z + Math.cos(d.b.yaw) * L, cy = d.b.y + 0.5;
        for (let i = 0; i < 5; i++) { const f = i / 4; a.setXYZ(i, hx + (cx - hx) * f, hy + (cy - hy) * f - Math.sin(f * Math.PI) * 0.16, hz + (cz - hz) * f); } a.needsUpdate = true;
      }
    }
    // ---- cats: they sit, they watch, they leave
    for (const c of this.cats) {
      if (!c.b.on) continue; const n = Math.hypot(c.b.x - me.x, c.b.z - me.z); c.t -= dt;
      if (c.state !== "bolt" && n < (me.car ? 7 : me.v > 2.4 ? 4.5 : 0.7)) { c.state = "bolt"; c.t = 2.5; c.yaw = Math.atan2(c.b.x - me.x, c.b.z - me.z); if (Math.random() < 0.6) sfx.meow(c.b.x, c.b.z, 1.15); }
      if (c.state === "bolt") { for (const o of [0, 0.7, -0.7, 1.5, -1.5]) if (!occAt(c.b.x + Math.sin(c.yaw + o) * 1.6, c.b.z + Math.cos(c.yaw + o) * 1.6)) { c.yaw += o; break; } c.b.go(dt, c.yaw, 5, 10); if (c.t < 0) { c.state = "sit"; c.t = 8; } }
      else if (c.state === "walk") { if (occAt(c.b.x + Math.sin(c.yaw), c.b.z + Math.cos(c.yaw))) c.yaw += 1.6; c.b.go(dt, c.yaw, 0.65); if (c.t < 0) { c.state = "sit"; c.t = 5 + Math.random() * 14; } }
      else { c.b.go(dt, n < 9 ? Math.atan2(me.x - c.b.x, me.z - c.b.z) : c.b.yaw, 0, 2.5); if (c.t < 0) { if (n < 14 && Math.random() < 0.5) sfx.meow(c.b.x, c.b.z, 0.95 + Math.random() * 0.15); c.state = "walk"; c.t = 2 + Math.random() * 4; c.yaw = Math.random() * 6.283; } }
      c.b.draw(dt, dist(c.b));
    }
    // ---- on the wing
    let k = 0; const base = Math.max(8, groundAt(fx, fz)), col = this.mesh.instanceColor!;
    if ((this.gullT -= dt) < 0) { this.gullT = 9 + Math.random() * 20; const g = this.fly.find((f) => f.gull && Math.hypot(f.x - fx, f.z - fz) < 120); if (g && low) sfx.gull(g.x, g.z); }
    for (let i = this.fly.length - 1; i >= 0; i--) {
      const f = this.fly[i]; f.t += dt; let bank = 0, pitch = 0, yaw: number, amp: number;
      if (f.gull) { // wide lazy circles, a few beats now and then
        if (!low) continue; if (Math.hypot(f.cx - fx, f.cz - fz) > 190) { const a = Math.random() * 6.283, r = Math.random() * 110; f.cx = fx + Math.cos(a) * r; f.cz = fz + Math.sin(a) * r; f.y = base + 14 + Math.random() * 34; }
        f.a += f.w / f.r * dt; f.cx += 0.8 * dt; f.x = f.cx + Math.cos(f.a) * f.r; f.z = f.cz + Math.sin(f.a) * f.r; const up = groundAt(f.x, f.z) + 17; if (f.y < up) f.y += dt * 3; f.y += Math.sin(f.t * 0.5) * 0.5 * dt;
        yaw = Math.atan2(-Math.sin(f.a) * f.w, Math.cos(f.a) * f.w); bank = Math.sign(f.w) * 0.32; const beat = (f.t * 0.13 + f.r) % 1 < 0.28; amp = beat ? 0.75 : 0.1; f.flap += dt * (beat ? 13 : 1.5);
      } else {
        if (f.t < 0) amp = 0.4; else { const v = Math.hypot(f.vx, f.vz), a = Math.atan2(f.vx, f.vz) + f.a * dt * (f.t > 1.5 ? 1 : 0.3), nv = Math.min(11, v + dt * 5); f.vx = Math.sin(a) * nv; f.vz = Math.cos(a) * nv; f.vy += (Math.max(0.2, 3.4 - f.t * 0.45) - f.vy) * dt; if (occAt(f.x + f.vx * 0.8, f.z + f.vz * 0.8)) f.vy = Math.max(f.vy, 7); f.x += f.vx * dt; f.y += f.vy * dt; f.z += f.vz * dt; amp = f.t > 4 && (f.t % 2.3) > 1.5 ? 0.15 : 1.05; }
        yaw = Math.atan2(f.vx, f.vz); pitch = -0.25 * Math.min(1, f.vy / 4); bank = -f.a * 0.5; f.flap += dt * 34; if (f.t > 11 || Math.hypot(f.x - fx, f.z - fz) > 170) { this.fly.splice(i, 1); if (f.home) f.home.live = f.home.live && f.home.birds.some((q) => q.b.on); continue; }
      }
      this.q.setFromEuler(this.e.set(pitch, yaw, bank)); this.mesh.setMatrixAt(k, this.m.compose(this.p.set(f.x, f.y, f.z), this.q, this.s.setScalar(f.scale))); this.flap.setXY(k, f.flap, amp); if (f.gull) col.setXYZ(k, 0.86, 0.88, 0.9); else col.setXYZ(k, 0.2, 0.22, 0.27); if (++k >= this.mesh.instanceMatrix.count) break;
    }
    this.mesh.count = k; this.mesh.instanceMatrix.needsUpdate = true; this.flap.needsUpdate = true; col.needsUpdate = true;
  }
}
