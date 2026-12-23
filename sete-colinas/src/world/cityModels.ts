// Draws every Patch model instance (buildings, landmarks, street props) through one BatchedMesh per kit.
// All instances are added once at start; streaming only flips their visibility per chunk.
import * as THREE from "three";
import { CHUNK_COUNT } from "../config";
import { chunkData, type Building } from "./cityGen";
import { Group, makeGroupMaterial, prepared } from "./kits";

const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), S = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), C = new THREE.Color();

interface Inst { mesh: THREE.BatchedMesh; id: number; always: boolean; gone?: boolean }

export class CityModels {
  batches = new Map<Group, THREE.BatchedMesh>();
  private perChunk: Inst[][] = []; private of = new Map<Building, Inst>();
  /** take a building down, or put them all back up */
  drop(b: Building) { const i = this.of.get(b); if (i) { i.gone = true; i.mesh.setVisibleAt(i.id, false); } }
  restore() { for (const i of this.of.values()) if (i.gone) i.gone = false; this.shown.fill(-1); }
  private shown: number[] = []; // per chunk: 0 hidden, 1 landmarks only, 2 all

  constructor(scene: THREE.Scene, shadows: boolean) {
    type Item = { key: string; x: number; y: number; z: number; rot: number; s: number; tint: number; always: boolean; b?: Building };
    const items: Item[][] = chunkData.map((cd) => {
      const l: Item[] = [];
      for (const b of cd.buildings) if (b.model) l.push({ key: b.model, x: b.x, y: b.my!, z: b.z, rot: b.rot, s: b.ms!, tint: b.tint ?? 0xffffff, always: !!b.always, b });
      for (const p of cd.props) l.push({ key: p.key, x: p.x, y: p.y, z: p.z, rot: p.rot, s: p.s, tint: p.tint ?? 0xffffff, always: !!p.always });
      return l;
    });
    // size each kit's batch
    const need = new Map<Group, { inst: number; keys: Set<string> }>();
    for (const l of items) for (const it of l) {
      const p = prepared.get(it.key);
      if (!p) continue;
      const g = p.def.group;
      if (!need.has(g)) need.set(g, { inst: 0, keys: new Set() });
      const n = need.get(g)!; n.inst++; n.keys.add(it.key);
    }
    for (const [g, n] of need) {
      let v = 0, ix = 0;
      for (const k of n.keys) { const geo = prepared.get(k)!.geometry; v += geo.attributes.position.count; ix += geo.index!.count; }
      const mesh = new THREE.BatchedMesh(n.inst, v, ix, makeGroupMaterial(g));
      for (const k of n.keys) prepared.get(k)!.batchGeomId = mesh.addGeometry(prepared.get(k)!.geometry);
      mesh.castShadow = shadows; mesh.receiveShadow = true;
      mesh.sortObjects = false;
      mesh.frustumCulled = false;
      this.batches.set(g, mesh);
      scene.add(mesh);
    }
    for (const l of items) {
      const list: Inst[] = [];
      for (const it of l) {
        const p = prepared.get(it.key);
        if (!p) continue;
        const mesh = this.batches.get(p.def.group)!;
        const id = mesh.addInstance(p.batchGeomId);
        Q.setFromAxisAngle(Y, it.rot);
        mesh.setMatrixAt(id, M4.compose(V.set(it.x, it.y, it.z), Q, S.setScalar(it.s)));
        mesh.setColorAt(id, C.set(it.tint));
        mesh.setVisibleAt(id, false);
        const inst: Inst = { mesh, id, always: it.always }; list.push(inst); if (it.b) this.of.set(it.b, inst);
      }
      this.perChunk.push(list);
      this.shown.push(0);
    }
  }

  /** lod per chunk: 0 near (everything), 1-2 (landmarks only), 3 hidden */
  update(lods: number[]) {
    for (let c = 0; c < CHUNK_COUNT; c++) {
      const want = lods[c] === 0 ? 2 : lods[c] <= 2 ? 1 : 0;
      if (want === this.shown[c]) continue;
      this.shown[c] = want;
      for (const it of this.perChunk[c]) it.mesh.setVisibleAt(it.id, !it.gone && (want === 2 || (want === 1 && it.always)));
    }
  }
}
