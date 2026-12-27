import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { model, tex } from '../assets';
import { bare, buildRoom3D, Room3D } from './build';
import { K, KIND, RoomData } from './data';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Thing } from './fit';
import { Look, seenColour } from './photo';

let view: THREE.ShaderMaterial | null = null;
/** what's outside a window: a garden far away, so it shifts as you move past like a real view */
export function outside(): THREE.ShaderMaterial {
  return (view ||= new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { map: { value: tex('view', true) } },
    vertexShader: 'varying vec3 w; void main(){ vec4 p = modelMatrix * vec4(position, 1.); w = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }',
    fragmentShader: `varying vec3 w; uniform sampler2D map; void main(){ vec3 d = normalize(w - cameraPosition); float a = atan(d.x, -d.z) / 6.2831853 + .5, b = fract(a + .5) - .5;
      vec2 u = vec2(fwidth(a) <= fwidth(b) + 1e-6 ? a : b, asin(clamp(d.y, -1., 1.)) / 3.14159265 + .5);
      gl_FragColor = vec4(texture2D(map, u).rgb * 1.35, 1.);
      #include <colorspace_fragment>
    }` }));
}

const white = new THREE.MeshStandardMaterial({ color: '#f1efea', roughness: 0.42 });
const black = new THREE.MeshStandardMaterial({ color: '#0b0c0e', roughness: 0.12, metalness: 0.1 }), shell = new THREE.MeshStandardMaterial({ color: '#1b1c1f', roughness: 0.5 });
const oak = () => new THREE.MeshStandardMaterial({ map: tex('veneer', true), normalMap: tex('veneer_n'), roughness: 0.5 });

/** a board with the wood's grain along it, at its real size */
function plank(x: number, y: number, z: number, a: number, b: number, c: number): THREE.BufferGeometry {
  const seg = (v: number) => Math.max(1, Math.round(v / 0.09)), g = new THREE.BoxGeometry(a, b, c, seg(a), seg(b), seg(c)).toNonIndexed(), P = g.getAttribute('position'), N = g.getAttribute('normal'), U = g.getAttribute('uv');
  const long = a >= b && a >= c ? 0 : b >= c ? 1 : 2, off = Math.abs(Math.sin(x * 91 + y * 57 + z * 33)) * 3;
  for (let i = 0; i < P.count; i++) {
    const p = [P.getX(i), P.getY(i), P.getZ(i)], n = [Math.abs(N.getX(i)), Math.abs(N.getY(i)), Math.abs(N.getZ(i))], face = n.indexOf(Math.max(...n)), other = [0, 1, 2].find(k => k !== long && k !== face) ?? (long + 1) % 3;
    U.setXY(i, p[long] / 0.9 + off, p[other] / 0.9 + off);
  }
  return g.translate(x, y, z);
}
const COVERS = ['#7a2f2a', '#23405c', '#2f4a3a', '#c9b48a', '#8a6a3c', '#3a3a42', '#a8553a', '#5f6f7d', '#d9d3c4', '#4a2f45', '#b98b2f', '#6d7a4c'];
/** a row of books from x0 to x1 standing on y, each one its own size; most leave some of the shelf free */
function books(x0: number, x1: number, y: number, back: number, room: number, deep: number, rnd: () => number): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [], paint = (g: THREE.BufferGeometry, c: THREE.Color) => { g = g.toNonIndexed(); g.deleteAttribute('uv'); const n = g.getAttribute('position').count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) c.toArray(a, i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
  const page = new THREE.Color('#e9e2d0'), D = Math.min(deep - 0.02, 0.2), H = Math.min(room - 0.03, 0.29); if (D < 0.06 || H < 0.08) return out;
  const book = (w: number, h: number, d: number, m: THREE.Matrix4) => {
    const c = new THREE.Color(COVERS[Math.floor(rnd() * COVERS.length)]).multiplyScalar(0.8 + rnd() * 0.35), t = 0.0022;
    for (const g of [new THREE.BoxGeometry(t, h, d).translate(-w / 2 + t / 2, 0, 0), new THREE.BoxGeometry(t, h, d).translate(w / 2 - t / 2, 0, 0), new RoundedBoxGeometry(w, h, t * 2, 1, 0.002).translate(0, 0, d / 2 - t)]) out.push(paint(g, c).applyMatrix4(m));
    out.push(paint(new THREE.BoxGeometry(w - t * 2, h - 0.006, d - 0.006).translate(0, 0, -0.002), page).applyMatrix4(m));
  };
  const m = new THREE.Matrix4();
  if (rnd() < 0.22) { let h = y; const n = 2 + Math.floor(rnd() * 3), at = x0 + (x1 - x0) * (0.3 + rnd() * 0.4); for (let i = 0; i < n && h < y + room - 0.06; i++) { const w = 0.018 + rnd() * 0.022; book(w, Math.min(0.24, x1 - x0 - 0.02) * (1 - i * 0.07), D * 0.95, m.makeRotationFromEuler(new THREE.Euler(0, (rnd() - 0.5) * 0.15, Math.PI / 2)).setPosition(at, h + w / 2, back + D / 2 + 0.01)); h += w; } return out; }
  let x = x0 + 0.004; const end = x0 + (x1 - x0) * (0.45 + rnd() * 0.55) - 0.004;
  while (x < end - 0.04) { const w = 0.014 + rnd() * rnd() * 0.034, h = H * (0.66 + rnd() * 0.34), d = D * (0.78 + rnd() * 0.22); book(w, h, d, m.makeTranslation(x + w / 2, y + h / 2, back + deep - 0.03 - d / 2 > back + d / 2 ? Math.min(back + deep - 0.03 - d / 2, back + D - d / 2 + 0.02) : back + d / 2)); x += w + 0.0006; }
  return out;
}
const paper = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 });
/** a shelf at exactly the scanned size, its boards where the scan found them */
function shelving(t: Thing): THREE.Group {
  const g = new THREE.Group(), [w, h, d] = t.s, T = Math.min(0.022, w / 10), wood: THREE.BufferGeometry[] = [], full: THREE.BufferGeometry[] = [];
  let seed = Math.round((t.p[0] * 31 + t.p[2] * 17 + h * 7) * 100) >>> 0; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  if (h < 0.22) { // a board on the wall
    const y = Math.max(h - T * 1.4, 0); wood.push(plank(0, y + T * 0.7, 0, w, T * 1.4, d));
    const iron: THREE.BufferGeometry[] = []; for (const s of [-1, 1]) { iron.push(new THREE.BoxGeometry(0.02, 0.004, d * 0.8).translate(s * w * 0.36, y - 0.002, -d * 0.1), new THREE.BoxGeometry(0.02, d * 0.6, 0.004).translate(s * w * 0.36, y - d * 0.3, -d / 2 + 0.002)); }
    g.add(new THREE.Mesh(mergeGeometries(iron)!, shell)); full.push(...books(-w / 2 + 0.03, w / 2 - 0.03, y + T * 1.4, -d / 2, 0.32, d, rnd));
  } else {
    const foot = t.p[1] < 0.1 && h > 0.5 ? 0.06 : 0, cols = Math.max(1, Math.round(w / 0.85)), cw = (w - T) / cols;
    for (let i = 0; i <= cols; i++) wood.push(plank(-w / 2 + T / 2 + i * cw, h / 2, 0, T, h, d));
    wood.push(plank(0, h / 2, -d / 2 + 0.003, w - T, h - 0.004, 0.006)); if (foot) wood.push(plank(0, foot / 2, d / 2 - 0.03, w - T * 2, foot, 0.012));
    const n = Math.max(1, Math.round((h - foot) / 0.36)), found = t.b?.length ? t.b.filter(y => y > foot + 0.1 && y < h - 0.1) : [], ys = [foot + T / 2, ...(found.length ? found : Array.from({ length: n - 1 }, (_, i) => foot + ((h - foot) / n) * (i + 1))), h - T / 2];
    for (let i = 0; i < cols; i++) {
      const x0 = -w / 2 + T + i * cw, x1 = x0 + cw - T;
      ys.forEach((y, j) => { wood.push(plank((x0 + x1) / 2, y, 0.003, x1 - x0, T, d - 0.008)); if (j < ys.length - 1 && rnd() < 0.72) full.push(...books(x0, x1, y + T / 2, -d / 2 + 0.008, ys[j + 1] - y - T, d - 0.01, rnd)); });
    }
  }
  g.add(new THREE.Mesh(mergeGeometries(wood)!, oak())); if (full.length) g.add(new THREE.Mesh(mergeGeometries(full)!, paper));
  return g;
}

/** things with no model: made to the exact size that was scanned, in metres, standing at the origin with their back on the wall */
function make(t: Thing): THREE.Group {
  const g = new THREE.Group(), [w, h] = t.s;
  const bar = (x: number, y: number, z: number, a: number, b: number, c: number, m: THREE.Material = white, soft = 0.004) => { const o = new THREE.Mesh(new RoundedBoxGeometry(a, b, c, 2, Math.min(soft, a / 3, b / 3, c / 3)), m); o.position.set(x, y, z); o.userData.plain = true; g.add(o); return o; };
  if (t.m === 'shelf') return shelving(t);
  if (t.m === 'window') {
    // set back into the wall when there's a hole for it, with the wall's thickness around it
    const set = t.h ? -0.09 : 0; if (set) for (const s of [-1, 1]) for (const p of [plank(s * (w / 2 - 0.004), h / 2, set / 2 - 0.005, 0.012, h, -set + 0.01), plank(0, h / 2 + s * (h / 2 - 0.004), set / 2 - 0.005, w, 0.012, -set + 0.01)]) g.add(new THREE.Mesh(p, white));
    const f = Math.min(0.07, w / 8, h / 8), pane = new THREE.Mesh(new THREE.PlaneGeometry(set ? w : w - f, set ? h : h - f), outside()); pane.position.set(0, h / 2, set + 0.006); pane.userData.sky = true; g.add(pane);
    // casing, then the sashes that hold the glass
    for (const s of [-1, 1]) { bar(s * (w / 2 - f / 2), h / 2, 0.02, f, h, 0.044); bar(0, h / 2 + s * (h / 2 - f / 2), 0.02, w, f, 0.044); }
    const n = Math.max(1, Math.round(w / 0.8)), iw = set ? w - 0.018 : w - f * 2, ih = set ? h - 0.018 : h - f * 2, b = f * 0.55;
    for (let i = 0; i < n; i++) { const c = -iw / 2 + (iw / n) * (i + 0.5), sw = iw / n; for (const s of [-1, 1]) { bar(c + s * (sw / 2 - b / 2), h / 2, set + 0.02, b, ih, 0.032); bar(c, h / 2 + s * (ih / 2 - b / 2), set + 0.02, sw, b, 0.032); } if (n > 1 && i % 2 === 0) bar(c + sw / 2 - b / 2, h * 0.45, set + 0.042, 0.014, 0.1, 0.014, new THREE.MeshStandardMaterial({ color: '#b9bcc0', metalness: 0.9, roughness: 0.3 })); }
    if (t.p[1] > 0 && h < 1.9) bar(0, -0.012, 0.055, w + 0.08, 0.028, 0.12);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(iw, ih), new THREE.MeshStandardMaterial({ color: '#ffffff', transparent: true, opacity: 0.08, roughness: 0.02, metalness: 1, depthWrite: false })); glass.position.set(0, h / 2, set + 0.016); glass.userData.ghost = true; g.add(glass);
  } else if (t.m === 'art') {
    const f = Math.min(0.03, w / 8), o = oak(); for (const s of [-1, 1]) { bar(s * (w / 2 - f / 2), h / 2, 0.014, f, h, 0.026, o, 0.002); bar(0, h / 2 + s * (h / 2 - f / 2), 0.014, w, f, 0.026, o, 0.002); }
    const mount = new THREE.Mesh(new THREE.PlaneGeometry(w - f, h - f), new THREE.MeshStandardMaterial({ color: '#f4f1ea', roughness: 0.95 })); mount.position.set(0, h / 2, 0.01); g.add(mount);
    // the picture keeps its shape inside a white mount
    const k = Math.min((w - f * 2) * 0.78 / 1.48, (h - f * 2) * 0.78), pic = new THREE.Mesh(new THREE.PlaneGeometry(k * 1.48, k), new THREE.MeshStandardMaterial({ map: tex('art', true), roughness: 0.6 })); pic.position.set(0, h / 2, 0.018); g.add(pic);
  } else if (t.m === 'tv') {
    bar(0, h / 2, 0, w, h, 0.035, shell, 0.008); bar(0, h / 2 + 0.004, 0.0165, w - 0.016, h - 0.024, 0.006, black, 0.002);
  }
  return g;
}

const mean = new Map<string, THREE.Color>();
/** the average colour of a model's texture, to recolour it toward what a camera saw */
function average(m: THREE.MeshStandardMaterial): THREE.Color {
  const img: any = m.map?.image; if (!img) return new THREE.Color(1, 1, 1);
  let c = mean.get(m.map!.uuid); if (c) return c;
  const cv = document.createElement('canvas'); cv.width = cv.height = 16; const x = cv.getContext('2d')!; x.drawImage(img, 0, 0, 16, 16);
  const d = x.getImageData(0, 0, 16, 16).data; c = new THREE.Color(0, 0, 0); const o = new THREE.Color(); let n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 30) { o.setRGB(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255, THREE.SRGBColorSpace); c.add(o); n++; }
  c.multiplyScalar(1 / Math.max(1, n)); mean.set(m.map!.uuid, c); return c;
}

/** a scanned room with real furniture, windows and doors in it */
export async function furnished(d: RoomData): Promise<Room3D> {
  const all: { t: Thing; o: THREE.Group }[] = [], geos: THREE.BufferGeometry[] = [], box = new THREE.Box3(), size = new THREE.Vector3(), c = new THREE.Vector3();
  await Promise.all((d.things || []).map(async t => {
    const o = new THREE.Group();
    try {
      if (/^(window|art|tv|shelf)$/.test(t.m)) o.add(make(t));
      else {
        const src = (await model(t.m)).clone(true), fit = new THREE.Group(); fit.add(src);
        box.setFromObject(src, true).getSize(size); box.getCenter(c);
        const door = t.m === 'door', depth = door ? size.z * (t.s[1] / size.y) : t.s[2];
        fit.scale.set((t.f ? -1 : 1) * (t.s[0] / size.x), t.s[1] / size.y, depth / size.z);
        fit.position.set(-c.x * fit.scale.x, -box.min.y * fit.scale.y, -c.z * fit.scale.z + (door ? depth * 0.12 : 0)); o.add(fit);
      }
    } catch (e) { console.warn('no model for', t.m, e); return; }
    o.position.set(...t.p).multiplyScalar(K); o.rotation.y = t.r; o.scale.setScalar(K); all.push({ t, o });
    const soft = /^(sofa|loveseat|chaise|corner|armchair|bed)$/.test(t.m), lamp = /Lamp|^lamp$/.test(t.m); o.traverse((m: any) => { if (!m.isMesh) return; if (t.m === 'window' || t.m === 'art') m.userData.lift = 0.4; m.userData = { ...m.userData, kind: soft ? KIND.soft : t.m === 'door' ? KIND.trim : KIND.wood }; });
    if (lamp) { const b = new THREE.Object3D(); b.position.y = t.s[1] * (t.m === 'floorLamp' ? 0.88 : 0.72); b.userData.bulb = true; o.add(b); }
  }));
  for (const { o } of all) { o.updateMatrixWorld(true); o.traverse((m: any) => { if (!m.isMesh) return; if (!m.userData.ghost && !(m.material.transparent && m.material.opacity < 0.5)) geos.push(bare(m.geometry, m.matrixWorld)); }); }
  const room = buildRoom3D(d, geos), dress = room.dress;
  for (const { o } of all) room.group.add(o);
  room.dress = (look: Look) => {
    dress(look);
    for (const { o } of all) {
      const pts: number[] = [], v = new THREE.Vector3();
      o.traverse((m: any) => { if (!m.isMesh) return; const p = m.geometry.getAttribute('position'), step = Math.max(1, Math.floor(p.count / 300)); for (let i = 0; i < p.count; i += step) { v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld); pts.push(v.x, v.y, v.z); } });
      const seen = seenColour(look, pts, Array.from({ length: pts.length / 3 }, (_, i) => i)); if (!seen) continue;
      o.traverse((m: any) => { if (!m.isMesh || !m.material.map) return; const a = average(m.material); m.material = m.material.clone(); m.material.color.setRGB(Math.min(2.5, seen.r / Math.max(0.03, a.r)), Math.min(2.5, seen.g / Math.max(0.03, a.g)), Math.min(2.5, seen.b / Math.max(0.03, a.b))); });
    }
  };
  return room;
}
