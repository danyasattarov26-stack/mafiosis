// The king on his rearing horse in Praça do Comércio: a sculpted horse (Poly Haven, CC0) with a rider posed from one
// of the game's people, cloaked and plumed, all cast in weathered bronze.
import * as THREE from "three";
import { gltf } from "../core/gltf";
import { Person } from "../game/folk";

/** freeze a skinned figure in its current pose as plain geometry, in `root`'s space */
export function freeze(root: THREE.Object3D) {
  root.updateMatrixWorld(true);
  const out: THREE.BufferGeometry[] = [], v = new THREE.Vector3();
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh; if (!m.isSkinnedMesh) return;
    m.skeleton.update();
    const p = m.geometry.attributes.position, a = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); m.applyBoneTransform(i, v); v.applyMatrix4(m.matrixWorld); a.set([v.x, v.y, v.z], i * 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(a, 3)); if (m.geometry.index) g.setIndex(m.geometry.index.clone());
    g.computeVertexNormals(); out.push(g);
  });
  return out;
}

export function bronze() {
  const m = new THREE.MeshStandardMaterial({ color: 0x51604f, metalness: 0.55, roughness: 0.52 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vBP; varying vec3 vBN;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvBP = (modelMatrix * vec4(position, 1.0)).xyz; vBN = normalize(mat3(modelMatrix) * normal);");
    // green where rain runs, dark and shiny where it doesn't
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>
      varying vec3 vBP; varying vec3 vBN; float bk(vec3 p){ return fract(sin(dot(floor(p), vec3(12.99, 78.23, 37.72))) * 43758.5); }
      float bn(vec3 p){ vec3 f = fract(p); f = f*f*(3.0-2.0*f); vec2 e = vec2(1,0); return mix(mix(mix(bk(p),bk(p+e.xyy),f.x),mix(bk(p+e.yxy),bk(p+e.xxy),f.x),f.y),mix(mix(bk(p+e.yyx),bk(p+e.xyx),f.x),mix(bk(p+e.yxx),bk(p+e.xxx),f.x),f.y),f.z); }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
      float rain = smoothstep(-0.1, 0.8, vBN.y + 0.5 * bn(vBP * vec3(3.0, 0.7, 3.0)) - 0.25); diffuseColor.rgb = mix(vec3(0.09, 0.075, 0.05), vec3(0.24, 0.38, 0.32), rain);`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(0.38, 0.8, rain);").replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\nmetalnessFactor = mix(0.55, 0.08, rain);");
  };
  return m;
}

export async function makeKing(height = 7) {
  const king = new THREE.Group(), mat = bronze(), add = (g: THREE.BufferGeometry, to: THREE.Object3D) => { const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true; to.add(m); return m; };
  const src = (await gltf.loadAsync("models/monumentos/cavalo.glb")).scene, K = height / 0.22;
  src.updateMatrixWorld(true);
  const horse = new THREE.Group(); horse.scale.setScalar(K); horse.rotation.y = Math.PI / 2; king.add(horse); // nose to +z
  src.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { const g = m.geometry.clone().applyMatrix4(m.matrixWorld); g.computeVertexNormals(); add(g, horse); } });
  const p = new Person("m13", 1);
  if (p.rig) {
    p.pose.sit = 1; for (let i = 0; i < 40; i++) p.animate(0.05, 0);
    const rider = new THREE.Group(), k = height * 0.36; rider.scale.setScalar(k);
    for (const g of freeze(p.root)) {
      // from a chair to a saddle: the legs go round the horse's barrel and hang down its flanks
      const P = g.attributes.position;
      for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i); if (y > 0.62) continue;
        const t = Math.min(1, Math.max(0, (z - 0.02) / 0.4)) * Math.min(1, (0.62 - y) / 0.12); P.setXYZ(i, x + Math.sign(x) * 0.24 * t * (2 - t), y - 0.12 * t, z - 0.1 * t); }
      g.computeVertexNormals(); add(g, rider);
    }
    rider.position.set(0, height * 0.345, -height * 0.1); rider.rotation.x = 0.02; king.add(rider);
    // plumed hat and a cloak falling over the horse's back
    const hat = add(new THREE.CylinderGeometry(0.21, 0.23, 0.05, 20), rider); hat.position.set(0, 1.735, 0.03); hat.rotation.x = -0.12;
    const crown = add(new THREE.SphereGeometry(0.125, 16, 10, 0, 6.3, 0, 1.6), rider); crown.position.set(0, 1.735, 0.03);
    for (let i = 0; i < 7; i++) { const f = add(new THREE.SphereGeometry(0.05, 8, 6), rider); f.position.set(0.07, 1.86 + i * 0.02 - i * i * 0.011, 0.03 - i * 0.045); f.scale.set(0.7, 1.1 - i * 0.07, 1.1); }
    const cape = new THREE.PlaneGeometry(0.62, 1.05, 14, 18), P = cape.attributes.position;
    for (let i = 0; i < P.count; i++) { const x = P.getX(i), t = 0.5 - P.getY(i) / 1.05; P.setXYZ(i, x * (0.7 + t * 0.9), 1.53 - t * 1.0, -0.1 - t * 0.5 - Math.cos(x * 26) * 0.025 * (0.3 + t) + Math.abs(x) * (0.35 - 0.2 * t)); }
    cape.computeVertexNormals(); const c = add(cape, rider); c.material = mat.clone(); c.material.side = THREE.DoubleSide; c.material.onBeforeCompile = mat.onBeforeCompile;
  }
  return king;
}
