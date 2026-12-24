// The tsunami at work. world/ruin.ts says what gives way and when; this is seeing it happen: walls coming down in a
// cloud of dust, planks, doors, crates and trunks riding the current, cars thrown about, and when the sea has gone the
// mud and the heaps it leaves behind, until the crews have been and the city stands again.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { preset } from "../core/settings";
import type { Building } from "../world/cityGen";
import { allBuildings } from "../world/cityGen";
import { heightAt } from "../world/heightmap";
import { stone } from "../world/materials";
import { collapsed, felled, peak, ruin, since, stain, swept } from "../world/ruin";
import { seaAt, tsunami } from "../world/sea";
import type { StreetLife } from "../world/rua";
import type { Car } from "../vehicles/car";
import type { Game } from "./game";
import type { Fx } from "./fx";
import { sfx } from "./audio";

type Flow = (x: number, z: number, o: { x: number; z: number }) => { x: number; z: number };
interface Deps { game: Game; fx: Fx; life: StreetLife; cars: () => Car[]; flow: Flow; you: THREE.Vector3; notify: (h: string, s?: number) => void; shake: (k: number) => void; /** takes away the wrecks lying where the water was */ tow: (at: (x: number, z: number) => boolean) => void }
interface Bit { k: number; x: number; y: number; z: number; vx: number; vz: number; vy: number; yaw: number; tilt: number; roll: number; spin: number; s: number; on: boolean; lie: number }

const q = preset().quality, MANY = q === "high" ? 330 : q === "medium" ? 200 : 66, HEAPS = q === "low" ? 40 : 110, REACH = q === "low" ? 48 : 66;
const rnd = (() => { let s = 7; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; })();
const paint = (g: THREE.BufferGeometry, c: number, j = 0.12) => { g = g.index ? g.toNonIndexed() : g; g.deleteAttribute("uv"); const n = g.attributes.position.count, k = new THREE.Color(c).multiplyScalar(1 - j + rnd() * 2 * j), a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([k.r, k.g, k.b], i * 3); g.setAttribute("color", new THREE.BufferAttribute(a, 3)); return g; };
const box = (w: number, h: number, d: number, x: number, y: number, z: number, c: number, a = 0, b = 0, e = 0) => paint(new THREE.BoxGeometry(w, h, d).rotateX(a).rotateZ(e).rotateY(b).translate(x, y, z), c);

/** what a house leaves: stumps of wall round a mound of plaster, brick, tiles and beams; one unit square, heights in metres */
function heap() {
  const P: THREE.BufferGeometry[] = [], side = [[0, 1], [0, -1], [1, 0], [-1, 0]];
  for (const [i, [sx, sz]] of side.entries()) { let h = 0.6 + rnd() * 1.8; for (let k = 0; k < 12; k++) { const h0 = h; h = Math.max(0.1, Math.min(2.7, h + (rnd() - 0.53) * 1.3)); if (i === 1 && k > 3 && k < 8) h *= 0.3; const u = (k - 5.5) / 12, w = 1 / 12, g = new THREE.BoxGeometry(sx ? 0.036 : w, 1, sx ? w : 0.036), A = g.attributes.position; for (let v = 0; v < A.count; v++) { const e = (sx ? A.getZ(v) : A.getX(v)) > 0; A.setXYZ(v, A.getX(v) + (sx ? sx * 0.482 : u), A.getY(v) > 0 ? (e ? h : h0) + (((sx ? A.getX(v) * sx : A.getZ(v) * sz) > 0) ? 0 : -0.12) : -0.6, A.getZ(v) + (sx ? u : sz * 0.482)); } g.computeVertexNormals(); P.push(paint(g, 0xffffff, 0.05)); } }
  const m = new THREE.PlaneGeometry(0.96, 0.96, 9, 9).rotateX(-Math.PI / 2), A = m.attributes.position; for (let i = 0; i < A.count; i++) { const x = A.getX(i), z = A.getZ(i), r = Math.max(Math.abs(x), Math.abs(z)) * 2; A.setXYZ(i, x + (rnd() - 0.5) * 0.05, (1 - r * r) * 1.15 + rnd() * 0.42 * (1.1 - r) + 0.12, z + (rnd() - 0.5) * 0.05); }
  const flat = m.toNonIndexed(); flat.computeVertexNormals(); P.push(paint(flat, 0x8d7c68));
  const at = () => { const x = (rnd() - 0.5) * 1.02, z = (rnd() - 0.5) * 1.02, r = Math.max(Math.abs(x), Math.abs(z)) * 2; return [x, Math.max(0.05, (1 - r * r) * 1.25 + 0.15), z]; };
  for (let i = 0; i < 46; i++) { const [x, y, z] = at(), s = 0.02 + rnd() ** 2 * 0.075; P.push(box(s * (1 + rnd()), 0.16 + rnd() * 0.42, s * (0.7 + rnd()), x, y, z, [0xd9cdb8, 0xb5a892, 0x9c5a3c, 0xa8603e, 0x8a8378][i % 5], rnd() * 0.9, rnd() * 6, rnd() * 0.9)); }
  for (let i = 0; i < 9; i++) { const [x, y, z] = at(); P.push(box(0.014, 0.16, 0.24 + rnd() * 0.22, x * 0.75, y + 0.32, z * 0.75, 0x5b4128, (rnd() - 0.5) * 1.5, rnd() * 6, 0)); }
  for (let i = 0; i < 5; i++) { const [x, y, z] = at(); P.push(box(0.17, 0.09, 0.13, x * 0.8, y + 0.2, z * 0.8, 0xa04e2c, (rnd() - 0.5) * 1.1, rnd() * 6, (rnd() - 0.5) * 0.9)); }
  return mergeGeometries(P)!;
}
/** things that ride the water: [shape, how high it floats, most of them] */
function bits(): [THREE.BufferGeometry, number][] {
  const wood = 0x8a6a45, pallet: THREE.BufferGeometry[] = []; for (let i = 0; i < 5; i++) pallet.push(box(1.2, 0.025, 0.13, 0, 0.12, -0.33 + i * 0.165, 0xa58a62)); for (const x of [-0.52, 0, 0.52]) pallet.push(box(0.1, 0.1, 0.8, x, 0.05, 0, 0x8d7450));
  const trunk = [paint(new THREE.CylinderGeometry(0.13, 0.2, 4.2, 7).rotateZ(Math.PI / 2), 0x4b3a2a)]; for (let i = 0; i < 6; i++) trunk.push(paint(new THREE.CylinderGeometry(0.02, 0.06, 1 + rnd(), 5).translate(0, 0.55, 0).rotateX(rnd() * 6).rotateZ((rnd() - 0.5) * 0.9).translate(-1.7 + i * 0.68, 0, 0), 0x3f3022));
  const crate: THREE.BufferGeometry[] = []; for (const y of [0.05, 0.19, 0.33]) for (const [w, d, x, z] of [[0.6, 0.02, 0, 0.2], [0.6, 0.02, 0, -0.2], [0.02, 0.4, 0.29, 0], [0.02, 0.4, -0.29, 0]]) crate.push(box(w, 0.09, d, x, y, z, 0xb08d5c)); crate.push(box(0.58, 0.02, 0.38, 0, 0.02, 0, 0x8d7450));
  const door = [box(0.86, 0.05, 2.05, 0, 0, 0, 0xffffff, 0)]; for (const z of [-0.6, 0.35]) for (const x of [-0.2, 0.2]) door.push(box(0.28, 0.02, z < 0 ? 0.55 : 0.95, x, 0.03, z, 0xd8d8d8)); door.push(box(0.04, 0.05, 0.12, 0.36, 0.05, 0, 0x30302c));
  const slab = [box(1.3, 0.16, 0.9, 0, 0, 0, 0xcfc2ab), box(0.7, 0.17, 0.6, 0.55, 0.01, 0.35, 0xb8ab95, 0, 0.6), box(0.5, 0.1, 0.4, -0.6, 0, -0.35, 0x9c5a3c, 0, 0.3)];
  const planks = [box(2.4, 0.035, 0.17, 0, 0, 0, wood), box(1.7, 0.035, 0.15, 0.2, 0.03, 0.2, 0x9b7b55, 0, 0.3), box(1.3, 0.035, 0.15, -0.3, 0.05, -0.12, 0x6f5538, 0, -0.5)];
  return [[mergeGeometries(planks)!, 0.03], [mergeGeometries(door)!, 0.02], [mergeGeometries(pallet)!, -0.04], [mergeGeometries(trunk)!, -0.03], [mergeGeometries(crate)!, -0.12], [mergeGeometries(slab)!, -9]]; // (stone doesn't float: it only lies about afterwards)
}

const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), T = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), X = new THREE.Vector3(1, 0, 0), E = new THREE.Euler(), C = new THREE.Color(), DUST = new THREE.Color(0.52, 0.47, 0.4), BROWN = new THREE.Color(0.36, 0.28, 0.2), CHUNK = new THREE.Color(0.55, 0.47, 0.38);
const DOORS = [0x27543a, 0x7a2a20, 0x2c4a6b, 0x6b4a2c, 0xd8d2c2], FALL = 2.7;

export class Wreckage {
  private heaps: THREE.InstancedMesh | null = null; private junk: { m: THREE.InstancedMesh; rise: number }[] = []; private bits: Bit[] = [];
  private down = new Set<Building>(); private going: { b: Building; t: number; ax: THREE.Vector3; m: THREE.InstancedMesh; r: THREE.InstancedMesh | null; dust: number }[] = [];
  private tick = 0; private slow = 0; private over = -1; private far = new THREE.Vector2(1e9, 0); private hit = new WeakSet<Car>(); private grime = 0; private fallen = 0;
  constructor(private d: Deps) {}

  /** the ground shakes: from here on it counts */
  begin() { if (ruin.on) this.repair(); ruin.on = true; ruin.t = 0; ruin.v++; this.over = -1; this.grime = 1; this.build(); }
  /** the water has gone; what it did stays until the crews are done. What did it do? */
  end(hours: number) {
    if (!ruin.on) return; ruin.t = 1e6; ruin.v++; this.over = hours; this.settle();
    let n = 0; for (const b of allBuildings) if (collapsed(b) > 0) n++; return n;
  }
  private build() {
    const sc = this.d.game.scene, cast = q !== "low"; if (this.heaps) return;
    const mk = (g: THREE.BufferGeometry, m: THREE.Material, n: number) => { const I = new THREE.InstancedMesh(g, m, n); I.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3); I.count = 0; I.frustumCulled = false; I.castShadow = cast; I.receiveShadow = true; sc.add(I); return I; };
    this.heaps = mk(heap(), stone(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), 0.5), HEAPS);
    const w = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }); w.defines = { ...w.defines, NOMUD: "" }; this.junk = bits().map(([g, rise]) => ({ m: mk(g, w, Math.ceil(MANY / 3)), rise }));
    this.bits = Array.from({ length: MANY }, (_, i) => ({ k: i % 6, x: 0, y: -500, z: 0, vx: 0, vz: 0, vy: 0, yaw: Math.random() * 6.28, tilt: 0, roll: 0, spin: (Math.random() - 0.5) * 0.7, s: 0.8 + Math.random() * 0.5, on: false, lie: 0 }));
  }

  /** everything standing again */
  repair() {
    if (!ruin.on) return; const G = this.d.game; this.d.tow((x, z) => swept(x, z, 0.2)); ruin.on = false; ruin.t = -1; ruin.v++; this.over = -1; stain(0, 0, 0); this.down.clear(); this.fallen = 0;
    for (const g of this.going.splice(0)) this.clear(g); if (this.heaps) { G.scene.remove(this.heaps); this.heaps.geometry.dispose(); this.heaps.dispose(); this.heaps = null; } for (const j of this.junk) { G.scene.remove(j.m); j.m.geometry.dispose(); j.m.dispose(); } this.junk = []; this.bits = [];
    G.chunks.renew(); G.city.facades.again();
  }
  private clear(g: { m: THREE.InstancedMesh; r: THREE.InstancedMesh | null }) { for (const m of [g.m, g.r]) if (m) { this.d.game.scene.remove(m); m.geometry.dispose(); m.dispose(); } }

  update(dt: number, hours: number) {
    if (!ruin.on) return; const D = this.d, y = D.you, wet = tsunami.t >= 0; if (wet) ruin.t = tsunami.t;
    else if (this.over >= 0) { // half a day of clearing up, longer if you're standing in it
      const h = hours - this.over; this.grime = Math.max(0.35, 1 - h * 0.05); if (h < -1 || h > (swept(y.x, y.z, 0.2) ? 22 : 11)) { this.repair(); D.notify("The crews have cleared the waterfront. <b>The city is open again</b>", 6); return; }
    }
    if ((this.tick -= dt) < 0) { this.tick = 0.25; this.look(y); stain(y.x, y.z, this.grime); }
    this.fall(dt); this.drift(dt, y, wet); if (wet) this.carry(dt);
  }

  /** what has just given way round here */
  private look(y: THREE.Vector3) {
    const D = this.d, moved = Math.hypot(y.x - this.far.x, y.z - this.far.y) > 60; let more = false;
    for (const c of D.game.city.around) for (const b of c.buildings) {
      if (this.down.has(b) || Math.abs(b.x - y.x) > 420 || Math.abs(b.z - y.z) > 420) continue; const t = collapsed(b); if (t <= 0) continue;
      this.down.add(b); more = true; this.fallen++; const d = Math.hypot(b.x - y.x, b.z - y.z);
      if (t < 4 && d < 260 && this.going.length < (q === "low" ? 2 : 6)) this.topple(b, d); D.game.city.drop(b); D.game.models.drop(b); D.game.chunks.drop(b);
    }
    const s = since(y.x, y.z), busy = tsunami.t >= 0 && s > -20 && s < 90; if ((this.slow -= 0.25) < 0 && (busy || more)) { this.slow = q === "low" ? 3 : 1.6; ruin.v++; D.game.city.refresh(); for (const l of D.game.city.posts) if (Math.abs(l.x - y.x) < 90 && Math.abs(l.z - y.z) < 90 && felled(l.x, l.z, 0.35) > 0.4) D.game.chunks.drop(l); }
    if (more || moved) { this.far.set(y.x, y.z); this.stack(y); }
  }
  private stack(y: THREE.Vector3) {
    if (!this.heaps) return; const L: [number, Building][] = []; for (const c of this.d.game.city.around) for (const b of c.buildings) if (this.down.has(b) || collapsed(b) > 0) { this.down.add(b); L.push([Math.hypot(b.x - y.x, b.z - y.z), b]); }
    L.sort((a, b) => a[0] - b[0]); let n = 0; for (const [, b] of L) { if (n >= HEAPS) break; const k = Math.min(1.9, 0.75 + b.h * 0.07); this.heaps.setMatrixAt(n, M.compose(P.set(b.x, heightAt(b.x, b.z) - 0.1, b.z), Q.setFromAxisAngle(Y, b.rot + (b.seed * 7 % 1 > 0.5 ? Math.PI : 0)), S.set(b.w, k, b.d))); this.heaps.setColorAt(n++, C.set(b.tint ?? b.color).lerp(DUST, 0.35)); }
    this.heaps.count = n; this.heaps.instanceMatrix.needsUpdate = true; this.heaps.instanceColor!.needsUpdate = true;
  }

  private topple(b: Building, d: number) {
    const D = this.d, sc = D.game.scene, c = D.game.city, mk = (src: THREE.InstancedMesh, col: number) => { const g = src.geometry.clone(); if (g.attributes.aStyle) g.setAttribute("aStyle", new THREE.InstancedBufferAttribute(new Float32Array([b.style, b.seed]), 2)); const m = new THREE.InstancedMesh(g, src.material, 1); m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(3), 3); m.setColorAt(0, C.set(col)); m.frustumCulled = false; m.castShadow = q !== "low"; sc.add(m); return m; };
    const f = D.flow(b.x, b.z, { x: 0, z: 0 }), l = Math.hypot(f.x, f.z) || 1, g = { b, t: 0, ax: new THREE.Vector3(f.z / l, 0, -f.x / l), m: mk(c.near.mesh, b.color), r: b.roof ? mk(c.roofs.mesh, b.roofColor) : null, dust: 0 };
    if (!f.x && !f.z) g.ax.set(1, 0, 0); this.going.push(g); this.pose(g); if (d < 200) { sfx.crash(24, b.x, b.z); sfx.thunder(Math.min(1, 0.35 + d / 250)); if (d < 90) D.shake(0.6 * (1 - d / 90)); }
  }
  private pose(g: (typeof this.going)[number]) {
    const b = g.b, k = Math.min(1, g.t / FALL), drop = b.h * k * k * 0.98, lean = 0.3 * k * k + 0.02 * Math.sin(g.t * 31) * (1 - k); T.setFromAxisAngle(g.ax, lean); Q.setFromAxisAngle(Y, b.rot).premultiply(T);
    P.set(b.x, b.y0 - drop, b.z); g.m.setMatrixAt(0, M.compose(P, Q, S.set(b.w * (1 - 0.06 * k), b.h, b.d * (1 - 0.06 * k)))); g.m.instanceMatrix.needsUpdate = true;
    if (g.r) { P.set(0, b.h, 0).applyQuaternion(T); P.x += b.x; P.y += b.y0 - drop; P.z += b.z; g.r.setMatrixAt(0, M.compose(P, Q, S.set(b.w + 0.7, Math.min(b.w, b.d) * 0.32 * (1 - 0.6 * k), b.d + 0.7))); g.r.instanceMatrix.needsUpdate = true; }
  }
  private fall(dt: number) {
    const fx = this.d.fx.solid, R = Math.random, more = q === "low" ? 0.35 : 1;
    for (let i = this.going.length - 1; i >= 0; i--) {
      const g = this.going[i], b = g.b; g.t += dt; this.pose(g); const c = Math.cos(b.rot), s = Math.sin(b.rot), base = Math.max(heightAt(b.x, b.z), tsunami.t >= 0 ? seaAt(b.x, b.z).y : -9);
      if (g.t < FALL + 0.8) for (g.dust += dt * 46 * more; g.dust > 1; g.dust--) { // dust rolling off the walls, chunks and spray where they go in
        const a = R() * 4 | 0, u = R() - 0.5, lx = (a < 2 ? (a ? 0.52 : -0.52) : u) * b.w, lz = (a < 2 ? u : a === 2 ? 0.52 : -0.52) * b.d, x = b.x + lx * c + lz * s, z = b.z - lx * s + lz * c, ox = (x - b.x) * 0.35, oz = (z - b.z) * 0.35, top = Math.max(0.5, b.h * (1 - (g.t / FALL) ** 2));
        fx.emit(x, base + R() * top, z, ox + R() - 0.5, 0.5 + R() * 2, oz + R() - 0.5, 3 + R() * 3, 1.6 + R() * 2, DUST, 0.5, 1.5);
        if (R() < 0.5) fx.emit(x, base + R() * top, z, ox * 2.2, 2 + R() * 5, oz * 2.2, 1.6, 0.14 + R() * 0.3, CHUNK, 1, 0, 15); if (R() < 0.4) fx.emit(x, base, z, ox * 1.4, 3 + R() * 5, oz * 1.4, 1.1, 0.7 + R(), BROWN, 0.7, 1.2, 9);
      }
      if (g.t > FALL + 0.9) { this.clear(g); this.going.splice(i, 1); }
    }
  }

  // ---- what floats ----
  private inside(x: number, z: number) { for (const b of this.d.game.city.facades.around) { const dx = x - b.x, dz = z - b.z; if (dx * dx + dz * dz > 1600) continue; const c = Math.cos(b.rot), s = Math.sin(b.rot); if (Math.abs(dx * c - dz * s) < b.w / 2 + 0.4 && Math.abs(dx * s + dz * c) < b.d / 2 + 0.4) return b; } return null; }
  private place(b: Bit, y: THREE.Vector3, any: boolean) {
    for (let k = 0; k < 5; k++) { const a = Math.random() * 6.283, r = any ? 3 + Math.random() ** 0.7 * (REACH - 5) : REACH * (0.72 + Math.random() * 0.26), x = y.x + Math.cos(a) * r, z = y.z + Math.sin(a) * r, g = heightAt(x, z); if (g < -0.4 || !swept(x, z, 0.5) || this.inside(x, z)) continue;
      b.x = x; b.z = z; b.y = g; b.vx = b.vz = b.vy = 0; b.on = true; b.lie = 0; b.tilt = (Math.random() - 0.5) * 0.5; b.roll = (Math.random() - 0.5) * 0.5; return; }
    b.on = false;
  }
  private settle() { for (const b of this.bits) if (b.k === 5) b.on = false; }
  private fresh = 1e9; private sp = new THREE.Vector2(1e9, 0);
  private drift(dt: number, y: THREE.Vector3, wet: boolean) {
    const n = this.junk.map(() => 0), f = { x: 0, z: 0 }, jump = Math.hypot(y.x - this.sp.x, y.z - this.sp.y) > 60; this.sp.set(y.x, y.z); if (jump) for (const b of this.bits) b.on = false;
    let quota = 6; for (const b of this.bits) {
      const j = this.junk[b.k], d = Math.hypot(b.x - y.x, b.z - y.z); if (b.on && d > REACH + 5) b.on = false;
      const dry = !wet || peak(y.x, y.z, 0) < 0.1; if (!b.on && (jump || quota > 0)) { quota--; if (b.k !== 5 || dry || since(y.x, y.z) > 150) this.place(b, y, jump); } if (!b.on) continue;
      const g = heightAt(b.x, b.z), w = wet && b.k !== 5 ? seaAt(b.x, b.z) : null, dep = w ? w.y - g : 0;
      if (w && dep > 0.18) {
        this.d.flow(b.x, b.z, f); const k = Math.min(1, dt * 1.7); b.vx += (f.x * (0.85 + b.s * 0.15) - b.vx) * k; b.vz += (f.z * (0.85 + b.s * 0.15) - b.vz) * k;
        const nx = b.x + b.vx * dt, nz = b.z + b.vz * dt, wall = this.inside(nx, nz); if (wall) { const ox = b.x - wall.x, oz = b.z - wall.z, l = Math.hypot(ox, oz) || 1, tx = -oz / l, tz = ox / l, v = b.vx * tx + b.vz * tz; b.vx = tx * v + ox / l * 0.7; b.vz = tz * v + oz / l * 0.7; b.spin = -b.spin; b.x += b.vx * dt; b.z += b.vz * dt; } else { b.x = nx; b.z = nz; }
        const rough = Math.min(1, Math.hypot(f.x, f.z) / 7), t = ruin.t; b.yaw += b.spin * (0.3 + rough * 1.6) * dt; b.tilt += (Math.sin(t * 1.7 + b.x * 0.5) * (0.08 + 0.35 * rough) - b.tilt) * k; b.roll += (Math.sin(t * 1.3 + b.z * 0.5) * (0.08 + 0.35 * rough) - b.roll) * k; b.vy = 0; b.y += (w.y + j.rise * b.s - b.y) * Math.min(1, dt * 7); b.lie = 0;
      } else { if (b.lie < 1) { b.lie = Math.min(1, b.lie + dt); const e = Math.exp(-dt * 5); b.vx *= e; b.vz *= e; b.x += b.vx * dt; b.z += b.vz * dt; } const u = g + 0.05 + 0.18 * b.s * (b.k === 3 ? 1 : Math.abs(b.tilt) + Math.abs(b.roll)); b.y += (u - b.y) * Math.min(1, dt * 6); }
      const i = n[b.k]; if (i >= j.m.instanceMatrix.count) continue; n[b.k]++; j.m.setMatrixAt(i, M.compose(P.set(b.x, b.y, b.z), Q.setFromEuler(E.set(b.tilt, b.yaw, b.roll, "YXZ")), S.setScalar(b.s))); j.m.setColorAt(i, b.k === 1 ? C.set(DOORS[Math.floor(b.s * 97) % 5]) : C.setScalar(0.75 + (b.s * 13 % 1) * 0.4));
    }
    this.junk.forEach((j, i) => { j.m.count = n[i]; j.m.instanceMatrix.needsUpdate = true; j.m.instanceColor!.needsUpdate = true; });
  }
  /** tables, bins, scooters and cars: the real bodies near you */
  private carry(dt: number) {
    const f = { x: 0, z: 0 };
    for (const b of this.d.life.loose()) { const p = b.translation(), g = heightAt(p.x, p.z); if (g > 11 || since(p.x, p.z) < 0) continue; const w = seaAt(p.x, p.z).y, dep = w - Math.max(g, 0); if (dep < 0.15) continue;
      this.d.flow(p.x, p.z, f); const m = b.mass(), v = b.linvel(), k = Math.min(1, dt * 2.4), sub = Math.max(0, Math.min(1, w - p.y + 0.2)); if (Math.hypot(p.x - this.d.you.x, p.z - this.d.you.z) > 70) continue; b.applyImpulse({ x: (f.x - v.x) * m * k, y: (9.81 * 1.12 * sub * dt - v.y * Math.min(1, dt * 2.5) * sub) * m, z: (f.z - v.z) * m * k }, true); const a = b.angvel(); if (Math.hypot(a.x, a.y, a.z) < 1.5) b.applyTorqueImpulse({ x: Math.sin(p.z * 3 + ruin.t) * m * dt * 0.5, y: Math.sin(p.x * 2) * m * dt * 0.4, z: Math.cos(p.x * 3 + ruin.t) * m * dt * 0.5 }, true); }
    // the front itself stoves cars in, and they go on knocking into things
    for (const c of this.d.cars()) { if (this.hit.has(c)) continue; const p = c.body.translation(), s = since(p.x, p.z); if (s < 0 || s > 60 || peak(p.x, p.z) < 0.9) continue; this.hit.add(c); c.impactExternal(9 + Math.random() * 9, false); sfx.crash(14, p.x, p.z); }
  }
}
