import { test, expect } from 'vitest';
import * as THREE from 'three';
import { buildHub, buildLevel, allAreas, AREA_X, LevelDef } from './levels';
import { BoxWorld } from '../sim/boxworld';
import { buildCity } from '../world/city';
import { outOfArea } from './levels';

const levels = [1, 2, 3, 4].map(n => buildLevel(n as 1 | 2 | 3 | 4));
const hub = buildHub();
const inside = (p: THREE.Vector3, min: THREE.Vector3, max: THREE.Vector3) => p.x >= min.x && p.x <= max.x && p.y >= min.y && p.y <= max.y && p.z >= min.z && p.z <= max.z;

function points(l: LevelDef): [string, THREE.Vector3][] {
  const out: [string, THREE.Vector3][] = [['start', l.start], ['revive', l.revive], ['exit', l.exit], ['cage', l.cage.at]];
  l.objectives.forEach((o, i) => { out.push(['obj' + i, o.at]); if (o.kind === 'fuse') out.push(['socket' + i, o.socket]); });
  return out;
}

for (const l of levels) {
  test(`level ${l.n}: 3 objectives, a cage, a revive button and an exit`, () => {
    expect(l.objectives.length).toBe(3);
    expect(l.cage.max.x).toBeGreaterThan(l.cage.min.x);
    expect(l.revive).toBeTruthy();
    expect(l.exit).toBeTruthy();
  });
  test(`level ${l.n}: every point is free, has a surface within 3 m below, and is inside the area`, () => {
    const w = new BoxWorld(l.boxes, 0, 4000);
    for (const [name, p] of points(l)) {
      expect(w.inside(p), `${name} inside a box`).toBe(false);
      const hit = w.raycast(p.clone().add(new THREE.Vector3(0, 0.01, 0)), new THREE.Vector3(0, -1, 0), 3);
      expect(hit, `${name} has no surface below`).not.toBeNull();
      expect(inside(p, l.area.min, l.area.max), `${name} outside area`).toBe(true);
    }
  });
  test(`level ${l.n}: monster paths have 2+ points inside the area`, () => {
    expect(l.monsters.length).toBeGreaterThan(0);
    for (const m of l.monsters) {
      expect(m.path.length).toBeGreaterThanOrEqual(2);
      for (const p of m.path) expect(inside(p, l.area.min, l.area.max)).toBe(true);
    }
  });
}

test('the hub has a computer on a free spot inside its area', () => {
  const w = new BoxWorld(hub.boxes, 0, 4000);
  expect(w.inside(hub.computer)).toBe(false);
  expect(inside(hub.area.spawn, hub.area.min, hub.area.max)).toBe(true);
});

test('areas do not overlap each other or the city', () => {
  const as = allAreas().filter(a => a.id !== 'city');
  for (const a of as) expect(a.min.x).toBeGreaterThan(101);
  for (let i = 0; i < as.length; i++) for (let j = i + 1; j < as.length; j++) {
    const a = as[i], b = as[j];
    const overlap = a.min.x < b.max.x && b.min.x < a.max.x && a.min.z < b.max.z && b.min.z < a.max.z;
    expect(overlap, a.id + ' overlaps ' + b.id).toBe(false);
  }
  expect(AREA_X.l1).toBe(1400);
});

test('the Deep is vast: at least 300 m long', () => {
  const a = levels[2].area;
  expect(a.max.x - a.min.x).toBeGreaterThanOrEqual(300);
});

test('outOfArea: 6 m outside level 1 is out, its start is in', () => {
  const a = levels[0].area;
  expect(outOfArea(a, levels[0].start)).toBe(false);
  expect(outOfArea(a, new THREE.Vector3(a.max.x + 6, 2, levels[0].start.z))).toBe(true);
  expect(outOfArea(a, new THREE.Vector3(levels[0].start.x, a.floorY - 11, levels[0].start.z))).toBe(true);
});

test('all level boxes fit in one world with the city', () => {
  const boxes = [...buildCity(1).boxes, ...hub.boxes, ...levels.flatMap(l => l.boxes)];
  const w = new BoxWorld(boxes, 0, 4000);
  expect(w.outOfBounds(levels[3].start)).toBe(false);
});
