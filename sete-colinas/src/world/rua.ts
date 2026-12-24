// Life in the street: scooters and bins at the kerb, café tables with somebody sat at them, potted plants, posters
// and paint on the walls, drain covers, washing lines and festa garlands overhead. Everything loose is a real
// object: drive through a terrace and it scatters.
import { smaller } from "../core/oneByOne";
import * as THREE from "three";
import type RAPIER from "@dimforge/rapier3d-compat";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { gltf, trim } from "../core/gltf";
import { preset } from "../core/settings";
import { coarseShared, lodReady } from "../core/lod";
import { G_PED, G_PLAYER, G_STATIC, G_VEHICLE, groups, R, world } from "../core/physics";
import { edgesNear, nodes, type RoadEdge } from "./roads";
import { heightAt } from "./heightmap";
import { felled, ruin, swept } from "./ruin";
import { happenings, slots } from "./kerb";
import { liftAt } from "./passeio";
import { occAt, roadClearance } from "./cityGen";
import { SHOPS } from "./shopfront";
import { districtAt } from "./layout";
import { bend, nearLamps, nightUniform, type CityRenderer } from "./cityRender";

/** somewhere for a passer-by to be: at a table, chatting outside a shop, waiting for someone */
export interface Post { x: number; z: number; yaw: number; act: string; seat: boolean; busy?: boolean; role?: "cop" | "courier" }
interface Item { bent?: boolean; k: string; x: number; y: number; z: number; yaw: number; s: number; tint: number; body?: RAPIER.RigidBody | null; m?: THREE.Matrix4; /** what it stands on: the parasol goes where its pole goes */ on?: Item }
interface Kind { parts: { near: THREE.InstancedMesh; far: THREE.InstancedMesh | null }[]; size: THREE.Vector3; mass: number; max: number; list: Item[] }

const BASE = import.meta.env.BASE_URL;
const hash = (a: number, b: number) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), C = new THREE.Color();
const MASS: Record<string, number> = { table: 9, chair: 5, bag: 5, crate: 2.5, bin_blue: 28, bin_green: 28, ecoponto: 60, scooter: 105, mast: 16, bowl: 240 };
const VESPA = [0xffffff, 0xf2d7a0, 0xd06a4a, 0x7a8c96, 0x9fd0c0, 0xe8e4da], CLOTH = [0xf0e8d6, 0xb5382c, 0xf0e8d6, 0x2f5a48, 0xe2c27a];
const CAFE = new Set(["PADARIA", "PASTELARIA", "CAFÉ CENTRAL", "TASCA DO ZÉ"]);

function parasol() {
  const pole = new THREE.CylinderGeometry(0.025, 0.025, 2.5, 8).translate(0, 1.25, 0), foot = new THREE.CylinderGeometry(0.28, 0.3, 0.09, 14).translate(0, 0.045, 0);
  const n = 8, pos: number[] = [], uv: number[] = [], r = 1.35;
  const v = (i: number, k: number, y: number) => { const a = (i / n) * Math.PI * 2; pos.push(Math.cos(a) * k, y, Math.sin(a) * k); uv.push(i / n, k / r); };
  for (let i = 0; i < n; i++) { v(i + 1, 0.02, 2.62); v(i + 1, r * 0.55, 2.42); v(i, r * 0.55, 2.42); v(i + 1, r * 0.55, 2.42); v(i + 1, r, 2.16); v(i, r, 2.16); v(i + 1, r * 0.55, 2.42); v(i, r, 2.16); v(i, r * 0.55, 2.42);
    v(i, r, 2.16); v(i + 1, r, 2.16); v(i + 1, r * 1.005, 1.98); v(i, r, 2.16); v(i + 1, r * 1.005, 1.98); v(i, r * 1.005, 1.98); }
  const top = new THREE.BufferGeometry(); top.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); top.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); top.computeVertexNormals();
  return { frame: mergeGeometries([pole, foot])!, top };
}
/** a cable hung from wall to wall: one metre long, sagging; stretched to fit */
function cable(flags: boolean) {
  const n = 14, pts = Array.from({ length: n + 1 }, (_, i) => new THREE.Vector3(i / n - 0.5, -(1 - (2 * (i / n) - 1) ** 2), 0)), pos: number[] = [], col: number[] = [];
  const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, k: THREE.Color) => { for (const p of [a, b, c]) { pos.push(p.x, p.y, p.z); col.push(k.r, k.g, k.b); } };
  if (!flags) { const k = new THREE.Color(0x15161a); for (let i = 0; i < n; i++) { const a = pts[i], b = pts[i + 1], w = new THREE.Vector3(0, 0, 0.014), h = new THREE.Vector3(0, 0.03, 0); for (const [u, v2] of [[w, h], [h, w.clone().negate()], [w.clone().negate(), w]]) { tri(a.clone().add(u), b.clone().add(u), b.clone().add(v2), k); tri(a.clone().add(u), b.clone().add(v2), a.clone().add(v2), k); } } }
  else { const K = [0xd8263a, 0xf4c21c, 0x1d6fc2, 0x1f9a53, 0xf07a1e, 0xe8e8e8].map((c) => new THREE.Color(c)); for (let i = 0; i < 26; i++) { const x0 = i / 26 - 0.5 + 0.004, x1 = x0 + 0.03, y = (x: number) => -(1 - (2 * x) ** 2), xm = (x0 + x1) / 2; tri(new THREE.Vector3(x0, y(x0), 0), new THREE.Vector3(x1, y(x1), 0), new THREE.Vector3(xm, y(xm) - 0.42, (i % 3 - 1) * 0.05), K[i % 6]); } }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals(); return g;
}

export class StreetLife {
  private kinds = new Map<string, Kind>();
  private papers: THREE.InstancedMesh; private wires: THREE.InstancedMesh; private flags: THREE.InstancedMesh;
  private at = { x: 1e9, z: 1e9 }; private seen = -1; private items: Item[] = []; private live = new Set<Item>();
  /** where people sit and stand about, near you */
  posts: Post[] = []; private postAt = new Map<string, Post>(); private memo = new Map<string, Item>();
  private q = preset().quality; private range = this.q === "high" ? 130 : this.q === "medium" ? 100 : 65;
  ready: Promise<void>;
  constructor(private scene: THREE.Scene, private city: CityRenderer, shadows: boolean) {
    const big = this.q !== "low";
    const tx = new THREE.TextureLoader().load(BASE + "models/rua/paredes.webp", (t) => smaller(t, 1024)); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 4; tx.generateMipmaps = true;
    const pg = new THREE.PlaneGeometry(1, 1), cell = new THREE.InstancedBufferAttribute(new Float32Array(500 * 4), 4); pg.setAttribute("aCell", cell);
    const pm = new THREE.MeshStandardMaterial({ map: tx, roughness: 0.85, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, depthWrite: false });
    pm.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute vec4 aCell;").replace("#include <uv_vertex>", "#include <uv_vertex>\n vMapUv = aCell.xy + uv * aCell.zw;"); };
    this.papers = new THREE.InstancedMesh(pg, pm, 500); this.papers.receiveShadow = true; this.papers.frustumCulled = false; this.papers.renderOrder = 1; scene.add(this.papers);
    const vm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide });
    this.wires = new THREE.InstancedMesh(cable(false), vm, 160); this.flags = new THREE.InstancedMesh(cable(true), vm, 60);
    for (const m of [this.wires, this.flags]) { m.frustumCulled = false; m.count = 0; m.castShadow = shadows && big; scene.add(m); }
    this.ready = this.load(shadows);
  }

  private async load(shadows: boolean) {
    const [g] = await Promise.all([gltf.loadAsync("models/rua/rua.glb"), lodReady]);
    g.scene.updateMatrixWorld(true);
    const add = (k: string, parts: { geo: THREE.BufferGeometry; mat: THREE.Material }[], max: number) => {
      const box = new THREE.Box3(); for (const p of parts) { p.geo.computeBoundingBox(); box.union(p.geo.boundingBox!); }
      const mk = (geo: THREE.BufferGeometry, mat: THREE.Material, cast: boolean) => { const m = new THREE.InstancedMesh(geo, mat, max); m.count = 0; m.frustumCulled = false; m.castShadow = cast && !/manhole/.test(k); m.receiveShadow = true; m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3).fill(1), 3); this.scene.add(m); return m; };
      this.kinds.set(k, { parts: parts.map((p) => { const tris = (p.geo.index?.count ?? 0) / 3; return { near: mk(p.geo, p.mat, shadows), far: tris > 1200 ? mk(coarseShared(p.geo, Math.min(1, Math.max(0.04, 900 / tris)), 0.06, true), p.mat, false) : null }; }), size: box.getSize(new THREE.Vector3()), mass: MASS[k] ?? 0, max, list: [] });
    };
    for (const n of g.scene.children) {
      if (n.name === "chair") { n.scale.y *= 1.25; n.updateMatrixWorld(true); } // a grown-up's seat height
      const parts = new Map<THREE.Material, THREE.BufferGeometry[]>(), flat: THREE.BufferGeometry[] = [];
      n.traverse((o) => {
        const m = o as THREE.Mesh; if (!m.isMesh) return; const src = m.material as THREE.MeshStandardMaterial, geo = new THREE.BufferGeometry();
        for (const [a, c] of [["position", 3], ["normal", 3], ["uv", 2]] as const) { const at = m.geometry.attributes[a], N = m.geometry.attributes.position.count, f = new Float32Array(N * c); if (at) for (let i = 0; i < N; i++) for (let j = 0; j < c; j++) f[i * c + j] = at.getComponent(i, j); geo.setAttribute(a, new THREE.BufferAttribute(f, c)); }
        geo.setIndex([...m.geometry.index!.array]); geo.applyMatrix4(m.matrixWorld);
        if (n.name === "scooter") { // plain paint: one mesh, coloured by vertex; the bodywork takes the scooter's own colour
          const N = geo.attributes.position.count, f = new Float32Array(N * 4), body = src.name === "scooter_1" || src.name === "scooter_8"; for (let i = 0; i < N; i++) { const c = src.map ? C.setRGB(0.12, 0.12, 0.12) : body ? C.set(0xffffff) : src.color; f.set([c.r, c.g, c.b, body ? 1 : 0], i * 4); }
          geo.setAttribute("color", new THREE.BufferAttribute(f, 4)); geo.deleteAttribute("uv"); flat.push(geo); return;
        }
        for (const t of [src.map, src.normalMap, src.roughnessMap]) if (t) { t.anisotropy = 4; trim(t, this.q === "low" ? 1 : 0); }
        if (this.q === "low") { src.normalMap = null; src.roughnessMap = src.metalnessMap = null; src.metalness = 0; }
        if (src.name === "lamp_1") { src.emissive.set(0xffc27a); src.emissiveIntensity = 0; this.glass = src; }
        if (src.name.startsWith("crate")) { src.transparent = false; src.alphaTest = 0.5; }
        parts.has(src) ? parts.get(src)!.push(geo) : parts.set(src, [geo]);
      });
      if (flat.length) {
        const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.25 });
        mat.onBeforeCompile = (sh) => { // the tint is for the painted parts only (alpha says which)
          sh.vertexShader = sh.vertexShader.replace("#include <color_vertex>", "vColor = vec4(color.rgb, 1.0);\n#ifdef USE_INSTANCING_COLOR\n vColor.rgb *= mix(vec3(1.0), instanceColor, color.a);\n#endif"); };
        add(n.name, [{ geo: mergeGeometries(flat)!, mat }], 60);
      } else add(n.name, [...parts].map(([mat, l]) => ({ geo: l.length > 1 ? mergeGeometries(l)! : l[0], mat })), /table|chair|bag|crate/.test(n.name) ? 160 : 60);
    }
    const p = parasol(); add("parasol", [{ geo: p.top, mat: new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide, emissive: 0x000000 }) }], 80);
    add("mast", [{ geo: p.frame, mat: new THREE.MeshStandardMaterial({ color: 0x8a8780, roughness: 0.5, metalness: 0.4 }) }], 80);
    this.at.x = 1e9;
  }

  // ---------------------------------------------------------------- laying it all out
  private put(k: string, x: number, z: number, yaw: number, s = 1, tint = 0xffffff, dy = 0): Item {
    const id = `${k}${x.toFixed(1)},${z.toFixed(1)}`; let it = this.memo.get(id);
    if (!it) this.memo.set(id, (it = { k, x, y: heightAt(x, z) + liftAt(x, z) + dy, z, yaw, s, tint }));
    this.items.push(it); return it;
  }
  private post(x: number, z: number, yaw: number, act: string, seat = false, role?: Post["role"]) {
    const id = `${x.toFixed(1)},${z.toFixed(1)}`; let p = this.postAt.get(id); if (!p) this.postAt.set(id, (p = { x, z, yaw, act, seat, role })); this.posts.push(p);
  }
  /** the free pavement at (x,z), walking out from a wall: metres to the kerb */
  private table(x: number, z: number, yaw: number, r: number, cloth: number, shade: boolean) {
    this.put("table", x, z, yaw + r * 0.2);
    const s = Math.sin(yaw), c = Math.cos(yaw), n = r < 0.35 ? 1 : 2;
    for (let i = 0; i < 2; i++) {
      const k = i ? 1 : -1, cx = x + c * k * 0.68, cz = z - s * k * 0.68, a = Math.atan2(x - cx, z - cz);
      this.put("chair", cx - Math.sin(a) * 0.1, cz - Math.cos(a) * 0.1, a + Math.PI + (hash(cx, cz) - 0.5) * 0.35);
      if (i < n && hash(cz, cx) < 0.8) this.post(cx, cz, a, "sit", true);
    }
    if (shade) { const pole = this.put("mast", x + s * 0.5, z + c * 0.5, 0); this.put("parasol", x + s * 0.5, z + c * 0.5, r, 1, cloth).on = pole; }
  }
  private street(e: RoadEdge) {
    const a = nodes[e.a], b = nodes[e.b], tx = (b.x - a.x) / e.len, tz = (b.z - a.z) / e.len, id = e.a * 31 + e.b, d = districtAt((a.x + b.x) / 2, (a.z + b.z) / 2);
    for (const s of slots(e)) {
      const nx = -tz * s.side, nz = tx * s.side; // away from the road
      if (s.kind === "scooters") for (let i = 0; i < 3 + (s.r > 0.5 ? 1 : 0); i++) this.put("scooter", s.x + tx * (i * 0.95 - 1.5), s.z + tz * (i * 0.95 - 1.5), Math.atan2(nx, nz) + Math.PI * (hash(s.id, i) < 0.8 ? 1 : 0) + (hash(i, s.id) - 0.5) * 0.3, 1, VESPA[Math.floor(hash(s.id, i + 9) * VESPA.length)]);
      else if (s.kind === "bins") {
        const y = Math.atan2(-nx, -nz); ["bin_green", "bin_blue", "ecoponto"].forEach((k, i) => this.put(k, s.x + tx * (i - 1) * 1.25 + nx * 0.5, s.z + tz * (i - 1) * 1.25 + nz * 0.5, y + (hash(s.id, i) - 0.5) * 0.25));
        for (let i = 0; i < 4; i++) if (hash(s.id, i + 20) < 0.7) this.put("bag", s.x + tx * (i * 0.6 - 0.9) - nx * (0.35 + 0.3 * hash(i, s.id)), s.z + tz * (i * 0.6 - 0.9) - nz * (0.35 + 0.3 * hash(i, s.id)), hash(s.id, i + 30) * 6, 0.85 + hash(i, s.r) * 0.4);
        for (let i = 0; i < 3; i++) if (s.r < 0.6) this.put("crate", s.x + tx * 2.35 + nx * 0.5, s.z + tz * 2.35 + nz * 0.5 + i * 0.002, hash(s.id, i) * 0.4 + y, 1, 0xffffff, i * 0.24);
      }
    }
    if (e.kind !== "street" && e.kind !== "avenue") return;
    for (let t = 14, i = 0; t < e.len - 6; t += 31, i++) { const o = (hash(id, i) - 0.5) * 2.2; this.put(hash(i, id) < 0.6 ? "manhole2" : "manhole0", a.x + tx * t - tz * o, a.z + tz * t + tx * o, hash(id, i + 3) * 6, 0.9, 0xffffff, 0.012); }
    // friends who stopped to talk, people waiting: in the walking space, clear of the kerb
    for (const side of [1, -1]) for (let t = 9, i = 0; t < e.len - 8; t += 7.5, i++) {
      const r = hash(id + side, i + 40); if (r > 0.42) continue;
      const off = e.width / 2 + 2.0 + hash(i, id) * 0.5, x = a.x + tx * t - tz * off * side, z = a.z + tz * t + tx * off * side;
      if (occAt(x, z) || occAt(x - tz * side * 0.8, z + tx * side * 0.8)) continue;
      const y = Math.atan2(tx, tz) + (r * 100 % 1 - 0.5);
      if (r < 0.2) { const g = 0.52; this.post(x + Math.sin(y) * g, z + Math.cos(y) * g, y + Math.PI, "talk"); this.post(x - Math.sin(y) * g, z - Math.cos(y) * g, y, "listen"); if (r < 0.07) this.post(x + Math.cos(y) * 0.8, z - Math.sin(y) * 0.8, y - Math.PI / 2, "idle"); }
      else this.post(x, z, Math.atan2(tz * side, -tx * side) + (r - 0.3) * 4, ["phone", "text", "look", "idle2", "photo"][Math.floor(r * 1000) % 5]);
    }
    for (const h of happenings(e)) {
      const s = h.what === "van" || h.what === "police" ? slots(e).find((o) => o.kind === h.what) : null, t = s ? s.t : h.t, side = s ? s.side : h.side;
      const at = (u: number, off: number) => ({ x: a.x + tx * (t + u) - tz * (e.width / 2 + off) * side, z: a.z + tz * (t + u) + tx * (e.width / 2 + off) * side }), out = Math.atan2(tz * side, -tx * side), al = Math.atan2(tx, tz);
      const stand = (u: number, off: number, yaw: number, act: string, role?: Post["role"]) => { const p = at(u, off); this.post(p.x, p.z, yaw, act, false, role); };
      const face = (p: { x: number; z: number }, q: { x: number; z: number }) => Math.atan2(q.x - p.x, q.z - p.z);
      if (h.what === "argue") { stand(-0.42, 1.9, al, "argue0"); stand(0.42, 1.95, al + Math.PI, "argue1"); stand(2.4, 2.3, al + Math.PI, "photo"); stand(-2.6, 2.2, al, "look"); }
      else if (h.what === "busker") { const m = at(0, 2.4); stand(0, 2.4, out, "play"); for (const [u, o, k] of [[-1.9, 1.5, "listen"], [-1.3, 0.9, "photo"], [1.5, 1.0, "idle2"], [2.2, 1.7, "listen"], [2.9, 1.2, "idle"]] as const) stand(u, o, face(at(u, o), m), k); this.put("crate", at(0.75, 1.75).x, at(0.75, 1.75).z, al); }
      else if (h.what === "van") { const f = e.oneway ? 1 : side; stand(-3.6 * f, 0.5, out + 2.4, "text", "courier"); for (let i = 0; i < 6; i++) { const p = at((-3.9 - (i % 3) * 0.56) * f, 1.25); this.put("crate", p.x + i * 0.001, p.z, al + hash(i, id) * 0.3, 1, 0xffffff, i > 2 ? 0.24 : 0); } }
      else { const f = e.oneway ? 1 : side, m = at(-3.4 * f, 1.5), n = at(-4.5 * f, 1.6); stand(-3.4 * f, 1.5, face(m, n), "talk", "cop"); stand(-4.5 * f, 1.6, face(n, m), "argue1"); stand(-3.1 * f, 2.4, face(at(-3.1 * f, 2.4), n), "look", "cop"); }
    }
    // overhead: cables from house to house, and garlands in the old quarters
    const old = d === "baixa" || d === "alfama" || d === "bairro"; if (this.q === "low") return;
    for (let t = 12, i = 0; t < e.len - 6; t += 17 + hash(id, i) * 9, i++) {
      const x = a.x + tx * t, z = a.z + tz * t, w = [1, -1].map((s) => { for (let o = e.width / 2 + 1; o < 13; o += 0.5) if (occAt(x - tz * o * s, z + tx * o * s)) return o; return 0; });
      if (!w[0] || !w[1]) continue;
      const len = w[0] + w[1], m = (w[0] - w[1]) / 2, y = heightAt(x, z) + 6.4 + hash(i, id) * 1.6, k = { x: x - tz * m, y, z: z + tx * m, yaw: Math.atan2(-tx, -tz) + Math.PI / 2 + Math.PI / 2, len };
      const ya = Math.atan2(tx, tz) ; // the wire runs across the road
      (old && i % 3 === 1 ? this.garl : this.cab).push({ ...k, yaw: ya });
    }
  }
  private cab: { x: number; y: number; z: number; yaw: number; len: number }[] = []; private garl: typeof this.cab = [];

  private layout(x: number, z: number) {
    this.items = []; this.posts = []; this.cab = []; this.garl = [];
    const near = (q: { x: number; z: number }) => Math.hypot(q.x - x, q.z - z) < this.range;
    const E: RoadEdge[] = []; edgesNear(x, z, this.range, (e) => E.push(e)); for (const e of E) this.street(e);
    // terraces outside the cafés
    for (const f of this.city.facades.fronts) {
      const name = SHOPS[Math.floor(f.seed * 16)], s = Math.sin(f.yaw), c = Math.cos(f.yaw), room = roadClearance(f.x + s * 0.3, f.z + c * 0.3), cloth = CLOTH[Math.floor(f.seed * 97) % CLOTH.length];
      if (CAFE.has(name) && room > 2.3) for (const k of [-1, 1, ...(room > 3.6 ? [2.1, -2.1] : [])]) { const o = Math.min(0.85, room / 2 - 0.5), u = k * 1.55, px = f.x + c * u + s * o, pz = f.z - s * u + c * o; if (!occAt(px + s * 0.5, pz + c * 0.5) || room > 3) this.table(px, pz, f.yaw, hash(f.seed, k), cloth, room > 3.4); }
      else if (/FLORISTA|FRUT|MERCEARIA/.test(name ?? "")) for (const k of [-1, 1]) { for (let i = 0; i < 3; i++) this.put("crate", f.x + c * k * (1.75) + s * 0.4, f.z - s * k * 1.75 + c * 0.4 + i * 0.002, f.yaw, 1, 0xffffff, i * 0.24); }
      else if (room > 2.4 && f.seed * 53 % 1 < 0.3) this.put("bowl", f.x + c * 1.9 + s * 0.8, f.z - s * 1.9 + c * 0.8, 0, 0.75);
    }
    const lampR = Math.min(this.range, 110) - 12;
    for (const l of this.city.posts) if (Math.hypot(l.x - x, l.z - z) < lampR) this.put("lamp", l.x, l.z, l.rot, 1.18);
    nearLamps.value.set(x, z, lampR);
    this.items = this.items.filter(near); this.posts = this.posts.filter(near);
    if (ruin.on) { // what isn't bolted down is gone, unless it's afloat round you
      this.items = this.items.filter((i) => { if (i.body || i.y > 11) return true; if (i.k === "lamp") { if (felled(i.x, i.z, 0.35)) { bend(i, Q.setFromAxisAngle(Y, i.yaw)); i.m = new THREE.Matrix4().compose(P.set(i.x, i.y, i.z), Q, S.setScalar(i.s)); i.bent = true; } return true; } return i.k.startsWith("manhole") || !swept(i.x, i.z); });
      this.posts = this.posts.filter((p) => !swept(p.x, p.z, 0.2)); this.cab = this.cab.filter((w) => !felled(w.x, w.z, 0.2)); this.garl = this.garl.filter((w) => !swept(w.x, w.z));
    } else for (const i of this.items) if (i.bent) { i.bent = false; i.m = undefined; }
    // walls: posters in rows, paint where there's room
    const cell = this.papers.geometry.attributes.aCell as THREE.InstancedBufferAttribute; let n = 0;
    const stick = (f: { x: number; y: number; z: number; yaw: number }, u: number, y: number, w: number, h: number, cx: number, cy: number, cw: number, ch: number, tilt: number) => {
      if (n >= 500) return; Q.setFromAxisAngle(Y, f.yaw).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), tilt)); const c = Math.cos(f.yaw), s = Math.sin(f.yaw);
      this.papers.setMatrixAt(n, M.compose(P.set(f.x + c * u + s * 0.035, f.y + y, f.z - s * u + c * 0.035), Q, S.set(w, h, 1))); cell.setXYZW(n++, cx, 1 - cy - ch, cw, ch);
    };
    for (const f of this.city.facades.papers) {
      const r = f.seed;
      if (r < 0.3) { const k = Math.max(1, Math.min(4, Math.floor(f.w / 0.72))); for (let i = 0; i < k; i++) { const p = Math.floor(hash(r, i) * 16), same = r < 0.1 ? Math.floor(r * 160) : p; stick(f, (i - (k - 1) / 2) * 0.68, 1.75 + (hash(i, r) - 0.5) * 0.08, 0.62, 0.877, (same % 8) / 8, (same >> 3) * 362 / 2048, 1 / 8, 362 / 2048, (hash(r, i + 5) - 0.5) * 0.05); } }
      else if (r < 0.52) { const g = Math.floor((r - 0.3) / 0.22 * 12), big = g < 4 && f.w > 2.4, w = Math.min(f.w, big ? 2.9 : 1.7); stick(f, 0, big ? 1.35 : 1.45, w, w * 0.861, (g % 4) / 4, (724 + (g >> 2) * 441) / 2048, 1 / 4, 441 / 2048, 0); }
    }
    this.papers.count = n; this.papers.instanceMatrix.needsUpdate = true; cell.needsUpdate = true;
    for (const [m, l] of [[this.wires, this.cab], [this.flags, this.garl]] as const) {
      const L = l.filter(near); m.count = Math.min(L.length, m.instanceMatrix.count);
      for (let i = 0; i < m.count; i++) { const w = L[i]; m.setMatrixAt(i, M.compose(P.set(w.x, w.y, w.z), Q.setFromAxisAngle(Y, w.yaw), S.set(w.len, 0.35 + w.len * 0.02, 1))); } m.instanceMatrix.needsUpdate = true;
    }
  }

  /** loose things near you: a flood carries them off */
  *loose() { for (const it of this.live) yield it.body!; }
  /** wake-up bodies for what stands within reach, so a car or a stumble sends it flying */
  private rv = 0;
  private bodies(x: number, z: number) {
    for (const it of this.items) {
      const k = this.kinds.get(it.k); if (!k?.mass || it.body !== undefined || it.bent || Math.hypot(it.x - x, it.z - z) > 32 || this.live.size > 160) continue;
      const w = k.size.x / 2 * it.s, h = k.size.y / 2 * it.s, d = k.size.z / 2 * it.s;
      it.body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(it.x, it.y + 0.005, it.z).setRotation({ x: 0, y: Math.sin(it.yaw / 2), z: 0, w: Math.cos(it.yaw / 2) }).setSleeping(true).setLinearDamping(0.25).setAngularDamping(0.6));
      const G = groups(G_PED, G_STATIC | G_PLAYER | G_VEHICLE), shape = (c: RAPIER.ColliderDesc, m: number) => world.createCollider(c.setMass(m).setFriction(0.8).setRestitution(0.12).setCollisionGroups(G), it.body!);
      if (it.k === "mast") { shape(R.ColliderDesc.cylinder(0.05, 0.3).setTranslation(0, 0.05, 0), 26); shape(R.ColliderDesc.cylinder(h - 0.06, 0.035).setTranslation(0, h + 0.05, 0), 5); }
      else shape(R.ColliderDesc.cuboid(it.k === "scooter" ? w * 1.15 : w * 0.92, h * 0.96, d * 0.92).setTranslation(0, h, 0), k.mass);
      this.live.add(it);
    }
    for (const it of this.live) if (Math.hypot(it.x - x, it.z - z) > 60) { const p = it.body!.translation(); if (Math.hypot(p.x - x, p.z - z) < 55) continue; world.removeRigidBody(it.body!); it.body = undefined; it.m = undefined; this.live.delete(it); }
  }

  private fill(x: number, z: number) {
    for (const k of this.kinds.values()) k.list = [];
    const near = this.q === "high" ? 30 : this.q === "medium" ? 20 : 10;
    const L = this.items.map((it) => ({ it, d: Math.hypot(it.x - x, it.z - z) })).sort((a, b) => a.d - b.d);
    for (const { it } of L) { const k = this.kinds.get(it.k); if (k && k.list.length < k.max) k.list.push(it); }
    const dist = new Map(L.map((l) => [l.it, l.d]));
    for (const k of this.kinds.values()) for (const p of k.parts) {
      let a = 0, b = 0;
      for (const it of k.list) {
        const far = p.far && dist.get(it)! > near; const m = far ? p.far! : p.near, i = far ? b++ : a++;
        m.setMatrixAt(i, it.m ?? M.compose(P.set(it.x, it.y, it.z), Q.setFromAxisAngle(Y, it.yaw), S.setScalar(it.s))); m.setColorAt(i, C.set(it.tint));
      }
      p.near.count = a; p.near.instanceMatrix.needsUpdate = true; p.near.instanceColor!.needsUpdate = true;
      if (p.far) { p.far.count = b; p.far.instanceMatrix.needsUpdate = true; p.far.instanceColor!.needsUpdate = true; }
    }
  }

  /** the busker's cavaquinho */
  instrument() { const k = this.kinds.get("cavaquinho"); if (!k) return null; const g = new THREE.Group(); for (const p of k.parts) { const m = new THREE.Mesh(p.near.geometry, p.near.material); m.castShadow = true; m.position.y = -k.size.y * 0.3; g.add(m); } return g; }
  private glass: THREE.MeshStandardMaterial | null = null;
  update(x: number, z: number) {
    if (this.glass) this.glass.emissiveIntensity = (ruin.on && swept(x, z, 0.3) ? 0 : nightUniform.value * 5);
    if (!this.kinds.size) return;
    const moved = Math.hypot(x - this.at.x, z - this.at.z) > 9;
    if (moved || this.seen !== this.city.facades.version || this.rv !== ruin.v) {
      this.rv = ruin.v;
      this.at = { x, z }; this.seen = this.city.facades.version;
      if (this.memo.size > 6000) for (const [id, it] of this.memo) if (!it.body && Math.hypot(it.x - x, it.z - z) > 250) this.memo.delete(id);
      this.layout(x, z); this.bodies(x, z); this.fill(x, z);
    }
    let stir = false;
    for (const it of this.live) { const b = it.body!; if (b.isSleeping()) continue; stir = true; const p = b.translation(), q = b.rotation(); (it.m ??= new THREE.Matrix4()).compose(P.set(p.x, p.y, p.z), Q.set(q.x, q.y, q.z, q.w), S.setScalar(it.s)); }
    if (stir) { for (const it of this.items) if (it.on?.m) (it.m ??= new THREE.Matrix4()).makeRotationY(it.yaw).premultiply(it.on.m); this.fill(x, z); }
  }
}
