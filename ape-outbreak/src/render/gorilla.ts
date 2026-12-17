import * as THREE from 'three';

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
export const HATS = ['none', 'cap', 'beanie', 'tophat', 'crown', 'cowboy', 'hardhat', 'party', 'headphones', 'halo', 'viking', 'chef', 'propeller'];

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
    default: return null;
  }
  return g;
}

/** a cylinder from a to b */
function placeLimb(m: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3) {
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
  torso: THREE.Mesh;
  hands: [THREE.Mesh, THREE.Mesh];
  blasters: [THREE.Group, THREE.Group];
  heat: [THREE.Mesh, THREE.Mesh];
  shadow: THREE.Mesh;
  nameTag: THREE.Sprite | null = null;
  nameText = '';
  infected = false;
  /** set false for the local player's own body in VR (only the arms show) */
  showBody = true;
  look: Look;
  private upper: THREE.Mesh[] = [];
  private lower: THREE.Mesh[] = [];
  private furMat: THREE.MeshLambertMaterial;
  private skinMat = mat('#4a3f3b');
  private eyeMat = new THREE.MeshBasicMaterial({ color: '#f3efe2' });
  private pupilMat = new THREE.MeshBasicMaterial({ color: '#111' });
  private torn: THREE.Mesh[] = [];
  private hat: THREE.Object3D | null = null;
  private blasterBody = mat('#4b5059');
  private blasterGlow = new THREE.MeshBasicMaterial({ color: '#5fe8ff' });

  constructor(look: Look) {
    this.look = { ...look };
    this.furMat = mat(FUR_COLORS[look.fur] || FUR_COLORS.charcoal);
    const fur = this.furMat;
    // head: furry dome, flat face plate, brow, eyes, muzzle
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 10), fur); skull.scale.set(1, 1.05, 0.95); this.head.add(skull);
    const crest = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 6), fur); crest.position.set(0, 0.14, 0.03); crest.scale.set(1, 0.8, 1.3); this.head.add(crest);
    const face = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 8), this.skinMat); face.position.set(0, -0.02, -0.09); face.scale.set(1, 0.95, 0.6); this.head.add(face);
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.05, 0.08), this.skinMat); brow.position.set(0, 0.05, -0.17); this.head.add(brow);
    const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 6), this.skinMat); muzzle.position.set(0, -0.08, -0.18); muzzle.scale.set(1.25, 0.8, 0.8); this.head.add(muzzle);
    for (const s of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), this.eyeMat); eye.position.set(s * 0.065, 0.01, -0.205); this.head.add(eye);
      const pup = new THREE.Mesh(new THREE.SphereGeometry(0.018, 6, 4), this.pupilMat); pup.position.set(s * 0.065, 0.01, -0.235); this.head.add(pup);
      const nost = new THREE.Mesh(new THREE.SphereGeometry(0.015, 6, 4), this.pupilMat); nost.position.set(s * 0.025, -0.06, -0.255); this.head.add(nost);
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), this.skinMat); ear.position.set(s * 0.2, 0, 0); ear.scale.set(0.5, 1, 1); this.head.add(ear);
    }
    this.group.add(this.head);
    // torso: big chest, hanging below the head
    this.torso = new THREE.Mesh(new THREE.SphereGeometry(0.3, 14, 10), fur);
    this.torso.scale.set(1.15, 1.1, 0.85);
    const chest = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 8), this.skinMat); chest.position.set(0, 0.02, -0.18); chest.scale.set(1.2, 1.1, 0.5); this.torso.add(chest);
    for (const [x, y] of [[0.18, 0.1], [-0.15, -0.12]]) {
      const t = new THREE.Mesh(new THREE.CircleGeometry(0.06, 6), mat('#6a2f2f')); t.position.set(x, y, -0.29); t.rotation.y = Math.PI; t.visible = false; this.torso.add(t); this.torn.push(t);
    }
    this.group.add(this.torso);
    // arms
    const limb = new THREE.CylinderGeometry(1, 1, 1, 8);
    for (let i = 0; i < 2; i++) {
      const u = new THREE.Mesh(limb, fur); u.scale.set(0.085, 1, 0.085); this.upper.push(u); this.group.add(u);
      const l = new THREE.Mesh(limb, fur); this.lower.push(l); this.group.add(l);
    }
    const hand = () => { const h = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), this.skinMat); h.scale.set(1, 0.75, 1.15); return h; };
    this.hands = [hand(), hand()];
    this.group.add(this.hands[0], this.hands[1]);
    const blaster = () => {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.07, 0.2), this.blasterBody); g.add(body);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.12, 8), this.blasterBody); barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.01, -0.14); g.add(barrel);
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), this.blasterGlow); tip.position.set(0, 0.01, -0.2); g.add(tip);
      return g;
    };
    this.blasters = [blaster(), blaster()];
    this.heat = [null as any, null as any];
    for (let i = 0; i < 2; i++) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.012, 0.16), new THREE.MeshBasicMaterial({ color: '#ff7a2a' }));
      bar.position.set(0, 0.045, 0);
      this.blasters[i].add(bar);
      this.heat[i] = bar;
      this.group.add(this.blasters[i]);
    }
    this.shadow = new THREE.Mesh(new THREE.CircleGeometry(0.45, 16), new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.35, depthWrite: false }));
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.renderOrder = 1;
    this.group.add(this.shadow);
    this.setLook(look);
  }

  setLook(look: Look) {
    this.look = { ...look };
    if (!this.infected) this.furMat.color.set(FUR_COLORS[look.fur] || FUR_COLORS.charcoal);
    if (this.hat) { this.head.remove(this.hat); this.hat = null; }
    this.hat = buildHat(look.hat);
    if (this.hat) { this.hat.position.y = 0.19; this.head.add(this.hat); }
    const b = BLASTER_COLORS[look.blaster] || BLASTER_COLORS.standard;
    this.blasterBody.color.set(b.body);
    this.blasterGlow.color.set(b.glow);
  }

  setInfected(on: boolean) {
    this.infected = on;
    this.furMat.color.set(on ? INFECTED_FUR : FUR_COLORS[this.look.fur] || FUR_COLORS.charcoal);
    this.skinMat.color.set(on ? '#5d7048' : '#4a3f3b');
    this.eyeMat.color.set(on ? '#d4ff4a' : '#f3efe2');
    this.pupilMat.color.set(on ? '#ff3b1f' : '#111');
    for (const t of this.torn) t.visible = on;
    for (const b of this.blasters) b.visible = !on;
  }

  /** set heat bars, 0..1 */
  setHeat(i: number, h: number) {
    this.heat[i].scale.z = Math.max(0.02, h);
    (this.heat[i].material as THREE.MeshBasicMaterial).color.set(h >= 0.99 ? '#ff2020' : '#ff7a2a');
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
    this.group.traverse((o: any) => { if (o.geometry) o.geometry.dispose(); });
    this.group.removeFromParent();
  }
}
