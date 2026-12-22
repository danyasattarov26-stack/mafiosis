// The heavy stuff: city bus, garbage truck and box truck. The bodies come from Polyfork; here they get proper
// paint, dark glass, round tyres on steel rims, lights that work, number plates and a lit destination board.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { nightUniform } from "../world/night";

type Kind = "bus" | "garbage" | "delivery";
export const PESADOS = new Set<string>(["bus", "garbage", "delivery"]);
type Role = "paint" | "glass" | "trim" | "head" | "tail";
/** each flat colour in the files → what it's made of and its new colour */
const MAP: Record<Kind, [r: number, g: number, b: number, role: Role, hex: number][]> = {
  bus: [[0.05, 0.054, 0.063, "trim", 0x1b1c1f], [0.839, 0.784, 0.651, "paint", 0xf0b400], [0.159, 0.275, 0.361, "glass", 0x10161a], [0.159, 0.275, 0.352, "paint", 0xe9e7e0], [0.807, 0.392, 0.019, "head", 0xfff2d8], [0.366, 0.068, 0.04, "tail", 0x8a1010]],
  garbage: [[0.198, 0.258, 0.275, "paint", 0x2f7a46], [0.032, 0.026, 0.025, "trim", 0x191a1c], [0.06, 0.084, 0.114, "paint", 0x24613a], [0.776, 0.716, 0.631, "paint", 0xeeeeea], [0.045, 0.065, 0.089, "glass", 0x10161a], [0.745, 0.381, 0.042, "head", 0xffe2a8], [0.871, 0.839, 0.745, "head", 0xfff2d8], [0.468, 0.038, 0.036, "tail", 0x8a1010]],
  delivery: [[0.05, 0.054, 0.063, "trim", 0x1b1c1f], [0.462, 0.423, 0.352, "paint", 0xf1f0ec], [0.474, 0.434, 0.361, "paint", 0xdcdbd6], [0.839, 0.784, 0.651, "paint", 0x2f5f9e], [0.159, 0.275, 0.352, "glass", 0x10161a], [0.807, 0.392, 0.019, "head", 0xfff2d8], [0.366, 0.068, 0.04, "tail", 0x8a1010], [0.791, 0.381, 0.017, "tail", 0xb05a10]],
};
const mats: Record<Role, THREE.MeshStandardMaterial> = {
  paint: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.05, clearcoat: 0.7, clearcoatRoughness: 0.12, flatShading: false }),
  glass: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.06, metalness: 0.35 }),
  trim: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }),
  head: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.2, emissive: 0xffe7bd, emissiveIntensity: 0 }),
  tail: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, emissive: 0xff1a10, emissiveIntensity: 0 }),
};
// road dirt climbs the lower half of the body
mats.paint.onBeforeCompile = (sh) => {
  sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vP;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvP = position;");
  sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vP; float dn(vec3 p){ return fract(sin(dot(floor(p), vec3(12.99, 78.2, 37.7))) * 43758.5); }")
    .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nfloat dirt = smoothstep(1.5, 0.35, vP.y) * (0.35 + 0.25 * dn(vP * 9.0) + 0.2 * dn(vP * 2.3)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.14, 0.115), dirt * 0.75); roughnessFactor = mix(roughnessFactor, 0.9, dirt);");
};
const signMat = (c: HTMLCanvasElement, glow: boolean) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return new THREE.MeshStandardMaterial({ map: t, roughness: 0.4, ...(glow ? { emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.9 } : {}) }); };
function sign(w: number, h: number, draw: (g: CanvasRenderingContext2D, W: number, H: number) => void, glow = false) {
  const c = document.createElement("canvas"); c.width = 512; c.height = Math.round((512 * h) / w); const g = c.getContext("2d")!; draw(g, c.width, c.height);
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), signMat(c, glow));
}
const led = (txt: string) => (g: CanvasRenderingContext2D, W: number, H: number) => { g.fillStyle = "#0a0a08"; g.fillRect(0, 0, W, H); g.fillStyle = "#ffb52e"; g.font = `700 ${H * 0.74}px Arial, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(txt, W / 2, H * 0.54, W * 0.94); g.fillStyle = "rgba(0,0,0,.45)"; for (let x = 0; x < W; x += 5) g.fillRect(x, 0, 1, H); for (let y = 0; y < H; y += 5) g.fillRect(0, y, W, 1); };
const plate = (txt: string) => (g: CanvasRenderingContext2D, W: number, H: number) => { g.fillStyle = "#f4f4f0"; g.fillRect(0, 0, W, H); g.fillStyle = "#1c3f94"; g.fillRect(0, 0, W * 0.09, H); g.fillStyle = "#141414"; g.font = `700 ${H * 0.78}px Arial, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(txt, W * 0.54, H * 0.55, W * 0.82); };

/** a truck wheel: rounded tyre with grooves, steel rim with bolts; axle along x, outside towards +x */
function wheel(r: number, w: number) {
  const tyre = new THREE.LatheGeometry([[0.58, -0.5], [0.86, -0.5], [0.97, -0.42], [1, -0.25], [0.985, -0.22], [0.985, -0.17], [1, -0.14], [1, 0.14], [0.985, 0.17], [0.985, 0.22], [1, 0.25], [0.97, 0.42], [0.86, 0.5], [0.58, 0.5]].map(([a, b]) => new THREE.Vector2(a * r, b * w)), 28).rotateZ(-Math.PI / 2);
  const rim = new THREE.LatheGeometry([[0, 0.16], [0.16, 0.2], [0.2, 0.08], [0.4, 0.02], [0.46, 0.3], [0.56, 0.44], [0.6, 0.44], [0.6, -0.4], [0, -0.4]].map(([a, b]) => new THREE.Vector2(a * r, b * w)), 28).rotateZ(-Math.PI / 2);
  const g = new THREE.Group(), steel = new THREE.MeshStandardMaterial({ color: 0xb9bcc0, roughness: 0.38, metalness: 0.75, side: THREE.DoubleSide }), rubber = new THREE.MeshStandardMaterial({ color: 0x17171a, roughness: 0.92, side: THREE.DoubleSide });
  const bolts = new THREE.InstancedMesh(new THREE.CylinderGeometry(r * 0.035, r * 0.035, w * 0.12, 6).rotateZ(Math.PI / 2), steel, 10), M = new THREE.Matrix4();
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; bolts.setMatrixAt(i, M.makeTranslation(w * 0.08, Math.sin(a) * r * 0.3, Math.cos(a) * r * 0.3)); }
  g.add(new THREE.Mesh(tyre, rubber), new THREE.Mesh(rim, steel), bolts); return g;
}

const made = new Map<string, THREE.Group>();
export async function loadPesados() {
  const L = new GLTFLoader();
  await Promise.all((Object.keys(MAP) as Kind[]).map(async (k) => {
    const src = (await L.loadAsync(`models/pesados/${k}.glb`)).scene; src.updateMatrixWorld(true);
    const out = new THREE.Group(), hubs: [string, THREE.Vector3][] = []; let R = 0.45, W = 0.28; let body: THREE.BufferGeometry | null = null;
    src.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { const b = new THREE.Box3().setFromObject(m), s = b.getSize(new THREE.Vector3()); if (s.z > 3) { body = m.geometry; if (body.index) body = body.toNonIndexed(); } else { R = s.z / 2; W = s.x; } } if (/^wheel-/.test(o.name)) hubs.push([o.name, o.getWorldPosition(new THREE.Vector3())]); });
    // sort every triangle by what it's made of
    const g = body! as THREE.BufferGeometry, P = g.attributes.position, N = g.attributes.normal, C = g.attributes.color, bins = new Map<Role, { p: number[]; n: number[]; c: number[] }>(), col = new THREE.Color();
    for (let i = 0; i < P.count; i += 3) {
      let best = MAP[k][0], bd = 9; for (const e of MAP[k]) { const d = Math.abs(C.getX(i) - e[0]) + Math.abs(C.getY(i) - e[1]) + Math.abs(C.getZ(i) - e[2]) * 3; if (d < bd) { bd = d; best = e; } }
      let role = best[3], hex = best[4]; if (k !== "bus" && role === "head" && P.getZ(i) < 0) { role = "tail"; hex = 0xb05a10; }
      if (k === "bus" && role === "paint" && P.getY(i) > 3.02) hex = 0xe9e7e0;
      const b = bins.get(role) ?? bins.set(role, { p: [], n: [], c: [] }).get(role)!; col.set(hex);
      for (let j = i; j < i + 3; j++) { b.p.push(P.getX(j), P.getY(j), P.getZ(j)); b.n.push(N.getX(j), N.getY(j), N.getZ(j)); b.c.push(col.r, col.g, col.b); }
    }
    for (const [role, b] of bins) { const q = new THREE.BufferGeometry(); q.setAttribute("position", new THREE.Float32BufferAttribute(b.p, 3)); q.setAttribute("normal", new THREE.Float32BufferAttribute(b.n, 3)); q.setAttribute("color", new THREE.Float32BufferAttribute(b.c, 3)); out.add(new THREE.Mesh(q, mats[role])); }
    for (const [name, h] of hubs) { const w = new THREE.Group(), f = name.includes("f") ? "front" : "back", s = h.x > 0 ? "left" : "right"; w.name = `wheel-${f}-${s}`; w.position.copy(h); const m = wheel(R, W * 0.95); if (h.x < 0) m.rotation.y = Math.PI; w.add(m); out.add(w); }
    const put = (m: THREE.Mesh, x: number, y: number, z: number, ry = 0) => { m.position.set(x, y, z); m.rotation.y = ry; out.add(m); };
    const no = { bus: "47-BR-28", garbage: "19-LX-07", delivery: "82-QM-55" }[k], ends = { bus: [5.52, -5.52, 0.62, 0.62], garbage: [4.02, -4.0, 0.62, 0.72], delivery: [3.02, -3.02, 0.5, 0.58] }[k];
    put(sign(0.52, 0.115, plate(no)), 0, ends[2], ends[0]); put(sign(0.52, 0.115, plate(no)), 0, ends[3], ends[1], Math.PI);
    if (k === "bus") { put(sign(1.75, 0.27, led("28  GRAÇA"), true), 0, 2.79, 5.53); put(sign(1.3, 0.2, led("28  GRAÇA"), true), -1.085, 2.78, 2.9, -Math.PI / 2); put(sign(0.5, 0.27, led("28"), true), 0.4, 2.79, -5.53, Math.PI);
      const ad = (g: CanvasRenderingContext2D, W: number, H: number) => { const q = g.createLinearGradient(0, 0, W, 0); q.addColorStop(0, "#0c6b74"); q.addColorStop(1, "#1fa08c"); g.fillStyle = q; g.fillRect(0, 0, W, H); g.fillStyle = "#fff"; g.font = `800 ${H * 0.46}px Arial, sans-serif`; g.textBaseline = "middle"; g.fillText("SARDINHAS DA AVÓ", W * 0.05, H * 0.4, W * 0.7); g.font = `500 ${H * 0.22}px Arial, sans-serif`; g.fillText("Frescas desde 1932", W * 0.05, H * 0.76); g.fillStyle = "#e9eef0"; g.beginPath(); g.ellipse(W * 0.87, H * 0.5, W * 0.085, H * 0.2, 0, 0, 7); g.moveTo(W * 0.79, H * 0.5); g.lineTo(W * 0.75, H * 0.24); g.lineTo(W * 0.75, H * 0.76); g.fill(); };
      put(sign(3.1, 0.62, ad), 1.115, 1.28, 0.1, Math.PI / 2); }
    if (k === "delivery") { const s = (g: CanvasRenderingContext2D, W: number, H: number) => { g.fillStyle = "#f1f0ec"; g.fillRect(0, 0, W, H); g.fillStyle = "#c8412b"; g.beginPath(); g.moveTo(0, H); g.lineTo(0, H * 0.72); g.bezierCurveTo(W * 0.4, H * 0.45, W * 0.6, H * 1.0, W, H * 0.6); g.lineTo(W, H); g.fill(); g.fillStyle = "#22384f"; g.font = `800 ${H * 0.2}px Arial, sans-serif`; g.textAlign = "center"; g.fillText("Mercado Sete", W / 2, H * 0.36, W * 0.86); g.font = `500 ${H * 0.09}px Arial, sans-serif`; g.fillText("fruta fresca, todos os dias", W / 2, H * 0.52, W * 0.8); }; for (const d of [1, -1]) put(sign(3.3, 1.5, s), 1.112 * d, 1.85, -0.95, (Math.PI / 2) * d); }
    if (k === "garbage") for (const d of [1, -1]) put(sign(2.4, 0.5, (g, W, H) => { g.fillStyle = "#2f7a46"; g.fillRect(0, 0, W, H); g.fillStyle = "#fff"; g.font = `800 ${H * 0.5}px Arial, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("LISBOA LIMPA", W / 2, H * 0.55); }), 1.3 * d, 2.4, 0.1, (Math.PI / 2) * d);
    made.set(k, out);
  }));
}
export function pesado(kind: string) { return made.get(kind)?.clone(true) ?? null; }
/** lamps on after dusk (one switch for all of them) */
export function lightPesados() { mats.head.emissiveIntensity = nightUniform.value * 3.2; mats.tail.emissiveIntensity = nightUniform.value * 1.6; }
