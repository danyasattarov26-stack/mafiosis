// What's left of an aircraft: the model is torn into nose, middle, tail and wings along its own triangles, charred,
// and each piece is a real physics body that keeps the plane's speed, tumbles, burns and ends up lying there.
import * as THREE from "three";
import type RAPIER from "@dimforge/rapier3d-compat";
import { R, world, groups, G_STATIC, G_PLAYER, G_VEHICLE, G_DEBRIS } from "../core/physics";
import { heightAt } from "../world/heightmap";
import type { Fx } from "../game/fx";

/** set by the game: something that flies has just been destroyed */
export const downed: { hook: ((root: THREE.Object3D, vel: THREE.Vector3, length: number) => void) | null } = { hook: null };

interface Piece { g: THREE.Group; body: RAPIER.RigidBody; col: RAPIER.Collider; t: number; burn: number; r: number; hit: boolean; geos: THREE.BufferGeometry[] }
const burnt = new WeakMap<THREE.Material, THREE.Material>();
function char(m: THREE.Material) {
  let c = burnt.get(m) as THREE.MeshStandardMaterial | undefined;
  if (!c) {
    const s = m as THREE.MeshStandardMaterial; c = new THREE.MeshStandardMaterial({ map: s.map ?? null, vertexColors: s.vertexColors, color: (s.color ?? new THREE.Color(1, 1, 1)).clone(), roughness: 0.92, metalness: 0.25, side: THREE.DoubleSide });
    // soot in blotches: bare paint shows through here and there
    c.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vSoot;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvSoot = position;");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vSoot;").replace("#include <color_fragment>", "#include <color_fragment>\nfloat so = sin(vSoot.x * 1.7 + sin(vSoot.z * 1.1) * 2.0) * sin(vSoot.y * 2.3 + vSoot.z * 0.9) + 0.5 * sin(vSoot.z * 5.1 + vSoot.x * 4.3);\ndiffuseColor.rgb *= mix(vec3(0.05, 0.045, 0.04), vec3(0.5), smoothstep(0.25, 0.95, so));");
    };
    burnt.set(m, c);
  }
  return c;
}
const A = new THREE.Vector3(), B = new THREE.Vector3(), Cc = new THREE.Vector3(), Q = new THREE.Quaternion();

export class Wrecks {
  private list: Piece[] = []; private marks: THREE.Mesh[] = []; private soot: THREE.MeshBasicMaterial;
  /** a big piece has hit the ground hard */
  onImpact: ((p: THREE.Vector3, r: number) => void) | null = null;
  constructor(private scene: THREE.Scene, private fx: Fx) {
    const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d")!;
    for (let i = 0; i < 90; i++) { const a = Math.random() * 6.28, d = Math.random() ** 1.3 * 40, r = 10 + Math.random() * 20, x = 64 + Math.cos(a) * d, y = 64 + Math.sin(a) * d, q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, "rgba(10,8,7,.2)"); q.addColorStop(1, "rgba(10,8,7,0)"); g.fillStyle = q; g.fillRect(0, 0, 128, 128); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; this.soot = new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  }
  /** the ground burnt black round (x,z), following its shape */
  scorch(x: number, z: number, r: number) {
    if (heightAt(x, z) < 0.6) return; const g = new THREE.PlaneGeometry(r * 2, r * 2, 14, 14).rotateX(-Math.PI / 2), p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, heightAt(x + p.getX(i), z + p.getZ(i)) + 0.09);
    const m = new THREE.Mesh(g, this.soot); m.position.set(x, 0, z); m.rotation.y = 0; m.renderOrder = 1; this.scene.add(m); this.marks.push(m); if (this.marks.length > 10) { const o = this.marks.shift()!; this.scene.remove(o); o.geometry.dispose(); }
  }
  shatter(root: THREE.Object3D, vel: THREE.Vector3, len: number) {
    root.updateMatrixWorld(true); const inv = root.matrixWorld.clone().invert(), at = root.getWorldPosition(new THREE.Vector3()), rot = root.getWorldQuaternion(new THREE.Quaternion()), rel = new THREE.Matrix4();
    const box = new THREE.Box3(), tris: { m: THREE.Material; g: THREE.BufferGeometry; w: THREE.Matrix4 }[] = [];
    root.traverse((o) => {
      const me = o as THREE.Mesh; if (!me.isMesh || !me.geometry?.attributes.position) return; for (let q: THREE.Object3D | null = me; q && q !== root; q = q.parent) if (!q.visible) return;
      const m = Array.isArray(me.material) ? me.material[0] : me.material; if (!m || m.transparent || (m as THREE.ShaderMaterial).isShaderMaterial) return;
      rel.multiplyMatrices(inv, me.matrixWorld); if (!me.geometry.boundingBox) me.geometry.computeBoundingBox(); box.union(me.geometry.boundingBox!.clone().applyMatrix4(rel)); tris.push({ m, g: me.geometry, w: rel.clone() });
    });
    if (!tris.length) return; const S = box.getSize(new THREE.Vector3()), fw = Math.min(S.x * 0.13, len * 0.09), cz = (box.min.z + box.max.z) / 2;
    // sort every triangle into the part of the aircraft it belongs to; torn edges come for free
    const parts = Array.from({ length: 7 }, () => new Map<THREE.Material, { p: number[]; n: number[]; u: number[]; c: number[] }>()), N = new THREE.Matrix3();
    for (const { m, g, w } of tris) {
      const P = g.attributes.position, No = g.attributes.normal, U = g.attributes.uv, Co = (m as THREE.MeshStandardMaterial).vertexColors ? g.attributes.color : null, I = g.index, n = I ? I.count : P.count; N.getNormalMatrix(w);
      const V = [A, B, Cc];
      for (let i = 0; i + 2 < n; i += 3) {
        const id = [0, 1, 2].map((k) => (I ? I.getX(i + k) : i + k)); id.forEach((q, k) => V[k].fromBufferAttribute(P, q).applyMatrix4(w));
        const x = (A.x + B.x + Cc.x) / 3, z = (A.z + B.z + Cc.z) / 3 - cz, tear = Math.sin(x * 3.1 + z * 2.3) * len * 0.012;
        const k = Math.abs(x) > S.x * 0.33 + tear && z > -S.z * 0.36 ? (x > 0 ? 5 : 6) : Math.abs(x) > fw + tear && z > -S.z * 0.36 ? (x > 0 ? 3 : 4) : z > S.z * 0.2 + tear ? 0 : z < -S.z * 0.24 + tear ? 2 : 1;
        let o = parts[k].get(m); if (!o) parts[k].set(m, (o = { p: [], n: [], u: [], c: [] }));
        for (let q = 0; q < 3; q++) { o.p.push(V[q].x, V[q].y, V[q].z); if (No) { const f = new THREE.Vector3().fromBufferAttribute(No, id[q]).applyMatrix3(N).normalize(); o.n.push(f.x, f.y, f.z); } if (U) o.u.push(U.getX(id[q]), U.getY(id[q])); if (Co) o.c.push(Co.getX(id[q]), Co.getY(id[q]), Co.getZ(id[q])); }
      }
    }
    for (const part of parts) {
      if (!part.size) continue; const bb = new THREE.Box3(); for (const o of part.values()) for (let i = 0; i < o.p.length; i += 3) bb.expandByPoint(A.set(o.p[i], o.p[i + 1], o.p[i + 2]));
      const c = bb.getCenter(new THREE.Vector3()), h = bb.getSize(new THREE.Vector3()).multiplyScalar(0.5); if (h.length() < 0.25) continue;
      const g = new THREE.Group(), geos: THREE.BufferGeometry[] = [];
      for (const [m, o] of part) {
        const b = new THREE.BufferGeometry(); for (let i = 0; i < o.p.length; i += 3) { o.p[i] -= c.x; o.p[i + 1] -= c.y; o.p[i + 2] -= c.z; }
        b.setAttribute("position", new THREE.Float32BufferAttribute(o.p, 3)); if (o.n.length === o.p.length) b.setAttribute("normal", new THREE.Float32BufferAttribute(o.n, 3)); else b.computeVertexNormals(); if (o.u.length) b.setAttribute("uv", new THREE.Float32BufferAttribute(o.u, 2)); if (o.c.length) b.setAttribute("color", new THREE.Float32BufferAttribute(o.c, 3));
        const me = new THREE.Mesh(b, char(m)); me.castShadow = me.receiveShadow = true; g.add(me); geos.push(b);
      }
      const p = c.clone().applyQuaternion(rot).add(at), out = c.clone().applyQuaternion(rot).normalize(), low = p.y - Math.max(0, heightAt(p.x, p.z)) < 14, k = low ? 0.4 : 0.85; p.y = Math.max(p.y, heightAt(p.x, p.z) + 0.6);
      const body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(p.x, p.y, p.z).setRotation(rot).setLinvel(vel.x * k + out.x * 9 + (Math.random() - 0.5) * 8, (low ? Math.abs(vel.y) * 0.25 + 4 + Math.random() * 7 : vel.y) + out.y * 4, vel.z * k + out.z * 9 + (Math.random() - 0.5) * 8).setAngvel({ x: (Math.random() - 0.5) * 5, y: (Math.random() - 0.5) * 3, z: (Math.random() - 0.5) * 5 }).setAngularDamping(0.5).setLinearDamping(0.12).setCcdEnabled(true));
      const col = world.createCollider(R.ColliderDesc.cuboid(Math.max(0.1, h.x * 0.8), Math.max(0.1, h.y * 0.75), Math.max(0.1, h.z * 0.85)).setMass(Math.min(9000, 60 * h.length() ** 2 + 120)).setFriction(0.85).setRestitution(0.12).setCollisionGroups(groups(G_DEBRIS, G_STATIC | G_PLAYER)), body);
      g.position.copy(p); g.quaternion.copy(rot); this.scene.add(g); this.list.push({ g, body, col, t: 0, burn: 14 + Math.random() * 22, r: h.length(), hit: low, geos });
    }
    while (this.list.length > 42) this.drop(0);
  }
  private drop(i: number) { const p = this.list[i]; this.scene.remove(p.g); p.geos.forEach((g) => g.dispose()); world.removeRigidBody(p.body); this.list.splice(i, 1); }
  update(dt: number, focus: THREE.Vector3) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i]; p.t += dt; const b = p.body.translation(), gh = heightAt(b.x, b.z), v = p.body.linvel(), far = Math.hypot(b.x - focus.x, b.z - focus.z);
      if (p.t > 150 || (far > 500 && p.t > 30) || b.y < -14) { this.drop(i); continue; }
      if (!p.hit && b.y < Math.max(0, gh) + p.r * 0.7 + 1) { p.hit = true; if (p.r > 1.5) this.onImpact?.(A.set(b.x, Math.max(0, gh), b.z), p.r); }
      if (gh < 0.3 && b.y < 0.3) { p.body.setLinearDamping(2.2); p.burn = Math.min(p.burn, 1.5); } // into the water: it sinks
      else if (b.y < gh - 0.2) { p.body.setTranslation({ x: b.x, y: gh + 0.4, z: b.z }, true); p.body.setLinvel({ x: v.x * 0.4, y: Math.max(0, -v.y * 0.1), z: v.z * 0.4 }, true); } // no ground colliders this far out
      if (p.t > 1.6 && p.t - dt <= 1.6) p.col.setCollisionGroups(groups(G_DEBRIS | G_VEHICLE, G_STATIC | G_PLAYER | G_VEHICLE));
      const q = p.body.rotation(); p.g.position.set(b.x, b.y, b.z); p.g.quaternion.copy(Q.set(q.x, q.y, q.z, q.w));
      const s = Math.hypot(v.x, v.y, v.z);
      if (v.y > 13) p.body.setLinvel({ x: v.x, y: 13, z: v.z }, true); if (s > 90 && p.hit) p.body.setLinvel({ x: v.x * 0.5, y: Math.min(v.y * 0.5, 9), z: v.z * 0.5 }, true); // squeezed out of a wall, not fired from it
      if (p.hit && s > 7 && b.y < gh + p.r && Math.random() < dt * 24) this.fx.sparks(A.set(b.x, gh + 0.15, b.z), v.x * 0.5, v.z * 0.5);
      if (p.r > 0.9 && far < 1500) { if (p.t < p.burn) this.fx.blaze(A.set(b.x, b.y, b.z), dt, Math.min(2.6, p.r * 0.55)); else if (p.t < p.burn + 40) this.fx.smoulder(A.set(b.x, b.y, b.z), dt, Math.min(2.2, p.r * 0.5)); }
    }
  }
}
