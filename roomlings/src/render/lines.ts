import * as THREE from 'three';
import type { Zip } from '../sim/zip';

const rod = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.5); // along +z from 0 to 1
const ball = new THREE.SphereGeometry(1, 14, 10);
const Z = new THREE.Vector3(0, 0, 1), _d = new THREE.Vector3();

export function stretch(m: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, r: number) {
  _d.subVectors(b, a);
  const l = _d.length();
  m.position.copy(a); m.scale.set(r, r, Math.max(l, 1e-3));
  if (l > 1e-4) m.quaternion.setFromUnitVectors(Z, _d.divideScalar(l));
}

/** a grapple rope with its hook */
export class Rope {
  group = new THREE.Group();
  private line: THREE.Mesh; private hook: THREE.Mesh;
  constructor(hue = 40) {
    this.line = new THREE.Mesh(rod, new THREE.MeshStandardMaterial({ color: new THREE.Color().setHSL(hue / 360, 0.7, 0.6), roughness: 0.7 }));
    this.hook = new THREE.Mesh(ball, new THREE.MeshStandardMaterial({ color: '#d8dde4', metalness: 0.7, roughness: 0.3 }));
    this.line.frustumCulled = this.hook.frustumCulled = false;
    this.group.add(this.line, this.hook); this.group.visible = false;
  }
  show(a: THREE.Vector3 | null, b?: THREE.Vector3) {
    this.group.visible = !!a;
    if (!a || !b) return;
    stretch(this.line, a, b, 0.022);
    this.hook.position.copy(b); this.hook.scale.setScalar(0.09);
  }
}

export class ZipView {
  group = new THREE.Group();
  constructor(z: Zip) {
    const c = new THREE.Color().setHSL(z.hue / 360, 0.75, 0.55);
    const line = new THREE.Mesh(rod, new THREE.MeshStandardMaterial({ color: c, roughness: 0.5, emissive: c, emissiveIntensity: 0.25 }));
    stretch(line, z.a, z.b, 0.04);
    const pm = new THREE.MeshStandardMaterial({ color: '#f4efe6', roughness: 0.6 });
    this.group.add(line);
    for (const p of [z.a, z.b]) { const b = new THREE.Mesh(ball, pm); b.position.copy(p); b.scale.setScalar(0.17); this.group.add(b); }
  }
  dispose() { this.group.removeFromParent(); this.group.traverse((m: any) => m.material?.dispose?.()); }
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
    this.dot.position.copy(to); this.dot.scale.setScalar(0.06 * size + 0.02);
    (this.dot.material as THREE.MeshBasicMaterial).color.set(ok ? '#fff3b0' : '#ff7a6a');
  }
  pending(a: THREE.Vector3 | null, b?: THREE.Vector3 | null, ok = true) {
    this.pin.visible = !!a; this.line.visible = !!(a && b);
    if (a) { this.pin.position.copy(a); this.pin.scale.setScalar(0.2); }
    if (a && b) { stretch(this.line, a, b, 0.045); (this.line.material as THREE.MeshBasicMaterial).color.set(ok ? '#6ff0c0' : '#ff7a6a'); }
  }
}
