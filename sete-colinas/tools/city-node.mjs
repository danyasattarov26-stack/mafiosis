// Loads the real map and builds the same roads and buildings as the game, without a browser (for the tools here).
import { createServer } from "vite";
import fs from "node:fs";
const store = {}; const noop = () => {};
globalThis.window ??= Object.assign(globalThis, { addEventListener: noop, matchMedia: () => ({ matches: false, addEventListener: noop }) });
globalThis.localStorage ??= { getItem: (k) => store[k] ?? null, setItem: (k, v) => (store[k] = v), removeItem: noop };
globalThis.location ??= { search: "", href: "http://x/", origin: "http://x", pathname: "/" };
const el = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : k === "style" || k === "classList" ? el() : el()), apply: () => el(), set: () => true });
globalThis.document ??= { createElement: el, getElementById: el, querySelector: () => null, addEventListener: noop, documentElement: { style: {} }, body: { append: noop } };
globalThis.fetch = async (u) => { const b = fs.readFileSync("public" + String(u).replace(/^.*?\/data/, "/data")); return { ok: true, json: async () => JSON.parse(b), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; };
const stub = { name: "no-gpu", enforce: "pre", load(id) { if (id.endsWith("/core/gltf.ts")) return "export const ktx2 = {}; export const gltfLoader = {}; export const gltf = async () => ({}); export const loadGLTF = async () => ({}); export const loader = {};"; } };
const v = await createServer({ plugins: [stub], server: { middlewareMode: true, hmr: false, ws: false }, appType: "custom", logLevel: "error" }), L = (f) => v.ssrLoadModule("/src/world/" + f + ".ts");
const D = await L("data"), H = await L("heightmap"), Y = await L("layout"), R = await L("roads"), C = await L("cityGen");
await D.loadWorldData(); H.buildHeightGrid(); Y.smoothBeaches(); Y.smoothQuays(); Y.buildShore(); R.buildRoads(); if (process.env.RAW !== "1") C.generateCity();
export { D, H, Y, R, C };
