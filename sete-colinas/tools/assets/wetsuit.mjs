// Bernardo in a wetsuit: Rocketbox's swimmer body (MIT) with a neoprene suit painted on it, under Bernardo's own head.
// node tools/assets/wetsuit.mjs <folder with sm.glb and m021_*.tga> <work folder with fbx/ and ktx/>
import { createRequire } from "module"; import fs from "fs"; import path from "path"; import { execFileSync } from "child_process";
const [RB, W] = process.argv.slice(2), req = createRequire(path.resolve(W, "fbx/package.json"));
const { NodeIO } = await import(req.resolve("@gltf-transform/core")), { ALL_EXTENSIONS } = await import(req.resolve("@gltf-transform/extensions")), fn = await import(req.resolve("@gltf-transform/functions")), sharp = req("sharp"), { MeshoptEncoder, MeshoptDecoder } = await import(req.resolve("meshoptimizer"));
await MeshoptEncoder.ready; await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });
const tga = (f) => { const b = fs.readFileSync(f), w = b.readUInt16LE(12), h = b.readUInt16LE(14), n = b[16] >> 3, top = b[17] & 32, o = new Uint8Array(w * h * 4); let p = 18 + b[0]; for (let y = 0; y < h; y++) { let q = (top ? y : h - 1 - y) * w * 4; for (let x = 0; x < w; x++, p += n, q += 4) { o[q] = b[p + 2]; o[q + 1] = b[p + 1]; o[q + 2] = b[p]; o[q + 3] = 255; } } return { d: o, w, h }; };
const ktx = async (d, w, h, name, normal) => { const png = `${W}/${name}.png`; await sharp(Buffer.from(d), { raw: { width: w, height: h, channels: 4 } }).png().toFile(png);
  const a = normal ? ["--encode", "uastc", "--uastc_quality", "1", "--zcmp", "15", "--assign_oetf", "linear"] : ["--encode", "etc1s", "--clevel", "2", "--qlevel", "235", "--assign_oetf", name.includes("rough") ? "linear" : "srgb"];
  execFileSync(path.resolve(W, "ktx/bin/toktx"), ["--t2", "--genmipmap", ...a, `${W}/${name}.ktx2`, png], { env: { ...process.env, LD_LIBRARY_PATH: path.resolve(W, "ktx/lib") } }); return fs.readFileSync(`${W}/${name}.ktx2`); };

const src = await io.read(`${RB}/sm.glb`), doc = await io.read("public/models/pessoas/bernardo.glb"), R0 = src.getRoot(), R1 = doc.getRoot();
const jn = (r) => r.listSkins()[0].listJoints().map((n) => n.getName().replace(/ /g, "_")), J0 = jn(R0), J1 = jn(R1), map = J0.map((n) => J1.indexOf(n)); if (map.includes(-1)) throw new Error("skeletons differ");
const prim = (r, re) => { for (const m of r.listMeshes()) for (const p of m.listPrimitives()) if (re.test(p.getMaterial().getName())) return p; };
const grab = (p) => { const g = (k) => p.getAttribute(k), n = g("POSITION").getCount(), o = { n, pos: [], nor: [], uv: [], jo: [], we: [], idx: [...p.getIndices().getArray()] }; for (let i = 0; i < n; i++) { o.pos.push(g("POSITION").getElement(i, [])); o.nor.push(g("NORMAL").getElement(i, [])); o.uv.push(g("TEXCOORD_0").getElement(i, [])); o.jo.push(g("JOINTS_0").getElement(i, []).map((j) => map[j])); o.we.push(g("WEIGHTS_0").getElement(i, [])); } return o; };
const body = grab(prim(R0, /body/i)), neck = grab(prim(R0, /head/i));
const T = tga(`${RB}/m021_body_color.tga`), N = tga(`${RB}/m021_body_normal.tga`), w = T.w, h = T.h;
// which vertices are bare: hands and feet
const bare = body.jo.map((j, i) => j.reduce((s, k, c) => s + (/Hand|Finger|Foot|Toe/.test(J1[k]) ? body.we[i][c] : 0), 0));
const out = new Uint8Array(T.d), nrm = new Uint8Array(N.w * N.h * 4), rough = new Uint8Array(1024 * 1024 * 4).fill(255), hit = new Uint8Array(w * h);
for (let i = 0; i < rough.length; i += 4) { rough[i + 1] = 150; rough[i + 2] = 0; }
const mix = (a, b, t) => a + (b - a) * t, ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const near = (x, w) => 1 - ss(w * 0.5, w, Math.abs(x)); // a line of half width w round x = 0
/** colour and height of the suit at a point of the body (x sideways, y back, z up), metres */
function suit(x, y, z, seed) {
  const ax = Math.abs(x), black = [21, 23, 26], grey = [52, 57, 63], blue = [18, 92, 128], front = y < -0.02;
  let c = black, line = 0, groove = 0;
  // arm: outward and down from the shoulder
  const arm = ax > 0.215 - Math.max(0, 1.36 - z) * 0.05 && z > 0.98 ? Math.max(0, (ax - 0.2) * 0.75 + (1.45 - z) * 0.66) : 0;
  if (arm > 0) { const seam = Math.abs(arm - 0.13); if (arm > 0.13 && arm < 0.17) c = blue; line = Math.max(near(arm - 0.13, 0.0028), near(arm - 0.17, 0.0028)); groove = Math.max(near(arm - 0.02 - ax * 0.05, 0.004), line); if (arm > 0.3) c = grey.map((v) => v * 0.62); void seam; }
  else if (z > 0.86) { // torso: smooth chest and back panel, blue flank swept up to the armpit
    const edge = 0.118 + Math.max(0, z - 1.12) * 0.12; if (ax > edge) c = blue; line = near(ax - edge, 0.003); if (z < 0.98) { c = black; } groove = Math.max(line, near(z - 0.98, 0.004));
    if (front) { const zy = 1.385 - ax * 0.35; const zip = near(z - zy, 0.0045) * (ax < 0.15 ? 1 : 0); groove = Math.max(groove, zip); if (zip > 0.3) c = [150, 154, 158]; }
  } else { // legs: knee pads, seams down the sides
    const knee = front || y < 0 ? ss(0.62, 0.6, z) * ss(0.38, 0.4, z) : 0; c = black.map((v, i) => mix(v, grey[i], knee * 0.9)); groove = Math.max(near(z - 0.61, 0.004), near(z - 0.39, 0.004)) * (y < 0 ? 1 : 0); line = near(y - 0.012, 0.0025);
  }
  // blind stitching along the seams, fine jersey grain everywhere
  const grain = ((Math.sin(x * 4100) + Math.sin(z * 4100 + y * 2900)) * 0.25 + seed - 0.5) * 7;
  return { c: c.map((v) => v + line * 34 + grain - groove * 8), g: groove, line };
}
function raster(o, fnTexel) {
  for (let t = 0; t < o.idx.length; t += 3) {
    const v = [o.idx[t], o.idx[t + 1], o.idx[t + 2]], P = v.map((i) => [o.uv[i][0] * w, o.uv[i][1] * h]), A = (P[1][0] - P[0][0]) * (P[2][1] - P[0][1]) - (P[2][0] - P[0][0]) * (P[1][1] - P[0][1]); if (Math.abs(A) < 1e-9) continue;
    const x0 = Math.max(0, Math.floor(Math.min(...P.map((p) => p[0])) - 3)), x1 = Math.min(w - 1, Math.ceil(Math.max(...P.map((p) => p[0])) + 3)), y0 = Math.max(0, Math.floor(Math.min(...P.map((p) => p[1])) - 3)), y1 = Math.min(h - 1, Math.ceil(Math.max(...P.map((p) => p[1])) + 3)), pad = 3 / Math.sqrt(Math.abs(A));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const X = x + 0.5, Y = y + 0.5, b = ((X - P[0][0]) * (P[2][1] - P[0][1]) - (P[2][0] - P[0][0]) * (Y - P[0][1])) / A, c = ((P[1][0] - P[0][0]) * (Y - P[0][1]) - (X - P[0][0]) * (P[1][1] - P[0][1])) / A, a = 1 - b - c, inside = a >= 0 && b >= 0 && c >= 0;
      if (!inside && (a < -pad || b < -pad || c < -pad || hit[y * w + x])) continue; if (hit[y * w + x] === 2) continue; hit[y * w + x] = inside ? 2 : 1; fnTexel(y * w + x, v, a, b, c);
    }
  }
}
const H = new Float32Array(w * h);
raster(body, (k, v, a, b, c) => {
  const L = (f) => f(v[0]) * a + f(v[1]) * b + f(v[2]) * c, p = [0, 1, 2].map((d) => L((i) => body.pos[i][d])), sk = L((i) => bare[i]), on = 1 - ss(0.46, 0.5, sk), q = k * 4, s = suit(p[0], p[1], p[2], Math.random()), hem = near(sk - 0.44, 0.05);
  // the body's own shading (folds, muscles) stays as a hint under the rubber
  const lum = (T.d[q] * 0.3 + T.d[q + 1] * 0.59 + T.d[q + 2] * 0.11) / 165, sh = p[2] > 0.75 && p[2] < 1.02 && Math.abs(p[0]) < 0.24 ? 1 : Math.max(0.72, Math.min(1.12, lum));
  for (let i = 0; i < 3; i++) out[q + i] = Math.max(0, Math.min(255, mix(T.d[q + i], s.c[i] * sh * (1 - hem * 0.35), on)));
  H[k] = on * (1 - s.g * 0.8); const rx = Math.min(1023, ((k % w) * 1024 / w) | 0), ry = Math.min(1023, (((k / w) | 0) * 1024 / h) | 0), r = (ry * 1024 + rx) * 4; rough[r + 1] = Math.round(255 * mix(0.55, s.line > 0.3 ? 0.7 : 0.42, on));
});
// normals: the muscles soften under 4 mm of neoprene, the seams press in
const nw = N.w, nh = N.h, hs = (x, y) => H[Math.max(0, Math.min(h - 1, (y * h / nh) | 0)) * w + Math.max(0, Math.min(w - 1, (x * w / nw) | 0))];
for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) { const q = (y * nw + x) * 4, on = hs(x, y) > 0.1 ? 0.55 : 1, dx = (hs(x - 1, y) - hs(x + 1, y)) * 60, dy = (hs(x, y - 1) - hs(x, y + 1)) * 60; nrm[q] = Math.max(0, Math.min(255, 128 + (N.d[q] - 128) * on + dx)); nrm[q + 1] = Math.max(0, Math.min(255, 128 + (N.d[q + 1] - 128) * on - dy)); nrm[q + 2] = Math.round(mix(255, N.d[q + 2], on)); nrm[q + 3] = 255; }
// a free corner of the sheet for the collar
let best = null; for (let y = 24; y < h - 24 && !best; y += 12) for (let x = 24; x < w - 24; x += 12) { let ok = true; for (let j = -20; j <= 20 && ok; j += 4) for (let i = -20; i <= 20; i += 4) if (hit[(y + j) * w + x + i]) { ok = false; break; } if (ok) { best = [x, y]; break; } }
if (!best) throw new Error("no room for the collar"); for (let j = -20; j <= 20; j++) for (let i = -20; i <= 20; i++) { const q = ((best[1] + j) * w + best[0] + i) * 4, g = Math.random() * 7; out[q] = 20 + g; out[q + 1] = 22 + g; out[q + 2] = 25 + g; }
// the swimmer's neck becomes the collar, a little proud of the skin
const TOP = 1.545, keep = new Map(); const add = (i) => { if (!keep.has(i)) { const z = neck.pos[i][2], out4 = 0.004 + 0.003 * ss(1.47, 1.52, z); keep.set(i, body.n + keep.size); body.pos.push(neck.pos[i].map((v, d) => v + neck.nor[i][d] * out4)); body.nor.push(neck.nor[i]); body.uv.push([(best[0] + (i % 9) - 4) / w, (best[1] + (i % 7) - 3) / h]); body.jo.push(neck.jo[i]); body.we.push(neck.we[i]); } return keep.get(i); };
for (let t = 0; t < neck.idx.length; t += 3) { const v = neck.idx.slice(t, t + 3); if (v.every((i) => neck.pos[i][2] < TOP)) body.idx.push(...v.map(add)); }
console.log("collar", keep.size, "verts; body", body.pos.length, "tris", body.idx.length / 3, "sheet", w, h, "free", best);

const p = prim(R1, /^body$/), buf = R1.listBuffers()[0], acc = (type, arr) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buf);
p.setAttribute("POSITION", acc("VEC3", new Float32Array(body.pos.flat()))).setAttribute("NORMAL", acc("VEC3", new Float32Array(body.nor.flat()))).setAttribute("TEXCOORD_0", acc("VEC2", new Float32Array(body.uv.flat()))).setAttribute("JOINTS_0", acc("VEC4", new Uint8Array(body.jo.flat()))).setAttribute("WEIGHTS_0", acc("VEC4", new Float32Array(body.we.flat()))).setIndices(acc("SCALAR", new Uint16Array(body.idx)));
const m = p.getMaterial(), tex = async (n, d, a, b, nor) => doc.createTexture(n).setImage(await ktx(d, a, b, n, nor)).setMimeType("image/ktx2");
m.setBaseColorTexture(await tex("suit", out, w, h)); m.setNormalTexture(await tex("suit_n", nrm, nw, nh, true)); m.setMetallicRoughnessTexture(await tex("suit_rough", rough, 1024, 1024)); m.setMetallicFactor(0).setRoughnessFactor(1);
await doc.transform(fn.prune({ keepLeaves: true }), fn.dedup(), fn.reorder({ encoder: MeshoptEncoder }));
await io.write("public/models/pessoas/fato.glb", doc); console.log((fs.statSync("public/models/pessoas/fato.glb").size / 1e6).toFixed(1), "MB");
