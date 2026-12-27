import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { model } from '../assets';
import { Blob } from '../render/blob';
import type { Collider, Hit, RayHit } from '../sim/collider';
import type { MeshWorld } from '../sim/meshworld';
import { sized } from '../sim/scale';

type R = typeof RAPIER;
let lib: Promise<R> | null = null;
const rapier = () => (lib ||= import('@dimforge/rapier3d-compat').then(async m => { const r = ((m as any).default || m) as R; await r.init(); return r; }).catch(e => { lib = null; throw e; }));

interface Kind { label: string; model: string; /** longest side, for someone of size 1 */ len: number; ball?: boolean; drive?: { speed: number; push: number } }
export const TOYS: Record<string, Kind> = {
  buggy: { label: 'Buggy', model: 'toy-buggy', len: 3.4, drive: { speed: 11, push: 13 } },
  muscle: { label: 'Muscle car', model: 'toy-muscle', len: 3.9, drive: { speed: 15, push: 15 } },
  board: { label: 'Skateboard', model: 'toy-board', len: 2.2, drive: { speed: 9, push: 9 } },
  ball: { label: 'Football', model: 'toy-ball', len: 0.7, ball: true },
  rocket: { label: 'Rocket', model: 'toy-rocket', len: 1.7 },
  train: { label: 'Train', model: 'train', len: 2.6 },
  duck: { label: 'Duck', model: 'duck', len: 0.8 },
  block: { label: 'Block', model: 'blocks', len: 0.65 },
};
export const LIMIT = 12, ALL = 40;

/** what's needed to put a toy in someone else's room */
export interface ToyInfo { id: string; m: string; k: number; by: string; /** which letter, for blocks */ v: number }
/** where a toy is now; n goes up each time someone new takes charge of it, and the highest n is right */
export interface ToyState { id: string; n: number; p: number[]; q: number[]; v: number[]; w: number[]; /** steering */ s: number; /** held or driven */ u: number }

export interface Toy extends ToyInfo {
  group: THREE.Group; body: RAPIER.RigidBody; col: RAPIER.Collider; size: THREE.Vector3; radius: number; blob: Blob;
  wheels: { o: THREE.Object3D; at: THREE.Vector3; r: number; front: boolean }[]; car: RAPIER.DynamicRayCastVehicleController | null; roll: number; steer: number;
  owner: string; n: number; busy: boolean; goal: ToyState | null; age: number; quiet: number; sent: number;
  hold: { p: THREE.Vector3; q: THREE.Quaternion } | null; go: { x: number; y: number } | null; flipped: number;
}
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion(), _p = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);

/** a model as a toy: longest side 1, standing at the origin; its wheels turn */
async function shape(k: Kind, v: number): Promise<{ look: THREE.Group; wheels: { o: THREE.Object3D; at: THREE.Vector3; r: number }[]; pts: Float32Array; size: THREE.Vector3 }> {
  const src = (await model(k.model)).clone(true); let pick: THREE.Object3D = src;
  if (k.model === 'blocks') { const all: THREE.Object3D[] = []; src.traverse(o => { if (/^[A-Z]$/.test(o.name)) all.push(o); }); pick = all[v % all.length] || src; pick.removeFromParent(); }
  const look = new THREE.Group(), fit = new THREE.Group(); fit.add(pick); look.add(fit); look.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(pick, true), size = box.getSize(new THREE.Vector3()), s = 1 / Math.max(size.x, size.y, size.z), c = box.getCenter(new THREE.Vector3());
  fit.scale.setScalar(s); fit.position.set(-c.x * s, -box.min.y * s, -c.z * s); look.updateMatrixWorld(true); size.multiplyScalar(s);
  const wheels: { o: THREE.Object3D; at: THREE.Vector3; r: number }[] = [], found: THREE.Object3D[] = [], pts: number[] = [];
  pick.traverse(o => { if (/^w[0-3]$/.test(o.name)) found.push(o); });
  for (const w of found.sort((a, b) => a.name.localeCompare(b.name))) { const b = new THREE.Box3().setFromObject(w, true), at = b.getCenter(new THREE.Vector3()), o = new THREE.Group(); o.position.copy(at); look.add(o); o.updateMatrixWorld(true); o.attach(w); wheels.push({ o, at, r: (b.max.y - b.min.y) / 2 }); }
  fit.traverse((m: any) => { if (!m.isMesh) return; const P = m.geometry.getAttribute('position'), step = Math.max(1, Math.floor(P.count / 500)); for (let i = 0; i < P.count; i += step) { _v.fromBufferAttribute(P, i).applyMatrix4(m.matrixWorld); pts.push(_v.x, _v.y, _v.z); } });
  look.traverse((m: any) => { m.frustumCulled = true; });
  return { look, wheels, pts: new Float32Array(pts), size };
}

export class Toys implements Collider {
  all = new Map<string, Toy>(); me = 'me';
  /** the player's size: toys that are small for them don't block the way */
  size = 1; /** toys the player is holding or driving, which never block them */
  mine = new Set<Toy>();
  onAdd: (t: ToyInfo, s: ToyState) => void = () => {}; onStates: (s: ToyState[]) => void = () => {}; onRemove: (ids: string[]) => void = () => {}; onHit: (p: THREE.Vector3, v: number) => void = () => {};
  /** the toy the last ray hit, if it did */
  lastHit: Toy | null = null;
  private R: R | null = null; private world: RAPIER.World | null = null; private room: MeshWorld; private group = new THREE.Group(); private sendT = 0; private dead = false; private coming = new Map<string, { info: ToyInfo; owner: string; s: ToyState | null }>(); private ready: Promise<void> | null = null;

  constructor(room: MeshWorld, private floor: number, private home: THREE.Vector3, scene: THREE.Object3D) { this.room = room; scene.add(this.group); }

  /** the physics is only loaded when the first toy comes out */
  private open() {
    return (this.ready ||= rapier().then(R => {
      if (this.dead) return; this.R = R; const w = (this.world = new R.World({ x: 0, y: -9.8, z: 0 })); w.lengthUnit = 0.3;
      const g = this.room.geometry, P = g.getAttribute('position').array as Float32Array, I = g.index ? new Uint32Array(g.index.array) : Uint32Array.from({ length: P.length / 3 }, (_, i) => i);
      w.createCollider(R.ColliderDesc.trimesh(new Float32Array(P), I, R.TriMeshFlags.FIX_INTERNAL_EDGES_TWO_SIDED).setFriction(0.9));
      const b = this.room.bounds, c = b.getCenter(new THREE.Vector3()); // a thick floor, so nothing can be pushed through it
      w.createCollider(R.ColliderDesc.cuboid(b.max.x - b.min.x, 4, b.max.z - b.min.z).setTranslation(c.x, this.floor - 4, c.z).setFriction(0.9));
    }).catch(e => { this.ready = null; throw e; }));
  }

  count(by = this.me) { return [...this.all.values(), ...[...this.coming.values()].map(c => c.info)].filter(t => t.by === by).length; }
  /** put a new toy down; returns why not, or null */
  async spawn(m: string, p: THREE.Vector3, yaw: number, k: number): Promise<string | null> {
    if (this.count() >= LIMIT || this.all.size + this.coming.size >= ALL) return "That's a lot of toys. Clean up first.";
    const info: ToyInfo = { id: Math.random().toString(36).slice(2, 10), m, k, by: this.me, v: Math.floor(Math.random() * 26) };
    _q.setFromAxisAngle(UP, yaw); const s: ToyState = { id: info.id, n: 1, p: p.toArray(), q: [_q.x, _q.y, _q.z, _q.w], v: [0, 0, 0], w: [0, 0, 0], s: 0, u: 0 };
    try { await this.add(info, this.me, s); } catch (e) { console.warn('no toy', e); return "That toy didn't load. Check your internet."; }
    if (this.all.has(info.id)) this.onAdd(info, s); return null;
  }

  async add(info: ToyInfo, owner: string, s: ToyState) {
    const kind = TOYS[info.m]; if (!kind || this.all.has(info.id) || this.coming.has(info.id) || this.all.size + this.coming.size >= ALL) return;
    const wait = { info, owner, s: s as ToyState | null }; this.coming.set(info.id, wait);
    let x: Awaited<ReturnType<typeof shape>>; try { [x] = await Promise.all([shape(kind, info.v), this.open()]); } finally { this.coming.delete(info.id); }
    if (this.dead || !this.world || !wait.s) return; s = wait.s; owner = wait.owner;
    const R = this.R!, L = kind.len * info.k, z = sized(info.k), mine = owner === this.me;
    const body = this.world.createRigidBody((mine ? R.RigidBodyDesc.dynamic() : R.RigidBodyDesc.kinematicPositionBased()).setTranslation(s.p[0], s.p[1], s.p[2]).setRotation({ x: s.q[0], y: s.q[1], z: s.q[2], w: s.q[3] }).setCcdEnabled(true).setGravityScale(z.gravity).setLinearDamping(0.1).setAngularDamping(kind.ball ? 0.5 : 0.8));
    const size = x.size.clone().multiplyScalar(L), pts = x.pts.map(v => v * L);
    const desc = kind.ball ? R.ColliderDesc.ball(L / 2).setTranslation(0, L / 2, 0) : R.ColliderDesc.convexHull(pts) || R.ColliderDesc.cuboid(size.x / 2, size.y / 2, size.z / 2).setTranslation(0, size.y / 2, 0);
    const col = this.world.createCollider(desc.setDensity(1).setFriction(kind.drive ? 0.35 : 0.8).setRestitution(kind.ball ? 0.72 : 0.15), body);
    if (kind.drive) { const m = col.mass() * 1.5; body.setAdditionalMassProperties(m, { x: 0, y: size.y * 0.12, z: 0 }, { x: (m * L * L) / 14, y: (m * L * L) / 12, z: (m * L * L) / 30 }, { x: 0, y: 0, z: 0, w: 1 }, true); }
    const group = new THREE.Group(); x.look.scale.setScalar(L); group.add(x.look); this.group.add(group);
    const t: Toy = { ...info, group, body, col, size, radius: size.length() / 2, blob: new Blob(), wheels: x.wheels.map((w, i) => ({ o: w.o, at: w.at.clone(), r: w.r, front: i < 2 })), car: null, roll: 0, steer: 0, owner, n: s.n, busy: !mine && !!s.u, goal: mine ? null : s, age: 0, quiet: 0, sent: 0, hold: null, go: null, flipped: 0 };
    if (kind.drive && t.wheels.length === 4) {
      const c = (t.car = this.world.createVehicleController(body)); c.indexUpAxis = 1; c.setIndexForwardAxis = 2;
      t.wheels.forEach((w, i) => { const r = w.r * L, rest = r * 0.5, st = (22 * z.gravity) / info.k;
        c.addWheel({ x: w.at.x * L, y: w.at.y * L + rest, z: w.at.z * L }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, rest, r); c.setWheelSuspensionStiffness(i, st); c.setWheelSuspensionCompression(i, 0.8 * Math.sqrt(st)); c.setWheelSuspensionRelaxation(i, 0.9 * Math.sqrt(st)); c.setWheelMaxSuspensionTravel(i, r * 0.5); c.setWheelFrictionSlip(i, 2.2); c.setWheelMaxSuspensionForce(i, 1e6); });
    }
    this.group.add(t.blob.mesh); this.all.set(t.id, t); this.draw(t, 0);
  }

  remove(ids: string[]) { for (const id of ids) { const c = this.coming.get(id); if (c) c.s = null; const t = this.all.get(id); if (!t) continue; this.mine.delete(t); t.group.removeFromParent(); t.blob.dispose(); if (t.car) this.world!.removeVehicleController(t.car); this.world!.removeRigidBody(t.body); this.all.delete(id); } }
  /** take away every toy this player brought out */
  tidy() { const ids = [...this.all.values()].filter(t => t.by === this.me).map(t => t.id); this.remove(ids); if (ids.length) this.onRemove(ids); return ids.length; }

  // ——— who is in charge ———
  /** be the one who moves this toy; false when somebody else is holding or driving it */
  take(t: Toy): boolean {
    if (t.owner === this.me) return true; if (t.busy) return false;
    const v = t.goal?.v; t.owner = this.me; t.n++; t.goal = null; t.quiet = t.sent = 0; t.body.setBodyType(this.R!.RigidBodyType.Dynamic, true); if (v) t.body.setLinvel({ x: v[0], y: v[1], z: v[2] }, true); return true;
  }
  state(t: Toy): ToyState {
    const f = (x: number) => +x.toFixed(4), p = t.body.translation(), q = t.body.rotation(), v = t.body.linvel(), w = t.body.angvel();
    return { id: t.id, n: t.n, p: [f(p.x), f(p.y), f(p.z)], q: [f(q.x), f(q.y), f(q.z), f(q.w)], v: [f(v.x), f(v.y), f(v.z)], w: [f(w.x), f(w.y), f(w.z)], s: +t.steer.toFixed(2), u: t.hold || t.go ? 1 : 0 };
  }
  /** news from another player */
  hear(s: ToyState, from: string) {
    const c = this.coming.get(s.id); if (c?.s && s.n >= c.s.n) { c.s = s; c.owner = from; }
    const t = this.all.get(s.id); if (!t || s.n < t.n || (s.n === t.n && t.owner !== from && from > t.owner)) return;
    if (t.owner === this.me) { t.body.setBodyType(this.R!.RigidBodyType.KinematicPositionBased, true); t.hold = null; t.go = null; this.mine.delete(t); }
    t.owner = from; t.n = s.n; t.goal = s; t.age = 0; t.busy = !!s.u;
  }
  /** this player is known by another name now (they went online) */
  rename(id: string) { for (const t of [...this.all.values(), ...[...this.coming.values()].map(c => c.info)]) if (t.by === this.me) t.by = id; for (const t of this.all.values()) if (t.owner === this.me) t.owner = id; for (const c of this.coming.values()) if (c.owner === this.me) c.owner = id; this.me = id; }
  /** no longer online: everything here is looked after by this player */
  alone() { for (const t of this.all.values()) { t.busy = false; this.take(t); } }
  /** someone left: the first of those still here looks after their toys */
  left(id: string, first: boolean) { for (const t of this.all.values()) if (t.owner === id) { t.busy = false; if (first) this.take(t); } }
  /** everything, for someone who just arrived */
  list() { return [...this.all.values()].map(t => ({ i: { id: t.id, m: t.m, k: t.k, by: t.by, v: t.v }, o: t.owner, s: t.owner === this.me || !t.goal ? this.state(t) : t.goal })); }

  // ——— every frame ———
  step(dt: number) {
    if (!this.world || !this.all.size) return;
    const n = Math.max(1, Math.ceil(dt * 60 - 0.2)), h = Math.max(1e-3, dt / n);
    for (let i = 0; i < n; i++) {
      for (const t of this.all.values()) if (t.owner === this.me) this.drive(t, h); else this.follow(t, h);
      this.world.timestep = h; this.world.step();
    }
    const out: ToyState[] = []; this.sendT -= dt; const due = this.sendT <= 0; if (due) this.sendT = 1 / 15;
    for (const t of this.all.values()) {
      const p = t.body.translation(), b = this.room.bounds;
      if (t.owner === this.me) {
        if (!Number.isFinite(p.x + p.y + p.z) || p.y < b.min.y - 4 || p.x < b.min.x - 3 || p.x > b.max.x + 3 || p.z < b.min.z - 3 || p.z > b.max.z + 3 || p.y > b.max.y + 6) { t.body.setTranslation({ x: this.home.x, y: this.home.y + 3, z: this.home.z }, true); t.body.setLinvel({ x: 0, y: 0, z: 0 }, true); t.body.setAngvel({ x: 0, y: 0, z: 0 }, true); }
        t.quiet = t.body.isSleeping() ? t.quiet + 1 : 0; t.sent += dt;
        if (due && (t.quiet < 20 || t.sent > 3)) { t.sent = 0; out.push(this.state(t)); }
      }
      this.draw(t, dt);
    }
    if (out.length) this.onStates(out);
  }

  private drive(t: Toy, h: number) {
    const b = t.body, z = sized(t.k);
    if (t.hold) { // the hand's speed, so walls still stop it and it flies when let go
      const p = b.translation(), q = b.rotation(); _v.set(t.hold.p.x - p.x, t.hold.p.y - p.y, t.hold.p.z - p.z).multiplyScalar(Math.min(1 / h, 24)); const top = 45 * Math.max(1, z.speed); if (_v.length() > top) _v.setLength(top); b.setLinvel(_v, true);
      _q.copy(t.hold.q).multiply(_p.set(q.x, q.y, q.z, q.w).invert()); if (_q.w < 0) _q.set(-_q.x, -_q.y, -_q.z, -_q.w); const a = 2 * Math.acos(Math.min(1, _q.w)), s = Math.sqrt(Math.max(1e-9, 1 - _q.w * _q.w)); _w.set(_q.x, _q.y, _q.z).multiplyScalar((a / s) * Math.min(1 / h, 16)); if (_w.length() > 25) _w.setLength(25); b.setAngvel(_w, true); return;
    }
    const c = t.car; if (!c) return; const d = TOYS[t.m].drive!, g = t.go;
    if (!g && b.isSleeping()) return;
    const m = b.mass(), fast = c.currentVehicleSpeed(), top = d.speed * z.speed, back = top * 0.45, y = g?.y || 0;
    const want = y * top, less = y > 0 ? 1 - Math.max(0, fast) / top : 1 - Math.max(0, -fast) / back;
    const force = Math.abs(y) > 0.05 ? y * d.push * z.gravity * m * Math.max(0, less) : 0, stop = Math.abs(y) <= 0.05 || want * fast < -0.05 * top;
    t.steer += ((g ? -g.x : 0) * (0.62 - 0.42 * Math.min(1, Math.abs(fast) / top)) - t.steer) * Math.min(1, h * 9);
    for (let i = 0; i < 4; i++) { c.setWheelEngineForce(i, force / 4); c.setWheelBrake(i, stop ? (g ? (Math.abs(y) > 0.05 ? 7 : 1.6) : 0.7) * z.gravity * m * h : 0); if (i < 2) c.setWheelSteering(i, t.steer); }
    if (g) { b.wakeUp(); const q = b.rotation(); _v.copy(UP).applyQuaternion(_q.set(q.x, q.y, q.z, q.w)); t.flipped = _v.y < 0.35 ? t.flipped + h : 0; if (t.flipped > 0.8) this.right(t); }
    c.updateVehicle(h, undefined, undefined, o => o.handle !== t.col.handle);
  }
  /** back on its wheels */
  right(t: Toy) { const b = t.body, q = b.rotation(), p = b.translation(); _v.set(0, 0, 1).applyQuaternion(_q.set(q.x, q.y, q.z, q.w)); _q.setFromAxisAngle(UP, Math.atan2(_v.x, _v.z)); b.setRotation(_q, true); b.setTranslation({ x: p.x, y: p.y + t.size.y * 0.6, z: p.z }, true); b.setLinvel({ x: 0, y: 0, z: 0 }, true); b.setAngvel({ x: 0, y: 0, z: 0 }, true); t.flipped = 0; }

  private follow(t: Toy, h: number) {
    const s = t.goal; if (!s) return; t.age = Math.min(0.25, t.age + h); const p = t.body.translation(), q = t.body.rotation(), f = 1 - Math.exp(-16 * h);
    _v.set(s.p[0] + s.v[0] * t.age, s.p[1] + s.v[1] * t.age * (Math.abs(s.v[1]) > 0.3 ? 1 : 0), s.p[2] + s.v[2] * t.age); _w.set(p.x, p.y, p.z);
    if (_v.distanceTo(_w) > 6 * Math.max(t.radius, 0.5)) { t.body.setTranslation(_v, true); return; }
    t.body.setNextKinematicTranslation(_w.lerp(_v, f)); _q.set(q.x, q.y, q.z, q.w).slerp(_p.set(s.q[0], s.q[1], s.q[2], s.q[3]).normalize(), f); t.body.setNextKinematicRotation(_q);
    t.steer += (s.s - t.steer) * f;
  }

  private draw(t: Toy, dt: number) {
    const p = t.body.translation(), q = t.body.rotation(), g = t.group; _w.copy(g.position); g.position.set(p.x, p.y, p.z); g.quaternion.set(q.x, q.y, q.z, q.w);
    if (t.wheels.length && dt > 0) {
      const L = TOYS[t.m].len * t.k; _v.set(0, 0, 1).applyQuaternion(g.quaternion); const v = _w.sub(g.position).negate().dot(_v) / dt; if (Math.abs(v) < 200) t.roll += (v * dt) / (t.wheels[0].r * L);
      t.wheels.forEach((w, i) => { let y = w.at.y; if (t.car && t.owner === this.me) { const l = t.car.wheelSuspensionLength(i); if (l !== null) y = w.at.y + w.r * 0.5 - l / L; } w.o.position.y = y; w.o.rotation.set((t.roll * t.wheels[0].r) / w.r, w.front ? t.steer : 0, 0, 'YXZ'); });
    }
    _v.set(0, t.size.y / 2, 0).applyQuaternion(g.quaternion); const up = Math.abs(_v.y) / Math.max(1e-6, t.size.y / 2); _v.add(g.position); const f = _w.set(0, 0, 1).applyQuaternion(g.quaternion);
    t.blob.show(this.room, _v, t.size.x, t.size.z, THREE.MathUtils.lerp(t.size.x, t.size.y, up) / 2, Math.atan2(f.x, f.z));
  }

  // ——— the player and toys ———
  middle(t: Toy, out = new THREE.Vector3()) { return out.set(0, t.size.y / 2, 0).applyQuaternion(t.group.quaternion).add(t.group.position); }
  /** too big for this player to pick up or shove, so it's something to stand on */
  big(t: Toy) { return t.radius > 1.5 * this.size; }
  /** nearest toy whose surface is within reach of p */
  near(p: THREE.Vector3, reach: number, ok: (t: Toy) => boolean = () => true): Toy | null {
    let best: Toy | null = null, bd = reach;
    for (const t of this.all.values()) { if (!ok(t) || this.middle(t, _v).distanceTo(p) > t.radius + reach) continue; const r = t.col.projectPoint(p, true); if (!r) continue; const d = Math.hypot(r.point.x - p.x, r.point.y - p.y, r.point.z - p.z); if (d < bd) { bd = d; best = t; } }
    return best;
  }
  /** a hand or body moving into small toys knocks them away; a hand only when it's quick, so reaching for one doesn't */
  shove(c: THREE.Vector3, r: number, vel: THREE.Vector3, hand = false) {
    if (hand && vel.length() < 2.2 * this.size) return;
    for (const t of this.all.values()) {
      if (this.mine.has(t) || this.big(t) || this.middle(t, _v).distanceTo(c) > t.radius + r) continue;
      const x = t.col.projectPoint(c, true); if (!x) continue; const d = Math.hypot(x.point.x - c.x, x.point.y - c.y, x.point.z - c.z); if (d > r) continue;
      const n = this.middle(t, _w).sub(c); n.y = Math.max(n.y, n.length() * 0.15); n.normalize(); if (!this.take(t)) continue;
      const v = t.body.linvel(), now = v.x * n.x + v.y * n.y + v.z * n.z, want = Math.max(0, vel.dot(n)) * 1.25 + (hand ? 0 : (r - d) / this.size) * 2.5 * sized(this.size).speed;
      if (want > now) { t.body.setLinvel({ x: v.x + n.x * (want - now), y: v.y + n.y * (want - now), z: v.z + n.z * (want - now) }, true); if (want - now > 1.5 * sized(this.size).speed) this.onHit(c, Math.min(1, (want - now) / 8)); }
    }
  }
  private blocks(t: Toy) { return !this.mine.has(t) && this.big(t); }
  resolveSphere(c: THREE.Vector3, r: number): Hit | null {
    const from = c.clone(); let any = !!this.room.resolveSphere(c, r);
    for (let i = 0; i < 2; i++) { let moved = false;
      for (const t of this.all.values()) {
        if (!this.blocks(t) || this.middle(t, _v).distanceTo(c) > t.radius + r) continue; const x = t.col.projectPoint(c, false); if (!x) continue;
        _v.set(c.x - x.point.x, c.y - x.point.y, c.z - x.point.z); const d = _v.length(); if (!x.isInside && d >= r) continue; if (d < 1e-6) _v.copy(UP); else _v.divideScalar(x.isInside ? -d : d);
        c.set(x.point.x, x.point.y, x.point.z).addScaledVector(_v, r + 1e-4); moved = any = true;
      }
      if (!moved) break; this.room.resolveSphere(c, r);
    }
    if (!any) return null; const n = c.clone().sub(from), d = n.length(); return d < 1e-9 ? null : { normal: n.divideScalar(d), depth: d };
  }
  raycast(from: THREE.Vector3, dir: THREE.Vector3, max: number): RayHit | null {
    let best = this.room.raycast(from, dir, max); this.lastHit = null;
    if (this.R) for (const t of this.all.values()) { if (!this.blocks(t)) continue; const h = t.col.castRayAndGetNormal(new this.R.Ray(from, dir), best ? best.dist : max, true); if (h) { best = { dist: h.timeOfImpact, normal: new THREE.Vector3(h.normal.x, h.normal.y, h.normal.z) }; this.lastHit = t; } }
    return best;
  }
  dispose() { this.dead = true; this.remove([...this.all.keys()]); this.group.removeFromParent(); this.world?.free(); this.world = null; }
}
