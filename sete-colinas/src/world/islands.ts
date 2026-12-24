// Madeira and São Miguel (Azores): real terrain (terrarium elevation) and real building footprints (Overture),
// baked by tools/osm/islands.py. They sit in the ocean west of Lisbon (not 1000 km away: floats stay precise),
// load only when you fly there, and stream like the city: terrain tiles with LOD, instanced houses up close,
// colliders for the houses around you and one heightfield for the whole island.
import * as THREE from "three";
import type RAPIER from "@dimforge/rapier3d-compat";
import { R, world, groups, G_STATIC } from "../core/physics";
import { SETTINGS } from "../core/settings";
import { binFile } from "./data";
import { setOutsideHeight } from "./heightmap";

export interface IslandMeta {
  key: string; name: string; x0: number; z0: number; x1: number; z1: number;
  airport: { name: string; x: number; z: number; yaw: number };
  towns: [string, number, number][];
}

const TILE = 128; // cells per terrain tile
const WALL = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
const ROOF = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1).rotateY(Math.PI / 4).translate(0, 0.5, 0);
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color(), _y = new THREE.Vector3(0, 1, 0);

interface Tile { i: number; j: number; mesh: THREE.Mesh | null; step: number; houses: THREE.Group | null; bld: number[] }

class Island {
  nx = 0; nz = 0; res = 30; x0 = 0; z0 = 0;
  h = new Float32Array(0);
  B = new Float32Array(0); K = new Uint8Array(0); base = new Float32Array(0);
  group = new THREE.Group();
  tiles: Tile[] = [];
  tx = 0; tz = 0;
  mat: THREE.MeshStandardMaterial;
  ground: RAPIER.Collider | null = null;
  near = new Map<number, RAPIER.Collider>();
  private lastX = Infinity; private lastZ = Infinity;
  constructor(public meta: IslandMeta, buf: ArrayBuffer, public tex: THREE.Texture) {
    const v = new DataView(buf);
    this.nx = v.getUint32(4, true); this.nz = v.getUint32(8, true); this.res = v.getUint32(12, true);
    this.x0 = v.getFloat32(16, true); this.z0 = v.getFloat32(20, true);
    const n = this.nx * this.nz, hd = new Int16Array(buf.slice(24, 24 + n * 2));
    this.h = new Float32Array(n);
    for (let k = 0; k < n; k++) this.h[k] = hd[k] / 10;
    let o = 24 + n * 2;
    const nb = new DataView(buf, o, 4).getUint32(0, true); o += 4;
    this.B = new Float32Array(buf.slice(o, o + nb * 24)); o += nb * 24;
    this.K = new Uint8Array(buf.slice(o, o + nb));
    this.mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95, metalness: 0 });
    this.tx = Math.ceil((this.nx - 1) / TILE); this.tz = Math.ceil((this.nz - 1) / TILE);
    for (let j = 0; j < this.tz; j++) for (let i = 0; i < this.tx; i++) this.tiles.push({ i, j, mesh: null, step: 0, houses: null, bld: [] });
    // houses: base height (lowest ground under the footprint) and tile buckets
    this.base = new Float32Array(nb);
    for (let k = 0; k < nb; k++) {
      const x = this.B[k * 6], z = this.B[k * 6 + 1], w = this.B[k * 6 + 2] / 2, d = this.B[k * 6 + 3] / 2, r = this.B[k * 6 + 4];
      const c = Math.cos(r), s = Math.sin(r);
      let lo = this.height(x, z);
      for (const [u, q] of [[-w, -d], [w, -d], [w, d], [-w, d]]) lo = Math.min(lo, this.height(x + u * c + q * s, z - u * s + q * c));
      this.base[k] = lo - 0.8;
      const ti = Math.min(this.tx - 1, Math.max(0, Math.floor((x - this.x0) / (this.res * TILE))));
      const tj = Math.min(this.tz - 1, Math.max(0, Math.floor((z - this.z0) / (this.res * TILE))));
      this.tiles[tj * this.tx + ti].bld.push(k);
    }
  }
  get x1() { return this.x0 + (this.nx - 1) * this.res; }
  get z1() { return this.z0 + (this.nz - 1) * this.res; }
  contains(x: number, z: number, pad = 0) { return x > this.x0 - pad && x < this.x1 + pad && z > this.z0 - pad && z < this.z1 + pad; }
  private g(i: number, j: number) {
    i = i < 0 ? 0 : i >= this.nx ? this.nx - 1 : i; j = j < 0 ? 0 : j >= this.nz ? this.nz - 1 : j;
    return this.h[j * this.nx + i];
  }
  /** same triangles as the mesh and Rapier's heightfield */
  height(x: number, z: number) {
    const fx = (x - this.x0) / this.res, fz = (z - this.z0) / this.res;
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
    const h00 = this.g(i, j), h10 = this.g(i + 1, j), h01 = this.g(i, j + 1), h11 = this.g(i + 1, j + 1);
    if (u > v) return h00 + (h10 - h00) * u + (h11 - h10) * v;
    return h00 + (h11 - h01) * u + (h01 - h00) * v;
  }

  private tileMesh(t: Tile, step: number) {
    const i0 = t.i * TILE, j0 = t.j * TILE, i1 = Math.min(this.nx - 1, i0 + TILE), j1 = Math.min(this.nz - 1, j0 + TILE);
    const cols = Math.ceil((i1 - i0) / step) + 1, rows = Math.ceil((j1 - j0) / step) + 1;
    // grid plus a skirt round the edge (hides cracks between tiles at different steps)
    const nv = cols * rows + 2 * (cols + rows);
    const pos = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), idx: number[] = [];
    const ox = this.x0 + i0 * this.res, oz = this.z0 + j0 * this.res, W = (this.nx - 1) * this.res, D = (this.nz - 1) * this.res;
    const put = (k: number, gi: number, gj: number, drop: number) => {
      const x = this.x0 + gi * this.res, z = this.z0 + gj * this.res;
      pos[k * 3] = x - ox; pos[k * 3 + 1] = this.g(gi, gj) - drop; pos[k * 3 + 2] = z - oz;
      uv[k * 2] = (x - this.x0) / W; uv[k * 2 + 1] = 1 - (z - this.z0) / D;
    };
    const gi = (c: number) => Math.min(i1, i0 + c * step), gj = (r: number) => Math.min(j1, j0 + r * step);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) put(r * cols + c, gi(c), gj(r), 0);
    for (let r = 0; r + 1 < rows; r++) for (let c = 0; c + 1 < cols; c++) {
      const a = r * cols + c, b = a + 1, cc = a + cols, d = cc + 1;
      idx.push(a, cc, d, a, d, b);
    }
    let k = cols * rows;
    const skirt = (edge: number[]) => {
      const s0 = k;
      for (const e of edge) { const p = e; put(k, Math.round((pos[p * 3] + ox - this.x0) / this.res), Math.round((pos[p * 3 + 2] + oz - this.z0) / this.res), 25); k++; }
      for (let n = 0; n + 1 < edge.length; n++) { const a = edge[n], b = edge[n + 1], sa = s0 + n, sb = s0 + n + 1; idx.push(a, sa, sb, a, sb, b, a, sb, sa, a, b, sb); }
    };
    skirt(Array.from({ length: cols }, (_, c) => c));
    skirt(Array.from({ length: cols }, (_, c) => (rows - 1) * cols + c));
    skirt(Array.from({ length: rows }, (_, r) => r * cols));
    skirt(Array.from({ length: rows }, (_, r) => r * cols + cols - 1));
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos.subarray(0, k * 3), 3));
    g.setAttribute("uv", new THREE.BufferAttribute(uv.subarray(0, k * 2), 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, this.mat);
    m.position.set(ox, 0, oz); m.receiveShadow = true; m.matrixAutoUpdate = false; m.updateMatrix();
    return m;
  }

  private housesOf(t: Tile) {
    const n = t.bld.length, grp = new THREE.Group();
    if (!n) return grp;
    const walls = new THREE.InstancedMesh(WALL, new THREE.MeshStandardMaterial({ roughness: 0.85 }), n);
    const pitched = t.bld.filter((k) => this.K[k]);
    const roofs = new THREE.InstancedMesh(ROOF, new THREE.MeshStandardMaterial({ roughness: 0.8 }), Math.max(1, pitched.length));
    const azores = this.meta.key === "azores";
    t.bld.forEach((k, n) => {
      const x = this.B[k * 6], z = this.B[k * 6 + 1], w = this.B[k * 6 + 2], d = this.B[k * 6 + 3], r = this.B[k * 6 + 4], hh = this.B[k * 6 + 5];
      const y0 = this.base[k], top = this.height(x, z) + hh;
      _q.setFromAxisAngle(_y, r);
      walls.setMatrixAt(n, _m.compose(_p.set(x, y0, z), _q, _s.set(w, top - y0, d)));
      const sd = ((x * 7.13 + z * 3.71) % 1 + 1) % 1;
      walls.setColorAt(n, _c.setHex(azores ? (sd < 0.75 ? 0xf4f2ec : [0xe9d8a6, 0xd8e4ea, 0xf0d5c8][Math.floor(sd * 12) % 3]) : (sd < 0.6 ? 0xf6f3ea : [0xf3e2b3, 0xf1d0b8, 0xe7e1d2][Math.floor(sd * 12) % 3])));
    });
    pitched.forEach((k, n) => {
      const x = this.B[k * 6], z = this.B[k * 6 + 1], w = this.B[k * 6 + 2], d = this.B[k * 6 + 3], r = this.B[k * 6 + 4], hh = this.B[k * 6 + 5];
      _q.setFromAxisAngle(_y, r);
      roofs.setMatrixAt(n, _m.compose(_p.set(x, this.height(x, z) + hh, z), _q, _s.set(w * 1.06, Math.min(w, d) * 0.32, d * 1.06)));
      roofs.setColorAt(n, _c.setHex([0xb8532d, 0xc2643a, 0xa8482a][n % 3]));
    });
    roofs.count = pitched.length;
    for (const im of [walls, roofs]) { im.computeBoundingSphere(); im.castShadow = true; im.receiveShadow = true; grp.add(im); }
    return grp;
  }

  /** stream tiles and colliders around (x, z) */
  update(x: number, z: number, physics: boolean) {
    const far = Math.max(3000, SETTINGS.render * 1.4) + 2500;
    const tw = TILE * this.res;
    for (const t of this.tiles) {
      const cx = this.x0 + (t.i + 0.5) * tw, cz = this.z0 + (t.j + 0.5) * tw;
      const d = Math.max(0, Math.hypot(cx - x, cz - z) - tw * 0.7);
      const step = d > far ? 0 : d < 900 ? 1 : d < 3000 ? 2 : d < 7000 ? 4 : 8;
      if (step !== t.step) {
        if (t.mesh) { this.group.remove(t.mesh); t.mesh.geometry.dispose(); t.mesh = null; }
        if (step) { t.mesh = this.tileMesh(t, step); this.group.add(t.mesh); }
        t.step = step;
      }
      const showH = d < 2200;
      if (showH && !t.houses) { t.houses = this.housesOf(t); this.group.add(t.houses); }
      if (t.houses) t.houses.visible = showH;
    }
    // physics: the ground heightfield while you're anywhere near, colliders for houses within 120 m
    const close = this.contains(x, z, 6000);
    if (physics && close && !this.ground) {
      const cols = this.nx - 1, rows = this.nz - 1, hf = new Float32Array(this.nx * this.nz);
      for (let i = 0; i < this.nx; i++) for (let j = 0; j < this.nz; j++) hf[i * this.nz + j] = this.h[j * this.nx + i];
      this.ground = world.createCollider(R.ColliderDesc.heightfield(rows, cols, hf, { x: cols * this.res, y: 1, z: rows * this.res })
        .setTranslation((this.x0 + this.x1) / 2, 0, (this.z0 + this.z1) / 2).setFriction(0.9).setCollisionGroups(groups(G_STATIC, 0xffff)));
    } else if ((!close || !physics) && this.ground) { world.removeCollider(this.ground, false); this.ground = null; }
    if (Math.hypot(x - this.lastX, z - this.lastZ) > 15) {
      this.lastX = x; this.lastZ = z;
      const want = new Set<number>();
      if (physics && this.contains(x, z, 200)) {
        const ti = Math.floor((x - this.x0) / tw), tj = Math.floor((z - this.z0) / tw);
        for (let j = tj - 1; j <= tj + 1; j++) for (let i = ti - 1; i <= ti + 1; i++) {
          const t = this.tiles[j * this.tx + i];
          if (!t || i < 0 || i >= this.tx) continue;
          for (const k of t.bld) if (Math.abs(this.B[k * 6] - x) < 130 && Math.abs(this.B[k * 6 + 1] - z) < 130) want.add(k);
        }
      }
      for (const [k, c] of this.near) if (!want.has(k)) { world.removeCollider(c, false); this.near.delete(k); }
      for (const k of want) {
        if (this.near.has(k)) continue;
        const bx = this.B[k * 6], bz = this.B[k * 6 + 1], w = this.B[k * 6 + 2], d = this.B[k * 6 + 3], r = this.B[k * 6 + 4];
        const y0 = this.base[k], top = this.height(bx, bz) + this.B[k * 6 + 5];
        this.near.set(k, world.createCollider(R.ColliderDesc.cuboid(w / 2, (top - y0) / 2, d / 2).setTranslation(bx, (y0 + top) / 2, bz)
          .setRotation({ x: 0, y: Math.sin(r / 2), z: 0, w: Math.cos(r / 2) }).setCollisionGroups(groups(G_STATIC, 0xffff))));
      }
    }
  }
}

export class Islands {
  meta: IslandMeta[] = [];
  loaded = new Map<string, Island>();
  private loading = new Map<string, Promise<Island>>();
  constructor(private scene: THREE.Scene) {
    setOutsideHeight((x, z) => { for (const isl of this.loaded.values()) if (isl.contains(x, z)) return isl.height(x, z); return null; });
    (window as any).__islands = this;
  }
  private ready: Promise<void> | null = null;
  init() {
    return (this.ready ??= fetch(`${import.meta.env.BASE_URL}data/islands.json`).then((r) => r.json()).then((m: IslandMeta[]) => { this.meta = m; }));
  }
  load(key: string): Promise<Island> {
    const have = this.loaded.get(key);
    if (have) return Promise.resolve(have);
    let p = this.loading.get(key);
    if (!p) {
      p = this.init().then(() => Promise.all([
        binFile(`isl_${key}.bin`),
        new THREE.TextureLoader().loadAsync(`${import.meta.env.BASE_URL}data/isl_${key}.jpg`),
      ])).then(([buf, tex]) => {
        const m = this.meta.find((i) => i.key === key)!;
        tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
        const isl = new Island(m, buf, tex);
        this.scene.add(isl.group);
        this.loaded.set(key, isl);
        return isl;
      });
      this.loading.set(key, p);
    }
    return p;
  }
  /** the island (meta) whose box holds (x, z) */
  at(x: number, z: number, pad = 0) { return this.meta.find((m) => x > m.x0 - pad && x < m.x1 + pad && z > m.z0 - pad && z < m.z1 + pad) ?? null; }
  /** "Funchal", "Ponta Delgada"…: the nearest town within 6 km, else the island's name */
  nameAt(x: number, z: number) {
    const m = this.at(x, z, 4000);
    if (!m) return null;
    let best = m.name, bd = 6000;
    for (const [n, tx, tz] of m.towns) { const d = Math.hypot(tx - x, tz - z); if (d < bd) { bd = d; best = n; } }
    return best;
  }
  /** the island's ground picture into the minimap (centred on x, z, k px per metre) */
  drawMini(g: CanvasRenderingContext2D, x: number, z: number, k: number) {
    if (x > -37000) return false;
    for (const isl of this.loaded.values()) {
      if (!isl.contains(x, z, 30000)) continue;
      const img = isl.tex.image as CanvasImageSource;
      g.imageSmoothingEnabled = true;
      g.drawImage(img, (isl.x0 - x) * k, (isl.z0 - z) * k, (isl.x1 - isl.x0) * k, (isl.z1 - isl.z0) * k);
      return true;
    }
    return x < -37000;
  }
  update(x: number, z: number, physics = true) {
    for (const [, isl] of this.loaded) {
      const near = isl.contains(x, z, 40000);
      isl.group.visible = near;
      if (near) isl.update(x, z, physics);
    }
    // fly or sail close enough and it loads by itself
    for (const m of this.meta) if (!this.loaded.has(m.key) && x > m.x0 - 25000 && x < m.x1 + 25000 && z > m.z0 - 25000 && z < m.z1 + 25000) void this.load(m.key);
  }
}
