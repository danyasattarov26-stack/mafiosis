// packs ground/wall materials into one strip: R,G = normal x,y  B = brightness around the material's mean (128 = mean)
// node ground.mjs <dir with NAME_c.jpg NAME_n.jpg> <out.webp>
import { createRequire } from "node:module"; import path from "node:path";
const require = createRequire(path.resolve(process.env.W ?? ".", "x.js")), sharp = require("sharp");
const [dir, out] = process.argv.slice(2), N = 1024, names = ["calc", "sett", "asph", "plas", "roof", "gras"], buf = Buffer.alloc(N * N * names.length * 3);
for (const [k, n] of names.entries()) {
  const c = await sharp(`${dir}/${n}_c.jpg`).resize(N, N).removeAlpha().raw().toBuffer(), m = await sharp(`${dir}/${n}_n.jpg`).resize(N, N).removeAlpha().raw().toBuffer();
  const l = new Float32Array(N * N); let sum = 0; for (let i = 0; i < N * N; i++) sum += l[i] = 0.3 * c[i * 3] + 0.59 * c[i * 3 + 1] + 0.11 * c[i * 3 + 2]; const mean = sum / (N * N);
  let r = 0, g = 0, b = 0; for (let i = 0; i < N * N; i++) { r += c[i * 3]; g += c[i * 3 + 1]; b += c[i * 3 + 2]; const o = (k * N * N + i) * 3; buf[o] = m[i * 3]; buf[o + 1] = m[i * 3 + 1]; buf[o + 2] = Math.max(0, Math.min(255, 128 * l[i] / mean)); }
  console.log(n, "mean", [r, g, b].map((v) => (v / (N * N)).toFixed(0)).join());
}
for (const [s, f] of [[N, out], [512, out.replace(".webp", "-s.webp")]]) await sharp(buf, { raw: { width: N, height: N * names.length, channels: 3 } }).resize(s, s * names.length).webp({ quality: 88, smartSubsample: true, effort: 5 }).toFile(f);
