// Zé's workshop: paint, finish, wheels, tinted glass, ride height, a wing, light under the car, and the parts you can
// feel: engine, tyres, brakes and armour. A tune is a small plain object, so it fits in a save and goes to friends.
import * as THREE from "three";
import { CAR_SPECS, type Car } from "./car";
import type { CarroModel } from "./carros";

export interface Tune { paint?: number; finish?: number; wheels?: number; tint?: number; low?: number; wing?: number; glow?: number; engine?: number; tyres?: number; brakes?: number; armour?: number }
/** what the workshop offers: name, price, value */
export interface Part { key: keyof Tune; title: string; opts: [string, number, number][] }
export const PARTS: Part[] = [
  { key: "paint", title: "Paint", opts: [["Alfama red", 200, 0xa31621], ["Tejo blue", 200, 0x14418f], ["Sunset orange", 200, 0xd9560f], ["Pine green", 200, 0x12402c], ["Lisbon yellow", 200, 0xe0a800], ["Calçada white", 200, 0xe9e9e6], ["Night black", 200, 0x08090b], ["Gunmetal", 200, 0x4a5058], ["Jacaranda purple", 350, 0x5b2a9c], ["Bubblegum", 350, 0xe0558f], ["Turquoise", 350, 0x0f9c9c], ["Champagne gold", 500, 0xb08a3e]] },
  { key: "finish", title: "Finish", opts: [["Gloss", 0, 0], ["Metallic", 250, 1], ["Matte", 300, 2], ["Chrome", 1500, 3]] },
  { key: "wheels", title: "Wheels", opts: [["Factory", 0, 0], ["Black", 300, 0x202226], ["Gold", 450, 0xe0aa3a], ["Bronze", 400, 0x9c6a3c], ["White", 300, 0xffffff], ["Red", 350, 0xc02020]] },
  { key: "tint", title: "Windows", opts: [["Clear", 0, 0], ["Smoked", 150, 1], ["Limo black", 300, 2]] },
  { key: "low", title: "Suspension", opts: [["Factory", 0, 0], ["Lowered", 400, 1], ["Slammed", 700, 2]] },
  { key: "wing", title: "Rear wing", opts: [["None", 0, 0], ["Lip", 300, 1], ["GT wing", 900, 2]] },
  { key: "glow", title: "Underglow", opts: [["Off", 0, 0], ["Blue", 400, 0x2a6bff], ["Purple", 400, 0x9a30ff], ["Green", 400, 0x20ff70], ["Red", 400, 0xff2030], ["White", 400, 0xf0f4ff]] },
  { key: "engine", title: "Engine", opts: [["Factory", 0, 0], ["Stage 1 · +15%", 800, 1], ["Stage 2 · +30%", 2000, 2], ["Stage 3 turbo · +50%", 4500, 3]] },
  { key: "tyres", title: "Tyres", opts: [["Factory", 0, 0], ["Sport", 500, 1], ["Semi-slick", 1200, 2]] },
  { key: "brakes", title: "Brakes", opts: [["Factory", 0, 0], ["Sport", 400, 1], ["Race", 1000, 2]] },
  { key: "armour", title: "Armour", opts: [["None", 0, 0], ["Light", 900, 1], ["Heavy", 2500, 2]] },
];
/** keep only what the workshop really sells (saves and friends send this) */
export function cleanTune(t: unknown): Tune {
  const o: Tune = {}; if (!t || typeof t !== "object") return o;
  for (const p of PARTS) { const v = (t as Record<string, unknown>)[p.key]; if (p.opts.some((q) => q[2] === v)) o[p.key] = v as number; }
  return o;
}

const tyreMats = new Map<string, THREE.MeshStandardMaterial>(), glassMats = new Map<string, THREE.MeshStandardMaterial>();
let glowTex: THREE.Texture | null = null;
const softRect = () => {
  if (glowTex) return glowTex; const c = document.createElement("canvas"); c.width = 64; c.height = 128; const g = c.getContext("2d")!, im = g.createImageData(64, 128);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 64; x++) { const u = Math.abs(x - 31.5) / 32, v = Math.abs(y - 63.5) / 64, e = (q: number) => Math.min(1, Math.max(0, (1 - q) / 0.42)), a = e(u) * e(v); im.data.set([255, 255, 255, 255 * a * a], (y * 64 + x) * 4); }
  g.putImageData(im, 0, 0); return (glowTex = new THREE.CanvasTexture(c));
};

/** dress a car's model; `size` is its body (w, h, l) */
export function dressCar(root: THREE.Object3D, carro: CarroModel | null, size: THREE.Vector3, t: Tune) {
  const P = carro?.paint;
  if (P) {
    if (t.paint !== undefined && !P.onBeforeCompile.toString().includes("uLiv")) P.color.setHex(t.paint);
    if (t.finish !== undefined) { const F = [[0.55, 0.42, 1], [0.85, 0.32, 1], [0.1, 0.78, 0], [1, 0.06, 1]][t.finish] ?? [0.55, 0.42, 1]; P.metalness = F[0]; P.roughness = F[1]; if ("clearcoat" in P) (P as THREE.MeshPhysicalMaterial).clearcoat = F[2]; if (t.finish >= 2) { P.roughnessMap = P.metalnessMap = null; P.needsUpdate = true; } P.envMapIntensity = t.finish === 3 ? 1.5 : 1; }
  }
  root.traverse((o) => {
    const m = o as THREE.Mesh; if (!m.isMesh || o.userData.tune) return; const src = (o.userData.mat0 ??= m.material) as THREE.MeshStandardMaterial;
    if (/^(RB1c_Tire|RO1a_Tire|rims)/i.test(src.name) && t.wheels !== undefined) { if (!t.wheels) m.material = src; else { const k = src.name + t.wheels; let M = tyreMats.get(k); if (!M) { M = src.clone(); M.color.setHex(t.wheels).multiplyScalar(1.5); M.metalness = 0.6; tyreMats.set(k, M); } m.material = M; } }
    if (/^glass$|Transp/i.test(src.name) && t.tint !== undefined) { if (!t.tint) m.material = src; else { const k = src.name + t.tint; let M = glassMats.get(k); if (!M) { M = src.clone(); M.color.setRGB(0.012, 0.013, 0.016); M.map = null; M.opacity = t.tint === 2 ? 0.96 : 0.76; glassMats.set(k, M); } m.material = M; } }
  });
  for (const o of [...root.children]) if (o.userData.tune) { root.remove(o); (o as THREE.Mesh).traverse((q) => (q as THREE.Mesh).geometry?.dispose()); }
  const add = (o: THREE.Object3D) => { o.userData.tune = true; o.traverse((q) => { q.userData.tune = true; }); root.add(o); };
  if (t.wing) { // find the top of the boot, then stand the wing on it
    const inv = root.matrixWorld.clone().invert(), box = new THREE.Box3(), v = new THREE.Vector3(), zr = -size.z / 2 + 0.28; let top = size.y * 0.55, best = 0; root.updateMatrixWorld(true); inv.copy(root.matrixWorld).invert();
    root.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh || o.userData.tune) return; const a = m.geometry.attributes.position; box.setFromBufferAttribute(a as THREE.BufferAttribute); const M = inv.clone().multiply(m.matrixWorld); for (let i = 0, s = Math.max(1, Math.floor(a.count / 4000)); i < a.count; i += s) { v.fromBufferAttribute(a, i).applyMatrix4(M); if (Math.abs(v.z - zr) < 0.16 && Math.abs(v.x) < size.x * 0.32 && v.y > best) best = v.y; } });
    if (best > 0.4) top = best;
    const g = new THREE.Group(), mat = new THREE.MeshStandardMaterial({ color: t.wing === 2 ? 0x121316 : P ? P.color.getHex() : 0x121316, roughness: 0.35, metalness: 0.4 }), w = size.x * (t.wing === 2 ? 0.86 : 0.66), blade = new THREE.CylinderGeometry(0.5, 0.5, w, 16, 1); blade.rotateZ(Math.PI / 2); blade.scale(1, 0.045, t.wing === 2 ? 0.3 : 0.2);
    const y = t.wing === 2 ? 0.3 : 0.035, b = new THREE.Mesh(blade, mat); b.position.y = y; b.rotation.x = -0.12; g.add(b);
    if (t.wing === 2) for (const s of [-1, 1]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.03, y + 0.02, 0.12), mat); leg.position.set(s * w * 0.28, y / 2, 0.02); const end = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.17, 0.32), mat); end.position.set(s * w / 2, y, 0); g.add(leg, end); }
    g.position.set(0, top - 0.01, zr); g.traverse((o) => { o.castShadow = true; }); add(g);
  }
  if (t.glow) { const m = new THREE.Mesh(new THREE.PlaneGeometry(size.x * 1.75, size.z * 1.3), new THREE.MeshBasicMaterial({ map: softRect(), color: new THREE.Color(t.glow).multiplyScalar(1.6), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4 })); m.rotation.x = -Math.PI / 2; m.position.y = 0.06; m.renderOrder = 3; m.userData.glow = true; add(m); }
}

/** fit a tune to a car you can drive */
export function applyTune(car: Car, t: Tune) {
  const base = CAR_SPECS[car.key] ?? car.spec;
  car.tune = t; const E = t.engine ?? 0;
  car.spec = { ...base, power: base.power * [1, 1.15, 1.3, 1.5][E], maxV: base.maxV * [1, 1.06, 1.12, 1.2][E], grip: base.grip * [1, 1.12, 1.25][t.tyres ?? 0], stiffness: base.stiffness * [1, 1.2, 1.4][t.low ?? 0], brakes: [1, 1.35, 1.7][t.brakes ?? 0], tough: [1, 0.6, 0.35][t.armour ?? 0] };
  car.lower([0, 0.05, 0.095][t.low ?? 0]);
  dressCar(car.root, car.carro, car.size, t);
}
