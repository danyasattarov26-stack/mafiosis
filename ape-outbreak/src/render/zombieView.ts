import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MAX_LIVE, ZTYPES, Zombie, ZType } from '../sim/zombies';

function painted(g: THREE.BufferGeometry, color: string, m?: THREE.Matrix4) {
  g = g.index ? g.toNonIndexed() : g;
  if (m) g.applyMatrix4(m);
  const c = new THREE.Color(color), n = g.getAttribute('position').count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  g.deleteAttribute('uv');
  return g;
}
const M = (x: number, y: number, z: number, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));

/** a hunched zombie ape, arms reaching forward; 1 unit = radius 0.45; origin at the body sphere centre */
function zombieGeometry(): THREE.BufferGeometry {
  const fur = '#5b7044', skin = '#7d8f5a', dark = '#2f3a24', eye = '#e8ff4a', wound = '#6b2c2c';
  const parts: THREE.BufferGeometry[] = [];
  parts.push(painted(new THREE.SphereGeometry(0.42, 12, 9), fur, M(0, 0.05, 0, 1.15, 1.05, 0.9, 0.35)));
  parts.push(painted(new THREE.SphereGeometry(0.26, 10, 8), skin, M(0, 0.02, -0.3, 1.1, 1, 0.5, 0.35)));
  parts.push(painted(new THREE.SphereGeometry(0.24, 12, 9), fur, M(0, 0.52, -0.28, 1, 1, 0.95)));
  parts.push(painted(new THREE.SphereGeometry(0.17, 10, 7), skin, M(0, 0.48, -0.43, 1, 0.95, 0.6)));
  parts.push(painted(new THREE.SphereGeometry(0.1, 8, 6), skin, M(0, 0.38, -0.52, 1.3, 0.8, 0.8)));
  parts.push(painted(new THREE.BoxGeometry(0.3, 0.06, 0.09), dark, M(0, 0.58, -0.47)));
  for (const s of [-1, 1]) {
    parts.push(painted(new THREE.SphereGeometry(0.045, 6, 5), eye, M(s * 0.075, 0.52, -0.56)));
    // arms reaching forward
    parts.push(painted(new THREE.CylinderGeometry(0.09, 0.08, 0.6, 7), fur, M(s * 0.36, 0.25, -0.45, 1, 1, 1, -1.25, 0, s * 0.1)));
    parts.push(painted(new THREE.CylinderGeometry(0.08, 0.07, 0.6, 7), fur, M(s * 0.38, 0.12, -0.98, 1, 1, 1, -1.45, 0, 0)));
    parts.push(painted(new THREE.SphereGeometry(0.1, 8, 6), skin, M(s * 0.38, 0.1, -1.3, 1, 0.8, 1.2)));
    // short legs
    parts.push(painted(new THREE.CylinderGeometry(0.12, 0.1, 0.4, 7), fur, M(s * 0.2, -0.38, 0.05)));
    parts.push(painted(new THREE.SphereGeometry(0.12, 7, 5), dark, M(s * 0.2, -0.56, -0.04, 1, 0.5, 1.4)));
  }
  parts.push(painted(new THREE.CircleGeometry(0.08, 6), wound, M(0.2, 0.15, -0.36, 1, 1, 1, 0, Math.PI, 0)));
  parts.push(painted(new THREE.CircleGeometry(0.06, 6), wound, M(-0.25, -0.05, 0.36)));
  return mergeGeometries(parts);
}

const TINT: Record<ZType, string> = { shambler: '#ffffff', runner: '#d9e6a8', climber: '#a8c7a8', leaper: '#c4d98a', brute: '#8fa070' };

export class ZombieView {
  mesh: THREE.InstancedMesh;
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private s = new THREE.Vector3(); private p = new THREE.Vector3();
  private flash = new Map<number, number>();
  private shown = new Map<number, THREE.Vector3>();

  constructor() {
    this.mesh = new THREE.InstancedMesh(zombieGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), MAX_LIVE + 8);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < MAX_LIVE + 8; i++) this.mesh.setColorAt(i, new THREE.Color('#fff'));
  }

  hitFlash(id: number) { this.flash.set(id, 0.12); }

  /** smooth = true lerps toward the given positions (remote host) */
  update(list: Zombie[], t: number, dt: number, smooth = false) {
    const n = Math.min(list.length, this.mesh.instanceMatrix.count);
    const c = new THREE.Color();
    const live = new Set<number>();
    for (let i = 0; i < n; i++) {
      const z = list[i];
      live.add(z.id);
      let shown = this.shown.get(z.id);
      if (!shown) this.shown.set(z.id, (shown = z.pos.clone()));
      if (smooth) shown.lerp(z.pos, 1 - Math.exp(-12 * dt)); else shown.copy(z.pos);
      const k = ZTYPES[z.type].r / 0.45;
      const sp = Math.hypot(z.vel.x, z.vel.z);
      const bob = Math.abs(Math.sin(t * (4 + sp * 1.5) + z.id)) * 0.06 * Math.min(1, sp);
      const sway = Math.sin(t * 3 + z.id * 1.7) * 0.12;
      this.q.setFromEuler(new THREE.Euler(Math.min(0.3, sp * 0.04), z.yaw, sway * 0.4, 'YXZ'));
      this.p.copy(shown); this.p.y += bob;
      this.s.setScalar(k);
      this.m.compose(this.p, this.q, this.s);
      this.mesh.setMatrixAt(i, this.m);
      const f = this.flash.get(z.id) || 0;
      c.set(TINT[z.type]);
      if (f > 0) { c.setRGB(3, 3, 3); this.flash.set(z.id, f - dt); }
      this.mesh.setColorAt(i, c);
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    for (const id of this.shown.keys()) if (!live.has(id)) { this.shown.delete(id); this.flash.delete(id); }
  }
}
