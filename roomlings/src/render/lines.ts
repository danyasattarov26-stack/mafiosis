import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { tex } from '../assets';
import { along, HANG, Zip } from '../sim/zip';

const rod = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5); // along +z from 0 to 1
const ball = new THREE.SphereGeometry(1, 14, 10);
const Z = new THREE.Vector3(0, 0, 1), _d = new THREE.Vector3();

export function stretch(m: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, r: number) {
  _d.subVectors(b, a);
  const l = _d.length();
  m.position.copy(a); m.scale.set(r, r, Math.max(l, 1e-3));
  if (l > 1e-4) m.quaternion.setFromUnitVectors(Z, _d.divideScalar(l));
}

const steel = new THREE.MeshStandardMaterial({ color: '#b4b8bd', metalness: 0.92, roughness: 0.34, vertexColors: true });
const lay = (name: string, metal: number, rough: number, tint = '#ffffff') => { // twisted strands, repeated along the length
  const map = tex(name, true).clone(), normalMap = tex(name + '_n').clone();
  for (const t of [map, normalMap]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.needsUpdate = true; }
  return new THREE.MeshStandardMaterial({ map, normalMap, metalness: metal, roughness: rough, color: tint });
};
const _m = new THREE.Matrix4(), _x = new THREE.Vector3(), _e = new THREE.Euler();
/** one shape in a bigger metal part: where it is, how it's turned, and its colour */
function bit(g: THREE.BufferGeometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, c = '#ffffff'): THREE.BufferGeometry {
  g = g.index ? g.toNonIndexed() : g; g.applyMatrix4(_m.makeRotationFromEuler(_e.set(rx, ry, rz)).setPosition(x, y, z));
  const k = new THREE.Color(c), n = g.getAttribute('position').count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) k.toArray(a, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g;
}
const cyl = (r: number, h: number, n = 16, r2 = r) => new THREE.CylinderGeometry(r, r2, h, n);
const once = <T>(f: () => T) => { let v: T | undefined; return () => (v ??= f()); };

/** a wall plate with four bolts and an eye; +z points away from the wall, the eye's middle is at the origin, `off` in front of it */
const plateGeo = once(() => mergeGeometries([
  bit(cyl(0.17, 0.03, 28), 0, 0, 0.015, Math.PI / 2), bit(cyl(0.15, 0.012, 28), 0, 0, 0.034, Math.PI / 2),
  ...[0, 1, 2, 3].flatMap(i => { const a = i * Math.PI / 2 + Math.PI / 4, x = Math.cos(a) * 0.115, y = Math.sin(a) * 0.115; return [bit(cyl(0.028, 0.008), x, y, 0.043, Math.PI / 2), bit(cyl(0.021, 0.022, 6), x, y, 0.056, Math.PI / 2, 0, 0, '#8e949b')]; }),
])!);
const rodGeo = once(() => bit(cyl(0.026, 1, 14), 0, 0, 0.5, Math.PI / 2));
const eyeGeo = once(() => bit(new THREE.TorusGeometry(0.062, 0.02, 10, 24), 0, 0, 0, 0, Math.PI / 2));
/** the end of a cable, from the eye outward along +z: shackle, eye loop, ferrule and two clamps */
const endGeo = once(() => mergeGeometries([
  bit(new THREE.TorusGeometry(0.05, 0.015, 8, 20, Math.PI), 0, 0, 0.055, Math.PI / 2, 0, 0), ...[-1, 1].map(s => bit(cyl(0.015, 0.075, 10), s * 0.05, 0, 0.02, Math.PI / 2)),
  bit(cyl(0.014, 0.15, 10), 0, 0, -0.012, 0, 0, Math.PI / 2), ...[-1, 1].map(s => bit(cyl(0.024, 0.02, 6), s * 0.078, 0, -0.012, 0, 0, Math.PI / 2, '#8e949b')),
  bit(new THREE.TorusGeometry(0.055, 0.017, 8, 22), 0, 0, 0.155, 0, Math.PI / 2, 0, '#9aa0a6'),
  // turnbuckle that pulls the cable tight
  bit(cyl(0.017, 0.12, 10), 0, 0, 0.26, Math.PI / 2, 0, 0, '#8e949b'), ...[-1, 1].map(s => bit(new THREE.BoxGeometry(0.018, 0.034, 0.3), s * 0.036, 0, 0.43)), bit(cyl(0.044, 0.045, 6), 0, 0, 0.29, Math.PI / 2), bit(cyl(0.044, 0.045, 6), 0, 0, 0.57, Math.PI / 2), bit(cyl(0.017, 0.12, 10), 0, 0, 0.62, Math.PI / 2, 0, 0, '#8e949b'),
  ...[0.75, 0.9].flatMap(z => [bit(new THREE.BoxGeometry(0.075, 0.032, 0.045), 0, -0.036, z, 0, 0, 0, '#8e949b'), bit(new THREE.TorusGeometry(0.034, 0.009, 8, 14, Math.PI), 0, 0, z), ...[-1, 1].flatMap(s => [bit(cyl(0.009, 0.075, 8), s * 0.034, -0.03, z), bit(cyl(0.017, 0.016, 6), s * 0.034, -0.062, z)])]),
])!);
/** wheels on the cable, side plates, and a bar to hang from; the cable runs along z through the origin */
const trolleyGeo = once(() => {
  const wheel = () => new THREE.LatheGeometry([[0.012, -0.03], [0.074, -0.03], [0.08, -0.024], [0.05, 0], [0.08, 0.024], [0.074, 0.03], [0.012, 0.03]].map(([x, y]) => new THREE.Vector2(x, y)), 24);
  const side = new THREE.Shape(); side.moveTo(-0.2, 0.09); side.quadraticCurveTo(-0.2, 0.13, -0.15, 0.13); side.lineTo(0.15, 0.13); side.quadraticCurveTo(0.2, 0.13, 0.2, 0.09); side.lineTo(0.2, 0.04); side.lineTo(0.05, -0.15); side.quadraticCurveTo(0, -0.19, -0.05, -0.15); side.lineTo(-0.2, 0.04);
  const plate = () => new THREE.ExtrudeGeometry(side, { depth: 0.012, bevelEnabled: true, bevelSize: 0.004, bevelThickness: 0.003, bevelSegments: 2, curveSegments: 8 });
  const parts = [...[-1, 1].flatMap(s => [bit(wheel(), 0, 0.068, s * 0.12, 0, 0, Math.PI / 2, '#d9dde2'), bit(cyl(0.013, 0.13, 10), 0, 0.068, s * 0.12, 0, 0, Math.PI / 2), ...[-1, 1].map(k => bit(cyl(0.026, 0.014, 6), k * 0.062, 0.068, s * 0.12, 0, 0, Math.PI / 2, '#8e949b'))]),
    ...[-1, 1].map(s => bit(plate(), s * 0.05 - 0.006, 0, 0, 0, Math.PI / 2, 0)), bit(cyl(0.014, 0.13, 10), 0, -0.125, 0, 0, 0, Math.PI / 2), bit(new THREE.TorusGeometry(0.04, 0.012, 8, 18), 0, -0.17, 0, 0, Math.PI / 2), bit(cyl(0.013, 0.24, 10), 0, -0.33, 0)];
  return mergeGeometries(parts.map(p => { p.deleteAttribute('uv'); return p; }))!;
});
const barGeo = once(() => mergeGeometries([bit(cyl(0.02, 0.62, 12), 0, -HANG, 0, 0, 0, Math.PI / 2), bit(new THREE.SphereGeometry(0.034, 12, 8), 0, -HANG, 0)].map(p => { p.deleteAttribute('uv'); return p; }))!);
const gripGeo = once(() => { const ribs = [-1, 1].flatMap(s => [bit(cyl(0.031, 0.2, 14), s * 0.2, -HANG, 0, 0, 0, Math.PI / 2), bit(cyl(0.042, 0.016, 14), s * 0.305, -HANG, 0, 0, 0, Math.PI / 2), ...[0, 1, 2, 3, 4].map(i => bit(new THREE.TorusGeometry(0.031, 0.005, 6, 14), s * (0.13 + i * 0.035), -HANG, 0, 0, Math.PI / 2))]); return mergeGeometries(ribs)!; });
const rubber = new THREE.MeshStandardMaterial({ color: '#1d1e21', roughness: 0.85 });

let grapnel: THREE.BufferGeometry | null = null;
/** three hooks on a short shank; -z is the way it flies */
const grapnelGeo = () => (grapnel ||= mergeGeometries([bit(cyl(0.014, 0.2, 10), 0, 0, 0.02, Math.PI / 2), bit(new THREE.TorusGeometry(0.024, 0.008, 8, 16), 0, 0, 0.135, 0, Math.PI / 2), bit(cyl(0.026, 0.03, 12), 0, 0, -0.07, Math.PI / 2, 0, 0, '#8e949b'),
  ...[0, 1, 2].flatMap(i => { const r = new THREE.Matrix4().makeRotationZ((i * Math.PI * 2) / 3); return [bit(new THREE.TorusGeometry(0.055, 0.011, 8, 14, Math.PI * 0.95), 0.055, 0, -0.07, -Math.PI / 2), bit(new THREE.ConeGeometry(0.014, 0.05, 8), 0.11, 0, -0.05, Math.PI / 2)].map(g => g.applyMatrix4(r)); })])!);

/** a grapple rope with its hook */
export class Rope {
  group = new THREE.Group();
  private line: THREE.Mesh; private hook: THREE.Mesh; private mat = lay('rope', 0, 0.85, '#fff4de');
  constructor(_hue = 40) {
    this.line = new THREE.Mesh(rod, this.mat);
    this.hook = new THREE.Mesh(grapnelGeo(), steel);
    this.line.frustumCulled = this.hook.frustumCulled = false;
    this.group.add(this.line, this.hook); this.group.visible = false;
  }
  show(a: THREE.Vector3 | null, b?: THREE.Vector3, size = 1) {
    this.group.visible = !!a;
    if (!a || !b) return;
    stretch(this.line, a, b, 0.022 * size); this.hook.scale.setScalar(size);
    const n = Math.max(1, a.distanceTo(b) / (0.14 * size)); this.mat.map!.repeat.set(1, n); this.mat.normalMap!.repeat.set(1, n);
    this.hook.position.copy(b); _x.subVectors(a, b); if (_x.lengthSq() > 1e-6) this.hook.quaternion.setFromUnitVectors(Z, _x.normalize());
  }
}

class Cable extends THREE.Curve<THREE.Vector3> { constructor(private z: Zip) { super(); } getPoint(t: number, out = new THREE.Vector3()) { return along(this.z, t, out); } }

/** a steel cable between two bolted anchors, with a trolley waiting at the top */
export class ZipView {
  group = new THREE.Group();
  trolley = new THREE.Group();
  /** where the trolley is, 0 to 1, and whether someone is hanging from it */
  private at: number; private top: number; private idle = 9;
  private own: { dispose(): void }[] = [];
  constructor(private z: Zip, world?: { resolveSphere(c: THREE.Vector3, r: number): { normal: THREE.Vector3 } | null }) {
    const k = z.k || 1, len = z.a.distanceTo(z.b), mat = lay('cable', 0.75, 0.42, '#f2f5fa'), curve = new Cable(z);
    const R = 0.026 * k, tube = new THREE.TubeGeometry(curve, Math.max(12, Math.ceil(len)), R, 8), line = new THREE.Mesh(tube, mat);
    mat.map!.repeat.set(len / (0.17 * k), 1); mat.normalMap!.repeat.set(len / (0.17 * k), 1);
    this.group.add(line); this.own.push(tube, mat, mat.map!, mat.normalMap!);
    const sleeve = new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(z.hue / 360, 0.6, 0.45), roughness: 0.7 }); this.own.push(sleeve);
    const sg = new THREE.CylinderGeometry(0.036, 0.036, 0.2, 12).rotateX(Math.PI / 2).scale(k, k, k); this.own.push(sg);
    for (const e of [0, 1]) {
      const p = e ? z.b : z.a, dir = along(z, e ? 0.97 : 0.03, new THREE.Vector3()).sub(p).normalize();
      // the surface it's bolted to is 0.3 k behind the point
      const probe = p.clone(), n = world?.resolveSphere(probe, 0.36 * k)?.normal.clone() || dir.clone(), base = new THREE.Group();
      base.position.copy(p).addScaledVector(n, -0.3 * k); base.scale.setScalar(k); base.quaternion.setFromUnitVectors(Z, n);
      const plate = new THREE.Mesh(plateGeo(), steel), shank = new THREE.Mesh(rodGeo(), steel), eye = new THREE.Mesh(eyeGeo(), steel); shank.scale.z = 0.24; eye.position.z = 0.3; base.add(plate, shank, eye);
      const end = new THREE.Mesh(endGeo(), steel); end.position.copy(p); end.scale.setScalar(k); end.quaternion.setFromUnitVectors(Z, dir);
      const s = new THREE.Mesh(sg, sleeve); along(z, e ? 1 - (1.12 * k) / len : (1.12 * k) / len, s.position); s.quaternion.copy(end.quaternion);
      this.group.add(base, end, s);
    }
    const body = new THREE.Mesh(trolleyGeo(), steel), bar = new THREE.Mesh(barGeo(), steel), grips = new THREE.Mesh(gripGeo(), rubber); this.trolley.add(body, bar, grips); this.trolley.scale.setScalar(k); this.group.add(this.trolley);
    this.top = z.a.y >= z.b.y ? Math.min(0.45, (1.5 * k) / len) : 1 - Math.min(0.45, (1.5 * k) / len); this.at = this.top; this.place();
  }
  /** someone is hanging from the trolley at t */
  ride(t: number) { this.at = t; this.idle = 0; this.place(); }
  /** an empty trolley rolls back to the top */
  step(dt: number) { this.idle += dt; if (this.idle < 1.2 || this.at === this.top) return; const d = this.top - this.at, s = (dt * 9) / this.z.a.distanceTo(this.z.b); this.at = Math.abs(d) <= s ? this.top : this.at + Math.sign(d) * s; this.place(); }
  private place() {
    along(this.z, this.at, this.trolley.position);
    const f = along(this.z, Math.min(1, this.at + 0.01), new THREE.Vector3()).sub(along(this.z, Math.max(0, this.at - 0.01), _x)).normalize();
    this.trolley.rotation.set(-Math.asin(THREE.MathUtils.clamp(f.y, -1, 1)), Math.atan2(f.x, f.z), 0, 'YXZ');
  }
  dispose() { this.group.removeFromParent(); this.own.forEach(o => o.dispose()); }
}

/** where you're aiming, and the zip line you're about to make */
export class Aim {
  group = new THREE.Group();
  private beam: THREE.Mesh; private dot: THREE.Mesh; private line: THREE.Mesh; private pin: THREE.Mesh;
  constructor() {
    const mk = (g: THREE.BufferGeometry, color: string, opacity: number) => { const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false })); m.frustumCulled = false; this.group.add(m); return m; };
    this.beam = mk(rod, '#ffffff', 0.35); this.dot = mk(ball, '#fff3b0', 0.95); this.line = mk(rod, '#6ff0c0', 0.7); this.pin = mk(ball, '#6ff0c0', 1);
    this.hide(); this.pending(null);
  }
  hide() { this.beam.visible = this.dot.visible = false; }
  at(from: THREE.Vector3, to: THREE.Vector3, size: number, ok = true) {
    this.beam.visible = this.dot.visible = true;
    stretch(this.beam, from, to, 0.008 * size);
    this.dot.position.copy(to); this.dot.scale.setScalar(0.06 * size + 0.002 * from.distanceTo(to));
    (this.dot.material as THREE.MeshBasicMaterial).color.set(ok ? '#fff3b0' : '#ff7a6a');
  }
  pending(a: THREE.Vector3 | null, b?: THREE.Vector3 | null, ok = true, size = 1) {
    this.pin.visible = !!a; this.line.visible = !!(a && b);
    if (a) { this.pin.position.copy(a); this.pin.scale.setScalar(0.2 * size); }
    if (a && b) { stretch(this.line, a, b, 0.045 * size); (this.line.material as THREE.MeshBasicMaterial).color.set(ok ? '#6ff0c0' : '#ff7a6a'); }
  }
}
