// Works out the phone's map on a computer and writes public/data/m*. Run it again after changing the map data or
// how the ground is levelled (levelApron, levelStadium, smoothBeaches, smoothQuays, buildShore, buildSea):
//   npx vite --port 8190   and then   node tools/lite.cjs 8190
const { chromium, devices } = require("playwright"), fs = require("fs"), path = require("path");
const OUT = path.join(__dirname, "../public/data"), put = (f, b) => { fs.writeFileSync(path.join(OUT, f), b); console.log(f, b.length); };
(async () => {
  const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const d = { ...devices["iPhone 11 landscape"] }; delete d.defaultBrowserType;
  const p = await (await b.newContext(d)).newPage(); p.on("pageerror", (e) => console.log("ERR", e.message));
  await p.exposeFunction("__put", (f, s) => put(f, Buffer.from(s, "base64")));
  await p.addInitScript(() => {
    localStorage.setItem("lisbon.settings", JSON.stringify({ preset: "low" })); const M = {};
    const b64 = (a) => { const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); let s = ""; for (let i = 0; i < u.length; i += 0x6000) s += btoa(String.fromCharCode(...u.subarray(i, i + 0x6000))); return s; };
    const join = (l) => { const n = l.reduce((x, a) => x + a.byteLength, 0), o = new Uint8Array(n); let k = 0; for (const a of l) { o.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), k); k += a.byteLength; } return o; };
    window.__bake = (when, w) => {
      const D = w.data, R = D.roads;
      if (when === "load") {
        const f = R.foot, len = Uint32Array.from(f, (a) => a.length), n = len.reduce((x, y) => x + y, 0), pts = new Float32Array(n); let k = 0; for (const a of f) { pts.set(a, k); k += a.length; }
        Object.assign(M, { b: D.bCount, n: R.nodes.length / 2, e: R.edges.length / 6, f: f.length, p: n, roads: { ...R, nodes: 0, edges: 0, foot: 0 } });
        window.__put("m_city.bin", b64(join([D.bBoxes, R.nodes, R.edges, len, pts, D.bName, D.bCls])));
      } else {
        const X = M.hx = D.heightNX, Z = M.hz = D.heightNZ, H = new Int16Array(X * Z), g = new Uint8Array((D.ground.length + 1) >> 1); M.gw = D.groundW; M.gh = D.groundH;
        for (let j = 0; j < Z; j++) for (let i = X - 1; i >= 0; i--) { const q = (k) => Math.max(-32000, Math.min(32000, Math.round(w.heights[k] * 50))), k = j * X + i; H[k] = q(k) - (i ? q(k - 1) : 0); }
        for (let k = 0; k < D.ground.length; k++) g[k >> 1] |= D.ground[k] << ((k & 1) << 2);
        window.__put("m_height.bin", b64(H)); window.__put("m_ground.bin", b64(g)); window.__put("m.json", btoa(unescape(encodeURIComponent(JSON.stringify(M))))); window.__shore = w.shore.slice();
      }
    };
    window.__sea = (px, X, Z) => { const x = Math.ceil(X / 2), z = Math.ceil(Z / 2), s = new Int16Array(x * z), o = new Uint8Array(x * z * 2); for (let j = 0; j < z; j++) for (let i = 0; i < x; i++) { const k = j * x + i, q = j * 2 * X + i * 2; s[k] = window.__shore[q]; o[k * 2] = px[q * 2]; o[k * 2 + 1] = px[q * 2 + 1]; } return window.__put("m_sea.bin", b64(join([s, o]))); };
  });
  await p.goto(`http://127.0.0.1:${process.argv[2] || 8190}/?full`); await p.waitForFunction(() => window.game, null, { timeout: 120000 });
  await p.evaluate(async () => { const s = await import("/src/world/sea.ts"), h = await import("/src/world/heightmap.ts"); await window.__sea(s.seaData.px, h.HNX, h.HNZ); });
  await b.close();
})().catch((e) => { console.log("FAIL", e.message); process.exit(1); });
