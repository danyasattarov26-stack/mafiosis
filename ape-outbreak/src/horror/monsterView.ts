import * as THREE from 'three';
import type { MonsterKind } from './levels';

export interface MonsterPose { id: number; kind: MonsterKind; pos: THREE.Vector3; yaw: number; state: string }

const lam = (c: string, e?: string) => new THREE.MeshLambertMaterial({ color: c, emissive: e || '#000000' });
const glow = (c: string) => new THREE.MeshBasicMaterial({ color: c, toneMapped: false, fog: false });
function part(geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, parent?: THREE.Object3D) {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); parent?.add(m); return m;
}

/** the Stretcher: a very tall, thin, pale ape, arms to the floor, no face but two pinprick eyes */
function stretcher(): THREE.Group {
  const g = new THREE.Group(), skin = lam('#c9c3b8'), dark = lam('#2a2624');
  const body = new THREE.Group(); g.add(body); body.name = 'body';
  part(new THREE.CylinderGeometry(0.16, 0.12, 1.5, 8), skin, 0, 2.0, 0, body);
  part(new THREE.CylinderGeometry(0.07, 0.06, 1.3, 6), skin, -0.12, 0.65, 0, body);
  part(new THREE.CylinderGeometry(0.07, 0.06, 1.3, 6), skin, 0.12, 0.65, 0, body);
  const head = part(new THREE.SphereGeometry(0.2, 12, 10), skin, 0, 2.95, 0.02, body); head.scale.set(0.9, 1.35, 0.9);
  for (const s of [-1, 1]) {
    part(new THREE.SphereGeometry(0.018, 6, 4), glow('#ff2a1a'), s * 0.06, 2.98, 0.17, body);
    const arm = part(new THREE.CylinderGeometry(0.05, 0.04, 2.4, 6), skin, s * 0.32, 1.65, 0.1, body);
    arm.rotation.z = s * 0.12; arm.name = 'arm';
    part(new THREE.BoxGeometry(0.16, 0.06, 0.3), dark, s * 0.46, 0.45, 0.18, body); // long fingers
  }
  return g;
}

/** the Still One: a porcelain mannequin ape with a cracked mask */
function still(face: THREE.Texture): THREE.Group {
  const g = new THREE.Group(), white = new THREE.MeshPhongMaterial({ color: '#e8e2d6', shininess: 80, specular: '#ffffff' });
  const body = new THREE.Group(); g.add(body); body.name = 'body';
  part(new THREE.SphereGeometry(0.42, 14, 10), white, 0, 1.15, 0, body).scale.set(1, 1.2, 0.8);
  for (const s of [-1, 1]) {
    part(new THREE.CylinderGeometry(0.1, 0.08, 1.0, 8), white, s * 0.5, 0.8, 0.15, body).rotation.x = -0.3;
    part(new THREE.CylinderGeometry(0.11, 0.09, 0.7, 8), white, s * 0.2, 0.35, 0, body);
  }
  const head = part(new THREE.SphereGeometry(0.3, 16, 12), white, 0, 1.75, 0.05, body);
  const mask = new THREE.Mesh(new THREE.CircleGeometry(0.26, 20), new THREE.MeshBasicMaterial({ map: face, transparent: true }));
  mask.position.set(0, 1.76, 0.33); body.add(mask);
  void head;
  return g;
}

/** a Gulper: a hunched dark crawler with a glowing lure and mouth */
function gulper(): THREE.Group {
  const g = new THREE.Group(), skin = lam('#1c2228');
  const body = new THREE.Group(); g.add(body); body.name = 'body';
  part(new THREE.SphereGeometry(0.5, 14, 10), skin, 0, 0.7, 0, body).scale.set(0.9, 0.8, 1.4);
  part(new THREE.SphereGeometry(0.32, 12, 8), glow('#3affd0'), 0, 0.72, 0.55, body).scale.set(1, 0.35, 0.4);
  const stalk = part(new THREE.CylinderGeometry(0.015, 0.015, 0.7, 4), skin, 0, 1.3, 0.4, body); stalk.rotation.x = 0.6;
  part(new THREE.SphereGeometry(0.07, 8, 6), glow('#aaffee'), 0, 1.6, 0.65, body);
  for (const s of [-1, 1]) for (const z of [-0.4, 0.4]) { const l = part(new THREE.CylinderGeometry(0.05, 0.03, 0.8, 5), skin, s * 0.5, 0.35, z, body); l.rotation.z = s * 0.6; }
  return g;
}

/** the Leviathan: a 300 m eel-whale of glowing spots and one enormous eye */
export class Leviathan {
  group = new THREE.Group();
  segs: THREE.InstancedMesh;
  spots: THREE.InstancedMesh;
  eye: THREE.Group;
  lid: THREE.Mesh;
  trail: THREE.Vector3[] = [];
  /** 0 closed .. 1 wide open */
  open = 0.2;
  static N = 60;
  private m = new THREE.Matrix4();
  constructor() {
    const N = Leviathan.N;
    this.segs = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 14, 10), lam('#3a4c58', '#0a1c26'), N);
    this.spots = new THREE.InstancedMesh(new THREE.SphereGeometry(0.9, 6, 4), glow('#5af0ff'), N * 4);
    this.segs.frustumCulled = this.spots.frustumCulled = false;
    this.group.add(this.segs, this.spots);
    this.eye = new THREE.Group();
    const ball = part(new THREE.SphereGeometry(4.2, 24, 18), new THREE.MeshBasicMaterial({ color: '#d8d0a0', fog: false }));
    const iris = part(new THREE.CircleGeometry(2.6, 32), glow('#ffb000'), 0, 0, 4.15);
    const pupil = part(new THREE.PlaneGeometry(0.7, 4.4), new THREE.MeshBasicMaterial({ color: '#000', fog: false }), 0, 0, 4.2);
    this.lid = part(new THREE.SphereGeometry(4.45, 24, 18, 0, Math.PI * 2, 0, Math.PI / 2), lam('#121a22'));
    this.eye.add(ball, iris, pupil, this.lid);
    this.group.add(this.eye);
  }
  /** head position and heading; the body trails behind along where the head has been */
  update(head: THREE.Vector3, t: number) {
    const last = this.trail[0];
    if (!last || last.distanceTo(head) > 4.5) this.trail.unshift(head.clone());
    if (this.trail.length > Leviathan.N) this.trail.length = Leviathan.N;
    const N = Leviathan.N;
    for (let i = 0; i < N; i++) {
      const p = this.trail[Math.min(i, this.trail.length - 1)] || head;
      const r = i < 6 ? 6 + i * 0.6 : Math.max(1.2, 9.5 * (1 - i / N));
      const wob = Math.sin(t * 0.8 - i * 0.35) * 1.5;
      this.m.makeScale(r, r * 0.85, r).setPosition(p.x, p.y + wob, p.z);
      this.segs.setMatrixAt(i, this.m);
      for (let k = 0; k < 4; k++) {
        const a = k * 1.57 + i * 0.7;
        // glowing spots sit on the skin, so you see them in the dark before the body
        const dx = Math.cos(a), dy = Math.sin(a) * 0.85, dz = Math.sin(a * 1.3) * 0.6, l = Math.hypot(dx, dy, dz) || 1, sz = 1 + (i % 3) * 0.4;
        this.m.makeScale(sz, sz, sz).setPosition(p.x + (dx / l) * r * 0.98, p.y + wob + (dy / l) * r * 0.85, p.z + (dz / l) * r * 0.98);
        this.spots.setMatrixAt(i * 4 + k, this.m);
      }
    }
    this.segs.instanceMatrix.needsUpdate = this.spots.instanceMatrix.needsUpdate = true;
    const p0 = this.trail[0] || head, p1 = this.trail[1] || head.clone().add(new THREE.Vector3(-1, 0, 0));
    const fwd = p0.clone().sub(p1).normalize();
    this.eye.position.copy(p0).addScaledVector(fwd, 3).add(new THREE.Vector3(0, 2.5, 0)).addScaledVector(new THREE.Vector3(-fwd.z, 0, fwd.x), 5.2);
    this.eye.lookAt(this.eye.position.clone().add(new THREE.Vector3(-fwd.z, 0, fwd.x)));
    this.lid.rotation.x = -Math.PI / 2 + (1 - this.open) * Math.PI * 0.95 - 0.1;
  }
}

/** the Colossus: a 40 m rotten giant ape */
function colossus(): THREE.Group {
  // fog-free, so it stands as a dark shape against the red haze however far away it is
  const g = new THREE.Group(), skin = lam('#1a1212', '#000000'), bone = lam('#5a5048');
  skin.fog = bone.fog = false;
  const body = new THREE.Group(); g.add(body); body.name = 'body';
  part(new THREE.SphereGeometry(7, 16, 12), skin, 0, 24, 0, body).scale.set(1.2, 1.4, 0.9);
  part(new THREE.SphereGeometry(4.2, 16, 12), skin, 0, 35, 3, body);
  for (const s of [-1, 1]) {
    part(new THREE.SphereGeometry(0.7, 10, 8), glow('#ff3a10'), s * 1.6, 36, 6.8, body);
    const leg = part(new THREE.CylinderGeometry(2.2, 1.8, 16, 10), skin, s * 4, 8, 0, body); leg.name = s < 0 ? 'legL' : 'legR';
    const arm = part(new THREE.CylinderGeometry(1.8, 1.4, 26, 10), skin, s * 10, 18, 2, body); arm.rotation.z = s * 0.25; arm.name = s < 0 ? 'armL' : 'armR';
    for (let r = 0; r < 4; r++) part(new THREE.BoxGeometry(0.6, 0.6, 6), bone, s * 3.5, 21 + r * 2.2, 5.5, body); // ribs showing
  }
  body.scale.setScalar(1.4);
  return g;
}

/** a scary face for jumpscares and the hospital's mask */
export function faceTexture(kind: MonsterKind): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d')!;
  const bg = kind === 'still' ? '#e8e2d6' : kind === 'leviathan' ? '#05121a' : kind === 'gulper' ? '#0a1418' : '#c9c3b8';
  g.fillStyle = bg; g.beginPath(); g.arc(256, 256, 250, 0, 7); g.fill();
  if (kind === 'leviathan') {
    g.fillStyle = '#d8d0a0'; g.beginPath(); g.arc(256, 256, 230, 0, 7); g.fill();
    g.fillStyle = '#ffb000'; g.beginPath(); g.arc(256, 256, 150, 0, 7); g.fill();
    g.fillStyle = '#000'; g.beginPath(); g.ellipse(256, 256, 30, 140, 0, 0, 7); g.fill();
  } else {
    // hollow eyes and a too-wide mouth
    g.fillStyle = '#000';
    for (const x of [170, 342]) { g.beginPath(); g.ellipse(x, 210, 52, 70, 0, 0, 7); g.fill(); }
    g.beginPath(); g.ellipse(256, 390, 150, 60, 0, 0, 7); g.fill();
    g.fillStyle = kind === 'gulper' ? '#3affd0' : '#ff2a1a';
    for (const x of [170, 342]) { g.beginPath(); g.arc(x, 220, 9, 0, 7); g.fill(); }
    g.fillStyle = '#e8e0c8';
    for (let i = 0; i < 12; i++) { const x = 120 + i * 24; g.beginPath(); g.moveTo(x, 345); g.lineTo(x + 12, 385 + (i % 2) * 18); g.lineTo(x + 24, 345); g.fill(); }
    // cracks
    g.strokeStyle = '#3a3028'; g.lineWidth = 4;
    g.beginPath(); g.moveTo(260, 10); g.lineTo(240, 90); g.lineTo(275, 140); g.lineTo(250, 180); g.stroke();
    g.beginPath(); g.moveTo(420, 120); g.lineTo(380, 160); g.lineTo(395, 210); g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** draws whatever monsters the level state says exist */
export class MonsterView {
  group = new THREE.Group();
  leviathan: Leviathan | null = null;
  private meshes = new Map<number, THREE.Group>();
  private stillFace = faceTexture('still');
  ceilingY = 999;

  sync(list: MonsterPose[], t: number) {
    const seen = new Set<number>();
    for (const m of list) {
      seen.add(m.id);
      if (m.kind === 'leviathan') {
        if (!this.leviathan) { this.leviathan = new Leviathan(); this.group.add(this.leviathan.group); }
        this.leviathan.update(m.pos, t);
        continue;
      }
      let g = this.meshes.get(m.id);
      if (!g) {
        g = m.kind === 'stretcher' ? stretcher() : m.kind === 'still' ? still(this.stillFace) : m.kind === 'gulper' ? gulper() : colossus();
        this.meshes.set(m.id, g); this.group.add(g);
      }
      g.position.copy(m.pos);
      g.rotation.y = m.yaw;
      const body = g.getObjectByName('body')!;
      if (m.kind === 'stretcher') {
        // patrolling, it hangs upside down from the ceiling; hunting, it drops to the floor
        const up = m.state === 'patrol' && this.ceilingY < 50;
        body.rotation.z = up ? Math.PI : 0;
        body.position.y = up ? this.ceilingY - m.pos.y : 0;
        body.position.x = up ? 0 : 0;
        body.rotation.x = m.state === 'chase' ? 0.35 : 0;
      } else if (m.kind === 'colossus') {
        const s = Math.sin(t * 1.2);
        g.getObjectByName('legL')!.rotation.x = s * 0.3; g.getObjectByName('legR')!.rotation.x = -s * 0.3;
      } else if (m.kind === 'gulper') {
        body.position.y = Math.abs(Math.sin(t * 6)) * 0.08;
      }
      body.visible = m.state !== 'hidden';
    }
    for (const [id, g] of this.meshes) if (!seen.has(id)) { g.removeFromParent(); this.meshes.delete(id); }
    if (this.leviathan && !list.some(m => m.kind === 'leviathan')) { this.leviathan.group.removeFromParent(); this.leviathan = null; }
  }
}
