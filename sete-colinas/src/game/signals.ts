// Working traffic lights: glowing red / amber / green lamps on every signal near the player, in step with
// the phase the AI traffic obeys (signalPhase). One InstancedMesh, refilled from the lights within 160 m.
import * as THREE from "three";
import { SIGNALS } from "../world/places";
import { signalPhase } from "./traffic";

const MAX = 180, R = 160;
const ON = [new THREE.Color(4, 0.25, 0.2), new THREE.Color(4, 2.2, 0.1), new THREE.Color(0.3, 4, 1.2)];
const OFF = [new THREE.Color(0.07, 0.015, 0.015), new THREE.Color(0.07, 0.045, 0.01), new THREE.Color(0.01, 0.06, 0.025)];
const M = new THREE.Matrix4(), V = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3(1, 1, 1), UP = new THREE.Vector3(0, 1, 0);

export class Signals {
  mesh: THREE.InstancedMesh;
  near: typeof SIGNALS = [];
  all = SIGNALS;
  private scan = 0;
  constructor(scene: THREE.Scene) {
    const g = new THREE.CircleGeometry(0.17, 12);
    this.mesh = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ toneMapped: false }), MAX * 3);
    this.mesh.count = 0; this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }
  update(dt: number, time: number, fx: number, fz: number) {
    if ((this.scan -= dt) <= 0) {
      this.scan = 0.5;
      this.near = SIGNALS.filter((s) => Math.abs(s.x - fx) < R && Math.abs(s.z - fz) < R).slice(0, MAX);
    }
    let k = 0;
    for (const s of this.near) {
      const ph = signalPhase(time, s.node, s.ew);
      Q.setFromAxisAngle(UP, s.yaw);
      // red on top, amber, green: facing the cars that stop at this light
      for (let i = 0; i < 3; i++) {
        V.set(0, 4.15 - i * 0.42, 0.32).applyQuaternion(Q).add({ x: s.x, y: s.y, z: s.z } as THREE.Vector3);
        this.mesh.setMatrixAt(k, M.compose(V, Q, S));
        const lit = (i === 0 && ph === 0) || (i === 1 && ph === 1) || (i === 2 && ph === 2);
        this.mesh.setColorAt(k, lit ? ON[i] : OFF[i]);
        k++;
      }
    }
    this.mesh.count = k;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
