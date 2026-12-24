// AI traffic: cars, vans, trucks, motorbikes and the odd sports car drive the road graph on the right-hand lane,
// follow each other, stop at red lights and for the player. About a third have somewhere to be: they route to
// a destination, pull in at the kerb and either turn into a garage or park outside a shop for a while.
// Kenney vehicles share one BatchedMesh, Road Dodger cars and bikes a second; a few showroom cars are meshes.
import { ruin, swept } from "../world/ruin";
import { tsunami } from "../world/sea";
import { coarseCopy } from "../core/lod";
import { slots, type Slot } from "../world/kerb";
import * as THREE from "three";
import { inView } from "../core/view";
import type RAPIER from "@dimforge/rapier3d-compat";
import { R, world, groups, G_VEHICLE, G_PLAYER, G_PED, G_STATIC } from "../core/physics";
import { edges, edgesNear, nodes, RoadEdge } from "../world/roads";
import { inAirfield } from "../world/layout";
import { WORLD_X0, WORLD_Z0 } from "../config";
import { heightAt } from "../world/heightmap";
import { carVisual, CAR_SPECS } from "../vehicles/car";
import { carroGeometry, carroInfo, carroLoaded } from "../vehicles/carros";
import { preset } from "../core/settings";
import { BIKE_PAINT, helmet, mota } from "../vehicles/mota";
import { Person, folkLoaded } from "./folk";
import { Lamps, Mind, type Obstacle } from "./drivers";

// [car (CAR_SPECS key), weight]: small hatchbacks and old saloons, as on any Lisbon street
const MIX: [string, number][] = [
  ["compact", 4], ["milano", 4], ["ace", 4], ["micro", 2], ["mini", 2], ["kiri", 3], ["tozzo", 2], ["sigil", 2], ["volt", 2], ["libeccio", 1],
  ["taxi", 5], ["van", 3], ["delivery", 2], ["miner", 1], ["police", 1], ["jipe", 1], ["ambulance", 1], ["suv", 1], ["sports", 1], ["coupe", 1], ["apex", 1], ["bike", 3],
];
/** the cars that must be loaded before traffic is made */
export const TRAFFIC_CARS = MIX.filter(([k]) => CAR_SPECS[k]?.carro).map(([k]) => CAR_SPECS[k].carro!);
const PAINT = [0xf2f2f0, 0xc4c8cc, 0x8a9097, 0x2b2f36, 0x101114, 0x8f1c1c, 0x1f3f78, 0xe6dfcd, 0x3d5a42, 0x5d7e9c, 0x6e2430, 0xf0f0f0, 0xb4b8bc, 0x3a4048];
const FAST_PAINT = [0xb01212, 0xd6a21a, 0x173f9c, 0xf0f0f0, 0x101114, 0xd9591a];
const SPEED: Record<string, number> = { street: 10, avenue: 14, motorway: 24, alley: 6, dirt: 7 };
const DRIVE = (k: string) => k === "street" || k === "avenue" || k === "motorway";
const _lane = { x: 0, z: 0 }, B4 = new THREE.Matrix4(), BQ = new THREE.Quaternion();
const W4 = new THREE.Matrix4(), WQ = new THREE.Quaternion(), SQ = new THREE.Quaternion(), XA = new THREE.Vector3(1, 0, 0), YA = new THREE.Vector3(0, 1, 0), ZA = new THREE.Vector3(0, 0, 1);
const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(0, 0, 0, "YXZ"), V = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1), C = new THREE.Color();

/** a signal's state for traffic arriving along an east-west or north-south road: 0 red, 1 amber, 2 green */
export function signalPhase(time: number, nodeId: number, ew: boolean) {
  const ph = (time + nodeId * 7.3) % 26;
  if (ew) return ph < 11 ? 2 : ph < 13 ? 1 : 0;
  return ph >= 13 && ph < 24 ? 2 : ph >= 24 ? 1 : 0;
}
export const edgeEW = (e: RoadEdge) => { const a = nodes[e.a], b = nodes[e.b]; return Math.abs(b.x - a.x) > Math.abs(b.z - a.z); };

type Errand = "garage" | "shop";
interface Car {
  key: string; e: RoadEdge; from: number; to: number; t: number; v: number; vmax: number;
  x: number; y: number; z: number; yaw: number; pitch: number;
  mesh: THREE.BatchedMesh | null; id: number; obj: THREE.Object3D | null; yaw0?: number; time0?: number; lean?: number;
  /** the pieces of a realistic car, each in its material's batch; wheels have a hub and turn */
  bits: { m: THREE.BatchedMesh; id: number; hub: THREE.Vector3 | null; full: number; lod: number }[]; colour: number; spin: number; r: number; steer?: number;
  body: RAPIER.RigidBody; half: THREE.Vector3; alive: boolean; bike: boolean; heavy: boolean;
  /** errand: the route (node ids still to visit), where on the last edge to stop, and what happens there */
  path: number[] | null; goalEdge: RoadEdge | null; goalT: number; errand: Errand | null;
  /** 0 driving, 1 pulling in at the kerb, 2 parked, 3 turning into the garage */
  phase: number; timer: number; kerb: number;
  /** the road picked for the next junction (chosen ahead so the car can slow for the turn) */
  next: RoadEdge | null;
  mind: Mind;
  /** last frame's speed change, for the brake lights */
  acc: number;
  /** how the body sits on its springs: nose down under braking, leaning out of bends (angle, speed) */
  dive: number; diveV: number; sway: number; swayV: number;
  /** mid U-turn: how far through (0–1), where it started and how wide */
  uturn: { u: number; x: number; z: number; yaw: number; r: number } | null;
  /** left at the kerb by its owner */
  parked: Slot | null; still: boolean; only?: "van" | "police"; rough: boolean;
}

function pick(i: number) {
  const tot = MIX.reduce((s, m) => s + m[1], 0);
  let r = ((i * 7919) % 1000) / 1000 * tot;
  for (const [k, w] of MIX) { if ((r -= w) < 0) return k; }
  return MIX[0][0];
}

export class Traffic {
  cars: Car[] = [];
  private batches: THREE.BatchedMesh[] = [];
  private grid = new Map<number, RoadEdge[]>();
  time = 0;
  /** cars exist within this distance of the focus */
  range = 270;

  constructor(private scene: THREE.Scene, count: number, private shadows: boolean, parked = 0) {
    for (const e of edges) {
      if (!DRIVE(e.kind)) continue;
      const a = nodes[e.a], b = nodes[e.b];
      if (inAirfield((a.x + b.x) / 2, (a.z + b.z) / 2) || e.len < 12) continue;
      const k = this.cell((a.x + b.x) / 2, (a.z + b.z) / 2);
      if (!this.grid.has(k)) this.grid.set(k, []);
      this.grid.get(k)!.push(e);
    }
    const moving = count; count += parked;
    const keys = Array.from({ length: count }, (_, i) => { let k = pick(i); for (let j = 1; i >= moving && j < 40 && (k === "bike" || CAR_SPECS[k].livery || /truck|delivery|garbage|ambulance|police/.test(k)); j++) k = pick(i + j * 13); if (parked > 8 && i === count - 1) return "police"; if (parked > 8 && i === count - 2) return "van"; return k; }).map((k) => (k === "bike" || carroLoaded(CAR_SPECS[k].carro!) ? k : "")).filter(Boolean);
    // every car is cut up by material and each material is one batch: the whole street draws in a few dozen calls
    const spin = preset().quality !== "low", geos = new Map<string, NonNullable<ReturnType<typeof carroGeometry>>>(), lods = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();
    const need = new Map<THREE.Material, { v: number; i: number; n: number }>();
    for (const k of keys) {
      if (k === "bike") continue;
      const first = !geos.has(k); if (first) geos.set(k, carroGeometry(CAR_SPECS[k].carro!, spin, CAR_SPECS[k].livery)!);
      for (const g of geos.get(k)!) { const n = need.get(g.mat) ?? { v: 0, i: 0, n: 0 }; n.n++; if (first) { const l = coarseCopy(g.geo, g.hub ? 0.12 : 0.2, g.hub ? 0.2 : 0.06); lods.set(g.geo, l); n.v += g.geo.attributes.position.count + l.attributes.position.count; n.i += g.geo.index!.count + l.index!.count; } need.set(g.mat, n); }
    }
    const batch = new Map<THREE.Material, THREE.BatchedMesh>();
    for (const [m, n] of need) {
      const M = m.clone() as THREE.MeshStandardMaterial; M.onBeforeCompile = m.onBeforeCompile; M.customProgramCacheKey = m.customProgramCacheKey;
      if (geos.size && [...geos.values()].some((l) => l.some((g) => g.mat === m && g.paint))) M.color.set(0xffffff);
      const b = new THREE.BatchedMesh(n.n, n.v, n.i, M); b.castShadow = shadows && !M.transparent; b.receiveShadow = true; b.frustumCulled = false; b.sortObjects = false; if (M.transparent) b.renderOrder = 2;
      batch.set(m, b); scene.add(b); this.batches.push(b);
    }
    const ids = new Map<THREE.BufferGeometry, number>();
    for (const l of geos.values()) for (const g of l) { ids.set(g.geo, batch.get(g.mat)!.addGeometry(g.geo)); ids.set(lods.get(g.geo)!, batch.get(g.mat)!.addGeometry(lods.get(g.geo)!)); }
    let bikeN = 0;
    keys.forEach((key, i) => {
      if (key === "bike") {
        if (bikeN >= (preset().quality === "high" ? 5 : preset().quality === "medium" ? 4 : 2)) return; const o = this.motard(bikeN++); o.visible = false; scene.add(o);
        return this.add(key, null, -1, o, new THREE.Vector3(0.8, 1.6, 2.1));
      }
      const fast = /sports|coupe|apex/.test(key), P = fast ? FAST_PAINT : PAINT, colour = P[(i * 31) % P.length], info = carroInfo(CAR_SPECS[key].carro!)!;
      const c = this.add(key, null, -1, null, new THREE.Vector3(...info.size)); c.colour = colour; c.r = info.r || 0.3;
      for (const g of geos.get(key)!) {
        const m = batch.get(g.mat)!, id = m.addInstance(ids.get(g.geo)!); m.setVisibleAt(id, false); m.setColorAt(id, C.set(g.paint ? colour : 0xffffff));
        c.bits.push({ m, id, hub: g.hub, full: ids.get(g.geo)!, lod: ids.get(lods.get(g.geo)!)! });
      }
      c.still = i >= moving; if (parked > 8 && i >= count - 2) c.only = i === count - 1 ? "police" : "van";
    });
  }

  /** a few copies of a drivable car (the ones you can spawn) mixed into traffic */
  addShowroom(specKey: string, n: number) {
    for (let i = 0; i < n; i++) {
      const o = carVisual(specKey);
      o.visible = false; this.scene.add(o);
      const size = new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3());
      this.add(specKey, null, -1, o, size);
    }
  }

  private add(key: string, mesh: THREE.BatchedMesh | null, id: number, obj: THREE.Object3D | null, size: THREE.Vector3) {
    const i = this.cars.length;
    const half = size.clone().multiplyScalar(0.5);
    const body = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -500 - i * 10, 0));
    world.createCollider(R.ColliderDesc.cuboid(half.x * 0.9, half.y * 0.8, half.z * 0.95).setTranslation(0, half.y * 0.8, 0)
      .setCollisionGroups(groups(G_VEHICLE, G_PLAYER | G_PED | G_STATIC | G_VEHICLE)), body);
    const car: Car = { bits: [], colour: 0xffffff, spin: 0, r: 0.3, key, e: edges[0], from: 0, to: 0, t: 0, v: 0, vmax: 10, x: 0, y: -500, z: 0, yaw: 0, pitch: 0, mesh, id, obj, body, half, alive: false,
      bike: key === "bike", heavy: /truck|delivery|garbage|van|ambulance|bus/.test(key), path: null, goalEdge: null, goalT: 0, errand: null, phase: 0, timer: 0, kerb: 0, next: null, mind: new Mind(), acc: 0, dive: 0, diveV: 0, sway: 0, swayV: 0, uturn: null, parked: null, still: false, rough: false };
    this.cars.push(car); return car;
  }

  /** a motorbike with somebody on it, in a helmet */
  private motard(i: number) {
    const o = mota(BIKE_PAINT[(i * 2 + 1) % BIKE_PAINT.length]), who = ["m04", "m09", "f07", "m17", "bm2"].filter(folkLoaded); if (who.length) o.add(new Person(who[i % who.length]).statue("moto", helmet([0xe4e4de, 0x15171a, 0xa31812, 0x20304a, 0xd8a81c][i % 5]))); return o;
  }

  /** Pull the nearest traffic car within r out of the pool (carjacking, crashes): its pose and speed. */
  take(x: number, z: number, r: number, filter?: (c: { x: number; z: number; yaw: number }) => boolean) {
    let best: Car | null = null, bd = r;
    for (const c of this.cars) {
      if (!c.alive || c.bike) continue;
      const d = Math.hypot(c.x - x, c.z - z);
      if (d < bd && (!filter || filter(c))) { bd = d; best = c; }
    }
    if (!best) return null;
    if (best.parked) best.parked.gone = true;
    this.hide(best);
    this.cooldown.set(best, 3);
    return { key: best.key, x: best.x, y: best.y, z: best.z, yaw: best.yaw, v: best.v, colour: best.colour };
  }
  /** the traffic car that another car's body is about to touch: real outlines, not circles. `ahead` = movement to allow for */
  touching(x: number, z: number, yaw: number, hw: number, hl: number, vx: number, vz: number, dt: number) {
    const A = [Math.cos(yaw), -Math.sin(yaw), Math.sin(yaw), Math.cos(yaw)]; // right (x,z), forward (x,z)
    for (const c of this.cars) {
      if (!c.alive || c.bike) continue;
      const cs = Math.cos(c.yaw), sn = Math.sin(c.yaw), B = [cs, -sn, sn, cs];
      const dx = c.x + (sn * c.v - vx) * dt - x, dz = c.z + (cs * c.v - vz) * dt - z;
      if (dx * dx + dz * dz > 80) continue;
      const w = c.half.x + 0.03, l = c.half.z + 0.03;
      let apart = false;
      for (const [nx, nz] of [[A[0], A[1]], [A[2], A[3]], [B[0], B[1]], [B[2], B[3]]]) {
        const ra = hw * Math.abs(A[0] * nx + A[1] * nz) + hl * Math.abs(A[2] * nx + A[3] * nz), rb = w * Math.abs(B[0] * nx + B[1] * nz) + l * Math.abs(B[2] * nx + B[3] * nz);
        if (Math.abs(dx * nx + dz * nz) > ra + rb) { apart = true; break; }
      }
      if (!apart) return this.take(c.x, c.z, 0.01);
    }
    return null;
  }
  private cooldown = new Map<Car, number>();
  /** everything on the road that isn't traffic: you, loose cars, police, the tram */
  blockers: Obstacle[] = [];
  private lamps: Lamps | null = null;

  /** gunfire or a blast: drivers near it floor it, and those heading for it turn round if they can */
  scare(x: number, z: number, r: number) {
    for (const c of this.cars) {
      const d = Math.hypot(c.x - x, c.z - z);
      if (!c.alive || c.phase !== 0 || d > r || c.mind.fear > 6) continue;
      c.mind.fear = 9 + Math.random() * 8;
      c.vmax = this.vmax(c, c.e) * 1.6; c.path = null; c.errand = null;
      if ((x - c.x) * Math.sin(c.yaw) + (z - c.z) * Math.cos(c.yaw) > 6 && !c.e.oneway && !c.e.bridge && !c.heavy && c.t > 8 && c.e.len - c.t > 8) this.startUturn(c);
    }
  }
  private startUturn(c: Car) {
    const r = c.e.width / 4 + c.mind.off / 2 + c.kerb;
    if (r < 1.2 || this.cars.some((o) => o !== c && o.alive && Math.hypot(o.x - c.x, o.z - c.z) < 8)) return;
    c.uturn = { u: 0, x: c.x, z: c.z, yaw: c.yaw, r }; c.v = Math.min(c.v, 6);
  }
  /** half a circle to the left, then off the other way */
  private turnRound(c: Car, dt: number) {
    const t = c.uturn!, v = 4.5, a = Math.PI * Math.min(1, t.u += v * dt / (Math.PI * Math.max(1.6, t.r)));
    const s = Math.sin(t.yaw), k = Math.cos(t.yaw), f = Math.sin(a) * Math.max(2.2, t.r), l = (1 - Math.cos(a)) * t.r;
    c.x = t.x + s * f + k * l; c.z = t.z + k * f - s * l; c.y = heightAt(c.x, c.z); c.yaw = t.yaw + a; c.steer = 0.55; c.v = v; c.spin = (c.spin + v * dt / c.r) % 6.2832;
    if (t.u >= 1) { c.uturn = null; [c.from, c.to] = [c.to, c.from]; c.t = c.e.len - c.t; c.next = null; c.mind.off = c.mind.want = 0; c.kerb = 0; }
  }

  private cell(x: number, z: number) { return Math.floor((x - WORLD_X0) / 100) * 1000 + Math.floor((z - WORLD_Z0) / 100); }

  private show(c: Car, on: boolean) { if (c.mesh) c.mesh.setVisibleAt(c.id, on); for (const b of c.bits) b.m.setVisibleAt(b.id, on); if (c.obj) c.obj.visible = on; }
  private hide(c: Car) {
    c.alive = false; c.parked = null; this.show(c, false); c.path = null; c.errand = null; c.phase = 0;
    c.body.setNextKinematicTranslation({ x: 0, y: -500 - this.cars.indexOf(c) * 10, z: 0 });
    c.body.setTranslation({ x: 0, y: -500 - this.cars.indexOf(c) * 10, z: 0 }, true);
  }

  /** A* over the road graph (drivable roads, one-ways respected), capped so it stays cheap */
  private route(from: number, goal: number): number[] | null {
    const g = nodes[goal], open: number[] = [from], came = new Map<number, number>(), cost = new Map<number, number>([[from, 0]]);
    const f = new Map<number, number>([[from, Math.hypot(nodes[from].x - g.x, nodes[from].z - g.z)]]);
    for (let it = 0; open.length && it < 2500; it++) {
      let bi = 0;
      for (let i = 1; i < open.length; i++) if (f.get(open[i])! < f.get(open[bi])!) bi = i;
      const n = open.splice(bi, 1)[0];
      if (n === goal) { const p = [n]; let k = n; while (came.has(k)) { k = came.get(k)!; p.push(k); } return p.reverse().slice(1); }
      for (const ei of nodes[n].edges) {
        const e = edges[ei];
        if (!DRIVE(e.kind) || (e.oneway && e.a !== n)) continue;
        const m = e.a === n ? e.b : e.a, c = cost.get(n)! + e.len / SPEED[e.kind];
        if (c < (cost.get(m) ?? Infinity)) {
          cost.set(m, c); came.set(m, n); f.set(m, c + Math.hypot(nodes[m].x - g.x, nodes[m].z - g.z) / 14);
          if (!open.includes(m)) open.push(m);
        }
      }
    }
    return null;
  }

  /** give a car somewhere to go: a street 150–400 m away; garage (home) or a stop outside a shop */
  private errand(c: Car) {
    for (let k = 0; k < 6; k++) {
      const a = Math.random() * Math.PI * 2, r = 150 + Math.random() * 250;
      const list = this.grid.get(this.cell(c.x + Math.cos(a) * r, c.z + Math.sin(a) * r));
      if (!list) continue;
      const e = list[Math.floor(Math.random() * list.length)];
      if (e.kind === "motorway" || e.len < 30) continue;
      const end = e.oneway ? e.a : Math.random() < 0.5 ? e.a : e.b;
      const p = this.route(c.to, end);
      if (!p) continue;
      // stop where there's a gap at the kerb; no gap, no stopping
      const fwd = end === e.a, all = slots(e), gaps = all.filter((g) => g.kind === "free" && g.side === (fwd ? 1 : -1)), gap = gaps[Math.floor(Math.random() * gaps.length)];
      if (all.length && !gap) continue;
      c.path = p; c.goalEdge = e; c.goalT = gap ? (fwd ? gap.t : e.len - gap.t) : 10 + Math.random() * (e.len - 20);
      c.errand = c.heavy || Math.random() < 0.45 ? "shop" : "garage";
      return;
    }
  }

  /** Put a car on a random lane 70–230 m from the focus. */
  private spawn(c: Car, fx: number, fz: number) {
    for (let k = 0; k < 24; k++) {
      // out at the edge, or closer in when it's behind you; anywhere only when you've just got here
      const a = Math.random() * Math.PI * 2, r = this.fresh > 0 ? 50 + Math.random() * (this.range - 70) : k < 14 ? this.range * (0.82 + Math.random() * 0.15) : 90 + Math.random() * (this.range - 120);
      const list = this.grid.get(this.cell(fx + Math.cos(a) * r, fz + Math.sin(a) * r));
      if (!list) continue;
      const e = list[Math.floor(Math.random() * list.length)];
      if (c.bike && e.kind === "motorway" && Math.random() < 0.7) continue;
      const fwd = e.oneway || Math.random() < 0.5;
      c.e = e; c.from = fwd ? e.a : e.b; c.to = fwd ? e.b : e.a;
      c.t = 4 + Math.random() * (e.len - 8);
      // don't spawn on top of another car
      if (this.cars.some((o) => o !== c && o.alive && o.e === e && o.to === c.to && Math.abs(o.t - c.t) < 9)) continue;
      { const A = nodes[c.from], B = nodes[c.to], q = c.t / e.len, x = A.x + (B.x - A.x) * q, z = A.z + (B.z - A.z) * q, d = Math.hypot(x - fx, z - fz); if (ruin.on && swept(x, z, 0.1)) continue; if (d > this.range || (this.fresh <= 0 && d < this.range * 0.8 && inView(x, heightAt(x, z) + 1, z))) continue; }
      c.vmax = this.vmax(c, e);
      c.v = c.vmax * 0.7;
      c.alive = true; c.phase = 0; c.kerb = 0; c.path = null; c.errand = null; c.next = null; c.uturn = null; c.mind.reset(); c.acc = 0;
      this.place(c, 1);
      this.show(c, true);
      if (Math.random() < 0.35) this.errand(c);
      return;
    }
  }

  private vmax(c: Car, e: RoadEdge) { return SPEED[e.kind] * (0.85 + Math.random() * 0.3) * (c.heavy ? 0.8 : c.bike ? 1.15 : 1); }

  private place(c: Car, k: number) {
    const a = nodes[c.from], b = nodes[c.to];
    const dx = (b.x - a.x) / c.e.len, dz = (b.z - a.z) / c.e.len;
    const lane = c.e.oneway ? (c.e.width > 7 ? c.e.width / 4 : 0) : c.e.width / 4;
    const off = lane + c.kerb * (c.e.width / 2 - lane - c.half.x * 0.6) + c.mind.off;
    const x = a.x + dx * c.t - dz * off, z = a.z + dz * c.t + dx * off;
    let y: number, pitch: number;
    if (c.e.bridge) {
      // on a deck: follow its slope
      y = a.y + (b.y - a.y) * Math.min(1, c.t / c.e.len);
      pitch = Math.atan2(a.y - b.y, c.e.len);
    } else {
      y = heightAt(x, z);
      pitch = Math.atan2(heightAt(x - dx * 1.6, z - dz * 1.6) - heightAt(x + dx * 1.6, z + dz * 1.6), 3.2);
    }
    const yaw = Math.atan2(dx, dz) - (c.phase === 3 ? Math.min(1.4, c.timer * 0.9) : 0);
    let dy = yaw - c.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    if (k < 1) c.steer = (c.steer ?? 0) + (Math.max(-0.5, Math.min(0.5, dy * 1.6)) - (c.steer ?? 0)) * Math.min(1, k * 1.5); else c.steer = 0;
    c.yaw += dy * Math.min(1, k); c.pitch += (pitch - c.pitch) * Math.min(1, k);
    if (c.phase === 3) {
      // into the garage: creep sideways off the road towards the buildings on the right
      const g = c.timer * 1.6;
      c.x = x - dz * g + dx * g * 0.3; c.z = z + dx * g + dz * g * 0.3; c.y = y;
      return;
    }
    c.x += (x - c.x) * Math.min(1, k * 2.5); c.z += (z - c.z) * Math.min(1, k * 2.5); c.y = y;
  }

  /** the lane's middle `s` metres on from here, running on into the road after this one */
  private lane(c: Car, s: number, out: { x: number; z: number }) {
    let e = c.e, from = c.from, to = c.to, t = c.t + s;
    if (t > e.len && c.next) { t -= e.len; e = c.next; from = to; to = e.a === from ? e.b : e.a; t = Math.min(t, e.len); }
    const a = nodes[from], b = nodes[to], dx = (b.x - a.x) / e.len, dz = (b.z - a.z) / e.len, l = e.oneway ? (e.width > 7 ? e.width / 4 : 0) : e.width / 4, off = l + c.kerb * (e.width / 2 - l - c.half.x * 0.6) + c.mind.off;
    out.x = a.x + dx * t - dz * off; out.z = a.z + dz * t + dx * off;
  }
  /** Drive it: the front wheels aim at a point ahead in the lane and the back ones follow, so it swings through a
   *  corner on a real arc, as wide as its wheelbase asks for. */
  private steer(c: Car, dt: number) {
    const L = _lane, wb = c.half.z * 1.24, look = 3.2 + c.v * 0.42 + wb * 0.3; this.lane(c, look, L);
    const sn = Math.sin(c.yaw), cs = Math.cos(c.yaw), rx = c.x - sn * wb / 2, rz = c.z - cs * wb / 2, dx = L.x - rx, dz = L.z - rz, ld = Math.hypot(dx, dz) || 1;
    this.lane(c, 0, L); const far = Math.hypot(L.x - c.x, L.z - c.z);
    if (far > 16 || c.t < 0) return this.place(c, dt * 6); // lost (just put here, or shoved): back to its lane the simple way
    const al = Math.atan2(dx * cs - dz * sn, dx * sn + dz * cs), want = Math.max(-0.62, Math.min(0.62, Math.atan2(2 * wb * Math.sin(al), ld))), st = c.steer ?? 0, rate = 1.9 * dt;
    c.steer = st + Math.max(-rate, Math.min(rate, want - st));
    const turn = c.v * Math.tan(c.steer) / wb; c.yaw += turn * dt; const s2 = Math.sin(c.yaw), c2 = Math.cos(c.yaw), nx = rx + s2 * c.v * dt, nz = rz + c2 * c.v * dt;
    c.x = nx + s2 * wb / 2; c.z = nz + c2 * wb / 2;
    // how far along the road that is
    const a = nodes[c.from], b = nodes[c.to], ex = (b.x - a.x) / c.e.len, ez = (b.z - a.z) / c.e.len, t = (c.x - a.x) * ex + (c.z - a.z) * ez; if (Math.abs(t - c.t) < 6) c.t += (Math.max(0, t) - c.t) * Math.min(1, dt * 3);
    let y: number, pitch: number;
    if (c.e.bridge) { y = a.y + (b.y - a.y) * Math.max(0, Math.min(1, t / c.e.len)); pitch = Math.atan2(a.y - b.y, c.e.len) * Math.cos(c.yaw - Math.atan2(ex, ez)); if (c.next && !c.next.bridge && c.e.len - t < 3) y = Math.max(y, heightAt(c.x, c.z)); }
    else { const f = heightAt(c.x + s2 * wb / 2, c.z + c2 * wb / 2), k = heightAt(nx, nz); y = (f + k) / 2; pitch = Math.atan2(k - f, wb); }
    c.pitch += (pitch - c.pitch) * Math.min(1, dt * 12); c.y = Math.abs(y - c.y) > 1.5 ? y : c.y + (y - c.y) * Math.min(1, dt * 14);
    // the springs
    const lat = c.v * turn, sp = 95, da = 9; c.diveV += ((-c.acc * 0.0062 - c.dive) * sp - c.diveV * da) * dt; c.dive += c.diveV * dt; c.swayV += ((lat * 0.0085 - c.sway) * sp - c.swayV * da) * dt; c.sway += c.swayV * dt;
  }

  private green(nodeId: number, e: RoadEdge) {
    return !nodes[nodeId].light || signalPhase(this.time, nodeId, edgeEW(e)) === 2;
  }

  /** the road to take at the next junction: along the route on an errand, else a random turn (dead end: back) */
  private chooseNext(c: Car): RoadEdge {
    const n = nodes[c.to];
    let ne: RoadEdge | undefined;
    if (c.path && c.path.length) {
      const nx = c.path[0];
      ne = Array.from(n.edges, (i) => edges[i]).find((e) => (e.a === n.id && e.b === nx) || (e.b === n.id && e.a === nx && !e.oneway));
      if (!ne) { c.path = null; c.errand = null; }
    } else if (c.errand && c.goalEdge && (c.goalEdge.a === n.id || c.goalEdge.b === n.id)) ne = c.goalEdge;
    if (!ne) {
      if (c.errand && !c.path) c.errand = null;
      const opts = Array.from(n.edges, (i) => edges[i]).filter((e) => e !== c.e && (!e.oneway || e.a === n.id) && DRIVE(e.kind) && !inAirfield(nodes[e.a === n.id ? e.b : e.a].x, nodes[e.a === n.id ? e.b : e.a].z));
      // mostly keep to the bigger roads, like real drivers
      const big = opts.filter((e) => e.kind !== "street" || c.e.kind === "street");
      const pool = big.length && Math.random() < 0.7 ? big : opts;
      ne = pool.length ? pool[Math.floor(Math.random() * pool.length)] : c.e;
    }
    return ne;
  }

  /** seconds left in which cars may turn up anywhere: you've just arrived */
  private fresh = 2; private was = new THREE.Vector3(1e9, 0, 0);
  /** where the parked cars were last filled in, and how far out they reach */
  kerbs = { x: 1e9, z: 1e9, r: 170 };
  update(dt: number, focus: THREE.Vector3, peds: { x: number; z: number }[]) {
    this.time += dt; if (this.was.distanceTo(focus) > 150) this.fresh = 1.2; else this.fresh -= dt; this.was.copy(focus);
    this.think(dt, focus, peds);
    this.lights();
  }

  private lights() { // (parked cars have theirs off)
    const L = this.lamps ??= new Lamps(this.scene, this.cars.length * 8);
    L.begin();
    for (const c of this.cars) {
      if (c.still && c.alive && c.only) { if (c.only === "van") L.car(c.x, c.y, c.z, c.yaw, c.half, { brake: false, flash: false, blink: 2, time: this.time }); else L.beacon(c.x, c.y + c.half.y * 2 + 0.05, c.z, c.yaw, this.time); }
      if (!c.alive || c.still) continue;
      let blink = 0;
      if (c.phase === 1 || c.kerb > 0.05 && c.phase !== 2) blink = 1;
      else if (c.uturn || c.mind.want < -0.5) blink = -1;
      else if (c.next && c.e.len - c.t < 32) {
        const n = nodes[c.to], p = nodes[c.from], o = nodes[c.next.a === c.to ? c.next.b : c.next.a];
        const x = (n.x - p.x) * (o.z - n.z) - (n.z - p.z) * (o.x - n.x); if (Math.abs(x) > 0.5 * c.e.len * c.next.len) blink = x > 0 ? 1 : -1;
      }
      L.car(c.x, c.y, c.z, c.yaw, c.half, { brake: c.phase !== 2 && (c.acc < -1.2 || c.v < 0.4), flash: c.mind.flash > 0, blink: c.bike ? 0 : blink, time: this.time });
    }
    L.end();
  }

  private think(dt: number, focus: THREE.Vector3, peds: { x: number; z: number }[]) {
    this.parking(dt, focus);
    for (const c of this.cars) {
      if (c.still) continue;
      const cd = this.cooldown.get(c);
      if (cd !== undefined) { if (cd - dt <= 0) this.cooldown.delete(c); else { this.cooldown.set(c, cd - dt); continue; } }
      if (!c.alive || Math.hypot(c.x - focus.x, c.z - focus.z) > this.range) {
        if (c.alive) this.hide(c);
        this.spawn(c, focus.x, focus.z);
        if (!c.alive) continue;
      }
      // parked outside a shop / gone into the garage
      if (c.phase === 2) {
        c.timer -= dt;
        if (c.timer <= 0) { c.phase = 0; c.errand = null; c.goalEdge = null; c.vmax = this.vmax(c, c.e); }
        else { c.kerb = 1; this.pose(c); continue; }
      }
      if (c.phase === 3) {
        c.timer += dt;
        this.place(c, dt * 6); this.pose(c);
        if (c.timer > 4.5) { this.hide(c); this.cooldown.set(c, 2); }
        continue;
      }
      // a flooded or wrecked street: whoever is in it is gone, whoever comes to the edge of it stops and turns back
      if (ruin.on && !c.e.bridge && swept(c.x, c.z, 0.5) && (tsunami.t < 0 || Math.hypot(c.x - focus.x, c.z - focus.z) > 62)) { this.hide(c); this.cooldown.set(c, 6); continue; }
      if (c.uturn) { this.turnRound(c, dt); this.pose(c); continue; }
      const a = nodes[c.from], b = nodes[c.to];
      const dx = (b.x - a.x) / c.e.len, dz = (b.z - a.z) / c.e.len;
      const scared = c.mind.fear > 0;
      let target = c.vmax;
      if (ruin.on && !c.e.bridge && swept(c.x + Math.sin(c.yaw) * (9 + c.v), c.z + Math.cos(c.yaw) * (9 + c.v), 0.05)) { target = 0; if (c.v < 6 && !c.heavy && !c.e.oneway && c.t > 6 && c.e.len - c.t > 6) this.startUturn(c); }
      const left = c.e.len - c.t;
      const atGoal = c.errand && c.e === c.goalEdge && (!c.path || !c.path.length);
      if (atGoal) {
        // pull in at the kerb and stop where we were going
        const dist = c.goalT - c.t;
        target = Math.min(target, Math.sqrt(2 * 3 * Math.max(0, dist)));
        c.kerb = Math.min(1, c.kerb + dt * 0.7 * (dist < 30 ? 1 : 0));
        if (dist < 1.5 && c.v < 1.2) {
          c.v = 0;
          if (c.errand === "garage") { c.phase = 3; c.timer = 0; }
          else { c.phase = 2; c.timer = 20 + Math.random() * 40; }
          this.pose(c);
          continue;
        }
      } else if (c.kerb > 0) c.kerb = Math.max(0, c.kerb - dt * 0.6);
      // red light: stop at the line
      const red = !scared && !this.green(c.to, c.e) && left > 6;
      if (red) target = Math.min(target, Math.sqrt(2 * 5 * Math.max(0, left - 11)));
      // car ahead on this lane
      for (const o of this.cars) {
        if (o === c || !o.alive || o.e !== c.e || o.to !== c.to || o.phase === 3) continue;
        const gap = o.t - c.t;
        if (gap > 0 && gap < 40 && (o.phase !== 2 || c.kerb > 0.5)) target = Math.min(target, o.v + Math.sqrt(2 * 5 * Math.max(0, gap - 8)));
      }
      if (!atGoal && left < 35) {
        // slow for the turn ahead
        c.next ??= this.chooseNext(c);
        const n = nodes[c.to], o = nodes[c.next.a === c.to ? c.next.b : c.next.a];
        const ox = (o.x - n.x) / c.next.len, oz = (o.z - n.z) / c.next.len, turn = Math.acos(Math.max(-1, Math.min(1, dx * ox + dz * oz)));
        if (turn > 0.5) target = Math.min(target, (turn > 2.4 ? 3 : turn > 1.1 ? 6 : 9) * (scared ? 1.4 : 1) + Math.sqrt(2 * 3.5 * Math.max(0, left - 6)));
        // no lights here: give way to whoever reaches the junction first
        if (!n.light && left < 22 && !scared) {
          for (const o of this.cars) {
            if (o === c || !o.alive || o.to !== c.to || o.e === c.e || o.phase > 0) continue;
            const ol = o.e.len - o.t;
            if (ol < left - 0.5 && ol < 16) { target = Math.min(target, Math.sqrt(2 * 5 * Math.max(0, left - 9))); break; }
          }
        }
      }
      // people on foot
      const block = (px: number, pz: number) => {
        const rx = px - c.x, rz = pz - c.z, along = rx * dx + rz * dz, lat = Math.abs(-rx * dz + rz * dx);
        if (along > 0 && along < 14 && lat < 2.2) target = Math.min(target, Math.sqrt(2 * 7 * Math.max(0, along - 4.5)));
      };
      if (!scared) for (const p of peds) if (Math.abs(p.x - c.x) < 15 && Math.abs(p.z - c.z) < 15) block(p.x, p.z);
      // everything else on the road, and how the driver feels about it
      const lane = c.e.oneway ? (c.e.width > 7 ? c.e.width / 4 : 0) : c.e.width / 4;
      const r = c.mind.think(dt, c, dx, dz, target, this.blockers, {
        waiting: red && left < 40, roomLeft: lane + c.e.width / 2 - c.half.x - 0.1, roomRight: c.e.width / 2 - lane - c.half.x + 0.5,
        clearLeft: () => !this.cars.some((o) => { if (o === c || !o.alive) return false; const rx = o.x - c.x, rz = o.z - c.z, al = rx * dx + rz * dz, la = -rx * dz + rz * dx; return al > -8 && al < 38 && la < -1 && la > -c.e.width && !o.still; }),
      });
      target = r.target;
      if (c.mind.fear <= 0 && scared) c.vmax = this.vmax(c, c.e);
      const v0 = c.v;
      // a foot on a pedal, not a switch: the pull fades as the car gets up to speed, and it builds and eases off
      const pull = (c.bike ? 4.5 : c.heavy ? 1.5 : 2.7) * (scared ? 1.7 : 1) * (1 - 0.55 * Math.min(1, c.v / 26)), want = Math.max(-r.hard, Math.min(pull, (target - c.v) / 0.35)), jerk = (want < c.acc ? (r.hard > 9.5 ? 60 : 24) : 5) * dt;
      c.acc += Math.max(-jerk, Math.min(jerk, want - c.acc)); c.v = v0 + c.acc * dt; if (c.v > target && v0 <= target) { c.v = target; }
      if (c.v < 0.05 && c.acc < 0.05) { c.v = 0; c.acc *= Math.exp(-dt * 8); }
      c.t += c.v * dt; c.spin = (c.spin + c.v * dt / c.r) % 6.2832;
      if (c.t >= c.e.len && !atGoal) {
        // the next road (picked ahead), consuming the route
        const n = nodes[c.to];
        const ne = c.next ?? this.chooseNext(c);
        c.next = null;
        if (c.path && c.path.length) { c.path.shift(); if (!c.path.length) c.path = null; }
        c.t = Math.max(0, c.t - c.e.len);
        c.e = ne; c.from = n.id; c.to = ne.a === n.id ? ne.b : ne.a;
        c.vmax = this.vmax(c, ne);
      }
      this.steer(c, dt);
      this.pose(c, dt);
    }
  }

  // ---- parked cars: the slots nearest you are filled, the rest wait
  private pAt = { x: 1e9, z: 1e9 }; private pT = 0; private near: Slot[] = [];
  private parking(dt: number, focus: THREE.Vector3) {
    this.pT -= dt;
    const lodD = preset().quality === "high" ? 34 : preset().quality === "medium" ? 24 : 12;
    if (this.pT <= 0) {
      this.pT = 0.25;
      for (const c of this.cars) if (c.alive && c.bits.length) { const rough = Math.hypot(c.x - focus.x, c.z - focus.z) > lodD + (c.rough ? -3 : 3); if (rough !== c.rough) { c.rough = rough; for (const b of c.bits) b.m.setGeometryIdAt(b.id, rough ? b.lod : b.full); } }
    }
    if (Math.hypot(focus.x - this.pAt.x, focus.z - this.pAt.z) < 14) return;
    this.pAt = { x: focus.x, z: focus.z };
    const pool = this.cars.filter((c) => c.still), R = Math.min(170, this.range); if (!pool.length) return;
    const want: { s: Slot; d: number }[] = [];
    edgesNear(focus.x, focus.z, R, (e) => { for (const s of slots(e)) { const d = Math.hypot(s.x - focus.x, s.z - focus.z); if (s.gone && d > 160) s.gone = false; if (/car|van|police/.test(s.kind) && !s.gone && d < R && !(ruin.on && swept(s.x, s.z))) want.push({ s, d }); } });
    want.sort((a, b) => a.d - b.d); const full = want.length > pool.length; want.length = Math.min(want.length, pool.length); this.kerbs = { x: focus.x, z: focus.z, r: full ? want[want.length - 1].d + 0.01 : R };
    const keep = new Set(want.map((w) => w.s)), free: Car[] = [];
    for (const c of pool) { if (c.alive && c.parked && keep.has(c.parked)) keep.delete(c.parked); else { if (c.alive) this.hide(c); free.push(c); } }
    for (const { s } of want) {
      if (!keep.has(s)) continue; const ok = free.filter((c) => (c.only ?? "car") === s.kind), c = ok[Math.floor(s.r * ok.length)]; if (!c) continue; free.splice(free.indexOf(c), 1);
      c.alive = true; c.parked = s; c.phase = 2; c.v = 0; c.e = s.e; c.from = c.to = -1; c.t = s.t; c.x = s.x; c.z = s.z; c.y = s.y; c.yaw = s.yaw; c.pitch = s.pitch; c.spin = s.r * 6; c.steer = (s.r - 0.5) * 0.5; c.kerb = 1; c.uturn = null; c.next = null; c.path = null;
      this.pose(c); this.show(c, true); c.body.setTranslation({ x: c.x, y: c.y, z: c.z }, true); c.body.setRotation({ x: Q.x, y: Q.y, z: Q.z, w: Q.w }, true);
    }
  }

  private pose(c: Car, dt = 0) {
    Q.setFromEuler(E.set(c.pitch, c.yaw, c.still && c.parked ? c.parked.roll : 0));
    if (!dt) c.dive = c.sway = c.diveV = c.swayV = 0;
    if (c.mesh) c.mesh.setMatrixAt(c.id, M4.compose(V.set(c.x, c.y, c.z), Q, S));
    if (c.bits.length) {
      M4.compose(V.set(c.x, c.y, c.z), Q, S); const sprung = c.dive || c.sway ? B4.compose(V, BQ.setFromEuler(E.set(c.pitch + c.dive, c.yaw, c.sway)), S) : M4;
      for (const b of c.bits) {
        if (!b.hub) { b.m.setMatrixAt(b.id, sprung); continue; }
        WQ.setFromAxisAngle(XA, c.spin); if (b.hub.z > 0) WQ.premultiply(SQ.setFromAxisAngle(YA, c.steer ?? 0));
        b.m.setMatrixAt(b.id, W4.compose(b.hub, WQ, S).premultiply(M4));
      }
    }
    if (c.obj && c.bike) { // leans into bends as hard as its speed asks for
      const d = Math.atan2(Math.sin(c.yaw - (c.yaw0 ?? c.yaw)), Math.cos(c.yaw - (c.yaw0 ?? c.yaw))); const dt = Math.max(0.008, Math.min(0.1, this.time - (c.time0 ?? 0))); c.time0 = this.time; c.yaw0 = c.yaw; c.lean = (c.lean ?? 0) + (Math.max(-0.6, Math.min(0.6, -Math.atan(c.v * d / dt / 9.8))) - (c.lean ?? 0)) * Math.min(1, dt * 4);
      c.obj.position.set(c.x, c.y, c.z); c.obj.quaternion.copy(Q).multiply(SQ.setFromAxisAngle(ZA, c.lean)); for (const w of c.obj.userData.wheels) w.rotation.x = c.spin; c.obj.userData.fork.rotation.y = c.steer ?? 0;
    } else if (c.obj) { c.obj.position.set(c.x, c.y, c.z); c.obj.quaternion.copy(Q); for (const w of (c.obj.userData.wheels ??= [0, 1, 2, 3].map((i) => c.obj!.getObjectByName(`wheel-${i < 2 ? "front" : "back"}-${i % 2 ? "right" : "left"}`)).filter(Boolean)) as THREE.Object3D[]) w.rotation.set(c.spin, w.position.z > 0 ? c.steer ?? 0 : 0, 0, "YXZ"); }
    c.body.setNextKinematicTranslation({ x: c.x, y: c.y, z: c.z });
    c.body.setNextKinematicRotation({ x: Q.x, y: Q.y, z: Q.z, w: Q.w });
  }
}
