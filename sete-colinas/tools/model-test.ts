// contact sheet of GLB files: ?f=a.glb,b.glb
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { ktx2 } from "../src/core/gltf";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
const q = new URLSearchParams(location.search), N = +(q.get("n") ?? 4), W = window as any, L = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).setKTX2Loader(ktx2);
const r = new THREE.WebGLRenderer({ canvas: document.getElementById("c") as HTMLCanvasElement, antialias: true, preserveDrawingBuffer: true }); r.setSize(1500, 1200); r.toneMapping = THREE.ACESFilmicToneMapping; r.setScissorTest(true);
const sc = new THREE.Scene(); sc.background = new THREE.Color(0x9aa8b5); sc.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.02).texture; const sun = new THREE.DirectionalLight(0xffffff, 2); sun.position.set(3, 6, 5); sc.add(sun);
const cam = new THREE.PerspectiveCamera(30, 1.2, 0.001, 1e6), cw = 1500 / N, ch = cw * 0.82, yaw = +(q.get("yaw") ?? 0.6);
let i = 0; W.info = {};
for (const f of q.get("f")!.split(",")) {
  try {
    const g = (await L.loadAsync("/_raw/r/" + f)).scene; sc.add(g); const b = new THREE.Box3().setFromObject(g), s = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3()), d = s.length();
    let t = 0, m = 0; g.traverse((o) => { const x = o as THREE.Mesh; if (x.isMesh) { m++; t += (x.geometry.index?.count ?? x.geometry.attributes.position.count) / 3; } });
    W.info[f] = { size: s.toArray().map((v) => +v.toFixed(2)), min: b.min.toArray().map((v) => +v.toFixed(2)), meshes: m, tris: Math.round(t) };
    cam.position.set(c.x + Math.sin(yaw) * d * 1.7, c.y + d * 0.55, c.z + Math.cos(yaw) * d * 1.7); cam.near = d / 100; cam.far = d * 10; cam.lookAt(c); cam.updateProjectionMatrix();
    const x = (i % N) * cw, y = 1200 - ch * (Math.floor(i / N) + 1); r.setViewport(x, y, cw, ch); r.setScissor(x, y, cw, ch); r.render(sc, cam); sc.remove(g);
  } catch (e) { W.info[f] = String(e).slice(0, 100); }
  i++;
}
console.warn(JSON.stringify(W.info)); W.ready = true;
