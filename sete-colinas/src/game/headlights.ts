// Car lights without real lights: every car near the camera gets glowing head and tail lamps (additive
// billboards) and, after dark, a pool of light on the road ahead. The car the player drives also gets
// one real spot light so the street in front of it lights up. All meshes and the light are made once.
import * as THREE from "three";

const MAX = 160;
const _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, "YXZ"), _v = new THREE.Vector3(), _m = new THREE.Matrix4(), _s = new THREE.Vector3(), _c = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);

export interface LitCar { x: number; y: number; z: number; q: THREE.Quaternion; w: number; h: number; l: number; brake?: boolean; bike?: boolean; }

function glowTexture() {
  const c = document.createElement("canvas"); c.width = c.height = 64;
  const g = c.getContext("2d")!, r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(0.18, "rgba(255,255,255,.85)"); r.addColorStop(0.45, "rgba(255,255,255,.22)"); r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
/** a soft cone of light on the ground, narrow at the car (v = 0) and wide and faint far ahead (v = 1) */
function poolTexture() {
  const W = 64, H = 128, c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d")!, img = g.createImageData(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const v = y / (H - 1), u = (x / (W - 1)) * 2 - 1;
    const width = 0.25 + v * 0.75, side = Math.max(0, 1 - Math.abs(u) / width);
    const along = Math.min(1, v * 6) * Math.pow(1 - v, 1.4);
    const a = Math.pow(side, 1.5) * along;
    const i = (y * W + x) * 4; img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = Math.round(a * 255);
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class Headlights {
  private lamps: THREE.InstancedMesh;
  private pools: THREE.InstancedMesh;
  private lampMat: THREE.MeshBasicMaterial;
  private poolMat: THREE.MeshBasicMaterial;
  readonly spot: THREE.SpotLight;
  private list: LitCar[] = [];

  constructor(scene: THREE.Scene) {
    this.lampMat = new THREE.MeshBasicMaterial({ map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false });
    this.lamps = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), this.lampMat, MAX * 4);
    this.lamps.frustumCulled = false; this.lamps.renderOrder = 5; this.lamps.count = 0;
    this.lamps.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4 * 3), 3);
    this.poolMat = new THREE.MeshBasicMaterial({ map: poolTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xfff0cc,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    // the pool lies flat; its texture's v runs from the car forwards (+z)
    const pg = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const uv = pg.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
    pg.translate(0, 0, 0.5);
    this.pools = new THREE.InstancedMesh(pg, this.poolMat, MAX);
    this.pools.frustumCulled = false; this.pools.renderOrder = 4; this.pools.count = 0;
    scene.add(this.lamps, this.pools);
    this.spot = new THREE.SpotLight(0xfff0d8, 0, 75, 0.55, 0.55, 1.1);
    scene.add(this.spot, this.spot.target);
  }

  /** gather the cars to light this frame, then call update */
  begin() { this.list.length = 0; return this.list; }

  update(cam: THREE.Camera, night: number, player: LitCar | null) {
    const cp = cam.position;
    // nearest first, so the pool never runs out where it matters
    const L = this.list.filter((c) => Math.abs(c.x - cp.x) < 320 && Math.abs(c.z - cp.z) < 320);
    if (L.length > MAX) L.sort((a, b) => (a.x - cp.x) ** 2 + (a.z - cp.z) ** 2 - ((b.x - cp.x) ** 2 + (b.z - cp.z) ** 2)).length = MAX;
    const lit = 0.25 + 0.75 * night;
    this.lampMat.opacity = 1;
    this.poolMat.opacity = night * 0.42;
    this.pools.visible = night > 0.03;
    const camQ = cam.quaternion;
    let n = 0, p = 0;
    for (const c of L) {
      const front = c.l * 0.49, rear = -c.l * 0.49, hy = c.h * (c.bike ? 0.55 : 0.38), sx = c.bike ? 0 : c.w * 0.33;
      const heads = c.bike ? [0] : [-sx, sx];
      for (const ox of heads) {
        _v.set(ox, hy, front).applyQuaternion(c.q).add(_s.set(c.x, c.y, c.z));
        const sz = (c.bike ? 0.9 : 1.0) * (0.55 + night * 0.9);
        this.lamps.setMatrixAt(n, _m.compose(_v, camQ, _s.set(sz, sz, sz)));
        this.lamps.setColorAt(n++, _c.setRGB(1, 0.94, 0.78).multiplyScalar(lit));
      }
      for (const ox of heads) {
        _v.set(ox, hy + 0.05, rear).applyQuaternion(c.q).add(_s.set(c.x, c.y, c.z));
        const sz = c.brake ? 1.1 : 0.45 + night * 0.4;
        this.lamps.setMatrixAt(n, _m.compose(_v, camQ, _s.set(sz, sz, sz)));
        this.lamps.setColorAt(n++, _c.setRGB(1, 0.06, 0.04).multiplyScalar(c.brake ? 1 : lit * 0.8));
      }
      if (night > 0.03) {
        // the pool: flat on the road, heading only
        _v.set(0, 0, 1).applyQuaternion(c.q);
        const yaw = Math.atan2(_v.x, _v.z);
        _e.set(0, yaw, 0); _q.setFromEuler(_e);
        _v.set(0, 0.12, front + 0.3).applyAxisAngle(UP, yaw).add(_s.set(c.x, c.y, c.z));
        const w = c.bike ? 6 : 9, len = c.bike ? 15 : 20;
        this.pools.setMatrixAt(p++, _m.compose(_v, _q, _s.set(w, 1, len)));
      }
    }
    this.lamps.count = n; this.pools.count = p;
    this.lamps.instanceMatrix.needsUpdate = true; this.pools.instanceMatrix.needsUpdate = true;
    if (this.lamps.instanceColor) this.lamps.instanceColor.needsUpdate = true;
    // the player's own beam
    if (player && night > 0.03) {
      const c = player;
      _v.set(0, c.h * 0.45, c.l * 0.5).applyQuaternion(c.q).add(_s.set(c.x, c.y, c.z));
      this.spot.position.copy(_v);
      _v.set(0, -1.2, 22).applyQuaternion(c.q).add(_s.set(c.x, c.y, c.z));
      this.spot.target.position.copy(_v);
      this.spot.intensity = night * 900;
    } else this.spot.intensity = 0;
  }
}
