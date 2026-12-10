/*
  Food, always sized for him: berries, leaves, fruit, mushrooms, nectar and golden treats,
  spread around wherever he is. What there is depends on his vine; sea animals find fish and shrimp
  in the water, and caves hide golden treasure.
*/
import * as THREE from 'three';
import { height, isLand, passable, type Mode } from './world';
import { caveBlocks, insideSpot, type Cave } from './caves';
import type { Vine } from '../data/tree';

export type FoodKind = 'berry' | 'leaf' | 'fruit' | 'mushroom' | 'nectar' | 'seed' | 'gold' | 'fish' | 'shrimp';
export interface Food { mesh: THREE.Object3D; kind: FoodKind; size: number; worth: number; t: number; base: THREE.Vector3; air: boolean; fall: number; wet: boolean; cave?: boolean }

const MENU: Record<Vine | 'bugs', FoodKind[]> = {
  bugs: ['berry', 'seed', 'leaf', 'berry', 'mushroom'],
  fly: ['nectar', 'fruit', 'berry', 'nectar'],
  plant: ['leaf', 'berry', 'leaf', 'fruit', 'mushroom'],
  omni: ['fruit', 'berry', 'mushroom', 'seed', 'fruit'],
  sea: ['fish', 'shrimp', 'fish', 'leaf'],
};

function std(color: string, emissive = '#000000', ei = 0) { return new THREE.MeshStandardMaterial({ color, roughness: 0.45, emissive, emissiveIntensity: ei }); }
const GEO = {
  berry: new THREE.IcosahedronGeometry(0.5, 1),
  leaf: (() => { const g = new THREE.SphereGeometry(0.5, 10, 6); g.scale(0.45, 0.12, 1); return g; })(),
  fruit: new THREE.SphereGeometry(0.5, 14, 10),
  stalk: new THREE.CylinderGeometry(0.05, 0.05, 0.3, 5),
  capTop: (() => { const g = new THREE.SphereGeometry(0.5, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2); return g; })(),
  stem: new THREE.CylinderGeometry(0.18, 0.22, 0.45, 8),
  nectar: new THREE.IcosahedronGeometry(0.5, 2),
  seed: (() => { const g = new THREE.SphereGeometry(0.5, 8, 6); g.scale(0.6, 0.6, 1); return g; })(),
  fishBody: (() => { const g = new THREE.SphereGeometry(0.5, 12, 8); g.scale(0.32, 0.5, 1); return g; })(),
  fishTail: (() => { const g = new THREE.ConeGeometry(0.28, 0.4, 4); g.rotateX(-Math.PI / 2); g.scale(0.25, 1, 1); g.translate(0, 0, -0.62); return g; })(),
  eye: new THREE.SphereGeometry(0.07, 6, 4),
  shrimp: new THREE.SphereGeometry(0.22, 8, 6),
};
const MAT = {
  berry: [std('#e0283c', '#ff3355', 0.25), std('#6a3cd6', '#8a5cff', 0.25), std('#ff4f8a', '#ff4f8a', 0.25)],
  leaf: [std('#4fcf3a', '#3a9a20', 0.3), std('#8ae04a', '#5aa020', 0.3)],
  fruit: [std('#ff9a1f', '#ff8a00', 0.25), std('#ffd52a', '#ffcc00', 0.25), std('#ff5a3a', '#ff3a1a', 0.25)],
  stalk: std('#6b4a2a'),
  cap: [std('#e8322e', '#ff3a2e', 0.2), std('#c98a3a', '#c98a3a', 0.15)],
  stem: std('#fff4dc'),
  nectar: new THREE.MeshStandardMaterial({ color: '#ffb0f0', emissive: '#ff6ad5', emissiveIntensity: 0.8, transparent: true, opacity: 0.85, roughness: 0.2 }),
  seed: [std('#f0c860', '#e0b040', 0.2)],
  gold: new THREE.MeshStandardMaterial({ color: '#ffd23f', emissive: '#ffb300', emissiveIntensity: 0.7, metalness: 0.6, roughness: 0.25 }),
  fish: [std('#ff8a2a', '#ff7a1a', 0.3), std('#c8d8e8', '#9fb8d0', 0.3), std('#ffd23a', '#ffbf00', 0.3), std('#5ab0ff', '#3a90ff', 0.3)],
  eye: std('#1a1a1a'),
  shrimp: std('#ff8aa0', '#ff6a8a', 0.35),
};
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

function make(kind: FoodKind): THREE.Object3D {
  const g = new THREE.Group();
  switch (kind) {
    case 'berry': g.add(new THREE.Mesh(GEO.berry, pick(MAT.berry))); break;
    case 'leaf': { const m = new THREE.Mesh(GEO.leaf, pick(MAT.leaf)); m.rotation.x = -0.4; g.add(m); break; }
    case 'fruit': { g.add(new THREE.Mesh(GEO.fruit, pick(MAT.fruit))); const s = new THREE.Mesh(GEO.stalk, MAT.stalk); s.position.y = 0.55; g.add(s); const l = new THREE.Mesh(GEO.leaf, MAT.leaf[0]); l.scale.setScalar(0.5); l.position.set(0.15, 0.62, 0); l.rotation.z = -0.6; g.add(l); break; }
    case 'mushroom': { const st = new THREE.Mesh(GEO.stem, MAT.stem); st.position.y = -0.1; g.add(st); const c = new THREE.Mesh(GEO.capTop, pick(MAT.cap)); c.position.y = 0.1; g.add(c); break; }
    case 'nectar': g.add(new THREE.Mesh(GEO.nectar, MAT.nectar)); break;
    case 'seed': g.add(new THREE.Mesh(GEO.seed, pick(MAT.seed))); break;
    case 'gold': g.add(new THREE.Mesh(GEO.fruit, MAT.gold)); break;
    case 'fish': {
      const m = pick(MAT.fish); g.add(new THREE.Mesh(GEO.fishBody, m), new THREE.Mesh(GEO.fishTail, m));
      for (const s of [-1, 1]) { const e = new THREE.Mesh(GEO.eye, MAT.eye); e.position.set(s * 0.14, 0.08, 0.3); g.add(e); }
      break;
    }
    case 'shrimp': {
      // a little curled shrimp: a bend of pink beads with feelers
      for (let i = 0; i < 5; i++) { const a = i / 4 * Math.PI * 0.9, b = new THREE.Mesh(GEO.shrimp, MAT.shrimp); b.position.set(0, Math.sin(a) * 0.3, Math.cos(a) * 0.32); b.scale.setScalar(1 - i * 0.13); g.add(b); }
      for (const s of [-1, 1]) { const f = new THREE.Mesh(GEO.stalk, MAT.shrimp); f.scale.set(0.5, 1.6, 0.5); f.position.set(s * 0.06, 0.12, 0.55); f.rotation.x = 1.1; g.add(f); }
      break;
    }
  }
  g.traverse(o => { o.castShadow = false; });
  return g;
}

export class FoodField {
  group = new THREE.Group();
  items: Food[] = [];
  private want = 34;

  /**
   * keep the food near (x,z) and sized for a body of `size`. Swimmers find some floating on the water too;
   * sea animals only find food in the water; in a cave there's golden treasure on the floor.
   */
  update(dt: number, x: number, z: number, size: number, vine: Vine | null, mode: Mode, cave: Cave | null = null) {
    const far = size * 22 + Math.min(8, size * 10);
    for (let i = this.items.length - 1; i >= 0; i--) {
      const f = this.items[i]; f.t += dt;
      const d = Math.hypot(f.base.x - x, f.base.z - z);
      // food from a much smaller size is too tiny now: let it go
      if (d > far || f.size < size * 0.12) { this.remove(i); continue; }
      // fruit shaken from a tree falls and bounces
      if (f.fall > 0) { f.fall = Math.max(0, f.fall - dt * size * 6); }
      f.mesh.position.copy(f.base); f.mesh.position.y += f.fall + (f.wet ? Math.sin(f.t * 2 + i) * f.size * 0.08 - f.size * 0.3 : Math.sin(f.t * 2 + i) * f.size * 0.08);
      f.mesh.rotation.y += dt * (f.kind === 'gold' ? 2 : f.kind === 'fish' ? 1.2 : 0.6);
      const pop = Math.min(1, f.t * 3); f.mesh.scale.setScalar(f.size * (pop < 1 ? pop * (2 - pop) : 1) * (f.kind === 'gold' ? 1 + Math.sin(f.t * 6) * 0.08 : 1));
    }
    let tries = 0;
    // treasure in the cave he's in
    if (cave && this.items.filter(f => f.cave).length < 8) {
      const [fx, fz] = insideSpot(cave);
      if (!caveBlocks(fx, fz, size * 0.3)) this.add(fx, fz, size, vine, false, 0, Math.random() < 0.45 ? 'gold' : undefined, true);
    }
    while (this.items.length < this.want && tries++ < 60) {
      const a = Math.random() * Math.PI * 2, r = size * (2.5 + Math.random() * 14) + Math.min(1, size * 2);
      const fx = x + Math.cos(a) * r, fz = z + Math.sin(a) * r;
      if (mode === 'sea') {
        // in the sea: fish and shrimp, only in water he can swim in
        if (!passable(fx, fz, 'sea', size)) continue;
        this.add(fx, fz, size, vine, true, 0);
        continue;
      }
      if (Math.hypot(fx, fz) > 760 || caveBlocks(fx, fz, 0)) continue;
      const land = isLand(fx, fz, 0.4);
      if (!land && !(mode === 'swim' && height(fx, fz) < -size * 0.3)) continue;
      this.add(fx, fz, size, vine, !land, 0);
    }
  }
  private add(fx: number, fz: number, size: number, vine: Vine | null, wet: boolean, fall: number, want?: FoodKind, cave = false) {
    const kind: FoodKind = want ?? (Math.random() < 0.06 ? 'gold' : vine === 'sea' ? pick(MENU.sea) : wet ? pick(['leaf', 'berry', 'fruit'] as FoodKind[]) : pick(MENU[vine ?? 'bugs']));
    const fs = size * (kind === 'gold' ? 0.4 : 0.3) * (0.85 + Math.random() * 0.3);
    const gy = wet ? 0 : Math.max(0, height(fx, fz)) + fs * 0.5;
    const mesh = make(kind); this.group.add(mesh);
    this.items.push({ mesh, kind, size: fs, worth: kind === 'gold' ? 3 : 1, t: 0, base: new THREE.Vector3(fx, gy, fz), air: false, fall, wet, cave });
  }
  /** a roar shakes fruit down around him */
  shake(x: number, z: number, size: number, vine: Vine | null, n = 4) {
    for (let k = 0, made = 0; k < 30 && made < n; k++) {
      const a = Math.random() * Math.PI * 2, r = size * (1.2 + Math.random() * 2.5);
      const fx = x + Math.cos(a) * r, fz = z + Math.sin(a) * r;
      if (!isLand(fx, fz, 0.4)) continue;
      this.add(fx, fz, size, vine, false, size * (2 + Math.random() * 2)); made++;
    }
  }

  /** take the food that's touching the mouth at p (radius r); answers what was eaten */
  eatAt(p: THREE.Vector3, r: number, pull: number, dt: number): Food[] {
    const out: Food[] = [];
    for (let i = this.items.length - 1; i >= 0; i--) {
      const f = this.items[i], d = f.base.distanceTo(p);
      if (d < r + f.size * 0.5) { out.push(f); this.remove(i); continue; }
      // a gentle pull when close, so little fingers don't have to be exact
      if (d < pull) f.base.lerp(p, Math.min(1, dt * 3));
    }
    return out;
  }
  nearest(p: THREE.Vector3) { let best: Food | null = null, bd = Infinity; for (const f of this.items) { const d = f.base.distanceTo(p); if (d < bd) { bd = d; best = f; } } return best; }
  clear() { while (this.items.length) this.remove(0); }
  private remove(i: number) { const f = this.items[i]; f.mesh.removeFromParent(); this.items.splice(i, 1); }
}
