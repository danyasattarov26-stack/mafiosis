import { HEIGHT_RES, LITE, WORLD_D, WORLD_W, WORLD_X0, WORLD_Z0 } from "../config";
import { data } from "./data";

/** Samples per side of the global height grid (one more than cells). */
export const HNX = WORLD_W / HEIGHT_RES + 1, HNZ = WORLD_D / HEIGHT_RES + 1;
/** metres = heights[k] * HS: phones keep whole numbers of 2 cm */
export let heights: Float32Array | Int16Array = LITE() ? new Int16Array(0) : new Float32Array(HNX * HNZ);
export const HS = LITE() ? 1 / 50 : 1;

/** Fill the grid from the baked elevation (decimetres → metres). */
export function buildHeightGrid() {
  if (data.heightNX !== HNX || data.heightNZ !== HNZ) throw new Error(`height grid is ${data.heightNX}x${data.heightNZ}, expected ${HNX}x${HNZ}`);
  if (LITE()) { heights = data.heightDm; return; } // finished already
  const src = data.heightDm;
  for (let i = 0; i < HNX * HNZ; i++) heights[i] = src[i] / 10;
  data.heightDm = new Int16Array(0); // not needed any more
}

export const gridH = (i: number, j: number) => {
  i = i < 0 ? 0 : i >= HNX ? HNX - 1 : i;
  j = j < 0 ? 0 : j >= HNZ ? HNZ - 1 : j;
  return heights[j * HNX + i] * HS;
};

let outside: ((x: number, z: number) => number | null) | null = null;
/** ground beyond the Lisbon box (the islands) */
export function setOutsideHeight(f: (x: number, z: number) => number | null) { outside = f; }

/** Height of the ground, matching the rendered and physics triangles. */
export function heightAt(x: number, z: number) {
  if (outside && x < WORLD_X0 - 8000) { const h = outside(x, z); if (h !== null) return h; }
  const fx = (x - WORLD_X0) / HEIGHT_RES, fz = (z - WORLD_Z0) / HEIGHT_RES;
  const i = Math.floor(fx), j = Math.floor(fz);
  const u = fx - i, v = fz - j;
  const h00 = gridH(i, j), h10 = gridH(i + 1, j), h01 = gridH(i, j + 1), h11 = gridH(i + 1, j + 1);
  // triangles split along the (0,0)-(1,1) diagonal, like the terrain mesh and Rapier's heightfield
  if (u > v) return h00 + (h10 - h00) * u + (h11 - h10) * v;
  return h00 + (h11 - h01) * u + (h01 - h00) * v;
}

export function normalAt(x: number, z: number, out = { x: 0, y: 1, z: 0 }) {
  const e = HEIGHT_RES;
  const dx = heightAt(x + e, z) - heightAt(x - e, z);
  const dz = heightAt(x, z + e) - heightAt(x, z - e);
  const l = Math.hypot(dx, 2 * e, dz);
  out.x = -dx / l; out.y = (2 * e) / l; out.z = -dz / l;
  return out;
}
