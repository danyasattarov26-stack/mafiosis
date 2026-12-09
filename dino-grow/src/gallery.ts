/* ?gallery — every animal in a grid, to check models and cousins */
import * as THREE from 'three';
import { ALL } from './data/tree';
import { Creature } from './render/creature';

export async function gallery(canvas: HTMLCanvasElement) {
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  r.setPixelRatio(1); r.setSize(innerWidth, innerHeight); r.setClearColor('#cfe9ff');
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight('#ffffff', '#88aa66', 2.2));
  const sun = new THREE.DirectionalLight('#ffffff', 2); sun.position.set(3, 6, 4); scene.add(sun);
  const cols = 8, list = ALL, rows = Math.ceil(list.length / cols);
  const cam = new THREE.OrthographicCamera(-0.1, cols * 1.3, 0.4, -rows * 1.3, -50, 50);
  const view = new URLSearchParams(location.search).get('view') ?? 'side';
  const tilt = view === 'front' ? 0 : view === 'top' ? -Math.PI / 2 : 0;
  cam.position.set(0, 0, 10);
  const cs: Creature[] = [];
  list.forEach((a, i) => {
    const c = new Creature(a, { shadows: false }); cs.push(c);
    const x = (i % cols) * 1.3 + 0.6, y = -Math.floor(i / cols) * 1.3 - 0.9;
    c.obj.position.set(x, y, 0);
    c.obj.rotation.y = view === 'front' ? 0 : view === 'back' ? Math.PI : Math.PI / 2 * (view === 'side' ? 1 : 1);
    if (view === 'top') c.obj.rotation.x = Math.PI / 2;
    c.obj.rotation.x += tilt * 0;
    scene.add(c.obj);
    const lab = document.createElement('div'); lab.textContent = a.key;
    Object.assign(lab.style, { position: 'fixed', font: '12px sans-serif', color: '#123', left: ((x - 0.55 + 0.1) / (cols * 1.3 + 0.1) * innerWidth) + 'px', top: ((-y + 0.5 + 0.4) / (rows * 1.3 + 0.4) * innerHeight) + 'px' });
    document.body.appendChild(lab);
  });
  await Promise.all(cs.map(c => c.ready));
  const clock = new THREE.Clock();
  (window as any).__ready = true;
  const loop = () => { const dt = Math.min(0.05, clock.getDelta()); for (const c of cs) c.update(dt); r.render(scene, cam); requestAnimationFrame(loop); };
  loop();
}
