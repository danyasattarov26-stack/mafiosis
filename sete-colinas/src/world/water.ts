import * as THREE from "three";
import { WATER_LEVEL } from "../config";
import { preset } from "../core/settings";
import { HNX, HNZ } from "./heightmap";
import { buildSea, route, sea, seaData, SEA_GLSL, SWELL, tsunami } from "./sea";
import { SeaSpray } from "./seaSpray";

const vert = () => `
varying vec3 vW; varying vec2 vP; varying vec3 vN; varying float vLip;
${SEA_GLSL()}
#include <fog_pars_vertex>
float far;
uniform vec2 uMesh; float lipOut;
float hv(vec2 p){ p = mod(p, 289.0); p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float nv(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hv(i),hv(i+vec2(1,0)),f.x), mix(hv(i+vec2(0,1)),hv(i+vec2(1,1)),f.x), f.y); }
// white water is a tumbling heap, not a smooth slope: lumps that boil up and roll down its front
float boil(vec2 p, float y, vec4 w, vec3 i){ float a = w.z*smoothstep(0.02, 0.35, w.w)*(i.y > -0.06 ? 1.0 : 0.0)*(1.0 - smoothstep(60.0, 160.0, far)); if (a <= 0.0) return 0.0; vec2 q = vec2(dot(p, vec2(-SWELL.y, SWELL.x)), dot(p, SWELL) - y - uTime*4.0); return a*min(i.z, 5.0)*(0.26*(nv(q*0.8) - 0.35) + 0.15*(nv(q*2.1 + 9.0) - 0.4)); }
vec3 at(vec2 p, float k){ vec3 i; vec4 w = seaWave(p, far, i); vec3 l = seaLip(w, i, uMesh.x + uMesh.y*far); lipOut = l.z; vec2 o = seaDir*(w.y + l.x)*k; float y = w.x + l.y; return vec3(p.x + o.x, (y + boil(p + o, y, w, i))*k, p.y + o.y); }
void main(){
  vec4 w = modelMatrix * vec4(position,1.0);
  far = length(w.xz - cameraPosition.xz); float k = 1.0 - smoothstep(2200.0, 5200.0, far), e = max(uMesh.x*0.6, far*uMesh.y*0.6);
  vP = w.xz; vN = vec3(0.0, 1.0, 0.0); vLip = 0.0;
  if (k > 0.0) { vec3 a = at(vP, k); vLip = lipOut; vec3 b = at(vP + SWELL*e, k), c = at(vP + vec2(-SWELL.y, SWELL.x)*e*1.6, k); vN = normalize(cross(c - a, b - a)); w.xyz = vec3(a.x, a.y + w.y, a.z); }
  vW = w.xyz;
  vec4 mvPosition = viewMatrix * w;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const frag = () => `
uniform vec3 uSun; uniform vec3 uSunCol; uniform vec3 uSky; uniform vec3 uHorizon; uniform float uNight;
uniform vec4 uWakes[16];
varying vec3 vW; varying vec2 vP; varying vec3 vN; varying float vLip;
${SEA_GLSL()}
#include <fog_pars_fragment>
float h21(vec2 p){ p = mod(p, 289.0); p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
// ripples: octave on octave of small crossing wavelets, each turned and drifting its own way, and gone once too fine to see
vec3 nd(vec2 p){ vec2 i = floor(p), f = fract(p), u = f*f*(3.-2.*f), du = 6.*f*(1.-f); float a = h21(i), b = h21(i+vec2(1,0)), c = h21(i+vec2(0,1)), d = h21(i+vec2(1,1)); return vec3(du*(vec2(b-a, c-a) + (a-b-c+d)*u.yx), a + (b-a)*u.x + (c-a)*u.y + (a-b-c+d)*u.x*u.y); }
vec2 grad(vec2 p, float t, float px){
  vec2 g = vec2(0.0); float fr = 0.55, am = 0.30; mat2 m = mat2(1.0,0.0,0.0,1.0); const mat2 R = mat2(0.7374, 0.6755, -0.6755, 0.7374);
  for (int i = 0; i < 8; i++) { float w = 1.0 - smoothstep(0.25, 0.9, px*fr); if (w <= 0.0) break; vec2 dr = vec2(0.9, -0.45)*t*sqrt(fr)*0.95; vec3 a = nd((m*p)*fr*vec2(1.0, 0.62) - dr), b = nd((m*p)*fr*vec2(0.8, 1.15) + dr*0.6 + 17.0); g += (((a.xy*vec2(1.0,0.62) + b.xy*vec2(0.8,1.15)*0.7)*am) * w) * m; am *= 0.84; fr *= 1.9; m = R*m; }
  return g;
}
// foam as it really lies: a net of bubbles with holes that open as it dies
// white water in the round: it hangs, folds and falls, so its texture can't be a flat sheet
float h31(vec3 p){ p = mod(p, 289.0); p = fract(p*vec3(0.1031, 0.1130, 0.0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y)*p.z); }
float n3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f); return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y), mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z); }
float froth(vec3 p){ return n3(p*1.0)*0.42 + n3(p*2.9 + 5.0)*0.33 + n3(p*8.3)*0.25; }
float gPx; // size of a pixel on the water, so foam detail melts away before it can sparkle
float lace(vec2 p, float much){
  vec2 q = p + (vec2(vnoise(p*0.7), vnoise(p*0.7 + 9.0)) - 0.5)*1.6; float n = abs(vnoise(q*0.9) - 0.5)*2.0, m = abs(vnoise(q*2.3 + 4.0) - 0.5)*2.0, k = mix(vnoise(q*9.0), 0.5, smoothstep(0.1, 0.4, gPx)), soft = 0.35*smoothstep(0.2, 1.5, gPx);
  float net = 1.0 - min(n, m*0.9 + 0.12); return mix(smoothstep(1.02 - much*1.1 - soft, 1.18 - much*0.75 + soft, net*0.85 + k*0.3), much*0.8, smoothstep(0.35, 1.3, gPx)) * smoothstep(0.03, 0.3, much);
}
void main(){
  vec3 info; float dist = length(cameraPosition - vW); vec4 wv = seaWave(vP, dist, info);
  vec2 rp = vW.xz - seaDir*vW.y*0.85; float px = min(length(fwidth(rp)), length(fwidth(vW))*1.4); gPx = px; vec2 fl = seaFloor(vP); float depth = min(1.0, fl.x * 3.0), st = info.x, c = info.y, H = info.z;
  vec3 viewV = normalize(cameraPosition - vW);
  vec2 g = grad(rp, uTime, px) * 0.55;
  // the wind sea goes on past where the mesh can carry it
  float fw = smoothstep(60.0, 420.0, dist); if (fw > 0.0) { float fr = 0.045; for (int i = 0; i < 4; i++) { float w = 1.0 - smoothstep(0.3, 1.0, px*fr); if (w <= 0.0) break; vec2 q = vec2(dot(vP, SWELL), dot(vP, vec2(-SWELL.y, SWELL.x))*0.5); vec3 a = nd(q*fr - vec2(uTime*sqrt(fr)*1.1, float(i)*7.0)); g += (SWELL*a.x + vec2(-SWELL.y, SWELL.x)*a.y*0.5) * 0.17 * w * fw; fr *= 1.9; } }
  vec3 n = normalize(normalize(vN) + vec3(-g.x, 0.0, -g.y)); if (!gl_FrontFacing) n = -n;
  float nv = clamp(dot(n, viewV), 0.0, 1.0), fres = 0.025 + 0.72*pow(1.0 - nv, 4.6);
  float day = 0.25 + 0.75*(1.0 - uNight*0.85), lit = max(uSun.y, 0.0)*0.5 + 0.5;
  vec3 deep = vec3(0.012, 0.075, 0.105), shallow = vec3(0.07, 0.26, 0.25);
  vec2 td = seaTide(vP); float flood = smoothstep(-2.0, 1.0, td.y)*(1.0 - smoothstep(420.0, 700.0, td.y))*step(0.0, uTsu);
  vec3 body = mix(shallow, deep, smoothstep(0.0, 0.55, depth)) * day * lit; body = mix(body, vec3(0.055, 0.075, 0.08)*day*lit*2.0, clamp((uWind - 1.0)*0.55, 0.0, 0.6)); // a storm sea is grey
  body = mix(body, vec3(0.30,0.27,0.18)*day*lit, (1.0 - smoothstep(0.02, 0.2, depth))*0.35); // sand stirred up
  body = mix(body, vec3(0.115, 0.085, 0.052)*day*lit, flood*0.92); // a flood is mud
  float hgt = clamp(wv.x/(4.0 + H*0.75) + 0.5, 0.0, 1.0); body *= mix(0.45, 1.5, hgt); // troughs are dark, crests let light in
  // the sun through the back of a wave: thin green glass near the crest
  float thin = smoothstep(0.25, 0.95, wv.w) * smoothstep(0.8, 3.0, H) * (0.3 + 0.7*st), back = pow(max(dot(viewV, -normalize(vec3(uSun.x, uSun.y*0.3, uSun.z))), 0.0), 3.0);
  float glow = 0.22 + 0.78*smoothstep(0.02, 0.5, dot(uSunCol, vec3(0.33))); // light through the crest needs a sun
  body += vec3(0.05, 0.34, 0.27) * thin * glow * (0.25 + 1.7*back) * day * (0.55 + 0.45*uSunCol);
  body += vec3(0.07, 0.40, 0.33) * vLip * glow * (0.35 + 1.5*back) * day * (0.5 + 0.5*uSunCol)*0.7;
  vec3 rv = reflect(-viewV, n); vec3 refl = mix(uHorizon, uSky, clamp(rv.y*2.0, 0.0, 1.0)) * mix(0.5, 1.0, smoothstep(-0.25, 0.12, rv.y)) * mix(0.72, 1.08, hgt);
  vec3 col = mix(body, refl, fres);
  vec3 h = normalize(uSun + viewV); float nh = max(dot(n, h), 0.0);
  col += uSunCol * (pow(nh, 260.0)*4.0 + pow(nh, 40.0)*0.16) * (1.0 - uNight);
  // white water: the lip, the wall of foam in front of a broken wave, and the lace it leaves behind
  float br = wv.z, front = step(0.0, c), tr = clamp(-c*2.0, 0.0, 1.0);
  float lip = smoothstep(0.80, 0.97, wv.w) * smoothstep(0.02, 0.45, br);
  float wall = br * front * smoothstep(0.02, 0.3, wv.w), trail = br * (1.0 - front) * pow(1.0 - tr, 1.6) * clamp(0.2 + 1.0*vnoise(vP*0.075 + 3.0) + 0.45*(vnoise(vP*0.021) - 0.4), 0.0, 1.0); // it thins out in patches
  // (measured along one fixed direction: so far from the middle of the map, a hair of turn would shear it to threads)
  vec3 f3 = vec3(dot(vW.xz, vec2(-SWELL.y, SWELL.x)), vW.y*1.25, dot(vW.xz, SWELL)); float roll = front*(1.0 - smoothstep(0.3, 0.45, c)), fr = wv.z < 0.01 && fl.x > 0.12 && uTsu < 0.0 ? 0.5 : mix(froth(f3), roll > 0.0 ? froth(f3 + vec3(0.0, uTime*1.6, -uTime*max(3.0, sqrt(H)*3.0))) : 0.0, roll);
  vec2 lp = rp; fr = mix(fr, 0.5, smoothstep(0.35, 1.6, px));
  float churn = 0.25 + 1.1*fr, foam = max(lip, wall*smoothstep(0.18, 0.55, churn*(0.5 + wall)));
  // the falling lip: smooth green water that frays into white at its edge, in threads drawn out the way it is thrown
  float thr = vnoise(vec2(dot(vP, vec2(-SWELL.y, SWELL.x))*2.3, dot(vP, SWELL)*0.35 + uTime*0.8)); foam = max(foam*(1.0 - 0.7*smoothstep(0.1, 0.4, vLip)*(1.0 - smoothstep(0.6, 0.95, vLip))), smoothstep(0.55, 1.0, vLip + 0.45*thr - 0.12));
  foam = max(foam, lace(lp*0.55, trail*0.95));
  float shore = (fl.y > 0.0 || depth < 0.03 ? smoothstep(0.1, 0.0, depth) : 0.0) * (1.0 - flood);
  foam = max(foam, lace(vP*0.7 + uTime*0.15, shore*(0.45 + 0.35*sin(uTime*0.6 + vP.y*0.02))));
  foam = max(foam, lace(vP*0.9, clamp(uWind, 0.4, 1.7)*0.6*smoothstep(1.6, 3.6, H)*smoothstep(0.55, 0.9, vnoise(vec2(dot(vP, SWELL)*0.16 - uTime*0.35, dot(vP, vec2(-SWELL.y, SWELL.x))*0.035))*0.62 + vnoise(vP*0.31 + 5.0)*0.45)*smoothstep(0.45, 0.9, hgt))); // old streaks and whitecaps
  // the tsunami's front: a rolling wall of broken water, and dirty streaks of foam behind it
  if (flood > 0.0) foam = max(foam, max((1.0 - smoothstep(1.5, 9.0, td.y))*smoothstep(-2.0, 0.5, td.y)*(0.3 + 0.7*churn), lace(vP*0.45 + SWELL*uTime*1.5, 0.5*(1.0 - 0.6*smoothstep(9.0, 30.0, td.y))*(1.0 - smoothstep(30.0, 260.0, td.y)))*0.6));
  // boat wakes: xy = pos, z = strength, w = radius
  for (int i = 0; i < 16; i++) {
    vec4 wk = uWakes[i];
    if (wk.z <= 0.0) continue;
    float d = length(vW.xz - wk.xy);
    foam += wk.z * smoothstep(wk.w, wk.w*0.3, d) * (0.55 + 0.45*vnoise(vW.xz*1.3 + uTime));
  }
  float bub = smoothstep(0.2, 0.8, fr);
  vec3 white = mix(vec3(1.0), vec3(0.56, 0.45, 0.33), flood*0.95) * (mix(uSky, uHorizon, 0.5)*0.55 + uSunCol*0.55*max(dot(normalize(n + vec3(0.0,0.35,0.0) + (fr - 0.5)*1.6), uSun), 0.0) + 0.12) * (0.42 + 0.8*bub) * (1.0 - uNight*0.7);
  col = mix(col, white, clamp(foam, 0.0, 0.96));
  gl_FragColor = vec4(col, 2.0); // alpha 2: open water, which takes no contact shadows
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

/** a square of sea, fine round the middle (under half a metre) and coarser and coarser out to the horizon */
function sheet() {
  // cells grow by a fixed share of the distance, so a wave is as well drawn half a kilometre out as it is alongside. The
  // sheet lies square to the swell and is finest across the waves, where a lip needs it
  const q = preset().quality, [sx, cx, sz, cz] = q === "high" ? [0.2, 0.026, 0.5, 0.035] : q === "medium" ? [0.4, 0.045, 0.8, 0.06] : [1, 0.075, 1.6, 0.1];
  const line = (s0: number, c: number) => { const M = Math.ceil(Math.log(30000 * c / s0) / Math.log(1 + c)); return Float32Array.from({ length: M * 2 + 1 }, (_, i) => Math.sign(i - M) * (s0 / c) * (Math.pow(1 + c, Math.abs(i - M)) - 1)); };
  const X = line(sx, cx), Z = line(sz, cz), nx = X.length, nz = Z.length, pos = new Float32Array(nx * nz * 3), idx = new Uint32Array((nx - 1) * (nz - 1) * 6);
  for (let j = 0, k = 0; j < nz; j++) for (let i = 0; i < nx; i++, k += 3) { pos[k] = X[i]; pos[k + 2] = Z[j]; }
  for (let j = 0, k = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) { const p = j * nx + i; idx.set([p, p + nx, p + 1, p + 1, p + nx, p + nx + 1], k); k += 6; }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1)); return { g, sx, sz, grow: cx };
}

export class Water {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  wakes: THREE.Vector4[] = [];
  private step: number[]; private spray: SeaSpray; private none = new THREE.DataTexture(new Uint16Array([THREE.DataUtils.toHalfFloat(9000)]), 1, 1, THREE.RedFormat, THREE.HalfFloatType); private flood: THREE.DataTexture | null = null; private white = new THREE.Color();
  constructor(scene: THREE.Scene) {
    buildSea();
    const tex = new THREE.DataTexture(seaData.px, HNX, HNZ, THREE.RGFormat, THREE.UnsignedByteType);
    tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter; tex.unpackAlignment = 1; tex.needsUpdate = true;
    for (let i = 0; i < 16; i++) this.wakes.push(new THREE.Vector4(0, 0, 0, 1));
    this.mat = new THREE.ShaderMaterial({
      vertexShader: vert(), fragmentShader: frag(), fog: true, side: THREE.DoubleSide,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
        uTime: { value: 0 }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color() },
        uSky: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uNight: { value: 0 }, uSwell: { value: sea.h }, uBig: { value: 0 }, uWind: { value: 1 }, uTsu: { value: -1 }, uTsuAmp: { value: 0 }, uMesh: { value: new THREE.Vector2(0.45, 0.037) },
        uWakes: { value: this.wakes },
      }]),
    });
    this.mat.uniforms.uWakes.value = this.wakes; this.mat.uniforms.uDepth = { value: tex };
    const rt = new THREE.DataTexture(route.px, route.nx, route.nz, THREE.RGBAFormat, THREE.HalfFloatType); rt.magFilter = rt.minFilter = THREE.LinearFilter; rt.needsUpdate = true; this.mat.uniforms.uRoute = { value: rt }; this.mat.uniforms.uTide = { value: this.none };
    this.spray = new SeaSpray(scene);
    const s = sheet(); this.step = [s.sx, s.sz]; this.mat.uniforms.uMesh.value.set(s.sx, s.grow);
    this.mesh = new THREE.Mesh(s.g, this.mat);
    this.mesh.position.y = WATER_LEVEL;
    this.mesh.frustumCulled = false; this.mesh.rotation.y = Math.atan2(-SWELL.z, SWELL.x);
    scene.add(this.mesh);
  }
  /** the sea is a 60 km square that travels with the camera (the map is bigger than that, the islands further), in whole steps of its own mesh */
  follow(x: number, z: number) { const [a, b] = this.step.map((v) => v * 2), u = Math.round((x * SWELL.x + z * SWELL.z) / a) * a, v = Math.round((-x * SWELL.z + z * SWELL.x) / b) * b; this.mesh.position.x = u * SWELL.x - v * SWELL.z; this.mesh.position.z = u * SWELL.z + v * SWELL.x; }
  update(t: number, sun: THREE.Vector3, sunCol: THREE.Color, sky: THREE.Color, hor: THREE.Color, night: number) {
    const u = this.mat.uniforms; sea.now = t % 5300; // whole number of swells, so the clock can wrap
    u.uTime.value = sea.now; u.uSwell.value = sea.h; u.uBig.value = sea.big; u.uWind.value = sea.wind; u.uTsu.value = tsunami.t; u.uTsuAmp.value = tsunami.amp;
    if (tsunami.t >= 0 && tsunami.field && !this.flood) { this.flood = new THREE.DataTexture(tsunami.field as Uint16Array<ArrayBuffer>, route.nx, route.nz, THREE.RedFormat, THREE.HalfFloatType); this.flood.magFilter = this.flood.minFilter = THREE.LinearFilter; this.flood.needsUpdate = true; u.uTide.value = this.flood; } else if (tsunami.t < 0 && this.flood) { this.flood.dispose(); this.flood = null; u.uTide.value = this.none; }
    u.uSun.value.copy(sun); u.uSunCol.value.copy(sunCol); u.uSky.value.copy(sky); u.uHorizon.value.copy(hor); u.uNight.value = night;
  }
  /** spray and mist round the camera */
  mist(dt: number, cam: THREE.Vector3, night: number) { const u = this.mat.uniforms; this.white.copy(u.uSky.value).lerp(u.uHorizon.value, 0.6).multiplyScalar(0.55).add(new THREE.Color(0.22, 0.23, 0.24)); this.spray.update(dt, cam, this.white.multiplyScalar(1 - night * 0.75), true); }
}
