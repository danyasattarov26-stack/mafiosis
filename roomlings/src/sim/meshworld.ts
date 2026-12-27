import * as THREE from 'three';
import { MeshBVH, INTERSECTED, NOT_INTERSECTED } from 'three-mesh-bvh';
import type { Collider, Hit, RayHit } from './collider';

const _box = new THREE.Box3(), _q = new THREE.Vector3(), _best = new THREE.Vector3(), _d = new THREE.Vector3(), _start = new THREE.Vector3();
const _n = new THREE.Vector3();

/** collision against any triangle mesh (a scanned room), through a BVH */
export class MeshWorld implements Collider {
  readonly bvh: MeshBVH;
  readonly bounds: THREE.Box3;
  constructor(public geometry: THREE.BufferGeometry) {
    this.bvh = new MeshBVH(geometry);
    geometry.computeBoundingBox();
    this.bounds = geometry.boundingBox!.clone();
  }

  resolveSphere(c: THREE.Vector3, r: number): Hit | null {
    _start.copy(c);
    let touched = false;
    // push out of the closest surface a few times, so corners settle
    for (let i = 0; i < 4; i++) {
      let best = r * r;
      let found = false;
      _box.min.copy(c).subScalar(r);
      _box.max.copy(c).addScalar(r);
      this.bvh.shapecast({
        intersectsBounds: b => (b.intersectsBox(_box) ? INTERSECTED : NOT_INTERSECTED),
        intersectsTriangle: tri => {
          tri.closestPointToPoint(c, _q);
          const d = _q.distanceToSquared(c);
          if (d < best) { best = d; _best.copy(_q); tri.getNormal(_n); found = true; }
          return false;
        },
      });
      if (!found) break;
      touched = true;
      const dist = Math.sqrt(best);
      if (dist > 1e-5) _d.subVectors(c, _best).divideScalar(dist); else _d.copy(_n);
      c.copy(_best).addScaledVector(_d, r + 1e-4);
    }
    if (!touched) return null;
    const normal = new THREE.Vector3().subVectors(c, _start);
    const depth = normal.length();
    if (depth < 1e-9) return null;
    return { normal: normal.divideScalar(depth), depth };
  }

  raycast(from: THREE.Vector3, dir: THREE.Vector3, max: number): RayHit | null {
    const h = this.bvh.raycastFirst(new THREE.Ray(from, dir), THREE.DoubleSide, 0, max);
    if (!h) return null;
    const normal = h.face!.normal.clone();
    if (normal.dot(dir) > 0) normal.negate();
    return { dist: h.distance, normal };
  }

  /** a point near p where a player s times the usual size fits, standing on the first surface below it */
  freeSpot(p: THREE.Vector3, s = 1): THREE.Vector3 { return this.findSpot(p, s, 90) || (s > 1 ? this.freeSpot(p, Math.max(1, s * 0.7)) : p.clone()); }
  findSpot(p: THREE.Vector3, s: number, tries: number): THREE.Vector3 | null {
    const down = new THREE.Vector3(0, -1, 0), probe = new THREE.Vector3();
    for (let i = 0; i < tries; i++) {
      const a = i * 2.4, d = i === 0 ? 0 : 0.35 * Math.sqrt(i) * 1.4 * Math.min(2, s);
      probe.set(p.x + Math.cos(a) * d, p.y + 0.9 * s, p.z + Math.sin(a) * d);
      if (!this.bounds.containsPoint(probe)) continue;
      const g = this.raycast(probe, down, 6 * Math.max(1, s));
      if (!g || g.normal.y < 0.7) continue;
      const foot = probe.clone().addScaledVector(down, g.dist);
      const mid = foot.clone(); mid.y += 0.75 * s;
      if (this.resolveSphere(mid.clone(), 0.5 * s)) continue;
      // under a floor-to-surface box (inside furniture) there is no headroom
      const up = this.raycast(mid, new THREE.Vector3(0, 1, 0), 60);
      if (up && up.dist < 0.9 * s) continue;
      return foot;
    }
    return null;
  }
}
