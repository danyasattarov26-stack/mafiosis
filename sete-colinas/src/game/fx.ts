// Combat effects in two draw calls of points (glowing and solid), one of lines (tracers) and one light:
// muzzle flashes, sparks, dust, blood, smoke and fireballs.
import * as THREE from "three";

const N = 3600;
const VERT = `attribute float aSeed; varying float vS; attribute float aSize; attribute float aAlpha; attribute vec3 aColor;
varying float vA; varying vec3 vC;
void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * 600.0 / max(0.5, -mv.z); vA = aAlpha; vC = aColor; vS = aSeed; }`;
const FRAG = `varying float vA; varying vec3 vC; varying float vS;
float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float n2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0 - 2.0*f); return mix(mix(h(i), h(i + vec2(1,0)), f.x), mix(h(i + vec2(0,1)), h(i + vec2(1,1)), f.x), f.y); }
void main(){ float cs = cos(vS * 6.28), sn = sin(vS * 6.28); vec2 d = gl_PointCoord - 0.5; float r = dot(d,d)*4.0; if (r > 1.0) discard;
  // billows: no two puffs alike, ragged at the edge, lit from above
  vec2 q = mat2(cs, sn, -sn, cs) * d * 5.0 + vS * 40.0; float n = n2(q) * 0.6 + n2(q * 2.3 + 7.0) * 0.4;
  float a = smoothstep(0.0, 0.55, 1.0 - r - (1.0 - n) * 0.62);
  gl_FragColor = vec4(vC * (0.62 + 0.75 * n - d.y * 0.55), vA * a); }`;

class Pool {
  geo = new THREE.BufferGeometry();
  pos = new Float32Array(N * 3); col = new Float32Array(N * 3); size = new Float32Array(N); alpha = new Float32Array(N);
  vel = new Float32Array(N * 3); life = new Float32Array(N); max = new Float32Array(N); grow = new Float32Array(N); grav = new Float32Array(N); a0 = new Float32Array(N); heat = new Uint8Array(N); c0 = new Float32Array(N * 3);
  next = 0; points: THREE.Points;
  constructor(scene: THREE.Scene, additive: boolean) {
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("aColor", new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("aSize", new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute("aAlpha", new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    { const sd = new Float32Array(N); for (let i = 0; i < N; i++) sd[i] = Math.random(); this.geo.setAttribute("aSeed", new THREE.BufferAttribute(sd, 1)); }
    const m = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
    this.points = new THREE.Points(this.geo, m);
    this.points.frustumCulled = false; this.points.renderOrder = 5;
    scene.add(this.points);
  }
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, c: THREE.Color, alpha = 1, grow = 0, grav = 0, heat = 0) {
    const i = this.next; this.next = (this.next + 1) % N;
    this.heat[i] = heat; this.c0.set([c.r, c.g, c.b], i * 3);
    this.pos.set([x, y, z], i * 3); this.vel.set([vx, vy, vz], i * 3); this.col.set([c.r, c.g, c.b], i * 3);
    this.life[i] = life; this.max[i] = life; this.size[i] = size; this.a0[i] = alpha; this.alpha[i] = alpha; this.grow[i] = grow; this.grav[i] = grav;
  }
  update(dt: number) {
    let any = false;
    for (let i = 0; i < N; i++) {
      if (this.life[i] <= 0) { if (this.alpha[i] !== 0) { this.alpha[i] = 0; any = true; } continue; }
      any = true;
      this.life[i] -= dt;
      const k = Math.max(0, this.life[i] / this.max[i]);
      this.vel[i * 3 + 1] -= this.grav[i] * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.size[i] += this.grow[i] * dt;
      this.alpha[i] = this.a0[i] * k;
      if (this.heat[i]) {
        // white-hot → orange → deep red → soot; slows down like a rolling fireball
        const t = 1 - k, a = Math.min(1, t * 2.2), b = Math.max(0, (t - 0.45) / 0.55);
        const r = this.c0[i * 3] * (1 - a) + 1.0 * a, g = this.c0[i * 3 + 1] * (1 - a) + 0.32 * a, bl = this.c0[i * 3 + 2] * (1 - a) + 0.06 * a;
        this.col[i * 3] = r * (1 - b) + 0.12 * b; this.col[i * 3 + 1] = g * (1 - b) + 0.07 * b; this.col[i * 3 + 2] = bl * (1 - b) + 0.05 * b;
        const drag = Math.max(0, 1 - 2.2 * dt);
        this.vel[i * 3] *= drag; this.vel[i * 3 + 2] *= drag; this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * drag + 3 * dt;
      }
    }
    if (!any) return;
    for (const n of ["position", "aColor", "aSize", "aAlpha"]) (this.geo.attributes[n] as THREE.BufferAttribute).needsUpdate = true;
  }
}

const C = (h: number) => new THREE.Color(h);
const HOT = new THREE.Color(1, 0.93, 0.7), SOOT = new THREE.Color(0x1c1a19), DEBRIS = new THREE.Color(0x2b2622);
const FLASH = C(0xffc860), SPARK = C(0xffd890), DUST = C(0xb9ad98), BLOOD = C(0x8a0d0d), SMOKE = C(0x3a3836), FIRE = C(0xff7a20), GREY = C(0x8f8b86), WHITE = C(0xe9eef2);

export class Fx {
  glow: Pool; solid: Pool;
  private lines: THREE.LineSegments;
  private lpos = new Float32Array(64 * 6); private lcol = new Float32Array(64 * 6); private llife = new Float32Array(64); private lnext = 0;
  light = new THREE.PointLight(0xffb050, 0, 14, 1.6);
  private rings: THREE.Mesh[] = []; private ringNext = 0;
  private fires: { p: THREE.Vector3; t: number }[] = [];
  private lightT = 0;
  constructor(scene: THREE.Scene) {
    this.glow = new Pool(scene, true);
    this.solid = new Pool(scene, false);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.lpos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("color", new THREE.BufferAttribute(this.lcol, 3).setUsage(THREE.DynamicDrawUsage));
    this.lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.lines.frustumCulled = false;
    scene.add(this.lines, this.light);
    for (let i = 0; i < 3; i++) {
      const r = new THREE.Mesh(new THREE.RingGeometry(0.8, 1, 48), new THREE.MeshBasicMaterial({ color: 0xfff0d0, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
      r.rotation.x = -Math.PI / 2; r.visible = false; r.renderOrder = 6;
      this.rings.push(r); scene.add(r);
    }
  }
  muzzle(p: THREE.Vector3, dir: THREE.Vector3, big = 1) {
    for (let i = 0; i < 4; i++) this.glow.emit(p.x + dir.x * 0.08 * i, p.y + dir.y * 0.08 * i, p.z + dir.z * 0.08 * i, dir.x * 2, dir.y * 2, dir.z * 2, 0.05, (0.22 - i * 0.04) * big, FLASH, 1);
    this.solid.emit(p.x, p.y, p.z, dir.x * 1.5, 0.6, dir.z * 1.5, 0.7, 0.12 * big, GREY, 0.35, 0.8);
    this.light.position.copy(p); this.light.intensity = 25 * big; this.lightT = 0.05;
  }
  tracer(a: THREE.Vector3, b: THREE.Vector3) {
    const i = this.lnext; this.lnext = (this.lnext + 1) % 64;
    // a short streak near the far end reads better than a laser
    const t0 = 0.15 + Math.random() * 0.3;
    this.lpos.set([a.x + (b.x - a.x) * t0, a.y + (b.y - a.y) * t0, a.z + (b.z - a.z) * t0, b.x, b.y, b.z], i * 6);
    this.llife[i] = 0.06;
  }
  impact(p: THREE.Vector3, n: THREE.Vector3 | null, kind: "dust" | "blood" | "metal") {
    const nx = n?.x ?? 0, ny = n?.y ?? 1, nz = n?.z ?? 0;
    if (kind === "blood") {
      for (let i = 0; i < 7; i++) this.solid.emit(p.x, p.y, p.z, nx * 1.5 + (Math.random() - 0.5) * 2, Math.random() * 2, nz * 1.5 + (Math.random() - 0.5) * 2, 0.5, 0.09, BLOOD, 0.9, 0.1, 9);
      return;
    }
    for (let i = 0; i < 5; i++) this.glow.emit(p.x, p.y, p.z, nx * 3 + (Math.random() - 0.5) * 5, ny * 3 + Math.random() * 3, nz * 3 + (Math.random() - 0.5) * 5, 0.18, 0.05, SPARK, 1, 0, 14);
    if (kind === "dust") for (let i = 0; i < 3; i++) this.solid.emit(p.x, p.y, p.z, nx * 0.8 + (Math.random() - 0.5), ny * 0.8 + Math.random() * 0.5, nz * 0.8 + (Math.random() - 0.5), 0.8, 0.18, DUST, 0.6, 0.6);
  }
  /** a proper blast: white flash, a rolling fireball that cools to soot, a shock ring, flying sparks and debris,
   *  a smoke column that climbs and spreads, and a fire left burning for a while. `s` scales it (cars 1, jets 2-3). */
  explosion(p: THREE.Vector3, s = 1) {
    const R = Math.random;
    for (let i = 0; i < 6; i++) this.glow.emit(p.x, p.y + 0.6, p.z, 0, 0, 0, 0.12 + R() * 0.06, (5 + R() * 3) * s, HOT, 1, 30 * s);
    for (let i = 0; i < 46; i++) {
      const a = R() * Math.PI * 2, u = R() * 2 - 1, v = (4 + R() * 10) * s, r = Math.sqrt(1 - u * u);
      this.glow.emit(p.x + (R() - 0.5) * s, p.y + 0.8, p.z + (R() - 0.5) * s, Math.cos(a) * r * v, Math.abs(u) * v * 0.7 + 2, Math.sin(a) * r * v, 0.8 + R() * 0.8, (1.8 + R() * 1.6) * s, R() < 0.5 ? HOT : FIRE, 1, 2.4 * s, 0, 1);
    }
    for (let i = 0; i < 34; i++) {
      const a = R() * Math.PI * 2, v = R() * 5 * s;
      this.solid.emit(p.x + Math.cos(a) * v * 0.4, p.y + 1 + R() * 2 * s, p.z + Math.sin(a) * v * 0.4, Math.cos(a) * v, 3 + R() * 5, Math.sin(a) * v, 4 + R() * 4, (1.4 + R()) * s, R() < 0.5 ? SMOKE : SOOT, 0.7, 1.6 * s);
    }
    for (let i = 0; i < 34; i++) this.glow.emit(p.x, p.y + 0.6, p.z, (R() - 0.5) * 36 * s, R() * 22 * s, (R() - 0.5) * 36 * s, 0.8 + R() * 0.9, 0.1 + R() * 0.08, SPARK, 1, 0, 16);
    for (let i = 0; i < 12; i++) this.solid.emit(p.x, p.y + 0.6, p.z, (R() - 0.5) * 22 * s, 6 + R() * 14 * s, (R() - 0.5) * 22 * s, 1.6 + R(), 0.22 * s, DEBRIS, 1, 0, 18);
    // shock ring
    const ring = this.rings[this.ringNext]; this.ringNext = (this.ringNext + 1) % this.rings.length;
    ring.position.set(p.x, p.y + 0.4, p.z); ring.scale.setScalar(0.5); ring.visible = true; ring.userData.t = 0; ring.userData.s = s;
    this.light.position.copy(p).setY(p.y + 3); this.light.distance = 60 * s; this.light.intensity = 900 * s; this.lightT = s > 1.5 ? 1.4 : 0.5;
    this.fires.push({ p: p.clone(), t: 3 + 3 * s });
  }
  /** steel on tarmac */
  sparks(p: THREE.Vector3, vx: number, vz: number) { for (let i = 0; i < 8; i++) this.glow.emit(p.x, p.y, p.z, vx + (Math.random() - 0.5) * 6, 1 + Math.random() * 4, vz + (Math.random() - 0.5) * 6, 0.35 + Math.random() * 0.3, 0.07, SPARK, 1, 0, 12); }
  /** a proper fuel fire: flames licking up through black smoke that climbs away */
  blaze(p: THREE.Vector3, dt: number, s: number) {
    const R = Math.random; if (R() < dt * 26) this.glow.emit(p.x + (R() - 0.5) * s * 1.6, p.y + 0.2, p.z + (R() - 0.5) * s * 1.6, (R() - 0.5), 2.4 + R() * 2.6 * s, (R() - 0.5), 0.55 + R() * 0.4, (0.8 + R() * 0.5) * s, R() < 0.35 ? HOT : FIRE, 0.95, 0.5 * s, 0, 1);
    if (R() < dt * 7) this.solid.emit(p.x + (R() - 0.5) * s, p.y + 1.6 * s, p.z + (R() - 0.5) * s, 1.4 + R(), 3.4 + R() * 1.6, (R() - 0.5) * 1.4, 6 + R() * 4, 1.2 * s, SOOT, 0.72, 1.3 * s);
  }
  smoulder(p: THREE.Vector3, dt: number, s: number) { if (Math.random() < dt * 2.2) this.solid.emit(p.x, p.y + 0.4, p.z, 0.9 + Math.random() * 0.6, 1.6, (Math.random() - 0.5), 6, 0.7 * s, GREY, 0.3, 0.8 * s); }
  /** air squeezed off a wing */
  vapour(x: number, y: number, z: number, a: number, size = 0.5) { this.solid.emit(x, y, z, 0, 0, 0, 0.7, size, WHITE, a, 1.2); }
  /** burning wreck: a little fire and smoke each frame */
  burn(p: THREE.Vector3, dt: number) {
    if (Math.random() < dt * 30) this.glow.emit(p.x + (Math.random() - 0.5), p.y, p.z + (Math.random() - 0.5), 0, 2 + Math.random() * 2, 0, 0.5, 0.6, FIRE, 0.9, 0.5);
    if (Math.random() < dt * 12) this.solid.emit(p.x, p.y + 0.8, p.z, (Math.random() - 0.5), 2.5, (Math.random() - 0.5), 2.5, 0.8, SMOKE, 0.5, 1.6);
  }
  update(dt: number) {
    this.glow.update(dt); this.solid.update(dt);
    let any = false;
    for (let i = 0; i < 64; i++) {
      if (this.llife[i] <= 0) continue;
      any = true;
      this.llife[i] -= dt;
      const k = Math.max(0, this.llife[i] / 0.06);
      this.lcol.set([1 * k, 0.85 * k, 0.5 * k, 0.6 * k, 0.4 * k, 0.2 * k], i * 6);
      if (this.llife[i] <= 0) this.lcol.fill(0, i * 6, i * 6 + 6);
    }
    if (any) { (this.lines.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true; (this.lines.geometry.attributes.color as THREE.BufferAttribute).needsUpdate = true; }
    if (this.lightT > 0) { this.lightT -= dt; if (this.lightT <= 0) { this.light.intensity = 0; this.light.distance = 14; } else this.light.intensity *= Math.pow(0.02, dt); }
    for (const r of this.rings) {
      if (!r.visible) continue;
      const t = (r.userData.t += dt), s = r.userData.s;
      r.scale.setScalar(1 + t * 70 * s);
      (r.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 0.55 * (1 - t / 0.45));
      if (t > 0.45) r.visible = false;
    }
    for (let i = this.fires.length - 1; i >= 0; i--) {
      const f = this.fires[i]; f.t -= dt;
      if (f.t <= 0) { this.fires.splice(i, 1); continue; }
      this.burn(f.p, dt);
    }
  }
}
