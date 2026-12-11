/*
  The game itself: his animal on the island, the camera that pulls back as he grows,
  moving by dragging a finger (or tapping where to go, or the arrow keys),
  eating, growing, turning into the next animal, roaring, and the gentle wild animals.
*/
import * as THREE from 'three';
import { Creature, loadBase, type Motion } from '../render/creature';
import { World, height, SPAWN, softDot, passable, topAt, R, type Mode } from './world';
import { FoodField } from './food';
import { WildLife, lerpAngle } from './wild';
import { Fx, CONFETTI, SPARKS } from './fx';
import * as P from './progress';
import { type Animal, type Vine } from '../data/tree';
import { sound } from '../audio';
import { save } from '../save';
import { portrait } from '../render/portraits';

export type Quality = 'low' | 'medium' | 'high';
export interface Hooks {
  /** progress changed (a bite, a new size, a new animal) */
  changed(): void;
  /** the beetle is full: show the three vines */
  pick(): void;
  /** he became a new animal */
  became(a: Animal, first: boolean): void;
  /** top of a vine (all = every vine done) */
  top(all: boolean): void;
  /** a meat-eater bit him (shrink = he lost a size, on hard) */
  hurt(shrink: boolean): void;
}

/** how far under the surface a sea animal swims (as a part of its length) */
const SINK = 0.13;
/** how deep the water around a big sea animal should be when he's put somewhere new */
const seaRoom = (s: number) => Math.min(s * 0.3, 9);
const LEAVES = ['#3f9a3e', '#78c850', '#5cbf3a', '#a2e06a', '#8a5a2b'];
const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();

export class Game {
  r: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  cam = new THREE.PerspectiveCamera(50, 1, 0.05, 4000);
  world: World;
  food = new FoodField();
  wild: WildLife;
  fx = new Fx();
  sun = new THREE.DirectionalLight('#fff4dd', 2.4);
  hemi = new THREE.HemisphereLight('#ffffff', '#5d8a4a', 1.6);
  /** 0 out in the sun … 1 deep in a cave */
  private dark = 0;

  p: P.Progress;
  me!: Creature;
  pos = new THREE.Vector3(SPAWN.x, 0, SPAWN.y);
  yaw = Math.PI;
  private lastCamPos = new THREE.Vector3();
  vel = new THREE.Vector3();
  /** body length on screen right now (eases toward the real one) */
  size: number;
  alt = 0;
  paused = true;
  motion: Motion = 'idle';
  /** inside a turning-into-the-next-animal moment */
  busy = false;
  hooks: Partial<Hooks> = {};
  /** extra things to move each frame (friends online) */
  tickers: ((dt: number) => void)[] = [];
  /** he roared (friends online hear it too) */
  onRoar: () => void = () => {};
  /** 0..1: the roar is ready again at 1 */
  roarCharge = 1;
  /** a flyer up in the air (the button lands him to walk) */
  airborne = true;
  /** in the water right now */
  wet = false;

  private input = new THREE.Vector2();      // -1..1 from the finger or keys
  private target: THREE.Vector3 | null = null; // tap-to-go
  private keys = new Set<string>();
  private scared = 0;
  private lastBite = 0;
  private hungrySaid = -60;
  private bigSaid = -60;
  private yumCount = 0;
  private stompT = 0;
  private shake = 0;
  private t = 0;
  private saveT = 0;
  private viewT = 0;
  private splashT = 0;
  private ouchSaid = -60;
  private hint: THREE.Mesh;
  private cocoon: THREE.Mesh;
  private pointer: { id: number; x: number; y: number; t: number; moved: boolean } | null = null;
  stick = { on: false, x: 0, y: 0, kx: 0, ky: 0 };
  /** which way the camera looks (0 = north); it swings round behind him as he walks, and two fingers turn it */
  camYaw = 0;
  /** how far back the camera sits (pinch, mouse wheel): 0.5 close … 2.5 far */
  zoom = 1;
  /** a drag steers in the directions the camera had when the finger went down, so the camera can swing round without bending his path */
  private dragYaw = 0;
  /** which way the stick pointed when the walk was last lined up with the camera */
  private dragDir = 0;
  /** right mouse button held: dragging turns the camera */
  private mouseTurn: { id: number; x: number; yaw: number } | null = null;
  /** after a turn by hand, the camera leaves the angle alone for a while */
  private camHold = 0;
  private steering = false;
  private touches = new Map<number, { x: number; y: number }>();
  private gesture: { d: number; a: number; mx: number; zoom: number; yaw: number } | null = null;

  constructor(public canvas: HTMLCanvasElement, p: P.Progress, public quality: Quality = 'high') {
    this.p = p;
    this.r = new THREE.WebGLRenderer({ canvas, antialias: quality !== 'low', powerPreference: 'high-performance' });
    this.r.setPixelRatio(Math.min(devicePixelRatio, quality === 'high' ? 2 : quality === 'medium' ? 1.5 : 1));
    this.r.outputColorSpace = THREE.SRGBColorSpace;
    this.r.shadowMap.enabled = quality !== 'low'; this.r.shadowMap.type = THREE.PCFShadowMap;
    this.scene.background = new THREE.Color('#9fd8ff');
    this.scene.fog = new THREE.Fog('#bfe6ff', 60, 500);
    this.scene.add(this.hemi);
    this.sun.castShadow = quality !== 'low'; this.sun.shadow.mapSize.setScalar(quality === 'high' ? 2048 : 1024);
    this.sun.shadow.bias = -0.0005; this.scene.add(this.sun, this.sun.target);
    this.world = new World(quality);
    this.wild = new WildLife(quality !== 'low');
    this.scene.add(this.world.group, this.food.group, this.wild.group, this.fx.group);
    // a bouncing arrow over the nearest food when he can't find any
    this.hint = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1, 4).rotateX(Math.PI), new THREE.MeshBasicMaterial({ color: '#ffe14a', transparent: true, opacity: 0.9, depthTest: false }));
    this.hint.renderOrder = 10; this.hint.visible = false; this.scene.add(this.hint);
    this.cocoon = new THREE.Mesh(new THREE.SphereGeometry(0.5, 24, 16), new THREE.MeshStandardMaterial({ color: '#fff6c8', emissive: '#ffd84a', emissiveIntensity: 0.9, transparent: true, opacity: 0.9, roughness: 0.3 }));
    this.cocoon.scale.set(1, 1.25, 1); this.cocoon.visible = false; this.scene.add(this.cocoon);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: softDot(), color: '#fff1a0', transparent: true, opacity: 0.8, depthWrite: false }));
    glow.scale.setScalar(3); this.cocoon.add(glow);

    this.size = P.sizeOf(p);
    this.ground();
    this.spawnMe(false);
    this.settle(false);
    this.wild.level = p.level; this.wild.setSize(this.size);
    this.bindInput();
    addEventListener('resize', () => this.resize()); this.resize();
    let last = performance.now();
    // keep it smooth on any iPad: when frames get slow, draw fewer pixels (and more again when there's room)
    const maxPR = this.r.getPixelRatio(); let pr = maxPR, win = 0, frames = 0, slowest = 0, warm = 3;
    const loop = (now: number) => {
      const raw = (now - last) / 1000, dt = Math.min(0.05, raw); last = now;
      this.frame(dt);
      if ((warm -= raw) < 0 && !document.hidden) {
        win += raw; frames++; slowest = Math.max(slowest, raw);
        if (win > 1.5) {
          const ms = win / frames * 1000;
          // (a stall, such as the tab coming back, says nothing about how fast it draws)
          if (slowest < 0.3) {
            if (ms > 24 && pr > 0.75) { pr = Math.max(0.75, pr - 0.25); this.r.setPixelRatio(pr); this.resize(); }
            else if (ms < 11 && pr < maxPR) { pr = Math.min(maxPR, pr + 0.25); this.r.setPixelRatio(pr); this.resize(); }
          }
          win = 0; frames = 0; slowest = 0;
        }
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  get animal() { return P.current(this.p); }
  get flyer() { return this.animal.move === 'fly'; }
  get swimmer() { return !!this.animal.swims || this.animal.move === 'swim'; }
  /** lives in the sea and can't come out on land */
  get aquatic() { return !!this.animal.aquatic; }
  get mode(): Mode { return this.flyer && this.airborne ? 'air' : this.aquatic ? 'sea' : this.swimmer ? 'swim' : 'land'; }
  /**
   * if he can't be where he is (a sea animal on land, a land animal out at sea, grown too big for a cave
   * or a pond), take him to the nearest place he can be. Big sea animals go out to the open sea.
   */
  settle(show = true) {
    const s = P.sizeOf(this.p), m = this.flyer ? 'land' : this.mode;
    if (this.flyer && this.airborne) return;
    const fine = (x: number, z: number) => passable(x, z, m, s) && (m !== 'sea' || s < 1.5 || Math.hypot(x, z) > R * 0.98);
    if (passable(this.pos.x, this.pos.z, m, s) && (m !== 'sea' || s < 1.5 || height(this.pos.x, this.pos.z) < -seaRoom(s))) return;
    for (let r = Math.max(1, s); r < 1000; r += Math.max(1.5, s * 0.5)) {
      const n = Math.max(12, Math.min(72, Math.round(r / 3))), a0 = Math.random() * 6.28;
      for (let i = 0; i < n; i++) {
        const a = a0 + i / n * Math.PI * 2, x = this.pos.x + Math.cos(a) * r, z = this.pos.z + Math.sin(a) * r;
        if (!fine(x, z)) continue;
        this.pos.set(x, 0, z); this.target = null; this.vel.set(0, 0, 0); this.ground();
        if (show) { this.food.clear(); this.wild.clear(); this.fx.burst(this.pos.clone().setY(this.pos.y + s * 0.5), s, CONFETTI, 30, 1.2, 0.8, 0.5, false); sound.poof(); }
        return;
      }
    }
  }
  /** how fast he goes: big animals cover more ground, but not quite in proportion */
  speed() { const s = this.size; return s * 2.5 * (s < 3 ? 1 : Math.pow(3 / s, 0.3)) + Math.min(0.5, s * 0.8); }
  /** land, or take off again (flyers) */
  toggleFly() {
    if (!this.flyer || this.busy) return;
    if (this.airborne && !passable(this.pos.x, this.pos.z, 'land', this.size)) { sound.boing(); return; } // no landing in the sea
    this.airborne = !this.airborne; sound.tap();
    this.fx.burst(this.pos.clone().setY(Math.max(0, height(this.pos.x, this.pos.z)) + this.size * 0.1), this.size * 0.8, ['#ffffff', '#e8f4ff'], 14, 1, 0.4, 0.2);
    this.hooks.changed?.();
  }

  private resize() {
    this.r.setSize(innerWidth, innerHeight, false);
    this.cam.aspect = innerWidth / innerHeight;
    // a phone held upright is narrow: a wider lens, so he still sees around him
    this.cam.fov = this.cam.aspect < 1 ? 66 : this.cam.aspect < 1.4 ? 55 : 50;
    this.cam.updateProjectionMatrix();
  }

  /** put his current animal on screen */
  private spawnMe(pop: boolean) {
    const old = this.me;
    this.me = new Creature(this.animal, { shadows: this.quality !== 'low' });
    this.me.obj.scale.setScalar(pop ? 0.001 : this.size);
    this.scene.add(this.me.obj);
    if (old) this.me.ready.then(() => old.dispose()); // keep the old one until the new one is in (behind the cocoon)
    // get the next pictures and model ready
    portrait(this.animal.key);
    const n = P.next(this.p); if (n) { portrait(n.key); loadBase(n.model); }
  }

  // ---------- input ----------
  private bindInput() {
    const c = this.canvas;
    try { const z = Number(localStorage.getItem('dino-zoom')); if (z >= 0.5 && z <= 2.5) this.zoom = z; } catch { /* no storage */ }
    const keepZoom = () => { try { localStorage.setItem('dino-zoom', this.zoom.toFixed(2)); } catch { /* no storage */ } };
    const twoFinger = () => {
      const [p, q] = [...this.touches.values()];
      return { d: Math.hypot(q.x - p.x, q.y - p.y), a: Math.atan2(q.y - p.y, q.x - p.x), mx: (p.x + q.x) / 2 };
    };
    c.addEventListener('contextmenu', e => e.preventDefault());
    c.addEventListener('pointerdown', e => {
      // on a computer the right (or middle) mouse button drags the camera round
      if (e.pointerType === 'mouse' && (e.button === 2 || e.button === 1)) {
        e.preventDefault(); this.mouseTurn = { id: e.pointerId, x: e.clientX, yaw: this.camYaw };
        try { c.setPointerCapture?.(e.pointerId); } catch { /* gone */ }
        return;
      }
      this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try { c.setPointerCapture?.(e.pointerId); } catch { /* the finger already lifted */ }
      if (this.touches.size === 2) {
        // two fingers: pinch to zoom, turn or slide sideways to swing the camera round; no walking meanwhile
        this.pointer = null; this.stick.on = false; this.input.set(0, 0);
        const g = twoFinger(); this.gesture = { ...g, zoom: this.zoom, yaw: this.camYaw };
        return;
      }
      if (this.pointer || this.touches.size > 2) return;
      this.pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), moved: false };
      this.stick = { on: true, x: e.clientX, y: e.clientY, kx: e.clientX, ky: e.clientY };
      this.steering = false;
    });
    c.addEventListener('pointermove', e => {
      const mt = this.mouseTurn;
      if (mt && mt.id === e.pointerId) { this.turnCam(mt.yaw - (e.clientX - mt.x) / innerWidth * Math.PI * 1.5); return; }
      const t = this.touches.get(e.pointerId); if (t) { t.x = e.clientX; t.y = e.clientY; }
      if (this.gesture && this.touches.size >= 2) {
        const g = twoFinger(), g0 = this.gesture;
        this.zoom = THREE.MathUtils.clamp(g0.zoom * g0.d / Math.max(20, g.d), 0.5, 2.5);
        let da = g.a - g0.a; da = Math.atan2(Math.sin(da), Math.cos(da));
        this.turnCam(g0.yaw - da - (g.mx - g0.mx) / innerWidth * Math.PI * 1.5);
        return;
      }
      const pt = this.pointer; if (!pt || pt.id !== e.pointerId) return;
      const dx = e.clientX - pt.x, dy = e.clientY - pt.y, d = Math.hypot(dx, dy);
      if (d > 12) { pt.moved = true; this.target = null; }
      const R = Math.min(innerWidth, innerHeight) * 0.09;
      const k = Math.min(1, d / R);
      this.input.set(d > 0 ? dx / d * k : 0, d > 0 ? dy / d * k : 0);
      this.stick.kx = pt.x + (d > 0 ? dx / d * Math.min(d, R) : 0); this.stick.ky = pt.y + (d > 0 ? dy / d * Math.min(d, R) : 0);
    });
    const up = (e: PointerEvent) => {
      if (this.mouseTurn?.id === e.pointerId && e.pointerType === 'mouse' && (e.button === 2 || e.button === 1 || e.type === 'pointercancel')) { this.mouseTurn = null; return; }
      this.touches.delete(e.pointerId);
      if (this.gesture) { if (this.touches.size < 2) { this.gesture = null; keepZoom(); } return; }
      const pt = this.pointer; if (!pt || pt.id !== e.pointerId) return;
      this.pointer = null; this.stick.on = false; this.input.set(0, 0);
      if (!pt.moved && performance.now() - pt.t < 350) this.tapAt(e.clientX, e.clientY);
    };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    // mouse wheel zooms; Q/E (Й/У) turn the camera
    c.addEventListener('wheel', e => { e.preventDefault(); this.zoom = THREE.MathUtils.clamp(this.zoom * Math.exp(e.deltaY * 0.0015), 0.5, 2.5); keepZoom(); }, { passive: false });
    // Safari zooms the whole page on a pinch even when told not to; the pinch belongs to the camera
    for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, e => e.preventDefault(), { passive: false });
    document.addEventListener('touchmove', e => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
    addEventListener('keydown', e => { this.keys.add(e.key.toLowerCase()); if (e.key === ' ') this.roar(); });
    addEventListener('keyup', e => this.keys.delete(e.key.toLowerCase()));
    addEventListener('blur', () => this.keys.clear());
  }
  private tapAt(x: number, y: number) {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(x / innerWidth * 2 - 1, -(y / innerHeight) * 2 + 1), this.cam);
    // walk the ray until it meets the ground
    const o = ray.ray.origin, d = ray.ray.direction, step = Math.max(0.004, this.size * 0.25);
    for (let s = 0; s < 4000; s += step) {
      tmp.copy(o).addScaledVector(d, s);
      if (tmp.y < Math.max(0, height(tmp.x, tmp.z))) { this.target = tmp.clone(); this.fx.burst(tmp.clone().setY(Math.max(0, height(tmp.x, tmp.z)) + 0.1), this.size * 0.5, SPARKS, 10, 0.6, 0.5, 0.5); sound.tap(); return; }
    }
  }

  // ---------- actions ----------
  /**
   * ROAR: small animals nearby see stars (easy to catch), animals up to twice his size run away,
   * fruit falls from the trees, and a ring goes out across the ground. Then it needs a moment to charge.
   */
  roar() {
    if (this.busy || this.paused || this.roarCharge < 1) return;
    this.roarCharge = 0;
    sound.call(this.animal.sound, this.size, 1);
    this.onRoar();
    this.me.flash = 1; this.me.shout(); this.scared = 2.5; this.shake = Math.min(1, this.size / 12);
    this.fx.burst(this.mouth(), this.size * 0.8, ['#ffffff', '#ffe9a8'], 16, 1.4, 0.5, 0);
    this.wild.roared(this.pos, this.size);
    if (!this.p.top && !this.aquatic) this.food.shake(this.pos.x, this.pos.z, this.size, this.p.vine, 3);
    this.ringOut();
  }
  private ringGeo = new THREE.RingGeometry(0.8, 1, 48).rotateX(-Math.PI / 2);
  /** the roar's ring rolling out over the ground */
  ringOut(at = this.pos, size = this.size) {
    const m = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ color: '#fff6c8', transparent: true, opacity: 0.8, depthWrite: false }));
    m.position.copy(at).setY(Math.max(0, height(at.x, at.z)) + size * 0.05); this.scene.add(m);
    let k = 0;
    const step = (dt: number) => {
      k += dt / 0.7; const e = 1 - Math.pow(1 - Math.min(1, k), 3);
      m.scale.setScalar(size * (0.5 + e * 9)); (m.material as THREE.MeshBasicMaterial).opacity = 0.8 * (1 - k);
      if (k >= 1) { m.removeFromParent(); (m.material as THREE.Material).dispose(); this.tickers.splice(this.tickers.indexOf(step), 1); }
    };
    this.tickers.push(step);
  }
  /** he picked a vine (at the full beetle, or a new one at the top) */
  choose(v: Vine) {
    P.pick(this.p, v);
    sound.say('vine-' + v, true);
    this.transform(true);
  }
  /** start again as an animal from the book */
  become(key: string) {
    if (!P.become(this.p, key)) return;
    this.transform(false);
  }

  private mouth() {
    return tmp2.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)).multiplyScalar(this.size * 0.42).add(this.pos).setY(this.pos.y + this.size * 0.22).clone();
  }

  private ground(dt = 1) {
    const h = height(this.pos.x, this.pos.z);
    this.wet = h < -this.size * 0.12;
    // sea animals swim just under the surface, swimmers float on it and bob; big land animals wade along the bottom
    const bob = Math.sin(this.t * 2.2) * this.size * 0.025;
    const floor = this.aquatic ? Math.max(h + this.size * 0.05, -this.size * SINK + bob) : this.wet && this.swimmer ? -this.size * 0.16 + bob : h;
    if (this.flyer && this.airborne) {
      let up = Math.max(0, topAt(this.pos.x, this.pos.z)) + this.cruise();
      // swoop down to food just below and ahead, then climb back up
      const m = this.mouth(), dip = this.size * 2.4;
      let best = Infinity;
      for (const f of this.food.items) {
        const d = Math.hypot(f.base.x - m.x, f.base.z - m.z);
        if (d < dip && d < best) { best = d; up = Math.min(up, f.base.y - this.size * 0.2 + d * 0.35); }
      }
      up = Math.max(up, floor + this.size * 0.05);
      this.alt += (up - this.alt) * Math.min(1, dt * 3);
      this.pos.y = Math.max(floor, this.alt);
    } else {
      // land gently after flying
      this.alt = this.alt > floor + 0.01 ? this.alt + (floor - this.alt) * Math.min(1, dt * 4) : floor;
      this.pos.y = Math.max(floor, this.alt);
    }
  }
  private cruise() { return this.size * 1.1 + Math.min(1, this.size); }

  // ---------- eating and growing ----------
  private ate(worth: number, at: THREE.Vector3, gold: boolean) {
    const ev = P.eat(this.p, worth);
    this.lastBite = this.t; this.me.chomp();
    sound.bite(this.size); if (gold) sound.sparkle(8);
    this.fx.burst(at, this.size * 0.4, gold ? ['#ffd23f', '#fff7b0', '#ffffff'] : SPARKS, gold ? 30 : 12, 1, 0.6, 0.6);
    if (ev === 'bite') {
      if (++this.yumCount % 7 === 0 && !sound.busy) sound.say('yum');
      if (P.need(this.p) - this.p.food <= 2 && P.need(this.p) - this.p.food + worth > 2 && !sound.busy) sound.say('almost');
    } else if (ev === 'grow') {
      sound.sparkle(10); sound.say('grow', true);
      this.fx.burst(this.pos.clone().setY(this.pos.y + this.size * 0.5), this.size, CONFETTI, 40, 1.2, 1, 1, false);
      this.wild.setSize(P.sizeOf(this.p));
      this.settle();
    } else if (ev === 'evolve') this.transform(true);
    else if (ev === 'pick') { this.busy = true; this.hooks.pick?.(); }
    else if (ev === 'top') this.celebrate();
    save(this.p, ev !== 'bite');
    this.hooks.changed?.();
  }

  /** the cocoon, the poof, and his new animal */
  private transform(first: boolean) {
    this.busy = true; this.target = null;
    const a = this.animal;
    sound.say('change', true);
    const start = this.t, from = this.size;
    this.cocoon.visible = true; this.cocoon.position.copy(this.pos).setY(this.pos.y + from * 0.35);
    loadBase(a.model);
    let swapped = false;
    const step = () => {
      const k = this.t - start;
      const s = Math.max(from, P.sizeOf(this.p)) * 1.1;
      this.cocoon.scale.set(s, s * 1.25, s).multiplyScalar(Math.min(1, k / 0.8) * (1 + Math.sin(k * 14) * 0.04 * Math.min(1, k)));
      this.cocoon.rotation.y += 0.05;
      (this.cocoon.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.6 + Math.sin(k * 10) * 0.3 + k * 0.3;
      if (k > 0.8) this.me.obj.visible = false;
      if (k > 1.9 && !swapped) {
        swapped = true;
        this.size = P.sizeOf(this.p);
        this.spawnMe(true);
        this.cocoon.visible = false;
        sound.poof(); sound.sparkle(12);
        const c = this.pos.clone().setY(this.pos.y + this.size * 0.4);
        this.fx.burst(c, this.size * 1.4, ['#ffffff', '#fff1c0'], 40, 1.6, 0.7, 0.2);
        this.fx.burst(c, this.size * 1.6, CONFETTI, 70, 1.4, 1.4, 1, false);
        sound.say('as-' + a.key);
        sound.call(a.sound, this.size, 0.8);
        this.wild.setSize(this.size);
        if (this.flyer) this.airborne = true;
        this.food.clear();
        this.ground();
        this.settle();
        save(this.p, true);
        this.hooks.became?.(a, first);
        this.hooks.changed?.();
      }
      if (swapped) {
        const pk = Math.min(1, (k - 1.9) / 0.5);
        this.me.obj.scale.setScalar(this.size * (pk < 1 ? 1.25 * pk - 0.25 * pk * pk * pk : 1));
      }
      if (k > 2.5) { this.busy = false; this.tickers.splice(this.tickers.indexOf(step), 1); this.me.obj.scale.setScalar(this.size); }
    };
    this.tickers.push(step);
  }

  private celebrate() {
    const all = P.allDone(this.p);
    this.busy = true;
    sound.say(all ? 'all' : 'top', true);
    sound.call(this.animal.sound, this.size, 1);
    let n = 0;
    const id = setInterval(() => {
      const a = Math.random() * 6.28, r = this.size * (1 + Math.random() * 3);
      this.fx.burst(this.pos.clone().add(new THREE.Vector3(Math.cos(a) * r, this.size * (1.5 + Math.random() * 2), Math.sin(a) * r)), this.size * 1.2, CONFETTI, 60, 1.6, 1.6, 1, false);
      sound.sparkle(6);
      if (++n > 12) { clearInterval(id); this.busy = false; }
    }, 350);
    this.hooks.top?.(all);
  }

  // ---------- every frame ----------
  private frame(dt: number) {
    this.t += dt;
    for (const f of [...this.tickers]) f(dt);
    const live = !this.paused;
    if (live) this.step(dt);
    else this.me.update(dt * 0.5);
    this.fx.update(dt);
    this.world.update(dt, this.pos.x, this.pos.z, this.size, this.pos.y);
    this.camera(dt);
    this.r.render(this.scene, this.cam);
  }

  private step(dt: number) {
    this.p.played += dt;
    this.roarCharge = Math.min(1, this.roarCharge + dt / 2.5);
    this.wild.level = this.p.level;
    if ((this.saveT += dt) > 10) { this.saveT = 0; save(this.p); }
    this.scared = Math.max(0, this.scared - dt);
    // where he wants to go
    const want = new THREE.Vector2(this.input.x, this.input.y);
    const k = this.keys;
    if (k.has('a') || k.has('arrowleft') || k.has('ф')) want.x -= 1;
    if (k.has('d') || k.has('arrowright') || k.has('в')) want.x += 1;
    if (k.has('w') || k.has('arrowup') || k.has('ц')) want.y -= 1;
    if (k.has('s') || k.has('arrowdown') || k.has('ы')) want.y += 1;
    if (want.lengthSq() > 0.01) this.target = null;
    else if (this.target) {
      const dx = this.target.x - this.pos.x, dz = this.target.z - this.pos.z, d = Math.hypot(dx, dz);
      if (d < this.size * 0.4) this.target = null; else want.set(dx / d, dz / d).multiplyScalar(Math.min(1, d / (this.size * 1.5) + 0.4));
    }
    if (want.length() > 1) want.normalize();
    if (this.busy) want.set(0, 0);
    // the camera turns, so turn screen directions into the world: a finger drag uses the camera as it was when
    // the finger went down, keys use it as it is now (a tap-to-walk target is already in the world)
    if (this.keys.has('q') || this.keys.has('й')) this.turnCam(this.camYaw + dt * 1.8);
    if (this.keys.has('e') || this.keys.has('у')) this.turnCam(this.camYaw - dt * 1.8);
    if (!this.target && want.lengthSq() > 0.0001) {
      // a steady push keeps its way even as the camera swings round behind him; a new push (the finger
      // or keys change direction) lines up with the camera as it is now, so up is always away from the camera
      const dir = Math.atan2(want.x, want.y); let dd = dir - this.dragDir; dd = Math.atan2(Math.sin(dd), Math.cos(dd));
      if (!this.steering || (Math.abs(dd) > 0.5 && want.length() > 0.35)) { this.steering = true; this.dragYaw = this.camYaw; this.dragDir = dir; }
      const cy = this.dragYaw, cs = Math.cos(cy), sn = Math.sin(cy);
      want.set(cs * want.x + sn * want.y, -sn * want.x + cs * want.y);
    } else if (!this.pointer) this.steering = false;
    const inAir = this.flyer && this.airborne;
    // flying is fastest; flyers walk slowly on the ground; swimmers are quick in the water and slow on land
    const base = this.speed() * (inAir ? 1.35 : this.flyer ? 0.5 : this.swimmer ? (this.wet ? 1.3 : this.animal.move === 'swim' ? 0.55 : 1) : 1);
    const sp = base * want.length();
    if (sp > 0.01) this.yaw = lerpAngle(this.yaw, Math.atan2(want.x, want.y), Math.min(1, dt * 8));
    const fx = Math.sin(this.yaw) * sp, fz = Math.cos(this.yaw) * sp;
    // soft bumps fade
    this.vel.multiplyScalar(Math.pow(0.04, dt));
    let nx = this.pos.x + (fx + this.vel.x) * dt, nz = this.pos.z + (fz + this.vel.z) * dt;
    // where he can go; if he's somewhere he shouldn't be (grown too big for a cave), any way out will do
    const mode = this.mode, here = passable(this.pos.x, this.pos.z, mode, this.size);
    const ok = (x: number, z: number) => passable(x, z, mode, this.size) ||
      (!here && (mode === 'sea' ? height(x, z) <= height(this.pos.x, this.pos.z) + 0.05 : Math.hypot(x, z) < R * 1.3));
    if (!ok(nx, nz)) { if (ok(nx, this.pos.z)) nz = this.pos.z; else if (ok(this.pos.x, nz)) nx = this.pos.x; else { nx = this.pos.x; nz = this.pos.z; } }
    this.pos.x = nx; this.pos.z = nz;
    this.ground(dt);
    // grow smoothly toward his real size
    const real = P.sizeOf(this.p);
    if (!this.busy) { this.size += (real - this.size) * Math.min(1, dt * 2); this.me.obj.scale.setScalar(this.size); }
    this.me.obj.position.copy(this.pos); this.me.obj.rotation.y = this.yaw;
    this.me.obj.visible = !this.cocoon.visible || this.me.obj.visible;
    const moving = sp > 0.05;
    this.motion = inAir ? (sp > base * 0.75 ? 'flyFast' : 'fly') : moving ? (sp > base * 0.75 && (!this.wet || this.aquatic) ? 'run' : 'walk') : 'idle';
    // splashes and ripples while swimming
    if (this.wet && (this.splashT -= dt) <= 0) {
      this.splashT = (moving ? 0.22 : 0.9) * (this.aquatic ? 2.5 : 1);
      const back = this.pos.clone().add(new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)).multiplyScalar(this.size * 0.4)).setY(0.02);
      this.fx.burst(moving ? back : this.pos.clone().setY(0.02), this.size * 0.35, ['#ffffff', '#c8f0ff', '#8fdcff'], moving ? 8 : 3, 0.7, 0.35, 0.6);
      if (!moving || Math.random() < 0.3) this.ringOut(this.pos, this.size * 0.12);
      if (moving && Math.random() < 0.25) sound.tap();
    }
    this.me.setMotion(this.motion,
      THREE.MathUtils.clamp(sp / Math.max(0.05, this.size) * 0.45, 0.6, 2.2));
    this.me.update(dt);
    if (moving && !inAir && !this.wet && this.size > 4) { this.stompT -= dt; if (this.stompT <= 0) { this.stompT = 0.45 + this.size * 0.012; sound.stomp(this.size); this.shake = Math.max(this.shake, Math.min(0.25, this.size / 80)); } }

    // food
    this.food.update(dt, this.pos.x, this.pos.z, this.size, this.p.vine, mode, this.world.caves.inside);
    if (!this.busy && !this.p.top) {
      const m = this.mouth();
      for (const f of this.food.eatAt(m, this.size * 0.45, this.size * 1.4, dt)) this.ate(f.worth, f.base, f.kind === 'gold');
    } else if (this.p.top && !this.busy) {
      // a giant still munches for fun
      for (const f of this.food.eatAt(this.mouth(), this.size * 0.45, this.size * 1.2, dt)) { sound.bite(this.size); this.fx.burst(f.base, this.size * 0.4, SPARKS, 12, 1, 0.6, 0.6); }
    }
    // a hint when he can't find food
    const hungry = this.t - this.lastBite > 12 && !this.p.top && !this.busy;
    const near = hungry ? this.food.nearest(this.pos) : null;
    this.hint.visible = !!near;
    if (near) {
      this.hint.position.copy(near.base).setY(near.base.y + near.size * 1.4 + Math.abs(Math.sin(this.t * 4)) * near.size * 0.8);
      this.hint.scale.setScalar(Math.max(near.size * 1.2, this.size * 0.25));
      if (this.t - this.hungrySaid > 45 && this.t - this.lastBite > 20) { this.hungrySaid = this.t; sound.say('hungry'); }
    }

    // the other animals
    const w = this.wild.update(dt, this.pos, this.size, this.mouth(), this.speed(), mode);
    if (w.eaten && !this.busy) {
      // he caught a smaller animal: big food
      const e = w.eaten, at = e.pos.clone().setY(e.pos.y + e.size * 0.4);
      sound.star(); this.fx.burst(at, this.size * 0.6, ['#ffe14a', '#ffffff', '#ffb0d0'], 26, 1.2, 0.8, 0.8);
      if (!this.p.top) this.ate(2 + Math.round(8 * e.size / this.size), at, false);
      else { sound.bite(this.size); this.me.chomp(); }
    }
    if (w.bite && !this.busy) {
      const r = P.hurt(this.p, this.p.level === 'hard' ? 3 : 2);
      if (r !== 'none') {
        this.me.flash = 1; this.shake = Math.max(this.shake, 0.5); sound.boing();
        this.fx.burst(this.pos.clone().setY(this.pos.y + this.size * 0.5), this.size * 0.6, ['#ff5a5a', '#ffffff'], 14, 1, 0.5, 0.5);
        if (this.t - this.ouchSaid > 20) { this.ouchSaid = this.t; sound.say('big'); }
        if (r === 'shrink') { sound.poof(); this.wild.setSize(P.sizeOf(this.p)); }
        save(this.p, r === 'shrink');
        this.hooks.hurt?.(r === 'shrink');
        this.hooks.changed?.();
      }
    }
    if (w.bump) { this.vel.addScaledVector(w.bump, this.speed() * 2.5); sound.boing(); this.me.flash = Math.max(this.me.flash, 0.5); }
    if (w.roar && this.t - this.bigSaid > 30 && this.t - this.ouchSaid > 10) { this.bigSaid = this.t; setTimeout(() => sound.say('big'), 900); }
  }

  /** the player turns the camera: the way he's walking turns with it, so the controls stay the same on screen */
  private turnCam(yaw: number) {
    this.dragYaw += yaw - this.camYaw; this.camYaw = yaw; this.camHold = 6;
  }

  private camera(dt: number) {
    const s = this.size;
    // swing round behind him while he walks, so he sees where he's going (unless the camera was just turned by hand)
    this.camHold = Math.max(0, this.camHold - dt);
    const moving = Math.hypot(this.me.obj.position.x - this.lastCamPos.x, this.me.obj.position.z - this.lastCamPos.z) / Math.max(dt, 1e-4);
    this.lastCamPos.copy(this.me.obj.position);
    let d = (this.yaw + Math.PI) - this.camYaw; d = Math.atan2(Math.sin(d), Math.cos(d));
    // (not when he walks towards the camera: swinging all the way round would turn his controls back to front)
    if (this.camHold <= 0 && !this.busy && moving > this.speed() * 0.3 && Math.abs(d) < 2) {
      const w = 1.1 * dt; this.camYaw += THREE.MathUtils.clamp(d, -w, w) * Math.min(1, Math.abs(d) * 2);
    }
    // further back and higher than before, more so on a narrow phone screen; pinch / wheel scale it
    const narrow = this.cam.aspect < 1 ? 1.12 : 1, z = this.zoom * narrow;
    const dist = (s * 3.1 + Math.min(2.4, s * 1.6) + (this.flyer ? s * 0.6 : 0)) * z, up = (s * 1.5 + Math.min(1, s * 0.75)) * z;
    const fwdX = -Math.sin(this.camYaw), fwdZ = -Math.cos(this.camYaw);
    // look a little ahead of him, so he sits low on the screen with the way ahead above him
    const look = tmp.copy(this.pos).setY(this.pos.y + s * 0.35);
    look.x += fwdX * s * 0.9 * z; look.z += fwdZ * s * 0.9 * z;
    const want = tmp2.set(look.x - fwdX * dist, look.y + up, look.z - fwdZ * dist);
    // keep above the ground (and above a cave's rock, unless he's inside it)
    const top = this.world.caves.inside ? height : topAt;
    const gh = Math.max(0, top(want.x, want.z)) + s * 0.6 + Math.min(0.3, s * 0.5);
    if (want.y < gh) want.y = gh;
    // snap when far off (start, teleport, a big growth), glide otherwise; never let it dip under the ground
    if (this.cam.position.distanceTo(want) > dist * 6) this.cam.position.copy(want); else this.cam.position.lerp(want, Math.min(1, dt * 4));
    const under = Math.max(0, top(this.cam.position.x, this.cam.position.z)) + Math.min(0.3, s * 0.5) + s * 0.3;
    if (this.cam.position.y < under) this.cam.position.y = under;
    if (this.shake > 0) { this.shake = Math.max(0, this.shake - dt * 1.5); this.cam.position.x += (Math.random() - 0.5) * this.shake * s * 0.3; this.cam.position.y += (Math.random() - 0.5) * this.shake * s * 0.3; }
    this.cam.lookAt(look);
    // in a cave: lift its roof off, and it's dim inside
    this.world.caves.update(this.pos.x, this.pos.y, this.pos.z, this.cam.position.x, this.cam.position.y, this.cam.position.z);
    this.dark += ((this.world.caves.inside ? 1 : 0) - this.dark) * Math.min(1, dt * 2);
    this.hemi.intensity = 1.6 - 1.0 * this.dark; this.sun.intensity = 2.4 - 1.9 * this.dark;
    if ((this.viewT -= dt) <= 0) { this.viewT = 0.2; for (const k of this.world.clearView(this.cam.position.x, this.cam.position.z, this.pos.x, this.pos.z, s)) { this.fx.burst(k, s * 0.7, LEAVES, 30, 1.2, 1.2, 1, false); sound.stomp(s); this.shake = Math.max(this.shake, 0.3); } }
    const fog = this.scene.fog as THREE.Fog; fog.near = dist * 2 + 30; fog.far = dist * 8 + 380;
    this.cam.near = Math.max(0.006, s * 0.08); this.cam.far = Math.max(fog.far * 1.3, 900); this.cam.updateProjectionMatrix();
    // the sun follows him so his shadow stays sharp
    this.sun.position.copy(this.pos).add(new THREE.Vector3(30, 60, 40).multiplyScalar(Math.max(1, s / 4)));
    this.sun.target.position.copy(this.pos);
    const sc = this.sun.shadow.camera; const e = Math.max(6, s * 7); sc.left = -e; sc.right = e; sc.top = e; sc.bottom = -e; sc.near = 1; sc.far = 200 * Math.max(1, s / 4); sc.updateProjectionMatrix();
  }

  /** jump to a spot on the island (next to a friend) */
  teleport(x: number, z: number) {
    this.pos.set(x, 0, z); this.target = null; this.vel.set(0, 0, 0); this.ground();
    this.settle(false); this.ground();
    this.cam.position.set(x, this.pos.y + this.size * 3, z + this.size * 4);
    if (this.flyer) this.airborne = true;
    this.food.clear(); this.wild.clear();
    this.fx.burst(this.pos.clone().setY(this.pos.y + this.size * 0.5), this.size, CONFETTI, 30, 1.2, 0.8, 0.5, false); sound.poof();
  }

  /** start the game in full (after the title tap) */
  start() { this.paused = false; this.lastBite = this.t; }
}
