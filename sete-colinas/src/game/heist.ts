// The heists, from the inside: a jeweller's, a museum of tiles and a bank vault. Each is drawn as a small map below and
// built as a real room with walls, cases, lasers, cameras and people. Guards walk their rounds, see what is in front of
// them (not through walls or behind their backs), hear shots and running feet, go and look, and only then shoot.
// With friends, the one who started the job runs the guards, the alarm and the bag (role "host"); everybody else's game
// draws what it is told (role "mate") and sends back totals: what they opened, drilled and hit.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type RAPIER from "@dimforge/rapier3d-compat";
import { G_STATIC, groups, R, world } from "../core/physics";
import type { Input } from "../core/input";
import type { Player } from "../player/player";
import type { CameraRig } from "../player/camera";
import { COPS, folkLoaded, Person } from "./folk";
import { Ragdoll } from "./ragdoll";
import { sfx, Loop } from "./audio";
import { IY, Kit, ROOM, roomShader, type Shops } from "./shops";
import { weaponModel, type Shootable } from "./weapons";

const CELL = 1.5, H = 3.7;
interface Plan { name: string; rows: string[]; wall: number; floor: number; trim: number; kind: number; guards: [number, number][][]; cams: [col: number, row: number, yaw: number][]; dark?: boolean; loud?: boolean; police: number }
/* # wall  P pillar  S way in and out  C glass case  c counter  L laser  A the panel  V vault door  K the code  M money  D safe boxes  O customer  b desk */
const PLANS: Record<string, Plan> = {
  jewel: { name: "Joalharia Dourada", wall: 0x3d2f2a, floor: 0xb8a68a, trim: 0xc79a3a, kind: 1, police: 45, loud: true, guards: [[[9, 2], [9, 6], [2, 6]]], cams: [[1, 1, 0.8]], rows: [
    "#############", "#C.C.C.C.C.C#", "#...........#", "#..cccccc...#", "#...........#", "#C.C.....C.C#", "#..O..S.....#", "#############"] },
  museum: { name: "Museu do Azulejo", wall: 0xe4ddcc, floor: 0x9a8f7c, trim: 0x2f5fa8, kind: 1, police: 80, dark: true, guards: [[[2, 8], [6, 8], [6, 12], [2, 12]], [[9, 7], [9, 13], [2, 14], [8, 14]], [[12, 1], [18, 1], [18, 7], [12, 6]], [[12, 10], [18, 10], [18, 15], [12, 15]], [[2, 4], [8, 4], [8, 1], [5, 2]]], cams: [[9, 5, 3.9], [18, 7, 3.9], [11, 9, 0.7]], rows: [
    "####################", "#A........#....P...#", "#..P......#........#", "#.........L....P...#", "#..P......#........#", "#.........#........#", "####.######...P....#", "#......#..#........#", "#.P..P.#..#####L####", "#......L..#........#", "#......#..L..P...P.#", "#.P..P.#..#........#", "#......#..#........#", "####L###..#..P...P.#", "#...S.....L........#", "#.........#........#", "####################"] },
  bank: { name: "Banco Sete Colinas", wall: 0xcfc6b4, floor: 0xa9a294, trim: 0x6b2b2b, kind: 1, police: 100, loud: true, guards: [[[3, 9], [19, 9]], [[18, 12], [13, 13]], [[10, 2], [19, 2], [12, 6]], [[12, 5], [10, 2]]], cams: [[20, 9, -2.3], [9, 1, 0.8]], rows: [
    "######################", "#DDDDDDD#............#", "#.......#..b....b....#", "#..M.M..#............#", "#.......V.....####.###", "#..M.M..#.....#......#", "#.......#.....#..bK..#", "#DDDDDDD###.###......#", "#########...##########", "#..........O....P....#", "#.P..ccccccc.........#", "#..............O.....#", "#.P...O.......P....P.#", "#..........S.........#", "######################"] },
};
interface Guard { p: Person; x: number; z: number; yaw: number; path: [number, number][]; at: number; wait: number; hp: number; sus: number; state: "walk" | "look" | "fight" | "down"; goal: { x: number; z: number } | null; way: { x: number; z: number }[]; fire: number; rag: Ragdoll | null; deadT: number; s: Shootable; cop: boolean; mark: THREE.Sprite; repath: number; shots: number; tx: number; tz: number; tyaw: number }
interface Use { x: number; z: number; r: number; label: string; hold: number; t: number; done: boolean; when?: () => boolean; act: () => void; tick?: (dt: number) => boolean; /** times it can be done, times it has been, and by me */ max?: number; n?: number; mine?: number; /** what it's worth */ worth?: number }
/** a friend who is in here with you */
export interface Mate { id: string; x: number; z: number; speed: number; alive: boolean }
interface Eye extends Mate { noise: number }
const WHY = ["The alarm goes off", "Glass breaks. The alarm goes off", "They know you're here", "The vault is open", "Shots fired", "Somebody walked through a beam", "A camera saw you", "A guard saw you"], ST = ["walk", "look", "fight", "down"] as const;
const num = (v: unknown, lim: number) => (typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= lim ? v : 0), arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []), obj = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {}), r2 = (v: number) => Math.round(v * 100) / 100;
export interface HeistDeps { scene: THREE.Scene; shops: Shops; player: Player; rig: CameraRig; notify(h: string, s?: number): void; say(who: string, line: string): void; heat(n: number): void; shots(): number; spark(x: number, y: number, z: number, kind: "glass" | "drill"): void; ensure(x: number, z: number): void; mates(): Mate[] }

export class Heist {
  plan: Plan | null = null; key = ""; /** euros in the bag */ take = 0; alarm = false; out = false; line = ""; private left = 0;
  private grid: string[] = []; private W = 0; private D = 0; private ox = 0; private oz = 0; private back = { x: 0, z: 0, yaw: 0 };
  private group = new THREE.Group(); private cols: RAPIER.Collider[] = []; private guards: Guard[] = []; private folk: { p: Person; x: number; z: number }[] = []; private uses: Use[] = []; private lasers: { m: THREE.Mesh; c: number; r: number; on: boolean; ph: number; vert: boolean }[] = []; private cams: { m: THREE.Object3D; cone: THREE.Mesh; x: number; z: number; yaw: number; dead: boolean; sus: number }[] = [];
  private vault: { m: THREE.Object3D; col: RAPIER.Collider | null; open: number; want: number } | null = null; private t = 0; private shots = 0; private sweep = 12; private ring = new Loop("siren", 200); private cur: Use | null = null;
  private heatV = 0; private jam = 0; private prog = 0; private code: number[] = []; private typed = 0; private dialT = 0; private codeOK = false; private drilling = false;
  private hud: HTMLElement; private mat = roomShader(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 })); private glow = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  private glass = new THREE.MeshStandardMaterial({ color: 0xcfe6ee, transparent: true, opacity: 0.22, roughness: 0.05, metalness: 0.3, depthWrite: false }); private red = new THREE.MeshBasicMaterial({ color: 0xff2418, transparent: true, opacity: 0.85, toneMapped: false }); private cone = new THREE.MeshBasicMaterial({ color: 0xff5a3a, transparent: true, opacity: 0.1, side: THREE.DoubleSide, depthWrite: false });
  role: "solo" | "host" | "mate" = "solo"; /** the crew module has your hands: no cases, no locks */ hands = false;
  private why = 0; private ask = 0; private hit: Record<number, number> = {}; private quietK: Record<number, number> = {}; private seen = new Map<string, { u: number[]; h: Record<string, unknown>; p: number }>(); private hurtM: Record<string, number> = {}; private hurtMe = 0; private drilled = 0; private fresh = true;
  constructor(private d: HeistDeps) { this.hud = document.createElement("div"); this.hud.className = "ht-hud"; document.getElementById("ui")!.append(this.hud); }
  get on() { return !!this.plan; }
  private wx(c: number) { return this.ox + (c - (this.W - 1) / 2) * CELL; }
  private wz(r: number) { return this.oz + (r - (this.D - 1) / 2) * CELL; }
  private cell(x: number, z: number) { return this.grid[Math.round((z - this.oz) / CELL + (this.D - 1) / 2)]?.[Math.round((x - this.ox) / CELL + (this.W - 1) / 2)] ?? "#"; }
  private wall(ch: string) { return ch === "#" || ch === "P" || (ch === "V" && !(this.vault && this.vault.open > 0.6)); }
  private solid(ch: string) { return this.wall(ch) || "CcDMbA".includes(ch); }
  private sees(ax: number, az: number, bx: number, bz: number) { const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.45); for (let i = 1; i < n; i++) if (this.wall(this.cell(ax + (bx - ax) * i / n, az + (bz - az) * i / n))) return false; return true; }

  // ---- in and out
  enter(key: string, door: { x: number; z: number; yaw: number }, role: Heist["role"] = "solo") {
    if (this.plan || !Object.hasOwn(PLANS, key)) return; this.role = role; this.why = this.ask = this.hurtMe = this.drilled = 0; this.hit = {}; this.quietK = {}; this.seen.clear(); this.hurtM = {}; this.fresh = true; this.hands = false;
    const P = this.plan = PLANS[key]; this.key = key; this.grid = P.rows; this.W = P.rows[0].length; this.D = P.rows.length; this.ox = door.x; this.oz = door.z; this.back = { ...door };
    this.take = 0; this.alarm = false; this.out = false; this.left = 0; this.t = 0; this.shots = this.d.shots(); this.sweep = 12; this.heatV = this.jam = this.prog = this.typed = 0; this.codeOK = this.drilling = false; this.code = [0, 0, 0].map(() => 10 + Math.floor(Math.random() * 80));
    this.mat.color.setScalar(P.dark ? 0.3 : 1); ROOM.uKind.value = P.kind; ROOM.uRoom.value.set(this.W * CELL, H, this.D * CELL); this.build(P);
    let s = [0, 0]; P.rows.forEach((r, j) => { const i = r.indexOf("S"); if (i >= 0) s = [i, j]; });
    this.d.shops.visit({ group: this.group, x: this.ox, z: this.oz, w: this.W * CELL, d: this.D * CELL, h: H, dim: P.dark ? 0.3 : 1, sx: this.wx(s[0]), sz: this.wz(s[1]) });
    if (!P.dark && role === "solo") { const k = ["f17", "f07", "f14", "f05"].find(folkLoaded); if (k) { const p = new Person(k); p.pose.hold = "pistol"; p.hold(weaponModel("pistol")); this.group.add(p.root); this.crew = { p, x: this.wx(s[0] - 1), z: this.wz(s[1]), yaw: Math.PI, fire: 1, way: [], re: 0 }; } }
    this.uses.push({ x: this.wx(s[0]), z: this.wz(s[1]) + 0.35, r: 1.1, label: "Leave", hold: 0.35, t: 0, done: false, when: () => this.t > 4 && (this.take > 0 || !this.alarm), act: () => this.leave() });
    for (const u of this.uses) { u.max ??= 1; u.n = u.mine = 0; }
  }
  /** the job goes on without this place: back to the street */
  expel() { if (!this.plan) return; this.d.shops.unvisit(this.back); this.clear(); }
  private leave() { if (this.take <= 0) { this.uses[this.uses.length - 1].done = false; this.d.notify("You came for something. It's still in there"); return; } this.out = true; this.d.shops.unvisit(this.back); this.clear(); }
  /** taken away or dead: pull the whole place down */
  clear() {
    if (!this.plan) return; this.plan = null; for (const c of this.cols) world.removeCollider(c, false); this.cols = []; this.group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && (m.material === this.mat || m.material === this.glow || m.material === this.glass || m.material === this.red || m.material === this.cone)) m.geometry.dispose(); });
    this.group.removeFromParent(); this.group = new THREE.Group(); this.guards = []; this.folk = []; this.uses = []; this.lasers = []; this.cams = []; this.vault = null; this.crew = null; this.ring.set(0); this.hud.classList.remove("on"); this.d.player.slow = 0;
  }

  private build(P: Plan) {
    const k = new Kit(), W = this.W * CELL, D = this.D * CELL, X = (c: number) => (c - (this.W - 1) / 2) * CELL, Z = (r: number) => (r - (this.D - 1) / 2) * CELL, at = (c: number, r: number) => this.grid[r]?.[c] ?? "#";
    k.box(W, 0.4, D, 0, -0.4, 0, P.floor, true); k.box(W, 0.3, D, 0, H, 0, 0xe2dccf, true);
    for (let r = 0; r < this.D; r++) for (let c = 0; c < this.W; c++) if (at(c, r) === "#") { let n = 1; while (c + n < this.W && at(c + n, r) === "#") n++; k.box(n * CELL, H, CELL, X(c + (n - 1) / 2), 0, Z(r), P.wall, true); c += n - 1; }
    // skirting, a dado rail and a cornice wherever a wall meets a room
    for (let r = 1; r < this.D - 1; r++) for (let c = 1; c < this.W - 1; c++) { if (at(c, r) === "#") continue;
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (at(c + dc, r + dr) === "#") { const w = dc ? 0.05 : CELL, d = dr ? 0.05 : CELL, x = X(c) + dc * (CELL / 2 - 0.025), z = Z(r) + dr * (CELL / 2 - 0.025); k.box(w, 0.16, d, x, 0, z, P.trim); k.box(w * (dc ? 1.4 : 1), 0.07, d * (dr ? 1.4 : 1), x, 1.1, z, P.trim); k.box(w * (dc ? 2.4 : 1), 0.14, d * (dr ? 2.4 : 1), x, H - 0.16, z, 0xf2ecdf);
        if (P.trim === 0x2f5fa8 && (c * 7 + r * 3) % 2 === 0) { const y = 1.35; for (let i = 0; i < 6; i++) for (let j = 0; j < 6; j++) { const u = (i - 2.5) * 0.2, h = Math.abs(Math.sin((i + c * 3) * 2.7) * Math.cos((j + r * 5) * 1.9)); k.box(dc ? 0.03 : 0.19, 0.19, dr ? 0.03 : 0.19, x + (dr ? u : 0), y + j * 0.2, z + (dc ? u : 0), h > 0.55 ? 0x2a55a0 : h > 0.25 ? 0x9db8dc : 0xeef0ea); } } } }
    for (let r = 2; r < this.D; r += 4) for (let c = 2; c < this.W; c += 4) if (at(c, r) !== "#") k.box(1.1, 0.05, 0.5, X(c), H - 0.05, Z(r), P.dark ? 0x3a4658 : 0xfff2d8, false, true);
    // what makes it a place: framed pictures, plants in the corners, rope lines, vases on plinths, benches, a rug
    for (let r = 1; r < this.D - 1; r++) for (let c = 1; c < this.W - 1; c++) { if (at(c, r) !== ".") continue; const x = X(c), z = Z(r), n = (c * 31 + r * 17) % 11, up = at(c, r - 1) === "#", lf = at(c - 1, r) === "#", rt = at(c + 1, r) === "#";
      if (up && !P.dark && c % 3 === 1) { const y = 1.55, zz = z - CELL / 2, col = [0x7a3b2a, 0x2f5a6a, 0x8a7a3a, 0x3f5a3a][n % 4]; k.box(1.0, 0.76, 0.05, x, y, zz + 0.03, 0xb08a3a); k.box(0.88, 0.64, 0.02, x, y + 0.06, zz + 0.06, 0xe8dcc0); k.box(0.88, 0.26, 0.021, x, y + 0.06, zz + 0.061, col); k.box(0.3, 0.22, 0.022, x - 0.15 + (n % 3) * 0.12, y + 0.3, zz + 0.062, 0xc97a3a); k.box(0.5, 0.03, 0.09, x, y + 0.84, zz + 0.09, 0xfff0c8, false, true); }
      if (up && (lf || rt) && !P.dark) { const px = x + (lf ? -0.3 : 0.3), pz = z - 0.3; k.box(0.42, 0.44, 0.42, px, 0, pz, 0x8a5236, true); for (let i = 0; i < 16; i++) { const a = i * 2.4, h = 0.42 + (i % 5) * 0.22; k.box(0.05 + (i % 3) * 0.02, 0.42, 0.16, px + Math.cos(a) * 0.14 * (1 + i % 3), h, pz + Math.sin(a) * 0.14 * (1 + i % 3), i % 2 ? 0x2f5a30 : 0x46763d); } }
      if (P.dark && n === 3 && at(c - 1, r) === "." && at(c + 1, r) === "." && at(c, r - 1) === "." && at(c, r + 1) === ".") { k.box(0.5, 0.95, 0.5, x, 0, z, 0xf0ebe0, true); for (let i = 0; i < 9; i++) { const w = [0.14, 0.24, 0.32, 0.35, 0.33, 0.26, 0.17, 0.13, 0.2][i]; k.box(w, 0.055, w, x, 0.95 + i * 0.055, z, i % 3 === 1 ? 0x2a55a0 : 0xeef0ea); } }
      if (P.dark && n === 7 && !up) { k.box(1.35, 0.08, 0.42, x, 0.42, z, 0x6a4a30, true); for (const i of [-0.55, 0.55]) k.box(0.08, 0.42, 0.36, x + i, 0, z, 0x2a2420); } }
    if (this.key === "bank") for (const c of [6, 8, 10]) { const x = X(c); for (const z of [Z(11) - 0.3, Z(12)]) { k.box(0.3, 0.03, 0.3, x, 0, z, 0xb08a3a); k.box(0.05, 0.95, 0.05, x, 0, z, 0xc9a24a, true); k.box(0.1, 0.07, 0.1, x, 0.93, z, 0xe0bb60); } for (let i = 0; i < 9; i++) { const t = (i + 0.5) / 9, z = Z(11) - 0.3 + t * (Z(12) - Z(11) + 0.3); k.box(0.045, 0.045, 0.21, x, 0.84 - Math.sin(t * Math.PI) * 0.2, z, 0x7a1626); } }
    if (this.key === "jewel") { k.box(6.4, 0.012, 2.4, 0, 0, Z(5.1), 0x5a1a22); k.box(6.0, 0.014, 2.0, 0, 0, Z(5.1), 0x7a2630); for (const x of [-3, 0, 3]) { k.box(0.02, 0.7, 0.02, x, H - 0.7, Z(3), 0x222222); for (let i = 0; i < 8; i++) k.box(0.07, 0.16, 0.07, x + Math.cos(i * 0.785) * 0.3, H - 0.95, Z(3) + Math.sin(i * 0.785) * 0.3, 0xffe2a8, false, true); k.box(0.72, 0.04, 0.72, x, H - 0.76, Z(3), 0xc79a3a); } }
    const gl: THREE.BufferGeometry[] = [], paneOf = (x: number, z: number, w: number, d: number) => { const g = new THREE.BoxGeometry(w, 0.5, d); g.translate(x, 1.2, z); return g; };
    const cases: { x: number; z: number; pane: THREE.Mesh; goods: THREE.Mesh }[] = [];
    this.grid.forEach((row, r) => [...row].forEach((ch, c) => {
      const x = X(c), z = Z(r), wx = this.ox + x, wz = this.oz + z;
      if (ch === "P") { k.box(0.7, 0.25, 0.7, x, 0, z, 0xd9d2c4, true); k.box(0.5, H - 0.5, 0.5, x, 0.25, z, 0xefe9dc, true); k.box(0.72, 0.25, 0.72, x, H - 0.25, z, 0xd9d2c4); }
      if (ch === "c") { k.box(CELL, 1.0, 0.65, x, 0, z, 0x5a3d2a, true); k.box(CELL, 0.06, 0.8, x, 1.0, z, 0xd8d0c0); if (this.key === "bank") k.box(CELL * 0.92, 0.9, 0.03, x, 1.1, z, 0xbfd6df); }
      if (ch === "b") { k.box(1.3, 0.06, 0.7, x, 0.72, z, 0x6a4a30, true); for (const i of [-0.58, 0.58]) k.box(0.06, 0.72, 0.6, x + i, 0, z, 0x3a2c20); k.box(0.5, 0.34, 0.04, x, 0.84, z - 0.15, 0x14181e); k.box(0.46, 0.3, 0.01, x, 0.86, z - 0.125, 0x5f9fd0, false, true); }
      if (ch === "D") { k.box(CELL, 2.3, 0.7, x, 0, z, 0x6f757b, true); const s = r < 4 ? 1 : -1; for (let i = 0; i < 4; i++) for (let j = 0; j < 7; j++) { k.box(0.33, 0.28, 0.03, x + (i - 1.5) * 0.37, 0.1 + j * 0.31, z + s * 0.36, 0x9aa1a8); k.box(0.05, 0.05, 0.03, x + (i - 1.5) * 0.37 + 0.09, 0.21 + j * 0.31, z + s * 0.385, 0xc7a040); } }
      if (ch === "C") {
        k.box(1.1, 0.95, 0.7, x, 0, z, 0x2a1d18, true); k.box(1.16, 0.05, 0.76, x, 0.93, z, P.trim); k.box(1.0, 0.02, 0.6, x, 0.98, z, 0x1c2f4a); k.box(0.9, 0.02, 0.04, x, 1.42, z - 0.22, 0xfff0c8, false, true);
        const parts: THREE.BufferGeometry[] = []; for (let i = 0; i < 4; i++) { const g = i % 2 ? new THREE.TorusGeometry(0.055, 0.012, 6, 16).rotateX(1.2) : new THREE.OctahedronGeometry(0.035); g.translate(x - 0.33 + i * 0.22, 1.05, z + (i % 2 ? 0.08 : -0.04)); parts.push(g.index ? g.toNonIndexed() : g); }
        const goods = new THREE.Mesh(mergeGeometries(parts)!, new THREE.MeshStandardMaterial({ color: 0xffd98a, metalness: 1, roughness: 0.15, emissive: 0x6a4a10, emissiveIntensity: 0.5 })), pane = new THREE.Mesh(paneOf(x, z, 1.06, 0.66), this.glass); this.group.add(goods, pane); cases.push({ x: wx, z: wz, pane, goods });
      }
      if (ch === "L") {
        const vert = at(c, r - 1) === "#", parts: THREE.BufferGeometry[] = []; for (let i = 0; i < 6; i++) parts.push(new THREE.BoxGeometry(vert ? 0.018 : CELL, 0.018, vert ? CELL : 0.018).translate(x, 0.3 + i * 0.42, z)); const m = new THREE.Mesh(mergeGeometries(parts)!, this.red); this.group.add(m); this.lasers.push({ m, c: wx, r: wz, on: true, ph: (c * 3 + r) % 4, vert });
        k.box(vert ? 0.12 : 0.05, 2.7, vert ? 0.05 : 0.12, x + (vert ? 0 : CELL / 2 - 0.03), 0, z + (vert ? CELL / 2 - 0.03 : 0), 0x23262b);
      }
      if (ch === "M") { const m = new THREE.Group(), gg: THREE.BufferGeometry[] = []; k.box(1.0, 0.08, 0.7, x, 0.25, z, 0x3c4248, true); for (const i of [-0.45, 0.45]) k.box(0.05, 0.9, 0.05, x + i, 0.1, z - 0.3, 0x3c4248);
        const n: THREE.Mesh[] = []; for (let l = 0; l < 4; l++) { const q = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.13, 0.6), new THREE.MeshStandardMaterial({ map: cash(), roughness: 0.85 })); q.position.set(x, 0.4 + l * 0.135, z); n.push(q); m.add(q); } void gg; this.group.add(m);
        const u: Use = { x: wx, z: wz, r: 1.35, label: "Fill the bag", hold: 1.5, t: 0, done: false, max: 4, worth: 2400, act: () => { const q = n.pop(); if (q) q.visible = false; sfx.cash(); } }; this.uses.push(u); }
      if (ch === "A") { const m = new THREE.Mesh(new THREE.PlaneGeometry(1.25, 1.25), new THREE.MeshStandardMaterial({ map: azulejo(), roughness: 0.25 })); m.position.set(x, 1.6, z - CELL / 2 + 0.05); this.group.add(m); k.box(1.45, 1.45, 0.04, x, 0.875, z - CELL / 2 + 0.02, 0xb08a3a); k.box(0.6, 0.04, 0.12, x, 2.55, z - CELL / 2 + 0.12, 0xfff0c8, false, true);
        this.uses.push({ x: wx, z: wz, r: 1.5, label: "Cut the panel out", hold: 6, t: 0, done: false, worth: 9000, act: () => { m.visible = false; sfx.cash(); this.d.say("Dr.ª Lurdes", "Careful with it. It's older than the bridge, older than the earthquake. Now get out the way you came."); } }); this.grid = this.grid.slice(); }
      if (ch === "O") this.person(["f05", "m06", "f09", "m10"][(c + r) % 4], wx, wz);
      if (ch === "K") this.uses.push({ x: wx, z: wz, r: 1.5, label: "Open the wall safe", hold: 0, t: 0, done: false, act: () => { this.codeOK = true; this.d.player.slow = 0; this.d.say("Marisa", "That's the vault code. The door's in the back. Set up the drill and keep it cool."); }, tick: (dt) => this.dial(dt) });
      if (ch === "V") {
        const g = new THREE.Group(), steel = new THREE.MeshStandardMaterial({ color: 0x9aa3ab, metalness: 0.85, roughness: 0.32 }), dark = new THREE.MeshStandardMaterial({ color: 0x4a5058, metalness: 0.8, roughness: 0.4 }), leaf = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.2, 0.42, 48).rotateZ(Math.PI / 2), steel); leaf.position.set(0, 1.25, 0.72);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.98, 0.07, 10, 48).rotateY(Math.PI / 2), dark); rim.position.set(0.22, 1.25, 0.72); g.add(leaf, rim); for (let i = 0; i < 12; i++) { const b = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.1, 10).rotateZ(Math.PI / 2), dark), a = i / 12 * 6.283; b.position.set(0.24, 1.25 + Math.sin(a) * 0.8, 0.72 + Math.cos(a) * 0.8); g.add(b); }
        const wheel = new THREE.Group(); wheel.name = "wheel"; wheel.add(new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.028, 8, 32).rotateY(Math.PI / 2), steel)); for (let i = 0; i < 5; i++) { const s = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.3, 8).translate(0, 0.15, 0), steel); s.rotation.x = i / 5 * 6.283; wheel.add(s); } wheel.position.set(0.36, 1.25, 0.72); g.add(wheel);
        g.position.set(x + 0.4, 0, z - 0.72); this.group.add(g); k.box(CELL, H - 2.5, CELL, x, 2.5, z, P.wall, true);
        this.vault = { m: g, col: world.createCollider(R.ColliderDesc.cuboid(0.3, 1.25, CELL / 2).setTranslation(wx + 0.3, IY + 1.25, wz).setCollisionGroups(groups(G_STATIC, 0xffff))), open: 0, want: 0 };
        this.uses.push({ x: wx + 1.4, z: wz, r: 1.5, label: "Drill the lock", hold: 0, t: 0, done: false, when: () => this.codeOK, act: () => { this.drilling = false; this.prog = 1; this.vault!.want = 1; sfx.thunder(0.2); this.d.say("Marisa", "Listen to that. Four trolleys. Fill the bag, but remember you have to run with it."); this.raise(3); }, tick: (dt) => this.drill(dt) });
      }
    }));
    for (const q of cases) this.uses.push({ x: q.x, z: q.z, r: 1.35, label: "Smash the case", hold: 0.12, t: 0, done: false, worth: 320 + Math.round(Math.abs(Math.sin(q.x * 12.9 + q.z * 78.2)) * 14) * 20, act: () => { q.pane.visible = q.goods.visible = false; sfx.crash(9, q.x, q.z); if (Math.hypot(q.x - this.d.player.pos.x, q.z - this.d.player.pos.z) < 1.6) this.d.player.strikeT = 0.38; for (let i = 0; i < 26; i++) this.d.spark(q.x, IY + 1.2, q.z, "glass"); sfx.cash(); this.raise(1); } });
    for (const [c, r, yaw] of P.cams) {
      const m = new THREE.Group(), x = X(c), z = Z(r), body = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.32).translate(0, 0, 0.1), new THREE.MeshStandardMaterial({ color: 0xe8e8e6, roughness: 0.4 })), eye = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), this.red); eye.position.set(0, 0, 0.27);
      const cg = new THREE.ConeGeometry(3.1, 7.6, 24, 1, true).translate(0, -3.8, 0).rotateX(-Math.PI / 2), cone = new THREE.Mesh(cg, this.cone.clone()); cone.rotation.x = 0.42; m.add(body, eye, cone); m.position.set(x, H - 0.45, z); this.group.add(m); this.cams.push({ m, cone, x: this.ox + x, z: this.oz + z, yaw, dead: false, sus: 0 });
    }
    void gl;
    const add = (g: THREE.BufferGeometry[], mat: THREE.Material) => { if (!g.length) return; const m = new THREE.Mesh(mergeGeometries(g)!, mat); m.receiveShadow = true; this.group.add(m); }; add(k.geos, this.mat); add(k.glow, this.glow); this.group.position.set(this.ox, IY, this.oz);
    for (const b of k.boxes) this.cols.push(world.createCollider(R.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(this.ox + b.x, IY + b.y, this.oz + b.z).setCollisionGroups(groups(G_STATIC, 0xffff))));
    const keys = ["bm2", "m09", "m04", "m17"].filter(folkLoaded); if (this.role !== "mate") P.guards.forEach((path, i) => this.guard(keys[i % Math.max(1, keys.length)] ?? "bm2", path, false));
  }
  private person(key: string, x: number, z: number) { if (!folkLoaded(key)) return; const p = new Person(key); p.root.position.set(x - this.ox, 0, z - this.oz); p.root.rotation.y = Math.random() * 6; this.group.add(p.root); this.folk.push({ p, x, z }); }
  private guard(key: string, path: [number, number][], cop: boolean) {
    if (!folkLoaded(key)) return null; const p = new Person(key), x = this.wx(path[0][0]), z = this.wz(path[0][1]); p.pose.hold = "pistol"; p.hold(weaponModel("pistol")); this.group.add(p.root);
    const mark = new THREE.Sprite(new THREE.SpriteMaterial({ map: marks("?"), depthTest: false, transparent: true })); mark.scale.setScalar(0.42); mark.visible = false; mark.renderOrder = 9; this.group.add(mark);
    const g: Guard = { p, x, z, yaw: 0, path, at: 0, wait: 1, hp: cop ? 120 : 90, sus: 0, state: cop ? "fight" : "walk", goal: null, way: [], fire: 1, rag: null, deadT: 0, cop, mark, repath: 0, shots: 0, tx: x, tz: z, tyaw: 0, s: null! };
    g.s = { get x() { return g.x; }, y: IY, get z() { return g.z; }, h: 1.78, hurt: (dmg, dir, _at, head, melee) => {
      if (g.state === "down") return; const quiet = melee && g.state !== "fight" && g.sus < 0.6, k = melee ? 1.4 : 2.2; if (quiet) this.d.notify("Out cold. Nobody heard a thing", 2.5);
      if (this.role === "mate") { const i = this.guards.indexOf(g); if (quiet) { this.quietK[i] = 1; this.fall(g, dir.x * k, dir.z * k); } else this.hit[i] = Math.round((this.hit[i] ?? 0) + (head ? dmg * 2.5 : dmg)); return; }
      this.wound(g, quiet ? 200 : head ? dmg * 2.5 : dmg, quiet, dir.x * k, dir.z * k); } };
    this.guards.push(g); return g;
  }
  private wound(g: Guard, dmg: number, quiet: boolean, x: number, z: number) { if (g.state === "down") return; g.hp -= dmg; if (g.hp <= 0) this.fall(g, x, z); else { g.state = "fight"; if (!quiet) this.raise(2); } }
  private fall(g: Guard, x: number, z: number) { if (g.state === "down") return; g.state = "down"; g.mark.visible = false; g.p.hold(null); g.p.root.position.set(g.x - this.ox, 0, g.z - this.oz); g.rag = new Ragdoll(g.p, g.x, IY, g.z, g.yaw); g.rag.floor = () => IY; g.rag.tone = 0; g.rag.push(0, 0, 0, x, 0.2, z); sfx.thud(g.x, g.z); }
  people(x: number, z: number, r: number) { return this.plan ? this.guards.filter((g) => g.state !== "down" && Math.hypot(g.x - x, g.z - z) < r).map((g) => g.s) : []; }
  /** something here was opened, smashed or emptied, by me or by a friend: everybody sees it, whoever runs the job counts it */
  private did(u: Use, mine: boolean) { if (u.n! >= u.max!) return; u.n!++; if (mine) u.mine!++; u.t = 0; u.done = u.n! >= u.max!; u.act(); if (this.role !== "mate") this.take += u.worth ?? 0; this.load(); }
  private load() { this.d.player.slow = Math.min(0.38, this.take / 60000 / (1 + this.d.mates().length)); }
  raise(why: number) { if (this.alarm || !this.plan) return; if (this.role === "mate") { this.ask ||= why || 1; return; } this.why = why; this.sound(why); }
  private sound(why: number) { this.alarm = true; this.left = this.plan!.police; this.d.notify(`<b>ALARM</b> · ${WHY[why] ?? WHY[0]}`, 5); sfx.star(); this.d.heat(this.key === "bank" ? 4 : this.key === "museum" ? 2 : 3); for (const g of this.guards) if (g.state !== "down") { g.state = "fight"; } }

  // ---- the two locks
  /** a dial with three numbers: it ticks louder and the needle trembles as you come up to the right one */
  private dial(dt: number) {
    const i = this.inp!, a = i.steer; this.d.player.slow = Math.abs(i.forward) > 0.3 ? 0 : 1; /* the hand is on the dial, not the feet */ this.dialT = (this.dialT + a * dt * (i.sprint ? 40 : 14) + 100) % 100; const want = this.code[this.typed], off = Math.abs(((this.dialT - want + 150) % 100) - 50), near = Math.max(0, 1 - off / 9);
    if (Math.abs(a) > 0.1 && Math.floor(this.dialT) !== this.lastTick) { this.lastTick = Math.floor(this.dialT); if (near > 0) sfx.click(); }
    const h = `<svg viewBox="-60 -60 120 120"><circle r="52" fill="#15181d" stroke="#c9a24a" stroke-width="3"/>${Array.from({ length: 50 }, (_, k) => { const q = k / 50 * 6.2832 - 1.5708, l = k % 5 ? 44 : 39; return `<line x1="${Math.cos(q) * l}" y1="${Math.sin(q) * l}" x2="${Math.cos(q) * 48}" y2="${Math.sin(q) * 48}" stroke="#cfd4da" stroke-width="${k % 5 ? 0.7 : 1.6}"/>`; }).join("")}<g transform="rotate(${this.dialT * 3.6 + (near > 0 ? (Math.random() - 0.5) * near * 9 : 0)})"><path d="M0-36 4 0-4 0Z" fill="${near > 0.75 ? "#5fe08a" : "#ffb81c"}"/><circle r="9" fill="#c9a24a"/></g></svg><p>A / D turns it. Feel for the tremble, then press <kbd>F</kbd></p><p>${"●".repeat(this.typed)}${"○".repeat(3 - this.typed)}</p>`;
    this.panel(h); if (i.enterHit && this.t > this.jam) { if (off < 1.8) { sfx.mission(3); if (++this.typed >= 3) return true; } else { sfx.deny(); this.typed = 0; this.jam = this.t + 0.6; } }
    return false;
  }
  private lastTick = 0;
  /** hold to drill, let go before the bit overheats */
  private drill(dt: number) {
    const i = this.inp!, held = i.key("KeyF") || i.btn(3); if (this.jam > this.t) { this.heatV = Math.max(0, this.heatV - dt * 0.22); this.panel(this.bars("The bit is stuck. Wait for it to cool", 1)); return false; }
    this.drilling = held; if (held) { this.heatV += dt * (0.12 + 0.05 * Math.sin(this.t * 1.7)); this.prog += dt / 24; this.drilled += dt / 24; if (Math.random() < dt * 30) this.d.spark(this.d.player.pos.x - 0.7, IY + 1.25, this.d.player.pos.z, "drill"); } else this.heatV = Math.max(0, this.heatV - dt * 0.3);
    if (this.heatV > 1) { this.jam = this.t + 5; this.heatV = 1; sfx.deny(); this.d.notify("The drill seized up", 2); } this.panel(this.bars("Hold <kbd>F</kbd> to drill. Let go before it overheats", this.heatV));
    return this.prog >= 1 && this.role !== "mate"; // with friends, whoever runs the job adds up everybody's drilling
  }
  private bars(t: string, hot: number) { return `<p>${t}</p><div class="ht-bar"><i style="width:${this.prog * 100}%"></i></div><div class="ht-bar hot"><i style="width:${hot * 100}%;background:hsl(${50 - hot * 50} 95% 55%)"></i></div>`; }
  private panel(h: string) { if (this.hud.innerHTML !== h) this.hud.innerHTML = h; this.hud.classList.add("on"); }
  private inp: Input | null = null;
  private crew: { p: Person; x: number; z: number; yaw: number; fire: number; way: { x: number; z: number }[]; re: number } | null = null;
  /** your partner: keeps up with you, stays out of the way, and shoots back once it goes loud */
  private partner(dt: number, px: number, pz: number) {
    const c = this.crew; if (!c) return; const d = Math.hypot(px - c.x, pz - c.z); let speed = 0, face: number | null = null, foe: Guard | null = null, fd = 14; if (this.alarm) for (const g of this.guards) { const q = Math.hypot(g.x - c.x, g.z - c.z); if (g.state !== "down" && q < fd && this.sees(c.x, c.z, g.x, g.z)) { fd = q; foe = g; } }
    c.p.pose.aiming = !!foe; c.p.pose.recoil = Math.max(0, c.p.pose.recoil - dt * 8);
    if (foe) { face = Math.atan2(foe.x - c.x, foe.z - c.z); if ((c.fire -= dt) < 0) { c.fire = 0.9 + Math.random() * 0.8; c.p.pose.recoil = 1; sfx.shot("pistol", c.x, c.z); if (Math.random() < 0.5) foe.s.hurt(30, new THREE.Vector3(Math.sin(face), 0, Math.cos(face)), new THREE.Vector3(foe.x, IY + 1.2, foe.z), false, false); } }
    else if (d > 3.6) { if ((c.re -= dt) < 0) { c.re = 0.5; c.way = this.route(c.x, c.z, px, pz); } if (c.way.length > 1) speed = d > 7 ? 4.6 : 2; }
    if (speed && c.way.length) { const w = c.way[0], ex = w.x - c.x, ez = w.z - c.z, l = Math.hypot(ex, ez); if (l < 0.25) c.way.shift(); else { const s = Math.min(l, speed * dt); c.x += ex / l * s; c.z += ez / l * s; face = Math.atan2(ex, ez); } } else { speed = 0; face ??= Math.atan2(px - c.x, pz - c.z); }
    const b = face! - c.yaw; c.yaw += Math.atan2(Math.sin(b), Math.cos(b)) * Math.min(1, dt * 6); c.p.root.position.set(c.x - this.ox, 0, c.z - this.oz); c.p.root.rotation.y = c.yaw; c.p.animate(dt, speed);
  }

  update(dt: number, input: Input) {
    const P = this.plan; if (!P) return; this.inp = input; this.t += dt; const pl = this.d.player, px = pl.pos.x, pz = pl.pos.z, alive = pl.health > 0;
    // noise: a shot is heard everywhere, running feet nearby
    const fired = this.d.shots() !== this.shots; this.shots = this.d.shots(); if (fired) this.raise(4); if (fired || this.alarm) { for (const f of this.folk) f.p.pose.handsUp = 1; }
    const step = pl.speed > 5 ? 6.5 : pl.speed > 2.4 ? 2.6 : 0;
    // the way through: shortest path over the plan, a step every half second
    if (this.role === "mate") for (const g of this.guards) this.follow(g, dt);
    else { const eyes: Eye[] = [{ id: "", x: px, z: pz, speed: pl.speed, alive, noise: step }]; for (const m of this.d.mates()) eyes.push({ ...m, noise: m.speed > 5 ? 6.5 : m.speed > 2.4 ? 2.6 : 0 }); for (const g of this.guards) this.think(g, dt, eyes); }
    for (const f of this.folk) { f.p.pose.handsUp += ((this.alarm ? 1 : 0) - f.p.pose.handsUp) * Math.min(1, dt * 6); if (!this.alarm) f.p.pose.act = "listen"; else f.p.pose.act = null; f.p.animate(dt, 0); }
    for (const l of this.lasers) { l.on = !this.alarm && (this.t * 0.55 + l.ph) % 4 < 2.7; l.m.visible = l.on; if (l.on && Math.abs(px - l.c) < (l.vert ? 0.28 : CELL / 2) && Math.abs(pz - l.r) < (l.vert ? CELL / 2 : 0.28)) this.raise(5); }
    for (const c of this.cams) { c.m.rotation.y = c.yaw + Math.sin(this.t * 0.55 + c.yaw) * 0.75; const dx = px - c.x, dz = pz - c.z, d = Math.hypot(dx, dz), a = Math.atan2(dx, dz) - c.m.rotation.y, see = !this.alarm && d < 7.4 && Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < 0.4 && this.sees(c.x, c.z, px, pz); c.sus = Math.max(0, Math.min(1, c.sus + (see ? dt * 1.1 : -dt * 0.5))); (c.cone.material as THREE.MeshBasicMaterial).opacity = this.alarm ? 0 : 0.07 + c.sus * 0.25; if (c.sus >= 1 && !P.loud) this.raise(6); else if (c.sus >= 1 && this.key === "bank" && this.t > 6 && this.codeOK) this.raise(6); }
    if (this.vault) { const v = this.vault; if (v.want && v.open < 1) { v.open = Math.min(1, v.open + dt * 0.3); v.m.getObjectByName("wheel")!.rotation.x += dt * 5 * (1 - v.open); v.m.rotation.y = -Math.max(0, v.open - 0.25) / 0.75 * 1.75; if (v.open > 0.6 && v.col) { world.removeCollider(v.col, false); v.col = null; } } }
    if (this.alarm) { this.ring.set(0.1, 1.5); if ((this.left -= dt) <= 0 && this.role !== "mate") { if ((this.sweep += dt) > 11 && this.guards.filter((g) => g.cop && g.state !== "down").length < 4) { this.sweep = 0; const k = COPS.filter((q) => folkLoaded(q)); let s: [number, number] = [1, 1]; P.rows.forEach((r, j) => { const i = r.indexOf("S"); if (i >= 0) s = [i, j]; }); if (k.length) { this.guard(k[Math.floor(Math.random() * k.length)], [s], true); this.d.notify("The police are coming in", 2.5); } } } }
    this.partner(dt, px, pz);
    // what there is to do here
    let near: Use | null = null, bd = 9; if (!this.hands) for (const u of this.uses) { if (u.done || (u.when && !u.when())) continue; const d = Math.hypot(px - u.x, pz - u.z); if (d < u.r && d < bd) { bd = d; near = u; } }
    if (near !== this.cur) { if (this.cur) this.cur.t = 0; this.load(); this.cur = near; this.drilling = false; } const held = input.key("KeyF") || input.btn(3);
    if (near && alive && !pl.rag) { if (near.tick) { if (near.tick(dt)) this.did(near, true); } else { near.t = held ? near.t + dt : Math.max(0, near.t - dt * 2); this.panel(`<p>${near.hold > 1 ? "Hold" : ""} <kbd>F</kbd> ${near.label}</p>${near.hold > 0.5 ? `<div class="ht-bar"><i style="width:${Math.min(1, near.t / near.hold) * 100}%"></i></div>` : ""}`); if (near.t >= near.hold && held) { if (near === this.uses[this.uses.length - 1]) { near.done = true; near.act(); } else this.did(near, true); } } } else this.hud.classList.remove("on");
    if (!this.plan) return;
    const todo = this.key === "jewel" ? (this.take ? "Smash more cases or <b>get out</b>" : "Smash the <b>glass cases</b>") : this.key === "museum" ? (this.take ? "Get back to the <b>door</b>" : "Find the <b>blue panel</b>. Stay out of the light and the beams") : this.vault?.want ? (this.take ? "Fill the bag or <b>get out</b>" : "Fill the bag in the <b>vault</b>") : this.codeOK ? "Drill the <b>vault door</b>" : "Get the code from the <b>manager's office</b>";
    this.line = `${todo}${this.take ? ` · <b>€${this.take.toLocaleString("en")}</b>` : ""}${this.alarm ? (this.left > 0 ? ` · police in <b>${Math.ceil(this.left)} s</b>` : " · <b>the police are inside</b>") : ""}`;
  }

  private route(ax: number, az: number, bx: number, bz: number) {
    const w = this.W, cx = (x: number) => Math.round((x - this.ox) / CELL + (w - 1) / 2), cz = (z: number) => Math.round((z - this.oz) / CELL + (this.D - 1) / 2), a = cz(az) * w + cx(ax), b = cz(bz) * w + cx(bx), from = new Int32Array(w * this.D).fill(-1), q = [a]; from[a] = a;
    for (let i = 0; i < q.length && from[b] < 0; i++) { const c = q[i], x = c % w, y = Math.floor(c / w); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n = (y + dy) * w + x + dx; if (x + dx < 0 || x + dx >= w || y + dy < 0 || y + dy >= this.D || from[n] >= 0 || (this.solid(this.grid[y + dy][x + dx]) && n !== b)) continue; from[n] = c; q.push(n); } }
    const out: { x: number; z: number }[] = []; if (from[b] < 0) return out; for (let c = b; c !== a; c = from[c]) out.push({ x: this.wx(c % w), z: this.wz(Math.floor(c / w)) }); out.reverse(); if (out.length && this.solid(this.cell(out[out.length - 1].x, out[out.length - 1].z))) out.pop(); return out;
  }
  /** a friend has joined a job already under way: they take the hired help's place */
  together() { if (this.role !== "solo") return; this.role = "host"; if (this.crew) { this.crew.p.root.removeFromParent(); this.crew = null; } }
  // ---- together: what whoever runs the job tells the others, and what they answer
  hostState(): Record<string, unknown> { return { k: this.key, t: r2(this.t), a: this.alarm ? 1 : 0, w: this.why, l: r2(this.left), m: this.take, u: this.uses.map((u) => u.n), p: r2(this.prog), h: this.hurtM, g: this.guards.map((g) => [r2(g.x), r2(g.z), r2(g.yaw), ST.indexOf(g.state), Math.round(g.sus * 20) / 20, g.shots, g.cop ? 1 : 0]) }; }
  mateState(): Record<string, unknown> { return { u: this.uses.map((u) => u.mine), h: this.hit, q: this.quietK, p: r2(this.drilled), a: this.ask }; }
  fromHost(m: Record<string, unknown>, me: string) {
    if (!this.plan || this.role !== "mate" || m.k !== this.key) return; const t = num(m.t, 1e5); if (Math.abs(t - this.t) > 0.35) this.t = t; else this.t += (t - this.t) * 0.1;
    this.take = Math.max(0, num(m.m, 1e6)); if (m.a && !this.alarm) this.sound(num(m.w, 20)); if (this.alarm) this.left = num(m.l, 1000);
    arr(m.u).slice(0, this.uses.length - 1).forEach((v, i) => { const u = this.uses[i]; for (let n = num(v, 9); u.n! < n && u.n! < u.max!;) this.did(u, false); });
    const p = num(m.p, 1); if (p > this.prog || p < this.prog - 0.08) this.prog = p;
    arr(m.g).slice(0, 24).forEach((v, i) => { const q = arr(v).map((x) => num(x, 60000)); if (q.length < 7) return; let g = this.guards[i]; if (!g) { const k = ["bm2", "m09", "m04", "m17"].filter(folkLoaded), c = COPS.filter((z) => folkLoaded(z)), keys = q[6] ? c : k; const made = this.guard(keys[i % Math.max(1, keys.length)] ?? "bm2", [[1, 1]], !!q[6]); if (!made) return; g = made; g.x = q[0]; g.z = q[1]; g.yaw = q[2]; if (q[6] && !this.fresh) this.d.notify("The police are coming in", 2.5); }
      g.tx = q[0]; g.tz = q[1]; g.tyaw = q[2]; g.sus = Math.max(0, Math.min(1, q[4])); if (g.state === "down") return; const st = ST[q[3]] ?? "walk"; if (st === "down") this.fall(g, 0, 0.6); else g.state = st; if (q[5] > g.shots && !this.fresh) { g.p.pose.recoil = 1; sfx.shot("pistol", g.x, g.z); } g.shots = q[5]; });
    const dmg = num(obj(m.h)[me], 1e6); if (dmg > this.hurtMe) { if (!this.fresh && this.d.player.health > 0) this.d.player.hurt(Math.min(40, dmg - this.hurtMe)); this.hurtMe = dmg; } this.fresh = false;
  }
  fromMate(m: Record<string, unknown>, id: string, name: string) {
    if (!this.plan || this.role !== "host") return; let s = this.seen.get(id); if (!s) this.seen.set(id, (s = { u: [], h: {}, p: 0 }));
    arr(m.u).slice(0, this.uses.length - 1).forEach((v, i) => { const u = this.uses[i], n = Math.min(u.max!, num(v, 9)); for (let k = s!.u[i] ?? 0; k < n; k++) this.did(u, false); s!.u[i] = Math.max(s!.u[i] ?? 0, n); });
    const h = obj(m.h), q = obj(m.q); this.guards.forEach((g, i) => { if (q[i]) this.wound(g, 200, true, 0, 0.8); const v = num(h[i], 1e5), was = num(s!.h[i], 1e5); if (v > was) { s!.h[i] = v; this.wound(g, v - was, false, 0, 1.5); } });
    const p = num(m.p, 1.2); if (p > s.p) { if (this.codeOK) this.prog = Math.min(1, this.prog + p - s.p); s.p = p; const v = this.uses.find((u) => u.label === "Drill the lock"); if (v && !v.done && this.prog >= 1) this.did(v, false); }
    if (m.a && !this.alarm) { this.d.notify(`<b>${name}</b> set it off`, 4); this.raise(Math.max(0, Math.min(WHY.length - 1, Math.round(num(m.a, 20))))); }
  }
  /** a guard somebody else's game is moving */
  private follow(g: Guard, dt: number) {
    const p = g.p, pose = p.pose; if (g.state === "down") { if (g.rag) { g.rag.step(dt); p.root.position.set(0, 0, 0); p.root.rotation.y = 0; p.rig?.rag(g.rag.points()); } return; }
    const k = 1 - Math.exp(-dt * 9), ox = g.x, oz = g.z; if (Math.hypot(g.tx - g.x, g.tz - g.z) > 6) { g.x = g.tx; g.z = g.tz; } else { g.x += (g.tx - g.x) * k; g.z += (g.tz - g.z) * k; } const b = g.tyaw - g.yaw; g.yaw += Math.atan2(Math.sin(b), Math.cos(b)) * k; const v = dt > 0 ? Math.min(4, Math.hypot(g.x - ox, g.z - oz) / dt) : 0;
    pose.aiming = g.state === "fight" && v < 2.4; pose.recoil = Math.max(0, pose.recoil - dt * 8); g.mark.visible = !this.alarm && g.sus > 0.12; if (g.mark.visible) { (g.mark.material as THREE.SpriteMaterial).color.setHSL(0.14 - g.sus * 0.14, 1, 0.55); g.mark.position.set(g.x - this.ox, 2.15, g.z - this.oz); }
    p.root.position.set(g.x - this.ox, 0, g.z - this.oz); p.root.rotation.y = g.yaw; p.animate(dt, v < 0.15 ? 0 : v);
  }
  private think(g: Guard, dt: number, eyes: Eye[]) {
    const p = g.p, pose = p.pose;
    if (g.state === "down") { if (g.rag) { g.rag.step(dt); p.root.position.set(0, 0, 0); p.root.rotation.y = 0; p.rig?.rag(g.rag.points()); } return; }
    // of everybody in here, the one that matters most to this guard: in view, then in the open, then near
    let E = eyes[0], dx = 0, dz = 0, d = 0, off = 0, clear = false, sight = false, top = -1e9;
    for (const e of eyes) { const x = e.x - g.x, z = e.z - g.z, q = Math.hypot(x, z), a = Math.atan2(x, z) - g.yaw, o = Math.abs(Math.atan2(Math.sin(a), Math.cos(a))), c = e.alive && this.sees(g.x, g.z, e.x, e.z), v = c && o < (q < 2 ? 1.3 : 0.62) && q < (this.plan!.dark ? 9.5 : 13), w = (e.alive ? 200 : 0) + (v ? 100 : 0) + (c ? 50 : 0) + (e.noise > q ? 30 : 0) - q; if (w > top) { top = w; E = e; dx = x; dz = z; d = q; off = o; clear = c; sight = v; } }
    const px = E.x, pz = E.z, noise = E.noise;
    let speed = 0, face: number | null = null;
    if (g.state !== "fight") {
      // a bank and a shop are open to the public: nobody minds you until you do something
      const minds = !this.plan!.loud || (this.key === "bank" && (pz < this.wz(8.4))), rate = sight && minds ? 0.55 + 1.6 * Math.max(0, 1 - d / 9) : clear && noise > d && minds ? 0.7 : -0.22; g.sus = Math.max(0, Math.min(1, g.sus + rate * dt));
      for (const o of this.guards) if (o.state === "down" && !this.alarm && Math.hypot(o.x - g.x, o.z - g.z) < 6 && this.sees(g.x, g.z, o.x, o.z)) { const b = Math.atan2(o.x - g.x, o.z - g.z) - g.yaw; if (Math.cos(b) > 0.75) g.sus = Math.min(1, g.sus + dt * 1.2); }
      if (g.sus >= 1) { g.state = "fight"; this.raise(7); } else if (g.sus > 0.35) { if (g.state !== "look") { g.state = "look"; g.goal = { x: px, z: pz }; g.repath = 0; g.wait = 3; } else if (sight || noise > d) g.goal = { x: px, z: pz }; } else if (g.state === "look" && g.sus < 0.05) { g.state = "walk"; g.way = []; }
    } else g.sus = 1;
    g.mark.visible = !this.alarm && g.sus > 0.12; if (g.mark.visible) { (g.mark.material as THREE.SpriteMaterial).color.setHSL(0.14 - g.sus * 0.14, 1, 0.55); g.mark.position.set(g.x - this.ox, 2.15, g.z - this.oz); }
    if (g.state === "fight" && clear && d < 16) { // aims, takes his time, and misses more the further you are and the faster you move
      face = Math.atan2(dx, dz); pose.aiming = true; if ((g.fire -= dt) < 0 && off < 0.25) { g.fire = 0.65 + Math.random() * 0.7; pose.recoil = 1; g.shots++; sfx.shot("pistol", g.x, g.z); if (Math.random() < Math.max(0.12, 0.62 - d * 0.03 - E.speed * 0.045)) { const h = 7 + Math.random() * 6; if (E.id) this.hurtM[E.id] = Math.round((this.hurtM[E.id] ?? 0) + h); else this.d.player.hurt(h); } } if (d > 8) speed = 1.5;
    } else { pose.aiming = false; g.fire = Math.max(g.fire, 0.45); }
    pose.recoil = Math.max(0, pose.recoil - dt * 8);
    if (g.state === "fight" || g.state === "look") { if ((g.repath -= dt) < 0) { g.repath = 0.6; const t = g.state === "fight" ? { x: px, z: pz } : g.goal!; g.way = this.route(g.x, g.z, t.x, t.z); } if (g.state === "fight" ? !clear : g.way.length > 1) speed = g.state === "fight" ? 3.6 : 1.7; else if (g.state === "look") face = g.yaw + Math.sin(this.t * 1.6) * dt * 1.6; }
    else { if (g.wait > 0) { g.wait -= dt; face = g.yaw + Math.sin(this.t * 0.9 + g.at) * dt * 0.7; } else { if (!g.way.length) { const [c, r] = g.path[g.at]; const x = this.wx(c), z = this.wz(r); if (Math.hypot(x - g.x, z - g.z) < 0.6) { g.at = (g.at + 1) % g.path.length; g.wait = 1.2 + Math.random() * 2.4; } else g.way = this.route(g.x, g.z, x, z); } speed = 1.25; } }
    if (speed && g.way.length) { const w = g.way[0], ex = w.x - g.x, ez = w.z - g.z, l = Math.hypot(ex, ez); if (l < 0.22) g.way.shift(); else { const s = Math.min(l, speed * dt); g.x += ex / l * s; g.z += ez / l * s; face ??= Math.atan2(ex, ez); } } else speed = 0;
    if (face !== null) { const b = face - g.yaw; g.yaw += Math.atan2(Math.sin(b), Math.cos(b)) * Math.min(1, dt * (g.state === "fight" ? 8 : 4)); }
    p.root.position.set(g.x - this.ox, 0, g.z - this.oz); p.root.rotation.y = g.yaw; p.animate(dt, speed);
  }
}

// ---- drawn once: a stack of notes, the panel, the marks over a guard's head
const once = new Map<string, THREE.Texture>();
function draw(k: string, w: number, h: number, f: (g: CanvasRenderingContext2D) => void) { let t = once.get(k); if (!t) { const c = document.createElement("canvas"); c.width = w; c.height = h; f(c.getContext("2d")!); t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; once.set(k, t); } return t; }
const cash = () => draw("cash", 256, 256, (g) => { const col = ["#c9b27a", "#b98a5e", "#8fae9a", "#a9b7c9"]; for (let y = 0; y < 4; y++) for (let x = 0; x < 3; x++) { const X = x * 85 + 2, Y = y * 64 + 2; g.fillStyle = col[(x + y * 2) % 4]; g.fillRect(X, Y, 81, 60); g.strokeStyle = "rgba(40,30,20,.35)"; for (let i = 0; i < 9; i++) { g.beginPath(); g.moveTo(X, Y + 6 + i * 6); g.lineTo(X + 81, Y + 6 + i * 6); g.stroke(); } g.fillStyle = "#efe9dc"; g.fillRect(X + 32, Y, 16, 60); } });
const marks = (c: string) => draw(`m${c}`, 64, 64, (g) => { g.fillStyle = "#fff"; g.font = "900 58px system-ui"; g.textAlign = "center"; g.textBaseline = "middle"; g.strokeStyle = "#000"; g.lineWidth = 7; g.strokeText(c, 32, 34); g.fillText(c, 32, 34); });
const azulejo = () => draw("azulejo", 512, 512, (g) => { // a ship of our own on 64 tiles, painted in cobalt
  g.fillStyle = "#eef0ea"; g.fillRect(0, 0, 512, 512); const b = (a: number) => `rgba(28,70,150,${a})`; const sky = g.createLinearGradient(0, 40, 0, 330); sky.addColorStop(0, b(0.5)); sky.addColorStop(1, b(0.04)); g.fillStyle = sky; g.fillRect(40, 40, 432, 290); g.fillStyle = b(0.32); g.fillRect(40, 330, 432, 142);
  g.strokeStyle = b(0.75); g.lineWidth = 3; for (let y = 345; y < 470; y += 14) { g.beginPath(); for (let x = 40; x <= 472; x += 6) g.lineTo(x, y + Math.sin(x * 0.07 + y) * 4); g.stroke(); }
  g.fillStyle = b(0.95); g.beginPath(); g.moveTo(130, 320); g.quadraticCurveTo(250, 395, 385, 318); g.lineTo(400, 285); g.lineTo(350, 300); g.lineTo(150, 300); g.lineTo(118, 270); g.fill(); for (const [x, h] of [[185, 190], [258, 235], [330, 170]]) { g.fillRect(x - 3, 300 - h, 6, h); for (let i = 0; i < 2; i++) { const y = 300 - h + 14 + i * h * 0.42, w = 46 - i * -10; g.fillStyle = b(0.28); g.strokeStyle = b(0.9); g.beginPath(); g.moveTo(x - w, y); g.quadraticCurveTo(x, y + 12, x + w, y); g.quadraticCurveTo(x + w * 1.2, y + h * 0.2, x + w, y + h * 0.36); g.quadraticCurveTo(x, y + h * 0.46, x - w, y + h * 0.36); g.closePath(); g.fill(); g.stroke(); g.fillStyle = b(0.95); } }
  g.lineWidth = 14; g.strokeStyle = b(0.85); g.strokeRect(20, 20, 472, 472); g.lineWidth = 2; g.strokeStyle = "rgba(90,90,80,.4)"; for (let i = 0; i <= 512; i += 64) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 512); g.moveTo(0, i); g.lineTo(512, i); g.stroke(); } });
