// The map: a desert yard of rusted containers, concrete walls, crates, barrels and road barriers.
// Point-symmetric (x, z) → (-x, -z), so both sides of a duel are the same. Everything solid is an AABB.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';

export const ARENA = { x: 46, z: 26 };
export const SPAWNS = [{ x: -40, z: 0, yaw: -Math.PI / 2 }, { x: 40, z: 0, yaw: Math.PI / 2 }]; // yaw 0 looks along -Z
const tex = new THREE.TextureLoader();

function pbr(folder, name, repeat, extra = {}) {
  const load = (k, srgb) => { const t = tex.load(`assets/${folder}/${name}_${k}.jpg`); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  const arm = load('arm');
  return new THREE.MeshStandardMaterial({ map: load('baseColor', true), normalMap: load('normal'), aoMap: arm, roughnessMap: arm, metalnessMap: arm, roughness: 1, metalness: 1, ...extra });
}

// a box whose texture repeats by its real size (1 repeat per `tile` metres)
function texBox(w, h, d, mat, tile) {
  const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv;
  // faces: +x,-x,+y,-y,+z,-z, 4 verts each; scale UVs by the face's size
  const sizes = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) { const k = f * 4 + i; uv.setXY(k, uv.getX(k) * sizes[f][0] / tile, uv.getY(k) * sizes[f][1] / tile); }
  g.setAttribute('uv1', uv.clone());
  const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true; return m;
}

export async function buildWorld(scene, renderer, quality, onProgress = () => {}) {
  const colliders = [], solids = []; // colliders: Box3 for movement; solids: meshes bullets hit
  const loader = new GLTFLoader();
  const mats = {
    sand: pbr('aerialSand', 'aerial_sand', [1, 1]),
    asphalt: pbr('asphalt02', 'asphalt_02', [1, 1]),
    concrete: pbr('patternedConcreteWall', 'patterned_concrete_wall', [1, 1]),
    rust: pbr('rustyMetal04', 'rusty_metal_04', [1, 1]),
    plate: pbr('metalPlate02', 'metal_plate_02', [1, 1]),
  };
  for (const m of Object.values(mats)) for (const k of ['map', 'normalMap', 'aoMap']) if (m[k]) m[k].repeat.set(1, 1);
  mats.sand.metalness = 0; mats.sand.metalnessMap = null; mats.concrete.metalness = 0; mats.concrete.metalnessMap = null; mats.asphalt.metalness = 0; mats.asphalt.metalnessMap = null;
  mats.sand.color = new THREE.Color(0xe8d2b0);

  // sky and light
  const pmrem = new THREE.PMREMGenerator(renderer);
  const hdr = await new HDRLoader().loadAsync('assets/goegap/goegap_1k.hdr'); onProgress(0.15);
  scene.environment = pmrem.fromEquirectangular(hdr).texture; hdr.dispose();
  const bg = await tex.loadAsync('assets/goegap/goegap_background.jpg'); bg.mapping = THREE.EquirectangularReflectionMapping; bg.colorSpace = THREE.SRGBColorSpace;
  scene.background = bg; scene.backgroundIntensity = 0.95; scene.environmentIntensity = 0.75;
  scene.fog = new THREE.Fog(0xcfc3ae, 70, 240);
  const sun = new THREE.DirectionalLight(0xfff1dc, 3.2); sun.position.set(-30, 48, 22); sun.target.position.set(0, 0, 0);
  sun.castShadow = quality !== 'low';
  const sm = quality === 'high' ? 4096 : 2048; sun.shadow.mapSize.set(sm, sm);
  Object.assign(sun.shadow.camera, { left: -55, right: 55, top: 40, bottom: -40, near: 1, far: 140 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target, new THREE.HemisphereLight(0xdfe8ff, 0x8a6f52, 0.35));

  // ground: sand everywhere, asphalt pads under each spawn and down the middle
  const ground = texBox(260, 0.2, 200, mats.sand, 6); ground.position.y = -0.1; ground.castShadow = false; scene.add(ground); solids.push(ground);
  colliders.push(new THREE.Box3(new THREE.Vector3(-200, -1, -200), new THREE.Vector3(200, 0, 200)));
  for (const [x, z, w, d] of [[0, 0, 22, 9], [-38, 0, 14, 18], [38, 0, 14, 18]]) {
    const pad = texBox(w, 0.04, d, mats.asphalt, 5); pad.position.set(x, 0.02, z); pad.castShadow = false; scene.add(pad);
  }

  const add = (mesh, solid = true) => {
    scene.add(mesh); mesh.updateMatrixWorld(true);
    if (solid) { colliders.push(new THREE.Box3().setFromObject(mesh)); solids.push(mesh); }
    return mesh;
  };
  const both = fn => { fn(1); fn(-1); }; // place something on both halves, point-mirrored

  // perimeter wall
  const H = 4.5;
  for (const [x, z, w, d] of [[0, -ARENA.z - 0.5, ARENA.x * 2 + 2, 1], [0, ARENA.z + 0.5, ARENA.x * 2 + 2, 1], [-ARENA.x - 0.5, 0, 1, ARENA.z * 2], [ARENA.x + 0.5, 0, 1, ARENA.z * 2]]) {
    const m = texBox(w, H, d, mats.concrete, 3); m.position.set(x, H / 2, z); add(m);
  }

  // containers (6.1 × 2.6 × 2.44 m), each with its own paint under the rust
  const container = (x, z, rotY, tint, y = 0) => {
    const g = new THREE.Group(), long = 6.1, hgt = 2.6, wid = 2.44;
    const mat = mats.rust.clone(); mat.map = null; mat.color = new THREE.Color(tint); mat.metalness = 0.2; mat.metalnessMap = null; mat.aoMapIntensity = 0.6; // painted steel: the paint colour, with the rust's dents and rough patches
    const shell = texBox(long, hgt, wid, mat, 2.4); g.add(shell);
    // corrugation: thin ribs along the sides
    const ribMat = mat.clone(); ribMat.color = new THREE.Color(tint).multiplyScalar(0.85);
    const ribs = new THREE.InstancedMesh(new THREE.BoxGeometry(0.09, hgt - 0.24, 0.05), ribMat, 2 * 26); let k = 0; const o = new THREE.Object3D();
    for (const side of [-1, 1]) for (let i = 0; i < 26; i++) { o.position.set(-long / 2 + 0.25 + i * 0.225, 0, side * (wid / 2 + 0.02)); o.updateMatrix(); ribs.setMatrixAt(k++, o.matrix); }
    ribs.castShadow = true; g.add(ribs);
    // frame posts and doors at one end
    const frame = mats.plate.clone(); frame.color = new THREE.Color(tint).multiplyScalar(0.6);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const post = texBox(0.16, hgt, 0.16, frame, 1); post.position.set(sx * (long / 2 - 0.06), 0, sz * (wid / 2 - 0.06)); g.add(post); }
    for (const sz of [-1, 1]) { const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, hgt - 0.3), frame); bar.position.set(long / 2 + 0.03, 0, sz * 0.45); g.add(bar); }
    g.position.set(x, y + hgt / 2, z); g.rotation.y = rotY; add(g);
    return g;
  };
  both(s => {
    container(-26 * s, -9 * s, 0, s > 0 ? 0x9b3b26 : 0x2c5a7a);
    container(-22 * s, 11 * s, Math.PI / 2, s > 0 ? 0x4d6b3a : 0xa67a2a);
    container(-33 * s, -17 * s, 0, s > 0 ? 0x2c5a7a : 0x9b3b26); // climb it from the crates: a high spot
  });
  container(0, 0, Math.PI / 2, 0x6e6e6a); // the middle

  // concrete walls with a waist-high cover on each spawn
  const wall = (x, z, w, d, h) => { const m = texBox(w, h, d, mats.concrete, 2.5); m.position.set(x, h / 2, z); return add(m); };
  both(s => {
    wall(-35 * s, 0, 0.5, 7, 1.15); // spawn cover: crouch behind it, stand to shoot over it
    wall(-35 * s, -6 * s, 4, 0.5, 2.4);
    wall(-12 * s, 4 * s, 0.6, 6, 2.8); // tall wall with a gap
    wall(-12 * s, 13 * s, 0.6, 5, 2.8);
    wall(-16 * s, -20 * s, 8, 0.6, 2.2);
    wall(-6 * s, -12 * s, 5, 0.6, 1.1);
  });

  // props from Poly Haven: crates, barrels and road barriers
  const models = {};
  const names = ['wooden_military_crate', 'old_military_crate', 'barrel_01', 'barrel_03', 'concrete_road_barrier', 'concrete_road_barrier_02'];
  await Promise.all(names.map(async (n, i) => { const g = await loader.loadAsync(`assets/${n}.glb`); g.scene.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; } }); models[n] = g.scene; onProgress(0.2 + 0.5 * (i + 1) / names.length); }));
  const sizeOf = o => new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3());
  const prop = (n, x, z, rotY = 0, targetH = null, y = 0) => {
    const m = models[n].clone(true);
    if (targetH) { const s = targetH / sizeOf(models[n]).y; m.scale.setScalar(s); }
    m.position.set(x, y, z); m.rotation.y = rotY; return add(m);
  };
  both(s => {
    const r = s > 0 ? 0 : Math.PI;
    prop('concrete_road_barrier', -15 * s, -3 * s, Math.PI / 2 + r, 0.85);
    prop('concrete_road_barrier', -18 * s, 6 * s, r, 0.85);
    prop('concrete_road_barrier_02', -9 * s, 17 * s, r, 0.85);
    prop('concrete_road_barrier_02', -7 * s, -19 * s, Math.PI / 2 + r, 0.85);
    prop('concrete_road_barrier', -4 * s, 11 * s, r, 0.85);
    // crate stacks
    prop('wooden_military_crate', -18 * s, -8 * s, 0.2 + r, 0.75);
    prop('wooden_military_crate', -18.1 * s, -8.1 * s, 0.1 + r, 0.75, 0.75);
    prop('old_military_crate', -17 * s, -9.4 * s, 0.4 + r, 0.6);
    prop('wooden_military_crate', -29 * s, 4 * s, 1.2 + r, 0.75);
    prop('old_military_crate', -30.2 * s, 4.6 * s, 0.9 + r, 0.6);
    prop('wooden_military_crate', -31 * s, -15.1 * s, r, 0.75); // steps up onto the container
    prop('old_military_crate', -33.5 * s, -15.1 * s, r, 0.6);
    prop('old_military_crate', -31 * s, -15.1 * s, r, 0.6, 0.75);
    prop('wooden_military_crate', -8 * s, 3 * s, 0.6 + r, 0.75);
    // barrels
    prop('barrel_01', -20 * s, 0.5 * s, 0, 1.0);
    prop('barrel_01', -20.7 * s, 1.2 * s, 1, 1.0);
    prop('barrel_03', -24 * s, 18 * s, 2, 1.0);
    prop('barrel_03', -6 * s, -6 * s, 0.5, 1.0);
    prop('barrel_01', -40 * s, -9 * s, 0.3, 1.0);
    prop('barrel_03', -41 * s, 9 * s, 0.8, 1.0);
  });
  onProgress(0.75);

  // a far-off backdrop: low concrete ruins beyond the wall so the horizon isn't empty
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2, r = 95 + (i * 37) % 40, w = 6 + (i * 13) % 14, h = 4 + (i * 7) % 12;
    const m = texBox(w, h, 4 + (i % 4) * 2, mats.concrete, 3); m.position.set(Math.cos(a) * r * 1.3, h / 2 - 0.5, Math.sin(a) * r); m.rotation.y = a; m.castShadow = false; scene.add(m);
  }
  return { colliders, solids, sun };
}

// is the line from a to b blocked by the map?
const _rc = new THREE.Raycaster();
export function blocked(world, a, b) {
  const dir = b.clone().sub(a), d = dir.length(); _rc.set(a, dir.normalize()); _rc.far = d - 0.05;
  return _rc.intersectObjects(world.solids, true).length > 0;
}
export function rayWorld(world, origin, dir, far) {
  _rc.set(origin, dir); _rc.far = far; const h = _rc.intersectObjects(world.solids, true)[0];
  return h || null;
}
