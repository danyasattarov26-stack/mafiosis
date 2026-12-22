// The wave map in the phone: a piece of the coast as a small 3D model, land in relief and the sea moving, coloured by
// how big the waves are right now (green = small … dark red = huge). It reads the same sea the game runs on; close in,
// the waves you see are the very waves out there.
import * as THREE from "three";
import { WORLD_W, WORLD_X0, WORLD_Z0, HEIGHT_RES, WORLD_D } from "../config";
import { heightAt, HNX, HNZ } from "../world/heightmap";
import { DEEP, sea, seaData, TRAINS } from "../world/sea";
import { mapCanvas, MAP_PX, mx, mz } from "./mapArt";

/** wave height → colour; the legend uses the same stops */
export const RAMP: [number, string][] = [[0, "#1fae5b"], [1.2, "#7fcf4b"], [2.6, "#ffd83a"], [4.5, "#ff962b"], [7, "#ee3b26"], [11, "#a3121c"], [16, "#5c0610"], [20, "#33020a"]];
export function rampCss(h: number) {
  const c = new THREE.Color(RAMP[0][1]); for (let i = 1; i < RAMP.length; i++) if (h > RAMP[i - 1][0]) c.set(RAMP[i - 1][1]).lerp(new THREE.Color(RAMP[i][1]), Math.min(1, (h - RAMP[i - 1][0]) / (RAMP[i][0] - RAMP[i - 1][0]))); return `#${c.getHexString()}`;
}
const v3 = (c: string) => { const k = new THREE.Color(c); return `vec3(${k.r.toFixed(4)},${k.g.toFixed(4)},${k.b.toFixed(4)})`; };
const N = 340;
const VS = `attribute vec3 aG; uniform vec2 uC; uniform float uView, uExL, uExW, uAnim; uniform float uSwellNow; uniform vec3 uTrain;
varying vec3 vP, vN; varying float vH, vLand, vF, vBr, vSkirt; varying vec2 vUv2;
void main(){
  vec2 p = uC + position.xz*uView; float d = aG.y, e = aG.z; vUv2 = position.xz + 0.5; vSkirt = position.y;
  float want = uSwellNow*e, lim = 0.5*d + 0.02, r = want/lim, st = smoothstep(0.35, 0.95, r), H = min(want*(1.0 + 0.35*st), lim*1.15);
  vec2 S = vec2(0.893, -0.45); float s = dot(p, S), q = dot(p, vec2(0.45, 0.893));
  // from far off the waves are drawn larger and further apart than they are; from 1.6 km in they are the real ones
  float L0 = uTrain.x, L = max(L0, uView/17.0), m = 92.0/L, near = step(L, L0 + 0.5), g = 92.0/L0;
  float ph = near > 0.5 ? (uTrain.y*s - uTrain.z*uTimeS + 0.6*sin(q*0.011*g + 0.4) + 0.3*sin(q*0.031*g + s*0.004*g))/6.2831853 : (s*m/92.0 - uAnim*0.42 + 0.16*sin(q*m*0.011 + 0.4) + 0.07*sin(q*m*0.031 + s*m*0.013));
  float n = floor(ph + 0.5), c = ph - n; H *= near > 0.5 ? 0.66 + 0.22*sin(n*1.9 + q*0.007*g) + 0.12*sin(n*4.3 + q*0.023*g) : 0.8 + 0.2*sin(n*1.9 + q*m*0.02);
  float xs = min(0.5, abs(c)*(c > 0.0 ? mix(1.0, 1.9, st) : 1.0)), f = pow(0.5 + 0.5*cos(6.2831853*xs), mix(1.4, 2.1, st));
  vH = min(want*(1.0 + 0.35*st), max(lim*1.15, want*0.35*step(0.05, d))); vF = f; vBr = smoothstep(0.86, 1.35, r)*step(0.0, c)*f; vLand = aG.x;
  float y = aG.x > 0.4 ? aG.x*uExL + 0.002*uView : H*(f - 0.25)*uExW; y = position.y < 0.0 ? -0.045*uView : y;
  // the slope along the swell, from the shape itself
  float x2 = 6.2831853*xs, gp = mix(1.4, 2.1, st), dy = H*uExW*gp*pow(max(0.5 + 0.5*cos(x2), 1e-4), gp - 1.0)*0.5*sin(x2)*sign(c)*6.2831853*(c > 0.0 ? mix(1.0, 1.9, st) : 1.0)/L*step(abs(c)*(c > 0.0 ? mix(1.0, 1.9, st) : 1.0), 0.5);
  vN = normalize(vec3(S.x*dy, 1.0, S.y*dy));
  vP = vec3(position.x, y/uView, position.z); gl_Position = projectionMatrix*modelViewMatrix*vec4(vP, 1.0);
}`.replace(/uTimeS/g, "uTime");
const FS = `varying vec3 vP, vN; varying float vH, vLand, vF, vBr, vSkirt; varying vec2 vUv2; uniform sampler2D uMap; uniform vec3 uYou;
vec3 ramp(float h){ vec3 c = ${v3(RAMP[0][1])}; ${RAMP.slice(1).map(([h, c], i) => `c = mix(c, ${v3(c)}, clamp((h - ${RAMP[i][0].toFixed(1)})/${(h - RAMP[i][0]).toFixed(1)}, 0.0, 1.0));`).join(" ")} return c; }
void main(){
  vec3 n = vLand > 0.4 || vSkirt < 0.0 ? normalize(cross(dFdx(vP), dFdy(vP))) : normalize(vN); if (n.y < 0.0) n = -n; float l = 0.42 + 0.75*max(dot(n, normalize(vec3(-0.55, 0.62, -0.35))), 0.0);
  vec3 c = vLand > 0.4 ? texture2D(uMap, vUv2).rgb*(0.35 + 0.8*l) : ramp(vH)*(0.62 + 0.55*vF)*l*1.15 + vec3(0.16)*pow(vF, 6.0);
  if (vLand <= 0.4) c = mix(c, vec3(1.0), vBr*0.75);
  if (vSkirt < -0.25) c *= 0.35;
  float you = length(vUv2 - uYou.xy); c = mix(c, vec3(1.0), smoothstep(0.013, 0.011, you)); c = mix(c, vec3(0.08, 0.42, 1.0), smoothstep(0.009, 0.007, you));
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`;

export class WaveMap {
  private r: THREE.WebGLRenderer; private scene = new THREE.Scene(); private cam = new THREE.PerspectiveCamera(34, 1, 0.01, 20);
  private geo = new THREE.BufferGeometry(); private mat: THREE.ShaderMaterial; private art = document.createElement("canvas"); private tex: THREE.CanvasTexture;
  x = -12000; z = 2000; view = 46000; yaw = 0.35; pitch = 0.82;
  private goal = { x: this.x, z: this.z, view: this.view }; private built = ""; private t = 0;
  constructor(public canvas: HTMLCanvasElement) {
    this.r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }); this.r.setPixelRatio(Math.min(2, devicePixelRatio));
    this.art.width = this.art.height = 1024; this.tex = new THREE.CanvasTexture(this.art); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.flipY = false; this.tex.anisotropy = 4;
    // the outermost ring is the side wall of the block
    const M = N + 2, pos = new Float32Array(M * M * 3), idx: number[] = [], at = (i: number) => Math.min(N - 1, Math.max(0, i - 1)) / (N - 1) - 0.5;
    for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) { const k = (j * M + i) * 3; pos[k] = at(i); pos[k + 1] = i === 0 || j === 0 || i === M - 1 || j === M - 1 ? -1 : 0; pos[k + 2] = at(j); }
    for (let j = 0; j < M - 1; j++) for (let i = 0; i < M - 1; i++) { const p = j * M + i; idx.push(p, p + M, p + 1, p + 1, p + M, p + M + 1); }
    this.geo.setAttribute("position", new THREE.BufferAttribute(pos, 3)); this.geo.setAttribute("aG", new THREE.BufferAttribute(new Float32Array(M * M * 3), 3)); this.geo.setIndex(idx);
    this.mat = new THREE.ShaderMaterial({ vertexShader: "uniform float uTime;\n" + VS, fragmentShader: FS, side: THREE.DoubleSide, uniforms: { uTime: { value: 0 }, uAnim: { value: 0 }, uC: { value: new THREE.Vector2() }, uView: { value: 1 }, uExL: { value: 1 }, uExW: { value: 1 }, uSwellNow: { value: 1 }, uTrain: { value: new THREE.Vector3() }, uMap: { value: this.tex }, uYou: { value: new THREE.Vector3(-1, -1, 0) } } });
    const m = new THREE.Mesh(this.geo, this.mat); m.frustumCulled = false; this.scene.add(m);
  }
  fly(x: number, z: number, view: number) { this.goal = { x, z, view }; }
  /** slide the map by a share of the screen, as seen from the current side */
  pan(dx: number, dy: number) { const c = Math.cos(this.yaw), s = Math.sin(this.yaw), k = this.goal.view * 1.05; this.goal.x -= (dx * c + dy * s * 1.4) * k; this.goal.z -= (-dx * s + dy * c * 1.4) * k; this.clamp(); }
  zoom(f: number) { this.goal.view = Math.min(56000, Math.max(700, this.goal.view * f)); this.clamp(); }
  private clamp() { const g = this.goal, h = g.view * 0.4; g.x = Math.min(WORLD_X0 + WORLD_W - h, Math.max(WORLD_X0 + h, g.x)); g.z = Math.min(WORLD_Z0 + WORLD_D - h, Math.max(WORLD_Z0 + h, g.z)); }
  private build() {
    const key = `${this.x | 0},${this.z | 0},${this.view | 0}`; if (key === this.built) return; this.built = key;
    const a = this.geo.attributes.aG as THREE.BufferAttribute, p = this.geo.attributes.position as THREE.BufferAttribute, o = a.array as Float32Array, px = seaData.px;
    for (let k = 0; k < p.count; k++) {
      const X = this.x + p.getX(k) * this.view, Z = this.z + p.getZ(k) * this.view, u = Math.min(HNX - 1.01, Math.max(0, (X - WORLD_X0) / HEIGHT_RES)), v = Math.min(HNZ - 1.01, Math.max(0, (Z - WORLD_Z0) / HEIGHT_RES)), i = u | 0, j = v | 0, fu = u - i, fv = v - j, q = (j * HNX + i) * 2, w = HNX * 2;
      const g = (e: number) => (px[q + e] * (1 - fu) + px[q + 2 + e] * fu) * (1 - fv) + (px[q + w + e] * (1 - fu) + px[q + w + 2 + e] * fu) * fv;
      o[k * 3] = X < WORLD_X0 || X > WORLD_X0 + WORLD_W || Z < WORLD_Z0 || Z > WORLD_Z0 + WORLD_D ? -1 : heightAt(X, Z); o[k * 3 + 1] = g(0) / 255 * DEEP; o[k * 3 + 2] = g(1) / 255;
    }
    a.needsUpdate = true;
    const g = this.art.getContext("2d")!; g.fillStyle = "#b9b08f"; g.fillRect(0, 0, 1024, 1024);
    if (mapCanvas) { const S = MAP_PX / WORLD_W, w = this.view * S; g.imageSmoothingQuality = "high"; g.drawImage(mapCanvas, mx(this.x) - w / 2, mz(this.z) - w / 2, w, w, 0, 0, 1024, 1024); }
    this.tex.needsUpdate = true;
  }
  /** where a place is on the canvas, 0..1, or null when it's outside the piece shown */
  where(x: number, z: number) {
    const u = (x - this.x) / this.view, v = (z - this.z) / this.view; if (Math.abs(u) > 0.5 || Math.abs(v) > 0.5) return null;
    const p = new THREE.Vector3(u, 0.012, v).project(this.cam); return { x: p.x * 0.5 + 0.5, y: 0.5 - p.y * 0.5 };
  }
  draw(dt: number, you: { x: number; z: number }) {
    const c = this.canvas, w = c.clientWidth, h = c.clientHeight; if (!w || !h) return; const s = this.r.getSize(new THREE.Vector2()); if (s.x !== w || s.y !== h) { this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); }
    const k = 1 - Math.exp(-dt * 5), g = this.goal; this.x += (g.x - this.x) * k; this.z += (g.z - this.z) * k; this.view *= Math.pow(g.view / this.view, k); if (Math.abs(g.view / this.view - 1) < 0.002 && Math.hypot(g.x - this.x, g.z - this.z) < this.view * 0.001) Object.assign(this, g);
    this.build(); this.t += dt;
    const u = this.mat.uniforms, V = this.view; u.uTime.value = sea.now; u.uAnim.value = this.t; u.uC.value.set(this.x, this.z); u.uView.value = V; const big = sea.big > sea.h, T = TRAINS[big ? 1 : 0]; u.uSwellNow.value = big ? sea.big : sea.h; u.uTrain.value.set(T.l, T.k, T.w); u.uExL.value = Math.max(1, Math.min(7, V / 7000)); u.uExW.value = Math.max(2, V * (big ? 0.0034 : 0.0068));
    u.uYou.value.set((you.x - this.x) / V + 0.5, (you.z - this.z) / V + 0.5, 0);
    const d = 1.75, cp = Math.cos(this.pitch); this.cam.position.set(Math.sin(this.yaw) * cp * d, Math.sin(this.pitch) * d, Math.cos(this.yaw) * cp * d); this.cam.lookAt(0, -0.02, 0); this.cam.updateMatrixWorld();
    this.r.render(this.scene, this.cam);
  }
  dispose() { this.geo.dispose(); this.mat.dispose(); this.tex.dispose(); this.r.dispose(); this.r.forceContextLoss(); }
}
