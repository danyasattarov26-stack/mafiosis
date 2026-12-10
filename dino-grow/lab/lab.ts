import * as THREE from 'three';
import { makeDino, DinoMotion } from '../src/render/dino';
import { SPECIES } from '../src/data/species';
const q = new URLSearchParams(location.search);
const only = q.get('only')?.split(',');
const gait = (q.get('gait') ?? 'idle') as any;
const keys = Object.keys(SPECIES).filter(k => !only || only.includes(k));
const cols = Math.ceil(Math.sqrt(keys.length * 1.6)), rows = Math.ceil(keys.length / cols);
const W = innerWidth, H = innerHeight;
const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); r.setSize(W, H); r.setScissorTest(true);
document.body.appendChild(r.domElement);
const cells = keys.map((k, i) => {
  const scene = new THREE.Scene(); scene.background = new THREE.Color('#bfe3ff');
  scene.add(new THREE.HemisphereLight('#ffffff', '#6a8a4a', 1.6)); const d = new THREE.DirectionalLight('#fff', 2); d.position.set(2, 3, 2); scene.add(d);
  const g = new THREE.Mesh(new THREE.CircleGeometry(1, 32), new THREE.MeshStandardMaterial({ color: '#7fb85a' })); g.rotation.x = -Math.PI / 2; scene.add(g);
  const rig = makeDino(k, SPECIES[k]); scene.add(rig.mesh);
  const m = new DinoMotion(rig); m.gait = gait; m.phase = Number(q.get('phase') ?? 0.6);
  const cam = new THREE.PerspectiveCamera(30, (W / cols) / (H / rows), 0.01, 50);
  const side = q.get('view') === 'front' ? new THREE.Vector3(0.6, 0.35, 1.6) : new THREE.Vector3(1.75, 0.55, 0.9);
  cam.position.copy(side).multiplyScalar(1.15); cam.lookAt(0, 0.12, 0);
  return { k, scene, cam, m, i };
});
const label = document.createElement('div'); label.style.cssText = 'position:fixed;inset:0;pointer-events:none';
cells.forEach(c => { const e = document.createElement('div'); e.textContent = c.k; e.style.cssText = `position:absolute;left:${(c.i % cols) / cols * 100}%;top:${Math.floor(c.i / cols) / rows * 100}%;padding:3px;font-weight:bold`; label.appendChild(e); });
document.body.appendChild(label);
let last = performance.now();
(window as any).frames_ = 0;
function loop(t: number) {
  const dt = Math.min(0.05, (t - last) / 1000); last = t;
  for (const c of cells) {
    c.m.update(q.has('still') ? 0 : dt);
    const x = (c.i % cols) * W / cols, y = H - (Math.floor(c.i / cols) + 1) * H / rows;
    r.setViewport(x, y, W / cols, H / rows); r.setScissor(x, y, W / cols, H / rows); r.render(c.scene, c.cam);
  }
  (window as any).frames_++;
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
