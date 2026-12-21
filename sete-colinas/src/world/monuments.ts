// Built shapes the building data can't give: every bridge and viaduct deck with its piers and parapets
// (with colliders, so you can drive over them), the Ponte 25 de Abril's red towers and cables, and the
// Cristo Rei on the south bank. All merged into one mesh with vertex colours.
import * as THREE from "three";
import { heightAt } from "./heightmap";
import { edges, nodes, PONTE, ponteDeck, ponteX } from "./roads";
import { addStaticBox } from "./chunks";
import { allBuildings } from "./cityGen";
import { data } from "./data";

const _e = new THREE.Euler(0, 0, 0, "YXZ"), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3();
const UNIT = [
  // a unit cube's 6 faces (outward normals), two triangles each
  [[1, 0, 0], [[1, -1, -1], [1, 1, -1], [1, 1, 1], [1, -1, 1]]], [[-1, 0, 0], [[-1, -1, 1], [-1, 1, 1], [-1, 1, -1], [-1, -1, -1]]],
  [[0, 1, 0], [[-1, 1, -1], [-1, 1, 1], [1, 1, 1], [1, 1, -1]]], [[0, -1, 0], [[-1, -1, 1], [-1, -1, -1], [1, -1, -1], [1, -1, 1]]],
  [[0, 0, 1], [[1, -1, 1], [1, 1, 1], [-1, 1, 1], [-1, -1, 1]]], [[0, 0, -1], [[-1, -1, -1], [-1, 1, -1], [1, 1, -1], [1, -1, -1]]],
] as const;

export class Builder {
  pos: number[] = []; nor: number[] = []; col: number[] = [];
  private c = new THREE.Color();
  /** box centred at (x,y,z) with half sizes, yaw then pitch (YXZ); `taper` scales the top face */
  box(x: number, y: number, z: number, hx: number, hy: number, hz: number, yaw: number, pitch: number, color: number, taper = 1) {
    _q.setFromEuler(_e.set(pitch, yaw, 0));
    _m.compose(_v.set(x, y, z), _q, _s.set(hx, hy, hz));
    const nm = new THREE.Matrix3().getNormalMatrix(_m);
    this.c.set(color);
    const p = new THREE.Vector3(), n = new THREE.Vector3();
    for (const [nn, quad] of UNIT) {
      n.set(nn[0], nn[1], nn[2]).applyMatrix3(nm).normalize();
      const vs = quad.map(([a, b, c]) => p.set(b > 0 ? a * taper : a, b, b > 0 ? c * taper : c).applyMatrix4(_m).toArray());
      for (const k of [0, 1, 2, 0, 2, 3]) { this.pos.push(...vs[k]); this.nor.push(n.x, n.y, n.z); this.col.push(this.c.r, this.c.g, this.c.b); }
    }
  }
  /** a beam between two points, square section of half-size r */
  beam(ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number, color: number) {
    const dx = bx - ax, dy = by - ay, dz = bz - az, l = Math.hypot(dx, dy, dz);
    if (l < 0.01) return;
    this.box((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2, r, r, l / 2, Math.atan2(dx, dz), -Math.asin(dy / l), color);
  }
  mesh() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0.05 }));
    m.castShadow = true; m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    return m;
  }
}

const CONCRETE = 0xb9b4aa, ASPHALT = 0x3a3a3c, PARAPET = 0xd6d2c8, RED = 0xb8402e, STATUE = 0xdcd6c8;

/** Remove the plain building boxes that the hand-built monuments replace. */
function removeNamed(names: string[]) {
  const ids = new Set<number>();
  data.world.named.forEach((n, i) => { if (names.includes(n.name)) ids.add(i); });
  for (let i = allBuildings.length - 1; i >= 0; i--) if (allBuildings[i].name !== undefined && ids.has(allBuildings[i].name!)) allBuildings.splice(i, 1);
}

export function buildMonuments() {
  const B = new Builder();
  const onPonte = (x: number, z: number) => Math.abs(x - ponteX(z)) < 25 && z > 3950 && z < 6100;
  // ---- every bridge deck ----
  for (const e of edges) {
    if (!e.bridge) continue;
    const a = nodes[e.a], b = nodes[e.b];
    const dx = b.x - a.x, dz = b.z - a.z, L = e.len, dy = b.y - a.y;
    const yaw = Math.atan2(dx, dz), pitch = -Math.atan2(dy, L), slope = Math.hypot(L, dy);
    const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, my = (a.y + b.y) / 2;
    const hw = e.width / 2 + 0.6;
    const high = Math.max(a.y - heightAt(a.x, a.z), b.y - heightAt(b.x, b.z), my - heightAt(mx, mz)) > 3;
    B.box(mx, my - 0.75, mz, hw, 0.75, slope / 2 + 0.4, yaw, pitch, CONCRETE);
    B.box(mx, my + 0.005, mz, hw - 0.5, 0.02, slope / 2 + 0.4, yaw, pitch, ASPHALT);
    // colliders in ≤40 m pieces, so each lives in the streaming chunk it covers
    const pieces = Math.max(1, Math.ceil(L / 40));
    for (let k = 0; k < pieces; k++) {
      const t = (k + 0.5) / pieces;
      addStaticBox({ x: a.x + dx * t, y: a.y + dy * t - 0.7, z: a.z + dz * t, hx: hw, hy: 0.7, hz: slope / pieces / 2 + 0.6, rot: yaw, pitch });
    }
    if (high) {
      const nx = Math.cos(yaw), nz = -Math.sin(yaw); // local +x
      for (const sd of [-1, 1]) {
        const px = mx + nx * (hw - 0.25) * sd, pz = mz + nz * (hw - 0.25) * sd;
        B.box(px, my + 0.5, pz, 0.25, 0.55, slope / 2 + 0.4, yaw, pitch, PARAPET);
        for (let k = 0; k < pieces; k++) {
          const t = (k + 0.5) / pieces - 0.5;
          addStaticBox({ x: px + dx * t, y: my + dy * t + 0.5, z: pz + dz * t, hx: 0.25, hy: 0.6, hz: slope / pieces / 2 + 0.4, rot: yaw, pitch });
        }
      }
      // piers down to the ground, not in the river under the big bridge
      const n = Math.max(1, Math.round(L / 38));
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n, x = a.x + dx * t, z = a.z + dz * t, y = a.y + dy * t, g = heightAt(x, z);
        if (y - g < 3 || onPonte(x, z)) continue;
        B.box(x, (g - 2 + y - 1.5) / 2, z, Math.min(2.4, hw * 0.45), (y - 1.5 - g + 2) / 2, 1.1, yaw, 0, CONCRETE);
      }
    }
  }
  // ---- Ponte 25 de Abril: two red towers 190 m over the river, main cables, hangers ----
  const tops: { x: number; z: number; y: number }[] = [];
  for (const tz of PONTE.towers) {
    const cx = ponteX(tz);
    for (let i = allBuildings.length - 1; i >= 0; i--) { const b = allBuildings[i]; if (Math.hypot(b.x - cx, b.z - tz) < 45) allBuildings.splice(i, 1); }
  }
  const LEG = 15, TOP = 190;
  for (const tz of PONTE.towers) {
    const cx = ponteX(tz), deck = ponteDeck(tz);
    for (const sd of [-1, 1]) {
      const x = cx + sd * LEG;
      B.box(x, TOP / 2 - 6, tz, 3.2, TOP / 2 + 6, 4.5, 0, 0, RED, 0.75);
      addStaticBox({ x, y: TOP / 2 - 6, z: tz, hx: 3, hy: TOP / 2 + 6, hz: 4.3, rot: 0 });
    }
    for (const y of [deck - 6, 95, 140, TOP - 4]) B.box(cx, y, tz, LEG, 2.6, 3, 0, 0, RED);
    B.box(cx, -3, tz, LEG + 9, 6, 14, 0, 0, CONCRETE); // caisson
    tops.push({ x: cx, z: tz, y: TOP });
  }
  // cables: anchorages on both banks → tower tops, catenary across the main span
  const anchors = [{ z: 4030, y: ponteDeck(4030) + 2 }, { z: 6020, y: ponteDeck(6020) + 2 }];
  for (const sd of [-1, 1]) {
    const seg = (z0: number, y0: number, z1: number, y1: number, sag: number, hang: boolean) => {
      const N = 36;
      let px = 0, py = 0, pz = 0;
      for (let i = 0; i <= N; i++) {
        const t = i / N, z = z0 + (z1 - z0) * t;
        const y = y0 + (y1 - y0) * t - sag * 4 * t * (1 - t);
        const x = ponteX(z) + sd * LEG;
        if (i) B.beam(px, py, pz, x, y, z, 0.45, RED);
        if (hang && i % 2 === 1) B.beam(x, y, z, x, ponteDeck(z) + 0.5, z, 0.12, RED);
        px = x; py = y; pz = z;
      }
    };
    seg(anchors[0].z, anchors[0].y, tops[0].z, TOP - 2, 8, true);
    seg(tops[0].z, TOP - 2, tops[1].z, TOP - 2, TOP - 2 - (ponteDeck(5051) + 4), true);
    seg(tops[1].z, TOP - 2, anchors[1].z, anchors[1].y, 8, true);
  }
  // stiffening truss along the deck edges over the river
  for (let z = 4030; z < 6010; z += 40) for (const sd of [-1, 1]) {
    const x0 = ponteX(z) + sd * LEG, x1 = ponteX(z + 40) + sd * LEG;
    B.beam(x0, ponteDeck(z) - 6, z, x1, ponteDeck(z + 40) - 6, z + 40, 0.5, RED);
    B.beam(x0, ponteDeck(z) - 6, z, x1, ponteDeck(z + 40) - 0.6, z + 40, 0.3, RED);
  }

  // ---- Cristo Rei: a 75 m portal pedestal and the 28 m statue with open arms, facing Lisbon ----
  removeNamed(["Santuário Nacional de Cristo Rei", "Cristo Rei"]);
  const cr = data.world.landmarks.cristo_rei;
  if (cr) {
    const g = heightAt(cr.x, cr.z), yaw = Math.PI; // arms spread east-west, looking north over the river
    B.box(cr.x, g + 2, cr.z, 26, 4, 26, 0, 0, CONCRETE);
    for (const [ox, oz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) B.box(cr.x + ox * 7, g + 40, cr.z + oz * 5, 3.2, 36, 2.6, 0, 0, STATUE, 0.8);
    B.box(cr.x, g + 77, cr.z, 11, 3, 8.5, 0, 0, STATUE);
    addStaticBox({ x: cr.x, y: g + 40, z: cr.z, hx: 10.5, hy: 40, hz: 8, rot: 0 });
    const s0 = g + 80;
    B.box(cr.x, s0 + 9, cr.z, 3.2, 9, 2.4, yaw, 0, STATUE, 0.65);        // robe
    B.box(cr.x, s0 + 20, cr.z, 2.2, 3, 1.7, yaw, 0, STATUE);             // chest
    B.box(cr.x, s0 + 21.5, cr.z, 14, 1.1, 1.1, yaw, 0, STATUE, 0.85);    // arms
    B.box(cr.x, s0 + 24.6, cr.z, 1.1, 1.5, 1.2, yaw, 0, STATUE);         // head
  }
  // ---- Praça do Comércio: the king on horseback on a stepped stone pedestal, facing the river ----
  const pc = data.world.landmarks.comercio;
  if (pc) {
    const x = pc.x - 10, z = pc.z + 200, g = heightAt(x, z), ST = 0xe4ddcc, BR = 0x4d6a5c, BRD = 0x3d5649;
    B.box(x, g + 0.4, z, 8.5, 0.4, 11, 0, 0, ST);
    B.box(x, g + 1.1, z, 7, 0.3, 9.5, 0, 0, ST);
    B.box(x, g + 4.9, z, 4, 3.5, 6, 0, 0, ST, 0.92);
    B.box(x, g + 8.7, z, 4.4, 0.35, 6.4, 0, 0, ST);
    for (const sx of [-1, 1]) { B.box(x + sx * 5.2, g + 3.2, z + 1, 1.2, 1.8, 3, 0, 0, BR, 0.8); B.box(x + sx * 5.2, g + 5.4, z + 1.4, 0.6, 0.6, 0.6, 0, 0, BR); }
    addStaticBox({ x, y: g + 4.5, z, hx: 4.5, hy: 4.5, hz: 6.5, rot: 0 });
    const s0 = g + 9.05;
    // horse, nose to +z (south, the river); one foreleg raised
    B.beam(x - 0.7, s0, z - 1.9, x - 0.6, s0 + 3, z - 1.7, 0.28, BR);
    B.beam(x + 0.7, s0, z - 1.9, x + 0.6, s0 + 3, z - 1.7, 0.28, BR);
    B.beam(x - 0.7, s0, z + 2.0, x - 0.6, s0 + 3, z + 1.8, 0.28, BR);
    B.beam(x + 0.7, s0 + 1.8, z + 2.9, x + 0.6, s0 + 3, z + 1.8, 0.28, BR);
    B.box(x, s0 + 3.9, z, 1.1, 1.15, 2.7, 0, 0, BR);
    B.box(x, s0 + 5.2, z + 2.5, 0.6, 1.4, 0.75, 0, -0.55, BR);
    B.box(x, s0 + 6.2, z + 3.4, 0.45, 0.45, 1.0, 0, 0.45, BRD);
    B.beam(x, s0 + 4.4, z - 2.6, x, s0 + 2.3, z - 3.4, 0.3, BRD);
    // the rider, cloak, plumed hat
    B.box(x, s0 + 6.1, z + 0.3, 0.75, 1.2, 0.55, 0, 0, BR, 0.8);
    B.box(x, s0 + 5.2, z + 0.1, 1.25, 0.5, 0.9, 0, 0, BRD);
    B.box(x, s0 + 7.65, z + 0.35, 0.38, 0.42, 0.42, 0, 0, BR);
    B.box(x, s0 + 8.2, z + 0.35, 0.85, 0.16, 0.85, 0, 0, BRD);
    B.beam(x + 0.7, s0 + 6.6, z + 0.4, x + 1.0, s0 + 7.5, z + 2.0, 0.12, BR); // sceptre arm
  }
  return B.mesh();
}
