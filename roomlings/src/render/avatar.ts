import * as THREE from 'three';
import { model } from '../assets';

const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _y = new THREE.Vector3(0, 1, 0), _f = new THREE.Vector3(0, 0, -1), _e = new THREE.Euler();

/** a little astronaut: your real head and hands move it */
export class Avatar {
  group = new THREE.Group();
  head = new THREE.Group();
  /** the tip of each grapple gun, in world space */
  muzzle: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(), new THREE.Vector3()];
  private body = new THREE.Group();
  private hands = [new THREE.Group(), new THREE.Group()];
  private guns = [new THREE.Group(), new THREE.Group()];
  private arms: THREE.Mesh[] = [];
  private yaw = 0;
  private label: THREE.Sprite | null = null;
  private name = '';

  constructor(public hue: number, private own: boolean) {
    this.group.add(this.head, this.body, ...this.hands, ...this.guns);
    const tint = new THREE.Color().setHSL(hue / 360, 0.62, 0.72);
    const armMat = new THREE.MeshStandardMaterial({ color: tint, roughness: 0.8 });
    for (let i = 0; i < 2; i++) {
      const a = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 1, 10), armMat);
      a.visible = !own; this.arms.push(a); this.group.add(a);
    }
    Promise.all([model('astro'), model('gun')]).then(([astro, gun]) => {
      const part = (n: string, to: THREE.Group, s = 1) => {
        const src = astro.getObjectByName(n);
        if (!src) return;
        const o = new THREE.Group(); o.add(src.clone(true)); // wrapped: compressed models carry their own scale
        o.scale.setScalar(s);
        if (n.startsWith('hand')) o.rotation.set(Math.PI / 2, 0, 0); // fingers forward, round the grip
        o.traverse((m: any) => { if (m.isMesh) { m.material = m.material.clone(); m.material.color.copy(tint); m.frustumCulled = false; } });
        to.add(o);
      };
      if (!own) { part('head', this.head); part('body', this.body); }
      part('handL', this.hands[0], 0.75); part('handR', this.hands[1], 0.75);
      for (const g of this.guns) { const o = new THREE.Group(); o.add(gun.clone(true)); o.scale.setScalar(0.5); o.position.set(0, -0.09, -0.12); o.traverse((m: any) => { m.frustumCulled = false; }); g.add(o); }
    }).catch(e => console.error('avatar', e));
  }

  setName(n: string) {
    if (n === this.name || this.own) return;
    this.name = n;
    if (this.label) { this.group.remove(this.label); this.label.material.map?.dispose(); this.label.material.dispose(); }
    const c = document.createElement('canvas'); c.width = 256; c.height = 64;
    const g = c.getContext('2d')!;
    g.font = '800 38px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.lineWidth = 8; g.strokeStyle = 'rgba(30,25,40,.85)'; g.strokeText(n, 128, 32); g.fillStyle = '#fff'; g.fillText(n, 128, 32);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    this.label = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false }));
    this.label.scale.set(1, 0.25, 1);
    this.group.add(this.label);
  }

  /** everything in world space; size is 1 for a tiny player and bigger for someone at full size */
  pose(head: THREE.Vector3, hq: THREE.Quaternion, hands: THREE.Vector3[], aims: THREE.Vector3[], size = 1) {
    const set = (g: THREE.Object3D, p: THREE.Vector3) => { g.position.copy(p); g.scale.setScalar(size); };
    set(this.head, head); this.head.quaternion.copy(hq);
    _e.setFromQuaternion(hq, 'YXZ');
    let d = _e.y - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
    this.yaw += Math.abs(d) > 0.5 ? d * 0.15 : d * 0.03; // the body turns after the head
    _v.copy(head); _v.y -= 0.3 * size;
    set(this.body, _v); this.body.quaternion.setFromAxisAngle(_y, this.yaw);
    for (let i = 0; i < 2; i++) {
      set(this.hands[i], hands[i]); set(this.guns[i], hands[i]);
      _q.setFromUnitVectors(_f, aims[i]);
      // keep the gun upright: aim by yaw and pitch only
      _e.set(Math.asin(THREE.MathUtils.clamp(aims[i].y, -1, 1)), Math.atan2(-aims[i].x, -aims[i].z), 0, 'YXZ');
      this.guns[i].quaternion.setFromEuler(_e); this.hands[i].quaternion.copy(this.guns[i].quaternion);
      this.muzzle[i].set(0, 0.03, -0.24).multiplyScalar(size).applyQuaternion(this.guns[i].quaternion).add(hands[i]);
      if (this.arms[i].visible) {
        const sh = _v.set(i ? 0.22 : -0.22, -0.42, 0).multiplyScalar(size).applyAxisAngle(_y, this.yaw).add(head).clone();
        const to = hands[i].clone().sub(sh), len = to.length();
        this.arms[i].position.copy(sh).addScaledVector(to, 0.5);
        this.arms[i].scale.set(size, Math.max(0.01, len), size);
        this.arms[i].quaternion.setFromUnitVectors(_y, to.divideScalar(len || 1));
      }
    }
    if (this.label) { this.label.position.copy(head); this.label.position.y += 0.6 * size; this.label.scale.set(size, 0.25 * size, 1); }
  }
  dispose() { this.group.removeFromParent(); }
}
