import * as THREE from 'three';
import { part, register, unregister, PartKind, Role, BatchedView } from './gorillaBatch';

export interface Look { fur: string; hat: string; blaster: string }
export const DEFAULT_LOOK: Look = { fur: 'charcoal', hat: 'none', blaster: 'standard' };

export const FUR_COLORS: Record<string, string> = {
  charcoal: '#2f2c2e', brown: '#5a3b26', silver: '#8d8f94', ginger: '#a0522d',
  cream: '#cdb991', midnight: '#1d2140', cocoa: '#3d2418', frost: '#b9d3e0',
};
export const BLASTER_COLORS: Record<string, { body: string; glow: string }> = {
  standard: { body: '#4b5059', glow: '#5fe8ff' }, neon: { body: '#2b1c40', glow: '#ff4fd8' },
  gold: { body: '#b8902c', glow: '#fff1a6' }, plasma: { body: '#1c3a2b', glow: '#7dff6a' },
};
export const HATS = ['none', 'cap', 'beanie', 'tophat', 'crown', 'cowboy', 'hardhat', 'party', 'headphones', 'halo', 'viking', 'chef', 'propeller', 'miner', 'surgeon', 'diver', 'skullcrown'];

const INFECTED_FUR = '#4f6b3a';
export const ARM = { upper: 0.55, lower: 0.6 };

function mat(color: string, extra: Partial<THREE.MeshLambertMaterialParameters> = {}) { return new THREE.MeshLambertMaterial({ color, ...extra }); }

/** a hat built from simple shapes; origin at the top of the head */
export function buildHat(id: string): THREE.Object3D | null {
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, color: string, y = 0, extra: Partial<THREE.MeshLambertMaterialParameters> = {}) => {
    const m = new THREE.Mesh(geo, mat(color, extra)); m.position.y = y; g.add(m); return m;
  };
  switch (id) {
    case 'cap': add(new THREE.SphereGeometry(0.2, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), '#c8302c', -0.04); { const b = add(new THREE.BoxGeometry(0.22, 0.02, 0.16), '#c8302c', -0.03); b.position.z = -0.2; } break;
    case 'beanie': add(new THREE.SphereGeometry(0.205, 12, 8, 0, Math.PI * 2, 0, Math.PI / 1.8), '#2f7d6d', -0.06); add(new THREE.SphereGeometry(0.05, 8, 6), '#e8e0d0', 0.15); break;
    case 'tophat': add(new THREE.CylinderGeometry(0.26, 0.26, 0.02, 16), '#151515', 0); add(new THREE.CylinderGeometry(0.15, 0.16, 0.3, 16), '#151515', 0.16); add(new THREE.CylinderGeometry(0.162, 0.162, 0.05, 16), '#8a1f2a', 0.05); break;
    case 'crown': {
      add(new THREE.CylinderGeometry(0.17, 0.17, 0.1, 10, 1, true), '#e5b93a', 0.05, { side: THREE.DoubleSide, emissive: '#3a2a00' });
      for (let i = 0; i < 5; i++) { const s = add(new THREE.ConeGeometry(0.04, 0.09, 4), '#e5b93a', 0.14); s.position.x = Math.cos(i * 1.256) * 0.15; s.position.z = Math.sin(i * 1.256) * 0.15; }
      break;
    }
    case 'cowboy': add(new THREE.CylinderGeometry(0.34, 0.34, 0.02, 18), '#7a5230', 0); add(new THREE.CylinderGeometry(0.14, 0.17, 0.18, 14), '#7a5230', 0.1); break;
    case 'hardhat': add(new THREE.SphereGeometry(0.21, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), '#f0c419', -0.03); add(new THREE.CylinderGeometry(0.25, 0.25, 0.02, 16), '#f0c419', -0.03); break;
    case 'party': add(new THREE.ConeGeometry(0.11, 0.3, 12), '#e04ba0', 0.13); add(new THREE.SphereGeometry(0.035, 8, 6), '#ffe14d', 0.29); break;
    case 'headphones': { const band = add(new THREE.TorusGeometry(0.21, 0.025, 6, 16, Math.PI), '#222', -0.12); band.rotation.z = 0; for (const s of [-1, 1]) { const c = add(new THREE.CylinderGeometry(0.07, 0.07, 0.05, 12), '#e04040', -0.14); c.rotation.z = Math.PI / 2; c.position.x = s * 0.21; } break; }
    case 'halo': add(new THREE.TorusGeometry(0.16, 0.02, 6, 20), '#fff4b0', 0.12, { emissive: '#fff0a0' }).rotation.x = Math.PI / 2; break;
    case 'viking': add(new THREE.SphereGeometry(0.205, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), '#8a8f96', -0.04); for (const s of [-1, 1]) { const h = add(new THREE.ConeGeometry(0.04, 0.2, 8), '#efe6cf', 0.05); h.position.x = s * 0.2; h.rotation.z = -s * 0.8; } break;
    case 'chef': add(new THREE.CylinderGeometry(0.15, 0.15, 0.16, 14), '#f4f4f4', 0.06); add(new THREE.SphereGeometry(0.19, 12, 8), '#f4f4f4', 0.2); break;
    case 'propeller': add(new THREE.SphereGeometry(0.2, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), '#2a62c9', -0.04); { const p = add(new THREE.BoxGeometry(0.34, 0.01, 0.05), '#e03a3a', 0.2); p.name = 'prop'; } add(new THREE.CylinderGeometry(0.01, 0.01, 0.06, 4), '#ccc', 0.17); break;
    // Lights Out level hats
    case 'miner': {
      add(new THREE.SphereGeometry(0.21, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), '#3d3a34', -0.03);
      add(new THREE.CylinderGeometry(0.24, 0.24, 0.02, 16), '#3d3a34', -0.03);
      const lamp = add(new THREE.CylinderGeometry(0.045, 0.05, 0.06, 12), '#fff3c0', 0.06, { emissive: '#ffe080' }); lamp.rotation.x = Math.PI / 2; lamp.position.z = 0.19;
      break;
    }
    case 'surgeon': {
      add(new THREE.SphereGeometry(0.205, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2.2), '#4fa88f', -0.05);
      const mask = add(new THREE.BoxGeometry(0.2, 0.09, 0.02), '#9fd6c8', -0.22); mask.position.z = 0.19;
      break;
    }
    case 'diver': {
      add(new THREE.SphereGeometry(0.27, 16, 12), '#b0823a', -0.12, { emissive: '#1a1000' });
      const port = add(new THREE.CylinderGeometry(0.11, 0.11, 0.04, 16), '#20343c', -0.14, { emissive: '#0a2028' }); port.rotation.x = Math.PI / 2; port.position.z = 0.25;
      const rim = add(new THREE.TorusGeometry(0.115, 0.018, 6, 16), '#d8b060', -0.14); rim.position.z = 0.265;
      add(new THREE.CylinderGeometry(0.2, 0.24, 0.08, 16), '#8a6228', -0.36);
      break;
    }
    case 'skullcrown': {
      add(new THREE.CylinderGeometry(0.17, 0.17, 0.08, 10, 1, true), '#3a2e2a', 0.04, { side: THREE.DoubleSide });
      for (let i = 0; i < 6; i++) { const s = add(new THREE.SphereGeometry(0.035, 8, 6), '#e8e0cc', 0.11); s.position.x = Math.cos(i * 1.047) * 0.16; s.position.z = Math.sin(i * 1.047) * 0.16; }
      for (let i = 0; i < 6; i++) { const e = add(new THREE.SphereGeometry(0.008, 4, 3), '#ff2a10', 0.115, { emissive: '#ff2a10' }); e.position.x = Math.cos(i * 1.047) * 0.19; e.position.z = Math.sin(i * 1.047) * 0.19; }
      break;
    }
    default: return null;
  }
  return g;
}

/** a cylinder from a to b */
function placeLimb(m: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3) {
  const d = new THREE.Vector3().subVectors(b, a);
  const len = d.length();
  m.position.copy(a).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.divideScalar(len || 1));
  m.scale.set(1, len || 0.001, 1);
}

/** two-bone IK: elbow position for shoulder s, hand h, bending toward pole */
export function solveElbow(s: THREE.Vector3, h: THREE.Vector3, pole: THREE.Vector3, l1 = ARM.upper, l2 = ARM.lower): THREE.Vector3 {
  const dir = new THREE.Vector3().subVectors(h, s);
  const d = Math.min(Math.max(dir.length(), 0.05), l1 + l2 - 1e-4);
  dir.normalize();
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const hgt = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const perp = pole.clone().addScaledVector(dir, -pole.dot(dir));
  if (perp.lengthSq() < 1e-8) perp.set(0, -1, 0).addScaledVector(dir, -dir.y);
  perp.normalize();
  return s.clone().addScaledVector(dir, a).addScaledVector(perp, hgt);
}

const _e = new THREE.Euler();

export class GorillaView {
  group = new THREE.Group();
  head = new THREE.Group();
  torso: THREE.Object3D;
  hands: [THREE.Object3D, THREE.Object3D];
  blasters: [THREE.Group, THREE.Group];
  heat: [THREE.Object3D, THREE.Object3D];
  shadow: THREE.Object3D;
  nameTag: THREE.Sprite | null = null;
  nameText = '';
  infected = false;
  /** set false for the local player's own body in VR (only the arms show) */
  showBody = true;
  look: Look;
  private upper: THREE.Object3D[] = [];
  private lower: THREE.Object3D[] = [];
  private torn: THREE.Object3D[] = [];
  private hat: THREE.Object3D | null = null;
  /** colours the shared batch reads for this gorilla's parts */
  private batch: BatchedView;
  private colors: Record<Role, THREE.Color> = {
    fur: new THREE.Color(), skin: new THREE.Color('#4a3f3b'), eye: new THREE.Color('#f3efe2'), pupil: new THREE.Color('#111'), torn: new THREE.Color('#6a2f2f'),
    body: new THREE.Color('#4b5059'), glow: new THREE.Color('#5fe8ff'), heat0: new THREE.Color('#ff7a2a'), heat1: new THREE.Color('#ff7a2a'), shadow: new THREE.Color('#000'),
  };

  constructor(look: Look) {
    this.look = { ...look };
    this.colors.fur.set(FUR_COLORS[look.fur] || FUR_COLORS.charcoal);
    const at = (o: THREE.Object3D, x: number, y: number, z: number, sx = 1, sy = 1, sz = 1) => { o.position.set(x, y, z); o.scale.set(sx, sy, sz); return o; };
    const parts: THREE.Object3D[] = [];
    const p = (kind: PartKind, parent: THREE.Object3D, role?: Role) => { const o = part(kind, role); parent.add(o); parts.push(o); return o; };
    // head: furry dome, flat face plate, brow, eyes, muzzle
    at(p('skull', this.head), 0, 0, 0, 1, 1.05, 0.95);
    at(p('crest', this.head), 0, 0.14, 0.03, 1, 0.8, 1.3);
    at(p('face', this.head), 0, -0.02, -0.09, 1, 0.95, 0.6);
    at(p('brow', this.head), 0, 0.05, -0.17);
    at(p('muzzle', this.head), 0, -0.08, -0.18, 1.25, 0.8, 0.8);
    for (const s of [-1, 1]) {
      at(p('eye', this.head), s * 0.065, 0.01, -0.205);
      at(p('pupil', this.head), s * 0.065, 0.01, -0.235);
      at(p('pupil', this.head), s * 0.025, -0.06, -0.255, 0.83, 0.83, 0.83);
      at(p('ear', this.head), s * 0.2, 0, 0, 0.5, 1, 1);
    }
    this.group.add(this.head);
    // torso: big chest, hanging below the head
    this.torso = new THREE.Object3D();
    at(p('torso', this.torso), 0, 0, 0, 1.15, 1.1, 0.85);
    at(p('chest', this.torso), 0, 0.02, -0.18 * 0.85, 1.2 * 1.15, 1.1 * 1.1, 0.5 * 0.85);
    for (const [x, y] of [[0.18, 0.1], [-0.15, -0.12]]) {
      const t = at(p('torn', this.torso), x * 1.15, y * 1.1, -0.29 * 0.85); t.rotation.y = Math.PI; t.visible = false; this.torn.push(t);
    }
    this.group.add(this.torso);
    // arms
    for (let i = 0; i < 2; i++) {
      this.upper.push(p('limb', this.group));
      this.lower.push(p('limb', this.group));
    }
    const hand = () => at(p('hand', this.group), 0, 0, 0, 1, 0.75, 1.15);
    this.hands = [hand(), hand()];
    const blaster = (i: number) => {
      const g = new THREE.Group();
      p('bbody', g);
      const barrel = at(p('barrel', g), 0, 0.01, -0.14); barrel.rotation.x = Math.PI / 2;
      at(p('tip', g), 0, 0.01, -0.2);
      const bar = at(p('heat', g, i ? 'heat1' : 'heat0'), 0, 0.045, 0);
      this.group.add(g);
      return [g, bar] as const;
    };
    const b0 = blaster(0), b1 = blaster(1);
    this.blasters = [b0[0], b1[0]];
    this.heat = [b0[1], b1[1]];
    this.shadow = p('shadow', this.group);
    this.shadow.rotation.x = -Math.PI / 2;
    this.batch = { parts, colors: this.colors };
    register(this.batch);
    this.setLook(look);
  }

  setLook(look: Look) {
    this.look = { ...look };
    if (!this.infected) this.colors.fur.set(FUR_COLORS[look.fur] || FUR_COLORS.charcoal);
    if (this.hat) { this.head.remove(this.hat); this.hat = null; }
    this.hat = buildHat(look.hat);
    if (this.hat) { this.hat.position.y = 0.19; this.head.add(this.hat); }
    const b = BLASTER_COLORS[look.blaster] || BLASTER_COLORS.standard;
    this.colors.body.set(b.body);
    this.colors.glow.set(b.glow);
  }

  setInfected(on: boolean) {
    this.infected = on;
    this.colors.fur.set(on ? INFECTED_FUR : FUR_COLORS[this.look.fur] || FUR_COLORS.charcoal);
    this.colors.skin.set(on ? '#5d7048' : '#4a3f3b');
    this.colors.eye.set(on ? '#d4ff4a' : '#f3efe2');
    this.colors.pupil.set(on ? '#ff3b1f' : '#111');
    for (const t of this.torn) t.visible = on;
    for (const b of this.blasters) b.visible = !on;
  }

  /** set heat bars, 0..1 */
  setHeat(i: number, h: number) {
    this.heat[i].scale.z = Math.max(0.02, h);
    this.colors[i ? 'heat1' : 'heat0'].set(h >= 0.99 ? '#ff2020' : '#ff7a2a');
  }

  showName(name: string, muted = false) {
    this.nameText = name;
    if (this.nameTag) { this.group.remove(this.nameTag); (this.nameTag.material as THREE.SpriteMaterial).map?.dispose(); this.nameTag.material.dispose(); this.nameTag = null; }
    if (!name) return;
    const c = document.createElement('canvas'); c.width = 256; c.height = 64;
    const g = c.getContext('2d')!;
    g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(0, 8, 256, 48);
    g.font = 'bold 34px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#fff';
    g.fillText((muted ? '🔇 ' : '') + name.slice(0, 12), 128, 33);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    this.nameTag = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthWrite: false }));
    this.nameTag.scale.set(0.8, 0.2, 1);
    this.group.add(this.nameTag);
  }

  /** world poses: head position and rotation, hand positions; floorY for the blob shadow */
  setPose(head: THREE.Vector3, headQ: THREE.Quaternion, left: THREE.Vector3, right: THREE.Vector3, floorY = NaN) {
    this.head.position.copy(head);
    this.head.quaternion.copy(headQ);
    this.head.visible = this.showBody;
    this.torso.visible = this.showBody;
    _e.setFromQuaternion(headQ, 'YXZ');
    const yaw = _e.y;
    const yq = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    this.torso.position.copy(head).add(new THREE.Vector3(0, -0.45, 0.05).applyQuaternion(yq));
    this.torso.quaternion.copy(yq);
    const hands = [left, right];
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? -1 : 1;
      const sh = head.clone().add(new THREE.Vector3(side * 0.3, -0.3, 0.08).applyQuaternion(yq));
      const pole = new THREE.Vector3(side * 0.6, -0.5, 0.6).applyQuaternion(yq);
      const el = solveElbow(sh, hands[i], pole);
      placeLimb(this.upper[i], sh, el);
      placeLimb(this.lower[i], el, hands[i]);
      this.upper[i].scale.x = this.upper[i].scale.z = 0.085;
      this.lower[i].scale.x = this.lower[i].scale.z = 0.075;
      this.hands[i].position.copy(hands[i]);
      // hand and blaster point along the forearm
      const fwd = new THREE.Vector3().subVectors(hands[i], el).normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, -1), fwd);
      this.hands[i].quaternion.copy(q);
      this.blasters[i].quaternion.copy(q);
      this.blasters[i].position.copy(hands[i]).addScaledVector(fwd, -0.13).add(new THREE.Vector3(0, 0.07, 0).applyQuaternion(q));
    }
    if (this.nameTag) this.nameTag.position.copy(head).y += 0.45;
    if (!Number.isNaN(floorY)) { this.shadow.visible = true; this.shadow.position.set(head.x, floorY + 0.03, head.z); }
    else this.shadow.visible = false;
    const prop = this.hat?.getObjectByName('prop');
    if (prop) prop.rotation.y += 0.3;
  }

  /** aim a blaster along a direction (VR uses the controller ray) */
  aim(i: number, dir: THREE.Vector3) {
    this.blasters[i].quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), dir.clone().normalize());
  }

  dispose() {
    unregister(this.batch);
    this.group.traverse((o: any) => { if (o.geometry) o.geometry.dispose(); });
    this.group.removeFromParent();
  }
}
