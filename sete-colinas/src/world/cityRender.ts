// Global instanced meshes for buildings, roofs, trees and lamps, refilled from the loaded chunks.
import { lampField } from "./lampfield";
import { facadeDetail } from "./facades";
import { preset } from "../core/settings";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Building, ChunkData, Lamp, Style, Tree } from "./cityGen";
import { Facades } from "./facades";
import { matTex, MAT_GLSL } from "./materials";

export const nightUniform = { value: 0 };

function buildingMaterial(detail: boolean) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.0 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = nightUniform; sh.uniforms.uMat = matTex; sh.uniforms.uDet = facadeDetail;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 aStyle;\nvarying vec2 vFac; varying vec3 vObjN; flat varying vec2 vSt; flat varying float vH; varying vec3 vTan;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vec3 sc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vObjN = normal; vSt = aStyle; vH = sc.y;
        if (abs(normal.x) > 0.5) vFac = vec2(position.z * sc.z * sign(normal.x), position.y * sc.y);
        else if (abs(normal.z) > 0.5) vFac = vec2(-position.x * sc.x * sign(normal.z), position.y * sc.y);
        else vFac = vec2(position.x * sc.x, position.z * sc.z);
        vTan = normalize((viewMatrix * instanceMatrix * vec4(abs(normal.x) > 0.5 ? vec3(0.0, 0.0, sign(normal.x)) : vec3(abs(normal.z) > 0.5 ? -sign(normal.z) : 1.0, 0.0, 0.0), 0.0)).xyz);`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
        uniform float uNight; uniform float uDet;
        varying vec2 vFac; varying vec3 vObjN; flat varying vec2 vSt; flat varying float vH; varying vec3 vTan; // flat: hashes of the seed must not flicker across a wall
        float gLit = 0.0; vec3 gLitCol = vec3(1.0, 0.78, 0.45); float gGlass = 0.0; vec3 gB = vec3(0.0); float gR = 0.88;
        ${MAT_GLSL}
        float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); vec4 h = fract(sin(vec4(dot(i,vec2(127.1,311.7)), dot(i+vec2(1,0),vec2(127.1,311.7)), dot(i+vec2(0,1),vec2(127.1,311.7)), dot(i+vec2(1,1),vec2(127.1,311.7))))*43758.5453); return mix(mix(h.x,h.y,f.x), mix(h.z,h.w,f.x), f.y); }
        // one painted tile, mirrored four ways like the real ones: 0 glaze, 1 pigment
        float azul(vec2 t, float kind){ t = abs(t - 0.5) * 2.0; float r = length(t), d = t.x + t.y, a = 0.0;
          if (kind < 0.33) a = max(smoothstep(0.1,0.05,abs(r-0.55)), max(smoothstep(0.08,0.03,abs(d-1.55)), smoothstep(0.3,0.24,max(t.x,t.y)*0.6+r*0.5)));
          else if (kind < 0.66) a = max(smoothstep(0.06,0.0,abs(t.x*t.y-0.12)), smoothstep(0.1,0.04,abs(length(t-1.0)-0.5)));
          else a = max(smoothstep(0.62,0.56,d)*smoothstep(0.24,0.3,d), smoothstep(0.42,0.36,length(t-1.0)));
          return a; }
        float bh(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
      if (abs(vObjN.y) < 0.5) {
        float style = floor(vSt.x + 0.5); float seed = vSt.y;
        float floorH = style > 2.5 && style < 3.5 ? 3.6 : 3.3;
        float fromTop = vH - vFac.y;
        vec2 q = vec2(vFac.x, fromTop - 0.5);
        vec2 csz = vec2(style > 2.5 && style < 3.5 ? 2.2 : 3.1, floorH);
        vec2 cell = floor(q / csz);
        vec2 fr = fract(q / csz);
        float rnd = bh(cell + seed * 97.0);
        float isGround = step(vH - 4.2, fromTop);
        // window layout per building: classic, tall French windows with balconies, modern ribbon, paired
        float lay = floor(fract(seed * 7.13) * 4.0);
        if (style > 5.5) lay = style > 6.5 ? 2.0 : 3.0; // hospital: ribbons; school: paired windows
        float px = fr.x;
        vec4 wr = vec4(0.27, 0.73, 0.18, 0.78);
        if (lay > 0.5 && lay < 1.5) wr = vec4(0.3, 0.7, 0.05, 0.86);
        else if (lay > 1.5 && lay < 2.5) wr = vec4(0.03, 0.97, 0.3, 0.72);
        else if (lay > 2.5) { px = fract(fr.x * 2.0); wr = vec4(0.22, 0.78, 0.2, 0.8); }
        float win = step(wr.x, px) * step(px, wr.y) * step(wr.z, fr.y) * step(fr.y, wr.w) * step(0.0, q.y);
        // up close the ground floor has real doors, shops and barred windows (facades.ts), not painted ones
        if (style < 2.5 || style > 5.5) win *= 1.0 - step(vFac.y - (wr.w - fr.y) * csz.y, 4.2) * step(length(vViewPosition), uDet);
        // stone sill under each window with its shadow, and a floor ledge line
        float sill = step(wr.x - 0.03, px) * step(px, wr.y + 0.03) * step(wr.w, fr.y) * step(fr.y, wr.w + 0.06) * step(0.0, q.y) * (1.0 - isGround);
        float sillSh = step(wr.x - 0.03, px) * step(px, wr.y + 0.03) * step(wr.w + 0.06, fr.y) * step(fr.y, wr.w + 0.11) * step(0.0, q.y) * (1.0 - isGround);
        float ledge = step(fr.y, 0.035) * step(0.0, q.y) * step(style, 2.5) * step(0.5, fract(seed * 3.7));
        ${detail ? `
        // azulejo tiles: small blue/green patterned squares between windows
        if (style > 0.5 && style < 2.5) {
          vec2 tp = vFac * 5.6, t = fract(tp), tc = floor(tp), w2 = fwidth(tp); // 18 cm tiles
          float far = smoothstep(0.25, 0.9, max(w2.x, w2.y)), kind = fract(seed * 11.7);
          float motif = mix(azul(t, kind), 0.42, far), one = bh(tc);
          vec3 tileCol = style < 1.5 ? mix(vec3(0.035, 0.09, 0.30), vec3(0.07, 0.19, 0.42), fract(seed*5.1)) : mix(vec3(0.04, 0.19, 0.12), vec3(0.42, 0.25, 0.05), step(0.6, fract(seed*5.1)));
          vec2 ed = min(t, 1.0 - t); float grout = mix(smoothstep(0.0, 0.035, min(ed.x, ed.y)), 0.95, far);
          diffuseColor.rgb = mix(vec3(0.60,0.60,0.57), tileCol, motif) * (0.93 + 0.1*one*(1.0-far)) * mix(0.55, 1.0, grout);
          gR = mix(0.7, 0.16, grout); gB = vec3((vec2(one, bh(tc + 9.0)) - 0.5) * 0.05 * (1.0-far), 1.0); // glazed, each set at its own slight tilt
        }
        else {
          // plaster: trowel marks, sun-faded and patched, streaked by rain
          vec3 pl = matS(3.0, vFac * 0.31 + seed * 7.0);
          float old = 0.35 + 0.65 * fract(seed * 17.3), big = vn(vFac * 0.35 + seed * 40.0), streak = vn(vec2(vFac.x * 3.1 + seed * 9.0, vFac.y * 0.12));
          diffuseColor.rgb *= (0.45 + 0.55 * pl.z) * (1.0 - old * 0.22 * big) * (1.0 - old * 0.28 * smoothstep(0.45, 0.9, streak) * smoothstep(9.0, 0.0, fromTop));
          float bare = smoothstep(0.80, 0.86, vn(vFac * 0.7 + seed * 80.0) * 0.62 + vn(vFac * 3.1 + seed * 11.0) * 0.26 + vn(vFac * 9.7) * 0.18); // plaster fallen off, with ragged edges
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.42, 0.37, 0.29), diffuseColor.rgb, 0.25) * pl.z, bare * step(0.7, old));
          gB = vec3(pl.xy, 0.8);
        }
        // cornice band under the roof line
        diffuseColor.rgb *= 1.0 - 0.25 * step(fromTop, 0.45);
        // stone base on the ground floor
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.46,0.42,0.34) * (0.6 + 0.4*matS(3.0, vFac*0.8).z) * (0.88 + 0.12*step(0.03, fract(vFac.y*1.6))), isGround * step(style, 2.5) * 0.8);
        ` : ""}
        if (style > 2.5 && style < 3.5) {
          // curtain-wall glass with mullions
          float mull = step(0.06, fr.x) * step(0.08, fr.y);
          diffuseColor.rgb = mix(vec3(0.42,0.44,0.46), vec3(0.035,0.055,0.07) + 0.03*rnd, mull);
          gGlass = mull; gLit = step(0.6, rnd) * mull;
        } else if (style > 3.5 && style < 4.5) {
          vec3 sm = matS(3.0, vFac*0.45); gB = vec3(sm.xy, 0.8);
          diffuseColor.rgb = vec3(0.50,0.455,0.37) * (0.4 + 0.6*sm.z) * (0.86 + 0.14*vn(vFac*0.4)) * (0.9 + 0.1*step(0.5, fract(vFac.y * 1.5 + step(0.5, fract(vFac.x*0.5))*0.5)));
          // tall windows in a dressed-stone surround, not a blank wall
          if (win > 0.5) {
            float sw = step(wr.x + 0.06, px) * step(px, wr.y - 0.06) * step(wr.z + 0.05, fr.y) * step(fr.y, wr.w - 0.05);
            diffuseColor.rgb = mix(diffuseColor.rgb * 0.82, vec3(0.02, 0.026, 0.032) + 0.02*rnd, sw);
            gGlass = sw; gLit = step(0.65, rnd) * sw;
          }
        } else if (style > 4.5 && style < 5.5) {
          diffuseColor.rgb *= 0.9 + 0.1*step(0.5, fract(vFac.x * 0.5));
        } else if (win > 0.5) {
          float frame = step(wr.x + 0.04, px) * step(px, wr.y - 0.04) * step(wr.z + 0.04, fr.y) * step(fr.y, wr.w - 0.04);
          if (lay > 1.5 && lay < 2.5) frame *= step(0.03, fract(px * 3.0)); // ribbon mullions
          float shut = 0.0;
          vec3 glass = vec3(0.018, 0.024, 0.03) + 0.015*rnd;
          // net curtains, drawn to one side or the other
          float cx = (px - wr.x) / (wr.y - wr.x), cur = fract(rnd * 7.7);
          if (cur > 0.45 && isGround < 0.5) glass = mix(glass, vec3(0.36, 0.34, 0.3) * (0.72 + 0.28 * sin(cx * 60.0) * (1.0 - smoothstep(0.02, 0.06, fwidth(cx)))), step(abs(cx - (cur > 0.72 ? 0.0 : 1.0)), 0.25 + 0.6 * fract(rnd * 3.3)) * 0.75);
          ${detail ? `
          // shutters: Lisbon green or brown on some windows
          if (rnd > 0.72 && isGround < 0.5) { glass = (rnd > 0.86 ? vec3(0.035, 0.12, 0.06) : vec3(0.15, 0.07, 0.035)) * mix(0.6 + 0.4 * step(0.35, fract(vFac.y * 14.0)), 0.86, smoothstep(0.02, 0.05, fwidth(vFac.y))); shut = 1.0; }
          if (isGround > 0.5) glass = vec3(0.03,0.027,0.022) + 0.07*vec3(rnd, rnd*0.7, 0.3);
          ` : ""}
          // depth: the lintel and left reveal cast shadow into the recess
          float ry = (wr.w - fr.y) / (wr.w - wr.z), rx = (px - wr.x) / (wr.y - wr.x);
          glass *= 1.0 - 0.55 * smoothstep(0.78, 1.0, ry) - 0.25 * (1.0 - smoothstep(0.0, 0.12, rx));
          diffuseColor.rgb = mix(vec3(0.62,0.60,0.55), glass, frame);
          // wrought-iron balcony over the lower part of French windows
          if (lay > 0.5 && lay < 1.5 && isGround < 0.5 && fr.y > wr.w - 0.3) {
            float rail = max(step(0.55, fract(px * 16.0)), step(wr.w - 0.3, fr.y) * step(fr.y, wr.w - 0.27));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.08, 0.09, 0.1), rail);
          }
          gGlass = frame * (1.0 - shut);
          gLit = step(isGround > 0.5 ? 0.3 : 0.66, rnd) * frame;
          { // a lit room: brighter by the ceiling lamp, darker shapes of furniture below, curtains glowing; the odd television
            float h = fract(rnd * 37.3), wx = (px - wr.x) / (wr.y - wr.x), wy = (wr.w - fr.y) / (wr.w - wr.z);
            vec3 warm = mix(vec3(1.0, 0.55, 0.22), vec3(1.0, 0.76, 0.48), h); if (h > 0.9) warm = vec3(0.32, 0.5, 0.95) * (0.75 + 0.25 * sin(uNight * 7.0 + h * 90.0));
            float lampy = exp(-3.5 * length(vec2(wx - 0.2 - 0.6 * h, (wy - 0.85) * 0.8))), shape = smoothstep(0.02, 0.05, wy - 0.22 - 0.14 * step(0.45, fract(wx * 1.7 + h * 5.0)));
            gLitCol = warm * (0.16 + 0.95 * lampy) * (0.35 + 0.65 * shape) * (0.55 + 0.6 * fract(h * 13.0));
            if (glass.r > 0.2) gLitCol = warm * glass * 1.5;
          }
        }
        if (style < 2.5 || style > 5.5) {
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.52, 0.45), sill);
          diffuseColor.rgb *= 1.0 - 0.35 * sillSh - 0.3 * ledge;
        }
        // contact shadow at the foot of the wall
        diffuseColor.rgb *= 0.62 + 0.38 * smoothstep(0.0, 1.9, vFac.y + 0.5 * vn(vFac * vec2(1.3, 0.0) + seed * 5.0));
        if (gGlass > 0.5) { float pane = bh(cell + seed * 31.0); gB = vec3((pane - 0.5) * 0.05, (fract(pane * 7.0) - 0.5) * 0.04, 1.0); } else if (win > 0.5) gB.z = 0.0;
        // school: a coloured band under each row of windows; hospital: a teal band
        if (style > 5.5) diffuseColor.rgb = mix(diffuseColor.rgb, style > 6.5 ? vec3(0.2, 0.55, 0.6) : vec3(0.85, 0.45 + 0.3 * seed, 0.2), step(fr.y, 0.12) * step(0.0, q.y) * (1.0 - isGround) * (1.0 - win));
      } else {
        diffuseColor.rgb = vec3(0.30, 0.28, 0.25) * matS(3.0, vFac*0.4).z * (0.8 + 0.3*vn(vFac*0.5));
      }`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(gR, 0.05, gGlass);")
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        { float fd = gB.z * (1.0 - smoothstep(20.0, 70.0, length(vViewPosition)) * (1.0 - gGlass));
          if (abs(vObjN.y) < 0.5 && fd > 0.01) normal = normalize(normal + (vTan * gB.x + (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz * gB.y) * fd); }`)
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance += gLitCol * gLit * uNight;");
  };
  return m;
}

function unitBox() {
  const g = new THREE.BoxGeometry(1, 1, 1);
  g.translate(0, 0.5, 0);
  g.deleteAttribute("uv");
  return g;
}
function hipRoof() {
  // base square -0.5..0.5, ridge along x
  const p = [-0.5, 0, -0.5, 0.5, 0, -0.5, 0.5, 0, 0.5, -0.5, 0, 0.5, -0.22, 1, 0, 0.22, 1, 0];
  const idx = [0, 4, 5, 0, 5, 1, 2, 5, 4, 2, 4, 3, 3, 4, 0, 1, 5, 2];
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  g.setIndex(idx);
  const ng = g.toNonIndexed();
  ng.computeVertexNormals();
  return ng;
}

function colored(g0: THREE.BufferGeometry, hex: number) {
  const g = g0.index ? g0.toNonIndexed() : g0;
  const c = new THREE.Color(hex);
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute("color", new THREE.BufferAttribute(a, 3));
  if (g.attributes.uv) g.deleteAttribute("uv");
  return g;
}
function canopy(lobes: [number, number, number, number][], sx = 1, sy = 1) {
  // a cluster of lumpy lobes, darker underneath: reads as foliage, not a ball
  const parts = lobes.map(([x, y, z, r], i) => {
    const g = new THREE.IcosahedronGeometry(r, 1);
    const p = g.attributes.position as THREE.BufferAttribute;
    for (let k = 0; k < p.count; k++) {
      const n = Math.sin(p.getX(k) * 5.1 + i) * Math.cos(p.getZ(k) * 4.3 - i) * 0.12 * r;
      p.setXYZ(k, p.getX(k) * sx * (1 + n), p.getY(k) * sy * (1 + n), p.getZ(k) * sx * (1 + n));
    }
    g.translate(x, y, z);
    const ng = g.toNonIndexed(); ng.computeVertexNormals();
    const c = new Float32Array(ng.attributes.position.count * 3);
    for (let k = 0; k < ng.attributes.position.count; k++) {
      const v = 0.62 + 0.38 * THREE.MathUtils.clamp((ng.attributes.position.getY(k) - (y - r * sy)) / (2 * r * sy), 0, 1) + (i % 3) * 0.04;
      c[k * 3] = c[k * 3 + 1] = c[k * 3 + 2] = Math.min(1, v);
    }
    ng.setAttribute("color", new THREE.BufferAttribute(c, 3));
    ng.deleteAttribute("uv");
    return ng;
  });
  return mergeGeometries(parts);
}
function tint(g: THREE.BufferGeometry, hex: number) {
  const c = new THREE.Color(hex), a = g.attributes.color as THREE.BufferAttribute;
  for (let k = 0; k < a.count; k++) a.setXYZ(k, a.getX(k) * c.r, a.getY(k) * c.g, a.getZ(k) * c.b);
  return g;
}
function branch(x0: number, y0: number, x1: number, y1: number, z1: number, r: number) {
  const len = Math.hypot(x1 - x0, y1 - y0, z1);
  const b = new THREE.CylinderGeometry(r * 0.6, r, len, 5); b.translate(0, len / 2, 0);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(x1 - x0, y1 - y0, z1).normalize());
  b.applyQuaternion(q); b.translate(x0, y0, 0);
  return b;
}
// ---- trees with real crowns: forked trunks, limbs and twigs, and leaf clusters as crossed alpha-cut cards
// (lit as if they were round, so the crown shades like foliage, with sky showing through the gaps)
const WOOD_UV = 0.97;
function leafTexture() {
  const c = document.createElement("canvas"); c.width = c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff"; g.fillRect(240, 0, 16, 16); // the opaque corner the wood samples
  let s = 7;
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 420; i++) {
    const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 104;
    const x = 112 + Math.cos(a) * d, y = 144 + Math.sin(a) * d;
    const l = 130 + r() * 125 | 0;
    g.save(); g.translate(x, y); g.rotate(r() * Math.PI * 2);
    g.fillStyle = `rgb(${l * 0.92 | 0},${l},${l * 0.85 | 0})`;
    g.beginPath(); g.ellipse(0, 0, 5 + r() * 5, 2.4 + r() * 2.2, 0, 0, Math.PI * 2); g.fill();
    g.restore();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
class TreeKit {
  pos: number[] = []; nor: number[] = []; col: number[] = []; uv: number[] = [];
  constructor(private rnd: () => number) {}
  private v(p: THREE.Vector3, n: THREE.Vector3, c: THREE.Color, u: number, w: number) { this.pos.push(p.x, p.y, p.z); this.nor.push(n.x, n.y, n.z); this.col.push(c.r, c.g, c.b); this.uv.push(u, w); }
  /** a tapered limb from a to b */
  limb(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, color: number) {
    const g = new THREE.CylinderGeometry(r1, r0, a.distanceTo(b), 5, 1, true).toNonIndexed();
    g.translate(0, a.distanceTo(b) / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
    g.translate(a.x, a.y, a.z);
    const P = g.attributes.position, N = g.attributes.normal, C = new THREE.Color(color), p = new THREE.Vector3(), n = new THREE.Vector3();
    for (let i = 0; i < P.count; i++) this.v(p.fromBufferAttribute(P, i), n.fromBufferAttribute(N, i), C, WOOD_UV, WOOD_UV);
  }
  /** a clump of leaves: crossed cards around p, normals pointing out from the crown centre */
  clump(p: THREE.Vector3, r: number, centre: THREE.Vector3, color: THREE.Color, flat = 1) {
    const q = new THREE.Quaternion(), e = new THREE.Euler();
    for (let k = 0; k < 4; k++) {
      const horiz = k === 3;
      e.set(horiz ? -Math.PI / 2 + (this.rnd() - 0.5) * 0.5 : (this.rnd() - 0.5) * 0.7, (k / 3) * Math.PI + this.rnd() * 0.8, (this.rnd() - 0.5) * 0.5);
      q.setFromEuler(e);
      const sy = horiz ? 1 : flat;
      const corners = [[-1, -1, 0, 0], [1, -1, 0.875, 0], [1, 1, 0.875, 0.875], [-1, 1, 0, 0.875]].map(([x, y, u, w]) => ({ p: new THREE.Vector3(x * r, y * r * sy, 0).applyQuaternion(q).add(p), u, w }));
      const shade = color.clone().multiplyScalar(0.85 + this.rnd() * 0.3);
      for (const i of [0, 1, 2, 0, 2, 3]) {
        const cn = corners[i], n = cn.p.clone().sub(centre).normalize();
        // leaves low in the crown sit in its own shade
        const s = shade.clone().multiplyScalar(0.72 + 0.28 * Math.max(0, n.y * 0.5 + 0.5));
        this.v(cn.p, n, s, cn.u, cn.w);
      }
    }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    return g;
  }
}
/** a broadleaf street tree (plane tree, linden, jacaranda): trunk forking into 3–4 limbs, each splitting into twigs with leaf clumps */
function broadleafTree() {
  let s = 11; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const k = new TreeKit(rnd), bark = 0x5b4a3a, leaf = new THREE.Color(0.95, 1, 0.92);
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const fork = V(0.1, 2.6, 0), centre = V(0, 5.4, 0);
  k.limb(V(0, 0, 0), fork, 0.3, 0.22, bark);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + rnd() * 0.6, out = 1.4 + rnd() * 0.9;
    const tip = V(Math.cos(a) * out, 4.6 + rnd() * 1.4, Math.sin(a) * out);
    k.limb(fork, tip, 0.17, 0.09, bark);
    for (let j = 0; j < 3; j++) {
      const b = a + (rnd() - 0.5) * 1.6, o2 = out + 0.6 + rnd() * 1.2;
      const t2 = V(Math.cos(b) * o2, tip.y + 0.4 + rnd() * 1.3, Math.sin(b) * o2);
      k.limb(tip, t2, 0.08, 0.035, bark);
      k.clump(t2, 1.35 + rnd() * 0.5, centre, leaf);
      k.clump(tip.clone().lerp(t2, 0.45).add(V(0, 0.4, 0)), 1.1 + rnd() * 0.4, centre, leaf);
      k.clump(t2.clone().add(V((rnd() - 0.5) * 1.2, 0.8 + rnd() * 0.6, (rnd() - 0.5) * 1.2)), 1.0 + rnd() * 0.4, centre, leaf);
    }
  }
  k.clump(V(0, 6.6, 0), 1.2, centre, leaf);
  return k.geometry();
}
/** the umbrella pine: a tall bare leaning trunk, limbs spreading out at the top, a wide flat crown of needle clumps */
function umbrellaPine() {
  let s = 23; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const k = new TreeKit(rnd), bark = 0x5a4232, needles = new THREE.Color(0x4b7340);
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const fork = V(0.45, 5.8, 0), centre = V(0.3, 7.2, 0);
  k.limb(V(0, 0, 0), fork, 0.34, 0.22, bark);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + rnd() * 0.5, out = 1.8 + rnd() * 1.2;
    const tip = V(0.3 + Math.cos(a) * out, 7.3 + rnd() * 0.7, Math.sin(a) * out);
    k.limb(fork, tip, 0.15, 0.07, bark);
    for (let j = 0; j < 3; j++) {
      const b = a + (rnd() - 0.5) * 1.4, o2 = out + 0.5 + rnd() * 1.4;
      k.clump(V(0.3 + Math.cos(b) * o2, 7.9 + rnd() * 0.5, Math.sin(b) * o2), 1.2 + rnd() * 0.4, centre, needles, 0.45);
    }
  }
  k.clump(V(0.3, 8.3, 0), 1.4, centre, needles, 0.45);
  return k.geometry();
}

function treeGeometries() {
  // 0: umbrella pine (pinheiro manso): bare leaning trunk forking into a wide flat crown
  const pt = new THREE.CylinderGeometry(0.2, 0.34, 6.2, 6); pt.translate(0, 3.1, 0); pt.rotateZ(0.08);
  void pt;
  const pine = umbrellaPine();
  // 1: broadleaf (jacaranda/plane tree): trunk, two limbs, a cloud of lobes; tinted per instance
  const bt = new THREE.CylinderGeometry(0.18, 0.3, 3.2, 6); bt.translate(0, 1.6, 0);
  void bt;
  const broad = broadleafTree();
  // 2: palm: a curved ringed trunk and drooping fronds
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const seg = new THREE.CylinderGeometry(0.2 - i * 0.02, 0.24 - i * 0.02, 2.1, 6); seg.translate(0, 1.05, 0); seg.rotateZ(-0.05 * i);
    seg.translate(0.09 * i * i * 0.5, i * 2, 0);
    parts.push(colored(seg, i % 2 ? 0x7a6248 : 0x6c563e));
  }
  for (let i = 0; i < 9; i++) {
    const f = new THREE.ConeGeometry(0.55, 4.2, 3, 4); f.scale(1, 1, 0.18); f.translate(0, 2.1, 0);
    const p = f.attributes.position as THREE.BufferAttribute;
    for (let k = 0; k < p.count; k++) { const y = p.getY(k); p.setX(k, p.getX(k) - y * y * 0.05); }
    f.rotateZ(-Math.PI / 2 + 0.35 + (i % 3) * 0.15); f.rotateY((i / 9) * Math.PI * 2); f.translate(0.55, 8, 0);
    parts.push(colored(f, i % 2 ? 0x4f7f34 : 0x5d8f3c));
  }
  const palm = mergeGeometries(parts);
  // 3: beach parasol (canopy tinted per instance)
  const pp = new THREE.CylinderGeometry(0.04, 0.04, 2.3, 5); pp.translate(0, 1.15, 0); pp.rotateZ(0.08);
  const pa = new THREE.ConeGeometry(1.25, 0.55, 8, 1, true); pa.translate(0, 2.25, 0);
  const pb = new THREE.ConeGeometry(1.25, 0.55, 8, 1, true); pb.rotateX(Math.PI); pb.scale(1, 0.05, 1); pb.translate(0, 1.98, 0);
  const towel = new THREE.BoxGeometry(0.8, 0.03, 1.8); towel.translate(0.9, 0.02, 0.4);
  const parasol = mergeGeometries([colored(pp, 0xdddddd), colored(pa, 0xffffff), colored(pb, 0xffffff), colored(towel, 0xffffff)]);
  // 4: bush (low lumpy shrub, tinted per instance)
  const bush = canopy([[0, 0.7, 0, 0.9], [0.8, 0.55, 0.3, 0.7], [-0.7, 0.6, -0.2, 0.75], [0.1, 0.5, -0.8, 0.6]], 1, 0.8);
  // 5: flower bed: a kerbed round bed of soil and flower clumps (flowers tinted per instance)
  const kerb = new THREE.CylinderGeometry(2.1, 2.1, 0.25, 16, 1, true); kerb.translate(0, 0.12, 0);
  const soil = new THREE.CylinderGeometry(2.05, 2.05, 0.18, 16); soil.translate(0, 0.09, 0);
  const fl = canopy(Array.from({ length: 9 }, (_, i) => [Math.cos(i * 0.7) * (0.4 + (i % 3) * 0.5), 0.3, Math.sin(i * 0.7) * (0.4 + (i % 3) * 0.5), 0.32] as [number, number, number, number]), 1, 0.7);
  const bed = mergeGeometries([colored(kerb, 0xd9d4c8), colored(soil, 0x5a4232), fl]);
  // 6: park bench: wooden slats on cast-iron legs (faces +z)
  const seat = new THREE.BoxGeometry(1.7, 0.06, 0.45); seat.translate(0, 0.46, 0);
  const back = new THREE.BoxGeometry(1.7, 0.36, 0.05); back.rotateX(-0.2); back.translate(0, 0.72, -0.24);
  const legs = [-0.7, 0.7].map((x) => { const l = new THREE.BoxGeometry(0.06, 0.46, 0.5); l.translate(x, 0.23, 0); return colored(l, 0x2a2b2e); });
  const bench = mergeGeometries([colored(seat, 0x8a5a36), colored(back, 0x8a5a36), ...legs]);
  return [pine, broad, palm, parasol, bush, bed, bench];
}
function lampGeometry() {
  const pole = new THREE.CylinderGeometry(0.07, 0.11, 4.6, 6); pole.translate(0, 2.3, 0);
  const arm = new THREE.BoxGeometry(0.06, 0.06, 0.9); arm.translate(0, 4.45, 0.42);
  return mergeGeometries([colored(pole, 0x22302a), colored(arm, 0x22302a)]);
}
function lanternGeometry() {
  const l = new THREE.CylinderGeometry(0.16, 0.24, 0.45, 6); l.translate(0, 4.2, 0.85);
  return l;
}

const M4 = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), S = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0);
const COLOR = new THREE.Color(), SODIUM = new THREE.Color(1, 0.62, 0.28);

class Tier {
  mesh: THREE.InstancedMesh;
  style: THREE.InstancedBufferAttribute;
  constructor(geo: THREE.BufferGeometry, mat: THREE.Material, cap: number, scene: THREE.Scene, withStyle: boolean) {
    const g = geo.clone();
    this.style = new THREE.InstancedBufferAttribute(new Float32Array(cap * 2), 2);
    if (withStyle) g.setAttribute("aStyle", this.style);
    this.mesh = new THREE.InstancedMesh(g, mat, cap);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    scene.add(this.mesh);
  }
  get cap() { return this.mesh.instanceMatrix.count; }
  finish(n: number) {
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor!.needsUpdate = true;
    this.style.needsUpdate = true;
  }
}

/** x, z and radius in which the real lamps (rua.ts) stand instead of the plain far-off ones */
export const nearLamps = { value: new THREE.Vector3(0, 0, 0) };
export class CityRenderer {
  near: Tier; mid: Tier; far: Tier; roofs: Tier; trees: Tier[]; lamps: Tier; lanterns: Tier; glows: THREE.InstancedMesh;
  lanternMat: THREE.MeshStandardMaterial;
  facades: Facades;
  constructor(scene: THREE.Scene, shadows: boolean) {
    this.facades = new Facades(scene, shadows);
    const box = unitBox();
    const caps = preset().caps;
    this.near = new Tier(box, buildingMaterial(true), caps[0], scene, true);
    this.mid = new Tier(box, buildingMaterial(false), caps[1], scene, true);
    this.far = new Tier(box, buildingMaterial(false), caps[2], scene, true);
    this.near.mesh.castShadow = shadows; this.near.mesh.receiveShadow = true;
    this.mid.mesh.receiveShadow = true;
    const roofMat = new THREE.MeshStandardMaterial({ roughness: 0.82 });
    roofMat.onBeforeCompile = (sh) => {
      sh.uniforms.uMat = matTex;
      // clay tiles laid down the slope: u runs along the eaves, v up the roof
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vRf; varying vec3 vRT; varying vec3 vRB; varying float vSeed;").replace("#include <begin_vertex>", `#include <begin_vertex>
        { vec3 sc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz)); vec3 n = normalize(normal);
          bool end = abs(n.x) > abs(n.z); float run = end ? 0.28 * sc.x : 0.5 * sc.z, k = length(vec2(run, sc.y));
          vRf = vec2(end ? position.z * sc.z : position.x * sc.x, position.y * k); vSeed = fract(instanceMatrix[3].x * 0.137 + instanceMatrix[3].z * 0.071);
          vec3 T = end ? vec3(0.0, 0.0, -sign(n.x)) : vec3(sign(n.z), 0.0, 0.0), B = end ? vec3(-sign(n.x) * run / sc.x, sc.y / sc.y, 0.0) : vec3(0.0, 1.0, -sign(n.z) * run / sc.z);
          vRT = normalize((viewMatrix * instanceMatrix * vec4(T, 0.0)).xyz); vRB = normalize((viewMatrix * instanceMatrix * vec4(B, 0.0)).xyz); }`);
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec2 vRf; varying vec3 vRT; varying vec3 vRB; varying float vSeed; vec3 gB;\n${MAT_GLSL}
        float rn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); vec4 h = fract(sin(vec4(dot(i,vec2(127.1,311.7)), dot(i+vec2(1,0),vec2(127.1,311.7)), dot(i+vec2(0,1),vec2(127.1,311.7)), dot(i+vec2(1,1),vec2(127.1,311.7))))*43758.5453); return mix(mix(h.x,h.y,f.x), mix(h.z,h.w,f.x), f.y); }`)
        .replace("#include <color_fragment>", `#include <color_fragment>
          gB = matS(4.0, vRf * 0.5); float age = rn(vRf * 0.6 + vSeed * 50.0), one = rn(vRf * vec2(4.5, 3.0) + vSeed * 9.0);
          diffuseColor.rgb = mix(vec3(0.40, 0.15, 0.075), vec3(0.47, 0.22, 0.12), one) * mix(1.0, 0.72, vSeed) * (0.15 + 0.85 * gB.z);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.13, 0.12, 0.085) * gB.z, smoothstep(0.45, 0.95, age) * (0.3 + 0.5 * vSeed)); // lichen and soot`)
        .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
          { float fd = 1.0 - smoothstep(40.0, 130.0, length(vViewPosition)); normal = normalize(normal + (vRT * gB.x + vRB * gB.y) * fd); }`);
    };
    this.roofs = new Tier(hipRoof(), roofMat, 50000, scene, false);
    this.roofs.mesh.castShadow = shadows; this.roofs.mesh.receiveShadow = true;
    const treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true });
    const leafMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, map: leafTexture(), alphaTest: 0.45, side: THREE.DoubleSide });
    this.trees = treeGeometries().map((g, i) => { const t = new Tier(g, i <= 1 ? leafMat : treeMat, 24000, scene, false); t.mesh.castShadow = shadows; return t; });
    const fade = (m: THREE.MeshStandardMaterial) => { m.onBeforeCompile = (sh) => { sh.uniforms.uNearLamp = nearLamps; sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform vec3 uNearLamp;").replace("#include <begin_vertex>", "#include <begin_vertex>\nif (distance(instanceMatrix[3].xz, uNearLamp.xy) < uNearLamp.z) transformed *= 0.0;"); }; return m; };
    this.lamps = new Tier(lampGeometry(), fade(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.3 })), 9000, scene, false);
    this.lanternMat = fade(new THREE.MeshStandardMaterial({ color: 0x333333, emissive: 0xffd08a, emissiveIntensity: 0 }));
    this.lanterns = new Tier(lanternGeometry(), this.lanternMat, 9000, scene, false);
    const glowTex = makeGlowTexture();
    this.glows = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffc070, fog: true }), 6000);
    this.glows.count = 0; this.glows.frustumCulled = false; this.glows.matrixAutoUpdate = false;
    scene.add(this.glows);
  }

  private fillBuildings(t: Tier, list: Building[][], minH = 0, near = false) {
    let n = 0;
    const st = t.style.array as Float32Array;
    for (const bl of list) for (const b of bl) {
      if (b.h < minH) continue;
      if (n >= t.cap) break;
      let h = b.h;
      if (b.model) {
        // up close the Patch model is drawn; the box only shows as a stone plinth on slopes
        if (near) { if (b.style !== Style.Stone) continue; h = b.my! - b.y0 + 0.1; }
        else if (b.always) continue;
      }
      Q.setFromAxisAngle(Y, b.rot);
      M4.compose(V.set(b.x, b.y0, b.z), Q, S.set(b.w, h, b.d));
      t.mesh.setMatrixAt(n, M4);
      t.mesh.setColorAt(n, COLOR.set(b.model && near ? 0xb8ad98 : b.color));
      st[n * 2] = b.style; st[n * 2 + 1] = b.seed;
      n++;
    }
    t.finish(n);
  }

  rebuild(near: ChunkData[], mid: ChunkData[], far: ChunkData[], treeChunks: ChunkData[], lampChunks: ChunkData[]) {
    this.fillBuildings(this.near, near.map((c) => c.buildings), 0, true);
    this.facades.setChunks(near);
    this.fillBuildings(this.mid, mid.map((c) => c.buildings));
    this.fillBuildings(this.far, far.map((c) => c.buildings), preset().farMinH);
    // roofs for near + mid
    let n = 0;
    for (const c of [...near, ...mid]) for (const b of c.buildings) {
      if (!b.roof || n >= this.roofs.cap) continue;
      if (b.model && (b.always || near.includes(c))) continue;
      Q.setFromAxisAngle(Y, b.rot);
      M4.compose(V.set(b.x, b.y0 + b.h, b.z), Q, S.set(b.w + 0.7, Math.min(b.w, b.d) * 0.32, b.d + 0.7));
      this.roofs.mesh.setMatrixAt(n, M4);
      this.roofs.mesh.setColorAt(n, COLOR.set(b.roofColor));
      n++;
    }
    this.roofs.finish(n);
    // trees
    const counts = [0, 0, 0, 0, 0, 0, 0];
    for (const c of treeChunks) for (const t of c.trees) {
      const tier = this.trees[t.type];
      const k = counts[t.type];
      if (k >= tier.cap) continue;
      Q.setFromAxisAngle(Y, t.rot);
      M4.compose(V.set(t.x, t.y - 0.2, t.z), Q, S.setScalar(t.s));
      tier.mesh.setMatrixAt(k, M4);
      if (t.type === 1) COLOR.setHSL(0.27 + (t.rot % 1) * 0.05, 0.4, 0.33);
      else if (t.type === 3) COLOR.setHSL([0, 0.58, 0.13, 0.95, 0.33][Math.floor(t.rot) % 5], 0.75, 0.55);
      else if (t.type === 4) COLOR.setHSL(0.26 + (t.rot % 1) * 0.08, 0.42, 0.3);
      else if (t.type === 5) COLOR.setHSL([0.0, 0.12, 0.85, 0.95, 0.75][Math.floor(t.rot) % 5], 0.8, 0.55);
      else COLOR.setRGB(1, 1, 1);
      // jacarandas in the city get their lilac bloom
      if (t.type === 1 && t.rot > 4.4) COLOR.setRGB(0.62, 0.5, 0.85);
      tier.mesh.setColorAt(k, COLOR);
      counts[t.type]++;
    }
    this.trees.forEach((t, i) => t.finish(counts[i]));
    // lamps
    let l = 0;
    for (const c of lampChunks) for (const lp of c.lamps) {
      if (l >= this.lamps.cap) break;
      Q.setFromAxisAngle(Y, lp.rot);
      M4.compose(V.set(lp.x, lp.y, lp.z), Q, S.setScalar(1));
      this.lamps.mesh.setMatrixAt(l, M4); this.lamps.mesh.setColorAt(l, COLOR.setRGB(1, 1, 1));
      this.lanterns.mesh.setMatrixAt(l, M4); this.lanterns.mesh.setColorAt(l, COLOR.setRGB(1, 1, 1));
      l++;
    }
    this.lamps.finish(l); this.lanterns.finish(l);
    this.lampList = lampChunks.flatMap((c) => c.lamps);
    lampField.set("street", this.lampList.map((l) => ({ x: l.x + Math.sin(l.rot) * 0.85, y: l.y, z: l.z + Math.cos(l.rot) * 0.85, r: 24, c: SODIUM, k: 5.5 })));
  }
  lampList: Lamp[] = [];

  /** Billboard glows face the camera; called each frame at night only. */
  updateGlows(cam: THREE.Camera, night: number) {
    this.lanternMat.emissiveIntensity = night * 2.2;
    if (night < 0.05) { this.glows.count = 0; return; }
    let n = 0;
    const q = cam.quaternion;
    for (const lp of this.lampList) {
      const dx = lp.x - cam.position.x, dz = lp.z - cam.position.z;
      if (dx * dx + dz * dz > 450 * 450) continue;
      const real = Math.hypot(lp.x - nearLamps.value.x, lp.z - nearLamps.value.y) < nearLamps.value.z ? 0 : 0.85, ox = Math.sin(lp.rot) * real, oz = Math.cos(lp.rot) * real;
      M4.compose(V.set(lp.x + ox, lp.y + 4.1, lp.z + oz), q, S.setScalar(2.6));
      this.glows.setMatrixAt(n++, M4);
      if (n >= 6000) break;
    }
    this.glows.count = n;
    this.glows.instanceMatrix.needsUpdate = true;
    (this.glows.material as THREE.MeshBasicMaterial).opacity = night * 0.9;
  }
}

function makeGlowTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.25, "rgba(255,220,160,0.5)"); gr.addColorStop(1, "rgba(255,200,120,0)");
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
export type { Tree };
export { Style };
