// AI traffic: cars, vans, trucks, motorbikes and the odd sports car drive the road graph on the right-hand lane,
// follow each other, stop at red lights and for the player. About a third have somewhere to be: they route to
// a destination, pull in at the kerb and either turn into a garage or park outside a shop for a while.
// Kenney vehicles share one BatchedMesh, Road Dodger cars and bikes a second; a few showroom cars are meshes.
import * as THREE from "three";
import type RAPIER from "@dimforge/rapier3d-compat";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { R, world, groups, G_VEHICLE, G_PLAYER, G_PED, G_STATIC } from "../core/physics";
import { edges, nodes, RoadEdge } from "../world/roads";
import { inAirfield } from "../world/layout";
import { WORLD_X0, WORLD_Z0 } from "../config";
import { heightAt } from "../world/heightmap";
import { prepared, makeGroupMaterial } from "../world/kits";
import { rdGeometry, RdName } from "../world/rdCars";
import { carVisual } from "../vehicles/car";

// [traffic key, weight]
const MIX: [string, number][] = [
  ["car_sedan", 5], ["car_hatchback-sports", 2], ["car_taxi", 4], ["car_van", 2], ["car_suv", 2], ["car_police", 1],
  ["car_truck", 2], ["car_delivery", 2], ["car_garbage-truck", 1], ["car_ambulance", 1], ["car_race", 1], ["car_race-future", 1],
  ["rd_super", 1], ["rd_wedge", 1], ["rd_muscle", 1], ["rd_hatch", 1], ["rd_volt", 1], ["rd_pickup", 1], ["bike", 3],
];
const PAINT = [0xffffff, 0xd8d8d8, 0x2b2f36, 0x9a1f1f, 0x2d4f8a, 0xe9e3d3, 0x4c6b4a, 0xb8b0a0];
const RD_PAINT = [0xd63a34, 0xf0be28, 0x38a876, 0x965cde, 0xe8e8ec, 0x2d4f8a, 0x1e1f24];
const SPEED: Record<string, number> = { street: 10, avenue: 14, motorway: 24, alley: 6, dirt: 7 };
const DRIVE = (k: string) => k === "street" || k === "avenue" || k === "motorway";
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
  mesh: THREE.BatchedMesh | null; id: number; obj: THREE.Object3D | null;
  body: RAPIER.RigidBody; half: THREE.Vector3; alive: boolean; bike: boolean; heavy: boolean;
  /** errand: the route (node ids still to visit), where on the last edge to stop, and what happens there */
  path: number[] | null; goalEdge: RoadEdge | null; goalT: number; errand: Errand | null;
  /** 0 driving, 1 pulling in at the kerb, 2 parked, 3 turning into the garage */
  phase: number; timer: number; kerb: number;
  /** the road picked for the next junction (chosen ahead so the car can slow for the turn) */
  next: RoadEdge | null;
}

function pick(i: number) {
  const tot = MIX.reduce((s, m) => s + m[1], 0);
  let r = ((i * 7919) % 1000) / 1000 * tot;
  for (const [k, w] of MIX) { if ((r -= w) < 0) return k; }
  return MIX[0][0];
}

export class Traffic {
  cars: Car[] = [];
  mesh: THREE.BatchedMesh;
  meshB: THREE.BatchedMesh;
  private grid = new Map<number, RoadEdge[]>();
  time = 0;
  /** cars exist within this distance of the focus */
  range = 270;

  constructor(private scene: THREE.Scene, count: number, private shadows: boolean) {
    for (const e of edges) {
      if (!DRIVE(e.kind)) continue;
      const a = nodes[e.a], b = nodes[e.b];
      if (inAirfield((a.x + b.x) / 2, (a.z + b.z) / 2) || e.len < 12) continue;
      const k = this.cell((a.x + b.x) / 2, (a.z + b.z) / 2);
      if (!this.grid.has(k)) this.grid.set(k, []);
      this.grid.get(k)!.push(e);
    }
    const keys = Array.from({ length: count }, (_, i) => pick(i));
    // Kenney kit: one batch
    const kk = [...new Set(keys.filter((k) => k.startsWith("car_")))].filter((k) => prepared.get(k));
    let v = 0, ix = 0;
    for (const k of kk) { const g = prepared.get(k)!.geometry; v += g.attributes.position.count; ix += g.index!.count; }
    this.mesh = new THREE.BatchedMesh(count, Math.max(v, 3), Math.max(ix, 3), makeGroupMaterial("cars"));
    const gid = new Map<string, number>();
    for (const k of kk) gid.set(k, this.mesh.addGeometry(prepared.get(k)!.geometry));
    // Road Dodger cars in a few paints, and bikes with riders: a second batch
    const geoB = new Map<string, THREE.BufferGeometry>();
    keys.forEach((k, i) => {
      if (k.startsWith("rd_")) { const p = RD_PAINT[i % RD_PAINT.length], g = rdGeometry(k.slice(3) as RdName, p); if (g) geoB.set(k + p, g); }
    });
    const bike = this.bikeGeometry();
    if (bike) geoB.set("bike", bike);
    v = 0; ix = 0;
    for (const g of geoB.values()) { v += g.attributes.position.count; ix += g.index!.count; }
    this.meshB = new THREE.BatchedMesh(count, Math.max(v, 3), Math.max(ix, 3), makeGroupMaterial("poly"));
    const gidB = new Map<string, number>();
    for (const [k, g] of geoB) gidB.set(k, this.meshB.addGeometry(g));
    for (const m of [this.mesh, this.meshB]) { m.castShadow = shadows; m.receiveShadow = true; m.frustumCulled = false; scene.add(m); }
    keys.forEach((key, i) => {
      let mesh: THREE.BatchedMesh | null = null, id = -1, size: THREE.Vector3 | null = null;
      if (key.startsWith("car_") && gid.has(key)) {
        mesh = this.mesh; id = mesh.addInstance(gid.get(key)!);
        const p = prepared.get(key)!; size = p.size;
        const plain = ["car_taxi", "car_police", "car_ambulance", "car_garbage-truck"].includes(key);
        mesh.setColorAt(id, C.set(plain ? 0xffffff : PAINT[i % PAINT.length]));
      } else {
        const gk = key === "bike" ? "bike" : key + RD_PAINT[i % RD_PAINT.length];
        if (!gidB.has(gk)) return;
        mesh = this.meshB; id = mesh.addInstance(gidB.get(gk)!);
        mesh.setColorAt(id, C.set(0xffffff));
        const g = geoB.get(gk)!; size = g.boundingBox!.getSize(new THREE.Vector3());
      }
      mesh.setVisibleAt(id, false);
      this.add(key, mesh, id, null, size!);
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
    this.cars.push({ key, e: edges[0], from: 0, to: 0, t: 0, v: 0, vmax: 10, x: 0, y: -500, z: 0, yaw: 0, pitch: 0, mesh, id, obj, body, half, alive: false,
      bike: key === "bike", heavy: /truck|delivery|garbage/.test(key), path: null, goalEdge: null, goalT: 0, errand: null, phase: 0, timer: 0, kerb: 0, next: null });
  }

  /** the motorbike with a helmeted rider sat on it (boxes, vertex-coloured like the bike) */
  private bikeGeometry() {
    const p = prepared.get("trBike");
    if (!p) return null;
    const s = p.size, seatY = s.y * 0.62, seatZ = -s.z * 0.08;
    const part = (w: number, h: number, d: number, x: number, y: number, z: number, col: number, rx = 0) => {
      const g = new THREE.BoxGeometry(w, h, d); g.rotateX(rx); g.translate(x, y, z); g.deleteAttribute("uv");
      const c = new THREE.Color(col), n = g.attributes.position.count, a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
      g.setAttribute("color", new THREE.BufferAttribute(a, 3));
      return g;
    };
    const jacket = 0x22252c, jeans = 0x2c3d5c, helmet = 0xd8d8d8;
    const rider = [
      part(0.42, 0.62, 0.26, 0, seatY + 0.36, seatZ + 0.08, jacket, 0.45), // torso, leaning on the bars
      part(0.3, 0.3, 0.32, 0, seatY + 0.78, seatZ + 0.3, helmet), // helmet
      part(0.16, 0.16, 0.5, 0.15, seatY + 0.1, seatZ + 0.25, jeans), part(0.16, 0.16, 0.5, -0.15, seatY + 0.1, seatZ + 0.25, jeans), // thighs
      part(0.14, 0.45, 0.14, 0.17, seatY - 0.15, seatZ + 0.5, jeans), part(0.14, 0.45, 0.14, -0.17, seatY - 0.15, seatZ + 0.5, jeans), // shins
      part(0.1, 0.1, 0.5, 0.24, seatY + 0.45, seatZ + 0.45, jacket, 0.5), part(0.1, 0.1, 0.5, -0.24, seatY + 0.45, seatZ + 0.45, jacket, 0.5), // arms
    ];
    const g = mergeGeometries([p.geometry, ...rider], false);
    if (!g) return p.geometry;
    g.computeBoundingBox(); g.computeBoundingSphere();
    return g;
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
    this.hide(best);
    this.cooldown.set(best, 3);
    return { key: best.key, x: best.x, y: best.y, z: best.z, yaw: best.yaw, v: best.v };
  }
  private cooldown = new Map<Car, number>();
  /** extra things cars stop for (the tram, the player's car) */
  blockers: { x: number; z: number }[] = [];

  private cell(x: number, z: number) { return Math.floor((x - WORLD_X0) / 100) * 1000 + Math.floor((z - WORLD_Z0) / 100); }

  private show(c: Car, on: boolean) { if (c.mesh) c.mesh.setVisibleAt(c.id, on); if (c.obj) c.obj.visible = on; }
  private hide(c: Car) {
    c.alive = false; this.show(c, false); c.path = null; c.errand = null; c.phase = 0;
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
      c.path = p; c.goalEdge = e; c.goalT = 10 + Math.random() * (e.len - 20);
      c.errand = c.heavy || Math.random() < 0.45 ? "shop" : "garage";
      return;
    }
  }

  /** Put a car on a random lane 70–230 m from the focus. */
  private spawn(c: Car, fx: number, fz: number) {
    for (let k = 0; k < 12; k++) {
      const a = Math.random() * Math.PI * 2, r = 70 + Math.random() * (this.range - 110);
      const list = this.grid.get(this.cell(fx + Math.cos(a) * r, fz + Math.sin(a) * r));
      if (!list) continue;
      const e = list[Math.floor(Math.random() * list.length)];
      if (c.bike && e.kind === "motorway" && Math.random() < 0.7) continue;
      const fwd = e.oneway || Math.random() < 0.5;
      c.e = e; c.from = fwd ? e.a : e.b; c.to = fwd ? e.b : e.a;
      c.t = 4 + Math.random() * (e.len - 8);
      // don't spawn on top of another car
      if (this.cars.some((o) => o !== c && o.alive && o.e === e && o.to === c.to && Math.abs(o.t - c.t) < 9)) continue;
      c.vmax = this.vmax(c, e);
      c.v = c.vmax * 0.7;
      c.alive = true; c.phase = 0; c.kerb = 0; c.path = null; c.errand = null; c.next = null;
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
    const off = lane + c.kerb * (c.e.width / 2 - lane - c.half.x * 0.6);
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
    c.yaw += dy * Math.min(1, k); c.pitch += (pitch - c.pitch) * Math.min(1, k);
    if (c.phase === 3) {
      // into the garage: creep sideways off the road towards the buildings on the right
      const g = c.timer * 1.6;
      c.x = x - dz * g + dx * g * 0.3; c.z = z + dx * g + dz * g * 0.3; c.y = y;
      return;
    }
    c.x += (x - c.x) * Math.min(1, k * 2.5); c.z += (z - c.z) * Math.min(1, k * 2.5); c.y = y;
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

  update(dt: number, focus: THREE.Vector3, player: THREE.Vector3, peds: { x: number; z: number }[]) {
    this.time += dt;
    for (const c of this.cars) {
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
      const a = nodes[c.from], b = nodes[c.to];
      const dx = (b.x - a.x) / c.e.len, dz = (b.z - a.z) / c.e.len;
      let target = c.vmax;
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
      if (!this.green(c.to, c.e) && left > 6) target = Math.min(target, Math.sqrt(2 * 5 * Math.max(0, left - 11)));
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
        if (turn > 0.5) target = Math.min(target, (turn > 2.4 ? 3 : turn > 1.1 ? 6 : 9) + Math.sqrt(2 * 3.5 * Math.max(0, left - 6)));
        // no lights here: give way to whoever reaches the junction first
        if (!n.light && left < 22) {
          for (const o of this.cars) {
            if (o === c || !o.alive || o.to !== c.to || o.e === c.e || o.phase > 0) continue;
            const ol = o.e.len - o.t;
            if (ol < left - 0.5 && ol < 16) { target = Math.min(target, Math.sqrt(2 * 5 * Math.max(0, left - 9))); break; }
          }
        }
      }
      // player or pedestrian in the way
      const block = (px: number, pz: number, ex = 0) => {
        const rx = px - c.x, rz = pz - c.z, along = rx * dx + rz * dz, lat = Math.abs(-rx * dz + rz * dx);
        if (along > 0 && along < 14 + ex && lat < 2.2 + ex * 0.2) target = Math.min(target, Math.sqrt(2 * 7 * Math.max(0, along - 4.5 - ex)));
      };
      block(player.x, player.z);
      for (const p of this.blockers) block(p.x, p.z, 4);
      for (const p of peds) if (Math.abs(p.x - c.x) < 15 && Math.abs(p.z - c.z) < 15) block(p.x, p.z);
      c.v += Math.max(-9 * dt, Math.min((c.bike ? 5 : c.heavy ? 1.8 : 3) * dt, target - c.v));
      if (c.v < 0) c.v = 0;
      c.t += c.v * dt;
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
      this.place(c, dt * 6);
      this.pose(c);
    }
  }

  private pose(c: Car) {
    Q.setFromEuler(E.set(c.pitch, c.yaw, 0));
    if (c.mesh) c.mesh.setMatrixAt(c.id, M4.compose(V.set(c.x, c.y, c.z), Q, S));
    if (c.obj) { c.obj.position.set(c.x, c.y, c.z); c.obj.quaternion.copy(Q); }
    c.body.setNextKinematicTranslation({ x: c.x, y: c.y, z: c.z });
    c.body.setNextKinematicRotation({ x: Q.x, y: Q.y, z: Q.z, w: Q.w });
  }
}
