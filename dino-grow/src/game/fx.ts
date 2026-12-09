/* Little bursts: sparkles when he eats or grows, a poof when he changes, confetti at the top. */
import * as THREE from 'three';
import { softDot } from './world';

interface Burst { pts: THREE.Points; vel: Float32Array; life: number; max: number; grav: number }

export class Fx {
  group = new THREE.Group();
  private bursts: Burst[] = [];

  /** n bits flying out from p; `scale` is about the size of the animal it's for, so a giant's burst is giant too. glow = sparkly light; otherwise solid bits (confetti, leaves) */
  burst(p: THREE.Vector3, scale: number, colors: string[], n = 24, speed = 1, life = 0.9, grav = 1, glow = true) {
    const size = scale * 0.22; speed *= scale * 2; grav *= scale * 1.7;
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), vel = new Float32Array(n * 3), c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      pos.set([p.x, p.y, p.z], i * 3);
      const d = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.8 + 0.2, Math.random() - 0.5).normalize().multiplyScalar(speed * (0.5 + Math.random()));
      vel.set([d.x, d.y, d.z], i * 3);
      c.set(colors[i % colors.length]); col.set([c.r, c.g, c.b], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const m = new THREE.PointsMaterial({ size, vertexColors: true, map: softDot(), transparent: true, depthWrite: false, blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending });
    const pts = new THREE.Points(g, m); pts.frustumCulled = false; this.group.add(pts);
    this.bursts.push({ pts, vel, life, max: life, grav });
  }

  update(dt: number) {
    for (let i = this.bursts.length - 1; i >= 0; i--) {
      const b = this.bursts[i]; b.life -= dt;
      if (b.life <= 0) { b.pts.removeFromParent(); b.pts.geometry.dispose(); (b.pts.material as THREE.Material).dispose(); this.bursts.splice(i, 1); continue; }
      const pa = b.pts.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let k = 0; k < pa.count; k++) {
        b.vel[k * 3 + 1] -= b.grav * dt;
        pa.setXYZ(k, pa.getX(k) + b.vel[k * 3] * dt, pa.getY(k) + b.vel[k * 3 + 1] * dt, pa.getZ(k) + b.vel[k * 3 + 2] * dt);
      }
      pa.needsUpdate = true;
      (b.pts.material as THREE.PointsMaterial).opacity = Math.min(1, b.life / b.max * 2);
    }
  }
}

export const CONFETTI = ['#ff5a5a', '#ffd23f', '#4fd1ff', '#7dff7a', '#ff8ef0', '#ffffff'];
export const SPARKS = ['#fff7b0', '#ffd23f', '#ffffff'];
