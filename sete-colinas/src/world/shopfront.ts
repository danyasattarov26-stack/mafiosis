// Shop windows you can look into: each front is one flat quad whose shader traces the view ray into a small room
// behind the glass (shelves of goods, a counter, tiled floor, warm lamps), with a painted name board above and a
// striped awning. Three instanced draws for every shop near you.
import * as THREE from "three";
import type { Glow } from "./lampfield";

export const SHOPS = ["PADARIA", "PASTELARIA", "CAFÉ CENTRAL", "FARMÁCIA", "LIVRARIA", "SAPATARIA", "BARBEARIA", "MERCEARIA", "TALHO", "FLORISTA", "TASCA DO ZÉ", "OURIVESARIA", "PAPELARIA", "FRUTARIA", "RETROSARIA", "DISCOTECA"];
const BOARD = ["#1f3b2c", "#5b1f1c", "#2b2118", "#e9e2d0", "#1d2f4a", "#3a2a1c", "#7c1d1d", "#d9b24a"];

function boards() {
  const c = document.createElement("canvas"); c.width = 1024; c.height = 1024; const g = c.getContext("2d")!;
  SHOPS.forEach((name, i) => {
    const x = (i % 2) * 512, y = (i >> 1) * 128, bg = BOARD[(i * 5) % 8], light = bg === "#e9e2d0" || bg === "#d9b24a";
    g.fillStyle = bg; g.fillRect(x, y, 512, 128);
    g.strokeStyle = light ? "#4a3a20" : "#c9a552"; g.lineWidth = 4; g.strokeRect(x + 12, y + 12, 488, 104);
    g.fillStyle = light ? "#33261a" : "#ead9a8"; g.textAlign = "center"; g.textBaseline = "middle";
    g.font = `${i % 3 ? "bold" : "italic bold"} 62px ${i % 3 === 1 ? "sans-serif" : "serif"}`; g.fillText(name, x + 256, y + 68, 440);
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

const SPILL = new THREE.Color(1, 0.78, 0.5), M = new THREE.Matrix4(), P = new THREE.Vector3(), Q = new THREE.Quaternion(), O = new THREE.Vector3(1, 1, 1), Y = new THREE.Vector3(0, 1, 0), C = new THREE.Color();

export class ShopFronts {
  glass: THREE.InstancedMesh; board: THREE.InstancedMesh; awning: THREE.InstancedMesh;
  private n = 0;
  constructor(scene: THREE.Scene, private max: number, shadows: boolean) {
    const glass = new THREE.MeshStandardMaterial({ color: 0x050607, roughness: 0.06 });
    glass.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vL; varying vec3 vE; flat varying float vS; flat varying float vD;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvL = position; mat4 tm = modelMatrix * instanceMatrix; vE = transpose(mat3(tm)) * (cameraPosition - tm[3].xyz); vS = instanceColor.r; vD = instanceColor.b;");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>
        varying vec3 vL; varying vec3 vE; flat varying float vS; flat varying float vD;
        float h2(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1)) + vS * 91.7) * 43758.5); }
        vec3 goods(vec2 p, float wd) { // rows of shelves with things standing on them
          vec2 q = vec2(p.x / 0.17, p.y / 0.42), i = floor(q), f = fract(q); float r = h2(i);
          vec3 c = mix(vec3(0.75, 0.55, 0.28), mix(vec3(0.62, 0.55, 0.45), 0.5 + 0.42 * cos(6.28 * (h2(i + 7.0) + vec3(0.0, 0.33, 0.67))), 0.5), step(0.35, vS) * 0.65);
          float on = step(0.1, f.y) * step(f.y, 0.35 + r * 0.5) * step(0.08 + 0.1 * r, f.x) * step(f.x, 0.94 - 0.12 * r) * step(0.12, r);
          vec3 w = vec3(0.30, 0.19, 0.11); return f.y < 0.1 ? w * 1.4 : mix(w * (0.35 + 0.4 * f.y), c * (0.65 + 0.35 * f.y), on); }
        vec3 room(vec3 ro, vec3 rd) {
          vec3 lo = vec3(-1.2, 0.0, -2.8), hi = vec3(1.2, 2.5, 0.0), t = (mix(lo, hi, step(0.0, rd)) - ro) / rd; float d = min(min(t.x, t.y), t.z); vec3 p = ro + rd * d, c;
          // the counter stands in the room
          float tc = (-1.7 - ro.z) / rd.z; vec3 pc = ro + rd * tc;
          float td = (-0.45 - ro.z) / rd.z; vec3 pd = ro + rd * td; // the display just behind the glass
          if (pd.y < 0.62 && pd.y > 0.0 && abs(pd.x) < 1.1) { c = goods(pd.xy * vec2(1.0, 1.0) + vec2(3.0, 0.08), 1.0) * 1.1; p = pd; }
          else if (tc < d && pc.y < 1.0 && pc.x < 0.45) { c = pc.y > 0.94 ? vec3(0.6, 0.55, 0.47) : vec3(0.27, 0.16, 0.09) * (0.8 + 0.3 * step(0.06, fract(pc.x * 2.5))); p = pc; }
          else if (d == t.z) c = p.y > 2.25 ? vec3(0.6, 0.55, 0.45) : goods(p.xy, 1.0);
          else if (d == t.x) c = p.y < 2.2 && vS > 0.5 ? goods(p.zy, 1.0) : vec3(0.63, 0.57, 0.46);
          else if (rd.y < 0.0) c = mix(vec3(0.5, 0.46, 0.4), vec3(0.2, 0.17, 0.15), mod(floor(p.x * 3.3) + floor(p.z * 3.3), 2.0));
          else c = vec3(0.65) + 5.0 * (1.0 - smoothstep(0.09, 0.13, length(vec2(abs(p.x) - 0.6, mod(p.z, 1.0) - 0.5))));
          float l = 0.35 + 0.75 / (0.6 + 0.35 * dot(p - vec3(0.0, 2.3, -1.3), p - vec3(0.0, 2.3, -1.3)));
          return c * c * l * vec3(1.0, 0.86, 0.66); }`)
        .replace("#include <color_fragment>", `#include <color_fragment>
        vec3 inside = room(vec3(vL.xy, 0.0), normalize(vL - vE));
        float door = step(0.45, vL.x), fx = door > 0.5 ? min(vL.x - 0.45, 1.2 - vL.x) : min(vL.x + 1.2, 0.45 - vL.x), fy = min(vL.y - (door > 0.5 ? 0.0 : 0.42), 2.5 - vL.y);
        float frame = 1.0 - smoothstep(0.055, 0.06, min(min(fx, fy), abs(vL.y - 2.08) + 0.02)); if (vL.y < 0.42 && door < 0.5) frame = 1.0;
        vec3 wood = mix(mix(vec3(0.05, 0.12, 0.08), vec3(0.16, 0.07, 0.04), step(0.4, vS)), vec3(0.03, 0.035, 0.04), step(0.75, vS));
        diffuseColor.rgb = mix(vec3(0.01), wood, frame);
        // after a flood: the glass gone but for shards round the edge, silt and broken shelves heaped inside
        float shard = 0.0; if (vD > 0.5) { float a = atan(vL.y - 1.3, vL.x), r = max(abs(vL.x) / 1.2, abs(vL.y - 1.25) / 1.25), j = 0.86 + 0.13 * h2(vec2(floor(a * 7.0), 3.0)) * abs(fract(a * 7.0) * 2.0 - 1.0);
          float heap = 0.35 + 0.22 * sin(vL.x * 3.0 + vS * 20.0) + 0.1 * sin(vL.x * 9.0), sl = step(vL.y, heap); shard = step(j, r) * (1.0 - frame);
          vec3 junk = mix(vec3(0.10, 0.072, 0.045), vec3(0.2, 0.15, 0.1), h2(floor(vec2(vL.x * 9.0 + vL.y * 5.0, vL.y * 14.0)))); inside = mix(inside * 0.05, junk * 0.10, sl); frame *= step(0.22, h2(vec2(floor(vL.y * 3.0), step(0.0, vL.x)))) ; diffuseColor.rgb = mix(mix(vec3(0.012), junk, sl), wood * 0.6, frame); }`)
        .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = vD > 0.5 && shard < 0.5 ? 0.95 : mix(0.04, 0.5, frame);")
        .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance = inside * 1.1 * (1.0 - frame);");
    };
    const board = new THREE.MeshStandardMaterial({ map: boards(), roughness: 0.6 });
    board.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace("#include <uv_vertex>", "#include <uv_vertex>\n{ float k = floor(instanceColor.g * 15.99); if (normal.z > 0.5) vMapUv = vec2((mod(k, 2.0) + uv.x) * 0.5, 1.0 - (floor(k / 2.0) + 1.0 - uv.y) / 8.0); else vMapUv = vec2(0.004); }");
      sh.fragmentShader = sh.fragmentShader.replace("#include <color_fragment>", "");
    };
    // a sagging striped canvas with a scalloped edge
    const aw = new THREE.PlaneGeometry(2.7, 1, 27, 7), A = aw.attributes.position;
    for (let i = 0; i < A.count; i++) { const x = A.getX(i), t = 0.5 - A.getY(i), e = Math.max(0, (t - 0.8) / 0.2), s = Math.min(1, t / 0.8); A.setXYZ(i, x, 0.42 - s * 0.52 - Math.sin(s * Math.PI) * 0.04 - e * (0.15 + 0.07 * Math.abs(Math.sin(x / 2.7 * Math.PI * 9))), 0.05 + s * 1.15 + e * 0.02); }
    aw.computeVertexNormals();
    const cloth = new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide });
    cloth.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying float vX;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvX = uv.x;");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vX;").replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.75, 0.71, 0.62), step(0.5, fract(vX * 9.0)));");
    };
    const mk = (g: THREE.BufferGeometry, m: THREE.Material, cast: boolean) => { const I = new THREE.InstancedMesh(g, m, max); I.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3); I.count = 0; I.frustumCulled = false; I.matrixAutoUpdate = false; I.castShadow = cast && shadows; I.receiveShadow = true; scene.add(I); return I; };
    this.glass = mk(new THREE.PlaneGeometry(2.4, 2.5).translate(0, 1.25, 0), glass, false);
    this.board = mk(new THREE.BoxGeometry(2.7, 0.5, 0.12).translate(0, 0, 0.06), board, false);
    this.awning = mk(aw, cloth, true);
  }
  /** light spilling onto the pavement */
  glow: Glow[] = [];
  begin() { this.n = 0; this.glow = []; }
  add(x: number, y: number, z: number, yaw: number, seed: number, awning: THREE.Color | "gutted" | null) {
    if (this.n >= this.max) return; const i = this.n++;
    Q.setFromAxisAngle(Y, yaw); const s = Math.sin(yaw), c = Math.cos(yaw);
    M.compose(P.set(x + s * 0.06, y + 0.1, z + c * 0.06), Q, O); this.glass.setMatrixAt(i, M);
    const k = Math.floor(seed * 16); C.setRGB((seed * 7.7) % 1, (k + 0.5) / 16, awning === "gutted" ? 1 : 0); this.glass.setColorAt(i, C); this.board.setColorAt(i, C);
    M.setPosition(x + s * 0.03, y + 2.95, z + c * 0.03); this.board.setMatrixAt(i, M);
    if (awning === "gutted") awning = null; else this.glow.push({ x: x + s * 1.4, y, z: z + c * 1.4, r: 9, c: SPILL, k: 2.2 });
    if (awning) { M.setPosition(x + s * 0.1, y + 3.15, z + c * 0.1); this.awning.setColorAt(i, awning); } else M.setPosition(0, -500, 0);
    this.awning.setMatrixAt(i, M);
  }
  end() { for (const m of [this.glass, this.board, this.awning]) { m.count = this.n; m.instanceMatrix.needsUpdate = true; m.instanceColor!.needsUpdate = true; } }
}
