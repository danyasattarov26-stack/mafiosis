// Who says what on the street. Recorded Portuguese lines (public/sounds/voz, see sounds/CREDITS.md), heard from
// where the person stands: clear next to you, a murmur across the road, nothing further off (audio.ts, voice()).
import { phoneVoice, voice } from "./audio";
import type { Ped, Peds } from "./peds";

export type Kind = "ola" | "ei" | "medo" | "raiva" | "tel" | "conv" | "chuva";
/** the takes each voice recorded */
const TAKES: Record<string, Partial<Record<Kind, number>>> = {
  h1: { ola: 2, ei: 2, medo: 2, raiva: 2, tel: 1, conv: 2, chuva: 1 }, h2: { ola: 2, ei: 1, medo: 1, raiva: 1, tel: 1, conv: 1, chuva: 1 },
  h3: { ola: 2, ei: 1, medo: 1, raiva: 1, tel: 1, conv: 1, chuva: 1 }, m1: { ola: 2, ei: 2, medo: 2, raiva: 2, tel: 1, conv: 2, chuva: 1 }, m2: { ola: 1, conv: 1 },
};
/** seconds before the same kind of thing is said again by anybody */
const GAP: Record<Kind, number> = { ola: 5, ei: 1.2, medo: 0.9, raiva: 1.5, tel: 9, conv: 7, chuva: 14 };
/** story lines, played as a phone call */
const STORY: [RegExp, string][] = [
  [/finally back in Lisbon/, "h-ze0"], [/See the gold one/, "h-ze1"], [/mind the tram/, "h-ze2"], [/under three minutes/, "h-ze3"], [/owes me a new roof/, "h-ze4"], [/Ha! My heart/, "h-ze5"], [/whole city put money/, "h-ze6"],
  [/sardines are melting/, "h-rosa1"], [/one more box/, "h-rosa2"], [/Come home, son/, "h-rosa3"], [/left a suitcase/, "h-lurdes1"], [/they were watching it/, "h-lurdes2"], [/Gently, my dear/, "h-fado1"], [/You said you can ride/, "h-marisa1"],
  [/square with the statue/, "h-ceu1"], [/Estrela, please/, "h-estudante1"], [/My back is killing me/, "h-alberto1"], [/You drive like you fly/, "h-vaz1"],
];
export function storyLine(text: string) { const q = STORY.find(([re]) => re.test(text)); if (q) phoneVoice(q[1]); }

export class Voices {
  private who = new WeakMap<Ped, { v: string; rate: number; next: number }>();
  private last: Partial<Record<Kind, number>> = {}; private t = 0; private scanT = 0; private copT = 3;
  constructor(private peds: Peds) { peds.onVoice = (p, k) => { this.say(p, k); }; }

  /** the same person always has the same voice, a little higher or lower than the next one with it */
  private of(p: Ped) {
    let w = this.who.get(p);
    if (!w) { const f = /^(f|bf|psp2)/.test(p.person.key), r = Math.random(); this.who.set(p, (w = { v: f ? (r < 0.12 ? "m2" : "m1") : r < 0.36 ? "h1" : r < 0.68 ? "h2" : "h3", rate: 0.93 + Math.random() * 0.13, next: 0 })); }
    return w;
  }
  say(p: Ped, k: Kind) {
    const w = this.of(p); if (this.t < w.next || this.t - (this.last[k] ?? -99) < GAP[k]) return;
    const v = TAKES[w.v][k] ? w.v : "m1", n = TAKES[v][k]!;
    if (!voice(`${v}-${k}${1 + Math.floor(Math.random() * n)}`, p.x, p.z, w.rate)) return;
    this.last[k] = this.t; w.next = this.t + (k === "tel" || k === "conv" ? 16 : 5);
  }
  /** shopkeepers and the police */
  one(name: string, x: number, z: number) { voice(name, x, z); }

  update(dt: number, me: { x: number; z: number }, foot: boolean, rain: number, cops: { x: number; z: number; dead: boolean; down: number }[], stars: number) {
    this.t += dt;
    if (stars > 0 && (this.copT -= dt) < 0) { const c = cops.find((q) => !q.dead && q.down <= 0 && Math.hypot(q.x - me.x, q.z - me.z) < 24); this.copT = c ? 4 + Math.random() * 4 : 0.5; if (c) voice(`psp-alto${1 + Math.floor(Math.random() * 3)}`, c.x, c.z, 0.97 + Math.random() * 0.06); }
    if ((this.scanT -= dt) > 0) return; this.scanT = 0.3;
    for (const p of this.peds.peds) {
      if (!p.alive || p.dead || p.rag || p.flee > 0 || p.cower > 0) continue;
      const d = Math.hypot(p.x - me.x, p.z - me.z); if (d > 18) continue;
      if (p.angry) { if (Math.random() < 0.2) this.say(p, "raiva"); continue; }
      const act = p.person.pose.act;
      if (act === "phone") { if (Math.random() < 0.12) this.say(p, "tel"); }
      else if (act === "talk" || p.post?.seat) { if (Math.random() < 0.08) this.say(p, "conv"); }
      else if (rain > 0.4 && d < 10 && Math.random() < 0.05) this.say(p, "chuva");
      // somebody passing close by and looking your way says good morning
      else if (foot && d < 3.6 && !p.post && Math.cos(Math.atan2(me.x - p.x, me.z - p.z) - p.yaw) > 0.2 && Math.random() < 0.3) this.say(p, "ola");
    }
  }
}
