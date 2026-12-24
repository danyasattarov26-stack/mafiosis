// Suburban trains between towns: a platform with a canopy and name boards beside the real tracks at six
// stations (Cais do Sodré, Santa Apolónia, Oriente, Sintra, Cascais, Barreiro). Walk onto the platform, buy a
// ticket, and a short cutscene plays: doors beep, the train pulls out past the camera, a title card, then it
// rolls into the other station and you step off. No ride in between: the trip is the cutscene.
import * as THREE from "three";
import { Builder } from "./monuments";
import { addStaticBox } from "./chunks";
import { allBuildings, reserve } from "./cityGen";
import { heightAt } from "./heightmap";
import { data } from "./data";
import { sfx } from "../game/audio";

export interface Station { name: string; x: number; z: number; y: number; tx: number; tz: number; side: number; px: number; pz: number }

// real stations (lat, lon) → snapped onto the nearest baked rail line
const M_LAT = 111011.5, M_LON = 86907.6;
const REAL: [string, number, number][] = [
  ["Cais do Sodré", 38.7059, -9.1446], ["Santa Apolónia", 38.7139, -9.1225], ["Oriente", 38.7678, -9.0990],
  ["Sintra", 38.7983, -9.3866], ["Cascais", 38.7004, -9.4185], ["Barreiro", 38.6566, -9.0796], ["Setúbal", 38.5310, -8.8846], ["Torres Vedras", 39.0897, -9.2627],
];
const PLAT_L = 90, PLAT_W = 4, PLAT_H = 0.32, OFF = 3.8; // platform centre this far from the track centre
const CAR_L = 22, CARS = 3;

/** the train: three cars, white with a green band, nose at local +z, built once */
function trainMesh() {
  const B = new Builder();
  const WHITE = 0xeeeeea, BAND = 0x1f8a4c, GLASS = 0x1b2530, ROOF = 0x9ba1a6, DARK = 0x2a2c30, YEL = 0xf2c430;
  for (let c = 0; c < CARS; c++) {
    const z0 = -c * (CAR_L + 0.6);
    B.box(0, 2.25, z0, 1.45, 1.55, CAR_L / 2, 0, 0, WHITE);
    B.box(0, 2.7, z0, 1.47, 0.42, CAR_L / 2 - 0.4, 0, 0, GLASS);           // window band
    B.box(0, 1.25, z0, 1.47, 0.22, CAR_L / 2, 0, 0, BAND);                 // livery stripe
    B.box(0, 3.85, z0, 1.3, 0.12, CAR_L / 2 - 0.2, 0, 0, ROOF);
    B.box(0, 0.55, z0, 1.2, 0.3, CAR_L / 2 - 1, 0, 0, DARK);               // underframe
    for (const bz of [-CAR_L / 2 + 3, CAR_L / 2 - 3]) B.box(0, 0.45, z0 + bz, 1.1, 0.4, 1.4, 0, 0, DARK); // bogies
    for (const dz of [-6.5, 0, 6.5]) for (const s of [-1, 1]) B.box(s * 1.48, 2.0, z0 + dz, 0.03, 1.25, 0.7, 0, 0, 0x5d6b62); // doors
    if (c === 0 || c === CARS - 1) {
      // cab: yellow nose, raked windscreen, headlights
      const e = c === 0 ? 1 : -1, zf = z0 + e * (CAR_L / 2);
      B.box(0, 1.9, zf + e * 0.6, 1.42, 1.2, 0.6, 0, 0, YEL);
      B.box(0, 3.05, zf + e * 0.35, 1.3, 0.55, 0.45, 0, e * 0.45, GLASS);
      for (const s of [-1, 1]) B.box(s * 0.9, 1.35, zf + e * 1.22, 0.22, 0.12, 0.04, 0, 0, 0xfff6d0);
    }
    if (c === 1) { B.beam(0, 3.95, z0 - 2, 0, 4.9, z0 + 0.5, 0.06, DARK); B.box(0, 4.95, z0 + 0.6, 0.9, 0.04, 0.15, 0, 0, DARK); } // pantograph
  }
  const m = B.mesh();
  m.matrixAutoUpdate = true;
  return m;
}

function board(text: string, w: number, h: number) {
  const c = document.createElement("canvas"); c.width = 512; c.height = Math.round((512 * h) / w);
  const g = c.getContext("2d")!;
  g.fillStyle = "#123a5c"; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = "#fff"; g.font = `700 ${Math.round(c.height * 0.55)}px "Space Grotesk", sans-serif`; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(text, c.width / 2, c.height / 2 + 2, c.width - 20);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, side: THREE.DoubleSide }));
}

/** find the platforms and keep the city off them: run before the city is populated */
export function planTrains() {
  PLANNED.length = 0;
  const rails = data.world.rails;
  for (const [name, lat, lon] of REAL) {
    const gx = (lon + 9.16) * M_LON, gz = (38.735 - lat) * M_LAT;
    // nearest rail segment
    let best = Infinity, sx = 0, sz = 0, tx = 0, tz = 1;
    for (const r of rails) for (let i = 0; i + 1 < r.pts.length; i++) {
      const [ax, az] = r.pts[i], [bx, bz] = r.pts[i + 1], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
      if (l2 < 1) continue;
      const u = Math.max(0, Math.min(1, ((gx - ax) * dx + (gz - az) * dz) / l2)), px = ax + dx * u, pz = az + dz * u;
      const d = Math.hypot(px - gx, pz - gz);
      if (d < best) { best = d; sx = px; sz = pz; const l = Math.sqrt(l2); tx = dx / l; tz = dz / l; }
    }
    if (best > 700) { sx = gx; sz = gz; }
    const nx = -tz, nz = tx, rot = Math.atan2(tx, tz);
    // the platform on whichever side has fewer buildings in the way; then clear the tracks and platform of them
    // (real stations often have their roof or hall mapped as a box right over the rails)
    const inWay = (b: { x: number; z: number; w: number; d: number }, sd: number) => {
      const dx = b.x - sx, dz = b.z - sz, u = dx * tx + dz * tz, v = (dx * nx + dz * nz) * sd, r = Math.min(b.w, b.d) / 2;
      return Math.abs(u) < PLAT_L / 2 + 10 + r && v > -3 - r && v < OFF + PLAT_W / 2 + 2 + r;
    };
    const count = (sd: number) => allBuildings.reduce((n, b) => n + (Math.abs(b.x - sx) < 160 && Math.abs(b.z - sz) < 160 && inWay(b, sd) ? 1 : 0), 0);
    const side = count(1) <= count(-1) ? 1 : -1;
    for (let i = allBuildings.length - 1; i >= 0; i--) { const b = allBuildings[i]; if (Math.abs(b.x - sx) < 160 && Math.abs(b.z - sz) < 160 && inWay(b, side)) allBuildings.splice(i, 1); }
    const px = sx + nx * OFF * side, pz = sz + nz * OFF * side, y = Math.max(heightAt(px, pz), heightAt(sx, sz), 0.5);
    reserve(px, pz, PLAT_W + 1, PLAT_L, rot);
    PLANNED.push({ name, x: sx, z: sz, y, tx, tz, side, px, pz });
  }
}
const PLANNED: Station[] = [];

type Phase = "none" | "depart" | "card" | "arrive";

export class Trains {
  stations: Station[] = [];
  private train = trainMesh();
  private menu: HTMLDivElement;
  private fade: HTMLDivElement;
  phase: Phase = "none";
  private t = 0;
  private from: Station | null = null;
  private to: Station | null = null;
  /** camera for the cutscene: [px, py, pz, tx, ty, tz] */
  cam: number[] | null = null;
  menuOpen = false;
  /** cutscene time scale (tests) */
  speed = 1;
  onBuy: (to: Station, price: number) => boolean = () => false;
  onTeleport: (s: Station) => void = () => {};

  constructor(private scene: THREE.Scene) {
    this.train.visible = false;
    scene.add(this.train);
    const B = new Builder(), boards: THREE.Object3D[] = [];
    this.stations = PLANNED.slice();
    for (const st of this.stations) {
      const { name, x: sx, z: sz, tx, tz, side, px, pz, y } = st, nx = -tz, nz = tx, rot = Math.atan2(tx, tz);
      void sx; void sz;
      // platform, yellow safety line, canopy on posts, benches, ticket machine
      B.box(px, y + PLAT_H / 2 - 0.5, pz, PLAT_W / 2, PLAT_H / 2 + 0.5, PLAT_L / 2, rot, 0, 0xcfc8ba);
      const ex = px - nx * side * (PLAT_W / 2 - 0.3), ez = pz - nz * side * (PLAT_W / 2 - 0.3);
      B.box(ex, y + PLAT_H + 0.005, ez, 0.15, 0.01, PLAT_L / 2, rot, 0, 0xf2c430);
      addStaticBox({ x: px, y: y + PLAT_H / 2 - 0.5, z: pz, hx: PLAT_W / 2, hy: PLAT_H / 2 + 0.5, hz: PLAT_L / 2, rot });
      for (let k = -2; k <= 2; k++) {
        const qx = px + tx * k * 9 + nx * side * 0.8, qz = pz + tz * k * 9 + nz * side * 0.8;
        B.box(qx, y + PLAT_H + 1.6, qz, 0.09, 1.6, 0.09, rot, 0, 0x6b7378);
      }
      B.box(px + nx * side * 0.2, y + PLAT_H + 3.3, pz, 2.6, 0.1, 21, rot, 0, 0x7d878d);
      for (const k of [-1.5, 1.5]) B.box(px + tx * k * 9 + nx * side * 1.3, y + PLAT_H + 0.25, pz + tz * k * 9 + nz * side * 1.3, 0.25, 0.25, 1.1, rot, 0, 0x8a5a33);
      const mx = px + tx * 4 + nx * side * 1.5, mz = pz + tz * 4 + nz * side * 1.5;
      B.box(mx, y + PLAT_H + 0.85, mz, 0.4, 0.85, 0.3, rot, 0, 0x1f6fb5);
      for (const k of [-1, 1]) {
        const b = board(name.toUpperCase(), 5, 0.8);
        b.position.set(px + tx * k * 12 + nx * side * 0.2, y + PLAT_H + 2.75, pz + tz * k * 12 + nz * side * 0.2);
        b.rotation.y = rot + Math.PI / 2;
        boards.push(b);
      }
    }
    scene.add(B.mesh(), ...boards);

    const ui = document.getElementById("ui")!;
    this.menu = document.createElement("div"); this.menu.className = "hud-time hud-spawn"; this.menu.style.display = "none";
    ui.append(this.menu);
    this.fade = document.createElement("div");
    this.fade.style.cssText = "position:absolute;inset:0;background:#000;opacity:0;pointer-events:none;display:grid;place-items:center;color:#fff;transition:opacity .6s;z-index:5;text-align:center";
    ui.append(this.fade);
    (window as any).__trains = this;
  }

  /** the station whose platform you're standing on */
  at(x: number, z: number) {
    for (const s of this.stations) {
      const dx = x - s.px, dz = z - s.pz, u = dx * s.tx + dz * s.tz, v = dx * -s.tz + dz * s.tx;
      if (Math.abs(u) < PLAT_L / 2 && Math.abs(v) < PLAT_W / 2 + 1.5) return s;
    }
    return null;
  }

  blips() { return this.stations.map((s) => ({ x: s.px, z: s.pz })); }

  price(a: Station, b: Station) { return Math.round((1.5 + Math.hypot(a.x - b.x, a.z - b.z) / 8000) * 20) / 20; }

  openMenu(from: Station, money: number) {
    this.menuOpen = true;
    this.menu.innerHTML = `<div class="tm-head"><b>COMBOIOS</b><span>${from.name}</span></div><div class="tm-row"></div><div class="tm-foot">Pick a destination · <kbd>F</kbd> close</div>`;
    const row = this.menu.querySelector(".tm-row")!;
    for (const s of this.stations) {
      if (s === from) continue;
      const p = this.price(from, s), b = document.createElement("button");
      b.innerHTML = `${s.name} · €${p.toFixed(2)}`;
      if (p > money) b.style.opacity = "0.45";
      b.onclick = () => { if (this.onBuy(s, p)) { this.closeMenu(); this.start(from, s); } };
      row.append(b);
    }
    this.menu.style.display = "";
    if (document.pointerLockElement) document.exitPointerLock();
  }
  closeMenu() { this.menuOpen = false; this.menu.style.display = "none"; }

  private start(a: Station, b: Station) {
    this.from = a; this.to = b; this.phase = "depart"; this.t = 0;
    this.train.visible = true;
    sfx.bell(a.x, a.z);
  }

  /** place the train with its nose `s` metres along the track from the platform centre */
  private place(st: Station, s: number, dir: number) {
    const tx = st.tx * dir, tz = st.tz * dir, x = st.x + tx * s, z = st.z + tz * s;
    this.train.position.set(x, Math.max(heightAt(x, z), st.y - 0.4) + 0.05, z);
    this.train.rotation.set(0, Math.atan2(tx, tz), 0);
  }

  /** run the cutscene; returns the player's spot while it plays (on the platform), or null when done */
  update(dt: number): { x: number; y: number; z: number; facing: number } | null {
    if (this.phase === "none") { this.cam = null; return null; }
    dt *= this.speed;
    this.t += dt;
    const a = this.from!, b = this.to!, nose = CAR_L / 2 + 1.2;
    if (this.phase === "depart") {
      // stands at the platform, doors beep, then pulls out past a camera at the platform's far end
      const go = Math.max(0, this.t - 1.6), s = nose + 0.5 * 4.2 * go * go;
      this.place(a, s, 1);
      const cx = a.px + a.tx * (PLAT_L / 2 - 4) + -a.tz * a.side * 1.2, cz = a.pz + a.tz * (PLAT_L / 2 - 4) + a.tx * a.side * 1.2;
      const p = this.train.position, back = s - (CAR_L + 0.6) * CARS * 0.5;
      const lx = a.x + a.tx * Math.min(back + 10, s), lz = a.z + a.tz * Math.min(back + 10, s);
      this.cam = [cx, a.y + 2.2, cz, lx, p.y + 2, lz];
      if (this.t > 1.5 && this.t - dt <= 1.5) sfx.horn(a.x, a.z);
      if (this.t > 6.2) { this.phase = "card"; this.t = 0; this.title(b); }
      return { x: a.px, y: a.y + PLAT_H, z: a.pz, facing: Math.atan2(a.tx, a.tz) };
    }
    if (this.phase === "card") {
      if (this.t > 0.7 && this.t - dt <= 0.7) this.onTeleport(b);
      if (this.t > 2.6) { this.phase = "arrive"; this.t = 0; this.fade.style.opacity = "0"; }
      this.place(b, 400, -1);
      this.cam = [b.px, b.y + 2.2, b.pz, b.x, b.y + 2, b.z];
      return { x: b.px, y: b.y + PLAT_H, z: b.pz, facing: 0 };
    }
    // arrive: rolls in along the track and stops at the platform
    const T = 5.5, k = Math.min(1, this.t / T), s = -nose + (1 - k) * (1 - k) * 160;
    this.place(b, -s, -1);
    const end = -(PLAT_L / 2 - 6), cx = b.px + b.tx * end + -b.tz * b.side * 1.4, cz = b.pz + b.tz * end + b.tx * b.side * 1.4;
    const p = this.train.position;
    this.cam = [cx, b.y + 2.4, cz, p.x, p.y + 2, p.z];
    if (this.t > 0.3 && this.t - dt <= 0.3) sfx.horn(b.x, b.z);
    if (this.t > T + 0.8) {
      this.phase = "none"; this.cam = null; this.train.visible = false;
      const ox = b.px + -b.tz * b.side * 0.6, oz = b.pz + b.tx * b.side * 0.6;
      return { x: ox, y: b.y + PLAT_H, z: oz, facing: Math.atan2(-b.tz * b.side, b.tx * b.side) };
    }
    return { x: b.px + -b.tz * b.side * 0.6, y: b.y + PLAT_H, z: b.pz + b.tx * b.side * 0.6, facing: 0 };
  }

  get active() { return this.phase !== "none"; }

  private title(b: Station) {
    this.fade.innerHTML = `<div><div style="font:600 14px 'Space Grotesk',sans-serif;letter-spacing:4px;opacity:.7">PRÓXIMA PARAGEM</div>
      <div style="font:italic 700 54px 'Playfair Display',Georgia,serif;margin-top:6px">${b.name}</div>
      <div style="width:220px;height:3px;margin:16px auto 0;background:linear-gradient(90deg,#1f8a4c,#f2c430);animation:trainbar 2s linear"></div></div>
      <style>@keyframes trainbar{from{width:0}to{width:220px}}</style>`;
    this.fade.style.opacity = "1";
  }
}
