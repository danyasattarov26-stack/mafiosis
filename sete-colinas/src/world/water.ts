import * as THREE from "three";
import { WATER_LEVEL, WORLD_D, WORLD_W, WORLD_X0, WORLD_Z0 } from "../config";
import { heights, HNX, HNZ } from "./heightmap";

const vert = `
varying vec3 vW;
#include <fog_pars_vertex>
void main(){
  vec4 w = modelMatrix * vec4(position,1.0);
  vW = w.xyz;
  vec4 mvPosition = viewMatrix * w;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const frag = `
uniform float uTime; uniform vec3 uSun; uniform vec3 uSunCol; uniform vec3 uSky; uniform vec3 uHorizon; uniform sampler2D uDepth; uniform float uNight;
uniform vec4 uWakes[16];
varying vec3 vW;
#include <fog_pars_fragment>
float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
vec2 grad(vec2 p, float t){
  vec2 g = vec2(0.0);
  g += vec2(0.8,0.6)*cos(dot(p, vec2(0.08,0.06)) + t*1.1)*0.5;
  g += vec2(-0.5,0.85)*cos(dot(p, vec2(-0.13,0.22)) + t*1.6)*0.3;
  g += vec2(0.95,-0.3)*cos(dot(p, vec2(0.41,-0.13)) + t*2.3)*0.16;
  g += vec2(0.2,0.98)*cos(dot(p, vec2(0.15,0.74)) + t*3.1)*0.09;
  g += (vec2(vnoise(p*0.9+t*0.3), vnoise(p*0.9-t*0.27+7.0))-0.5)*0.25;
  return g;
}
void main(){
  vec2 uv = (vW.xz - vec2(${WORLD_X0.toFixed(1)}, ${WORLD_Z0.toFixed(1)})) / vec2(${WORLD_W.toFixed(1)}, ${WORLD_D.toFixed(1)});
  float depth = (uv.x<0.0||uv.y<0.0||uv.x>1.0||uv.y>1.0) ? 1.0 : texture2D(uDepth, uv).r;
  vec3 viewV = normalize(cameraPosition - vW);
  float dist = length(cameraPosition - vW);
  vec2 g = grad(vW.xz, uTime) * mix(0.35, 0.1, smoothstep(50.0, 900.0, dist));
  vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
  float fres = 0.04 + 0.96*pow(1.0 - max(dot(n, viewV), 0.0), 5.0);
  vec3 deep = vec3(0.03, 0.17, 0.22), shallow = vec3(0.12, 0.38, 0.36);
  vec3 body = mix(shallow, deep, smoothstep(0.0, 0.5, depth)) * (0.25 + 0.75*(1.0-uNight*0.85));
  vec3 refl = mix(uHorizon, uSky, clamp(reflect(-viewV, n).y*2.0, 0.0, 1.0));
  vec3 col = mix(body, refl, fres);
  vec3 h = normalize(uSun + viewV);
  col += uSunCol * pow(max(dot(n, h), 0.0), 180.0) * 3.0 * (1.0 - uNight);
  // shore foam
  float foam = smoothstep(0.03, 0.0, depth) * (0.5 + 0.5*vnoise(vW.xz*0.6 + uTime*0.5));
  // boat wakes: xy = pos, z = strength, w = radius
  for (int i = 0; i < 16; i++) {
    vec4 wk = uWakes[i];
    if (wk.z <= 0.0) continue;
    float d = length(vW.xz - wk.xy);
    foam += wk.z * smoothstep(wk.w, wk.w*0.3, d) * (0.55 + 0.45*vnoise(vW.xz*1.3 + uTime));
  }
  col = mix(col, vec3(0.92,0.95,0.96)*(1.0-uNight*0.7), clamp(foam,0.0,0.9));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export class Water {
  mesh: THREE.Mesh;
  mat: THREE.ShaderMaterial;
  wakes: THREE.Vector4[] = [];
  constructor(scene: THREE.Scene) {
    const data = new Uint8Array(HNX * HNZ);
    for (let i = 0; i < HNX * HNZ; i++) data[i] = Math.max(0, Math.min(255, (-heights[i] / 16) * 255));
    const tex = new THREE.DataTexture(data, HNX, HNZ, THREE.RedFormat, THREE.UnsignedByteType);
    tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter; tex.needsUpdate = true;
    tex.onUpdate = () => { (tex.image as { data: Uint8Array | null }).data = null; };
    for (let i = 0; i < 16; i++) this.wakes.push(new THREE.Vector4(0, 0, 0, 1));
    this.mat = new THREE.ShaderMaterial({
      vertexShader: vert, fragmentShader: frag, fog: true,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
        uTime: { value: 0 }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color() },
        uSky: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() }, uDepth: { value: tex }, uNight: { value: 0 },
        uWakes: { value: this.wakes },
      }]),
    });
    this.mat.uniforms.uWakes.value = this.wakes;
    const g = new THREE.PlaneGeometry(60000, 60000, 1, 1);
    g.rotateX(-Math.PI / 2);
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.position.y = WATER_LEVEL;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }
  /** the sea is a 60 km square that travels with the camera (the map is bigger than that, the islands further) */
  follow(x: number, z: number) { this.mesh.position.x = Math.round(x / 100) * 100; this.mesh.position.z = Math.round(z / 100) * 100; }
  update(t: number, sun: THREE.Vector3, sunCol: THREE.Color, sky: THREE.Color, hor: THREE.Color, night: number) {
    const u = this.mat.uniforms;
    u.uTime.value = t; u.uSun.value.copy(sun); u.uSunCol.value.copy(sunCol); u.uSky.value.copy(sky); u.uHorizon.value.copy(hor); u.uNight.value = night;
  }
}
