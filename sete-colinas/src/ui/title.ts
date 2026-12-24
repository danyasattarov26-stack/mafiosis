// The front door: the city at golden hour behind the name, and Continue / New game / Settings / Controls.
import * as THREE from "three";
import type { SaveGame } from "../game/save";
/** slow camera moves over the city: from, to (x, height above sea, z) and where it looks */
const SHOTS: [THREE.Vector3Tuple, THREE.Vector3Tuple, THREE.Vector3Tuple, THREE.Vector3Tuple][] = [
  [[1750, 95, 2950], [1960, 120, 2760], [2300, 90, 2345], [2305, 88, 2343]],
  [[2110, 5.5, 3100], [2082, 5, 3088], [2040, 13, 3040], [2020, 14, 2990]],
  [[2010, 30, 3215], [2075, 22, 3150], [2030, 24, 2950], [2030, 22, 2950]],
];
export class Title {
  open = true; private root: HTMLElement; private t = 0; private el: HTMLElement[] = []; private sel = 0; private cam = [0, 0, 0, 0, 0, 0];
  constructor(save: SaveGame | null, jobs: number, room: string, on: { play(fresh: boolean): void; friends(): void; settings(): void; help(): void }) {
    const r = this.root = document.createElement("div"); r.className = "tt"; const when = save ? `Day at ${String(Math.floor(save.hour)).padStart(2, "0")}:${String(Math.floor((save.hour % 1) * 60)).padStart(2, "0")} · €${Math.round(save.money).toLocaleString("en")} · ${save.done.length}/${jobs} jobs` : "";
    r.innerHTML = `<div class="tt-in"><div class="tt-name">GLR<b>7</b></div><div class="tt-sub">Grand Lisbon Recreation 7</div><nav>${save ? `<button data-k="go">Continue<small>${when}</small></button>` : ""}<button data-k="new">New game</button><button data-k="mates">${room ? "Join your friends" : "Play with friends"}<small>${room ? `Room ${room}` : "Up to four of you, by link"}</small></button><button data-k="set">Settings</button><button data-k="help">Controls</button></nav><p class="tt-ask" hidden>Start over? Your saved game will be replaced. <button data-k="yes">Start over</button><button data-k="no">Keep it</button></p></div>`;
    document.getElementById("ui")!.append(r); this.el = [...r.querySelectorAll<HTMLElement>("nav button")];
    const ask = r.querySelector<HTMLElement>(".tt-ask")!, act: Record<string, () => void> = { go: () => this.close(() => on.play(false)), new: () => (save ? (ask.hidden = false) : this.close(() => on.play(true))), yes: () => this.close(() => on.play(true)), no: () => (ask.hidden = true), mates: () => this.close(() => on.friends()), set: on.settings, help: on.help };
    r.addEventListener("click", (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>("[data-k]"); if (b) act[b.dataset.k!](); });
    window.addEventListener("keydown", this.key, true); this.mark(room ? this.el.findIndex((b) => b.dataset.k === "mates") : 0);
  }
  private key = (e: KeyboardEvent) => {
    const st = document.querySelector<HTMLElement>(".hud-settings"); if (!this.open || (st && st.style.display !== "none") || document.querySelector(".hud-help.on")) return; const c = e.code;
    if (c === "ArrowDown" || c === "KeyS") this.mark(this.sel + 1); else if (c === "ArrowUp" || c === "KeyW") this.mark(this.sel - 1); else if (c === "Enter" || c === "Space") this.el[this.sel].click(); else if (c !== "Escape" && c !== "F1") { e.stopPropagation(); return; } else return;
    e.preventDefault(); e.stopPropagation();
  };
  private mark(i: number) { this.sel = (i + this.el.length) % this.el.length; this.el[this.sel].focus({ preventScroll: true }); }
  private close(then: () => void) { if (!this.open) return; this.open = false; window.removeEventListener("keydown", this.key, true); this.root.classList.add("out"); setTimeout(() => this.root.remove(), 900); then(); }
  /** where the camera is while the menu is up */
  camera(dt: number) {
    this.t += dt; const L = 16, k = Math.floor(this.t / L) % SHOTS.length, f = (this.t % L) / L, s = SHOTS[k]; this.root.style.setProperty("--dip", String(Math.max(0, 1 - Math.min(f, 1 - f) * L * 1.1)));
    for (let i = 0; i < 3; i++) { this.cam[i] = s[0][i] + (s[1][i] - s[0][i]) * f; this.cam[i + 3] = s[2][i] + (s[3][i] - s[2][i]) * f; } return this.cam as [number, number, number, number, number, number];
  }
}
