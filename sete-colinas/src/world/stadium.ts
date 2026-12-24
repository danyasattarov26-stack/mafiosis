// The stadium in the east of the city: a levelled plateau, one deep bowl of seats round the pitch with a gate in the
// middle of each long side, a roof on raking columns, four lighting towers, goals with nets, boards and two scoreboards.
import * as THREE from "three";
import { HEIGHT_RES, IS_TOUCH, WORLD_X0, WORLD_Z0 } from "../config";
import { G_STATIC, groups, R, world } from "../core/physics";
import { preset } from "../core/settings";
import { reserve } from "./cityGen";
import { data, G, GROUND_RES } from "./data";
import { heights, HNX, HNZ } from "./heightmap";
import { floods } from "./lampfield";

export const STADIUM = { x: 4440, z: -330, y: 35.4, L: 105, W: 68 };
const ROWS = 26, RUN = 0.82, RISE = 0.44, HX = 58, HZ = 40, RAD = 15;
/** before anything is built: a flat top for it to stand on, easing back into the land, and no trees on it */
export function levelStadium() {
  const S = STADIUM;
  for (let j = 0; j < HNZ; j++) { const z = WORLD_Z0 + j * HEIGHT_RES; if (Math.abs(z - S.z) > 190) continue; for (let i = 0; i < HNX; i++) { const d = Math.hypot((WORLD_X0 + i * HEIGHT_RES - S.x) * 0.86, z - S.z), t = Math.min(1, Math.max(0, (170 - d) / 55)), k = j * HNX + i; if (d < 170) heights[k] += (S.y - heights[k]) * t * t * (3 - 2 * t); } }
  for (let j = 0; j < data.groundH; j++) { const z = WORLD_Z0 + (j + 0.5) * GROUND_RES; if (Math.abs(z - S.z) > 100) continue; for (let i = 0; i < data.groundW; i++) { const x = WORLD_X0 + (i + 0.5) * GROUND_RES; if (Math.abs(x - S.x) < 112 && Math.hypot((x - S.x) * 0.86, z - S.z) < 98) data.ground[j * data.groundW + i] = G.Plaza; } }
}
/** the inner edge of the stands, walked round: a rectangle with round corners, every point with its way out */
function outline(step: number) {
  const out: { x: number; z: number; nx: number; nz: number }[] = [], a = HX - RAD, b = HZ - RAD, side = (x0: number, z0: number, x1: number, z1: number, nx: number, nz: number) => { const l = Math.hypot(x1 - x0, z1 - z0), n = Math.round(l / step / 2) * 2; for (let i = 0; i < n; i++) out.push({ x: x0 + (x1 - x0) * i / n, z: z0 + (z1 - z0) * i / n, nx, nz }); }, bend = (cx: number, cz: number, t0: number) => { const n = Math.round(RAD * 1.5708 / step); for (let i = 0; i < n; i++) { const t = t0 + 1.5708 * i / n; out.push({ x: cx + Math.cos(t) * RAD, z: cz + Math.sin(t) * RAD, nx: Math.cos(t), nz: Math.sin(t) }); } };
  side(-a, -HZ, a, -HZ, 0, -1); bend(a, -b, -1.5708); side(HX, -b, HX, b, 1, 0); bend(a, b, 0); side(a, HZ, -a, HZ, 0, 1); bend(-a, b, 1.5708); side(-HX, b, -HX, -b, -1, 0); bend(-a, -b, 3.1416);
  return out;
}
const gate = (p: { x: number; z: number }, q: { x: number; z: number }) => Math.abs((p.x + q.x) / 2) < 3.4 && Math.abs(p.z) > HZ - 1;

export class Stadium {
  group = new THREE.Group();
  /** every seat: local x, y, z and which way it faces */
  seats: Float32Array; private lamps: THREE.MeshStandardMaterial; private board: THREE.CanvasTexture; private ctx: CanvasRenderingContext2D; private shown = "";
  crowd: THREE.InstancedMesh; joy = { value: 0 }; time = { value: 0 }; private hype = { value: 0 };
  constructor() {
    const S = STADIUM, g = this.group; g.position.set(S.x, S.y, S.z); reserve(S.x, S.z, 176, 140); g.userData.far = true;
    const pos: number[] = [], nor: number[] = [], col: number[] = [], c = new THREE.Color(), A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
    const tri = (p: number[], q: number[], r: number[], k: number) => { A.fromArray(p); B.fromArray(q).sub(A); C.fromArray(r).sub(A); B.cross(C).normalize(); c.setHex(k); for (const v of [p, q, r]) { pos.push(v[0], v[1], v[2]); nor.push(B.x, B.y, B.z); col.push(c.r, c.g, c.b); } };
    const quad = (p: number[], q: number[], r: number[], s: number[], k: number) => { tri(p, q, r, k); tri(p, r, s, k); };
    const box = (x: number, y: number, z: number, w: number, h: number, d: number, k: number, yaw = 0, lean = 0) => { const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(lean, yaw, 0, "YXZ")), new THREE.Vector3(w / 2, h / 2, d / 2)), P = (a: number, b: number, e: number) => new THREE.Vector3(a, b, e).applyMatrix4(m).toArray(); for (const f of [[[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]], [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]], [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]], [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]], [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]], [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]]]) quad(P(...f[0] as [number, number, number]), P(...f[1] as [number, number, number]), P(...f[2] as [number, number, number]), P(...f[3] as [number, number, number]), k); };
    const O = outline(preset().quality === "low" ? 4 : 2.6), n = O.length, at = (p: typeof O[0], d: number, y: number) => [p.x + p.nx * d, y, p.z + p.nz * d], TOP = ROWS * RUN + 1, HT = ROWS * RISE + 0.3, seats: number[] = [];
    for (let i = 0; i < n; i++) {
      const p = O[i], q = O[(i + 1) % n], open = gate(p, q), aisle = i % 9 === 0, team = p.x + q.x > 0;
      if (!open) for (let r = 0; r < ROWS; r++) {
        const d0 = 1 + r * RUN, d1 = d0 + RUN, y0 = 0.3 + (r - 1) * RISE, y1 = 0.3 + r * RISE, k = aisle ? 0xb9b6ac : r > 21 ? 0xd8d5cc : team ? (r + i) % 7 === 0 ? 0xe8e8e2 : 0x1e8a5a : (r + i) % 7 === 0 ? 0xe8e8e2 : 0xc2372e;
        quad(at(q, d0, Math.max(0, y0)), at(p, d0, Math.max(0, y0)), at(p, d0, y1), at(q, d0, y1), aisle ? 0x9d9a91 : k); quad(at(q, d0, y1), at(p, d0, y1), at(p, d1, y1), at(q, d1, y1), 0xa29f96);
        if (!aisle) { const m = Math.hypot(q.x + q.nx * d0 - p.x - p.nx * d0, q.z + q.nz * d0 - p.z - p.nz * d0), e = Math.max(1, Math.floor(m / 0.62)); for (let s = 0; s < e; s++) { const t = (s + 0.5) / e, a = at(p, d0 + 0.42, y1), b = at(q, d0 + 0.42, y1), nx = p.nx + (q.nx - p.nx) * t, nz = p.nz + (q.nz - p.nz) * t; seats.push(a[0] + (b[0] - a[0]) * t, y1, a[2] + (b[2] - a[2]) * t, Math.atan2(-nx, -nz)); } }
      }
      if (open) for (const [e, w] of [[p, gate(O[(i - 1 + n) % n], p)], [q, gate(q, O[(i + 2) % n])]] as const) if (!w) { const s = e.x < 0 ? 1 : -1; const f = [at(e, 1, 0), at(e, TOP, 0), at(e, TOP, HT)]; if (s * e.nz > 0) tri(f[0], f[2], f[1], 0xc9c4b6); else tri(f[0], f[1], f[2], 0xc9c4b6); tri(f[0], f[1], f[2], 0xc9c4b6); tri(f[0], f[2], f[1], 0xc9c4b6); }
      // the back wall, its ribs, the roof (top and underside) and its fascia
      const wy = open ? 5 : 0; quad(at(p, TOP, wy), at(q, TOP, wy), at(q, TOP, HT + 3.4), at(p, TOP, HT + 3.4), 0xe6e1d4); quad(at(q, TOP - 0.3, wy), at(p, TOP - 0.3, wy), at(p, TOP - 0.3, HT + 3.4), at(q, TOP - 0.3, HT + 3.4), 0xcfcabc); quad(at(p, TOP + 0.05, HT - 1), at(q, TOP + 0.05, HT - 1), at(q, TOP + 0.05, HT + 1), at(p, TOP + 0.05, HT + 1), 0xd9a02a);
      quad(at(p, TOP + 1.5, HT + 7), at(q, TOP + 1.5, HT + 7), at(q, 5, HT + 9.4), at(p, 5, HT + 9.4), 0xf1efe8); quad(at(q, TOP + 1.5, HT + 6.8), at(p, TOP + 1.5, HT + 6.8), at(p, 5, HT + 9.1), at(q, 5, HT + 9.1), 0x8f9498); quad(at(q, 5, HT + 9.1), at(p, 5, HT + 9.1), at(p, 5, HT + 9.7), at(q, 5, HT + 9.7), 0xffffff);
      if (i % 4 === 0) { const y = Math.atan2(p.nx, p.nz), b = at(p, TOP + 0.4, 0); box(b[0], (HT + 7) / 2, b[2], 0.5, HT + 7, 0.9, 0xd2cdbf, y); const m = at(p, TOP / 2 + 3.6, HT + 7.9); box(m[0], m[1], m[2], 0.22, 0.5, TOP - 3, 0x5a6066, y, 0.13); }
    }
    // boards round the pitch, with names of our own
    this.group.add(this.boards()); for (const s of [-1, 1]) for (const e of [-1, 1]) { const x = e * (HX + 24), z = s * (HZ + 22); box(x, 19, z, 0.9, 38, 0.9, 0xb9bec2); box(x, 38, z, 7, 4.4, 0.5, 0x3a3f44, Math.atan2(-x, -z), 0.35); }
    // goals
    for (const e of [-1, 1]) { const x = e * S.L / 2; for (const z of [-3.66, 3.66]) box(x, 1.22, z, 0.12, 2.44, 0.12, 0xffffff); box(x, 2.44, 0, 0.12, 0.12, 7.44, 0xffffff); for (const z of [-3.66, 3.66]) { box(x + e * 1.9, 0.9, z, 0.06, 1.8, 0.06, 0xd8d8d8); box(x + e * 0.95, 2.12, z, 0.05, 0.05, 2.02, 0xd8d8d8, Math.PI / 2, -e * 0.32); } }
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)); geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    const bowl = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, side: THREE.DoubleSide })); bowl.castShadow = bowl.receiveShadow = true; g.add(bowl, this.pitch(), this.nets());
    // tower lamps
    this.lamps = new THREE.MeshStandardMaterial({ color: 0xdfe6ea, emissive: 0xf4f8ff, emissiveIntensity: 0, roughness: 0.3 }); const lampG: THREE.Mesh[] = [], bulb = new THREE.CircleGeometry(0.42, 12);
    for (const s of [-1, 1]) for (const e of [-1, 1]) { const x = e * (HX + 24), z = s * (HZ + 22), h = new THREE.Group(); h.position.set(x, 38, z); h.rotation.set(0.35, Math.atan2(-x, -z), 0, "YXZ"); g.add(h); const im = new THREE.InstancedMesh(bulb, this.lamps, 21), M = new THREE.Matrix4(); for (let i = 0; i < 21; i++) im.setMatrixAt(i, M.makeTranslation((i % 7 - 3) * 0.95, (Math.floor(i / 7) - 1) * 1.3, 0.27)); h.add(im); lampG.push(im); floods.push({ x: S.x + e * 26, z: S.z + s * 17, r: 62, y0: S.y - 2, y1: S.y + 40, c: [1.5, 1.6, 1.7] }); }
    // scoreboards
    const cv = document.createElement("canvas"); cv.width = 512; cv.height = 192; this.ctx = cv.getContext("2d")!; this.board = new THREE.CanvasTexture(cv); this.board.colorSpace = THREE.SRGBColorSpace; const bm = new THREE.MeshBasicMaterial({ map: this.board, toneMapped: false });
    for (const e of [-1, 1]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(15, 5.6), bm); m.position.set(e * (HX + 17), HT + 3.6, 0); m.rotation.y = -e * Math.PI / 2; g.add(m); } this.score("", 0, 0, "");
    // what stops you: slopes you can walk up, and the wall behind them
    const solid = (x: number, y: number, z: number, hx: number, hy: number, hz: number, yaw: number, tilt = 0) => { const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt, yaw, 0, "YXZ")); world.createCollider(R.ColliderDesc.cuboid(hx, hy, hz).setTranslation(S.x + x, S.y + y, S.z + z).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }).setCollisionGroups(groups(G_STATIC, 0xffff))); };
    const ang = Math.atan(RISE / RUN), len = Math.hypot(ROWS * RUN, ROWS * RISE), seg = (mx: number, mz: number, nx: number, nz: number, w: number) => { const y = Math.atan2(nx, nz), d = 1 + ROWS * RUN / 2 + 0.25; solid(mx + nx * d, 0.3 + (ROWS * RISE) / 2 - 0.36, mz + nz * d, w / 2, 0.25, len / 2, y, -ang); solid(mx + nx * TOP, (HT + 3.4) / 2, mz + nz * TOP, w / 2, (HT + 3.4) / 2, 0.25, y); };
    const a = HX - RAD, b = HZ - RAD; for (const s of [-1, 1]) { for (const e of [-1, 1]) { seg(e * (a + 3.4) / 2, s * HZ, 0, s, a - 3.4); solid(e * 3.5, HT / 2, s * (HZ + 1 + ROWS * RUN * 0.66), 0.12, HT / 2, ROWS * RUN * 0.34, 0); } seg(s * HX, 0, s, 0, b * 2); }
    for (const s of [-1, 1]) for (const e of [-1, 1]) for (let i = 0; i < 4; i++) { const t = (i + 0.5) / 4 * 1.5708, nx = Math.cos(t) * e, nz = Math.sin(t) * s; seg(e * a + nx * RAD, s * b + nz * RAD, nx, nz, 15.2); }
    for (const e of [-1, 1]) for (const z of [-3.66, 3.66]) solid(e * S.L / 2, 1.22, z, 0.07, 1.22, 0.07, 0); for (const s of [-1, 1]) for (const e of [-1, 1]) solid(e * (HX + 24), 19, s * (HZ + 22), 0.6, 19, 0.6, 0);
    this.seats = Float32Array.from(seats); this.crowd = this.people(); g.add(this.crowd);
  }
  private pitch() {
    const S = STADIUM, W = IS_TOUCH ? 1024 : 2048, H = Math.round(W * 78 / 116), k = W / 116, cv = document.createElement("canvas"); cv.width = W; cv.height = H; const g = cv.getContext("2d")!; g.fillStyle = "#3d7a34"; g.fillRect(0, 0, W, H); g.translate(W / 2, H / 2); g.scale(k, k);
    for (let i = -11; i < 11; i++) { g.fillStyle = i % 2 ? "#4b8f3c" : "#417f36"; g.fillRect(i * 5.25, -39, 5.3, 78); } for (let j = -8; j < 8; j++) if (j % 2) { g.fillStyle = "rgba(20,60,20,.10)"; g.fillRect(-58, j * 5, 116, 5); }
    for (let i = 0; i < 26000; i++) { g.fillStyle = Math.random() < 0.5 ? "rgba(20,50,14,.09)" : "rgba(150,190,90,.07)"; g.fillRect(Math.random() * 116 - 58, Math.random() * 78 - 39, 0.07, 0.12 + Math.random() * 0.1); } for (const e of [-1, 1]) { const q = g.createRadialGradient(e * 50.5, 0, 0.5, e * 50.5, 0, 5); q.addColorStop(0, "rgba(130,110,60,.5)"); q.addColorStop(1, "rgba(130,110,60,0)"); g.fillStyle = q; g.fillRect(e * 50.5 - 5, -5, 10, 10); }
    g.strokeStyle = "rgba(255,255,255,.92)"; g.fillStyle = "rgba(255,255,255,.92)"; g.lineWidth = 0.13; const L = S.L / 2, D = S.W / 2, arc = (x: number, y: number, r: number, a: number, b: number) => { g.beginPath(); g.arc(x, y, r, a, b); g.stroke(); };
    g.strokeRect(-L, -D, L * 2, D * 2); g.beginPath(); g.moveTo(0, -D); g.lineTo(0, D); g.stroke(); arc(0, 0, 9.15, 0, 7); g.beginPath(); g.arc(0, 0, 0.2, 0, 7); g.fill();
    for (const e of [-1, 1]) { g.strokeRect(e > 0 ? L - 16.5 : -L, -20.16, 16.5, 40.32); g.strokeRect(e > 0 ? L - 5.5 : -L, -9.16, 5.5, 18.32); g.beginPath(); g.arc(e * (L - 11), 0, 0.2, 0, 7); g.fill(); arc(e * (L - 11), 0, 9.15, e > 0 ? Math.PI - 0.926 : -0.926, e > 0 ? Math.PI + 0.926 : 0.926); for (const s of [-1, 1]) arc(e * L, s * D, 1, Math.atan2(-s, -e) - 0.785, Math.atan2(-s, -e) + 0.785); }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; const m = new THREE.Mesh(new THREE.PlaneGeometry(116, 78).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: t, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })); m.position.y = 0.07; m.receiveShadow = true; return m;
  }
  private nets() {
    const v: number[] = [], L = STADIUM.L / 2; for (const e of [-1, 1]) { const X = (t: number) => e * (L + t), P = (z: number, u: number) => (u < 1 ? [X(u * 1.9), 2.44 - u * 0.64, z] : [X(1.9), 1.8 * (2 - u), z]); for (let i = 0; i <= 30; i++) { const z = -3.66 + i * 0.244; for (let u = 0; u < 2; u += 0.1) v.push(...P(z, u), ...P(z, u + 0.1)); } for (let j = 0; j <= 20; j++) v.push(...P(-3.66, j * 0.1), ...P(3.66, j * 0.1)); for (const z of [-3.66, 3.66]) for (let i = 0; i <= 8; i++) { const x = i * 0.2375; v.push(X(x), 0, z, X(x), 2.44 - x / 1.9 * 0.64, z); const y = i * 0.225; v.push(X(0), y, z, X(1.9), y, z); } }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3)); return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.45 }));
  }
  private boards() {
    const cv = document.createElement("canvas"); cv.width = 2048; cv.height = 64; const g = cv.getContext("2d")!, N: [string, string, string][] = [["OFICINA DO ZÉ", "#ff8a1f", "#15171b"], ["SARDINHAS DA ROSA", "#1c4f9c", "#fff"], ["CÉU AZUL · SKYDIVING", "#58b6e8", "#0d2433"], ["db10.fun", "#101318", "#ffb81c"], ["TÁXIS ALBERTO", "#0d0d0d", "#7fe0b0"], ["JOALHARIA DOURADA", "#5a1a22", "#ffd98a"]]; N.forEach(([t, a, b], i) => { g.fillStyle = a; g.fillRect(i * 342, 0, 342, 64); g.fillStyle = b; g.font = "800 30px 'Space Grotesk', system-ui"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(t, i * 342 + 171, 34); });
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 8; const m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.5, side: THREE.DoubleSide, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.25 }), out = new THREE.Group(), add = (x: number, z: number, w: number, yaw: number) => { const p = new THREE.PlaneGeometry(w, 0.9), uv = p.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * w / 29); const o = new THREE.Mesh(p, m); o.position.set(x, 0.5, z); o.rotation.y = yaw; out.add(o); };
    for (const s of [-1, 1]) { for (const e of [-1, 1]) add(e * 30, s * 38, 52, s > 0 ? Math.PI : 0); for (const e of [-1, 1]) add(s * 56.6, e * 21, 28, -s * Math.PI / 2); } return out;
  }
  /** the crowd: thousands of small people in one draw, who bounce, throw their arms up and pass a wave round */
  private people() {
    const P: number[] = [], NN: number[] = [], K: number[] = [], add = (g0: THREE.BufferGeometry, part: number) => { const g = g0.index ? g0.toNonIndexed() : g0, p = g.attributes.position, n = g.attributes.normal; for (let i = 0; i < p.count; i++) { P.push(p.getX(i), p.getY(i), p.getZ(i)); NN.push(n.getX(i), n.getY(i), n.getZ(i)); K.push(part); } };
    add(new THREE.CylinderGeometry(0.2, 0.16, 0.56, 6, 1, true).scale(1.05, 1, 0.66).translate(0, 1.16, 0), 0); add(new THREE.CylinderGeometry(0.15, 0.12, 0.88, 5, 1, true).translate(0, 0.44, 0), 1); add(new THREE.IcosahedronGeometry(0.125, 0).scale(0.88, 1.12, 1).translate(0, 1.6, 0), 2); add(new THREE.SphereGeometry(0.135, 6, 3, 0, 6.3, 0, 1.5).translate(0, 1.63, -0.02), 3);
    for (const s of [-1, 1]) add(new THREE.CylinderGeometry(0.05, 0.04, 0.6, 4, 1, true).translate(s * 0.26, 1.1, 0.03), s > 0 ? 4 : 5);
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(NN, 3)); g.setAttribute("aPart", new THREE.Float32BufferAttribute(K, 1));
    const q = preset().quality, touch = /Mobi|Android|iPhone|iPad/.test(navigator.userAgent), max = Math.min(this.seats.length / 4, touch ? 700 : q === "high" ? 6000 : q === "medium" ? 3000 : 1500), mat = new THREE.MeshStandardMaterial({ roughness: 0.85 });
    mat.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, { uT: this.time, uJoy: this.joy, uHype: this.hype });
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float aPart; uniform float uT, uJoy, uHype; varying vec3 vCrowd;").replace("#include <begin_vertex>", `#include <begin_vertex>
{ vec3 at = instanceMatrix[3].xyz; float id = fract(sin(dot(at.xz, vec2(12.99, 78.23))) * 43758.5), id2 = fract(id * 91.7), ang = atan(at.z, at.x); float wave = uHype * smoothstep(0.93, 1.0, cos(ang - uT * 0.55)); float up = max(step(0.25, id) * (at.x > 0.0 ? max(uJoy, 0.0) : max(-uJoy, 0.0)), wave);
  float hop = up * abs(sin(uT * (6.5 + id * 2.0) + id * 6.28)) * 0.24; float sitk = (1.0 - up) * step(id2, 0.72); // most sit until something happens
  if (aPart > 3.5) { float s = aPart < 4.5 ? 1.0 : -1.0; vec3 sh0 = vec3(s * 0.23, 1.4, 0.0); vec3 d = transformed - sh0; float a = up * (2.6 + 0.35 * sin(uT * 7.0 + id * 9.0)) + (1.0 - up) * (0.5 + 0.5 * max(0.0, sin(uT * 0.3 + id * 40.0) * 8.0 - 7.0)); float c = cos(-a), n = sin(-a); d.yz = vec2(d.y * c - d.z * n, d.y * n + d.z * c); d.x += s * up * 0.1; transformed = sh0 + d; }
  if (aPart > 0.5 && aPart < 1.5) { transformed.y *= 1.0 - 0.5 * sitk; transformed.z += sitk * 0.3 * (1.0 - transformed.y); } else transformed.y -= sitk * 0.44;
  transformed.y += hop; transformed.x += (1.0 - sitk) * 0.03 * sin(uT * 1.3 + id * 20.0);
  float sk = id2 < 0.75 ? 1.0 : 0.45; vec3 skin = vec3(0.72, 0.46, 0.33) * sk; vec3 hair = mix(vec3(0.05, 0.035, 0.03), vec3(0.25, 0.14, 0.07), id2); vCrowd = aPart < 0.5 ? instanceColor : aPart < 1.5 ? mix(vec3(0.03, 0.04, 0.07), vec3(0.16, 0.14, 0.12), id) : aPart < 2.5 ? skin : aPart < 3.5 ? hair : mix(instanceColor, skin, smoothstep(1.2, 0.9, position.y)); }`);
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vCrowd;").replace("#include <color_fragment>", "diffuseColor.rgb = vCrowd;"); };
    const im = new THREE.InstancedMesh(g, mat, max), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), U = new THREE.Vector3(0, 1, 0), V = new THREE.Vector3(), Sc = new THREE.Vector3(), c = new THREE.Color(), n = this.seats.length / 4, pick = Array.from({ length: n }, (_, i) => i); let h = 7; const rnd = () => (h = (h * 16807) % 2147483647) / 2147483647; for (let i = n - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [pick[i], pick[j]] = [pick[j], pick[i]]; }
    for (let i = 0; i < max; i++) { const o = pick[i] * 4, S = this.seats; M.compose(V.set(S[o], S[o + 1], S[o + 2]), Q.setFromAxisAngle(U, S[o + 3] + (rnd() - 0.5) * 0.4), Sc.setScalar(0.92 + rnd() * 0.16)); im.setMatrixAt(i, M); const fan = rnd() < 0.62; if (fan) c.setHex(S[o] > 0 ? (rnd() < 0.7 ? 0x1c8f58 : 0xf0f0ea) : rnd() < 0.7 ? 0xc62f28 : 0xf0e0d0); else c.setHSL(rnd(), 0.35, 0.15 + rnd() * 0.5); im.setColorAt(i, c); }
    im.frustumCulled = false; im.visible = false; return im;
  }
  score(clock: string, a: number, b: number, note: string) { const k = clock + a + b + note; if (k === this.shown) return; this.shown = k; const g = this.ctx; g.fillStyle = "#07090c"; g.fillRect(0, 0, 512, 192); g.textAlign = "center"; g.textBaseline = "middle"; if (!clock) { g.fillStyle = "#ffb81c"; g.font = "700 38px 'Space Grotesk', system-ui"; g.fillText("ESTÁDIO DAS COLINAS", 256, 74); g.fillStyle = "#cfd6dd"; g.font = "500 28px system-ui"; g.fillText("Next match 15:00 and 20:30", 256, 126); } else { g.font = "800 78px 'Space Grotesk', system-ui"; g.fillStyle = "#fff"; g.fillText(`${a} – ${b}`, 256, 80); g.font = "700 27px system-ui"; g.fillStyle = "#ff6a5e"; g.fillText("ALFAMA", 72, 80); g.fillStyle = "#58d697"; g.fillText("MARVILA", 438, 80); g.fillStyle = "#ffb81c"; g.font = "600 36px system-ui"; g.fillText(note || clock, 256, 156); } this.board.needsUpdate = true; }
  update(dt: number, d: number, night: number, on: boolean, hype: number) { this.group.visible = d < 2600; this.time.value += dt; this.crowd.visible = on && d < 520; this.lamps.emissiveIntensity = night * (on ? 14 : 2); this.hype.value += (hype - this.hype.value) * Math.min(1, dt); }
}
