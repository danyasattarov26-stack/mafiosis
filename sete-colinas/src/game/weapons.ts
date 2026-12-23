// Weapons: fists, knife, bat, pistol, machine pistol, shotgun and rifle. The player's arsenal, aiming
// over the shoulder, hitscan shots against people, vehicles and the city, melee strikes, reloads,
// dropped cash and guns to pick up, and the HUD's weapon panel and crosshair.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { R, world, groups, G_STATIC, G_VEHICLE } from "../core/physics";
import type { Input } from "../core/input";
import type { Player } from "../player/player";
import type { Hold } from "./folk";
import { Fx } from "./fx";
import { sfx } from "./audio";
import { groundAt as heightAt } from "../world/passeio";

export type WeaponId = "fists" | "knife" | "bat" | "pistol" | "smg" | "shotgun" | "rifle";
export interface WeaponDef {
  id: WeaponId; name: string; hold: Hold; melee: boolean;
  damage: number; range: number; rate: number; auto: boolean; spread: number; pellets: number;
  clip: number; startAmmo: number; price: number; ammoPrice: number; ammoPack: number;
  model?: string; scale?: number; sound?: "pistol" | "smg" | "shotgun" | "rifle"; len: number;
}
export const WEAPONS: Record<WeaponId, WeaponDef> = {
  fists: { id: "fists", name: "Punhos", hold: "none", melee: true, damage: 14, range: 1.4, rate: 2.4, auto: false, spread: 0, pellets: 1, clip: 0, startAmmo: 0, price: 0, ammoPrice: 0, ammoPack: 0, len: 0 },
  knife: { id: "knife", name: "Faca", hold: "melee", melee: true, damage: 40, range: 1.6, rate: 2.0, auto: false, spread: 0, pellets: 1, clip: 0, startAmmo: 0, price: 120, ammoPrice: 0, ammoPack: 0, model: "knife", len: 0.3 },
  bat: { id: "bat", name: "Taco", hold: "melee", melee: true, damage: 30, range: 2.1, rate: 1.4, auto: false, spread: 0, pellets: 1, clip: 0, startAmmo: 0, price: 90, ammoPrice: 0, ammoPack: 0, model: "bat", len: 0.85 },
  pistol: { id: "pistol", name: "Pistola", hold: "pistol", melee: false, damage: 26, range: 140, rate: 4, auto: false, spread: 0.012, pellets: 1, clip: 12, startAmmo: 60, price: 450, ammoPrice: 60, ammoPack: 36, model: "pistol", sound: "pistol", len: 0.2 },
  smg: { id: "smg", name: "Pistola-metralhadora", hold: "pistol", melee: false, damage: 15, range: 110, rate: 12, auto: true, spread: 0.035, pellets: 1, clip: 32, startAmmo: 160, price: 1400, ammoPrice: 90, ammoPack: 96, model: "pistol", scale: 1.25, sound: "smg", len: 0.26 },
  shotgun: { id: "shotgun", name: "Caçadeira", hold: "rifle", melee: false, damage: 13, range: 45, rate: 1.1, auto: false, spread: 0.075, pellets: 9, clip: 6, startAmmo: 30, price: 1800, ammoPrice: 80, ammoPack: 18, model: "hunting", sound: "shotgun", len: 0.6 },
  rifle: { id: "rifle", name: "Espingarda automática", hold: "rifle", melee: false, damage: 32, range: 220, rate: 8.5, auto: true, spread: 0.014, pellets: 1, clip: 30, startAmmo: 120, price: 3800, ammoPrice: 140, ammoPack: 90, model: "rifle", sound: "rifle", len: 0.6 },
};
export const ORDER: WeaponId[] = ["fists", "knife", "bat", "pistol", "smg", "shotgun", "rifle"];

// ---- models: loaded once, re-oriented so the muzzle/tip is +z and the grip sits at the origin
const FILES: Record<string, { file: string; fix: (o: THREE.Object3D) => void }> = {
  knife: { file: "knife", fix: (o) => { o.rotation.x = Math.PI / 2; o.position.set(0, 0, -0.08); } },
  bat: { file: "bat", fix: (o) => { o.rotation.x = Math.PI / 2; o.position.set(0, 0, -0.12); } },
  pistol: { file: "pistol", fix: (o) => { o.position.set(0, -0.06, 0.02); } },
  hunting: { file: "hunting", fix: (o) => { o.rotation.y = -Math.PI / 2; o.position.set(0, -0.06, 0.18); } },
  rifle: { file: "rifle", fix: (o) => { o.position.set(0, -0.12, 0.12); } },
};
const protos = new Map<string, THREE.Object3D>();
export async function loadWeapons() {
  const L = new GLTFLoader().setPath(import.meta.env.BASE_URL).setMeshoptDecoder(MeshoptDecoder);
  await Promise.all(Object.entries(FILES).map(async ([k, f]) => {
    try {
      const g = await L.loadAsync(`models/weapons/${f.file}.glb`);
      const inner = g.scene; f.fix(inner);
      inner.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; } });
      const outer = new THREE.Group(); outer.add(inner);
      protos.set(k, outer);
    } catch (e) { console.warn("[weapons] could not load", k, e); }
  }));
}
export function weaponModel(id: WeaponId): THREE.Object3D | null {
  const d = WEAPONS[id];
  if (!d.model) return null;
  const p = protos.get(d.model);
  if (!p) return null;
  const o = p.clone(true);
  o.scale.setScalar(d.scale ?? 1);
  return o;
}

// ---- things that can be shot
export interface Shootable {
  x: number; y: number; z: number; h: number;
  /** returns true if it hit something alive */
  hurt: (dmg: number, dir: THREE.Vector3, at: THREE.Vector3, head: boolean, melee: boolean) => void;
}
export interface CombatHooks {
  /** everyone who could be hit near (x,z) */
  people: (x: number, z: number, r: number) => Shootable[];
  /** a collider was hit: apply damage to its vehicle, return true if it was one */
  vehicle: (collider: number, dmg: number, at: THREE.Vector3, dir: THREE.Vector3) => boolean;
  /** a gun went off / was aimed / a fight happened at (x,z) */
  noise: (kind: "shot" | "aim" | "melee", x: number, z: number, dir?: THREE.Vector3) => void;
}

interface Slot { clip: number; reserve: number }
interface Pickup { obj: THREE.Object3D; kind: "cash" | "weapon" | "health" | "armour"; amount: number; weapon?: WeaponId; t: number }

const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _p = new THREE.Vector3(), _m = new THREE.Vector3(), _f = new THREE.Vector3();

export class Combat {
  owned = new Map<WeaponId, Slot>([["fists", { clip: 0, reserve: 0 }]]);
  current: WeaponId = "fists";
  private cool = 0;
  private reloadT = 0;
  private struck = false;
  aiming = false;
  pickups: Pickup[] = [];
  private panel: HTMLElement; private cross: HTMLElement; private hitMark: HTMLElement; private hitT = 0;
  private aimNoiseT = 0;

  constructor(private scene: THREE.Scene, public fx: Fx, private player: Player, private hooks: CombatHooks) {
    const ui = document.getElementById("ui")!;
    this.panel = document.createElement("div"); this.panel.className = "hud-weapon";
    this.cross = document.createElement("div"); this.cross.className = "hud-cross";
    this.hitMark = document.createElement("div"); this.hitMark.className = "hud-hitmark"; this.hitMark.textContent = "✕";
    ui.append(this.panel, this.cross, this.hitMark);
    this.refresh();
  }

  get def() { return WEAPONS[this.current]; }
  get slot() { return this.owned.get(this.current)!; }

  give(id: WeaponId, ammo?: number) {
    const d = WEAPONS[id];
    let s = this.owned.get(id);
    const add = ammo ?? d.startAmmo;
    if (!s) { s = { clip: Math.min(d.clip, add), reserve: Math.max(0, add - d.clip) }; this.owned.set(id, s); }
    else s.reserve += add;
    this.select(id);
  }
  addAmmo(id: WeaponId, n: number) { const s = this.owned.get(id); if (s) s.reserve += n; this.refresh(); }
  /** lose everything but fists (arrest) */
  strip() { this.owned = new Map([["fists", { clip: 0, reserve: 0 }]]); this.select("fists"); }

  select(id: WeaponId) {
    if (!this.owned.has(id)) return;
    this.current = id; this.reloadT = 0; this.cool = 0.25;
    this.player.person.hold(weaponModel(id));
    this.player.hold = this.def.hold;
    this.refresh();
  }
  private cycle(d: number) {
    const have = ORDER.filter((w) => this.owned.has(w));
    const i = have.indexOf(this.current);
    this.select(have[(i + d + have.length) % have.length]);
  }

  refresh() {
    const d = this.def, s = this.slot;
    this.panel.innerHTML = `<div class="wn">${d.name}</div>${d.melee ? "" : `<div class="wa"><b>${s.clip}</b> / ${s.reserve}</div>`}${this.reloadT > 0 ? '<div class="wr">a recarregar…</div>' : ""}`;
  }
  /** show or hide the on-foot weapon HUD */
  visible(on: boolean) { this.panel.style.display = on ? "" : "none"; if (!on) this.cross.style.display = "none"; }

  /** per frame on foot */
  update(dt: number, input: Input, cam: THREE.Camera, active: boolean) {
    this.cool -= dt; this.hitT -= dt;
    this.hitMark.style.opacity = this.hitT > 0 ? "1" : "0";
    this.updatePickups(dt);
    const p = this.player;
    if (!active) { this.aiming = false; p.aiming = false; this.cross.style.display = "none"; return; }
    // switch
    for (let i = 0; i < ORDER.length; i++) if (input.hit(`Digit${i + 1}`)) this.select(ORDER[i]);
    if (input.hit("KeyE") || input.btnHit(5)) this.cycle(1);
    if (input.hit("KeyQ") || input.btnHit(4)) this.cycle(-1);
    if (input.wheel && !input.aimDown) { this.cycle(input.wheel > 0 ? 1 : -1); input.wheel = 0; }
    const d = this.def, s = this.slot;
    this.aiming = input.aimDown && p.state === "foot";
    p.aiming = this.aiming || (!d.melee && this.cool > -0.6); // keep the gun up briefly after a shot
    cam.getWorldDirection(_f);
    p.aimPitch = Math.asin(Math.max(-0.9, Math.min(0.9, _f.y)));
    this.cross.style.display = !d.melee && p.state === "foot" ? "" : "none";
    this.cross.classList.toggle("aim", this.aiming);
    // reload
    if (this.reloadT > 0) {
      this.reloadT -= dt;
      if (this.reloadT <= 0) { const n = Math.min(d.clip - s.clip, s.reserve); s.clip += n; s.reserve -= n; this.refresh(); }
      return;
    }
    if (!d.melee && (input.hit("KeyR") || (s.clip === 0 && s.reserve > 0 && input.fireHit))) {
      if (s.clip < d.clip && s.reserve > 0) { this.reloadT = d.id === "shotgun" ? 2.2 : 1.5; sfx.reload(); this.refresh(); return; }
    }
    if (this.aiming && !d.melee) {
      this.aimNoiseT -= dt;
      if (this.aimNoiseT <= 0) { this.aimNoiseT = 0.5; this.hooks.noise("aim", p.pos.x, p.pos.z, _f.clone().setY(0).normalize()); }
    }
    const want = d.auto ? input.fireDown : input.fireHit;
    if (!want || this.cool > 0 || p.state !== "foot") return;
    if (d.melee) { this.strike(); return; }
    if (s.clip <= 0) { if (input.fireHit) { sfx.click(); this.cool = 0.25; } return; }
    s.clip--; this.cool = 1 / d.rate;
    this.shoot(cam);
    this.refresh();
  }

  private strike() {
    const p = this.player, d = this.def;
    p.strikeDur = d.id === "fists" ? 0.38 : d.id === "bat" ? 0.6 : 0.42;
    p.strikeT = p.strikeDur; p.lefty = d.id === "fists" ? !p.lefty : false;
    this.cool = 1 / d.rate; this.struck = false;
    sfx.swing();
    // the hit lands mid-swing
    setTimeout(() => this.land(), p.strikeDur * 450);
  }
  private land() {
    const p = this.player, d = this.def;
    if (p.state !== "foot") return;
    const fx = Math.sin(p.facing), fz = Math.cos(p.facing);
    let hit = false;
    for (const t of this.hooks.people(p.pos.x, p.pos.z, d.range + 1)) {
      const vx = t.x - p.pos.x, vz = t.z - p.pos.z, dist = Math.hypot(vx, vz);
      if (dist > d.range + 0.4 || dist < 0.01 || (vx * fx + vz * fz) / dist < 0.5 || Math.abs(t.y - p.pos.y) > 1.5) continue;
      const dir = new THREE.Vector3(vx / dist, 0, vz / dist);
      t.hurt(d.damage * (0.85 + Math.random() * 0.3), dir, new THREE.Vector3(t.x, t.y + 1.3, t.z), false, true);
      if (d.id === "knife") this.fx.impact(new THREE.Vector3(t.x, t.y + 1.2, t.z), dir, "blood");
      hit = true;
    }
    if (hit) { sfx.punch(p.pos.x, p.pos.z); this.hitT = 0.15; }
    this.hooks.noise("melee", p.pos.x, p.pos.z);
    // punching cars: a dent
    const ray = new R.Ray({ x: p.pos.x, y: p.pos.y + 1.1, z: p.pos.z }, { x: fx, y: 0, z: fz });
    const h = world.castRay(ray, d.range, true, undefined, groups(0x8000, G_VEHICLE), undefined, p.body);
    if (h && !hit) { this.hooks.vehicle(h.collider.handle, d.damage * 0.1, _p.set(p.pos.x + fx, p.pos.y + 1.1, p.pos.z + fz), new THREE.Vector3(fx, 0, fz)); sfx.punch(p.pos.x, p.pos.z); }
  }

  /** shots so far (friends hear them) */
  fired = 0;
  private shoot(cam: THREE.Camera) {
    this.fired++;
    const p = this.player, d = this.def;
    p.recoil = 1;
    cam.getWorldPosition(_o); cam.getWorldDirection(_f);
    // start the ray level with the player, so walls between the camera and them don't stop it
    const skip = Math.max(0, _p.copy(p.pos).setY(p.pos.y + 1.4).sub(_o).dot(_f));
    _o.addScaledVector(_f, skip);
    p.person.root.updateMatrixWorld(true);
    const muzzle = p.person.tip(_m, d.len).clone();
    this.fx.muzzle(muzzle, _f, d.id === "shotgun" ? 1.5 : 1);
    sfx.shot(d.sound!, p.pos.x, p.pos.z);
    let anyHit = false;
    for (let k = 0; k < d.pellets; k++) {
      const spread = d.spread * (this.aiming ? 1 : 2.2) * (1 + p.speed * 0.08);
      _d.copy(_f).add(new THREE.Vector3((Math.random() - 0.5) * 2 * spread, (Math.random() - 0.5) * 2 * spread, (Math.random() - 0.5) * 2 * spread)).normalize();
      const res = this.trace(_o, _d, d.range, d.damage, false);
      if (res.hitPerson) anyHit = true;
      if (k < 3) this.fx.tracer(muzzle, res.point);
    }
    if (anyHit) this.hitT = 0.15;
    this.hooks.noise("shot", p.pos.x, p.pos.z, _f);
  }

  /** a bullet from o along unit d: hits the nearest person or surface; also used by police */
  trace(o: THREE.Vector3, d: THREE.Vector3, range: number, dmg: number, byPolice: boolean, exclude?: Shootable | null) {
    const ray = new R.Ray({ x: o.x, y: o.y, z: o.z }, { x: d.x, y: d.y, z: d.z });
    const hit = world.castRayAndGetNormal(ray, range, true, undefined, groups(0x8000, G_STATIC | G_VEHICLE), undefined, byPolice ? undefined : this.player.body);
    let toi = hit ? hit.timeOfImpact : range;
    // terrain: march coarsely (it isn't one collider everywhere)
    for (let t = 2; t < toi; t += 3) { const y = o.y + d.y * t; if (y < heightAt(o.x + d.x * t, o.z + d.z * t)) { toi = t; break; } }
    let best: Shootable | null = null, bt = toi, head = false;
    if (!byPolice) {
      for (const s of this.hooks.people(o.x + d.x * Math.min(range, 60), o.z + d.z * Math.min(range, 60), Math.min(range, 60) + 4)) {
        if (s === exclude) continue;
        const r = rayCapsule(o, d, s, bt);
        if (r) { bt = r.t; best = s; head = r.y > s.y + s.h - 0.32; }
      }
    }
    const point = new THREE.Vector3().copy(o).addScaledVector(d, best ? bt : toi);
    if (best) {
      best.hurt(dmg * (head ? 2.5 : 1), d.clone(), point, head, false);
      this.fx.impact(point, d.clone().negate(), "blood");
      sfx.hitFlesh(point.x, point.z);
      return { point, hitPerson: true };
    }
    if (hit && toi === hit.timeOfImpact) {
      const isCar = this.hooks.vehicle(hit.collider.handle, dmg, point, d.clone());
      this.fx.impact(point, new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z), isCar ? "metal" : "dust");
      if (Math.random() < 0.3) sfx.ricochet(point.x, point.z);
    } else if (toi < range) this.fx.impact(point, null, "dust");
    return { point, hitPerson: false };
  }

  // ---- pickups
  drop(kind: Pickup["kind"], x: number, z: number, amount: number, weapon?: WeaponId) {
    let obj: THREE.Object3D;
    if (kind === "weapon" && weapon && weaponModel(weapon)) obj = weaponModel(weapon)!;
    else {
      const col = kind === "cash" ? 0x3fbf5a : kind === "health" ? 0xe8e8e8 : 0x3366cc;
      obj = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.12, 0.18), new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.35 }));
      if (kind === "health") obj.add(new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.13, 0.05), new THREE.MeshBasicMaterial({ color: 0xd02020 })));
    }
    const g = new THREE.Group(); g.add(obj);
    g.position.set(x, heightAt(x, z) + 0.45, z);
    this.scene.add(g);
    this.pickups.push({ obj: g, kind, amount, weapon, t: 60 });
    if (this.pickups.length > 30) { const o = this.pickups.shift()!; this.scene.remove(o.obj); }
  }
  private updatePickups(dt: number) {
    const p = this.player.pos;
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const k = this.pickups[i];
      k.t -= dt; k.obj.rotation.y += dt * 2.5;
      const near = this.player.state === "foot" && Math.hypot(k.obj.position.x - p.x, k.obj.position.z - p.z) < 1.3 && Math.abs(k.obj.position.y - p.y - 0.45) < 1.6;
      if (near) {
        if (k.kind === "cash") { this.player.money += k.amount; sfx.cash(); }
        else if (k.kind === "health") { this.player.health = Math.min(100, this.player.health + k.amount); sfx.pickup(); }
        else if (k.kind === "armour") { this.player.armour = Math.min(100, this.player.armour + k.amount); sfx.pickup(); }
        else if (k.weapon) { const had = this.owned.has(k.weapon); if (had) this.addAmmo(k.weapon, k.amount); else { const cur = this.current; this.give(k.weapon, k.amount); this.select(cur); } sfx.pickup(); }
      }
      if (near || k.t <= 0) { this.scene.remove(k.obj); this.pickups.splice(i, 1); }
    }
  }
}

/** ray (o + t d) against a standing person's capsule; returns the hit distance and height */
function rayCapsule(o: THREE.Vector3, d: THREE.Vector3, s: Shootable, maxT: number) {
  // closest approach between the ray and the vertical axis segment
  const R2 = 0.32;
  const wx = o.x - s.x, wz = o.z - s.z;
  const a = d.x * d.x + d.z * d.z;
  if (a < 1e-6) return null;
  let t = -(wx * d.x + wz * d.z) / a;
  if (t < 0 || t > maxT) return null;
  const cx = wx + d.x * t, cz = wz + d.z * t;
  const dist2 = cx * cx + cz * cz;
  if (dist2 > R2 * R2) return null;
  t -= Math.sqrt(R2 * R2 - dist2) / Math.sqrt(a);
  const y = o.y + d.y * t;
  if (y < s.y + 0.05 || y > s.y + s.h) return null;
  return { t: Math.max(0, t), y };
}
