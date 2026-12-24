// Doing a heist together. Whoever takes the job runs it (steps, guards, alarm, bag, pay); friends who join follow it in
// their own game and send back what they did. Like everything between friends, each message is the whole story so far, so
// a lost one changes nothing. Each of you has your own police; they are drawn for the others, who can shoot back at them.
import * as THREE from "three";
import type RAPIER from "@dimforge/rapier3d-compat";
import { R, world, groups, G_PED, G_PLAYER, G_VEHICLE } from "../core/physics";
import { groundAt as heightAt } from "../world/passeio";
import { COPS, folkLoaded, Person } from "../game/folk";
import { weaponModel, type Shootable } from "../game/weapons";
import { buildCarModel, CAR_SPECS } from "../vehicles/car";
import { loadCarro } from "../vehicles/carros";
import { sfx, Siren } from "../game/audio";
import type { Heist, Mate } from "../game/heist";
import { Missions } from "../game/missions";
import type { Police } from "../game/police";
import type { Friend, Friends } from "./friends";

export interface CrewDeps {
  scene: THREE.Scene; friends: Friends; police: Police; heist: Heist; missions(): Missions; touch: boolean; inside(): boolean; pos(): THREE.Vector3; health(): number;
  /** the friend you are riding with, if any */
  riding(): string; onFoot(): boolean; hit(key: string): boolean; held(): boolean;
  /** why you can't join right now, or "" */
  busy(): string; notify(html: string, s?: number): void; big(title: string, sub?: string): void;
  place(x: number, z: number, yaw: number): void; fall(): void; up(hp: number): void; grip(): void;
}
interface Job { i: string; id: string; st: number; x: number; z: number; yaw: number; on: boolean; key: string; at: number }
interface Theirs { i: string; s: number; in: boolean; rv: Record<string, number>; at: number }
interface Ghost { p: Person; x: number; z: number; tx: number; tz: number; yaw: number; dead: boolean; aim: boolean; dn: number; at: number; s: Shootable }
interface Patrol { root: THREE.Group; body: RAPIER.RigidBody; p: THREE.Vector3; q: THREE.Quaternion; at: number; siren: Siren; fresh: boolean }
const num = (v: unknown, lim: number) => (typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= lim ? v : NaN), obj = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : null), arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []), isId = (v: unknown): v is string => typeof v === "string" && /^[a-z0-9]{4,24}$/.test(v);
const esc = (s: string) => s.replace(/[&<>"]/g, ""), NEAR = 70, BLEED = 35, HELP = 2.6;

export class Crew {
  onChange: () => void = () => {};
  /** the heist I'm on: mine to run, or a friend's */
  private i = ""; private host = ""; private jobs = new Map<string, Job>(); private theirs = new Map<string, Theirs>(); private seen = new Set<string>(); private asked: string | null = null;
  private ended: { i: string; ok: boolean; pay: number; at: number } | null = null; private hostAt = 0; private went = false; private downT = 0; private gone = false;
  private helped: Record<string, number> = {}; private heard: Record<string, number> = {}; private dealt: Record<string, number> = {}; private took: Record<string, number> = {}; private helpT = 0; private bigN = -1; private was = 0;
  private ghosts = new Map<string, Ghost>(); private cars = new Map<string, Patrol>(); private ask: HTMLElement; private box: HTMLElement; private help: HTMLElement; private html = "";
  constructor(private d: CrewDeps) {
    const ui = document.getElementById("ui")!, el = (c: string) => { const e = document.createElement("div"); e.className = c; ui.append(e); return e; }; this.ask = el("mp-ask"); this.box = el("mp-board crew"); this.help = el("ht-hud");
    for (const e of ["pointerdown", "mousedown", "click", "touchstart"]) this.ask.addEventListener(e, (x) => x.stopPropagation(), { passive: true });
    const F = d.friends, out = F.extra, got = F.onExtra; F.extra = () => ({ ...out(), ...this.out() }); F.onExtra = (m, f) => { got(m, f); this.got(m, f); };
  }
  private get now() { return performance.now() / 1000; }
  private get me() { return this.d.friends.me; }
  /** following a friend's heist */
  get joined() { return !!this.i && this.host !== this.me; }
  get down() { return this.downT > 0; }
  private mate(id: string) { return !!this.i && this.theirs.get(id)?.i === this.i && this.d.friends.list.has(id); }
  private get with() { return [...this.d.friends.list.values()].filter((f) => this.mate(f.id)); }
  /** heists friends are on that you could still join */
  get open() { return this.i ? [] : [...this.jobs].filter(([id, j]) => this.d.friends.list.has(id) && this.now - j.at < 5).map(([id, j]) => ({ id, name: this.d.friends.list.get(id)!.name, what: Missions.heist(j.id, j.st)?.name.replace("Heist: ", "") ?? "" })); }

  // ---- for the job itself
  size() { return this.i ? 1 + this.with.length : 1; }
  hot() { return esc(this.with.find((f) => (this.theirs.get(f.id)?.s ?? 0) > 0)?.name ?? ""); }
  end(ok: boolean, pay: number) { if (!this.i || this.host !== this.me) return; this.ended = { i: this.i, ok, pay, at: this.now }; this.drop(); }
  /** friends in the same building */
  mates(): Mate[] { return this.with.filter((f) => this.theirs.get(f.id)!.in).map((f) => ({ id: f.id, x: f.pos.x, z: f.pos.z, speed: f.v, alive: f.hp > 0 })); }

  // ---- joining and leaving
  join(id: string): string {
    const j = this.jobs.get(id), f = this.d.friends.list.get(id), busy = this.d.busy(); if (!j || !f || this.i) return "That one is over."; if (busy) return busy;
    this.asked = null; this.ask.classList.remove("on"); this.i = j.i; this.host = id; this.hostAt = this.now; this.went = false; this.gone = false; this.d.friends.boss = id; this.reset();
    const P = this.d.pos(), x = j.key ? j.x : f.to.x, z = j.key ? j.z : f.to.z; if (Math.hypot(x - P.x, z - P.z) > NEAR * 0.8) this.d.place(x + 2.5, z + 1.5, j.yaw);
    this.d.notify(`You're in. The money is split between everybody on the job`, 6); this.d.friends.soon(); this.onChange(); this.lead(j, f); return "";
  }
  private reset() { this.helped = {}; this.heard = {}; this.dealt = {}; this.took = {}; }
  private drop() { this.i = ""; this.host = ""; this.d.friends.boss = ""; this.box.classList.remove("on"); this.help.classList.remove("on"); this.html = ""; if (this.downT) { this.downT = 0; this.d.big(""); this.d.up(40); } this.d.police.share = 1; this.d.police.idle = false; this.d.friends.soon(); this.onChange(); }
  /** walk away from a friend's heist */
  quit(why = "", end: "pass" | "fail" | "" = "", pay = 0) { if (!this.joined) return; this.d.missions().unfollow(end, pay); if (this.d.heist.on && this.d.heist.role === "mate") this.d.heist.expel(); this.drop(); if (why) this.d.notify(why, 5); }
  private lead(j: Job, f: Friend) { const m = Missions.heist(j.id, j.st); if (!m) return; const wait = j.key && !this.d.heist.on ? (this.went ? `<b>${esc(f.name)}</b> is still inside. Wait by the door` : `<b>${esc(f.name)}</b> is inside. Get to the <b>door</b>`) : ""; this.d.missions().follow(m, j.st, j.x, j.z, j.on || !!wait, esc(f.name), wait); }

  // ---- knocked down with somebody left to help you up
  /** your health ran out. True if you're waiting for a friend instead of an ambulance */
  died() {
    if (this.downT) return true; if (this.gone || !this.with.some((f) => f.hp > 0)) { this.gone = false; if (this.joined) this.quit(); return false; }
    this.downT = this.now + BLEED; this.bigN = -1; this.d.fall(); sfx.mission(2); this.d.friends.soon(); return true;
  }

  // ---- what travels
  private out(): Record<string, unknown> {
    const o: Record<string, unknown> = {}, M = this.d.missions?.()?.shared, H = this.d.heist;
    if (this.ended && this.now - this.ended.at < 12) o.he = { i: this.ended.i, o: this.ended.ok ? 1 : 0, p: this.ended.pay };
    if (!this.i) return o; const T = this.d.police.tell();
    o.hc = { i: this.i, s: this.d.police.stars, in: H.on && this.d.inside() ? 1 : 0, rv: this.helped, gd: this.dealt, ...(T.c.length || T.u.length ? { pc: T.c, pu: T.u } : {}) };
    if (this.host === this.me && M) o.hh = { i: this.i, id: M.id, st: M.step, x: Math.round(M.x * 10) / 10, z: Math.round(M.z * 10) / 10, y: Math.round(M.yaw * 100) / 100, on: M.on ? 1 : 0, k: M.key, ...(H.on && H.role === "host" ? { r: H.hostState() } : {}) };
    if (this.joined && H.on && H.role === "mate") o.hj = H.mateState(); return o;
  }
  /** nothing in here is trusted: it comes from somebody else's game */
  private got(m: Record<string, unknown>, f: Friend) {
    const hh = obj(m.hh), he = obj(m.he), hc = obj(m.hc), hj = obj(m.hj);
    if (hc && isId(hc.i)) { const rv: Record<string, number> = {}; for (const [k, v] of Object.entries(obj(hc.rv) ?? {}).slice(0, 4)) { const n = num(v, 999); if (isId(k) && n > 0) rv[k] = n; } this.theirs.set(f.id, { i: hc.i, s: Math.max(0, num(hc.s, 5) || 0), in: hc.in === 1, rv, at: this.now }); } else this.theirs.delete(f.id);
    if (hh && isId(hh.i) && Missions.heist(hh.id, hh.st)) {
      const x = num(hh.x, 60000), z = num(hh.z, 60000), yaw = num(hh.y, 100); if (!Number.isNaN(x + z + yaw)) {
        const j: Job = { i: hh.i, id: hh.id as string, st: hh.st as number, x, z, yaw, on: hh.on === 1, key: /^(jewel|museum|bank)$/.test(String(hh.k)) ? String(hh.k) : "", at: this.now }; const isNew = !this.jobs.has(f.id) || this.jobs.get(f.id)!.i !== j.i; this.jobs.set(f.id, j); if (isNew) this.onChange();
        if (this.i === j.i && this.host === f.id) { this.hostAt = this.now; this.lead(j, f); const H = this.d.heist; if (j.key && H.on && H.role === "mate") { const r = obj(hh.r); if (r) H.fromHost(r, this.me); } }
        else if (!this.i && !this.asked && !this.seen.has(j.i) && !this.d.missions().shared) { this.seen.add(j.i); this.invite(f, j); }
      }
    } else if (this.jobs.has(f.id)) { this.jobs.delete(f.id); this.onChange(); }
    if (he && he.i === this.i && this.host === f.id) { const p = Math.max(0, num(he.p, 60000) || 0); this.quit("", he.o === 1 ? "pass" : "fail", Math.round(p)); return; }
    if (!this.mate(f.id)) return; if (this.host === this.me && hj) this.d.heist.fromMate(hj, f.id, esc(f.name));
    const n = this.theirs.get(f.id)!.rv[this.me] ?? 0; if (n > (this.heard[f.id] ?? 0)) { this.heard[f.id] = n; if (this.downT) { this.downT = 0; this.d.big(""); this.d.up(55); this.d.notify(`<b>${esc(f.name)}</b> got you back up`, 4); sfx.mission(3); } }
    this.officers(f, hc!);
  }
  private invite(f: Friend, j: Job) {
    const m = Missions.heist(j.id, j.st)!; this.asked = f.id; this.ask.innerHTML = `<b>💎 ${esc(f.name)} is starting a heist</b><span>${m.name.replace("Heist: ", "")} · €${m.pay.toLocaleString("en")} or so, split between you</span><div><button data-y>Join${this.d.touch ? "" : " <kbd>J</kbd>"}</button><button data-n>Not now</button></div>`;
    this.ask.querySelector<HTMLElement>("[data-y]")!.onclick = () => this.yes(); this.ask.querySelector<HTMLElement>("[data-n]")!.onclick = () => { this.asked = null; this.ask.classList.remove("on"); this.d.notify("You can still join from your phone, under <b>Friends</b>", 5); }; this.ask.classList.add("on"); sfx.mission(3);
  }
  private yes() { if (!this.asked) return; const no = this.join(this.asked); if (no) this.d.notify(no); }

  // ---- a friend's police, drawn here
  private officers(f: Friend, hc: Record<string, unknown>) {
    const now = this.now; for (const v of arr(hc.pc).slice(0, 12)) {
      const q = arr(v).map((x) => num(x, 60000)); if (q.length < 5 || q.some(Number.isNaN)) continue; const k = `${f.id}:${q[0]}`; let g = this.ghosts.get(k);
      if (!g) { const keys = COPS.filter((c) => folkLoaded(c)); if (!keys.length || q[4] === 2) continue; const p = new Person(keys[Math.abs(q[0]) % keys.length], 1); p.pose.hold = "pistol"; p.hold(weaponModel("pistol")); this.d.scene.add(p.root); const n: Ghost = g = { p, x: q[1], z: q[2], tx: q[1], tz: q[2], yaw: q[3], dead: false, aim: false, dn: 0, at: now, s: null! };
        g.s = { get x() { return n.x; }, get y() { return n.p.root.position.y; }, get z() { return n.z; }, h: 1.78, hurt: (dmg, _d, _a, head, melee) => { this.dealt[k] = Math.round((this.dealt[k] ?? 0) + (head ? dmg * 1.5 : dmg)); this.d.police.crime(melee ? "assault" : "copHurt", n.x, n.z); this.d.friends.soon(); } }; this.ghosts.set(k, g); }
      g.tx = q[1]; g.tz = q[2]; g.yaw = q[3]; g.aim = q[4] === 1; if (q[4] === 2 && !g.dead) { g.dead = true; g.p.hold(null); } g.at = now;
    }
    for (const v of arr(hc.pu).slice(0, 4)) {
      const q = arr(v).map((x) => num(x, 60000)); if (q.length < 8 || q.some(Number.isNaN)) continue; const k = `${f.id}:${q[0]}`; let c = this.cars.get(k); const l = Math.hypot(q[4], q[5], q[6], q[7]); if (l < 0.5) continue;
      if (!c) { const s = CAR_SPECS.police, root = new THREE.Group(), body = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(q[1], q[2], q[3])); world.createCollider(R.ColliderDesc.cuboid(0.85, 0.5, 2.05).setTranslation(0, 0.75, 0).setCollisionGroups(groups(G_VEHICLE, G_PLAYER | G_PED | G_VEHICLE)), body); this.d.scene.add(root); const n: Patrol = c = { root, body, p: new THREE.Vector3(q[1], q[2], q[3]), q: new THREE.Quaternion(), at: now, siren: new Siren(), fresh: true }; this.cars.set(k, c); const make = () => { if (this.cars.get(k) === n) n.root.add(buildCarModel(s, undefined, { carro: null })); }; if (s.carro) void loadCarro(s.carro).then(make); else make(); }
      c.p.set(q[1], q[2], q[3]); c.q.set(q[4] / l, q[5] / l, q[6] / l, q[7] / l); c.at = now;
    }
    // what they shot at of mine
    const mine = `${this.me}:`; for (const [k, v] of Object.entries(obj(hc.gd) ?? {}).slice(0, 80)) { if (!k.startsWith(mine)) continue; const n = num(v, 1e6), id = num(Number(k.slice(mine.length)), 1e6), key = `${f.id}>${k}`, was = this.took[key] ?? 0; if (n > was && !Number.isNaN(id)) { this.took[key] = n; this.d.police.wound(id, n - was, 0, 1); } }
  }
  people(x: number, z: number, r: number) { const out: Shootable[] = []; for (const g of this.ghosts.values()) if (!g.dead && Math.hypot(g.x - x, g.z - z) < r) out.push(g.s); return out; }
  blips() { return [...[...this.ghosts.values()].filter((g) => !g.dead).map((g) => ({ x: g.x, z: g.z })), ...[...this.cars.values()].map((c) => ({ x: c.root.position.x, z: c.root.position.z }))]; }
  private draw(dt: number) {
    const now = this.now, k = 1 - Math.exp(-dt * 9);
    for (const [id, g] of this.ghosts) {
      if (now - g.at > (g.dead ? 4 : 2.5)) { this.d.scene.remove(g.p.root); this.ghosts.delete(id); continue; } const ox = g.x, oz = g.z; if (Math.hypot(g.tx - g.x, g.tz - g.z) > 12) { g.x = g.tx; g.z = g.tz; } else { g.x += (g.tx - g.x) * k; g.z += (g.tz - g.z) * k; } const v = dt > 0 ? Math.min(7, Math.hypot(g.x - ox, g.z - oz) / dt) : 0;
      g.dn += ((g.dead ? 1 : 0) - g.dn) * k; g.p.pivot.rotation.x = g.dn * -Math.PI / 2; g.p.pivot.position.y = g.dn * 0.18; g.p.pose.aiming = g.aim && !g.dead; g.p.root.position.set(g.x, heightAt(g.x, g.z), g.z); const b = g.yaw - g.p.root.rotation.y; g.p.root.rotation.y += Math.atan2(Math.sin(b), Math.cos(b)) * k; g.p.animate(dt, g.dead || v < 0.2 ? 0 : v);
    }
    for (const [id, c] of this.cars) {
      if (now - c.at > 2.5) { this.d.scene.remove(c.root); world.removeRigidBody(c.body); c.siren.set(false); this.cars.delete(id); continue; }
      if (c.fresh || c.root.position.distanceTo(c.p) > 40) { c.root.position.copy(c.p); c.root.quaternion.copy(c.q); c.fresh = false; } else { c.root.position.lerp(c.p, k); c.root.quaternion.slerp(c.q, k); } c.body.setNextKinematicTranslation(c.root.position); c.body.setNextKinematicRotation(c.root.quaternion); c.siren.set(true, c.root.position.x, c.root.position.z);
    }
  }

  update(dt: number) {
    const now = this.now, F = this.d.friends, M = this.d.missions(), H = this.d.heist, P = this.d.police, real = Math.min(0.5, now - this.was); this.was = now; this.draw(dt);
    // the job I took: open to everybody in the room
    if (!this.i && M.shared && F.list.size) { this.i = Math.random().toString(36).slice(2, 10).padEnd(8, "0"); this.host = this.me; this.reset(); F.boss = this.me; F.soon(); }
    if (this.i && this.host === this.me && !M.shared) { this.end(false, 0); return; }
    if (this.asked && (this.i || !this.jobs.has(this.asked) || !F.list.has(this.asked))) { this.asked = null; this.ask.classList.remove("on"); } else if (this.asked && this.d.hit("KeyJ")) this.yes();
    if (!this.i) return;
    if (this.joined) {
      const j = this.jobs.get(this.host); /* a slow computer can go quiet for a while: give it time to come back */ if (now - this.hostAt > (F.code ? 30 : 0)) { this.quit("The heist is off: whoever started it has left", "fail"); return; }
      if (H.on && H.role === "mate" && H.out) this.went = true;
      if (j && j.i === this.i) {
        if (!j.key) { this.went = false; if (H.on && H.role === "mate") { H.expel(); if (this.downT) { this.downT = 0; this.d.big(""); this.d.up(40); } } }
        else if (!H.on && !this.went && !this.downT && !this.d.inside() && !this.d.busy()) { const p = this.d.pos(); if (Math.hypot(p.x - j.x, p.z - j.z) < NEAR) { if (!this.d.onFoot()) this.d.place(j.x, j.z, j.yaw); H.enter(j.key, { x: j.x, z: j.z, yaw: j.yaw }, "mate"); F.soon(); } }
      }
    } else if (H.on && H.role === "solo" && this.with.length) H.together();
    const W = this.with, me = this.d.pos();
    // their police and mine
    const ride = this.d.riding(); P.idle = !!ride && this.mate(ride); if (P.idle) { const s = this.theirs.get(ride)!.s; P.heat = s ? s + 0.05 : 0; }
    P.share = 1 + W.filter((f) => f.mode !== "guest" && !this.theirs.get(f.id)!.in && f.hp > 0 && Math.hypot(f.pos.x - me.x, f.pos.z - me.z) < 130).length;
    // helping somebody up, or waiting for it
    const lost = !this.downT && this.d.health() > 0 && this.d.onFoot() ? W.find((f) => f.hp <= 0 && !f.veh && Math.hypot(f.pos.x - me.x, f.pos.z - me.z) < 2.1 && Math.abs(f.pos.y - me.y) < 3) : undefined; H.hands = !!lost || !!this.downT;
    if (lost) { this.d.grip(); this.helpT = this.d.held() ? this.helpT + real : Math.max(0, this.helpT - real * 2); const h = `<p>Hold <kbd>F</kbd> Help <b>${esc(lost.name)}</b> up</p><div class="ht-bar"><i style="width:${Math.min(1, this.helpT / HELP) * 100}%"></i></div>`; if (this.help.innerHTML !== h) this.help.innerHTML = h; this.help.classList.add("on"); if (this.helpT > HELP) { this.helpT = -1.5; this.helped[lost.id] = (this.helped[lost.id] ?? 0) + 1; F.soon(); } } else { this.helpT = 0; this.help.classList.remove("on"); }
    if (this.downT) { const s = Math.ceil(this.downT - now); if (s <= 0 || !W.some((f) => f.hp > 0)) { this.downT = 0; this.gone = true; this.d.big(""); return; } if (s !== this.bigN) { this.bigN = s; this.d.big("DOWN!", `A friend can help you up · ${s} s`); } }
    // who's on the job
    if (!W.length) { this.box.classList.remove("on"); this.html = ""; return; }
    const row = (n: string, c: string, hp: number, s: number, down: boolean) => `<div><i style="background:${c}">${down ? "!" : "✓"}</i><span>${n}</span><em>${down ? "DOWN" : s ? "★".repeat(s) : `${Math.round(hp)} ♥`}</em></div>`;
    const h = `<header>💎 Heist<b>${W.length + 1}</b></header>${row("You", "#f5b800", this.d.health(), P.stars, this.down)}${W.map((f) => row(esc(f.name), f.colour, f.hp, this.theirs.get(f.id)!.s, f.hp <= 0)).join("")}<small>Split ${W.length + 1} ways</small>`; if (h !== this.html) { this.html = h; this.box.innerHTML = h; this.box.classList.add("on"); }
  }
}
