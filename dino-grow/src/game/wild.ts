/*
  The other animals around him, picked from every species near his size (not just his own vine).
  - Smaller ones (less than about 60% of him) run away, and he can eat them: big food.
  - About his size: they wander about and mind their own business.
  - Bigger plant-eaters roar when he comes close and give him a soft bump.
  - Bigger meat-eaters: on easy they only roar; on normal they chase him and bite (he loses food);
    on hard they hunt faster and a bite can shrink him a size (never back to another animal).
  - His roar stuns the small ones (stars over their heads, easy to catch) and scares off
    anyone no more than twice his size.
*/
import * as THREE from 'three';
import { Creature } from '../render/creature';
import { ALL, WILD_ONLY, VINES, type Animal } from '../data/tree';
import type { Level } from './progress';
import { height, passable, topAt, type Mode } from './world';
import { sound } from '../audio';

export interface Wild {
  c: Creature; a: Animal; size: number; flyer: boolean; swim: boolean; sea: boolean; meat: boolean;
  pos: THREE.Vector3; yaw: number; goal: THREE.Vector3; speed: number;
  t: number; roarCool: number; biteCool: number; flee: number; stun: number; air: boolean; alt: number;
  stars: THREE.Group | null;
}

/** meat-eaters: the everything-eaters vine from the compsognathus up (frogs eat bugs, not you), and the big sea hunters */
const MEAT = new Set(VINES.omni.filter(a => a.len >= 1).map(a => a.key).concat(['oviraptor'], VINES.sea.filter(a => a.len >= 5).map(a => a.key)));
const modeOf = (w: Wild): Mode => w.flyer && w.air ? 'air' : w.sea ? 'sea' : w.swim ? 'swim' : 'land';
const EVERYONE = [...ALL, ...WILD_ONLY];
const tmp = new THREE.Vector3();

/** how small something must be (as a part of his size) to be eaten */
export const PREY = 0.6;

let starTex: THREE.Texture | null = null;
function stars(): THREE.Group {
  if (!starTex) {
    const cv = document.createElement('canvas'); cv.width = cv.height = 64; const x = cv.getContext('2d')!;
    x.fillStyle = '#ffe14a'; x.strokeStyle = '#b07a00'; x.lineWidth = 3; x.beginPath();
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 12 : 28; x.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r); }
    x.closePath(); x.fill(); x.stroke();
    starTex = new THREE.CanvasTexture(cv); starTex.colorSpace = THREE.SRGBColorSpace;
  }
  const g = new THREE.Group();
  for (let i = 0; i < 3; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: starTex, depthWrite: false })); s.scale.setScalar(0.28); g.add(s); }
  return g;
}

export interface WildEvents {
  /** a small one he caught in his mouth */
  eaten: Wild | null;
  /** a meat-eater bit him (normal and hard) */
  bite: Wild | null;
  /** a push away from a big one */
  bump: THREE.Vector3 | null;
  /** a big one roared at him */
  roar: Wild | null;
}

export class WildLife {
  group = new THREE.Group();
  list: Wild[] = [];
  level: Level = 'easy';
  private ps = 1;
  private shadows: boolean;
  constructor(shadows: boolean) { this.shadows = shadows; }

  /** he changed size: anyone far too small to matter now wanders off */
  setSize(ps: number) {
    this.ps = ps;
    for (const w of [...this.list]) if (w.size < ps * 0.08 || w.size > ps * 8) this.drop(w);
  }

  private drop(w: Wild) { w.stars?.removeFromParent(); w.c.dispose(); this.list.splice(this.list.indexOf(w), 1); }

  /** a new animal near him: about half the time something he can eat, then bigger ones, then ones his size */
  private spawn(px: number, pz: number, here: Mode) {
    const ps = this.ps, r = Math.random();
    const want: [number, number] = r < 0.5 ? [ps * 0.15, ps * PREY * 0.95] : r < 0.8 ? [ps * 1.3, ps * 4] : [ps * PREY, ps * 1.3];
    // species that come in that size (young ones are smaller than grown-ups)
    let fits = EVERYONE.filter(a => a.len >= want[0] && a.len * 0.55 <= want[1] && !(a.len < 0.2 && ps > 3));
    // out at sea, the others are sea animals (and fliers); on land, mostly land animals
    if (here === 'sea') fits = fits.filter(a => a.aquatic || a.move === 'fly' || (a.swims && Math.random() < 0.3));
    else if (Math.random() < 0.6) fits = fits.filter(a => !a.aquatic);
    // on normal and hard, half the bigger ones are hunters, so there's something to watch out for
    if (r >= 0.5 && r < 0.8 && this.level !== 'easy' && Math.random() < 0.5) { const meat = fits.filter(a => MEAT.has(a.key)); if (meat.length) fits = meat; }
    if (!fits.length) return;
    const a = fits[Math.floor(Math.random() * fits.length)];
    const lo = Math.max(a.len * 0.55, want[0]), hi = Math.min(a.len, want[1]);
    const size = lo + (hi - lo) * Math.random();
    const flyer = a.move === 'fly', swim = !!a.swims || a.move === 'swim', sea = !!a.aquatic;
    for (let k = 0; k < 20; k++) {
      const ang = Math.random() * Math.PI * 2, d = ps * 7 + size * 2 + Math.random() * (ps * 18 + size * 4);
      const x = px + Math.cos(ang) * d, z = pz + Math.sin(ang) * d;
      // sea animals only in water deep enough for them; everyone else on land (swimmers in the shallows too)
      if (!passable(x, z, sea ? 'sea' : swim ? 'swim' : 'land', size)) continue;
      if (!sea && !flyer && height(x, z) < 0.5 && !(swim && height(x, z) < -size * 0.3)) continue;
      const c = new Creature(a, { shadows: this.shadows && size > 0.5 });
      c.obj.scale.setScalar(size); this.group.add(c.obj);
      const w: Wild = {
        c, a, size, flyer, swim, sea, meat: MEAT.has(a.key), pos: new THREE.Vector3(x, 0, z), yaw: Math.random() * 6.28, goal: new THREE.Vector3(x, 0, z),
        speed: size * 1.7 + Math.min(0.3, size), t: Math.random() * 5, roarCool: 2, biteCool: 3, flee: 0, stun: 0, air: flyer && Math.random() < 0.5, alt: 0, stars: null,
      };
      this.ground(w, 1); c.obj.position.copy(w.pos);
      this.list.push(w); return;
    }
  }
  private ground(w: Wild, k: number) {
    const h = height(w.pos.x, w.pos.z);
    let y: number;
    if (w.flyer && w.air) y = Math.max(0, topAt(w.pos.x, w.pos.z)) + w.size * 1.3 + Math.min(3, w.size * 2) + Math.sin(w.t) * w.size * 0.2;
    else if (w.sea) y = Math.max(h + w.size * 0.05, -w.size * 0.16 + Math.sin(w.t * 2) * w.size * 0.02);
    else if (h < 0) y = w.swim ? -w.size * 0.15 + Math.sin(w.t * 2) * w.size * 0.02 : h;
    else y = h;
    w.alt += (y - w.alt) * k; w.pos.y = w.alt;
  }

  /** he roared: the small ones see stars, the not-much-bigger ones run off */
  roared(pp: THREE.Vector3, ps: number) {
    for (const w of this.list) {
      const d = Math.hypot(w.pos.x - pp.x, w.pos.z - pp.z);
      if (d > ps * 9 + w.size * 1.5) continue;
      if (w.size < ps * PREY) { w.stun = 3.5; w.flee = 0; if (w.flyer) w.air = false; }
      else if (ps * 2 >= w.size) { w.flee = 4; w.biteCool = Math.max(w.biteCool, 4); w.c.flash = 0.4; }
      else w.roarCool = Math.min(w.roarCool, 0.3); // a giant roars right back
    }
  }

  /**
   * move everyone; answers what happened with him this frame.
   * pp: where he is, ps: his size, mouth: where his mouth is, pv: how fast he can go
   */
  update(dt: number, pp: THREE.Vector3, ps: number, mouth: THREE.Vector3, pv: number, here: Mode = 'land'): WildEvents {
    this.ps = ps;
    if (this.list.length < 11) this.spawn(pp.x, pp.z, here);
    const out: WildEvents = { eaten: null, bite: null, bump: null, roar: null };
    const lv = this.level;
    for (const w of [...this.list]) {
      w.t += dt; w.roarCool -= dt; w.biteCool -= dt; w.flee -= dt; w.stun -= dt;
      const dx = pp.x - w.pos.x, dz = pp.z - w.pos.z, d = Math.hypot(dx, dz);
      if (d > ps * 40 + w.size * 8 + Math.min(20, ps * 20)) { this.drop(w); continue; }
      const prey = w.size < ps * PREY, big = w.size > ps * 1.3;
      let speed = 0;
      if (w.stun > 0) {
        // dizzy: stars go round its head
        if (!w.stars) { w.stars = stars(); this.group.add(w.stars); }
      } else if (prey) {
        // small ones: run off when he's close
        if (d < ps * 3 + w.size) { w.flee = Math.max(w.flee, 1.2); if (w.flyer) w.air = true; }
        if (w.flee > 0 && d > 0.001) {
          w.goal.set(w.pos.x - dx / d * ps * 4, 0, w.pos.z - dz / d * ps * 4);
          speed = lv === 'easy' ? w.speed * 0.9 : lv === 'normal' ? w.speed * 1.2 : Math.max(w.speed * 1.3, pv * 0.6);
        }
      } else if (big) {
        const hunt = w.meat && lv !== 'easy' && w.flee <= 0 && w.biteCool <= 0;
        const range = lv === 'hard' ? ps * 9 + w.size * 2.5 : ps * 5 + w.size * 1.5;
        if (hunt && d < range) {
          // a meat-eater hunting him
          w.goal.set(pp.x, 0, pp.z);
          speed = Math.min(w.speed * 2, pv * (lv === 'hard' ? 0.93 : 0.72));
          if (w.roarCool <= 0) { w.roarCool = 6 + Math.random() * 3; out.roar = w; }
          if (d < w.size * 0.4 + ps * 0.6) { out.bite = w; w.biteCool = lv === 'hard' ? 4 : 6; w.flee = 2.5; w.c.chomp(); if (d > 0.001) out.bump = new THREE.Vector3(dx / d, 0, dz / d); }
        } else if (w.flee > 0 && d > 0.001) {
          w.goal.set(w.pos.x - dx / d * w.size * 4, 0, w.pos.z - dz / d * w.size * 4); speed = w.speed;
        } else if (d < w.size * 0.9 + ps * 1.5) {
          // close to a big one: it turns, roars, and nudges him off
          w.yaw = lerpAngle(w.yaw, Math.atan2(dx, dz), Math.min(1, dt * 4));
          if (w.roarCool <= 0) { w.roarCool = 7 + Math.random() * 4; out.roar = w; w.c.flash = 0.6; w.c.shout(); }
          if (d < w.size * 0.45 + ps * 0.6 && d > 0.001) out.bump = new THREE.Vector3(dx / d, 0, dz / d);
        }
      }
      // he eats a small one that's in his mouth (stunned ones too)
      if (prey && !out.eaten && Math.hypot(mouth.x - w.pos.x, mouth.z - w.pos.z) < ps * 0.4 + w.size * 0.45 && Math.abs(mouth.y - (w.pos.y + w.size * 0.2)) < ps * 0.6 + w.size * 0.5) {
        out.eaten = w; continue;
      }
      if (speed === 0 && w.stun <= 0 && !(big && d < w.size * 0.9 + ps * 1.5)) {
        // wander
        if (w.goal.distanceTo(tmp.set(w.pos.x, 0, w.pos.z)) < w.size || Math.random() < dt * 0.05) {
          const a = Math.random() * 6.28, r = w.size * (2 + Math.random() * 6);
          w.goal.set(w.pos.x + Math.cos(a) * r, 0, w.pos.z + Math.sin(a) * r);
        }
        speed = Math.sin(w.t * 0.4) > -0.3 ? w.speed * 0.4 : 0;
        if (w.flyer && Math.random() < dt * (w.air ? 0.04 : 0.08)) w.air = !w.air || !passable(w.pos.x, w.pos.z, 'land', w.size);
      }
      if (speed > 0) {
        const gx = w.goal.x - w.pos.x, gz = w.goal.z - w.pos.z, gd = Math.hypot(gx, gz);
        if (gd > 0.01) {
          w.yaw = lerpAngle(w.yaw, Math.atan2(gx, gz), Math.min(1, dt * 5));
          const step = Math.min(speed * dt, gd);
          const nx = w.pos.x + Math.sin(w.yaw) * step, nz = w.pos.z + Math.cos(w.yaw) * step;
          if (passable(nx, nz, modeOf(w), w.size)) { w.pos.x = nx; w.pos.z = nz; }
          else w.goal.set(w.pos.x - gx, 0, w.pos.z - gz);
        }
      }
      this.ground(w, Math.min(1, dt * 3));
      w.c.obj.position.copy(w.pos); w.c.obj.rotation.y = w.yaw;
      if (w.stars) {
        if (w.stun <= 0) { w.stars.removeFromParent(); w.stars = null; }
        else {
          w.stars.position.copy(w.pos).setY(w.pos.y + w.size * 0.75);
          w.stars.children.forEach((s, i) => { const a = w.t * 4 + i * 2.1; s.position.set(Math.cos(a) * w.size * 0.3, Math.sin(w.t * 6 + i) * w.size * 0.03, Math.sin(a) * w.size * 0.3); s.scale.setScalar(w.size * 0.22); });
        }
      }
      const fast = speed > w.speed * 0.8;
      w.c.setMotion(w.flyer && w.air ? (fast ? 'flyFast' : 'fly') : speed > 0 ? (fast ? 'run' : 'walk') : 'idle',
        w.stun > 0 ? 0.3 : THREE.MathUtils.clamp(speed / Math.max(0.01, w.size) * 0.6, 0.6, 2));
      w.c.update(dt);
    }
    if (out.roar) sound.call(out.roar.a.sound, out.roar.size, Math.min(1, 0.5 + out.roar.size / (ps * 4)));
    if (out.eaten) this.drop(out.eaten);
    return out;
  }
  clear() { for (const w of [...this.list]) this.drop(w); }
}

export function lerpAngle(a: number, b: number, t: number) {
  let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return a + d * t;
}
