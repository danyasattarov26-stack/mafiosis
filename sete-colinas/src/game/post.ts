// The camera's lens (High and up): the frame is drawn in HDR with multisampling, then gets contact shade in every
// corner and crease (ambient occlusion from the depth buffer), glow round bright things, and a gentle film grade.
import * as THREE from "three";

const VS = "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";
const AO_FS = `
precision highp float; varying vec2 vUv; uniform highp sampler2D tDepth; uniform mat4 uInv; uniform mat4 uProj; uniform vec2 uPx; uniform vec2 uNF;
vec3 at(vec2 uv){ float d = texture2D(tDepth, uv).r; vec4 p = uInv * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); return p.xyz / p.w; }
void main(){
  float d0 = texture2D(tDepth, vUv).r; if (d0 >= 0.99999) { gl_FragColor = vec4(1.0, 1.0, 0.0, 1.0); return; }
  vec3 p = at(vUv); float z = -p.z; float fade = 1.0 - smoothstep(90.0, 180.0, z);
  if (fade <= 0.0) { gl_FragColor = vec4(1.0, z, 0.0, 1.0); return; }
  // the flatter neighbour on each side, so edges don't bend the normal
  vec3 r = at(vUv + vec2(uPx.x, 0.0)) - p, l = p - at(vUv - vec2(uPx.x, 0.0)), u = at(vUv + vec2(0.0, uPx.y)) - p, b = p - at(vUv - vec2(0.0, uPx.y));
  vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(u.z) < abs(b.z) ? u : b));
  float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2832;
  float occ = 0.0;
  // two scales at once: a tight one for frames, kerbs and feet, a wide one for corners and arcades
  for (int i = 0; i < 14; i++) {
    float f = (float(i) + 0.5) / 14.0, a = ign + float(i) * 2.39996, R = i % 2 == 0 ? 0.45 : 2.2;
    vec2 o = vec2(cos(a), sin(a)) * sqrt(f) * R * vec2(uProj[0][0], uProj[1][1]) * 0.5 / z; o = clamp(o, -0.12, 0.12);
    vec3 v = at(vUv + o) - p; float dd = dot(v, v), nd = dot(v, n) - 0.012 * z * 0.12 - 0.01;
    occ += max(nd, 0.0) / (sqrt(dd) + 0.05) * (1.0 - smoothstep(R * R * 0.5, R * R * 2.0, dd));
  }
  gl_FragColor = vec4(mix(1.0, pow(clamp(1.0 - occ / 14.0 * 2.1, 0.0, 1.0), 1.5), fade), z, 0.0, 1.0);
}`;
const DOWN_FS = `
varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uPx; uniform float uFirst;
vec3 s(vec2 o){ vec3 c = min(texture2D(tSrc, vUv + o * uPx).rgb, vec3(40.0)); if (uFirst > 0.5) { float l = max(c.r, max(c.g, c.b)); c *= smoothstep(1.4, 4.0, l) / (1.0 + l * 0.06); } return c; }
void main(){ gl_FragColor = vec4(s(vec2(0.0)) * 0.25 + (s(vec2(-1.0)) + s(vec2(1.0)) + s(vec2(1.0, -1.0)) + s(vec2(-1.0, 1.0))) * 0.125 + (s(vec2(2.0, 0.0)) + s(vec2(-2.0, 0.0)) + s(vec2(0.0, 2.0)) + s(vec2(0.0, -2.0))) * 0.0625, 1.0); }`;
const UP_FS = `
varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uPx;
void main(){ vec3 c = vec3(0.0); for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) c += texture2D(tSrc, vUv + vec2(float(i), float(j)) * uPx * 1.2).rgb * (i == 0 ? 2.0 : 1.0) * (j == 0 ? 2.0 : 1.0); gl_FragColor = vec4(c / 16.0, 1.0); }`;
const OUT_FS = `
varying vec2 vUv; uniform sampler2D tScene; uniform sampler2D tAO; uniform sampler2D tBloom; uniform highp sampler2D tDepth; uniform vec2 uAoPx; uniform mat4 uInv; uniform float uTime; uniform float uNight;
void main(){
  vec3 c = texture2D(tScene, vUv).rgb;
  float d = texture2D(tDepth, vUv).r; vec4 q = uInv * vec4(vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0); float z = -q.z / q.w, ao = 0.0, w = 0.0;
  for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) { vec2 a = texture2D(tAO, vUv + vec2(float(i), float(j)) * uAoPx).rg; float k = exp(-abs(a.g - z) / (0.12 + z * 0.02)) + 1e-4; ao += a.r * k; w += k; }
  ao /= w;
  // light sources and sunlit faces keep most of their light; shade takes it in full, tinted by what bounces about
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722)); ao = mix(ao, 1.0, smoothstep(0.35, 2.2, lum) * 0.65);
  c *= mix(vec3(ao), pow(vec3(ao), vec3(0.86, 0.97, 1.08)), 0.8);
  c += texture2D(tBloom, vUv).rgb * mix(0.05, 0.14, uNight);
  vec2 e = vUv - 0.5; c *= 1.0 - dot(e, e) * 0.42;
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  // film: deeper shadows, a touch more colour, warm highlights over cool shade
  vec3 g = gl_FragColor.rgb; float y = dot(g, vec3(0.2126, 0.7152, 0.0722));
  g = mix(vec3(y), g, 1.12); g *= mix(vec3(0.965, 0.99, 1.035), vec3(1.03, 1.0, 0.955), smoothstep(0.05, 0.6, y)); g = mix(g, g * g * (3.0 - 2.0 * g), 0.22);
  gl_FragColor.rgb = clamp(g, 0.0, 1.0);
  #include <colorspace_fragment>
  gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy + uTime, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.012;
}`;

export class Post {
  enabled = true;
  private scene: THREE.WebGLRenderTarget; private ao: THREE.WebGLRenderTarget; private mips: THREE.WebGLRenderTarget[] = [];
  private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); private sc = new THREE.Scene(); private cam = new THREE.Camera();
  private mk = (fs: string, u: Record<string, unknown>, more: THREE.ShaderMaterialParameters = {}) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, depthTest: false, depthWrite: false, toneMapped: false, uniforms: Object.fromEntries(Object.entries(u).map(([k, value]) => [k, { value }])), ...more });
  private mAO; private mDown; private mUp; private mOut;
  private w = 0; private h = 0;
  constructor() {
    const depth = new THREE.DepthTexture(4, 4, THREE.UnsignedInt248Type); depth.format = THREE.DepthStencilFormat;
    this.scene = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, depthTexture: depth, stencilBuffer: true });
    this.ao = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    for (let i = 0; i < 5; i++) this.mips.push(new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false }));
    this.mAO = this.mk(AO_FS, { tDepth: depth, uInv: new THREE.Matrix4(), uProj: new THREE.Matrix4(), uPx: new THREE.Vector2(), uNF: new THREE.Vector2() });
    this.mDown = this.mk(DOWN_FS, { tSrc: null, uPx: new THREE.Vector2(), uFirst: 0 });
    this.mUp = this.mk(UP_FS, { tSrc: null, uPx: new THREE.Vector2() }, { blending: THREE.AdditiveBlending, transparent: true });
    this.mOut = this.mk(OUT_FS, { tScene: this.scene.texture, tAO: this.ao.texture, tBloom: this.mips[0].texture, tDepth: depth, uAoPx: new THREE.Vector2(), uInv: new THREE.Matrix4(), uTime: 0, uNight: 0 }, { toneMapped: true });
    this.quad.frustumCulled = false; this.sc.add(this.quad);
  }
  private pass(r: THREE.WebGLRenderer, m: THREE.Material, to: THREE.WebGLRenderTarget | null) { this.quad.material = m; r.setRenderTarget(to); r.render(this.sc, this.cam); }
  render(r: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.PerspectiveCamera, time: number, night: number) {
    const w = r.domElement.width, h = r.domElement.height;
    if (w !== this.w || h !== this.h) {
      this.w = w; this.h = h; this.scene.setSize(w, h); this.ao.setSize(Math.max(1, w >> 1), Math.max(1, h >> 1));
      this.mips.forEach((m, i) => m.setSize(Math.max(1, w >> (i + 1)), Math.max(1, h >> (i + 1))));
    }
    r.setRenderTarget(this.scene); r.clear(); r.render(scene, cam);
    const auto = r.autoClear; r.autoClear = false; const shadow = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false;
    const a = this.mAO.uniforms; a.uInv.value.copy(cam.projectionMatrixInverse); a.uProj.value.copy(cam.projectionMatrix); a.uPx.value.set(1 / w, 1 / h);
    this.pass(r, this.mAO, this.ao);
    const d = this.mDown.uniforms; let src: THREE.WebGLRenderTarget = this.scene;
    this.mips.forEach((m, i) => { d.tSrc.value = src.texture; d.uPx.value.set(1 / src.width, 1 / src.height); d.uFirst.value = i ? 0 : 1; this.pass(r, this.mDown, m); src = m; });
    const u = this.mUp.uniforms;
    for (let i = this.mips.length - 1; i > 0; i--) { u.tSrc.value = this.mips[i].texture; u.uPx.value.set(1 / this.mips[i].width, 1 / this.mips[i].height); this.pass(r, this.mUp, this.mips[i - 1]); }
    const o = this.mOut.uniforms; o.uAoPx.value.set(1 / this.ao.width, 1 / this.ao.height); o.uInv.value.copy(cam.projectionMatrixInverse); o.uTime.value = time % 10; o.uNight.value = night;
    this.pass(r, this.mOut, null);
    r.autoClear = auto; r.shadowMap.autoUpdate = shadow;
  }
}
