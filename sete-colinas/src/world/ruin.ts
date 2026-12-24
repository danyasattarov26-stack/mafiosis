// What the tsunami leaves of the city. Nothing here is remembered item by item: whether a tree fell, a wall gave way or
// a shop was gutted follows from how deep the water has stood there, how long ago its front came by, and the place
// itself. So a street you come back to, or see for the first time an hour later, is wrecked the same way.
import { arriveAt, peakSurge, tsunami } from "./sea";
import { heightAt } from "./heightmap";
import { mud } from "./lampfield";
import { Style, type Building } from "./cityGen";

/** `t`: seconds on the sea's clock (it keeps counting once the sea is calm again); `v`: goes up whenever there's more to redraw */
export const ruin = { on: false, t: -1, v: 0 };
const h2 = (a: number, b: number) => { const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return s - Math.floor(s); };

/** seconds since the front came by (below zero: not yet) */
export const since = (x: number, z: number) => (ruin.on ? ruin.t - arriveAt(x, z) : -1);
/** the deepest the water has stood here so far, metres */
export function peak(x: number, z: number, g = heightAt(x, z)) {
  if (!ruin.on || g > 11) return 0; const ta = arriveAt(x, z), a = ruin.t - ta; if (!(a > 0)) return 0;
  return Math.max(0, tsunami.amp * (0.55 + 0.45 * Math.exp(-ta / 420)) * peakSurge(a) - Math.max(0, g));
}
export const swept = (x: number, z: number, d = 0.45) => ruin.on && peak(x, z) > d;

/** the way the front ran here */
export function runs(x: number, z: number): [number, number] {
  const e = 45, h = arriveAt(x, z), s = (a: number, b: number) => (a < 1e6 ? (b < 1e6 ? a - b : a - h) : b < 1e6 ? h - b : 0), gx = s(arriveAt(x + e, z), arriveAt(x - e, z)), gz = s(arriveAt(x, z + e), arriveAt(x, z - e)), l = Math.hypot(gx, gz);
  return l > 1e-3 ? [gx / l, gz / l] : [1, 0];
}

/** low, light buildings give way where it is deep: seconds since this one started to go, or -1 while it stands */
export function collapsed(b: Building) {
  if (!ruin.on || b.h > 13 || b.h < 2 || b.always || b.name >= 0 || b.style === Style.Stone || b.w * b.d > 900) return -1;
  const p = peak(b.x, b.z); if (p < 1.5) return -1;
  const weak = Math.min(1, (p - 1.2) / 3) * (b.h < 7.5 ? 0.6 : b.h < 10.5 ? 0.34 : 0.16), r = h2(b.x, b.z); if (r > weak) return -1;
  return since(b.x, b.z) - 3 - r / weak * 48;
}
/** ground floor smashed in */
export const gutted = (b: Building) => ruin.on && peak(b.x, b.z) > 0.9;

/** how far something standing has been pushed over: 0 upright … 1 flat; `hold`: how well it's rooted */
export function felled(x: number, z: number, hold: number, slow = 2.4) {
  if (!ruin.on) return 0; const p = peak(x, z); if (p < 0.9) return 0;
  const r = h2(x * 1.3, z), k = Math.min(1, p / 4) * (1 - hold); if (r > k) return 0;
  const a = (since(x, z) - 1 - r / k * 22) / slow; return a <= 0 ? 0 : a >= 1 ? 1 : a * a * (3 - 2 * a);
}

/** mud up to where the water stood, round here; `k`: how much of it is still there */
export function stain(x: number, z: number, k: number) {
  if (!ruin.on) { mud.y = 0; return; }
  let top = 0; for (const [i, j] of [[0, 0], [70, 0], [-70, 0], [0, 70], [0, -70], [160, 160], [-160, 160], [160, -160], [-160, -160]]) top = Math.max(top, peak(x + i, z + j, 0));
  mud.x = top; mud.y = top > 0.2 ? k : 0;
}
