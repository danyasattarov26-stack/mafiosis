// Ambient air traffic: airliners land on runway 02 over the city and take off from it; widebodies, jumbos,
// business jets and now and then a record-size freighter cross high over Lisbon; helicopters tour the
// sights; light planes follow the coast; fighter pairs make fast passes up the river. Purely scripted
// paths (no physics), a handful of draw calls. Each keeps a short trail and a callsign for the map's
// live radar.
import * as THREE from "three";
import { downed } from "../vehicles/wreck";
import { fighter } from "../vehicles/fighter";
import { instance, fitObject, ModelKey } from "../core/assets";
import { AIRPORT as A } from "../world/layout";
import { heightAt } from "../world/heightmap";
import { WORLD_X0, WORLD_X1, WORLD_Z0, WORLD_Z1 } from "../config";

type Kind = "arrive" | "depart" | "cross" | "route";
export type AirClass = "airliner" | "heavy" | "bizjet" | "heli" | "light" | "fighter";
interface Plane {
  root: THREE.Object3D; rotors: THREE.Object3D[]; kind: Kind; cls: AirClass; call: string; t: number; wait: number; v: number; len: number;
  p: THREE.Vector3; dir: THREE.Vector3; bank: number; a?: THREE.Vector3; b?: THREE.Vector3; alt?: number;
  // route flying: waypoints, which one is next, heading, height above ground, loop or fly off the end
  wps?: { x: number; z: number }[]; wi?: number; yaw?: number; agl?: number; loop?: boolean; turn?: number;
  trail: number[]; trailT: number;
}

const GLIDE = Math.tan((3 * Math.PI) / 180), L = new THREE.Vector3();

// sights for the helicopter tours and the coastal flights (x east, z south, metres from 38.735 N 9.16 W)
const P = {
  belem: { x: -4863, z: 4799 }, bridge: { x: -1511, z: 4799 }, cristo: { x: -964, z: 6225 }, comercio: { x: 2041, z: 3041 },
  castelo: { x: 2310, z: 2333 }, expo: { x: 5645, z: -3129 }, luz: { x: -2145, z: -1953 }, monsanto: { x: -4200, z: 900 },
  cascais: { x: -22700, z: 4100 }, estoril: { x: -18800, z: 4500 }, caxias: { x: -10500, z: 5200 }, vasco: { x: 8200, z: -6500 },
};
const TOURS = [
  [P.comercio, P.castelo, P.expo, P.vasco, P.expo, P.castelo],
  [P.belem, P.bridge, P.cristo, P.comercio, P.bridge],
  [P.luz, P.monsanto, P.belem, P.bridge, P.comercio, P.castelo],
];
const COAST = [P.cascais, P.estoril, P.caxias, P.belem, P.bridge, P.comercio, P.expo, P.vasco, P.expo, P.comercio, P.bridge, P.belem, P.caxias, P.estoril];

const AIRLINES = ["TAP", "SAT", "EZY", "RYR", "IBE", "AFR", "DLH", "BAW", "KLM", "UAE"];
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const callsign = (cls: AirClass) =>
  cls === "heli" ? `CS-H${String.fromCharCode(65 + Math.floor(Math.random() * 26))}${String.fromCharCode(65 + Math.floor(Math.random() * 26))}`
  : cls === "light" ? `CS-A${String.fromCharCode(65 + Math.floor(Math.random() * 26))}${String.fromCharCode(65 + Math.floor(Math.random() * 26))}`
  : cls === "fighter" ? `ASA${10 + Math.floor(Math.random() * 89)}`
  : cls === "bizjet" ? `CS-D${String.fromCharCode(65 + Math.floor(Math.random() * 26))}${String.fromCharCode(65 + Math.floor(Math.random() * 26))}`
  : `${pick(AIRLINES)}${100 + Math.floor(Math.random() * 8900)}`;

/** a model sized and turned so its nose points along local +z */
function craftModel(key: ModelKey, len: number, noseYaw = 0) {
  const root = new THREE.Group(), rotors: THREE.Object3D[] = [];
  if (key === "fighterOrange" || key === "fighterSand") { const f = fighter(key === "fighterSand" ? 1 : 0); f.surfaces.set(0, 0, 0, 0, 0, 0.6, 0); f.traverse((o) => { if (o.name.startsWith("gear")) o.visible = false; }); f.position.y = -2; root.add(f); return { root, rotors }; }
  const m = instance(key);
  if (m) {
    fitObject(m, len, "length");
    m.rotation.y = noseYaw;
    root.add(m);
    m.traverse((o) => { if (/^rotor(-main)?$/i.test(o.name)) rotors.push(o); });
  }
  return { root, rotors };
}

export class AirTraffic {
  planes: Plane[] = [];
  private elev: number;
  constructor(private scene: THREE.Scene, low: boolean) {
    this.elev = Math.max(heightAt(A.a.x, A.a.z), heightAt(A.b.x, A.b.z));
    // [kind, class, model, length, nose yaw]
    const fleet: [Kind, AirClass, ModelKey, number, number][] = [
      ["arrive", "airliner", "airliner", 34, 0], ["arrive", "heavy", "airliner", 62, 0], ["arrive", "airliner", "airliner", 38, 0],
      ["depart", "airliner", "airliner", 36, 0], ["depart", "heavy", "airliner", 70, 0], ["depart", "bizjet", "jet", 21, 0],
      ["cross", "heavy", "airliner", 72, 0], ["cross", "airliner", "airliner", 40, 0], ["cross", "bizjet", "jet", 20, 0], ["cross", "heavy", "airliner", 92, 0],
      ["route", "heli", "heli", 12, 0], ["route", "heli", "heliPolice", 13, 0], ["route", "heli", "heli", 12, 0],
      ["route", "light", "propPlane", 11, 0], ["route", "light", "propPlane", 7, 0],
      ["route", "fighter", "fighterOrange", 15, Math.PI / 2], ["route", "fighter", "fighterSand", 15, Math.PI / 2],
    ];
    const list = low ? fleet.filter((_, i) => i % 2 === 0) : fleet;
    list.forEach(([k, cls, key, len, nose], i) => {
      const { root, rotors } = craftModel(key, len, nose);
      root.visible = false;
      this.scene.add(root);
      const pl: Plane = { root, rotors, kind: k, cls, call: callsign(cls), t: 0, wait: 5 + i * 9 + Math.random() * 20, v: 0, len, p: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, 1), bank: 0, trail: [], trailT: 0 };
      this.planes.push(pl);
      // most start mid-flight so the sky isn't empty at boot
      if (k !== "depart" && cls !== "fighter") { pl.wait = 0; this.start(pl, 0.15 + Math.random() * 0.6, i); }
    });
  }

  private start(pl: Plane, frac = 0, i = 0) {
    pl.root.visible = true;
    pl.trail.length = 0;
    pl.call = callsign(pl.cls);
    if (pl.kind === "arrive") { pl.t = -24000 + 24000 * frac; pl.v = 78; }
    else if (pl.kind === "depart") { pl.t = 150; pl.v = 0; }
    else if (pl.kind === "cross") {
      // a straight line across the map at cruise height
      const side = Math.random() < 0.5;
      const r = () => Math.random();
      pl.a = side ? new THREE.Vector3(WORLD_X0 - 4000, 0, WORLD_Z0 + r() * (WORLD_Z1 - WORLD_Z0)) : new THREE.Vector3(WORLD_X0 + r() * (WORLD_X1 - WORLD_X0), 0, WORLD_Z0 - 4000);
      pl.b = side ? new THREE.Vector3(WORLD_X1 + 4000, 0, WORLD_Z0 + r() * (WORLD_Z1 - WORLD_Z0)) : new THREE.Vector3(WORLD_X0 + r() * (WORLD_X1 - WORLD_X0), 0, WORLD_Z1 + 4000);
      if (Math.random() < 0.5) [pl.a, pl.b] = [pl.b, pl.a];
      pl.alt = pl.len > 80 ? rnd(1200, 1800) : rnd(1800, 3600);
      pl.v = pl.len > 80 ? 150 : pl.cls === "bizjet" ? 200 : 180; pl.t = frac * pl.a.distanceTo(pl.b);
    } else {
      // waypoint flying: helicopters loop a sightseeing tour, light planes the coast, fighters a pass up the river
      let wps: { x: number; z: number }[];
      if (pl.cls === "heli") { wps = TOURS[i % TOURS.length].map((w) => ({ x: w.x + rnd(-150, 150), z: w.z + rnd(-150, 150) })); pl.agl = rnd(130, 220); pl.v = rnd(45, 58); pl.turn = 0.5; pl.loop = true; }
      else if (pl.cls === "light") { wps = COAST.map((w) => ({ x: w.x, z: w.z + 300 + rnd(-200, 200) })); pl.agl = rnd(300, 500); pl.v = rnd(48, 60); pl.turn = 0.25; pl.loop = true; }
      else {
        const east = Math.random() < 0.5, lane = rnd(-300, 300);
        wps = [{ x: -26000, z: 5200 + lane }, P.caxias, P.belem, P.bridge, P.comercio, P.expo, { x: 9000, z: -14000 + lane }, { x: 2000, z: -24000 }];
        if (!east) wps.reverse();
        wps = wps.map((w) => ({ x: w.x, z: w.z + lane }));
        pl.agl = rnd(220, 380); pl.v = rnd(210, 250); pl.turn = 0.45; pl.loop = false;
      }
      pl.wps = wps;
      pl.wi = Math.floor(frac * (wps.length - 1));
      const a = wps[pl.wi], b = wps[(pl.wi + 1) % wps.length];
      pl.p.set(a.x, heightAt(a.x, a.z) + pl.agl!, a.z);
      pl.yaw = Math.atan2(b.x - a.x, b.z - a.z);
      pl.wi = (pl.wi + 1) % wps.length;
    }
  }

  update(dt: number) {
    for (const pl of this.planes) {
      if (pl.wait > 0) { pl.wait -= dt; if (pl.wait <= 0) this.start(pl, 0, this.planes.indexOf(pl)); continue; }
      const prev = pl.p.clone();
      let done = false, bank = 0;
      if (pl.kind === "arrive") {
        // 3° glide down the runway axis, flare, touch down ~400 m in, brake and roll out
        const td = 400;
        if (pl.t < td) pl.v = Math.max(70, pl.v - dt * 0.4);
        else pl.v = Math.max(12, pl.v - dt * 2.6);
        pl.t += pl.v * dt;
        const h = pl.t < td ? (td - pl.t) * GLIDE : 0;
        // a gentle curve on the far approach so they don't all come in straight from the sea
        const side = pl.t < -9000 ? -Math.pow((-9000 - pl.t) / 15000, 2) * 4000 : 0;
        const q = A.at(pl.t, side);
        pl.p.set(q.x, this.elev + h + pl.len * 0.075, q.z);
        bank = pl.t < -9000 ? 0.18 : 0;
        if (pl.t > 2600) done = true;
      } else if (pl.kind === "depart") {
        // roll, rotate at 75 m/s, climb at 7° and turn west out over the river
        pl.v = Math.min(95, pl.v + dt * (pl.v < 75 ? 2.4 : 1.2));
        pl.t += pl.v * dt;
        const lift = pl.t - 1900;
        const h = lift > 0 ? lift * 0.12 : 0;
        const turn = pl.t > 6000 ? Math.pow((pl.t - 6000) / 12000, 2) * 9000 : 0;
        const q = A.at(pl.t, -turn);
        pl.p.set(q.x, this.elev + h + pl.len * 0.075, q.z);
        bank = pl.t > 6000 ? -0.22 : 0;
        if (pl.t > 26000) done = true;
      } else if (pl.kind === "cross") {
        pl.t += pl.v * dt;
        const D = pl.a!.distanceTo(pl.b!);
        pl.p.lerpVectors(pl.a!, pl.b!, pl.t / D); pl.p.y = pl.alt!;
        if (pl.t > D) done = true;
      } else {
        // steer toward the next waypoint at a limited turn rate, hold height above the ground
        const w = pl.wps![pl.wi!];
        const want = Math.atan2(w.x - pl.p.x, w.z - pl.p.z);
        let d = want - pl.yaw!;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        const rate = Math.max(-pl.turn!, Math.min(pl.turn!, d * 1.5));
        pl.yaw! += rate * dt;
        pl.p.x += Math.sin(pl.yaw!) * pl.v * dt; pl.p.z += Math.cos(pl.yaw!) * pl.v * dt;
        const gy = Math.max(heightAt(pl.p.x, pl.p.z), 0) + pl.agl!;
        pl.p.y += (gy - pl.p.y) * Math.min(1, dt * 0.6);
        bank = pl.cls === "heli" ? -rate * 0.35 : -rate * 1.4;
        if (Math.hypot(w.x - pl.p.x, w.z - pl.p.z) < Math.max(150, pl.v * 2.2)) {
          pl.wi! += 1;
          if (pl.wi! >= pl.wps!.length) { if (pl.loop) pl.wi = 0; else done = true; }
        }
        for (const r of pl.rotors) r.rotation.y += 30 * dt;
      }
      if (done) { pl.root.visible = false; pl.wait = pl.cls === "fighter" ? rnd(60, 140) : rnd(20, 70); continue; }
      if (prev.lengthSq() > 0 && prev.distanceToSquared(pl.p) > 1e-4) pl.dir.subVectors(pl.p, prev).normalize();
      pl.bank += (bank - pl.bank) * Math.min(1, dt * 1.5);
      pl.root.position.copy(pl.p);
      // helicopters stay level-ish and nose down a little; everything else points along its path
      if (pl.cls === "heli") { L.set(pl.p.x + pl.dir.x, pl.p.y - 0.12, pl.p.z + pl.dir.z); pl.root.lookAt(L); }
      else pl.root.lookAt(L.copy(pl.p).add(pl.dir));
      pl.root.rotateZ(pl.bank);
      // trail for the radar: a point every 2 s, the last 40
      pl.trailT -= dt;
      if (pl.trailT <= 0) { pl.trailT = 2; pl.trail.push(pl.p.x, pl.p.z); if (pl.trail.length > 80) pl.trail.splice(0, 2); }
    }
  }

  /** shot down: gone in the blast, a new one turns up later */
  kill(pl: Plane) { downed.hook?.(pl.root, pl.dir.clone().multiplyScalar(pl.v), pl.cls === "heavy" ? 62 : pl.cls === "light" || pl.cls === "heli" ? 11 : pl.cls === "fighter" ? 15 : pl.cls === "bizjet" ? 21 : 38); pl.root.visible = false; pl.trail.length = 0; pl.wait = 90 + Math.random() * 60; }

  /** where they are, for the map */
  blips() {
    return this.planes.filter((p) => p.root.visible).map((p) => ({
      x: p.p.x, z: p.p.z, yaw: Math.atan2(p.dir.x, p.dir.z), cls: p.cls, call: p.call, trail: p.trail,
      alt: Math.max(0, p.p.y - Math.max(0, heightAt(p.p.x, p.p.z))), kmh: p.v * 3.6,
    }));
  }
}
