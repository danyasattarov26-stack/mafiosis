/*
  Plants and rocks from Polyfork's prehistoric kits (see CREDITS.md): tree ferns, palms, cycads,
  fern clumps, boulders, beach grass, a dinosaur nest, giant monkey-puzzle trees, ginkgos and horsetails,
  and stalagmites and crystals for the caves. Each becomes one geometry
  (vertex colours, one unit tall, standing on 0, centred) so the island can scatter thousands of them.
*/
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const NATURE_FILES = ['treeFern', 'chileanPalm', 'palmTree', 'cycad', 'fernClump', 'tropicalFernBush', 'fernCoveredBoulder', 'basaltBoulder', 'beachGrassTuft', 'dinosaurNest', 'araucaria', 'ginkgo', 'horsetail', 'stalagmite', 'crystal'] as const;
export type NatureKind = typeof NATURE_FILES[number];
export const NATURE: Partial<Record<NatureKind, THREE.BufferGeometry>> = {};

let loading: Promise<void> | null = null;
/** load them all (about 950 KB); the island falls back to simple shapes for any that fail */
export function loadNature(): Promise<void> {
  if (loading) return loading;
  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
  loading = Promise.all(NATURE_FILES.map(async name => {
    try {
      const gltf = await loader.loadAsync(`./nature/${name}.glb`);
      gltf.scene.updateMatrixWorld(true);
      const parts: THREE.BufferGeometry[] = [];
      gltf.scene.traverse(o => {
        const m = o as THREE.Mesh; if (!m.isMesh) return;
        let g = m.geometry.clone();
        for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'color') g.deleteAttribute(k);
        // plain float attributes first (the files store them packed in 16 bits, which would clamp
        // the moment they're moved or scaled), so every part also merges
        for (const k of ['position', 'normal', 'color']) {
          const a = g.getAttribute(k); if (!a) continue;
          const f = new Float32Array(a.count * 3);
          for (let i = 0; i < a.count; i++) { f[i * 3] = a.getX(i); f[i * 3 + 1] = a.getY(i); f[i * 3 + 2] = a.getZ(i); }
          g.setAttribute(k, new THREE.BufferAttribute(f, 3));
        }
        g.applyMatrix4(m.matrixWorld);
        if (!g.getAttribute('color')) { const c = new Float32Array(g.getAttribute('position').count * 3).fill(0.7); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); }
        if (g.index) g = g.toNonIndexed();
        parts.push(g);
      });
      const g = parts.length > 1 ? mergeGeometries(parts, false)! : parts[0];
      g.computeBoundingBox();
      const b = g.boundingBox!, h = b.max.y - b.min.y || 1;
      g.translate(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2);
      g.scale(1 / h, 1 / h, 1 / h);
      if (!g.getAttribute('normal')) g.computeVertexNormals();
      g.computeBoundingSphere();
      NATURE[name] = g;
    } catch (e) { console.warn('nature', name, e); }
  })).then(() => undefined);
  return loading;
}
