// The phone (L): slides up in the corner while the game goes on. Waves is the big one; the others are Rides, Camera,
// Contacts, Weather, Bank, Friends, Map and a little game.
import * as THREE from "three";
import { forecast, sea, sizeAt, swell, tallest, tsunami } from "../world/sea";
import { TERMINAL } from "../world/terminal";
import type { Input } from "../core/input";
import type { Crew } from "../net/crew";
import { GAMES, type Games, type Kind } from "../net/games";
import { SAYINGS, myName, type Friend, type Friends } from "../net/friends";
import { rainAt, weather, type Sky } from "../world/weather";
import type { Person } from "../game/folk";
import { RAMP, rampCss, WaveMap } from "./waveMap";
import "./phone.css";

export interface PhoneDeps {
  input: Input; clock(): string; hours(): number; setHours(h: number): void; money(): number; pay(n: number): boolean; earn(n: number): void;
  pos(): { x: number; z: number }; onFoot(): boolean; notify(html: string): void; waypoint(x: number, z: number): void; map(): void; go(x: number, z: number): void; photo(): Promise<string>;
  missions(): { list(): { id: string; name: string; brief: string; pay: number; done: boolean; open: boolean }[]; active(): boolean; picked(): string; pick(id: string): void; quit(): void };
  friends: Friends; games(): Games; crew(): Crew; join(f: Friend): void; heal(): void; stars(): number; clearStars(): void; car(): void; jetski(): boolean; skydive(): void; tsunami(): boolean; fun(): { n: string; at: string; on: boolean; x: number; z: number }[];
}
/** the biggest it gets on the way in: from the beach out to half a kilometre */
const peak = (s: { x: number; z: number }) => { let m = 0; for (let d = 0; d < 2400; d += 60) m = Math.max(m, sizeAt(s.x - 0.893 * d, s.z + 0.45 * d)); return m; };
/** degrees → the game's metres */
const ll = (lat: number, lon: number) => ({ x: (lon + 9.16) * 86840, z: (38.735 - lat) * 111000 });
/** beaches: the point is in the water, a couple of hundred metres out */
const SPOTS = [
  { n: "Costa da Caparica", x: -6680, z: 11000 }, { n: "Fonte da Telha", x: -4560, z: 15000 }, { n: "Carcavelos", ...ll(38.6765, -9.336) }, { n: "Guincho", ...ll(38.7325, -9.4785) }, { n: "Praia Grande", ...ll(38.8145, -9.4815) }, { n: "Ericeira", ...ll(38.987, -9.4245) }, { n: "Rio Tejo", x: 1500, z: 4600 },
];
const PLACES = [
  { n: "Rua do Comércio", x: 2071, z: 2882 }, { n: "Costa da Caparica", x: -6395, z: 11016 }, { n: "Airport", x: TERMINAL.wx(0, 52), z: TERMINAL.wz(0, 52) }, { n: "Belém", ...ll(38.6965, -9.2065) }, { n: "Cascais", ...ll(38.6985, -9.4215) }, { n: "Sintra", ...ll(38.7975, -9.3905) }, { n: "Guincho", ...ll(38.7325, -9.469) }, { n: "Ericeira", ...ll(38.9635, -9.4145) },
];
const I = (d: string, extra = "") => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/>${extra}</svg>`;
const APPS: [string, string, string, string][] = [
  ["jobs", "Jobs", "linear-gradient(160deg,#ffd34d,#e08a00)", I("M4 8h16v11H4zM9 8V5.500h6V8M4 13h16M12 12v2.500")],
  ["fun", "Going out", "linear-gradient(160deg,#ff7ab6,#7a2fd0)", I("M12 3l2 5.500 5.800.300-4.500 3.700 1.500 5.700L12 15l-4.800 3.200 1.500-5.700L4.200 8.800 10 8.500z")],
  ["waves", "Waves", "linear-gradient(160deg,#19c2c9,#0b4d9c)", I("M2 15c2.6 0 2.6-2 5.2-2s2.4 2 5 2 2.500-2 5-2 2.400 2 4.800 2M3 19.500c2.400 0 2.400-1.500 4.800-1.500s2.400 1.500 4.800 1.500 2.400-1.500 4.800-1.500 2 1 3.600 1.300M4 11c1-5 5-7.500 9-7 3 .4 4.500 2.500 4 4.300-.4 1.500-2.200 1.800-3 .8")],
  ["rides", "Rides", "linear-gradient(160deg,#2b2d33,#0c0d10)", I("M4 16v-3.500l2-5.200A2 2 0 0 1 7.900 6h8.200A2 2 0 0 1 18 7.300l2 5.200V16M4 12.500h16M4 16h16v2.500h-2.500V16M6.500 16v2.500H4V16")],
  ["camera", "Camera", "linear-gradient(160deg,#f3f3f5,#b9bcc4)", I("M4 8h3l1.500-2.500h7L17 8h3v11H4z", '<circle cx="12" cy="13.200" r="3.600"/>')],
  ["people", "Contacts", "linear-gradient(160deg,#4ade80,#118a45)", I("M7 3.500l2.500 5-2 1.800a13 13 0 0 0 6.200 6.200l1.800-2 5 2.500c-.5 2.700-2 4-4 4C9.500 20.500 3.500 14.500 3 7.500c0-2 1.300-3.500 4-4z")],
  ["weather", "Weather", "linear-gradient(160deg,#ffb84d,#3b8fe8 75%)", I("M7 18h10a4 4 0 0 0 .4-8A6 6 0 0 0 6 11.200 3.500 3.500 0 0 0 7 18z", '<path d="M15 3v1.500M20 5l-1 1M21.500 9.500H20"/>')],
  ["bank", "Bank", "linear-gradient(160deg,#7c5cff,#3a1fa8)", I("M3 9.500L12 4l9 5.500M4 20h16M6 10v7M10 10v7M14 10v7M18 10v7")],
  ["friends", "Friends", "linear-gradient(160deg,#ff7a59,#c2255c)", I("M3 19c0-3 2.500-5 5.500-5s5.500 2 5.500 5M15 14.500c3 0 5.500 1.700 5.500 4.500", '<circle cx="8.500" cy="8" r="3.200"/><circle cx="16" cy="9" r="2.500"/>')],
  ["game", "Sardine Run", "linear-gradient(160deg,#5ad1ff,#1b62c4)", I("M3 12c3-5 9-6 13-2l5-3v10l-5-3c-4 4-10 3-13-2z", '<circle cx="7.500" cy="11.200" r=".7" fill="currentColor"/>')],
  ["map", "Map", "linear-gradient(160deg,#9be07a,#2f8f5b)", I("M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14")],
];
const dist = (m: number) => (m > 950 ? `${(m / 1000).toFixed(1)} km away` : `${Math.round(m / 10) * 10} m away`);
const m1 = (h: number) => `${h.toFixed(1)} m`;

export class Phone {
  open = false; private app = ""; private root: HTMLElement; private view: HTMLElement; private timeEl: HTMLElement;
  private map: WaveMap | null = null; private tick: ((dt: number) => void) | null = null; private slow = 0;
  private photos: string[] = []; private log: { t: string; w: string; n: number }[] = []; private last = NaN; private why = ""; private soup = -99; private hand: THREE.Mesh; private best = 0; private busy = false;
  constructor(private d: PhoneDeps) {
    try { this.best = +(localStorage.getItem("sardinha.best") ?? 0) || 0; } catch { /* private mode */ }
    const r = this.root = document.createElement("div"); r.className = "phone"; r.innerHTML = `<div class="ph-glass"><div class="ph-top"><b></b><i></i><span>5G ▮▮▮</span></div><div class="ph-view"></div><button class="ph-bar" aria-label="Home"></button></div>`;
    this.view = r.querySelector(".ph-view")!; this.timeEl = r.querySelector(".ph-top b")!; document.getElementById("ui")!.append(r);
    r.querySelector<HTMLElement>(".ph-bar")!.onclick = () => (this.app ? this.show("") : this.toggle(false));
    for (const e of ["pointerdown", "mousedown", "click", "wheel", "touchstart"]) r.addEventListener(e, (x) => x.stopPropagation(), { passive: true });
    window.addEventListener("keydown", (e) => { if (this.open && this.app === "game" && e.code === "Space") { e.preventDefault(); e.stopImmediatePropagation(); this.flap(); } }, true);
    this.hand = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.012, 0.155), new THREE.MeshStandardMaterial({ color: 0x0c0d10, roughness: 0.25, emissive: 0x16304a, emissiveIntensity: 0.6 })); this.hand.position.set(0, 0.03, 0.05);
  }
  /** somebody came or went */
  refresh() { if (this.open && this.app === "friends") this.friends(); }
  toggle(on = !this.open) {
    if (on === this.open) return; this.open = on; this.root.classList.toggle("on", on); document.body.classList.toggle("phoning", on);
    if (on) { if (document.pointerLockElement) document.exitPointerLock(); this.show(this.app); } else { this.leave(); if (!this.d.input.touch) this.d.input.lock(); }
  }
  private leave() { this.tick = null; this.map?.dispose(); this.map = null; }
  private html(h: string) { this.view.innerHTML = h; return this.view; }
  private on(sel: string, f: (e: HTMLElement) => void) { this.view.querySelectorAll<HTMLElement>(sel).forEach((b) => (b.onclick = () => f(b))); }
  show(app: string) {
    this.leave(); this.app = app; this.root.dataset.app = app || "home";
    if (!app) {
      this.html(`<div class="ph-home"><div class="ph-clock">${this.d.clock()}</div><button class="ph-widget" data-a="waves"><span>Caparica now</span><b style="color:${rampCss(peak(SPOTS[0]))}">${m1(peak(SPOTS[0]))}</b><em>${this.word(peak(SPOTS[0]))}</em></button><div class="ph-grid">${APPS.map(([k, n, bg, ic]) => `<button data-a="${k}"><i style="background:${bg};${k === "camera" ? "color:#23252b" : ""}">${ic}</i>${n}</button>`).join("")}</div></div>`);
      this.on("[data-a]", (b) => { const a = b.dataset.a!; if (a === "map") { this.toggle(false); if (document.pointerLockElement) document.exitPointerLock(); this.d.map(); } else this.show(a); }); return;
    }
    (this as unknown as Record<string, () => void>)[app]();
  }
  private word(h: number) { return h < 0.8 ? "Flat" : h < 1.6 ? "Small, good to learn" : h < 2.8 ? "Fun" : h < 4.2 ? "Big" : h < 7 ? "Very big, experts only" : "Huge. Stay on the sand"; }

  // ---- Ondas
  waves() {
    const v = this.html(`<div class="ph-waves"><canvas></canvas><div class="pins"></div><div class="wv-head"><b>Waves</b><span></span></div><div class="wv-key"><i style="background:linear-gradient(90deg,${RAMP.map(([h, c]) => `${c} ${(h / 20) * 100}%`).join(",")})"></i><div>${[0, 5, 10, 15, 20].map((h) => `<span>${h}${h === 20 ? " m" : ""}</span>`).join("")}</div></div>
      <div class="wv-btn"><button data-z=".6">+</button><button data-z="1.67">−</button><button data-r>⟳</button><button data-all>▣</button></div><div class="wv-sheet"><div class="wv-list"></div></div></div>`);
    const c = v.querySelector("canvas")!, pins = v.querySelector<HTMLElement>(".pins")!, head = v.querySelector<HTMLElement>(".wv-head span")!, list = v.querySelector<HTMLElement>(".wv-list")!, M = this.map = new WaveMap(c);
    const pick = (i: number) => { const s = SPOTS[i]; M.fly(s.x, s.z, 1500); sel = i; info(); }; let sel = -1;
    const P = SPOTS.map((s, i) => { const b = document.createElement("button"); b.innerHTML = `<i></i><span>${s.n}</span>`; b.onclick = () => pick(i); pins.append(b); return b; });
    const info = () => {
      const near = sel >= 0 ? SPOTS[sel] : null;
      list.innerHTML = near ? `<div class="wv-one"><button data-back>‹</button><div><b>${near.n}</b><em>${this.word(peak(near))} · every ${sea.big > sea.h ? 16 : 11} s · from the west</em></div><strong style="background:${rampCss(peak(near))}">${m1(peak(near))}</strong></div><div class="wv-act"><button data-go>Set waypoint</button><button data-ride>Ride there · €15</button></div>`
        : SPOTS.map((s, i) => { const h = peak(s); return `<button data-i="${i}"><i style="background:${rampCss(h)}"></i>${s.n}<b>${m1(h)}</b></button>`; }).join("");
      this.on("[data-i]", (b) => pick(+b.dataset.i!)); this.on("[data-back]", () => { sel = -1; info(); M.fly(-12000, 2000, 46000); });
      this.on("[data-go]", () => this.d.waypoint(near!.x, near!.z)); this.on("[data-ride]", () => this.ride(near!.n, near!.x, near!.z, 15));
    };
    this.on("[data-z]", (b) => M.zoom(+b.dataset.z!)); this.on("[data-r]", () => { turn += Math.PI / 4; }); this.on("[data-all]", () => { sel = -1; info(); M.fly(-12000, 2000, 46000); });
    let turn = M.yaw; const F = new Map<number, { x: number; y: number }>(); let gap = 0;
    c.onpointerdown = (e) => { c.setPointerCapture(e.pointerId); F.set(e.pointerId, { x: e.clientX, y: e.clientY }); gap = 0; };
    c.onpointerup = c.onpointercancel = (e) => { F.delete(e.pointerId); gap = 0; };
    c.onpointermove = (e) => {
      const f = F.get(e.pointerId); if (!f) return; const dx = e.clientX - f.x, dy = e.clientY - f.y; f.x = e.clientX; f.y = e.clientY;
      if (F.size > 1) { const [a, b] = [...F.values()], g = Math.hypot(a.x - b.x, a.y - b.y); if (gap) M.zoom(gap / g); gap = g; turn -= dx * 0.004; }
      else if (e.buttons & 2 || e.shiftKey) { turn -= dx * 0.01; M.pitch = Math.min(1.45, Math.max(0.3, M.pitch + dy * 0.008)); } else M.pan(dx / c.clientWidth, dy / c.clientWidth);
    };
    c.oncontextmenu = (e) => e.preventDefault(); c.addEventListener("wheel", (e) => { e.preventDefault(); M.zoom(e.deltaY > 0 ? 1.18 : 0.85); }, { passive: false });
    info(); let t = 1;
    this.tick = (dt) => {
      M.yaw += (turn - M.yaw) * Math.min(1, dt * 6); M.draw(dt, this.d.pos()); if ((t += dt) > 1) { t = 0; head.textContent = `${sea.big > 2 ? "Storm swell" : "Swell"} ${m1(Math.max(sea.h, sea.big))} · ${this.d.clock()}`; info(); }
      SPOTS.forEach((s, i) => { const w = M.where(s.x, s.z), b = P[i]; b.style.display = w ? "" : "none"; if (w) { b.style.left = `${w.x * 100}%`; b.style.top = `${w.y * 100}%`; (b.firstChild as HTMLElement).style.background = rampCss(peak(s)); b.classList.toggle("far", M.view > 20000); } });
    };
  }
  private bar(t: string) { return `<header>${t}</header>`; }
  private spend(n: number, why: string) { this.why = why; if (this.d.pay(n)) return true; this.d.notify("Not enough money"); this.why = ""; return false; }

  // ---- Boleia: a ride anywhere
  private ride(n: string, x: number, z: number, fare: number) {
    if (this.busy) return; if (!this.d.onFoot()) { this.d.notify("Get out on foot first"); return; } if (!this.spend(fare, `Ride to ${n}`)) return;
    this.busy = true; const f = document.createElement("div"); f.className = "ph-fade"; f.innerHTML = `<b>${n}</b>`; document.getElementById("ui")!.append(f); requestAnimationFrame(() => f.classList.add("on"));
    setTimeout(() => { this.toggle(false); this.d.go(x, z); this.d.setHours((this.d.hours() + 0.4) % 24); }, 700); setTimeout(() => { f.classList.remove("on"); this.busy = false; setTimeout(() => f.remove(), 700); }, 1700);
  }
  rides() {
    const p = this.d.pos(), L = PLACES.map((q) => ({ ...q, km: Math.hypot(q.x - p.x, q.z - p.z) / 1000 })).sort((a, b) => a.km - b.km), fare = (km: number) => Math.round(3 + km * 0.7);
    this.html(`${this.bar("Rides")}<p class="ph-dim">Where to? A driver picks you up right here.</p><div class="ph-list">${L.map((q, i) => `<button data-i="${i}"><span>${q.n}<em>${q.km.toFixed(1)} km</em></span><b>€${fare(q.km)}</b></button>`).join("")}</div>`); this.on("[data-i]", (b) => { const q = L[+b.dataset.i!]; this.ride(q.n, q.x, q.z, fare(q.km)); });
  }
  // ---- what's on tonight, and where
  fun() {
    const p = this.d.pos(), L = this.d.fun(); this.html(`${this.bar("Going out")}<p class="ph-dim">Tap one for the way there. There's karaoke in every fado house too.</p><div class="ph-list who">${L.map((q, i) => `<button data-i="${i}"><span>${q.n}<em>${q.at}</em></span><b style="${q.on ? "color:#2aa65a" : "opacity:.5"}">${q.on ? "On now" : "Later"}</b></button><button data-t="${i}" class="ph-taxi">Ride there · €${Math.round(3 + Math.hypot(q.x - p.x, q.z - p.z) / 1430)}</button>`).join("")}</div>`);
    this.on("[data-i]", (b) => { const q = L[+b.dataset.i!]; this.d.waypoint(q.x, q.z); this.toggle(false); }); this.on("[data-t]", (b) => { const q = L[+b.dataset.t!]; this.ride(q.n, q.x, q.z, Math.round(3 + Math.hypot(q.x - p.x, q.z - p.z) / 1430)); });
  }
  // ---- Câmara
  camera() {
    this.html(`<div class="ph-cam"><div class="cam-shots">${this.photos.length ? this.photos.map((p, i) => `<button data-i="${i}"><img src="${p}" alt="Photo ${i + 1}"></button>`).join("") : `<p class="ph-dim">No photos yet. Take one of whatever is on your screen.</p>`}</div><button class="cam-go" aria-label="Take a photo"></button></div>`);
    this.on(".cam-go", async () => { this.root.classList.add("shot"); const u = await this.d.photo(); this.photos.unshift(u); this.photos.length = Math.min(12, this.photos.length); setTimeout(() => { this.root.classList.remove("shot"); if (this.app === "camera") this.camera(); }, 160); });
    this.on("[data-i]", (b) => { const i = +b.dataset.i!; this.html(`<div class="ph-cam one"><img src="${this.photos[i]}" alt=""><div class="ph-row"><button data-b>Back</button><a download="sete-colinas-${i + 1}.jpg" href="${this.photos[i]}">Save</a><button data-x>Delete</button></div></div>`); this.on("[data-b]", () => this.camera()); this.on("[data-x]", () => { this.photos.splice(i, 1); this.camera(); }); });
  }
  // ---- Jobs: the story so far, and any job again
  jobs() {
    const M = this.d.missions(), L = M.list(); this.html(`${this.bar("Jobs")}<p class="ph-dim">${M.active() ? "You're on a job right now." : M.picked() ? "Follow the line on your map. It starts when you get there. Tap it again to drop it." : "Nothing starts until you pick it here."}</p><div class="ph-list who">${L.map((m, i) => `<button data-i="${i}" class="${m.id === M.picked() ? "on" : ""}" ${m.open && !M.active() ? "" : "disabled"}><i style="background:${m.done ? "#2f9b57" : m.open ? "#e08a00" : "#7b7f88"}">${m.done ? "✓" : i + 1}</i><span>${m.open ? m.name : "Locked"}<em>${m.open ? m.brief : "Finish the job before it"}</em></span><b>${m.id === M.picked() ? "Drop" : `€${m.pay.toLocaleString("en")}`}</b></button>`).join("")}</div>${M.active() ? `<div class="ph-row"><button data-q>Give up this job</button></div>` : ""}`);
    this.on("[data-i]", (b) => { M.pick(L[+b.dataset.i!].id); if (M.picked()) this.toggle(false); else this.jobs(); }); this.on("[data-q]", () => { M.quit(); this.toggle(false); });
  }
  // ---- Contactos
  people() {
    const C: [string, string, string, () => string][] = [
      ["Zé da Oficina", "Brings your car, as you tuned it · €25", "#d97b2b", () => (!this.d.onFoot() ? "“Get out first, then call me.”" : this.spend(25, "Zé da Oficina") ? (this.d.car(), "“It's in front of you. Don't scratch it.”") : "“No money, no car, my friend.”")],
      ["Céu Azul", "Skydive from 1,700 m · €60", "#2f9be0", () => (!this.d.onFoot() ? "“Meet us on solid ground.”" : this.spend(60, "Céu Azul skydive") ? (setTimeout(() => { this.toggle(false); this.d.skydive(); }, 900), "“Harness on? Three, two, one…”") : "“Come back when you've got the sixty.”")],
      ["Marisa, Mar Alto", "Jet ski to the nearest water · €30", "#12a59b", () => { if (this.d.money() < 30) return "“Thirty euros, up front.”"; if (!this.d.jetski()) return "“No water near you! Try the beach.”"; this.spend(30, "Jet ski"); return "“It's in the water. I sent you the spot.”"; }],
      ["Dr.ª Lurdes", "Lawyer: makes the police forget · €400", "#6c5ce7", () => (!this.d.stars() ? "“You haven't done anything. Yet.”" : this.spend(400, "Dr.ª Lurdes, lawyer") ? (this.d.clearStars(), "“It never happened. Send my regards.”") : "“My fee is four hundred.”")],
      ["Avó Rosa", "Soup, and a little something", "#e0567a", () => { const h = swell.day * 24 + this.d.hours(); if (h - this.soup < 12) return "“You just ate! Call me tomorrow.”"; this.soup = h; this.d.heal(); this.why = "Avó Rosa"; this.d.earn(20); return "“Eat, you're too thin. And take twenty euros.”"; }],
    ];
    this.html(`${this.bar("Contacts")}<div class="ph-list who">${C.map(([n, s, c], i) => `<button data-i="${i}"><i style="background:${c}">${n.replace(/^Dr\.ª /, "")[0]}</i><span>${n}<em>${s}</em></span></button>`).join("")}</div><p class="ph-say"></p>`);
    this.on("[data-i]", (b) => { const c = C[+b.dataset.i!]; this.view.querySelector(".ph-say")!.innerHTML = `<b>${c[0]}</b> ${c[3]()}`; });
  }
  // ---- Tempo
  weather() {
    const h0 = swell.day * 24 + this.d.hours(), S: [string, number][] = [["Forecast", 0], ["Small", 1], ["Medium", 2.4], ["Big", 4.4], ["Storm", 8.5], ["20 metres", 17]], T: [string, number][] = [["Dawn", 6.6], ["Noon", 12.5], ["Golden", 17.1], ["Night", 22]];
    this.html(`${this.bar("Weather")}<div class="ph-big">${this.d.clock()}<em>Wind from the west · sun sets about 18:00</em></div><h4>Rain, next 24 hours</h4><div class="wt-rain">${Array.from({ length: 12 }, (_, i) => { const r = rainAt(h0 + i * 2), hh = Math.floor((h0 + i * 2) % 24); return `<div>${r > 0.8 ? "⛈️" : r > 0 ? "🌧️" : hh > 18 || hh < 7 ? "🌙" : "☀️"}<span>${i % 3 ? "" : `${hh}h`}</span></div>`; }).join("")}</div><div class="ph-chips">${([["auto", "Forecast"], ["dry", "Dry"], ["rain", "Rain"], ["storm", "Thunderstorm"]] as const).map(([k, n]) => `<button data-k="${k}" class="${weather.set === k ? "on" : ""}">${n}</button>`).join("")}</div><h4>Waves, next 48 hours</h4><div class="wt-bars">${Array.from({ length: 17 }, (_, i) => { const h = tallest(forecast(h0 + i * 3)), hh = Math.floor((h0 + i * 3) % 24); return `<div><i style="height:${Math.min(100, (h / 20) * 100)}%;background:${rampCss(h)}"></i><span>${i % 4 ? "" : `${hh}h`}</span></div>`; }).join("")}</div><h4>Swell</h4><div class="ph-chips">${S.map(([n, v]) => `<button data-s="${v}" class="${swell.set === v ? "on" : ""}">${n}</button>`).join("")}</div><div class="ph-chips"><button data-q="1" class="${tsunami.t >= 0 ? "on" : ""}">${tsunami.t >= 0 ? "Stop the tsunami" : "Tsunami"}</button></div><h4>Skip to</h4><div class="ph-chips">${T.map(([n, v]) => `<button data-t="${v}">${n}</button>`).join("")}</div>`);
    this.on("[data-k]", (b) => { weather.set = b.dataset.k as Sky; this.weather(); }); this.on("[data-s]", (b) => { swell.set = +b.dataset.s!; this.weather(); }); this.on("[data-t]", (b) => { this.d.setHours(+b.dataset.t!); setTimeout(() => this.app === "weather" && this.weather(), 60); }); this.on("[data-q]", () => { if (this.d.tsunami()) this.toggle(false); else this.weather(); });
  }
  // ---- Banco Sete
  bank() { this.html(`${this.bar("Banco Sete")}<div class="ph-card"><span>Balance</span><b>€${Math.floor(this.d.money()).toLocaleString("en")}</b><em>•••• 0007</em></div><h4>Activity</h4><div class="ph-list">${this.log.length ? this.log.map((l) => `<div><span>${l.w}<em>${l.t}</em></span><b class="${l.n > 0 ? "in" : ""}">${l.n > 0 ? "+" : "−"}€${Math.abs(Math.round(l.n))}</b></div>`).join("") : `<p class="ph-dim">Nothing yet today.</p>`}</div>`); }
  // ---- Friends: a room for up to four
  friends() {
    const F = this.d.friends, L = [...F.list.values()], p = this.d.pos(), name = myName();
    this.html(`${this.bar("Friends")}${F.code ? `<div class="fr-code"><span>Your room</span><b>${F.code}</b></div><div class="ph-chips fr-two"><button data-inv class="on">Send the link</button><button data-leave>Leave</button></div>
      <h4>${L.length ? `${L.length + 1} of 4 in Lisbon` : "Waiting for friends…"}</h4><div class="ph-list who">${L.map((f, i) => `<button data-go="${i}"><i style="background:${f.colour}">${f.name[0]}</i><span>${f.name}<em>${dist(Math.hypot(f.to.x - p.x, f.to.z - p.z))} · tap to go there</em></span></button>`).join("") || `<p class="ph-dim">Send the link, or tell them the code. They open GLR7, then Phone, Friends, and type it in.</p>`}</div>${L.length ? (this.d.crew().joined ? `<button class="fr-big two" data-out>Leave the heist</button>` : "") + this.d.crew().open.map((o) => `<button class="fr-big" data-heist="${o.id}">Join ${o.name}'s heist</button>`).join("") + (this.d.games().kind ? `<button class="fr-big two" data-quit>Leave the game</button>` : `<h4>Play a game</h4><div class="fr-games">${(Object.keys(GAMES) as Kind[]).map((k) => `<button data-game="${k}"><i>${GAMES[k].icon}</i><b>${GAMES[k].name}</b><em>${GAMES[k].what}</em></button>`).join("")}<button data-jobs><i>💎</i><b>Heist</b><em>Start one in Jobs. Everybody here can join, and you split the money</em></button></div>`) : ""}${L.length ? `<h4>Say something</h4><div class="ph-chips">${SAYINGS.map((q, i) => `<button data-say="${i}">${q}</button>`).join("")}</div>` : ""}`
      : `<p class="ph-dim">Up to four of you in the same Lisbon. You see each other walk, drive and fly, ride in each other's cars, and play: heists, a race, Catch or a shootout.</p><label class="fr-in">Your nickname<input data-name maxlength="16" placeholder="Not your real name" value="${name.replace(/"/g, "")}" autocomplete="off" spellcheck="false"></label><button class="fr-big" data-new>Start a room</button><label class="fr-in">Got a code?<input data-code maxlength="8" placeholder="ABCDE" autocomplete="off" spellcheck="false" autocapitalize="characters"></label><button class="fr-big two" data-join>Join</button>`}<p class="ph-say"></p>`);
    const say = (t: string) => { const e = this.view.querySelector(".ph-say"); if (e) e.textContent = t; };
    this.view.querySelectorAll("input").forEach((i) => { for (const e of ["keydown", "keyup", "keypress"]) i.addEventListener(e, (x) => { x.stopPropagation(); if ((x as KeyboardEvent).key === "Enter" && e === "keydown") (i.dataset.code !== undefined ? go : make)(); }); i.oninput = () => { if (i.dataset.name !== undefined) F.rename(i.value); else i.value = i.value.toUpperCase(); }; });
    const make = () => { F.create(); void send(); }, go = () => { const c = this.view.querySelector<HTMLInputElement>("[data-code]")!.value; if (!F.join(c)) say("That code doesn't look right: five letters or numbers."); };
    const send = async () => { const url = F.link(), text = `Come and play GLR7 with me. Code: ${F.code}`; try { if (navigator.share && this.d.input.touch) { await navigator.share({ title: "GLR7", text, url }); return; } } catch { /* closed the sheet: copy instead */ } try { await navigator.clipboard.writeText(url); say("Link copied. Paste it to your friends."); } catch { say(url); } };
    this.on("[data-new]", make); this.on("[data-join]", go); this.on("[data-inv]", () => void send()); this.on("[data-leave]", () => F.leave()); this.on("[data-quit]", () => { this.d.games().quit(); this.friends(); });
    this.on("[data-jobs]", () => this.show("jobs")); this.on("[data-out]", () => { this.d.crew().quit(); this.friends(); }); this.on("[data-heist]", (b) => { const no = this.d.crew().join(b.dataset.heist!); if (no) say(no); else this.toggle(false); });
    this.on("[data-game]", (b) => { const no = this.d.games().start(b.dataset.game as Kind); if (no) say(no); else this.toggle(false); });
    this.on("[data-go]", (b) => { const f = L[+b.dataset.go!]; if (!this.d.onFoot()) { say("Get out on foot first."); return; } this.toggle(false); this.d.join(f); }); this.on("[data-say]", (b) => { F.speak(+b.dataset.say!); say(`You: ${SAYINGS[+b.dataset.say!]}`); });
  }
  // ---- Sardinha: tap to swim up, mind the nets
  private flap = () => {};
  game() {
    const v = this.html(`<div class="ph-game"><canvas width="324" height="600"></canvas></div>`), c = v.querySelector("canvas")!, g = c.getContext("2d")!; let y = 260, vy = 0, nets: { x: number; g: number; hit?: boolean }[] = [], score = 0, live = false, over = false, t = 0;
    this.flap = () => { if (over && t < 0.5) return; if (!live) { y = 260; nets = []; score = 0; live = true; over = false; } vy = -270; }; c.onpointerdown = () => this.flap();
    this.tick = (dt) => {
      t += dt; if (live) {
        vy += 760 * dt; y += vy * dt; const sp = 125 + score * 2.5; if (!nets.length || nets[nets.length - 1].x < 150) nets.push({ x: 350, g: 130 + Math.random() * 300 });
        for (const n of nets) { n.x -= sp * dt; const gap = Math.max(62, 84 - score); if (n.x < 92 && n.x > 32 && Math.abs(y - n.g) > gap - 10) y = 999; if (!n.hit && n.x < 40) { n.hit = true; score++; } } nets = nets.filter((n) => n.x > -50);
        if (y > 575 || y < 10) { live = false; over = true; t = 0; if (score > this.best) { this.best = score; try { localStorage.setItem("sardinha.best", String(score)); } catch { /* private mode */ } } if (score >= 5) { this.why = "Sardinha prize"; this.d.earn(Math.floor(score / 5)); } }
      }
      const s = g.createLinearGradient(0, 0, 0, 600); s.addColorStop(0, "#4fc6e8"); s.addColorStop(1, "#0a3f7d"); g.fillStyle = s; g.fillRect(0, 0, 324, 600); g.fillStyle = "#ffffff1c"; for (let i = 0; i < 12; i++) { g.beginPath(); g.arc((i * 71 + 300 - t * 14 * (1 + i % 3)) % 324 + (i * 71 + 300 - t * 14 * (1 + i % 3) < 0 ? 324 : 0), (i * 137) % 600, 3 + i % 4, 0, 7); g.fill(); }
      for (const n of nets) { const gap = Math.max(62, 84 - score); for (const [a, b] of [[0, n.g - gap], [n.g + gap, 600]]) { g.fillStyle = "#1c2f2a66"; g.fillRect(n.x - 20, a, 40, b - a); g.strokeStyle = "#e9d9a4"; g.lineWidth = 1.4; g.beginPath(); for (let q = a; q < b; q += 13) { g.moveTo(n.x - 20, q); g.lineTo(n.x + 20, Math.min(b, q + 13)); g.moveTo(n.x + 20, q); g.lineTo(n.x - 20, Math.min(b, q + 13)); } g.stroke(); g.lineWidth = 4; g.strokeRect(n.x - 20, a, 40, b - a); } }
      if (y < 600) { g.save(); g.translate(66, y); g.rotate(Math.max(-0.5, Math.min(0.7, vy / 600))); g.fillStyle = "#dfe9ee"; g.beginPath(); g.ellipse(0, 0, 21, 8.5, 0, 0, 7); g.fill(); g.fillStyle = "#3c6f8f"; g.beginPath(); g.ellipse(0, -3, 20, 5, 0, Math.PI, 0); g.fill(); g.beginPath(); const w = Math.sin(t * 16) * 4; g.moveTo(-17, 0); g.lineTo(-30, -9 + w); g.lineTo(-26, 0); g.lineTo(-30, 9 + w); g.fill(); g.fillStyle = "#101820"; g.beginPath(); g.arc(13, -1.5, 2, 0, 7); g.fill(); g.restore(); }
      g.fillStyle = "#fff"; g.textAlign = "center"; g.font = "700 40px Space Grotesk, sans-serif"; g.fillText(String(score), 162, 62); g.font = "600 17px Space Grotesk, sans-serif"; if (!live) { g.fillText(over ? "Caught!" : "Sardinha", 162, 210); g.fillText("Tap or Space to swim up", 162, 350); g.fillText(`Best ${this.best} · €1 per 5 nets`, 162, 376); }
    };
  }

  update(dt: number, who: Person, foot: boolean) {
    const D = this.d; if (D.input.hit("KeyL")) this.toggle(); else if (this.open && D.input.hit("Escape")) this.toggle(false); else if (this.open && document.pointerLockElement) this.toggle(false);
    const m = D.money(); if (!Number.isNaN(this.last) && Math.abs(m - this.last) >= 1) { this.log.unshift({ t: D.clock(), w: this.why || (m > this.last ? "Money in" : "Payment"), n: m - this.last }); this.log.length = Math.min(30, this.log.length); this.why = ""; if (this.open && this.app === "bank") this.bank(); } this.last = m;
    // he takes it out and looks at it
    const look = this.open && foot && D.onFoot(); if (look && who.pose.hold === "none") { who.pose.device = true; if (!who.held) who.hold(this.hand); } else { who.pose.device = false; if (who.held === this.hand) who.hold(null); }
    if (!this.open) return; if ((this.slow += dt) > 0.5) { this.slow = 0; this.timeEl.textContent = D.clock(); const c = this.view.querySelector(".ph-clock"); if (c) c.textContent = D.clock(); }
    this.tick?.(dt);
  }
}
