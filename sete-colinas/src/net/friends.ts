// Playing with friends: one of you makes a room and sends the link or the five-letter code, up to four people walk,
// drive and fly round the same Lisbon. Everybody runs their own city; what is shared is where each of you is, what
// you wear and drive, the hour and the weather. Friends' cars are solid, and you can ride along in them.
import * as THREE from "three";
import type RAPIER from "@dimforge/rapier3d-compat";
import { FamilyRoom, goodCode, newCode } from "./family";
import { R, world, groups, G_PED, G_PLAYER, G_VEHICLE } from "../core/physics";
import { instance, fitObject, type ModelKey } from "../core/assets";
import { Person, folkLoaded, loadFolk, OUTFITS } from "../game/folk";
import { weaponModel, WEAPONS, type WeaponId } from "../game/weapons";
import { buildCarModel, CAR_SPECS } from "../vehicles/car";
import { loadCarro, WHEEL_NODES, type CarroModel } from "../vehicles/carros";
import { cleanTune, dressCar, type Tune } from "../vehicles/tuning";
import { CRAFTS } from "../vehicles/craft";
import { PLANES } from "../vehicles/jet";
import { fighter } from "../vehicles/fighter";
import { jetski } from "../vehicles/shapes";
import { BIKE_PAINT, helmet, mota } from "../vehicles/mota";
import { sfx } from "../game/audio";
import type { Blip } from "../ui/hud";

export { goodCode };
/** what I tell the others, a dozen times a second */
export interface Mine {
  x: number; y: number; z: number; yaw: number; v: number; mode: string; outfit: string; hp: number;
  /** vehicle: kind (car, craft, jet), which one, its rotation, paint and tune */
  veh?: { t: "car" | "craft" | "jet"; k: string; q: THREE.Quaternion; tune?: Tune | null; siren?: boolean } | null;
  weapon: string; shots: number; honks: number; day: number; hour: number; sky: string; swell: number;
}
interface Veh { t: string; k: string; root: THREE.Group; wheels: THREE.Object3D[]; spin: THREE.Object3D[]; size: THREE.Vector3; body: RAPIER.RigidBody | null; carro: CarroModel | null; tune: string }
export interface Friend {
  id: string; name: string; pos: THREE.Vector3; to: THREE.Vector3; vel: THREE.Vector3; yaw: number; toYaw: number; q: THREE.Quaternion; toQ: THREE.Quaternion; v: number; mode: string;
  who: Person | null; outfit: string; hat: boolean; root: THREE.Group; veh: Veh | null; want: string; tag: THREE.Sprite; said: string; sayT: number; weapon: string; shots: number; honks: number; hp: number; last: number; fresh: boolean; roll: number; colour: string;
}
export const SAYINGS = ["Come here!", "Race you!", "Get in!", "Police!!", "Wait for me", "Nice car!", "Follow me", "😂", "👍", "Bye!"];
const NAME_KEY = "glr7.name", ROOM_KEY = "glr7.room", COLOURS = ["#5fd3ff", "#ffb13d", "#ff6fa8"];
const num = (v: unknown, lim = 60000) => (typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= lim ? v : NaN);
const clean = (s: unknown) => String(s ?? "").replace(/[^\p{L}\p{N} _.!-]/gu, "").trim().slice(0, 16);
const r2 = (v: number) => Math.round(v * 100) / 100, r4 = (v: number) => Math.round(v * 1e4) / 1e4;
const turn = (a: number, b: number, k: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;
export const myName = () => { try { return clean(localStorage.getItem(NAME_KEY)); } catch { return ""; } };
export const setMyName = (n: string) => { try { localStorage.setItem(NAME_KEY, clean(n)); } catch { /* private mode */ } };

function tagSprite() { const c = document.createElement("canvas"); c.width = 512; c.height = 160; const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, sizeAttenuation: false, toneMapped: false, fog: false })); s.scale.set(0.24, 0.075, 1); s.center.set(0.5, 0); s.renderOrder = 20; return s; }
function writeTag(s: THREE.Sprite, name: string, colour: string, say: string, far: string) {
  const t = s.material.map as THREE.CanvasTexture, c = t.image as HTMLCanvasElement, g = c.getContext("2d")!; g.clearRect(0, 0, 512, 160); g.textAlign = "center"; g.textBaseline = "middle"; g.lineJoin = "round";
  g.font = '700 42px "Space Grotesk", system-ui, sans-serif'; g.lineWidth = 9; g.strokeStyle = "#000b"; g.strokeText(name + far, 256, 126); g.fillStyle = colour; g.fillText(name + far, 256, 126);
  if (say) { g.font = '700 46px "Space Grotesk", system-ui, sans-serif'; const w = Math.min(490, g.measureText(say).width + 56); g.fillStyle = "#fffffff0"; g.beginPath(); g.roundRect(256 - w / 2, 6, w, 74, 30); g.fill(); g.fillStyle = "#14161a"; g.fillText(say, 256, 45, 470); }
  t.needsUpdate = true;
}

export class Friends {
  list = new Map<string, Friend>(); onChange: () => void = () => {}; notify: (html: string) => void = () => {};
  /** the oldest player in the room sets the clock and the weather for everyone */
  onClock: (day: number, hour: number, sky: string, swell: number) => void = () => {};
  /** first sight of a friend after following their link */
  onArrive: ((f: Friend) => void) | null = null;
  /** what the games between friends add to every message, and what they read from one */
  extra: () => Record<string, unknown> = () => ({}); onExtra: (m: Record<string, unknown>, f: Friend) => void = () => {};
  /** on a job together, whoever started it sets the clock (their id) */
  boss = "";
  private room: FamilyRoom | null = null; private sendT = 0; private since = Date.now(); private say = ""; private sayN = 0; private clockT = 0; private seenSay = new Map<string, number>(); private leads = new Map<string, number>();
  private id = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); private tmp = new THREE.Vector3(); private E = new THREE.Euler(0, 0, 0, "YXZ");
  constructor(private scene: THREE.Scene) { window.addEventListener("pagehide", () => this.room?.leave()); }
  get code() { return this.room?.code ?? ""; }
  get me() { return this.id; }
  /** tell the others straight away */
  soon() { this.sendT = 0; }
  get direct() { return this.room?.directCount ?? 0; }
  /** the room in the page's address, or the one you were in before a reload */
  static invited() { const q = (new URLSearchParams(location.search).get("room") ?? "").toUpperCase(); if (goodCode(q)) return q; try { const k = sessionStorage.getItem(ROOM_KEY) ?? ""; return goodCode(k) ? k : ""; } catch { return ""; } }
  link() { const l = location, own = /(^|\.)db10\.fun$/.test(l.hostname) || /^(localhost|127\.)/.test(l.hostname) ? l.origin + l.pathname : "https://db10.fun/glr7/"; return `${own}?room=${this.code}`; }
  create() { this.join(newCode()); return this.code; }
  join(code: string) {
    code = code.toUpperCase().trim(); if (!goodCode(code)) return false; if (this.room?.code === code) return true; this.leave();
    const r = this.room = new FamilyRoom(code, { id: this.id, name: myName() || "Friend" }); this.since = Date.now(); this.sendT = 0; try { sessionStorage.setItem(ROOM_KEY, code); } catch { /* private mode */ }
    r.onMsg = (m, id) => this.got(m as unknown as Record<string, unknown>, id); r.onLeave = (id) => this.drop(id, true); r.onJoin = () => { this.sendT = 0; this.onChange(); }; this.onChange(); return true;
  }
  leave() { this.room?.leave(); this.room = null; try { sessionStorage.removeItem(ROOM_KEY); } catch { /* private mode */ } for (const id of [...this.list.keys()]) this.drop(id, false); this.leads.clear(); this.onChange(); }
  rename(n: string) { setMyName(n); if (this.room) this.room.me.name = myName() || "Friend"; }
  speak(i: number) { this.say = SAYINGS[i] ?? ""; this.sayN++; this.sendT = 0; }
  private drop(id: string, tell: boolean) { const f = this.list.get(id); if (!f) return; this.list.delete(id); this.leads.delete(id); this.unveh(f); this.scene.remove(f.root); f.tag.material.map?.dispose(); f.tag.material.dispose(); if (tell) this.notify(`<b>${f.name}</b> left`); this.onChange(); }

  /** a message from somebody else's game: nothing in it is trusted */
  private got(m: Record<string, unknown>, id: string) {
    const x = num(m.x), y = num(m.y, 20000), z = num(m.z), yaw = num(m.r, 1000); if ([x, y, z, yaw].some(Number.isNaN)) return; const name = clean(m.n) || "Friend";
    let f = this.list.get(id);
    if (!f) {
      if (this.list.size >= 3) return; const used = [...this.list.values()].map((q) => q.colour);
      f = { id, name, pos: new THREE.Vector3(x, y, z), to: new THREE.Vector3(x, y, z), vel: new THREE.Vector3(), yaw, toYaw: yaw, q: new THREE.Quaternion(), toQ: new THREE.Quaternion(), v: 0, mode: "foot", who: null, outfit: "", hat: false, root: new THREE.Group(), veh: null, want: "", tag: tagSprite(), said: "", sayT: 0, weapon: "fists", shots: -1, honks: -1, hp: 100, last: performance.now(), fresh: true, roll: 0, colour: COLOURS.find((c) => !used.includes(c)) ?? COLOURS[0] };
      f.root.add(f.tag); this.scene.add(f.root); this.list.set(id, f); this.notify(`<b>${name}</b> is in Lisbon`); this.onChange(); const g = f; if (this.onArrive) { const go = this.onArrive; this.onArrive = null; setTimeout(() => go(g), 50); }
    }
    const now = performance.now(), gap = Math.max(0.05, (now - f.last) / 1000), jump = Math.hypot(x - f.to.x, z - f.to.z); f.last = now;
    if (jump > 160) { f.pos.set(x, y, z); f.vel.set(0, 0, 0); } else f.vel.set((x - f.to.x) / gap, (y - f.to.y) / gap, (z - f.to.z) / gap).clampLength(0, 400);
    f.to.set(x, y, z); f.toYaw = yaw; f.v = Math.min(400, Math.abs(num(m.v, 1000) || 0)); f.mode = /^[a-z]{2,6}$/.test(String(m.m)) ? String(m.m) : "foot"; f.hp = num(m.hp, 200); f.name = name;
    const q = m.q; if (Array.isArray(q) && q.length === 4 && q.every((v) => !Number.isNaN(num(v, 1.01)))) f.toQ.set(q[0], q[1], q[2], q[3]).normalize(); else f.toQ.setFromEuler(this.E.set(0, yaw, 0));
    const k = String(m.k ?? ""), t = String(m.t2 ?? ""), ok = (t === "car" && k in CAR_SPECS) || (t === "craft" && k in CRAFTS) || (t === "jet" && k in PLANES); this.vehicle(f, ok ? `${t}:${k}` : "", ok && t === "car" ? cleanTune(m.tn) : {});
    const o = String(m.o ?? ""); if (o !== f.outfit && ((OUTFITS as readonly string[]).includes(o) || o === "fato")) { f.outfit = o; const w = f; void loadFolk(o).then(() => { if (this.list.get(id) !== w || w.outfit !== o) return; if (w.who) w.root.remove(w.who.root); w.who = new Person(folkLoaded(o) ? o : "bernardo", 1); w.root.add(w.who.root); w.hat = false; w.weapon = ""; }); }
    const g = String(m.w ?? "fists"); if (g in WEAPONS && g !== f.weapon && f.who) { f.weapon = g; f.who.hold(weaponModel(g as WeaponId)); f.who.pose.hold = g === "fists" ? "none" : WEAPONS[g as WeaponId].hold; }
    const s = num(m.sh, 1e9), h = num(m.hk, 1e9); if (f.shots >= 0 && s > f.shots && f.who) { f.who.pose.aiming = true; f.sayT = Math.max(f.sayT, 0); (f.who.pose as { recoil: number }).recoil = 1; const wd = WEAPONS[f.weapon as WeaponId]; if (wd && !wd.melee) sfx.shot(wd.sound ?? "pistol", x, z); } if (!Number.isNaN(s)) f.shots = s;
    if (f.honks >= 0 && h > f.honks) sfx.honk(x, z, 0.9); if (!Number.isNaN(h)) f.honks = h;
    const sn = num(m.sn, 1e6), say = String(m.s ?? ""); if (SAYINGS.includes(say) && sn > (this.seenSay.get(id) ?? 0)) { this.seenSay.set(id, sn); f.said = say; f.sayT = 6; this.notify(`<b>${f.name}</b>: ${say}`); }
    this.onExtra(m, f);
    // clock and weather from whoever has been here longest
    const from = num(m.j, 1e14); if (!Number.isNaN(from)) this.leads.set(id, from);
    if (this.boss ? this.boss === id : [...this.leads].every(([i, j]) => i === id || from <= j) && (from < this.since || (from === this.since && id < this.id))) { const hr = num(m.h, 24), d = num(m.d, 1e5), w = String(m.wx); if (!Number.isNaN(hr) && !Number.isNaN(d) && now - this.clockT > 900 && /^(auto|dry|rain|storm)$/.test(w)) { this.clockT = now; this.onClock(d, hr, w, Math.max(0, Math.min(20, num(m.sw, 20) || 0))); } }
  }
  /** true if somebody else's clock is the one that counts */
  get follows() { return [...this.leads.values()].some((j) => j < this.since); }

  private unveh(f: Friend) { if (!f.veh) return; this.scene.remove(f.veh.root); if (f.veh.body) world.removeRigidBody(f.veh.body); f.veh = null; }
  private vehicle(f: Friend, want: string, tune: Tune) {
    const tk = JSON.stringify(tune); if (f.want === want) { if (f.veh?.t === "car" && f.veh.tune !== tk) { f.veh.tune = tk; dressCar(f.veh.root, f.veh.carro, f.veh.size, tune); } return; }
    f.want = want; this.unveh(f); if (!want) return; const [t, k] = want.split(":");
    const make = () => {
      if (this.list.get(f.id) !== f || f.want !== want) return; const root = new THREE.Group(), v: Veh = { t, k, root, wheels: [], spin: [], size: new THREE.Vector3(2, 1.5, 4), body: null, carro: null, tune: tk };
      if (t === "car") { const out: { carro: CarroModel | null } = { carro: null }, m = buildCarModel(CAR_SPECS[k], undefined, out); root.add(m); v.carro = out.carro; if (v.carro) for (const n of WHEEL_NODES) { const w = m.getObjectByName(n); if (w) v.wheels.push(w); } }
      else if (t === "craft") { const s = CRAFTS[k]; if (s.kind === "bike") { const m = mota(BIKE_PAINT[1]); root.add(m); v.wheels.push(...(m.userData.wheels as THREE.Object3D[])); } else { const m = s.ski ? jetski(1) : instance(s.model); if (m) { if (!s.ski) fitObject(m, s.length, "length"); root.add(m); m.traverse((o) => { if (/^rotor/i.test(o.name)) v.spin.push(o); }); } } }
      else { const s = PLANES[k]; if (s.burner) root.add(fighter(0)); else { const m = instance((s.model ?? (k === "prop" ? "propPlane" : k)) as ModelKey); if (m) { fitObject(m, s.length, "length"); m.rotation.y = s.noseYaw; root.add(m); const p = m.getObjectByName("propeller"); if (p) v.spin.push(p); } } }
      root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh && !(m.material as THREE.Material).transparent) { m.castShadow = true; m.receiveShadow = true; } });
      root.updateMatrixWorld(true); new THREE.Box3().setFromObject(root).getSize(v.size); if (t === "car") dressCar(root, v.carro, v.size, tune);
      const b = v.size, big = t === "jet" ? 0.3 : 0.46; v.body = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(f.pos.x, f.pos.y, f.pos.z));
      world.createCollider(R.ColliderDesc.cuboid(t === "jet" ? b.z * 0.06 : b.x * big, b.y * 0.36, b.z * 0.47).setTranslation(0, b.y * 0.55, 0).setCollisionGroups(groups(G_VEHICLE, G_PLAYER | G_PED | G_VEHICLE)), v.body);
      root.position.copy(f.pos); this.scene.add(root); f.veh = v;
    };
    const c = t === "car" ? CAR_SPECS[k].carro : null; if (c) void loadCarro(c).then(make); else make();
  }

  send(dt: number, get: () => Mine) {
    if (!this.room || (this.sendT -= dt) > 0) return; this.sendT = this.list.size ? 1 / 12 : 0.6; const s = get(), v = s.veh; if (!Number.isFinite(s.x + s.y + s.z)) return;
    this.room.send({ x: r2(s.x), y: r2(s.y), z: r2(s.z), r: r2(s.yaw), v: r2(s.v), m: s.mode, o: s.outfit, hp: Math.round(s.hp), w: s.weapon, sh: s.shots, hk: s.honks, j: this.since, d: s.day, h: r4(s.hour), wx: s.sky, sw: s.swell, ...(v ? { t2: v.t, k: v.k, q: v.q.toArray().map(r4), ...(v.tune ? { tn: v.tune } : {}) } : {}), ...(this.sayN ? { s: this.say, sn: this.sayN } : {}), ...this.extra() });
  }
  blips(): Blip[] { return [...this.list.values()].map((f) => ({ x: f.to.x, z: f.to.z, color: f.colour, shape: "dot" as const, size: 1.1, tag: f.name })); }
  /** a friend's car you could climb into from here */
  lift(x: number, z: number) { for (const f of this.list.values()) if (f.veh && f.mode !== "guest" && (f.veh.t === "car" || (f.veh.t === "craft" && f.veh.k !== "motorbike" && f.veh.k !== "jetski")) && f.v < 6 && Math.hypot(f.pos.x - x, f.pos.z - z) < 4.2 + (f.veh.t === "craft" ? 3 : 0)) return f; return null; }

  update(dt: number, cam: THREE.Camera) {
    const now = performance.now();
    for (const f of this.list.values()) {
      // where they'd be by now, eased, so relays and slow phones still look smooth
      const late = Math.min(0.35, (now - f.last) / 1000), k = f.fresh ? 1 : 1 - Math.exp(-dt * 11); f.fresh = false; this.tmp.copy(f.to).addScaledVector(f.vel, late); if (f.pos.distanceTo(this.tmp) > 60) f.pos.copy(this.tmp); else f.pos.lerp(this.tmp, k); f.yaw = turn(f.yaw, f.toYaw, k); f.q.slerp(f.toQ, k);
      const d = f.pos.distanceTo(cam.position), v = f.veh, shown = d < 1400; f.root.position.copy(f.pos); f.root.visible = shown || d < 6000;
      if (v) {
        v.root.visible = shown; v.root.position.copy(f.pos); v.root.quaternion.copy(f.q); v.body?.setNextKinematicTranslation(f.pos); v.body?.setNextKinematicRotation(f.q); f.roll += f.v * dt / 0.34;
        for (const w of v.wheels) { const u = w.userData as { q1?: THREE.Quaternion }; u.q1 ??= w.quaternion.clone(); w.quaternion.setFromAxisAngle(X, f.roll).multiply(u.q1); } for (const s of v.spin) s.rotation[/tail/i.test(s.name) ? "x" : s.name === "propeller" ? "z" : "y"] += dt * 30;
      }
      const p = f.who, bike = v?.t === "craft" && v.k === "motorbike", ski = v?.t === "craft" && v.k === "jetski", seen = shown && !!p && (!v || bike || ski) && !/^(guest|tram|ride|car|jet|craft)$/.test(bike || ski ? "" : f.mode);
      if (p) {
        p.root.visible = seen;
        if (seen) {
          const o = p.pose; o.recoil = Math.max(0, o.recoil - dt * 8); if (o.recoil <= 0) o.aiming = false; o.stunt = bike ? "moto" : ski ? "ski" : f.mode === "sky" ? "fall" : f.mode === "surf" ? "surf" : null; if (bike !== f.hat) { f.hat = bike; p.wear(bike ? helmet(BIKE_PAINT[1]) : null); }
          if (bike || ski) { p.root.quaternion.copy(f.q); o.drive = Math.min(1, f.v / 40); } else { p.root.quaternion.identity(); p.root.rotation.y = f.yaw; }
          o.limp = f.hp <= 0 ? 1 : 0; p.pivot.rotation.x = f.hp <= 0 ? -1.45 : 0; p.animate(dt, bike || ski ? 0 : f.v); p.detail(d < 60, d < 60);
        }
      }
      const was = f.sayT > 0; f.sayT -= dt; const far = d > 60 ? ` · ${d > 950 ? `${(d / 1000).toFixed(1)} km` : `${Math.round(d / 10) * 10} m`}` : "", key = f.name + far + (f.sayT > 0 ? f.said : ""); f.tag.position.y = (v ? v.size.y : 1.85) + 0.35; void was;
      if (f.tag.userData.key !== key) { f.tag.userData.key = key; writeTag(f.tag, f.name, f.colour, f.sayT > 0 ? f.said : "", far); } f.tag.material.depthTest = d < 80;
    }
  }
}
const X = new THREE.Vector3(1, 0, 0);
