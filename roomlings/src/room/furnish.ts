import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { model, tex } from '../assets';
import { bare, buildRoom3D, Room3D } from './build';
import { K, RoomData } from './data';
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

/** things with no model: made to the exact size that was scanned, in metres, standing at the origin with their back on the wall */
function make(t: Thing): THREE.Group {
  const g = new THREE.Group(), [w, h] = t.s;
  const bar = (x: number, y: number, z: number, a: number, b: number, c: number, m: THREE.Material = white, soft = 0.004) => { const o = new THREE.Mesh(new RoundedBoxGeometry(a, b, c, 2, Math.min(soft, a / 3, b / 3, c / 3)), m); o.position.set(x, y, z); g.add(o); return o; };
  if (t.m === 'window') {
    const f = Math.min(0.07, w / 8, h / 8), pane = new THREE.Mesh(new THREE.PlaneGeometry(w - f, h - f), outside()); pane.position.set(0, h / 2, 0.006); pane.userData.plain = true; g.add(pane);
    // casing, then the sashes that hold the glass
    for (const s of [-1, 1]) { bar(s * (w / 2 - f / 2), h / 2, 0.02, f, h, 0.044); bar(0, h / 2 + s * (h / 2 - f / 2), 0.02, w, f, 0.044); }
    const n = Math.max(1, Math.round(w / 0.8)), iw = w - f * 2, ih = h - f * 2, b = f * 0.55;
    for (let i = 0; i < n; i++) { const c = -iw / 2 + (iw / n) * (i + 0.5), sw = iw / n; for (const s of [-1, 1]) { bar(c + s * (sw / 2 - b / 2), h / 2, 0.014, b, ih, 0.026); bar(c, h / 2 + s * (ih / 2 - b / 2), 0.014, sw, b, 0.026); } if (n > 1 && i % 2 === 0) bar(c + sw / 2 - b / 2, h * 0.45, 0.034, 0.014, 0.1, 0.014, new THREE.MeshStandardMaterial({ color: '#b9bcc0', metalness: 0.9, roughness: 0.3 })); }
    if (t.p[1] > 0 && h < 1.9) bar(0, -0.012, 0.055, w + 0.08, 0.028, 0.12);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(iw, ih), new THREE.MeshStandardMaterial({ color: '#ffffff', transparent: true, opacity: 0.08, roughness: 0.02, metalness: 1, depthWrite: false })); glass.position.set(0, h / 2, 0.01); glass.userData.plain = true; g.add(glass);
  } else if (t.m === 'art') {
    const f = Math.min(0.03, w / 8), o = oak(); for (const s of [-1, 1]) { bar(s * (w / 2 - f / 2), h / 2, 0.014, f, h, 0.026, o, 0.002); bar(0, h / 2 + s * (h / 2 - f / 2), 0.014, w, f, 0.026, o, 0.002); }
    const mount = new THREE.Mesh(new THREE.PlaneGeometry(w - f, h - f), new THREE.MeshStandardMaterial({ color: '#f4f1ea', roughness: 0.95 })); mount.position.set(0, h / 2, 0.006); g.add(mount);
    // the picture keeps its shape inside a white mount
    const k = Math.min((w - f * 2) * 0.78 / 1.48, (h - f * 2) * 0.78), pic = new THREE.Mesh(new THREE.PlaneGeometry(k * 1.48, k), new THREE.MeshStandardMaterial({ map: tex('art', true), roughness: 0.6 })); pic.position.set(0, h / 2, 0.0085); g.add(pic);
  } else if (t.m === 'tv') {
    bar(0, h / 2, 0, w, h, 0.035, shell, 0.008); const p = bar(0, h / 2 + 0.004, 0.0165, w - 0.016, h - 0.024, 0.006, black, 0.002); p.castShadow = false;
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
      if (/^(window|art|tv)$/.test(t.m)) o.add(make(t));
      else {
        const src = (await model(t.m)).clone(true), fit = new THREE.Group(); fit.add(src);
        box.setFromObject(src, true).getSize(size); box.getCenter(c);
        const door = t.m === 'door', depth = door ? size.z * (t.s[1] / size.y) : t.s[2];
        fit.scale.set((t.f ? -1 : 1) * (t.s[0] / size.x), t.s[1] / size.y, depth / size.z);
        fit.position.set(-c.x * fit.scale.x, -box.min.y * fit.scale.y, -c.z * fit.scale.z + (door ? depth * 0.12 : 0)); o.add(fit);
      }
    } catch (e) { console.warn('no model for', t.m, e); return; }
    o.position.set(...t.p).multiplyScalar(K); o.rotation.y = t.r; o.scale.setScalar(K); all.push({ t, o });
  }));
  for (const { o } of all) { o.updateMatrixWorld(true); o.traverse((m: any) => { if (!m.isMesh) return; if (!m.userData.plain) m.castShadow = m.receiveShadow = true; geos.push(bare(m.geometry, m.matrixWorld)); }); }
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
