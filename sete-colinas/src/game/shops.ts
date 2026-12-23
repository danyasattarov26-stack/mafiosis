// Walk-in shops on Lisbon's streets (positions from Overture places, kinds only, no brands): gun shops,
// clothes shops, pastelarias and pharmacies, plus hospitals and police stations used as respawn points.
// Each shop has a lit doorway, awning and sign on a real building front. Walk through the door and you
// are inside (a short fade, like the classic games): a room with a counter and a shopkeeper. Step up to
// the counter to see what's for sale, walk back out of the door to the street. No buttons to enter.
import { doors } from "../world/facades";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type RAPIER from "@dimforge/rapier3d-compat";
import { R, world, groups, G_STATIC } from "../core/physics";
import { nearestRoad } from "../world/roads";
import { heightAt } from "../world/heightmap";
import { allBuildings } from "../world/cityGen";
import { CONTINENTE } from "../world/alta";
import { WEAPONS, WeaponId, ORDER, weaponModel } from "./weapons";
import type { Combat } from "./weapons";
import type { Player } from "../player/player";
import type { CameraRig } from "../player/camera";
import { gltf } from "../core/gltf";
import { preset } from "../core/settings";
import type { Car } from "../vehicles/car";
import { applyTune, PARTS } from "../vehicles/tuning";
import { CIVILIANS, OUTFITS, Person, folkLoaded, loadFolk } from "./folk";
import { sfx } from "./audio";
import type { Blip } from "../ui/hud";

export type ShopKind = "armaria" | "roupa" | "pastelaria" | "farmacia" | "hospital" | "policia" | "mercado" | "garagem" | "casa" | "tasca" | "joias" | "museu" | "banco";
export interface Shop {
  kind: ShopKind; x: number; z: number;
  /** the doorway on the building front (ground level) and the outward normal */
  door: THREE.Vector3; nx: number; nz: number; yaw: number;
  obj: THREE.Group | null;
}
/** a place inside where there is something to do: what it offers when you stand there */
interface Spot { x: number; z: number; rx: number; rz: number; title?: string; items: () => Item[]; foot?: string }

const INFO: Record<ShopKind, { sign: string; color: string; label: string; shop: boolean; name: string }> = {
  armaria: { sign: "ARMARIA", color: "#e0452f", label: "🔫", shop: true, name: "Gun shop" },
  roupa: { sign: "MODA", color: "#c45bd6", label: "👕", shop: true, name: "Clothes shop" },
  pastelaria: { sign: "PASTELARIA", color: "#e8a33a", label: "☕", shop: true, name: "Café" },
  farmacia: { sign: "FARMÁCIA", color: "#2fb35a", label: "✚", shop: true, name: "Pharmacy" },
  hospital: { sign: "HOSPITAL", color: "#e8e8e8", label: "H", shop: false, name: "Hospital" },
  mercado: { sign: "CONTINENTE", color: "#e30613", label: "🛒", shop: true, name: "Continente" },
  policia: { sign: "PSP", color: "#2f63d6", label: "P", shop: false, name: "Police station" },
  garagem: { sign: "OFICINA DO ZÉ", color: "#ff8a1f", label: "🔧", shop: true, name: "Zé's workshop" },
  casa: { sign: "Nº 7", color: "#4fb3a5", label: "🏠", shop: true, name: "Home" },
  joias: { sign: "JOALHARIA", color: "#d8a63a", label: "💎", shop: false, name: "Jeweller's" },
  museu: { sign: "MUSEU DO AZULEJO", color: "#4f8fe0", label: "🏛", shop: false, name: "Tile museum" },
  banco: { sign: "BANCO", color: "#c24a4a", label: "€", shop: false, name: "Bank" },
  tasca: { sign: "CASA DE FADO", color: "#c23b4e", label: "🎸", shop: true, name: "Fado house" },
};

interface Item { name: string; price: number; buy: () => string | void; note?: string; go?: boolean; swatch?: number }

// furniture (public/models/casa, Poly Haven), fetched when you come near a door that needs it
type Fur = "sofa" | "bed" | "table" | "chair" | "nightstand" | "commode" | "armchair";
const furs = new Map<Fur, THREE.Object3D>(), furAsked = new Set<Fur>();
const furniture = (l: Fur[]) => Promise.all(l.filter((k) => !furAsked.has(k)).map((k) => { furAsked.add(k); return gltf.loadAsync(`models/casa/${k}.glb`).then((g) => { furs.set(k, g.scene); }).catch(() => { furAsked.delete(k); }); }));

const OUTFIT_NAMES: Record<string, string> = {
  bernardo: "Seven Hills jacket", m13: "Diamond jumper", m05: "Casual", m02: "Everyday", m06: "Weekend", m10: "Sunday walk", bm2: "Suit", entregas: "Courier", obras: "Builder",
};

// interiors sit far below the street, like the metro halls
export const IY = -150;
/** width, depth and height of each kind of room */
const DIMS = (k: ShopKind): [number, number, number] => (k === "casa" ? [10.4, 8.4, 2.9] : k === "tasca" ? [13, 10, 3.5] : k === "pastelaria" ? [13, 10, 3.7] : [15, 11, 4.4]);
/** what the floor is made of: boards, stone tiles, painted concrete */
const FLOOR: Partial<Record<ShopKind, number>> = { casa: 0, roupa: 0, armaria: 0, garagem: 2, tasca: 1, pastelaria: 1, farmacia: 1, mercado: 1 };
// the rooms are plain boxes; their surfaces are drawn here, in metres: boards and tiles with joints, plaster that
// isn't perfectly flat, and corners that go a little dark where walls meet the floor and the ceiling
export const ROOM = { uKind: { value: 0 }, uRoom: { value: new THREE.Vector3(15, 4.4, 11) } };
export function roomShader(m: THREE.MeshStandardMaterial) {
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, ROOM);
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vR; varying vec3 vRn;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvR = position; vRn = normal;");
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>
varying vec3 vR; varying vec3 vRn; uniform float uKind; uniform vec3 uRoom; float gGloss = 0.0;
float rh(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float rn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(rh(i), rh(i+vec2(1,0)), f.x), mix(rh(i+vec2(0,1)), rh(i+vec2(1,1)), f.x), f.y); }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
{ vec3 n = abs(vRn); vec2 q = n.y > 0.5 ? vR.xz : n.x > 0.5 ? vR.zy : vR.xy; vec2 fw = fwidth(q); float far = clamp(1.0 - max(fw.x, fw.y) * 30.0, 0.0, 1.0);
  if (vRn.y > 0.5 && vR.y < 0.005) {
    if (uKind < 0.5) { float row = floor(q.y / 0.14), off = rh(vec2(row, 3.0)) * 1.7, id = rh(vec2(row, floor((q.x + off) / 1.7))); vec2 e = vec2(fract((q.x + off) / 1.7) * 1.7, fract(q.y / 0.14) * 0.14); float gap = min(min(e.x, 1.7 - e.x), min(e.y, 0.14 - e.y)); float grain = rn(vec2(q.x * 2.2 + id * 40.0, q.y * 60.0)) * 0.6 + rn(vec2(q.x * 9.0, q.y * 170.0 + id * 9.0)) * 0.4;
      diffuseColor.rgb *= (0.72 + 0.4 * id) * mix(1.0, 0.72 + 0.5 * grain, far) * mix(1.0, smoothstep(0.0, 0.004, gap) * 0.6 + 0.4, far); gGloss = 0.35 + 0.12 * grain; }
    else if (uKind < 1.5) { vec2 c = q / 0.42, e = fract(c) * 0.42; float gap = min(min(e.x, 0.42 - e.x), min(e.y, 0.42 - e.y)), id = rh(floor(c)); diffuseColor.rgb *= (0.86 + 0.18 * id) * (0.9 + 0.2 * rn(q * 5.0 + id * 9.0)) * mix(1.0, 0.62 + 0.38 * smoothstep(0.002, 0.007, gap), far); gGloss = 0.3; }
    else { diffuseColor.rgb *= 0.7 + 0.35 * rn(q * 0.9) + 0.18 * rn(q * 6.0); float oil = smoothstep(0.66, 0.8, rn(q * 0.8 + 7.0)); diffuseColor.rgb *= 1.0 - 0.45 * oil; gGloss = 0.5 - 0.3 * oil; }
  } else diffuseColor.rgb *= 0.93 + 0.1 * rn(q * 3.0) + 0.05 * rn(q * 40.0) * far;
  float edge = min(uRoom.x * 0.5 - abs(vR.x), uRoom.z * 0.5 - abs(vR.z)), a = n.y > 0.5 ? edge : min(vR.y, uRoom.y - vR.y); diffuseColor.rgb *= 0.66 + 0.34 * smoothstep(-0.05, 0.75, a); }`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nif (gGloss > 0.0) roughnessFactor = gGloss;")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\nif (vRn.y < -0.5) totalEmissiveRadiance += diffuseColor.rgb * 0.42;"); // light bounced up off the floor
  };
  return m;
}

/** an interior: merged boxes, a few glowing panels, its colliders and the shopkeeper */
interface Interior { shop: Shop; group: THREE.Group; colliders: RAPIER.Collider[]; ox: number; oz: number; keeper: Person | null; spots: Spot[]; crowd: { p: Person; act: string; t: number }[]; music?: boolean; custom?: boolean }

export class Kit {
  geos: THREE.BufferGeometry[] = []; glow: THREE.BufferGeometry[] = [];
  boxes: { x: number; y: number; z: number; hx: number; hy: number; hz: number }[] = [];
  extra: THREE.Object3D[] = [];
  /** a coloured box centred at (x, y+h/2, z); solid ones get a collider */
  box(w: number, h: number, d: number, x: number, y: number, z: number, color: number, solid = false, glow = false) {
    const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
    g.translate(x, y + h / 2, z);
    const c = new THREE.Color(color), n = g.attributes.position.count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      // a touch of shading so faces read: tops lighter, undersides darker
      const ny = g.attributes.normal.getY(i), k = ny > 0.5 ? 1.08 : ny < -0.5 ? 0.7 : 0.92;
      col[i * 3] = c.r * k; col[i * 3 + 1] = c.g * k; col[i * 3 + 2] = c.b * k;
    }
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    (glow ? this.glow : this.geos).push(g);
    if (solid) this.boxes.push({ x, y: y + h / 2, z, hx: w / 2, hy: h / 2, hz: d / 2 });
  }
}

export class Shops {
  list: Shop[] = [];
  /** the shop the player is inside, if any */
  inside: Interior | null = null;
  private menu: HTMLElement;
  private fade: HTMLElement;
  private signs = new Map<ShopKind, THREE.Texture>();
  private checkT = 0;
  private busy = 0;
  private atCounter = false;
  private msg = "";
  private light = new THREE.PointLight(0xfff0d8, 0, 30, 1.2);
  private lightB = new THREE.PointLight(0xfff0d8, 0, 30, 1.2);
  private mat = roomShader(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }));
  private glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  private doorMats: Record<string, THREE.Material> = {};
  /** set by the game: make sure the street's colliders exist before stepping back out */
  ensure: (x: number, z: number) => void = () => {};
  /** what only the game can do */
  private singing = false;
  hooks: { hours(): number; sleep(hour: number): void; car(): Car | null; bringCar(): string | void; hasCar(): boolean; tuned(c: Car): void; repair(c: Car): void; voice(name: string, x: number, z: number): void; songs(): { name: string; pay: number }[]; sing(i: number, end: () => void): void; instrument(): THREE.Object3D | null; rain(): number } | null = null;
  /** outfits you own, for the wardrobe at home */
  wardrobe = new Set<string>(["bernardo"]);
  private spot: Spot | null = null; private part = -1; private tuning: Car | null = null; private bayT = 0;

  constructor(private scene: THREE.Scene, private player: Player, private combat: Combat, private rig: CameraRig) {
    const ui = document.getElementById("ui")!;
    this.menu = document.createElement("div");
    this.menu.className = "hud-shop interactive";
    this.menu.style.display = "none";
    this.fade = document.createElement("div");
    this.fade.className = "hud-fade quick";
    ui.append(this.menu, this.fade);
    // two lights kept in the scene all the time (adding lights later would recompile every material)
    this.light.position.set(0, -500, 0); this.lightB.position.set(0, -500, 0);
    scene.add(this.light, this.lightB);
  }

  async load() {
    const raw: { k: ShopKind; x: number; z: number }[] = await fetch(`${import.meta.env.BASE_URL}data/shops.json`).then((r) => r.json()).catch(() => []);
    for (const [k, x, z] of [["casa", 2060, 2880], ["garagem", 2175, 2860], ["garagem", 1700, 3090], ["garagem", 2240, 2560], ["garagem", CONTINENTE.x + 60, CONTINENTE.z + 60], ["tasca", 2330, 2790], ["tasca", 1560, 2960], ["joias", 1395, 1840], ["museu", 3560, 1720], ["banco", 1960, 2740], ["pastelaria", 2030, 3000], ["pastelaria", 2130, 2880], ["roupa", 2010, 2930]] as const) raw.push({ k, x, z });
    raw.push({ k: "mercado", x: CONTINENTE.x - 10, z: CONTINENTE.z - CONTINENTE.d / 2 - 4 }); // Continente, Alta de Lisboa
    const find = (x: number, z: number) => { const r = nearestRoad(x, z, 70); return r.e < 0 ? null : facade(x, z, r.x, r.z); };
    for (const s of raw) {
      let f = find(s.x, s.z);
      if (!f && /garagem|casa|tasca|joias|museu|banco/.test(s.k)) for (let d = 25; !f && d < 260; d += 25) for (let a = 0; a < 8 && !f; a++) f = find(s.x + Math.cos(a * 0.785) * d, s.z + Math.sin(a * 0.785) * d);
      if (!f || this.list.some((o) => Math.hypot(o.door.x - f.x, o.door.z - f.z) < 9)) continue;
      const door = new THREE.Vector3(f.x, heightAt(f.x, f.z), f.z);
      doors.push({ x: door.x, z: door.z }); this.list.push({ kind: s.k, x: s.x, z: s.z, door, nx: f.nx, nz: f.nz, yaw: Math.atan2(f.nx, f.nz), obj: null });
    }
  }

  // ---------------------------------------------------------------- the street front
  private signTex(kind: ShopKind) {
    let t = this.signs.get(kind);
    if (t) return t;
    const c = document.createElement("canvas"); c.width = 512; c.height = 128;
    const g = c.getContext("2d")!;
    const I = INFO[kind];
    g.fillStyle = "#14161a"; g.fillRect(0, 0, 512, 128);
    g.fillStyle = I.color; g.fillRect(0, 0, 512, 10); g.fillRect(0, 118, 512, 10);
    g.font = `800 ${I.sign.length > 8 ? 58 : 70}px "Space Grotesk", sans-serif`; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillStyle = kind === "hospital" ? "#e33" : I.color; g.fillText(I.sign, 256, 68);
    t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    this.signs.set(kind, t);
    return t;
  }
  private dm(key: string, make: () => THREE.Material) { return (this.doorMats[key] ??= make()); }

  private build(s: Shop) {
    const g = new THREE.Group();
    g.position.copy(s.door); g.rotation.y = s.yaw; // local +z points out of the building
    const I = INFO[s.kind];
    const lit = this.dm("lit", () => new THREE.MeshBasicMaterial({ color: 0xffe2a8, toneMapped: false }));
    const frame = this.dm("frame", () => new THREE.MeshStandardMaterial({ color: 0x1d1f23, roughness: 0.5 }));
    const glass = this.dm("glass", () => new THREE.MeshBasicMaterial({ color: 0x9fd0e8, transparent: true, opacity: 0.35, toneMapped: false }));
    const awn = this.dm("awn" + s.kind, () => new THREE.MeshStandardMaterial({ color: new THREE.Color(I.color), roughness: 0.8 }));
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); g.add(o); return o; };
    // the doorway: a dark frame round a warm, lit opening with a glass door
    add(new THREE.BoxGeometry(2.0, 2.75, 0.14), frame, 0, 1.375 - 0.2, 0.05);
    add(new THREE.PlaneGeometry(1.6, 2.35), lit, 0, 1.175 - 0.2 + 0.02, 0.13);
    add(new THREE.PlaneGeometry(1.5, 2.25), glass, 0, 1.15 - 0.2 + 0.02, 0.14);
    if (I.shop || s.kind === "joias") {
      // shop windows either side
      for (const side of [-1, 1]) {
        add(new THREE.BoxGeometry(2.4, 1.9, 0.12), frame, side * 2.5, 1.55 - 0.2, 0.04);
        add(new THREE.PlaneGeometry(2.2, 1.7), lit, side * 2.5, 1.55 - 0.2, 0.11);
      }
      // a striped awning over the front
      const a = add(new THREE.BoxGeometry(7.4, 0.08, 1.3), awn, 0, 3.0 - 0.2, 0.62);
      a.rotation.x = 0.28;
    }
    if (s.kind === "garagem") { // a big roller door, half up, and the bay painted on the ground in front of it
      add(new THREE.PlaneGeometry(3.4, 0.5), awn, -5.2, 3.0, 0.1); const bay = add(new THREE.RingGeometry(2.7, 2.95, 40), this.dm("bay", () => new THREE.MeshBasicMaterial({ color: 0xff8a1f, transparent: true, opacity: 0.75, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 })), 0, 0.08, 0); bay.rotation.x = -Math.PI / 2; const b = this.bay(s); bay.position.copy(g.worldToLocal(new THREE.Vector3(b.x, Math.max(heightAt(b.x, b.z), s.door.y) + 0.07, b.z)));
    }
    // the sign on the wall
    add(new THREE.BoxGeometry(3.5, 0.95, 0.1), frame, 0, 3.75 - 0.2, 0.05);
    add(new THREE.PlaneGeometry(3.3, 0.82), new THREE.MeshBasicMaterial({ map: this.signTex(s.kind), toneMapped: false }), 0, 3.75 - 0.2, 0.11);
    // a welcome mat
    const mat = add(new THREE.PlaneGeometry(1.4, 0.8), this.dm("mat", () => new THREE.MeshStandardMaterial({ color: 0x3a2e28 })), 0, 0.03, 0.5);
    mat.rotation.x = -Math.PI / 2;
    this.scene.add(g);
    s.obj = g;
    if (s.kind === "casa") void furniture(["sofa", "bed", "table", "chair", "nightstand", "commode", "armchair"]); else if (s.kind === "pastelaria" || s.kind === "tasca") void furniture(["table", "chair"]);
  }
  /** where a car stands to be worked on: on the road in front of the workshop */
  private bay(s: Shop) { const n = nearestRoad(s.door.x + s.nx * 4, s.door.z + s.nz * 4, 40); return n.e >= 0 ? { x: n.x, z: n.z } : { x: s.door.x + s.nx * 5, z: s.door.z + s.nz * 5 }; }

  // ---------------------------------------------------------------- interiors
  private makeInterior(s: Shop): Interior {
    const ox = s.door.x, oz = s.door.z, [RW, RD, RH] = DIMS(s.kind); ROOM.uKind.value = FLOOR[s.kind] ?? 1; ROOM.uRoom.value.set(RW, RH, RD);
    const k = new Kit();
    const hw = RW / 2, hd = RD / 2;
    const P: Record<string, { wall: number; floor: number; trim: number }> = {
      armaria: { wall: 0x4a5246, floor: 0x5a4030, trim: 0x2a2420 },
      mercado: { wall: 0xdededb, floor: 0xacaca6, trim: 0xe30613 },
      roupa: { wall: 0xd9d2c6, floor: 0x9c7c5c, trim: 0x3b3430 },
      pastelaria: { wall: 0xddd8cc, floor: 0xa9a294, trim: 0x2f5fa8 },
      farmacia: { wall: 0xdde1de, floor: 0xa9b0ad, trim: 0x2fb35a },
      garagem: { wall: 0xa39f95, floor: 0x74746f, trim: 0xd9731a },
      casa: { wall: 0xdcd5c8, floor: 0x9a7a5a, trim: 0xf7f3ea },
      tasca: { wall: 0xcdbfa8, floor: 0x8a6a58, trim: 0x5a2a20 },
    };
    const C = P[s.kind] ?? P.farmacia;
    // shell: floor, ceiling, four walls (the front one has the door)
    k.box(RW + 1, 0.4, RD + 1, 0, -0.4, 0, C.floor, true);
    k.box(RW + 1, 0.3, RD + 1, 0, RH, 0, 0xe8e6e0, true);
    k.box(0.4, RH, RD, -hw - 0.2, 0, 0, C.wall, true);
    k.box(0.4, RH, RD, hw + 0.2, 0, 0, C.wall, true);
    k.box(RW, RH, 0.4, 0, 0, -hd - 0.2, C.wall, true);
    k.box(RW / 2 - 1, RH, 0.4, -(RW / 4 + 0.5), 0, hd + 0.2, C.wall, true);
    k.box(RW / 2 - 1, RH, 0.4, RW / 4 + 0.5, 0, hd + 0.2, C.wall, true);
    k.box(2, RH - 2.6, 0.4, 0, 2.6, hd + 0.2, C.wall, true);
    // skirting and a coloured band round the room
    for (const [w, d, x, z] of [[RW, 0.06, 0, -hd + 0.03], [0.06, RD, -hw + 0.03, 0], [0.06, RD, hw - 0.03, 0]] as const) {
      k.box(w, 0.15, d, x, 0, z, C.trim); k.box(w, 0.1, d, x, 1.25, z, C.trim);
    }
    // the way out: a bright glass door (the street outside) and a green SAÍDA light
    k.box(2.0, 2.6, 0.1, 0, 0, hd - 0.05, 0xdfeef5, true, true);
    k.box(0.7, 0.22, 0.06, 0, 2.75, hd - 0.05, 0x22c25a, false, true);
    // ceiling light panels
    if (s.kind === "casa" || s.kind === "tasca") for (const [x, z] of [[-2.6, -1], [2.6, 1.2]]) { k.box(0.02, 0.55, 0.02, x, RH - 0.55, z, 0x222222); k.box(0.42, 0.22, 0.42, x, RH - 0.78, z, 0xffdca0, false, true); }
    else for (const x of [-4.5, 0, 4.5]) for (const z of [-2.5, 2.5]) k.box(2.2, 0.05, 0.5, x, RH - 0.06, z, 0xfff6e0, false, true);
    // counter across the back, the keeper behind it
    const counterZ = -2.4, put: { k: Fur; x: number; z: number; yaw: number; s?: number }[] = [], seats: { x: number; z: number; yaw: number }[] = [];
    const tableFor = (x: number, z: number, n: number, yaw = 0) => { // a table with its chairs, some of them taken
      put.push({ k: "table", x, z, yaw, s: 0.8 }); k.boxes.push({ x, y: 0.4, z, hx: 0.5, hy: 0.4, hz: 0.4 });
      for (let i = 0; i < n; i++) { const a = yaw + (i ? Math.PI : 0), cx = x - Math.sin(a) * 0.78, cz = z - Math.cos(a) * 0.78; put.push({ k: "chair", x: cx, z: cz, yaw: a }); seats.push({ x: cx, z: cz, yaw: a }); }
    };
    if (s.kind === "pastelaria") {
      // glass display full of pastries, coffee machine behind
      k.box(6, 0.9, 0.9, 0, 0, counterZ, 0x2f5fa8, true);
      k.box(6, 0.04, 0.85, 0, 1.32, counterZ, 0xcfe6f0, true);
      for (const x of [-3, 3]) k.box(0.05, 0.42, 0.85, x, 0.9, counterZ, 0xb8c8d0);
      for (let i = 0; i < 10; i++) for (let r = 0; r < 2; r++) k.box(0.32, 0.12, 0.32, -2.6 + i * 0.58, 0.95, counterZ - 0.15 + r * 0.32, r ? 0xd9a441 : 0xe8c06a);
      k.box(6, 1.0, 0.6, 0, 0, -hd + 0.3, 0x8a6a4a, true);
      k.box(0.8, 0.6, 0.5, -1.5, 1.0, -hd + 0.35, 0x9aa0a6);
      k.box(1.2, 0.25, 0.4, 1.8, 1.0, -hd + 0.35, 0xf0f0f0);
      // azulejo panel on the back wall
      for (let i = 0; i < 12; i++) for (let j = 0; j < 4; j++) k.box(0.48, 0.48, 0.03, -2.86 + i * 0.52, 1.6 + j * 0.52, -hd + 0.02, (i + j) % 2 ? 0x2f5fa8 : 0xf4f4f4);
      for (const [x, z] of [[-4.6, 0.9], [-4.6, 3.3], [4.6, 0.9], [4.6, 3.3], [-2.1, 2.2]]) tableFor(x, z, 2, x * 0.2);
    } else if (s.kind === "tasca") {
      k.box(5, 1.05, 0.8, 0, 0, counterZ, 0x5a2a20, true); k.box(5.2, 0.06, 0.95, 0, 1.05, counterZ, 0x9a6a42);
      k.box(7, 0.06, 0.35, 0, 1.5, -hd + 0.2, 0x5a3a22); k.box(7, 0.06, 0.35, 0, 2.1, -hd + 0.2, 0x5a3a22);
      for (let i = 0; i < 26; i++) for (const y of [1.56, 2.16]) k.box(0.09, 0.26 + (i % 3) * 0.04, 0.09, -3.3 + i * 0.262, y, -hd + 0.2, [0x1d3b22, 0x5a1420, 0x2a1a10, 0x9a7a2a][(i + (y > 2 ? 1 : 0)) % 4]);
      // azulejos halfway up, a little stage in the corner, candles
      for (let i = 0; i < 20; i++) for (let q = 0; q < 2; q++) for (const w of [-1, 1]) k.box(0.03, 0.5, 0.5, w * (hw - 0.02), 0.15 + q * 0.52, -hd + 0.4 + i * 0.52, (i + q) % 2 ? 0x2f5fa8 : 0xeef0ea);
      k.box(3.2, 0.22, 2.6, -hw + 1.7, 0, -0.9, 0x4a2418, true); k.box(0.05, 1.5, 2.2, -hw + 0.06, 1.3, -0.9, 0x7a1626);
      for (const [x, z] of [[-1.6, 1.8], [2.2, 0.7], [4.9, 0.4], [4.8, 3.2], [2.1, 3.2], [-4.6, 3.3]]) { tableFor(x, z, 2, x * 0.35); k.box(0.05, 0.09, 0.05, x, 0.66, z, 0xf4ead0); k.box(0.03, 0.05, 0.03, x, 0.75, z, 0xffb040, false, true); }
    } else if (s.kind === "garagem") {
      // bench and tool wall behind, a lift with a shell on it, tyres, drums
      k.box(6, 0.95, 0.9, 0, 0, counterZ, 0x3a3f45, true); k.box(6.1, 0.06, 1, 0, 0.95, counterZ, 0x8a5a30);
      k.box(9, 1.7, 0.06, 0, 1.3, -hd + 0.05, 0x2f3a44); for (let i = 0; i < 22; i++) k.box(0.06 + (i % 3) * 0.03, 0.3 + ((i * 7) % 5) * 0.09, 0.05, -4.1 + i * 0.39, 1.6 + (i % 2) * 0.55, -hd + 0.11, [0xc9ccd0, 0xd03a2a, 0xc9ccd0, 0xe0a020][i % 4]);
      for (const x of [2.6, 6.4]) { k.box(0.28, 2.9, 0.34, x, 0, 2.4, 0xd9731a, true); k.box(0.7, 0.05, 0.9, x, 0, 2.4, 0x33363a); } for (const z of [1.5, 3.3]) k.box(3.6, 0.1, 0.16, 4.5, 1.55, z, 0x33363a);
      for (const [x, z] of [[-6.6, 3.9], [-6.6, 3.0], [-5.8, 4.4]]) { k.box(0.55, 0.85, 0.55, x, 0, z, [0x1f5fa8, 0xa82a1f, 0x2f8f4b][Math.round(z) % 3], true); k.box(0.58, 0.03, 0.58, x, 0.42, z, 0xdddddd); }
      k.box(1.1, 1.0, 0.5, -6.6, 0, 0.6, 0xc42a20, true); for (let q = 0; q < 5; q++) k.box(0.95, 0.02, 0.02, -6.6, 0.12 + q * 0.18, 0.86, 0xe8e8e8);
      k.box(2.2, 0.01, 1.4, -1.5, 0.001, 1.6, 0x3f3f3f); k.box(4.4, 0.35, 0.05, 0, 3.4, -hd + 0.05, 0xff8a1f, false, true);
    } else if (s.kind === "casa") {
      // the flat: bed in one corner, kitchenette in the other, sofa and telly by the river window
      const kx = 2.9;
      k.box(3.4, 0.88, 0.62, kx, 0, -hd + 0.33, 0x3d5a58, true); k.box(3.5, 0.05, 0.68, kx, 0.88, -hd + 0.34, 0x9a7650); k.box(3.4, 0.62, 0.34, kx, 1.62, -hd + 0.18, 0x3d5a58);
      for (let i = 0; i < 5; i++) { k.box(0.012, 0.8, 0.01, kx - 1.36 + i * 0.68, 0.04, -hd + 0.645, 0x24383a); k.box(0.012, 0.58, 0.01, kx - 1.36 + i * 0.68, 1.64, -hd + 0.355, 0x24383a); k.box(0.1, 0.015, 0.03, kx - 1.02 + i * 0.68 - 0.3, 0.76, -hd + 0.66, 0xc9a45a); }
      for (let i = 0; i < 17; i++) for (let q = 0; q < 3; q++) k.box(0.19, 0.19, 0.015, kx - 1.6 + i * 0.2, 0.99 + q * 0.2, -hd + 0.01, (i + q) % 2 ? 0x2f5fa8 : 0xe4e2d8);
      k.box(0.55, 0.015, 0.48, kx - 0.8, 0.93, -hd + 0.35, 0x101214); for (const x of [-0.95, -0.65]) k.box(0.17, 0.006, 0.17, kx + x, 0.945, -hd + 0.35, 0x3a2220); k.box(0.46, 0.02, 0.36, kx + 0.6, 0.925, -hd + 0.36, 0xaab2b6); k.box(0.03, 0.26, 0.03, kx + 0.6, 0.93, -hd + 0.12, 0xb8c0c4); k.box(0.03, 0.03, 0.18, kx + 0.6, 1.18, -hd + 0.2, 0xb8c0c4); k.box(0.2, 0.3, 0.24, kx + 1.4, 0.93, -hd + 0.3, 0xa8322a);
      k.box(0.66, 1.75, 0.62, 0.72, 0, -hd + 0.33, 0xd6dcdc, true); k.box(0.02, 0.5, 0.03, 0.98, 0.95, -hd + 0.66, 0x7a8286);
      k.box(2.6, 0.02, 2.2, 2.6, 0, 1.7, 0x6e2f2a); k.box(2.3, 0.022, 1.9, 2.6, 0, 1.7, 0xb09a78); k.box(1.6, 0.4, 0.4, 2.6, 0, hd - 0.3, 0x4a3524, true); k.box(1.42, 0.8, 0.05, 2.6, 0.55, hd - 0.22, 0x0b0c0f); k.box(1.34, 0.72, 0.02, 2.6, 0.59, hd - 0.255, 0x2a5a8c, false, true); k.box(1.34, 0.26, 0.022, 2.6, 0.59, hd - 0.256, 0x1d7a4c, false, true);
      // the window: sky, the river, the bridge, rooftops
      const w0 = -hw + 0.03; k.box(0.06, 1.5, 2.6, w0, 0.85, 1.2, 0xe8e4da); k.box(0.03, 0.75, 2.4, w0 + 0.03, 1.5, 1.2, 0x9cc7e8, false, true); k.box(0.031, 0.35, 2.4, w0 + 0.03, 1.17, 1.2, 0x4d86ad, false, true); k.box(0.033, 0.03, 2.4, w0 + 0.03, 1.56, 1.2, 0xb5402e, false, true); for (const z of [0.6, 1.7]) k.box(0.034, 0.42, 0.05, w0 + 0.03, 1.3, z, 0xb5402e, false, true);
      for (let i = 0; i < 8; i++) k.box(0.035, 0.14 + (i * 5 % 4) * 0.045, 0.3, w0 + 0.03, 0.92, 0.15 + i * 0.3, [0xc8703a, 0xb85c30, 0xd68a50][i % 3], false, true); for (const z of [0.02, 1.2, 2.38]) k.box(0.08, 1.36, 0.05, w0 + 0.03, 0.92, z, 0xe8e4da); k.box(0.16, 0.04, 2.7, w0 + 0.06, 0.84, 1.2, 0xe8e4da); for (const z of [-0.32, 2.72]) k.box(0.1, 1.9, 0.4, w0 + 0.07, 0.62, z, 0x8a3b30);
      for (const [x, w, h, c, d] of [[-3.9, 0.8, 0.55, 0x2a5f80, 0xd8b070], [-1.3, 0.45, 0.62, 0xb8642c, 0x3a2a20]] as const) { k.box(w + 0.08, h + 0.08, 0.03, x, 1.5, -hd + 0.02, 0x2a2018); k.box(w, h, 0.02, x, 1.54, -hd + 0.03, c); k.box(w, h * 0.35, 0.021, x, 1.54, -hd + 0.031, d); k.box(w * 0.2, w * 0.2, 0.022, x + w * 0.2, 1.54 + h * 0.6, -hd + 0.032, 0xf0dca0); }
      k.box(0.34, 0.36, 0.34, -hw + 0.45, 0, 3.3, 0x9a5a3a, true); for (let i = 0; i < 7; i++) k.box(0.05 + (i % 3) * 0.03, 0.5 + (i * 3 % 5) * 0.12, 0.05, -hw + 0.33 + (i * 5 % 7) * 0.045, 0.34, 3.18 + (i * 3 % 7) * 0.045, i % 2 ? 0x3f6a3a : 0x55803f);
      const wall = (kk: Fur, x: number, z: number, yaw: number, hx: number, hz: number, h = 0.5) => { put.push({ k: kk, x, z, yaw }); k.boxes.push({ x, y: h / 2, z, hx, hy: h / 2, hz }); };
      wall("bed", -4.0, -hd + 0.62, 0, 1.05, 0.55); wall("nightstand", -2.6, -hd + 0.32, 0, 0.3, 0.28); wall("commode", -1.3, -hd + 0.34, 0, 0.7, 0.3, 0.95); wall("sofa", 2.6, 0.9, 0, 1.05, 0.45); wall("armchair", 4.4, 2.1, -Math.PI * 0.62, 0.42, 0.42); tableFor(-0.6, 0.2, 2, Math.PI / 2);
    } else if (s.kind === "mercado") {
      // supermarket: aisles of full shelves, a red checkout by the door
      const goods = [0xe30613, 0xf2c14e, 0x2d7dd2, 0x3aa655, 0xf4f4f4, 0xe67e22, 0x8e44ad, 0x7f5539];
      for (const x of [-5, -1.7, 1.7]) for (const side of [-0.32, 0.32]) {
        k.box(0.06, 1.9, 6.4, x + side * 0.1, 0, -1.6, 0xb8bcc0, true);
        for (let r = 0; r < 5; r++) {
          k.box(0.55, 0.04, 6.4, x + side, 0.15 + r * 0.42, -1.6, 0xdfe2e4);
          for (let i = 0; i < 16; i++) k.box(0.36, 0.26 + ((i + r) % 3) * 0.04, 0.3, x + side, 0.19 + r * 0.42, -4.6 + i * 0.4, goods[(i * 5 + r * 3 + Math.round(x)) % goods.length]);
        }
      }
      // fridges along the back wall
      k.box(13, 2.2, 0.8, 0, 0, -hd + 0.45, 0xeef3f6, true);
      for (let i = 0; i < 12; i++) k.box(0.9, 1.6, 0.05, -5.5 + i * 1.0, 0.3, -hd + 0.86, 0xcfe8f5, false, true);
      k.box(13, 0.5, 0.05, 0, 2.3, -hd + 0.06, 0xe30613, false, true);
      // checkout with its belt
      k.box(1.0, 0.9, 2.6, 5.2, 0, 2.6, 0xe30613, true);
      k.box(0.6, 0.04, 2.2, 5.2, 0.9, 2.6, 0x222222);
    } else if (s.kind === "armaria") {
      k.box(6, 1.0, 0.9, 0, 0, counterZ, 0x2a2420, true);
      k.box(6, 0.06, 0.95, 0, 1.0, counterZ, 0x9fb7c0);
      // gun rack on the back wall
      k.box(9, 2.4, 0.12, 0, 0.9, -hd + 0.06, 0x6a4a30);
      for (let i = 0; i < 5; i++) k.box(8.6, 0.05, 0.14, 0, 1.2 + i * 0.45, -hd + 0.16, 0x3a2a1c);
      // ammo shelves on the side walls
      for (const side of [-1, 1]) for (let r = 0; r < 4; r++) {
        k.box(0.5, 0.05, 5, side * (hw - 0.3), 0.5 + r * 0.55, -1, 0x3a3a3a, r === 0);
        for (let i = 0; i < 8; i++) k.box(0.3, 0.22, 0.4, side * (hw - 0.3), 0.55 + r * 0.55, -3.2 + i * 0.6, [0x5a6a3a, 0x8a3a2a, 0x3a4a6a][(i + r) % 3]);
      }
      k.box(0.05, 1.3, 1.6, -hw + 0.05, 1.4, 3, 0xe8e0c8); // a target poster
      k.box(0.06, 0.9, 0.9, -hw + 0.08, 1.6, 3, 0x2a2a2a);
    } else if (s.kind === "farmacia") {
      k.box(5, 1.0, 0.8, 0, 0, counterZ, 0xf8f8f8, true);
      k.box(5, 0.05, 0.85, 0, 1.0, counterZ, 0x2fb35a);
      k.box(0.6, 1.8, 0.06, 0, 2.0, -hd + 0.04, 0x2fb35a, false, true);
      k.box(1.8, 0.6, 0.06, 0, 2.6, -hd + 0.04, 0x2fb35a, false, true);
      for (const side of [-1, 1]) for (let r = 0; r < 5; r++) {
        k.box(0.45, 0.04, 7, side * (hw - 0.25), 0.3 + r * 0.45, 0, 0xffffff, r === 0);
        for (let i = 0; i < 14; i++) k.box(0.22, 0.25, 0.32, side * (hw - 0.3), 0.34 + r * 0.45, -3.2 + i * 0.48, [0xe85a5a, 0x5aa0e8, 0xf0f0f0, 0xf0c040, 0x7ad08a][(i * 3 + r) % 5]);
      }
      for (let r = 0; r < 5; r++) k.box(8, 0.04, 0.45, 0, 0.3 + r * 0.45, -hd + 0.25, 0xffffff);
    } else if (s.kind === "roupa") {
      k.box(3.5, 1.0, 0.8, 3.5, 0, counterZ, 0x3b3430, true);
      // clothes rails
      for (const [x, z] of [[-4, 0.5], [-4, 3], [0, 1.5], [0, 3.8]]) {
        k.box(2.6, 0.05, 0.05, x, 1.6, z, 0x9a9a9a);
        k.box(0.05, 1.6, 0.05, x - 1.3, 0, z, 0x9a9a9a, true); k.box(0.05, 1.6, 0.05, x + 1.3, 0, z, 0x9a9a9a, true);
        for (let i = 0; i < 8; i++) k.box(0.08, 0.9, 0.5, x - 1.1 + i * 0.31, 0.68, z, [0xc0392b, 0x2c3e50, 0xf1c40f, 0x16a085, 0x8e44ad, 0xecf0f1, 0x34495e, 0xe67e22][(i + Math.round(x)) & 7]);
      }
      // cubby shelves with folded clothes, and a mirror
      for (let i = 0; i < 6; i++) for (let r = 0; r < 4; r++) k.box(0.9, 0.25, 0.45, -5.5 + i * 1.05, 0.3 + r * 0.6, -hd + 0.3, [0xd35400, 0x2980b9, 0x27ae60, 0xbdc3c7, 0x7f8c8d][(i + r) % 5], r === 0);
      k.box(0.05, 2.0, 1.2, hw - 0.04, 0.3, 2, 0xcfe6f5, false, true);
    }
    const group = new THREE.Group();
    group.position.set(ox, IY, oz);
    const m = new THREE.Mesh(mergeGeometries(k.geos), this.mat); m.receiveShadow = false;
    const gl = new THREE.Mesh(mergeGeometries(k.glow), this.glowMat);
    group.add(m, gl);
    for (const g of [...k.geos, ...k.glow]) g.dispose();
    // weapons on the rack
    if (s.kind === "armaria") {
      const ids: WeaponId[] = ["rifle", "shotgun", "smg", "pistol", "bat"];
      ids.forEach((id, i) => {
        for (let n = 0; n < 2; n++) {
          const w = weaponModel(id); if (!w) continue;
          w.rotation.set(0, Math.PI / 2, 0); w.position.set(-2.6 + n * 4.2, 1.28 + i * 0.45, -hd + 0.2);
          group.add(w);
        }
      });
    }
    for (const f of put) { const m0 = furs.get(f.k); if (!m0) continue; const o = m0.clone(); o.position.set(f.x, 0, f.z); o.rotation.y = f.yaw; o.scale.setScalar(f.s ?? 1); group.add(o); }
    // customers: whoever is loaded, sat down and talking
    const crowd: Interior["crowd"] = [], folk = CIVILIANS.filter(folkLoaded), most = preset().quality === "high" ? 7 : preset().quality === "medium" ? 5 : 2;
    if (s.kind === "pastelaria" || s.kind === "tasca") seats.forEach((q, i) => { if (crowd.length >= most || !folk.length || (i * 7 + Math.round(ox)) % 5 > 2) return; const p = new Person(folk[(i * 3 + Math.round(ox)) % folk.length], 1); p.root.position.set(q.x, 0, q.z); p.root.rotation.y = q.yaw; p.pose.act = "sit"; group.add(p.root); crowd.push({ p, act: "sit", t: Math.random() * 6 }); });
    if (s.kind === "tasca") { // the singer and the guitar
      const gk = folkLoaded("m09") ? "m09" : folk[0], fk = folkLoaded("bf1") ? "bf1" : folk[1] ?? folk[0];
      if (gk) { const p = new Person(gk, 1); p.root.position.set(-hw + 1.2, 0.22, -0.4); p.root.rotation.y = 1.2; p.pose.hold = "play"; const t = this.hooks?.instrument() ?? null; if (t) { t.position.set(0.03, 1.2, 0.2); t.rotation.set(0, 0, -1.25); p.pivot.add(t); } group.add(p.root); crowd.push({ p, act: "", t: 0 }); }
      if (fk) { const p = new Person(fk, 1); p.root.position.set(-hw + 2.2, 0.22, -1.4); p.root.rotation.y = 0.9; p.pose.act = "talk"; group.add(p.root); crowd.push({ p, act: "talk", t: 0 }); }
    }
    // the shopkeeper
    let keeper: Person | null = null;
    const kk = s.kind === "farmacia" ? "medico" : s.kind === "garagem" && folkLoaded("obras") ? "obras" : "bm7";
    if (s.kind !== "casa" && folkLoaded(kk)) {
      keeper = new Person(kk, 1);
      keeper.root.position.set(s.kind === "roupa" ? 3.5 : 0, 0, counterZ - 1.0);
      if (s.kind === "mercado") { keeper.root.position.set(6.1, 0, 2.6); keeper.root.rotation.y = -Math.PI / 2; }
      group.add(keeper.root);
    }
    this.scene.add(group);
    // colliders, in world space
    const colliders = k.boxes.map((b) => world.createCollider(R.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(ox + b.x, IY + b.y, oz + b.z).setCollisionGroups(groups(G_STATIC, 0xffff))));
    this.light.position.set(ox - RW * 0.24, IY + RH - 0.9, oz); this.light.intensity = 21;
    this.lightB.position.set(ox + RW * 0.24, IY + RH - 0.9, oz + 1); this.lightB.intensity = 21;
    if (s.kind === "tasca") { this.light.color.setHex(0xffb060); this.lightB.color.setHex(0xffa050); this.light.intensity = 11; this.lightB.intensity = 11; } else { this.light.color.setHex(0xfff0d8); this.lightB.color.setHex(s.kind === "casa" ? 0xffe2bd : 0xfff0d8); if (s.kind === "casa") this.light.intensity = this.lightB.intensity = 10; }
    const counter: Spot = s.kind === "mercado" ? { x: 4.1, z: 2.6, rx: 1.3, rz: 1.6, items: () => this.items(s) } : { x: s.kind === "roupa" ? 3.5 : 0, z: -1.2, rx: 3.2, rz: 1, items: () => this.items(s) };
    const stage: Spot = { x: -hw + 2.9, z: -0.9, rx: 1.1, rz: 1.5, title: "KARAOKE", foot: "Hold Space on every bar. Sing it well and they tip well", items: () => (this.hooks?.songs() ?? []).map((q, i) => ({ name: q.name, price: 0, note: `up to €${q.pay}`, buy: () => { const p = this.player, it = this.inside; if (!it) return; this.spot = null; this.atCounter = false; this.showMenu(false); p.spawn(it.ox - hw + 2.55, it.oz - 0.5, IY + 0.24); p.facing = 1.25; for (const c of it.crowd) if (c.act === "talk") c.act = c.p.pose.act = "listen"; this.singing = true; this.hooks!.sing(i, () => { this.singing = false; }); } })) };
    const spots: Spot[] = s.kind === "tasca" ? [counter, stage] : s.kind !== "casa" ? [counter] : [
      { x: -3.7, z: -2.35, rx: 1.4, rz: 0.75, title: "BED", foot: "Sleeping saves your game", items: () => [{ name: "Sleep until morning", price: 0, note: "health 100", buy: () => { this.sleep(8); } }, { name: "Nap until golden hour", price: 0, note: "health 100", buy: () => { this.sleep(17.2); } }, { name: "Sleep until night", price: 0, note: "health 100", buy: () => { this.sleep(22); } }] },
      { x: -1.3, z: -2.75, rx: 0.8, rz: 0.75, title: "WARDROBE", foot: "Clothes you buy in the shops end up here", items: () => [...this.wardrobe].map((q) => ({ name: OUTFIT_NAMES[q] ?? q, price: 0, note: this.player.person.key === q ? "wearing" : "", buy: () => { this.dress(q); } })) },
      { x: 2.6, z: -2.85, rx: 2.2, rz: 0.75, title: "KITCHEN", items: () => [{ name: "Coffee and toast", price: 0, note: "+30 health", buy: this.heal(30) }, { name: "Avó Rosa's soup from the fridge", price: 0, note: "full health", buy: this.heal(100) }] },
    ];
    if (s.kind !== "casa") this.hooks?.voice("loja-ola1", ox, oz + counterZ - 1);
    return { shop: s, group, colliders, ox, oz, keeper, spots, crowd, music: s.kind === "tasca" };
  }

  private dropInterior() {
    const it = this.inside; if (!it) return;
    for (const c of it.colliders) world.removeCollider(c, false);
    this.scene.remove(it.group);
    it.group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && (m.material === this.mat || m.material === this.glowMat)) m.geometry.dispose(); });
    this.light.intensity = 0; this.lightB.intensity = 0;
    this.light.position.set(0, -500, 0); this.lightB.position.set(0, -500, 0);
    this.inside = null; this.spot = null; this.atCounter = false;
  }
  private heal(n: number) { return () => { const p = this.player; if (p.health >= 100) return "You're in great shape already."; p.health = Math.min(100, p.health + n); }; }
  private dress(k: string) { void loadFolk(k).then(() => { this.player.setOutfit(k); this.combat.select(this.combat.current); this.render(); }); }
  private sleep(h: number) { this.showMenu(false); this.spot = null; this.atCounter = false; this.busy = 2.2; this.fade.classList.add("on"); setTimeout(() => { this.player.health = 100; this.hooks?.sleep(h); setTimeout(() => this.fade.classList.remove("on"), 900); }, 500); }

  /** a quick fade to black, then do it, then fade back */
  private through(then: () => void) {
    this.busy = 0.6;
    this.fade.classList.add("on");
    setTimeout(() => { then(); setTimeout(() => this.fade.classList.remove("on"), 80); }, 230);
  }

  private goIn(s: Shop) {
    this.through(() => {
      this.inside = this.makeInterior(s);
      const p = this.player;
      p.spawn(s.door.x, s.door.z + DIMS(s.kind)[1] / 2 - 1.3, IY + 0.05);
      p.underground = true; this.rig.underground = true;
      p.facing = Math.PI; this.rig.yaw = 0; this.rig.pitch = -0.2;
      this.msg = "";
    });
  }
  private goOut() {
    const it = this.inside; if (!it) return;
    const s = it.shop; if (s.kind !== "casa") this.hooks?.voice("loja-adeus1", it.ox, it.oz + 2);
    this.through(() => {
      this.showMenu(false);
      this.dropInterior();
      const p = this.player;
      const x = s.door.x + s.nx * 1.4, z = s.door.z + s.nz * 1.4;
      this.ensure(x, z);
      p.underground = false; this.rig.underground = false;
      p.spawn(x, z);
      p.facing = s.yaw; this.rig.yaw = Math.atan2(-s.nx, -s.nz); this.rig.pitch = -0.15;
    });
  }
  /** somewhere built by somebody else (a heist): the same fade, light and underground rules as a shop */
  visit(v: { group: THREE.Group; x: number; z: number; w: number; d: number; h: number; dim: number; sx: number; sz: number }) {
    this.through(() => {
      this.scene.add(v.group); this.inside = { shop: { kind: "casa", x: v.x, z: v.z, door: new THREE.Vector3(v.x, 0, v.z), nx: 0, nz: 1, yaw: 0, obj: null }, group: v.group, colliders: [], ox: v.x, oz: v.z, keeper: null, spots: [], crowd: [], custom: true };
      for (const [l, s] of [[this.light, -1], [this.lightB, 1]] as const) { l.color.setHex(v.dim < 1 ? 0x9fb6e0 : 0xfff0d8); l.intensity = 34 * v.dim; l.position.set(v.x + v.w * 0.24 * s, IY + v.h - 0.7, v.z); }
      this.range = { w: v.w, d: v.d, x: v.x, z: v.z, h: v.h };
      const p = this.player; p.spawn(v.sx, v.sz, IY + 0.05); p.underground = true; this.rig.underground = true; p.facing = Math.PI; this.rig.yaw = 0; this.rig.pitch = -0.2;
    });
  }
  private range: { w: number; d: number; x: number; z: number; h: number } | null = null;
  unvisit(at: { x: number; z: number; yaw: number }) { this.through(() => { this.dropInterior(); const p = this.player; this.ensure(at.x, at.z); p.underground = false; this.rig.underground = false; p.spawn(at.x, at.z); p.facing = at.yaw; this.rig.yaw = at.yaw + Math.PI; }); }
  onForce: (() => void) | null = null;
  /** leave at once (death, arrest) */
  forceOut() { if (this.inside?.custom) this.onForce?.(); this.showMenu(false); this.dropInterior(); }

  /** per frame on foot: streams shop fronts, walks you in and out, opens the counter */
  update(dt: number, x: number, z: number, onFoot: boolean, keyHit: (c: string) => boolean) {
    this.busy -= dt;
    this.checkT -= dt;
    if (this.checkT <= 0) {
      this.checkT = 0.5;
      for (const s of this.list) {
        const near = Math.hypot(s.door.x - x, s.door.z - z) < 220;
        if (near && !s.obj) this.build(s);
        if (s.obj) s.obj.visible = near;
      }
    }
    if (this.busy <= 0 && !this.inside) this.workshop(dt, keyHit);
    if (this.busy > 0 || !onFoot) return;
    const p = this.player, v = p.vel;
    const it = this.inside;
    if (it?.custom) { // big places: the two lamps keep near you
      const r = this.range!, a = Math.max(r.x - r.w / 2 + 2, Math.min(r.x + r.w / 2 - 2, p.pos.x)), b = Math.max(r.z - r.d / 2 + 2, Math.min(r.z + r.d / 2 - 2, p.pos.z)); this.light.position.set(a - 3.4, IY + r.h - 0.7, b - 1.5); this.lightB.position.set(a + 3.4, IY + r.h - 0.7, b + 1.5); return;
    }
    if (it) {
      it.keeper?.animate(dt, 0);
      // the keeper watches you
      if (it.keeper) { const k = it.keeper.root; k.rotation.y = Math.atan2(p.pos.x - (it.ox + k.position.x), p.pos.z - (it.oz + k.position.z)); }
      const lx = p.pos.x - it.ox, lz = p.pos.z - it.oz;
      // walk back out through the door
      if (lz > DIMS(it.shop.kind)[1] / 2 - 0.9 && Math.abs(lx) < 1.1 && v.z > 0.4) { this.goOut(); return; }
      for (const c of it.crowd) { // they talk, listen, sip
        if (c.act === "sit" && (c.t -= dt) < 0) { c.t = 5 + Math.random() * 9; if (Math.random() < 0.6) this.hooks?.voice(`${/^b?f/.test(c.p.key) ? "m1" : ["h1", "h2", "h3"][c.p.key.charCodeAt(c.p.key.length - 1) % 3]}-conv1`, it.ox + c.p.root.position.x, it.oz + c.p.root.position.z); }
        c.p.animate(dt, 0);
      }
      const spot = this.singing ? null : it.spots.find((q) => Math.abs(lx - q.x) < q.rx && Math.abs(lz - q.z) < q.rz) ?? null;
      if (spot !== this.spot) { this.spot = spot; this.atCounter = !!spot; this.msg = ""; this.part = -1; this.showMenu(!!spot); }
      if (spot) this.keys(keyHit);
      // fell out somehow: back in the room
      if (p.pos.y < IY - 4) p.spawn(it.ox, it.oz, IY + 0.05);
      return;
    }
    // walk into a shop door
    for (const s of this.list) {
      if (!INFO[s.kind].shop || !s.obj || !s.obj.visible) continue;
      const dx = p.pos.x - s.door.x, dz = p.pos.z - s.door.z;
      if (Math.abs(dx) > 2 || Math.abs(dz) > 2) continue;
      const out = dx * s.nx + dz * s.nz, side = Math.abs(dx * s.nz - dz * s.nx);
      const into = -(v.x * s.nx + v.z * s.nz);
      if (out < 0.95 && out > -0.5 && side < 0.85 && into > 0.4 && Math.abs(p.pos.y - s.door.y) < 1.5) { this.goIn(s); return; }
    }
  }

  /** pull up in the bay outside the workshop and the menu comes to you */
  private workshop(dt: number, keyHit: (c: string) => boolean) {
    const car = this.hooks?.car() ?? null; let at = false;
    if (car && !car.wrecked && !car.spec.siren && !car.spec.heavy) for (const s of this.list) if (s.kind === "garagem" && s.obj?.visible) { const b = this.bay(s); if (Math.hypot(b.x - car.position.x, b.z - car.position.z) < 4.2) at = true; }
    if (at && car!.speed < 1) { if ((this.bayT += dt) > 0.35 && this.tuning !== car) { this.tuning = car; this.part = -1; this.msg = ""; this.showMenu(true); if (document.pointerLockElement) document.exitPointerLock(); } } else { this.bayT = 0; if (this.tuning) { this.tuning = null; this.showMenu(false); } }
    if (this.tuning) this.keys(keyHit);
  }
  get tuningCar() { return this.tuning; }
  private tuneItems(car: Car): Item[] {
    const t = car.tune ?? {};
    if (this.part < 0) return [{ name: "Full repair", price: car.health >= 99 ? 0 : Math.round((100 - car.health) * 6) + 20, note: `${Math.round(car.health)}%`, buy: () => { if (car.health >= 99) return "“There's nothing wrong with it.”"; this.hooks?.repair(car); } },
      ...PARTS.map((p, i) => ({ name: p.title, price: 0, note: (p.opts.find((o) => o[2] === t[p.key])?.[0] ?? "Factory") + " ›", go: true, buy: () => { this.part = i; } }))];
    const p = PARTS[this.part];
    return [{ name: "‹ Back", price: 0, go: true, buy: () => { this.part = -1; } }, ...p.opts.map(([n, price, v]) => { const on = (t[p.key] ?? (p.key === "paint" ? -1 : 0)) === v; return { name: n, price: on ? 0 : price, note: on ? "fitted" : "", swatch: p.key === "paint" || (p.key === "glow" && v) || (p.key === "wheels" && v) ? v : undefined, buy: () => { if (on) return "It's already on the car."; applyTune(car, { ...t, [p.key]: v }); this.hooks?.tuned(car); } }; })];
  }
  blips(): Blip[] {
    return this.list.map((s) => ({ x: s.door.x, z: s.door.z, color: INFO[s.kind].color, label: INFO[s.kind].label, size: 0.7 }));
  }
  /** the nearest hospital or police station to (x,z) */
  nearest(kind: "hospital" | "policia", x: number, z: number) {
    let best: Shop | null = null, bd = Infinity;
    for (const s of this.list) if (s.kind === kind) { const d = Math.hypot(s.door.x - x, s.door.z - z); if (d < bd) { bd = d; best = s; } }
    return best;
  }
  /** the front door of a place there is only one of */
  doorOf(k: ShopKind) { const s = this.list.find((q) => q.kind === k); return s ? { x: s.door.x + s.nx * 1.3, z: s.door.z + s.nz * 1.3, yaw: s.yaw } : null; }
  /** where to stand when you come out of a hospital or police station */
  outside(s: Shop) { return { x: s.door.x + s.nx * 2, z: s.door.z + s.nz * 2, yaw: s.yaw }; }

  // ---------------------------------------------------------------- the counter
  private items(s: Shop): Item[] {
    const p = this.player, c = this.combat;
    const heal = (n: number) => this.heal(n);
    switch (s.kind) {
      case "mercado": return [
        { name: "Bottle of water", price: 1, buy: heal(8), note: "+8 health" }, { name: "Bread and cheese", price: 3, buy: heal(20), note: "+20 health" },
        { name: "Roast chicken", price: 8, buy: heal(50), note: "+50 health" }, { name: "Full basket", price: 20, buy: heal(100), note: "full health" },
      ];
      case "pastelaria": return [
        { name: "Bica (espresso)", price: 1, buy: heal(5), note: "+5 health" }, { name: "Pastel de nata", price: 2, buy: heal(15), note: "+15 health" },
        { name: "Bifana (pork roll)", price: 5, buy: heal(35), note: "+35 health" }, { name: "Prego (steak roll) and a juice", price: 9, buy: heal(60), note: "+60 health" },
      ];
      case "tasca": return [
        { name: "Olives and bread", price: 3, buy: heal(12), note: "+12 health" }, { name: "Caldo verde", price: 6, buy: heal(35), note: "+35 health" }, { name: "Grilled sardines", price: 12, buy: heal(70), note: "+70 health" }, { name: "Bacalhau à Brás", price: 16, buy: heal(100), note: "full health" },
        { name: "Tip for the musicians", price: 5, buy: () => {}, note: "obrigado!" },
      ];
      case "garagem": return [
        { name: this.hooks?.hasCar() ? "Bring my car round" : "Lend me a car", price: 25, note: "waits outside", buy: () => this.hooks?.bringCar() },
        { name: "Tune a car", price: 0, note: "how?", buy: () => "“Park it on the orange ring outside and I'll come out to you.”" },
      ];
      case "farmacia": return [
        { name: "Plasters and antiseptic", price: 25, buy: heal(30), note: "+30 health" }, { name: "First aid kit", price: 70, buy: heal(100), note: "full health" },
      ];
      case "roupa": return OUTFITS.map((k) => { const own = this.wardrobe.has(k); return { name: OUTFIT_NAMES[k] ?? k, price: own ? 0 : 60, buy: () => { this.wardrobe.add(k); this.dress(k); }, note: p.person.key === k ? "wearing" : own ? "yours" : "outfit" }; });
      case "armaria": {
        const out: Item[] = [];
        for (const id of ORDER) {
          const d = WEAPONS[id];
          if (id === "fists") continue;
          const owned = c.owned.has(id);
          if (!owned || d.melee) out.push({ name: d.name, price: d.price, buy: () => { if (c.owned.has(id)) return "You already have this one."; c.give(id as WeaponId); }, note: owned ? "yours" : d.melee ? "close range" : `${d.startAmmo} rounds` });
          else out.push({ name: `Ammo · ${d.name}`, price: d.ammoPrice, buy: () => c.addAmmo(id as WeaponId, d.ammoPack), note: `+${d.ammoPack}` });
        }
        out.push({ name: "Body armour", price: 250, buy: () => { if (p.armour >= 100) return "Your vest is as good as new."; p.armour = 100; }, note: "armour 100" });
        return out;
      }
      default: return [];
    }
  }
  private showMenu(on: boolean) {
    this.menu.style.display = on ? "" : "none";
    document.body.classList.toggle("in-shop", on);
    if (on) this.render();
  }
  private now(): { title: string; color: string; items: Item[]; foot: string } | null {
    if (this.tuning) return { title: this.part < 0 ? "OFICINA DO ZÉ" : PARTS[this.part].title.toUpperCase(), color: INFO.garagem.color, items: this.tuneItems(this.tuning), foot: "drive off when you're done" };
    const s = this.inside?.shop, q = this.spot; if (!s || !q) return null;
    return { title: q.title ?? INFO[s.kind].sign, color: INFO[s.kind].color, items: q.items(), foot: q.foot ?? "step back to close" };
  }
  private render() {
    const N = this.now(); if (!N) return;
    this.menu.innerHTML = `<div class="sh-head" style="border-color:${N.color}"><b style="color:${N.color}">${N.title}</b><span>€${Math.floor(this.player.money).toLocaleString("en")}</span></div>
      <div class="sh-list">${N.items.map((it, i) => `<button data-i="${i}" ${this.player.money < it.price ? 'class="poor"' : ""}><kbd>${i < 9 ? i + 1 : ""}</kbd><span class="n">${it.swatch !== undefined ? `<i style="background:#${it.swatch.toString(16).padStart(6, "0")}"></i>` : ""}${it.name}</span><span class="d">${it.note ?? ""}</span><span class="p">${it.price ? `€${it.price}` : it.go || this.inside?.shop.kind === "casa" ? "" : "free"}</span></button>`).join("")}</div>
      <div class="sh-msg">${this.msg}</div><div class="sh-foot"><kbd>1–9</kbd> choose · ${N.foot}</div>`;
    this.menu.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => this.buy(Number(b.dataset.i))));
  }
  buy(i: number) {
    const it = this.now()?.items[i]; if (!it) return;
    if (this.player.money < it.price) { this.msg = "Not enough money."; sfx.deny(); this.render(); return; }
    const err = it.buy();
    if (it.go) { this.msg = ""; sfx.click(); }
    else if (typeof err === "string") { this.msg = err; if (!err.startsWith("“")) sfx.deny(); }
    else { this.player.money -= it.price; this.msg = it.price ? `Bought: ${it.name}` : it.name; sfx.buy(); }
    this.render();
  }
  private keys(hit: (c: string) => boolean) {
    for (let i = 0; i < 9; i++) if (hit(`Digit${i + 1}`)) this.buy(i);
  }
}

// buildings bucketed in 50 m cells for the searches below
type B = (typeof allBuildings)[number];
let grid: Map<number, B[]> | null = null;
const cellOf = (x: number, z: number) => Math.floor(x / 50 + 1000) * 4096 + Math.floor(z / 50 + 1000);
function near(x: number, z: number, r: number, f: (b: B) => void) {
  if (!grid) {
    grid = new Map();
    for (const b of allBuildings) { const k = cellOf(b.x, b.z); let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(b); }
  }
  const n = Math.ceil(r / 50) + 1, ci = Math.floor(x / 50 + 1000), cj = Math.floor(z / 50 + 1000);
  for (let i = ci - n; i <= ci + n; i++) for (let j = cj - n; j <= cj + n; j++) { const l = grid.get(i * 4096 + j); if (l) for (const b of l) f(b); }
}

/** the front wall of the building at a place, facing its road: a door point and outward normal */
function facade(px: number, pz: number, rx: number, rz: number) {
  let best = null as { x: number; z: number; nx: number; nz: number } | null, bs = Infinity;
  near(px, pz, 60, (b) => {
    if (Math.abs(b.x - px) > 60 || Math.abs(b.z - pz) > 60) return;
    if (b.h < 4.5 || b.w < 5 || b.d < 5) return;
    const c = Math.cos(b.rot), s = Math.sin(b.rot);
    // the place in the building's own frame
    const ux = px - b.x, uz = pz - b.z, u = ux * c - uz * s, v = ux * s + uz * c;
    const inside = Math.abs(u) <= b.w / 2 && Math.abs(v) <= b.d / 2;
    if (!inside && Math.hypot(Math.max(0, Math.abs(u) - b.w / 2), Math.max(0, Math.abs(v) - b.d / 2)) > 25) return;
    // its four walls: (normal in local frame, half length along it)
    for (const [nu, nv] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const half = nu ? b.d / 2 : b.w / 2;
      if (half < 2.6) continue;
      // road point in the local frame: the door goes where the wall is closest to it
      const qx = rx - b.x, qz = rz - b.z, qu = qx * c - qz * s, qv = qx * s + qz * c;
      const t = Math.max(-half + 2.4, Math.min(half - 2.4, nu ? qv : qu));
      const lu = nu ? (nu * b.w) / 2 : t, lv = nv ? (nv * b.d) / 2 : t;
      // world position and normal (rotation as cityGen: x = u c + v s, z = -u s + v c)
      const wx = b.x + lu * c + lv * s, wz = b.z - lu * s + lv * c;
      const nx = nu * c + nv * s, nz = -nu * s + nv * c;
      const toRoad = (rx - wx) * nx + (rz - wz) * nz;
      if (toRoad < 1.5) continue; // the road must be out in front
      const dRoad = Math.hypot(rx - wx, rz - wz);
      if (dRoad > 22) continue;
      // nothing else built right in front of the door
      if (blocked(wx + nx * 2, wz + nz * 2, b)) continue;
      const score = dRoad + Math.hypot(px - wx, pz - wz) * 0.4 + (inside ? 0 : 12);
      if (score < bs) { bs = score; best = { x: wx + nx * 0.02, z: wz + nz * 0.02, nx, nz }; }
    }
  });
  return best;
}
function blocked(x: number, z: number, self: B) {
  let hit = false;
  near(x, z, 40, (b) => {
    if (hit || b === self || Math.abs(b.x - x) > 40 || Math.abs(b.z - z) > 40) return;
    const c = Math.cos(b.rot), s = Math.sin(b.rot), ux = x - b.x, uz = z - b.z;
    if (Math.abs(ux * c - uz * s) < b.w / 2 + 0.3 && Math.abs(ux * s + uz * c) < b.d / 2 + 0.3) hit = true;
  });
  return hit;
}
