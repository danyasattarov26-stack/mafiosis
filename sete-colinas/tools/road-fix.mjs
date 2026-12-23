// Clears the roads: cuts back or splits every building that stands in a carriageway, joins lanes that stop just short of
// the road they lead to, opens one-way traps, and smooths ground that is impossibly steep or under water along a street.
// Rewrites public/data/{buildings,roads,height}.bin in place. Run tools/road-audit.mjs after it.
import fs from "node:fs";
process.env.RAW = "1";
const { D, H, Y, R } = await import("./city-node.mjs");
const { nodes, edges, DRIVABLE, roadY } = R, dir = "public/data/";
const zz = (v) => (v << 1) ^ (v >> 31), B = D.data.bBoxes, n0 = D.data.bCount;
// ---- buildings ----
const out = []; let cut = 0, gone = 0, split = 0;
const half = (e) => (e.kind === "pedestrian" ? 1.5 : e.width / 2 + 0.35);
function inside(b, top) { // carriageway points inside the box, in its own axes
  const [x, z, w, d, rot] = b, c = Math.cos(rot), s = Math.sin(rot), r = Math.hypot(w, d) / 2, P = [];
  R.edgesNear(x, z, r + 8, (e) => {
    if (e.kind === "pedestrian" && w * d > 900) return; const A = nodes[e.a], Q = nodes[e.b], h = half(e), dx = Q.x - A.x, dz = Q.z - A.z, L = e.len;
    let t0 = ((x - A.x) * dx + (z - A.z) * dz) / L; const lo = Math.max(0, t0 - r - h), hi = Math.min(L, t0 + r + h); if (lo > hi) return;
    if (Math.abs((x - A.x) * dz - (z - A.z) * dx) / L > r + h) return;
    for (let k = lo; ; k = Math.min(hi, k + 0.9)) { const px = A.x + dx * k / L, pz = A.z + dz * k / L; let clear = false; if (e.bridge) clear = top < roadY(e, k / L, px, pz) - 0.4;
      if (!clear) for (let j = -4; j <= 4; j++) { const o = j * h / 4, X = px - dz / L * o - x, Z = pz + dx / L * o - z, u = X * c - Z * s, v = X * s + Z * c; if (Math.abs(u) < w / 2 && Math.abs(v) < d / 2) P.push(u, v); }
      if (k >= hi) break; }
  });
  return P;
}
function clear(b, top, depth, put) {
  const [x, z, w, d, rot, h] = b, P = inside(b, top); if (!P.length) return put(b);
  let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9; for (let i = 0; i < P.length; i += 2) { u0 = Math.min(u0, P[i]); u1 = Math.max(u1, P[i]); v0 = Math.min(v0, P[i + 1]); v1 = Math.max(v1, P[i + 1]); }
  const c = Math.cos(rot), s = Math.sin(rot), box = (a0, a1, c0, c1) => { const u = (a0 + a1) / 2, v = (c0 + c1) / 2; return [x + u * c + v * s, z - u * s + v * c, a1 - a0, c1 - c0, rot, h]; }, W = w / 2, V = d / 2, g = 0.15;
  const opts = [box(-W, u0 - g, -V, V), box(u1 + g, W, -V, V), box(-W, W, -V, v0 - g), box(-W, W, v1 + g, V)].map((q) => ({ q, a: q[2] > 2.6 && q[3] > 2.6 ? q[2] * q[3] : 0 }));
  const area = w * d, across = [opts[0].a + opts[1].a, opts[2].a + opts[3].a], best = Math.max(...opts.map((o) => o.a), ...across);
  if (best < area * 0.6 && area > 90 && Math.min(w, d) > 5 && depth < 5) { // a road at a slant: cut in halves and look again
    const p = w > d ? [box(-W, 0, -V, V), box(0, W, -V, V)] : [box(-W, W, -V, 0), box(-W, W, 0, V)]; for (const q of p) clear(q, top, depth + 1, put); return; }
  const two = across[0] >= across[1] ? [opts[0], opts[1]] : [opts[2], opts[3]], one = opts.reduce((p, q) => (q.a > p.a ? q : p));
  if (two[0].a > 14 && two[1].a > 14 && two[0].a + two[1].a > one.a) { put(two[0].q); put(two[1].q); } else if (one.a > 12 && one.a > area * 0.12) put(one.q);
}
for (let k = 0; k < n0; k++) {
  const o = k * 6, b = [B[o], B[o + 1], B[o + 2], B[o + 3], B[o + 4], B[o + 5]], top = H.heightAt(b[0], b[1]) + b[5], got = []; const nm = D.data.bName[k], cl = D.data.bCls[k];
  if (b[2] < 1 || b[3] < 1) continue; clear(b, top, 0, (q) => got.push(q)); got.sort((p, q) => q[2] * q[3] - p[2] * p[3]); if (!got.length) gone++; else if (got.length > 1) split++; else if (got[0] !== b) cut++;
  got.slice(0, 10).forEach((q, i) => out.push([...q, i ? 0xffff : nm, cl]));
}
const ci = (b) => Math.floor((b[0] + 29120) / 320) + Math.floor((b[1] + 42240) / 320) * 1000; for (const b of out) b.push(ci(b)); out.sort((p, q) => p[8] - q[8] || p[0] - q[0]);
{ const n = out.length, buf = Buffer.alloc(8 + n * 19); buf.write("LXB2", 0); buf.writeUInt32LE(n, 4); let px = 0, pz = 0;
  out.forEach((b, i) => { const x = Math.round(b[0] * 10), z = Math.round(b[1] * 10); buf.writeUInt32LE(zz(x - px) >>> 0, 8 + i * 4); buf.writeUInt32LE(zz(z - pz) >>> 0, 8 + n * 4 + i * 4); px = x; pz = z;
    [Math.floor(b[2] * 10), Math.floor(b[3] * 10), Math.round(b[4] * 1e4), Math.round(b[5] * 10), b[6]].forEach((v, j) => buf.writeUInt16LE(v & 0xffff, 8 + n * 8 + j * n * 2 + i * 2)); buf[8 + n * 18 + i] = b[7]; }); fs.writeFileSync(dir + "buildings.bin", buf); }
// ---- roads ----
const raw = fs.readFileSync(dir + "roads.bin"), nn = nodes.length, KINDS = JSON.parse(fs.readFileSync(dir + "roads.json")).kinds, N = nodes.map((q) => [Math.round(q.x * 10), Math.round(q.z * 10)]);
{ let o = 12 + nn * 8 + edges.length * 8; var flags = raw.subarray(o + edges.length, o + edges.length * 2); }
const E = edges.map((e, i) => [e.a, e.b, KINDS.indexOf(e.kind), flags[i], Math.round(e.width * 10), 0]); { const ne = edges.length, o = 12 + nn * 8 + ne * 10 + ne * 2; for (let i = 0; i < ne; i++) E[i][5] = raw.readUInt16LE(o + i * 2); }
const tram = new Set(D.data.world.tram28.map(([x, z]) => `${Math.round(x)},${Math.round(z)}`)), isTram = (e) => tram.has(`${Math.round(nodes[e.a].x)},${Math.round(nodes[e.a].z)}`) && tram.has(`${Math.round(nodes[e.b].x)},${Math.round(nodes[e.b].z)}`);
let joined = 0, opened = 0; const cutAt = new Map();
for (const n of nodes) { const L = [...n.edges].map((i) => edges[i]).filter((e) => DRIVABLE[e.kind]); if (L.length !== 1) continue; const me = L[0], ny = me.bridge ? n.y : H.heightAt(n.x, n.z), far = me.a === n.id ? me.b : me.a; let best = null;
  R.edgesNear(n.x, n.z, 8, (e) => { if (!DRIVABLE[e.kind] || e === me || e.a === n.id || e.b === n.id || e.a === far || e.b === far || e.bridge !== me.bridge) return; const A = nodes[e.a], Q = nodes[e.b], t = Math.max(0, Math.min(1, ((n.x - A.x) * (Q.x - A.x) + (n.z - A.z) * (Q.z - A.z)) / (e.len * e.len))), x = A.x + (Q.x - A.x) * t, z = A.z + (Q.z - A.z) * t, d = Math.hypot(x - n.x, z - n.z);
    if (d < e.width / 2 + 1.2 && Math.abs(H.heightAt(x, z) - ny) < 1.5 && (!best || d < best.d)) best = { d, e, t }; });
  if (!best) continue; joined++; const { e, t } = best, k = [me.kind, me.width];
  if (t * e.len < 3 || (1 - t) * e.len < 3 || isTram(e)) E.push([n.id, t < 0.5 ? e.a : e.b, KINDS.indexOf(k[0]), 0, Math.round(k[1] * 10), 0]); else (cutAt.get(e.id) ?? cutAt.set(e.id, []).get(e.id)).push([t, n.id]);
}
for (const [id, L] of cutAt) { L.sort((p, q) => p[0] - q[0]); const e = E[id], end = e[1]; let from = e[0]; const parts = []; for (const [, v] of L) { if (v === from) continue; parts.push([from, v]); from = v; } parts.push([from, end]); e[1] = parts[0][1]; for (const p of parts.slice(1)) E.push([p[0], p[1], e[2], e[3], e[4], e[5]]); }
{ // one-way traps: the last stretch works both ways
  const O = new Int32Array(nn), I = new Int32Array(nn), G = new Int32Array(nn); for (const e of E) if (DRIVABLE[KINDS[e[2]]]) { G[e[0]]++; G[e[1]]++; O[e[0]]++; I[e[1]]++; if (!(e[3] & 2)) { O[e[1]]++; I[e[0]]++; } }
  for (const e of E) if (e[3] & 2 && DRIVABLE[KINDS[e[2]]] && [e[0], e[1]].some((q) => G[q] > 1 && (!O[q] || !I[q]))) { e[3] &= ~2; opened++; } }
E.sort((p, q) => p[0] - q[0]);
{ const ne = E.length, b = Buffer.alloc(12 + nn * 8 + ne * 14); b.write("LXR1", 0); b.writeUInt32LE(nn, 4); b.writeUInt32LE(ne, 8); let o = 12, p = 0; for (const j of [0, 1]) { p = 0; for (const q of N) { b.writeUInt32LE(zz(q[j] - p) >>> 0, o); p = q[j]; o += 4; } } p = 0;
  for (const e of E) { b.writeUInt32LE(zz(e[0] - p) >>> 0, o); p = e[0]; o += 4; } for (const e of E) { b.writeUInt32LE(zz(e[1] - e[0]) >>> 0, o); o += 4; } for (const e of E) b[o++] = e[2]; for (const e of E) b[o++] = e[3]; for (const e of E) { b.writeUInt16LE(e[4], o); o += 2; } for (const e of E) { b.writeUInt16LE(e[5], o); o += 2; } fs.writeFileSync(dir + "roads.bin", b); }
// ---- the ground under the streets ----
{ const hb = fs.readFileSync(dir + "height.bin"), NX = hb.readUInt32LE(4), NZ = hb.readUInt32LE(8), g = new Float32Array(NX * NZ), one = hb[3] === 0x33; for (let j = 0, k = 0; j < NZ; j++) for (let i = 0, a = 0; i < NX; i++, k++) { const v = hb.readInt16LE(24 + k * 2); a = one && i ? ((a + v) << 16) >> 16 : v; g[k] = a / 10; }
  const at = (x, z) => { const fx = (x + 29120) / 20, fz = (z + 42240) / 20, i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, G = (a, b) => g[Math.min(NZ - 1, Math.max(0, b)) * NX + Math.min(NX - 1, Math.max(0, a))]; return u > v ? G(i, j) * (1 - u) + G(i + 1, j) * (u - v) + G(i + 1, j + 1) * v : G(i, j) * (1 - v) + G(i, j + 1) * (v - u) + G(i + 1, j + 1) * u; };
  let raised = new Set(), eased = 0; const lim = { motorway: 0.09, avenue: 0.13, street: 0.24, alley: 0.27, dirt: 0.4 };
  for (const e of edges) { if (!DRIVABLE[e.kind] || e.bridge) continue; const A = nodes[e.a], Q = nodes[e.b]; for (let s = 0; s <= e.len; s += 6) { const x = A.x + (Q.x - A.x) * s / e.len, z = A.z + (Q.z - A.z) * s / e.len; if (at(x, z) < 1.1) { const i = Math.floor((x + 29120) / 20), j = Math.floor((z + 42240) / 20); for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const k = (j + b) * NX + i + a; if (g[k] < 1.3) { g[k] = 1.3; raised.add(k); } } } } }
  for (let pass = 0; pass < 14; pass++) { const add = new Map(); for (const e of edges) { if (!DRIVABLE[e.kind] || e.bridge) continue; const A = nodes[e.a], Q = nodes[e.b], ux = (Q.x - A.x) / e.len, uz = (Q.z - A.z) / e.len, m = lim[e.kind]; for (let s = 0; s <= e.len; s += 10) { const x = A.x + ux * s, z = A.z + uz * s, a = at(x + ux * 9, z + uz * 9), b = at(x - ux * 9, z - uz * 9), over = Math.abs(a - b) - m * 18; if (over <= 0) continue; const sg = Math.sign(a - b) * over * 0.3; for (const [px, pz, w] of [[x + ux * 9, z + uz * 9, -sg], [x - ux * 9, z - uz * 9, sg]]) { const k = Math.round((pz + 42240) / 20) * NX + Math.round((px + 29120) / 20), q = add.get(k) ?? [0, 0]; q[0] += w; q[1]++; add.set(k, q); } } } for (const [k, q] of add) g[k] += q[0] / q[1]; eased = add.size; if (!pass) console.log("steep cells", add.size); }
  for (const k of raised) g[k] = Math.max(g[k], 1.3);
  const o = Buffer.from(hb); for (let j = 0, k = 0; j < NZ; j++) for (let i = 0, p = 0; i < NX; i++, k++) { const v = Math.round(g[k] * 10); o.writeInt16LE((((one && i ? v - p : v) << 16) >> 16), 24 + k * 2); p = v; } fs.writeFileSync(dir + "height.bin", o); console.log({ raised: raised.size, steepLeft: eased }); }
console.log({ was: n0, now: out.length, cut, split, gone, joined, opened }); process.exit(0);
