// What stands along the kerbs: a slot every car's length on both sides of a street, each with a parked car, a row
// of scooters, the big street bins, or nothing. The same every time (it comes from the road's number).
import { nodes, type RoadEdge } from "./roads";
import { heightAt } from "./heightmap";
import { districtAt, inAirfield, landDistance } from "./layout";
import { occAt } from "./cityGen";
import { ARCH } from "./praca";

export type KerbKind = "car" | "scooters" | "bins" | "free";
export interface Slot { id: number; e: RoadEdge; side: 1 | -1; t: number; x: number; y: number; z: number; yaw: number; pitch: number; kind: KerbKind; r: number; gone?: boolean }
const hash = (a: number, b: number) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
/** how far the middle of a parked car is from the middle of the road: two wheels up on the pavement, as they do */
export const parkOffset = (e: RoadEdge) => e.width / 2 + 0.22;
export const parksCars = (e: RoadEdge) => (e.kind === "street" || e.kind === "avenue") && !e.bridge && !e.tram && e.width >= 6 && e.len > 26;

const cache = new WeakMap<RoadEdge, Slot[]>();
export function slots(e: RoadEdge): Slot[] {
  let l = cache.get(e); if (l) return l;
  cache.set(e, (l = []));
  const id = (e.a * 31 + e.b) % 99991;
  if (!parksCars(e)) return l;
  const a = nodes[e.a], b = nodes[e.b], mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
  const d = districtAt(mx, mz); if (inAirfield(mx, mz) || d === "monsanto") return l;
  const full = d === "baixa" || d === "alfama" || d === "bairro" ? 0.84 : d === "avenidas" ? 0.72 : 0.5;
  const tx = (b.x - a.x) / e.len, tz = (b.z - a.z) / e.len, off = parkOffset(e), step = 5.35;
  for (const side of [1, -1] as const) for (let t = 10.5, k = 0; t < e.len - 10; t += step, k++) {
    const r = hash(id * 1.7 + side * 0.31, k + 0.5), x = a.x + tx * t - tz * off * side, z = a.z + tz * t + tx * off * side;
    if (landDistance(x, z) < 4 || Math.hypot(x - ARCH.x, z - ARCH.z) < 16) continue;
    if (occAt(x - tz * side * 1.1, z + tx * side * 1.1)) continue; // no pavement here: the wall is at the kerb
    const kind: KerbKind = r < full ? "car" : r < full + 0.07 ? "scooters" : r < full + 0.115 ? "bins" : "free";
    const f = e.oneway ? 1 : side; // facing the way their side of the road goes (a few don't)
    const back = hash(id, k + 77) < 0.06 ? Math.PI : 0;
    l.push({ id: id * 64 + (side > 0 ? 32 : 0) + (k & 31), e, side, t, x, y: heightAt(x, z), z, yaw: Math.atan2(tx * f, tz * f) + back + (hash(k, id) - 0.5) * 0.05,
      pitch: Math.atan2(heightAt(x - tx * f * 1.4, z - tz * f * 1.4) - heightAt(x + tx * f * 1.4, z + tz * f * 1.4), 2.8) * (back ? -1 : 1), kind, r: hash(id * 3.1 + k, side * 5.3) });
  }
  return l;
}
