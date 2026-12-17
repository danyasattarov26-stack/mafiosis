import * as THREE from 'three';
import type { Box, BoxKind } from '../sim/boxworld';

export type AreaId = 'city' | 'hub' | 'l1' | 'l2' | 'l3' | 'l4';
export type MonsterKind = 'stretcher' | 'still' | 'gulper' | 'leviathan' | 'colossus';
export const AREA_X = { hub: 1000, l1: 1400, l2: 1800, l3: 2400, l4: 3200 } as const;

export interface Area { id: AreaId; min: THREE.Vector3; max: THREE.Vector3; spawn: THREE.Vector3; floorY: number; dark: boolean; fog: [string, number, number] }
export type ObjDef = { kind: 'button' | 'hold'; at: THREE.Vector3 } | { kind: 'fuse'; at: THREE.Vector3; socket: THREE.Vector3 };
export interface ScareDef { at: THREE.Vector3; r: number; kind: 'lights' | 'silhouette' | 'slam' | 'face' | 'eye' }
export interface LevelDef {
  n: 1 | 2 | 3 | 4; name: string; area: Area; boxes: Box[]; start: THREE.Vector3;
  cage: { min: THREE.Vector3; max: THREE.Vector3; at: THREE.Vector3 }; revive: THREE.Vector3; exit: THREE.Vector3;
  objectives: ObjDef[]; monsters: { kind: MonsterKind; at: THREE.Vector3; path: THREE.Vector3[] }[];
  scares: ScareDef[]; lights: THREE.Vector3[]; ceilingY: number;
}
export interface HubDef { area: Area; boxes: Box[]; computer: THREE.Vector3 }

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** a little builder in level-local coordinates, shifted by the area's x */
function builder(ox: number) {
  const boxes: Box[] = [];
  const P = (x: number, y: number, z: number) => V(x + ox, y, z);
  const add = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, kind: BoxKind) =>
    boxes.push({ min: V(Math.min(x0, x1) + ox, Math.min(y0, y1), Math.min(z0, z1)), max: V(Math.max(x0, x1) + ox, Math.max(y0, y1), Math.max(z0, z1)), kind });
  /** a wall along x (at z) or along z (at x), 0.3 m thick, with door gaps [from, to] */
  const wallX = (x0: number, x1: number, z: number, h: number, gaps: [number, number][] = [], kind: BoxKind = 'wall', y0 = 0) => {
    let a = x0;
    for (const [g0, g1] of [...gaps].sort((p, q) => p[0] - q[0])) { if (g0 > a) add(a, y0, z - 0.15, g0, y0 + h, z + 0.15, kind); a = g1; }
    if (a < x1) add(a, y0, z - 0.15, x1, y0 + h, z + 0.15, kind);
  };
  const wallZ = (z0: number, z1: number, x: number, h: number, gaps: [number, number][] = [], kind: BoxKind = 'wall', y0 = 0) => {
    let a = z0;
    for (const [g0, g1] of [...gaps].sort((p, q) => p[0] - q[0])) { if (g0 > a) add(x - 0.15, y0, a, x + 0.15, y0 + h, g0, kind); a = g1; }
    if (a < z1) add(x - 0.15, y0, a, x + 0.15, y0 + h, z1, kind);
  };
  /** a cage of bars: four walls and a roof, around [x0,x1]×[z0,z1] standing on y0 */
  const cage = (x0: number, z0: number, x1: number, z1: number, y0: number) => {
    wallX(x0, x1, z0, 2.4, [], 'cage', y0); wallX(x0, x1, z1, 2.4, [], 'cage', y0);
    wallZ(z0, z1, x0, 2.4, [], 'cage', y0); wallZ(z0, z1, x1, 2.4, [], 'cage', y0);
    add(x0, y0 + 2.4, z0, x1, y0 + 2.6, z1, 'cage');
    return { min: P(x0, y0, z0), max: P(x1, y0 + 2.4, z1), at: P((x0 + x1) / 2, y0 + 0.9, (z0 + z1) / 2) };
  };
  return { boxes, P, add, wallX, wallZ, cage };
}

function area(id: AreaId, ox: number, x0: number, x1: number, z0: number, z1: number, y1: number, spawn: THREE.Vector3, fog: [string, number, number], floorY = 0): Area {
  return { id, min: V(x0 + ox, -1, z0), max: V(x1 + ox, y1, z1), spawn, floorY, dark: true, fog };
}

export function buildHub(): HubDef {
  const b = builder(AREA_X.hub);
  // a dark freight-lift lobby, 16 x 16 m
  b.wallX(-8, 8, -8, 4); b.wallX(-8, 8, 8, 4); b.wallZ(-8, 8, -8, 4); b.wallZ(-8, 8, 8, 4);
  b.add(-8, 4, -8, 8, 4.4, 8, 'ceil');
  // lift doors (the four levels) along the back wall, and crates to sit on
  for (const x of [-5, -1.7, 1.7, 5]) b.add(x - 1.2, 0, -7.85, x + 1.2, 3, -7.6, 'metal');
  b.add(5, 0, 4, 7, 1, 7, 'prop');
  b.add(-1, 0, -4, 1, 0.55, -3, 'prop'); // the computer desk
  const spawn = b.P(0, 0.05, 3);
  return { area: area('hub', AREA_X.hub, -10, 10, -10, 10, 8, spawn, ['#05060a', 2, 26]), boxes: b.boxes, computer: b.P(0, 0, -3.5) };
}

function level1(): LevelDef {
  const ox = AREA_X.l1, b = builder(ox);
  const H = 5; // tunnel ceiling
  // shell: two tunnels either side of a raised platform, everything under one ceiling
  b.wallX(-60, 60, -13, H); b.wallX(-60, 60, 13, H); b.wallZ(-13, 13, -60, H); b.wallZ(-13, 13, 60, H);
  b.add(-60, H, -13, 60, H + 0.5, 13, 'ceil');
  b.add(-40, 0, -6, 40, 1, 6, 'floor'); // the platform, 1 m up
  for (let x = -32; x <= 32; x += 8) for (const z of [-3, 3]) b.add(x - 0.3, 1, z - 0.3, x + 0.3, H, z + 0.3, 'wall'); // pillars
  // the stopped train in tunnel A, a door facing the platform
  b.add(10, 0, -11.5, 30, 0.4, -6.6, 'metal');
  b.add(10, 2.9, -11.5, 30, 3.2, -6.6, 'metal');
  b.wallX(10, 30, -11.4, 2.5, [], 'metal', 0.4);
  b.wallX(10, 30, -6.7, 2.5, [[18, 20.5]], 'metal', 0.4);
  b.wallZ(-11.5, -6.6, 10, 2.5, [], 'metal', 0.4); b.wallZ(-11.5, -6.6, 30, 2.5, [], 'metal', 0.4);
  // ticket booth at the platform's east end (glass front)
  b.wallX(34, 40, -3, 2.6, [], 'wall', 1); b.wallX(34, 40, 3, 2.6, [], 'wall', 1); b.wallZ(-3, 3, 40, 2.6, [], 'wall', 1);
  b.wallZ(-3, 3, 34, 2.6, [[-1, 1]], 'glass', 1);
  // signal room at the far end of tunnel B
  b.wallX(44, 54, 6.3, H, [[47, 49]]); b.wallZ(6.3, 12.8, 44, H);
  // maintenance cage at the end of tunnel B
  const cage = b.cage(56, 7, 59, 11, 0);
  // stairs gate at the platform's west end
  b.wallZ(-6, 6, -41, H, [[-1.2, 1.2]], 'metal', 1);
  return {
    n: 1, name: 'LINE 9', ceilingY: H,
    area: area('l1', ox, -62, 62, -15, 15, 8, b.P(-34, 1.05, 0), ['#06080a', 1, 30]),
    boxes: b.boxes, start: b.P(-34, 1.05, 0), cage, revive: b.P(0, 1.05, -5.4), exit: b.P(-40.6, 1.05, 0),
    objectives: [
      { kind: 'button', at: b.P(39.6, 2.1, 0) },
      { kind: 'button', at: b.P(20, 1.4, -11.1) },
      { kind: 'button', at: b.P(53.6, 1.2, 9.5) },
    ],
    monsters: [{ kind: 'stretcher', at: b.P(40, 0.05, -9), path: [b.P(40, 0.05, -9), b.P(-55, 0.05, -9), b.P(-55, 0.05, 9), b.P(40, 0.05, 9), b.P(36, 1.05, 0), b.P(-20, 1.05, 0)] }],
    scares: [
      { at: b.P(19, 0.4, -6), r: 2, kind: 'lights' },
      { at: b.P(-20, 1, 0), r: 3, kind: 'silhouette' },
      { at: b.P(48, 0, 6.3), r: 2, kind: 'slam' },
      { at: b.P(33, 1, 0), r: 2.5, kind: 'face' },
    ],
    lights: [b.P(-30, 4.6, 0), b.P(0, 4.6, 0), b.P(30, 4.6, 0)],
  };
}

function level2(): LevelDef {
  const ox = AREA_X.l2, b = builder(ox);
  const H = 3.4;
  b.wallX(-40, 40, -30, H); b.wallX(-40, 40, 30, H); b.wallZ(-30, 30, -40, H); b.wallZ(-30, 30, 40, H);
  b.add(-40, H, -30, 40, H + 0.4, 30, 'ceil');
  // the main hall (z -4..4) and two cross corridors (x ±16..24); rooms between, with doors
  b.wallX(-40, -24, 4, H, [[-31, -29]]); b.wallX(-16, 16, 4, H, [[-1, 1]]); b.wallX(24, 40, 4, H, [[29, 31]]);
  b.wallX(-40, -24, -4, H, [[-31, -29]]); b.wallX(-16, 16, -4, H, [[-1, 1]]); b.wallX(24, 40, -4, H, [[29, 31]]);
  for (const x of [-24, -16, 16, 24]) { b.wallZ(4, 30, x, H, [[14, 16]]); b.wallZ(-30, -4, x, H, [[-16, -14]]); }
  // beds and cabinets to hide behind
  for (const [x0, z0] of [[-35, 8], [-35, 14], [-35, 20], [-8, 10], [0, 10], [8, 10], [-8, 18], [8, 18], [33, 10], [33, 18]]) b.add(x0, 0, z0, x0 + 2, 0.7, z0 + 1, 'prop');
  b.add(-3, 0, -18, 3, 1, -14, 'prop'); // operating table
  b.add(-36, 0, -10, -30, 1.1, -8, 'prop'); // nurses' desk
  b.add(26, 0, -27, 38, 2, -25.6, 'metal'); // generator
  const cage = b.cage(8, -26, 12, -21, 0);
  return {
    n: 2, name: 'ST. HOLLOW', ceilingY: H,
    area: area('l2', ox, -42, 42, -32, 32, 6, b.P(-36, 0.05, 0), ['#0a0809', 1, 22]),
    boxes: b.boxes, start: b.P(-36, 0.05, 0), cage, revive: b.P(-33, 1.15, -8.8), exit: b.P(-39.4, 0.05, 0),
    objectives: [
      { kind: 'fuse', at: b.P(-30, 0.75, 24), socket: b.P(28, 1.4, -25.2) },
      { kind: 'fuse', at: b.P(0, 0.75, 26), socket: b.P(32, 1.4, -25.2) },
      { kind: 'fuse', at: b.P(34, 0.75, 22), socket: b.P(36, 1.4, -25.2) },
    ],
    monsters: [{ kind: 'still', at: b.P(10, 0.05, 0), path: [b.P(10, 0.05, 0), b.P(20, 0.05, 20), b.P(-20, 0.05, 20), b.P(-20, 0.05, -20), b.P(20, 0.05, -20)] }],
    scares: [
      { at: b.P(-30, 0, 4), r: 2, kind: 'slam' },
      { at: b.P(0, 0, 4), r: 2, kind: 'lights' },
      { at: b.P(20, 0, 0), r: 3, kind: 'silhouette' },
      { at: b.P(30, 0, -4), r: 2, kind: 'face' },
    ],
    lights: [b.P(-30, 3.1, 0), b.P(0, 3.1, 0), b.P(20, 3.1, 15), b.P(30, 3.1, -15)],
  };
}

function level3(): LevelDef {
  const ox = AREA_X.l3, b = builder(ox);
  // scaffold towers along a 400 m trench; you live up on the gantries, the sea floor is far below
  const tower = (x: number, z: number, top: number) => {
    for (const [dx, dz] of [[-3.5, -3.5], [3.5, -3.5], [-3.5, 3.5], [3.5, 3.5]]) b.add(x + dx - 0.25, 0, z + dz - 0.25, x + dx + 0.25, top, z + dz + 0.25, 'metal');
    b.add(x - 4, top - 0.4, z - 4, x + 4, top, z + 4, 'metal');
    b.add(x - 4, top - 12.4, z - 4, x + 4, top - 12, z + 4, 'metal'); // a lower deck to fall onto
    for (let y = 4; y < top - 1; y += 2.5) b.add(x + 3.6, y - 0.08, z - 0.6, x + 4.1, y + 0.08, z + 0.6, 'metal'); // ladder rungs
  };
  /** a gantry between two deck tops: flat segments stepping down or up */
  const gantry = (x0: number, z0: number, y0: number, x1: number, z1: number, y1: number) => {
    const n = 8;
    for (let i = 0; i < n; i++) {
      const xa = x0 + ((x1 - x0) * i) / n, xb = x0 + ((x1 - x0) * (i + 1)) / n;
      const za = z0 + ((z1 - z0) * (i + 0.5)) / n, y = y0 + ((y1 - y0) * (i + 0.5)) / n;
      b.add(Math.min(xa, xb), y - 0.3, za - 0.7, Math.max(xa, xb), y, za + 0.7, 'metal');
    }
  };
  b.add(-192, 38, -7, -174, 40, 7, 'metal'); // start platform
  const T: [number, number, number][] = [[-150, 14, 46], [-100, -14, 52], [-50, 14, 44], [0, -14, 56], [50, 14, 48], [100, -14, 54], [150, 14, 50], [185, 0, 60]];
  for (const [x, z, top] of T) tower(x, z, top);
  gantry(-174, 0, 40, -154, 14, 46);
  for (let i = 0; i < T.length - 1; i++) gantry(T[i][0] + 4, T[i][1], T[i][2], T[i + 1][0] - 4, T[i + 1][1], T[i + 1][2]);
  // the elevator cage at the top of the last tower
  b.wallZ(-2, 2, 188.5, 3, [], 'cage', 60); b.wallX(184, 188.5, -2, 3, [], 'cage', 60); b.wallX(184, 188.5, 2, 3, [], 'cage', 60);
  const cage = b.cage(-152, 11, -148, 17, 34);
  return {
    n: 3, name: 'THE DEEP', ceilingY: 999,
    area: area('l3', ox, -200, 200, -70, 70, 120, b.P(-186, 40.05, 0), ['#03101c', 4, 95], 15),
    boxes: b.boxes, start: b.P(-186, 40.05, 0), cage, revive: b.P(-178, 40.05, 4), exit: b.P(186.5, 60.05, 0),
    objectives: [
      { kind: 'hold', at: b.P(-100, 52.05, -14) },
      { kind: 'hold', at: b.P(0, 56.05, -14) },
      { kind: 'hold', at: b.P(100, 54.05, -14) },
    ],
    monsters: [
      { kind: 'leviathan', at: b.P(-150, 25, -45), path: [b.P(-150, 25, -45), b.P(-175, 46, -34), b.P(-196, 30, -20), b.P(-170, 22, -50), b.P(0, 18, -50), b.P(150, 28, -40), b.P(190, 30, 30), b.P(50, 22, 50), b.P(-120, 30, 45), b.P(-195, 26, 0)] },
      { kind: 'gulper', at: b.P(-50, 44.05, 14), path: [b.P(-53, 44.05, 14), b.P(-47, 44.05, 14), b.P(-28, 50.05, 0), b.P(-47, 44.05, 14)] },
      { kind: 'gulper', at: b.P(50, 48.05, 14), path: [b.P(47, 48.05, 14), b.P(53, 48.05, 14), b.P(75, 51.05, 0), b.P(53, 48.05, 14)] },
    ],
    scares: [
      { at: b.P(-150, 46, 14), r: 4, kind: 'eye' },
      { at: b.P(0, 56, -14), r: 4, kind: 'eye' },
      { at: b.P(150, 50, 14), r: 4, kind: 'silhouette' },
    ],
    lights: [b.P(-186, 43, 0), b.P(186, 63, 0)],
  };
}

function level4(): LevelDef {
  const ox = AREA_X.l4, b = builder(ox);
  const R = 62, N = 32;
  // the pit's round wall, tiered ledges inside it, and pillars to hide behind
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2, x = Math.cos(a) * R, z = Math.sin(a) * R, s = (Math.PI * 2 * R) / N / 2 + 0.6;
    b.add(x - s, 0, z - s, x + s, 30, z + s, 'wall');
    const x2 = Math.cos(a) * 50, z2 = Math.sin(a) * 50;
    if (i % 2 === 0) b.add(x2 - 3, 0, z2 - 3, x2 + 3, 2.5 + (i % 4) * 1.5, z2 + 3, 'ledge');
  }
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2 + 0.13; const x = Math.cos(a) * 30, z = Math.sin(a) * 30; b.add(x - 1, 0, z - 1, x + 1, 8, z + 1, 'wall'); }
  b.add(-4, 0, -4, 4, 0.5, 4, 'metal'); // the escape lift
  b.wallX(-4, 4, 4, 3, [[-1.2, 1.2]], 'cage', 0.5);
  const cage = b.cage(-44, -12, -40, -6, 0);
  return {
    n: 4, name: 'THE PIT', ceilingY: 999,
    area: area('l4', ox, -70, 70, -70, 70, 80, b.P(0, 0.05, -40), ['#260806', 3, 150]),
    boxes: b.boxes, start: b.P(0, 0.05, -40), cage, revive: b.P(40, 0.05, 6), exit: b.P(0, 0.55, 0),
    objectives: [
      { kind: 'fuse', at: b.P(-38, 0.05, 20), socket: b.P(-3, 1.6, -3.6) },
      { kind: 'fuse', at: b.P(36, 0.05, -24), socket: b.P(3, 1.6, -3.6) },
      { kind: 'hold', at: b.P(0, 0.05, 40) },
    ],
    monsters: [
      { kind: 'colossus', at: b.P(0, 0, 68), path: [0, 1, 2, 3, 4, 5, 6, 7].map(i => b.P(Math.cos((i / 8) * Math.PI * 2) * 68, 0, Math.sin((i / 8) * Math.PI * 2) * 68)) },
      { kind: 'stretcher', at: b.P(20, 0.05, 20), path: [b.P(20, 0.05, 20), b.P(-20, 0.05, 20), b.P(-20, 0.05, -20), b.P(20, 0.05, -20)] },
      { kind: 'still', at: b.P(-25, 0.05, 0), path: [b.P(-25, 0.05, 0), b.P(25, 0.05, 0)] },
    ],
    scares: [
      { at: b.P(0, 0, -30), r: 4, kind: 'lights' },
      { at: b.P(-38, 0, 20), r: 3, kind: 'face' },
      { at: b.P(0, 0, 40), r: 3, kind: 'silhouette' },
    ],
    lights: [b.P(0, 6, 0), b.P(0, 6, -40)],
  };
}

const CACHE = new Map<number, LevelDef>();
export function buildLevel(n: 1 | 2 | 3 | 4): LevelDef {
  if (!CACHE.has(n)) CACHE.set(n, [level1, level2, level3, level4][n - 1]());
  return CACHE.get(n)!;
}

export const LEVEL_IDS: AreaId[] = ['l1', 'l2', 'l3', 'l4'];

export function cityArea(): Area {
  return { id: 'city', min: V(-100, -1, -100), max: V(100, 200, 100), spawn: V(0, 15, 0), floorY: 0, dark: false, fog: ['#3a2c3f', 30, 170] };
}

export function allAreas(): Area[] {
  return [cityArea(), buildHub().area, ...[1, 2, 3, 4].map(n => buildLevel(n as 1 | 2 | 3 | 4).area)];
}

/** outside the area's box by more than 5 m, or more than 10 m below its floor */
export function outOfArea(a: Area, p: THREE.Vector3): boolean {
  const m = 5;
  return p.x < a.min.x - m || p.x > a.max.x + m || p.z < a.min.z - m || p.z > a.max.z + m || p.y < a.floorY - 10;
}
