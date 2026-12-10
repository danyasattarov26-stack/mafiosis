/*
  Caves: rocky hills with a tunnel right through them. Inside it's dim, with glowing crystals,
  stalagmites, glowing mushrooms and a pile of gold, and treasure (golden food) to find.
  There are small ones only little animals fit into, middle ones, and one giant cave.
  The walls are solid: an animal too big for the tunnel can't get in.
  When he's inside, the roof is lifted off so the camera can still see him.
*/
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { NATURE } from './nature';

export interface Cave {
  x: number; z: number; ang: number;
  /** tunnel length, half-width and height; rock thickness */
  L: number; w: number; H: number; thick: number;
  /** ground level inside (set by the island once it knows its hills) */
  floor: number;
  c: number; s: number; reach: number; pad: number;
}
const cave = (x: number, z: number, ang: number, L: number, w: number, H: number, thick: number): Cave =>
  ({ x, z, ang, L, w, H, thick, floor: 0, c: Math.cos(ang), s: Math.sin(ang), reach: Math.hypot(L / 2, w + thick) + 1, pad: Math.max(3, w * 0.8) });

export const CAVES: Cave[] = [
  cave(-360, 20, 1.45, 120, 14, 18, 16),   // the giant cave in the jungle
  cave(-140, 370, 0.4, 60, 5, 7, 7),
  cave(250, -150, 1.2, 60, 5, 7, 7),
  cave(-60, 110, 2.2, 28, 1.4, 2, 2.6),    // little ones, for bugs, frogs and small dinosaurs
  cave(-230, -330, 0.9, 26, 1.2, 1.8, 2.3),
  cave(300, 60, -0.5, 28, 1.4, 2, 2.6),
];

/** a point in the cave's own frame: along the tunnel, and across it */
export function local(c: Cave, x: number, z: number): [number, number] {
  const dx = x - c.x, dz = z - c.z;
  return [dx * c.c + dz * c.s, -dx * c.s + dz * c.c];
}
const prof = (c: Cave, lx: number) => 0.3 + 0.7 * Math.cos(Math.min(1, Math.abs(lx) / (c.L / 2)) * Math.PI / 2);
export const outerW = (c: Cave, lx: number) => c.w + c.thick * prof(c, lx);
export const outerH = (c: Cave, lx: number) => c.H + c.thick * 0.8 * prof(c, lx);
const near = (c: Cave, x: number, z: number, extra = 0) => { const dx = x - c.x, dz = z - c.z, r = c.reach + extra; return dx * dx + dz * dz < r * r; };

/** how much the ground is levelled for a cave here (0 none … 1 fully) and to what height */
export function caveFlat(x: number, z: number): [number, number] {
  for (const c of CAVES) {
    if (!near(c, x, z, c.pad + 2)) continue;
    const [lx, lz] = local(c, x, z);
    const e = Math.max(Math.abs(lx) / (c.L / 2 + c.pad), Math.abs(lz) / (outerW(c, lx) + c.pad));
    if (e < 1) return [1 - THREE.MathUtils.smoothstep(e, 0.8, 1), c.floor];
  }
  return [0, 0];
}
/** inside a cave's rock (with some room around it) */
export function nearCave(x: number, z: number, pad = 0) {
  for (const c of CAVES) {
    if (!near(c, x, z, pad)) continue;
    const [lx, lz] = local(c, x, z);
    if (Math.abs(lx) < c.L / 2 + pad && Math.abs(lz) < outerW(c, lx) + pad) return true;
  }
  return false;
}
/** walls in the way: solid rock, or a tunnel too small for a body this size */
export function caveBlocks(x: number, z: number, size: number) {
  for (const c of CAVES) {
    if (!near(c, x, z)) continue;
    const [lx, lz] = local(c, x, z);
    if (Math.abs(lx) >= c.L / 2 || Math.abs(lz) >= outerW(c, lx)) continue;
    return !(Math.abs(lz) < c.w - size * 0.3 && size * 0.42 < c.H);
  }
  return false;
}
/** the cave whose tunnel this is (below its roof), if any */
export function caveAt(x: number, z: number, y = -Infinity): Cave | null {
  for (const c of CAVES) {
    if (!near(c, x, z)) continue;
    const [lx, lz] = local(c, x, z);
    if (Math.abs(lx) < c.L / 2 && Math.abs(lz) < c.w && y < c.floor + c.H) return c;
  }
  return null;
}
/** top of the cave's rock here (fliers go over it), or -Infinity */
export function roofAt(x: number, z: number) {
  for (const c of CAVES) {
    if (!near(c, x, z)) continue;
    const [lx, lz] = local(c, x, z), W = outerW(c, lx);
    if (Math.abs(lx) < c.L / 2 && Math.abs(lz) < W) return c.floor + outerH(c, lx) * Math.sqrt(Math.max(0, 1 - (lz / W) ** 2));
  }
  return -Infinity;
}
/** a random spot on the tunnel floor, for treasure */
export function insideSpot(c: Cave, r = Math.random): [number, number] {
  const lx = (r() - 0.5) * c.L * 0.9, lz = (r() - 0.5) * c.w * 1.2;
  return [c.x + lx * c.c - lz * c.s, c.z + lx * c.s + lz * c.c];
}

function rng(seed: number) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** an arch surface along the tunnel: angles a0..a1 (0 = right foot, π = left foot) */
function arch(c: Cave, a0: number, a1: number, outer: boolean, cols: (lx: number, a: number, rough: number) => THREE.Color) {
  const nL = Math.max(10, Math.min(36, Math.round(c.L / Math.max(2, c.w * 0.5)))), nA = Math.max(4, Math.round((a1 - a0) / Math.PI * 20));
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  for (let i = 0; i <= nL; i++) {
    const lx = -c.L / 2 + c.L * i / nL;
    for (let j = 0; j <= nA; j++) {
      const a = a0 + (a1 - a0) * j / nA;
      const rough = Math.sin(lx * 0.7 / Math.sqrt(c.w) + a * 3) * 0.5 + Math.sin(lx * 1.9 / Math.sqrt(c.w) - a * 5) * 0.3 + Math.sin(a * 11 + lx * 0.3) * 0.2;
      let lz: number, y: number;
      if (outer) {
        const k = 1 + rough * 0.12, W = outerW(c, lx) * k, Hh = outerH(c, lx) * k;
        lz = W * Math.cos(a); y = c.floor - 1 + (Hh + 1) * Math.sin(a);
      } else {
        const k = 1 + rough * 0.07 * Math.sin(a);
        lz = c.w * Math.cos(a) * k; y = c.floor + c.H * Math.sin(a) * k;
      }
      pos.push(c.x + lx * c.c - lz * c.s, y, c.z + lx * c.s + lz * c.c);
      const cc = cols(lx, a, rough); col.push(cc.r, cc.g, cc.b);
    }
  }
  for (let i = 0; i < nL; i++) for (let j = 0; j < nA; j++) {
    const p = i * (nA + 1) + j, q = p + nA + 1;
    idx.push(p, q, p + 1, p + 1, q, q + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
  return g.toNonIndexed();
}
/** the flat rock faces at each end, around the tunnel mouth */
function caps(c: Cave, color: THREE.Color) {
  const gs: THREE.BufferGeometry[] = [];
  for (const end of [-1, 1]) {
    const lx = end * c.L / 2, pos: number[] = [], n = 20;
    for (let j = 0; j < n; j++) {
      const a = Math.PI * j / n, b = Math.PI * (j + 1) / n;
      const W = outerW(c, lx), Hh = outerH(c, lx);
      const P = (aa: number, o: boolean) => { const lz = o ? W * Math.cos(aa) : c.w * Math.cos(aa), y = o ? c.floor - 1 + (Hh + 1) * Math.sin(aa) : c.floor + c.H * Math.sin(aa); return [c.x + lx * c.c - lz * c.s, y, c.z + lx * c.s + lz * c.c]; };
      pos.push(...P(a, false), ...P(a, true), ...P(b, false), ...P(b, false), ...P(a, true), ...P(b, true));
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Array(pos.length).fill(0).map((_, i) => [color.r, color.g, color.b][i % 3]), 3));
    gs.push(g);
  }
  return mergeGeometries(gs)!;
}

/** glows by its own colour (crystals and cave mushrooms) */
function glowMat() {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vColor.rgb * 0.85;'); };
  return m;
}

export class Caves {
  group = new THREE.Group();
  private shells: THREE.Mesh[] = [];
  /** the cave he's in right now (its roof is lifted off) */
  inside: Cave | null = null;

  constructor(opts: { mushroom: THREE.BufferGeometry; dot: THREE.Texture; shadows: boolean }) {
    const rock = new THREE.Color('#8a7f74'), moss = new THREE.Color('#5d8f45'), dark = new THREE.Color('#3e3646'), deep = new THREE.Color('#221c2a'), tmp = new THREE.Color();
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    const crystalGeo = NATURE.crystal ?? new THREE.OctahedronGeometry(0.5).scale(0.5, 1, 0.5).translate(0, 0.5, 0);
    const stalGeo = NATURE.stalagmite ?? new THREE.ConeGeometry(0.4, 1, 6).translate(0, 0.5, 0);
    const glow = glowMat();
    const CRYSTAL = ['#5ff0ff', '#b77cff', '#ff7ad9', '#7dffb0', '#7aa8ff'].map(c => new THREE.Color(c));
    const gold = new THREE.MeshStandardMaterial({ color: '#ffd23f', emissive: '#ffae00', emissiveIntensity: 0.6, metalness: 0.6, roughness: 0.3 });
    CAVES.forEach((c, ci) => {
      const r = rng(900 + ci);
      // the rock: outside (mossy on top), the end faces and the roof inside
      const outer = arch(c, 0, Math.PI, true, (_lx, a, rough) => tmp.copy(rock).lerp(moss, THREE.MathUtils.smoothstep(Math.sin(a), 0.75, 0.95) * 0.8).multiplyScalar(0.85 + rough * 0.12));
      const roof = arch(c, 0.95, Math.PI - 0.95, false, (_lx, _a, rough) => tmp.copy(deep).multiplyScalar(0.9 + rough * 0.2));
      const shell = new THREE.Mesh(mergeGeometries([outer, caps(c, rock.clone().multiplyScalar(0.8)), roof].map(g => { g.deleteAttribute('normal'); return g; }))!, mat);
      shell.geometry.computeVertexNormals(); shell.castShadow = opts.shadows; shell.receiveShadow = opts.shadows;
      this.group.add(shell); this.shells.push(shell);
      // the walls stay when the roof lifts
      const walls = mergeGeometries([arch(c, 0, 0.95, false, (_l, a, rough) => tmp.copy(dark).lerp(deep, a / 0.95).multiplyScalar(0.9 + rough * 0.2)),
        arch(c, Math.PI - 0.95, Math.PI, false, (_l, a, rough) => tmp.copy(dark).lerp(deep, (Math.PI - a) / 0.95).multiplyScalar(0.9 + rough * 0.2))])!;
      walls.computeVertexNormals();
      this.group.add(new THREE.Mesh(walls, mat));
      // crystals along both walls, leaning in
      const place = (geo: THREE.BufferGeometry, m: THREE.Material, n: number, size: [number, number], across: [number, number], colors?: THREE.Color[], lean = 0.35) => {
        const im = new THREE.InstancedMesh(geo, m, n), M = new THREE.Matrix4();
        for (let i = 0; i < n; i++) {
          const side = r() < 0.5 ? -1 : 1, lx = (r() - 0.5) * c.L * 0.92, lz = side * c.w * (across[0] + (across[1] - across[0]) * r());
          const s = size[0] + (size[1] - size[0]) * r();
          M.compose(new THREE.Vector3(c.x + lx * c.c - lz * c.s, c.floor - s * 0.05, c.z + lx * c.s + lz * c.c),
            new THREE.Quaternion().setFromEuler(new THREE.Euler((r() - 0.5) * lean, r() * 6.28, (r() - 0.5) * lean)), new THREE.Vector3(s, s, s));
          im.setMatrixAt(i, M);
          if (colors) im.setColorAt(i, colors[Math.floor(r() * colors.length)]);
        }
        im.frustumCulled = false;
        this.group.add(im);
      };
      const n = Math.round(c.L / c.w * 1.3);
      place(crystalGeo, glow, Math.min(40, n + 6), [c.w * 0.25, c.w * 0.7], [0.6, 0.95], CRYSTAL, 0.6);
      place(stalGeo, new THREE.MeshLambertMaterial({ vertexColors: true }), Math.min(30, Math.round(n * 0.7) + 3), [c.H * 0.15, c.H * 0.45], [0.5, 0.9]);
      place(opts.mushroom, glow, Math.min(40, n + 4), [c.w * 0.06, c.w * 0.18], [0.3, 0.9], [new THREE.Color('#6af0ff'), new THREE.Color('#b08aff'), new THREE.Color('#7dffb0')], 0.2);
      // soft glows in the dark
      for (let i = 0; i < Math.min(10, 3 + Math.round(c.L / 20)); i++) {
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: opts.dot, color: CRYSTAL[i % CRYSTAL.length], transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
        const lx = (r() - 0.5) * c.L * 0.85, lz = (r() < 0.5 ? -1 : 1) * c.w * 0.7;
        sp.position.set(c.x + lx * c.c - lz * c.s, c.floor + c.w * 0.4, c.z + lx * c.s + lz * c.c); sp.scale.setScalar(c.w * 1.6);
        this.group.add(sp);
      }
      // a pile of gold in the middle, by the wall
      const pile = new THREE.Group();
      for (let i = 0; i < 14; i++) {
        const b = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 0), gold), s = c.w * (0.05 + r() * 0.07);
        b.scale.setScalar(s); b.position.set((r() - 0.5) * c.w * 0.45, s * 0.6 + (i > 9 ? c.w * 0.08 : 0), (r() - 0.5) * c.w * 0.3);
        pile.add(b);
      }
      const lz = c.w * 0.62;
      pile.position.set(c.x - lz * c.s, c.floor, c.z + lz * c.c);
      this.group.add(pile);
    });
  }

  /** lift the roof off the cave he's in (or the camera's in) */
  update(px: number, py: number, pz: number, cx: number, cy: number, cz: number) {
    this.inside = caveAt(px, pz, py);
    CAVES.forEach((c, i) => {
      const camIn = (() => { const [lx, lz] = local(c, cx, cz); return Math.abs(lx) < c.L / 2 + 1 && Math.abs(lz) < outerW(c, lx) + 1 && cy < roofAt(cx, cz) + 1; })();
      this.shells[i].visible = this.inside !== c && !camIn;
    });
  }
}
