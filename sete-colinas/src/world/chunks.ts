// Streams 250 m chunks: terrain LOD meshes, physics colliders near the player, and instanced city tiers.
import * as THREE from "three";
import type RAPIER from "@dimforge/rapier3d-compat";
import { SETTINGS } from "../core/settings";
import { IS_TOUCH, CHUNKS_X, CHUNKS_Z, CHUNK_COUNT, CHUNK_SIZE, HEIGHT_RES, PHYSICS_RADIUS, WORLD_D, WORLD_W, WORLD_X0, WORLD_Z0 } from "../config";
import { R, world, groups, G_STATIC } from "../core/physics";
import { chunkAt, ChunkData, type Building, type Lamp } from "./cityGen";
import { heightAt } from "./heightmap";
import { collapsed, felled, ruin } from "./ruin";
import { CityRenderer } from "./cityRender";
import { CityModels } from "./cityModels";
import { CELLS, chunkHeightsForPhysics, makeTerrainMesh, buildTerrainGeometry, buildOuterLand, makeTerrainMaterial } from "./terrain";
import { buildChunkMask } from "./raster";
import { buildChunkMarkings } from "./markings";

/** rot: yaw; pitch (optional): nose-up tilt about the box's local x, for sloped bridge decks */
export interface StaticBox { x: number; y: number; z: number; hx: number; hy: number; hz: number; rot: number; pitch?: number; }
const _e = new THREE.Euler(0, 0, 0, "YXZ"), _q = new THREE.Quaternion();
/** Extra colliders (landmarks, props) registered per chunk. */
export const chunkBoxes: StaticBox[][] = Array.from({ length: CHUNK_COUNT }, () => []);
export function addStaticBox(b: StaticBox) {
  const i = Math.min(CHUNKS_X - 1, Math.max(0, Math.floor((b.x - WORLD_X0) / CHUNK_SIZE)));
  const j = Math.min(CHUNKS_Z - 1, Math.max(0, Math.floor((b.z - WORLD_Z0) / CHUNK_SIZE)));
  chunkBoxes[j * CHUNKS_X + i].push(b);
}

interface Chunk {
  i: number; j: number; cx: number; cz: number;
  terrain: THREE.Mesh | null; step: number; marks: THREE.Mesh | null;
  lod: number; // 0 near, 1 mid, 2 far, 3 hidden
  physics: RAPIER.Collider[] | null;
}

export class ChunkManager {
  chunks: Chunk[] = [];
  private far: { mesh: THREE.Mesh; i: number; j: number; nx: number; nz: number; x0: number; z0: number; x1: number; z1: number; coarse: THREE.BufferGeometry; fine: THREE.BufferGeometry | null }[] = [];
  private nearMask: THREE.DataTexture;
  private maskData = new Uint8Array(CHUNK_COUNT);
  private dirtyTiers = true;
  private lastTierKey = "";
  nearDist = 300; midDist = 900; viewDist = 3000;
  private midMat = makeTerrainMaterial();
  activeBodies = 0;
  lastWorkMs = 0;

  constructor(private scene: THREE.Scene, private city: CityRenderer, private models: CityModels) {
    for (let j = 0; j < CHUNKS_Z; j++) for (let i = 0; i < CHUNKS_X; i++) {
      this.chunks.push({ i, j, cx: WORLD_X0 + (i + 0.5) * CHUNK_SIZE, cz: WORLD_Z0 + (j + 0.5) * CHUNK_SIZE, terrain: null, step: 0, marks: null, lod: 3, physics: null });
    }
    // far terrain: one mesh for the whole map at 40 m resolution; hides itself under detailed chunks
    this.nearMask = new THREE.DataTexture(this.maskData, CHUNKS_X, CHUNKS_Z, THREE.RedFormat, THREE.UnsignedByteType);
    this.nearMask.magFilter = THREE.NearestFilter; this.nearMask.minFilter = THREE.NearestFilter;
    const farMat = makeTerrainMaterial();
    const baseCompile = farMat.onBeforeCompile;
    farMat.onBeforeCompile = (sh, r) => {
      baseCompile.call(farMat, sh, r);
      sh.uniforms.uChunks = { value: this.nearMask };
      sh.fragmentShader = sh.fragmentShader.replace("uniform sampler2D uLand;", "uniform sampler2D uLand; uniform sampler2D uChunks;")
        .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>
          if (texture2D(uChunks, (vWPos.xz - vec2(${WORLD_X0.toFixed(1)}, ${WORLD_Z0.toFixed(1)})) / vec2(${WORLD_W.toFixed(1)}, ${WORLD_D.toFixed(1)})).r > 0.5) discard;`);
    };
    farMat.customProgramCacheKey = () => "farTerrain";
    // the whole map in 4.5 km tiles: only those in view are drawn, and distant ones far more coarsely
    const T = 14;
    for (let j = 0; j < CHUNKS_Z; j += T) for (let i = 0; i < CHUNKS_X; i += T) {
      const nx = Math.min(T, CHUNKS_X - i), nz = Math.min(T, CHUNKS_Z - j), x0 = WORLD_X0 + i * CHUNK_SIZE, z0 = WORLD_Z0 + j * CHUNK_SIZE;
      const mesh = new THREE.Mesh(buildTerrainGeometry(i, j, 16, nx, nz), farMat);
      mesh.position.set(x0, -0.05, z0); mesh.matrixAutoUpdate = false; mesh.updateMatrix(); scene.add(mesh);
      this.far.push({ mesh, i, j, nx, nz, x0, z0, x1: x0 + nx * CHUNK_SIZE, z1: z0 + nz * CHUNK_SIZE, coarse: mesh.geometry, fine: null });
    }
    scene.add(buildOuterLand());
  }

  private chunkDist(c: Chunk, x: number, z: number) {
    const dx = Math.max(Math.abs(x - c.cx) - CHUNK_SIZE / 2, 0), dz = Math.max(Math.abs(z - c.cz) - CHUNK_SIZE / 2, 0);
    return Math.hypot(dx, dz);
  }

  /** Synchronously make the chunks around a point physical (spawns, teleports). */
  ensurePhysics(x: number, z: number) {
    for (const c of this.chunks) if (this.chunkDist(c, x, z) < 60 && !c.physics) this.loadPhysics(c);
  }

  update(cam: THREE.Vector3, player: THREE.Vector3, budgetMs = 4) {
    const t0 = performance.now();
    const fineR = Math.max(this.viewDist * 1.25, 2500);
    for (const f of this.far) {
      const d = Math.hypot(Math.max(f.x0 - cam.x, cam.x - f.x1, 0), Math.max(f.z0 - cam.z, cam.z - f.z1, 0));
      if (d < fineR) { f.fine ??= buildTerrainGeometry(f.i, f.j, IS_TOUCH ? 8 : 4, f.nx, f.nz); f.mesh.geometry = f.fine; }
      else if (d > fineR + 800 && f.fine) { f.mesh.geometry = f.coarse; f.fine.dispose(); f.fine = null; }
    }
    // decide LODs
    const work: { d: number; f: () => void }[] = [];
    let tierKey = "";
    for (const c of this.chunks) {
      const d = this.chunkDist(c, cam.x, cam.z);
      const lod = d < this.nearDist ? 0 : d < this.midDist ? 1 : d < this.viewDist ? 2 : 3;
      tierKey += lod;
      if (lod !== c.lod) { c.lod = lod; this.dirtyTiers = true; }
      const wantStep = lod === 0 ? 1 : lod === 1 ? 2 : 0;
      if (wantStep !== c.step) work.push({ d, f: () => this.setTerrain(c, wantStep) });
      const pd = this.chunkDist(c, player.x, player.z);
      const PR = Math.max(PHYSICS_RADIUS, SETTINGS.sim + 50);
      if (pd < PR && !c.physics) work.push({ d: pd - 1000, f: () => this.loadPhysics(c) });
      else if (pd > PR + 60 && c.physics) work.push({ d: pd, f: () => this.unloadPhysics(c) });
    }
    // nearest work first
    work.sort((a, b) => a.d - b.d);
    for (const w of work) {
      w.f();
      if (performance.now() - t0 > budgetMs) break;
    }
    if (this.dirtyTiers && tierKey !== this.lastTierKey) {
      this.lastTierKey = tierKey;
      this.dirtyTiers = false;
      const near: ChunkData[] = [], mid: ChunkData[] = [], far: ChunkData[] = [], trees: ChunkData[] = [], lamps: ChunkData[] = [];
      for (const c of this.chunks) {
        if (c.lod === 3) continue;
        const cd = chunkAt(c.j * CHUNKS_X + c.i);
        if (c.lod === 0) { near.push(cd); lamps.push(cd); }
        else if (c.lod === 1) mid.push(cd);
        else if (c.lod === 2) { (cd as { _d?: number })._d = this.chunkDist(c, cam.x, cam.z); far.push(cd); }
        if (c.lod <= 1) trees.push(cd);
      }
      // nearest first, so a full buffer drops the farthest buildings
      far.sort((a, b) => ((a as { _d?: number })._d ?? 0) - ((b as { _d?: number })._d ?? 0));
      this.city.rebuild(near, mid, far, trees, lamps);
      this.models.update(this.chunks.map((c) => c.lod));
    }
    this.lastWorkMs = performance.now() - t0;
  }

  private setTerrain(c: Chunk, step: number) {
    if (c.terrain) {
      this.scene.remove(c.terrain); c.terrain.geometry.dispose();
      if (c.terrain.material !== this.midMat) { const m = c.terrain.material as THREE.Material; (m.userData.maskTex as THREE.Texture | undefined)?.dispose(); m.dispose(); }
      c.terrain = null;
    }
    if (c.marks) { this.scene.remove(c.marks); c.marks.geometry.dispose(); c.marks = null; }
    c.step = step;
    this.maskData[c.j * CHUNKS_X + c.i] = step ? 255 : 0;
    this.nearMask.needsUpdate = true;
    if (!step) return;
    let mat: THREE.Material = this.midMat;
    if (step === 1) {
      // up close: the chunk's own sharp road and calçada mask, and painted road markings
      const tex = buildChunkMask(c.i, c.j);
      mat = makeTerrainMaterial({ tex, ox: WORLD_X0 + c.i * CHUNK_SIZE, oz: WORLD_Z0 + c.j * CHUNK_SIZE });
      mat.userData.maskTex = tex;
      c.marks = buildChunkMarkings(c.i, c.j);
      if (c.marks) this.scene.add(c.marks);
    }
    c.terrain = makeTerrainMesh(c.i, c.j, step, mat);
    this.scene.add(c.terrain);
  }

  private walls = new Map<Building | Lamp, RAPIER.Collider>();
  /** what's left of a building to climb over */
  private heap(b: Building) {
    const w = b.w / 2, d = b.d / 2, H = 0.7 + Math.min(1.5, b.h * 0.13), p = new Float32Array([-w, -0.5, -d, w, -0.5, -d, w, -0.5, d, -w, -0.5, d, -w * 0.45, H, -d * 0.45, w * 0.45, H, -d * 0.45, w * 0.45, H, d * 0.45, -w * 0.45, H, d * 0.45]), g = heightAt(b.x, b.z);
    return world.createCollider(R.ColliderDesc.convexHull(p)!.setTranslation(b.x, g, b.z).setRotation({ x: 0, y: Math.sin(b.rot / 2), z: 0, w: Math.cos(b.rot / 2) }).setCollisionGroups(groups(G_STATIC, 0xffff)));
  }
  /** swap a wall or a post that has just gone for what's left of it */
  drop(b: Building | Lamp) {
    const col = this.walls.get(b); if (!col) return; const c = this.chunks.find((q) => q.physics?.includes(col)); this.walls.delete(b); if (!c) return;
    world.removeCollider(col, true); const i = c.physics!.indexOf(col); if ("seed" in b) c.physics![i] = this.heap(b as Building); else { c.physics!.splice(i, 1); this.activeBodies--; }
  }
  /** everything drawn and solid again from scratch */
  renew() { for (const c of this.chunks) if (c.physics) { this.unloadPhysics(c); this.loadPhysics(c); } this.models.restore(); this.dirtyTiers = true; this.lastTierKey = ""; }

  private loadPhysics(c: Chunk) {
    const cols: RAPIER.Collider[] = [];
    const n = CELLS;
    const hf = R.ColliderDesc.heightfield(n, n, chunkHeightsForPhysics(c.i, c.j), { x: CHUNK_SIZE, y: 1, z: CHUNK_SIZE })
      .setTranslation(c.cx, 0, c.cz).setFriction(0.9).setCollisionGroups(groups(G_STATIC, 0xffff));
    cols.push(world.createCollider(hf));
    const cd = chunkAt(c.j * CHUNKS_X + c.i);
    for (const b of cd.buildings) {
      if (ruin.on && collapsed(b) > 0) { cols.push(this.heap(b)); continue; }
      const s = Math.sin(b.rot / 2), co = Math.cos(b.rot / 2);
      cols.push(world.createCollider(R.ColliderDesc.cuboid(b.w / 2, b.h / 2, b.d / 2).setTranslation(b.x, b.y0 + b.h / 2, b.z).setRotation({ x: 0, y: s, z: 0, w: co }).setCollisionGroups(groups(G_STATIC, 0xffff)))); this.walls.set(b, cols[cols.length - 1]);
    }
    for (const lp of cd.lamps) if (!ruin.on || !felled(lp.x, lp.z, 0.35)) { cols.push(world.createCollider(R.ColliderDesc.cuboid(0.12, 2.3, 0.12).setTranslation(lp.x, lp.y + 2.3, lp.z).setCollisionGroups(groups(G_STATIC, 0xffff)))); this.walls.set(lp, cols[cols.length - 1]); }
    for (const b of chunkBoxes[c.j * CHUNKS_X + c.i]) {
      _q.setFromEuler(_e.set(b.pitch ?? 0, b.rot, 0));
      cols.push(world.createCollider(R.ColliderDesc.cuboid(b.hx, b.hy, b.hz).setTranslation(b.x, b.y, b.z).setRotation({ x: _q.x, y: _q.y, z: _q.z, w: _q.w }).setFriction(0.9).setCollisionGroups(groups(G_STATIC, 0xffff))));
    }
    c.physics = cols;
    this.activeBodies += cols.length;
  }

  private unloadPhysics(c: Chunk) {
    if (!c.physics) return;
    for (const col of c.physics) world.removeCollider(col, false);
    const cd = chunkAt(c.j * CHUNKS_X + c.i); for (const b of cd.buildings) this.walls.delete(b); for (const l of cd.lamps) this.walls.delete(l);
    this.activeBodies -= c.physics.length;
    c.physics = null;
  }

  get loadedPhysicsChunks() { return this.chunks.filter((c) => c.physics).length; }
}
