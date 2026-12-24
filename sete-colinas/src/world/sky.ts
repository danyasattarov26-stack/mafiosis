import * as THREE from "three";
import { DAY_LENGTH_SECONDS } from "../config";
import { preset } from "../core/settings";
import { clamp, smoothstep } from "../core/math";

const skyVert = `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }`;
const skyFrag = `
uniform vec3 uSun; uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uSunCol; uniform float uNight; uniform float uEnv; uniform float uTime; uniform float uRain; uniform float uFlash;
varying vec3 vDir;
float h31(vec3 p){ p = fract(p*0.3183099+.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float h21(vec2 p){ p = fract(p*vec2(123.34, 345.45)); p += dot(p, p+34.345); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int i = 0; i < CLOUD_OCT; i++) { s += a*vn(p); p = mat2(1.6,1.2,-1.2,1.6)*p; a *= 0.5; } return s; }
void main(){
  vec3 d = normalize(vDir);
  float up = clamp(d.y, -0.2, 1.0);
  vec3 col = mix(uHorizon, uTop, pow(smoothstep(-0.05, 0.6, up), 0.7));
  float sd = max(dot(d, uSun), 0.0);
  col += uSunCol * (pow(sd, 900.0) * 30.0 + pow(sd, 12.0) * 0.35 + pow(sd, 3.0) * 0.12 * (1.0 - up));
  // stars
  if (uNight > 0.01 && d.y > 0.0) {
    // points of light of many sizes, not squares
    vec3 p3 = d * 260.0, q = floor(p3); float h = h31(q), s = 0.0;
    if (h > 0.996) { vec3 o = 0.3 + 0.4 * vec3(h31(q + 1.7), h31(q + 5.1), h31(q + 9.3)); float mag = pow(h31(q + 3.3), 5.0); s = smoothstep(0.32, 0.0, length(fract(p3) - o)) * (0.12 + 1.4 * mag) * uNight * smoothstep(0.02, 0.4, d.y); }
    col += vec3(s);
  }
  // fair-weather clouds drifting in from the sea, lit from the sun's side
  if (CLOUD_OCT > 0 && d.y > 0.015) {
    vec2 q = d.xz / (d.y + 0.12) * 1.5 + uTime * vec2(0.004, 0.0015);
    float n = fbm(q), c = smoothstep(0.5, 0.78, n) * smoothstep(0.015, 0.2, d.y);
    float lit = clamp((n - fbm(q + uSun.xz / (abs(uSun.y) + 0.35) * 0.13)) * 3.0 + 0.62, 0.0, 1.0);
    vec3 cc = mix(mix(uTop, uHorizon, 0.6) * 0.62, uSunCol * 0.95 + uHorizon * 0.22, lit) * mix(1.0, 0.09, uNight);
    col = mix(col, cc + uSunCol * pow(sd, 24.0) * 0.5 * (1.0 - c), c * 0.88);
  }
  // rain: a low grey lid with darker bellies rolling under it
  if (uRain > 0.001) { float lid = CLOUD_OCT > 0 ? fbm(d.xz / (max(d.y, 0.0) + 0.22) * 1.1 + uTime * vec2(0.012, 0.004)) : 0.5; vec3 g = vec3(dot(mix(uTop, uHorizon, 0.55), vec3(0.3, 0.55, 0.15))) * vec3(0.93, 0.99, 1.06) * mix(1.05, 1.55, 1.0 - uRain * 0.5) * (0.62 + 0.75 * lid); g += vec3(0.75, 0.82, 1.0) * uFlash * (0.4 + lid); col = mix(col, g, smoothstep(0.0, 0.45, uRain)); }
  // below horizon: haze into the sea colour
  if (uEnv > 0.5) col = mix(col, vec3(dot(col, vec3(0.3, 0.55, 0.15))) * vec3(1.02, 1.0, 0.98), 0.6); // eyes adapt: shade isn't navy blue
  // (seen by reflections only: sunlit paving throws warm light back up into the shade)
  col = mix(col, mix(uHorizon * 0.8, vec3(0.62, 0.53, 0.40) * (0.12 + 0.88 * clamp(uSun.y * 2.0, 0.0, 1.0)) * mix(1.0, 0.1, uNight), uEnv), smoothstep(0.0, -0.15 + 0.1 * uEnv, d.y));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

interface Key { e: number; top: number; hor: number; sun: number; sunI: number; amb: number; ambSky: number; ambGround: number; fog: number; }
// keyed by sun elevation (radians)
const KEYS: Key[] = [
  { e: -0.5, top: 0x0d1530, hor: 0x4a4250, sun: 0x9fb0e0, sunI: 0.12, amb: 1.5, ambSky: 0x7f8cb4, ambGround: 0x5a4a3e, fog: 0x2b2a38 },
  { e: -0.08, top: 0x1f3058, hor: 0x6a5c74, sun: 0x9ca2d4, sunI: 0.1, amb: 1.25, ambSky: 0x7080b0, ambGround: 0x3e3640, fog: 0x34405e },
  { e: 0.02, top: 0x3c5a8c, hor: 0xf0905a, sun: 0xff7a3a, sunI: 1.6, amb: 0.75, ambSky: 0x8a90b0, ambGround: 0x6a4a3a, fog: 0xc8906a },
  { e: 0.18, top: 0x4f86c6, hor: 0xf7bd84, sun: 0xffa964, sunI: 3.1, amb: 1.0, ambSky: 0xa9c4e8, ambGround: 0x8a7458, fog: 0xdcb892 },
  { e: 0.6, top: 0x3f7fd0, hor: 0xbfd8ec, sun: 0xfff0dc, sunI: 3.0, amb: 0.8, ambSky: 0xbcd6f2, ambGround: 0x9a8a70, fog: 0xbfd3e2 },
  { e: 1.6, top: 0x3a78cc, hor: 0xb8d4ec, sun: 0xfff6ea, sunI: 3.2, amb: 0.85, ambSky: 0xc0daf4, ambGround: 0x9e8e74, fog: 0xbfd3e2 },
];

export class DayNight {
  hours = 16.9; // the golden hour, to start with
  /** 0 freezes the clock */
  speed = 1;
  readonly sunDir = new THREE.Vector3();
  night = 0;
  readonly sky: THREE.Mesh;
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  /** rain 0…1 and lightning 0…1 (weather.ts) */
  rain = 0; flash = 0;
  /** 0…1 inside a big lit hall */
  inside = 0;
  /** down in the metro: lit by its own lamps, whatever the sun is doing */
  under = false;
  readonly fogColor = new THREE.Color();
  private mat: THREE.ShaderMaterial;
  private tmpA = new THREE.Color(); private tmpB = new THREE.Color();

  constructor(scene: THREE.Scene) {
    this.mat = new THREE.ShaderMaterial({
      vertexShader: skyVert, fragmentShader: skyFrag, side: THREE.BackSide, depthWrite: false,
      uniforms: { uSun: { value: new THREE.Vector3() }, uTop: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uSunCol: { value: new THREE.Color() }, uNight: { value: 0 }, uEnv: { value: 0 }, uTime: { value: 0 }, uRain: { value: 0 }, uFlash: { value: 0 } },
      defines: { CLOUD_OCT: { low: 0, medium: 4, high: 5 }[preset().quality] },
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), this.mat);
    this.sky.scale.setScalar(9000);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    scene.add(this.sky);
    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 0.8);
    scene.add(this.hemi);
  }

  update(dt: number, focus: THREE.Vector3) {
    this.hours = (this.hours + (dt * this.speed * 24) / DAY_LENGTH_SECONDS) % 24;
    const t = (this.hours - 6) / 12; // 0 at sunrise, 1 at sunset
    const ang = t * Math.PI;
    const elev = Math.sin(ang) * 1.15; // peak ~66°
    const az = -ang + Math.PI * 0.5; // east -> south -> west
    // sun rises in the east (+x), sets over the Atlantic (-x)
    this.sunDir.set(Math.cos(ang), Math.sin(elev), 0.45 + 0.1 * Math.cos(az)).normalize();
    const e = Math.asin(this.sunDir.y);
    let i = 0;
    while (i < KEYS.length - 2 && e > KEYS[i + 1].e) i++;
    const a = KEYS[i], b = KEYS[i + 1];
    const f = clamp((e - a.e) / (b.e - a.e), 0, 1);
    const mix = (x: number, y: number, out: THREE.Color) => out.set(x).lerp(this.tmpB.set(y), f);
    const u = this.mat.uniforms;
    mix(a.top, b.top, u.uTop.value); mix(a.hor, b.hor, u.uHorizon.value); mix(a.sun, b.sun, u.uSunCol.value);
    (u.uSun.value as THREE.Vector3).copy(this.sunDir);
    this.night = 1 - smoothstep(-0.12, 0.08, e);
    u.uNight.value = this.night;
    mix(a.fog, b.fog, this.fogColor);
    // light: when the sun is down, the directional light becomes the moon from the opposite side
    const moon = e < -0.05;
    mix(a.sun, b.sun, this.sun.color);
    this.sun.intensity = (a.sunI + (b.sunI - a.sunI) * f) * 1.3;
    const L = moon ? this.tmpA.set(0, 0, 0) : null;
    const dir = moon ? new THREE.Vector3(-this.sunDir.x, -this.sunDir.y + 0.2, this.sunDir.z).normalize() : this.sunDir;
    if (moon) this.sun.intensity = 1.25;
    void L;
    this.sun.position.copy(focus).addScaledVector(dir, 400);
    this.sun.target.position.copy(focus);
    mix(a.ambSky, b.ambSky, this.hemi.color); mix(a.ambGround, b.ambGround, this.hemi.groundColor);
    this.hemi.intensity = (a.amb + (b.amb - a.amb) * f) * (0.6 + 0.42 * (1 - this.night) * (1 - this.rain)) * (1 + 1.7 * this.inside) + 0.5 * this.inside;
    { // under the rain clouds: no sun to speak of, soft light from all over, and a flash now and then
      const r = smoothstep(0, 0.5, this.rain); u.uRain.value = this.rain; u.uFlash.value = this.flash;
      this.sun.intensity *= 1 - 0.86 * r; this.hemi.intensity *= 1 + 3.2 * r * (1 - this.night); this.hemi.intensity += this.flash * 2.2;
      const grey = this.tmpA.setScalar(this.fogColor.r * 0.3 + this.fogColor.g * 0.55 + this.fogColor.b * 0.15).multiplyScalar(0.9); this.fogColor.lerp(grey, r * 0.9);
      if (r > 0) { const h = this.hemi.color, l = h.r * 0.3 + h.g * 0.55 + h.b * 0.15; h.lerp(this.tmpB.setRGB(l * 0.94, l, l * 1.05), r * 0.8); }
    }
    if (this.under) { this.sun.color.set(0xfff3df); this.sun.intensity = 2.3; this.sun.position.set(focus.x + 26, focus.y + 400, focus.z + 18); this.hemi.color.set(0xfff6e8); this.hemi.groundColor.set(0xa39c90); this.hemi.intensity = 2.9; this.fogColor.set(0x1b1a18); }
    u.uTime.value += dt;
    this.sky.position.copy(focus);
  }

  /** what the world reflects and is lit by: the sky itself, re-made as the sun moves */
  private pm: THREE.PMREMGenerator | null = null; private env: THREE.WebGLRenderTarget | null = null; private envAt = -9; private envScene = new THREE.Scene();
  updateEnv(r: THREE.WebGLRenderer, scene: THREE.Scene) {
    const at = this.sunDir.y + this.night * 2 + Math.round(this.rain * 5) * 0.31; if (Math.abs(at - this.envAt) < 0.03) return; this.envAt = at;
    this.pm ??= new THREE.PMREMGenerator(r);
    if (!this.envScene.children.length) { const m = new THREE.Mesh(this.sky.geometry, this.mat); m.frustumCulled = false; m.scale.setScalar(50); this.envScene.add(m); }
    const old = this.env; this.mat.uniforms.uEnv.value = 1; this.env = this.pm.fromScene(this.envScene, 0.015, 1, 100); this.mat.uniforms.uEnv.value = 0;
    scene.environment = this.env.texture; scene.environmentIntensity = 0.55 + 0.15 * (1 - this.night); old?.dispose();
  }

  get clock() {
    const h = Math.floor(this.hours), m = Math.floor((this.hours - h) * 60);
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  }
}
