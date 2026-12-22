// Praça do Comércio's grand side: stone arcades along the yellow ministry wings that face the square, and the
// triumphal arch at the foot of Rua Augusta with its columns, clock, coat of arms and statues.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { allBuildings, type Building } from "./cityGen";
import { addStaticBox } from "./chunks";
import { heightAt } from "./heightmap";
import { stone } from "./materials";
import { freeze } from "./king";
import { Person } from "../game/folk";

/** the middle of the square, and what stands on the arch's spot in the map data (it's built here instead) */
export const PRACA = { x: 2045, z: 3012 };
export const ARCH = { x: 2015, z: 2948, rot: 0.3 };
/** map outlines that aren't houses: the statue's plinth, the arch and its corner blocks */
export const notAHouse = (x: number, z: number, w: number, d: number) => (w < 9 && d < 9 && Math.hypot(x - 2045.5, z - 3050) < 9) || (Math.hypot(x - ARCH.x, z - ARCH.z) < 13 && Math.max(w, d) < 22);
/** the ministry wings round the square: all yellow, all alike */
export const isWing = (x: number, z: number, w: number, d: number) => Math.max(w, d) >= 48 && Math.hypot(x - PRACA.x, z - PRACA.z) < 190;

const arched = (w: number, h: number, ow: number, oh: number, depth: number) => {
  const s = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(-ow / 2, 0), new THREE.Vector2(-ow / 2, oh - ow / 2)]);
  s.absarc(0, oh - ow / 2, ow / 2, Math.PI, 0, true);
  s.lineTo(ow / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, h); s.lineTo(-w / 2, h); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 10 }); g.deleteAttribute("uv"); return g.index ? g.toNonIndexed() : g;
};
const box = (x: number, y: number, z: number, w: number, h: number, d: number) => { const g = new THREE.BoxGeometry(w, h, d).toNonIndexed(); g.deleteAttribute("uv"); return g.translate(x, y, z); };
const cyl = (x: number, y: number, z: number, r0: number, r1: number, h: number, n = 18) => { const g = new THREE.CylinderGeometry(r0, r1, h, n).toNonIndexed(); g.deleteAttribute("uv"); return g.translate(x, y, z); };

/** a column with base, swelling shaft and a leafy capital */
const column = (x: number, y: number, z: number, r: number, h: number) => [
  box(x, y + r * 0.35, z, r * 3, r * 0.7, r * 3), cyl(x, y + r * 0.95, z, r * 1.1, r * 1.35, r * 0.5), cyl(x, y + h * 0.5, z, r * 0.84, r, h - r * 3.2, 20),
  cyl(x, y + h - r * 1.5, z, r * 1.45, r * 0.85, r * 1.7, 10), box(x, y + h - r * 0.35, z, r * 3, r * 0.6, r * 3)];

/** what's solid: call before the first chunks load their physics */
export function planPraca() {
  const g0 = heightAt(ARCH.x, ARCH.z) - 0.3, W = 23, L = 9;
  // you walk and drive through the middle
  const side = (u: number, y: number, hx: number, hy: number) => addStaticBox({ x: ARCH.x + u * Math.cos(ARCH.rot), z: ARCH.z - u * Math.sin(ARCH.rot), y: g0 + y, hx, hy, hz: L / 2 + 1.8, rot: ARCH.rot });
  side(-7.9, 9, 3.6, 9); side(7.9, 9, 3.6, 9); side(0, 21, W / 2, 6);
}

/** the big timber gates under the arches: planks, iron straps, a fanlight on top */
function gate() {
  const c = document.createElement("canvas"); c.width = 384; c.height = 640; const g = c.getContext("2d")!; let s = 5; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  g.fillStyle = "#23382c"; g.fillRect(0, 0, 384, 640);
  const glass = g.createLinearGradient(0, 0, 0, 200); glass.addColorStop(0, "#2a3036"); glass.addColorStop(1, "#6a6558"); g.fillStyle = glass; g.fillRect(14, 0, 356, 196);
  g.strokeStyle = "#1a2a21"; g.lineWidth = 9; for (let i = 0; i <= 8; i++) { const a = Math.PI * i / 8; g.beginPath(); g.moveTo(192, 196); g.lineTo(192 + Math.cos(a) * 260, 196 - Math.sin(a) * 260); g.stroke(); } g.beginPath(); g.arc(192, 196, 70, Math.PI, 0); g.stroke(); g.beginPath(); g.arc(192, 196, 130, Math.PI, 0); g.stroke();
  g.fillStyle = "#1c2e24"; g.fillRect(0, 190, 384, 20);
  for (let d = 0; d < 2; d++) for (let k = 0; k < 3; k++) { const x = 16 + d * 184, y = 224 + k * 138, h = 122; g.fillStyle = "#1b2d23"; g.fillRect(x, y, 168, h); const q = g.createLinearGradient(x, y, x, y + h); q.addColorStop(0, "#35543f"); q.addColorStop(1, "#294333"); g.fillStyle = q; g.fillRect(x + 12, y + 12, 144, h - 24); g.fillStyle = "#1f3428"; g.fillRect(x + 22, y + 22, 124, h - 44); g.fillStyle = "#2f4b39"; g.fillRect(x + 27, y + 27, 114, h - 54); }
  g.fillStyle = "#0c120f"; g.fillRect(189, 210, 6, 430); g.fillStyle = "#b08d3c"; g.beginPath(); g.arc(174, 440, 7, 0, 7); g.arc(210, 440, 7, 0, 7); g.fill();
  for (let i = 0; i < 900; i++) { g.fillStyle = r() < 0.5 ? `rgba(0,0,0,${r() * 0.16})` : `rgba(210,200,170,${r() * 0.07})`; g.fillRect(r() * 384, r() * 640, 1 + r() * 2, 8 + r() * 60); }
  const dirt = g.createLinearGradient(0, 540, 0, 640); dirt.addColorStop(0, "rgba(60,48,34,0)"); dirt.addColorStop(1, "rgba(60,48,34,.75)"); g.fillStyle = dirt; g.fillRect(0, 540, 384, 100);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

export function buildPraca(scene: THREE.Scene, shadows: boolean) {
  const white = stone(new THREE.MeshStandardMaterial({ color: 0xcfc4aa, roughness: 0.85 }), 0.3, true), dark = new THREE.MeshStandardMaterial({ map: gate(), roughness: 0.75 });
  const put = (g: THREE.BufferGeometry, m: THREE.Material, at?: THREE.Matrix4) => { const o = new THREE.Mesh(g, m); if (at) o.applyMatrix4(at); o.castShadow = shadows; o.receiveShadow = true; o.matrixAutoUpdate = false; o.updateMatrix(); scene.add(o); return o; };

  // ---- arcades: one bay repeated along every wing face that looks onto the square ----
  const BAY = 4.4, H = 6.6;
  const bay = mergeGeometries([arched(BAY, H, 2.9, 5.2, 0.85), box(-BAY / 2, H / 2, 0.98, 0.8, H, 0.28), box(BAY / 2, H / 2, 0.98, 0.8, H, 0.28), box(0, H + 0.2, 0.55, BAY, 0.42, 1.25), box(0, 5.35, 0.92, 0.5, 0.75, 0.24),
    box(-BAY / 2, 3.72, 1.02, 0.94, 0.22, 0.36), box(BAY / 2, 3.72, 1.02, 0.94, 0.22, 0.36), box(-BAY / 2, 0.4, 1.02, 0.94, 0.8, 0.36), box(BAY / 2, 0.4, 1.02, 0.94, 0.8, 0.36)])!;
  const back = new THREE.PlaneGeometry(3.0, 5.2).translate(0, 2.6, 0.05), at: THREE.Matrix4[] = [];
  const wings = allBuildings.filter((b) => isWing(b.x, b.z, b.w, b.d));
  const covered = (x: number, z: number, me: Building) => allBuildings.some((b) => { if (b === me || Math.abs(b.x - x) > 60 || Math.abs(b.z - z) > 60) return false; const c = Math.cos(b.rot), s = Math.sin(b.rot), dx = x - b.x, dz = z - b.z; return Math.abs(dx * c - dz * s) < b.w / 2 && Math.abs(dx * s + dz * c) < b.d / 2; });
  for (const b of wings) for (let f = 0; f < 4; f++) {
    const t = b.rot + f * Math.PI / 2, c = Math.cos(t), s = Math.sin(t), half = (f % 2 ? b.d : b.w) / 2, D = (f % 2 ? b.w : b.d) / 2;
    const mx = b.x + s * D, mz = b.z + c * D, dx = PRACA.x - mx, dz = PRACA.z - mz, l = Math.hypot(dx, dz);
    if (l > 150 || (dx * s + dz * c) / l < 0.45 || half < 8) continue;
    const n = Math.floor(half * 2 / BAY), k = half * 2 / n / BAY;
    for (let i = 0; i < n; i++) {
      const u = -half + (i + 0.5) * BAY * k, x = mx + u * c, z = mz - u * s;
      if (covered(x + s * 2, z + c * 2, b)) continue;
      const y = Math.min(heightAt(x + s, z + c), heightAt(x + s + c * 2, z + c - s * 2), heightAt(x + s - c * 2, z + c + s * 2)) - 0.1;
      at.push(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), t), new THREE.Vector3(k, 1, 1)));
    }
  }
  for (const [g, m] of [[bay, white], [back, dark]] as const) { const I = new THREE.InstancedMesh(g, m, at.length); at.forEach((a, i) => I.setMatrixAt(i, a)); I.castShadow = shadows && m === white; I.receiveShadow = true; I.computeBoundingSphere(); scene.add(I); }

  // ---- the arch ----
  const g0 = heightAt(ARCH.x, ARCH.z) - 0.3, W = 23, L = 9;
  const parts: THREE.BufferGeometry[] = [arched(W, 18.5, 8.6, 14.2, L).translate(0, 0, -L / 2)];
  parts.push(box(0, 19.1, 0, W + 1.6, 1.2, L + 3), box(0, 20.1, 0, W + 2.6, 0.7, L + 4), box(0, 23, 0, W - 2, 5.4, L), box(0, 25.9, 0, W - 0.8, 0.6, L + 1.4)); // entablature, attic, top cornice
  parts.push(box(0, 27, 0, 11, 1.8, 6), box(0, 28.2, 0, 8, 0.8, 4.6));
  for (const z of [-1, 1]) {
    for (const x of [-10.2, -6.6, 6.6, 10.2]) { parts.push(box(x, 1.4, z * (L / 2 + 1), 2.3, 2.8, 2.1), ...column(x, 2.8, z * (L / 2 + 1.05), 0.72, 15.6)); parts.push(box(x, 20.9, z * (L / 2 + 0.7), 1.7, 1.2, 1.7)); }
    parts.push(box(0, 13.9, z * (L / 2 + 0.25), 1.5, 2.6, 0.8), box(0, 23, z * (L / 2 + 0.2), 7, 4.4, 0.4)); // keystone, inscription panel
    const shield = new THREE.SphereGeometry(1.5, 20, 14).toNonIndexed(); shield.deleteAttribute("uv"); shield.scale(1, 1.25, 0.35).translate(0, 17.1, z * (L / 2 + 0.3)); parts.push(shield);
    for (let i = 0; i < 26; i++) parts.push(box(-W / 2 + (i + 0.5) * W / 26, 18.65, z * (L / 2 + 1.35), 0.4, 0.4, 0.5)); // dentils
  }
  const M = new THREE.Matrix4().makeRotationY(ARCH.rot).setPosition(ARCH.x, g0, ARCH.z);
  put(mergeGeometries(parts)!, white, M);
  // clock, on the side of the street
  const face = new THREE.Mesh(new THREE.CircleGeometry(1.25, 32), new THREE.MeshStandardMaterial({ color: 0xf2ecdc, roughness: 0.5 })); face.position.set(0, 23, -L / 2 - 0.42); face.rotation.y = Math.PI;
  const arm = (len: number, a: number) => { const h = new THREE.Mesh(new THREE.BoxGeometry(0.1, len, 0.04).translate(0, len / 2 - 0.1, 0.04), dark); h.rotation.z = a; face.add(h); }; arm(0.75, -0.7); arm(1.1, 1.9);
  for (let i = 0; i < 12; i++) { const h = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.22, 0.03).translate(0, 1.05, 0.03), dark); h.rotation.z = i * Math.PI / 6; face.add(h); }
  const clock = new THREE.Group(); clock.add(face); clock.applyMatrix4(M); scene.add(clock);
  // ---- statues: heroes over the columns, Glory crowning Genius and Valour on top; carved from the game's own people ----
  void (async () => {
    const marble = stone(new THREE.MeshStandardMaterial({ color: 0xd2c8b0, roughness: 0.8 }), 0.9), all: THREE.BufferGeometry[] = [];
    const carve = (key: string, act: string | null, x: number, y: number, z: number, yaw: number, size: number, cloak = true) => {
      const p = new Person(key, 1); if (!p.rig) return;
      if (act) p.pose.act = act as typeof p.pose.act; for (let i = 0; i < 30; i++) p.animate(0.05, 0);
      const T = new THREE.Matrix4().makeRotationY(yaw).scale(new THREE.Vector3(size, size, size)).setPosition(x, y, z).premultiply(M), g: THREE.BufferGeometry[] = freeze(p.root).map((q) => q.index ? q.toNonIndexed() : q);
      if (cloak) { const c = new THREE.CylinderGeometry(0.2, 0.44, 1.35, 26, 8, true, Math.PI * 0.62, Math.PI * 1.7), P = c.attributes.position; for (let i = 0; i < P.count; i++) { const a = Math.atan2(P.getX(i), P.getZ(i)), t = 0.5 - P.getY(i) / 1.35, f = 1 + 0.12 * Math.sin(a * 13) * t; P.setX(i, P.getX(i) * f); P.setZ(i, P.getZ(i) * f * 0.8); } c.translate(0, 0.72, -0.02); c.deleteAttribute("uv"); c.computeVertexNormals(); g.push(c.toNonIndexed()); }
      for (const q of g) { q.applyMatrix4(T); all.push(q); }
    };
    [-10.2, -6.6, 6.6, 10.2].forEach((x, i) => carve(["m13", "m05", "m02", "m06"][i], [null, "look", "idle", null][i], x, 21.5, L / 2 + 0.7, 0, 1.9));
    carve("m05", "wave", 0, 28.6, 0, 0, 3.4); carve("m13", null, -3.6, 27.9, 0.6, 0.4, 2.3); carve("m02", null, 3.6, 27.9, 0.6, -0.4, 2.3);
    if (!all.length) return;
    const g = mergeGeometries(all, false); if (!g) return;
    const m = new THREE.Mesh(g, marble); marble.side = THREE.DoubleSide; m.castShadow = shadows; m.receiveShadow = true; m.matrixAutoUpdate = false; scene.add(m);
  })();
}
