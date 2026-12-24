// The airport terminal: an original, walk-in building at the site of Lisbon's Terminal 1, beside runway
// 02/20. No loading screens: you walk (or drive) up to the glass front and through its open doors.
// Inside, one long hall under a floating roof on branching columns: check-in islands, departure boards,
// a security line, a café and shops airside, seating at six gates and jet bridges out to the apron.
// Staff at the desks and security, travellers wandering about.
import * as THREE from "three";
import { Builder } from "./monuments";
import { addStaticBox } from "./chunks";
import { allBuildings } from "./cityGen";
import { heightAt } from "./heightmap";
import { AIRPORT } from "./layout";
import { Person, folkLoaded, CIVILIANS } from "../game/folk";

// the hall's frame: u along the runway, v away from it (airside -v, landside +v)
const C = { x: 2589, z: -4055 };
const HU = 230, HV = 34, H = 19;
const T = { x: Math.sin(AIRPORT.yaw), z: Math.cos(AIRPORT.yaw) };
const S = { x: -T.z, z: T.x };
const YAW = AIRPORT.yaw;
export const wx = (u: number, v: number) => C.x + u * T.x + v * S.x;
export const wz = (u: number, v: number) => C.z + u * T.z + v * S.z;
const GATES = [-198, -162, -126, -90, -54, -18, 18, 54, 90, 126, 162, 198];
/** the gate whose jet bridge leads into a real cabin (flights.ts builds that bridge and the plane) */
export const BOARD_GATE = 6;
const DOORS = [-160, -80, 0, 80, 160];
const ARCHES = [-52, -44, -36, -28, -20, -12, -4, 4, 12, 20, 28, 36, 44, 52];

export const TERMINAL = { center: C, yaw: YAW, floor: 0, wx, wz, gates: GATES, hv: HV, T, S };

const STONE = 0xd9d4ca, STRIPE = 0x9a958d, CONC = 0xc8c3ba, STEEL = 0x5b6066, DARK = 0x2a2d31, WOOD = 0xa0703f, WHITE = 0xf2f2ef;
const ACCENT = 0x1f6fb5, BELT = 0x26282b, SEAT = 0x2f4f6f, PLANT = 0x3f7a3a;

/** remove the plain OSM boxes where the terminal goes */
function clearSite() {
  for (let i = allBuildings.length - 1; i >= 0; i--) {
    const b = allBuildings[i], dx = b.x - C.x, dz = b.z - C.z;
    const u = dx * T.x + dz * T.z, v = dx * S.x + dz * S.z;
    if (Math.abs(u) < HU + 40 && v > -HV - 50 && v < HV + 70) allBuildings.splice(i, 1);
  }
}

function canvasPanel(w: number, h: number, draw: (g: CanvasRenderingContext2D, W: number, H: number) => void) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  draw(c.getContext("2d")!, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return new THREE.MeshBasicMaterial({ map: t, toneMapped: false });
}

const DEST = ["PORTO", "FUNCHAL", "PONTA DELGADA", "FARO", "MADRID", "PARIS", "LONDRES", "LUANDA", "RIO DE JANEIRO", "SÃO PAULO", "NOVA IORQUE", "PRAIA", "MAPUTO", "BARCELONA", "ROMA", "GENEBRA", "AMESTERDÃO", "BERLIM"];
function boardMat(title: string, seed: number) {
  return canvasPanel(1024, 512, (g, W, Hh) => {
    g.fillStyle = "#0c1622"; g.fillRect(0, 0, W, Hh);
    g.fillStyle = "#f2c230"; g.font = "700 44px 'Space Grotesk', sans-serif"; g.textBaseline = "middle";
    g.fillText(title, 28, 40);
    g.fillStyle = "#7f93a8"; g.font = "600 22px 'Space Grotesk', sans-serif";
    g.fillText("HORA", 28, 92); g.fillText("DESTINO", 140, 92); g.fillText("VOO", 560, 92); g.fillText("PORTA", 700, 92); g.fillText("ESTADO", 820, 92);
    let r = seed;
    const rnd = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
    for (let i = 0; i < 10; i++) {
      const y = 130 + i * 37;
      g.fillStyle = i % 2 ? "#0f1c2b" : "#12212f"; g.fillRect(16, y - 17, W - 32, 34);
      const h = 7 + Math.floor(i * 0.9 + rnd() * 2), m = Math.floor(rnd() * 12) * 5;
      const st = ["EMBARQUE", "A HORAS", "A HORAS", "ATRASADO", "ÚLTIMA CHAMADA", "A HORAS"][Math.floor(rnd() * 6)];
      g.font = "600 26px 'Space Grotesk', monospace";
      g.fillStyle = "#f4f4f4"; g.fillText(`${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`, 28, y);
      g.fillText(DEST[Math.floor(rnd() * DEST.length)], 140, y);
      g.fillStyle = "#cfd8e2"; g.fillText(`VOO ${100 + Math.floor(rnd() * 899)}`, 560, y);
      g.fillText(String(1 + Math.floor(rnd() * 6)), 720, y);
      g.fillStyle = st === "ATRASADO" ? "#ff6b5b" : st === "EMBARQUE" || st === "ÚLTIMA CHAMADA" ? "#7fe08a" : "#f2c230"; g.fillText(st, 820, y);
    }
  });
}
function signMat(text: string, bg = "#1f6fb5", fg = "#ffffff", w = 512, h = 128) {
  return canvasPanel(w, h, (g, W, Hh) => {
    g.fillStyle = bg; g.fillRect(0, 0, W, Hh);
    g.fillStyle = fg; g.font = `800 ${Math.round(Hh * 0.55)}px 'Space Grotesk', sans-serif`; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(text, W / 2, Hh / 2 + 2);
  });
}

export interface Terminal { group: THREE.Group; crowd: Crowd; spawn: { x: number; z: number; y: number; yaw: number } }

export function buildTerminal(): Terminal {
  clearSite();
  // a level floor just above the highest ground under the hall
  let maxH = -Infinity, minH = Infinity;
  for (let u = -HU - 10; u <= HU + 10; u += 10) for (let v = -HV - 34; v <= HV + 40; v += 8) { const h = heightAt(wx(u, v), wz(u, v)); maxH = Math.max(maxH, h); minH = Math.min(minH, h); }
  const FY = maxH + 0.15;
  TERMINAL.floor = FY;
  const B = new Builder(), G = new Builder(), R = new Builder(), L = new Builder();
  /** a box in hall coordinates (centre u, v, bottom y above the floor, half sizes) */
  const box = (b: Builder, u: number, v: number, y: number, hu: number, hv: number, hy: number, color: number, solid = false, pitch = 0) => {
    const x = wx(u, v), z = wz(u, v);
    b.box(x, FY + y + hy, z, hv, hy, hu, YAW, pitch, color);
    if (solid) addStaticBox({ x, y: FY + y + hy, z, hx: hv, hy, hz: hu, rot: YAW, pitch: pitch || undefined });
  };
  // ---- floor slab, forecourt and a ramp down to the road
  const depth = FY - minH + 1.5;
  box(B, 0, 8, -2 * depth, HU + 6, HV + 6 + 8, depth, STONE, true);
  for (let u = -HU; u <= HU; u += 12) box(B, u, 8, 0, 0.12, HV + 13, 0.01, STRIPE);
  box(B, 0, HV + 28, -2 * depth, HU, 8, depth - 0.1, CONC, true); // the drop-off lane, a kerb lower
  const rise = FY - heightAt(wx(0, HV + 50), wz(0, HV + 50));
  if (rise > 0.3) {
    const run = Math.max(10, rise * 7), ang = Math.atan2(rise, run);
    const x = wx(0, HV + 36 + run / 2), z = wz(0, HV + 36 + run / 2);
    // pitched about the box's local x: here the ramp runs along v, so build it as its own box
    B.box(x, FY - rise / 2 - 0.4, z, HU - 20, 0.4, Math.hypot(run, rise) / 2, YAW + Math.PI / 2, ang, CONC);
    addStaticBox({ x, y: FY - rise / 2 - 0.4, z, hx: HU - 20, hy: 0.4, hz: Math.hypot(run, rise) / 2, rot: YAW + Math.PI / 2, pitch: ang });
  }
  // ---- roof: a thin floating slab, overhanging both fronts, on branching columns
  box(R, 0, 0, H, HU + 8, HV + 10, 0.6, WHITE, true);
  box(R, 0, 0, H - 0.25, HU + 8.2, HV + 10.2, 0.15, ACCENT);
  // a pale lit ceiling under the roof, with brighter skylight strips
  box(L, 0, 0, H - 0.68, HU, HV, 0.05, 0xc9c4ba);
  for (let u = -HU + 8; u <= HU - 8; u += 16) box(L, u, 0, H - 0.74, 1.2, HV - 2, 0.03, 0xfff7e6);
  for (const v of [-12, 12]) for (let u = -HU + 11; u <= HU - 11; u += 22) {
    box(B, u, v, 0, 0.45, 0.45, 5.5, WHITE, true);
    // four branches up to the roof
    for (const [du, dv] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) B.beam(wx(u, v), FY + 10.8, wz(u, v), wx(u + du * 5, v + dv * 5), FY + H, wz(u + du * 5, v + dv * 5), 0.22, WHITE);
  }
  // ---- fronts: glass between thin mullions; doors on the land side, gates on the air side
  const front = (v: number, gaps: number[], gapW: number) => {
    // solid pieces between the gaps, so colliders leave the openings clear
    const edges = [-HU, ...gaps.flatMap((g) => [g - gapW / 2, g + gapW / 2]), HU];
    for (let i = 0; i < edges.length; i += 2) {
      const a = edges[i], b = edges[i + 1], mu = (a + b) / 2, hu = (b - a) / 2;
      if (hu <= 0) continue;
      box(G, mu, v, 0.3, hu, 0.06, (H - 0.3) / 2, 0x9fc6dc, false);
      addStaticBox({ x: wx(mu, v), y: FY + H / 2, z: wz(mu, v), hx: 0.3, hy: H / 2, hz: hu, rot: YAW });
    }
    for (const g of gaps) box(G, g, v, 3.4, gapW / 2, 0.06, (H - 3.4) / 2, 0x9fc6dc); // glass over the openings
    for (let u = -HU; u <= HU; u += 4) if (!gaps.some((g) => Math.abs(u - g) < gapW / 2)) box(B, u, v, 0, 0.08, 0.12, H / 2, DARK);
    box(B, 0, v, 0, HU, 0.14, 0.15, DARK); box(B, 0, v, 3.3, HU, 0.14, 0.1, DARK); box(B, 0, v, 9, HU, 0.14, 0.08, DARK);
    for (const g of gaps) { box(B, g - gapW / 2, v, 0, 0.2, 0.2, 1.7, DARK); box(B, g + gapW / 2, v, 0, 0.2, 0.2, 1.7, DARK); }
  };
  front(HV, DOORS, 8);
  front(-HV, [...GATES, 0].sort((a, b) => a - b), 3); // the one in the middle leads to the hangars (airfield.ts)
  // ends
  for (const u of [-HU, HU]) box(B, u, 0, 0, 0.5, HV, H / 2, CONC, true);
  // entrance canopies and kerbside bollards
  for (const d of DOORS) { box(B, d, HV + 4, 4.2, 7, 4, 0.2, ACCENT); for (const s of [-6.5, 6.5]) box(B, d + s, HV + 7.6, 0, 0.12, 0.12, 2.1, STEEL); }
  for (let u = -HU + 4; u <= HU - 4; u += 4) box(B, u, HV + 19.6, 0, 0.15, 0.15, 0.45, STEEL, true);
  // ---- check-in islands (land side): a belt with desks on both sides, a letter board above
  const islands = [-195, -145, -95, -45, 45, 95, 145, 195];
  islands.forEach((u, i) => {
    box(B, u, 16, 0, 0.6, 8, 0.45, BELT, true);
    for (const s of [-1, 1]) {
      box(B, u + s * 2.2, 16, 0, 0.45, 8, 0.55, WOOD, true);
      for (let k = 0; k < 8; k++) box(B, u + s * 2.2, 9 + k * 2, 1.1, 0.25, 0.3, 0.2, DARK); // screens
    }
    box(B, u, 16, 0, 1.6, 0.25, 4.3, DARK);
    box(B, u, 24.4, 0, 1.4, 0.4, 2.4, DARK);
    void i;
  });
  // queue barriers
  for (const u of islands) for (let k = 0; k < 4; k++) for (const s of [-1, 1]) box(B, u + s * 5, 18 + k * 1.2 - 4, 0, 0.04, 0.04, 0.5, STEEL);
  // ---- security: a glass partition across the hall with arches to walk through
  const secV = 1;
  {
    const edges = [-HU, ...ARCHES.flatMap((a) => [a - 1.2, a + 1.2]), HU];
    for (let i = 0; i < edges.length; i += 2) {
      const a = edges[i], b = edges[i + 1];
      if (b - a <= 0) continue;
      box(G, (a + b) / 2, secV, 0, (b - a) / 2, 0.05, 1.3, 0xbcd6e6);
      addStaticBox({ x: wx((a + b) / 2, secV), y: FY + 1.3, z: wz((a + b) / 2, secV), hx: 0.15, hy: 1.3, hz: (b - a) / 2, rot: YAW });
    }
    for (const a of ARCHES) {
      box(B, a - 1.05, secV, 0, 0.12, 0.35, 1.15, 0xd8d8d8); box(B, a + 1.05, secV, 0, 0.12, 0.35, 1.15, 0xd8d8d8);
      box(B, a, secV, 2.3, 1.17, 0.35, 0.15, 0xd8d8d8);
      box(B, a + 3.2, secV + 2.5, 0, 0.4, 3.5, 0.45, BELT, true); // x-ray belt
      box(B, a + 3.2, secV + 1, 0.9, 0.55, 0.9, 0.45, 0x8a9099);
    }
  }
  // ---- air side: café, duty free and a bookshop along the middle, seats at the gates
  const units: [number, string, number][] = [[-150, "CAFÉ", 0x8a5a3a], [-90, "PASTELARIA", 0x9a6a2a], [-30, "LOJA FRANCA", 0x2d2f6e], [30, "LIVRARIA", 0x2f5a3a], [90, "FARMÁCIA", 0x2a7a5a], [150, "RESTAURANTE", 0x7a2a2a]];
  for (const [u, , col] of units) {
    box(B, u, -9, 0, 9, 0.2, 2.2, col, true); // back wall of the unit
    box(B, u - 9, -6, 0, 0.2, 3, 2.2, col, true); box(B, u + 9, -6, 0, 0.2, 3, 2.2, col, true);
    box(B, u, -6, 4.4, 9.2, 3.2, 0.2, col);
    if (u === -150 || u === 150) { box(B, u, -5, 0, 4, 0.5, 0.55, WOOD, true); for (const t of [-6, 6]) for (const w of [-2, 2]) { box(B, u + t, -12 + w, 0, 0.06, 0.06, 0.38, DARK); box(B, u + t, -12 + w, 0.75, 0.45, 0.45, 0.03, WHITE); } }
    else for (let k = 0; k < 3; k++) { box(B, u - 4 + k * 4, -4.5, 0, 1.2, 0.4, 0.8, WHITE, true); for (let j = 0; j < 4; j++) box(B, u - 4 + k * 4 - 0.9 + j * 0.6, -4.5, 1.6, 0.25, 0.3, 0.15, [0xc0392b, 0xf1c40f, 0x2980b9, 0x27ae60][(j + k) % 4]); }
    for (let k = 0; k < 6; k++) box(B, u - 7.5 + k * 3, -8.6, 0.3, 1.3, 0.25, 0.04, WHITE); // shelves on the back wall
  }
  for (const [gi, g] of GATES.entries()) {
    for (let r = 0; r < 4; r++) for (let k = 0; k < 6; k++) {
      const u = g - 7.5 + k * 3, v = -18 - r * 2.6;
      box(B, u, v, 0, 1.3, 0.35, 0.22, STEEL, true);
      box(B, u, v, 0.44, 1.3, 0.3, 0.05, SEAT);
      box(B, u, v - 0.32, 0.44, 1.3, 0.04, 0.35, SEAT);
    }
    box(B, g, -29, 0, 1.4, 0.5, 0.55, WOOD, true); // gate desk
    // jet bridge out to the apron, walkable, ending at a closed aircraft door
    if (gi === BOARD_GATE) continue;
    const L = 26;
    box(B, g, -HV - L / 2, -0.25, 1.7, L / 2, 0.25, STEEL, true);
    for (const s of [-1, 1]) box(B, g + s * 1.7, -HV - L / 2, 0, 0.1, L / 2, 1.4, 0xb8bcc2, true);
    box(B, g, -HV - L / 2, 2.8, 1.8, L / 2, 0.12, 0xb8bcc2, true);
    box(B, g, -HV - L - 0.1, 0, 1.7, 0.12, 1.4, 0x9aa0a6, true);
    const legY = FY - heightAt(wx(g, -HV - L + 3), wz(g, -HV - L + 3));
    box(B, g, -HV - L + 3, -legY, 0.3, 0.3, legY / 2, DARK, true);
    box(B, g + 2.4, -HV - L + 3, -legY, 0.3, 0.3, legY / 2, DARK);
  }
  // planters
  for (let u = -HU + 20; u <= HU - 20; u += 30) for (const v of [-2.5, 6]) { box(B, u + 7, v, 0, 1.2, 1.2, 0.4, CONC, true); box(B, u + 7, v, 0.8, 0.9, 0.9, 0.8, PLANT); }

  const group = new THREE.Group();
  const body = B.mesh(); group.add(body);
  const roof = R.mesh(); roof.castShadow = false; group.add(roof);
  const lit = L.mesh() as THREE.Mesh; lit.material = new THREE.MeshBasicMaterial({ vertexColors: true }); lit.castShadow = false; lit.receiveShadow = false; group.add(lit);
  const glass = G.mesh();
  glass.material = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.28, roughness: 0.05, metalness: 0.4, depthWrite: false });
  glass.castShadow = false; glass.renderOrder = 2;
  group.add(glass);

  // ---- signs and boards (textured planes)
  const plane = (mat: THREE.Material, u: number, v: number, y: number, w: number, h: number, face: 1 | -1) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    m.position.set(wx(u, v), FY + y, wz(u, v));
    // planes face +z by default: turn to face ±v
    m.rotation.y = Math.atan2(S.x * face, S.z * face);
    group.add(m);
    return m;
  };
  const big = signMat("AEROPORTO DE LISBOA", "#ffffff", "#1f6fb5", 1024, 128);
  plane(big, 0, HV + 10.3, H - 1.4, 40, 5, 1);
  islands.forEach((u, i) => {
    const m = signMat(`CHECK-IN ${"ABCDEFGH"[i]}`);
    plane(m, u, 24.82, 3.6, 2.6, 0.65, 1);
    plane(m, u, 23.98, 3.6, 2.6, 0.65, -1);
  });
  for (const [u, s] of [[-120, 11], [-20, 23], [20, 47], [120, 61]] as const) {
    const m = boardMat("PARTIDAS", s);
    const b = plane(m, u, 5.2, 6.2, 12, 6, 1);
    const back = new THREE.Mesh(new THREE.BoxGeometry(12.4, 6.4, 0.3), new THREE.MeshStandardMaterial({ color: DARK }));
    back.position.copy(b.position); back.rotation.copy(b.rotation); back.translateZ(-0.2); group.add(back);
  }
  plane(signMat("CONTROLO DE SEGURANÇA", "#f2c230", "#14161a", 1024, 128), 0, secV + 0.4, 4.2, 22, 2.75, 1);
  plane(signMat("PORTAS 1–12  ·  ILHAS: PORTA 7", "#14161a", "#f2c230", 1024, 128), 0, secV - 0.4, 4.2, 20, 2.5, -1);
  for (const [u, name] of units) plane(signMat(name, "#14161a", "#ffffff"), u, -2.75, 4.0, 7, 1.75, -1);
  GATES.forEach((g, i) => {
    plane(signMat(`PORTA ${i + 1}`, "#14161a", "#f2c230", 512, 128), g, -HV + 1.2, 4.6, 4, 1, 1);
    plane(signMat(`PORTA ${i + 1}`, "#14161a", "#f2c230", 512, 128), g, -26, 3.2, 3.2, 0.8, 1);
  });
  plane(signMat("PARTIDAS · DEPARTURES", "#1f6fb5", "#ffffff", 1024, 128), 0, HV + 4.05, 3.7, 12, 1.5, 1);

  const crowd = new Crowd(group, FY);
  const spawn = { x: wx(0, HV + 18), z: wz(0, HV + 18), y: FY + 0.1, yaw: Math.atan2(-S.x, -S.z) };
  return { group, crowd, spawn };
}

// ---------------------------------------------------------------- people inside
interface Walker { p: Person; u: number; v: number; tu: number; tv: number; wait: number; speed: number; fixed: boolean; face?: number; y?: number }
export class Crowd {
  walkers: Walker[] = [];
  private made = false;
  constructor(private group: THREE.Group, private fy: number) {}
  private make() {
    this.made = true;
    const add = (key: string, u: number, v: number, fixed: boolean, face?: number, act?: string, y?: number) => {
      if (!folkLoaded(key)) return;
      const p = new Person(key, 0.96 + Math.random() * 0.08);
      p.pose.phase = Math.random() * 6; if (act) p.pose.act = act as typeof p.pose.act;
      this.group.add(p.root);
      this.walkers.push({ p, u, v, tu: u, tv: v, wait: Math.random() * 3, speed: 1.1 + Math.random() * 0.4, fixed, face, y });
    };
    // desk staff and security
    for (const u of [-195, -145, -95, -45, 45, 95, 145, 195]) for (const v of [11, 17]) add("bf1", u + (v > 12 ? -1.2 : 1.2), v, true, v > 12 ? -1 : 1);
    for (const a of [-44, -20, 4, 28, 52]) add("guarda", a + 1.8, 2.4, true, 1);
    for (const g of [-162, -90, -18, 18, 90, 162]) add("bf1", g, -30, true, 1);
    // passport officers in their booths, customs behind the tables, guards at the open lanes
    for (const u of [-5.6, -2.7, 2.7, 5.6]) add("guarda", u, -19.2, true, 1);
    for (const u of [-6.3, 6.3]) add("guarda", u, -27.6, true, 1);
    for (const u of [-5.9, 2.1, 10.1]) add("guarda", u, 3.4, true, 1);
    // queues: at the open lanes and at the passports
    const C2 = CIVILIANS, q = (i: number) => C2[(i * 5 + 3) % C2.length], acts = ["text", "idle", "phone", "look", "idle2", "text", "listen"];
    [[-28, 0], [-28, 1], [-28, 2], [20, 0], [20, 1], [28, 0], [28, 1]].forEach(([u, k], i) => add(q(i), u + (i % 2) * 0.25, 3.4 + k * 1.15, true, -1, acts[i % 7]));
    [[-5.6, 0], [-5.6, 1], [5.6, 0], [5.6, 1]].forEach(([u, k], i) => add(q(i + 7), u, -17.9 + k * 1.1, true, -1, acts[(i + 2) % 7]));
    // waiting at the gates, sitting down
    GATES.forEach((g, gi) => { if (Math.abs(g) < 130) for (let k = 0; k < 3; k++) add(q(gi * 3 + k), g - 7.5 + ((k * 2 + gi) % 6) * 3 + (k % 2 ? 0.45 : -0.45), -18 - ((k + gi) % 3) * 2.6 - 0.02, true, 1, "sit"); });
    // mechanics and pilots in the hangars
    for (const [u, v, k, a, f] of [[-83, -124.4, "obras", "look", -1], [9, -124.4, "obras", "idle", -1], [101, -124.4, "obras", "text", -1], [-70, -141, "obras", "talk", 1], [-70, -139.6, "piloto", "listen", -1], [20, -146, "piloto", "phone", -1], [77, -143, "obras", "idle2", -1]] as const) add(k, u, v, true, f, a, 96.63);
    for (let i = 0; i < 6; i++) add("piloto", -150 + i * 60, -12.6, false);
    for (let i = 0; i < 30; i++) {
      const k = CIVILIANS[i % CIVILIANS.length];
      const land = i % 2 === 0;
      add(k, -210 + Math.random() * 420, land ? 6 + Math.random() * 22 : -10.6 - Math.random() * 2.6, false);
    }
  }
  update(dt: number, fx: number, fz: number) {
    const d = Math.hypot(fx - C.x, fz - C.z);
    if (d > 520) { if (this.made) for (const w of this.walkers) w.p.root.visible = false; return; }
    if (!this.made) this.make();
    for (const w of this.walkers) {
      const away = Math.hypot(wx(w.u, w.v) - fx, wz(w.u, w.v) - fz); w.p.root.visible = away < 130;
      let speed = 0;
      if (!w.fixed) {
        if (w.wait > 0) w.wait -= dt;
        else {
          const du = w.tu - w.u, dv = w.tv - w.v, l = Math.hypot(du, dv);
          if (l < 0.5) {
            // a new spot on the same side of security
            w.wait = 2 + Math.random() * 6;
            const land = w.v > secLine;
            w.tu = THREE.MathUtils.clamp(w.u + (Math.random() - 0.5) * 60, -215, 215);
            w.tv = land ? 5 + Math.random() * 24 : -10.6 - Math.random() * 2.6;
            // keep clear of the check-in islands
            if (land) for (const iu of [-195, -145, -95, -45, 45, 95, 145, 195]) if (Math.abs(w.tu - iu) < 6) w.tu = iu + (w.tu > iu ? 6 : -6);
          } else {
            speed = w.speed;
            w.u += (du / l) * speed * dt; w.v += (dv / l) * speed * dt;
            w.face = Math.atan2(du, dv);
          }
        }
      }
      const r = w.p.root;
      r.position.set(wx(w.u, w.v), w.y ?? this.fy, wz(w.u, w.v));
      // heading in hall coordinates → world yaw
      const hu = w.face === undefined ? 0 : w.fixed ? 0 : Math.sin(w.face), hv = w.face === undefined ? 1 : w.fixed ? w.face : Math.cos(w.face);
      r.rotation.y = Math.atan2(hu * T.x + hv * S.x, hu * T.z + hv * S.z);
      if (away < 60 || (away < 130 && Math.random() < 0.34)) w.p.animate(away < 60 ? dt : dt * 3, speed);
    }
  }
}
const secLine = 1;
