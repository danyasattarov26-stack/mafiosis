/*
  Draws a soft-body car. The body is a smooth skin stretched over the physics nodes: every vertex is a
  point on one of the node quads (bilinear in u, v) pushed out along that quad's normal, so when the
  physics dents a quad, the paint dents with it. Glass, lights, trim, bumpers and wheels follow the same nodes.
*/
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CarDef } from '../cars/build';
import type { Spec, Station } from '../cars/specs';

const UV5 = [0, 0.1, 0.5, 0.9, 1];

/** a quad of four node ids: A (u0 v0), B (u1 v0), C (u1 v1), D (u0 v1) */
type Quad = [number, number, number, number];
interface Sample { q: Quad; u: number; v: number; bulge: number; lift: number }

/** writes the skinned point for a sample into out[o..o+2]; also returns the quad normal in nrm */
const nrm = new Float32Array(3);
function samplePoint(P: ArrayLike<number>, s: Sample, out: Float32Array, o: number) {
  const [A, B, C, D] = s.q, u = s.u, v = s.v;
  const a = A * 3, b = B * 3, c = C * 3, d = D * 3;
  const w0 = (1 - u) * (1 - v), w1 = u * (1 - v), w2 = u * v, w3 = (1 - u) * v;
  let x = P[a] * w0 + P[b] * w1 + P[c] * w2 + P[d] * w3;
  let y = P[a + 1] * w0 + P[b + 1] * w1 + P[c + 1] * w2 + P[d + 1] * w3;
  let z = P[a + 2] * w0 + P[b + 2] * w1 + P[c + 2] * w2 + P[d + 2] * w3;
  const off = s.bulge + s.lift;
  if (off !== 0) {
    const dux = (1 - v) * (P[b] - P[a]) + v * (P[c] - P[d]), duy = (1 - v) * (P[b + 1] - P[a + 1]) + v * (P[c + 1] - P[d + 1]), duz = (1 - v) * (P[b + 2] - P[a + 2]) + v * (P[c + 2] - P[d + 2]);
    const dvx = (1 - u) * (P[d] - P[a]) + u * (P[c] - P[b]), dvy = (1 - u) * (P[d + 1] - P[a + 1]) + u * (P[c + 1] - P[b + 1]), dvz = (1 - u) * (P[d + 2] - P[a + 2]) + u * (P[c + 2] - P[b + 2]);
    let nx = duy * dvz - duz * dvy, ny = duz * dvx - dux * dvz, nz = dux * dvy - duy * dvx;
    const l = Math.hypot(nx, ny, nz);
    if (l > 1e-9) { nx /= l; ny /= l; nz /= l; x += nx * off; y += ny * off; z += nz * off; nrm[0] = nx; nrm[1] = ny; nrm[2] = nz; }
  }
  out[o] = x; out[o + 1] = y; out[o + 2] = z;
}

let crackTex: THREE.Texture | null = null;
function cracks() {
  if (crackTex) return crackTex;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(30,40,46,0.55)'; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = 'rgba(235,245,255,0.9)'; g.lineWidth = 1.2;
  let seed = 7; const R = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let k = 0; k < 3; k++) {
    const cx = 20 + R() * 88, cy = 20 + R() * 88;
    for (let i = 0; i < 11; i++) {
      let x = cx, y = cy, a = R() * Math.PI * 2;
      g.beginPath(); g.moveTo(x, y);
      for (let s = 0; s < 6; s++) { a += (R() - 0.5) * 0.7; x += Math.cos(a) * 14; y += Math.sin(a) * 14; g.lineTo(x, y); }
      g.stroke();
    }
    for (let r = 6; r < 40; r += 9) { g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke(); }
  }
  crackTex = new THREE.CanvasTexture(c); crackTex.colorSpace = THREE.SRGBColorSpace;
  return crackTex;
}

export interface CarState {
  pos: Float32Array; wheels: Float32Array; fwd: number[]; up: number[]; com: number[];
  windows: string[]; lights: string[]; parts: string[]; health: number; speed: number; brake: number;
  jets?: number[]; steer?: number;
}

const BIG = new Set(['bus', 'truck']);
const ADD = THREE.AdditiveBlending;

export class CarView {
  group = new THREE.Group();
  comRest: THREE.Vector3;
  private body: THREE.Mesh; private bodyS: Sample[] = [];
  private under: THREE.Mesh; private underS: Sample[] = [];
  private glass: THREE.Mesh; private broken: THREE.Mesh; private glassS: Sample[] = []; private glassWin: number[] = [];
  private decal: THREE.Mesh; private decalS: Sample[] = [];
  private lamps: THREE.Mesh; private lampS: Sample[] = []; private lampInfo: { id: string; front: boolean; n: number }[] = [];
  private bumpers: { mesh: THREE.Mesh; nodes: number[] }[] = [];
  private wheelObjs: THREE.Group[] = [];
  private interior = new THREE.Group();
  private flames: { mesh: THREE.Mesh; kind: 0 | 1 }[] = [];
  private steerWheel: THREE.Mesh | null = null;
  /** local spots VR needs: steering wheel frame, gear lever base, handbrake pivot */
  cockpit = { wheel: new THREE.Group(), shifter: new THREE.Group(), knob: new THREE.Mesh(), handbrake: new THREE.Group(), display: null as THREE.Mesh | null, wheelR: 0.18, lock: 2.4, seatY: 0.6 };
  /** the bike's rider (hidden when you ride from the rider's own eyes) */
  rider: THREE.Group | null = null;
  private prop: THREE.Group | null = null;
  /** off in VR: your seat doesn't lean, so the drawn bike mustn't either */
  leanOn = true;
  private lean = 0; private lastHead: number | null = null;
  private paint: THREE.MeshStandardMaterial;
  private brokenSet = new Set<string>();
  private lightsBroken = new Set<string>();
  readonly windowIds: string[];

  constructor(public def: CarDef, color: string, env: THREE.Texture | null, shadows: boolean) {
    const spec = def.spec, S = def.ring.length, ring = def.ring, big = BIG.has(spec.style);
    let mx = 0, my = 0, mz = 0, M = 0;
    for (const n of def.nodes) { mx += n.x * n.m; my += n.y * n.m; mz += n.z * n.m; M += n.m; }
    this.comRest = new THREE.Vector3(mx / M, my / M, mz / M);
    this.paint = new THREE.MeshStandardMaterial({ color, roughness: 0.32, metalness: 0.35, side: THREE.DoubleSide, envMap: env, envMapIntensity: 0.9 });
    // seen from inside the car, the skin is the cabin trim (roof lining, pillars, door tops), not the outside paint
    this.paint.onBeforeCompile = sh => {
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <color_fragment>', '#include <color_fragment>\n  if (!gl_FrontFacing) diffuseColor.rgb = vec3(0.075, 0.078, 0.088);')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n  if (!gl_FrontFacing) metalnessFactor = 0.0;')
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  if (!gl_FrontFacing) roughnessFactor = 0.95;');
    };

    // ---- painted skin over the five upper edges (b+ → belt+ → top+ → top− → belt− → b−) ----
    const winAt = new Map<string, number>();
    def.windows.forEach((w, wi) => { for (const [i, e] of w.quads) winAt.set(`${i},${e}`, wi); });
    const bulgeOf = [0, big ? 0.025 : 0.06, big ? 0.01 : 0.02, big ? 0.02 : 0.045, big ? 0.01 : 0.02, big ? 0.025 : 0.06, 0];
    const taper = (i: number) => (i === 0 || i === S - 1 ? 0 : i === 1 || i === S - 2 ? 0.7 : 1);
    const sideQuad = (i: number, e: number): Quad => [ring[i][e], ring[i][(e + 1) % 7], ring[i + 1][(e + 1) % 7], ring[i + 1][e]];
    const rows = (S - 1) * 4 + 1, cols = 5 * 4 + 1;
    for (let r = 0; r < rows; r++) {
      const seg = Math.min(Math.floor(r / 4), S - 2), v = UV5[r - seg * 4];
      for (let c = 0; c < cols; c++) {
        const ei = Math.min(Math.floor(c / 4), 4), u = UV5[c - ei * 4], e = ei + 1;
        const tp = taper(seg) * (1 - v) + taper(seg + 1) * v;
        this.bodyS.push({ q: sideQuad(seg, e), u, v, bulge: bulgeOf[e] * Math.sin(Math.PI * u) * tp, lift: 0 });
      }
    }
    const idx: number[] = [];
    for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) {
      const seg = Math.floor(r / 4), e = 1 + Math.floor(c / 4), lr = r % 4, lc = c % 4;
      if (winAt.has(`${seg},${e}`) && (lr === 1 || lr === 2) && (lc === 1 || lc === 2)) continue;   // window opening
      const a = r * cols + c, b = a + 1, cc = a + cols + 1, d = a + cols;
      idx.push(a, b, cc, a, cc, d);
    }
    // ---- nose and tail caps (lower panel, upper panel, bottom wedge) ----
    const capQuads = (front: boolean) => {
      const R = front ? ring[S - 1] : ring[0];
      const lo: Quad = front ? [R[6], R[1], R[2], R[5]] : [R[1], R[6], R[5], R[2]];
      const hi: Quad = front ? [R[5], R[2], R[3], R[4]] : [R[2], R[5], R[4], R[3]];
      return { lo, hi };
    };
    const capSamples = (q: Quad, bulge: number, U: number[], V: number[]) => {
      const base = this.bodyS.length;
      for (const v of V) for (const u of U) this.bodyS.push({ q, u, v, bulge: bulge * Math.sin(Math.PI * u) * Math.sin(Math.PI * v), lift: 0 });
      for (let j = 0; j < V.length - 1; j++) for (let i = 0; i < U.length - 1; i++) {
        const a = base + j * U.length + i, b = a + 1, c = a + U.length + 1, d = a + U.length;
        idx.push(a, b, c, a, c, d);
      }
    };
    const CU = [0, 0.15, 0.35, 0.5, 0.65, 0.85, 1], CV = [0, 0.33, 0.66, 1];
    for (const front of [true, false]) {
      const { lo, hi } = capQuads(front);
      capSamples(lo, big ? 0.03 : 0.09, CU, CV);
      capSamples(hi, big ? 0.02 : 0.05, CU, CV);
    }
    this.body = this.makeMesh(this.bodyS, idx, this.paint);
    this.body.castShadow = shadows;

    // ---- underside (dark) ----
    const uidx: number[] = [];
    for (let i = 0; i < S; i++) for (const k of [6, 0, 1]) this.underS.push({ q: [ring[i][k], ring[i][k], ring[i][k], ring[i][k]], u: 0, v: 0, bulge: 0, lift: 0 });
    for (let i = 0; i < S - 1; i++) for (let k = 0; k < 2; k++) { const a = i * 3 + k, b = a + 1, c = a + 4, d = a + 3; uidx.push(a, d, c, a, c, b); }
    for (const [i] of [[0], [S - 1]]) { const a = i * 3; uidx.push(a, a + 1, a + 2); }
    this.under = this.makeMesh(this.underS, uidx, new THREE.MeshStandardMaterial({ color: '#1b1b1f', roughness: 0.9, side: THREE.DoubleSide }));

    // ---- glass ----
    const G3 = [0.1, 0.5, 0.9], gidx: number[] = [], guv: number[] = [];
    def.windows.forEach((w, wi) => {
      const [i, e] = w.quads[0], q = sideQuad(i, e);
      const base = this.glassS.length;
      const tp0 = taper(i), tp1 = taper(i + 1);
      for (const v of G3) for (const u of G3) {
        const tp = tp0 * (1 - v) + tp1 * v;
        this.glassS.push({ q, u, v, bulge: bulgeOf[e] * Math.sin(Math.PI * u) * tp, lift: 0.006 });
        this.glassWin.push(wi); guv.push((u - 0.1) / 0.8, (v - 0.1) / 0.8);
      }
      for (let j = 0; j < 2; j++) for (let k = 0; k < 2; k++) { const a = base + j * 3 + k; gidx.push(a, a + 1, a + 4, a, a + 4, a + 3); }
    });
    this.windowIds = def.windows.map(w => w.id);
    const glassMat = new THREE.MeshStandardMaterial({ color: '#16242c', roughness: 0.06, metalness: 0.7, envMap: env, envMapIntensity: 1.3 });
    const brokenMat = new THREE.MeshStandardMaterial({ map: cracks(), transparent: true, roughness: 0.4, metalness: 0.2, depthWrite: false });
    this.glass = this.makeMesh(this.glassS, gidx, glassMat, guv);
    this.broken = this.makeMesh(this.glassS, gidx, brokenMat, guv);
    this.broken.renderOrder = 2;

    // ---- trim decals (grille, plate, stripes) and lamps ----
    const didx: number[] = [], dcol: number[] = [];
    const front = capQuads(true), rear = capQuads(false);
    const capBulge = (u: number, v: number, b: number) => b * Math.sin(Math.PI * u) * Math.sin(Math.PI * v);
    // cap decals need the cap's two-way bulge, so add them by hand
    const capRect = (list: Sample[], ids: number[], cols: number[], q: Quad, b: number, u0: number, u1: number, v0: number, v1: number, color: string, lift = 0.012) => {
      const base = list.length, col = new THREE.Color(color);
      const U = [u0, (u0 + u1) / 2, u1];
      for (const v of [v0, v1]) for (const u of U) { list.push({ q, u, v, bulge: capBulge(u, v, b), lift }); cols.push(col.r, col.g, col.b); }
      for (let k = 0; k < 2; k++) { const a = base + k; ids.push(a, a + 1, a + 4, a, a + 4, a + 3); }
    };
    const loB = big ? 0.03 : 0.09;
    const trim = spec.style === 'muscle' ? '#c9ccd1' : '#141416';
    if (spec.engineAt === 'front') capRect(this.decalS, didx, dcol, front.lo, loB, 0.33, 0.67, 0.25, 0.8, trim);
    else capRect(this.decalS, didx, dcol, rear.lo, loB, 0.3, 0.7, 0.15, 0.55, '#141416');
    const bike = spec.style === 'bike', plane = spec.style === 'plane';
    if (!plane) capRect(this.decalS, didx, dcol, rear.lo, loB, 0.41, 0.59, big ? 0.6 : bike ? 0.1 : 0.3, big ? 0.75 : bike ? 0.5 : 0.62, '#f2f2e6');   // number plate
    if (spec.style !== 'bus' && !bike && !plane) capRect(this.decalS, didx, dcol, front.lo, loB, 0.41, 0.59, 0.05, 0.22, '#f2f2e6');
    const stripe = spec.colors[1] === color ? spec.colors[4] : (spec.style === 'muscle' ? '#f5f5f5' : spec.colors[1]);
    for (let i = 0; i < S - 1; i++) {
      const s = spec.stations[i];
      const tp0 = taper(i), tp1 = taper(i + 1);
      if (spec.style === 'muscle' && !s.top) for (const [u0, u1] of [[0.36, 0.45], [0.55, 0.64]]) addStripe(this.decalS, didx, dcol, sideQuad(i, 3), u0, u1, bulgeOf[3], tp0, tp1, stripe);
      if (spec.style === 'super') for (const e of [1, 5]) addStripe(this.decalS, didx, dcol, sideQuad(i, e), e === 1 ? 0 : 0.8, e === 1 ? 0.2 : 1, bulgeOf[e], tp0, tp1, '#1a1b1f');
      if (spec.style === 'coupe') for (const e of [1, 5]) addStripe(this.decalS, didx, dcol, sideQuad(i, e), e === 1 ? 0.62 : 0.28, e === 1 ? 0.72 : 0.38, bulgeOf[e], tp0, tp1, stripe);
      if (spec.style === 'bus') for (const e of [1, 5]) addStripe(this.decalS, didx, dcol, sideQuad(i, e), e === 1 ? 0.7 : 0.2, e === 1 ? 0.8 : 0.3, bulgeOf[e], tp0, tp1, stripe);
      if (spec.style === 'truck' && !s.side && i > 0 && i < 5) for (const e of [2, 4]) addStripe(this.decalS, didx, dcol, sideQuad(i, e), 0.3, 0.55, bulgeOf[e], tp0, tp1, stripe);
    }
    function addStripe(list: Sample[], ids: number[], cols: number[], q: Quad, u0: number, u1: number, b: number, tp0: number, tp1: number, color: string) {
      const base = list.length, col = new THREE.Color(color);
      for (const v of [0, 1]) for (const u of [u0, (u0 + u1) / 2, u1]) { list.push({ q, u, v, bulge: b * Math.sin(Math.PI * u) * (tp0 * (1 - v) + tp1 * v), lift: 0.008 }); cols.push(col.r, col.g, col.b); }
      for (let k = 0; k < 2; k++) { const a = base + k; ids.push(a, a + 1, a + 4, a, a + 4, a + 3); }
    }
    this.decal = this.makeMesh(this.decalS, didx, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.3, side: THREE.DoubleSide, envMap: env }), undefined, dcol);

    const lidx: number[] = [], lcol: number[] = [];
    for (const l of def.lights) {
      const q = l.front ? front.lo : rear.lo;
      // which end of the cap is this side: the front cap runs b− → b+, the tail cap b+ → b−
      const plusEnd = l.front ? l.side > 0 : l.side < 0;
      const [u0, u1] = plusEnd ? [0.74, 0.93] : [0.07, 0.26];
      const [v0, v1] = big ? [0.12, 0.32] : [0.4, 0.95];
      const n0 = this.lampS.length;
      capRect(this.lampS, lidx, lcol, q, loB, u0, u1, v0, v1, l.front ? '#fff6d8' : '#ff2a2a', 0.016);
      this.lampInfo.push({ id: l.id, front: l.front, n: n0 });
    }
    this.lamps = this.makeMesh(this.lampS, lidx, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }), undefined, lcol);

    // ---- bumpers ----
    for (const part of def.parts) {
      const n = part.nodes;   // index = xi*4 + yi*2 + zi  (x: +w,−w; y: low,high; z: outer,inner)
      const faces = [[0, 2, 6, 4], [1, 5, 7, 3], [0, 1, 3, 2], [4, 6, 7, 5], [2, 3, 7, 6], [0, 4, 5, 1]];
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(24 * 3), 3));
      const fi: number[] = []; faces.forEach((_, k) => fi.push(k * 4, k * 4 + 1, k * 4 + 2, k * 4, k * 4 + 2, k * 4 + 3));
      geo.setIndex(fi);
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: spec.style === 'muscle' ? '#d8dbe0' : '#232327', roughness: spec.style === 'muscle' ? 0.15 : 0.6, metalness: spec.style === 'muscle' ? 0.9 : 0.1, side: THREE.DoubleSide, envMap: env }));
      mesh.castShadow = shadows; mesh.frustumCulled = false;
      (mesh.userData as any).faces = faces.flat().map(k => n[k]);
      this.bumpers.push({ mesh, nodes: n });
      this.group.add(mesh);
    }

    // ---- wheels ----
    for (const w of def.wheels) {
      const g = new THREE.Group();
      const tyre = new THREE.Mesh(new THREE.CylinderGeometry(w.R, w.R, w.W, 22, 1).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#16161a', roughness: 0.92 }));
      const rimR = w.R * (big ? 0.55 : 0.64);
      const parts: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(rimR, rimR, w.W + 0.012, 16, 1).rotateZ(Math.PI / 2)];
      for (let k = 0; k < 5; k++) parts.push(new THREE.BoxGeometry(w.W + 0.03, rimR * 1.7, rimR * 0.22).rotateX((k * Math.PI * 2) / 5));
      const hubcap = new THREE.CylinderGeometry(rimR * 0.3, rimR * 0.3, w.W + 0.05, 10).rotateZ(Math.PI / 2); parts.push(hubcap);
      const rim = new THREE.Mesh(mergeGeometries(parts.map(p => p.toNonIndexed()))!, new THREE.MeshStandardMaterial({ color: big ? '#c8ccd2' : spec.style === 'muscle' ? '#e0e3e8' : '#7d838c', roughness: 0.25, metalness: 0.85, envMap: env }));
      tyre.castShadow = shadows;
      g.add(tyre, rim); g.matrixAutoUpdate = false;
      this.wheelObjs.push(g); this.group.add(g);
    }

    // ---- dashboard, firewall and steering wheel (rigid, so the cockpit view looks like a cockpit) ----
    if (bike) this.buildBike(spec, env);
    else {
    const wi = Math.max(0, spec.stations.findIndex(s => s.top === 'front')), cowl = spec.stations[Math.min(S - 1, wi + 1)], low0 = spec.stations[wi];
    const dashMat = new THREE.MeshStandardMaterial({ color: '#202228', roughness: 0.85 });
    const dw = Math.min(cowl.wl, cowl.wb) * 0.96, top = cowl.yt - 0.03, bot = low0.yb + 0.04, depth = Math.min(0.6, (cowl.z - low0.z) * 0.8);
    const dash = new THREE.Mesh(new THREE.BoxGeometry(dw * 2, top - bot, depth), dashMat);
    dash.position.set(0, (top + bot) / 2, cowl.z - depth / 2 - 0.02);
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(big ? 0.24 : 0.18, 0.028, 12, 36), new THREE.MeshStandardMaterial({ color: '#17181c', roughness: 0.55, metalness: 0.1 }));
    const d = spec.driver, wz = Math.min(cowl.z - depth - 0.05, d.z + (big ? 0.55 : 0.45));
    const wheelBase = this.cockpit.wheel; this.cockpit.wheelR = big ? 0.24 : 0.18;
    wheelBase.position.set(d.x, d.y - (big ? 0.4 : 0.28), wz); wheelBase.rotation.x = big ? -1.0 : -0.35;
    // three spokes, a padded hub with a badge, and a red top marker so you can see how far the wheel is turned
    const R0 = this.cockpit.wheelR, spokeMat = new THREE.MeshStandardMaterial({ color: '#3a3d45', roughness: 0.4, metalness: 0.6 });
    const hubc = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.065, 0.05, 20).rotateX(Math.PI / 2), wheel.material);
    const badge = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.006, 16).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: spec.colors[0], roughness: 0.3, metalness: 0.6 })); badge.position.z = -0.028;
    wheel.add(hubc, badge);
    for (const a of [0, Math.PI, -Math.PI / 2]) { const sp = new THREE.Mesh(new THREE.BoxGeometry(R0 - 0.05, 0.028, 0.018).translate((R0 - 0.05) / 2 + 0.045, 0, 0), spokeMat); sp.rotation.z = a; wheel.add(sp); }
    const mark = new THREE.Mesh(new THREE.TorusGeometry(R0, 0.03, 8, 6, 0.16), new THREE.MeshStandardMaterial({ color: '#e63946', roughness: 0.6 })); mark.rotation.z = Math.PI / 2 - 0.08; wheel.add(mark); wheelBase.add(wheel); this.steerWheel = wheel;
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, Math.max(0.1, dash.position.z - depth / 2 - wz + 0.1), 6).rotateX(Math.PI / 2), dashMat);
    col.position.set(d.x, wheelBase.position.y - 0.06, (wz + dash.position.z - depth / 2) / 2 + 0.05);
    // gear lever on the centre console, handbrake lever beside it
    const sh = this.cockpit.shifter, seatY = low0.yb + (big ? 0.9 : 0.45);
    sh.position.set(d.x * (big ? 0.55 : 0.12), seatY + 0.12, d.z + (big ? 0.35 : 0.3));
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.02, 0.16), dashMat); plate.position.y = -0.12; sh.add(plate);
    const knob = this.cockpit.knob; knob.geometry = new THREE.SphereGeometry(0.03, 12, 10); knob.material = new THREE.MeshStandardMaterial({ color: '#d9dbe0', roughness: 0.3, metalness: 0.7 });
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.12, 6).translate(0, -0.06, 0), dashMat);
    knob.add(stick); sh.add(knob);
    const hb = this.cockpit.handbrake; hb.position.set(sh.position.x - (d.x > 0 ? -0.1 : 0.1) * -1, seatY - 0.02, d.z - 0.05);
    const lever = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.035, 0.26).translate(0, 0, 0.13), new THREE.MeshStandardMaterial({ color: '#2a2b30', roughness: 0.5 }));
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.09, 8).rotateX(Math.PI / 2).translate(0, 0, 0.22), new THREE.MeshStandardMaterial({ color: '#111', roughness: 0.8 }));
    hb.add(lever, grip); hb.rotation.x = -0.15;
    // a small screen on the dash (speed, gear, damage) for VR, where the page HUD can't be seen
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.11).rotateY(Math.PI), new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }));
    scr.position.set(d.x * 0.5, top + 0.06, cowl.z - depth - 0.03); scr.rotation.x = 0.35; scr.visible = false; this.cockpit.display = scr;
    // seats
    const seatMat = new THREE.MeshStandardMaterial({ color: spec.style === 'bus' ? '#1d3557' : '#26282e', roughness: 0.9 });
    for (const sx of big ? [d.x] : [d.x, -d.x]) {
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.1, 0.5), seatMat); base.position.set(sx, seatY - 0.12, d.z + 0.05);
      const back = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.62, 0.1), seatMat); back.position.set(sx, seatY + 0.2, d.z - 0.24); back.rotation.x = -0.18;
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.16, 0.09), seatMat); head.position.set(sx, seatY + 0.6, d.z - 0.3);
      this.interior.add(base, back, head);
    }
    this.interior.add(dash, wheelBase, col, sh, hb, scr);
    this.buildCabin(spec, big, { dash, depth, top, bot, cowl, seatY, shifter: sh });
    this.cockpit.seatY = seatY;
    if (plane) { sh.visible = false; sh.position.y = -50; this.buildPlane(spec); }
    }
    // thrusters for cars that fly: four lift jets underneath, two rockets at the back
    if (spec.flight && !spec.flight.plane) {
      const nozMat = new THREE.MeshStandardMaterial({ color: '#3a3d44', roughness: 0.35, metalness: 0.85, envMap: env });
      const lo = spec.stations[0], hiS = spec.stations[S - 2];
      const lifts = [[0.62, spec.stations[2].z], [-0.62, spec.stations[2].z], [0.62, hiS.z - 0.4], [-0.62, hiS.z - 0.4]];
      for (const [x, z] of lifts) {
        const n = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.16, 0.1, 14), nozMat); n.position.set(x, 0.1, z); this.interior.add(n);
        const fl = new THREE.Mesh(new THREE.ConeGeometry(0.12, 1, 12, 1, true).rotateX(Math.PI).translate(0, -0.5, 0), new THREE.MeshBasicMaterial({ color: '#2f8cff', transparent: true, opacity: 0.9, blending: ADD, depthWrite: false, side: THREE.DoubleSide }));
        fl.position.set(x, 0.05, z); fl.visible = false; this.interior.add(fl); this.flames.push({ mesh: fl, kind: 0 });
      }
      for (const x of [0.36, -0.36]) {
        const n = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.22, 14).rotateX(Math.PI / 2), nozMat); n.position.set(x, lo.yl * 0.55, lo.z - 0.05); this.interior.add(n);
        const fl = new THREE.Mesh(new THREE.ConeGeometry(0.1, 1, 12, 1, true).rotateX(Math.PI).translate(0, -0.5, 0).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ff5a00', transparent: true, opacity: 0.95, blending: ADD, depthWrite: false, side: THREE.DoubleSide }));
        fl.position.set(x, lo.yl * 0.55, lo.z - 0.15); fl.visible = false; this.interior.add(fl); this.flames.push({ mesh: fl, kind: 1 });
      }
    }
    this.interior.matrixAutoUpdate = false;
    this.group.add(this.body, this.under, this.glass, this.broken, this.decal, this.lamps, this.interior);
  }

  setColor(c: string) { this.paint.color.set(c); }

  private makeMesh(S: Sample[], idx: number[], mat: THREE.Material, uv?: number[], col?: number[]) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(S.length * 3), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(S.length * 3), 3));
    if (uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
    if (col) geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(col), 3));
    geo.setIndex(idx);
    const m = new THREE.Mesh(geo, mat);
    m.frustumCulled = false;
    return m;
  }

  private skin(mesh: THREE.Mesh, S: Sample[], P: Float32Array, hide?: (i: number) => boolean) {
    const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute, arr = pos.array as Float32Array;
    for (let i = 0; i < S.length; i++) {
      if (hide && hide(i)) { arr[i * 3] = arr[i * 3 + 1] = arr[i * 3 + 2] = 0; continue; }
      samplePoint(P, S[i], arr, i * 3);
    }
    pos.needsUpdate = true;
    mesh.geometry.computeVertexNormals();
  }

  /** move everything to the latest physics state */
  update(st: CarState, dtv: number) {
    const P = st.pos;
    this.skin(this.body, this.bodyS, P);
    this.skin(this.under, this.underS, P);
    this.skin(this.decal, this.decalS, P);
    // glass: intact panes on one mesh, shattered on the other
    if (st.windows.length !== this.brokenSet.size) { this.brokenSet = new Set(st.windows); }
    const isBroken = (i: number) => this.brokenSet.has(this.windowIds[this.glassWin[i]]);
    this.skin(this.glass, this.glassS, P, i => isBroken(i));
    this.broken.visible = this.brokenSet.size > 0;
    if (this.broken.visible) this.skin(this.broken, this.glassS, P, i => !isBroken(i));
    // lamps: dark when smashed, brighter when braking
    this.skin(this.lamps, this.lampS, P);
    const lc = this.lamps.geometry.getAttribute('color') as THREE.BufferAttribute;
    if (st.lights.length !== this.lightsBroken.size || st.brake > 0.1 !== (this.lamps.userData.brake ?? false)) {
      this.lightsBroken = new Set(st.lights); this.lamps.userData.brake = st.brake > 0.1;
      for (const L of this.lampInfo) {
        const c = this.lightsBroken.has(L.id) ? [0.12, 0.12, 0.13] : L.front ? [1, 0.97, 0.85] : st.brake > 0.1 ? [1, 0.1, 0.08] : [0.55, 0.04, 0.04];
        for (let k = 0; k < 6; k++) lc.setXYZ(L.n + k, c[0], c[1], c[2]);
      }
      lc.needsUpdate = true;
    }
    // bumpers
    for (const b of this.bumpers) {
      const ids = (b.mesh.userData as any).faces as number[];
      const pos = b.mesh.geometry.getAttribute('position') as THREE.BufferAttribute, arr = pos.array as Float32Array;
      ids.forEach((n, k) => { arr[k * 3] = P[n * 3]; arr[k * 3 + 1] = P[n * 3 + 1]; arr[k * 3 + 2] = P[n * 3 + 2]; });
      pos.needsUpdate = true; b.mesh.geometry.computeVertexNormals();
    }
    // rigid interior follows the body frame
    {
      const f = new THREE.Vector3(...st.fwd), u = new THREE.Vector3(...st.up), l = new THREE.Vector3().crossVectors(u, f).normalize();
      const M = this.interior.matrix.makeBasis(l, u, f);
      const o = this.comRest.clone().applyMatrix4(M);
      M.setPosition(st.com[0] - o.x, st.com[1] - o.y, st.com[2] - o.z);
      this.interior.matrixWorldNeedsUpdate = true;
    }
    if (this.steerWheel) this.steerWheel.rotation.z = (st.steer ?? 0) * this.cockpit.lock;
    if (this.prop) this.prop.rotation.z += dtv * (6 + 70 * ((st.jets || [0, 0])[1] || 0));
    if (this.def.spec.style === 'bike') this.leanBike(st, dtv);
    this.setGauges(st.speed, ((st as any).rpm ?? 0) / this.def.spec.maxRpm);
    if (this.flames.length) {
      const J = st.jets || [0, 0], fl = 0.85 + Math.random() * 0.3;
      for (const f of this.flames) {
        const k = J[f.kind];
        f.mesh.visible = k > 0.02;
        if (f.mesh.visible) { const len = (f.kind ? 0.6 + k * 2.2 : 0.4 + k * 1.3) * fl; const w = 0.7 + k * 0.5; if (f.kind) f.mesh.scale.set(w, w, len); else f.mesh.scale.set(w, len, w); }
      }
    }
    // wheels
    const W = st.wheels, x = new THREE.Vector3(), y = new THREE.Vector3(), z = new THREE.Vector3(), c = new THREE.Vector3();
    const m = new THREE.Matrix4(), r = new THREE.Matrix4();
    this.def.wheels.forEach((wd, i) => {
      const g = this.wheelObjs[i];
      // a bike's physics has two tyres per axle: draw one wheel between them
      const pair = this.def.spec.style === 'bike';
      if (pair && wd.side < 0) { g.visible = false; return; }
      const a = wd.hIn * 3, b = wd.hOut * 3, u = wd.hUp * 3;
      c.set((P[a] + P[b]) / 2, (P[a + 1] + P[b + 1]) / 2, (P[a + 2] + P[b + 2]) / 2);
      if (pair) { const o = this.def.wheels[i + 1], a2 = o.hIn * 3, b2 = o.hOut * 3; c.add(new THREE.Vector3((P[a2] + P[b2]) / 2, (P[a2 + 1] + P[b2 + 1]) / 2, (P[a2 + 2] + P[b2 + 2]) / 2)).multiplyScalar(0.5); }
      x.set(P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]).normalize().multiplyScalar(wd.side);
      y.set(P[u] - P[a], P[u + 1] - P[a + 1], P[u + 2] - P[a + 2]);
      y.addScaledVector(x, -y.dot(x)).normalize();
      z.crossVectors(x, y);
      m.makeBasis(x, y, z).setPosition(c);
      m.multiply(r.makeRotationY(W[i * 6 + 1]));
      m.multiply(r.makeRotationX(W[i * 6]));
      const s = W[i * 6 + 5] / wd.R;
      if (s < 0.999) m.multiply(r.makeScale(1, s, s));
      g.matrix.copy(m); g.matrixWorldNeedsUpdate = true;
    });
    void dtv;
  }

  /** the inside of the cabin: door cards, roof lining, pillars, a shaped dash with gauges and vents, console and mirror.
      Without these you see the outside paint from inside, which looks flat. */
  private buildCabin(spec: Spec, big: boolean, o: { dash: THREE.Mesh; depth: number; top: number; bot: number; cowl: Station; seatY: number; shifter: THREE.Group }) {
    const I = this.interior, d = spec.driver, st = spec.stations;
    const trim = new THREE.MeshStandardMaterial({ color: '#2a2d34', roughness: 0.9 });
    const soft = new THREE.MeshStandardMaterial({ color: '#34373f', roughness: 0.95 });
    const liner = new THREE.MeshStandardMaterial({ color: '#8d9099', roughness: 1 });
    const carpet = new THREE.MeshStandardMaterial({ color: '#141519', roughness: 1 });
    const metal = new THREE.MeshStandardMaterial({ color: '#9aa0a8', roughness: 0.35, metalness: 0.8 });
    const paint = new THREE.MeshStandardMaterial({ color: spec.colors[0], roughness: 0.4, metalness: 0.3 });
    const side = st.filter(x => x.side), front = st.find(x => x.top === 'front') || side[side.length - 1], cab0 = side[0] || front;
    const z0 = cab0.z - 0.1, z1 = o.cowl.z - 0.02, zc = (z0 + z1) / 2, len = z1 - z0;
    const wl = Math.min(...side.map(x => x.wl), front.wl), yl = Math.min(...side.map(x => x.yl), front.yl), yt = Math.min(...side.map(x => x.yt), front.yt), wt = Math.min(...side.map(x => x.wt), front.wt);
    const floor = Math.max(...side.map(x => x.yb), front.yb) + 0.05;
    const box = (w: number, h: number, dz: number, m: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, dz), m); b.position.set(x, y, z); b.rotation.set(rx, ry, rz); I.add(b); return b; };
    // floor and doors (with an armrest, a pull handle, a coloured strip and a speaker)
    box(wl * 2 - 0.08, 0.03, len, carpet, 0, floor, zc);
    for (const sx of [1, -1]) {
      const x = sx * (wl - 0.055), h = yl - floor - 0.02;
      box(0.05, h, len, trim, x, floor + h / 2, zc);
      box(0.06, 0.035, len * 0.98, paint, x - sx * 0.005, yl - 0.035, zc);
      box(0.09, 0.05, 0.34, soft, x - sx * 0.05, o.seatY + 0.1, d.z + 0.15);
      box(0.03, 0.025, 0.12, metal, x - sx * 0.035, o.seatY + 0.25, d.z + 0.32);
      const spk = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.02, 20).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#0c0d10', roughness: 0.7 }));
      spk.position.set(x - sx * 0.028, floor + 0.17, d.z + 0.45); I.add(spk);
    }
    // rear-view mirror up at the top of the windscreen
    // the dash: a padded top that slopes up to the windscreen, a gauge hood in front of the driver, vents and a centre screen
    const dash = o.dash, dw = (dash.geometry as THREE.BoxGeometry).parameters.width;
    const lip = box(dw, 0.06, o.depth * 0.75, soft, 0, o.top + 0.01, dash.position.z + o.depth * 0.08, -0.12);
    void lip;
    const hood = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.2, 20, 1, true, -Math.PI / 2, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#1a1b20', roughness: 0.9, side: THREE.DoubleSide }));
    hood.scale.set(1.1, 0.45, 1); hood.position.set(d.x, o.top + 0.1, dash.position.z - o.depth / 2 + 0.06); I.add(hood);
    box(0.36, 0.11, 0.12, soft, d.x, o.top + 0.035, dash.position.z - o.depth / 2 + 0.06);
    box(dw - 0.02, 0.012, 0.012, new THREE.MeshStandardMaterial({ color: spec.colors[0], roughness: 0.5 }), 0, o.top - 0.12, dash.position.z - o.depth / 2 - 0.006);
    // two round gauges (speed, revs) with needles the VR code can turn
    const face = new THREE.MeshStandardMaterial({ color: '#0b0c0f', roughness: 0.5, emissive: '#0b0c0f' });
    const ring = new THREE.MeshStandardMaterial({ color: '#c8ccd3', roughness: 0.3, metalness: 0.9 });
    const needleM = new THREE.MeshBasicMaterial({ color: '#ff4d2e' });
    this.gauges = [];
    for (const gx of [0.075, -0.075]) {
      const g = new THREE.Group(); g.position.set(d.x + gx, o.top + 0.04, dash.position.z - o.depth / 2 - 0.004); g.rotation.x = -0.12;
      const f = new THREE.Mesh(new THREE.CircleGeometry(0.058, 28), face); f.rotation.y = Math.PI;
      const r = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.006, 8, 28), ring);
      for (let k = 0; k <= 8; k++) { const t = -2.3 + k * (4.6 / 8), tk = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.012, 0.002), new THREE.MeshBasicMaterial({ color: k > 6 && gx < 0 ? '#ff4d2e' : '#e8ebf0' })); tk.position.set(-Math.sin(t) * 0.048, Math.cos(t) * 0.048, -0.002); tk.rotation.z = t; g.add(tk); }
      const nd = new THREE.Group(); const nm = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.05, 0.003).translate(0, 0.022, 0), needleM); nm.position.z = -0.004; nd.add(nm);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.006, 12).rotateX(Math.PI / 2), ring); cap.position.z = -0.006; nd.add(cap);
      nd.rotation.z = -2.3; g.add(f, r, nd); I.add(g); this.gauges.push(nd);
    }
    // vents: a frame with slats, at both ends and in the middle
    for (const vx of [d.x + 0.28 * Math.sign(d.x), 0.09, -0.09, -d.x - 0.28 * Math.sign(d.x)]) {
      if (Math.abs(vx) > dw / 2 - 0.06) continue;
      const v = box(0.11, 0.06, 0.02, new THREE.MeshStandardMaterial({ color: '#0d0e11', roughness: 0.8 }), vx, o.top - (Math.abs(vx) < 0.1 && !big ? 0.17 : 0.07), dash.position.z - o.depth / 2 - 0.01);
      for (let k = -1; k <= 1; k++) { const sl = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.005, 0.02), metal); sl.position.set(0, k * 0.017, -0.008); v.add(sl); }
    }
    // centre stack and console up to the gear lever
    const stack = box(0.3, 0.2, 0.04, new THREE.MeshStandardMaterial({ color: '#0e1014', roughness: 0.25, metalness: 0.3, emissive: '#0a1a2a', emissiveIntensity: 0.6 }), 0, o.top - 0.3, dash.position.z - o.depth / 2 - 0.02, -0.1);
    void stack;
    if (!big) {
      const cz0 = o.shifter.position.z - 0.18, cz1 = dash.position.z - o.depth / 2, ch = o.seatY - floor - 0.02;
      box(0.24, ch, Math.max(0.1, cz1 - cz0), trim, 0, floor + ch / 2, (cz0 + cz1) / 2);
      box(0.26, 0.04, Math.max(0.1, cz1 - cz0), soft, 0, floor + ch, (cz0 + cz1) / 2);
    }
    // the shift gate: a plate with the H pattern printed on it, so you can see where each gear is
    const c = document.createElement('canvas'); c.width = 256; c.height = 256; const g2 = c.getContext('2d')!;
    g2.fillStyle = '#16171b'; g2.fillRect(0, 0, 256, 256); g2.strokeStyle = '#c8ccd3'; g2.lineWidth = 10; g2.lineCap = 'round';
    const n = spec.gears.length, colsX = [38, 98, 158, 218], cols = Math.ceil(n / 2);
    g2.beginPath(); g2.moveTo(colsX[0], 128); g2.lineTo(colsX[Math.min(3, cols)], 128);
    for (let k = 0; k <= Math.min(3, cols); k++) { const top = k === 3 ? true : 2 * k + 1 <= n, bot = k < 3 && 2 * k + 2 <= n; if (top) { g2.moveTo(colsX[k], 128); g2.lineTo(colsX[k], 40); } if (bot) { g2.moveTo(colsX[k], 128); g2.lineTo(colsX[k], 216); } }
    g2.stroke(); g2.fillStyle = '#ffffff'; g2.font = 'bold 34px system-ui'; g2.textAlign = 'center'; g2.textBaseline = 'middle';
    for (let k = 0; k < 4; k++) { if (k === 3) { g2.fillStyle = '#ff6b5e'; g2.fillText('R', colsX[3], 22); g2.fillStyle = '#fff'; continue; } if (2 * k + 1 <= n) g2.fillText(String(2 * k + 1), colsX[k], 22); if (2 * k + 2 <= n) g2.fillText(String(2 * k + 2), colsX[k], 238); }
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const gate = new THREE.Mesh(new THREE.PlaneGeometry(0.17, 0.17), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }));
    gate.rotation.x = -Math.PI / 2; gate.rotation.z = Math.PI; gate.position.y = -0.108; o.shifter.add(gate);
    // the VR info screen sits in the middle of the dash, between the gauges and the centre vents
    const scr = this.cockpit.display; if (scr && !big) { scr.position.set(0, o.top - 0.05, dash.position.z - o.depth / 2 - 0.012); scr.rotation.x = 0; }
    // pedals
    for (const [px, w] of [[d.x - 0.13, 0.05], [d.x - 0.02, 0.09], [d.x + 0.09, 0.07]] as const) box(w, 0.1, 0.02, metal, px, floor + 0.12, o.cowl.z - o.depth - 0.12, -0.5);
  }
  gauges: THREE.Group[] = [];

  /** motorbike: handlebars (the VR "wheel"), forks, exhaust, headlight, a small dash, and a rider */
  private buildBike(spec: Spec, env: THREE.Texture | null) {
    const I = this.interior, ck = this.cockpit;
    const metal = new THREE.MeshStandardMaterial({ color: '#b8bec7', roughness: 0.25, metalness: 0.9, envMap: env });
    const black = new THREE.MeshStandardMaterial({ color: '#17181c', roughness: 0.6 });
    const rubber = new THREE.MeshStandardMaterial({ color: '#0c0c0e', roughness: 0.9 });
    const rod = (a: THREE.Vector3, b: THREE.Vector3, r: number, m: THREE.Material) => {
      const d = b.clone().sub(a), L = d.length(), o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, 10).translate(0, 0.5, 0), m);
      o.position.copy(a); o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); o.scale.y = L; I.add(o); return o;
    };
    const fz = spec.axles[1].z, rz = spec.axles[0].z, R = spec.wheelR;
    // forks from the front axle up to the headstock, and the swingarm back to the rear axle
    for (const x of [0.09, -0.09]) { rod(new THREE.Vector3(x, R, fz), new THREE.Vector3(x, 1.0, fz - 0.3), 0.025, metal); rod(new THREE.Vector3(x, R, rz), new THREE.Vector3(x * 0.8, 0.42, -0.15), 0.022, black); }
    // handlebars: the bar turns about the steering head (local z points up the head)
    const bars = ck.wheel; bars.position.set(0, 1.07, fz - 0.33); bars.rotation.x = -Math.PI / 2 + 0.4;
    ck.wheelR = 0.33; ck.lock = -0.45;
    const bar = new THREE.Group();
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.66, 10).rotateZ(Math.PI / 2), metal);
    const clamp = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, 0.05), black);
    bar.add(tube, clamp);
    for (const x of [0.29, -0.29]) {
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.12, 10).rotateZ(Math.PI / 2), rubber); grip.position.x = x; bar.add(grip);
      const lever = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.012, 0.02), metal); lever.position.set(x * 0.85, 0.06, 0.02); lever.rotation.z = x > 0 ? 0.15 : -0.15; bar.add(lever);
      const mirror = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.015, 14).rotateX(Math.PI / 2), black); mirror.position.set(x * 0.75, -0.06, 0.18); bar.add(mirror);
    }
    bars.add(bar); this.steerWheel = bar as unknown as THREE.Mesh; I.add(bars);
    // headlight, exhaust, footpegs
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.07, 0.08, 18).rotateX(Math.PI / 2), black); lamp.position.set(0, 0.92, fz - 0.12); I.add(lamp);
    const glass = new THREE.Mesh(new THREE.CircleGeometry(0.08, 18), new THREE.MeshBasicMaterial({ color: '#fff6d8' })); glass.position.set(0, 0.92, fz - 0.075); I.add(glass);
    const pipe = rod(new THREE.Vector3(0.14, 0.32, 0.2), new THREE.Vector3(0.2, 0.5, rz - 0.15), 0.045, metal); void pipe;
    const can = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.05, 0.4, 14).rotateX(Math.PI / 2), metal); can.position.set(0.2, 0.52, rz - 0.3); can.rotation.x = -0.25; I.add(can);
    for (const x of [0.17, -0.17]) { const peg = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.08, 8).rotateZ(Math.PI / 2), metal); peg.position.set(x, 0.4, -0.2); I.add(peg); }
    const engine = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.3, 0.42), new THREE.MeshStandardMaterial({ color: '#2b2e35', roughness: 0.4, metalness: 0.7, envMap: env })); engine.position.set(0, 0.42, 0.12); I.add(engine);
    // the dash screen sits on top of the bars
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.1).rotateY(Math.PI), new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }));
    scr.position.set(0, 1.12, fz - 0.27); scr.rotation.x = 0.6; scr.visible = false; ck.display = scr; I.add(scr);
    // no gear lever or handbrake on a bike: park them out of reach
    ck.shifter.position.set(0, -50, 0); ck.handbrake.position.set(0, -50, 0); ck.seatY = 0.86;
    // the rider
    const suit = new THREE.MeshStandardMaterial({ color: '#1d2230', roughness: 0.8 });
    const accent = new THREE.MeshStandardMaterial({ color: spec.colors[0], roughness: 0.5 });
    const R0 = new THREE.Group(); this.rider = R0;
    const limb = (a: THREE.Vector3, b: THREE.Vector3, r: number, m: THREE.Material) => { const o = rod(a, b, r, m); I.remove(o); R0.add(o); };
    const hip = new THREE.Vector3(0, 0.9, -0.4), sh = new THREE.Vector3(0, 1.3, -0.05);
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.3, 4, 12), suit); torso.position.copy(hip).add(sh).multiplyScalar(0.5); torso.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), sh.clone().sub(hip).normalize()); torso.scale.set(1.1, 1, 0.75); R0.add(torso);
    const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.15, 18, 14), accent); helmet.position.set(0, 1.47, 0.06); helmet.scale.set(1, 1, 1.15); R0.add(helmet);
    const visor = new THREE.Mesh(new THREE.SphereGeometry(0.152, 18, 10, -0.9, 1.8, 1.2, 0.7), new THREE.MeshStandardMaterial({ color: '#111', roughness: 0.1, metalness: 0.8 })); visor.position.copy(helmet.position); visor.scale.copy(helmet.scale); R0.add(visor);
    const bw = bars.position, gripY = bw.y + 0.02, gripZ = bw.z - 0.03;
    for (const sx of [1, -1]) {
      const S = new THREE.Vector3(sx * 0.19, 1.28, -0.05), Hh = new THREE.Vector3(sx * 0.29, gripY, gripZ);
      const E = S.clone().add(Hh).multiplyScalar(0.5).add(new THREE.Vector3(sx * 0.1, -0.06, -0.05));
      limb(S, E, 0.045, suit); limb(E, Hh, 0.04, suit);
      const glove = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), new THREE.MeshStandardMaterial({ color: '#0d0d0f', roughness: 0.7 })); glove.position.copy(Hh); R0.add(glove);
      const H = new THREE.Vector3(sx * 0.12, hip.y, hip.z), K = new THREE.Vector3(sx * 0.2, 0.82, 0.1), F = new THREE.Vector3(sx * 0.18, 0.42, -0.2);
      limb(H, K, 0.07, suit); limb(K, F, 0.055, suit);
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.26), new THREE.MeshStandardMaterial({ color: '#0d0d0f', roughness: 0.7 })); boot.position.set(F.x, F.y - 0.02, F.z + 0.06); R0.add(boot);
    }
    I.add(R0);
  }
  /** lean the drawn bike into the corner (the physics stays upright): tan(lean) = sideways acceleration / g */
  private leanBike(st: CarState, dt: number) {
    const h = Math.atan2(st.fwd[0], st.fwd[2]);
    let rate = 0;
    if (this.lastHead != null && dt > 0) { let d = h - this.lastHead; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; rate = d / dt; }
    this.lastHead = h;
    const want = st.up[1] < 0.6 || !this.leanOn ? 0 : Math.max(-0.75, Math.min(0.75, Math.atan(-rate * st.speed / 9.81)));
    this.lean += (want - this.lean) * Math.min(1, dt * 6);
    const f = new THREE.Vector3(...st.fwd), u = new THREE.Vector3(...st.up);
    const base = new THREE.Vector3(...st.com).addScaledVector(u, -this.comRest.y);
    const M = this.group.matrix;
    M.makeTranslation(base.x, base.y, base.z).multiply(new THREE.Matrix4().makeRotationAxis(f.normalize(), this.lean)).multiply(new THREE.Matrix4().makeTranslation(-base.x, -base.y, -base.z));
    this.group.matrixAutoUpdate = false; this.group.matrixWorldNeedsUpdate = true;
  }
  /** plane: wings, tail, propeller and landing-gear legs */
  private buildPlane(spec: Spec) {
    const I = this.interior, paint = this.paint;
    const accent = new THREE.MeshStandardMaterial({ color: spec.colors[1], roughness: 0.45, metalness: 0.2 });
    const dark = new THREE.MeshStandardMaterial({ color: '#202227', roughness: 0.5, metalness: 0.4 });
    const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = true; I.add(b); return b; };
    for (const sx of [1, -1]) {
      const wing = box(4.6, 0.11, 1.5, paint, sx * 2.85, 0.68, -0.15); wing.rotation.z = sx * 0.05;
      box(0.5, 0.12, 1.4, accent, sx * 5.1, 0.81, -0.15).rotation.z = sx * 0.05;
      const st = box(1.6, 0.06, 0.75, paint, sx * 0.95, 1.28, -3.25); void st;
      box(0.06, 0.4, 0.06, dark, sx * 0.9, 0.48, -0.45);   // main gear legs
    }
    const fin = box(0.07, 1.1, 1.0, paint, 0, 1.9, -3.25); fin.rotation.x = -0.25;
    box(0.075, 0.25, 0.5, accent, 0, 2.38, -3.42).rotation.x = -0.25;
    box(0.05, 0.42, 0.05, dark, 0, 0.55, 2.0);   // nose gear leg
    const prop = new THREE.Group(); prop.position.set(0, 0.89, 2.82);
    const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.32, 18).rotateX(Math.PI / 2), accent); spinner.position.z = 0.1;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.11, 1.9, 0.03), dark); blade.rotation.y = 0.25;
    prop.add(spinner, blade); I.add(prop); this.prop = prop;
  }
  /** turn the dash needles: speed in m/s and revs as a share of the red line */
  setGauges(speed: number, rpm01: number) {
    const [a, b] = this.gauges; if (!a) return;
    a.rotation.z = -2.3 + Math.min(1, Math.abs(speed) * 3.6 / 260) * 4.6; b.rotation.z = -2.3 + Math.min(1, Math.max(0, rpm01)) * 4.6;
  }

  /** world point for a spot given in the car's rest layout (for cameras, smoke, the driver's seat) */
  toWorld(st: CarState, local: THREE.Vector3, out = new THREE.Vector3()) {
    const f = new THREE.Vector3(...st.fwd), u = new THREE.Vector3(...st.up), l = new THREE.Vector3().crossVectors(u, f).normalize();
    const d = local.clone().sub(this.comRest);
    return out.set(st.com[0], st.com[1], st.com[2]).addScaledVector(l, d.x).addScaledVector(u, d.y).addScaledVector(f, d.z);
  }
  basis(st: CarState) {
    const f = new THREE.Vector3(...st.fwd), u = new THREE.Vector3(...st.up), l = new THREE.Vector3().crossVectors(u, f).normalize();
    return new THREE.Matrix4().makeBasis(l, u, f);
  }
  /** centre of the wheel i and its contact point */
  wheelPos(st: CarState, i: number, out = new THREE.Vector3()) {
    const wd = this.def.wheels[i], P = st.pos, a = wd.hIn * 3, b = wd.hOut * 3;
    return out.set((P[a] + P[b]) / 2, (P[a + 1] + P[b + 1]) / 2, (P[a + 2] + P[b + 2]) / 2);
  }
  dispose() {
    this.group.traverse(o => { const m = o as THREE.Mesh; if (m.geometry) m.geometry.dispose(); if (m.material) (Array.isArray(m.material) ? m.material : [m.material]).forEach(x => x.dispose()); });
  }
}
