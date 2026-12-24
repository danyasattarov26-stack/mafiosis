// Daniel Zhabotinsky's cars (CC-BY) → public/models/carros/<key>.glb: geometry grouped into the parts the game moves or breaks,
// nose +z, wheels centred on their hubs, no textures inside; textures shared by all cars go to tex/<hash>.ktx2 and mats.json.
import { createRequire } from "module"; import fs from "fs"; import path from "path"; import { execFile } from "child_process"; import { promisify } from "util"; import crypto from "crypto";
const [SRC, W, ...only] = process.argv.slice(2), OUT = path.resolve("public/models/carros"), run = promisify(execFile);
const req = createRequire(path.resolve(W, "fbx/package.json"));
const { NodeIO, Document } = await import(req.resolve("@gltf-transform/core")), { ALL_EXTENSIONS } = await import(req.resolve("@gltf-transform/extensions"));
const fn = await import(req.resolve("@gltf-transform/functions")), sharp = req("sharp"), { MeshoptEncoder, MeshoptDecoder } = await import(req.resolve("meshoptimizer"));
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });
fs.mkdirSync(OUT + "/tex", { recursive: true }); fs.mkdirSync(W + "/carw", { recursive: true });
const mats = {}, info = {}, jobs = [];
const texture = (t, kind) => {
  if (!t) return null; const img = t.getImage(), id = crypto.createHash("sha1").update(img).update(kind).digest("hex").slice(0, 12), out = `${OUT}/tex/${id}.ktx2`;
  if (!fs.existsSync(out) && !jobs.some((j) => j.out === out)) jobs.push({ out, img, kind, id }); return id;
};
const mul = (m, v, w = 1) => [m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12] * w, m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13] * w, m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14] * w];
const partOf = (n) => /glass/i.test(n) && !/light/i.test(n) || /windshield/i.test(n) ? "glass" : /head_?lights?$/i.test(n) ? "head" : /steering/i.test(n) ? "body" : /wheel/i.test(n) ? "wheel" : /hood/i.test(n) ? "hood" : /bumper_?front/i.test(n) ? "bumperF" : /bumper_?rear/i.test(n) ? "bumperR" : /headlights_/i.test(n) && !/glass/i.test(n) ? "head" : /brakelight/i.test(n) ? "brake" : /blinker/i.test(n) ? "blink" : /reverse/i.test(n) ? "rev" : /glass|windshield/i.test(n) && !/light/i.test(n) ? "glass" : "body";
for (const f of fs.readdirSync(SRC).filter((x) => x.endsWith(".glb"))) {
  const key = f.slice(0, -4); if (only.length && !only.includes(key)) continue;
  const src = await io.read(`${SRC}/${f}`), G = new Map(); // part → mat → arrays
  const add = (part, mat, prim, M, c) => {
    const id = part + "|" + mat; let g = G.get(id); if (!g) G.set(id, (g = { part, mat, p: [], n: [], u: [], u1: [], i: [], two: false }));
    const P = prim.getAttribute("POSITION"), N = prim.getAttribute("NORMAL"), U = prim.getAttribute("TEXCOORD_0"), V = prim.getAttribute("TEXCOORD_1"), I = prim.getIndices(), b = g.p.length / 3, e = [];
    const det = M[0] * (M[5] * M[10] - M[6] * M[9]) - M[4] * (M[1] * M[10] - M[2] * M[9]) + M[8] * (M[1] * M[6] - M[2] * M[5]);
    for (let i = 0; i < P.getCount(); i++) { const a = mul(M, P.getElement(i, e)); g.p.push(a[0] - c[0], a[1] - c[1], a[2] - c[2]); let n = N ? mul(M, N.getElement(i, e), 0) : [0, 1, 0]; const l = Math.hypot(...n) || 1; g.n.push(n[0] / l, n[1] / l, n[2] / l); U ? g.u.push(...U.getElement(i, [])) : g.u.push(0, 0); V ? g.u1.push(...V.getElement(i, [])) : g.u1.push(0, 0); }
    const k = I ? I.getCount() : P.getCount(), at = (i) => (I ? I.getScalar(i) : i) + b;
    for (let i = 0; i < k; i += 3) det < 0 ? g.i.push(at(i), at(i + 2), at(i + 1)) : g.i.push(at(i), at(i + 1), at(i + 2));
  };
  const prims = []; let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const n of src.getRoot().listNodes()) { const m = n.getMesh(); if (!m) continue; const W0 = n.getWorldMatrix(); const M = W0.slice(); // x forward → z forward: (x,y,z) → (-z... keep handedness)
    for (let c = 0; c < 4; c++) { const x = W0[c * 4], z = W0[c * 4 + 2]; M[c * 4] = -z; M[c * 4 + 2] = x; }
    for (const p of m.listPrimitives()) { const P = p.getAttribute("POSITION"), a = [1e9, 1e9, 1e9], b = [-1e9, -1e9, -1e9], e = []; for (let i = 0; i < P.getCount(); i++) mul(M, P.getElement(i, e)).forEach((v, j) => { a[j] = Math.min(a[j], v); b[j] = Math.max(b[j], v); }); prims.push({ name: m.getName(), p, M, a, b }); a.forEach((v, j) => (lo[j] = Math.min(lo[j], v))); b.forEach((v, j) => (hi[j] = Math.max(hi[j], v))); } }
  const cx = (lo[0] + hi[0]) / 2, cz = (lo[2] + hi[2]) / 2, y0 = lo[1], wheels = {};
  for (const q of prims) {
    const m = q.p.getMaterial(), mn = m?.getName() ?? "x", body = /bodymat|body_mat/i.test(mn), mk = body ? key + "_body" : mn;
    if (!mats[mk] && m) mats[mk] = { color: m.getBaseColorFactor(), metal: m.getMetallicFactor(), rough: m.getRoughnessFactor(), alpha: m.getAlphaMode(), map: texture(m.getBaseColorTexture(), "color"), mr: texture(m.getMetallicRoughnessTexture(), "data"), ao: texture(m.getOcclusionTexture(), "data"), aoUv: m.getOcclusionTextureInfo()?.getTexCoord() ?? 0, mrUv: m.getMetallicRoughnessTextureInfo()?.getTexCoord() ?? 0, normal: texture(m.getNormalTexture(), "normal"), paint: body };
    const bare = q.name.replace(new RegExp("_?" + (m?.getName() ?? "").replace(/[^a-z0-9]/gi, ".") + "_\\d+$", "i"), ""); let part = partOf(bare), c = [cx, y0, cz];
    if (part === "wheel") { const w = q.a.map((v, j) => (v + q.b[j]) / 2); part = "wheel_" + (w[2] > cz ? "F" : "R") + (w[0] > cx ? "L" : "R"); const h = wheels[part] ??= { a: q.a.slice(), b: q.b.slice() }; q.a.forEach((v, j) => { h.a[j] = Math.min(h.a[j], v); h.b[j] = Math.max(h.b[j], q.b[j]); }); c = null; }
    q.part = part; q.mk = mk; q.c = c;
  }
  for (const q of prims) { const h = wheels[q.part]; add(q.part, q.mk, q.p, q.M, q.c ?? h.a.map((v, j) => (v + h.b[j]) / 2)); }
  const doc = new Document(), buf = doc.createBuffer(), scene = doc.createScene(key), mm = new Map(), byPart = new Map();
  for (const g of G.values()) { const acc = (a, t) => doc.createAccessor().setArray(new Float32Array(a)).setType(t).setBuffer(buf); if (!mm.has(g.mat)) mm.set(g.mat, doc.createMaterial(g.mat));
    const p = doc.createPrimitive().setAttribute("POSITION", acc(g.p, "VEC3")).setAttribute("NORMAL", acc(g.n, "VEC3")).setAttribute("TEXCOORD_0", acc(g.u, "VEC2")).setIndices(doc.createAccessor().setArray(new Uint32Array(g.i)).setType("SCALAR").setBuffer(buf)).setMaterial(mm.get(g.mat));
    const M = mats[g.mat]; if (M && (M.aoUv || M.mrUv)) p.setAttribute("TEXCOORD_1", acc(g.u1, "VEC2"));
    if (!byPart.has(g.part)) { const mesh = doc.createMesh(g.part), n = doc.createNode(g.part).setMesh(mesh), h = wheels[g.part]; if (h) n.setTranslation([(h.a[0] + h.b[0]) / 2 - cx, (h.a[1] + h.b[1]) / 2 - y0, (h.a[2] + h.b[2]) / 2 - cz]); scene.addChild(n); byPart.set(g.part, mesh); }
    byPart.get(g.part).addPrimitive(p); }
  await doc.transform(fn.weld(), fn.reorder({ encoder: MeshoptEncoder }));
  doc.createExtension(ALL_EXTENSIONS.find((e) => e.EXTENSION_NAME === "EXT_meshopt_compression")).setRequired(true);
  await io.write(`${OUT}/${key}.glb`, doc);
  const wf = wheels.wheel_FL, r = wf ? (wf.b[1] - wf.a[1]) / 2 : 0;
  info[key] = { size: hi.map((v, j) => +(v - lo[j]).toFixed(3)), r: +r.toFixed(3), wheels: Object.keys(wheels).length, parts: [...byPart.keys()].join(), draws: G.size, paint: (mats[key + "_body"]?.color ?? []).map((v) => +v.toFixed(3)) };
  console.log(key, JSON.stringify(info[key]), (fs.statSync(`${OUT}/${key}.glb`).size / 1e3 | 0) + "kB");
}
await Promise.all([0, 1, 2].map(async () => { let j; while ((j = jobs.shift())) { const png = `${W}/carw/${j.id}.png`; await sharp(j.img).png({ compressionLevel: 1 }).toFile(png);
  const a = j.kind === "normal" ? ["--encode", "uastc", "--uastc_quality", "1", "--zcmp", "15", "--assign_oetf", "linear"] : ["--encode", "etc1s", "--clevel", "2", "--qlevel", "230", "--assign_oetf", j.kind === "color" ? "srgb" : "linear"];
  await run(path.resolve(W, "ktx/bin/toktx"), ["--t2", "--genmipmap", "--threads", "1", "--target_type", (await sharp(j.img).metadata()).hasAlpha ? "RGBA" : "RGB", ...a, j.out, png], { env: { ...process.env, LD_LIBRARY_PATH: path.resolve(W, "ktx/lib") } }).catch((e) => console.log("tex", j.id, e.message.slice(0, 200))); } }));
const old = fs.existsSync(OUT + "/mats.json") ? JSON.parse(fs.readFileSync(OUT + "/mats.json")) : { mats: {}, info: {} };
fs.writeFileSync(OUT + "/mats.json", JSON.stringify({ mats: { ...old.mats, ...mats }, info: { ...old.info, ...info } }));
