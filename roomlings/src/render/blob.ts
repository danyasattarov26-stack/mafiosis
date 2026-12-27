import * as THREE from 'three';
import type { Collider } from '../sim/collider';

let mat: THREE.MeshBasicMaterial | null = null;
function soft() {
  if (mat) return mat;
  const n = 64, d = new Uint8Array(n * n * 4); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const r = Math.hypot(x - 31.5, y - 31.5) / 31.5, k = Math.max(0, 1 - r); d[(y * n + x) * 4 + 3] = 255 * k * k * (3 - 2 * k); }
  const t = new THREE.DataTexture(d, n, n); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  return (mat = new THREE.MeshBasicMaterial({ map: t, color: '#120c08', transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
}
const DOWN = new THREE.Vector3(0, -1, 0), Z = new THREE.Vector3(0, 0, 1), _q = new THREE.Quaternion();

/** a soft shadow on whatever is below something that moves */
export class Blob {
  mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), soft().clone());
  constructor(private strength = 0.6) { this.mesh.visible = false; this.mesh.renderOrder = 1; }
  /** p is the thing's middle, w and l its width and length, half how far its underside is below p, yaw which way it's turned */
  show(world: Collider, p: THREE.Vector3, w: number, l: number, half: number, yaw: number) {
    const far = half + l * 2.5, h = world.raycast(p, DOWN, far), m = this.mesh; m.visible = !!h && h.normal.y > 0.3; if (!h) return;
    const gap = Math.max(0, h.dist - half) / l, k = 1 + gap * 0.5;
    m.position.copy(p); m.position.y -= h.dist; m.position.addScaledVector(h.normal, 0.004 + l * 0.002); m.quaternion.setFromUnitVectors(Z, h.normal).multiply(_q.setFromAxisAngle(Z, yaw)); m.scale.set(w * 1.45 * k, l * 1.35 * k, 1);
    (m.material as THREE.MeshBasicMaterial).opacity = (this.strength * Math.max(0, 1 - gap / 2.2)) / k;
  }
  dispose() { this.mesh.removeFromParent(); (this.mesh.material as THREE.Material).dispose(); this.mesh.geometry.dispose(); }
}
