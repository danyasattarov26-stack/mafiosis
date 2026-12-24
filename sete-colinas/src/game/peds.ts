// Pedestrians: Lisbon's people walking the pavements, pausing at corners, cowering from guns, fleeing
// from trouble, and falling when hit. Each is a Polyfork character on the procedural rig (folk.ts).
import { ruin, swept } from "../world/ruin";
import { tsunami } from "../world/sea";
import * as THREE from "three";
import { inView } from "../core/view";
import { edges, nodes, RoadEdge } from "../world/roads";
import { WORLD_X0, WORLD_Z0 } from "../config";
import { sfx } from "./audio";
import { groundAt as heightAt } from "../world/passeio";
import { landDistance, districtAt, inAirfield, groundAt } from "../world/layout";
import { G } from "../world/data";
import { occAt } from "../world/cityGen";
import { damp } from "../core/math";
import { CIVILIANS, COPS, Person, folkLoaded } from "./folk";
import { Ragdoll } from "./ragdoll";
import type { Post } from "../world/rua";
import { preset } from "../core/settings";
import { ATTRACTIONS, WONDERLAND } from "../world/wonderland";

export const PED_KEYS = CIVILIANS;

export interface Ped {
  person: Person; root: THREE.Group; pivot: THREE.Group;
  e: RoadEdge; from: number; to: number; t: number; side: number; speed: number;
  x: number; y: number; z: number; yaw: number; pause: number; down: number; flee: number; alive: boolean;
  health: number; dead: boolean; deadT: number; cower: number; height: number;
  /** strolling in a park or square instead of walking a street: heading for (tx, tz) */
  wander: boolean; tx: number; tz: number;
  /** a limp body: thrown, falling, lying, or getting back up */
  rag: Ragdoll | null;
  /** got out of a car after a crash: glaring at (x,z) for a while, then off to the nearest pavement */
  angry?: { x: number; z: number; t: number } | null; join?: RoadEdge | null;
  /** time saved up for a far-off person, animated a few times a second */
  lag?: number;
  /** sat at a café, chatting on a corner: staying put until something happens */
  post?: Post | null;
  /** the police and the courier only turn up where they're needed */
  role?: Post["role"]; tune?: THREE.Object3D | null;
  /** their umbrella (undefined: hasn't thought about it; null: forgot it at home) */
  brolly?: THREE.Object3D | null;
}

const ACTS = ["phone", "phone", "text", "talk", "listen", "photo", "look", "idle", "wave"];
let focusY = 0;
export class Peds {
  peds: Ped[] = [];
  private grid = new Map<number, RoadEdge[]>();
  /** positions for traffic to avoid */
  points: { x: number; z: number }[] = [];
  /** called when a pedestrian dies (by the player or anything else) */
  onDeath: ((p: Ped, byPlayer: boolean) => void) | null = null;
  /** people exist within this distance of the focus */
  range = 160;
  /** somebody has something to say (voices.ts) */
  onVoice: (p: Ped, kind: "ola" | "ei" | "medo" | "raiva" | "tel" | "conv" | "chuva") => void = () => {};
  /** 0…1 how hard it's raining: umbrellas up */
  rain = 0; brolly: (() => THREE.Object3D) | null = null;
  /** places to be, handed over by the street (rua.ts) */
  posts: Post[] = [];
  private last = { x: 1e9, z: 1e9 }; private stale = true; private fillT = 0;
  private t = 0; private near = preset().quality === "high" ? 26 : preset().quality === "medium" ? 14 : 4;

  constructor(scene: THREE.Scene, count: number) {
    for (const e of edges) {
      if (e.kind === "motorway" || e.bridge || e.kind === "dirt" || e.len < 10) continue;
      const a = nodes[e.a], b = nodes[e.b], mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
      if (inAirfield(mx, mz) || districtAt(mx, mz) === "monsanto") continue;
      const k = this.cell(mx, mz);
      if (!this.grid.has(k)) this.grid.set(k, []);
      this.grid.get(k)!.push(e);
    }
    const keys = PED_KEYS.filter((k) => folkLoaded(k));
    const roles: Post["role"][] = count > 20 && folkLoaded(COPS[0]) ? ["cop", "cop", ...(folkLoaded("entregas") ? ["courier" as const] : [])] : [];
    for (let i = 0; i < count + roles.length && keys.length; i++) {
      const role = roles[i - count];
      const height = 0.94 + Math.random() * 0.1;
      const person = new Person(role === "cop" ? COPS[i % COPS.length] : role ? "entregas" : keys[i % keys.length], height);
      person.pose.phase = Math.random() * 6;
      const root = person.root; root.visible = false;
      scene.add(root);
      this.peds.push({ person, root, pivot: person.pivot, e: edges[0], from: 0, to: 0, t: 0, side: 1, speed: 1.3, x: 0, y: 0, z: 0, yaw: 0, pause: 0, down: 0, flee: 0, alive: false,
        health: 100, dead: false, deadT: 0, cower: 0, height: 1.75 * height, wander: false, tx: 0, tz: 0, rag: null, role });
    }
  }

  private cell(x: number, z: number) { return Math.floor((x - WORLD_X0) / 80) * 1000 + Math.floor((z - WORLD_Z0) / 80); }

  private openGround(x: number, z: number) { const g = groundAt(x, z); return (g === G.Park || g === G.Plaza) && !swept(x, z, 0.3) && landDistance(x, z) > 3 && !occAt(x, z); }
  /** a new spot to stroll to, 8–30 m away on park/plaza ground (else turn round) */
  private newTarget(p: Ped) {
    // near the Christmas fair, most people head for a ride, the tree or the stalls
    if (ATTRACTIONS.length && Math.hypot(p.x - WONDERLAND.park.x, p.z - WONDERLAND.park.z) < 320 && Math.random() < 0.6) {
      const a = ATTRACTIONS[Math.floor(Math.random() * ATTRACTIONS.length)], r = 1.5 + Math.random() * 4, q = Math.random() * 6.3;
      p.tx = a.x + Math.cos(q) * r; p.tz = a.z + Math.sin(q) * r; return;
    }
    for (let k = 0; k < 8; k++) {
      const a = Math.random() * Math.PI * 2, r = 8 + Math.random() * 22, x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r;
      if (this.openGround(x, z) && this.openGround((x + p.x) / 2, (z + p.z) / 2)) { p.tx = x; p.tz = z; return; }
    }
    p.tx = p.x - (p.tx - p.x); p.tz = p.z - (p.tz - p.z);
  }
  /** take the nearest free place at a table or on a corner */
  private settle(p: Ped, fx: number, fz: number) {
    let best: Post | null = null, bd = this.t < 6 ? 0 : 38, b2 = 1e9;
    for (const q of this.posts) { if (q.busy || q.role !== p.role) continue; const d = Math.hypot(q.x - fx, q.z - fz), k = d - (q.seat || /argue|play|listen/.test(q.act) ? 18 : 0) + Math.random() * 6; if ((d >= bd || p.role) && k < b2) { b2 = k; best = q; } }
    if (!best || b2 > 115) return false;
    this.free(p); best.busy = true; p.post = best; p.wander = false; p.x = best.x; p.z = best.z; p.yaw = best.yaw; p.speed = 1.3; p.pause = 0; p.down = 0; p.flee = 0; p.cower = 0; p.angry = null; p.join = null;
    p.alive = true; p.root.visible = true; p.health = 100; p.dead = false; p.deadT = 0; p.person.pose.act = best.act;
    p.pivot.rotation.set(0, 0, 0); p.pivot.position.set(0, 0, 0); p.person.rig?.endRag(); p.rag = null; p.person.pose.limp = 0;
    if (best.act === "play") { p.tune ??= this.instrument?.() ?? null; if (p.tune) { p.tune.position.set(0.03, 1.2 * p.height / 1.75, 0.2); p.tune.rotation.set(0, 0, -1.25); p.pivot.add(p.tune); } p.person.pose.hold = "play"; }
    return true;
  }
  instrument: (() => THREE.Object3D | null) | null = null;
  private free(p: Ped) {
    if (p.person.pose.hold === "play") { p.person.pose.hold = "none"; if (p.tune) p.pivot.remove(p.tune); }
    if (p.post) { p.post.busy = false; p.post = null; } }
  /** up and off: make for the nearest pavement */
  private leave(p: Ped) { this.free(p); p.person.pose.act = null; this.joinRoad(p); }
  private joinRoad(p: Ped) {
    const { x, z } = p; let best: RoadEdge | null = null, bd = 1e9;
    p.wander = true;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const e of this.grid.get(this.cell(x + i * 80, z + j * 80)) ?? []) {
      const a = nodes[e.a], b = nodes[e.b], t = Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (z - a.z) * (b.z - a.z)) / (e.len * e.len))), d = Math.hypot(a.x + (b.x - a.x) * t - x, a.z + (b.z - a.z) * t - z);
      if (d < bd) { bd = d; best = e; p.t = t * e.len; }
    }
    if (best) {
      p.e = best; p.from = best.a; p.to = best.b; p.side = 1; const r = this.pos(p); p.side = -1; const l = this.pos(p);
      if (Math.hypot(r.x - x, r.z - z) < Math.hypot(l.x - x, l.z - z)) { p.side = 1; p.tx = r.x; p.tz = r.z; } else { p.tx = l.x; p.tz = l.z; }
      p.join = best;
    } else { p.tx = x + 5; p.tz = z; p.join = null; }
  }
  private spawn(p: Ped, fx: number, fz: number) {
    this.free(p);
    if (p.role) { this.settle(p, fx, fz); return; }
    if (this.peds.indexOf(p) % 5 < 3 && this.settle(p, fx, fz)) return;
    // about 40% stroll in parks and squares when there are any nearby
    const fair = Math.hypot(fx - WONDERLAND.park.x, fz - WONDERLAND.park.z) < 300;
    if (Math.random() < (fair ? 0.75 : 0.4)) for (let k = 0; k < 8; k++) {
      const a = Math.random() * Math.PI * 2, r = 20 + Math.random() * 100, x = fx + Math.cos(a) * r, z = fz + Math.sin(a) * r;
      if (!this.openGround(x, z) || (this.t > 3 && r < 95 && inView(x, focusY + 1, z, 1.5))) continue;
      p.wander = true; p.x = x; p.z = z; p.tx = x; p.tz = z; this.newTarget(p);
      p.speed = 0.9 + Math.random() * 0.4; p.pause = Math.random() < 0.3 ? 3 + Math.random() * 8 : 0; p.down = 0; p.flee = 0; p.cower = 0; p.angry = null; p.join = null;
      p.alive = true; p.root.visible = true; p.health = 100; p.dead = false; p.deadT = 0;
      p.pivot.rotation.set(0, 0, 0); p.pivot.position.set(0, 0, 0); p.person.rig?.endRag(); p.rag = null; p.person.pose.limp = 0;
      return;
    }
    p.wander = false;
    for (let k = 0; k < 10; k++) {
      const a = Math.random() * Math.PI * 2, r = this.t < 3 ? 8 + Math.random() * 90 : 45 + Math.random() * 75;
      const list = this.grid.get(this.cell(fx + Math.cos(a) * r, fz + Math.sin(a) * r));
      if (!list) continue;
      const e = list[Math.floor(Math.random() * list.length)];
      const fwd = Math.random() < 0.5;
      p.e = e; p.from = fwd ? e.a : e.b; p.to = fwd ? e.b : e.a;
      p.t = Math.random() * e.len; p.side = Math.random() < 0.5 ? 1 : -1;
      p.speed = 1.15 + Math.random() * 0.45; p.pause = 0; p.down = 0; p.flee = 0; p.cower = 0; p.angry = null; p.join = null;
      const pos = this.pos(p);
      if (landDistance(pos.x, pos.z) < 3 || (this.t > 3 && Math.hypot(pos.x - fx, pos.z - fz) < 95 && inView(pos.x, focusY + 1, pos.z, 1.5))) continue;
      p.x = pos.x; p.z = pos.z; p.alive = true; p.root.visible = true;
      p.health = 100; p.dead = false; p.deadT = 0;
      p.pivot.rotation.set(0, 0, 0); p.pivot.position.set(0, 0, 0); p.person.rig?.endRag(); p.rag = null; p.person.pose.limp = 0;
      return;
    }
  }

  private pos(p: Ped) {
    const a = nodes[p.from], b = nodes[p.to];
    const dx = (b.x - a.x) / p.e.len, dz = (b.z - a.z) / p.e.len;
    const off = p.e.kind === "alley" ? 2.0 : p.e.width / 2 + 2.1;
    return { x: a.x + dx * p.t - dz * off * p.side, z: a.z + dz * p.t + dx * off * p.side, yaw: Math.atan2(dx, dz) };
  }

  /** run away from (x,z): turn round on the pavement if the danger is ahead */
  scare(p: Ped, x: number, z: number, t: number) {
    if (p.dead) return;
    const wasFleeing = p.flee > 0;
    p.flee = Math.max(p.flee, t); p.cower = 0;
    if (wasFleeing) return;
    if (Math.random() < 0.5) this.onVoice(p, "medo");
    if (p.wander) { const d = Math.hypot(p.x - x, p.z - z) || 1; p.tx = p.x + (p.x - x) / d * 25; p.tz = p.z + (p.z - z) / d * 25; return; }
    const a = nodes[p.from], b = nodes[p.to];
    const ahead = (b.x - a.x) * (x - p.x) + (b.z - a.z) * (z - p.z) > 0;
    if (ahead) { const f = p.from; p.from = p.to; p.to = f; p.t = p.e.len - p.t; p.side = -p.side; }
  }

  /** knock down and scare pedestrians near a punch or a crash */
  hit(at: THREE.Vector3, radius: number, dmg = 0, byPlayer = true, vel?: { x: number; y: number; z: number }, only?: (x: number, z: number) => boolean) {
    for (const p of this.peds) {
      if (!p.alive) continue;
      const d0 = Math.hypot(p.x - at.x, p.z - at.z), d = only && !only(p.x, p.z) ? Math.max(d0, radius) : d0;
      const sp = vel ? Math.hypot(vel.x, vel.z) : 0;
      if (p.dead) { // bodies get shoved about too
        if (d < radius && vel && sp > 2 && p.rag) p.rag.push(vel.x * 0.6, 1, vel.z * 0.6, vel.x * 0.5, 0.5, vel.z * 0.5);
        continue;
      }
      if (d < radius) {
        const ox = (p.x - at.x) / (d || 1), oz = (p.z - at.z) / (d || 1);
        const fresh = !p.rag || p.rag.up >= 0, r = this.limp(p);
        if (r && vel && sp > 2) {
          sfx.thud(p.x, p.z);
          // the car's own shape does the rest: bumper, bonnet, windscreen (see Ragdoll.cars)
          if (fresh) r.push(vel.x * 0.35, sp * 0.05, vel.z * 0.35, vel.x * 0.05, 0, vel.z * 0.05);
          if (sp > 6 && fresh) this.damage(p, (sp - 5) * 9, byPlayer);
        } else if (r) {
          // a shove or a blow: knocked back from the chest up, the feet stay put
          const k = 1.2 + Math.random();
          r.push(0, 0, 0, ox * k * 2, 0.3, oz * k * 2);
        }
        p.down = 3 + Math.random() * 2; if (!dmg && fresh) this.onVoice(p, "ei");
        this.scare(p, at.x, at.z, 12);
        if (dmg) this.damage(p, dmg, byPlayer);
      } else if (d < 25) this.scare(p, at.x, at.z, 10);
    }
  }

  /** somebody gets out of a car at (x,z): furious, running for it, or dragged out onto the road */
  emerge(x: number, z: number, yaw: number, how: "angry" | "run" | "thrown", at: { x: number; z: number }) {
    const far = this.peds.filter((p) => !p.dead && !p.rag && p.flee <= 0 && (!p.alive || Math.hypot(p.x - x, p.z - z) > 45)).sort((a, b) => (a.alive ? 1 : 0) - (b.alive ? 1 : 0) || Math.hypot(b.x - x, b.z - z) - Math.hypot(a.x - x, a.z - z))[0];
    if (!far) return null;
    const p = far;
    p.alive = true; p.root.visible = true; p.health = 100; p.deadT = 0; p.down = 0; p.cower = 0; p.person.pose.limp = 0; p.pivot.rotation.set(0, 0, 0); p.pivot.position.set(0, 0, 0); p.person.rig?.endRag();
    p.x = x; p.z = z; p.y = heightAt(x, z); p.yaw = yaw; p.speed = 1.4; p.flee = 0; p.pause = 0; p.wander = true; p.angry = null; p.person.pose.act = null;
    this.free(p); this.joinRoad(p); // afterwards they make for the nearest pavement and walk off like anybody else
    if (how === "angry") { p.angry = { ...at, t: 9 + Math.random() * 8 }; this.onVoice(p, "raiva"); }
    else if (how === "run") { p.flee = 14; }
    else { p.down = 1.5; p.flee = 12; const r = this.limp(p), d = Math.hypot(x - at.x, z - at.z) || 1; r?.push((x - at.x) / d * 1.2, 0.2, (z - at.z) / d * 1.2, (x - at.x) / d * 2.4, 0.3, (z - at.z) / d * 2.4); }
    return p;
  }

  /** go limp: start a ragdoll from the pose they're in now */
  limp(p: Ped) {
    if (p.brolly) p.brolly.visible = false; p.person.pose.brolly = false;
    if (p.post) this.leave(p);
    if (!p.person.rig) return null;
    if (!p.rag) {
      p.pivot.rotation.set(0, 0, 0); p.pivot.position.set(0, 0, 0);
      p.root.position.set(p.x, p.y, p.z); p.root.rotation.y = p.yaw;
      p.rag = new Ragdoll(p.person, p.x, p.y, p.z, p.yaw);
      p.cower = 0; p.person.pose.limp = 0;
    }
    return p.rag;
  }

  /** a limp body: simulate it, lie still a while, then get back up (unless dead) */
  private ragStep(p: Ped, dt: number, near: boolean) {
    const r = p.rag!;
    r.step(dt);
    r.tone = p.dead ? 0 : 1;
    // landing on their head or their back hurts, and so does a wall
    if (r.impact > 4) sfx.thud(p.x, p.z); if (r.impact > 7.5 && !p.dead) { this.damage(p, (r.impact - 6.5) * 9, true); p.down = Math.max(p.down, 4); } r.impact = 0;
    const J = r.points();
    p.x = J[0].x; p.z = J[0].z; p.y = Math.max(heightAt(p.x, p.z), r.up > 0 ? J[0].y - 1 : -1e9);
    if (r.up >= 1) {
      // standing again
      p.person.rig!.endRag(); p.rag = null; p.down = 0;
      p.yaw = r.yaw; p.root.position.set(p.x, p.y, p.z); p.root.rotation.y = p.yaw;
      if (!p.wander) {
        const a = nodes[p.from], b = nodes[p.to];
        p.t = Math.max(0, Math.min(p.e.len, ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / p.e.len));
      }
      p.flee = Math.max(p.flee, 8);
      return;
    }
    if (!p.dead && r.up < 0 && r.still > Math.max(1.5, p.down)) r.getUp();
    p.root.position.set(p.x, p.y, p.z); p.root.rotation.y = 0;
    if (near) p.person.rig!.rag(J);
  }

  /** a bullet or blade hit */
  damage(p: Ped, dmg: number, byPlayer = true) {
    if (p.dead) return;
    p.health -= dmg;
    if (p.health <= 0) {
      p.dead = true; p.deadT = 30; p.flee = 0; p.cower = 0;
      this.onDeath?.(p, byPlayer);
    } else { p.flee = 14; if (dmg > 20) p.down = Math.max(p.down, 1.2); }
  }

  /** gunfire or a gun waved about at (x,z): everyone near runs, the closest freeze with hands up */
  panic(x: number, z: number, r: number, aimed?: { x: number; z: number; dx: number; dz: number }) {
    for (const p of this.peds) {
      if (!p.alive || p.dead) continue;
      const d = Math.hypot(p.x - x, p.z - z);
      if (aimed) {
        // in the line of fire, close: hands up
        const vx = p.x - aimed.x, vz = p.z - aimed.z, along = vx * aimed.dx + vz * aimed.dz;
        if (along > 0 && along < 18 && Math.abs(vx * aimed.dz - vz * aimed.dx) < 2.2 && p.flee <= 0) { if (p.cower <= 0) this.onVoice(p, "medo"); p.cower = 2.5; continue; }
      }
      if (d < r) this.scare(p, x, z, 10 + Math.random() * 6);
    }
  }

  /** up when it rains, away when it stops or when both hands are needed */
  private umbrella(p: Ped, P: Ped["person"]["pose"]) {
    const up = this.rain > 0.3 && !p.post && !p.role && p.flee <= 0 && p.cower <= 0 && !p.angry && !p.dead && P.hold === "none" && this.brolly;
    if (up && p.brolly === undefined) { p.brolly = Math.random() < 0.7 ? this.brolly!() : null; if (p.brolly) p.pivot.add(p.brolly); }
    P.brolly = !!up && !!p.brolly; if (p.brolly) p.brolly.visible = P.brolly;
    if (P.brolly) P.act = null;
    if (this.rain < 0.05 && p.brolly === null) p.brolly = undefined;
  }

  update(dt: number, focus: THREE.Vector3, player: THREE.Vector3) {
    this.points.length = 0; this.t += dt; focusY = focus.y;
    // somewhere new (the start, a flight, a train): everybody here has been here a while already
    if (Math.hypot(focus.x - this.last.x, focus.z - this.last.z) > 60) { this.t = 0; this.stale = true; }
    this.last.x = focus.x; this.last.z = focus.z;
    if (this.stale && this.t > 0.7 && this.posts.length) { this.stale = false; this.t = 0; for (const p of this.peds) if (!p.dead && !p.rag && !p.angry) { this.free(p); p.alive = false; } }
    // a table comes free or comes into reach: somebody who's out of sight takes it
    if ((this.fillT -= dt) < 0) { this.fillT = 0.5; let n = 0; for (let i = 0; i < this.peds.length && n < 4; i++) { const p = this.peds[i]; if (i % 5 < 3 && !p.role && p.alive && !p.post && !p.dead && !p.rag && p.flee <= 0 && !p.angry && Math.hypot(p.x - focus.x, p.z - focus.z) > 75) { if (!this.settle(p, focus.x, focus.z)) break; n++; } } }
    for (const p of this.peds) {
      const far = Math.hypot(p.x - focus.x, p.z - focus.z) > Math.min(this.range, 150);
      if (!p.alive || far || (ruin.on && tsunami.t < 0 && !p.dead && swept(p.x, p.z, 0.6)) || (p.dead && (p.deadT -= dt) <= 0)) {
        p.alive = false; p.root.visible = false;
        this.spawn(p, focus.x, focus.z);
        if (!p.alive) continue;
      }
      if (p.post && (p.flee > 0 || p.cower > 0 || p.angry || p.dead || p.down > 0)) this.leave(p);
      let speed = p.speed;
      const P = p.person.pose;
      // shot dead or knocked down: the legs give way and the body crumples
      if ((p.dead || p.down > 0) && !p.rag) this.limp(p)?.push(0, 0, 0, (Math.random() - 0.5) * 1.2, -0.3, (Math.random() - 0.5) * 1.2);
      if (p.rag) {
        if (p.down > 0) p.down -= dt;
        this.ragStep(p, dt, Math.hypot(p.x - focus.x, p.z - focus.z) < 90);
        if (p.rag || p.dead) {
          if (!p.dead) this.points.push({ x: p.x, z: p.z });
          continue;
        }
      }
      {
        if (p.cower > 0) { p.cower -= dt; speed = 0; if (p.cower <= 0) this.scare(p, player.x, player.z, 10); }
        else if (p.flee > 0) { p.flee -= dt; speed = 5.4; p.pause = 0; }
        else if (p.angry) { p.angry.t -= dt; speed = 0; if (Math.hypot(player.x - p.x, player.z - p.z) < 30) { p.angry.x = player.x; p.angry.z = player.z; } if (p.angry.t <= 0) p.angry = null; }
        else if (p.pause > 0) { p.pause -= dt; speed = 0; }
        // step around the player
        if (Math.hypot(player.x - p.x, player.z - p.z) < 1.1 && p.flee <= 0) { speed = 0; if (p.speed > 0 && !p.post && Math.hypot(player.x - p.x, player.z - p.z) < 0.75) this.onVoice(p, "ei"); }
      }
      if (p.post) speed = 0;
      if (!p.wander) p.t += speed * dt;
      if (!p.wander && !p.post && p.t >= p.e.len) {
        const n = nodes[p.to];
        const opts = Array.from(n.edges, (i) => edges[i]).filter((e) => e !== p.e && e.kind !== "motorway" && !e.bridge && e.kind !== "dirt");
        const ne = opts.length ? opts[Math.floor(Math.random() * opts.length)] : p.e;
        p.t = 0; p.e = ne; p.from = n.id; p.to = ne.a === n.id ? ne.b : ne.a;
        if (Math.random() < 0.15 && p.flee <= 0) p.pause = 2 + Math.random() * 4;
      }
      let q: { x: number; z: number; yaw: number };
      if (p.post) q = p.post;
      else if (p.wander) {
        // strolling: walk to the target, sometimes stop for a while, pick another
        let dx = p.tx - p.x, dz = p.tz - p.z, d = Math.hypot(dx, dz);
        if (p.flee > 0 && d < 2) { this.newTarget(p); dx = p.tx - p.x; dz = p.tz - p.z; d = Math.hypot(dx, dz); }
        if (d < 0.7 && p.join) { p.wander = false; p.join = null; }
        else if (d < 0.7) { if (p.flee <= 0 && Math.random() < 0.35) p.pause = 4 + Math.random() * 12; this.newTarget(p); }
        const st = Math.min(d, speed * dt) / (d || 1);
        p.x += dx * st; p.z += dz * st;
        q = { x: p.x, z: p.z, yaw: p.angry ? Math.atan2(p.angry.x - p.x, p.angry.z - p.z) : d > 0.3 ? Math.atan2(dx, dz) : p.yaw };
      } else q = this.pos(p);
      p.x = damp(p.x, q.x, 8, dt); p.z = damp(p.z, q.z, 8, dt);
      let dy = q.yaw - p.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      if (!p.dead) p.yaw += dy * Math.min(1, dt * 8);
      p.y = heightAt(p.x, p.z);
      p.root.position.set(p.x, p.y, p.z);
      p.root.rotation.y = p.yaw;
      P.handsUp = damp(P.handsUp, p.cower > 0 || (p.flee > 6 && p.flee < 9 && !p.dead) ? 1 : 0, 10, dt);
      // standing about: on the phone, texting, taking photos, waving, chatting
      P.act = p.post ? (p.post.act.startsWith("argue") ? ((this.t * 0.31 + (p.post.act === "argue1" ? 0.5 : 0)) % 1 < 0.55 ? "talk" : (this.t * 0.31) % 2 < 1 ? "wave" : "listen") : p.post.act) : speed > 0 || p.cower > 0 ? null : p.angry ? (p.angry.t % 6 < 3.6 ? "talk" : "wave") : (P.act ?? ACTS[Math.floor(Math.random() * ACTS.length)]);
      this.umbrella(p, P);
      // the further away, the fewer poses a second (nobody can tell, and old computers notice)
      const d = Math.hypot(p.x - focus.x, p.z - focus.z); p.lag = (p.lag ?? 0) + dt;
      p.person.detail(d < this.near, d < this.near * 1.6);
      if (p.lag >= (d < 22 ? 0 : d < 45 ? 0.03 : d < 90 ? 0.062 : 0.15)) { p.person.animate(p.lag, p.down > 0 || p.dead ? 0 : speed); p.lag = 0; }
      if (!p.dead) this.points.push({ x: p.x, z: p.z });
    }
  }
}
