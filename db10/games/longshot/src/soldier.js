// A soldier holding a bolt-action rifle, posed in code: the arms reach the rifle with two-bone IK,
// the legs run a gait, the torso bends with the aim, and a hit is placed on the skinned mesh itself.
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _m = new THREE.Matrix4();
const Y = new THREE.Vector3(0, 1, 0);

// where the rifle sits in the soldier's own space (he faces +Z, his right is -X)
export const RIFLE = {
  // the rifle model's barrel runs along +X with the butt at -X; this turns it to face +Z
  turn: new THREE.Quaternion().setFromAxisAngle(Y, -Math.PI / 2),
  aim: new THREE.Vector3(-0.075, 1.405, 0.71), // rifle origin when shouldered
  grip: new THREE.Vector3(-0.03, 0.1, -0.325), // right wrist on the stock, in rifle space (after the turn)
  trigger: new THREE.Vector3(-0.01, 0.02, -0.235), // where the right hand points, so the index finger sits on the trigger
  fore: new THREE.Vector3(0, 0.03, 0.06), // left hand under the handguard
  muzzle: new THREE.Vector3(0, 0.085, 0.62),
  scope: new THREE.Vector3(0, 0.175, -0.18),
};

export const ZONES = { head: 'head', neck: 'head', chest: 'body', spine: 'body', hips: 'body', root: 'body', shoulderL: 'body', shoulderR: 'body' };

// Bone heat gave the hands no weights of their own (they rode on the forearms), so the hands
// couldn't bend at the wrist. Give everything past each wrist to its hand bone, blended over 3 cm.
function fixHandWeights(mesh) {
  const g = mesh.geometry; if (g.userData.handsFixed) return; g.userData.handsFixed = true;
  const sk = mesh.skeleton, idx = n => sk.bones.findIndex(b => b.name === n);
  const pos = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
  const bindPos = i => new THREE.Vector3().setFromMatrixPosition(sk.boneInverses[i].clone().invert());
  const v = new THREE.Vector3();
  for (const s of ['L', 'R']) {
    const fi = idx('forearm' + s), hi = idx('hand' + s); if (fi < 0 || hi < 0) continue;
    const elbow = bindPos(fi), wrist = bindPos(hi), axis = wrist.clone().sub(elbow), len = axis.length(); axis.normalize();
    for (let i = 0; i < pos.count; i++) {
      let fw = 0; for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === fi) fw += sw.getComponent(i, k);
      if (fw < 0.5) continue;
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.bindMatrix);
      const t = v.clone().sub(elbow).dot(axis) - len; // metres past the wrist
      if (t < -0.015) continue;
      const h = Math.min(1, (t + 0.015) / 0.03);
      si.setXYZW(i, hi, fi, 0, 0); sw.setXYZW(i, h, 1 - h, 0, 0);
    }
  }
  si.needsUpdate = sw.needsUpdate = true;
}

function pointBoneAt(bone, target) {
  const p = bone.getWorldPosition(new THREE.Vector3()), boneQ = bone.getWorldQuaternion(new THREE.Quaternion());
  const cur = Y.clone().applyQuaternion(boneQ).normalize(), want = target.clone().sub(p).normalize();
  const parentQ = bone.parent.getWorldQuaternion(new THREE.Quaternion());
  bone.quaternion.copy(parentQ.invert().multiply(new THREE.Quaternion().setFromUnitVectors(cur, want).multiply(boneQ)));
  bone.updateMatrixWorld(true);
}
// The arm bones were placed a little behind the real arms (the hands hang in front of the body):
// move the elbows and wrists into the arms and bind the skeleton again, once per loaded model.
export function prepareSoldier(gltf) {
  if (gltf.userData.prepared) return; gltf.userData.prepared = true;
  gltf.scene.updateMatrixWorld(true);
  let mesh; gltf.scene.traverse(o => { if (o.isSkinnedMesh) mesh = o; });
  const bone = n => mesh.skeleton.bones.find(b => b.name === n);
  for (const [s, k] of [['L', 1], ['R', -1]]) {
    const up = bone('upper_arm' + s), el = bone('forearm' + s), wr = bone('hand' + s);
    const S = up.getWorldPosition(new THREE.Vector3());
    const E = el.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0.012 * k, 0, 0.05));
    const W = wr.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0.008 * k, 0, 0.125));
    pointBoneAt(up, E); el.position.set(0, S.distanceTo(E), 0); el.updateMatrixWorld(true);
    pointBoneAt(el, W); wr.position.set(0, E.distanceTo(W), 0); wr.updateMatrixWorld(true);
  }
  mesh.skeleton.calculateInverses();
  fixHandWeights(mesh);
}

export class Soldier {
  constructor(gltf, rifleScene, { fp = false, tint = null } = {}) {
    this.fp = fp; prepareSoldier(gltf);
    this.root = new THREE.Group();
    this.body = cloneSkinned(gltf.scene); this.root.add(this.body);
    this.bones = {};
    this.body.traverse(o => {
      if (o.isBone) this.bones[o.name] = o;
      if (o.isSkinnedMesh) {
        this.mesh = o; o.frustumCulled = false; o.castShadow = !fp; o.receiveShadow = !fp;
        o.material = o.material.clone();
        if (tint) o.material.color = new THREE.Color(tint);
      }
    });
    this.rest = {}; for (const [n, b] of Object.entries(this.bones)) this.rest[n] = b.quaternion.clone();
    this.hipsY = this.bones.hips.position.y;
    this.len = {
      upper: this.bones.forearmL.position.length(), fore: this.bones.handL.position.length(),
    };
    this.rifle = rifleScene.clone(true);
    this.rifle.traverse(o => { if (o.isMesh) { o.castShadow = !fp; o.receiveShadow = !fp; } });
    this.bolt = [this.rifle.getObjectByName('bolt_action_rifle_7_62_bolt_a'), this.rifle.getObjectByName('bolt_action_rifle_7_62_bolt_b')].filter(Boolean);
    this.boltRest = this.bolt.map(b => b.position.clone());
    this.rifleHolder = new THREE.Group(); this.rifleHolder.add(this.rifle); this.rifle.quaternion.copy(RIFLE.turn);
    this.root.add(this.rifleHolder);
    this.phase = 0; this.dead = 0; this.boltT = 1;
    this.state = { pitch: 0, speed: 0, side: 0, crouch: 0, ads: 0, air: 0, recoil: 0, lean: 0 };
  }

  // world-space helpers ------------------------------------------------------
  worldQuat(o, out) { return o.getWorldQuaternion(out); }
  rotateWorld(bone, axis, angle) { // turn a bone about an axis given in the soldier's own space
    const rootQ = this.root.getWorldQuaternion(_q2);
    const ax = _v.copy(axis).applyQuaternion(rootQ).normalize();
    const parentQ = bone.parent.getWorldQuaternion(new THREE.Quaternion());
    const boneQ = parentQ.clone().multiply(bone.quaternion);
    const turn = _q.setFromAxisAngle(ax, angle);
    bone.quaternion.copy(parentQ.invert().multiply(turn.multiply(boneQ)));
    bone.updateMatrixWorld(true);
  }
  pointBone(bone, target) { // turn a bone so it points at a world position
    const p = bone.getWorldPosition(new THREE.Vector3());
    const boneQ = bone.getWorldQuaternion(new THREE.Quaternion());
    const cur = Y.clone().applyQuaternion(boneQ).normalize();
    const want = target.clone().sub(p).normalize();
    if (want.lengthSq() < 1e-8) return;
    const turn = new THREE.Quaternion().setFromUnitVectors(cur, want);
    const parentQ = bone.parent.getWorldQuaternion(new THREE.Quaternion());
    bone.quaternion.copy(parentQ.invert().multiply(turn.multiply(boneQ)));
    bone.updateMatrixWorld(true);
  }
  ik(upper, fore, hand, target, pole) { // two-bone IK, elbow pushed towards the pole
    const s = upper.getWorldPosition(new THREE.Vector3());
    const a = this.len.upper, b = this.len.fore;
    const toT = target.clone().sub(s); let d = toT.length();
    d = Math.min(Math.max(d, Math.abs(a - b) + 0.01), a + b - 0.002);
    const dir = toT.normalize();
    const cosA = (a * a + d * d - b * b) / (2 * a * d), sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
    const side = pole.clone().sub(s); side.sub(dir.clone().multiplyScalar(side.dot(dir))).normalize();
    const elbow = s.clone().add(dir.clone().multiplyScalar(a * cosA)).add(side.multiplyScalar(a * sinA));
    this.pointBone(upper, elbow);
    this.pointBone(fore, s.clone().add(dir.multiplyScalar(d)));
    return elbow;
  }
  local(v) { return this.root.localToWorld(v.clone()); }

  // the pose -----------------------------------------------------------------
  update(dt, st = this.state) {
    const B = this.bones;
    for (const [n, b] of Object.entries(B)) b.quaternion.copy(this.rest[n]);
    const crouch = st.crouch;
    B.hips.position.y = this.hipsY - crouch * 0.4 - Math.abs(Math.sin(this.phase)) * 0.025 * Math.min(1, st.speed / 4);
    this.root.updateMatrixWorld(true);
    const X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1);

    // legs: a run cycle blended with a crouch
    const sp = Math.min(1, st.speed / 6.5);
    this.phase += dt * (4 + st.speed * 1.25) * (st.speed > 0.2 ? 1 : 0);
    const swing = Math.sin(this.phase) * 0.62 * sp, back = st.side * 0.0;
    const lift = k => Math.max(0, Math.sin(this.phase + k)) * 1.0 * sp;
    // thighs bend forwards about +X (soldier faces +Z, so a forward swing is a negative turn about X)
    // kneeling: left knee up, right knee on the ground
    this.rotateWorld(B.thighL, X, -swing - crouch * 1.45 - back);
    this.rotateWorld(B.shinL, X, lift(Math.PI) * 0.9 + crouch * 1.45);
    this.rotateWorld(B.thighR, X, swing + crouch * 0.12);
    this.rotateWorld(B.shinR, X, lift(0) * 0.9 + crouch * 1.55);
    this.rotateWorld(B.footR, X, crouch * 0.9);

    // torso: lean into the aim, bend with the pitch
    const pitch = st.pitch;
    this.rotateWorld(B.spine, X, -pitch * 0.35 + 0.08 + crouch * 0.15);
    this.rotateWorld(B.chest, X, -pitch * 0.4 + 0.02);
    this.rotateWorld(B.spine, new THREE.Vector3(0, 1, 0), 0.22); // turn the shoulders into the rifle
    this.rotateWorld(B.neck, X, -pitch * 0.25 - 0.08);
    this.rotateWorld(B.head, new THREE.Vector3(0, 0, 1), 0.12); // cheek on the stock
    this.rotateWorld(B.head, new THREE.Vector3(0, 1, 0), -0.18);

    // the rifle: shouldered, turned with the pitch about the chest
    const pivot = new THREE.Vector3(0, 1.36 - crouch * 0.42, 0);
    const aimPos = RIFLE.aim.clone(); aimPos.y -= crouch * 0.42;
    const pq = new THREE.Quaternion().setFromAxisAngle(X, -pitch);
    const pos = aimPos.sub(pivot).applyQuaternion(pq).add(pivot);
    pos.z -= st.recoil * 0.06;
    if (!this.fp && this.dead === 0 && st.speed > 3 && st.ads < 0.5) { // carried lower while running
      pos.y -= 0.12; pos.x -= 0.02;
    }
    this.rifleHolder.position.copy(pos);
    this.rifleHolder.quaternion.copy(pq);
    if (st.recoil) this.rifleHolder.rotateX(-st.recoil * 0.12);
    this.rifleHolder.updateMatrixWorld(true);
    // bolt: pull back and push home while cycling
    if (this.bolt.length) {
      const t = this.boltT < 1 ? Math.sin(Math.min(1, this.boltT) * Math.PI) : 0;
      this.bolt.forEach((b, i) => b.position.set(this.boltRest[i].x - t * 0.09, this.boltRest[i].y, this.boltRest[i].z));
    }

    // arms to the rifle
    const toW = p => this.rifle.localToWorld(p.clone().applyQuaternion(RIFLE.turn.clone().invert()));
    const grip = toW(RIFLE.grip), fore = toW(RIFLE.fore);
    const poleR = this.local(new THREE.Vector3(-0.6, 0.9 - crouch * 0.4, -0.1));
    const poleL = this.local(new THREE.Vector3(0.4, 0.7 - crouch * 0.4, 0.3));
    this.ik(B.upper_armR, B.forearmR, B.handR, grip, poleR);
    this.ik(B.upper_armL, B.forearmL, B.handL, fore, poleL);
    // hands along the rifle
    this.pointBone(B.handR, toW(RIFLE.trigger));
    this.pointBone(B.handL, toW(RIFLE.fore.clone().add(new THREE.Vector3(0.0, -0.06, 0.1))));

    if (this.dead > 0) this.deathPose(dt);
  }
  deathPose(dt) {
    this.dead = Math.min(1, this.dead + dt * 1.8);
    const t = 1 - Math.pow(1 - this.dead, 3);
    this.body.rotation.x = -t * 1.45 * this.fallDir;
    this.body.position.y = Math.sin(t * Math.PI) * 0.05;
    this.body.position.z = -t * 0.6 * this.fallDir;
  }
  die(dir = 1) { this.dead = 0.001; this.fallDir = dir; }
  revive() { this.dead = 0; this.body.rotation.set(0, 0, 0); this.body.position.set(0, 0, 0); }

  // world positions the game needs
  headPos(out = new THREE.Vector3()) { return this.bones.head.localToWorld(out.set(0, 0.1, 0.03)); }
  chestPos(out = new THREE.Vector3()) { return this.bones.chest.localToWorld(out.set(0, 0.1, 0)); }
  muzzlePos(out = new THREE.Vector3()) { return this.rifle.localToWorld(out.copy(RIFLE.muzzle).applyQuaternion(RIFLE.turn.clone().invert())); }
  scopePos(out = new THREE.Vector3()) { return this.rifle.localToWorld(out.copy(RIFLE.scope).applyQuaternion(RIFLE.turn.clone().invert())); }

  // hit test against the posed mesh: which part of the body was hit
  raycast(ray, far) {
    const rc = new THREE.Raycaster(ray.origin, ray.direction, 0, far);
    this.mesh.computeBoundingSphere(); this.mesh.computeBoundingBox?.();
    const hits = rc.intersectObject(this.mesh, false);
    if (!hits.length) return null;
    const h = hits[0], g = this.mesh.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight;
    const score = {};
    for (const vi of [h.face.a, h.face.b, h.face.c]) for (let k = 0; k < 4; k++) {
      const w = sw.getComponent(vi, k); if (!w) continue;
      const name = this.mesh.skeleton.bones[si.getComponent(vi, k)].name; score[name] = (score[name] || 0) + w;
    }
    const bone = Object.entries(score).sort((a, b) => b[1] - a[1])[0][0];
    // the head is small: count a hit above the neck as a headshot even where weights blend
    const neckY = this.bones.neck.getWorldPosition(_v2).y;
    const zone = ZONES[bone] === 'head' || h.point.y > neckY + 0.04 ? 'head' : ZONES[bone] || 'limb';
    return { point: h.point, distance: h.distance, zone, bone };
  }
}
