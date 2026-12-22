// Cars as far as you can see: past the ring where every driver is simulated, the streets carry light stand-ins that
// follow the same roads (a few triangles each, one draw call), and the kerbs stay parked up. A real car takes over
// when you get near, so nothing appears in front of you.
import * as THREE from "three";
import { edges, edgesNear, nodes, DRIVABLE, type RoadEdge } from "../world/roads";
import { heightAt } from "../world/heightmap";
import { inAirfield } from "../world/layout";
import { slots } from "../world/kerb";
import { nightUniform } from "../world/night";

const PAINTS = [0xf1f2f2, 0xd9dbdd, 0x8f959b, 0x2b2d31, 0x17181b, 0x5b6168, 0x7a1f22, 0x24406b, 0xb9b2a4, 0xe8e6df, 0x3c4a45, 0x9aa7b4];
const V: Partial<Record<RoadEdge["kind"], number>> = { motorway: 27, avenue: 14, street: 8 }, GAP: Partial<Record<RoadEdge["kind"], number>> = { motorway: 48, avenue: 60, street: 150 };
function carGeo() {
  const p: number[] = [], c: number[] = [], l: number[] = [], idx: number[] = [];
  /** a box whose top can be smaller than its foot */
  const box = (x: number, y0: number, y1: number, z0: number, z1: number, tx: number, tz0: number, tz1: number, col: number, end?: (front: boolean) => number[]) => {
    const f = [[-x, y0, z0], [x, y0, z0], [x, y0, z1], [-x, y0, z1]], t = [[-tx, y1, tz0], [tx, y1, tz0], [tx, y1, tz1], [-tx, y1, tz1]], q = (a: number[], b: number[], d: number[], e: number[], g: number[] = [0, 0, 0]) => { const n = p.length / 3; for (const v of [a, b, d, e]) { p.push(...v); c.push(col, col, col); l.push(...g); } idx.push(n, n + 1, n + 2, n, n + 2, n + 3); };
    q(t[3], t[2], t[1], t[0]); q(f[3], f[2], t[2], t[3], end?.(true)); q(f[1], f[0], t[0], t[1], end?.(false)); q(f[2], f[1], t[1], t[2]); q(f[0], f[3], t[3], t[0]);
  };
  box(0.88, 0.32, 0.92, -2.1, 2.1, 0.84, -2.02, 1.95, 1); box(0.78, 0.92, 1.42, -1.6, 0.95, 0.6, -1.0, 0.25, 0.05); box(0.61, 1.42, 1.46, -1.02, 0.27, 0.58, -0.98, 0.22, 1);
  for (const x of [-0.6, 0.6]) { const s = p.length; box(0.17, 0.6, 0.74, 2.07, 2.13, 0.17, 2.07, 2.11, 0.9, (f) => (f ? [2.6, 2.3, 1.8] : [0, 0, 0])); box(0.2, 0.66, 0.78, -2.13, -2.07, 0.2, -2.11, -2.07, 0.3, (f) => (f ? [0, 0, 0] : [1.7, 0.05, 0.03])); for (let i = s; i < p.length; i += 3) p[i] += x; }
  for (const [x, z] of [[-0.8, -1.3], [0.8, -1.3], [-0.8, 1.3], [0.8, 1.3]]) { const s = p.length; box(0.11, 0, 0.62, z - 0.24, z + 0.24, 0.11, z - 0.24, z + 0.24, 0.03); for (let i = s; i < p.length; i += 3) p[i] += x; }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(c, 3)); g.setAttribute("aGlow", new THREE.Float32BufferAttribute(l, 3)); g.setIndex(idx); const n = g.toNonIndexed(); n.computeVertexNormals(); return n;
}
const M4 = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), E = new THREE.Euler(0, 0, 0, "YXZ"), C = new THREE.Color();
interface Run { e: RoadEdge; dir: 1 | -1; off: number; v: number; at: number; hx: number; hz: number; y: number[]; yaw: number; tall: number }

export class FarTraffic {
  private moving: THREE.InstancedMesh; private parked: THREE.InstancedMesh; private runs: Run[] = []; private at = { x: 1e9, z: 1e9 }; private pAt = { x: 1e9, z: 1e9 }; private t = 0; private idx = new Map<RoadEdge, number>();
  /** how far they go, and how many there may be */
  range = 1200;
  constructor(scene: THREE.Scene, private max: number, private maxParked: number) {
    const g = carGeo(), m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.15 });
    m.onBeforeCompile = (s) => {
      s.uniforms.uNight = nightUniform; s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec3 aGlow; varying vec3 vGlow;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvGlow = aGlow;");
      s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vGlow; uniform float uNight;").replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += vGlow * uNight;");
    };
    const mk = (n: number) => { const i = new THREE.InstancedMesh(g, m, Math.max(1, n)); i.frustumCulled = false; i.count = 0; i.instanceMatrix.setUsage(THREE.DynamicDrawUsage); i.setColorAt(0, C.set(0xffffff)); scene.add(i); return i; };
    this.moving = mk(max); this.parked = mk(maxParked); edges.forEach((e, i) => this.idx.set(e, i));
  }
  private build(x: number, z: number) {
    this.at = { x, z }; const L: { e: RoadEdge; d: number }[] = [];
    edgesNear(x, z, this.range, (e) => { if (!V[e.kind] || !DRIVABLE[e.kind] || e.len < 24) return; const a = nodes[e.a], b = nodes[e.b], mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, d = Math.hypot(mx - x, mz - z); if (d < this.range && !inAirfield(mx, mz)) L.push({ e, d }); });
    L.sort((a, b) => a.d - b.d); this.runs.length = 0;
    for (const { e } of L) {
      const id = this.idx.get(e)!, h = (k: number) => { const s = Math.sin(id * 12.9898 + k * 78.233) * 43758.5453; return s - Math.floor(s); }, n = Math.floor(e.len / GAP[e.kind]! + h(1)); if (!n) continue;
      const a = nodes[e.a], b = nodes[e.b], y = [0, 0.25, 0.5, 0.75, 1].map((t) => (e.bridge ? a.y + (b.y - a.y) * t : heightAt(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t)));
      for (let k = 0; k < n && this.runs.length < this.max; k++) { const dir = e.oneway || h(k * 3 + 2) < 0.5 ? 1 : -1; this.runs.push({ e, dir, off: e.oneway ? (e.width > 7 ? e.width / 4 : 0) : e.width / 4, v: V[e.kind]! * (0.85 + h(k * 3 + 3) * 0.3), at: ((k + h(k * 3 + 4) * 0.6) / n) * e.len, hx: (b.x - a.x) / e.len, hz: (b.z - a.z) / e.len, y, yaw: Math.atan2(b.x - a.x, b.z - a.z), tall: h(k * 3 + 5) < 0.14 ? 1.35 : 1 }); this.moving.setColorAt(this.runs.length - 1, C.set(PAINTS[Math.floor(h(k * 3 + 6) * PAINTS.length)])); }
    }
    this.moving.count = this.runs.length; if (this.moving.instanceColor) this.moving.instanceColor.needsUpdate = true;
  }
  private kerbs(x: number, z: number, inner: number, outer: number) {
    this.pAt = { x, z }; let n = 0;
    edgesNear(x, z, outer, (e) => {
      if (n >= this.maxParked) return; for (const s of slots(e)) { if (n >= this.maxParked) break; if (s.kind !== "car" && s.kind !== "van") continue; const d = Math.hypot(s.x - x, s.z - z); if (d < inner || d > outer) continue;
        M4.compose(P.set(s.x, s.y, s.z), Q.setFromEuler(E.set(s.pitch, s.yaw, 0)), S.set(1, s.kind === "van" ? 1.4 : 0.96 + s.r * 0.12, 1)); this.parked.setMatrixAt(n, M4); this.parked.setColorAt(n++, C.set(PAINTS[Math.floor(s.r * PAINTS.length)])); }
    });
    this.parked.count = n; this.parked.instanceMatrix.needsUpdate = true; if (this.parked.instanceColor) this.parked.instanceColor.needsUpdate = true;
  }
  /** inner: where the simulated cars stop; kerb: where the real parked ones do */
  update(dt: number, focus: THREE.Vector3, inner: number, kerb: { x: number; z: number; r: number }) {
    this.t += dt; if (Math.hypot(focus.x - this.at.x, focus.z - this.at.z) > 90) this.build(focus.x, focus.z);
    if (kerb.x !== this.pAt.x || kerb.z !== this.pAt.z) { if (Math.abs(kerb.x) < 1e8) this.kerbs(kerb.x, kerb.z, kerb.r, Math.min(this.range, kerb.r + 260)); }
    const A = this.moving.instanceMatrix.array as Float32Array; let i = 0;
    for (const r of this.runs) {
      const o = i++ * 16, L = r.e.len, u = (((r.at + r.v * this.t) % L) + L) % L, t = r.dir > 0 ? u : L - u, a = nodes[r.e.a], x = a.x + r.hx * t - r.hz * r.off * r.dir, z = a.z + r.hz * t + r.hx * r.off * r.dir, d = Math.hypot(x - focus.x, z - focus.z);
      // shrink into nothing at the ends of the street and where the real cars begin
      const s = Math.min(1, u / 5, (L - u) / 5, (d - inner) / 8); if (s <= 0.02) { A[o] = A[o + 5] = A[o + 10] = 0; A[o + 13] = -500; continue; }
      const f = Math.min(3.999, (t / L) * 4), k = Math.floor(f), y = r.y[k] + (r.y[k + 1] - r.y[k]) * (f - k), slope = (Math.atan2(r.y[k] - r.y[k + 1], L / 4)) * r.dir;
      M4.compose(P.set(x, y + 0.03, z), Q.setFromEuler(E.set(slope, r.dir > 0 ? r.yaw : r.yaw + Math.PI, 0)), S.set(s, s * r.tall, s)).toArray(A, o);
    }
    this.moving.instanceMatrix.needsUpdate = true;
  }
}
