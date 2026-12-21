import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { loadCarros, makeCarro } from "../src/vehicles/carros";
const r = new THREE.WebGLRenderer({ canvas: document.getElementById("c") as HTMLCanvasElement, antialias: true, preserveDrawingBuffer: true }); r.setSize(1500, 1200); r.toneMapping = THREE.ACESFilmicToneMapping;
const sc = new THREE.Scene(); sc.background = new THREE.Color(0x9aa8b5); sc.environment = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.02).texture; const sun = new THREE.DirectionalLight(0xffffff, 2); sun.position.set(3, 6, 5); sc.add(sun);
const cam = new THREE.PerspectiveCamera(26, 1.25, 0.1, 100), keys = new URLSearchParams(location.search).get("k")!.split(","), W = window as any;
await loadCarros(keys); r.setScissorTest(true); const N = +(new URLSearchParams(location.search).get("n") ?? 6), cw = 1500 / N, ch = cw * 0.8, P = [0xb01818, 0x1f4f9a, 0xe8e8e8, 0x202226, 0x3f6b4a, 0xc9a227];
keys.forEach((k, i) => { const c = makeCarro(k, P[i % 6], k.startsWith("cop") ? "police" : k === "ambulance" ? "ambulance" : k === "kiri94" ? "taxi" : undefined); if (!c) return console.error("no", k); sc.add(c.root); const x = (i % N) * cw, y = 1200 - ch * (Math.floor(i / N) + 1); cam.position.set(6, 3, 8); cam.lookAt(0, 0.6, 0); r.setViewport(x, y, cw, ch); r.setScissor(x, y, cw, ch); r.render(sc, cam); sc.remove(c.root); });
W.ready = true;
