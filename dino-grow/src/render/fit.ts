/*
  Fitting a downloaded model into the game: drop stray bits that some exports carry
  (light spheres, detached eyes far away), then measure it as it really stands,
  with its skin applied, so it can be sized to one body length and put on the ground.
*/
import * as THREE from 'three';

const b2 = new THREE.Box3(), v = new THREE.Vector3();

/** the box of one mesh as drawn (skinned meshes posed by their bones) */
function meshBox(o: THREE.Mesh, out: THREE.Box3) {
  out.makeEmpty();
  const pos = o.geometry.getAttribute('position'); if (!pos) return out;
  const sk = (o as THREE.SkinnedMesh).isSkinnedMesh ? (o as THREE.SkinnedMesh) : null;
  if (sk) sk.skeleton.update(); // bone matrices are otherwise only refreshed when drawn
  const step = Math.max(1, Math.floor(pos.count / 4000));
  for (let i = 0; i < pos.count; i += step) {
    v.fromBufferAttribute(pos, i);
    if (sk) sk.applyBoneTransform(i, v);
    v.applyMatrix4(o.matrixWorld);
    out.expandByPoint(v);
  }
  return out;
}

/** remove meshes that sit far away from the body (keeps the biggest mesh and everything near it) */
export function dropStrays(scene: THREE.Object3D) {
  scene.updateMatrixWorld(true);
  const meshes: THREE.Mesh[] = [];
  scene.traverse(o => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
  if (meshes.length < 2) return;
  // the body: the mesh with the most points; strays sit many body sizes away from it
  const boxes = meshes.map(m => meshBox(m, new THREE.Box3()));
  const cs = boxes.map(b => b.isEmpty() ? null : b.getCenter(new THREE.Vector3()));
  const ds = boxes.map(b => b.isEmpty() ? 0 : b.getSize(new THREE.Vector3()).length());
  const n = (m: THREE.Mesh) => m.geometry.getAttribute('position')?.count ?? 0;
  let mi = 0; meshes.forEach((m, i) => { if (cs[i] && n(m) > n(meshes[mi])) mi = i; });
  const c = cs[mi]!, size = ds[mi];
  meshes.forEach((m, i) => {
    if (i === mi) return;
    const far = !cs[i] || cs[i]!.distanceTo(c) > size * 4 || ds[i] > size * 6;
    if (far) m.removeFromParent();
  });
}

/** the model's box as it stands now (call after posing it) */
export function standingBox(scene: THREE.Object3D, out = new THREE.Box3()) {
  scene.updateMatrixWorld(true);
  out.makeEmpty();
  scene.traverse(o => { if ((o as THREE.Mesh).isMesh && o.visible) out.union(meshBox(o as THREE.Mesh, b2)); });
  return out;
}
