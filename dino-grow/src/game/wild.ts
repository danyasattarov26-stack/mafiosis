/*
  The other animals around him. Smaller ones scurry away (catch one for a star). Bigger ones wander,
  roar when he comes close and give him a soft bump. Nobody ever gets hurt.
*/
import * as THREE from 'three';
import { Creature } from '../render/creature';
import { chain, BY_KEY, VINE_ORDER, type Animal, type Vine } from '../data/tree';
import { sizeAt, SIZES } from './progress';
import { height, isLand } from './world';
import { sound } from '../audio';

export interface Wild {
  c: Creature; a: Animal; size: number; big: boolean; flyer: boolean; swim: boolean;
  pos: THREE.Vector3; yaw: number; goal: THREE.Vector3; speed: number;
  t: number; roarCool: number; caughtCool: number; flee: number;
}

const tmp = new THREE.Vector3();

export class WildLife {
  group = new THREE.Group();
  list: Wild[] = [];
  private roster: { a: Animal; size: number; big: boolean }[] = [];
  private shadows: boolean;
  constructor(shadows: boolean) { this.shadows = shadows; }

  /** who lives near an animal at `stage` on `vine`: a few smaller, a few bigger */
  setRoster(vine: Vine | null, stage: number, top: boolean) {
    const road = chain(vine ?? 'omni');
    const r: WildLife['roster'] = [];
    for (let s = Math.max(0, stage - 3); s < stage; s++) r.push({ a: road[s], size: sizeAt(s * SIZES + 1), big: false });
    if (!top) for (let s = stage + 1; s <= Math.min(road.length - 1, stage + 3); s++) r.push({ a: road[s], size: sizeAt(s * SIZES + 1), big: true });
    // cousins from the other vines, about his size or a bit bigger
    for (const v of VINE_ORDER) if (v !== vine && stage >= 2) {
      const o = chain(v)[Math.min(chain(v).length - 1, stage + 1)]; if (o) r.push({ a: o, size: sizeAt(Math.min(chain(v).length - 1, stage + 1) * SIZES + 1), big: true });
    }
    if (r.length === 0) r.push({ a: BY_KEY.beetle, size: sizeAt(4), big: true });
    this.roster = r;
    // send away anyone not on the new roster, and the ones now much smaller than him
    for (const w of [...this.list]) if (!r.some(x => x.a.key === w.a.key)) this.drop(w);
  }

  private drop(w: Wild) { w.c.dispose(); this.list.splice(this.list.indexOf(w), 1); }

  private spawn(px: number, pz: number, ps: number) {
    const pickR = this.roster[Math.floor(Math.random() * this.roster.length)];
    const { a, size, big } = pickR;
    const flyer = a.move === 'fly', swim = a.key === 'turtle' || a.key === 'crocodile' || a.model.includes('frog');
    for (let k = 0; k < 20; k++) {
      const ang = Math.random() * Math.PI * 2, d = ps * 8 + size * 2 + Math.random() * (ps * 20 + size * 4);
      const x = px + Math.cos(ang) * d, z = pz + Math.sin(ang) * d;
      if (Math.hypot(x, z) > 330 || (!isLand(x, z, 0.5) && !flyer)) continue;
      const c = new Creature(a, { shadows: this.shadows && size > 0.5 });
      c.obj.scale.setScalar(size); this.group.add(c.obj);
      const w: Wild = { c, a, size, big, flyer, swim, pos: new THREE.Vector3(x, 0, z), yaw: Math.random() * 6.28, goal: new THREE.Vector3(x, 0, z), speed: size * (big ? 0.9 : 1.6) + 0.3, t: Math.random() * 5, roarCool: 2, caughtCool: 0, flee: 0 };
      this.ground(w); c.obj.position.copy(w.pos);
      this.list.push(w); return;
    }
  }
  private ground(w: Wild) {
    const h = height(w.pos.x, w.pos.z);
    w.pos.y = w.flyer ? Math.max(0, h) + w.size * 1.4 + 1 + Math.sin(w.t) * w.size * 0.2 : Math.max(h, w.swim ? -w.size * 0.15 : h);
  }

  /**
   * move everyone; answers what happened with the player this frame:
   * caught = a small one he touched, bump = a push from a big one, roar = a big one roared at him
   */
  update(dt: number, pp: THREE.Vector3, ps: number, scared: number) {
    const want = Math.min(12, this.roster.length * 2 + 2);
    if (this.list.length < want) this.spawn(pp.x, pp.z, ps);
    const out = { caught: null as Wild | null, bump: null as THREE.Vector3 | null, roar: null as Wild | null };
    for (const w of [...this.list]) {
      w.t += dt; w.roarCool -= dt; w.caughtCool -= dt; w.flee -= dt;
      const dx = pp.x - w.pos.x, dz = pp.z - w.pos.z, d = Math.hypot(dx, dz);
      if (d > ps * 45 + w.size * 8 + 20) { this.drop(w); continue; }
      let speed = 0;
      if (!w.big) {
        // little ones: run off when he's close or roars
        if (d < ps * 3.5 + w.size || scared > 0) w.flee = Math.max(w.flee, 1.2);
        if (w.flee > 0 && d > 0.01) { w.goal.set(w.pos.x - dx / d * ps * 4, 0, w.pos.z - dz / d * ps * 4); speed = w.speed * 1.2; }
        if (w.caughtCool <= 0 && d < ps * 0.55 + w.size * 0.5) { out.caught = w; w.caughtCool = 6; w.flee = 3; }
      } else {
        const close = d < w.size * 0.9 + ps * 1.5;
        if (close) {
          w.yaw = lerpAngle(w.yaw, Math.atan2(dx, dz), Math.min(1, dt * 4));
          if (w.roarCool <= 0) { w.roarCool = 7 + Math.random() * 4; out.roar = w; w.c.flash = 0.6; }
          if (d < w.size * 0.45 + ps * 0.6 && d > 0.001) out.bump = new THREE.Vector3(dx / d, 0, dz / d);
        }
      }
      if (speed === 0 && !(w.big && d < w.size * 0.9 + ps * 1.5)) {
        // wander
        if (w.goal.distanceTo(tmp.set(w.pos.x, 0, w.pos.z)) < w.size || Math.random() < dt * 0.05) {
          const a = Math.random() * 6.28, r = w.size * (2 + Math.random() * 6);
          w.goal.set(w.pos.x + Math.cos(a) * r, 0, w.pos.z + Math.sin(a) * r);
        }
        speed = (Math.sin(w.t * 0.4) > -0.3 ? w.speed * 0.45 : 0);
      }
      if (speed > 0) {
        const gx = w.goal.x - w.pos.x, gz = w.goal.z - w.pos.z, gd = Math.hypot(gx, gz);
        if (gd > 0.01) {
          w.yaw = lerpAngle(w.yaw, Math.atan2(gx, gz), Math.min(1, dt * 5));
          const nx = w.pos.x + Math.sin(w.yaw) * speed * dt, nz = w.pos.z + Math.cos(w.yaw) * speed * dt;
          if ((w.flyer || isLand(nx, nz, 0.3) || (w.swim && height(nx, nz) > -8)) && Math.hypot(nx, nz) < 340) { w.pos.x = nx; w.pos.z = nz; }
          else w.goal.set(w.pos.x - gx, 0, w.pos.z - gz);
        }
      }
      this.ground(w);
      w.c.obj.position.copy(w.pos); w.c.obj.rotation.y = w.yaw;
      const fast = speed > w.speed * 0.8;
      w.c.setMotion(w.flyer ? (fast ? 'flyFast' : 'fly') : speed > 0 ? (fast ? 'run' : 'walk') : 'idle', THREE.MathUtils.clamp(speed / Math.max(0.1, w.size) * 0.6, 0.6, 2));
      w.c.update(dt);
    }
    if (out.roar) sound.call(out.roar.a.sound, out.roar.size, Math.min(1, 0.5 + out.roar.size / (ps * 4)));
    return out;
  }
  clear() { for (const w of [...this.list]) this.drop(w); }
}

export function lerpAngle(a: number, b: number, t: number) {
  let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return a + d * t;
}
