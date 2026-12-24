// Alta de Lisboa, Rua Snu Abecassis: the curved white student residence that wraps the corner at the
// Avenida David Mourão-Ferreira roundabout, and the Continente supermarket across the street, with its
// red signs. The mapped footprints there were rough boxes (the curve) or missing (the supermarket).
import * as THREE from "three";
import { heightAt } from "./heightmap";
import { addBuilding, allBuildings, reserve, Style } from "./cityGen";

/** the supermarket: centre, size and the way its front faces (north, onto Rua Snu Abecassis) */
export const CONTINENTE = { x: 302, z: -4462, w: 96, d: 52, rot: 0.047, h: 17 };

function clearBox(cx: number, cz: number, w: number, d: number, rot: number) {
  const c = Math.cos(rot), s = Math.sin(rot);
  for (let i = allBuildings.length - 1; i >= 0; i--) {
    const b = allBuildings[i];
    if (b.model) continue;
    const ux = b.x - cx, uz = b.z - cz, u = ux * c - uz * s, v = ux * s + uz * c;
    if (Math.abs(u) < w / 2 && Math.abs(v) < d / 2) allBuildings.splice(i, 1);
  }
}

export function placeAlta() {
  // ---- the curved residence: an arc of narrow slabs, convex side to the roundabout ----
  const C = { x: 300, z: -4560 }, R = 40, depth = 12, a0 = -0.1, a1 = 1.25, N = 16;
  for (let i = allBuildings.length - 1; i >= 0; i--) {
    const b = allBuildings[i];
    if (!b.model && b.x > 316 && b.x < 346 && b.z > -4556 && b.z < -4526) allBuildings.splice(i, 1);
  }
  for (let i = 0; i < N; i++) {
    const a = a0 + ((i + 0.5) / N) * (a1 - a0), r = R - depth / 2;
    const x = C.x + Math.cos(a) * r, z = C.z + Math.sin(a) * r;
    const w = (R * (a1 - a0)) / N + 0.25;
    addBuilding({ x, z, w, d: depth, rot: -a - Math.PI / 2, y0: heightAt(x, z) - 1.5, h: 30.5, color: 0xf1f0ea, style: Style.Plain, roof: 0, roofColor: 0, seed: 0.02 });
  }
  // ---- Continente: four floors, white with dark ribbon windows ----
  const K = CONTINENTE;
  clearBox(K.x, K.z, K.w + 4, K.d + 4, K.rot);
  const y = Math.min(heightAt(K.x - K.w / 2, K.z), heightAt(K.x + K.w / 2, K.z), heightAt(K.x, K.z - K.d / 2), heightAt(K.x, K.z + K.d / 2));
  addBuilding({ x: K.x, z: K.z, w: K.w, d: K.d, rot: K.rot, y0: y - 1, h: K.h + 1, color: 0xdcdcd8, style: Style.Plain, roof: 0, roofColor: 0, seed: 0.08 });
  reserve(K.x, K.z, K.w, K.d, K.rot);
}

function signTexture(lines: { text: string; font: string; color: string; y: number }[], bg: string, w = 1024, h = 256) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const g = c.getContext("2d")!;
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.textAlign = "center"; g.textBaseline = "middle";
  for (const l of lines) { g.font = l.font; g.fillStyle = l.color; g.fillText(l.text, w / 2, l.y * h); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

/** the red Continente lettering on the front and the side, and the round "C" logo on the corner */
export function buildAltaSigns(scene: THREE.Scene) {
  const K = CONTINENTE, g = new THREE.Group();
  const y0 = Math.min(heightAt(K.x - K.w / 2, K.z), heightAt(K.x + K.w / 2, K.z), heightAt(K.x, K.z - K.d / 2), heightAt(K.x, K.z + K.d / 2));
  const word = signTexture([{ text: "Continente", font: "italic 900 170px Georgia, serif", color: "#e30613", y: 0.42 }, { text: "modelo", font: "italic 600 64px Georgia, serif", color: "#3a3a3a", y: 0.86 }], "rgba(0,0,0,0)");
  const logo = signTexture([{ text: "C", font: "900 200px Georgia, serif", color: "#ffffff", y: 0.54 }], "#e30613", 256, 256);
  const mat = new THREE.MeshBasicMaterial({ map: word, transparent: true, side: THREE.DoubleSide, toneMapped: false });
  const lmat = new THREE.MeshBasicMaterial({ map: logo, toneMapped: false });
  // in the building's frame: front = -z side (north, onto the street), east side = +x (the avenue)
  const place = (m: THREE.Mesh, u: number, h: number, v: number, yaw: number) => {
    const c = Math.cos(K.rot), s = Math.sin(K.rot);
    m.position.set(K.x + u * c + v * s, y0 + h, K.z - u * s + v * c);
    m.rotation.y = K.rot + yaw;
    g.add(m);
  };
  place(new THREE.Mesh(new THREE.PlaneGeometry(40, 10), mat), -K.w / 2 + 24, K.h - 3.2, -K.d / 2 - 0.25, Math.PI);
  place(new THREE.Mesh(new THREE.PlaneGeometry(32, 8), mat), K.w / 2 + 0.25, K.h - 3.2, -K.d / 2 + 14, Math.PI / 2);
  const disc = new THREE.Mesh(new THREE.CircleGeometry(2.4, 32), lmat);
  place(disc, K.w / 2 - 3.5, K.h - 3, -K.d / 2 - 0.3, Math.PI);
  // glass entrance canopy at street level
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(14, 0.35, 4), new THREE.MeshStandardMaterial({ color: 0xe30613, roughness: 0.6 }));
  place(canopy, -10, 4.2, -K.d / 2 - 2, 0);
  scene.add(g);
}
