import * as THREE from 'three';

interface Bit { pos: THREE.Vector3; vel: THREE.Vector3; life: number; max: number; size: number; grav: number }

/** pooled bolts, sparks, green goo and smoke */
export class BlasterFx {
  group = new THREE.Group();
  private bolts: { mesh: THREE.Mesh; life: number }[] = [];
  private goo: THREE.InstancedMesh; private gooBits: Bit[] = [];
  private smoke: THREE.InstancedMesh; private smokeBits: Bit[] = [];
  private spark: THREE.InstancedMesh; private sparkBits: Bit[] = [];
  private m = new THREE.Matrix4();

  constructor() {
    const boltGeo = new THREE.CylinderGeometry(0.02, 0.02, 1, 5); boltGeo.rotateX(Math.PI / 2); boltGeo.translate(0, 0, -0.5);
    for (let i = 0; i < 24; i++) {
      const mesh = new THREE.Mesh(boltGeo, new THREE.MeshBasicMaterial({ color: '#5fe8ff', transparent: true, depthWrite: false }));
      mesh.visible = false; this.group.add(mesh); this.bolts.push({ mesh, life: 0 });
    }
    const mk = (geo: THREE.BufferGeometry, mat: THREE.Material, n: number) => { const im = new THREE.InstancedMesh(geo, mat, n); im.count = 0; im.frustumCulled = false; this.group.add(im); return im; };
    this.goo = mk(new THREE.IcosahedronGeometry(0.12, 0), new THREE.MeshLambertMaterial({ color: '#7dff4a', emissive: '#1f5a10' }), 200);
    this.smoke = mk(new THREE.IcosahedronGeometry(0.3, 0), new THREE.MeshLambertMaterial({ color: '#6b6f66', transparent: true, opacity: 0.55, depthWrite: false }), 80);
    this.spark = mk(new THREE.OctahedronGeometry(0.04, 0), new THREE.MeshBasicMaterial({ color: '#fff3a0' }), 120);
  }

  bolt(from: THREE.Vector3, to: THREE.Vector3, color: string) {
    const b = this.bolts.find(x => x.life <= 0) || this.bolts[0];
    b.life = 0.09;
    b.mesh.visible = true;
    b.mesh.position.copy(from);
    b.mesh.lookAt(to);
    b.mesh.scale.set(1, 1, from.distanceTo(to));
    (b.mesh.material as THREE.MeshBasicMaterial).color.set(color);
  }

  hit(at: THREE.Vector3) {
    for (let i = 0; i < 8; i++) this.push(this.sparkBits, 120, at, new THREE.Vector3().randomDirection().multiplyScalar(2 + Math.random() * 3), 0.25, 1, 4);
  }

  burst(at: THREE.Vector3, big = false) {
    const n = big ? 40 : 22;
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(2 + Math.random() * 4); v.y = Math.abs(v.y) + 1.5;
      this.push(this.gooBits, 200, at, v, 0.9 + Math.random() * 0.5, 0.6 + Math.random() * 0.8, 9.8);
    }
    for (let i = 0; i < (big ? 10 : 6); i++) this.push(this.smokeBits, 80, at, new THREE.Vector3((Math.random() - 0.5) * 1.2, 0.6 + Math.random(), (Math.random() - 0.5) * 1.2), 1.4, 1 + Math.random(), -0.3);
  }

  private push(list: Bit[], cap: number, at: THREE.Vector3, vel: THREE.Vector3, life: number, size: number, grav: number) {
    if (list.length >= cap) list.shift();
    list.push({ pos: at.clone(), vel, life, max: life, size, grav });
  }

  private run(im: THREE.InstancedMesh, list: Bit[], dt: number, grow: boolean) {
    for (let i = list.length - 1; i >= 0; i--) {
      const b = list[i];
      b.life -= dt;
      if (b.life <= 0) { list.splice(i, 1); continue; }
      b.vel.y -= b.grav * dt;
      b.pos.addScaledVector(b.vel, dt);
      if (b.pos.y < 0.05 && b.grav > 0) { b.pos.y = 0.05; b.vel.multiplyScalar(0.3); }
    }
    list.forEach((b, i) => {
      const k = b.life / b.max;
      const s = b.size * (grow ? 1.5 - k : Math.min(1, k * 3));
      this.m.makeScale(s, s, s).setPosition(b.pos);
      im.setMatrixAt(i, this.m);
    });
    im.count = list.length;
    im.instanceMatrix.needsUpdate = true;
  }

  update(dt: number) {
    for (const b of this.bolts) if (b.life > 0) { b.life -= dt; if (b.life <= 0) b.mesh.visible = false; else (b.mesh.material as THREE.MeshBasicMaterial).opacity = b.life / 0.09; }
    this.run(this.goo, this.gooBits, dt, false);
    this.run(this.smoke, this.smokeBits, dt, true);
    this.run(this.spark, this.sparkBits, dt, false);
  }
}
