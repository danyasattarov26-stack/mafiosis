// What the camera can see, for anything that must not appear out of thin air.
import * as THREE from "three";
const F = new THREE.Frustum(), M = new THREE.Matrix4(), S = new THREE.Sphere(); let ready = false;
export function setView(cam: THREE.Camera) { F.setFromProjectionMatrix(M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); ready = true; }
export function inView(x: number, y: number, z: number, r = 4) { if (!ready) return false; S.center.set(x, y, z); S.radius = r; return F.intersectsSphere(S); }
