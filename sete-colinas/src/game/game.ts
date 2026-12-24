import { Post } from "./post";
import { lampField } from "../world/lampfield";
import * as THREE from "three";
import { SETTINGS, preset, TINY } from "../core/settings";
import { GAME_TITLE, IS_TOUCH, Quality } from "../config";
import { Input } from "../core/input";
import { world, step as physicsStep } from "../core/physics";
import { CameraRig, CAM } from "../player/camera";
import { Player } from "../player/player";
import { DayNight } from "../world/sky";
import { Water } from "../world/water";
import { ChunkManager } from "../world/chunks";
import { CityRenderer, nightUniform } from "../world/cityRender";
import { CityModels } from "../world/cityModels";
import { buildLandTexture } from "../world/raster";
import { districtName } from "../world/layout";
import { buildMonuments } from "../world/monuments";
import { Debug } from "../ui/debug";

const LID = new THREE.Color(), SEA_SUN = new THREE.Color(), SEA_TOP = new THREE.Color(), SEA_HOR = new THREE.Color();
export class Game {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  input: Input;
  rig: CameraRig;
  sky: DayNight;
  water: Water;
  city: CityRenderer;
  models: CityModels;
  chunks: ChunkManager;
  player: Player;
  debug: Debug;
  time = 0;
  paused = false;
  /** a scripted camera (cutscenes): [px, py, pz, tx, ty, tz] */
  camOverride: number[] | null = null;
  /** slow motion (the weapon wheel) */
  timeScale = 1;
  quality: Quality;
  private last = performance.now();
  fps = 60;
  private fpsAcc = 0; private fpsN = 0;
  frameMs = 0;
  post: Post | null = null;
  // ---- adaptive resolution: hold the frame rate by trading pixels
  private pr = 1; private maxPR = 1; private prT = 0; private prFrames = 0; private prGood = 0; private prCeil = 9; private prCeilT = 0;
  private govern(realDt: number) {
    this.prT += realDt; this.prFrames++;
    this.prCeilT -= realDt;
    if (this.prCeilT <= 0) this.prCeil = 9;
    if (this.prT < 1.5) return;
    const fps = this.prFrames / this.prT;
    this.prT = 0; this.prFrames = 0;
    if (this.paused || document.hidden || SETTINGS.res > 0) return;
    // aim for the frame-rate cap (or 60), never above
    const tgt = SETTINGS.fps > 0 ? Math.min(SETTINGS.fps, 60) : 60;
    let next = this.pr;
    if (fps < tgt * 0.8) { next = Math.max(0.55, this.pr - (fps < 35 ? 0.2 : 0.1)); this.prGood = 0; this.prCeil = this.pr - 0.01; this.prCeilT = 40; }
    else if (fps > tgt * 0.95) { if (++this.prGood >= 3) { next = Math.min(this.maxPR, this.prCeil, this.pr + 0.1); this.prGood = 0; } }
    else this.prGood = 0;
    // still too slow at a low resolution: the lens effects go before any more pixels do
    if (this.post?.enabled && fps < tgt * 0.6 && this.pr <= 0.8) { this.post.enabled = false; return; }
    if (Math.abs(next - this.pr) > 0.01) {
      this.pr = next;
      this.renderer.setPixelRatio(next);
      this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    }
  }
  /** current render scale (debug) */
  get renderScale() { return this.pr; }
  /** worst CPU frame time over the last 5 s (stall detector) */
  worstMs = 0; private worstT = 0;
  onFrame: ((dt: number) => void)[] = [];
  /** once, right after the next picture is drawn (photos) */
  afterRender: (() => void)[] = [];
  /** run every frame, paused or not (menus, map, HUD) */
  preFrame: ((dt: number) => void)[] = [];

  constructor(canvas: HTMLCanvasElement, quality: Quality, monuments?: THREE.Object3D) {
    this.quality = quality;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality === "high", powerPreference: "high-performance", stencil: true });
    // start at native-ish resolution; the frame-rate governor below raises or lowers it to hold ~60 fps
    this.maxPR = Math.min(Math.max(1, window.devicePixelRatio), preset().maxRes);
    // start sharp; the governor drops it if the frame rate suffers
    this.pr = Math.min(1.5, this.maxPR);
    if (IS_TOUCH) this.renderer.capabilities.maxTextureSize = TINY ? 512 : 1024; // three shrinks any bigger picture on its way in
    this.renderer.setPixelRatio(this.pr);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.8;
    this.renderer.shadowMap.enabled = quality !== "low" || SETTINGS.shadows;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.info.autoReset = false;
    if (quality === "high") this.post = new Post();
    this.camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.3, 9500);
    this.scene.fog = new THREE.FogExp2(0xbfd3e2, 0.00028);
    this.input = new Input(canvas);
    this.rig = new CameraRig(this.camera);
    this.sky = new DayNight(this.scene);
    const sun = this.sky.sun;
    sun.castShadow = this.renderer.shadowMap.enabled;
    { const n = quality === "high" ? 4096 : 1024; sun.shadow.mapSize.set(n, n); }
    const sc = sun.shadow.camera as THREE.OrthographicCamera;
    { const r = quality === "high" ? 75 : 60; sc.left = sc.bottom = -r; sc.right = sc.top = r; } sun.shadow.radius = 2.2; sc.near = 50; sc.far = 900;
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.6;
    const T = (m: string) => console.info(`[boot] game: ${m} ${(performance.now() - (window as any).__t0g).toFixed(0)}`);
    (window as any).__t0g = performance.now();
    this.water = new Water(this.scene); T("water");
    buildLandTexture(this.renderer.capabilities.getMaxAnisotropy(), this.renderer.capabilities.maxTextureSize); T("land texture");
    this.scene.add(monuments ?? buildMonuments());
    this.city = new CityRenderer(this.scene, this.renderer.shadowMap.enabled);
    T("city");
    this.models = new CityModels(this.scene, this.renderer.shadowMap.enabled); T("models");
    this.chunks = new ChunkManager(this.scene, this.city, this.models); T("chunks");
    this.applySettings();
    // spawn: Praça do Comércio, by the river, looking north through the Arco da Rua Augusta
    const spawn = { x: 2050, z: 3030 };
    this.chunks.ensurePhysics(spawn.x, spawn.z);
    this.player = new Player(this.scene, spawn.x, spawn.z);
    this.rig.yaw = 0; // look north up Rua Augusta
    T("player");
    this.chunks.update(this.player.pos, this.player.pos, 1e9); T("stream");
    this.debug = new Debug();
    window.addEventListener("resize", () => this.resize());
    document.title = GAME_TITLE;
  }

  /** render distance, resolution, shadows: live from SETTINGS */
  applySettings() {
    const p = preset(), R = SETTINGS.render;
    this.chunks.viewDist = R;
    this.chunks.midDist = Math.min(R, Math.max(p.mid, Math.min(R * 0.3, 2500)));
    this.chunks.nearDist = Math.min(R, p.near);
    this.camera.far = Math.max(9500, R * 1.3); this.camera.updateProjectionMatrix();
    (this.scene.fog as THREE.FogExp2).density = Math.min(0.0009, 0.84 / R);
    this.sky.sun.castShadow = SETTINGS.shadows && this.renderer.shadowMap.enabled;
    this.maxPR = SETTINGS.res > 0 ? SETTINGS.res : Math.min(Math.max(1, window.devicePixelRatio), p.maxRes);
    this.pr = SETTINGS.res > 0 ? SETTINGS.res : Math.min(this.pr, this.maxPR);
    this.renderer.setPixelRatio(this.pr);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.prCeil = 9;
  }

  resize() {
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
  }

  /** Focus point for streaming and the camera. */
  focus = new THREE.Vector3();

  frame() {
    const now = performance.now();
    const realDt = (now - this.last) / 1000;
    this.govern(realDt);
    let dt = realDt;
    this.last = now;
    dt = Math.min(dt, 1 / 20) * this.timeScale;
    const t0 = performance.now();
    this.input.poll();
    if (this.input.debugHit) this.debug.toggle();
    for (const f of this.preFrame) f(Math.min(realDt, 1 / 20));
    if (!this.paused) {
      this.time += dt;
      for (const f of this.onFrame) f(dt);
      // physics: substep when frames are long
      const sub = dt > 1 / 45 ? 2 : 1;
      for (let s = 0; s < sub; s++) physicsStep(dt / sub);
      this.sky.update(dt, this.focus);
      this.sky.updateEnv(this.renderer, this.scene);
      nightUniform.value = this.sky.night;
      const fog = this.scene.fog as THREE.FogExp2;
      fog.color.copy(this.sky.fogColor); { const up = Math.min(1, Math.max(0, (this.camera.position.y - 50) / 450)); fog.density = Math.min(0.0009, 0.84 / SETTINGS.render) * (1 - 0.4 * up * up * (3 - 2 * up)); } fog.density *= 1 + 1.6 * this.sky.rain; // clearer air up high; rain closes it in
      this.scene.environmentIntensity = this.sky.under ? 0.6 : 0.55 + 0.33 * (1 - this.sky.night) + 0.9 * Math.min(1, this.sky.rain * 2) * (1 - this.sky.night); if (this.sky.under) fog.density = 0.011;
      const skyU = (this.sky.sky.material as THREE.ShaderMaterial).uniforms;
      this.water.follow(this.camera.position.x, this.camera.position.z);
      { // under rain clouds the sea mirrors a grey lid, and the sun leaves no glitter on it
        const r = Math.min(1, this.sky.rain * 2), grey = (o: THREE.Color, c: THREE.Color, k: number) => { const l = (c.r * 0.3 + c.g * 0.55 + c.b * 0.15) * k; return o.copy(c).lerp(LID.setRGB(l * 0.96, l, l * 1.05), r * 0.92); };
        this.water.update(this.time, this.sky.sunDir, SEA_SUN.copy(skyU.uSunCol.value).multiplyScalar(1 - 0.94 * r), grey(SEA_TOP, skyU.uTop.value, 1.15), grey(SEA_HOR, skyU.uHorizon.value, 0.8), this.sky.night);
      }
      this.water.mist(dt, this.camera.position, this.sky.night);
      this.city.updateGlows(this.camera, this.sky.night);
      this.city.facades.update(this.focus.x, this.focus.z);
      lampField.update(this.focus.x, this.focus.z, this.sky.night);
    }
    this.chunks.update(this.camera.position, this.focus, 4);
    const ov = this.camOverride ?? (window as any).__cam;
    if (ov) { this.camera.position.set(ov[0], ov[1], ov[2]); this.camera.lookAt(ov[3], ov[4], ov[5]); this.focus.set(ov[3], ov[4], ov[5]); }
    this.renderer.info.reset();
    if (this.post?.enabled) this.post.render(this.renderer, this.scene, this.camera, this.time, this.sky.night, { dir: this.sky.sunDir, col: (this.sky.sky.material as THREE.ShaderMaterial).uniforms.uSunCol.value, haze: this.sky.fogColor });
    else this.renderer.render(this.scene, this.camera);
    if (this.afterRender.length) for (const f of this.afterRender.splice(0)) f();
    this.input.endFrame();
    this.frameMs = performance.now() - t0;
    this.worstT += realDt;
    if (this.worstT > 5) { this.worstT = 0; this.worstMs = 0; }
    if (this.time > 2) this.worstMs = Math.max(this.worstMs, this.frameMs);
    this.fpsAcc += realDt; this.fpsN++;
    if (this.fpsAcc > 0.5) { this.fps = this.fpsN / this.fpsAcc; this.fpsAcc = 0; this.fpsN = 0; }
    if (this.debug.on) this.debug.update(this);
  }

  /** islands (islands.ts) answer first when you're out there */
  nameOutside: (x: number, z: number) => string | null = () => null;
  districtName() { return this.nameOutside(this.focus.x, this.focus.z) ?? districtName(this.focus.x, this.focus.z); }
  get world() { return world; }
}
export { CAM };
