/* ?jungle=giants|middle|small|flyers — animals posed in the jungle, for pictures */
import * as THREE from 'three';
import { BY_KEY } from './data/tree';
import { Creature } from './render/creature';
import { World, height, GLADES } from './game/world';
import { sizeAt } from './game/progress';
import { rankOf } from './data/tree';

const GROUPS: Record<string, { keys: string[]; glade: number; cam: [number, number, number]; look: [number, number, number]; fov?: number }> = {
  giants: { keys: ['stegosaurus', 'argentinosaurus', 'allosaurus', 'brachiosaurus', 'kingrex', 'trex', 'triceratops', 'ankylosaurus', 'quetzalcoatlus', 'skyking'], glade: 0, cam: [0, 12, 68], look: [0, 9, 0] },
  middle: { keys: ['protoceratops', 'utahraptor', 'corythosaurus', 'deinonychus', 'kentrosaurus', 'velociraptor', 'parasaurolophus', 'dilophosaurus', 'styracosaurus', 'crocodile'], glade: 0, cam: [0, 4, 24], look: [0, 2, 0] },
  small: { keys: ['ant', 'beetle', 'butterfly', 'snail', 'frog', 'beelzebufo', 'compsognathus', 'coelophysis', 'turtle', 'parrot', 'owl', 'archaeopteryx'], glade: 0, cam: [0, 1.3, 6], look: [0, 0.6, 0] },
  flyers: { keys: ['dimorphodon', 'pterodactylus', 'rhamphorhynchus', 'pteranodon', 'tapejara', 'tupandactylus', 'quetzalcoatlus', 'skyking'], glade: 0, cam: [0, 5, 58], look: [0, 13, 0] },
};

export async function showcase(canvas: HTMLCanvasElement, which: string) {
  const g = GROUPS[which] ?? GROUPS.giants;
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  r.setPixelRatio(Math.min(devicePixelRatio, 2)); r.setSize(innerWidth, innerHeight);
  r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene(); scene.background = new THREE.Color('#9fd8ff'); scene.fog = new THREE.Fog('#bfe6ff', 80, 520);
  scene.add(new THREE.HemisphereLight('#ffffff', '#5d8a4a', 1.6));
  const sun = new THREE.DirectionalLight('#fff4dd', 2.6); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  scene.add(sun, sun.target);
  const gl = GLADES[g.glade];
  const yaw0 = 0.5, camAt = new THREE.Vector3(g.cam[0], 0, g.cam[2]).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw0);
  // keep trees and rocks off the line from the camera to the animals, and off the stage itself
  const stage = which === 'small' ? 5 : which === 'giants' ? 80 : which === 'flyers' ? 36 : 24;
  const clear: { x: number; z: number; r: number }[] = [{ x: gl.x, z: gl.z, r: stage * 0.65 }];
  for (let i = 0; i <= 8; i++) { const t = i / 8; clear.push({ x: gl.x + camAt.x * t, z: gl.z + camAt.z * t, r: Math.max(5, g.cam[2] * 0.35) }); }
  const world = new World('high', clear); scene.add(world.group);
  const center = new THREE.Vector3(gl.x, height(gl.x, gl.z), gl.z);
  // the camera looks north-west into the glade
  const yaw = 0.5, rot = (v: [number, number, number]) => new THREE.Vector3(v[0], 0, v[2]).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
  const sizes = g.keys.map(k => sizeAt(rankOf(k) * 3 + 1));
  const span = which === 'small' ? 5 : which === 'giants' ? 80 : which === 'flyers' ? 36 : 24;
  const cs: Creature[] = [];
  g.keys.forEach((k, i) => {
    const a = BY_KEY[k], c = new Creature(a); cs.push(c);
    const s = sizes[i] * (which === 'small' ? 1 : 1);
    const t = g.keys.length > 1 ? i / (g.keys.length - 1) : 0.5;
    const local = new THREE.Vector3((t - 0.5) * span, 0, -Math.sin(t * Math.PI) * span * 0.25 + (i % 2) * span * 0.08);
    const p = rot([local.x, 0, local.z]).add(center);
    const fly = a.move === 'fly' && which !== 'small';
    p.y = height(p.x, p.z) + (fly ? (which === 'flyers' ? 6 + (i % 3) * 4 + s * 0.3 : 22 + i % 2 * 8) : 0);
    c.obj.position.copy(p); c.obj.scale.setScalar(which === 'small' ? Math.min(1.6, Math.max(0.35, s * 1.4)) : s);
    c.obj.rotation.y = yaw + (fly ? Math.PI / 2 + (i % 2 ? 0.5 : -0.3) : Math.PI / 2 * (i % 2 ? 0.6 : -0.6));
    scene.add(c.obj);
    c.ready.then(() => c.setMotion(fly ? 'fly' : i % 3 === 0 ? 'walk' : 'idle'));
  });
  const cam = new THREE.PerspectiveCamera(g.fov ?? 50, innerWidth / innerHeight, 0.05, 3000);
  cam.position.copy(rot(g.cam).add(center)).setY(center.y + g.cam[1]);
  cam.lookAt(rot(g.look).add(center).setY(center.y + g.look[1]));
  sun.position.copy(center).add(new THREE.Vector3(60, 120, 80)); sun.target.position.copy(center);
  const sc = sun.shadow.camera as THREE.OrthographicCamera; const e = span * 1.2 + 20; sc.left = -e; sc.right = e; sc.top = e; sc.bottom = -e; sc.far = 400; sc.updateProjectionMatrix();
  await Promise.all(cs.map(c => c.ready));
  const clock = new THREE.Timer(); let n = 0;
  const loop = () => { clock.update(); const dt = Math.min(0.05, clock.getDelta()); world.update(dt, center.x, center.z, which === 'small' ? 1 : 20); for (const c of cs) c.update(dt); r.render(scene, cam); if (++n === 20) (window as any).__ready = true; requestAnimationFrame(loop); };
  loop();
}
