// Photographed ground and wall surfaces (tools/assets/ground.mjs), all in one texture array so a surface costs a
// single look-up: R,G = bumps (normal x,y), B = brightness around the material's average.
import * as THREE from "three";
import { preset } from "../core/settings";

export const MAT = { calc: 0, sett: 1, asph: 2, plas: 3, roof: 4, gras: 5 };
const LAYERS = 6;
export const matTex = { value: new THREE.DataArrayTexture(new Uint8Array(4 * LAYERS).fill(128), 1, 1, LAYERS) };
matTex.value.needsUpdate = true;

/** load the strip and cut it into layers; surfaces are plain until it arrives */
export async function loadMaterials() {
  const small = preset().quality === "low", img = new Image();
  img.src = `${import.meta.env.BASE_URL}textures/materials${small ? "-s" : ""}.webp`; await img.decode();
  const n = img.width, c = document.createElement("canvas"); c.width = n; c.height = n;
  const g = c.getContext("2d", { willReadFrequently: true })!, data = new Uint8Array(n * n * 4 * LAYERS);
  for (let k = 0; k < LAYERS; k++) { g.drawImage(img, 0, k * n, n, n, 0, 0, n, n); data.set(g.getImageData(0, 0, n, n).data, k * n * n * 4); }
  const t = new THREE.DataArrayTexture(data, n, n, LAYERS);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = small ? 4 : 8;
  t.onUpdate = () => { (t.image as { data: Uint8Array | null }).data = null; }; // on the graphics card now: drop our copy
  t.needsUpdate = true; matTex.value.dispose(); matTex.value = t;
}

/** shader helper: mat3 look-up. matS(layer, uv) → xy bump (−1…1), z brightness (1 = average) */
export const MAT_GLSL = `
uniform mediump sampler2DArray uMat;
vec3 matS(float layer, vec2 uv){ vec3 t = texture(uMat, vec3(uv, layer)).rgb; return vec3(t.xy*2.0-1.0, t.z*1.992); }
`;

/** give a plain material the grain, stains and bumps of real stone, laid on in world space from the side it faces */
export function stone<T extends THREE.MeshStandardMaterial>(m: T, scale = 0.4, blocks = false) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uMat = matTex;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vSP; varying vec3 vSN;").replace("#include <project_vertex>", `#include <project_vertex>
      { vec4 w = vec4(transformed, 1.0); vec3 n = normal;
        #ifdef USE_INSTANCING
          w = instanceMatrix * w; n = mat3(instanceMatrix) * (n / max(vec3(1e-6), vec3(dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz), dot(instanceMatrix[1].xyz, instanceMatrix[1].xyz), dot(instanceMatrix[2].xyz, instanceMatrix[2].xyz))));
        #endif
        vSP = (modelMatrix * w).xyz; vSN = normalize(mat3(modelMatrix) * n); }`);
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec3 vSP; varying vec3 vSN; vec3 gS; vec3 gT; vec3 gU;\n${MAT_GLSL}`)
      .replace("#include <color_fragment>", `#include <color_fragment>
      { vec3 a = abs(vSN); vec2 uv; if (a.y > max(a.x, a.z)) { uv = vSP.xz; gT = vec3(1,0,0); gU = vec3(0,0,-1); } else { vec3 t = normalize(vec3(-vSN.z, 0.0, vSN.x) + 1e-5); uv = vec2(dot(vSP.xz, t.xz), vSP.y); gT = t; gU = vec3(0,1,0); }
        gS = matS(3.0, uv * ${scale.toFixed(2)}); vec3 g2 = matS(3.0, uv.yx * 0.083);
        diffuseColor.rgb *= (0.35 + 0.65 * gS.z) * (0.55 + 0.45 * g2.z);
        ${blocks ? `if (a.y < 0.5) { vec2 q = uv / vec2(1.5, 0.75); q.x += step(1.0, mod(floor(q.y), 2.0)) * 0.5; vec2 f = min(fract(q), 1.0 - fract(q)) * vec2(1.5, 0.75); diffuseColor.rgb *= 0.72 + 0.28 * smoothstep(0.0, 0.025, min(f.x, f.y)); diffuseColor.rgb *= 0.93 + 0.1 * fract(sin(dot(floor(q), vec2(12.9, 78.2))) * 43758.5); }` : ""} }`)
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nnormal = normalize(normal + (viewMatrix * vec4(gT * gS.x + gU * gS.y, 0.0)).xyz * 0.8 * (1.0 - smoothstep(20.0, 70.0, length(vViewPosition))));");
  };
  m.customProgramCacheKey = () => `stone${scale}${blocks}`;
  return m;
}
