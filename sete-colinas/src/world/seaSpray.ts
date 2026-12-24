// Spray and mist off breaking waves: where a lip lands the water is thrown up again, the crest of the white water spits
// drops ahead of it, and an offshore wind blows a veil back off the tops. One draw call; the drops fly on the graphics card.
import * as THREE from "three";
import { preset } from "../core/settings";
import { sea, seaAt } from "./sea";

const VS = `attribute vec4 aP, aV, aK; uniform float uT; uniform vec3 uWindV; varying float vA; varying vec2 vQ; varying float vS;
#include <fog_pars_vertex>
void main(){
  float t = uT - aP.w, l = aK.x, a = t/l; vQ = position.xy; vS = aK.z;
  vec3 p = aP.xyz, v = aV.xyz; float dr = aK.w; // drag slows the drops; mist hangs, drops fall
  float e = (1.0 - exp(-dr*t))/dr; p += v*e + uWindV*(t - e)*(0.25 + 0.75*aK.z); p.y -= (1.0 - aK.z)*4.9*t*t/(1.0 + dr*t*0.35) + aK.z*0.35*t;
  float s = aK.y*(1.0 + a*mix(0.6, 3.2, aK.z)); vA = (a < 0.0 || a > 1.0) ? 0.0 : smoothstep(0.0, 0.08, a)*pow(1.0 - a, 1.4)*aV.w;
  vec4 mvPosition = viewMatrix*vec4(p, 1.0); mvPosition.xy += position.xy*s; vA *= smoothstep(0.6, 2.5, -mvPosition.z);
  gl_Position = vA <= 0.002 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix*mvPosition;
  #include <fog_vertex>
}`;
const FS = `uniform vec3 uCol; varying float vA; varying vec2 vQ; varying float vS;
#include <fog_pars_fragment>
float h(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x*p.y); }
float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
void main(){ float r = length(vQ)*2.0, c = smoothstep(1.0, 0.1, r); float m = n(vQ*5.0 + vA*3.0)*0.6 + n(vQ*13.0)*0.4, a = vA*c*mix(smoothstep(0.42, 0.7, n(vQ*22.0 + vA*9.0)*0.7 + c*0.35), smoothstep(0.15, 0.8, m + c*0.3), vS); if (a < 0.004) discard;
  gl_FragColor = vec4(uCol, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export class SeaSpray {
  private mesh: THREE.Mesh; private P: THREE.InstancedBufferAttribute; private V: THREE.InstancedBufferAttribute; private K: THREE.InstancedBufferAttribute; private n: number; private i = 0; private t = 0; private tries: number;
  private u: Record<string, THREE.IUniform>;
  constructor(scene: THREE.Scene) {
    const q = preset().quality; this.n = q === "high" ? 2600 : q === "medium" ? 1200 : 320; this.tries = q === "high" ? 70 : q === "medium" ? 34 : 9;
    const g = new THREE.InstancedBufferGeometry(), b = new THREE.PlaneGeometry(1, 1); g.index = b.index; g.setAttribute("position", b.attributes.position);
    const at = (n: string) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(this.n * 4), 4); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); return a; }; this.P = at("aP"); this.V = at("aV"); this.K = at("aK"); this.K.array.fill(1); for (let i = 0; i < this.n; i++) this.P.array[i * 4 + 3] = -1e3; g.instanceCount = this.n;
    this.u = { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), uT: { value: 0 }, uWindV: { value: new THREE.Vector3(-1.5, 0.15, 0.8) }, uCol: { value: new THREE.Color() } };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, uniforms: this.u, transparent: true, depthWrite: false, fog: true })); this.mesh.frustumCulled = false; this.mesh.renderOrder = 6; scene.add(this.mesh);
  }
  /** soft: 0 a drop … 1 mist */
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, soft: number, alpha: number) {
    const i = this.i * 4, P = this.P.array, V = this.V.array, K = this.K.array; this.i = (this.i + 1) % this.n;
    P[i] = x; P[i + 1] = y; P[i + 2] = z; P[i + 3] = this.t; V[i] = vx; V[i + 1] = vy; V[i + 2] = vz; V[i + 3] = alpha; K[i] = life; K[i + 1] = size; K[i + 2] = soft; K[i + 3] = 0.5 + soft * 1.8;
  }
  update(dt: number, cam: THREE.Vector3, light: THREE.Color, active: boolean) {
    this.t += dt; const u = this.u; u.uT.value = this.t; (u.uCol.value as THREE.Color).copy(light); if (this.t > 4000) { this.t = 0; for (let i = 0; i < this.n; i++) this.P.array[i * 4 + 3] = -1e3; }
    if (!active || cam.y > 220) return; const R = 70 + Math.min(180, sea.big * 12), r = Math.random, k0 = this.tries * Math.min(2, dt * 60);
    for (let k = 0; k < k0; k++) {
      const a = r() * 6.283, d = 4 + R * r(), x = cam.x + Math.cos(a) * d, z = cam.z + Math.sin(a) * d, w = seaAt(x, z), H = w.size; if (H < 0.5 || w.steep < 0.6) continue;
      const S = w.speed, dx = w.dx, dz = w.dz;
      if (w.broken > 0.08 && w.crest > 0.55 && w.c > -0.03) { // the front of the white water, and the splash where the lip comes down
        const land = w.broken < 0.7 ? 1 : 0.5, up = Math.sqrt(H) * (0.9 + r() * 1.7) * land; for (let j = 0; j < 3; j++) this.emit(x + (r() - 0.5) * 1.5, w.y + r() * 0.3, z + (r() - 0.5) * 1.5, dx * S * (0.7 + r() * 0.45), up * (0.5 + r() * 0.7), dz * S * (0.7 + r() * 0.45), 0.7 + r() * 0.7, 0.12 + H * 0.05 + r() * 0.18, 0, 0.9);
        this.emit(x, w.y + H * 0.1, z, dx * S * 0.8, up * 0.55, dz * S * 0.8, 1.3 + r() * 1.4, 0.5 + H * (0.25 + r() * 0.35), 1, 0.34);
      } else if (w.crest > 0.93 && w.steep > 0.85) this.emit(x, w.y + 0.1, z, dx * S * 0.45, 0.6 + r() * 1.2, dz * S * 0.45, 1 + r(), 0.3 + H * 0.12, 0.75, 0.22 * Math.min(2, sea.wind)); // spindrift
    }
    for (const b of [this.P, this.V, this.K]) b.needsUpdate = true;
  }
}
