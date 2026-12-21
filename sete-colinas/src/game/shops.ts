// Walk-in shops on Lisbon's streets (positions from Overture places, kinds only, no brands): gun shops,
// clothes shops, pastelarias and pharmacies, plus hospitals and police stations used as respawn points.
// Each shop has a lit doorway, awning and sign on a real building front. Walk through the door and you
// are inside (a short fade, like the classic games): a room with a counter and a shopkeeper. Step up to
// the counter to see what's for sale, walk back out of the door to the street. No buttons to enter.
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
import { OUTFITS, Person, folkLoaded } from "./folk";
import { sfx } from "./audio";
import type { Blip } from "../ui/hud";

export type ShopKind = "armaria" | "roupa" | "pastelaria" | "farmacia" | "hospital" | "policia" | "mercado";
export interface Shop {
  kind: ShopKind; x: number; z: number;
  /** the doorway on the building front (ground level) and the outward normal */
  door: THREE.Vector3; nx: number; nz: number; yaw: number;
  obj: THREE.Group | null;
}

const INFO: Record<ShopKind, { sign: string; color: string; label: string; shop: boolean; name: string }> = {
  armaria: { sign: "ARMARIA", color: "#e0452f", label: "🔫", shop: true, name: "Armaria" },
  roupa: { sign: "MODA", color: "#c45bd6", label: "👕", shop: true, name: "Loja de roupa" },
  pastelaria: { sign: "PASTELARIA", color: "#e8a33a", label: "☕", shop: true, name: "Pastelaria" },
  farmacia: { sign: "FARMÁCIA", color: "#2fb35a", label: "✚", shop: true, name: "Farmácia" },
  hospital: { sign: "HOSPITAL", color: "#e8e8e8", label: "H", shop: false, name: "Hospital" },
  mercado: { sign: "CONTINENTE", color: "#e30613", label: "🛒", shop: true, name: "Continente" },
  policia: { sign: "PSP", color: "#2f63d6", label: "P", shop: false, name: "Esquadra" },
};

interface Item { name: string; price: number; buy: () => string | void; note?: string }

const OUTFIT_NAMES: Record<string, string> = {
  graffitiArtist: "Street", playerInFlannel: "Flanela", backpacker: "Mochileiro", salarymanCommuter: "Fato de trabalho",
  streetSkater: "Skater", hikerVisitor: "Caminhada", deliveryCourier: "Estafeta", studentInAHoodie: "Capuz",
};

// interiors sit far below the street, like the metro halls
const IY = -150;
const RW = 15, RD = 11, RH = 4.4;

/** an interior: merged boxes, a few glowing panels, its colliders and the shopkeeper */
interface Interior { shop: Shop; group: THREE.Group; colliders: RAPIER.Collider[]; ox: number; oz: number; keeper: Person | null }

class Kit {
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
  private mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });
  private glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  private doorMats: Record<string, THREE.Material> = {};
  /** set by the game: make sure the street's colliders exist before stepping back out */
  ensure: (x: number, z: number) => void = () => {};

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
    raw.push({ k: "mercado", x: CONTINENTE.x - 10, z: CONTINENTE.z - CONTINENTE.d / 2 - 4 }); // Continente, Alta de Lisboa
    for (const s of raw) {
      const r = nearestRoad(s.x, s.z, 70);
      if (r.e < 0) continue;
      const f = facade(s.x, s.z, r.x, r.z);
      if (!f) continue;
      const door = new THREE.Vector3(f.x, heightAt(f.x, f.z), f.z);
      this.list.push({ kind: s.k, x: s.x, z: s.z, door, nx: f.nx, nz: f.nz, yaw: Math.atan2(f.nx, f.nz), obj: null });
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
    if (I.shop) {
      // shop windows either side
      for (const side of [-1, 1]) {
        add(new THREE.BoxGeometry(2.4, 1.9, 0.12), frame, side * 2.5, 1.55 - 0.2, 0.04);
        add(new THREE.PlaneGeometry(2.2, 1.7), lit, side * 2.5, 1.55 - 0.2, 0.11);
      }
      // a striped awning over the front
      const a = add(new THREE.BoxGeometry(7.4, 0.08, 1.3), awn, 0, 3.0 - 0.2, 0.62);
      a.rotation.x = 0.28;
    }
    // the sign on the wall
    add(new THREE.BoxGeometry(3.5, 0.95, 0.1), frame, 0, 3.75 - 0.2, 0.05);
    add(new THREE.PlaneGeometry(3.3, 0.82), new THREE.MeshBasicMaterial({ map: this.signTex(s.kind), toneMapped: false }), 0, 3.75 - 0.2, 0.11);
    // a welcome mat
    const mat = add(new THREE.PlaneGeometry(1.4, 0.8), this.dm("mat", () => new THREE.MeshStandardMaterial({ color: 0x3a2e28 })), 0, 0.03, 0.5);
    mat.rotation.x = -Math.PI / 2;
    this.scene.add(g);
    s.obj = g;
  }

  // ---------------------------------------------------------------- interiors
  private makeInterior(s: Shop): Interior {
    const ox = s.door.x, oz = s.door.z;
    const k = new Kit();
    const hw = RW / 2, hd = RD / 2;
    const P: Record<string, { wall: number; floor: number; trim: number }> = {
      armaria: { wall: 0x4a5246, floor: 0x5a4030, trim: 0x2a2420 },
      mercado: { wall: 0xf4f4f2, floor: 0xd8d8d4, trim: 0xe30613 },
      roupa: { wall: 0xe9dfd2, floor: 0xa77b52, trim: 0x3b3430 },
      pastelaria: { wall: 0xf4efe4, floor: 0xd9d2c4, trim: 0x2f5fa8 },
      farmacia: { wall: 0xf2f5f3, floor: 0xcfd6d3, trim: 0x2fb35a },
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
    for (const x of [-4.5, 0, 4.5]) for (const z of [-2.5, 2.5]) k.box(2.2, 0.05, 0.5, x, RH - 0.06, z, 0xfff6e0, false, true);
    // counter across the back, the keeper behind it
    const counterZ = -2.4;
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
      // little tables with stools
      for (const [x, z] of [[-5, 1.5], [-5, 3.8], [5, 1.5], [5, 3.8]]) {
        k.box(0.1, 0.75, 0.1, x, 0, z, 0x333333, true); k.box(0.8, 0.05, 0.8, x, 0.75, z, 0xf2f2f2);
        for (const dx of [-0.75, 0.75]) { k.box(0.06, 0.45, 0.06, x + dx, 0, z, 0x333333); k.box(0.38, 0.05, 0.38, x + dx, 0.45, z, 0x8a4a2a); }
      }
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
    // the shopkeeper
    let keeper: Person | null = null;
    const kk = s.kind === "farmacia" ? "frontDeskClerk" : "shopkeeper";
    if (folkLoaded(kk)) {
      keeper = new Person(kk, 1);
      keeper.root.position.set(s.kind === "roupa" ? 3.5 : 0, 0, counterZ - 1.0);
      if (s.kind === "mercado") { keeper.root.position.set(6.1, 0, 2.6); keeper.root.rotation.y = -Math.PI / 2; }
      group.add(keeper.root);
    }
    this.scene.add(group);
    // colliders, in world space
    const colliders = k.boxes.map((b) => world.createCollider(R.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(ox + b.x, IY + b.y, oz + b.z).setCollisionGroups(groups(G_STATIC, 0xffff))));
    this.light.position.set(ox - 3.5, IY + RH - 0.6, oz); this.light.intensity = 30;
    this.lightB.position.set(ox + 3.5, IY + RH - 0.6, oz + 1); this.lightB.intensity = 30;
    return { shop: s, group, colliders, ox, oz, keeper };
  }

  private dropInterior() {
    const it = this.inside; if (!it) return;
    for (const c of it.colliders) world.removeCollider(c, false);
    this.scene.remove(it.group);
    it.group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && (m.material === this.mat || m.material === this.glowMat)) m.geometry.dispose(); });
    this.light.intensity = 0; this.lightB.intensity = 0;
    this.light.position.set(0, -500, 0); this.lightB.position.set(0, -500, 0);
    this.inside = null;
  }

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
      p.spawn(s.door.x, s.door.z + RD / 2 - 1.3, IY + 0.05);
      p.underground = true; this.rig.underground = true;
      p.facing = Math.PI; this.rig.yaw = 0; this.rig.pitch = -0.2;
      this.msg = "";
    });
  }
  private goOut() {
    const it = this.inside; if (!it) return;
    const s = it.shop;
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
  /** leave at once (death, arrest) */
  forceOut() { this.showMenu(false); this.dropInterior(); }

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
    if (this.busy > 0 || !onFoot) return;
    const p = this.player, v = p.vel;
    const it = this.inside;
    if (it) {
      it.keeper?.animate(dt, 0);
      // the keeper watches you
      if (it.keeper) { const k = it.keeper.root; k.rotation.y = Math.atan2(p.pos.x - (it.ox + k.position.x), p.pos.z - (it.oz + k.position.z)); }
      const lx = p.pos.x - it.ox, lz = p.pos.z - it.oz;
      // walk back out through the door
      if (lz > RD / 2 - 0.9 && Math.abs(lx) < 1.1 && v.z > 0.4) { this.goOut(); return; }
      // at the counter
      const cx = it.shop.kind === "roupa" ? 3.5 : 0;
      const near = it.shop.kind === "mercado" ? Math.abs(lx - 4.1) < 1.3 && lz > 1.0 && lz < 4.2 : Math.abs(lx - cx) < 3.2 && lz > -2.2 && lz < -0.2;
      if (near !== this.atCounter) { this.atCounter = near; this.showMenu(near); if (!near) this.msg = ""; }
      if (near) this.keys(keyHit);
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

  blips(): Blip[] {
    return this.list.map((s) => ({ x: s.door.x, z: s.door.z, color: INFO[s.kind].color, label: INFO[s.kind].label, size: 0.7 }));
  }
  /** the nearest hospital or police station to (x,z) */
  nearest(kind: "hospital" | "policia", x: number, z: number) {
    let best: Shop | null = null, bd = Infinity;
    for (const s of this.list) if (s.kind === kind) { const d = Math.hypot(s.door.x - x, s.door.z - z); if (d < bd) { bd = d; best = s; } }
    return best;
  }
  /** where to stand when you come out of a hospital or police station */
  outside(s: Shop) { return { x: s.door.x + s.nx * 2, z: s.door.z + s.nz * 2, yaw: s.yaw }; }

  // ---------------------------------------------------------------- the counter
  private items(s: Shop): Item[] {
    const p = this.player, c = this.combat;
    const heal = (n: number) => () => { if (p.health >= 100) return "Já estás em plena forma."; p.health = Math.min(100, p.health + n); };
    switch (s.kind) {
      case "mercado": return [
        { name: "Garrafa de água", price: 1, buy: heal(8), note: "+8 saúde" },
        { name: "Pão e queijo", price: 3, buy: heal(20), note: "+20 saúde" },
        { name: "Frango assado", price: 8, buy: heal(50), note: "+50 saúde" },
        { name: "Cabaz completo", price: 20, buy: heal(100), note: "saúde completa" },
      ];
      case "pastelaria": return [
        { name: "Bica (café)", price: 1, buy: heal(5), note: "+5 saúde" },
        { name: "Pastel de nata", price: 2, buy: heal(15), note: "+15 saúde" },
        { name: "Bifana", price: 5, buy: heal(35), note: "+35 saúde" },
        { name: "Prego no pão e imperial", price: 9, buy: heal(60), note: "+60 saúde" },
      ];
      case "farmacia": return [
        { name: "Pensos e desinfetante", price: 25, buy: heal(30), note: "+30 saúde" },
        { name: "Kit de primeiros socorros", price: 70, buy: heal(100), note: "saúde completa" },
      ];
      case "roupa": return OUTFITS.map((k) => ({ name: OUTFIT_NAMES[k] ?? k, price: 60, buy: () => { p.setOutfit(k); c.select(c.current); }, note: "conjunto" }));
      case "armaria": {
        const out: Item[] = [];
        for (const id of ORDER) {
          const d = WEAPONS[id];
          if (id === "fists") continue;
          const owned = c.owned.has(id);
          if (!owned || d.melee) out.push({ name: d.name, price: d.price, buy: () => { if (c.owned.has(id)) return "Já tens esta."; c.give(id as WeaponId); }, note: owned ? "comprada" : d.melee ? "corpo a corpo" : `${d.startAmmo} munições` });
          else out.push({ name: `Munições · ${d.name}`, price: d.ammoPrice, buy: () => c.addAmmo(id as WeaponId, d.ammoPack), note: `+${d.ammoPack}` });
        }
        out.push({ name: "Colete à prova de bala", price: 250, buy: () => { if (p.armour >= 100) return "O colete está como novo."; p.armour = 100; }, note: "colete 100" });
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
  private render() {
    const s = this.inside?.shop; if (!s) return;
    const I = INFO[s.kind];
    const items = this.items(s);
    this.menu.innerHTML = `<div class="sh-head" style="border-color:${I.color}"><b style="color:${I.color}">${I.sign}</b><span>€${Math.floor(this.player.money).toLocaleString("pt-PT")}</span></div>
      <div class="sh-list">${items.map((it, i) => `<button data-i="${i}" ${this.player.money < it.price ? 'class="poor"' : ""}><kbd>${i + 1}</kbd><span class="n">${it.name}</span><span class="d">${it.note ?? ""}</span><span class="p">€${it.price}</span></button>`).join("")}</div>
      <div class="sh-msg">${this.msg}</div><div class="sh-foot"><kbd>1–9</kbd> comprar · afasta-te do balcão para sair</div>`;
    this.menu.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => this.buy(Number(b.dataset.i))));
  }
  buy(i: number) {
    const s = this.inside?.shop; if (!s) return;
    const it = this.items(s)[i]; if (!it) return;
    if (this.player.money < it.price) { this.msg = "Não tens dinheiro que chegue."; sfx.deny(); this.render(); return; }
    const err = it.buy();
    if (typeof err === "string") { this.msg = err; sfx.deny(); }
    else { this.player.money -= it.price; this.msg = `Compraste: ${it.name}`; sfx.buy(); }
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
