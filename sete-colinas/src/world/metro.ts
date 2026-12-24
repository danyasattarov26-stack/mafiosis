// Metro: the four underground lines, street entrances, stations and running trains.
// Walk into an entrance to go down; step into a stopped train with F and out again at any station.
// This file is how it works; metroArt.ts is what it looks like.
import * as THREE from "three";
import { heightAt } from "./heightmap";
import { data } from "./data";
import { WORLD_X0, WORLD_X1, WORLD_Z0, WORLD_Z1 } from "../config";
import { footprintFree, reserve } from "./cityGen";
import { addStaticBox } from "./chunks";
import { preset } from "../core/settings";
import { G_STATIC, groups, R, world } from "../core/physics";
import type { Input } from "../core/input";
import type { Player } from "../player/player";
import type { CameraRig } from "../player/camera";
import { CAM } from "../player/camera";
import { CIVILIANS, Person, folkLoaded } from "../game/folk";
import { Loop, sfx } from "../game/audio";
import { BENCHES, CAR_LEN, CARS, COLUMNS, Car, DOORS, Entrance, FLOOR, HALL_H, HALL_L, HALL_W, PLAT_L, PLAT_TOP, PLAT_W, RING, ST_RISE, StationSet, STAIR_V0, STEP_D, STEP_H, STEPS, TRACK, Tunnel } from "./metroArt";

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


const VMAX = 21, ACC = 1.5, DWELL = 11, BAY = HALL_L / 2 + 6, TURN = 170;
export interface Station { line: number; idx: number; name: string; x: number; z: number; s: number; tx: number; tz: number; ent: { x: number; z: number; rot: number; y: number } | null }
interface Path { pts: { x: number; z: number; s: number }[]; len: number }
interface Train { line: number; s: number; dir: 1 | -1; v: number; dwell: number; at: Station | null; open: number; set: Car[] | null }

const stations: Station[] = [], paths: Path[] = [], byLine: Station[][] = [];

function pathAt(p: Path, s: number) {
  s = Math.max(0, Math.min(p.len, s)); let lo = 0, hi = p.pts.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (p.pts[m].s <= s) lo = m; else hi = m; }
  const a = p.pts[lo], b = p.pts[hi], L = b.s - a.s || 1, f = (s - a.s) / L; return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, tx: (b.x - a.x) / L, tz: (b.z - a.z) / L };
}
/** heading and middle of something `half` long either way, sitting on the line */
function chord(p: Path, s: number, half: number, off = 0) { const a = pathAt(p, s - half), b = pathAt(p, s + half), l = Math.hypot(b.x - a.x, b.z - a.z) || 1, tx = (b.x - a.x) / l, tz = (b.z - a.z) / l; return { x: (a.x + b.x) / 2 + tz * off, z: (a.z + b.z) / 2 - tx * off, yaw: Math.atan2(tx, tz) }; }

/** Lay out lines and reserve street entrances (call before generateCity). */
export function planMetro() {
  LINES.length = 0; stations.length = paths.length = byLine.length = 0;
  const byName = new Map(data.world.stations.map((s) => [s.name, s]));
  for (const L of LINE_SPECS) {
    const st = L.stations.map((n) => byName.get(n)).filter((s): s is NonNullable<typeof s> => !!s && s.x > WORLD_X0 + 80 && s.x < WORLD_X1 - 80 && s.z > WORLD_Z0 + 80 && s.z < WORLD_Z1 - 80);
    LINES.push({ name: L.name, color: L.color, y: L.y, stations: st.map((s) => ({ name: s.name, x: s.x, z: s.z })) });
  }
  LINES.forEach((L, li) => {
    // straight through every platform, easy curves between them, and a siding past each end where trains turn round
    const S = L.stations, n = S.length, dir = S.map((_, i) => { const a = S[Math.max(0, i - 1)], b = S[Math.min(n - 1, i + 1)], u = (p: StationDef, q: StationDef) => { const l = Math.hypot(q.x - p.x, q.z - p.z) || 1; return [(q.x - p.x) / l, (q.z - p.z) / l]; }, p = i ? u(a, S[i]) : u(S[i], b), q = i < n - 1 ? u(S[i], b) : p, x = p[0] + q[0], z = p[1] + q[1], l = Math.hypot(x, z) || 1; return { x: x / l, z: z / l }; });
    const pts: Path["pts"] = [], add = (x: number, z: number) => { const o = pts[pts.length - 1]; pts.push({ x, z, s: o ? o.s + Math.hypot(x - o.x, z - o.z) : 0 }); }, own: Station[] = [];
    S.forEach((st, i) => {
      const d = dir[i]; if (!i) add(st.x - d.x * (TURN + BAY), st.z - d.z * (TURN + BAY)); add(st.x - d.x * BAY, st.z - d.z * BAY); add(st.x, st.z); const sp = pts[pts.length - 1].s; add(st.x + d.x * BAY, st.z + d.z * BAY);
      const o: Station = { line: li, idx: i, name: st.name, x: st.x, z: st.z, s: sp, tx: d.x, tz: d.z, ent: null }; stations.push(o); own.push(o);
      if (i === n - 1) { add(st.x + d.x * (TURN + BAY), st.z + d.z * (TURN + BAY)); return; }
      const e = S[i + 1], f = dir[i + 1], ax = st.x + d.x * BAY, az = st.z + d.z * BAY, bx = e.x - f.x * BAY, bz = e.z - f.z * BAY, l = Math.hypot(bx - ax, bz - az), k = l * 0.38, m = Math.max(4, Math.round(l / 6));
      for (let j = 1; j < m; j++) { const t = j / m, u = 1 - t, A = u * u * u, B = 3 * u * u * t, C = 3 * u * t * t, D = t * t * t; add(A * ax + B * (ax + d.x * k) + C * (bx - f.x * k) + D * bx, A * az + B * (az + d.z * k) + C * (bz - f.z * k) + D * bz); }
    });
    paths.push({ pts, len: pts[pts.length - 1].s }); byLine.push(own);
  });
  for (const st of stations) {
    // street entrances: a free 5x8 spot near each station, lined up with the way to the next one
    const L = LINES[st.line], S = L.stations, a = S[st.idx], b = S[st.idx + 1] ?? a, p = S[st.idx - 1] ?? a, rot = st.idx < S.length - 1 ? Math.atan2(b.x - a.x, b.z - a.z) : Math.atan2(a.x - p.x, a.z - p.z);
    // …and facing so the passage runs into the hill, never out of the side of it
    const bury = (x: number, z: number, q: number) => { const c = Math.cos(q), s = Math.sin(q), h = (u: number, v: number) => heightAt(x + u * c + v * s, z - u * s + v * c); let m = 9; for (const u of [-2.4, 0, 2.4]) for (const v of [-4, -7, -10, -13, -16]) m = Math.min(m, h(u, v)); return m - h(0, STAIR_V0 + 0.25); };
    let best = -99, pick: Station["ent"] = null;
    search: for (let r = 6; r < 70; r += 3) for (let t = 0; t < 6.28; t += 3 / r) {
      const x = st.x + Math.cos(t) * r, z = st.z + Math.sin(t) * r; if (!footprintFree(x, z, 5, 8, rot)) continue;
      for (const q of [rot, rot + Math.PI]) { const b = bury(x, z, q); if (b > best) { best = b; pick = { x, z, rot: q, y: 0 }; } if (b > -1.15) break search; }
    }
    st.ent = pick ?? { x: st.x, z: st.z, rot, y: 0 }; if (pick) reserve(pick.x, pick.z, 5, 8, rot);
    const e = st.ent, c = Math.cos(e.rot), s = Math.sin(e.rot), at = (u: number, v: number) => heightAt(e.x + u * c + v * s, e.z - u * s + v * c); e.y = at(0, STAIR_V0 + 0.25); // the top step is level with the pavement in front of it
    // walls round the stairwell (open at the +z end), as tall as the slope needs
    const box = (u: number, v: number, hx: number, hz: number) => { const h = [-1, 0, 1].flatMap((i) => [at(u + hx * i, v - hz), at(u + hx * i, v), at(u + hx * i, v + hz)]), lo = Math.min(...h) - 0.3, hi = Math.max(...h) + 1.05; addStaticBox({ x: e.x + u * c + v * s, y: (lo + hi) / 2, z: e.z - u * s + v * c, hx, hy: (hi - lo) / 2, hz, rot: e.rot }); };
    box(-2.3, 0, 0.15, 3.6); box(2.3, 0, 0.15, 3.6); box(0, -3.6, 2.4, 0.15);
    // the hall: track bed, platform, walls, columns, benches
    const y = L.y, hr = Math.atan2(st.tx, st.tz), hc = Math.cos(hr), hs = Math.sin(hr);
    const hb = (u: number, yy: number, v: number, hx: number, hy: number, hz: number) => addStaticBox({ x: st.x + u * hc + v * hs, y: yy, z: st.z - u * hs + v * hc, hx, hy, hz, rot: hr });
    hb(0, y - 0.45, 0, HALL_W, 0.5, HALL_L / 2); hb(0, y + PLAT_TOP / 2, 0, PLAT_W, PLAT_TOP / 2, PLAT_L);
    for (const q of [-1, 1]) { hb(q * (HALL_W + 0.5), y + HALL_H / 2, 0, 0.5, HALL_H / 2, HALL_L / 2); hb(0, y + HALL_H / 2, q * (HALL_L / 2 + 0.5), HALL_W, HALL_H / 2, 0.5); }
    hb(0, y + HALL_H + 0.3, 0, HALL_W, 0.5, HALL_L / 2); hb(0, y + PLAT_TOP + 2, HALL_L / 2 - 11, 1.42, 2, 3.2);
    for (const v of COLUMNS) hb(0, y + PLAT_TOP + 1.5, v, 0.27, 1.5, 0.27); for (const v of BENCHES) hb(0, y + PLAT_TOP + 0.4, v, 0.5, 0.4, 1.1); for (const v of [-40, -16]) hb(0, y + PLAT_TOP + 0.9, v, 0.66, 0.9, 0.48);
  }
}

/** somebody waiting, boarding or riding; u/v are across/along the platform, or x/z in the carriage */
interface Rider { who: Person; mode: "wait" | "door" | "in" | "ride" | "come"; u: number; v: number; tu: number; tv: number; yaw: number; act: string; train: Train | null; car: number; seated: boolean; t: number }
const ACTS = ["idle", "phone", "text", "listen", "idle", "text"];

export class Metro {
  trains: Train[] = [];
  riding: Train | null = null;
  underground: Station | null = null;
  /** walking the stairs or through a train door (a scripted walk; the player isn't simulated) */
  walking: { pts: THREE.Vector3[]; seg: number; s: number; speed: number; fadeOut: boolean; fadeIn: number; done: () => void } | null = null;
  /** true once you're below the street: only the metro is drawn */
  below = false;
  private root = new THREE.Group(); private set: StationSet | null = null; private tunnel: Tunnel | null = null; private cars = new Map<number, Car[][]>(); private ents = new Map<Station, Entrance>(); private hidden: THREE.Object3D[] = []; private sweepT = 0; private near: Station | null = null; private ringKey = ""; private crowd: Rider[] = []; private blocks: { body: InstanceType<typeof R.RigidBody>; side: number }[] = []; private rumble = new Loop("metro", 40);
  private fadeEl: HTMLDivElement | null = null;
  private fade(a: number) {
    if (!this.fadeEl) { this.fadeEl = document.createElement("div"); this.fadeEl.style.cssText = "position:fixed;inset:0;background:#000;pointer-events:none;z-index:50;opacity:0"; document.body.appendChild(this.fadeEl); }
    this.fadeEl.style.opacity = String(Math.max(0, Math.min(1, a)));
  }
  private walk(pts: THREE.Vector3[], fadeOut: boolean, fadeIn: boolean, done: () => void) {
    this.walking = { pts, seg: 0, s: 0, speed: 2.1, fadeOut, fadeIn: fadeIn ? 1 : 0, done };
  }
  /** a point in the entrance's own frame: u across, y up from the top step, v along */
  private E(st: Station, u: number, y: number, v: number) { const e = st.ent!, c = Math.cos(e.rot), s = Math.sin(e.rot); return new THREE.Vector3(e.x + u * c + v * s, e.y + y, e.z - u * s + v * c); }
  /** …and in the station's, y up from the platform */
  private S(st: Station, u: number, y: number, v: number) { return new THREE.Vector3(st.x + u * st.tz + v * st.tx, LINES[st.line].y + PLAT_TOP + y, st.z - u * st.tx + v * st.tz); }
  private uv(st: Station, x: number, z: number) { const dx = x - st.x, dz = z - st.z; return { u: dx * st.tz - dz * st.tx, v: dx * st.tx + dz * st.tz }; }
  private goDown(st: Station, player: Player, rig: CameraRig, ensurePhysics: (x: number, z: number) => void) {
    const vEnd = STAIR_V0 - STEPS * STEP_D;
    this.walk([player.pos.clone(), this.E(st, 0, 0, STAIR_V0 + 0.2), this.E(st, 0, -STEPS * STEP_H, vEnd), this.E(st, 0, -4.5, -13.5)], true, false, () => {
      ensurePhysics(st.x, st.z); player.underground = true; rig.underground = true; this.underground = st; this.setBelow(true, player); this.announce(st); this.soon(st);
      const vb = HALL_L / 2 - 16; rig.yaw = Math.atan2(st.tx, st.tz); rig.pitch = -0.12;
      this.walk([this.S(st, 0, ST_RISE + 0.02, HALL_L / 2 - 3.2), this.S(st, 0, ST_RISE + 0.02, HALL_L / 2 - 8), this.S(st, 0, 0.02, vb), this.S(st, 0, 0.02, vb - 0.6), this.S(st, 0.9, 0.02, vb - 3)], false, true, () => { const p = this.S(st, 0.9, 0.02, vb - 3); player.spawn(p.x, p.z, p.y); });
    });
  }
  private goUp(st: Station, player: Player, rig: CameraRig, ensurePhysics: (x: number, z: number) => void) {
    const vb = HALL_L / 2 - 16;
    this.walk([player.pos.clone(), this.S(st, 0, 0.02, vb - 0.4), this.S(st, 0, 0.02, vb), this.S(st, 0, ST_RISE + 0.02, HALL_L / 2 - 8), this.S(st, 0, ST_RISE + 0.02, HALL_L / 2 - 2)], true, false, () => {
      if (!st.ent) return; player.underground = false; rig.underground = false; this.underground = null; this.setBelow(false, player); ensurePhysics(st.ent.x, st.ent.z); rig.yaw = st.ent.rot + Math.PI;
      const vEnd = STAIR_V0 - STEPS * STEP_D, out = this.E(st, 0, 0, STAIR_V0 + 2.2); out.y = heightAt(out.x, out.z);
      this.walk([this.E(st, 0, -4.5, -12.5), this.E(st, 0, -STEPS * STEP_H, vEnd), this.E(st, 0, 0, STAIR_V0 + 0.2), out], false, true, () => { player.spawn(out.x, out.z); });
    });
  }
  /** below the street nothing of the city is drawn, and above it nothing of the metro */
  private setBelow(on: boolean, player: Player | null) {
    if (on === this.below) return; this.below = on; this.root.visible = on; this.keep = player?.root ?? this.keep; this.sweepT = 0;
    if (!on) { for (const o of this.hidden) o.visible = true; this.hidden = []; this.near = null; this.rumble.set(0); for (const b of this.blocks) b.body.setEnabled(false); return; }
    if (!this.set) { this.set = new StationSet(); this.tunnel = new Tunnel(); this.root.add(this.set.root, this.tunnel.root); this.populate(); for (const side of [-1, 1]) { const body = world.createRigidBody(R.RigidBodyDesc.fixed()); world.createCollider(R.ColliderDesc.cuboid(1.39, 1.9, (CARS * CAR_LEN) / 2).setCollisionGroups(groups(G_STATIC, 0xffff)), body); body.setEnabled(false); this.blocks.push({ body, side }); } }
  }
  private keep: THREE.Object3D | null = null;
  /** nobody likes waiting: if the next train is far off, start it just round the bend */
  private soon(st: Station) {
    for (const dir of [1, -1] as const) { const stop = st.s + dir * (CARS * CAR_LEN) / 2; let t: Train | null = null, bd = 1e9; for (const q of this.trains) { const d = (stop - q.s) * dir; if (q.line === st.line && q.dir === dir && d > -1 && d < bd) { bd = d; t = q; } } const want = dir > 0 ? 230 : 420; if (t && bd > want && stop - dir * want > 100 && stop - dir * want < paths[st.line].len - 100) { t.s = stop - dir * want; t.at = null; t.dwell = 0; t.open = 0; t.v = 15; } }
  }
  /** the player was put somewhere else (hospital, a load): back to daylight */
  leave() { this.riding = null; this.underground = null; this.walking = null; this.fade(0); this.setBelow(false, null); }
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
  ridePos = new THREE.Vector3(); rideHeading = 0; private seat = { car: 0, x: 0, z: 0 }; private carPos = new THREE.Vector3(); private carYaw = 0; private swayT = 0;

  constructor(private scene: THREE.Scene) {
    (window as any).__stations = stations;
    const ui = document.getElementById("ui")!;
    this.prompt = document.createElement("div"); this.prompt.className = "prompt"; ui.appendChild(this.prompt);
    this.banner = document.createElement("div"); this.banner.className = "station-banner"; ui.appendChild(this.banner);
    this.root.name = "metro"; this.root.visible = false; scene.add(this.root);
    // about one train for every two platforms, evenly spread
    byLine.forEach((l, li) => l.forEach((st, i) => { const dir = i % 2 ? -1 : 1; this.trains.push({ line: li, s: st.s + dir * (CARS * CAR_LEN) / 2, dir, v: 0, dwell: DWELL * (0.3 + (i % 3) * 0.3), at: st, open: 0, set: null }); }));
  }

  private stopFor(t: Train, st: Station) { return st.s + t.dir * (CARS * CAR_LEN) / 2; }
  private nextStation(t: Train) { let best: Station | null = null, bd = 1e9; for (const st of byLine[t.line]) { const d = (this.stopFor(t, st) - t.s) * t.dir; if (d > 0.02 && d < bd) { bd = d; best = st; } } return best; }

  private moveTrain(t: Train, dt: number) {
    const L = CARS * CAR_LEN, end = t.dir > 0 ? paths[t.line].len - 8 : 8, nx = this.nextStation(t), stop = nx ? this.stopFor(t, nx) : end;
    if (t.dwell > 0) {
      if (t === this.riding && this.walking) t.dwell = Math.max(t.dwell, 2.5);
      t.dwell -= dt; if (t.dwell > 0) return;
      // wait for the block ahead to clear
      for (const o of this.trains) if (o !== t && o.line === t.line && o.dir === t.dir && o.v < 9) { const d = (o.s - t.s) * t.dir; if (d > 0 && d < Math.abs(stop - t.s) + L + 20) { t.dwell = 1.5; return; } }
      if (!nx && this.trains.some((o) => o !== t && o.line === t.line && o.dir !== t.dir && (t.dir > 0 ? o.s > stop - 2 * L : o.s < stop + 2 * L))) { t.dwell = 1.5; return; }
      t.at = null;
    }
    const d = Math.abs(stop - t.s); t.v = Math.min(VMAX, Math.sqrt(2.6 * d) + 0.1, t.v + ACC * dt); t.s += t.dir * Math.min(d, t.v * dt);
    if (Math.abs(stop - t.s) < 0.04) { t.s = stop; t.v = 0; if (nx) { t.dwell = DWELL; t.at = nx; if (this.riding === t) this.announce(nx); } else { t.dir = -t.dir as 1 | -1; t.s += t.dir * L; t.dwell = 3; } }
  }
  /** seconds until a train going `dir` opens its doors here */
  private wait(st: Station, dir: number) { let best = 1e9; const len = paths[st.line].len; for (const t of this.trains) { if (t.line !== st.line) continue; const goal = st.s + dir * (CARS * CAR_LEN) / 2; let d = (goal - t.s) * dir; if (t.dir !== dir) d = (dir > 0 ? t.s + goal : 2 * len - t.s - goal); else if (d < -1) continue; best = Math.min(best, d < 1 ? 0 : d / 15 + (d / 700) * DWELL); } return best; }

  private announce(st: Station) {
    this.banner.innerHTML = `<b style="background:#${LINES[st.line].color.toString(16).padStart(6, "0")}">M</b> ${st.name}`;
    this.banner.classList.add("on"); this.bannerT = 3.5;
  }


  // ---- people ----
  private populate() {
    const keys = CIVILIANS.filter(folkLoaded), q = preset().quality, n = q === "high" ? 12 : q === "medium" ? 9 : 5; if (!keys.length) return;
    for (let i = 0; i < n; i++) { const who = new Person(keys[(i * 5 + 2) % keys.length], 0.96 + Math.random() * 0.07); this.root.add(who.root); this.crowd.push({ who, mode: i % 2 ? "ride" : "wait", u: 0, v: 0, tu: 0, tv: 0, yaw: 0, act: "idle", train: null, car: 0, seated: false, t: 0 }); }
  }
  private spot(r: Rider, come = false) { const side = Math.random() < 0.5 ? -1 : 1; r.tu = side * (1.15 + Math.random() * 0.45); do r.tv = -32 + Math.random() * 58; while (COLUMNS.some((c) => Math.abs(c - r.tv) < 0.8) || this.crowd.some((o) => o !== r && o.mode === "wait" && Math.abs(o.v - r.tv) < 1 && o.u * side > 0)); r.act = ACTS[Math.floor(Math.random() * ACTS.length)]; r.train = null; r.t = 2 + Math.random() * 4; if (come) { r.mode = "come"; r.u = side * 0.5; r.v = 31; } else { r.mode = "wait"; r.u = r.tu; r.v = r.tv; r.yaw = side * Math.PI / 2 + (Math.random() - 0.5) * 0.7; } }
  private seatIn(r: Rider, t: Train, mid: number) {
    r.train = t; r.mode = "ride"; for (let k = 0; k < 20; k++) { r.car = Math.max(0, Math.min(CARS - 1, mid + Math.floor(Math.random() * 3) - 1)); r.seated = Math.random() < 0.72; const s = Math.random() < 0.5 ? -1 : 1; if (r.seated) { const [z, d] = ([[-3.95, 1], [-2.68, -1], [-2.42, 1], [-1.15, -1], [1.15, 1], [2.42, -1], [2.68, 1], [3.95, -1]] as const)[Math.floor(Math.random() * 8)]; r.u = s * (0.64 + 0.44 * Math.round(Math.random())); r.v = z; r.yaw = d > 0 ? 0 : Math.PI; r.act = "sit"; } else { r.u = s * 0.62; r.v = DOORS[Math.floor(Math.random() * 3)] + (Math.random() - 0.5) * 0.8; r.yaw = -s * Math.PI / 2 + (Math.random() - 0.5); r.act = ["idle", "text", "phone"][Math.floor(Math.random() * 3)]; }
      if (!this.crowd.some((o) => o !== r && o.train === t && o.car === r.car && Math.hypot(o.u - r.u, o.v - r.v) < 0.42) && !(this.riding === t && this.seat.car === r.car && Math.hypot(this.seat.x - r.u, this.seat.z - r.v) < 0.8)) break; }
  }
  private people(dt: number, st: Station, focus: THREE.Vector3) {
    const main = this.riding ?? this.trains.filter((t) => t.set).sort((a, b) => Math.abs(a.s - st.s) - Math.abs(b.s - st.s))[0] ?? null, L = LINES[st.line];
    this.crowd.forEach((r, i) => {
      const P = r.who; let sp = 0, x: number, y = L.y + PLAT_TOP, z: number, yaw: number;
      if (r.mode === "ride" && (!r.train || !r.train.set || (i % 2 && main && r.train !== main && !r.train.at))) { if (i % 2) { if (main) this.seatIn(r, main, this.riding ? this.seat.car : 2); else { P.root.visible = false; return; } } else this.spot(r, !this.riding); }
      if (r.mode === "ride" && r.train) { // carried along
        const c = this.carFrame(r.train, r.car), s = Math.sin(c.yaw), k = Math.cos(c.yaw); x = c.x + r.u * k + r.v * s; z = c.z - r.u * s + r.v * k; y = L.y + FLOOR; yaw = c.yaw + r.yaw; P.pose.act = r.act;
        if (r.seated) y += 0.02;
      } else {
        if (r.mode === "wait") { P.pose.act = r.act; const t = this.trains.find((q) => q.at === st && q.open > 0.9 && q.dwell > 4 && q.dir === -Math.sign(r.u)); if (t && (r.t -= dt) < 0 && i % 4 === 0) { let bd = 1e9; for (let c = 1; c < CARS - 1; c++) for (const d of DOORS) { const v = -t.dir * (c + 0.5) * CAR_LEN + t.dir * d + t.dir * (CARS * CAR_LEN) / 2; if (Math.abs(v - r.v) < bd) { bd = Math.abs(v - r.v); r.tv = v; r.car = c; } } if (bd < 5) { r.train = t; r.mode = "door"; r.tu = Math.sign(r.u) * (PLAT_W - 0.35); } else r.t = 3; } }
        else {
          const du = r.tu - r.u, dv = r.tv - r.v, d = Math.hypot(du, dv); P.pose.act = null; sp = 1.3; if (d < 0.08) { if (r.mode === "door") { r.mode = "in"; r.tu = Math.sign(r.u) * (TRACK - 0.1); } else if (r.mode === "in") { const t = r.train!; r.mode = "ride"; const c = this.carFrame(t, r.car), w = this.S(st, r.u, 0, r.v), dx = w.x - c.x, dz = w.z - c.z; r.u = dx * Math.cos(c.yaw) - dz * Math.sin(c.yaw); r.v = dx * Math.sin(c.yaw) + dz * Math.cos(c.yaw); r.yaw = Math.PI / 2; r.seated = false; r.act = "idle"; } else { r.mode = "wait"; r.yaw = Math.sign(r.u) * Math.PI / 2; } sp = 0; }
          else { const m = Math.min(d, sp * dt); r.u += du / d * m; r.v += dv / d * m; r.yaw += Math.atan2(Math.sin(Math.atan2(du, dv) - r.yaw), Math.cos(Math.atan2(du, dv) - r.yaw)) * Math.min(1, dt * 8); }
        }
        const w = this.S(st, r.u, 0, r.v); x = w.x; z = w.z; yaw = Math.atan2(st.tx, st.tz) + r.yaw;
      }
      const d = Math.hypot(x - focus.x, z - focus.z); P.root.visible = d < 70; if (!P.root.visible) return; P.root.position.set(x, y, z); P.root.rotation.y = yaw; P.detail(d < 14, d < 25); P.pose.gait = sp || P.pose.gait * 0.8; if (d < 30 || (i + Math.floor(this.swayT * 20)) % 3 === 0) P.animate(d < 30 ? dt : dt * 3, sp);
    });
  }

  private carFrame(t: Train, k: number) { const q = chord(paths[t.line], t.s - t.dir * (k + 0.5) * CAR_LEN, 5.4, -TRACK * t.dir); return { x: q.x, z: q.z, yaw: t.dir > 0 ? q.yaw : q.yaw + Math.PI }; }
  /** put the station, the tunnel and the nearest trains where they belong */
  private draw(dt: number, player: Player) {
    const line = this.riding?.line ?? this.underground?.line ?? 0, focus = this.riding ? this.ridePos : player.pos, L = LINES[line], own = byLine[line], p = paths[line];
    const s = this.riding ? this.riding.s - this.riding.dir * (this.seat.car + 0.5) * CAR_LEN : this.underground!.s + this.uv(this.underground!, focus.x, focus.z).v;
    if ((this.sweepT -= dt) < 0) { this.sweepT = 0.7; for (const o of this.scene.children) if (o.visible && o !== this.root && o !== this.keep && !(o as THREE.Light).isLight && !(o as THREE.Camera).isCamera) { o.visible = false; this.hidden.push(o); } }
    let st = own[0]; for (const q of own) if (Math.abs(q.s - s) < Math.abs(st.s - s)) st = q;
    const set = this.set!, tun = this.tunnel!; if (st !== this.near) { this.near = st; const names = own.map((q) => q.name); set.dress({ name: st.name, line: L.name, colour: L.color, names, seed: st.line * 31 + st.idx * 7 + 3 }); set.root.position.set(st.x, L.y, st.z); set.root.rotation.y = Math.atan2(st.tx, st.tz); this.crowd.forEach((r) => { if (r.mode !== "ride" || r.train !== this.riding) this.spot(r); }); for (const b of this.blocks) { const w = this.S(st, b.side * TRACK, 0.8, 0), h = Math.atan2(st.tx, st.tz) / 2; b.body.setTranslation(w, true); b.body.setRotation({ x: 0, y: Math.sin(h), z: 0, w: Math.cos(h) }, true); } }
    set.root.visible = Math.abs(st.s - s) < 230; for (const b of this.blocks) { const on = (!this.riding || !!this.walking) && this.trains.some((t) => t.at === st && t.dir === -b.side); if (b.body.isEnabled() !== on) b.body.setEnabled(on); }
    const key = line + ":" + Math.floor(s / 10); if (key !== this.ringKey) {
      this.ringKey = key; const l: { d: number; m: THREE.Matrix4 }[] = [], Y = new THREE.Vector3(0, 1, 0), reach = tun.max * RING / 2; for (let i = 0; i <= own.length; i++) { const a = i ? own[i - 1].s + HALL_L / 2 : 0, b = i < own.length ? own[i].s - HALL_L / 2 : p.len; if (b < s - reach || a > s + reach) continue; const n = Math.ceil((b - a) / RING), w = (b - a) / n; for (let k = 0; k < n; k++) { const c = a + (k + 0.5) * w; if (Math.abs(c - s) > reach) continue; const q = chord(p, c, w / 2); l.push({ d: Math.abs(c - s), m: new THREE.Matrix4().compose(new THREE.Vector3(q.x, L.y, q.z), new THREE.Quaternion().setFromAxisAngle(Y, q.yaw), new THREE.Vector3(1, 1, 1)) }); } }
      l.sort((a, b) => a.d - b.d); tun.place(l.map((q) => q.m)); tun.root.visible = true;
    }
    // two sets of carriages per line go to whichever trains are nearest
    let sets = this.cars.get(line); if (!sets) { const names = own.map((q) => q.name); sets = [0, 1].map(() => Array.from({ length: CARS }, (_, k) => new Car(k === 0 || k === CARS - 1, L.color, L.name, names))); for (const q of sets) for (const c of q) this.root.add(c.root); this.cars.set(line, sets); }
    for (const [l, q] of this.cars) if (l !== line) for (const c of q.flat()) c.root.visible = false;
    const middle = (t: Train) => Math.abs(t.s - t.dir * (CARS * CAR_LEN) / 2 - s), close = this.trains.filter((t) => t.line === line && (t === this.riding || middle(t) < 260)).sort((a, b) => (a === this.riding ? -1 : b === this.riding ? 1 : middle(a) - middle(b))).slice(0, 2);
    for (const t of this.trains) if (t.set && !close.includes(t)) t.set = null; for (const q of sets) if (!close.some((t) => t.set === q)) { const t = close.find((c) => !c.set); if (t) t.set = q; else for (const c of q) c.root.visible = false; }
    let loud = 0, lx = 0, lz = 0; for (const t of close) {
      const want = t.at && t.dwell > 1.6 && t.dwell < DWELL - 0.7 ? 1 : 0, was = t.open; t.open += Math.max(-dt / 1.1, Math.min(dt / 1.1, want - t.open)); if (want && was === 0) sfx.doors(t.set ? this.carFrame(t, 2).x : 0, this.carFrame(t, 2).z, true); if (!want && was === 1) sfx.doors(this.carFrame(t, 2).x, this.carFrame(t, 2).z, false);
      const e = t.open * t.open * (3 - 2 * t.open); t.set!.forEach((c, k) => { const f = this.carFrame(t, k), back = k === CARS - 1, sway = t.v / VMAX; c.root.position.set(f.x, L.y + Math.sin(this.swayT * 7 + k) * 0.004 * sway, f.z); c.root.rotation.set(0, f.yaw + (back ? Math.PI : 0), Math.sin(this.swayT * 2.3 + k * 1.7) * 0.0045 * sway); c.root.visible = true; c.doors(e, back ? -1 : 1); c.lights(!back); });
      const v = t.v / VMAX * (t === this.riding ? 0.5 : 0.9); if (v > loud) { loud = v; const f = this.carFrame(t, 2); lx = f.x; lz = f.z; }
    }
    this.rumble.set(loud * 0.7, 0.7 + loud * 0.6, this.riding ? undefined : lx, this.riding ? undefined : lz);
    const rows = ([1, -1] as const).filter((d) => own[d > 0 ? own.length - 1 : 0] !== st).map((d) => { const w = this.wait(st, d); return [own[d > 0 ? own.length - 1 : 0].name, w < 12 ? "a chegar" : w > 999 ? "--" : `${Math.floor(w / 60)}:${String(Math.floor(w / 10) * 10 % 60).padStart(2, "0")}`] as [string, string]; }); set.times(rows, this.clock());
    this.people(dt, st, focus);
  }
  clock: () => string = () => "";

  /** the view on board: over your shoulder, but never through the side of the carriage */
  camera(dt: number, input: Input, rig: CameraRig) {
    rig.update(dt, input, this.ridePos, null, 0); const cam = rig.cam, eye = this.v1.copy(this.ridePos).setY(this.ridePos.y + 1.52), cp = Math.cos(rig.pitch), d = this.v2.set(Math.sin(rig.yaw) * cp, -Math.sin(rig.pitch), Math.cos(rig.yaw) * cp), s = Math.sin(this.carYaw), c = Math.cos(this.carYaw);
    const lx = this.seat.x, lz = this.seat.z, dx = d.x * c - d.z * s, dz = d.x * s + d.z * c; let far = 2.7 * Math.min(1.2, rig.zoom); const lim = (at: number, v: number, a: number, b: number) => { if (v > 1e-4) far = Math.min(far, (b - at) / v); else if (v < -1e-4) far = Math.min(far, (a - at) / v); }; lim(lx, dx, -1.12, 1.12); lim(lz, dz, -7.2, 7.2); lim(eye.y - this.carPos.y, d.y, FLOOR + 0.35, 2.86);
    const right = 0.24; cam.position.copy(eye).addScaledVector(d, Math.max(0.35, far)); const rx = Math.cos(rig.yaw) * right, rz = -Math.sin(rig.yaw) * right, px = lx + dx * far + rx * c - rz * s; if (Math.abs(px) < 1.12) { cam.position.x += rx; cam.position.z += rz; eye.x += rx; eye.z += rz; } cam.position.y += Math.sin(this.swayT * 5.1) * 0.004 * (this.riding ? this.riding.v / VMAX : 0); cam.lookAt(eye.addScaledVector(d, -4));
  }
  private v1 = new THREE.Vector3(); private v2 = new THREE.Vector3();

  private carry(t: Train, player: Player, rig: CameraRig, dt: number) {
    const f = this.carFrame(t, this.seat.car), s = Math.sin(f.yaw), c = Math.cos(f.yaw), old = this.rideHeading; this.carPos.set(f.x, LINES[t.line].y, f.z); this.carYaw = f.yaw; this.rideHeading = f.yaw; this.ridePos.set(f.x + this.seat.x * c + this.seat.z * s, LINES[t.line].y + FLOOR, f.z - this.seat.x * s + this.seat.z * c);
    const turn = Math.atan2(Math.sin(f.yaw - old), Math.cos(f.yaw - old)); if (Math.abs(turn) < 0.3) rig.yaw += turn; player.puppet(this.ridePos.x, this.ridePos.y, this.ridePos.z, f.yaw + 0.5, dt, 0);
  }

  /** Returns true while the player rides a train (caller should not move the player). */
  update(dt: number, input: Input, player: Player, rig: CameraRig, ensurePhysics: (x: number, z: number) => void, interact = true) {
    this.swayT += dt; const hurry = this.below && !this.riding && this.underground, here = hurry ? this.underground! : null;
    const on = this.riding; for (const t of this.trains) this.moveTrain(t, (here && t.line === here.line && Math.abs(t.s - here.s) > 420) || (on && t !== on && t.line === on.line && Math.abs(t.s - on.s) > 330) ? dt * 4 : dt); // while you wait, the far ones hurry
    if (!this.below) this.street(rig.cam.position);
    if (this.bannerT > 0) { this.bannerT -= dt; if (this.bannerT <= 0) this.banner.classList.remove("on"); }
    if (this.walking) { this.stepWalk(dt, player); this.setPrompt(""); if (this.below) this.draw(dt, player); return true; }
    if (this.below && !this.riding && !this.underground) this.setBelow(false, null);
    if (this.riding) this.carry(this.riding, player, rig, dt);
    if (this.below) this.draw(dt, player);
    if (!interact) return !!this.riding;
    let msg = ""; const f = input.enterHit;
    if (this.riding) {
      const t = this.riding, L = LINES[t.line], c = Math.cos(this.carYaw), s = Math.sin(this.carYaw), out = (x: number, dz = 0) => new THREE.Vector3(this.carPos.x + x * c + (this.seat.z + dz) * s, L.y + PLAT_TOP + 0.02, this.carPos.z - x * s + (this.seat.z + dz) * c);
      if (t.at && t.dwell > 1.8 && t.open > 0.7) {
        msg = `<kbd>F</kbd> Get off at ${t.at.name}`;
        if (f) { const st = t.at, to = out(TRACK - 1.25); ensurePhysics(st.x, st.z); this.underground = st; this.walk([this.ridePos.clone(), out(0.3), out(1.7), to], false, false, () => { this.riding = null; player.spawn(to.x, to.z, to.y); rig.setProfile(CAM.foot); }); this.setPrompt(""); return true; }
      } else { const nx = this.nextStation(t); msg = t.at ? t.at.name : `${L.name} · next: <b>${nx ? nx.name : "end of the line, turning round"}</b>`; }
      this.setPrompt(msg); return true;
    }
    const p = player.pos;
    if (this.underground) {
      const st = this.underground, { u, v } = this.uv(st, p.x, p.z), near = HALL_L / 2 - 16, onStairs = Math.abs(u) < 1.3 && v > near - 0.7, side = Math.sign(u) || 1, t = this.trains.filter((q) => q.at === st && q.dwell > 2.4 && q.open > 0.7).sort((a, b) => (a.dir === -side ? 0 : 1) - (b.dir === -side ? 0 : 1))[0];
      if (onStairs || (v > near - 4 && Math.abs(u) < 2)) { msg = "<kbd>F</kbd> Up the stairs to the street"; if ((f || onStairs) && st.ent) { this.goUp(st, player, rig, ensurePhysics); this.setPrompt(""); return true; } }
      else if (t) {
        const own = byLine[st.line], term = own[t.dir > 0 ? own.length - 1 : 0]; msg = `<kbd>F</kbd> Board towards ${term.name}`; let car = 0, door = 0, bd = 1e9; for (let k = 0; k < CARS; k++) for (const d of DOORS) { const dv = Math.abs(this.doorV(t, k, d) - v); if (dv < bd) { bd = dv; car = k; door = k === CARS - 1 ? -d : d; } }
        if (f || (Math.abs(u) > PLAT_W - 0.12 && bd < 0.6 && t.dir === -side)) { this.seat = { car, x: -0.74, z: door + 0.22 }; this.riding = t; const at = this.carFrame(t, car), c = Math.cos(at.yaw), s = Math.sin(at.yaw), P = (x: number, z: number) => new THREE.Vector3(at.x + x * c + z * s, LINES[st.line].y + FLOOR, at.z - x * s + z * c); this.rideHeading = this.carYaw = at.yaw; this.walk([p.clone(), P(1.95, door + 0.22), P(0.5, door + 0.22), P(this.seat.x, this.seat.z)], false, false, () => { this.underground = null; rig.yaw = at.yaw + (door > 0 !== (car === CARS - 1) ? 0.3 : Math.PI + 0.3); rig.pitch = -0.02; }); this.setPrompt(""); return true; }
      } else { const w = Math.min(this.wait(st, 1), this.wait(st, -1)); msg = `${LINES[st.line].name} · ${st.name} · ${w < 12 ? "a train is coming" : "next train in a moment"}`; }
      if (Math.abs(u) > HALL_W + 1 || Math.abs(v) > HALL_L / 2 + 2 || p.y < LINES[st.line].y - 3) { const b = this.S(st, 1, 0.05, 0); player.spawn(b.x, b.z, b.y); }
      else if (p.y < LINES[st.line].y + 0.8 && Math.abs(u) > PLAT_W) for (const q of this.trains) if (q.line === st.line && q.dir === -side && q.v > 1) { const d = this.uv(st, this.carFrame(q, 0).x, this.carFrame(q, 0).z).v * q.dir, w = v * q.dir; if (w - d < 11 && w > d - CARS * CAR_LEN) { const b = this.S(st, side * 1.6, 0.05, v); player.spawn(b.x, b.z, b.y); player.hurt?.(35); break; } } // pulled back on to the platform, bruised
    } else for (const st of stations) {
      const e = st.ent; if (!e || Math.hypot(p.x - e.x, p.z - e.z) > 7.5) continue; const c = Math.cos(e.rot), s = Math.sin(e.rot), lu = (p.x - e.x) * c - (p.z - e.z) * s, lv = (p.x - e.x) * s + (p.z - e.z) * c;
      msg = `<kbd>F</kbd> Down to the Metro · ${st.name} <span class="ln" style="background:#${LINES[st.line].color.toString(16).padStart(6, "0")}">${LINES[st.line].name}</span>`;
      if (f || (Math.abs(lu) < 2 && lv < STAIR_V0 + 0.3 && lv > STAIR_V0 - 1.2)) { this.goDown(st, player, rig, ensurePhysics); this.setPrompt(""); return true; } break;
    }
    this.setPrompt(msg); return false;
  }
  /** where along the platform a door stands */
  private doorV(t: Train, k: number, d: number) { return t.dir * ((CARS * CAR_LEN) / 2 - (k + 0.5) * CAR_LEN + d); }
  private street(cam: THREE.Vector3) {
    for (const st of stations) { const e = st.ent!, d = Math.max(Math.abs(e.x - cam.x), Math.abs(e.z - cam.z)); let o = this.ents.get(st); if (!o) { if (d > 170) continue; o = new Entrance(st.name, LINES[st.line].color, st.line * 31 + st.idx * 7 + 3, (u, v) => heightAt(e.x + u * Math.cos(e.rot) + v * Math.sin(e.rot), e.z - u * Math.sin(e.rot) + v * Math.cos(e.rot)) - e.y); o.root.position.set(e.x, e.y, e.z); o.root.rotation.y = e.rot; this.scene.add(o.root); this.ents.set(st, o); return; } if (o.root.visible !== d < 190) o.root.visible = d < 190; }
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
