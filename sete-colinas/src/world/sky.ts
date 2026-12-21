import * as THREE from "three";
import { DAY_LENGTH_SECONDS } from "../config";
import { clamp, smoothstep } from "../core/math";

const skyVert = `varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }`;
const skyFrag = `
uniform vec3 uSun; uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uSunCol; uniform float uNight;
varying vec3 vDir;
float h31(vec3 p){ p = fract(p*0.3183099+.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
void main(){
  vec3 d = normalize(vDir);
  float up = clamp(d.y, -0.2, 1.0);
  vec3 col = mix(uHorizon, uTop, pow(smoothstep(-0.05, 0.6, up), 0.7));
  float sd = max(dot(d, uSun), 0.0);
  col += uSunCol * (pow(sd, 900.0) * 30.0 + pow(sd, 12.0) * 0.35 + pow(sd, 3.0) * 0.12 * (1.0 - up));
  // stars
  if (uNight > 0.01 && d.y > 0.0) {
    vec3 q = floor(d * 380.0);
    float s = step(0.9975, h31(q)) * uNight * smoothstep(0.0, 0.25, d.y);
    col += vec3(s);
  }
  // below horizon: haze into the sea colour
  col = mix(col, uHorizon * 0.8, smoothstep(0.0, -0.15, d.y));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

interface Key { e: number; top: number; hor: number; sun: number; sunI: number; amb: number; ambSky: number; ambGround: number; fog: number; }
// keyed by sun elevation (radians)
const KEYS: Key[] = [
  { e: -0.5, top: 0x0b1430, hor: 0x1e2c4c, sun: 0x8ea2dc, sunI: 0.12, amb: 0.95, ambSky: 0x6a7cb0, ambGround: 0x34303a, fog: 0x1a2440 },
  { e: -0.08, top: 0x1f3058, hor: 0x56587a, sun: 0x9ca2d4, sunI: 0.1, amb: 0.95, ambSky: 0x7080b0, ambGround: 0x3e3640, fog: 0x34405e },
  { e: 0.02, top: 0x3c5a8c, hor: 0xf0905a, sun: 0xff8a4a, sunI: 1.2, amb: 0.55, ambSky: 0x8a90b0, ambGround: 0x6a4a3a, fog: 0xc8906a },
  { e: 0.18, top: 0x4f86c6, hor: 0xf5c896, sun: 0xffc488, sunI: 2.4, amb: 0.7, ambSky: 0xa9c4e8, ambGround: 0x8a7458, fog: 0xd9c4a6 },
  { e: 0.6, top: 0x3f7fd0, hor: 0xbfd8ec, sun: 0xfff0dc, sunI: 3.0, amb: 0.8, ambSky: 0xbcd6f2, ambGround: 0x9a8a70, fog: 0xbfd3e2 },
  { e: 1.6, top: 0x3a78cc, hor: 0xb8d4ec, sun: 0xfff6ea, sunI: 3.2, amb: 0.85, ambSky: 0xc0daf4, ambGround: 0x9e8e74, fog: 0xbfd3e2 },
];

export class DayNight {
  hours = 12;
  /** 0 freezes the clock */
  speed = 1;
  readonly sunDir = new THREE.Vector3();
  night = 0;
  readonly sky: THREE.Mesh;
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  readonly fogColor = new THREE.Color();
  private mat: THREE.ShaderMaterial;
  private tmpA = new THREE.Color(); private tmpB = new THREE.Color();

  constructor(scene: THREE.Scene) {
    this.mat = new THREE.ShaderMaterial({
      vertexShader: skyVert, fragmentShader: skyFrag, side: THREE.BackSide, depthWrite: false,
      uniforms: { uSun: { value: new THREE.Vector3() }, uTop: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uSunCol: { value: new THREE.Color() }, uNight: { value: 0 } },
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
    this.sun.intensity = a.sunI + (b.sunI - a.sunI) * f;
    const L = moon ? this.tmpA.set(0, 0, 0) : null;
    const dir = moon ? new THREE.Vector3(-this.sunDir.x, -this.sunDir.y + 0.2, this.sunDir.z).normalize() : this.sunDir;
    if (moon) this.sun.intensity = 0.9;
    void L;
    this.sun.position.copy(focus).addScaledVector(dir, 400);
    this.sun.target.position.copy(focus);
    mix(a.ambSky, b.ambSky, this.hemi.color); mix(a.ambGround, b.ambGround, this.hemi.groundColor);
    this.hemi.intensity = a.amb + (b.amb - a.amb) * f;
    this.sky.position.copy(focus);
  }

  get clock() {
    const h = Math.floor(this.hours), m = Math.floor((this.hours - h) * 60);
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  }
}
