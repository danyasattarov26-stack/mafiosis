// The weather: showers that come in off the Atlantic, heavy enough to darken the streets, fill the puddles and send
// the thunder rolling over the river. The drops live on the graphics card (one draw call), in a box that follows the
// camera; splashes land round your feet. Everything else (sky, ground, umbrellas, grip) reads `weather.rain`.
import * as THREE from "three";
import { preset } from "../core/settings";
import { rayStatic } from "../core/physics";
import { groundAt } from "./passeio";
import { sea, storm } from "./sea";
import { sfx, Loop } from "../game/audio";

export type Sky = "auto" | "dry" | "rain" | "storm";
export const weather = {
  /** how hard it's raining now, 0…1, and what the sky is set to */
  rain: 0, set: "auto" as Sky,
  /** water standing on the ground: follows the rain, drains away slowly */
  wet: 0.55,
  /** a flash of lightning, 1 → 0 */
  flash: 0,
};
const hash = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
/** the forecast: how hard it rains `h` hours after the first midnight (blocks of two hours) */
export function rainAt(h: number) { if (storm(h) > 5) return 1; // the big swells come with their storm
  const b = Math.floor(h / 2), f = h / 2 - b, of = (k: number) => { const r = hash(k); return k < 10 ? 0 : r > 0.88 ? 1 : r > 0.66 ? 0.6 : 0; }; // it's dry on your first evening until eight
  const a = of(b), n = of(b + 1); return f < 0.8 ? a : a + (n - a) * (f - 0.8) / 0.2;
}
export const wantRain = (h: number) => (weather.set === "dry" ? 0 : weather.set === "rain" ? 0.65 : weather.set === "storm" ? 1 : rainAt(h));

const BOX = new THREE.Vector3(34, 22, 34);
const VS = `
attribute vec4 aSeed; uniform vec3 uCam; uniform vec3 uBox; uniform float uT; uniform float uRain; uniform vec2 uWind; uniform float uClear; varying float vA; varying vec2 vQ;
void main(){
  float sp = 9.0 + aSeed.w * 4.0; vec3 v = vec3(uWind.x, -sp, uWind.y);
  vec3 p = aSeed.xyz * uBox + v * uT; p = mod(p - uCam + uBox * 0.5, uBox) - uBox * 0.5 + uCam;
  vec3 dir = normalize(v), side = normalize(cross(dir, uCam - p));
  float len = 0.34 + aSeed.w * 0.3, d = distance(p, uCam);
  p += side * position.x * (0.009 + d * 0.0016) + dir * position.y * len; vQ = position.xy;
  vA = step(fract(aSeed.w * 7.31), uRain) * smoothstep(0.6, 2.2, d) * (1.0 - smoothstep(10.0, 17.0, d)) * smoothstep(uClear - 0.5, uClear + 0.5, length(p.xz - uCam.xz));
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); if (vA < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;
const FS = `uniform vec3 uCol; varying float vA; varying vec2 vQ; void main(){ float a = clamp(vA, 0.0, 1.0) * max(0.0, 1.0 - abs(vQ.x) * 2.0) * max(0.0, 1.0 - vQ.y * vQ.y * 4.0) * 0.6; /* thinner than a pixel, a drop is sampled outside itself */ gl_FragColor = vec4(uCol, a);
#include <tonemapping_fragment>
#include <colorspace_fragment>
}`;

export class Weather {
  private drops: THREE.Mesh; private u: Record<string, THREE.IUniform>;
  private rings: THREE.InstancedMesh; private rt: Float32Array; private rn = 0; private rAt: THREE.Vector4[] = [];
  private loop = new Loop("chuva"); private boltT = 14; private late: { t: number; far: number }[] = []; private coverT = 0; private covered = false; private m = new THREE.Matrix4();
  constructor(private scene: THREE.Scene) {
    const q = preset().quality, n = q === "high" ? 8000 : q === "medium" ? 4200 : 1500, g = new THREE.InstancedBufferGeometry(), p = new THREE.PlaneGeometry(1, 1), s = new Float32Array(n * 4);
    g.index = p.index; g.setAttribute("position", p.attributes.position); for (let i = 0; i < s.length; i++) s[i] = Math.random();
    g.setAttribute("aSeed", new THREE.InstancedBufferAttribute(s, 4)); g.instanceCount = n;
    this.u = { uCam: { value: new THREE.Vector3() }, uBox: { value: BOX }, uT: { value: 0 }, uRain: { value: 0 }, uWind: { value: new THREE.Vector2(1.6, 0.5) }, uClear: { value: 0 }, uCol: { value: new THREE.Color() } };
    this.drops = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, uniforms: this.u, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    this.drops.frustumCulled = false; this.drops.visible = false; this.drops.renderOrder = 8; scene.add(this.drops);
    const k = q === "high" ? 150 : q === "medium" ? 90 : 36, rg = new THREE.RingGeometry(0.55, 1, 12); rg.rotateX(-Math.PI / 2);
    this.rings = new THREE.InstancedMesh(rg, new THREE.MeshBasicMaterial({ color: 0xcfdbe4, transparent: true, opacity: 0.3, depthWrite: false }), k); this.rings.frustumCulled = false; this.rings.visible = false; this.rings.renderOrder = 3; scene.add(this.rings);
    this.rt = new Float32Array(k); for (let i = 0; i < k; i++) { this.rt[i] = Math.random(); this.rAt.push(new THREE.Vector4()); }
  }
  /** `h`: hours since the first midnight; `dry`: underground or in a shop */
  update(dt: number, h: number, cam: THREE.Camera, focus: THREE.Vector3, dry: boolean, night: number, high: number) {
    const w = weather, want = wantRain(h);
    w.rain += Math.sign(want - w.rain) * Math.min(Math.abs(want - w.rain), dt / 14);
    w.wet += ((w.rain > 0.05 ? 0.8 + w.rain * 0.2 : 0.55) - w.wet) * (1 - Math.exp(-dt / (w.rain > 0.05 ? 9 : 50)));
    w.flash = Math.max(0, w.flash - dt * 3.2);
    this.u.uWind.value.set(1.2 + sea.wind * 2.6 * w.rain, 0.4 - sea.wind * w.rain * 1.2);
    const falls = w.rain > 0.02 && !dry && high < 900;
    if ((this.coverT -= dt) < 0) { this.coverT = 0.25; this.covered = falls && rayStatic(cam.position.x, cam.position.y + 0.3, cam.position.z, 0, 1, 0, 30) >= 0; }
    // lightning when it really pours; the thunder follows as late as it is far
    if (w.rain > 0.85) { if ((this.boltT -= dt) < 0) { this.boltT = 9 + Math.random() * 22; const far = Math.random(); w.flash = dry ? 0 : 1 - far * 0.55; this.late.push({ t: 0.4 + far * 3.6, far }); } }
    for (let i = this.late.length - 1; i >= 0; i--) if ((this.late[i].t -= dt) <= 0) sfx.thunder(this.late.splice(i, 1)[0].far);
    this.loop.set(w.rain > 0.02 ? w.rain * (dry ? 0.1 : this.covered ? 0.3 : 0.5) * Math.max(0, 1 - high / 1200) : 0, 1);
    this.drops.visible = falls; this.rings.visible = falls && high < 25; if (!falls) return;
    const u = this.u; (u.uCam.value as THREE.Vector3).copy(cam.position); u.uT.value = (u.uT.value + dt) % 1000; u.uRain.value = 0.2 + w.rain * 0.8; u.uClear.value += ((this.covered ? 7 : 0) - u.uClear.value) * Math.min(1, dt * 5);
    (u.uCol.value as THREE.Color).setRGB(0.62, 0.7, 0.78).multiplyScalar(1 - night * 0.62 + w.flash);
    if (!this.rings.visible) return;
    const N = Math.floor(this.rt.length * w.rain), life = 0.42;
    for (let i = 0; i < this.rt.length; i++) {
      if ((this.rt[i] += dt / life) >= 1) { // the next drop lands somewhere else
        this.rt[i] %= 1; const a = Math.random() * 6.283, r = 0.8 + Math.sqrt(Math.random()) * 11, x = focus.x + Math.cos(a) * r, z = focus.z + Math.sin(a) * r; this.rAt[i].set(x, Math.max(0.05, groundAt(x, z)) + 0.03, z, this.covered && r < 7 ? 0 : 0.03 + Math.random() * 0.05);
      }
      const p = this.rAt[i], f = this.rt[i], s = i < N ? p.w * (0.3 + f * 1.5) * (f > 0.8 ? (1 - f) * 5 : 1) : 0; this.m.makeScale(s, 1, s).setPosition(p.x, p.y, p.z); this.rings.setMatrixAt(i, this.m);
    }
    this.rings.instanceMatrix.needsUpdate = true; void this.rn;
  }
}

/** an umbrella, open, its handle where the right hand is (person space) */
const CANOPY = [0x16181d, 0x16181d, 0x24324f, 0x7d1f2a, 0x2d4a3a, 0xb8912f, 0x5a6470]; let geo: { top: THREE.BufferGeometry; pole: THREE.BufferGeometry } | null = null; const mats = new Map<number, THREE.MeshStandardMaterial>(); let poleMat: THREE.MeshStandardMaterial | null = null;
export function umbrella() {
  if (!geo) {
    // eight panels, pulled in a little between the ribs
    const P: number[] = [], I: number[] = [], R = 0.54, A = 24, D = 5;
    for (let j = 0; j <= D; j++) for (let i = 0; i < A; i++) { const f = j / D, a = i / A * 6.2832, rib = Math.abs(((i / 3) % 1) - 0.5) * 2, r = R * f * (0.93 + 0.07 * rib); P.push(Math.cos(a) * r, -0.23 * f * f - (1 - rib) * 0.012 * f, Math.sin(a) * r); }
    for (let j = 0; j < D; j++) for (let i = 0; i < A; i++) { const a = j * A + i, b = j * A + (i + 1) % A; I.push(a, b, a + A, b, b + A, a + A); }
    const top = new THREE.BufferGeometry(); top.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); top.setIndex(I); top.computeVertexNormals(); top.translate(0, 0.86, 0);
    geo = { top, pole: new THREE.CylinderGeometry(0.008, 0.008, 0.98, 6).translate(0, 0.4, 0) };
  }
  const c = CANOPY[Math.floor(Math.random() * CANOPY.length)]; let m = mats.get(c); if (!m) mats.set(c, (m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.55, side: THREE.DoubleSide })));
  poleMat ??= new THREE.MeshStandardMaterial({ color: 0x77797d, roughness: 0.35, metalness: 0.7 });
  const g = new THREE.Group(), t = new THREE.Mesh(geo.top, m); t.castShadow = true; g.add(t, new THREE.Mesh(geo.pole, poleMat)); g.position.set(-0.13, 1.18, 0.3); g.rotation.set(-0.12, 0, -0.1); return g;
}
