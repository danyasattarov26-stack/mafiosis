import * as THREE from 'three';
import { bedroom } from '../room/bedroom';
import { K } from '../room/data';
import { camPos } from '../phone/plan';

/** a pretend phone standing in the toy bedroom: its camera shows the room, its sensors say where it points */
export const EYE = 1.65 * 0.935, FOCAL = 0.92;
export async function install() {
  const cv = document.createElement('canvas'); cv.width = 1280; cv.height = 720;
  const r = new THREE.WebGLRenderer({ canvas: cv, preserveDrawingBuffer: true }); r.toneMapping = THREE.ACESFilmicToneMapping; r.setSize(1280, 720, false);
  const s = new THREE.Scene(); s.background = new THREE.Color('#cfe0ea'); s.add(new THREE.HemisphereLight('#fff4e2', '#d9bd9f', 2.6));
  const L = new THREE.DirectionalLight('#ffe9c8', 1.6); L.position.set(3, 6, 2); s.add(L);
  const room = await bedroom(); s.add(room.group); while (!room.bake(100)) { /* light it */ }
  const cam = new THREE.PerspectiveCamera(2 * Math.atan(720 / 2 / (FOCAL * 1280)) * 180 / Math.PI, 1280 / 720, 0.05, 500);
  const X = 0.35, Z = 0.55; // where the person stands
  const now = { yaw: 0, pitch: 0 };
  const point = () => {
    // screen upright angles to what a phone held sideways reports
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(now.pitch, now.yaw, 0, 'YXZ'));
    const angle = screen.orientation?.angle ?? 0;
    const d = q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), (angle * Math.PI) / 180)).multiply(new THREE.Quaternion(Math.SQRT1_2, 0, 0, Math.SQRT1_2));
    const e = new THREE.Euler().setFromQuaternion(d, 'YXZ'), g = 180 / Math.PI;
    dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: e.y * g, beta: e.x * g, gamma: -e.z * g }));
    const p = camPos(q, EYE); cam.position.set((p.x + X) * K, p.y * K, (p.z + Z) * K); cam.quaternion.copy(q);
  };
  const stream = cv.captureStream(30);
  setInterval(() => { point(); r.render(s, cam); }, 40);
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: async (c: any) => { if (c.video) return stream.clone(); throw new Error('no mic'); }, enumerateDevices: async () => [], addEventListener() {}, removeEventListener() {} } });
  (DeviceOrientationEvent as any).requestPermission = async () => 'granted';
  (window as any).__phone = {
    now,
    /** aim straight at a spot in the bedroom, in its own metres */
    aim(x: number, y: number, z: number) { x -= X; z -= Z; const h = Math.hypot(x, z); now.yaw = Math.atan2(-x, -z); now.pitch = Math.atan2(y - EYE, h - 0.25); },
    at: [X, Z],
  };
}
