import * as THREE from 'three';
import { MeshWorld } from '../sim/meshworld';
import { K } from './data';

/** the real room's looks: one picture of everything around a point, laid out like a world map */
export interface Photo { jpg: Uint8Array; /** where it was taken from, in metres */ eye: [number, number, number] }
export const PANO_W = 4096, PANO_H = 2048, MAX_JPG = 5e6;
const DW = 512, DH = 256;

export const dirOf = (u: number, v: number, out = new THREE.Vector3()) => { const a = (u - 0.5) * 2 * Math.PI, b = (v - 0.5) * Math.PI, c = Math.cos(b); return out.set(Math.sin(a) * c, Math.sin(b), -Math.cos(a) * c); };
export const uvOf = (d: THREE.Vector3): [number, number] => [Math.atan2(d.x, -d.z) / (2 * Math.PI) + 0.5, Math.asin(Math.max(-1, Math.min(1, d.y))) / Math.PI + 0.5];

/** how far the nearest surface is in every direction from the eye, in metres; world is in game units */
export function distances(world: MeshWorld, eye: [number, number, number]): THREE.DataTexture {
  const d = new Uint16Array(DW * DH), o = new THREE.Vector3(...eye).multiplyScalar(K), v = new THREE.Vector3();
  for (let y = 0, i = 0; y < DH; y++) for (let x = 0; x < DW; x++, i++) { const h = world.raycast(o, dirOf((x + 0.5) / DW, (y + 0.5) / DH, v), 60 * K); d[i] = THREE.DataUtils.toHalfFloat(h ? h.dist / K : 60); }
  const t = new THREE.DataTexture(d, DW, DH, THREE.RedFormat, THREE.HalfFloatType);
  t.wrapS = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  return t;
}
export const distAt = (t: THREE.DataTexture, u: number, v: number) => THREE.DataUtils.fromHalfFloat((t.image.data as any)[Math.min(DH - 1, Math.floor(v * DH)) * DW + (Math.floor(u * DW) % DW)]);

/** width and height from the file itself, so a hostile picture is refused before it's unpacked */
export function jpgSize(b: Uint8Array): [number, number] | null {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null;
  for (let i = 2; i + 9 < b.length;) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; }
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [(b[i + 7] << 8) | b[i + 8], (b[i + 5] << 8) | b[i + 6]];
    i += 2 + ((b[i + 2] << 8) | b[i + 3]);
  }
  return null;
}
export function goodPhoto(p: any): Photo | null {
  if (!p || !(p.jpg instanceof Uint8Array) || p.jpg.length > MAX_JPG || !Array.isArray(p.eye) || p.eye.length !== 3 || !p.eye.every((x: any) => Number.isFinite(x) && Math.abs(x) < 100)) return null;
  const s = jpgSize(p.jpg);
  return s && s[0] <= PANO_W && s[1] <= PANO_H && s[0] > 0 && s[1] > 0 ? { jpg: p.jpg, eye: p.eye } : null;
}

export interface Look { map: THREE.Texture; dist: THREE.DataTexture; eye: [number, number, number]; small: ImageData }
export async function openPhoto(p: Photo, world: MeshWorld): Promise<Look> {
  const img = new Image(), url = URL.createObjectURL(new Blob([p.jpg as any], { type: 'image/jpeg' }));
  try { img.src = url; await img.decode(); } finally { URL.revokeObjectURL(url); }
  const map = new THREE.Texture(img); map.colorSpace = THREE.SRGBColorSpace; map.wrapS = THREE.RepeatWrapping; map.anisotropy = 4; map.needsUpdate = true;
  const c = document.createElement('canvas'); c.width = 256; c.height = 128;
  const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(img, 0, 0, 256, 128);
  return { map, dist: distances(world, p.eye), eye: p.eye, small: g.getImageData(0, 0, 256, 128) };
}

/** colour the surfaces the camera saw with the picture, and the rest with their plain colour */
export function wear(m: THREE.MeshStandardMaterial, look: Look): THREE.MeshStandardMaterial {
  const x = m.clone();
  x.onBeforeCompile = s => {
    Object.assign(s.uniforms, { uPano: { value: look.map }, uDist: { value: look.dist }, uEye: { value: new THREE.Vector3(...look.eye).multiplyScalar(K) } });
    s.vertexShader = s.vertexShader.replace('void main() {', 'varying vec3 vRoom;\nvoid main() {\nvRoom = position;');
    s.fragmentShader = s.fragmentShader.replace('void main() {', 'varying vec3 vRoom; uniform sampler2D uPano; uniform sampler2D uDist; uniform vec3 uEye;\nvoid main() {').replace('#include <color_fragment>', `
      vec3 toP = vRoom - uEye; float far = length(toP); vec3 dP = toP / far;
      vec2 uvA = vec2(atan(dP.x, -dP.z) / 6.2831853 + 0.5, asin(clamp(dP.y, -1., 1.)) / 3.14159265 + 0.5);
      float wrapU = fract(uvA.x + 0.5) - 0.5; vec2 uvP = fwidth(uvA.x) <= fwidth(wrapU) + 1e-6 ? uvA : vec2(wrapU, uvA.y);
      far /= ${K.toFixed(1)};
      float gapP = far - texture2D(uDist, uvA).r, seenP = 1. - smoothstep(0.07 + far * 0.03, 0.16 + far * 0.05, gapP);
      diffuseColor.rgb = mix(vColor.rgb, texture2D(uPano, uvP).rgb, seenP);`);
  };
  x.customProgramCacheKey = () => 'room-photo';
  return x;
}

/** the average colour the camera saw at some points (game units), or null if it saw none of them */
export function seenColour(look: Look, pts: ArrayLike<number>, pick: Iterable<number>): THREE.Color | null {
  let r = 0, g = 0, b = 0, n = 0; const v = new THREE.Vector3(), c = new THREE.Color();
  for (const i of pick) {
    v.set(pts[i * 3] / K - look.eye[0], pts[i * 3 + 1] / K - look.eye[1], pts[i * 3 + 2] / K - look.eye[2]);
    const far = v.length(), [u, w] = uvOf(v.divideScalar(far));
    if (far - distAt(look.dist, u, w) > 0.1 + far * 0.03) continue;
    const k = (Math.min(127, Math.floor((1 - w) * 128)) * 256 + (Math.floor(u * 256) % 256)) * 4, d = look.small.data;
    c.setRGB(d[k] / 255, d[k + 1] / 255, d[k + 2] / 255, THREE.SRGBColorSpace); r += c.r; g += c.g; b += c.b; n++;
  }
  return n ? new THREE.Color(r / n, g / n, b / n) : null;
}
