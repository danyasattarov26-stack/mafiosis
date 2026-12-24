// Games between friends in the same room: a race through the streets, Catch, and a shootout. Nobody runs a server, so
// everything travels inside the same small messages as your position and is always the whole story (never "add one"),
// which means a lost message changes nothing. Whoever starts a game decides its route and its clock; each player reports
// their own progress, and the one who is "it" decides who they caught.
import * as THREE from "three";
import { heightAt } from "../world/heightmap";
import * as roads from "../world/roads";
import { nearestNode, route } from "../ui/mapArt";
import { sfx } from "../game/audio";
import type { Friend, Friends } from "./friends";

export type Kind = "race" | "catch" | "shoot";
export const GAMES: Record<Kind, { icon: string; name: string; what: string; len: number }> = {
  race: { icon: "🏁", name: "Race", what: "First through every gate wins", len: 480 },
  catch: { icon: "🏃", name: "Catch", what: "Don't be “it”. Touch someone to pass it on", len: 150 },
  shoot: { icon: "🎯", name: "Shootout", what: "First to 7 wins. You come straight back", len: 240 },
};
const GOAL = 7, WAIT = 25, GATE_R = 9, COLOUR = "#f5b800";
type Pt = [number, number];
export interface GamesDeps {
  scene: THREE.Scene; friends: Friends; pos(): THREE.Vector3; hit(key: string): boolean; touch: boolean;
  /** why you can't play right now, or "" */
  busy(): string; notify(html: string, s?: number): void; big(title: string, sub?: string): void; waypoint(p: { x: number; z: number } | null): void; target(): { x: number; z: number } | null;
  /** puts you on foot at a spot, or at the wheel of your car there */
  place(x: number, z: number, yaw: number, wheel: boolean): void; hold(): void; arm(): void; disarm(): void; hurt(dmg: number, dx: number, dz: number): void; revive(x: number, z: number): void; peace(): void; prize(n: number): void;
}
interface Row { id: string; name: string; colour: string; n: number; f: number; s: number; key: number }
interface Theirs { i: string; n: number; f: number; s: number; at: number; k: Record<string, number> }
const num = (v: unknown, lim: number) => (typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= lim ? v : NaN), isId = (v: unknown): v is string => typeof v === "string" && /^[a-z0-9]{4,24}$/.test(v);
const esc = (s: string) => s.replace(/[&<>"]/g, ""), r1 = (v: number) => Math.round(v * 10) / 10, mmss = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;

export class Games {
  kind: Kind | null = null; onChange: () => void = () => {};
  private i = ""; private host = ""; private t0 = 0; private pts: Pt[] = []; private yaw = 0; private n = 0; private f = 0; private s = 0; private started = false; private over = 0; private said = 99; private deathT = 0; private hostAt = 0; private firstAt = 0; private ended = 0;
  private it = { who: "", n: 0, at: 0 }; private dealt: Record<string, number> = {}; private taken: Record<string, number> = {}; private kills: Record<string, number> = {}; private last = "";
  private theirs = new Map<string, Theirs>(); private offer: { i: string; k: Kind; host: string; t0: number; pts: Pt[]; yaw: number } | null = null; private seen = new Set<string>();
  private box: HTMLElement; private ask: HTMLElement; private html = ""; private beam: THREE.Mesh; private crown: THREE.Mesh; private arch = new THREE.Group(); private t = 0; private was = 0;
  constructor(readonly d: GamesDeps) {
    const ui = document.getElementById("ui")!, el = (c: string) => { const e = document.createElement("div"); e.className = c; ui.append(e); return e; }; this.box = el("mp-board"); this.ask = el("mp-ask");
    for (const e of ["pointerdown", "mousedown", "click", "touchstart"]) this.ask.addEventListener(e, (x) => x.stopPropagation(), { passive: true });
    const glow = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { t: { value: 0 } }, vertexShader: "varying float h; void main(){ h = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }", fragmentShader: "varying float h; uniform float t; void main(){ float a = pow(1.0 - clamp(h, 0.0, 1.0), 1.8) * (0.8 + 0.2 * sin(h * 16.0 - t * 5.0)); gl_FragColor = vec4(vec3(1.0, 0.72, 0.12) * a, a * 0.85); }" });
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 40, 1, true).translate(0, 0.5, 0), glow); this.beam.renderOrder = 5; this.beam.visible = false;
    this.crown = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.55, 4).rotateX(Math.PI), new THREE.MeshBasicMaterial({ color: 0xff3b30, fog: false })); this.crown.visible = false; d.scene.add(this.beam, this.crown, this.arch);
    // the gate itself: a striped arch you can see against any sky, turned to face you
    const mats = [0xffb400, 0x16181d].map((color) => new THREE.MeshBasicMaterial({ color, fog: false })); for (let q = 0; q < 14; q++) { const m = new THREE.Mesh(new THREE.TorusGeometry(5, 0.3, 8, 5, Math.PI / 14), mats[q % 2]); m.rotation.z = (q * Math.PI) / 14; this.arch.add(m); } this.arch.visible = false;
    d.friends.extra = () => this.out(); d.friends.onExtra = (m, f) => this.got(m, f);
  }
  private get now() { return performance.now() / 1000; }
  private get e() { return this.now - this.t0; }
  private get me() { return this.d.friends.me; }
  /** playing right now, after the countdown */
  get live() { return !!this.kind && this.started && !this.over; }
  get shooting() { return this.kind === "shoot" && this.live; }

  // ---- starting and joining
  start(k: Kind): string {
    const F = this.d.friends, busy = this.d.busy(); if (!F.list.size) return "Nobody else is here yet."; if (busy) return busy; if (this.kind) return "Finish this game first.";
    const P = this.d.pos(); let pts: Pt[] = [], yaw = 0;
    if (k === "race") {
      const w = this.d.target(), tries: { x: number; z: number }[] = w && Math.hypot(w.x - P.x, w.z - P.z) > 500 ? [w] : []; for (let q = 0; q < 14; q++) { const a = Math.random() * 6.283, r = 1100 + Math.random() * 900; tries.push({ x: P.x + Math.sin(a) * r, z: P.z + Math.cos(a) * r }); }
      const a = roads.nodes[nearestNode(P.x, P.z)]; if (!a || Math.hypot(a.x - P.x, a.z - P.z) > 400) return "No road near you to start from.";
      for (const g of tries) { const road = roads.nearestRoad(g.x, g.z, 200); if (road.e < 0) continue; pts = this.gates(route(a.x, a.z, road.x, road.z)); if (pts.length >= 5) break; }
      if (pts.length < 5) return "No good road for a race here. Try nearer the city."; yaw = Math.atan2(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]);
    } else pts = [[r1(P.x), r1(P.z)]];
    const i = Math.random().toString(36).slice(2, 10).padEnd(8, "0"); this.seen.add(i); this.enter({ i, k, host: this.me, t0: this.now + WAIT, pts, yaw }); return "";
  }
  /** the start, then a gate every couple of hundred metres, always on the road */
  private gates(path: { x: number; z: number }[]) {
    if (path.length < 2) return []; let len = 0; for (let q = 1; q < path.length; q++) len += Math.hypot(path[q].x - path[q - 1].x, path[q].z - path[q - 1].z); if (len < 500 || len > 9000) return [];
    const n = Math.min(14, Math.max(4, Math.round(len / 210))), step = len / n, out: Pt[] = [[r1(path[0].x), r1(path[0].z)]]; let left = step;
    for (let q = 1; q < path.length; q++) { let a = path[q - 1]; const b = path[q]; for (;;) { const s = Math.hypot(b.x - a.x, b.z - a.z); if (s < left) { left -= s; break; } const k = left / s; a = { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k }; out.push([r1(a.x), r1(a.z)]); left = step; if (out.length > n) return out; } }
    if (out.length <= n) out.push([r1(path[path.length - 1].x), r1(path[path.length - 1].z)]); return out;
  }
  private enter(o: NonNullable<Games["offer"]>) {
    this.offer = null; this.ask.classList.remove("on"); this.kind = o.k; this.i = o.i; this.host = o.host; this.t0 = o.t0; this.pts = o.pts; this.yaw = o.yaw; this.n = 1; this.f = this.s = this.over = this.deathT = this.firstAt = this.ended = 0; this.started = false; this.said = 99; this.hostAt = this.now; this.it = { who: "", n: 0, at: 0 }; this.dealt = {}; this.taken = {}; this.kills = {}; this.last = ""; this.d.peace();
    const ids = [this.me, ...this.d.friends.list.keys()].sort(), slot = Math.max(0, ids.indexOf(this.me)), [x, z] = this.pts[0];
    if (o.k === "race") { const side = slot % 2 ? 1.9 : -1.9, back = 5 + Math.floor(slot / 2) * 7, s = Math.sin(o.yaw), c = Math.cos(o.yaw); this.d.place(x - s * back + c * side, z - c * back - s * side, o.yaw, true); }
    else { const a = slot * 1.571 + 0.6, r = o.k === "shoot" ? 26 : 9; this.d.place(x + Math.sin(a) * r, z + Math.cos(a) * r, a + Math.PI, false); if (o.k === "shoot") this.d.arm(); }
    this.d.notify(`${GAMES[o.k].icon} <b>${GAMES[o.k].name}</b> · ${GAMES[o.k].what}`, 6); this.d.friends.soon(); this.onChange();
  }
  private accept() { const o = this.offer; if (!o) return; const busy = this.d.busy(); if (busy) { this.d.notify(busy); return; } this.enter(o); }
  private decline() { this.offer = null; this.ask.classList.remove("on"); }
  quit(why = "") { if (!this.kind) return; const k = this.kind; this.kind = null; this.i = ""; this.beam.visible = this.arch.visible = this.crown.visible = false; this.html = ""; this.box.classList.remove("on"); if (k === "race") this.d.waypoint(null); if (k === "shoot") this.d.disarm(); if (this.deathT) { this.deathT = 0; this.d.revive(...this.pts[0]); } this.d.big(""); if (why) this.d.notify(why); this.d.friends.soon(); this.onChange(); }

  // ---- what travels
  private out(): Record<string, unknown> {
    if (!this.kind) return {}; const o: Record<string, unknown> = { gp: { i: this.i, n: this.n, f: r1(this.f), s: r1(this.s), k: this.kills } };
    if (this.host === this.me) o.g = { i: this.i, k: this.kind, e: Math.round(this.e * 100) / 100, y: Math.round(this.yaw * 1000) / 1000, p: this.pts, ...(this.over ? { x: 1 } : {}) };
    if (this.kind === "catch" && this.it.n) o.gt = { i: this.i, n: this.it.n, w: this.it.who }; if (this.kind === "shoot") o.gd = { i: this.i, d: this.dealt }; return o;
  }
  /** nothing in here is trusted: it comes from somebody else's game */
  private got(m: Record<string, unknown>, f: Friend) {
    const obj = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : null), g = obj(m.g), gp = obj(m.gp), gt = obj(m.gt), gd = obj(m.gd);
    if (g && isId(g.i) && Object.hasOwn(GAMES, String(g.k))) {
      const k = g.k as Kind, e = num(g.e, 3600), y = num(g.y, 7), p = (Array.isArray(g.p) ? g.p : []).slice(0, 16).map((q) => [num(Array.isArray(q) ? q[0] : NaN, 60000), num(Array.isArray(q) ? q[1] : NaN, 60000)] as Pt);
      if (!Number.isNaN(e + y) && p.length && p.every((q) => !Number.isNaN(q[0] + q[1])) && (k !== "race" || p.length > 2)) {
        const t0 = this.now - e;
        if (g.i === this.i && f.id === this.host) { this.hostAt = this.now; this.t0 = Math.min(this.t0, t0); if (g.x && !this.over) this.finish(); }
        else if (this.offer?.i === g.i) this.offer.t0 = Math.min(this.offer.t0, t0);
        else if (!g.x && !this.kind && !this.seen.has(g.i) && e < (k === "race" ? -1 : GAMES[k].len - 25)) { this.seen.add(g.i); this.offer = { i: g.i, k, host: f.id, t0, pts: p, yaw: y }; this.ask.innerHTML = `<b>${GAMES[k].icon} ${esc(f.name)} wants to play ${GAMES[k].name}</b><span>${GAMES[k].what}</span><div><button data-y>Join${this.d.touch ? "" : " <kbd>J</kbd>"}</button><button data-n>Not now</button></div>`; this.ask.querySelector<HTMLElement>("[data-y]")!.onclick = () => this.accept(); this.ask.querySelector<HTMLElement>("[data-n]")!.onclick = () => this.decline(); this.ask.classList.add("on"); sfx.mission(3); }
      }
    }
    if (gp && isId(gp.i)) { const n = num(gp.n, 99), fin = num(gp.f, 3600), s = num(gp.s, 3600), k: Record<string, number> = {}; for (const [a, v] of Object.entries(obj(gp.k) ?? {}).slice(0, 4)) { const q = num(v, 99); if (isId(a) && q >= 0) k[a] = q; } if (!Number.isNaN(n + fin + s)) this.theirs.set(f.id, { i: gp.i, n, f: Math.max(0, fin), s: Math.max(0, s), at: this.now, k }); } else this.theirs.delete(f.id);
    if (gt && gt.i === this.i && this.kind === "catch" && isId(gt.w)) { const n = num(gt.n, 9999); if (n > this.it.n) this.tagged(gt.w, n); }
    if (gd && gd.i === this.i && this.kind === "shoot") { const v = num(obj(gd.d)?.[this.me], 1e6); if (!Number.isNaN(v)) { const was = this.taken[f.id] ?? 0; if (v > was) { this.taken[f.id] = v; if (this.shooting && !this.deathT) { this.last = f.id; const P = this.d.pos(), dx = P.x - f.pos.x, dz = P.z - f.pos.z, l = Math.hypot(dx, dz) || 1; this.d.hurt(Math.min(150, v - was), dx / l, dz / l); } } } }
  }
  private playing(id: string) { const q = this.theirs.get(id); return !!q && q.i === this.i && this.d.friends.list.has(id); }

  // ---- Catch
  private tagged(who: string, n: number) { this.it = { who, n, at: this.now }; const mine = who === this.me; if (mine) { this.d.big("YOU'RE IT!", "Touch somebody"); this.ended = this.now + 1.8; sfx.mission(2); } else { sfx.mission(3); this.d.notify(`<b>${esc(this.d.friends.list.get(who)?.name ?? "Somebody")}</b> is it. Run!`); } }
  // ---- Shootout
  /** friends you can hit */
  people(x: number, z: number, r: number) {
    if (!this.shooting) return []; const out = []; for (const f of this.d.friends.list.values()) if (this.playing(f.id) && f.hp > 0 && !f.veh && Math.hypot(f.pos.x - x, f.pos.z - z) < r) out.push({ x: f.pos.x, y: f.pos.y, z: f.pos.z, h: 1.78, hurt: (dmg: number) => { this.dealt[f.id] = Math.round((this.dealt[f.id] ?? 0) + dmg); this.d.friends.soon(); } }); return out;
  }
  /** your health ran out: in a shootout that's a point for them and no hospital. True if the game deals with it */
  died() { if (this.deathT) return true; if (!this.shooting) return false; this.deathT = this.now + 2.6; if (this.last) this.kills[this.last] = (this.kills[this.last] ?? 0) + 1; else this.kills[this.me] = (this.kills[this.me] ?? 0) + 1; const who = this.d.friends.list.get(this.last)?.name; this.d.big("DOWN!", who ? `${esc(who)} got you` : "That one was your own fault"); this.last = ""; this.d.friends.soon(); return true; }
  /** lying there, about to come back */
  get down() { return this.deathT > 0; }
  private points(id: string) { let n = id === this.me ? 0 : this.kills[id] ?? 0; for (const [o, q] of this.theirs) if (q.i === this.i && o !== id) n += q.k[id] ?? 0; return n; }

  // ---- the table
  rows(): Row[] {
    const P = this.d.pos(), last = this.pts.length - 1, away = (n: number, x: number, z: number) => { const g = this.pts[Math.min(n, last)]; return Math.min(990, Math.hypot(g[0] - x, g[1] - z)); };
    const all = [{ id: this.me, name: "You", colour: "#fff", n: this.n, f: this.f, s: this.s, x: P.x, z: P.z }, ...[...this.d.friends.list.values()].filter((f) => this.playing(f.id)).map((f) => { const q = this.theirs.get(f.id)!; return { id: f.id, name: f.name, colour: f.colour, n: q.n, f: q.f, s: q.s, x: f.to.x, z: f.to.z }; })];
    return all.map((r) => { const s = this.kind === "shoot" ? this.points(r.id) : r.s; return { ...r, s, key: this.kind === "race" ? (r.f ? r.f - 1e6 : away(r.n, r.x, r.z) - r.n * 1000) : this.kind === "shoot" ? -s : s }; }).sort((a, b) => a.key - b.key || (a.id < b.id ? -1 : 1));
  }
  private finish() {
    if (this.over || !this.kind) return; this.over = this.now + 9; const R = this.rows(), won = R[0]?.id === this.me && (this.kind !== "race" || this.f > 0), tie = R.length > 1 && this.kind !== "race" && Math.abs(R[0].s - R[1].s) < 0.05, at = R.findIndex((r) => r.id === this.me) + 1;
    this.beam.visible = this.arch.visible = this.crown.visible = false; if (this.deathT) { this.deathT = 0; this.d.revive(...this.pts[0]); } if (R.length < 2) { this.d.big("GAME OVER", "Everyone else left"); return; }
    this.d.big(tie ? "A DRAW" : won ? "YOU WIN!" : `${["1ST", "2ND", "3RD", "4TH"][at - 1] ?? ""} PLACE`, won && !tie ? "+ €250" : `${esc(R[0].name)} wins`); sfx.mission(won ? 1 : 2); if (won && !tie) this.d.prize(250); this.d.friends.soon();
  }

  update(dt: number) {
    this.t += dt; const now = this.now, F = this.d.friends, real = Math.min(1, now - this.was); this.was = now;
    if (this.offer) { const left = this.offer.t0 - now; if ((this.offer.k === "race" && left < 0) || !F.list.has(this.offer.host) || this.kind) this.decline(); else if (this.d.hit("KeyJ")) this.accept(); }
    if (!this.kind) return; const e = this.e, P = this.d.pos(), hosting = this.host === this.me, last = this.pts.length - 1;
    if (!F.code) { this.quit(); return; }
    // the one who started it went away: the game goes with them
    if (!hosting && !this.over && now - this.hostAt > 10) { this.quit("The game ended: whoever started it has left"); return; }
    if (this.over) { if (now > this.over) { this.quit(); return; } }
    else if (!this.started) {
      const n = Math.ceil(-e); if (this.kind === "race") this.d.hold();
      // everybody is in: no need to wait
      if (hosting && e < -5.5 && F.list.size && [...F.list.keys()].every((id) => this.playing(id))) { this.t0 = now + 5; F.soon(); }
      if (e >= 0) { const alone = ![...F.list.keys()].some((id) => this.playing(id)); if (hosting && alone) { this.quit("Nobody joined this time"); return; } this.started = true; this.d.peace(); this.d.big("GO!"); this.ended = now + 1.2; sfx.mission(1); if (hosting && this.kind === "catch") { const all = [this.me, ...[...F.list.keys()].filter((id) => this.playing(id))]; this.tagged(all[Math.floor(Math.random() * all.length)], 1); F.soon(); } }
      else if (n !== this.said) { this.said = n; this.d.big(n > 5 ? "GET READY" : String(n), n > 5 ? `Starting in ${n}` : GAMES[this.kind].what); if (n <= 5) sfx.mission(3); }
    } else {
      if (this.ended && now > this.ended && !this.deathT) { this.ended = 0; this.d.big(""); }
      if (this.kind === "race" && !this.f) {
        const g = this.pts[this.n]; if (Math.hypot(P.x - g[0], P.z - g[1]) < GATE_R + 1.5) { if (this.n >= last) { this.f = Math.max(0.1, e); this.n = last + 1; this.d.waypoint(null); this.d.big("FINISHED", mmss(this.f)); this.ended = now + 3; sfx.mission(1); } else { this.n++; sfx.mission(3); } F.soon(); }
      }
      if (this.kind === "catch" && this.it.who === this.me) { this.s += real; if (now - this.it.at > 2.5) for (const f of F.list.values()) if (this.playing(f.id) && Math.abs(f.pos.y - P.y) < 3 && Math.hypot(f.pos.x - P.x, f.pos.z - P.z) < (f.veh ? 4.6 : 1.9)) { this.tagged(f.id, this.it.n + 1); F.soon(); break; } }
      // whoever is "it" left: whoever started the game picks again
      if (this.kind === "catch" && hosting && this.it.who !== this.me && !F.list.has(this.it.who)) { this.tagged(this.me, this.it.n + 1); F.soon(); }
      if (this.deathT && now > this.deathT) { this.deathT = 0; const a = Math.random() * 6.283, r = 22 + Math.random() * 26; this.d.big(""); this.d.revive(this.pts[0][0] + Math.sin(a) * r, this.pts[0][1] + Math.cos(a) * r); }
      if (hosting) { const R = this.rows(); if (this.kind === "race") { if (!this.firstAt && R.some((r) => r.f)) this.firstAt = now; if (R.every((r) => r.f) || (this.firstAt && now - this.firstAt > 60) || e > GAMES.race.len) this.finish(); } else if (e > GAMES[this.kind].len || (this.kind === "shoot" && R[0].s >= GOAL)) this.finish(); if (R.length < 2 && !this.over) this.finish(); }
    }
    // whoever started it is away (a hidden tab stands still): everybody's own clock ends it too
    if (!hosting && this.started && !this.over && e > GAMES[this.kind].len + 6) this.finish();
    // the next gate, and the arrow over whoever is "it"
    const g = this.kind === "race" && !this.over && this.n <= last ? this.pts[this.n] : null; this.beam.visible = this.arch.visible = !!g;
    if (g) { this.arch.position.set(g[0], Math.max(0, heightAt(g[0], g[1])) - 0.2, g[1]); this.arch.rotation.y = Math.atan2(P.x - g[0], P.z - g[1]); this.arch.scale.setScalar(this.n === last ? 1.35 : 1); this.beam.position.set(g[0], Math.max(0, heightAt(g[0], g[1])) - 1, g[1]); this.beam.scale.set(GATE_R, this.n === last ? 26 : 14, GATE_R); (this.beam.material as THREE.ShaderMaterial).uniforms.t.value = this.t; this.d.waypoint({ x: g[0], z: g[1] }); }
    const it = this.kind === "catch" && this.live ? F.list.get(this.it.who) : null; this.crown.visible = !!it; if (it) { this.crown.position.set(it.pos.x, it.pos.y + (it.veh ? it.veh.size.y : 1.85) + 1.1 + Math.sin(this.t * 5) * 0.12, it.pos.z); this.crown.rotation.y = this.t * 3; }
    const left = this.kind === "race" ? Math.max(0, this.f || e) : Math.max(0, GAMES[this.kind].len - e), K = this.kind;
    const h = `<header>${GAMES[K].icon} ${GAMES[K].name}<b>${this.started ? mmss(left) : "…"}</b></header>${this.rows().map((r, q) => `<div${r.id === this.me ? ' class="me"' : ""}><i style="background:${r.id === this.me ? COLOUR : r.colour}">${q + 1}</i><span>${esc(r.name)}${K === "catch" && r.id === this.it.who ? " 🔴" : ""}</span><em>${K === "race" ? (r.f ? mmss(r.f) : `${Math.min(r.n - 1, last)}/${last}`) : K === "catch" ? `${Math.floor(r.s)} s` : r.s}</em></div>`).join("")}<small>${K === "catch" ? "Least time as “it” wins" : K === "shoot" ? `First to ${GOAL}` : "Leave: phone, Friends"}</small>`;
    if (h !== this.html) { this.html = h; this.box.innerHTML = h; this.box.classList.add("on"); }
  }
}
