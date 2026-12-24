// Landmarks and street furniture built from Patch models, at their real places: São Jorge castle's walls,
// airliners on the airport's aprons, fountains in Rossio and Comércio, kiosks at the miradouros, traffic
// lights at the mapped signals, and benches, bins, signs and festa lanterns along the streets.
import { mulberry32 } from "../core/math";
import { heightAt } from "./heightmap";
import { AIRPORT, CASTLE, districtAt, groundAt, landDistance } from "./layout";
import { edges, nodes } from "./roads";
import { addBuilding, addProp, allBuildings, footprintFree, occAt, reserve, Style } from "./cityGen";
import { prepared } from "./kits";
import { addStaticBox } from "./chunks";
import { data, G } from "./data";

/** A solid landmark: a Building with a model, so it gets a box collider and a distant LOD box. */
function solid(key: string, x: number, z: number, rot: number, s = 1, opts: { y?: number; always?: boolean; reserveIt?: boolean } = {}) {
  const p = prepared.get(key);
  if (!p) return false;
  const w = p.size.x * s, d = p.size.z * s, h = p.size.y * s;
  const y = opts.y ?? heightAt(x, z);
  addBuilding({
    x, z, w, d, rot, y0: y - 1.5, h: h + 1.5, color: p.avgColor.getHex(), style: Style.Plain, roof: 0, roofColor: 0, seed: 0.5,
    model: key, ms: s, my: y, tint: 0xffffff, always: opts.always ?? true,
  });
  if (opts.reserveIt !== false) reserve(x, z, w, d, rot);
  return true;
}
/** Small decoration (optionally with a thin collider). */
let propCount = 0;
function prop(key: string, x: number, z: number, rot: number, s = 1, collide = false, y?: number) {
  const p = prepared.get(key);
  if (!p) return;
  const gy = y ?? heightAt(x, z);
  addProp({ key, x, y: gy, z, rot, s });
  propCount++;
  if (collide) addStaticBox({ x, y: gy + (p.size.y * s) / 2, z, hx: Math.max(0.15, (p.size.x * s) / 2), hy: (p.size.y * s) / 2, hz: Math.max(0.15, (p.size.z * s) / 2), rot });
}
/** Remove generated building boxes whose centre is within r of (x,z). */
function clearArea(x: number, z: number, r: number) {
  for (let i = allBuildings.length - 1; i >= 0; i--) {
    const b = allBuildings[i];
    if (!b.model && Math.hypot(b.x - x, b.z - z) < r) allBuildings.splice(i, 1);
  }
}

/** every traffic light placed: where, which way it faces, its junction and the axis of the road it controls */
export const SIGNALS: { x: number; z: number; y: number; yaw: number; node: number; ew: boolean }[] = [];

export function placeLandmarks() {
  const rnd = mulberry32(1147); // the year the castle was taken
  const LM = data.world.landmarks;

  // ---- Castelo de São Jorge: curtain wall with square towers and a hexagonal keep on the hilltop ----
  const wall = prepared.get("cWall");
  if (wall) {
    const S = 2.2, R = 62, pw = wall.size.x * S;
    clearArea(CASTLE.x, CASTLE.z, R - 6);
    const n = Math.floor((Math.PI * 2 * R) / pw);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const x = CASTLE.x + Math.cos(a) * R, z = CASTLE.z + Math.sin(a) * R * 0.8;
      const rot = Math.atan2(-Math.cos(a), -Math.sin(a));
      const y = heightAt(x, z) - 0.8;
      const key = i % 7 === 0 ? "cTower" : i === Math.floor(n / 4) ? "cGate" : "cWall";
      solid(key, x, z, rot, S, { y, reserveIt: true });
      if (key === "cTower") { const t = prepared.get("cTower")!; prop("cTowerTop", x, z, rot, S, false, y + t.size.y * S); }
    }
    const k = prepared.get("cHexBase"), km = prepared.get("cHexMid");
    if (k && km) {
      const y = heightAt(CASTLE.x, CASTLE.z) - 0.5, KS = 3;
      solid("cHexBase", CASTLE.x, CASTLE.z, 0, KS, { y });
      prop("cHexMid", CASTLE.x, CASTLE.z, 0, KS, false, y + k.size.y * KS);
      prop("cHexTop", CASTLE.x, CASTLE.z, 0, KS, false, y + (k.size.y + km.size.y) * KS);
      prop("cFlag", CASTLE.x + 6, CASTLE.z, 0, KS, false, y + (k.size.y + km.size.y) * KS);
    }
  }

  // ---- Airport: airliners parked on the aprons, windsocks and guard lights along runway 02/20 ----
  // a mix of sizes: light twins, regional jets, narrow-bodies, wide-bodies and a jumbo-sized wide-body
  const planes: [string, number][] = [["aWidebody", 1.25], ["aLiner", 0.62], ["aLiner", 1], ["aTwin", 1], ["aWidebody", 1], ["aLiner", 0.78], ["aWidebody", 0.85], ["aLiner", 1.12]];
  let placed = 0;
  const pyaw = AIRPORT.yaw + Math.PI / 2;
  for (let z = -7000; z < -3000 && placed < 16; z += 37) for (let x = 900; x < 3600 && placed < 16; x += 41) {
    if (groundAt(x, z) !== G.Apron) continue;
    const [key, ps] = planes[placed % planes.length], p = prepared.get(key);
    if (!p) continue;
    const w = p.size.x * ps + 6, d = p.size.z * ps + 6;
    // the whole footprint on apron, clear of buildings
    let ok = true;
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]]) {
      const c = Math.cos(pyaw), s = Math.sin(pyaw);
      const px = x + (u * w / 2) * c + (v * d / 2) * s, pz = z - (u * w / 2) * s + (v * d / 2) * c;
      if (groundAt(px, pz) !== G.Apron) ok = false;
    }
    if (!ok || !footprintFree(x, z, w, d, pyaw, -1)) continue;
    solid(key, x, z, pyaw, ps, { y: heightAt(x, z) });
    placed++;
  }
  const L = AIRPORT.len;
  prop("aWindsock", AIRPORT.at(90, -60).x, AIRPORT.at(90, -60).z, 0.6, 1, true);
  prop("aWindsock", AIRPORT.at(L - 90, -60).x, AIRPORT.at(L - 90, -60).z, 0.6, 1, true);
  for (let t = 10; t < L; t += 60) for (const o of [-27, 27]) { const p = AIRPORT.at(t, o); prop("aGuard", p.x, p.z, AIRPORT.yaw + (o > 0 ? 0 : Math.PI), 1); }

  // ---- Plazas & miradouros ----
  const at = (k: string) => LM[k];
  const plaza = (k: string, f: (x: number, z: number) => void) => { const p = at(k); if (p) f(p.x, p.z); };
  plaza("rossio", (x, z) => { prop("pFountain", x - 40, z - 10, 0, 1.8, true); prop("pFountain", x + 40, z + 10, 0, 1.8, true); });
  // Praça do Comércio's centre is the equestrian statue (monuments.ts), not a fountain
  plaza("sao_pedro", (x, z) => { prop("pCoffee", x, z, Math.PI / 2, 1, true); for (let i = 0; i < 5; i++) prop("kBench", x - 18 + i * 8, z + 8, 0, 1.1); });
  plaza("santa_luzia", (x, z) => { prop("pIce", x, z, 0, 1, true); for (let i = 0; i < 4; i++) prop("kBench", x - 12 + i * 8, z + 6, Math.PI, 1.1); });
  plaza("graca", (x, z) => prop("pCoffee", x, z, 0, 1, true));
  plaza("senhora_monte", (x, z) => { for (let i = 0; i < 4; i++) prop("kBench", x - 12 + i * 8, z, 0, 1.1); });
  plaza("padrao", (x, z) => prop("pCafe", x + 60, z - 30, 0, 1, true));
  plaza("cais_sodre", (x, z) => prop("pCafe", x, z + 40, 0, 1, true));

  // ---- Traffic lights at the mapped signals ----
  for (const n of nodes) {
    if (!n.light) continue;
    for (const ei of n.edges) {
      const e = edges[ei];
      if (e.bridge || e.kind === "pedestrian") continue;
      const o = nodes[e.a === n.id ? e.b : e.a];
      const len = Math.hypot(o.x - n.x, o.z - n.z);
      if (len < 15) continue;
      const dx = (o.x - n.x) / len, dz = (o.z - n.z) / len;
      // on the right of traffic arriving at the junction along this edge
      const x = n.x + dx * 9 + dz * (e.width / 2 + 1.2), z = n.z + dz * 9 - dx * (e.width / 2 + 1.2);
      if (landDistance(x, z) < 2 || occAt(x, z)) continue;
      prop("rLight", x, z, Math.atan2(dx, dz), 1, true);
      SIGNALS.push({ x, z, y: heightAt(x, z), yaw: Math.atan2(dx, dz), node: n.id, ew: Math.abs(o.x - n.x) > Math.abs(o.z - n.z) });
    }
  }
  // ---- Street furniture and festa decorations: dense in the old town, sparse elsewhere, capped ----
  const CAP = 26000;
  for (const e of edges) {
    if (propCount > CAP) break;
    if (e.kind === "dirt" || e.bridge || e.kind === "motorway" || e.len < 24) continue;
    const a = nodes[e.a], b = nodes[e.b];
    const tx = (b.x - a.x) / e.len, tz = (b.z - a.z) / e.len;
    const d = districtAt((a.x + b.x) / 2, (a.z + b.z) / 2);
    if (d === "river" || d === "airport" || d === "monsanto") continue;
    const old = d === "alfama" || d === "baixa" || d === "bairro";
    if (!old && d !== "belem" && d !== "nacoes" && rnd() < 0.55) continue;
    const festa = d === "alfama" || (d === "bairro" && e.kind === "alley");
    const step = festa ? 14 : old ? 30 : 48;
    for (let t = 10, k = 0; t < e.len - 10; t += step, k++) {
      const side = k % 2 ? 1 : -1;
      const off = e.width / 2 + (e.kind === "alley" ? 0.5 : 1.3);
      const x = a.x + tx * t - tz * off * side, z = a.z + tz * t + tx * off * side;
      if (landDistance(x, z) < 3 || occAt(x, z)) continue;
      const face = Math.atan2(tz * side, -tx * side); // faces the road
      if (festa) {
        prop(rnd() < 0.8 ? "tLantern" : "tBanner", x, z, face, 1, false);
        if (rnd() < 0.04) prop(rnd() < 0.5 ? "tStallR" : "tStallG", x - tz * side * 1.5, z + tx * side * 1.5, face, 1, true);
      } else {
        const r = rnd();
        if (r < 0.22) prop("kBench", x, z, face + Math.PI, 1.1);
        else if (r < 0.4) prop("kTrash", x, z, face, 1);
        else if (r < 0.5) prop("kHydrant", x, z, face, 1);
        else if (r < 0.56 && e.kind === "street") prop("rSign", x, z, face, 1, true);
        else if (r < 0.6 && e.kind === "alley") prop("rDumpster", x, z, face, 1, true);
        else if (r < 0.68 && (d === "belem" || d === "nacoes" || d === "avenidas")) prop("kBush", x, z, face, 1.3);
      }
    }
  }
  // highway signs along the motorways
  for (const e of edges) {
    if (e.kind !== "motorway" || e.bridge || e.len < 120 || rnd() > 0.35) continue;
    const a = nodes[e.a], b = nodes[e.b];
    const tx = (b.x - a.x) / e.len, tz = (b.z - a.z) / e.len;
    const off = e.width / 2 + 2.5;
    const x = a.x + tx * 60 + tz * off, z = a.z + tz * 60 - tx * off;
    if (landDistance(x, z) > 4 && !occAt(x, z)) prop("rHwy", x, z, Math.atan2(-tx, -tz), 1, true);
  }
  return propCount;
}
