// The in-game HUD: rotating minimap with GPS route and blips, health/armour, money, wanted stars and clock,
// a speedometer panel for vehicles, district titles, a notification feed, the full-screen map (M) with
// click-to-set waypoints, and a controls card (F1).
import { mapCanvas, mx, mz, MAP_PX, MAP_PZ, route, districtLabels, shortName, drawTiles } from "./mapArt";
import { IS_TOUCH } from "../config";
import { WORLD_D, WORLD_W, WORLD_X0, WORLD_X1, WORLD_Z0, WORLD_Z1 } from "../config";
import { clamp } from "../core/math";

export interface VehicleStats { name: string; kmh: number; max: number; health?: number; extra?: string; }
export interface Blip { x: number; z: number; color: string; shape?: "dot" | "square" | "plane" | "m" | "tram" | "heli"; size?: number; label?: string;
  /** aircraft: heading (atan2(dx,dz)), a trail of x,z pairs and a radar tag for the big map */
  yaw?: number; trail?: number[]; tag?: string; }

const svgNS = "http://www.w3.org/2000/svg";
const el = (cls: string, html = "", tag = "div") => { const e = document.createElement(tag); e.className = cls; e.innerHTML = html; return e; };

export class Hud {
  root = el("hud");
  private mini: HTMLCanvasElement;
  /** draws the ground beyond the Lisbon box (islands.ts) into the rotated minimap; true if it did */
  drawOutside: ((g: CanvasRenderingContext2D, x: number, z: number, k: number) => boolean) | null = null;
  private mctx: CanvasRenderingContext2D;
  private hpBar: HTMLElement; private arBar: HTMLElement;
  private money: HTMLElement; private moneyShown = 0;
  private stars: HTMLElement[] = [];
  private clock: HTMLElement;
  private veh: HTMLElement; private vehName: HTMLElement; private vehSpeed: HTMLElement; private vehArc: SVGPathElement; private vehHp: HTMLElement; private vehExtra: HTMLElement;
  private district: HTMLElement; private districtT = 0; private lastDistrict = "";
  private feed: HTMLElement;
  private bigMap: HTMLElement; private bigCanvas: HTMLCanvasElement;
  private help: HTMLElement;
  mapOpen = false;
  waypoint: { x: number; z: number } | null = null;
  private path: { x: number; z: number }[] = [];
  private routeT = 0;
  private miniT = 0;
  // full map view
  private view = { cx: 0, cz: 0, zoom: 1 };
  zoomBy: (f: number) => void = () => {};
  private drag: { x: number; y: number; cx: number; cz: number; moved: boolean } | null = null;
  private lastPlayer = { x: 0, z: 0, heading: 0 };

  constructor() {
    const ui = document.getElementById("ui")!;
    // ---- minimap + bars (bottom left) ----
    const mm = el("hud-mini");
    this.mini = document.createElement("canvas");
    this.mini.width = this.mini.height = 440;
    this.mctx = this.mini.getContext("2d")!;
    mm.append(this.mini, el("hud-north", "N"));
    const bars = el("hud-bars");
    this.hpBar = el("hud-hp"); this.arBar = el("hud-ar");
    bars.append(el("hud-bar", "", "div"), el("hud-bar", "", "div"));
    (bars.children[0] as HTMLElement).append(this.hpBar);
    (bars.children[1] as HTMLElement).append(this.arBar);
    const left = el("hud-left"); left.append(mm, bars);
    // ---- top right: clock, money, wanted ----
    const tr = el("hud-tr");
    this.clock = el("hud-clock", "12:00");
    this.money = el("hud-money", "€0");
    const wanted = el("hud-wanted");
    for (let i = 0; i < 5; i++) { const s = el("hud-star", "★", "span"); this.stars.push(s); wanted.append(s); }
    tr.append(this.clock, this.money, wanted);
    // ---- vehicle panel (bottom right) ----
    this.veh = el("hud-veh");
    const svg = document.createElementNS(svgNS, "svg");
    svg.setAttribute("viewBox", "0 0 120 120");
    const track = document.createElementNS(svgNS, "path");
    const arcD = this.arcPath(1);
    track.setAttribute("d", arcD); track.setAttribute("class", "hud-arc-bg");
    this.vehArc = document.createElementNS(svgNS, "path");
    this.vehArc.setAttribute("class", "hud-arc");
    svg.append(track, this.vehArc);
    this.vehSpeed = el("hud-speed", "0");
    this.vehName = el("hud-vname");
    this.vehHp = el("hud-vhp-fill");
    const vhp = el("hud-vhp"); vhp.append(this.vehHp);
    this.vehExtra = el("hud-vextra");
    const dial = el("hud-dial"); dial.append(svg, this.vehSpeed, el("hud-unit", "km/h"));
    this.veh.append(dial, this.vehName, vhp, this.vehExtra);
    // ---- district title, notifications ----
    this.district = el("hud-district");
    this.feed = el("hud-feed");
    // ---- full map ----
    this.bigMap = el("hud-map interactive");
    this.bigCanvas = document.createElement("canvas");
    this.bigMap.append(this.bigCanvas, el("hud-map-legend", IS_TOUCH ? `<b>MAPA</b> · drag · pinch to zoom · tap: waypoint` : `<b>MAPA</b> · drag to pan · scroll to zoom · click to set a waypoint · right-click to clear · <kbd>M</kbd> close
      <div class="lg"><i style="background:#f2c14e"></i>motorway <i style="background:#c8412b"></i>bridge <i style="background:#e0a800"></i>tram 28 <i class="dot" style="background:#2f6fd0"></i>metro <i class="dot" style="background:#b34ad6"></i>waypoint</div>`));
    this.bindMap();
    // ---- controls card ----
    this.help = el("hud-help", `<h3>Controls</h3>
      <div><kbd>WASD</kbd> move / drive</div><div><kbd>Shift</kbd> sprint</div><div><kbd>Space</kbd> jump · handbrake</div>
      <div><kbd>F</kbd> enter / exit / steal</div><div><kbd>G</kbd> drive the tram</div><div><kbd>V</kbd> spawn the Faísca GT</div><div><kbd>B</kbd> spawn a motorbike</div><div><kbd>Tab</kbd> hold: weapon wheel</div><div><kbd>T</kbd> time of day</div><div><kbd>N</kbd> spawn menu</div><div><kbd>L</kbd> phone</div><div><kbd>H</kbd> horn · siren · bell</div>
      <div><kbd>Mouse</kbd> look</div><div><kbd>M</kbd> map</div><div><kbd>C</kbd> camera</div><div><kbd>F3</kbd> stats</div>
      <div><kbd>Right mouse</kbd> aim</div><div><kbd>Left mouse</kbd> fire / punch</div><div><kbd>R</kbd> reload</div><div><kbd>1–7</kbd> <kbd>Q</kbd>/<kbd>E</kbd> <kbd>wheel</kbd> weapons</div>
      <div>Walk through a shop door to go in</div><div></div>
      <p>Jets: <kbd>Shift</kbd>/<kbd>Ctrl</kbd> throttle, <kbd>W/S</kbd> pitch, <kbd>A/D</kbd> roll, <kbd>Q/E</kbd> rudder, <kbd>Space</kbd> air brake, <kbd>V</kbd> flaps, <kbd>G</kbd> landing gear</p>
      <p class="dim">Map: © OpenStreetMap contributors (ODbL) and Overture Maps Foundation. Elevation: Mapzen Terrain Tiles (SRTM, EU-DEM/Copernicus). People: Microsoft Rocketbox (MIT). Cars: Daniel Zhabotinsky (CC BY 4.0). Models and photographs from Patch's library, Poly Haven, Polyfork, Kenney and others. <a href="credits.html" target="_blank" rel="noopener" style="color:#ffb45c">Everyone, with licences</a></p>
      <p class="dim"><kbd>F1</kbd> to close</p>`);
    this.root.append(left, tr, this.veh, this.district, this.feed);
    this.vignette = el("hud-vignette");
    this.big = el("hud-bigtext"); this.big.style.display = "none";
    ui.append(this.vignette, this.root, this.bigMap, this.help, this.big);
    this.notify("Press <kbd>F1</kbd> for controls · <kbd>M</kbd> for the map", 7);
  }

  private arcPath(f: number) {
    // 240° gauge, from 150° to 390°
    const a0 = (150 * Math.PI) / 180, a1 = a0 + ((240 * Math.PI) / 180) * clamp(f, 0.0001, 1);
    const r = 50, cx = 60, cy = 60;
    const p = (a: number) => `${(cx + Math.cos(a) * r).toFixed(2)} ${(cy + Math.sin(a) * r).toFixed(2)}`;
    return `M ${p(a0)} A ${r} ${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${p(a1)}`;
  }

  set visible(v: boolean) { this.root.style.display = v ? "" : "none"; }

  notify(html: string, secs = 4) {
    const n = el("hud-note", html);
    this.feed.prepend(n);
    while (this.feed.children.length > 4) this.feed.lastElementChild!.remove();
    setTimeout(() => n.classList.add("out"), secs * 1000);
    setTimeout(() => n.remove(), secs * 1000 + 600);
  }

  showDistrict(name: string) {
    if (name === this.lastDistrict) return;
    const first = this.lastDistrict === "";
    this.lastDistrict = name;
    if (first || name === "Rio Tejo") return;
    this.district.textContent = name;
    this.district.classList.add("on");
    this.districtT = 3.2;
  }

  private vignette!: HTMLElement; private big!: HTMLElement;
  /** the big MORTO / PRESO title (empty to hide) */
  bigText(title: string, sub = "") {
    this.big.style.display = title ? "" : "none";
    this.big.innerHTML = title ? `${title}<small>${sub}</small>` : "";
  }

  toggleHelp() { this.help.classList.toggle("on"); }

  setWaypoint(x: number, z: number, quiet = false) { this.waypoint = { x, z }; this.routeT = 0; this.quiet = quiet; if (!quiet) this.notify("Waypoint set", 2); }
  private quiet = false;
  clearWaypoint() { this.waypoint = null; this.path = []; }

  /** per-frame update */
  update(dt: number, s: {
    x: number; z: number; heading: number; camYaw: number; speed: number; health: number; armour: number;
    money: number; wanted: number; searching?: boolean; hurt?: number; clock: string; district: string; vehicle: VehicleStats | null; blips: Blip[]; driving: boolean;
  }) {
    this.lastPlayer = { x: s.x, z: s.z, heading: s.heading };
    this.hpBar.style.width = `${clamp(s.health, 0, 100)}%`;
    this.hpBar.classList.toggle("low", s.health < 30);
    this.arBar.style.width = `${clamp(s.armour, 0, 100)}%`;
    this.moneyShown += (s.money - this.moneyShown) * Math.min(1, dt * 6);
    if (Math.abs(s.money - this.moneyShown) < 1) this.moneyShown = s.money;
    this.money.textContent = "€" + Math.round(this.moneyShown).toLocaleString("pt-PT");
    this.stars.forEach((st, i) => { st.classList.toggle("on", i < s.wanted); st.classList.toggle("flash", !!s.searching && i < s.wanted); });
    this.vignette.style.opacity = String(clamp((s.hurt ?? 0) * 2.2 + (s.health < 25 && s.health > 0 ? 0.25 + 0.1 * Math.sin(performance.now() * 0.006) : 0), 0, 0.9));
    this.clock.textContent = s.clock;
    this.showDistrict(s.district);
    if (this.districtT > 0) { this.districtT -= dt; if (this.districtT <= 0) this.district.classList.remove("on"); }
    // vehicle
    this.veh.classList.toggle("on", !!s.vehicle);
    if (s.vehicle) {
      const v = s.vehicle;
      this.vehSpeed.textContent = String(Math.round(v.kmh));
      this.vehArc.setAttribute("d", this.arcPath(v.kmh / v.max));
      this.vehArc.classList.toggle("hot", v.kmh / v.max > 0.85);
      this.vehName.textContent = v.name;
      this.vehHp.parentElement!.style.display = v.health === undefined ? "none" : "";
      if (v.health !== undefined) { this.vehHp.style.width = `${clamp(v.health, 0, 100)}%`; this.vehHp.style.background = v.health > 50 ? "#8fd16a" : v.health > 20 ? "#f5c04a" : "#ff6b5b"; }
      this.vehExtra.innerHTML = v.extra ?? "";
    }
    // GPS route, refreshed every 1.5 s
    if (this.waypoint) {
      if (Math.hypot(this.waypoint.x - s.x, this.waypoint.z - s.z) < 18) { if (!this.quiet) { this.notify("You have arrived", 3); this.clearWaypoint(); } }
      else if ((this.routeT -= dt) <= 0) { this.routeT = 1.5; this.path = route(s.x, s.z, this.waypoint.x, this.waypoint.z); }
    }
    // minimap at ~30 Hz
    if ((this.miniT -= dt) <= 0) { this.miniT = 1 / 30; this.drawMini(s); }
    if (this.mapOpen) this.drawBig(s.blips);
  }

  private drawMini(s: { x: number; z: number; heading: number; camYaw: number; speed: number; blips: Blip[]; driving: boolean }) {
    const g = this.mctx, W = this.mini.width, R = W / 2;
    g.clearRect(0, 0, W, W);
    g.save();
    g.beginPath(); g.arc(R, R, R - 2, 0, Math.PI * 2); g.clip();
    g.fillStyle = "#34688f"; g.fillRect(0, 0, W, W);
    // metres shown across the radius: zooms out with speed
    const span = 140 + clamp(s.speed, 0, 60) * 4;
    const k = R / span; // px per metre
    // forward (camera look) is up
    const fx = -Math.sin(s.camYaw), fz = -Math.cos(s.camYaw);
    const rot = -Math.PI / 2 - Math.atan2(fz, fx);
    g.translate(R, R);
    g.rotate(rot);
    const toMap = MAP_PX / WORLD_W;
    if (this.drawOutside?.(g, s.x, s.z, k)) { /* an island: its own picture */ }
    else if (mapCanvas) {
      g.imageSmoothingEnabled = true;
      const sc = k / toMap;
      g.drawImage(mapCanvas, -mx(s.x) * sc, -mz(s.z) * sc, MAP_PX * sc, MAP_PZ * sc);
      drawTiles(g, s.x, s.z, k, 0, 0, span * 1.05, span * 1.05, Math.min(2, devicePixelRatio), this.mapOpen ? 0 : 4);
    }
    // GPS line
    if (this.path.length > 1) {
      g.strokeStyle = "#b34ad6"; g.lineWidth = 7; g.lineCap = "round"; g.lineJoin = "round";
      g.beginPath();
      this.path.forEach((p, i) => { const px = (p.x - s.x) * k, pz = (p.z - s.z) * k; i ? g.lineTo(px, pz) : g.moveTo(px, pz); });
      g.stroke();
    }
    g.restore();
    // blips (kept upright, clamped to the rim)
    const place = (x: number, z: number, clampRim: boolean) => {
      let dx = (x - s.x) * k, dz = (z - s.z) * k;
      const c = Math.cos(rot), sn = Math.sin(rot);
      let px = dx * c - dz * sn, py = dx * sn + dz * c;
      const d = Math.hypot(px, py), lim = R - 16;
      if (d > lim) { if (!clampRim) return null; px *= lim / d; py *= lim / d; }
      return [R + px, R + py];
    };
    for (const b of s.blips) {
      const p = place(b.x, b.z, b.yaw !== undefined && Math.hypot(b.x - s.x, b.z - s.z) < 4000);
      if (!p) continue;
      this.blip(g, p[0], p[1], b, rot);
    }
    if (this.waypoint) {
      const p = place(this.waypoint.x, this.waypoint.z, true)!;
      g.fillStyle = "#b34ad6"; g.strokeStyle = "#fff"; g.lineWidth = 3;
      g.beginPath(); g.arc(p[0], p[1], 11, 0, Math.PI * 2); g.fill(); g.stroke();
    }
    // player arrow
    g.save();
    g.translate(R, R);
    g.rotate(rot + Math.atan2(Math.sin(s.heading), -Math.cos(s.heading)));
    g.fillStyle = "#fff"; g.strokeStyle = "#10141a"; g.lineWidth = 3;
    g.beginPath(); g.moveTo(0, -17); g.lineTo(12, 13); g.lineTo(0, 6); g.lineTo(-12, 13); g.closePath(); g.stroke(); g.fill();
    g.restore();
    // north marker on the rim
    const n = place(s.x, s.z - 1e5, true)!;
    const north = this.mini.parentElement!.querySelector(".hud-north") as HTMLElement;
    north.style.left = `${(n[0] / W) * 100}%`; north.style.top = `${(n[1] / W) * 100}%`;
  }

  private blip(g: CanvasRenderingContext2D, x: number, y: number, b: Blip, rot = 0) {
    const r = (b.size ?? 1) * 8;
    if (b.yaw !== undefined) {
      // an aircraft silhouette pointing where it flies
      g.save(); g.translate(x, y); g.rotate(rot + Math.PI - b.yaw); g.scale(r / 8, r / 8);
      g.fillStyle = b.color; g.strokeStyle = "#10141a"; g.lineWidth = 2.2; g.lineJoin = "round";
      g.beginPath();
      if (b.shape === "heli") {
        g.arc(0, 0, 5, 0, Math.PI * 2); g.moveTo(1.2, 4); g.lineTo(1.2, 13); g.lineTo(-1.2, 13); g.lineTo(-1.2, 4);
        g.stroke(); g.fill();
        g.strokeStyle = b.color; g.lineWidth = 1.6; g.beginPath(); g.moveTo(-11, -11); g.lineTo(11, 11); g.moveTo(11, -11); g.lineTo(-11, 11); g.stroke();
      } else {
        g.moveTo(0, -13); g.lineTo(2, -8); g.lineTo(2, -3); g.lineTo(12, 3); g.lineTo(12, 6); g.lineTo(2, 3); g.lineTo(1.5, 9); g.lineTo(5, 12); g.lineTo(5, 14);
        g.lineTo(0, 12.5); g.lineTo(-5, 14); g.lineTo(-5, 12); g.lineTo(-1.5, 9); g.lineTo(-2, 3); g.lineTo(-12, 6); g.lineTo(-12, 3); g.lineTo(-2, -3); g.lineTo(-2, -8); g.closePath();
        g.stroke(); g.fill();
      }
      g.restore();
      return;
    }
    g.fillStyle = b.color; g.strokeStyle = "#10141a"; g.lineWidth = 2.5;
    if (b.shape === "square") { g.fillRect(x - r, y - r, r * 2, r * 2); g.strokeRect(x - r, y - r, r * 2, r * 2); }
    else if (b.label || b.shape === "m" || b.shape === "plane" || b.shape === "tram") {
      g.beginPath(); g.arc(x, y, r * 1.35, 0, Math.PI * 2); g.fill(); g.stroke();
      g.fillStyle = "#fff"; g.font = `700 ${Math.round(r * 1.7)}px "Space Grotesk", sans-serif`; g.textAlign = "center"; g.textBaseline = "middle";
      if (b.label && b.label.length > 1) g.font = `700 ${Math.round(r * 1.2)}px "Space Grotesk", sans-serif`;
      g.fillText(b.label ?? (b.shape === "m" ? "M" : b.shape === "plane" ? "✈" : "28"), x, y + 1);
    } else { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); g.stroke(); }
  }

  // ---------- full-screen map ----------
  openMap(open: boolean) {
    this.mapOpen = open;
    this.bigMap.classList.toggle("on", open);
    if (open) { this.view.cx = this.lastPlayer.x; this.view.cz = this.lastPlayer.z; this.view.zoom = 1; if (document.pointerLockElement) document.exitPointerLock(); }
  }

  private bindMap() {
    const c = this.bigCanvas;
    const toWorld = (ex: number, ey: number) => {
      const r = c.getBoundingClientRect();
      const ppm = this.ppm();
      return { x: this.view.cx + (ex - r.left - r.width / 2) / ppm, z: this.view.cz + (ey - r.top - r.height / 2) / ppm };
    };
    // touch: two fingers pinch to zoom around their midpoint
    const pts = new Map<number, { x: number; y: number }>();
    let pinch: { d: number; zoom: number } | null = null;
    const zoomAt = (ex: number, ey: number, z: number) => {
      const before = toWorld(ex, ey);
      this.view.zoom = clamp(z, 0.03, 8);
      const after = toWorld(ex, ey);
      this.view.cx += before.x - after.x; this.view.cz += before.z - after.z;
    };
    this.zoomBy = (f: number) => { const r = c.getBoundingClientRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, this.view.zoom * f); };
    c.addEventListener("pointerdown", (e) => {
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); c.setPointerCapture(e.pointerId);
      if (pts.size === 2) { const [p, q] = [...pts.values()]; pinch = { d: Math.hypot(p.x - q.x, p.y - q.y) || 1, zoom: this.view.zoom }; this.drag = null; return; }
      this.drag = { x: e.clientX, y: e.clientY, cx: this.view.cx, cz: this.view.cz, moved: false };
    });
    const lift = (e: PointerEvent) => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; };
    c.addEventListener("pointercancel", (e) => { lift(e); this.drag = null; });
    c.addEventListener("pointermove", (e) => {
      if (pts.has(e.pointerId)) pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pts.size >= 2) {
        const [p, q] = [...pts.values()];
        zoomAt((p.x + q.x) / 2, (p.y + q.y) / 2, pinch.zoom * (Math.hypot(p.x - q.x, p.y - q.y) / pinch.d));
        return;
      }
      if (!this.drag) return;
      const dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) this.drag.moved = true;
      this.view.cx = clamp(this.drag.cx - dx / this.ppm(), WORLD_X0, WORLD_X1); this.view.cz = clamp(this.drag.cz - dy / this.ppm(), WORLD_Z0, WORLD_Z1);
    });
    c.addEventListener("pointerup", (e) => {
      const wasPinch = !!pinch || pts.size > 1; lift(e);
      if (wasPinch) { this.drag = null; return; }
      if (this.drag && !this.drag.moved && e.button === 0) { const w = toWorld(e.clientX, e.clientY); this.setWaypoint(w.x, w.z); }
      this.drag = null;
    });
    c.addEventListener("contextmenu", (e) => { e.preventDefault(); this.clearWaypoint(); });
    c.addEventListener("wheel", (e) => {
      e.preventDefault();
      const before = toWorld(e.clientX, e.clientY);
      this.view.zoom = clamp(this.view.zoom * (e.deltaY < 0 ? 1.18 : 1 / 1.18), 0.03, 8);
      const after = toWorld(e.clientX, e.clientY);
      this.view.cx += before.x - after.x; this.view.cz += before.z - after.z;
    }, { passive: false });
  }

  /** pixels per metre on the big map */
  private ppm() { return (Math.min(this.bigCanvas.clientWidth, this.bigCanvas.clientHeight) / 1600) * this.view.zoom; }

  private drawBig(blips: Blip[]) {
    const c = this.bigCanvas, dpr = Math.min(2, devicePixelRatio);
    const W = c.clientWidth, H = c.clientHeight;
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    const g = c.getContext("2d")!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = "#34688f"; g.fillRect(0, 0, W, H);
    const ppm = this.ppm();
    const sx = (x: number) => W / 2 + (x - this.view.cx) * ppm, sz = (z: number) => H / 2 + (z - this.view.cz) * ppm;
    if (mapCanvas) { g.imageSmoothingEnabled = true; g.drawImage(mapCanvas, sx(WORLD_X0), sz(WORLD_Z0), WORLD_W * ppm, WORLD_D * ppm); }
    // sharp tiles at this zoom over the coarse picture
    drawTiles(g, this.view.cx, this.view.cz, ppm, W / 2, H / 2, W / ppm / 2, H / ppm / 2, dpr, 14);
    // place names: freguesias when zoomed out, neighbourhoods when zoomed in; never on top of each other
    g.textAlign = "center"; g.textBaseline = "middle";
    const fs = Math.round(clamp(13 * Math.sqrt(this.view.zoom), 11, 22));
    g.font = `600 ${fs}px Fraunces, Georgia, serif`;
    const rank = ppm < 0.35 ? 0 : 2;
    const placed: number[][] = [];
    g.lineWidth = 3.5; g.strokeStyle = "rgba(244,239,227,.9)"; g.fillStyle = "#1c2a3c";
    for (const d of districtLabels) {
      if (d.rank !== rank) continue;
      const x = sx(d.x), y = sz(d.z);
      if (x < -100 || x > W + 100 || y < -20 || y > H + 20) continue;
      const t = shortName(d.name).toUpperCase(), w = g.measureText(t).width / 2 + 4, h = fs * 0.7;
      if (placed.some((r) => Math.abs(r[0] - x) < r[2] + w && Math.abs(r[1] - y) < r[3] + h)) continue;
      placed.push([x, y, w, h]);
      g.strokeText(t, x, y); g.fillText(t, x, y);
    }
    if (this.path.length > 1) {
      g.strokeStyle = "#b34ad6"; g.lineWidth = 4; g.lineJoin = "round"; g.lineCap = "round";
      g.beginPath(); this.path.forEach((p, i) => (i ? g.lineTo(sx(p.x), sz(p.z)) : g.moveTo(sx(p.x), sz(p.z)))); g.stroke();
    }
    // icons: one per spot, so a zoomed-out map doesn't turn into a pile of them
    const taken = new Set<number>(), cellPx = ppm < 0.1 ? 26 : ppm < 0.3 ? 18 : 10;
    // live radar: trails first, so the icons sit on top
    for (const b of blips) {
      if (!b.trail || b.trail.length < 4) continue;
      const n = b.trail.length / 2;
      for (let i = 1; i <= n; i++) {
        const x0 = sx(b.trail[(i - 1) * 2]), y0 = sz(b.trail[(i - 1) * 2 + 1]);
        const x1 = i < n ? sx(b.trail[i * 2]) : sx(b.x), y1 = i < n ? sz(b.trail[i * 2 + 1]) : sz(b.z);
        g.strokeStyle = b.color; g.globalAlpha = 0.15 + 0.6 * (i / n); g.lineWidth = 2;
        g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
      }
      g.globalAlpha = 1;
    }
    for (const b of blips) {
      const x = sx(b.x), y = sz(b.z);
      if (x < -20 || x > W + 20 || y < -20 || y > H + 20) continue;
      if (b.yaw !== undefined) {
        this.blip(g, x, y, { ...b, size: (b.size ?? 1) * 0.75 });
        if (b.tag) {
          g.font = `600 11px "Space Grotesk", sans-serif`; g.textAlign = "left"; g.textBaseline = "middle";
          const lines = b.tag.split("\n");
          lines.forEach((t, i) => { g.lineWidth = 3; g.strokeStyle = "rgba(10,14,20,0.85)"; g.strokeText(t, x + 12, y - 6 + i * 12); g.fillStyle = i ? "#cfd6df" : b.color; g.fillText(t, x + 12, y - 6 + i * 12); });
        }
        continue;
      }
      const k = Math.floor(x / cellPx) * 10000 + Math.floor(y / cellPx);
      if (taken.has(k)) continue;
      taken.add(k);
      this.blip(g, x, y, { ...b, size: (b.size ?? 1) * 0.6 });
    }
    if (this.waypoint) {
      g.fillStyle = "#b34ad6"; g.strokeStyle = "#fff"; g.lineWidth = 2;
      g.beginPath(); g.arc(sx(this.waypoint.x), sz(this.waypoint.z), 8, 0, Math.PI * 2); g.fill(); g.stroke();
    }
    // you
    const p = this.lastPlayer;
    g.save(); g.translate(sx(p.x), sz(p.z)); g.rotate(Math.atan2(Math.sin(p.heading), -Math.cos(p.heading)));
    g.fillStyle = "#fff"; g.strokeStyle = "#10141a"; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, -11); g.lineTo(8, 9); g.lineTo(0, 4); g.lineTo(-8, 9); g.closePath(); g.stroke(); g.fill();
    g.restore();
  }
}
