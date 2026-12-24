// Player settings: a graphics preset (potato … ultimate), render distance, simulation range, resolution,
// shadows and a frame-rate cap. Saved in localStorage. Some parts of a preset (how many people and cars
// exist, buffer sizes, antialiasing) are fixed at boot, so changing the preset reloads the game.

export type Preset = "potato" | "low" | "medium" | "high" | "ultra" | "ultimate";
export interface PresetDef {
  label: string; quality: "low" | "medium" | "high";
  render: number; mid: number; near: number; sim: number;
  peds: number; traffic: number;
  /** cars left at the kerbs */
  parked: number; maxRes: number; shadows: boolean;
  /** building buffer sizes: near, mid, far */
  caps: [number, number, number];
  /** smallest building height drawn in the distance */
  farMinH: number;
}
export const PRESETS: Record<Preset, PresetDef> = {
  potato: { label: "Potato", quality: "low", render: 900, mid: 380, near: 200, sim: 110, peds: 14, traffic: 14, parked: 16, maxRes: 0.75, shadows: false, caps: [9000, 24000, 40000], farMinH: 16 },
  low: { label: "Low", quality: "low", render: 1600, mid: 700, near: 300, sim: 150, peds: 28, traffic: 26, parked: 30, maxRes: 1.5, shadows: false, caps: [16000, 48000, 90000], farMinH: 12 },
  medium: { label: "Medium", quality: "medium", render: 2400, mid: 800, near: 300, sim: 170, peds: 60, traffic: 36, parked: 50, maxRes: 2, shadows: true, caps: [16000, 48000, 90000], farMinH: 12 },
  high: { label: "High", quality: "high", render: 3000, mid: 900, near: 300, sim: 200, peds: 105, traffic: 46, parked: 80, maxRes: 2, shadows: true, caps: [16000, 48000, 90000], farMinH: 12 },
  ultra: { label: "Ultra", quality: "high", render: 7000, mid: 1500, near: 400, sim: 300, peds: 135, traffic: 70, parked: 120, maxRes: 2, shadows: true, caps: [24000, 90000, 220000], farMinH: 8 },
  ultimate: { label: "Ultimate", quality: "high", render: 60000, mid: 2500, near: 500, sim: 450, peds: 180, traffic: 100, parked: 180, maxRes: 2, shadows: true, caps: [30000, 160000, 600000], farMinH: 0 },
};
export const PRESET_ORDER: Preset[] = ["potato", "low", "medium", "high", "ultra", "ultimate"];
export const FPS_CAPS = [30, 60, 90, 120, 144, 165, 240, 0];

export interface Settings {
  preset: Preset;
  /** view distance, m */
  render: number;
  /** how far around you people and traffic are simulated, m */
  sim: number;
  /** 0 = automatic (holds the frame rate), else a fixed render scale */
  res: number;
  shadows: boolean;
  /** max frames per second, 0 = unlimited */
  fps: number;
}

const KEY = "lisbon.settings";
const IS_TOUCH = typeof window !== "undefined" && (matchMedia("(pointer: coarse)").matches || (navigator.maxTouchPoints > 1 && !matchMedia("(pointer: fine)").matches));

export function defaults(preset: Preset): Settings {
  const p = PRESETS[preset];
  return { preset, render: p.render, sim: p.sim, res: 0, shadows: p.shadows, fps: 60 };
}

/** a phone that ran out of memory reloads the page without a word: the note left while loading is still there, so go lighter */
const TRY = "glr7.loading";
export let wentLighter = false;
/** how far the game had got when the phone shut it down */
const AT = "glr7.at", IOS = typeof navigator !== "undefined" && IS_TOUCH && /iPhone|iPad|iPod|Mac/.test(navigator.userAgent);
export const stoppedAt = (() => { try { return localStorage.getItem(AT) ?? "?"; } catch { return "?"; } })();
export const at = (s: string) => { if (IS_TOUCH) try { localStorage.setItem(AT, s); } catch { /* private mode */ } };
function crashed() { const t = +(localStorage.getItem(TRY) || 0); localStorage.setItem(TRY, String(Date.now())); return (wentLighter = t > 0 && Date.now() - t < 5 * 60000); }
const note = (on: boolean) => { try { if (on) localStorage.setItem(TRY, String(Date.now())); else localStorage.removeItem(TRY); } catch { /* private mode */ } };
if (typeof window !== "undefined" && IS_TOUCH) { // leaving or switching away is no crash
  window.addEventListener("pagehide", () => note(false));
  document.addEventListener("visibilitychange", () => note(!document.hidden));
  setInterval(() => { if (!document.hidden) note(true); }, 60000);
}

function load(): Settings {
  const first: Preset = (window as any).patch?.quality === "low" ? "low" : IOS ? "potato" : IS_TOUCH ? "low" : "high";
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "null");
    if (IS_TOUCH && crashed()) { const d = defaults("potato"); localStorage.setItem(KEY, JSON.stringify(d)); return d; }
    if (s && PRESETS[s.preset as Preset]) return { ...defaults(s.preset), ...s };
  } catch { /* first visit */ }
  return defaults(first);
}

export const SETTINGS: Settings = load();
/** a phone with very little memory: the smallest city, cast and pictures */
export const TINY = IS_TOUCH && SETTINGS.preset === "potato";
export const preset = () => PRESETS[SETTINGS.preset];
export function saveSettings() { try { localStorage.setItem(KEY, JSON.stringify(SETTINGS)); } catch { /* private mode */ } }
