// A football match you can walk into: two sides who hold a shape, look for a pass, dribble, tackle, shoot and save, with
// a ball that flies, bounces and rolls like one. Nobody minds if you run on and have a kick yourself.
import * as THREE from "three";
import { preset } from "../core/settings";
import type { Player } from "../player/player";
import { STADIUM, type Stadium } from "../world/stadium";
import { sfx, Loop, play } from "./audio";
import { folkLoaded, Person } from "./folk";
import { Ragdoll } from "./ragdoll";

const L = STADIUM.L / 2, D = STADIUM.W / 2, GOAL = 3.66, BAR = 2.44, BALL = 0.11;
/** where each of eleven likes to be when their side has the ball in the middle, attacking +x */
const SHAPE: [number, number][] = [[-50, 0], [-32, -22], [-35, -8], [-35, 8], [-32, 22], [-13, -13], [-17, 1], [-12, 14], [9, -21], [13, 1], [9, 21]];
const KIT = [[0xc62f28, 0xf2f0ea, 0xc62f28], [0x1c8f58, 0x15181c, 0x1c8f58], [0xf2c230, 0x1b1d22, 0xf2c230], [0x7a4fd0, 0x7a4fd0, 0xe8e8e8]];
interface Man { p: Person; team: 0 | 1; n: number; keeper: boolean; x: number; z: number; vx: number; vz: number; yaw: number; hx: number; hz: number; kick: number; act: number; top: number; rag: Ragdoll | null; down: number }
const kits = new Map<string, THREE.Material>();
/** shirt, shorts and socks painted onto somebody's everyday clothes, by where on the body they are */
function kit(p: Person, k: number, n: number) {
  p.model.traverse((o) => {
    const m = o as THREE.SkinnedMesh; if (!m.isSkinnedMesh) return; const src = m.material as THREE.MeshStandardMaterial, id = `${src.uuid}:${k}`; let mat = kits.get(id) as THREE.MeshStandardMaterial | undefined;
    if (!mat) { m.geometry.computeBoundingBox(); const [a, b, c] = KIT[k]; mat = src.clone(); mat.onBeforeCompile = (sh) => { sh.uniforms.kA = { value: new THREE.Color(a) }; sh.uniforms.kB = { value: new THREE.Color(b) }; sh.uniforms.kC = { value: new THREE.Color(c) }; sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vKit;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvKit = (bindMatrix * vec4(position, 1.0)).xyz;");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vKit; uniform vec3 kA, kB, kC;").replace("#include <map_fragment>", `#include <map_fragment>
{ vec3 q = vKit; if (abs(q.y) < abs(q.z) * 0.3) q = q.xzy; float h = q.y, w = abs(q.x), lum = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1)); vec3 skin = vec3(0.55, 0.33, 0.22) * (0.8 + 0.4 * lum); float fold = 0.78 + 0.5 * smoothstep(0.0, 0.5, lum);
  if (h > 0.98 && h < 1.5) { if (w < 0.36) diffuseColor.rgb = kA * fold * (1.0 - 0.75 * step(1.455, h) * step(w, 0.09)); else if (w < 0.66) diffuseColor.rgb = skin; } else if (h > 0.62 && h <= 0.98) diffuseColor.rgb = kB * fold; else if (h > 0.44 && h <= 0.62) diffuseColor.rgb = skin; else if (h > 0.1 && h <= 0.44) diffuseColor.rgb = kC * fold * (0.9 + 0.3 * step(0.4, h)); else if (h <= 0.1) diffuseColor.rgb = vec3(0.04); }`); }; mat.customProgramCacheKey = () => "kit"; kits.set(id, mat); }
    m.material = mat;
  }); void n;
}
export class Football {
  men: Man[] = []; ref: Man | null = null; on = false; score = [0, 0]; clock = 0; private ball: THREE.Mesh; b = { x: 0, y: BALL, z: 0, vx: 0, vy: 0, vz: 0 }; private own: Man | null = null; private last: Man | null = null; private free = 0; private stop = 0; private after: (() => void) | null = null; private glee = 0; private gleeT = 0; private t = 0; private think = 0; private spin = new THREE.Vector3(); private roar = new Loop("estadio", 90); private myKick = 0; private to: Man | null = null; private ready = 0;
  constructor(private scene: THREE.Scene, private st: Stadium, private d: { notify(h: string, s?: number): void; player: Player; earn(n: number): void }) {
    const cv = document.createElement("canvas"); cv.width = 256; cv.height = 128; const g = cv.getContext("2d")!; g.fillStyle = "#f4f4f0"; g.fillRect(0, 0, 256, 128); g.fillStyle = "#17191d"; for (let j = 0; j < 4; j++) for (let i = 0; i < 6; i++) { const x = i * 42.7 + (j % 2) * 21, y = 16 + j * 32; g.beginPath(); for (let k = 0; k < 5; k++) g.lineTo(x + Math.cos(k * 1.2566) * 9, y + Math.sin(k * 1.2566) * 8); g.fill(); } const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(BALL, 16, 12), new THREE.MeshStandardMaterial({ map: t, roughness: 0.45 })); this.ball.castShadow = true; this.ball.visible = false; scene.add(this.ball);
  }
  /** is one being played at this hour, and which minute is it */
  static minute(h: number) { const s = h >= 15 && h < 16.8 ? 15 : h >= 20.5 && h < 22.3 ? 20.5 : -1; return s < 0 ? -1 : (h - s) / 1.8 * 90; }
  private start() {
    this.on = true; this.score = [0, 0]; const cast = ["m02", "m04", "m06", "m09", "m17", "m10", "bm2", "bm7", "m05"].filter(folkLoaded); if (!cast.length) return; const q = preset().quality, per = q === "high" ? 11 : q === "medium" ? 9 : 7, pick = per === 11 ? SHAPE.map((_, i) => i) : per === 9 ? [0, 1, 2, 4, 5, 7, 8, 9, 10] : [0, 2, 3, 6, 8, 9, 10];
    for (const team of [0, 1] as const) pick.forEach((i, n) => { const p = new Person(cast[(i * 5 + team * 3) % cast.length], 0.98 + (i % 4) * 0.02); kit(p, i ? team : 2 + team, i + 1); this.scene.add(p.root); const s = team ? -1 : 1; this.men.push({ p, team, n: i + 1, keeper: i === 0, x: SHAPE[i][0] * s, z: SHAPE[i][1] * s, vx: 0, vz: 0, yaw: team ? -1.57 : 1.57, hx: SHAPE[i][0] * s, hz: SHAPE[i][1] * s, kick: 0, act: 0, top: i === 0 ? 5.6 : 6.6 + ((i * 7) % 5) * 0.28, rag: null, down: 0 }); });
    this.ball.visible = true; this.kickoff(Math.random() < 0.5 ? 0 : 1); sfx.whistle(STADIUM.x, STADIUM.z);
  }
  private end() { this.on = false; for (const m of this.men) this.scene.remove(m.p.root); this.men = []; this.own = this.last = this.to = null; this.ball.visible = false; this.roar.set(0); this.st.joy.value = 0; this.st.score("", 0, 0, ""); }
  private kickoff(team: 0 | 1) { Object.assign(this.b, { x: 0, y: BALL, z: 0, vx: 0, vy: 0, vz: 0 }); this.own = null; this.to = null; for (const m of this.men) if (!m.rag) { m.x = Math.sign(m.hx || 1) * Math.max(m.keeper ? 0 : 1.5, Math.abs(m.hx) * 0.92); if (m.team ? m.x < 1 : m.x > -1) m.x = (m.team ? 1 : -1) * 10.2; m.z = m.hz; m.vx = m.vz = 0; } const a = this.men.filter((m) => m.team === team && !m.keeper).sort((p, q) => Math.abs(q.n - 6) - Math.abs(p.n - 6))[0]; if (a) { a.x = team ? 0.9 : -0.9; a.z = 0; } this.stop = 1.6; this.after = null; }
  private strike(m: Man | null, vx: number, vy: number, vz: number) { const b = this.b, v = Math.hypot(vx, vz); b.vx = vx; b.vy = vy; b.vz = vz; this.own = null; this.free = 0.32; if (m) { m.kick = 0.001; this.last = m; m.yaw = Math.atan2(vx, vz); } sfx.kick(STADIUM.x + b.x, STADIUM.z + b.z, Math.min(1, v / 26)); }
  /** a body hits somebody on the pitch */
  hit(x: number, z: number, r: number, vx: number, vz: number) { for (const m of this.men) if (!m.rag && m.p.rig && Math.hypot(m.x + STADIUM.x - x, m.z + STADIUM.z - z) < r) { m.rag = new Ragdoll(m.p, m.x + STADIUM.x, STADIUM.y + 0.07, m.z + STADIUM.z, m.yaw); m.rag.floor = () => STADIUM.y + 0.07; const v = Math.hypot(vx, vz); m.rag.push(vx * 0.8, Math.min(4, v * 0.2), vz * 0.8, vx * 0.4, v * 0.1, vz * 0.4); m.down = 2 + v * 0.15; if (this.own === m) this.own = null; sfx.thud(x, z); } }
  update(dt: number, hour: number, focus: THREE.Vector3, night: number, foot: boolean, car: { x: number; z: number; vx: number; vz: number; r: number } | null) {
    const fx = focus.x - STADIUM.x, fz = focus.z - STADIUM.z, d = Math.hypot(fx, fz), min = Football.minute(hour), near = d < 420; if (min >= 0 && near && !this.on) { if ((this.ready += dt) > 0.4) this.start(); } else if (this.on && (min < 0 || d > 520)) { if (min < 0) { sfx.whistle(STADIUM.x, STADIUM.z, true); if (d < 200) this.d.notify(`Full time: <b>Alfama ${this.score[0]} – ${this.score[1]} Marvila</b>`, 6); } this.end(); this.ready = 0; }
    this.st.update(dt, d, night, min >= -0.5 && min >= 0, this.on && Math.sin(this.t * 0.05) > 0.8 ? 1 : 0); if (!this.on) return;
    this.t += dt; this.clock = min; this.st.score(`${Math.floor(min)}'`, this.score[0], this.score[1], this.gleeT > 0 ? "GOLO!" : "");
    const danger = Math.max(0, (Math.abs(this.b.x) - 22) / 30); this.roar.set(d < 400 ? (0.16 + danger * 0.12 + (this.gleeT > 0 ? 0.3 : 0)) * Math.min(1, 70 / Math.max(35, d)) * 1.6 : 0, 1 + danger * 0.04);
    if ((this.gleeT -= dt) < 0) this.glee = 0; this.st.joy.value += (this.glee - this.st.joy.value) * Math.min(1, dt * 5);
    if (car) this.hit(car.x, car.z, car.r, car.vx, car.vz);
    const step = Math.min(dt, 0.05); this.play(step, foot); this.fly(step, foot);
    // draw them: the near ones move every frame, far ones a few times a second
    let k = 0; for (const m of this.men) { k++; const R = m.p.root; if (m.rag) { m.rag.step(step); m.down -= step; if (m.down < 0 && m.rag.up < 0 && m.rag.still > 0.2) m.rag.getUp(); if (m.rag.up >= 1) { m.yaw = m.rag.yaw; m.x = m.rag.p[0] - STADIUM.x; m.z = m.rag.p[2] - STADIUM.z; m.rag = null; } else { R.position.set(0, 0, 0); R.rotation.set(0, 0, 0); m.p.rig!.rag(m.rag.points()); const q = m.rag.p; m.x = q[0] - STADIUM.x; m.z = q[2] - STADIUM.z; continue; } }
      if (m.kick > 0) { m.kick += dt / 0.42; if (m.kick > 1) m.kick = 0; } m.p.pose.kick = m.kick; R.position.set(STADIUM.x + m.x, STADIUM.y + 0.07, STADIUM.z + m.z); R.rotation.y = m.yaw; const e = Math.hypot(m.x - fx, m.z - fz); m.p.detail(e < 22, e < 40); m.act += dt; if (e < 40 || (k + Math.floor(this.t * 60)) % (e < 90 ? 2 : 4) === 0) { m.p.animate(m.act, Math.hypot(m.vx, m.vz)); m.act = 0; } }
    this.ball.position.set(STADIUM.x + this.b.x, STADIUM.y + 0.07 + this.b.y, STADIUM.z + this.b.z); const v = Math.hypot(this.b.vx, this.b.vz); if (v > 0.1) { this.spin.set(this.b.vz / v, 0, -this.b.vx / v); this.ball.rotateOnWorldAxis(this.spin, v * dt / BALL * 0.7); }
  }
  private play(dt: number, foot: boolean) {
    const b = this.b, men = this.men, go = (m: Man, x: number, z: number, v: number) => { const dx = x - m.x, dz = z - m.z, l = Math.hypot(dx, dz), s = Math.min(v, l * 1.6), k = Math.min(1, dt * 3.2); m.vx += (l > 0.15 ? dx / l * s : 0) * k - m.vx * k; m.vz += (l > 0.15 ? dz / l * s : 0) * k - m.vz * k; };
    if (this.stop > 0) { this.stop -= dt; for (const m of men) if (!m.rag) { if (this.glee && m.team === (this.glee < 0 ? 0 : 1) && !m.keeper) { const c = this.last ?? m; go(m, m === c ? Math.sign(b.x) * (L - 3) : c.x + Math.sin(m.n) * 2, m === c ? 24 : c.z + Math.cos(m.n) * 2, 5); m.p.pose.handsUp += (1 - m.p.pose.handsUp) * dt * 3; } else { go(m, m.hx * 0.92, m.hz, 1.8); m.p.pose.handsUp *= 1 - Math.min(1, dt * 4); } } this.move(dt); if (this.stop <= 0) { this.after?.(); this.after = null; for (const m of men) m.p.pose.handsUp = 0; } return; }
    this.think -= dt; this.free -= dt; const lead = 0.35, ax = b.x + b.vx * lead, az = b.z + b.vz * lead;
    // somebody gets to it
    if (!this.own && this.free < 0 && b.y < 1.5) { let w: Man | null = null, wd = 1.15; for (const m of men) if (!m.rag) { const q = Math.hypot(m.x - b.x, m.z - b.z); const g = m === this.to ? q * 0.62 : q; if (g < wd && (m !== this.last || this.free < -0.5)) { wd = g; w = m; } } if (w) { const fast = Math.hypot(b.vx, b.vz); if (fast > 17 && Math.random() < 0.5) { b.vx *= -0.25; b.vz = (Math.random() - 0.5) * 8; b.vy = 2; this.free = 0.25; } else { this.own = w; this.to = null; this.last = w; this.think = 0.25 + Math.random() * 0.5; } } }
    const o = this.own; let chase: (Man | null)[] = [null, null]; for (const t of [0, 1]) { let q = 1e9; for (const m of men) if (m.team === t && !m.rag && (!m.keeper || (Math.abs(b.x - m.hx) < 15 && Math.abs(b.z) < 18))) { const e = Math.hypot(m.x - ax, m.z - az); if (e < q) { q = e; chase[t] = m; } } }
    for (const m of men) { if (m.rag) continue; const s = m.team ? -1 : 1;
      if (m === o) { this.carry(m, s, dt, go); continue; }
      if (m.keeper) { const gx = -s * L, dx = b.x - gx, far = Math.min(4.5, Math.abs(dx) * 0.13), shot = !o && Math.sign(b.vx) === -s && Math.abs(b.vx) > 9 && Math.abs(dx) < 26; let tz = Math.max(-2.9, Math.min(2.9, b.z * 0.24)), v = 3.5; if (shot) { const tt = Math.abs(dx) / Math.abs(b.vx); tz = Math.max(-3.4, Math.min(3.4, b.z + b.vz * tt * 0.72)); v = this.free > 0.12 ? 1.5 : 5.2; } if (chase[m.team] === m && !shot && Math.hypot(b.x - m.x, b.z - m.z) < 9) go(m, ax, az, 7); else go(m, gx + s * far, tz, v); m.p.pose.handsUp += ((shot && b.y > 0.9 ? 0.9 : 0) - m.p.pose.handsUp) * Math.min(1, dt * 9);
        if (!o && this.free < 0.1 && Math.hypot(b.x - m.x, b.z - m.z) < (b.y > 1.7 ? 0.8 : 1.12) && b.y < 2.4 && Math.hypot(b.vx, b.vz) > 9) { if (Math.random() < 0.6) { this.own = m; this.last = m; this.think = 1.4; play("golo", 0.12, STADIUM.x + m.x, STADIUM.z + m.z, 0.85, 1.6); } else { b.vx *= -0.4; b.vz += (Math.random() < 0.5 ? -1 : 1) * 8; b.vy = 3; this.free = 0.3; } } continue; }
      if (this.to === m && !o) { go(m, ax, az, m.top); continue; }
      if (chase[m.team] === m && (!o || o.team !== m.team)) { go(m, o ? o.x + o.vx * 0.3 : ax, o ? o.z + o.vz * 0.3 : az, o ? m.top * 0.86 : m.top); if (o && !o.keeper && Math.hypot(o.x - m.x, o.z - m.z) < 1.15 && Math.random() < dt * 0.55) { this.strike(null, s * (3 + Math.random() * 5), 0.5, (Math.random() - 0.5) * 9); this.last = m; m.kick = 0.001; } continue; }
      // hold the shape, drift with the ball, look for space when your side has it
      const mine = o ? o.team === m.team : false, px = Math.max(-L + 4, Math.min(L - 4, m.hx * 0.8 + b.x * 0.5 + (mine ? s * 15 : -s * 5))), pz = Math.max(-D + 2, Math.min(D - 2, m.hz * (mine ? 1.1 : 0.8) + b.z * 0.28 + Math.sin(this.t * 0.4 + m.n * 2 + m.team) * 3.5)); const l = Math.hypot(px - m.x, pz - m.z); go(m, px, pz, l > 14 ? m.top * 0.92 : l > 5 ? 4.6 : 1.7);
    }
    // they keep out of each other, and out of you
    const P = this.d.player.pos, ux = P.x - STADIUM.x, uz = P.z - STADIUM.z; for (let i = 0; i < men.length; i++) { const m = men[i]; if (m.rag) continue; for (let j = i + 1; j < men.length; j++) { const q = men[j], dx = q.x - m.x, dz = q.z - m.z, e = Math.hypot(dx, dz); if (e < 0.75 && e > 0.01 && !q.rag) { const p = (0.75 - e) / e * 0.5; m.x -= dx * p; m.z -= dz * p; q.x += dx * p; q.z += dz * p; } } if (foot) { const dx = m.x - ux, dz = m.z - uz, e = Math.hypot(dx, dz); if (e < 0.7 && e > 0.01 && Math.abs(P.y - STADIUM.y) < 1.5) { m.x = ux + dx / e * 0.7; m.z = uz + dz / e * 0.7; } } }
    this.move(dt);
  }
  private move(dt: number) { for (const m of this.men) if (!m.rag) { m.x = Math.max(-57, Math.min(57, m.x + m.vx * dt)); m.z = Math.max(-37.4, Math.min(37.4, m.z + m.vz * dt)); const v = Math.hypot(m.vx, m.vz), y = v > 0.7 ? Math.atan2(m.vx, m.vz) : Math.atan2(this.b.x - m.x, this.b.z - m.z), a = y - m.yaw; if (m.kick <= 0 || m.kick > 0.5) m.yaw += Math.atan2(Math.sin(a), Math.cos(a)) * Math.min(1, dt * 7); } }
  private carry(m: Man, s: number, dt: number, go: (m: Man, x: number, z: number, v: number) => void) {
    const b = this.b, gx = s * L, dg = Math.hypot(gx - m.x, m.z); let press = 9; for (const q of this.men) if (q.team !== m.team && !q.rag) press = Math.min(press, Math.hypot(q.x - m.x - s * 0.8, q.z - m.z));
    go(m, m.keeper ? m.x : gx - s * 6, m.keeper ? m.z : m.z * 0.75 + Math.sin(this.t * 0.7 + m.n) * 9, m.keeper ? 1 : press < 3 ? m.top * 0.98 : m.top * 0.84);
    // the ball a touch ahead of the feet, nudged on every other stride
    const v = Math.hypot(m.vx, m.vz), f = 0.55 + 0.35 * (0.5 + 0.5 * Math.sin(this.t * 7)) * Math.min(1, v / 5), tx = m.x + Math.sin(m.yaw) * f, tz = m.z + Math.cos(m.yaw) * f, k = Math.min(1, dt * 14); if (m.keeper) { b.x = m.x + Math.sin(m.yaw) * 0.35; b.z = m.z + Math.cos(m.yaw) * 0.35; b.y = 1.1; } else { b.x += (tx - b.x) * k; b.z += (tz - b.z) * k; b.y = BALL; } b.vx = m.vx; b.vz = m.vz; b.vy = 0;
    if (this.think > 0) return; this.think = 0.45 + Math.random() * 0.6;
    if (!m.keeper && dg < 31 && Math.abs(gx - m.x) > 2 && Math.random() < (dg < 21 ? 0.95 : 0.5)) { const tz = (Math.random() < 0.5 ? -1 : 1) * (1 + Math.random() * 3.3), h = 21 + Math.random() * 7, l = Math.hypot(gx - b.x, tz - b.z); this.strike(m, (gx - b.x) / l * h, 1 + Math.random() * 4.6 * Math.min(1, dg / 16), (tz - b.z) / l * h); return; }
    if (press > 3.2 && !m.keeper && Math.random() < 0.7) return;
    let best: Man | null = null, bs = -1e9; for (const q of this.men) if (q.team === m.team && q !== m && !q.keeper && !q.rag) { const dx = q.x - m.x, dz = q.z - m.z, l = Math.hypot(dx, dz); if (l < 5 || l > (m.keeper ? 48 : 36)) continue; let open = 9; for (const e of this.men) if (e.team !== m.team) { const t = Math.max(0, Math.min(1, ((e.x - m.x) * dx + (e.z - m.z) * dz) / (l * l))); open = Math.min(open, Math.hypot(m.x + dx * t - e.x, m.z + dz * t - e.z)); } const sc = dx * s * 0.6 + Math.min(open, 4) * 4.5 - l * 0.16 + Math.random() * 5; if (sc > bs) { bs = sc; best = q; } }
    if (!best) return; const l = Math.hypot(best.x - b.x, best.z - b.z), t0 = l / 15, X = Math.max(-L + 3, Math.min(L - 3, best.x + best.vx * t0 + (m.keeper ? 0 : s * 2.5))), Z = best.z + best.vz * t0, q = Math.hypot(X - b.x, Z - b.z), sp = Math.min(25, 7.5 + q * 0.52), er = (Math.random() - 0.5) * 0.09, dx = (X - b.x) / q, dz = (Z - b.z) / q; b.y = Math.min(b.y, 0.4); this.strike(m, (dx - dz * er) * sp, q > 21 || m.keeper ? 6 + q * 0.06 : 0.3, (dz + dx * er) * sp); this.to = best;
  }
  private fly(dt: number, foot: boolean) {
    const b = this.b, P = this.d.player, ux = P.pos.x - STADIUM.x, uz = P.pos.z - STADIUM.z; this.myKick -= dt;
    // you
    if (foot && this.myKick < 0 && P.state === "foot" && Math.abs(P.pos.y - STADIUM.y) < 1 && b.y < 1.2) { const dx = b.x - ux, dz = b.z - uz, e = Math.hypot(dx, dz); if (e < 0.85) { const v = P.speed, h = v > 5 ? 21 : v > 1 ? 9 : 4, fx = Math.sin(P.facing), fz = Math.cos(P.facing); this.myKick = 0.45; this.strike(null, fx * h, v > 5 ? 3.6 : 0.6, fz * h); this.last = null; P.person.pose.kick = 0.001; } } if (P.person.pose.kick) { P.person.pose.kick += dt / 0.42; if (P.person.pose.kick > 1) P.person.pose.kick = 0; }
    if (this.own || this.stop > 0 && !this.glee) return;
    const v = Math.hypot(b.vx, b.vz, b.vy), drag = 0.011 * v; b.vx -= b.vx * drag * dt; b.vz -= b.vz * drag * dt; b.vy -= (9.81 + b.vy * drag) * dt; const x0 = b.x; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
    if (b.y < BALL) { b.y = BALL; b.vy = b.vy < -1 ? -b.vy * 0.62 : 0; const r = Math.max(0, 1 - dt * (0.45 + 1.6 / Math.max(1, Math.hypot(b.vx, b.vz)))); b.vx *= r; b.vz *= r; }
    if (this.stop > 0) { const e = Math.sign(b.x); if (Math.abs(b.x) > L + 1.6) { b.x = e * (L + 1.6); b.vx *= -0.1; b.vz *= 0.3; } return; } // caught by the net
    const e = Math.sign(b.x); if (Math.abs(b.x) > L && Math.abs(x0) <= L) { for (const z of [-GOAL, GOAL]) if (Math.abs(b.z - z) < 0.17 && b.y < BAR) { b.x = e * (L - 0.1); b.vx *= -0.65; b.vz += (Math.random() - 0.5) * 5; this.free = 0.2; sfx.punch(STADIUM.x + b.x, STADIUM.z + b.z); return; } if (Math.abs(b.y - BAR) < 0.15 && Math.abs(b.z) < GOAL) { b.x = e * (L - 0.1); b.vx *= -0.55; b.vy = 2; this.free = 0.2; sfx.punch(STADIUM.x + b.x, STADIUM.z + b.z); return; }
      if (Math.abs(b.z) < GOAL && b.y < BAR) { const t = e > 0 ? 0 : 1, me = !this.last; this.score[t]++; this.glee = t ? 1 : -1; this.gleeT = 7; this.stop = 7.5; b.vx *= 0.35; this.after = () => this.kickoff(t ? 0 : 1); play("golo", 1, undefined, undefined, 1) || sfx.cash(); sfx.whistle(STADIUM.x, STADIUM.z); const dd = Math.hypot(ux, uz); if (dd < 220) this.d.notify(me ? `<b>YOU SCORED!</b> The whole stadium is on its feet` : `<b>GOLO!</b> Alfama ${this.score[0]} – ${this.score[1]} Marvila`, 5); if (me) this.d.earn(100); return; } }
    if (Math.abs(b.x) > L + 0.4 || Math.abs(b.z) > D + 0.3) { // out: a throw, a corner or a goal kick
      const t: 0 | 1 = this.last ? (this.last.team ? 0 : 1) : Math.random() < 0.5 ? 0 : 1, end = Math.abs(b.x) > L + 0.4, own = end && (t ? e > 0 : e < 0), bx = end ? (own ? e * (L - 5.5) : e * (L - 0.5)) : Math.max(-L + 1, Math.min(L - 1, b.x)), bz = end ? (own ? Math.sign(b.z) * 5 : Math.sign(b.z) * (D - 0.5)) : Math.sign(b.z) * (D - 0.2); sfx.whistle(STADIUM.x + b.x, STADIUM.z + b.z); this.stop = 1.3; this.after = () => { Object.assign(b, { x: bx, y: BALL, z: bz, vx: 0, vy: 0, vz: 0 }); const m = this.men.filter((q) => q.team === t && !q.rag && (!end || !own || q.keeper)).sort((p, q) => Math.hypot(p.x - bx, p.z - bz) - Math.hypot(q.x - bx, q.z - bz))[0]; if (m) { m.x = bx - Math.sign(bx) * 0.4; m.z = bz; this.own = m; this.last = m; this.think = 0.7; } }; }
  }
}
