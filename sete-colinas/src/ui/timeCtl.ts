// Time of day panel (T): a slider over the 24 hours, quick presets and the clock's speed (frozen,
// normal, fast). The choice is remembered between visits.
import type { DayNight } from "../world/sky";
import type { Input } from "../core/input";

const KEY = "lisbon.time";
const PRESETS: [string, number][] = [["Dawn", 6.6], ["Morning", 9], ["Noon", 12.5], ["Afternoon", 16], ["Sunset", 19.6], ["Night", 23]];
const SPEEDS: [string, number][] = [["Frozen", 0], ["Normal", 1], ["Fast ×20", 20]];

export class TimeCtl {
  root: HTMLElement;
  open = false;
  private slider: HTMLInputElement;
  private label: HTMLElement;
  private speedBtns: HTMLButtonElement[] = [];

  constructor(private sky: DayNight, private input: Input) {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) || "null");
      if (saved && Number.isFinite(saved.h)) { sky.hours = saved.h; sky.speed = saved.s ?? 1; }
    } catch { /* first visit */ }
    this.root = document.createElement("div");
    this.root.className = "hud-time";
    this.root.style.display = "none";
    this.root.innerHTML = `<div class="tm-head"><b>TIME</b><span class="tm-clock">12:00</span></div>
      <input class="tm-slider" type="range" min="0" max="24" step="0.05">
      <div class="tm-row tm-presets"></div><div class="tm-row tm-speeds"></div>
      <div class="tm-foot"><kbd>←</kbd><kbd>→</kbd> hour · <kbd>T</kbd> close</div>`;
    this.slider = this.root.querySelector(".tm-slider")!;
    this.label = this.root.querySelector(".tm-clock")!;
    this.slider.addEventListener("input", () => { this.sky.hours = parseFloat(this.slider.value) % 24; this.save(); });
    const pr = this.root.querySelector(".tm-presets")!, sp = this.root.querySelector(".tm-speeds")!;
    for (const [n, h] of PRESETS) {
      const b = document.createElement("button"); b.textContent = n;
      b.onclick = () => { this.sky.hours = h; this.save(); };
      pr.append(b);
    }
    for (const [n, v] of SPEEDS) {
      const b = document.createElement("button"); b.textContent = n;
      b.onclick = () => { this.sky.speed = v; this.save(); };
      sp.append(b); this.speedBtns.push(b);
    }
    document.getElementById("ui")!.append(this.root);
  }

  private save() { try { localStorage.setItem(KEY, JSON.stringify({ h: this.sky.hours, s: this.sky.speed })); } catch { /* private mode */ } }

  toggle(on = !this.open) {
    this.open = on;
    this.root.style.display = on ? "" : "none";
    if (on && document.pointerLockElement) document.exitPointerLock();
    if (!on) this.input.lock();
  }

  /** every frame, paused or not */
  update() {
    if (this.input.hit("KeyT")) this.toggle();
    if (!this.open) return;
    if (this.input.hit("ArrowRight")) { this.sky.hours = (this.sky.hours + 0.5) % 24; this.save(); }
    if (this.input.hit("ArrowLeft")) { this.sky.hours = (this.sky.hours + 23.5) % 24; this.save(); }
    if (this.input.hit("Escape")) this.toggle(false);
    if (document.activeElement !== this.slider) this.slider.value = String(this.sky.hours);
    this.label.textContent = this.sky.clock;
    SPEEDS.forEach(([, v], i) => this.speedBtns[i].classList.toggle("on", this.sky.speed === v));
  }
}
