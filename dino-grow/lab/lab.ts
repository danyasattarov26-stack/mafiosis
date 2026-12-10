// Dev page: every animal of the game in a grid, as the game draws it. ?only=a,b &motion=walk &t=1.2 &view=front
import * as THREE from 'three';
import { BY_KEY } from '../src/data/tree';
import { Creature, type Motion } from '../src/render/creature';
const q = new URLSearchParams(location.search);
const keys = q.get('only')?.split(',') ?? Object.keys(BY_KEY);
const motion = (q.get('motion') ?? 'idle') as Motion, T = Number(q.get('t') ?? 0.7);
const cols = Math.ceil(Math.sqrt(keys.length * 1.6)), rows = Math.ceil(keys.length / cols);
const W = innerWidth, H = innerHeight;
const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); r.setSize(W, H); r.setScissorTest(true);
r.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(r.domElement);
const label = document.createElement('div'); label.style.cssText = 'position:absolute;inset:0;pointer-events:none;font:12px sans-serif'; document.body.appendChild(label);
const cells = await Promise.all(keys.map(async (k, i) => {
  const scene = new THREE.Scene(); scene.background = new THREE.Color('#bfe3ff');
  scene.add(new THREE.HemisphereLight('#ffffff', '#6a8a4a', 1.6)); const d = new THREE.DirectionalLight('#fff', 2); d.position.set(2, 3, 2); scene.add(d);
  const g = new THREE.Mesh(new THREE.CircleGeometry(0.8, 32), new THREE.MeshStandardMaterial({ color: '#7fb85a' })); g.rotation.x = -Math.PI / 2; scene.add(g);
  const c = new Creature(BY_KEY[k]); await c.ready; scene.add(c.obj);
  c.setMotion(motion); for (let s = 0; s < T; s += 1 / 30) c.update(1 / 30);
  const cam = new THREE.PerspectiveCamera(30, (W / cols) / (H / rows), 0.01, 50);
  const side = q.get('view') === 'front' ? new THREE.Vector3(0.6, 0.35, 1.6) : new THREE.Vector3(1.75, 0.55, 0.9);
  cam.position.copy(side).multiplyScalar(1.1); cam.lookAt(0, 0.2, 0);
  const x = i % cols, y = Math.floor(i / cols);
  const l = document.createElement('div'); l.textContent = k; l.style.cssText = `position:absolute;left:${x * W / cols + 4}px;top:${y * H / rows + 2}px`; label.appendChild(l);
  return { scene, cam, x, y };
}));
for (const c of cells) { const w = W / cols, h = H / rows; r.setViewport(c.x * w, H - (c.y + 1) * h, w, h); r.setScissor(c.x * w, H - (c.y + 1) * h, w, h); r.render(c.scene, c.cam); }
(window as any).__done = true;
