// Your game, kept in this browser: money, where you were, the hour, weapons and the jobs you've finished.
import type { Tune } from "../vehicles/tuning";
export interface SaveGame { v: 1; money: number; x: number; z: number; hour: number; armour: number; done: string[]; guns: [string, number, number][]; when: number; tuned?: { key: string; tune: Tune }; outfit?: string; wardrobe?: string[] }
const KEY = "glr7.save";
export function readSave(): SaveGame | null { try { const s = JSON.parse(localStorage.getItem(KEY) ?? "null"); return s && s.v === 1 && Number.isFinite(s.x) && Number.isFinite(s.z) && Array.isArray(s.done) ? s : null; } catch { return null; } }
export function writeSave(s: SaveGame) { try { localStorage.setItem(KEY, JSON.stringify(s)); return true; } catch { return false; } }
export function clearSave() { try { localStorage.removeItem(KEY); } catch { /* private mode */ } }
