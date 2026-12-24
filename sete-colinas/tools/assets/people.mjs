// Microsoft Rocketbox avatars (MIT) → public/models/pessoas/*.glb (meshopt + KTX2) and clips.bin (mocap, 30 fps).
// node tools/assets/people.mjs <folder with Assets/> <work folder with node_modules and ktx/>
import { createRequire } from "module"; import fs from "fs"; import path from "path"; import { execFileSync, execFile } from "child_process"; import { promisify } from "util";
const [RB, W, only] = process.argv.slice(2), OUT = path.resolve("public/models/pessoas"), run = promisify(execFile);
const req = createRequire(path.resolve(W, "fbx/package.json"));
const { NodeIO } = await import(req.resolve("@gltf-transform/core")), { ALL_EXTENSIONS } = await import(req.resolve("@gltf-transform/extensions"));
const fn = await import(req.resolve("@gltf-transform/functions")), sharp = req("sharp"), { MeshoptEncoder, MeshoptDecoder } = await import(req.resolve("meshoptimizer"));
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });
const FBX = path.resolve(W, "fbx/node_modules/fbx2gltf/bin/Linux/FBX2glTF"), TMP = path.resolve(W, "ppl"); fs.mkdirSync(TMP, { recursive: true }); fs.mkdirSync(OUT, { recursive: true });
const ktx = async (raw, w, h, out, kind) => { // kind: color (etc1s, sRGB) | normal | data
  const png = out + ".png"; await sharp(raw, { raw: { width: w, height: h, channels: 4 } }).png({ compressionLevel: 1 }).toFile(png);
  const a = kind === "normal" ? ["--encode", "uastc", "--uastc_quality", "1", "--zcmp", "15", "--assign_oetf", "linear"] : ["--encode", "etc1s", "--clevel", "2", "--qlevel", kind === "color" ? "235" : "160", "--assign_oetf", kind === "color" ? "srgb" : "linear"];
  await run(path.resolve(W, "ktx/bin/toktx"), ["--t2", "--genmipmap", "--threads", "1", ...a, out, png], { env: { ...process.env, LD_LIBRARY_PATH: path.resolve(W, "ktx/lib") } });
  return fs.readFileSync(out);
};
const tga = (f) => { // uncompressed 24/32-bit TGA → RGBA
  const b = fs.readFileSync(f), w = b.readUInt16LE(12), h = b.readUInt16LE(14), n = b[16] >> 3, top = b[17] & 32, o = Buffer.alloc(w * h * 4); let p = 18 + b[0];
  if (b[2] !== 2) throw new Error("tga type " + b[2] + " " + f);
  for (let y = 0; y < h; y++) { let q = (top ? y : h - 1 - y) * w * 4; for (let x = 0; x < w; x++, p += n, q += 4) { o[q] = b[p + 2]; o[q + 1] = b[p + 1]; o[q + 2] = b[p]; o[q + 3] = n === 4 ? b[p + 3] : 255; } }
  return { d: o, w, h };
};
const half = async (t, s) => ({ d: await sharp(t.d, { raw: { width: t.w, height: t.h, channels: 4 } }).resize(s, s).raw().toBuffer(), w: s, h: s });
const people = JSON.parse(fs.readFileSync("tools/assets/people.json"));
const find = (n) => ["Adults", "Professions"].map((g) => `${RB}/Assets/Avatars/${g}/${n}`).find(fs.existsSync);
async function person([key, name]) {
  const dir = find(name), tx = fs.readdirSync(dir + "/Textures"), t = (re) => { const f = tx.find((x) => re.test(x)); return f && tga(dir + "/Textures/" + f); };
  execFileSync(FBX, ["-b", "-i", `${dir}/Export/${name}.fbx`, "-o", `${TMP}/${key}.glb`], { stdio: "ignore" });
  const doc = await io.read(`${TMP}/${key}.glb`), r = doc.getRoot();
  doc.createExtension(ALL_EXTENSIONS.find((e) => e.EXTENSION_NAME === "KHR_texture_basisu")).setRequired(true);
  for (const a of r.listAnimations()) a.dispose();
  for (const x of r.listTextures()) x.dispose();
  const tex = (name, buf) => doc.createTexture(name).setImage(buf).setMimeType("image/ktx2");
  for (const m of r.listMaterials()) {
    const part = /head/i.test(m.getName()) ? "head" : /opac|hair/i.test(m.getName()) ? "opacity" : "body";
    m.setMetallicFactor(0).setRoughnessFactor(1).setBaseColorFactor([1, 1, 1, 1]).setAlphaMode("OPAQUE").setDoubleSided(false); m.setName(part);
    const c = t(new RegExp(`${part}_color`, "i")); if (!c) { console.log("no color", key, part, tx.join()); continue; }
    if (part === "opacity") { m.setAlphaMode("MASK").setAlphaCutoff(0.4).setDoubleSided(true).setRoughnessFactor(0.55); const s = c.w > 1024 ? await half(c, 1024) : c; m.setBaseColorTexture(tex(part, await ktx(s.d, s.w, s.h, `${TMP}/${key}_${part}.ktx2`, "color"))); continue; }
    m.setBaseColorTexture(tex(part, await ktx(c.d, c.w, c.h, `${TMP}/${key}_${part}.ktx2`, "color")));
    const n = t(new RegExp(`${part}_normal\\.tga`, "i")) ?? t(new RegExp(`${part}_normal`, "i"));
    if (n) { const s = n.w > 1024 ? await half(n, 1024) : n; m.setNormalTexture(tex(part + "_n", await ktx(s.d, s.w, s.h, `${TMP}/${key}_${part}_n.ktx2`, "normal"))); }
    const sp = t(new RegExp(`${part}_specular`, "i"));
    if (sp) { const s = await half(sp, 1024), d = s.d; for (let i = 0; i < d.length; i += 4) { const v = (d[i] + d[i + 1] + d[i + 2]) / 765; d[i] = 255; d[i + 1] = Math.round(255 * Math.max(0.32, 0.95 - v * 1.1)); d[i + 2] = 0; d[i + 3] = 255; } m.setMetallicRoughnessTexture(tex(part + "_r", await ktx(d, 1024, 1024, `${TMP}/${key}_${part}_r.ktx2`, "data"))); }
  }
  for (const m of r.listMeshes()) for (const p of m.listPrimitives()) { const c = p.getAttribute("COLOR_0"); if (c) { p.setAttribute("COLOR_0", null); } }
  await doc.transform(fn.prune({ keepLeaves: true }), fn.dedup(), fn.reorder({ encoder: MeshoptEncoder }));
  doc.createExtension(ALL_EXTENSIONS.find((e) => e.EXTENSION_NAME === "EXT_meshopt_compression")).setRequired(true);
  await io.write(`${OUT}/${key}.glb`, doc);
  console.log(key, name, (fs.statSync(`${OUT}/${key}.glb`).size / 1e6).toFixed(1) + " MB");
}
if (only !== "clips") { const Q = people.people.filter((p) => !only || p[0] === only); await Promise.all([0, 1, 2, 3].map(async () => { while (Q.length) { const p = Q.shift(); await person(p).catch((e) => console.log("FAIL", p[0], e.message.slice(0, 300))); } })); }
// ---- clips: local rotations of the body bones (no face), pelvis offset; root travel gives the speed
if (!only || only === "clips") {
  const A = `${RB}/Assets/Animations`, bones = people.bones, meta = { bones, fps: 30, clips: {} }, chunks = []; let off = 0;
  for (const [name, file, set] of people.clips) {
    execFileSync(FBX, ["-b", "--anim-framerate", "bake30", "-i", `${A}/all_animations_max_motextr_${set}/${file}.max.fbx`, "-o", `${TMP}/c_${name}.glb`], { stdio: "ignore" });
    const d = await io.read(`${TMP}/c_${name}.glb`), a = d.getRoot().listAnimations()[0], ch = new Map(), nodes = new Map(d.getRoot().listNodes().map((n) => [n.getName(), n]));
    for (const c of a.listChannels()) ch.set(c.getTargetNode().getName() + c.getTargetPath(), c.getSampler());
    const dur = Math.max(...a.listSamplers().map((s) => s.getInput().getMax([])[0])), n = Math.max(2, Math.round(dur * 30) + 1), F = new Float32Array(n * (3 + bones.length * 4)), prev = [];
    const at = (b, k, t, def) => { const s = ch.get(b + k); if (!s) return def; const T = s.getInput().getArray(), O = s.getOutput(); let i = 0; while (i < T.length - 2 && T[i + 1] < t) i++; const f = T.length < 2 ? 0 : Math.min(1, Math.max(0, (t - T[i]) / (T[i + 1] - T[i] || 1))), x = O.getElement(i, []), y = O.getElement(Math.min(i + 1, T.length - 1), []); if (k === "rotation" && x.reduce((s, v, j) => s + v * y[j], 0) < 0) y.forEach((v, j) => (y[j] = -v)); return x.map((v, j) => v + (y[j] - v) * f); };
    const p0 = at("Bip01", "translation", 0, [0, 0.9, 0]), p1 = at("Bip01", "translation", dur, [0, 0.9, 0]);
    for (let i = 0; i < n; i++) {
      const t = (i / (n - 1)) * dur, p = at("Bip01", "translation", t, [0, 0.9, 0]), o = i * (3 + bones.length * 4), k = i / (n - 1);
      F[o] = p[0] - (p0[0] + (p1[0] - p0[0]) * k); F[o + 1] = p[1]; F[o + 2] = set === "static" ? p[2] - p0[2] : p[2] - (p0[2] + (p1[2] - p0[2]) * k);
      bones.forEach((b, j) => { const q = at(b, "rotation", t, nodes.get(b)?.getRotation() ?? [0, 0, 0, 1]), l = Math.hypot(...q); let s = 1 / l; if (prev[j] && prev[j].reduce((a, v, x) => a + v * q[x], 0) < 0) s = -s; prev[j] = q.map((v) => v * s); F.set(prev[j], o + 3 + j * 4); });
    }
    meta.clips[name] = { off, frames: n, dur, travel: Math.hypot(p1[0] - p0[0], p1[2] - p0[2]) }; chunks.push(Buffer.from(F.buffer)); off += F.length;
    console.log(name, n, dur.toFixed(2) + "s", "travel", meta.clips[name].travel.toFixed(2));
  }
  fs.writeFileSync(`${OUT}/clips.bin`, Buffer.concat(chunks)); fs.writeFileSync(`${OUT}/clips.json`, JSON.stringify(meta));
}
