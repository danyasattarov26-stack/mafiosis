// The story: ten jobs across the city, told by the people in Bernardo's phone. Each job is a list of steps
// (go there, take that, race, shake off the police, land on the square…), so a new one is only a few lines.
import { storyLine } from "./voices";
import * as THREE from "three";
import { edgesNear, nodes, DRIVABLE } from "../world/roads";
import { heightAt } from "../world/heightmap";
import { sfx } from "./audio";
import type { Car } from "../vehicles/car";

type Pt = [x: number, z: number];
type Need = "car" | "foot" | "craft" | "jet" | "heavy" | "boat" | "taxi";
interface Step {
  /** the objective, shown at the bottom */
  t: string;
  go?: Pt; r?: number; need?: Need;
  /** several gates in a row; `y` puts them in the air */
  gates?: Pt[]; y?: number;
  /** wait until the police have lost you */
  lose?: boolean;
  /** seconds for this step */
  time?: number;
  /** who says what when it starts */
  say?: [who: string, line: string];
  /** what happens when it starts */
  run?: (m: Missions) => void;
  /** until this is true */
  until?: (m: Missions) => boolean;
  /** stop and get in / out: seconds standing still at the spot */
  stop?: number;
  /** exact spot: don't move it to the nearest road */
  exact?: boolean;
  /** what the police think of it */
  heat?: number;
  /** walk in through this front door: the robbery runs until you are back out */
  heist?: string; door?: "joias" | "museu" | "banco";
  /** how battered the car may be (0…100) before the job fails */
  fragile?: number;
}
export interface Mission { id: string; name: string; who: string; at: Pt; pay: number; hour?: number; brief: string; steps: Step[]; /** a heist: opens once this job is done */ after?: string }

const PRACA: Pt = [2071, 2882], CASTELO: Pt = [2230, 2470], SODRE: Pt = [1385, 3055], ROSSIO: Pt = [1890, 2440], AVENIDA: Pt = [1290, 1690], BELEM: Pt = [-4038, 4273], DOCAS: Pt = [-1500, 3900], ORIENTE: Pt = [5350, -3600], GRACA: Pt = [2560, 2060], ESTRELA: Pt = [90, 2370], SAUDE: Pt = [820, 420];

export const MISSIONS: Mission[] = [
  { id: "primeiro", name: "First Day", who: "Zé da Oficina", at: PRACA, pay: 150, brief: "Zé needs a car moved up the hill.", steps: [
    { t: "Get into the <b>gold car</b>", say: ["Zé da Oficina", "Bernardo! See the gold one? The owner wants it up by the castle. Don't scratch it, eh?"], run: (m) => m.park("coupe"), until: (m) => m.inMine() },
    { t: "Drive up to the <b>castle</b>", go: CASTELO, need: "car", r: 9, fragile: 45, say: ["Zé da Oficina", "Follow the line on your map. And mind the tram!"] },
    { t: "Stop at the viewpoint", go: CASTELO, need: "car", r: 10, stop: 1.5 } ] },
  { id: "peixe", name: "Fish on Ice", who: "Avó Rosa", at: SODRE, pay: 250, brief: "A truck full of sardines, and the ice is melting.", steps: [
    { t: "Get into the <b>truck</b>", say: ["Avó Rosa", "My sardines are melting, son. Take the truck to my cousin's restaurant. Quickly!"], run: (m) => m.park("truck"), until: (m) => m.inMine() },
    { t: "Deliver the fish before the <b>ice melts</b>", go: AVENIDA, need: "heavy", time: 170, r: 10, fragile: 65 },
    { t: "One more restaurant, up in Graça", go: GRACA, need: "heavy", time: 200, r: 10, fragile: 65, say: ["Avó Rosa", "Good boy! There's one more box. Graça, up the hill."] } ] },
  { id: "rali", name: "Seven Hills Rally", who: "Zé da Oficina", at: ROSSIO, pay: 400, brief: "Every gate, against the clock.", steps: [
    { t: "Get into the <b>rally car</b>", say: ["Zé da Oficina", "They say nobody can cross the old town in under three minutes. I bet on you."], run: (m) => m.park("kestrel"), until: (m) => m.inMine() },
    { t: "Hit every <b>gate</b> before time runs out", need: "car", time: 190, gates: [[1700, 2150], AVENIDA, [900, 1900], [1100, 2500], SODRE, PRACA, [2500, 2700], GRACA] } ] },
  { id: "malas", name: "The Wrong Suitcase", who: "Dr.ª Lurdes", at: AVENIDA, pay: 550, brief: "Somebody picked up the wrong bag. Now it's yours.", steps: [
    { t: "Pick up the <b>suitcase</b>", go: SAUDE, r: 6, say: ["Dr.ª Lurdes", "My client left a suitcase by the road. Bring it to me. Ask nothing."] },
    { t: "It was a trap! <b>Lose the police</b>", heat: 2, lose: true, say: ["Dr.ª Lurdes", "Ah. So they were watching it. Get out of their sight, then we talk."] },
    { t: "Bring the suitcase to the <b>lawyer</b>", go: ESTRELA, r: 8 } ] },
  { id: "mar", name: "Mar Alto", who: "Marisa", at: [1560, 3150], pay: 600, brief: "Jump on a jet ski and show the Tejo who's boss.", steps: [
    { t: "Get on the <b>jet ski</b> in the river", say: ["Marisa", "You said you can ride? The course goes under the bridge and back. Prove it."], run: (m) => m.d.boat(1520, 3290), until: (m) => m.d.mode() === "craft" && m.d.boating() },
    { t: "Ride through every <b>buoy gate</b>", need: "boat", exact: true, time: 210, gates: [[1100, 3950], [500, 4300], [-300, 4500], [-900, 4750], [-1420, 4900], [-900, 5150], [0, 4900], [900, 4500], [1500, 4000]] } ] },
  { id: "ceu", name: "Straight Down", who: "Céu Azul", at: BELEM, pay: 700, brief: "Fall 1,700 metres and land on the big square.", steps: [
    { t: "Open the parachute and land on the <b>Praça do Comércio</b>", exact: true, go: [2045, 3035], r: 55, need: "foot", run: (m) => m.d.dive(1500, 2700), say: ["Céu Azul", "See the square with the statue? Land there. Everybody's filming. No pressure!"] } ] },
  { id: "taxi", name: "Night Shift", who: "Tio Alberto", at: [1650, 1900], pay: 600, hour: 22.5, brief: "Drive Tio Alberto's taxi for a night.", steps: [
    { t: "Get into the <b>taxi</b>", say: ["Tio Alberto", "My back is killing me. Take the taxi tonight, half the money is yours."], run: (m) => m.park("taxi"), until: (m) => m.inMine() },
    { t: "Pick up the <b>first passenger</b>", go: ROSSIO, need: "taxi", stop: 1.5, r: 9 },
    { t: "Take the student to <b>Estrela</b>", go: ESTRELA, need: "taxi", stop: 1.5, r: 9, time: 150, say: ["Student", "Estrela, please. My exam is in the morning and I haven't slept. Fast is fine."] },
    { t: "A fado singer is waiting at <b>Cais do Sodré</b>", go: SODRE, need: "taxi", stop: 1.5, r: 9 },
    { t: "Take the singer to <b>Graça</b>, gently", go: GRACA, need: "taxi", stop: 1.5, r: 9, time: 220, fragile: 80, say: ["Fado singer", "Gently, my dear. There's a guitar older than you in the back."] } ] },
  { id: "fuga", name: "Hot Engine", who: "Zé da Oficina", at: [330, 1500], pay: 1200, brief: "A supercar, four stars, and only one road out.", steps: [
    { t: "Take the <b>red supercar</b>", say: ["Zé da Oficina", "The owner owes me a new roof. Take his toy. He may have called somebody already…"], run: (m) => m.park("apex"), until: (m) => m.inMine() },
    { t: "<b>Lose the police</b>. All of them", heat: 3, lose: true, need: "car", fragile: 12 },
    { t: "Hide the car at the <b>docks</b>", go: DOCAS, need: "car", r: 10, fragile: 12, say: ["Zé da Oficina", "Ha! My heart! Bring it to the docks, nice and slow."] } ] },
  { id: "asas", name: "Wings over the Tejo", who: "Comandante Vaz", at: ORIENTE, pay: 1800, brief: "Fly the river, ring by ring.", steps: [
    { t: "Take off in any <b>plane</b>. The airport is on your map", go: [2050, -4900], r: 1200, exact: true, until: (m) => m.d.mode() === "jet" && m.d.height() > 90, say: ["Comandante Vaz", "You drive like you fly. Let's see if you fly like you drive. Get a plane from the airport."] },
    { t: "Fly through every <b>ring</b>", need: "jet", exact: true, y: 330, time: 330, gates: [[6200, -2400], [6400, 1500], [4600, 3600], [2000, 4300], [-300, 4700], [-1480, 5050], [-4200, 4900], [-7600, 5200]] } ] },
  { id: "final", name: "Grand Lisbon", who: "Everybody", at: PRACA, pay: 10000, hour: 17.3, brief: "Seven viewpoints. Four minutes and a half. The whole city is watching.", steps: [
    { t: "Get into the <b>Faísca GT</b>", say: ["Zé da Oficina", "The whole city put money on this. All seven viewpoints, before the sun goes down. She's yours if you make it."], run: (m) => m.park("coupe"), until: (m) => m.inMine() },
    { t: "Reach all <b>seven viewpoints</b>", need: "car", heat: 1, time: 330, gates: [[2350, 2560], GRACA, [2130, 1950], [1650, 1900], [1330, 2330], ESTRELA, [800, 2900]] },
    { t: "Back to the <b>arch</b>", go: PRACA, r: 10, need: "car", time: 120, say: ["Avó Rosa", "Come home, son. The sardines are on the grill and everybody is here."] } ] },
  { id: "h-joias", name: "Heist: Smash and Grab", who: "Marisa", at: ROSSIO, pay: 5000, hour: 11, after: "primeiro", brief: "A jeweller's in broad daylight. Two of you, one minute, one fast car.", steps: [
    { t: "Get into the <b>getaway car</b>", say: ["Marisa", "Glass cases, one guard, police four streets away. We walk in, we break everything, we leave. You drive."], run: (m) => m.park("kestrel"), until: (m) => m.inMine() },
    { t: "Drive to the <b>jeweller's</b> and leave the car close", door: "joias", need: "car", r: 16, fragile: 35 },
    { t: "Go in through the <b>front door</b>", door: "joias", need: "foot", r: 1.9, heist: "jewel", say: ["Marisa", "I'm right behind you. Hit the first case and the clock starts. Don't be greedy."] },
    { t: "<b>Lose the police</b>", lose: true, say: ["Marisa", "Go, go, go! Car, now!"] },
    { t: "Bring the stones to <b>Zé's</b>", go: PRACA, r: 10, say: ["Marisa", "Zé knows somebody who doesn't ask where rings come from."] } ] },
  { id: "h-museu", name: "Heist: Blue and White", who: "Dr.ª Lurdes", at: GRACA, pay: 12000, hour: 1.5, after: "malas", brief: "One painted panel, five guards and a floor full of lasers. Nobody has to know.", steps: [
    { t: "Get into the <b>van</b>", say: ["Dr.ª Lurdes", "A panel of tiles, stolen from my client's family long ago. We are only stealing it back. At night. Quietly."], run: (m) => m.park("van"), until: (m) => m.inMine() },
    { t: "Drive to the <b>museum</b>", door: "museu", need: "car", r: 16 },
    { t: "Slip in through the <b>side door</b>", door: "museu", need: "foot", r: 1.9, heist: "museum", say: ["Dr.ª Lurdes", "Walk, don't run: they hear running. Stay behind them. The beams go off for a moment, count and go. If nobody sees you, I'll add a quarter."] },
    { t: "Get <b>clear of the police</b>", lose: true },
    { t: "Take the panel to the <b>lawyer</b>. It breaks if you crash", go: ESTRELA, r: 10, need: "car", fragile: 55, say: ["Dr.ª Lurdes", "Drive like you are carrying eggs. Four-hundred-year-old eggs."] } ] },
  { id: "h-banco", name: "Heist: The Big One", who: "Marisa", at: DOCAS, pay: 38000, hour: 15.5, after: "fuga", brief: "A drill, a code and a round steel door. Everything you did before was practice.", steps: [
    { t: "Get into the <b>armoured van</b>", say: ["Marisa", "The bank by the river end of Baixa. I've been watching it for a month. First we need a proper drill."], run: (m) => m.park("van"), until: (m) => m.inMine() },
    { t: "Take the <b>drill</b> from the building site", go: [640, 2920], need: "car", r: 9, stop: 2.5 },
    { t: "Drive to the <b>bank</b>", door: "banco", need: "car", r: 16, fragile: 30, say: ["Marisa", "The vault code is in three pieces, in the manager's wall safe. You'll feel each number tremble under your fingers. Then the drill. Don't cook the bit."] },
    { t: "Walk in like you <b>own the place</b>", door: "banco", need: "foot", r: 1.9, heist: "bank" },
    { t: "Four stars. <b>Lose every one of them</b>", lose: true, say: ["Marisa", "Everybody in Lisbon is looking for us. Tunnels, alleys, the river. Anything but a straight line!"] },
    { t: "Leave the money at the <b>docks</b>", go: DOCAS, r: 10, say: ["Marisa", "We did it. We actually did it! Bring it home."] } ] },
];

export interface MissionDeps {
  scene: THREE.Scene; pos(): THREE.Vector3; mode(): string; car(): Car | null; boating(): boolean; height(): number; busy(): boolean;
  spawn(key: string, x: number, z: number, yaw: number): Car; boat(x: number, z: number): void; dive(x: number, z: number): void;
  stars(): number; addHeat(n: number): void; clearHeat(): void; earn(n: number): void; setHour(h: number): void;
  door(k: "joias" | "museu" | "banco"): { x: number; z: number; yaw: number } | null; rob: { enter(key: string, door: { x: number; z: number; yaw: number }, role?: "solo" | "host" | "mate"): void; clear(): void; readonly on: boolean; out: boolean; take: number; alarm: boolean; line: string };
  /** friends on the job: how many of you, who still has the police on them, and how it ended */
  crew: { size(): number; hot(): string; end(ok: boolean, share: number): void };
  waypoint(x: number, z: number): void; noWaypoint(): void; notify(t: string, s?: number): void; saved(): void;
}

const NEED: Record<Need, string> = { car: "Get back in a <b>car</b>", heavy: "Get back in the <b>truck</b>", taxi: "Get back in the <b>taxi</b>", foot: "Land and stand on the <b>ground</b>", craft: "Get back on", boat: "Get back on the <b>water</b>", jet: "Get back in a <b>plane</b>" };
/** the nearest spot on a real road, and which way the road runs */
export function onRoad([x, z]: Pt) {
  let best = { x, z, yaw: 0, side: 0 }, bd = 1e9;
  for (const R of [60, 200, 600]) {
    edgesNear(x, z, R, (e) => {
      if (!DRIVABLE[e.kind] || e.kind === "alley" || e.kind === "motorway" || e.bridge || e.len < 14) return; const a = nodes[e.a], b = nodes[e.b], dx = b.x - a.x, dz = b.z - a.z, t = Math.max(0.2, Math.min(0.8, ((x - a.x) * dx + (z - a.z) * dz) / (e.len * e.len)));
      const px = a.x + dx * t, pz = a.z + dz * t, d = Math.hypot(px - x, pz - z); if (d < bd) { bd = d; best = { x: px, z: pz, yaw: Math.atan2(dx, dz), side: e.width / 2 }; }
    }); if (bd < 1e8) break;
  }
  return best;
}

export class Missions {
  done = new Set<string>(); active: Mission | null = null; private step = 0; private gate = 0; private left = -1; private still = 0; private mine: Car | null = null; private at = { x: 0, z: 0, yaw: 0, side: 0 }; private lost = 0; private wait = 0; private began = 0;
  private next: Mission | null = null; private start = { x: 0, z: 0, yaw: 0, side: 0 };
  private beam: THREE.Mesh; private ring: THREE.Group; private ring2: THREE.Group; private gem: THREE.Mesh; private t = 0;
  private obj: HTMLElement; private clock: HTMLElement; private talk: HTMLElement; private card: HTMLElement; private talkT = 0; private cardT = 0;
  constructor(readonly d: MissionDeps, done: string[]) {
    this.done = new Set(done);
    const glow = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { t: { value: 0 } }, vertexShader: "varying float h; varying vec3 p; void main(){ h = position.y; p = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }", fragmentShader: "varying float h; varying vec3 p; uniform float t; void main(){ float a = pow(1.0 - clamp(h, 0.0, 1.0), 2.2); a *= 0.75 + 0.25 * sin(h * 18.0 - t * 4.0); gl_FragColor = vec4(vec3(1.0, 0.72, 0.12) * a * 0.9, a * 0.8); }" });
    this.beam = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 40, 1, true).translate(0, 0.5, 0), glow); this.beam.renderOrder = 5;
    this.gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.42), new THREE.MeshStandardMaterial({ color: 0xffb81c, emissive: 0xff9a00, emissiveIntensity: 1.4, roughness: 0.25 }));
    const hoop = (col: number, op: number) => { const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.TorusGeometry(1, 0.045, 10, 56), new THREE.MeshBasicMaterial({ color: col, transparent: op < 1, opacity: op, fog: false }))); return g; };
    this.ring = hoop(0xffb81c, 1); this.ring2 = hoop(0xffffff, 0.4);
    d.scene.add(this.beam, this.gem, this.ring, this.ring2);
    const ui = document.getElementById("ui")!, el = (c: string) => { const e = document.createElement("div"); e.className = c; ui.append(e); return e; };
    this.obj = el("ms-obj"); this.clock = el("ms-clock"); this.talk = el("ms-talk"); this.card = el("ms-card");
  }
  /** the job you took in the phone's Jobs app; with nothing picked there is no marker and nothing can begin */
  offer(pick?: string) { this.next = MISSIONS.find((m) => m.id === pick) ?? null; if (this.next) this.start = onRoad(this.next.at); }
  unlocked(m: Mission) { if (m.after) return this.done.has(m.id) || this.done.has(m.after); const i = MISSIONS.indexOf(m); return this.done.has(m.id) || i === 0 || this.done.has(MISSIONS[i - 1].id); }
  pick(id: string) { if (this.active || this.guest) return false; if (this.next?.id === id) { this.offer(); this.d.noWaypoint(); return true; } this.offer(id); this.d.waypoint(this.start.x, this.start.z); return true; }
  get picked() { return this.next?.id ?? ""; }
  blip() { const p = this.active ? (this.showing ? this.at : null) : this.next ? this.start : null; return p ? { x: p.x, z: p.z, color: "#f5b800", label: this.active ? "◆" : this.next!.who[0], size: 1 } : null; }
  // ---- somebody else's heist: their game runs it, this one shows the way
  private guest: { m: Mission; step: number; x: number; z: number; on: boolean; boss: string; wait: string } | null = null;
  /** where a heist you started is up to, for your friends */
  get shared() { const m = this.active; return m?.id.startsWith("h-") ? { id: m.id, step: this.step, x: this.at.x, z: this.at.z, yaw: this.at.yaw, on: this.showing && !this.inRob, key: this.inRob ? m.steps[this.step].heist! : "" } : null; }
  static heist(id: unknown, step: unknown) { const m = MISSIONS.find((q) => q.id === id && q.id.startsWith("h-")); return m && typeof step === "number" && m.steps[step] ? m : null; }
  follow(m: Mission, step: number, x: number, z: number, on: boolean, boss: string, wait: string) {
    const g = this.guest, now = !g || g.m !== m || g.step !== step; if (!g) { this.offer(); this.big(m.name, m.brief, "start"); sfx.mission(0); } this.guest = { m, step, x, z, on, boss, wait }; const s = m.steps[step];
    if (now && s.say) this.say(...s.say); if (now && g) sfx.mission(3); if (on && (now || Math.hypot(g!.x - x, g!.z - z) > 4)) this.d.waypoint(x, z); else if (!on && (now || g!.on)) this.d.noWaypoint();
  }
  /** it's over, one way or the other */
  unfollow(end: "pass" | "fail" | "", pay = 0) { const g = this.guest; if (!g) return; this.guest = null; this.obj.classList.remove("on"); this.beam.visible = this.gem.visible = false; this.d.noWaypoint(); if (end === "pass") { if (this.unlocked(g.m)) this.done.add(g.m.id); this.d.earn(pay); this.big("Mission passed", `${g.m.name} · +€${pay.toLocaleString("en")} each`, "good"); sfx.mission(1); this.d.saved(); } else if (end === "fail") { this.big("Mission failed", "The job went wrong", "bad"); sfx.mission(2); } }
  private along(P: THREE.Vector3) {
    const g = this.guest!, s = g.m.steps[g.step], R = this.d.rob; this.ring.visible = this.ring2.visible = false; this.clock.classList.remove("on");
    const on = g.on && !R.on && Math.hypot(P.x - g.x, P.z - g.z) < 1500; this.beam.visible = this.gem.visible = on; if (on) this.place(g, s.r ?? 6);
    const line = R.on ? R.line : g.wait || (s.lose ? (this.d.stars() ? s.t : `You're clear. Wait for <b>${g.boss}</b>`) : s.until ? `<b>${g.boss}</b> gets the car. Press <b>F</b> by it to ride along, or take your own` : `${s.t} <i>with ${g.boss}</i>`);
    if (line && this.obj.innerHTML !== line) this.obj.innerHTML = line; this.obj.classList.add("on");
  }
  private showing = false; private inRob = false; private loot = 0; private quiet = false;
  say(who: string, line: string) { storyLine(line); this.talk.innerHTML = `<b>${who}</b>${line}`; this.talk.classList.add("on"); this.talkT = 3 + line.length * 0.055; }
  private big(title: string, sub: string, cls: string) { this.card.className = `ms-card on ${cls}`; this.card.innerHTML = `${title}<small>${sub}</small>`; this.cardT = 5; }
  /** leaves a car for you a few steps away */
  park(key: string) { const s = onRoad([this.start.x + 9, this.start.z + 9]), k = Math.max(0, s.side - 1.3), x = s.x + Math.cos(s.yaw) * k, z = s.z - Math.sin(s.yaw) * k; this.mine = this.d.spawn(key, x, z, s.yaw); this.at = { x, z, yaw: s.yaw, side: 0 }; }
  /** the car the job is about, so nothing tidies it away */
  get ride() { return this.active ? this.mine : null; }
  owns(c: Car) { return c === this.mine; }
  inMine() { return this.d.mode() === "car" && this.d.car() === this.mine; }
  private has(n: Need) { const m = this.d.mode(), c = this.d.car(); return n === "car" ? m === "car" : n === "heavy" ? m === "car" && !!c?.spec.heavy : n === "taxi" ? m === "car" && c?.spec.livery === "taxi" : n === "foot" ? m === "foot" : n === "boat" ? m === "craft" && this.d.boating() : m === n; }
  begin(m: Mission) { this.active = m; this.began = this.t; this.mine = null; this.loot = 0; this.quiet = false; if (m.hour !== undefined) this.d.setHour(m.hour); this.big(m.name, m.brief, "start"); sfx.mission(0); this.enter(0); }
  private enter(i: number) {
    const m = this.active!; this.step = i; if (i >= m.steps.length) return this.pass();
    const s = m.steps[i]; this.gate = 0; this.still = 0; this.lost = 0; this.wait = 0; this.left = s.time ?? -1; this.showing = !!(s.go || s.gates || s.run || s.door); this.inRob = false;
    if (s.door) { const q = this.d.door(s.door); if (q) { this.at = { x: q.x, z: q.z, yaw: q.yaw, side: 0 }; this.d.waypoint(q.x, q.z); } }
    if (s.go || s.gates) this.aim(s.go ?? s.gates![0], s); s.run?.(this); if (s.heat) this.d.addHeat(s.heat); if (s.say) this.say(...s.say);
    if (!s.go && !s.gates && !s.door) this.d.noWaypoint();
  }
  private aim(p: Pt, s: Step) { this.at = s.exact ? { x: p[0], z: p[1], yaw: 0, side: 0 } : onRoad(p); this.d.waypoint(this.at.x, this.at.z); }
  private pass() {
    const m = this.active!, first = !this.done.has(m.id), full = m.after ? Math.round(this.loot * (this.quiet ? 1.25 : 1)) : m.pay, pay = first ? full : Math.round(full * 0.4); this.done.add(m.id); this.d.earn(Math.round(pay / this.d.crew.size())); const share = Math.round(pay / this.d.crew.size()), crew = this.d.crew.size(); this.d.crew.end(true, share); this.active = null; this.showing = false; this.d.noWaypoint();
    this.big("Mission passed", `${m.name}${this.quiet ? " · Nobody saw a thing" : ""} · +€${share.toLocaleString("en")}${crew > 1 ? " each" : ""}`, "good"); sfx.mission(1); this.offer(); this.d.saved();
    const n = MISSIONS.find((x) => !x.after && !this.done.has(x.id)); if (n) this.d.notify(`<b>${n.who}</b> has a job for you. It's in your phone, under <b>Jobs</b>`, 7); else this.d.notify("That was the whole story. Every job is still in your phone, under <b>Jobs</b>", 9);
  }
  fail(why: string) { if (!this.active) return; if (this.d.rob.on) this.d.rob.clear(); this.d.crew.end(false, 0); const m = this.active; this.active = null; this.showing = false; this.d.noWaypoint(); this.big("Mission failed", why, "bad"); sfx.mission(2); this.offer(); this.d.notify(`Want another go at <b>${m.name}</b>? It's in your phone, under <b>Jobs</b>`, 7); }
  update(dt: number) {
    this.t += dt; const P = this.d.pos();
    if ((this.talkT -= dt) < 0) this.talk.classList.remove("on"); if ((this.cardT -= dt) < 0) this.card.classList.remove("on");
    if (this.guest) { this.along(P); return; }
    if (!this.active) {
      const n = this.next; this.obj.classList.remove("on"); this.clock.classList.remove("on"); this.ring.visible = this.ring2.visible = false;
      this.beam.visible = this.gem.visible = !!n && Math.hypot(P.x - this.start.x, P.z - this.start.z) < 700; if (!n) return;
      this.place(this.start, 1.7);
      if (this.beam.visible && !this.d.busy() && (this.d.mode() === "foot" || this.d.mode() === "car") && this.d.stars() === 0 && Math.hypot(P.x - this.start.x, P.z - this.start.z) < 2.6 && Math.abs(P.y - heightAt(this.start.x, this.start.z)) < 4) this.begin(n);
      return;
    }
    const m = this.active, s = m.steps[this.step]; let line = s.t;
    if (this.inRob) { // inside: the robbery says what to do, the job waits
      const R = this.d.rob; this.beam.visible = this.gem.visible = this.ring.visible = this.ring2.visible = false; this.clock.classList.remove("on");
      if (R.out) { this.loot = R.take; this.quiet = !R.alarm; if (R.alarm) this.d.addHeat(m.id === "h-banco" ? 4 : m.id === "h-joias" ? 3 : 2); sfx.mission(3); return this.enter(this.step + 1); }
      if (R.line && this.obj.innerHTML !== R.line) this.obj.innerHTML = R.line; this.obj.classList.add("on"); return;
    }
    if (this.mine?.wrecked) return this.fail("The car is a wreck");
    if (s.fragile && this.mine && this.mine.health < s.fragile) return this.fail("You were supposed to be careful");
    if (this.left > 0 && (this.left -= dt) <= 0) return this.fail("Out of time");
    this.clock.classList.toggle("on", this.left > 0); if (this.left > 0) { this.clock.textContent = `${Math.floor(this.left / 60)}:${String(Math.floor(this.left % 60)).padStart(2, "0")}`; this.clock.classList.toggle("low", this.left < 20); }
    const ok = !s.need || this.has(s.need); if (!ok) { line = NEED[s.need!]; } 
    // the sky-dive starts in the air, everything else gives you a minute to get back in
    if (!ok && s.need !== "foot" && (this.lost += dt) > 90) return this.fail("You walked away from the job"); if (ok) this.lost = 0;
    const d = Math.hypot(P.x - this.at.x, P.z - this.at.z); this.wait += dt;
    const target = s.gates ? s.gates[this.gate] : s.door ? ([this.at.x, this.at.z] as Pt) : s.go;
    if (s.gates) line += ` <i>${this.gate + 1}/${s.gates.length}</i>`;
    if (s.y) {
      const h = Math.abs(P.y - s.y); this.beam.visible = this.gem.visible = false; this.ring.visible = true; const R = 70, face = (g: THREE.Group, p: Pt, q: Pt) => { g.position.set(p[0], s.y!, p[1]); g.scale.setScalar(R); g.rotation.y = Math.atan2(q[0] - p[0], q[1] - p[1]); };
      const g = s.gates!, a = g[this.gate], b = g[this.gate + 1]; face(this.ring, a, b ?? [a[0] * 2 - g[this.gate - 1][0], a[1] * 2 - g[this.gate - 1][1]]); this.ring2.visible = !!b; if (b) face(this.ring2, b, g[this.gate + 2] ?? [b[0] * 2 - a[0], b[1] * 2 - a[1]]);
      if (ok && d < R && h < R) this.nextGate(s);
    } else {
      this.ring.visible = this.ring2.visible = false; const on = this.showing && d < 1500; this.beam.visible = this.gem.visible = on; const r = s.r ?? (s.gates ? (s.need === "boat" ? 16 : 9) : 6); if (on) { if (s.run && !s.go) { this.place(this.at, 1.2); this.beam.visible = false; if (this.mine) this.gem.position.set(this.mine.position.x, this.mine.position.y + this.mine.size.y + 1.1 + Math.sin(this.t * 3) * 0.12, this.mine.position.z); } else this.place(this.at, r); }
      if (target && ok && d < r && s.heist && !this.d.busy()) { this.inRob = true; this.d.rob.enter(s.heist, { x: this.at.x, z: this.at.z, yaw: this.at.yaw }, this.d.crew.size() > 1 ? "host" : "solo"); return; }
      if (target && ok && d < r && !s.until && !s.heist) {
        if (s.stop) { const v = this.d.car()?.speed ?? 0; line = "Stop here"; this.still = v < 0.8 ? this.still + dt : 0; if (this.still > s.stop) { sfx.mission(3); return this.enter(this.step + 1); } }
        else if (s.gates) this.nextGate(s); else { sfx.mission(3); return this.enter(this.step + 1); }
      }
    }
    if (s.until?.(this)) { sfx.mission(3); return this.enter(this.step + 1); }
    if (s.lose && this.wait > 3 && this.d.stars() === 0 && this.d.crew.hot()) line = `You're clear. <b>${this.d.crew.hot()}</b> still has the police on them`;
    else if (s.lose && this.wait > 3 && this.d.stars() === 0) { sfx.mission(3); return this.enter(this.step + 1); }
    if (this.active) { if (this.obj.innerHTML !== line) this.obj.innerHTML = line; this.obj.classList.add("on"); }
  }
  private nextGate(s: Step) { sfx.mission(3); if (++this.gate >= s.gates!.length) return this.enter(this.step + 1); this.aim(s.gates![this.gate], s); }
  private place(p: { x: number; z: number }, r: number) { const y = Math.max(0.2, heightAt(p.x, p.z)); this.beam.position.set(p.x, y - 0.2, p.z); this.beam.scale.set(r, 3.2 + r * 0.25, r); (this.beam.material as THREE.ShaderMaterial).uniforms.t.value = this.t; this.gem.position.set(p.x, y + 2.4 + r * 0.2 + Math.sin(this.t * 2.4) * 0.18, p.z); this.gem.rotation.y = this.t * 1.8; this.gem.scale.setScalar(1 + r * 0.06); }
}
