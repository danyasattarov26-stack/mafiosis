import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { sound } from './audio';
import { FlatMover, FLAT } from './player/flat';
import { FlatControls } from './player/flatControls';
import { VRRig } from './player/vr';
import { Avatar } from './render/avatar';
import { Aim, Rope, ZipView } from './render/lines';
import { Vignette } from './render/vignette';
import { bedroom } from './room/bedroom';
import { Room3D } from './room/build';
import { K, RoomData } from './room/data';
import { furnished } from './room/furnish';
import { RoomLight } from './room/lit';
import { openPhoto } from './room/photo';
import { buildRoom, hasRoom, readScan, Scan, thingsIn } from './room/scan';
import { Grapple } from './sim/grapple';
import { Locomotion, nextStanding } from './sim/locomotion';
import { BIG, clampSize, sized, sizeName, SMALL } from './sim/scale';
import { checkLine, nearest, Ride, Zip, ZIP } from './sim/zip';
import { Blob } from './render/blob';
import { Toy, Toys, TOYS } from './toys/toys';
import { Page, Panel } from './ui/panel';

const REACH = 2.6, SNAP = Math.PI / 6, UP = new THREE.Vector3(0, 1, 0);
export type Source = { kind: 'bedroom' } | { kind: 'scan'; data: RoomData };
type Stage = 'scan' | 'big' | 'shrinking' | 'tiny';

const store = { get: (k: string) => { try { return localStorage.getItem('roomlings:' + k); } catch { return null; } }, set: (k: string, v: string) => { try { localStorage.setItem('roomlings:' + k, v); } catch { /* private mode */ } } };

export class Game {
  scene = new THREE.Scene();
  renderer: THREE.WebGLRenderer;
  camera: THREE.PerspectiveCamera;
  rig = new THREE.Group();
  stage: Stage;
  room: Room3D | null = null;
  source: Source | null = null;
  me: Avatar;
  head = new THREE.Vector3(); headQ = new THREE.Quaternion();
  hands: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(), new THREE.Vector3()];
  aims: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 0, -1)];
  /** 1 at the usual toy size, 0.08 to 4 as players choose, 8 at real size */
  size = 1; private goal: number | null = null; private chosen = 1; private tight = 0; private said = '';
  toys: Toys | null = null; /** the toy being driven, and the one in each hand */ car: Toy | null = null; held: (Toy | null)[] = [null, null];
  private carYaw = 0; private seated = new THREE.Vector3(); private grip = [0, 1].map(() => ({ p: new THREE.Vector3(), q: new THREE.Quaternion() })); private wasHand = [new THREE.Vector3(), new THREE.Vector3()]; private hooked: ({ t: Toy; at: THREE.Vector3 } | null)[] = [null, null];
  private sub: '' | 'size' | 'toys' = ''; private shade = new Blob(0.55);
  loco: Locomotion | null = null; flat: FlatMover | null = null;
  vr: VRRig | null = null; controls: FlatControls | null = null;
  grapples = [new Grapple(), new Grapple()];
  ropes = [new Rope(35), new Rope(190)];
  zips = new Map<string, { zip: Zip; view: ZipView; mine: boolean }>();
  ride: Ride | null = null; private rideHand = 0; private rideCool = 0;
  pending: THREE.Vector3 | null = null;
  panel = new Panel();
  t = 0;
  /** true while in a passthrough-capable session */
  ar = false;
  /** true when the room on show was scanned from where this player stands, so it lines up with passthrough */
  ownScan = false;
  /** asked for by the online code */
  online: { status: () => string[]; items: () => { id: string; label: string; primary?: boolean }[]; friends: () => number; act: (id: string) => boolean } | null = null;
  onZip: (z: Zip) => void = () => {}; onUnzip: (id: string) => void = () => {}; onFrame: (dt: number) => void = () => {}; /** a new room, with its own empty toy box */ onRoom: () => void = () => {};
  private aim = [new Aim(), new Aim()];
  private vignette: Vignette;
  private fadeMat = new THREE.MeshBasicMaterial({ color: '#0d0a14', transparent: true, opacity: 0, depthTest: false });
  private fadeMesh: THREE.Mesh; private fadeTo = 0;
  private sky: THREE.Mesh; private occluder: THREE.Mesh | null = null; private wire: THREE.LineSegments | null = null;
  private sun = new THREE.DirectionalLight('#ffe9c8', 2.1); private hemi = new THREE.HemisphereLight('#fff4e2', '#d9bd9f', 1.25); private plainEnv: THREE.Texture; private roomEnv: THREE.WebGLRenderTarget | null = null;
  private toast: THREE.Mesh; private toastC = document.createElement('canvas'); private toastTex: THREE.CanvasTexture; private toastT = 0;
  private yaw = 0; private turnArmed = true; private standing = 0; private last = performance.now();
  private scan: Scan | null = null; private scanStamp = ''; private scanT = 0; private anchor: { space: any; m: THREE.Matrix4 } | null = null;
  private stageT = 0; private asked = false; private busy = false;
  private anim: { t: number; from: THREE.Vector3; to: THREE.Vector3 } | null = null;
  private menuAt = 0; private helped = false; private tipped = false; private stuck = 0; private hue: number; private wasSlip = false; private footing = 0;

  constructor(public mode: 'vr' | 'flat', canvas: HTMLCanvasElement, private ui: HTMLElement, hue: number, startStage: Stage) {
    this.hue = hue; this.chosen = clampSize(Number(store.get('size')) || 1);
    this.stage = startStage;
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' }));
    r.setPixelRatio(mode === 'vr' ? 1 : Math.min(devicePixelRatio, Number(new URLSearchParams(location.search).get('res')) || (mode === 'flat' && matchMedia('(pointer: coarse)').matches ? 2 : 1.5)));
    r.setSize(innerWidth, innerHeight, false);
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
    this.camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.05, 160);
    this.rig.add(this.camera); this.scene.add(this.rig);
    const pm = new THREE.PMREMGenerator(r); this.plainEnv = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose();
    this.scene.add(this.hemi);
    this.scene.add(this.sun, this.sun.target); this.lamps(null);
    // an opaque dome: in a passthrough session this is what hides the real world
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(120, 24, 12), new THREE.MeshBasicMaterial({ color: '#cfe0ea', side: THREE.BackSide, toneMapped: false, depthTest: false, depthWrite: false }));
    this.sky.frustumCulled = false; this.sky.renderOrder = -10; this.scene.add(this.sky);
    this.me = new Avatar(hue, true); this.scene.add(this.me.group);
    for (const x of [...this.ropes, ...this.aim]) this.scene.add(x.group);
    this.scene.add(this.panel.mesh, this.shade.mesh);
    this.vignette = new Vignette(this.camera);
    this.vignette.enabled = mode === 'vr' && store.get('comfort') !== 'off';
    this.fadeMesh = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), this.fadeMat); this.fadeMesh.position.z = -0.25; this.fadeMesh.renderOrder = 1000; this.fadeMesh.frustumCulled = false; this.camera.add(this.fadeMesh);
    this.toastC.width = 1024; this.toastC.height = 128; this.toastTex = new THREE.CanvasTexture(this.toastC); this.toastTex.colorSpace = THREE.SRGBColorSpace;
    this.toast = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.1125), new THREE.MeshBasicMaterial({ map: this.toastTex, transparent: true, depthTest: false, toneMapped: false }));
    this.toast.position.set(0, -0.28, -1.1); this.toast.renderOrder = 60; this.toast.visible = false; this.toast.frustumCulled = false; this.camera.add(this.toast);
    const l = new THREE.AudioListener(); this.camera.add(l); sound.listener = l;
    if (mode === 'vr') {
      r.xr.enabled = true; r.xr.setReferenceSpaceType('local-floor'); r.xr.setFoveation(0.35);
      this.vr = new VRRig(r, this.rig, this.camera);
    } else {
      this.controls = new FlatControls(canvas, ui);
    }
    addEventListener('resize', () => { if (r.xr.isPresenting) return; r.setSize(innerWidth, innerHeight, false); this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix(); });
    this.look();
    (window as any).__game = this;
  }

  start() { this.renderer.setAnimationLoop((_t, f) => this.frame(f)); }

  // ——— rooms ———
  async setSource(s: Source) {
    const room = s.kind === 'bedroom' ? await bedroom() : await furnished(s.data);
    if (s.kind === 'scan' && s.data.photo) try { room.dress(await openPhoto(s.data.photo, room.world)); } catch (e) { console.warn('no room pictures', e); }
    if (this.room) { this.scene.remove(this.room.group); this.room.light?.dispose(); }
    if (this.occluder) this.scene.remove(this.occluder);
    this.source = s; this.room = room; this.ownScan = false;
    this.clearZips(); this.letGo(); this.toys?.dispose(); const toys = (this.toys = new Toys(room.world, room.floor, room.spawn, this.scene)); toys.onHit = (p, v) => sound.play('pat', p, v); this.onRoom();
    this.scene.add(room.group);
    this.occluder = new THREE.Mesh(room.world.geometry, new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 }));
    this.occluder.renderOrder = -5; this.scene.add(this.occluder);
    const b = room.world.bounds, c = b.getCenter(new THREE.Vector3()), rad = b.getSize(new THREE.Vector3()).length() / 2;
    this.sun.target.position.copy(c); this.sun.position.copy(c).add(new THREE.Vector3(0.55, 1, 0.25).normalize().multiplyScalar(rad + 5));
    this.lamps(null);
    if (!(s.kind === 'scan' && s.data.photo)) { // pictures of a real room already have its light in them
      const L = (room.light = new RoomLight(room.group, new THREE.Vector3(c.x, room.spawn.y + 1.35 * K, c.z))); L.onReady = () => { if (this.room === room) this.reflect(L.eye); };
    }
    const at = room.spawn.clone();
    if (this.mode === 'vr') {
      this.loco = new Locomotion(toys, at);
      this.loco.onTouch = (i, _n, sp) => { if (sp > 0.6 && this.stage === 'tiny') { this.vr!.buzz(i, Math.min(1, sp / 5), 20); sound.play('pat', this.hands[i], Math.min(1, sp / 4)); } };
    } else this.flat = new FlatMover(toys, at.add(new THREE.Vector3(0, FLAT.r + 0.05, 0)));
    this.look();
  }

  /** the room itself, seen from its middle, is what shiny things and players are lit by */
  private reflect(eye: THREE.Vector3) {
    const hide = [...this.scene.children].filter(o => o !== this.room!.group && o.visible), pm = new THREE.PMREMGenerator(this.renderer), xr = this.renderer.xr.enabled, was = this.room!.group.visible;
    for (const o of hide) o.visible = false; this.room!.group.visible = true; this.renderer.xr.enabled = false;
    try { this.lamps(pm.fromScene(this.scene, 0.01, 0.5, 200, { size: 256, position: eye })); } finally { for (const o of hide) o.visible = true; this.room!.group.visible = was; this.renderer.xr.enabled = xr; pm.dispose(); }
  }
  private lamps(room: THREE.WebGLRenderTarget | null) {
    this.roomEnv?.dispose(); this.roomEnv = room; this.scene.environment = room?.texture || this.plainEnv; this.scene.environmentIntensity = room ? 1 : 0.5;
    this.hemi.intensity = room ? 0.35 : 1.25; this.sun.intensity = room ? 0.8 : 1.6;
  }

  /** what's visible at this stage */
  private look() {
    const tiny = this.stage === 'tiny' || this.stage === 'shrinking';
    this.sky.visible = tiny;
    if (this.room) this.room.group.visible = tiny;
    if (this.occluder) this.occluder.visible = !tiny;
    if (this.wire) this.wire.visible = this.stage === 'scan';
  }

  respawn() {
    if (!this.room) return;
    const p = this.room.world.freeSpot(this.room.spawn, this.size), s = this.size;
    this.drop(); this.letGo();
    if (this.loco) { const h = this.vr!.headLocal.clone().applyAxisAngle(UP, this.yaw).multiplyScalar(s); this.loco.teleport(new THREE.Vector3(p.x - h.x, p.y + 1.1 * s - h.y, p.z - h.z)); }
    this.flat?.teleport(p.add(new THREE.Vector3(0, (FLAT.r + 0.05) * s, 0)));
  }

  // ——— size ———
  /** the size on screen changes, with the player's feet staying where they are */
  private resize(s: number) {
    this.size = s; this.rig.scale.setScalar(s);
    if (this.loco && this.loco.size !== s) this.loco.resize(s, this.loco.head);
    if (this.flat && this.flat.size !== s) this.flat.resize(s);
    this.lens();
  }
  /** the nearest and farthest things drawn, which change with your size. A headset measures them at the player's own scale, a screen at the room's. */
  private lens() { const vr = this.mode === 'vr', n = vr ? 0.05 : Math.min(0.3, Math.max(0.004, 0.05 * this.size)), f = vr ? 160 / Math.min(1, this.size) : 160; if (Math.abs(n - this.camera.near) > n * 0.02 || Math.abs(f - this.camera.far) > f * 0.02) { this.camera.near = n; this.camera.far = f; this.camera.updateProjectionMatrix(); } }
  /** become this size, smoothly; 1 is toy size */
  setSize(s: number, by = '') {
    s = clampSize(s); this.chosen = s; store.set('size', String(+s.toFixed(4)));
    if (this.stage !== 'tiny') return;
    if (by) this.say(`${by} made you ${sizeName(s)}`); else if (Math.abs(s / this.size - 1) > 0.02) sound.play(s < this.size ? 'shrink' : 'grow');
    this.goal = s; this.said = '';
  }
  private stepSize(dt: number, stick: number) {
    if (Math.abs(stick) > 0.5 && (!this.menuOpen || this.sub === 'size')) this.goal = null; else stick = 0;
    const s = this.size; let to = s; this.tight = Math.max(0, this.tight - dt);
    if (this.goal) { const k = Math.exp(2.6 * dt); to = this.goal > s ? Math.min(this.goal, s * k) : Math.max(this.goal, s / k); } else if (stick) to = clampSize(s * Math.exp(Math.sign(stick) * (Math.abs(stick) - 0.3) * 1.7 * dt));
    if (Math.abs(to / s - 1) < 1e-5) { if (this.goal) this.goal = null; return; }
    const L = this.loco, f = this.flat;
    if (to > s && !this.car && (L ? L.grounded : f!.grounded)) {
      const foot = L ? L.head.clone().setY(L.head.y - L.clearance) : f!.pos.clone().setY(f!.pos.y - f!.r); foot.y += 0.05 * s;
      if (!this.room!.world.findSpot(foot, to * 0.9, 14)) { this.goal = null; this.chosen = s; if (!this.tight) { this.say('No room to grow here. Find an open spot.'); sound.play('no'); } this.tight = 2.5; return; }
    }
    this.resize(to); this.chosen = to; if (this.goal === to) this.goal = null;
    const n = sizeName(to); if (stick || !this.goal) store.set('size', String(+to.toFixed(4)));
    if (stick && n !== this.said) { this.said = n; this.say(n, 1.2); } else if (!stick && !this.goal) { this.say(n, 1.6); this.refresh(); }
  }

  // ——— toys ———
  async spawnToy(m: string) {
    if (!this.toys) return; const k = this.stage === 'big' ? 1 : this.size, L = TOYS[m].len * k, s = this.size, f = new THREE.Vector3(0, 0, -1).applyQuaternion(this.headQ).setY(0).normalize(), from = this.head.clone(), h = this.room!.world.raycast(from, f, 1.3 * s + L);
    const d = Math.min(1.3 * s + L * 0.55, h ? Math.max(0, h.dist - L * 0.55) : Infinity), p = from.addScaledVector(f, d); p.y -= 0.2 * s; if (d < L * 0.6) p.y += 0.9 * s;
    const why = await this.toys.spawn(m, p, Math.atan2(f.x, f.z) + (TOYS[m].drive ? 0 : Math.PI / 2), k);
    if (why) { this.say(why); sound.play('no'); return; }
    sound.play('place', p); const t = TOYS[m], vr = this.mode === 'vr', key = vr ? 'grip' : this.controls!.touch ? 'the button' : 'E';
    this.say(t.drive && this.stage !== 'big' ? `${t.label}! Press ${key} next to it to drive` : `${t.label}! ${vr ? 'Hold grip' : 'Press ' + key} to pick it up`);
  }
  /** can it be driven by someone this size? */
  private fits(t: Toy) { return !!t.car && t.radius > 0.75 * this.size; }
  private enter(t: Toy) {
    const T = this.toys!; if (!T.take(t)) { this.say('Someone else is using that'); sound.play('no'); return; }
    this.drop(); this.letGo(); this.car = t; t.go = { x: 0, y: 0 }; T.mine.add(t); this.carYaw = this.heading(t);
    if (this.vr) this.seated.copy(this.vr.headLocal); sound.play('bite', t.group.position); this.say(this.mode === 'vr' ? 'Left stick drives. A: get out' : this.controls!.touch ? 'Left thumb drives' : 'WASD drives. E: get out');
  }
  private heading(t: Toy) { const v = new THREE.Vector3(0, 0, 1).applyQuaternion(t.group.quaternion); return Math.atan2(v.x, v.z); }
  /** where the driver's eyes are */
  private seat(t: Toy) { return new THREE.Vector3(0, t.size.y * 0.97, t.size.z * 0.04).applyQuaternion(t.group.quaternion).add(t.group.position).add(new THREE.Vector3(0, 0.5 * this.size, 0)); }
  private leaveCar() {
    const t = this.car; if (!t) return; this.car = null; t.go = null; this.toys!.mine.delete(t); const v = t.body.linvel(), up = 3.2 * sized(this.size).speed, at = this.seat(t); at.y += 0.35 * this.size;
    if (this.loco) { const o = this.loco.origin.clone(); o.y += 0.35 * this.size; this.loco.teleport(o); this.loco.vel.set(v.x, up, v.z); } if (this.flat) { this.flat.teleport(at); this.flat.vel.set(v.x, up, v.z); }
  }
  private pick(i: number, t: Toy, hand: THREE.Vector3, hq: THREE.Quaternion): boolean {
    const T = this.toys!; if (!T.take(t)) return false; T.mine.add(t); this.held[i] = t; const inv = hq.clone().invert(), g = this.grip[i];
    g.p.copy(t.group.position).sub(hand).applyQuaternion(inv); g.q.copy(inv).multiply(t.group.quaternion); t.hold = { p: t.group.position.clone(), q: t.group.quaternion.clone() }; this.vr?.buzz(i, 0.5, 30); sound.play('place', hand); return true;
  }
  private carry(i: number, hand: THREE.Vector3, hq: THREE.Quaternion) {
    const t = this.held[i]; if (!t) return; if (!t.hold || !this.toys!.mine.has(t) || t.radius > 2.4 * this.size) { this.unhand(i); return; }
    t.hold.p.copy(this.grip[i].p).applyQuaternion(hq).add(hand); t.hold.q.copy(hq).multiply(this.grip[i].q);
  }
  /** let a toy fly, at the speed the hand had or thrown */
  private unhand(i: number, thrown?: THREE.Vector3) { const t = this.held[i]; if (!t) return; this.held[i] = null; t.hold = null; this.toys?.mine.delete(t); if (thrown && this.toys?.all.has(t.id)) t.body.setLinvel(thrown, true); }
  private letGo() { this.leaveCar(); this.unhand(0); this.unhand(1); }
  /** each hand's speed over the last moment, for throwing */
  private swung: { t: number; v: THREE.Vector3 }[][] = [[], []];
  /** hands and body against toys, in the headset */
  private handle(dt: number) {
    const vr = this.vr!, T = this.toys!; if (!T.all.size && !this.held[0] && !this.held[1]) { for (let i = 0; i < 2; i++) this.wasHand[i].copy(this.hands[i]); return; }
    for (let i = 0; i < 2; i++) {
      const hand = this.hands[i], hq = this.rig.quaternion.clone().multiply(vr.handQ[i]), v = hand.clone().sub(this.wasHand[i]).divideScalar(Math.max(dt, 1e-3)); this.wasHand[i].copy(hand); if (this.loco!.moved || v.length() > 40 * this.size) v.set(0, 0, 0);
      const q = this.swung[i]; q.push({ t: this.t, v: v.clone() }); while (q.length > 1 && this.t - q[0].t > 0.12) q.shift();
      if (this.held[i] && !vr.grip[i]) { const best = q.reduce((a, b) => (b.v.lengthSq() > a.v.lengthSq() ? b : a)).v.clone().multiplyScalar(1.15); this.unhand(i, best); } // hands slow down as they open, so the fastest moment counts
      if (vr.hit.grip[i] && !this.held[i] && !this.car && !this.ride) {
        const t = T.near(hand, 0.42 * this.size, t => !T.mine.has(t) && t.radius < 1.9 * this.size && !(this.fits(t) && T.big(t)));
        if (t) { if (!this.pick(i, t, hand, hq)) this.say('Someone else is using that'); }
        else if (this.stage === 'tiny') { const c = T.near(hand, 0.9 * this.size, t => this.fits(t)); if (c) this.enter(c); }
      }
      this.carry(i, hand, hq); if (!this.held[i] && !this.car && this.stage !== 'shrinking') T.shove(hand, 0.13 * this.size, v, true);
    }
    this.loco!.moved = false;
    if (this.stage === 'tiny' && !this.car) { const b = this.head.clone(); b.y -= 0.45 * this.size; T.shove(b, 0.34 * this.size, this.loco!.vel); }
  }
  /** a hook that bit a toy goes where the toy goes */
  private hooks() { for (let i = 0; i < 2; i++) { const g = this.grapples[i], h = this.hooked[i]; if (!h) continue; if (g.state === 'idle') { this.hooked[i] = null; continue; } if (!this.toys!.all.has(h.t.id)) { g.release(); this.hooked[i] = null; continue; } g.anchor.copy(h.at).applyQuaternion(h.t.group.quaternion).add(h.t.group.position); if (g.state === 'on') g.hook.copy(g.anchor); } }
  private fire(i: number, from: THREE.Vector3) { const ok = this.grapples[i].fire(this.toys!, from, this.aims[i]), t = this.toys!.lastHit; this.hooked[i] = ok && t ? { t, at: this.grapples[i].anchor.clone().sub(t.group.position).applyQuaternion(t.group.quaternion.clone().invert()) } : null; return ok; }

  /** let go of every rope and line */
  private drop() { this.grapples.forEach(g => g.release()); this.ride = null; }

  startTiny() { this.stage = 'tiny'; this.resize(this.chosen); this.stageT = 0; this.look(); this.fadeMat.opacity = 1; this.respawn(); }

  async shrink(toy: boolean) {
    if (this.busy) return;
    this.busy = true;
    try {
      if (toy) { this.anchor = null; await this.setSource({ kind: 'bedroom' }); }
      else if (!this.ownScan) {
        const h = this.head.clone().divideScalar(K);
        const data = buildRoom(this.scan!, h);
        await this.setSource({ kind: 'scan', data });
        this.ownScan = true;
      }
      this.panel.hide();
      const floor = this.room!.spawn.y;
      const from = toy ? new THREE.Vector3(0, floor, 0) : new THREE.Vector3(this.head.x, floor, this.head.z);
      this.anim = { t: 0, from, to: this.room!.world.freeSpot(toy ? this.room!.spawn : from, this.chosen) };
      this.room!.spawn.copy(this.anim.to);
      this.yaw = new THREE.Euler().setFromQuaternion(this.rig.quaternion, 'YXZ').y;
      this.stage = 'shrinking'; this.fadeMat.opacity = 1; this.look();
      sound.play('shrink');
    } catch (e) { console.error(e); this.say("That scan didn't work. Try the toy bedroom."); } finally { this.busy = false; }
  }

  grow() { this.drop(); this.letGo(); this.goal = null; this.sub = ''; this.pending = null; this.stage = 'big'; this.stageT = 0; this.fadeMat.opacity = 1; this.panel.hide(); this.look(); sound.play('grow'); }

  // ——— zip lines ———
  addZip(z: Zip, mine: boolean) {
    if (this.zips.has(z.id) || this.zips.size >= ZIP.limit * 4) return;
    const view = new ZipView(z, this.room?.world); this.scene.add(view.group);
    this.zips.set(z.id, { zip: z, view, mine });
  }
  removeZip(id: string) { const z = this.zips.get(id); if (!z) return; z.view.dispose(); this.zips.delete(id); if (this.ride?.zip.id === id) this.ride = null; }
  clearZips() { for (const id of [...this.zips.keys()]) this.removeZip(id); this.pending = null; }

  /** how big the hardware of a new zip line is */
  private get zk() { return this.stage === 'big' ? 1 : this.size; }
  private target(i: number): THREE.Vector3 | null {
    const from = this.mode === 'flat' ? this.head : this.hands[i];
    const h = this.room?.world.raycast(from, this.aims[i], 60);
    return h ? from.clone().addScaledVector(this.aims[i], h.dist).addScaledVector(h.normal, 0.3 * this.zk) : null;
  }
  zipPoint(i: number) {
    const p = this.target(i);
    if (!p || !this.room) { this.say('Aim at something to hang the zip line from'); sound.play('no'); return; }
    if (!this.pending) { this.pending = p; this.say('Now aim at where the zip line should end'); sound.play('place', p); return; }
    const why = checkLine(this.room.world, this.pending, p, this.zk);
    if (why) { this.say(why); sound.play('no'); return; }
    if ([...this.zips.values()].filter(z => z.mine).length >= ZIP.limit) { this.say("That's all your zip lines. Undo one first."); sound.play('no'); return; }
    const z: Zip = { id: Math.random().toString(36).slice(2, 10), a: this.pending, b: p, hue: this.hue, k: +this.zk.toFixed(4) };
    this.pending = null; this.addZip(z, true); this.onZip(z); sound.play('zip', p);
    this.say(this.mode === 'vr' ? 'Zip line up! Hold grip near it to ride' : 'Zip line up! Press ' + (this.controls!.touch ? 'Ride' : 'E') + ' near it to ride');
  }
  undoZip() {
    if (this.pending) { this.pending = null; return; }
    const mine = [...this.zips.values()].filter(z => z.mine).pop();
    if (mine) { this.removeZip(mine.zip.id); this.onUnzip(mine.zip.id); this.say('Zip line removed'); }
  }
  private tryRide(i: number, hand: THREE.Vector3, reach: number, vel: THREE.Vector3): boolean {
    let best: Zip | null = null, bd = reach;
    for (const { zip } of this.zips.values()) { const n = nearest(zip, hand); if (n.d < bd) { bd = n.d; best = zip; } }
    if (!best) return false;
    this.grapples.forEach(g => g.release());
    this.ride = new Ride(best, hand, new THREE.Vector3(0, 0, -1).applyQuaternion(this.headQ), vel, this.size);
    this.rideHand = i; this.vr?.buzz(i, 0.8, 60); sound.play('bite', hand);
    return true;
  }

  /** ropes and lines pull on vel; returns true while hanging from one */
  private swing(dt: number, vel: THREE.Vector3, at: (i: number) => THREE.Vector3): boolean {
    this.rideCool = Math.max(0, this.rideCool - dt);
    if (this.ride && !this.ride.step(dt, at(this.rideHand), vel)) { this.ride = null; this.rideCool = 0.5; }
    this.hooks(); let on = !!this.ride;
    for (let i = 0; i < 2; i++) {
      const g = this.grapples[i], r = g.step(dt, at(i), vel, this.size);
      if (r === 'hit') { this.vr?.buzz(i, 0.9, 40); sound.play('bite', g.anchor); }
      on = on || g.state === 'on';
    }
    return on;
  }

  // ——— messages and the menu ———
  say(s: string, secs = 3.5) {
    if (this.mode === 'flat') { let d = document.getElementById('say'); if (!d) { d = document.createElement('div'); d.id = 'say'; this.ui.appendChild(d); } d.textContent = s; d.style.opacity = '1'; this.toastT = secs; return; }
    const g = this.toastC.getContext('2d')!;
    g.clearRect(0, 0, 1024, 128); g.font = '700 46px system-ui';
    const w = Math.min(1000, g.measureText(s).width + 70);
    g.fillStyle = 'rgba(30,23,42,.85)'; g.beginPath(); g.roundRect(512 - w / 2, 18, w, 92, 46); g.fill();
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s, 512, 66, 970);
    this.toastTex.needsUpdate = true; this.toast.position.y = this.panel.open ? -0.46 : -0.28; /* clear of the menu */ this.toast.visible = true; this.toastT = secs;
  }

  page(): Page {
    const on = this.online;
    if (this.stage === 'scan') {
      const s = this.scan;
      if (s && hasRoom(s)) {
        const n = thingsIn(s);
        return { title: 'Your room is ready', lines: [`The glowing lines are your room${n ? `, with ${n} thing${n > 1 ? 's' : ''} in it` : ''}.`, 'Stand where you want to land, then shrink!'], items: [{ id: 'shrink', label: 'SHRINK ME', primary: true }, { id: 'capture', label: 'Scan my room again' }, { id: 'toy', label: 'Use the toy bedroom' }] };
      }
      if (this.stageT < 3) return { title: 'Looking at your room…', lines: ['If your headset asks about room data, choose Allow.'], items: [{ id: 'toy', label: 'Use the toy bedroom' }] };
      return { title: 'Scan your room', lines: ["I can't see a room scan yet. Scan it once and your headset remembers it.", this.asked ? "If nothing opened: headset Settings, then Environment setup, then Space setup. Then come back here." : 'Walk around slowly while it scans.'], items: [{ id: 'capture', label: 'Scan my room', primary: true }, { id: 'toy', label: 'Use the toy bedroom' }] };
    }
    if (this.sub === 'size') {
      const vr = this.mode === 'vr', n = [0.5, 0.25, 0.125, 0.05, 0.02, 0.01];
      return { title: `You are ${sizeName(this.goal || this.size)}`, lines: ['1x is real life, and 0.125x is toy size.', vr ? 'Right stick up or down changes your size any time.' : this.controls?.touch ? 'Friends can pick their own size too.' : 'Hold [ or ] to change your size any time.'], items: [...n.map(x => ({ id: 'size:' + x, label: x + 'x' })), ...(this.online?.friends() ? [{ id: 'give', label: 'Give friends my size' }] : []), { id: 'back', label: 'Back' }, { id: 'close', label: 'Play', primary: true }] };
    }
    if (this.sub === 'toys') {
      const vr = this.mode === 'vr', n = this.toys?.count() || 0;
      return { title: 'Toys', lines: [this.controls?.touch ? 'Toys come out at your size.' : 'Toys come out at your size. Shrink next to one and it’s a giant.', vr ? 'Grip: pick up and throw, or get in a car. Left stick drives, A gets out.' : this.controls?.touch ? 'Go up to one and press the button.' : 'E picks up or drives, and gets out. Click throws.'], items: [...Object.entries(TOYS).map(([id, t]) => ({ id: 'toy:' + id, label: t.label })), ...(n ? [{ id: 'tidy', label: `Clean up my toys (${n})` }] : []), { id: 'back', label: 'Back' }] };
    }
    if (this.stage === 'big') return { title: 'Real size', lines: ['Your friends and zip lines are in your real room. Press B to pin a zip line between two spots.', ...(on?.status() || [])], items: [{ id: 'shrink', label: 'SHRINK ME', primary: true }, { id: 'toys', label: 'Toys' }, ...(on?.items() || []), { id: 'close', label: 'Close' }] };
    const vr = this.mode === 'vr';
    const help = vr
      ? ['A: jump. Left stick: walk. Or push off things with your hands to crawl and climb.', 'Trigger: hold to grapple and swing.', 'Right stick up or down: grow or shrink.', 'B: put up a zip line, once at each end. X removes it.', 'Grip: ride zip lines, grab toys, drive cars. Y: menu.']
      : this.controls?.touch ? ['Left thumb walks, right thumb looks. Hold Grapple to swing, and slide your thumb to aim.', 'Press Zip line at each end to hang one. Go near it and press Ride.'] : ['WASD and Space. Hold left click to grapple. Q (or right click) at each end hangs a zip line, E rides it, Z removes it.', '[ and ] shrink and grow you. T: toys.'];
    if (this.source?.kind === 'scan' && this.source.data.photo && !on?.status().length) help.push('Friends you invite will see the pictures of your room.');
    const items: Page['items'] = [{ id: 'sizes', label: 'Change size' }, { id: 'toys', label: 'Toys' }, ...(on?.items() || [])];
    if (this.ar && this.ownScan) items.push({ id: 'grow', label: 'Back to real size' });
    items.push({ id: 'respawn', label: 'Back to start' });
    if (!vr) items.push({ id: 'title', label: 'Leave this room' });
    if (vr) items.push({ id: 'comfort', label: this.vignette.enabled ? 'Comfort: on' : 'Comfort: off' });
    items.push({ id: 'close', label: 'Play', primary: true });
    return { title: 'Roomlings', lines: [...help, ...(on?.status() || [])], items };
  }

  act(id: string) {
    sound.play('click');
    if (this.online?.act(id)) { this.refresh(); return; }
    if (id === 'sizes') this.sub = 'size'; if (id === 'toys') this.sub = 'toys'; if (id === 'back') this.sub = '';
    if (id.startsWith('size:')) this.setSize(Number(id.slice(5)) * K);
    if (id.startsWith('toy:') && Object.hasOwn(TOYS, id.slice(4))) { this.closeMenu(); this.spawnToy(id.slice(4)); return; }
    if (id === 'tidy') { this.letGo(); const n = this.toys?.tidy() || 0; this.say(n === 1 ? '1 toy put away' : `${n} toys put away`); }
    if (id === 'shrink') this.shrink(false);
    if (id === 'toy') this.shrink(true);
    if (id === 'capture') this.capture();
    if (id === 'grow') this.grow();
    if (id === 'respawn') { this.respawn(); this.closeMenu(); }
    if (id === 'comfort') { this.vignette.enabled = !this.vignette.enabled; store.set('comfort', this.vignette.enabled ? 'on' : 'off'); }
    if (id === 'close') { this.closeMenu(); if (this.mode === 'vr' && this.stage === 'tiny' && !this.tipped) { this.tipped = true; this.say('Press A to jump', 5); } }
    if (id === 'title') location.reload();
    this.refresh();
  }

  private async capture() {
    const s: any = this.renderer.xr.getSession();
    try {
      if (!s?.initiateRoomCapture || this.asked) throw new Error('no capture');
      this.asked = true; this.stageT = 0;
      await s.initiateRoomCapture();
    } catch { this.asked = true; this.stageT = 3; this.say('Open headset Settings, then Space setup, to scan', 6); }
  }

  get menuOpen() { return this.mode === 'vr' ? this.panel.open : !!document.getElementById('menu'); }
  openMenu() { if (this.mode === 'vr') { this.toast.visible = false; this.placePanel(); this.panel.show(this.page()); } else { document.exitPointerLock?.(); this.dom(); } }
  closeMenu() { this.sub = ''; this.panel.hide(); document.getElementById('menu')?.remove(); }
  /** redraw the menu if it's open */
  refresh() { if (!this.menuOpen) return; if (this.mode === 'vr') this.panel.show(this.page()); else this.dom(); }
  private dom() {
    document.getElementById('menu')?.remove();
    const p = this.page(), d = document.createElement('div'); d.id = 'menu';
    const h = document.createElement('h2'); h.textContent = p.title; d.appendChild(h);
    for (const l of p.lines) { const x = document.createElement('p'); x.textContent = l; d.appendChild(x); }
    const row = document.createElement('div'); row.className = 'btns'; d.appendChild(row);
    for (const it of p.items) { const b = document.createElement('button'); b.textContent = it.label; b.className = it.primary ? 'go' : ''; b.onclick = () => this.act(it.id); row.appendChild(b); }
    this.ui.appendChild(d);
  }
  private placePanel() {
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(this.headQ).setY(0).normalize();
    const m = this.panel.mesh, s = this.size;
    m.position.copy(this.head).addScaledVector(f, 1.35 * s); m.position.y -= 0.12 * s;
    m.scale.setScalar(1.05 * s); m.lookAt(this.head); this.menuAt = this.t;
  }

  // ——— every frame ———
  private frame(xf?: any) {
    const now = performance.now(), dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now; this.t += dt; this.stageT += dt;
    this.fadeMat.opacity += (this.fadeTo - this.fadeMat.opacity) * (1 - Math.exp(-5 * dt)); this.fadeMesh.visible = this.fadeMat.opacity > 0.01;
    if (this.toastT > 0 && (this.toastT -= dt) <= 0) { this.toast.visible = false; const d = document.getElementById('say'); if (d) d.style.opacity = '0'; }
    if (this.toys) { this.toys.size = this.size; if (this.stage !== 'shrinking') this.toys.step(dt); }
    if (this.mode === 'vr') this.frameVR(dt, xf); else if (this.room) this.frameFlat(dt);
    if (this.room?.light) this.room.light.step(dt); else if (this.room && this.stage !== 'shrinking') this.room.bake(this.mode === 'vr' ? 2.5 : 6);
    for (let i = 0; i < 2; i++) { const g = this.grapples[i]; this.ropes[i].show(g.state === 'idle' ? null : this.me.muzzle[i], g.hook, this.size); }
    for (const { zip, view } of this.zips.values()) if (this.ride?.zip === zip) view.ride(this.ride.t); else view.step(dt);
    if (this.room && (this.stage === 'tiny') && !this.car) { const s = this.size, b = this.head.clone(); b.y -= 0.35 * s; this.shade.show(this.room.world, b, 0.55 * s, 0.55 * s, 0.4 * s, 0); } else this.shade.mesh.visible = false;
    this.onFrame(dt);
    if (this.mode === 'flat') this.pace(dt);
    this.sky.position.copy(this.head);
    this.renderer.render(this.scene, this.camera);
  }

  private slow = 0; private paceT = 0; private paceN = 0;
  /** a phone that can't keep up draws fewer pixels */
  private pace(dt: number) {
    this.paceT += dt; this.paceN++;
    if (this.paceT < 2) return;
    this.slow = this.paceN / this.paceT < 45 && this.t > 5 ? this.slow + 1 : 0; this.paceT = this.paceN = 0;
    const r = this.renderer.getPixelRatio();
    if (this.controls!.touch && this.slow > 1 && r > 0.8) { this.slow = 0; this.renderer.setPixelRatio(Math.max(0.8, r * 0.8)); this.renderer.setSize(innerWidth, innerHeight, false); }
  }

  private readRoom(xf: any) {
    const space = this.renderer.xr.getReferenceSpace();
    if (!xf || !space) return;
    const { scan, stamp, first } = readScan(xf, space);
    if (stamp === this.scanStamp) return;
    this.scanStamp = stamp; this.scan = scan; this.anchor = first;
    if (this.wire) { this.scene.remove(this.wire); this.wire.geometry.dispose(); this.wire = null; }
    const pts: number[] = [], v = new THREE.Vector3();
    const push = (x: number, y: number, z: number, m: THREE.Matrix4) => { v.set(x, y, z).applyMatrix4(m).multiplyScalar(K); pts.push(v.x, v.y, v.z); };
    for (const m of scan.meshes) for (let t = 0; t + 2 < m.indices.length && pts.length < 900000; t += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) for (const i of [m.indices[t + a] * 3, m.indices[t + b] * 3]) push(m.vertices[i], m.vertices[i + 1], m.vertices[i + 2], m.m);
    for (const p of scan.planes) p.polygon.forEach((a, i) => { const b = p.polygon[(i + 1) % p.polygon.length]; push(a.x, a.y, a.z, p.m); push(b.x, b.y, b.z, p.m); });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    this.wire = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#7fe8ff', transparent: true, opacity: 0.45, toneMapped: false }));
    this.wire.frustumCulled = false; this.scene.add(this.wire); this.look(); this.refresh();
  }

  /** keep the scanned room lined up with the real one, even after the headset is recentred */
  private align(xf: any) {
    const M = new THREE.Matrix4(), space = this.renderer.xr.getReferenceSpace();
    if (this.anchor && xf && space && this.stage === 'big') { try { const p = xf.getPose(this.anchor.space, space); if (p) M.copy(this.anchor.m).multiply(new THREE.Matrix4().fromArray(p.transform.matrix).invert()); } catch { /* not tracked now */ } }
    const s = new THREE.Vector3();
    M.decompose(this.rig.position, this.rig.quaternion, s);
    this.rig.position.multiplyScalar(K); this.rig.scale.setScalar(K); this.size = K; this.lens();
  }

  private frameVR(dt: number, xf: any) {
    const vr = this.vr!; vr.update();
    if (this.stage === 'scan' || this.stage === 'big') {
      this.align(xf);
      this.scanT -= dt;
      if (this.stage === 'scan' && this.scanT <= 0) { this.scanT = 0.5; this.readRoom(xf); if (this.panel.open) this.panel.show(this.page()); }
      this.fromRig();
      // put the board up once the headset has a real pose
      if (!this.panel.open && this.stageT > 0.6 && (this.stage === 'scan' || (this.stage === 'big' && this.stageT < 0.8))) this.openMenu();
    } else if (this.stage === 'shrinking') {
      const a = this.anim!; a.t += dt / 1.7;
      const e = THREE.MathUtils.smoothstep(Math.min(1, a.t), 0, 1), s = K * Math.pow(this.chosen / K, e);
      const hl = vr.headLocal.clone().applyAxisAngle(UP, this.yaw);
      this.rig.quaternion.setFromAxisAngle(UP, this.yaw); this.rig.scale.setScalar(s); this.size = s; this.lens();
      this.rig.position.lerpVectors(a.from, a.to, e).sub(new THREE.Vector3(hl.x * s, 0, hl.z * s));
      this.fromRig();
      if (a.t >= 1) {
        this.anim = null; this.stage = 'tiny'; this.stageT = 0; this.loco!.head.copy(this.head); this.resize(this.chosen);
        this.loco!.teleport(this.rig.position.clone()); this.look();
      }
    } else if (this.room) this.stepTiny(dt);
    this.rig.updateMatrixWorld(true);
    if (this.toys && this.stage !== 'scan') this.handle(dt);
    this.tools();
    this.me.pose(this.head, this.headQ, this.hands, this.aims, this.size);
    this.vignette.update(this.stage === 'tiny' ? (this.car ? Math.abs(this.car.car!.currentVehicleSpeed()) : this.loco!.vel.length()) / sized(this.size).speed : this.stage === 'shrinking' ? 7 : 0);
  }

  /** head, hands and aim straight from the headset */
  private fromRig() {
    const vr = this.vr!; this.rig.updateMatrixWorld(true);
    this.head.copy(vr.headLocal).applyMatrix4(this.rig.matrixWorld);
    this.headQ.copy(this.rig.quaternion).multiply(vr.headQ);
    for (let i = 0; i < 2; i++) { this.hands[i].copy(vr.handLocal[i]).applyMatrix4(this.rig.matrixWorld); this.aims[i].set(0, 0, -1).applyQuaternion(vr.aimQ[i]).applyQuaternion(this.rig.quaternion); }
  }

  private stepTiny(dt: number) {
    const vr = this.vr!, L = this.loco!, Z = sized(this.size);
    this.stepSize(dt, Math.abs(vr.turnX) < 0.45 ? vr.growY : 0); const s = this.size;
    this.standing = nextStanding(this.standing, vr.headLocal.y, dt); L.fitHeight(this.standing);
    if (Math.abs(vr.turnX) > 0.7 && this.turnArmed) {
      this.turnArmed = false;
      const v = L.vel.clone(), h0 = vr.headLocal.clone().applyAxisAngle(UP, this.yaw).multiplyScalar(s);
      this.yaw += vr.turnX > 0 ? -SNAP : SNAP;
      L.teleport(L.origin.clone().add(h0.sub(vr.headLocal.clone().applyAxisAngle(UP, this.yaw).multiplyScalar(s)))); L.vel.copy(v);
    } else if (Math.abs(vr.turnX) < 0.3) this.turnArmed = true;
    if (this.car && (!this.toys!.mine.has(this.car) || !this.fits(this.car))) this.leaveCar();
    if (this.car) { const y = this.heading(this.car); this.yaw += Math.atan2(Math.sin(y - this.carYaw), Math.cos(y - this.carYaw)); this.carYaw = y; } // the car turns, and you with it
    const rq = new THREE.Quaternion().setFromAxisAngle(UP, this.yaw);
    const hl = vr.headLocal.clone().applyQuaternion(rq).multiplyScalar(s);
    const hh: [THREE.Vector3, THREE.Vector3] = [vr.handLocal[0].clone().applyQuaternion(rq).multiplyScalar(s), vr.handLocal[1].clone().applyQuaternion(rq).multiplyScalar(s)];
    for (let i = 0; i < 2; i++) this.aims[i].set(0, 0, -1).applyQuaternion(rq.clone().multiply(vr.aimQ[i]));
    if (this.car) {
      const go = this.car.go!; go.x = vr.walk.x; go.y = THREE.MathUtils.clamp(vr.walk.y + (vr.trigger[1] ? 1 : 0) - (vr.trigger[0] ? 1 : 0), -1, 1);
      L.origin.copy(this.seat(this.car)).sub(this.seated.clone().applyQuaternion(rq).multiplyScalar(s));
      this.rig.position.copy(L.origin); this.rig.quaternion.copy(rq); L.head.copy(L.origin).add(hl); this.head.copy(L.head); this.headQ.copy(rq).multiply(vr.headQ);
      for (let i = 0; i < 2; i++) { L.hands[i].copy(L.origin).add(hh[i]); this.hands[i].copy(L.hands[i]); }
      sound.rush(Math.abs(this.car.car!.currentVehicleSpeed()) / Z.speed, false); if (vr.hit.lower[1]) { this.leaveCar(); sound.play('jump', this.head); } return;
    }
    if (this.ride && !vr.grip[this.rideHand]) { this.ride = null; this.rideCool = 0.3; }
    if (!this.ride && this.rideCool <= 0) for (let i = 0; i < 2; i++) if (vr.grip[i] && !this.held[i] && this.tryRide(i, this.hands[i], ZIP.reach * s, L.vel)) break;
    for (let i = 0; i < 2; i++) if (this.grapples[i].state !== 'idle' && !vr.trigger[i]) this.grapples[i].release();
    // A jumps: off the floor, off a wall you're holding, or out of a ride or a swing
    this.footing = L.grounded || L.touching[0] || L.touching[1] ? 0.2 : this.footing - dt;
    const hung = !!this.ride || this.grapples.some(g => g.state === 'on'), jumped = vr.hit.lower[1] && (hung || this.footing > 0);
    if (jumped) {
      const wall = L.touching[1] ? L.normals[1] : L.touching[0] ? L.normals[0] : null;
      if (hung) { this.drop(); this.rideCool = 0.5; }
      L.vel.y = Math.max(L.vel.y, 0) * 0.5 + (hung ? 4 : 6) * Z.speed; if (wall) { L.vel.x += wall.x * 3 * Z.speed; L.vel.z += wall.z * 3 * Z.speed; }
      this.footing = 0; vr.buzz(1, 0.5, 30); sound.play('jump', this.head);
    }
    const on = this.swing(dt, L.vel, i => this.hands[i]);
    const walking = !on && vr.walk.length() > 0.15;
    if (walking) {
      const y = new THREE.Euler().setFromQuaternion(this.headQ, 'YXZ').y, w = new THREE.Vector3(vr.walk.x, 0, -vr.walk.y).applyAxisAngle(UP, y).multiplyScalar(3.8 * Z.speed);
      const f = 1 - Math.exp(-(L.grounded ? 12 : 3) * dt); L.vel.x += (w.x - L.vel.x) * f; L.vel.z += (w.z - L.vel.z) * f;
    }
    // with a rope or the stick, hands slide instead of holding you to the ground
    L.slip = on || walking || jumped || (this.wasSlip && !L.grounded && L.vel.y > Z.speed); this.wasSlip = L.slip;
    if (this.ride) L.vel.y += L.opts.gravity * dt; // a zip line carries your weight
    L.step(dt, hl, hh);
    this.rig.position.copy(L.origin); this.rig.quaternion.copy(rq); this.rig.scale.setScalar(s);
    this.head.copy(L.head); this.headQ.copy(rq).multiply(vr.headQ);
    this.hands[0].copy(L.hands[0]); this.hands[1].copy(L.hands[1]);
    this.lost(dt, L.head);
    sound.rush(L.vel.length() / Z.speed, !!this.ride);
    if (!this.helped && this.stageT > 0.7) { this.helped = true; this.openMenu(); }
    // the board follows if you leave it behind
    if (this.panel.open && this.t - this.menuAt > 1 && this.panel.mesh.position.distanceTo(this.head) > 3.2 * s) this.closeMenu();
  }

  /** fell out of the room: back to the start */
  private lost(dt: number, p: THREE.Vector3) {
    const b = this.room!.world.bounds;
    const out = p.y < b.min.y - 2 || p.x < b.min.x - 2 || p.x > b.max.x + 2 || p.z < b.min.z - 2 || p.z > b.max.z + 2 || p.y > b.max.y + 2 || !Number.isFinite(p.x + p.y + p.z);
    this.stuck = out ? this.stuck + dt : 0;
    if (out && this.stuck > 0.2) { this.stuck = 0; this.respawn(); this.fadeMat.opacity = 1; }
  }

  private tools() {
    const vr = this.vr!, tiny = this.stage === 'tiny', can = tiny || (this.stage === 'big' && !!this.room);
    let hover = '';
    for (let i = 0; i < 2; i++) {
      const aim = this.aim[i];
      if (!vr.connected(i)) { aim.hide(); continue; }
      const hit = this.stage === 'shrinking' ? null : this.panel.point(this.hands[i], this.aims[i]);
      if (hit) {
        if (hit.id) hover = hit.id;
        aim.at(this.hands[i], this.hands[i].clone().addScaledVector(this.aims[i], hit.dist), this.size);
        if (vr.hit.trigger[i] && hit.id) { vr.buzz(i, 0.6, 25); sound.unlock(); this.act(hit.id); }
      } else if (can) {
        if (this.held[i] || this.car) { aim.hide(); continue; }
        const h = this.toys!.raycast(this.hands[i], this.aims[i], 45);
        const to = this.hands[i].clone().addScaledVector(this.aims[i], h ? h.dist : 45);
        if (h && this.grapples[i].state === 'idle') aim.at(this.pending || !tiny ? this.hands[i] : to, to, this.size); else aim.hide();
        if (tiny && vr.hit.trigger[i] && !(this.ride && this.rideHand === i)) {
          const ok = this.fire(i, this.hands[i]);
          sound.play('shoot', this.hands[i]); vr.buzz(i, 0.7, 35); if (!ok) sound.play('no');
        }
        if (i === 1 && vr.hit.upper[1]) this.zipPoint(1);
      } else aim.hide();
    }
    this.panel.setHover(hover);
    if (can && vr.hit.lower[0]) this.undoZip();
    if (can && vr.hit.upper[0]) { if (this.panel.open) this.closeMenu(); else this.openMenu(); }
    this.preview(vr.connected(1) ? 1 : 0);
  }

  private preview(i: number) {
    if (!this.pending || !this.room) { this.aim[0].pending(null); return; }
    const b = this.target(i);
    this.aim[0].pending(this.pending, b, !!b && !checkLine(this.room!.world, this.pending, b, this.zk), this.zk);
  }

  /** what the action button would do right now */
  private action(): { label: string; run: () => void } | null {
    const f = this.flat!, T = this.toys!, s = this.size, h = f.pos.clone().setY(f.pos.y + 0.9 * s);
    if (this.car) return { label: 'Get out', run: () => this.leaveCar() };
    if (this.held[1]) return { label: 'Drop', run: () => this.unhand(1) };
    if (this.ride) return { label: 'Let go', run: () => { this.ride = null; } };
    if ([...this.zips.values()].some(z => nearest(z.zip, h).d < REACH * s)) return { label: 'Ride', run: () => { this.tryRide(1, h, REACH * s, f.vel); } };
    const front = this.head.clone().addScaledVector(this.aims[1], 0.9 * s), ok = (t: Toy) => !t.busy && !T.mine.has(t);
    const small = T.near(front, 1.1 * s, t => ok(t) && !T.big(t)) || T.near(f.pos, 0.9 * s, t => ok(t) && !T.big(t)); if (small) return { label: 'Pick up', run: () => { const t = small; if (this.pick(1, t, this.head, this.headQ)) { this.grip[1].p.set(0, -0.28 * s - t.size.y * 0.5, -0.75 * s - t.radius); this.grip[1].q.identity(); } } };
    const car = T.near(f.pos, 1.3 * s, t => ok(t) && this.fits(t)); return car ? { label: 'Drive', run: () => this.enter(car) } : null;
  }

  private frameFlat(dt: number) {
    const c = this.controls!, f = this.flat!, T = this.toys!;
    c.enabled = !this.menuOpen || c.touch;
    c.update(); this.stepSize(dt, c.inp.grow || 0);
    const s = this.size, Z = sized(s);
    for (const a of c.acts.splice(0)) {
      if (a === 'menu') { if (this.menuOpen) this.closeMenu(); else this.openMenu(); }
      if (a === 'toys' && !this.menuOpen) { this.sub = 'toys'; this.openMenu(); }
      if (this.menuOpen) continue;
      if (a === 'zip') this.zipPoint(1);
      if (a === 'undo') this.undoZip();
      if (a === 'ride') { const x = this.action(); if (x) x.run(); else this.say('Get closer to a zip line or a toy first'); }
    }
    if (c.touch) c.hint({ act: this.action()?.label || '', holding: !!this.held[1], pending: !!this.pending, mine: [...this.zips.values()].some(x => x.mine), hidden: this.menuOpen });
    const g = this.grapples[1];
    if (c.fire && !this.menuOpen && !this.car) {
      if (!this.pressed && this.held[1]) { this.unhand(1, this.aims[1].clone().multiplyScalar(13 * Z.speed).add(f.vel).add(new THREE.Vector3(0, 2 * Z.speed, 0))); sound.play('jump', this.head); }
      else if (g.state === 'idle' && !this.pressed) { this.ride = null; const ok = this.fire(1, this.head); sound.play('shoot'); if (!ok) sound.play('no'); }
      this.pressed = true;
    } else { this.pressed = c.fire && this.pressed; if (g.state !== 'idle') g.release(); }
    if (this.car && (!T.mine.has(this.car) || !this.fits(this.car) || (c.inp.jump && !this.hopped))) this.leaveCar();
    if (this.car) {
      const t = this.car, y = this.heading(t), go = t.go!; c.inp.yaw += Math.atan2(Math.sin(y - this.carYaw), Math.cos(y - this.carYaw)); this.carYaw = y;
      go.x = this.menuOpen ? 0 : c.inp.move.x; go.y = this.menuOpen ? 0 : c.inp.move.y; f.pos.copy(this.seat(t)); f.pos.y -= FLAT.eye * s; f.vel.set(0, 0, 0);
    } else {
      if (this.ride && c.inp.jump) { this.ride = null; f.vel.y = 4 * Z.speed; }
      const on = this.swing(dt, f.vel, () => f.pos.clone().setY(f.pos.y + 0.9 * s));
      f.tether = on;
      if (this.ride) f.vel.y += FLAT.gravity * Z.gravity * dt;
      const v = f.vel.clone(); f.step(dt, c.inp); T.shove(f.pos, f.r * 1.15, v);
      this.lost(dt, f.pos);
    }
    this.hopped = c.inp.jump;
    this.head.copy(f.pos); this.head.y += FLAT.eye * s; this.camera.position.copy(this.head);
    this.camera.rotation.set(c.inp.pitch, c.inp.yaw, 0, 'YXZ'); this.me.group.visible = !this.car;
    if (this.car) { // from behind, so you see what you drive; it comes closer when something is in the way
      const t = this.car, from = T.middle(t); from.y += t.size.y * 0.75; const to = new THREE.Vector3(0, 0.16, 1).applyQuaternion(this.camera.quaternion).normalize(), far = t.radius * 2.6 + 0.6 * s, h = this.room!.world.raycast(from, to, far + 0.2 * s);
      this.camera.position.copy(from).addScaledVector(to, h ? Math.max(0.3 * t.radius, h.dist - 0.2 * s) : far);
    }
    this.camera.position.divideScalar(s); // the camera sits in a rig that's scaled to your size
 this.rig.updateMatrixWorld(true);
    this.headQ.copy(this.camera.quaternion);
    const sw = f.grounded && !this.car ? Math.sin(this.t * 9) * Math.min(1, Math.hypot(f.vel.x, f.vel.z) / (6 * Z.speed)) * 0.1 : 0;
    for (let i = 0; i < 2; i++) {
      this.hands[i].set(i ? 0.32 : -0.32, -0.32 + (this.ride ? 0.55 : 0), -0.62 + (i ? sw : -sw)).multiplyScalar(s).applyQuaternion(this.headQ).add(this.head);
      this.aims[i].set(0, 0, -1).applyQuaternion(this.headQ);
    }
    this.carry(1, this.head, this.headQ);
    this.me.pose(this.head, this.headQ, this.hands, this.aims, s);
    this.preview(1);
    sound.rush((this.car ? Math.abs(this.car.car!.currentVehicleSpeed()) : f.vel.length()) / Z.speed, !!this.ride);
  }
  private pressed = false; private hopped = false;
}
