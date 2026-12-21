// Metro de Lisboa: the four underground lines with tiled stations, street entrances, and running trains.
// Walk into an entrance and press F to go down; board a stopped train with F, get off at any station with F.
import * as THREE from "three";
import { heightAt } from "./heightmap";
import { data } from "./data";
import { WORLD_X0, WORLD_X1, WORLD_Z0, WORLD_Z1 } from "../config";
import { footprintFree, reserve } from "./cityGen";
import { addStaticBox } from "./chunks";
import { prepared, makeGroupMaterial, groupMaterial } from "./kits";
import type { Input } from "../core/input";
import type { Player } from "../player/player";
import type { CameraRig } from "../player/camera";
import { CAM } from "../player/camera";

interface StationDef { name: string; x: number; z: number; }
interface LineDef { name: string; color: number; y: number; stations: StationDef[]; }

const LINE_SPECS: { name: string; color: number; y: number; stations: string[] }[] = [
  { name: "Linha Azul", color: 0x2f6fd0, y: -30, stations: ["Reboleira", "Amadora Este", "Alfornelos", "Pontinha", "Carnide", "Colégio Militar/Luz", "Alto dos Moinhos", "Laranjeiras", "Jardim Zoológico", "Praça de Espanha", "São Sebastião", "Parque", "Marquês de Pombal", "Avenida", "Restauradores", "Baixa-Chiado", "Terreiro do Paço", "Santa Apolónia"] },
  { name: "Linha Amarela", color: 0xf2b705, y: -44, stations: ["Odivelas", "Senhor Roubado", "Ameixoeira", "Lumiar", "Quinta das Conchas", "Campo Grande", "Cidade Universitária", "Entrecampos", "Campo Pequeno", "Saldanha", "Picoas", "Marquês de Pombal", "Rato"] },
  { name: "Linha Verde", color: 0x1f9a55, y: -58, stations: ["Telheiras", "Campo Grande", "Alvalade", "Roma", "Areeiro", "Alameda", "Arroios", "Anjos", "Intendente", "Martim Moniz", "Rossio", "Baixa-Chiado", "Cais do Sodré"] },
  { name: "Linha Vermelha", color: 0xd23a3a, y: -72, stations: ["Aeroporto", "Encarnação", "Moscavide", "Oriente", "Cabo Ruivo", "Olivais", "Chelas", "Bela Vista", "Olaias", "Alameda", "Saldanha", "São Sebastião"] },
];
/** The four real lines, with stations where OpenStreetMap puts them (filled in by planMetro). */
export const LINES: LineDef[] = [];

// street stairwell: steps from v = STAIR_V0 down toward -v; station stairs rise from the platform toward +v
const STEPS = 15, STEP_H = 0.3, STAIR_V0 = 3.3, STEP_D = (STAIR_V0 + 3.5) / STEPS;
const ST_STEPS = 10, ST_RISE = 3.2;
const TRACK = 4.0, HALL_W = 9, HALL_H = 8, HALL_L = 96, TUN_W = 7.2, TUN_H = 6.2, PLAT_W = 2.15, PLAT_TOP = 1.1;
const VMAX = 21, ACC = 1.6, DWELL = 9, CAR_LEN = 7.8 * 0.85, CARS = 4;

interface Station { line: number; idx: number; name: string; x: number; z: number; s: number; tx: number; tz: number; ent: { x: number; z: number; rot: number } | null; }
interface Path { pts: { x: number; z: number; s: number }[]; len: number; }
interface Train { line: number; s: number; dir: 1 | -1; v: number; dwell: number; at: Station | null; cars: THREE.Mesh[]; }

const stations: Station[] = [];
const paths: Path[] = [];

function pathAt(p: Path, s: number) {
  s = Math.max(0, Math.min(p.len, s));
  let i = 0;
  while (i < p.pts.length - 2 && p.pts[i + 1].s < s) i++;
  const a = p.pts[i], b = p.pts[i + 1], L = b.s - a.s;
  const f = L > 0 ? (s - a.s) / L : 0;
  return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, tx: (b.x - a.x) / L, tz: (b.z - a.z) / L };
}

/** Lay out lines and reserve street entrances (call before generateCity). */
export function planMetro() {
  LINES.length = 0;
  const byName = new Map(data.world.stations.map((s) => [s.name, s]));
  for (const L of LINE_SPECS) {
    const st = L.stations.map((n) => byName.get(n)).filter((s): s is NonNullable<typeof s> => !!s && s.x > WORLD_X0 + 80 && s.x < WORLD_X1 - 80 && s.z > WORLD_Z0 + 80 && s.z < WORLD_Z1 - 80);
    LINES.push({ name: L.name, color: L.color, y: L.y, stations: st.map((s) => ({ name: s.name, x: s.x, z: s.z })) });
  }
  LINES.forEach((L, li) => {
    const pts: Path["pts"] = [];
    let s = 0;
    L.stations.forEach((st, i) => {
      if (i) { const p = L.stations[i - 1]; s += Math.hypot(st.x - p.x, st.z - p.z); }
      pts.push({ x: st.x, z: st.z, s });
    });
    // run-out tunnel beyond both termini so trains stop inside the hall
    const ext = (a: typeof pts[0], b: typeof pts[0], d: number) => { const l = Math.hypot(a.x - b.x, a.z - b.z); return { x: a.x + ((a.x - b.x) / l) * d, z: a.z + ((a.z - b.z) / l) * d, s: 0 }; };
    const head = ext(pts[0], pts[1], 70), tail = ext(pts[pts.length - 1], pts[pts.length - 2], 70);
    const all = [head, ...pts, tail];
    let acc = 0;
    all.forEach((p, i) => { if (i) acc += Math.hypot(p.x - all[i - 1].x, p.z - all[i - 1].z); p.s = acc; });
    const path = { pts: all, len: acc };
    paths.push(path);
    L.stations.forEach((st, i) => {
      const sp = all[i + 1].s;
      const q = pathAt(path, sp + 0.01);
      stations.push({ line: li, idx: i, name: st.name, x: st.x, z: st.z, s: sp, tx: q.tx, tz: q.tz, ent: null });
    });
  });
  // street entrances: a free 5x7 spot near each station
  for (const st of stations) {
    const rot = Math.atan2(st.tx, st.tz);
    search: for (let r = 6; r < 70; r += 3) for (let a = 0; a < 6.28; a += 3 / r) {
      const x = st.x + Math.cos(a) * r, z = st.z + Math.sin(a) * r;
      if (footprintFree(x, z, 5, 8, rot)) { st.ent = { x, z, rot }; reserve(x, z, 5, 8, rot); break search; }
    }
    if (!st.ent) st.ent = { x: st.x, z: st.z, rot };
    // entrance balustrade colliders (open at the +z end)
    const e = st.ent, c = Math.cos(e.rot), s = Math.sin(e.rot), gy = heightAt(e.x, e.z);
    const box = (u: number, v: number, hx: number, hz: number) => addStaticBox({ x: e.x + u * c + v * s, y: gy + 0.5, z: e.z - u * s + v * c, hx, hy: 0.55, hz, rot: e.rot });
    box(-2.3, 0, 0.15, 3.6); box(2.3, 0, 0.15, 3.6); box(0, -3.6, 2.4, 0.15);
    // platform hall colliders: floors, island platform, walls, end walls
    const L = LINES[st.line], y = L.y, hr = Math.atan2(st.tx, st.tz);
    const hc = Math.cos(hr), hs = Math.sin(hr);
    const hb = (u: number, yy: number, v: number, hx: number, hy: number, hz: number) => addStaticBox({ x: st.x + u * hc + v * hs, y: yy, z: st.z - u * hs + v * hc, hx, hy, hz, rot: hr });
    hb(0, y - 0.5, 0, HALL_W, 0.5, HALL_L / 2);                         // track bed
    hb(0, y + PLAT_TOP / 2, 0, PLAT_W, PLAT_TOP / 2, HALL_L / 2 - 4);      // island platform
    hb(-HALL_W - 0.5, y + HALL_H / 2, 0, 0.5, HALL_H / 2, HALL_L / 2);   // walls
    hb(HALL_W + 0.5, y + HALL_H / 2, 0, 0.5, HALL_H / 2, HALL_L / 2);
    hb(0, y + HALL_H / 2, -HALL_L / 2 - 0.5, HALL_W, HALL_H / 2, 0.5);    // end walls (invisible: trains pass)
    hb(0, y + HALL_H / 2, HALL_L / 2 + 0.5, HALL_W, HALL_H / 2, 0.5);
    hb(0, y + HALL_H + 0.5, 0, HALL_W, 0.5, HALL_L / 2);                 // ceiling
  }
}

// ---------- geometry helpers ----------
class Builder {
  pos: number[] = []; col: number[] = []; uv: number[] = [];
  quad(a: number[], b: number[], c: number[], d: number[], color: THREE.Color, u = 1, v = 1) {
    for (const [p, t] of [[a, [0, 0]], [b, [u, 0]], [c, [u, v]], [a, [0, 0]], [c, [u, v]], [d, [0, v]]] as const) {
      this.pos.push(p[0], p[1], p[2]); this.col.push(color.r, color.g, color.b); this.uv.push(t[0], t[1]);
    }
  }
  /** inward-facing box section from p0 to p1 (centre line), half width w, floor y0, height h */
  tube(x0: number, z0: number, x1: number, z1: number, y0: number, w: number, h: number, wall: THREE.Color, floor: THREE.Color, ceil: THREE.Color, uScale = 1) {
    const L = Math.hypot(x1 - x0, z1 - z0), nx = -(z1 - z0) / L * w, nz = (x1 - x0) / L * w;
    const A = (s: number, side: number, y: number) => [s ? x1 + nx * side : x0 + nx * side, y, s ? z1 + nz * side : z0 + nz * side];
    const u = L * uScale;
    this.quad(A(0, 1, y0), A(1, 1, y0), A(1, -1, y0), A(0, -1, y0), floor, u, 1);              // floor (up)
    this.quad(A(0, -1, y0 + h), A(1, -1, y0 + h), A(1, 1, y0 + h), A(0, 1, y0 + h), ceil, u, 1); // ceiling (down)
    this.quad(A(0, 1, y0), A(0, 1, y0 + h), A(1, 1, y0 + h), A(1, 1, y0), wall, u, h * uScale);  // +n wall
    this.quad(A(1, -1, y0), A(1, -1, y0 + h), A(0, -1, y0 + h), A(0, -1, y0), wall, u, h * uScale); // -n wall
  }
  box(cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, rot: number, color: THREE.Color) {
    const c = Math.cos(rot), s = Math.sin(rot);
    const P = (u: number, y: number, v: number) => [cx + u * c + v * s, cy + y, cz - u * s + v * c];
    const f = [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1], [-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1]].map(([u, y, v]) => P(u * hx, y * hy, v * hz));
    const q = (a: number, b: number, cc: number, d: number, k = 1) => this.quad(f[a], f[b], f[cc], f[d], color.clone().multiplyScalar(k));
    q(0, 1, 2, 3); q(5, 4, 7, 6, 0.85); q(4, 0, 3, 7, 0.9); q(1, 5, 6, 2, 0.9); q(3, 2, 6, 7, 1.05); q(4, 5, 1, 0, 0.7);
  }
  mesh(mat: THREE.Material) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat);
    m.frustumCulled = false; m.matrixAutoUpdate = false;
    return m;
  }
}

function tileTexture() {
  const c = document.createElement("canvas"); c.width = c.height = 64;
  const g = c.getContext("2d")!;
  g.fillStyle = "#f3f1ea"; g.fillRect(0, 0, 64, 64);
  g.strokeStyle = "#ffffff"; g.lineWidth = 2;
  for (let i = 0; i <= 64; i += 16) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 64); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(64, i); g.stroke(); }
  g.fillStyle = "#c9c9c9";
  for (let y = 0; y < 64; y += 16) for (let x = 0; x < 64; x += 16) if ((x + y) % 32 === 0) { g.beginPath(); g.arc(x + 8, y + 8, 3, 0, 6.3); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
function labelTexture(text: string, color: number, logo = false) {
  const c = document.createElement("canvas"); c.width = logo ? 128 : 512; c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = logo ? "#d8232a" : "#" + color.toString(16).padStart(6, "0"); g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = "#fff"; g.textAlign = "center"; g.textBaseline = "middle";
  g.font = logo ? "bold 104px 'Space Grotesk', sans-serif" : "bold 58px 'Space Grotesk', sans-serif";
  g.fillText(text, c.width / 2, 68, c.width - 20);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export class Metro {
  trains: Train[] = [];
  private signs: THREE.Mesh[] = [];
  /** Only signs and trains near the camera are drawn (51 stations would cost hundreds of draw calls). */
  private cull(cam: THREE.Vector3) {
    const near = (p: THREE.Vector3, r: number) => Math.abs(p.x - cam.x) < r && Math.abs(p.z - cam.z) < r;
    for (const s of this.signs) s.visible = near(s.position, 220);
    for (const t of this.trains) for (const c of t.cars) { const e = c.matrix.elements; c.visible = Math.abs(e[12] - cam.x) < 400 && Math.abs(e[14] - cam.z) < 400; }
  }
  riding: Train | null = null;
  underground: Station | null = null;
  /** walking the stairs (a scripted walk; the player isn't simulated) */
  walking: { pts: THREE.Vector3[]; seg: number; s: number; speed: number; fadeOut: boolean; fadeIn: number; done: () => void } | null = null;
  private fadeEl: HTMLDivElement | null = null;
  private fade(a: number) {
    if (!this.fadeEl) { this.fadeEl = document.createElement("div"); this.fadeEl.style.cssText = "position:fixed;inset:0;background:#000;pointer-events:none;z-index:50;opacity:0"; document.body.appendChild(this.fadeEl); }
    this.fadeEl.style.opacity = String(Math.max(0, Math.min(1, a)));
  }
  private walk(pts: THREE.Vector3[], fadeOut: boolean, fadeIn: boolean, done: () => void) {
    this.walking = { pts, seg: 0, s: 0, speed: 2.1, fadeOut, fadeIn: fadeIn ? 1 : 0, done };
  }
  /** street entrance point in its own frame: u across, y up from the ground at its centre, v along */
  private E(st: Station, u: number, y: number, v: number) {
    const e = st.ent!, c = Math.cos(e.rot), s = Math.sin(e.rot);
    return new THREE.Vector3(e.x + u * c + v * s, heightAt(e.x, e.z) + y, e.z - u * s + v * c);
  }
  private S(st: Station, u: number, y: number, v: number) {
    const hr = Math.atan2(st.tx, st.tz), c = Math.cos(hr), s = Math.sin(hr);
    return new THREE.Vector3(st.x + u * c + v * s, LINES[st.line].y + PLAT_TOP + y, st.z - u * s + v * c);
  }
  private goDown(st: Station, player: Player, rig: CameraRig, ensurePhysics: (x: number, z: number) => void) {
    const vEnd = STAIR_V0 - STEPS * STEP_D;
    this.walk([player.pos.clone(), this.E(st, 0, 0, STAIR_V0 + 0.2), this.E(st, 0, -STEPS * STEP_H, vEnd), this.E(st, 0, -4.5, -13.5)], true, false, () => {
      ensurePhysics(st.x, st.z);
      player.underground = true; rig.underground = true;
      this.underground = st;
      this.announce(st);
      const vb = HALL_L / 2 - 16;
      this.walk([this.S(st, 0, ST_RISE + 0.05, HALL_L / 2 - 7.4), this.S(st, 0, ST_RISE + 0.05, HALL_L / 2 - 8.2), this.S(st, 0, 0.05, vb - 0.3), this.S(st, 0, 0.05, vb - 3)], false, true, () => {
        const p = this.S(st, 0, 0.05, vb - 3); player.spawn(p.x, p.z, p.y);
      });
    });
  }
  private goUp(st: Station, player: Player, rig: CameraRig, ensurePhysics: (x: number, z: number) => void) {
    const vb = HALL_L / 2 - 16;
    this.walk([player.pos.clone(), this.S(st, 0, 0.05, vb - 0.4), this.S(st, 0, ST_RISE + 0.05, HALL_L / 2 - 8.2), this.S(st, 0, ST_RISE + 0.05, HALL_L / 2 - 7)], true, false, () => {
      if (!st.ent) return;
      player.underground = false; rig.underground = false;
      this.underground = null;
      ensurePhysics(st.ent.x, st.ent.z);
      const vEnd = STAIR_V0 - STEPS * STEP_D, out = this.E(st, 0, 0, STAIR_V0 + 2.2);
      this.walk([this.E(st, 0, -4.5, -12.5), this.E(st, 0, -STEPS * STEP_H, vEnd), this.E(st, 0, 0, STAIR_V0 + 0.2), out], false, true, () => { player.spawn(out.x, out.z); });
    });
  }
  /** advance the scripted walk; true while walking */
  private stepWalk(dt: number, player: Player) {
    const w = this.walking!;
    if (w.fadeIn > 0) w.fadeIn = Math.max(0, w.fadeIn - dt * 1.4);
    let a = w.pts[w.seg], b = w.pts[w.seg + 1];
    w.s += w.speed * dt;
    while (w.s > a.distanceTo(b)) {
      w.s -= a.distanceTo(b); w.seg++;
      if (w.seg >= w.pts.length - 1) { this.walking = null; this.fade(0); w.done(); return; }
      a = w.pts[w.seg]; b = w.pts[w.seg + 1];
    }
    const L = a.distanceTo(b) || 1, t = w.s / L;
    const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t, z = a.z + (b.z - a.z) * t;
    player.puppet(x, y, z, Math.atan2(b.x - a.x, b.z - a.z), dt, w.speed);
    // remaining distance, for the fade to black at the end
    let rem = L - w.s; for (let k = w.seg + 1; k < w.pts.length - 1; k++) rem += w.pts[k].distanceTo(w.pts[k + 1]);
    this.fade(w.fadeOut ? Math.max(w.fadeIn, 1 - rem / 2.5) : w.fadeIn);
  }
  private prompt: HTMLDivElement;
  private banner: HTMLDivElement;
  private bannerT = 0;
  ridePos = new THREE.Vector3();
  rideHeading = 0;

  constructor(private scene: THREE.Scene) {
    (window as any).__stations = stations;
    const ui = document.getElementById("ui")!;
    this.prompt = document.createElement("div"); this.prompt.className = "prompt"; ui.appendChild(this.prompt);
    this.banner = document.createElement("div"); this.banner.className = "station-banner"; ui.appendChild(this.banner);

    // tunnels & halls: unlit vertex colours with baked shading, tiled hall walls
    const tun = new Builder(), hall = new Builder(), solid = new Builder(), lights = new Builder(), holes = new Builder();
    const concrete = new THREE.Color(0x4a4a48), bed = new THREE.Color(0x2a2724), ceil = new THREE.Color(0x3a3a3a), white = new THREE.Color(1, 1, 1);
    const lamp = new THREE.Color(1.0, 0.95, 0.8), rail = new THREE.Color(0x8a8a8a);
    LINES.forEach((L, li) => {
      const p = paths[li];
      for (let i = 0; i < p.pts.length - 1; i++) {
        const a = p.pts[i], b = p.pts[i + 1];
        const len = b.s - a.s, tx = (b.x - a.x) / len, tz = (b.z - a.z) / len;
        // the tunnel stops at each station hall
        const s0 = i > 0 ? HALL_L / 2 : 0, s1 = i + 1 < p.pts.length - 1 ? len - HALL_L / 2 : len;
        if (s1 > s0) tun.tube(a.x + tx * s0, a.z + tz * s0, a.x + tx * s1, a.z + tz * s1, L.y, TUN_W, TUN_H, concrete, bed, ceil);
        for (let s = s0 + 6; s < s1; s += 18) for (const side of [-1, 1]) {
          const x = a.x + tx * s - tz * (TUN_W - 0.05) * side, z = a.z + tz * s + tx * (TUN_W - 0.05) * side;
          lights.box(x, L.y + TUN_H - 1.2, z, 0.06, 0.12, 1.2, Math.atan2(tx, tz), lamp);
        }
        // rails
        for (const o of [-TRACK - 0.75, -TRACK + 0.75, TRACK - 0.75, TRACK + 0.75]) {
          const ox = -tz * o, oz = tx * o;
          solid.quad([a.x + ox - tz * 0.05, L.y + 0.16, a.z + oz + tx * 0.05], [b.x + ox - tz * 0.05, L.y + 0.16, b.z + oz + tx * 0.05], [b.x + ox + tz * 0.05, L.y + 0.16, b.z + oz - tx * 0.05], [a.x + ox + tz * 0.05, L.y + 0.16, a.z + oz - tx * 0.05], rail);
        }
      }
      // end caps
      for (const [pa, pb] of [[p.pts[0], p.pts[1]], [p.pts[p.pts.length - 1], p.pts[p.pts.length - 2]]]) {
        const l = Math.hypot(pb.x - pa.x, pb.z - pa.z);
        solid.box(pa.x, L.y + TUN_H / 2, pa.z, TUN_W, TUN_H / 2, 0.3, Math.atan2((pb.x - pa.x) / l, (pb.z - pa.z) / l), concrete);
      }
    });
    const lineCol = (li: number) => new THREE.Color(LINES[li].color);
    const signMats = new Map<string, THREE.MeshBasicMaterial>();
    const signs: THREE.Mesh[] = [];
    const logoMat = new THREE.MeshBasicMaterial({ map: labelTexture("M", 0, true), side: THREE.DoubleSide });
    const plane = new THREE.PlaneGeometry(1, 1);
    for (const st of stations) {
      const L = LINES[st.line], y = L.y, hr = Math.atan2(st.tx, st.tz), c = Math.cos(hr), s = Math.sin(hr);
      const P = (u: number, yy: number, v: number) => [st.x + u * c + v * s, yy, st.z - u * s + v * c];
      const x0 = st.x - st.tx * HALL_L / 2, z0 = st.z - st.tz * HALL_L / 2, x1 = st.x + st.tx * HALL_L / 2, z1 = st.z + st.tz * HALL_L / 2;
      hall.tube(x0, z0, x1, z1, y - 0.02, HALL_W, HALL_H, white, new THREE.Color(0x3a3530), new THREE.Color(0xdedbd2), 0.5);
      // line-coloured band along the walls
      for (const side of [-1, 1]) solid.box(st.x + c * (HALL_W - 0.06) * side, y + 2.6, st.z - s * (HALL_W - 0.06) * side, 0.05, 0.35, HALL_L / 2, hr, lineCol(st.line));
      // island platform with yellow edge strips
      solid.box(st.x, y + PLAT_TOP / 2, st.z, PLAT_W, PLAT_TOP / 2, HALL_L / 2 - 4, hr, new THREE.Color(0xb9b2a3));
      for (const side of [-1, 1]) solid.box(st.x + c * (PLAT_W - 0.25) * side, y + PLAT_TOP + 0.005, st.z - s * (PLAT_W - 0.25) * side, 0.2, 0.01, HALL_L / 2 - 4, hr, new THREE.Color(0xe6c229));
      // ceiling light strips
      for (let v = -HALL_L / 2 + 6; v < HALL_L / 2; v += 8) solid.box(...(P(0, y + HALL_H - 0.1, v) as [number, number, number]), 1.6, 0.06, 0.4, hr, new THREE.Color(1.2, 1.15, 1.0));
      // hall end walls around the tunnel mouths
      for (const v of [-HALL_L / 2, HALL_L / 2]) {
        const sideW = (HALL_W - TUN_W) / 2;
        for (const u of [-(TUN_W + sideW), TUN_W + sideW]) solid.box(...(P(u, y + HALL_H / 2, v) as [number, number, number]), sideW, HALL_H / 2, 0.3, hr, new THREE.Color(0xd9d5cb));
        solid.box(...(P(0, y + (TUN_H + HALL_H) / 2, v) as [number, number, number]), TUN_W, (HALL_H - TUN_H) / 2, 0.3, hr, new THREE.Color(0xd9d5cb));
      }
      // exit stairs at one end of the platform
      const ex = P(0, 0, HALL_L / 2 - 10);
      // stairs up from the platform to the street corridor, into a lit doorway
      const vb = HALL_L / 2 - 16, sd = (HALL_L / 2 - 8 - vb) / ST_STEPS;
      for (let k = 0; k < ST_STEPS; k++) {
        const t = (k + 1) * ST_RISE / ST_STEPS;
        solid.box(...(P(0, y + PLAT_TOP + t / 2, vb + (k + 0.5) * sd) as [number, number, number]), 1.4, t / 2, sd / 2, hr, new THREE.Color(0x9a948a));
        solid.box(...(P(0, y + PLAT_TOP + t + 0.01, vb + k * sd + 0.04) as [number, number, number]), 1.4, 0.012, 0.04, hr, new THREE.Color(0xd9b43a));
      }
      for (const side of [-1, 1]) solid.box(...(P(side * 1.5, y + PLAT_TOP + ST_RISE / 2 + 0.5, vb + 4) as [number, number, number]), 0.08, ST_RISE / 2 + 0.5, 4.2, hr, new THREE.Color(0xd8d0bf));
      solid.box(...(P(0, y + PLAT_TOP + ST_RISE + 1.3, HALL_L / 2 - 7.8) as [number, number, number]), 1.4, 1.3, 0.05, hr, new THREE.Color(1.25, 1.2, 1.05));
      // benches
      for (const v of [-25, -8, 8]) solid.box(...(P(0, y + PLAT_TOP + 0.25, v) as [number, number, number]), 0.4, 0.25, 1.6, hr, new THREE.Color(0x6b4a2d));
      // name signs on both walls
      let m = signMats.get(st.name + st.line);
      if (!m) { m = new THREE.MeshBasicMaterial({ map: labelTexture(st.name, L.color) }); signMats.set(st.name + st.line, m); }
      for (const side of [-1, 1]) for (const v of [-30, 0, 30]) {
        const sg = new THREE.Mesh(plane, m);
        const q = P((HALL_W - 0.1) * side, y + 4.2, v);
        sg.position.set(q[0], q[1], q[2]); sg.rotation.y = hr - (Math.PI / 2) * side; sg.scale.set(5, 1.25, 1);
        signs.push(sg);
      }
      // exit sign
      const xs = new THREE.Mesh(plane, signMats.get("exit") ?? (signMats.set("exit", new THREE.MeshBasicMaterial({ map: labelTexture("Saída ↑", 0x222222), side: THREE.DoubleSide })), signMats.get("exit")!));
      xs.position.set(ex[0], y + PLAT_TOP + 4, ex[2]); xs.rotation.y = hr; xs.scale.set(3, 0.75, 1);
      signs.push(xs);
      // street entrance: balustrade, dark stairwell, M pole
      if (st.ent) {
        const e = st.ent, ec = Math.cos(e.rot), es = Math.sin(e.rot), gy = heightAt(e.x, e.z);
        const E = (u: number, yy: number, v: number) => [e.x + u * ec + v * es, gy + yy, e.z - u * es + v * ec] as [number, number, number];
        const stone = new THREE.Color(0xd8d0bf), dark = new THREE.Color(0x15130f);
        solid.box(...E(-2.3, 0.5, 0), 0.15, 0.55, 3.6, e.rot, stone);
        solid.box(...E(2.3, 0.5, 0), 0.15, 0.55, 3.6, e.rot, stone);
        solid.box(...E(0, 0.5, -3.6), 2.4, 0.55, 0.15, e.rot, stone);
        // the stairwell: 15 steps down 4.5 m, tiled walls, and a corridor running on under the street
        const tile = new THREE.Color(0xe9e5dc), stepC = new THREE.Color(0x9a948a), nose = new THREE.Color(0xd9b43a);
        for (let k = 0; k < STEPS; k++) {
          const top = -STEP_H * (k + 1), v = STAIR_V0 - (k + 0.5) * STEP_D;
          solid.box(...E(0, (top - 6) / 2, v), 2.15, (top + 6) / 2 + 0.001, STEP_D / 2, e.rot, stepC);
          solid.box(...E(0, top + 0.01, v + STEP_D / 2 - 0.04), 2.15, 0.012, 0.04, e.rot, nose);
        }
        for (const side of [-1, 1]) {
          solid.box(...E(side * 2.25, -3.0, 0), 0.1, 3.4, 3.6, e.rot, tile);                 // stairwell walls
          solid.box(...E(side * 2.25, -3.0, -9.6), 0.1, 1.6, 6.1, e.rot, tile);              // corridor walls
          solid.box(...E(side * 2.0, -0.4, 0), 0.06, 0.06, 3.4, e.rot, new THREE.Color(0x8a8f94)); // hand rails
        }
        solid.box(...E(0, -4.55, -9.6), 2.2, 0.05, 6.1, e.rot, new THREE.Color(0x6e6a64));  // corridor floor
        solid.box(...E(0, -1.35, -9.6), 2.2, 0.05, 6.1, e.rot, new THREE.Color(0xf4f1ea));  // corridor ceiling
        solid.box(...E(0, -3.0, -15.7), 2.2, 1.6, 0.1, e.rot, new THREE.Color(1.3, 1.25, 1.1)); // bright end: the hall beyond
        for (const v of [-5.5, -9, -12.5]) solid.box(...E(0, -1.42, v), 0.8, 0.03, 0.25, e.rot, new THREE.Color(1.4, 1.35, 1.2));
        solid.box(...E(0, -2.9, -15.6), 1.3, 0.3, 0.02, e.rot, new THREE.Color(LINES[st.line].color).multiplyScalar(1.2));
        // hole mask: marks the stencil so the ground isn't drawn over the stairwell
        const top = Math.max(gy, ...[[-2.3, -3.6], [2.3, -3.6], [-2.3, 3.4], [2.3, 3.4]].map(([u, v]) => heightAt(e.x + u * ec + v * es, e.z - u * es + v * ec))) + 0.06 - gy;
        holes.quad(E(-2.2, top, STAIR_V0 + 0.05), E(2.2, top, STAIR_V0 + 0.05), E(2.2, top, -3.55), E(-2.2, top, -3.55), dark);
        solid.box(...E(2.8, 1.7, 3.2), 0.07, 1.7, 0.07, e.rot, new THREE.Color(0x333333));
        const lg = new THREE.Mesh(plane, logoMat);
        const lp = E(2.8, 3.6, 3.2);
        lg.position.set(...lp); lg.rotation.y = e.rot; lg.scale.setScalar(0.9);
        signs.push(lg);
        const nm = new THREE.Mesh(plane, m);
        const np = E(0, 1.35, -3.6); nm.position.set(np[0], np[1], np[2] + 0); nm.rotation.y = e.rot; nm.scale.set(3.6, 0.9, 1);
        nm.position.x += Math.sin(e.rot) * 0.17; nm.position.z += Math.cos(e.rot) * 0.17;
        signs.push(nm);
      }
    }
    const hm = holes.mesh(new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide,
      stencilWrite: true, stencilRef: 1, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp }));
    hm.renderOrder = -100; scene.add(hm);
    const tileMat = new THREE.MeshBasicMaterial({ vertexColors: true, map: tileTexture() });
    const flat = new THREE.MeshBasicMaterial({ vertexColors: true });
    scene.add(tun.mesh(flat), hall.mesh(tileMat), lights.mesh(flat));
    const sm = solid.mesh(new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x000000 }));
    (sm.material as THREE.MeshLambertMaterial).onBeforeCompile = (sh) => {
      // lit by the station, not the sky: flat colour with a touch of shading
      sh.fragmentShader = sh.fragmentShader.replace("#include <opaque_fragment>", "outgoingLight = diffuseColor.rgb * (0.75 + 0.25 * normal.y);\n#include <opaque_fragment>");
    };
    scene.add(sm);
    for (const s of signs) { s.updateMatrix(); s.matrixAutoUpdate = false; s.visible = false; scene.add(s); }
    this.signs = signs;

    // trains: 2 per line, on opposite tracks
    const geoA = prepared.get("metroA")?.geometry, geoC = prepared.get("metroC")?.geometry;
    const mat = groupMaterial.get("metro") ?? makeGroupMaterial("metro");
    LINES.forEach((L, li) => {
      for (const [dir, frac] of [[1, 0.0], [-1, 1.0]] as const) {
        const cars: THREE.Mesh[] = [];
        for (let k = 0; k < CARS; k++) {
          const g = (k === 0 || k === CARS - 1 ? geoA : geoC) ?? new THREE.BoxGeometry(3, 3.6, CAR_LEN).translate(0, 1.8, 0);
          const m = new THREE.Mesh(g, mat);
          m.matrixAutoUpdate = false;
          scene.add(m); cars.push(m);
        }
        const firstSt = stations.find((s) => s.line === li && s.idx === (dir > 0 ? 0 : L.stations.length - 1))!;
        void frac;
        this.trains.push({ line: li, s: firstSt.s + dir * (CARS * CAR_LEN) / 2, dir, v: 0, dwell: DWELL * (dir > 0 ? 1 : 2), at: firstSt, cars });
      }
    });
  }

  private nextStation(t: Train) {
    let best: Station | null = null;
    for (const st of stations) {
      if (st.line !== t.line) continue;
      const stop = st.s + t.dir * (CARS * CAR_LEN) / 2;
      if ((stop - t.s) * t.dir > 0.5 && (!best || Math.abs(stop - t.s) < Math.abs(best.s + t.dir * (CARS * CAR_LEN) / 2 - t.s))) best = st;
    }
    return best;
  }

  private moveTrain(t: Train, dt: number) {
    if (t.dwell > 0) {
      t.dwell -= dt;
      if (t.dwell <= 0) {
        const nx = this.nextStation(t);
        if (!nx) { t.dir = (t.dir * -1) as 1 | -1; t.s += t.dir * CARS * CAR_LEN; } // terminus: change tracks
        t.at = null;
      }
    } else {
      const nx = this.nextStation(t);
      if (nx) {
        const stop = nx.s + t.dir * (CARS * CAR_LEN) / 2;
        const d = Math.abs(stop - t.s);
        const vt = Math.min(VMAX, Math.sqrt(2 * ACC * d));
        t.v = Math.min(vt, t.v + ACC * dt);
        t.s += t.dir * Math.min(d, t.v * dt);
        if (d < 0.05 || Math.abs(stop - t.s) < 0.05) { t.s = stop; t.v = 0; t.dwell = DWELL; t.at = nx; if (this.riding === t) this.announce(nx); }
      } else { t.v = 0; t.dwell = DWELL; }
    }
    // place cars: head at s, cars trailing behind, on the right-hand track
    const p = paths[t.line], y = LINES[t.line].y;
    for (let k = 0; k < CARS; k++) {
      const sc = t.s - t.dir * (k + 0.5) * CAR_LEN;
      const q = pathAt(p, sc);
      const off = TRACK * t.dir;
      const x = q.x - q.tz * off, z = q.z + q.tx * off;
      const yaw = Math.atan2(q.tx * t.dir, q.tz * t.dir) + (k === CARS - 1 ? Math.PI : 0);
      t.cars[k].matrix.makeRotationY(yaw).setPosition(x, y + 0.2, z);
      if (k === 1) { this.tmp.set(x, y + 1.6, z); if (this.riding === t) { this.ridePos.copy(this.tmp); this.rideHeading = Math.atan2(q.tx * t.dir, q.tz * t.dir); } }
    }
  }
  private tmp = new THREE.Vector3();

  private announce(st: Station) {
    this.banner.innerHTML = `<b style="background:#${LINES[st.line].color.toString(16).padStart(6, "0")}">M</b> ${st.name}`;
    this.banner.classList.add("on"); this.bannerT = 3.5;
  }

  /** Returns true while the player rides a train (caller should not move the player). */
  update(dt: number, input: Input, player: Player, rig: CameraRig, ensurePhysics: (x: number, z: number) => void, interact = true) {
    for (const t of this.trains) this.moveTrain(t, dt);
    this.cull(rig.cam.position);
    if (this.bannerT > 0) { this.bannerT -= dt; if (this.bannerT <= 0) this.banner.classList.remove("on"); }
    if (this.walking) { this.stepWalk(dt, player); this.setPrompt(""); return true; }
    if (!interact) return false;
    let msg = "";
    const f = input.enterHit;
    if (this.riding) {
      const t = this.riding;
      const L = LINES[t.line];
      if (t.at && t.dwell > 0.5) {
        msg = `<kbd>F</kbd> Get off at ${t.at.name}`;
        if (f) {
          const st = t.at;
          this.riding = null;
          player.setInVehicle(false);
          player.spawn(st.x - st.tx * 3, st.z - st.tz * 3, L.y + PLAT_TOP + 0.05);
          player.underground = true; rig.underground = true; rig.setProfile(CAM.foot);
          this.underground = st;
        }
      } else {
        const nx = this.nextStation(t);
        msg = `${L.name} · next: ${nx ? nx.name : "—"}`;
      }
      this.setPrompt(msg);
      return !!this.riding;
    }
    const p = player.pos;
    if (this.underground) {
      const st = this.underground;
      const ex = { x: st.x + st.tx * (HALL_L / 2 - 10), z: st.z + st.tz * (HALL_L / 2 - 10) };
      const dEx = Math.hypot(p.x - ex.x, p.z - ex.z);
      const train = this.trains.find((t) => t.at === st && t.dwell > 1.0);
      // standing on the bottom step heading up, or F near the stairs: walk up to the street
      const hr = Math.atan2(st.tx, st.tz), lu = (p.x - st.x) * Math.cos(hr) - (p.z - st.z) * Math.sin(hr), lv = (p.x - st.x) * Math.sin(hr) + (p.z - st.z) * Math.cos(hr);
      const onStairs = Math.abs(lu) < 1.4 && lv > HALL_L / 2 - 16.6 && lv < HALL_L / 2 - 14;
      if (dEx < 7 || onStairs) {
        msg = "<kbd>F</kbd> Up the stairs to the street";
        if ((f || onStairs) && st.ent) { this.goUp(st, player, rig, ensurePhysics); this.setPrompt(""); return true; }
      } else if (train) {
        const term = LINES[st.line].stations[train.dir > 0 ? LINES[st.line].stations.length - 1 : 0].name;
        msg = `<kbd>F</kbd> Board towards ${term}`;
        if (f) { this.riding = train; player.setInVehicle(true); rig.setProfile(CAM.metro); }
      } else msg = `${LINES[st.line].name} · ${st.name} — wait for a train`;
      // left the hall somehow (fell, glitched): back to the platform
      if (Math.hypot(p.x - st.x, p.z - st.z) > HALL_L || p.y < LINES[st.line].y - 3) player.spawn(st.x, st.z, LINES[st.line].y + PLAT_TOP + 0.05);
    } else {
      for (const st of stations) {
        if (!st.ent) continue;
        if (Math.abs(p.x - st.ent.x) > 6 || Math.abs(p.z - st.ent.z) > 6) continue;
        if (Math.hypot(p.x - st.ent.x, p.z - st.ent.z) < 6) {
          msg = `<kbd>F</kbd> Down to the Metro · ${st.name} <span class="ln" style="background:#${LINES[st.line].color.toString(16).padStart(6, "0")}">${LINES[st.line].name}</span>`;
          // walking onto the top step takes you down, as does F
          const e = st.ent, c = Math.cos(e.rot), s = Math.sin(e.rot), lu = (p.x - e.x) * c - (p.z - e.z) * s, lv = (p.x - e.x) * s + (p.z - e.z) * c;
          if (f || (Math.abs(lu) < 2 && lv < STAIR_V0 + 0.3 && lv > STAIR_V0 - 1.2)) { this.goDown(st, player, rig, ensurePhysics); this.setPrompt(""); return true; }
          break;
        }
      }
    }
    this.setPrompt(msg);
    return false;
  }
  private lastMsg = "";
  setPrompt(m: string) {
    if (m === this.lastMsg) return;
    this.lastMsg = m;
    this.prompt.innerHTML = m;
    this.prompt.classList.toggle("on", !!m);
  }
  get stationCount() { return stations.length; }
}
export { stations as metroStations };
