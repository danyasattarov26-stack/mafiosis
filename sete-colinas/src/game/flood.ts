// The tsunami, from the first shake to the last of the water draining away. It is nothing like a wave: the ground
// shakes, the sirens start, the sea walks out and leaves the bed bare, and minutes later the whole ocean comes in and
// keeps coming. The water itself lives in world/sea.ts; this is what it does to the city: it carries cars, bodies and
// you, floats what floats, and pulls it all back out when it drains.
import * as THREE from "three";
import { arrival, buildTsunami, seaAt, tideAt, TSU_LEN, tsunami } from "../world/sea";
import { heightAt } from "../world/heightmap";
import { Loop, play, sfx } from "./audio";
import type { Wreckage } from "./ruin";
import type { Car } from "../vehicles/car";
import type { Peds } from "./peds";
import type { Player } from "../player/player";

const dice = (n: number) => { const v = Math.sin(n * 91.7 + 4.3) * 43758.5453; return v - Math.floor(v); };
/** the hour (since the first midnight) of the tsunami on this day, or -1: about one day in thirty, never on the first two */
export const quakeOn = (day: number) => (day > 1 && dice(day) < 0.033 ? day * 24 + 8 + dice(day + 0.5) * 11 : -1);

interface Deps {
  peds: Peds; cars: () => Car[]; player: Player; foot: () => boolean; dry: () => boolean; you: THREE.Vector3;
  notify: (html: string, secs?: number) => void; shake: (k: number) => void; sweep: (x: number, z: number, depth: (x: number, z: number) => number) => void;
}

export class Flood {
  /** seconds since the earthquake, or -1 */
  t = -1; private said = 0; private siren = new Loop("siren", 1e5); private roar = new Loop("city", 1e5); private rumbleT = 0; private tick = 0; private last = -1; private end = 0;
  wreck: Wreckage | null = null; private hours = 0;
  constructor(private d: Deps) {}
  get on() { return this.t >= 0; }
  start(at = 0) {
    buildTsunami(); this.t = at; this.said = 0; tsunami.t = Math.max(0, at - 5); this.end = TSU_LEN; this.wreck?.begin();
  }
  stop() { const n = this.wreck?.end(this.hours); this.t = -1; tsunami.t = -1; this.d.player.current.x = this.d.player.current.z = 0; this.siren.set(0); this.roar.set(0); return n; }
  /** how deep the flood stands over the ground */
  depth(x: number, z: number) { const g = heightAt(x, z); return tideAt(x, z) - Math.max(g, 0); }
  /** which way the water runs here, metres a second: in with the front, out as it drains */
  flow(x: number, z: number, out: { x: number; z: number }) {
    const e = 45, a = arrival(x + e, z), b = arrival(x - e, z), c = arrival(x, z + e), d = arrival(x, z - e), h = arrival(x, z);
    out.x = out.z = 0; if (h === Infinity) return out;
    const f = (p: number, q: number) => (p === Infinity ? (q === Infinity ? 0 : h - q) : q === Infinity ? p - h : p - q); let gx = f(a, b), gz = f(c, d); const l = Math.hypot(gx, gz); if (l < 1e-3) return out; gx /= l; gz /= l;
    const s = -h, v = s < 0 ? 0 : s < 12 ? 8.5 : s < 60 ? 6 : s < 105 ? 2 : s < 195 ? -3.6 : s < 215 ? 0 : s < 255 ? 3.5 : s < 420 ? -2.6 : 0; out.x = gx * v; out.z = gz * v; return out;
  }
  update(dt: number, hours: number) {
    this.hours = hours; this.wreck?.update(dt, hours);
    if (this.t < 0) { const day = Math.floor(hours / 24), q = quakeOn(day); if (q > 0 && hours >= q && hours < q + 0.25 && this.last !== day) { this.last = day; this.start(); } return; }
    const D = this.d, y = D.you; this.t += dt; const t = this.t; if (t > 5) tsunami.t = t - 5;
    // the earthquake: far off, long and rolling
    if (t < 9) { const k = Math.sin(Math.min(1, t / 9) * Math.PI); D.shake(0.55 * k); if ((this.rumbleT -= dt) < 0) { this.rumbleT = 1.6; sfx.thunder(0.75); } }
    const say = (n: number, h: string, s = 7) => { if (this.said < n) { this.said = n; D.notify(h, s); } };
    if (t > 3) say(1, "<b>Earthquake</b> · magnitude 8.2, off Cape St Vincent");
    const eta = arrival(y.x, y.z), near = eta !== Infinity, low = heightAt(y.x, y.z) < 10;
    if (t > 13) say(2, "📱 <b>TSUNAMI WARNING</b> · Leave the coast and the riverside now. Go to high ground or an upper floor", 10);
    if (near && t > 20 && eta < 85) say(3, low ? "<b>The sea is drawing back.</b> It is coming: get 10 metres up, now" : "The sea is drawing back", 8);
    if (near && eta < -230) say(4, "A second surge is coming in. Stay up high", 6);
    if (near && eta < -430 || t > this.end) { const n = this.stop(); D.notify(`The sea is back where it belongs. <b>Warning over</b>${n ? ` · ${n.toLocaleString("en-GB")} buildings lost along the coast. Clearing up will take the rest of the day` : ""}`, 10); return; }
    const dry = D.dry(); this.siren.set(t > 12 && eta > -140 ? (dry ? 0.03 : 0.17) : 0, 0.42 + 0.1 * Math.sin(t * 0.35)); // the low civil defence siren
    const close = near ? Math.max(0, 1 - Math.abs(eta) / 34) : 0, here = this.depth(y.x, y.z); this.roar.set((close + (here > 0 && eta < 0 && eta > -190 ? 0.5 : 0)) * (dry ? 0.1 : 0.9), 0.38); if (close > 0.3 && !dry) D.shake(0.12 * close);
    // people down low run for it, away from the water
    if ((this.tick -= dt) < 0) {
      this.tick = 0.3; const f = { x: 0, z: 0 };
      if (t > 14) for (const p of D.peds.peds) { if (!p.alive || p.dead || p.rag) continue; const a = arrival(p.x, p.z); if (a === Infinity || a < -200) continue; if (p.flee < 2) { const q = p.x + 1, g = [heightAt(q + 20, p.z) - heightAt(q - 20, p.z), heightAt(q, p.z + 20) - heightAt(q, p.z - 20)], l = Math.hypot(g[0], g[1]) || 1; D.peds.scare(p, p.x - g[0] / l * 5, p.z - g[1] / l * 5, 12); } if (this.depth(p.x, p.z) > 0.55) { this.flow(p.x, p.z, f); D.peds.limp(p)?.push(f.x, 0.6, f.z, f.x * 0.7, 0.8, f.z * 0.7); p.down = 5; } }
      if (eta < 6 && eta > -330) D.sweep(y.x, y.z, (x, z) => this.depth(x, z));
    }
    // cars: water lifts them (they float for a while, nose down) and the current takes them
    const f = { x: 0, z: 0 };
    for (const c of D.cars()) {
      const p = c.body.translation(), dep = tideAt(p.x, p.z) - p.y; if (dep < 0.25 || c.body.isFixed?.()) { continue; }
      const w = seaAt(p.x, p.z), m = c.spec.mass, v = c.body.linvel(), sub = Math.min(1, (w.y - p.y) / (c.size.y * 0.72)); if (sub <= 0) continue;
      this.flow(p.x, p.z, f); const q = c.quat, nose = new THREE.Vector3(0, 0, c.size.z * 0.3).applyQuaternion(q), k = Math.min(1, dt * 1.6 * sub), age = Math.max(0, 1 - (-arrival(p.x, p.z)) / 260);
      c.body.applyImpulse({ x: (f.x - v.x) * m * k, y: (9.81 * (0.55 + 0.62 * age) * sub * dt - v.y * Math.min(1, dt * 2.4 * sub)) * m, z: (f.z - v.z) * m * k }, true);
      const a = c.body.angvel(), s = Math.exp(-dt * 1.4 * sub); c.body.setAngvel({ x: a.x * s + Math.sin(t * 1.3 + p.x) * dt * 0.35 + nose.z * dt * 0.05, y: a.y * s + Math.sin(t * 0.37 + p.z) * dt * 0.5, z: a.z * s + Math.cos(t * 1.1 + p.z) * dt * 0.35 - nose.x * dt * 0.05 }, true);
      if (dep > 0.9) c.stalled = true;
    }
    // bodies in the water
    for (const p of D.peds.peds) if (p.rag && p.alive) { const dep = this.depth(p.x, p.z); if (dep > 0.3) { this.flow(p.x, p.z, f); p.rag.float(tideAt(p.x, p.z), f.x, f.z, dt); if (dep > 0.6) p.down = Math.max(p.down, 2); } }
    // you
    if (D.foot()) { const dep = this.depth(y.x, y.z); this.flow(y.x, y.z, f); const k = Math.min(1, Math.max(0, (dep - 0.25) / 0.9)); D.player.current.x = f.x * k * 0.8; D.player.current.z = f.z * k * 0.8; if (k > 0.5 && -eta > 0 && -eta < 9 && D.player.state === "foot") { D.player.knockDown(new THREE.Vector3(f.x, 2, f.z), 1.4); D.player.hurt(12); play("crash", 0.4); } } else D.player.current.x = D.player.current.z = 0;
  }
}
