import * as THREE from 'three';

/** every gorilla part is drawn by one instanced mesh per shape, shared by all gorillas: ~18 draw calls for 10 apes */
export type PartKind = 'skull' | 'crest' | 'face' | 'brow' | 'muzzle' | 'eye' | 'pupil' | 'ear' | 'torso' | 'chest' | 'torn'
  | 'limb' | 'hand' | 'bbody' | 'barrel' | 'tip' | 'heat' | 'shadow';
export type Role = 'fur' | 'skin' | 'eye' | 'pupil' | 'torn' | 'body' | 'glow' | 'heat0' | 'heat1' | 'shadow';

const SHAPES: Record<PartKind, { geo: () => THREE.BufferGeometry; lit: boolean; role: Role }> = {
  skull: { geo: () => new THREE.SphereGeometry(0.2, 14, 10), lit: true, role: 'fur' },
  crest: { geo: () => new THREE.SphereGeometry(0.12, 10, 6), lit: true, role: 'fur' },
  face: { geo: () => new THREE.SphereGeometry(0.15, 12, 8), lit: true, role: 'skin' },
  brow: { geo: () => new THREE.BoxGeometry(0.26, 0.05, 0.08), lit: true, role: 'skin' },
  muzzle: { geo: () => new THREE.SphereGeometry(0.09, 10, 6), lit: true, role: 'skin' },
  eye: { geo: () => new THREE.SphereGeometry(0.035, 8, 6), lit: false, role: 'eye' },
  pupil: { geo: () => new THREE.SphereGeometry(0.018, 6, 4), lit: false, role: 'pupil' },
  ear: { geo: () => new THREE.SphereGeometry(0.045, 8, 6), lit: true, role: 'skin' },
  torso: { geo: () => new THREE.SphereGeometry(0.3, 14, 10), lit: true, role: 'fur' },
  chest: { geo: () => new THREE.SphereGeometry(0.2, 12, 8), lit: true, role: 'skin' },
  torn: { geo: () => new THREE.CircleGeometry(0.06, 6), lit: true, role: 'torn' },
  limb: { geo: () => new THREE.CylinderGeometry(1, 1, 1, 8), lit: true, role: 'fur' },
  hand: { geo: () => new THREE.SphereGeometry(0.09, 10, 8), lit: true, role: 'skin' },
  bbody: { geo: () => new THREE.BoxGeometry(0.1, 0.07, 0.2), lit: true, role: 'body' },
  barrel: { geo: () => new THREE.CylinderGeometry(0.025, 0.025, 0.12, 8), lit: true, role: 'body' },
  tip: { geo: () => new THREE.SphereGeometry(0.025, 8, 6), lit: false, role: 'glow' },
  heat: { geo: () => new THREE.BoxGeometry(0.012, 0.012, 0.16), lit: false, role: 'heat0' },
  shadow: { geo: () => new THREE.CircleGeometry(0.45, 16), lit: false, role: 'shadow' },
};

export interface BatchedView { parts: THREE.Object3D[]; colors: Record<Role, THREE.Color> }

const CAP = 160;
const views = new Set<BatchedView>();
let root: THREE.Group | null = null;
const meshes = new Map<PartKind, THREE.InstancedMesh>();

function shown(o: THREE.Object3D | null): boolean {
  let top: THREE.Object3D | null = null;
  while (o) { if (!o.visible) return false; top = o; o = o.parent; }
  return !!top && (top as any).isScene;
}

function build() {
  root = new THREE.Group();
  root.name = 'gorillas';
  for (const kind of Object.keys(SHAPES) as PartKind[]) {
    const s = SHAPES[kind];
    const material = kind === 'shadow'
      ? new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.35, depthWrite: false })
      : s.lit ? new THREE.MeshLambertMaterial({ color: '#fff', side: kind === 'torn' ? THREE.DoubleSide : THREE.FrontSide }) : new THREE.MeshBasicMaterial({ color: '#fff' });
    const m = new THREE.InstancedMesh(s.geo(), material, CAP);
    m.frustumCulled = false;
    m.count = 0;
    if (kind === 'shadow') m.renderOrder = 1;
    m.setColorAt(0, new THREE.Color());
    m.onBeforeRender = () => fill(kind, m);
    meshes.set(kind, m);
    root.add(m);
  }
}

function fill(kind: PartKind, m: THREE.InstancedMesh) {
  let n = 0;
  for (const v of views) for (const p of v.parts) {
    if (p.userData.kind !== kind || n >= CAP || !shown(p)) continue;
    m.setMatrixAt(n, p.matrixWorld);
    if (kind !== 'shadow') m.setColorAt(n, v.colors[(p.userData.role as Role) || SHAPES[kind].role]);
    n++;
  }
  m.count = n;
  m.instanceMatrix.needsUpdate = true;
  if (m.instanceColor) m.instanceColor.needsUpdate = true;
}

/** the group to add to the scene once */
export function gorillaRoot(): THREE.Group { if (!root) build(); return root!; }

/** a placeholder for one part of a gorilla; it carries the transform, the batch draws it */
export function part(kind: PartKind, role?: Role): THREE.Object3D {
  const o = new THREE.Object3D();
  o.userData.kind = kind;
  if (role) o.userData.role = role;
  return o;
}

export function register(v: BatchedView) { views.add(v); }
export function unregister(v: BatchedView) { views.delete(v); }
/** after render: how many instances each shape drew (for checks) */
export function batchCounts(): Record<string, number> { const o: Record<string, number> = {}; for (const [k, m] of meshes) o[k] = m.count; return o; }
