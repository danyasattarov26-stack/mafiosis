// Cascais Wonderland: the Christmas village in Parque Marechal Carmona and the Hipódromo Manuel Possolo
// next door. A giant lit tree, a Ferris wheel, a carousel, an ice rink, Santa's house, market stalls and
// strings of lights. Built from simple shapes in one group; it only draws when you're within 1.5 km.
import * as THREE from "three";
import { heightAt } from "./heightmap";
import { reserve } from "./cityGen";
import { addStaticBox } from "./chunks";
import { prepared, makeGroupMaterial } from "./kits";
import { buildCoaster } from "./coaster";

const LON0 = -9.16, LAT0 = 38.735, MLON = 86907.39897443721, MLAT = 111011.50018511916;
const at = (lon: number, lat: number) => ({ x: (lon - LON0) * MLON, z: -(lat - LAT0) * MLAT });
/** the park's centre lawn and the Hipódromo's arena */
export const WONDERLAND = { park: at(-9.4229, 38.6930), arena: at(-9.4249, 38.69377) };

const std = (color: number, o: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.7, ...o });
const glow = (color: number, k = 2.2) => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: k, roughness: 0.4 });

/** spots at the fair that people walk to */
export const ATTRACTIONS: { x: number; z: number }[] = [];

export function buildWonderland() {
  const g = new THREE.Group();
  const P = WONDERLAND.park, A = WONDERLAND.arena;
  const box = (x: number, z: number, hx: number, hy: number, hz: number, rot = 0) => addStaticBox({ x, y: heightAt(x, z) + hy, z, hx, hy, hz, rot });
  // keep the park's generated trees off the fair
  reserve(P.x, P.z, 64, 56); reserve(A.x, A.z, 95, 110);

  // ---- the giant Christmas tree, lit, with a star ----
  {
    const y0 = heightAt(P.x, P.z), t = new THREE.Group();
    t.position.set(P.x, y0, P.z);
    const green = std(0x1f5a32);
    for (let i = 0; i < 6; i++) {
      const r = 8 - i * 1.25, h = 7.5, c = new THREE.Mesh(new THREE.ConeGeometry(r, h, 18), green);
      c.position.y = 2 + i * 3.6 + h / 2; c.castShadow = true; t.add(c);
    }
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.2, 3, 10), std(0x5a3a22)); trunk.position.y = 1.5; t.add(trunk);
    const star = new THREE.Mesh(new THREE.OctahedronGeometry(1.6), glow(0xffd84a, 3)); star.position.y = 2 + 5 * 3.6 + 7.5 + 0.8; star.name = "star"; t.add(star);
    // spiral of bulbs
    const cols = [0xff3b3b, 0xffd84a, 0x4ad7ff, 0xffffff, 0x6aff7a];
    const bulb = new THREE.SphereGeometry(0.28, 6, 4);
    const mats = cols.map((c) => glow(c, 2.6));
    for (let i = 0; i < 260; i++) {
      const f = i / 260, h = 2.5 + f * 26, r = (1 - f) * 8.2 + 0.4, a = f * Math.PI * 2 * 9;
      const b = new THREE.Mesh(bulb, mats[i % cols.length]); b.position.set(Math.cos(a) * r, h, Math.sin(a) * r); t.add(b);
    }
    g.add(t);
    box(P.x, P.z, 3, 12, 3);
    // presents round the foot
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2, s = 0.8 + (i % 3) * 0.35;
      const p = new THREE.Mesh(new THREE.BoxGeometry(s, s, s), std([0xc22b2b, 0x2b6fc2, 0xe0b12b, 0x2bb06a][i % 4]));
      p.position.set(P.x + Math.cos(a) * 9.5, y0 + s / 2, P.z + Math.sin(a) * 9.5); p.rotation.y = a; g.add(p);
    }
  }

  // ---- Ferris wheel in the arena ----
  const wheel = new THREE.Group();
  {
    const x = A.x - 22, z = A.z - 28, y0 = heightAt(x, z), R = 16, hub = R + 3;
    const base = new THREE.Group(); base.position.set(x, y0, z); g.add(base);
    const steel = std(0xdedede, { metalness: 0.5, roughness: 0.4 });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.45, hub * 1.08, 8), steel);
      leg.position.set(sx * 2.2, hub / 2, sz * 4.5); leg.rotation.z = sz * 0.0; leg.rotation.x = -sz * 0.24; base.add(leg);
    }
    wheel.position.set(0, hub, 0); base.add(wheel);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(R, 0.3, 6, 48), steel); rim.rotation.y = Math.PI / 2; wheel.add(rim);
    const rimLights = new THREE.Mesh(new THREE.TorusGeometry(R + 0.35, 0.12, 4, 96), glow(0xff5fd0, 2)); rimLights.rotation.y = Math.PI / 2; wheel.add(rimLights);
    const n = 16, cabMats = [0xd63a34, 0x2b6fc2, 0xf0be28, 0x2f8a5e].map((c) => std(c));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, R, 4), steel);
      sp.position.set(0, Math.sin(a) * R / 2, Math.cos(a) * R / 2); sp.rotation.x = a - Math.PI / 2; wheel.add(sp);
      const cab = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.8, 1.8), cabMats[i % 4]);
      cab.position.set(0, Math.sin(a) * R - 1.2, Math.cos(a) * R); cab.name = "cab"; wheel.add(cab);
    }
    box(x, z, 3, hub / 2, 5);
  }

  // ---- carousel ----
  const carousel = new THREE.Group();
  {
    const x = A.x + 22, z = A.z - 26, y0 = heightAt(x, z);
    carousel.position.set(x, y0, z); g.add(carousel);
    const deck = new THREE.Mesh(new THREE.CylinderGeometry(7, 7, 0.6, 32), std(0xf3e6c8)); deck.position.y = 0.3; carousel.add(deck);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(8, 3.2, 24), std(0xc22b2b)); roof.position.y = 5.8; carousel.add(roof);
    const crown = new THREE.Mesh(new THREE.TorusGeometry(7.8, 0.18, 4, 64), glow(0xffe08a, 2.4)); crown.rotation.x = Math.PI / 2; crown.position.y = 4.2; carousel.add(crown);
    const pole = new THREE.CylinderGeometry(0.07, 0.07, 3.6, 5), gold = std(0xe0b12b, { metalness: 0.6, roughness: 0.3 });
    const horse = new THREE.BoxGeometry(0.5, 0.8, 1.6), hm = [0xffffff, 0x3a2a20, 0xb07040].map((c) => std(c));
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2, r = 5.4;
      const p = new THREE.Mesh(pole, gold); p.position.set(Math.cos(a) * r, 2.4, Math.sin(a) * r); carousel.add(p);
      const h = new THREE.Mesh(horse, hm[i % 3]); h.position.set(Math.cos(a) * r, 1.6, Math.sin(a) * r); h.rotation.y = -a; h.name = "horse"; carousel.add(h);
    }
    const core = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.4, 4.4, 16), std(0xf3e6c8)); core.position.y = 2.4; carousel.add(core);
    box(x, z, 1.4, 2.2, 1.4);
  }

  // ---- ice rink ----
  {
    const x = A.x, z = A.z + 18, W = 30, D = 20;
    const hs = [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]].map(([sx, sz]) => heightAt(x + sx * W / 2, z + sz * D / 2));
    const y0 = Math.max(...hs) + 0.25, lo = Math.min(...hs) - 0.5;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(W + 1, y0 - lo, D + 1), std(0x8a8f96)); deck.position.set(x, (y0 + lo) / 2 - 0.01, z); g.add(deck);
    addStaticBox({ x, y: (y0 + lo) / 2, z, hx: W / 2 + 0.5, hy: (y0 - lo) / 2, hz: D / 2 + 0.5, rot: 0 });
    const ice = new THREE.Mesh(new THREE.PlaneGeometry(W, D), std(0xdff4ff, { roughness: 0.08, metalness: 0.1 }));
    ice.rotation.x = -Math.PI / 2; ice.position.set(x, y0, z); ice.receiveShadow = true; g.add(ice);
    const board = std(0x2b6fc2);
    for (const [bx, bz, w, d] of [[0, -D / 2, W, 0.3], [0, D / 2, W, 0.3], [-W / 2, 0, 0.3, D], [W / 2, 0, 0.3, D]] as const) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, 1.1, d), board); b.position.set(x + bx, y0 + 0.55, z + bz); g.add(b);
      if (bz !== D / 2) box(x + bx, z + bz, w / 2, 0.55, d / 2);
    }
    // skaters gliding round (simple figures)
    const sk = new THREE.Group(); sk.position.set(x, y0, z); sk.name = "skaters"; g.add(sk);
    const coat = [0xc22b2b, 0x2b6fc2, 0x2bb06a, 0xe0b12b, 0x8a4ad7];
    for (let i = 0; i < 8; i++) {
      const f = new THREE.Group();
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.25, 0.9, 3, 6), std(coat[i % 5])); body.position.y = 0.9; f.add(body);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), std(0xe0b896)); head.position.y = 1.75; f.add(head);
      f.userData = { r: 4 + (i % 4) * 1.8, a: i * 0.8, v: 0.25 + (i % 3) * 0.08 };
      sk.add(f);
    }
  }

  // ---- Santa's house ----
  {
    const x = P.x + 26, z = P.z - 18, y0 = heightAt(x, z);
    const h = new THREE.Group(); h.position.set(x, y0, z); h.rotation.y = -0.6; g.add(h);
    const walls = new THREE.Mesh(new THREE.BoxGeometry(9, 4.5, 7), std(0x8a5a36)); walls.position.y = 2.25; h.add(walls);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(7.2, 4, 4), std(0xf4f6fa)); roof.position.y = 6.5; roof.rotation.y = Math.PI / 4; roof.scale.set(1, 1, 0.8); h.add(roof);
    const chim = new THREE.Mesh(new THREE.BoxGeometry(1, 3, 1), std(0x9a3a2a)); chim.position.set(2.2, 7, 0); h.add(chim);
    const door = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.6, 0.1), std(0xc22b2b)); door.position.set(0, 1.3, 3.52); h.add(door);
    for (const sx of [-2.8, 2.8]) { const w = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.2, 0.1), glow(0xffc870, 1.6)); w.position.set(sx, 2.6, 3.52); h.add(w); }
    box(x, z, 4.5, 2.4, 3.5, -0.6);
  }

  // ---- entrance arch with the name, and strings of lights ----
  {
    const x = P.x - 40, z = P.z + 2, y0 = heightAt(x, z);
    const arch = new THREE.Group(); arch.position.set(x, y0, z); arch.rotation.y = Math.PI / 2; g.add(arch);
    const red = std(0xc22b2b);
    for (const sx of [-5, 5]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.8, 7, 0.8), red); p.position.set(sx, 3.5, 0); arch.add(p); box(x, z + sx, 0.4, 3.5, 0.4); }
    const cv = document.createElement("canvas"); cv.width = 1024; cv.height = 160;
    const c = cv.getContext("2d")!;
    c.fillStyle = "#0c2a1a"; c.fillRect(0, 0, 1024, 160);
    c.fillStyle = "#ffe08a"; c.font = "bold 70px Georgia, serif"; c.textAlign = "center"; c.textBaseline = "middle";
    c.fillText("✦ CASCAIS WONDERLAND ✦", 512, 84);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(11, 1.7), new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.9, side: THREE.FrontSide }));
    sign.position.set(0, 7.4, 0.05); arch.add(sign);
    const back = sign.clone(); back.rotation.y = Math.PI; back.position.z = -0.05; arch.add(back);
    // light strings across the lawn, zig-zagging between the tree and the stalls
    const bulb = new THREE.SphereGeometry(0.16, 5, 3), warm = glow(0xffd890, 3);
    for (let s = 0; s < 8; s++) {
      const a0 = (s / 8) * Math.PI * 2, x1 = P.x + Math.cos(a0) * 34, z1 = P.z + Math.sin(a0) * 30;
      for (let i = 1; i < 18; i++) {
        const f = i / 18, bx = P.x + (x1 - P.x) * f, bz = P.z + (z1 - P.z) * f;
        const y = heightAt(bx, bz) + 22 * (1 - f) + 4 * f - Math.sin(f * Math.PI) * 3;
        const b = new THREE.Mesh(bulb, warm); b.position.set(bx, y, bz); g.add(b);
      }
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, 4.2, 6), std(0x333333)); pole.position.set(x1, heightAt(x1, z1) + 2.1, z1); g.add(pole);
    }
  }
  g.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.receiveShadow = true; });

  // ---- market stalls (Kenney town kit) in two rings round the tree ----
  const stalls = ["tStallR", "tStallG"].map((k) => prepared.get(k)).filter((p) => p);
  if (stalls.length) {
    const im = stalls.map((p) => new THREE.InstancedMesh(p!.geometry, makeGroupMaterial("town"), 40));
    im.forEach((m) => { m.count = 0; g.add(m); });
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), S = new THREE.Vector3(1.15, 1.15, 1.15);
    for (const [r, n] of [[18, 14], [27, 20]] as const) for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + r, x = P.x + Math.cos(a) * r, z = P.z + Math.sin(a) * r * 0.85;
      if (Math.hypot(x - (P.x + 26), z - (P.z - 18)) < 9) continue;
      const m = im[i % im.length];
      Q.setFromAxisAngle(V.set(0, 1, 0), Math.atan2(P.x - x, P.z - z));
      m.setMatrixAt(m.count++, M.compose(V.set(x, heightAt(x, z), z), Q, S));
      box(x, z, 1.2, 1.4, 0.9, Math.atan2(P.x - x, P.z - z));
    }
    im.forEach((m) => { m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere(); m.castShadow = true; });
  }

  // ---- the kids' roller coaster, on the lawn south of the fair
  const coaster = buildCoaster(P.x + 8, P.z + 52, 0);
  g.add(coaster.group);
  // where visitors head for
  ATTRACTIONS.push(coaster.queue, { x: P.x, z: P.z + 10 }, { x: A.x - 22, z: A.z - 14 }, { x: A.x + 22, z: A.z - 14 }, { x: A.x, z: A.z + 4 }, { x: P.x + 26, z: P.z - 10 });

  let t = 0;
  const skaters = g.getObjectByName("skaters")!;
  return {
    group: g,
    coaster,
    blip: { x: P.x, z: P.z },
    update(dt: number, fx: number, fz: number) {
      g.visible = Math.hypot(fx - P.x, fz - P.z) < 1500;
      if (!g.visible) return;
      t += dt;
      coaster.update(dt, Math.hypot(fx - coaster.station.x, fz - coaster.station.z) < 140);
      wheel.rotation.x = t * 0.08;
      for (const c of wheel.children) if (c.name === "cab") c.rotation.x = -wheel.rotation.x;
      carousel.rotation.y = t * 0.45;
      for (const h of carousel.children) if (h.name === "horse") h.position.y = 1.6 + Math.sin(t * 2 + h.position.x) * 0.35;
      for (const f of skaters.children) {
        const u = f.userData as { r: number; a: number; v: number };
        u.a += u.v * dt;
        f.position.set(Math.cos(u.a) * u.r * 1.4, 0, Math.sin(u.a) * u.r * 0.8);
        f.rotation.y = -u.a;
      }
    },
  };
}
