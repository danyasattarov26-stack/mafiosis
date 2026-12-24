// Fighter missiles: point the nose at something (aircraft, helicopters, cars) and hold it in the cone for a
// moment to lock (the brackets turn red), then R / left click / the MISSILE button fires. The missile chases
// what it locked, trailing smoke, and blows up on contact, on the ground, or after 10 s. No lock: it flies straight.
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { heightAt } from "../world/heightmap";
import type { Fx } from "./fx";
import { sfx } from "./audio";

export interface Target { ref: object; pos: THREE.Vector3; hit: () => void }
interface Missile { was?: THREE.Vector3; pos: THREE.Vector3; vel: THREE.Vector3; ref: object | null; life: number; mesh: THREE.Mesh }

const CONE = Math.cos((28 * Math.PI) / 180), RANGE = 3200, LOCK_TIME = 0.9, SPEED = 560, TURN = 3.2;
const _d = new THREE.Vector3(), _w = new THREE.Vector3(), _p = new THREE.Vector3();
const SMOKE = new THREE.Color(0xd8d8d4), FLAME = new THREE.Color(1, 0.75, 0.35);

export class Missiles {
  list: Missile[] = [];
  lock: object | null = null;
  lockT = 0;
  private cand: object | null = null; private beep = 0;
  /** six on the rails; a new one is ready every five seconds */
  ammo = 6; private load = 0;
  private box: HTMLDivElement;
  private geo = mergeGeometries([new THREE.CylinderGeometry(0.085, 0.085, 2.5, 12).rotateX(Math.PI / 2), new THREE.ConeGeometry(0.085, 0.42, 12).rotateX(Math.PI / 2).translate(0, 0, 1.46), ...[0, 1].flatMap((k) => [[-1.05, 0.62, 0.4], [0.75, 0.4, 0.2]].map(([z, w, l]) => new THREE.BoxGeometry(k ? w : 0.015, k ? 0.015 : w, l).translate(0, 0, z)))])!;
  private mat = new THREE.MeshStandardMaterial({ color: 0xe8e8e4, roughness: 0.5 });
  onBoom: (p: THREE.Vector3) => void = () => {};

  constructor(private scene: THREE.Scene, private fx: Fx) {
    this.box = document.createElement("div");
    this.box.style.cssText = "position:absolute;width:46px;height:46px;margin:-23px 0 0 -23px;border:2px solid #fff;border-radius:3px;pointer-events:none;display:none;font:700 11px 'Space Grotesk',sans-serif;color:#fff;text-align:center;line-height:96px;box-shadow:0 0 8px #0008";
    document.getElementById("ui")!.append(this.box);
  }

  /** lock the next thing ahead instead */
  cycle(nose: { pos: THREE.Vector3; fwd: THREE.Vector3 }, targets: Target[]) {
    const L = targets.filter((t) => { _d.subVectors(t.pos, nose.pos); const d = _d.length(); return d > 30 && d < RANGE && _d.dot(nose.fwd) / d > CONE; }).sort((a, b) => a.pos.distanceToSquared(nose.pos) - b.pos.distanceToSquared(nose.pos)); if (!L.length) return;
    const i = L.findIndex((t) => t.ref === (this.lock ?? this.cand)); this.lock = null; this.lockT = 0; this.cand = L[(i + 1) % L.length].ref; this.held = 2.5;
  }
  private held = 0;
  /** false: the rails are empty */
  fire(from: THREE.Vector3, fwd: THREE.Vector3, speed: number) {
    if (this.ammo < 1) { sfx.deny(); return false; } this.ammo--;
    const mesh = new THREE.Mesh(this.geo, this.mat);
    const pos = from.clone();
    mesh.position.copy(pos);
    this.scene.add(mesh);
    this.list.push({ pos, vel: fwd.clone().multiplyScalar(speed + 80), ref: this.lock, life: 10, mesh }); return true;
  }

  /** nose: where the jet points (null when you're not flying a fighter). targets: everything that can be hit */
  update(dt: number, nose: { pos: THREE.Vector3; fwd: THREE.Vector3 } | null, targets: Target[], camera: THREE.Camera) {
    // ---- lock-on
    if (this.ammo < 6 && (this.load += dt) > 5) { this.load = 0; this.ammo++; } this.held -= dt;
    const find = (r: object | null) => (r ? targets.find((t) => t.ref === r) ?? null : null);
    if (nose) {
      let best: Target | null = null, bd = -1;
      for (const t of targets) {
        _d.subVectors(t.pos, nose.pos); const dist = _d.length();
        if (dist < 30 || dist > RANGE) continue;
        const c = _d.dot(nose.fwd) / dist;
        if (c > CONE && c - dist / 40000 > bd) { bd = c - dist / 40000; best = t; }
      }
      const keep = find(this.lock);
      if (keep) {
        // a lock holds while the target stays roughly ahead
        _d.subVectors(keep.pos, nose.pos);
        if (_d.dot(nose.fwd) / _d.length() < Math.cos(0.9) || _d.length() > RANGE * 1.2) { this.lock = null; this.lockT = 0; }
      } else this.lock = null;
      if (!this.lock) {
        if (this.held > 0 && find(this.cand)) best = find(this.cand);
        if (best && best.ref === this.cand) { this.lockT += dt; if (this.lockT > LOCK_TIME) this.lock = best.ref; }
        else { this.cand = best?.ref ?? null; this.lockT = 0; }
      }
      const show = find(this.lock) ?? find(this.cand);
      if (show && (this.beep -= dt) < 0) { this.beep = this.lock ? 0.14 : 0.42; sfx.seeker(!!this.lock); }
      if (show) {
        _p.copy(show.pos).project(camera);
        if (_p.z < 1) {
          this.box.style.display = "block";
          this.box.style.left = `${(_p.x * 0.5 + 0.5) * 100}%`; this.box.style.top = `${(-_p.y * 0.5 + 0.5) * 100}%`;
          const locked = !!this.lock;
          this.box.style.borderColor = locked ? "#ff3b30" : "#fff";
          this.box.style.color = locked ? "#ff3b30" : "#fff";
          this.box.style.transform = `scale(${locked ? 1 : 1.6 - Math.min(1, this.lockT / LOCK_TIME) * 0.6})`;
          const km = show.pos.distanceTo(nose.pos) / 1000; this.box.innerHTML = `<span style="white-space:nowrap;margin:0 -30px">${locked ? "LOCK " : ""}${km.toFixed(1)} km</span>`;
        } else this.box.style.display = "none";
      } else this.box.style.display = "none";
    } else { this.lock = null; this.cand = null; this.lockT = 0; this.box.style.display = "none"; }

    // ---- missiles in flight
    for (let i = this.list.length - 1; i >= 0; i--) {
      const m = this.list[i];
      m.life -= dt;
      const t = find(m.ref);
      const sp = Math.min(SPEED, m.vel.length() + 260 * dt);
      _d.copy(m.vel).normalize();
      if (t) {
        // aim where it will be, not where it is
        const go = m.was ? _w.subVectors(t.pos, m.was).divideScalar(Math.max(dt, 1e-3)) : _w.set(0, 0, 0); if (go.length() > 500) go.setScalar(0); const eta = Math.min(2.5, t.pos.distanceTo(m.pos) / Math.max(120, sp - 0.5 * go.dot(_d)));
        (m.was ??= new THREE.Vector3()).copy(t.pos);
        _w.multiplyScalar(eta).add(t.pos).sub(m.pos).normalize();
        const ang = Math.acos(Math.min(1, Math.max(-1, _d.dot(_w))));
        if (ang > 1e-4) _d.lerp(_w, Math.min(1, (TURN * dt) / ang)).normalize();
      }
      m.vel.copy(_d).multiplyScalar(sp);
      m.pos.addScaledVector(m.vel, dt);
      m.mesh.position.copy(m.pos);
      m.mesh.lookAt(_p.copy(m.pos).add(_d));
      this.fx.solid.emit(m.pos.x - _d.x * 1.5, m.pos.y - _d.y * 1.5, m.pos.z - _d.z * 1.5, (Math.random() - 0.5), (Math.random() - 0.5) + 0.4, (Math.random() - 0.5), 2.2, 0.5, SMOKE, 0.55, 1.4);
      this.fx.glow.emit(m.pos.x - _d.x * 1.4, m.pos.y - _d.y * 1.4, m.pos.z - _d.z * 1.4, 0, 0, 0, 0.05, 0.6, FLAME, 1);
      let boom = m.life <= 0 || m.pos.y < Math.max(0, heightAt(m.pos.x, m.pos.z)) + 0.5;
      // closest it came during this step, so nothing slips through between frames
      const back = t ? Math.min(sp * dt, Math.max(0, _p.subVectors(m.pos, t.pos).dot(_d))) : 0;
      if (t && _p.copy(m.pos).addScaledVector(_d, -back).distanceTo(t.pos) < 14) { t.hit(); boom = true; }
      if (boom) {
        this.fx.explosion(m.pos.clone(), 1.6);
        this.onBoom(m.pos.clone());
        this.scene.remove(m.mesh);
        this.list.splice(i, 1);
      }
    }
  }
}
