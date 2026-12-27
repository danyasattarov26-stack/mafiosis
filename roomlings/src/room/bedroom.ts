import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { model } from '../assets';
import { MeshWorld } from '../sim/meshworld';
import { buildRoom3D, Room3D } from './build';
import { K, KIND, Tris } from './data';

const X = 2.4, Z = 2.2, H = 2.5; // half width, half depth, height, in real metres

// model, x, y, z, turn (degrees), size
type Put = [string, number, number, number, number, number?];
const PUT: Put[] = [
  ['bed', -1.1, 0, -1.05, 0], ['nightstand', 0.35, 0, -1.92, 0], ['lamp', 0.42, 0.59, -1.95, 0], ['clock', 0.2, 0.59, -1.82, 15],
  ['desk', 1.4, 0, 1.87, 180], ['chair', 1.2, 0, 1.15, 25], ['laptop', 1.35, 0.76, 1.92, 180, 0.72], ['armLamp', 1.95, 0.76, 1.93, 150, 0.75],
  ['shelf', 2.2, 0, -1.2, -90, 1.35], ['books', 2.2, 1.19, -1.2, -90, 0.95], ['duck', 2.2, 0.84, -1.35, -90, 0.6],
  ['dresser', -1.35, 0, 1.88, 180], ['plant', -0.75, 0.93, 1.9, 0, 1.3], ['ukulele', -2.05, 0.93, 2.03, 180],
  ['rug', 0.35, 0.004, 0.1, 0], ['pillows', -1.1, 0.5, -1.72, 0, 0.8], ['window', 2.33, 0.75, 0.35, 180], ['pendant', 0.2, H - 0.7, 0, 0],
  ['train', 0.75, 0.01, 0.55, 35],
];

/** the ready-made bedroom, for anyone without a scan */
export async function bedroom(): Promise<Room3D> {
  const T = new Tris();
  T.box(new THREE.Vector3(-X, 0, -Z), new THREE.Vector3(X, H, Z), true, (a, s) => (a !== 1 ? KIND.wall : s < 0 ? KIND.floor : KIND.ceiling), 0, 1);
  // skirting boards
  const sk = 0.018, sh = 0.09;
  for (const [a, b] of [[[-X, -Z], [X, -Z + sk]], [[-X, Z - sk], [X, Z]], [[-X, -Z], [-X + sk, Z]], [[X - sk, -Z], [X, Z]]])
    T.box(new THREE.Vector3(a[0], 0, a[1]), new THREE.Vector3(b[0], sh, b[1]), false, () => KIND.wood, 0, 10 + T.idx.length);
  const shell = buildRoom3D(T.done(new THREE.Vector3(0.1, 0, 0.75)));
  const group = shell.group;
  const geos: THREE.BufferGeometry[] = [];
  const plain = (g: THREE.BufferGeometry, m: THREE.Matrix4) => {
    const src = g.index ? g.toNonIndexed() : g, p = src.getAttribute('position');
    const out = new Float32Array(p.count * 3), v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) v.fromBufferAttribute(p, i).applyMatrix4(m).toArray(out, i * 3);
    const r = new THREE.BufferGeometry(); r.setAttribute('position', new THREE.BufferAttribute(out, 3)); return r;
  };
  geos.push(plain(shell.world.geometry, new THREE.Matrix4()));
  const place = (src: THREE.Object3D, x: number, y: number, z: number, deg: number, s = 1, hit = true) => {
    const o = new THREE.Group(); o.add(src.clone(true)); // wrapped: compressed models carry their own scale
    o.position.set(x * K, y * K, z * K);
    o.rotation.y = THREE.MathUtils.degToRad(deg);
    o.scale.setScalar(s * K);
    group.add(o);
    o.updateMatrixWorld(true);
    o.traverse((m: any) => { if (!m.isMesh) return; m.castShadow = m.receiveShadow = true; if (hit) geos.push(plain(m.geometry, m.matrixWorld)); });
    return o;
  };
  const [blocks, ...all] = await Promise.all([model('blocks'), ...PUT.map(p => model(p[0]))]);
  PUT.forEach(([, x, y, z, r, s], i) => place(all[i], x, y, z, r, s));
  // ROOMLINGS in alphabet blocks on the rug: a ready-made climbing course
  const spots: [string, number, number, number, number][] = [
    ['R', -0.55, 0, 0.1, 8], ['O', -0.46, 0, 0.08, -4], ['O', -0.37, 0, 0.09, 12], ['M', -0.28, 0, 0.07, 3], ['L', -0.5, 1, 0.09, -10], ['I', -0.41, 1, 0.09, 6], ['N', -0.33, 1, 0.08, 20], ['G', -0.45, 2, 0.09, 0], ['S', -0.12, 0, 0.3, 38],
  ];
  for (const [l, x, st, z, r] of spots) { const b = blocks.getObjectByName(l); if (b) place(b, x, 0.045 + st * 0.0702, z, r); }

  // daylight outside the window, and a warm bulb in the lamps
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(2 * K, 1.4 * K), new THREE.MeshBasicMaterial({ map: skyTex() }));
  sky.position.set((X - 0.012) * K, 1.45 * K, 0.35 * K); sky.rotation.y = -Math.PI / 2;
  group.add(sky);
  const bulb = new THREE.PointLight('#ffb066', 90, 1.6 * K, 1.8); bulb.position.set(0.42 * K, 0.95 * K, -1.9 * K); group.add(bulb);

  const world = new MeshWorld(mergeGeometries(geos, false)!);
  return { group, world, spawn: world.freeSpot(shell.spawn), bake: shell.bake, dress: shell.dress };
}

function skyTex() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const g = c.getContext('2d')!, l = g.createLinearGradient(0, 0, 0, 128);
  l.addColorStop(0, '#7fb8ea'); l.addColorStop(0.65, '#d8ecf6'); l.addColorStop(0.7, '#a9c48a'); l.addColorStop(1, '#6d9a5c');
  g.fillStyle = l; g.fillRect(0, 0, 256, 128);
  g.fillStyle = 'rgba(255,255,255,.8)';
  for (const [x, y, r] of [[50, 34, 12], [66, 30, 16], [84, 36, 11], [170, 50, 10], [184, 46, 14], [200, 51, 9]]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
