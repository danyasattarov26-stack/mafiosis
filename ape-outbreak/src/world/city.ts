import * as THREE from 'three';
import { Box, BoxKind, BoxWorld } from '../sim/boxworld';

export interface CityLayout {
  boxes: Box[]; spawn: THREE.Vector3; computer: THREE.Vector3; stall: THREE.Vector3;
  billboard: THREE.Vector3; zombieGates: THREE.Vector3[]; bounds: number;
}

/** mulberry32, the same generator as the dinosaur game */
export function rng(seed: number) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export const STOREY = 3;
export const PITCH = 36, BLOCK = 26;
export const BLOCK_CENTERS = [-72, -36, 0, 36, 72];
export const SPAWN_STOREYS = 5;

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** the rooftop desks are gorilla height: a crouched ape's eyes are about 0.85 m up */
export const DESK_H = 0.55;

export function buildCity(seed = 1): CityLayout {
  const r = rng(seed);
  const boxes: Box[] = [];
  const add = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, kind: BoxKind) =>
    boxes.push({ min: V(Math.min(x0, x1), y0, Math.min(z0, z1)), max: V(Math.max(x0, x1), y1, Math.max(z0, z1)), kind });
  const buildings: Box[] = [];

  const building = (x0: number, z0: number, x1: number, z1: number, storeys: number, withExtras = true) => {
    const h = storeys * STOREY;
    add(x0, 0, z0, x1, h, z1, 'building');
    const b = boxes[boxes.length - 1];
    buildings.push(b);
    if (!withExtras) return;
    // ledges along one face at every storey, a fire escape on another
    const faces = [0, 1, 2, 3];
    const lf = faces[Math.floor(r() * 4)];
    const ef = (lf + 1 + Math.floor(r() * 3)) % 4;
    for (let k = 1; k < storeys; k++) {
      const y = k * STOREY;
      faceBox(x0, z0, x1, z1, lf, 0.5, 0.5, y - 0.25, y, 'ledge');
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
      if (ef === 0 || ef === 1) { // ±x faces: platform spans z around the middle
        const x = ef === 0 ? x0 : x1, s = ef === 0 ? -1 : 1;
        add(x, y - 0.15, cz - 2, x + s * 1.2, y, cz + 2, 'ledge');
      } else {
        const z = ef === 2 ? z0 : z1, s = ef === 2 ? -1 : 1;
        add(cx - 2, y - 0.15, z, cx + 2, y, z + s * 1.2, 'ledge');
      }
    }
  };
  const faceBox = (x0: number, z0: number, x1: number, z1: number, face: number, depth: number, inset: number, y0: number, y1: number, kind: BoxKind) => {
    if (face === 0) add(x0 - depth, y0, z0 + inset, x0, y1, z1 - inset, kind);
    else if (face === 1) add(x1, y0, z0 + inset, x1 + depth, y1, z1 - inset, kind);
    else if (face === 2) add(x0 + inset, y0, z0 - depth, x1 - inset, y1, z0, kind);
    else add(x0 + inset, y0, z1, x1 - inset, y1, z1 + depth, kind);
  };

  const half = BLOCK / 2 - 1; // 1 m sidewalk round each block
  for (const bx of BLOCK_CENTERS) for (const bz of BLOCK_CENTERS) {
    if (bx === 0 && bz === 0) { building(-half, -half, half, half, SPAWN_STOREYS, false); continue; }
    const storeys = () => 4 + Math.floor(r() * 5);
    const x0 = bx - half, x1 = bx + half, z0 = bz - half, z1 = bz + half;
    const layout = r();
    if (layout < 0.45) { // two buildings split along x or z
      const g = 2 + r() * 3, alongX = r() < 0.5;
      const m = (alongX ? bx : bz) + (r() - 0.5) * 6;
      if (alongX) { building(x0, z0, m - g / 2, z1, storeys()); building(m + g / 2, z0, x1, z1, storeys()); }
      else { building(x0, z0, x1, m - g / 2, storeys()); building(x0, m + g / 2, x1, z1, storeys()); }
    } else if (layout < 0.8) { // four in a 2x2
      const gx = 2 + r() * 3, gz = 2 + r() * 3;
      const mx = bx + (r() - 0.5) * 4, mz = bz + (r() - 0.5) * 4;
      building(x0, z0, mx - gx / 2, mz - gz / 2, storeys());
      building(mx + gx / 2, z0, x1, mz - gz / 2, storeys());
      building(x0, mz + gz / 2, mx - gx / 2, z1, storeys());
      building(mx + gx / 2, mz + gz / 2, x1, z1, storeys());
    } else { // three: one long, two short
      const g = 2 + r() * 3, g2 = 2 + r() * 3;
      const m = bx + (r() - 0.5) * 4, mz = bz + (r() - 0.5) * 4;
      building(x0, z0, m - g / 2, z1, storeys());
      building(m + g / 2, z0, x1, mz - g2 / 2, storeys());
      building(m + g / 2, mz + g2 / 2, x1, z1, storeys());
    }
  }

  // water towers on three rooftops
  const others = buildings.slice(1);
  for (let i = 0; i < 3; i++) {
    const b = others[Math.floor(r() * others.length)];
    const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2;
    add(cx - 1.5, b.max.y, cz - 1.5, cx + 1.5, b.max.y + 6, cz + 1.5, 'tower');
  }

  // a collapsed overpass: slabs stepping up along the street at z = -18
  for (let i = 0; i < 12; i++) add(-50 + i * 2, 0, -22, -48 + i * 2, 0.6 * (i + 1), -14, 'prop');

  const zombieGates = [V(-95, 0, 0), V(95, 0, 0), V(0, 0, -95), V(0, 0, 95), V(-95, 0, -95), V(95, 0, 95), V(-95, 0, 95), V(95, 0, -95)];

  // wrecked cars and buses on the streets
  const streets = [-54, -18, 18, 54];
  const clearOfGates = (x: number, z: number) => zombieGates.every(g => Math.hypot(g.x - x, g.z - z) > 10);
  const ramp = (x: number, z: number) => x > -54 && x < -22 && z > -26 && z < -10;
  for (const s of streets) for (const along of [0, 1]) {
    const n = 4 + Math.floor(r() * 4);
    for (let i = 0; i < n; i++) {
      const t = -95 + r() * 190, side = (r() < 0.5 ? -1 : 1) * (1.5 + r() * 2);
      const bus = r() < 0.15;
      const L = bus ? 11 : 4.2, W = bus ? 2.6 : 1.9, H = bus ? 3.2 : 1.5;
      const x = along ? s + side : t, z = along ? t : s + side;
      if (!clearOfGates(x, z) || ramp(x, z)) continue;
      if (along) add(x - W / 2, 0, z - L / 2, x + W / 2, H, z + L / 2, bus ? 'bus' : 'car');
      else add(x - L / 2, 0, z - W / 2, x + L / 2, H, z + W / 2, bus ? 'bus' : 'car');
    }
  }

  // the fence round the city
  add(100, 0, -101, 101, 40, 101, 'wall');
  add(-101, 0, -101, -100, 40, 101, 'wall');
  add(-100, 0, 100, 100, 40, 101, 'wall');
  add(-100, 0, -101, 100, 40, -100, 'wall');

  const roof = SPAWN_STOREYS * STOREY;
  const computer = V(-7, roof, -7), stall = V(7, roof, -7), billboard = V(0, roof, 9);
  add(computer.x - 1, roof, computer.z - 0.5, computer.x + 1, roof + DESK_H, computer.z + 0.5, 'prop');
  add(stall.x - 1, roof, stall.z - 0.5, stall.x + 1, roof + DESK_H, stall.z + 0.5, 'prop');

  return { boxes, spawn: V(0, roof, 0), computer, stall, billboard, zombieGates, bounds: 100 };
}

/** out of bounds, or stuck inside a box for over 1 s */
export function needsRespawn(world: BoxWorld, p: THREE.Vector3, stuckFor: number): boolean {
  return world.outOfBounds(p) || stuckFor > 1;
}
