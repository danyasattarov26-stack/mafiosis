// Drives every road in the map data and reports what a driver would notice: buildings in the carriageway, steps where a
// bridge meets the ground, flooded or impossibly steep stretches, low bridges, dead ends and one-way traps.
//   node tools/road-audit.mjs [out.json]
import fs from "node:fs";
import { D, H, Y, R, C } from "./city-node.mjs";
const { nodes, edges, DRIVABLE, roadY } = R, h = H.heightAt, P = {}, add = (k, x, z, n, extra) => (P[k] ??= []).push([Math.round(x * 10) / 10, Math.round(z * 10) / 10, Math.round(n * 100) / 100, extra]);
// buildings by 64 m cell
const G = new Map(), key = (x, z) => Math.floor(x / 64) * 100003 + Math.floor(z / 64);
C.allBuildings.forEach((b, i) => { const r = Math.hypot(b.w, b.d) / 2; for (let x = Math.floor((b.x - r) / 64); x <= Math.floor((b.x + r) / 64); x++) for (let z = Math.floor((b.z - r) / 64); z <= Math.floor((b.z + r) / 64); z++) { const k = x * 100003 + z; (G.get(k) ?? G.set(k, []).get(k)).push(i); } });
const hit = (x, z) => { for (const i of G.get(key(x, z)) ?? []) { const b = C.allBuildings[i], c = Math.cos(b.rot), s = Math.sin(b.rot), dx = x - b.x, dz = z - b.z; if (Math.abs(dx * c - dz * s) < b.w / 2 && Math.abs(dx * s + dz * c) < b.d / 2) return i; } return -1; };
const near = (x, z) => Math.hypot(x - 1200, z - 2400) < 9000; let km = 0, blockedB = new Set(), stats = { drivable: 0, blockedEdges: 0 };
for (const e of edges) {
  const a = nodes[e.a], b = nodes[e.b], dr = DRIVABLE[e.kind]; if (!dr) continue; stats.drivable++; km += e.len / 1000;
  const ux = (b.x - a.x) / e.len, uz = (b.z - a.z) / e.len; let bad = 0, wet = 0, steep = 0;
  for (let s = 0; s <= e.len; s += 3) { const x = a.x + ux * s, z = a.z + uz * s, y = roadY(e, s / e.len, x, z);
    for (const o of [0, e.width * 0.36, -e.width * 0.36]) { const i = hit(x - uz * o, z + ux * o); if (i >= 0) { const B = C.allBuildings[i]; if (!e.bridge || B.y0 + B.h > y + 0.3) { if (o === 0) { bad = 2; } else bad = Math.max(bad, 1); blockedB.add(i); } } }
    if (!e.bridge && (y < 0.25 || D.data.ground && Y.groundAt(x, z) === 1)) wet++; if (!e.bridge) { const g = Math.abs(h(x + ux * 6, z + uz * 6) - h(x - ux * 6, z - uz * 6)) / 12; steep = Math.max(steep, g); } }
  if (bad) { stats.blockedEdges++; add(bad === 2 ? "building_middle" : "building_side", (a.x + b.x) / 2, (a.z + b.z) / 2, e.len, e.kind); }
  if (wet > 1) add("flooded", (a.x + b.x) / 2, (a.z + b.z) / 2, wet, e.kind); if (steep > 0.3) add("steep", (a.x + b.x) / 2, (a.z + b.z) / 2, steep, e.kind);
  if (e.bridge) { const g = Math.abs(a.y - b.y) / Math.max(1, e.len); if (g > 0.14 && Math.abs(a.y - b.y) > 0.5) add("bridge_steep", a.x, a.z, g, e.len); }
}
// nodes: steps, one-way traps, dead ends that nearly touch another road, folded turns
for (const n of nodes) { const E = [...n.edges].map((i) => edges[i]).filter((e) => DRIVABLE[e.kind]); if (!E.length) continue;
  const br = E.some((e) => e.bridge), gr = E.some((e) => !e.bridge); if (br && gr && Math.abs(n.y - h(n.x, n.z)) > 0.4) add("bridge_step", n.x, n.z, n.y - h(n.x, n.z), E.length);
  const out = E.filter((e) => !e.oneway || e.a === n.id).length, inn = E.filter((e) => !e.oneway || e.b === n.id).length;
  if (E.length > 1 && (!out || !inn)) add("oneway_trap", n.x, n.z, out, inn);
  if (E.length === 1 && near(n.x, n.z)) { let best = 9; R.edgesNear(n.x, n.z, 9, (e) => { if (!DRIVABLE[e.kind] || e.a === n.id || e.b === n.id || e === E[0]) return; const A = nodes[e.a], B = nodes[e.b], l2 = e.len * e.len, t = Math.max(0, Math.min(1, ((n.x - A.x) * (B.x - A.x) + (n.z - A.z) * (B.z - A.z)) / l2)), d = Math.hypot(A.x + (B.x - A.x) * t - n.x, A.z + (B.z - A.z) * t - n.z), y = e.bridge ? A.y + (B.y - A.y) * t : h(n.x, n.z), ny = E[0].bridge ? n.y : h(n.x, n.z); const o = E[0].a === n.id ? E[0].b : E[0].a; if (o === e.a || o === e.b) return; if (Math.abs(y - ny) < 2 && d < best) best = d; }); if (best < 5) add("gap", n.x, n.z, best, E[0].kind); }
}
// pieces of road not joined to the rest
const par = new Int32Array(nodes.length).map((_, i) => i), f = (i) => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; }; for (const e of edges) if (DRIVABLE[e.kind]) par[f(e.a)] = f(e.b);
const len = new Map(); for (const e of edges) if (DRIVABLE[e.kind]) { const r = f(e.a); len.set(r, (len.get(r) ?? 0) + e.len); } const L2 = [...len.values()].sort((p, q) => q - p);
console.log(JSON.stringify({ km: Math.round(km), ...stats, buildingsInRoad: blockedB.size, mainNetwork: Math.round((L2[0] / km) * 0.1 * 100) / 100 + "%", pieces: L2.length, counts: Object.fromEntries(Object.entries(P).map(([k, a]) => [k, [a.length, a.filter((q) => near(q[0], q[1])).length]])) }, null, 1));
if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(P)); process.exit(0);
