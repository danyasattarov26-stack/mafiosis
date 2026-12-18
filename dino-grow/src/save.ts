/*
  Keeping his progress: on the device every time something changes, and in Patch's cloud
  (when he's signed in on Patch) every few seconds, so clearing Safari doesn't lose it.
*/
import { load, stepOf, type Progress } from './game/progress';

const KEY = 'dino-grow:progress';
const CLOUD = 'progress';
const patch = () => (window as any).patch;

/** how far along a save is, to pick the better of two */
const score = (p: Progress) => p.done.length * 1000 + p.seen.length * 10 + stepOf(p) + (p.vine ? 1 : 0);

export function loadLocal(): Progress {
  try { return load(JSON.parse(localStorage.getItem(KEY) || 'null')); } catch { return load(null); }
}

/** the cloud save, if he's signed in and has one */
export async function loadCloud(): Promise<Progress | null> {
  try {
    const pt = patch(); if (!pt?.saves) return null;
    const who = await pt.getPlayer?.(); if (!who) return null;
    const raw = await pt.saves.get(CLOUD);
    return raw ? load(raw) : null;
  } catch { return null; }
}

/** the further along of the two */
export const better = (a: Progress, b: Progress | null) => (b && score(b) > score(a) ? b : a);

let last = 0, timer: number | undefined, cloudOk = true;
export function save(p: Progress, now = false) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* private mode */ }
  const t = Date.now();
  if (!cloudOk) return;
  if (now || t - last > 8000) { last = t; pushCloud(p); }
  else { clearTimeout(timer); timer = window.setTimeout(() => { last = Date.now(); pushCloud(p); }, 8000); }
}
async function pushCloud(p: Progress) {
  try {
    const pt = patch(); if (!pt?.saves) return;
    const who = await pt.getPlayer?.(); if (!who) return;
    const copy = JSON.parse(JSON.stringify(p));
    await pt.saves.update(CLOUD, (old: unknown) => (old && score(load(old)) > score(copy) ? undefined : copy));
  } catch (e: any) { if (e?.code === 'not_signed_in') cloudOk = false; }
}

export function wipe() {
  try { localStorage.removeItem(KEY); } catch { /* private mode */ }
  try { patch()?.saves?.delete?.(CLOUD); } catch { /* none */ }
}
