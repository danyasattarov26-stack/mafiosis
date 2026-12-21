// Flights to the islands. At Lisbon, gate 7's jet bridge slopes down into a parked airliner: walk into the
// cabin and a card asks where to (Madeira or the Azores). Then a cutscene: the jet rolls and lifts off,
// a title card while the island streams in, and it lands on the island's real runway. Each island airport
// has an open-sided hall with a flights desk to fly back (or on to the other island).
import * as THREE from "three";
import { R, world, groups, G_STATIC } from "../core/physics";
import { instance, fitObject } from "../core/assets";
import { Builder } from "./monuments";
import { addStaticBox } from "./chunks";
import { heightAt } from "./heightmap";
import { AIRPORT } from "./layout";
import { TERMINAL, BOARD_GATE } from "./terminal";
import type { Islands } from "./islands";

type Place = "lisbon" | "madeira" | "azores";
const NAMES: Record<Place, string> = { lisbon: "Lisboa", madeira: "Madeira · Funchal", azores: "Açores · Ponta Delgada" };
const PRICE = (a: Place, b: Place) => (a === "lisbon" || b === "lisbon" ? (a === "azores" || b === "azores" ? 140 : 120) : 90);
const PLANE_LEN = 40;
const _r = new THREE.Raycaster(), _v = new THREE.Vector3();

interface Runway { x: number; z: number; dx: number; dz: number; len: number; y: number }

export class Flights {
  menuOpen = false;
  cam: number[] | null = null;
  phase: "none" | "card1" | "takeoff" | "card2" | "land" = "none";
  speed = 1;
  onBuy: (price: number) => boolean = () => false;
  onTeleport: (x: number, z: number) => void = () => {};
  private t = 0;
  private from: Place = "lisbon";
  private to: Place = "lisbon";
  private ready = false;
  private menu: HTMLDivElement;
  private fade: HTMLDivElement;
  private jet = new THREE.Group();
  /** cabin box (hall coordinates u, v and floor height) */
  private cabin = { u0: 0, u1: 0, v0: 0, v1: 0, y: 0 };
  private desks: { key: Place; x: number; z: number; y: number }[] = [];
  private halls = new Set<string>();

  constructor(private scene: THREE.Scene, private islands: Islands) {
    const ui = document.getElementById("ui")!;
    this.menu = document.createElement("div"); this.menu.className = "hud-time hud-spawn"; this.menu.style.display = "none";
    ui.append(this.menu);
    this.fade = document.createElement("div");
    this.fade.style.cssText = "position:absolute;inset:0;background:#000;opacity:0;pointer-events:none;display:grid;place-items:center;color:#fff;transition:opacity .6s;z-index:5;text-align:center";
    ui.append(this.fade);
    const m = instance("airliner");
    if (m) { fitObject(m, PLANE_LEN, "length"); this.jet.add(m); }
    this.jet.visible = false;
    scene.add(this.jet);
    this.buildGate();
    (window as any).__flights = this; (window as any).__terminal = TERMINAL;
  }

  // ---------------------------------------------------------------- Lisbon: gate 7, sloping bridge, plane, cabin
  private buildGate() {
    const { wx, wz, floor: FY, hv: HV, T, gates } = TERMINAL;
    const g = gates[BOARD_GATE], YAW = TERMINAL.yaw;
    // the parked plane: nose towards -u, fuselage parallel to the hall, door at u = g
    const vc = -HV - 26 - 2.3, uc = g - 7 + PLANE_LEN / 2;
    const ground = Math.min(heightAt(wx(uc, vc), wz(uc, vc)), heightAt(wx(g, vc), wz(g, vc)));
    const plane = new THREE.Group();
    const m = instance("airliner");
    let centre = 3.4; // fuselage centre above the wheels, measured below when the model is there
    if (m) {
      fitObject(m, PLANE_LEN, "length");
      plane.add(m); plane.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(m);
      // vertical rays through the fuselage ahead of the wing: top and belly
      const meshes: THREE.Object3D[] = []; m.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o); });
      const zf = box.max.z - PLANE_LEN * 0.18;
      _r.set(_v.set(0, box.max.y + 5, zf), new THREE.Vector3(0, -1, 0));
      const top = _r.intersectObjects(meshes, false)[0]?.point.y;
      _r.set(_v.set(0, box.min.y - 5, zf), new THREE.Vector3(0, 1, 0));
      const bot = _r.intersectObjects(meshes, false)[0]?.point.y;
      if (top !== undefined && bot !== undefined) centre = (top + bot) / 2 - box.min.y;
      m.position.y -= box.min.y;
    }
    plane.position.set(wx(uc, vc), ground, wz(uc, vc));
    plane.rotation.y = Math.atan2(-T.x, -T.z);
    this.scene.add(plane);
    const yC = ground + centre - 0.85; // cabin floor
    const B = new Builder();
    const box = (u: number, v: number, y: number, hu: number, hv: number, hy: number, color: number, solid = true) => {
      const x = wx(u, v), z = wz(u, v);
      B.box(x, y + hy, z, hv, hy, hu, YAW, 0, color);
      if (solid) addStaticBox({ x, y: y + hy, z, hx: hv, hy, hz: hu, rot: YAW });
    };
    // the bridge: from the hall floor down (or up) to the cabin door, a pitched tube
    const v0 = -HV, v1 = vc + 1.75, len = v0 - v1, rise = FY - yC, ang = Math.atan2(rise, len), hl = Math.hypot(len, rise) / 2;
    const midV = (v0 + v1) / 2, midY = (FY + yC) / 2;
    const tube = (dy: number, hx: number, hy: number, side: number, color: number, solid = true) => {
      const u = g + side, x = wx(u, midV), z = wz(u, midV);
      B.box(x, midY + dy, z, hx, hy, hl, YAW + Math.PI / 2, ang, color);
      if (solid) addStaticBox({ x, y: midY + dy, z, hx, hy, hz: hl, rot: YAW + Math.PI / 2, pitch: ang });
    };
    tube(-0.25, 1.7, 0.25, 0, 0x5b6066);
    tube(1.4, 0.1, 1.4, -1.7, 0xb8bcc2); tube(1.4, 0.1, 1.4, 1.7, 0xb8bcc2);
    tube(2.8, 1.8, 0.12, 0, 0xb8bcc2);
    const legY = midY - heightAt(wx(g, v1 + 4), wz(g, v1 + 4));
    box(g, v1 + 4, midY - legY, 0.3, 0.3, legY / 2 - 0.3, 0x2a2d31, false);
    // the cabin: floor, walls with the door gap at u = g, ceiling, bins, seats 3+3
    const u0 = g - 3, u1 = g + 22, hw = 1.75;
    this.cabin = { u0, u1, v0: vc - hw, v1: vc + hw, y: yC };
    box((u0 + u1) / 2, vc, yC - 0.2, (u1 - u0) / 2, hw, 0.1, 0x4a4f5a);
    box((u0 + u1) / 2, vc, yC + 2.15, (u1 - u0) / 2, hw, 0.06, 0xf0f0ec);
    box((u0 + u1) / 2, vc - hw, yC, (u1 - u0) / 2, 0.06, 1.15, 0xe9e9e4);
    box((g - 0.7 + u0) / 2, vc + hw, yC, (g - 0.7 - u0) / 2, 0.06, 1.15, 0xe9e9e4);
    box((g + 0.7 + u1) / 2, vc + hw, yC, (u1 - g - 0.7) / 2, 0.06, 1.15, 0xe9e9e4);
    box(u0, vc, yC, 0.06, hw, 1.15, 0xd8d8d2); box(u1, vc, yC, 0.06, hw, 1.15, 0xd8d8d2);
    for (const s of [-1, 1]) {
      box((u0 + u1) / 2, vc + s * (hw - 0.3), yC + 1.65, (u1 - u0) / 2 - 0.2, 0.3, 0.22, 0xdcdcd6, false); // overhead bins
      for (let u = g + 3; u < u1 - 1; u += 2) box(u, vc + s * (hw - 0.02), yC + 1.0, 0.25, 0.03, 0.18, 0x87a9c6, false); // windows
    }
    for (let u = g + 2.5; u < u1 - 1; u += 0.85) for (const s of [-1, 1]) for (let k = 0; k < 3; k++) {
      const v = vc + s * (0.55 + k * 0.42);
      box(u, v, yC, 0.22, 0.2, 0.22, 0x1d3c6e, false);
      box(u + 0.2, v, yC + 0.44, 0.05, 0.2, 0.36, 0x1d3c6e, false);
    }
    box(g + 1.2, vc - hw + 0.5, yC, 0.5, 0.45, 0.5, 0xc9c9c2, false); // galley
    this.scene.add(B.mesh());
  }
  /** inside the parked plane at gate 7 */
  inCabin(x: number, z: number, y: number) {
    const { wx, wz } = TERMINAL, c = this.cabin;
    const ox = wx(0, 0), oz = wz(0, 0), dx = x - ox, dz = z - oz;
    const u = dx * TERMINAL.T.x + dz * TERMINAL.T.z, v = dx * TERMINAL.S.x + dz * TERMINAL.S.z;
    return u > c.u0 && u < c.u1 && v > c.v0 && v < c.v1 && Math.abs(y - c.y) < 2;
  }
  /** the flights desk at an island airport you're standing at */
  deskAt(x: number, z: number) { return this.desks.find((d) => Math.hypot(d.x - x, d.z - z) < 4) ?? null; }
  blips() { return this.desks.map((d) => ({ x: d.x, z: d.z })); }

  // ---------------------------------------------------------------- island airports
  private runway(p: Place): Runway {
    if (p === "lisbon") {
      const dx = (AIRPORT.b.x - AIRPORT.a.x) / AIRPORT.len, dz = (AIRPORT.b.z - AIRPORT.a.z) / AIRPORT.len;
      return { x: AIRPORT.a.x, z: AIRPORT.a.z, dx, dz, len: AIRPORT.len, y: Math.max(heightAt(AIRPORT.a.x, AIRPORT.a.z), heightAt(AIRPORT.b.x, AIRPORT.b.z)) };
    }
    const m = this.islands.meta.find((i) => i.key === p)!;
    // yaw here is the runway's compass heading: x east, z south
    const dx = Math.sin(m.airport.yaw), dz = -Math.cos(m.airport.yaw), len = p === "madeira" ? 2600 : 2300;
    const x = m.airport.x - dx * len / 2, z = m.airport.z - dz * len / 2;
    let y = 0; for (let s = 0; s <= len; s += 100) y = Math.max(y, heightAt(x + dx * s, z + dz * s));
    return { x, z, dx, dz, len, y };
  }
  /** the island's runway strip and arrivals hall, once its terrain is in */
  ensureHall(p: string) { this.buildHall(p as Place); }
  private buildHall(p: Place) {
    if (p === "lisbon" || this.halls.has(p)) return;
    this.halls.add(p);
    const r = this.runway(p), B = new Builder(), yaw = Math.atan2(r.dx, r.dz);
    // the hall goes on the landward side
    const mx = r.x + r.dx * r.len / 2, mz = r.z + r.dz * r.len / 2, side = heightAt(mx - r.dz * 150, mz + r.dx * 150) >= heightAt(mx + r.dz * 150, mz - r.dx * 150) ? 1 : -1;
    const nx = -r.dz * side, nz = r.dx * side;
    // runway on piers where the ground drops away (Madeira's famous one), white centre line
    for (let s = 0; s < r.len; s += 50) {
      const x = r.x + r.dx * (s + 25), z = r.z + r.dz * (s + 25);
      B.box(x, r.y + 0.1, z, 25, 0.4, 25.5, yaw, 0, 0x3b3d40);
      if (s % 100 === 0) B.box(x, r.y + 0.52, z, 0.5, 0.02, 12, yaw, 0, 0xf2f2ee);
      const gnd = heightAt(x, z);
      if (gnd < r.y - 3) for (const o of [-18, 0, 18]) B.box(x + nx * o, (r.y + gnd) / 2 - 1, z + nz * o, 1.2, (r.y - gnd) / 2, 1.2, yaw, 0, 0xb9b4a8);
    }
    const ground = world.createCollider(R.ColliderDesc.cuboid(25, 0.4, r.len / 2).setTranslation(r.x + r.dx * r.len / 2, r.y + 0.1, r.z + r.dz * r.len / 2)
      .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }).setCollisionGroups(groups(G_STATIC, 0xffff)));
    void ground;
    // the hall: an apron and a long roof on columns beside the middle of the runway, a desk in the shade
    const hx = r.x + r.dx * r.len * 0.5 + nx * 110, hz = r.z + r.dz * r.len * 0.5 + nz * 110, hy = r.y;
    B.box(hx - nx * 40, hy + 0.1, hz - nz * 40, 60, 0.4, 70, yaw, 0, 0x55585c);
    world.createCollider(R.ColliderDesc.cuboid(60, 0.4, 70).setTranslation(hx - nx * 40, hy + 0.1, hz - nz * 40)
      .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }).setCollisionGroups(groups(G_STATIC, 0xffff)));
    B.box(hx, hy + 0.5, hz, 14, 0.25, 40, yaw, 0, 0xd9d4ca);
    B.box(hx, hy + 8.6, hz, 16, 0.4, 42, yaw, 0, 0xf4f4f0);
    for (let k = -36; k <= 36; k += 12) for (const o of [-12, 12]) B.box(hx + nx * o + r.dx * k, hy + 4.6, hz + nz * o + r.dz * k, 0.35, 4, 0.35, yaw, 0, 0xf4f4f0);
    const dxk = hx + nx * 4, dzk = hz + nz * 4;
    B.box(dxk, hy + 1.3, dzk, 0.6, 0.55, 2.5, yaw, 0, 0xa0703f);
    B.box(dxk, hy + 3.2, dzk, 0.1, 0.5, 2.4, yaw, 0, 0x1f6fb5);
    this.scene.add(B.mesh());
    this.desks.push({ key: p, x: dxk - nx * 1.4, z: dzk - nz * 1.4, y: hy + 0.75 });
  }
  /** where you stand after landing */
  private arrival(p: Place) {
    if (p === "lisbon") { const { wx, wz, floor } = TERMINAL; return { x: wx(-8, 12), z: wz(-8, 12), y: floor + 0.1 }; }
    const d = this.desks.find((k) => k.key === p)!;
    return { x: d.x, z: d.z, y: d.y };
  }

  // ---------------------------------------------------------------- the menu and the cutscene
  openMenu(from: Place, money: number) {
    this.menuOpen = true; this.from = from;
    this.menu.innerHTML = `<div class="tm-head"><b>VOOS</b><span>${from === "lisbon" ? "Lisboa · Porta 7" : NAMES[from]}</span></div><div class="tm-row"></div><div class="tm-foot">Para onde? · <kbd>F</kbd> close</div>`;
    const row = this.menu.querySelector(".tm-row")!;
    for (const to of ["madeira", "azores", "lisbon"] as Place[]) {
      if (to === from) continue;
      const p = PRICE(from, to), b = document.createElement("button");
      b.innerHTML = `✈ ${NAMES[to]} · €${p}`;
      if (p > money) b.style.opacity = "0.45";
      b.onclick = () => { if (this.onBuy(p)) { this.closeMenu(); this.start(from, to); } };
      row.append(b);
    }
    this.menu.style.display = "";
    if (document.pointerLockElement) document.exitPointerLock();
  }
  closeMenu() { this.menuOpen = false; this.menu.style.display = "none"; }
  get active() { return this.phase !== "none"; }

  private start(a: Place, b: Place) {
    this.from = a; this.to = b; this.phase = "card1"; this.t = 0; this.ready = b === "lisbon";
    this.card("EMBARQUE", `${NAMES[a]} → ${NAMES[b]}`);
    if (b !== "lisbon") void this.islands.load(b).then(() => { this.buildHall(b); this.ready = true; });
  }
  private card(top: string, big: string) {
    this.fade.innerHTML = `<div><div style="font:600 14px 'Space Grotesk',sans-serif;letter-spacing:4px;opacity:.7">${top}</div>
      <div style="font:italic 700 46px 'Playfair Display',Georgia,serif;margin-top:6px">${big}</div>
      <div style="width:220px;height:3px;margin:16px auto 0;background:linear-gradient(90deg,#1f6fb5,#f2c430);animation:trainbar 2s linear"></div></div>
      <style>@keyframes trainbar{from{width:0}to{width:220px}}</style>`;
    this.fade.style.opacity = "1";
  }
  /** a camera off the jet's wing and behind, swinging round slowly */
  private chase(r: Runway, t: number, h: number) {
    const p = this.jet.position, a = 0.9 + t * 0.12, side = -r.dz, sidez = r.dx;
    const back = Math.cos(a) * 55, off = Math.sin(a) * 45;
    return [p.x - r.dx * back + side * off, p.y + 7 + h * 0.15, p.z - r.dz * back + sidez * off, p.x + r.dx * 8, p.y + 2, p.z + r.dz * 8];
  }
  /** the jet at distance s along a runway (s < 0: on approach), height above the strip */
  private place(r: Runway, s: number, h: number, pitch: number) {
    this.jet.position.set(r.x + r.dx * s, r.y + 0.6 + h, r.z + r.dz * s);
    this.jet.rotation.set(0, 0, 0);
    this.jet.rotation.y = Math.atan2(r.dx, r.dz);
    this.jet.rotateX(-pitch);
  }

  /** run the cutscene; returns where to hold the (hidden) player, then the arrival spot once, when it ends */
  update(dt: number): { x: number; y: number; z: number; done: boolean } | null {
    if (this.phase === "none") { this.cam = null; return null; }
    dt *= this.speed; this.t += dt;
    if (this.phase === "card1") {
      if (this.t > 1.6) { this.phase = "takeoff"; this.t = 0; this.fade.style.opacity = "0"; this.jet.visible = true; }
      const a = this.arrival(this.from); return { ...a, done: false };
    }
    if (this.phase === "takeoff") {
      // rolls, rotates at ~75 m/s, climbs out past a camera beside the runway
      const r = this.runway(this.from), t = this.t, s = 300 + 0.5 * 9 * t * t;
      const air = Math.max(0, t - 4), h = air * air * 3.2, pitch = Math.min(0.22, air * 0.15);
      this.place(r, s, h, pitch);
      this.cam = this.chase(r, t, h);
      if (t > 7.5) { this.phase = "card2"; this.t = 0; this.card("A VOAR PARA", NAMES[this.to]); this.jet.visible = false; }
      return { ...this.arrival(this.from), done: false };
    }
    if (this.phase === "card2") {
      if (this.ready && this.t > 2.2) {
        const r = this.runway(this.to);
        this.onTeleport(r.x + r.dx * r.len * 0.3, r.z + r.dz * r.len * 0.3);
        this.phase = "land"; this.t = 0; this.fade.style.opacity = "0"; this.jet.visible = true;
      }
      const r = this.ready ? this.runway(this.to) : this.runway(this.from);
      this.cam = [r.x, r.y + 500, r.z, r.x + r.dx * 500, r.y, r.z + r.dz * 500];
      return { ...(this.ready && this.to !== "lisbon" ? this.arrival(this.to) : this.arrival(this.from === "lisbon" ? "lisbon" : this.from)), done: false };
    }
    // land: a 3° glide onto the threshold, flare, roll out
    const r = this.runway(this.to), T = 6.5, t = this.t;
    const k = Math.min(1, t / T), s = -1100 + 1100 * (1 - (1 - k) * (1 - k)) * 1.6;
    const h = Math.max(0, -s * 0.052 + (s < 0 ? 0 : 0)), pitch = s < 0 ? 0.08 : 0.03;
    this.place(r, s, h, pitch);
    this.cam = this.chase(r, t + 3, h);
    if (t > T + 0.8) {
      this.phase = "none"; this.cam = null; this.jet.visible = false;
      return { ...this.arrival(this.to), done: true };
    }
    return { ...this.arrival(this.to), done: false };
  }
  /** welcome text */
  get destName() { return NAMES[this.to]; }
}
