import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { CityLayout } from '../world/city';
import type { Box } from '../sim/boxworld';
import { BLOCK, BLOCK_CENTERS, rng } from '../world/city';

/** a canvas texture of one window bay (4 m wide, one 3 m storey) */
function windowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 96;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 128, 96);
  // mortar lines
  g.fillStyle = '#d8d8d8';
  for (let y = 0; y < 96; y += 8) g.fillRect(0, y, 128, 1);
  // two windows per bay
  for (const x of [16, 72]) {
    g.fillStyle = '#3a3f4a'; g.fillRect(x - 3, 22, 46, 50);
    g.fillStyle = '#1d2230'; g.fillRect(x, 25, 40, 44);
    g.fillStyle = '#2c3446'; g.fillRect(x, 25, 40, 14);
    g.fillStyle = '#3a3f4a'; g.fillRect(x + 19, 25, 2, 44);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** a box as triangles with per-face uvs in metres (u per 4 m, v per 3 m) and one colour */
function boxGeo(b: Box, color: THREE.Color, roofColor: THREE.Color, top = b.max.y): THREE.BufferGeometry {
  const sx = b.max.x - b.min.x, sy = top - b.min.y, sz = b.max.z - b.min.z;
  const g = new THREE.BoxGeometry(sx, sy, sz);
  g.translate((b.min.x + b.max.x) / 2, b.min.y + sy / 2, (b.min.z + b.max.z) / 2);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  const col = new Float32Array(uv.count * 3);
  // BoxGeometry face order: +x, -x, +y, -y, +z, -z (4 verts each)
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) {
    const i = f * 4 + k;
    const u = uv.getX(i), v = uv.getY(i);
    const roof = f === 2 || f === 3;
    const w = f < 2 ? sz : sx;
    if (roof) uv.setXY(i, 0.02, 0.02);
    else uv.setXY(i, (u * w) / 4, (v * sy) / 3 + b.min.y / 3);
    const c = roof ? roofColor : color;
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

const WALLS = ['#8a4b3c', '#7b6f63', '#a39074', '#5f6670', '#94634a', '#6d5a52', '#827a6c', '#5d4a44'];

export class CityView {
  group = new THREE.Group();
  private lamps: { light: THREE.PointLight; base: number; t: number }[] = [];
  private bulbs: THREE.MeshBasicMaterial;

  constructor(city: CityLayout) {
    const r = rng(7);
    const buildings: THREE.BufferGeometry[] = [], metal: THREE.BufferGeometry[] = [], concrete: THREE.BufferGeometry[] = [], buses: THREE.BufferGeometry[] = [];
    const roofC = new THREE.Color('#5a5660');
    for (const b of city.boxes) {
      if (b.kind === 'building') buildings.push(boxGeo(b, new THREE.Color(WALLS[Math.floor(r() * WALLS.length)]).multiplyScalar(0.85 + r() * 0.3), roofC));
      else if (b.kind === 'ledge') metal.push(boxGeo(b, new THREE.Color('#3d3a38'), new THREE.Color('#4a4643')));
      else if (b.kind === 'prop') concrete.push(boxGeo(b, new THREE.Color('#77736d'), new THREE.Color('#87827b')));
      else if (b.kind === 'wall') concrete.push(boxGeo(b, new THREE.Color('#3f4a3c'), new THREE.Color('#3f4a3c'), Math.min(b.max.y, 5)));
      else if (b.kind === 'bus') buses.push(boxGeo(b, new THREE.Color(r() < 0.5 ? '#b8892c' : '#8f9a9c'), new THREE.Color('#6d6a62')));
      else if (b.kind === 'tower') metal.push(...this.towerGeo(b));
    }
    const wallMat = new THREE.MeshLambertMaterial({ map: windowTexture(), vertexColors: true });
    this.group.add(new THREE.Mesh(mergeGeometries(buildings), wallMat));
    const plain = new THREE.MeshLambertMaterial({ vertexColors: true });
    if (metal.length) this.group.add(new THREE.Mesh(mergeGeometries(metal.map(g => g.index ? g.toNonIndexed() : g)), plain));
    if (concrete.length) this.group.add(new THREE.Mesh(mergeGeometries(concrete), plain));
    if (buses.length) this.group.add(new THREE.Mesh(mergeGeometries(buses), wallMat));
    this.group.add(this.ground());
    this.bulbs = new THREE.MeshBasicMaterial({ color: '#ffd9a0' });
    this.streetLights(city);
    this.loadCars(city);
  }

  private towerGeo(b: Box): THREE.BufferGeometry[] {
    const cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2, y = b.min.y;
    const out: THREE.BufferGeometry[] = [];
    const paint = (g: THREE.BufferGeometry, c: string) => {
      g = g.index ? g.toNonIndexed() : g;
      g.deleteAttribute('uv');
      const n = g.getAttribute('position').count, col = new THREE.Color(c), a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) a.set([col.r, col.g, col.b], i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(a, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
      return g;
    };
    const tank = new THREE.CylinderGeometry(1.5, 1.5, 3, 12); tank.translate(cx, y + 4.5, cz); out.push(paint(tank, '#6b4a33'));
    const cap = new THREE.ConeGeometry(1.7, 1.2, 12); cap.translate(cx, y + 6.6, cz); out.push(paint(cap, '#4a3a30'));
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const leg = new THREE.BoxGeometry(0.15, 3, 0.15); leg.translate(cx + dx * 1.1, y + 1.5, cz + dz * 1.1); out.push(paint(leg, '#2e2b29'));
    }
    return out;
  }

  private ground(): THREE.Object3D {
    const g = new THREE.Group();
    const asphalt = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), new THREE.MeshLambertMaterial({ color: '#2b2a2e' }));
    asphalt.rotation.x = -Math.PI / 2;
    g.add(asphalt);
    const walks: THREE.BufferGeometry[] = [];
    for (const bx of BLOCK_CENTERS) for (const bz of BLOCK_CENTERS) {
      const p = new THREE.PlaneGeometry(BLOCK, BLOCK); p.rotateX(-Math.PI / 2); p.translate(bx, 0.02, bz); walks.push(p);
    }
    // dashed centre lines
    const lines: THREE.BufferGeometry[] = [];
    for (const s of [-54, -18, 18, 54]) for (let t = -96; t < 96; t += 6) {
      const a = new THREE.PlaneGeometry(0.2, 2.5); a.rotateX(-Math.PI / 2); a.translate(s, 0.03, t); lines.push(a);
      const b = new THREE.PlaneGeometry(2.5, 0.2); b.rotateX(-Math.PI / 2); b.translate(t, 0.03, s); lines.push(b);
    }
    g.add(new THREE.Mesh(mergeGeometries(walks), new THREE.MeshLambertMaterial({ color: '#4f4c4a' })));
    g.add(new THREE.Mesh(mergeGeometries(lines), new THREE.MeshBasicMaterial({ color: '#8a7f4a' })));
    return g;
  }

  private streetLights(city: CityLayout) {
    const poles: THREE.BufferGeometry[] = [], heads: THREE.BufferGeometry[] = [];
    const spots: THREE.Vector3[] = [];
    for (const s of [-18, 18]) for (const t of [-54, -18, 18, 54]) spots.push(new THREE.Vector3(s + 4.5, 0, t + 4.5), new THREE.Vector3(t + 4.5, 0, s - 4.5));
    for (const p of spots) {
      const pole = new THREE.CylinderGeometry(0.08, 0.1, 6, 6); pole.translate(p.x, 3, p.z); poles.push(pole);
      const h = new THREE.BoxGeometry(0.5, 0.15, 0.3); h.translate(p.x, 6, p.z); heads.push(h);
    }
    this.group.add(new THREE.Mesh(mergeGeometries(poles), new THREE.MeshLambertMaterial({ color: '#25262a' })));
    this.group.add(new THREE.Mesh(mergeGeometries(heads), this.bulbs));
    // only a few real lights, the ones nearest the spawn rooftop, flicker
    const near = spots.slice().sort((a, b) => a.length() - b.length()).slice(0, 4);
    for (const p of near) {
      const light = new THREE.PointLight('#ffb36b', 18, 22, 1.6);
      light.position.set(p.x, 5.8, p.z);
      this.group.add(light);
      this.lamps.push({ light, base: 18, t: Math.random() * 10 });
    }
    void city;
  }

  private loadCars(city: CityLayout) {
    const cars = city.boxes.filter(b => b.kind === 'car');
    const names = ['carSedan', 'carHatchback', 'carTaxi', 'carPolice'];
    const loader = new GLTFLoader();
    const r = rng(11);
    const pick = cars.map(() => Math.floor(r() * names.length));
    const yawJit = cars.map(() => (r() - 0.5) * 0.25);
    names.forEach((name, mi) => {
      const mine = cars.filter((_, i) => pick[i] === mi);
      if (!mine.length) return;
      const jit = cars.map((_, i) => yawJit[i]).filter((_, i) => pick[i] === mi);
      loader.load(`./models/${name}.glb`, gltf => {
        gltf.scene.updateMatrixWorld(true);
        gltf.scene.traverse((o: any) => {
          if (!o.isMesh) return;
          const im = new THREE.InstancedMesh(o.geometry, o.material, mine.length);
          const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
          mine.forEach((b, i) => {
            const sx = b.max.x - b.min.x, sz = b.max.z - b.min.z;
            const alongZ = sz > sx;
            const yaw = (alongZ ? 0 : Math.PI / 2) + jit[i] + (i % 2 ? Math.PI : 0);
            q.setFromEuler(new THREE.Euler(0, yaw, 0));
            p.set((b.min.x + b.max.x) / 2, 0, (b.min.z + b.max.z) / 2);
            s.set(0.95, 0.95, 0.95);
            m.compose(p, q, s).multiply(o.matrixWorld);
            im.setMatrixAt(i, m);
          });
          this.group.add(im);
        });
      }, undefined, () => { /* cars are decoration; the collision boxes stay */ });
    });
  }

  update(dt: number) {
    for (const l of this.lamps) {
      l.t += dt;
      const flick = Math.sin(l.t * 23) > 0.96 || Math.sin(l.t * 7.3) > 0.985 ? 0.2 : 1;
      l.light.intensity = l.base * flick;
    }
  }
}

/** dusk sky dome, fog and lights */
export function dusk(scene: THREE.Scene) {
  scene.fog = new THREE.Fog('#3a2c3f', 30, 170);
  scene.background = new THREE.Color('#3a2c3f');
  const sky = new THREE.Mesh(new THREE.SphereGeometry(300, 24, 12), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {},
    vertexShader: 'varying vec3 vp; void main(){ vp = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `varying vec3 vp; void main(){ float h = normalize(vp).y;
      vec3 low = vec3(0.85,0.42,0.25), mid = vec3(0.36,0.2,0.33), top = vec3(0.08,0.07,0.17);
      vec3 c = h < 0.12 ? mix(low, mid, smoothstep(-0.05, 0.12, h)) : mix(mid, top, smoothstep(0.12, 0.7, h));
      gl_FragColor = vec4(c, 1.0); }`,
  }));
  sky.frustumCulled = false;
  sky.renderOrder = -1;
  scene.add(sky);
  const hemi = new THREE.HemisphereLight('#c9a4c6', '#2a2226', 1.6);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight('#ff9a62', 1.4);
  sun.position.set(-80, 40, -60);
  scene.add(sun);
  // the horror areas swap these for darkness
  scene.userData.dusk = { sky, hemi, sun };
  return sky;
}
