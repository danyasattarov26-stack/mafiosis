// Settings panel (O, or the ⚙ button): graphics preset, render distance, simulation range, resolution,
// shadows and max FPS. Everything but the preset applies at once; a new preset reloads the game.
import type { Input } from "../core/input";
import { SETTINGS, PRESETS, PRESET_ORDER, FPS_CAPS, defaults, saveSettings, type Preset } from "../core/settings";

// render distance slider: log scale from 500 m to the whole map
const RMIN = 500, RMAX = 60000;
const toR = (v: number) => Math.round(RMIN * Math.pow(RMAX / RMIN, v / 100) / 50) * 50;
const fromR = (r: number) => (100 * Math.log(r / RMIN)) / Math.log(RMAX / RMIN);
const fmtR = (r: number) => (r >= 40000 ? "Whole map" : r >= 1000 ? `${(r / 1000).toFixed(1)} km` : `${r} m`);
const RES: [string, number][] = [["Auto", 0], ["50%", 0.5], ["75%", 0.75], ["100%", 1], ["150%", 1.5], ["200%", 2]];

export class SettingsPanel {
  root: HTMLElement;
  open = false;
  constructor(private input: Input, private apply: () => void, touch = false) {
    const btn = document.createElement("button");
    btn.className = "hud-gear"; if (touch) btn.style.display = "none"; btn.title = "Settings (O)"; btn.textContent = "⚙";
    btn.onclick = (e) => { e.stopPropagation(); this.toggle(); };
    this.root = document.createElement("div");
    this.root.className = "hud-time hud-settings";
    this.root.style.display = "none";
    this.root.innerHTML = `<div class="tm-head"><b>SETTINGS</b><span class="st-fps"></span></div>
      <div class="st-l">Graphics</div><div class="tm-row st-preset"></div>
      <div class="st-l">Render distance <i class="st-rv"></i></div><input class="tm-slider st-r" type="range" min="0" max="100" step="0.5">
      <div class="st-l">Simulation range <i class="st-sv"></i></div><input class="tm-slider st-s" type="range" min="80" max="600" step="10">
      <div class="st-l">Resolution</div><div class="tm-row st-res"></div>
      <div class="st-l">Max FPS</div><div class="tm-row st-fpsc"></div>
      <div class="tm-row"><button class="st-sh"></button></div>
      <div class="st-note"></div>
      <div class="tm-foot"><kbd>O</kbd> close · Ultimate draws the whole map: needs a strong PC</div>`;
    const q = <T extends HTMLElement>(s: string) => this.root.querySelector(s) as T;
    const pr = q(".st-preset");
    for (const k of PRESET_ORDER) {
      const b = document.createElement("button"); b.textContent = PRESETS[k].label; b.dataset.k = k;
      b.onclick = () => this.setPreset(k);
      pr.append(b);
    }
    const r = q<HTMLInputElement>(".st-r"), s = q<HTMLInputElement>(".st-s");
    r.oninput = () => { SETTINGS.render = toR(+r.value); this.changed(); };
    s.oninput = () => { SETTINGS.sim = +s.value; this.changed(); };
    const res = q(".st-res");
    for (const [n, v] of RES) { const b = document.createElement("button"); b.textContent = n; b.dataset.v = String(v); b.onclick = () => { SETTINGS.res = v; this.changed(); }; res.append(b); }
    const fc = q(".st-fpsc");
    for (const v of FPS_CAPS) { const b = document.createElement("button"); b.textContent = v ? String(v) : "Unlimited"; b.dataset.v = String(v); b.onclick = () => { SETTINGS.fps = v; this.changed(); }; fc.append(b); }
    q(".st-sh").onclick = () => { SETTINGS.shadows = !SETTINGS.shadows; this.changed(); };
    // keep clicks inside the panel from reaching the game
    for (const ev of ["pointerdown", "mousedown", "click", "wheel"]) this.root.addEventListener(ev, (e) => e.stopPropagation());
    document.getElementById("ui")!.append(this.root, btn);
    this.sync();
  }

  private setPreset(k: Preset) {
    if (k === SETTINGS.preset) return;
    if (k === "ultimate" && !confirm("Ultimate loads the whole map at once. It is very heavy and can freeze slower computers. Continue?")) return;
    Object.assign(SETTINGS, defaults(k), { fps: SETTINGS.fps });
    saveSettings();
    location.reload();
  }
  private changed() { saveSettings(); this.apply(); this.sync(); }

  private sync() {
    const q = <T extends HTMLElement>(s: string) => this.root.querySelector(s) as T;
    q<HTMLInputElement>(".st-r").value = String(fromR(SETTINGS.render));
    q(".st-rv").textContent = fmtR(SETTINGS.render);
    q<HTMLInputElement>(".st-s").value = String(SETTINGS.sim);
    q(".st-sv").textContent = `${SETTINGS.sim} m`;
    this.root.querySelectorAll<HTMLButtonElement>(".st-preset button").forEach((b) => b.classList.toggle("on", b.dataset.k === SETTINGS.preset));
    this.root.querySelectorAll<HTMLButtonElement>(".st-res button").forEach((b) => b.classList.toggle("on", +b.dataset.v! === SETTINGS.res));
    this.root.querySelectorAll<HTMLButtonElement>(".st-fpsc button").forEach((b) => b.classList.toggle("on", +b.dataset.v! === SETTINGS.fps));
    q(".st-sh").textContent = `Shadows: ${SETTINGS.shadows ? "ON" : "OFF"}`;
    q(".st-sh").classList.toggle("on", SETTINGS.shadows);
    q(".st-note").textContent = SETTINGS.fps === 0 || SETTINGS.fps > 144 ? "Browsers can't draw faster than your screen's refresh rate." : "";
  }

  toggle(on = !this.open) {
    this.open = on;
    this.root.style.display = on ? "" : "none";
    if (on) this.sync();
    if (on && document.pointerLockElement) document.exitPointerLock();
    if (!on) this.input.lock();
  }

  /** every frame, paused or not */
  update(fps: number) {
    if (this.input.hit("KeyO")) this.toggle();
    if (this.open) (this.root.querySelector(".st-fps") as HTMLElement).textContent = `${Math.round(fps)} FPS`;
  }
}
