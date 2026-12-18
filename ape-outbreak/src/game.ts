import * as THREE from 'three';
import { buildCity, CityLayout } from './world/city';
import { allAreas, buildHub, buildLevel, outOfArea, Area, AreaId } from './horror/levels';
import { BoxWorld } from './sim/boxworld';
import { Locomotion, nextStanding } from './sim/locomotion';
import { CityView, dusk } from './render/cityView';
import { GorillaView, DEFAULT_LOOK, Look } from './render/gorilla';
import { VRRig } from './player/vr';
import { FlatMover, FLAT } from './player/flat';
import { FlatControls } from './player/flatControls';
import { Vignette } from './render/vignette';
import { gorillaRoot } from './render/gorillaBatch';

const SNAP = Math.PI / 6;

export class Game {
  readonly mode: 'vr' | 'flat';
  me: { pos: THREE.Vector3; infected: boolean; name: string; look: Look } = { pos: new THREE.Vector3(), infected: false, name: '', look: { ...DEFAULT_LOOK } };
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  rig = new THREE.Group();
  city: CityLayout;
  world: BoxWorld;
  cityView: CityView;
  body: GorillaView;
  loco: Locomotion | null = null;
  flat: FlatMover | null = null;
  vr: VRRig | null = null;
  controls: FlatControls | null = null;
  vignette: Vignette;
  /** world head position, head rotation and hand positions this frame */
  head = new THREE.Vector3();
  headQ = new THREE.Quaternion();
  hands: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(), new THREE.Vector3()];
  /** aim ray per hand (VR) or the screen centre (flat) */
  aimDir: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 0, -1)];
  speed = 0;
  /** the player's standing eye height in VR (metres above their real floor) */
  standing = 0;
  private stuck = 0;
  private yaw = 0;
  private turnArmed = true;
  private last = performance.now();
  private frameHooks: ((dt: number) => void)[] = [];
  t = 0;

  constructor(canvas: HTMLCanvasElement, mode: 'vr' | 'flat', ui: HTMLElement) {
    this.mode = mode;
    let name = '';
    try { name = localStorage.getItem('ape:name') || ''; } catch {}
    if (!name) { name = 'APE' + Math.floor(100 + Math.random() * 900); try { localStorage.setItem('ape:name', name); } catch {} }
    this.me.name = name;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: mode === 'flat', powerPreference: 'high-performance' });
    // ?res=0.5 renders at half resolution (slow devices, and the multi-page checks)
    const res = Number(new URLSearchParams(location.search).get('res')) || 0;
    this.renderer.setPixelRatio(res > 0 ? Math.min(2, res) : Math.min(devicePixelRatio, mode === 'flat' ? 1.5 : 1));
    this.renderer.setSize(innerWidth, innerHeight, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.camera = new THREE.PerspectiveCamera(mode === 'vr' ? 70 : 75, innerWidth / innerHeight, 0.05, 400);
    this.rig.add(this.camera);
    this.scene.add(this.rig);
    dusk(this.scene);
    this.scene.add(gorillaRoot());
    this.city = buildCity(1);
    const hub = buildHub(), levels = [1, 2, 3, 4].map(n => buildLevel(n as 1 | 2 | 3 | 4));
    this.world = new BoxWorld([...this.city.boxes, ...hub.boxes, ...levels.flatMap(l => l.boxes)], 0, 4000);
    for (const a of allAreas()) this.areas.set(a.id, a);
    this.cityView = new CityView(this.city);
    this.scene.add(this.cityView.group);
    this.body = new GorillaView(this.me.look);
    this.body.showBody = false;
    this.body.shadow.visible = false;
    this.scene.add(this.body.group);
    this.vignette = new Vignette(this.camera);
    if (mode === 'vr') {
      this.renderer.xr.enabled = true;
      this.renderer.xr.setReferenceSpaceType('local-floor');
      this.renderer.xr.setFramebufferScaleFactor(0.9);
      this.vr = new VRRig(this.renderer, this.rig, this.camera);
      this.loco = new Locomotion(this.world, this.spawnOrigin());
      this.loco.onTouch = (i, _n, speed) => { if (speed > 0.6) this.vr?.buzz(i, Math.min(1, speed / 4), 25); this.emit('slap', { i, speed, kind: this.world.lastKind }); };
    } else {
      this.flat = new FlatMover(this.world, this.city.spawn.clone().add(new THREE.Vector3(0, FLAT.r + 0.05, 0)));
      this.controls = new FlatControls(canvas, ui);
      this.vignette.enabled = false;
    }
    addEventListener('resize', () => {
      this.renderer.setSize(innerWidth, innerHeight, false);
      this.camera.aspect = innerWidth / innerHeight;
      this.camera.updateProjectionMatrix();
    });
    (window as any).__game = this;
  }

  /** rig origin so the head lands above the spawn roof */
  private spawnOrigin(base = this.city.spawn): THREE.Vector3 {
    const hl = this.vr ? this.vr.headLocal : new THREE.Vector3(0, 1.6, 0);
    return base.clone().add(new THREE.Vector3(0, 1.0, 0)).sub(new THREE.Vector3(hl.x, hl.y, hl.z));
  }

  /** a spot on the spawn roof, spread out so apes don't start inside each other */
  private spawnSpot(): THREE.Vector3 {
    const a = Math.random() * Math.PI * 2, d = 1.5 + Math.random() * 2.5;
    return new THREE.Vector3(Math.cos(a) * d, 0, Math.sin(a) * d);
  }

  /** the city and the horror areas; the player is in one at a time */
  areas = new Map<AreaId, Area>();
  area: AreaId = 'city';
  /** where a respawn puts you in this area (a level's start), or null for the area's spawn */
  checkpoint: THREE.Vector3 | null = null;

  /** move to another area: teleport there and tell the views (atmosphere, what's shown) */
  goArea(id: AreaId, at?: THREE.Vector3) {
    const prev = this.area;
    this.area = id;
    this.checkpoint = id === 'city' ? null : (at ? at.clone() : null);
    this.respawn(at);
    this.emit('area', { id, prev });
  }

  /** the base point respawns spread around: the city's spawn roof, or the area's spawn/checkpoint */
  private base(): THREE.Vector3 {
    if (this.area === 'city') return this.city.spawn;
    return this.checkpoint || this.areas.get(this.area)!.spawn;
  }

  /** seconds of safety after a respawn: no infection */
  safeT = 0;

  respawn(at?: THREE.Vector3) {
    const base = this.base();
    const off = at ? at.clone().sub(base) : this.area === 'city' ? this.spawnSpot() : new THREE.Vector3((Math.random() - 0.5) * 1.5, 0, (Math.random() - 0.5) * 1.5);
    if (this.loco) this.loco.teleport(this.spawnOrigin(base).add(off));
    if (this.flat) this.flat.teleport(base.clone().add(off).add(new THREE.Vector3(0, FLAT.r + 0.05, 0)));
    this.stuck = 0;
    this.safeT = 2;
  }

  setSpeedMul(m: number) { if (this.loco) this.loco.speedMul = m; if (this.flat) this.flat.speedMul = m; }
  setFrozen(f: boolean) { if (this.loco) this.loco.frozen = f; if (this.flat) this.flat.frozen = f; }
  /** add velocity (a knockback) */
  push(v: THREE.Vector3) { (this.loco ? this.loco.vel : this.flat!.vel).add(v); }

  onFrame(fn: (dt: number) => void) { this.frameHooks.push(fn); }
  private listeners = new Map<string, ((d: any) => void)[]>();
  on(ev: string, fn: (d: any) => void) { (this.listeners.get(ev) || this.listeners.set(ev, []).get(ev)!).push(fn); }
  emit(ev: string, d?: any) { for (const f of this.listeners.get(ev) || []) f(d); }

  start() { this.renderer.setAnimationLoop(() => this.frame()); }

  private frame() {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    this.t += dt;
    this.safeT = Math.max(0, this.safeT - dt);
    if (this.mode === 'vr') this.stepVR(dt); else this.stepFlat(dt);
    // stuck inside geometry or out of the city: back to the spawn roof
    this.stuck = this.world.inside(this.head) ? this.stuck + dt : 0;
    if (outOfArea(this.areas.get(this.area)!, this.head) || this.stuck > 1) this.respawn();
    this.me.pos.copy(this.head);
    for (const f of this.frameHooks) f(dt);
    this.cityView.update(dt);
    this.vignette.update(this.speed);
    this.renderer.render(this.scene, this.camera);
  }

  private stepVR(dt: number) {
    const vr = this.vr!, loco = this.loco!;
    vr.update();
    // fit the gorilla to this player's height, so short and tall players' hands both reach the ground
    this.standing = nextStanding(this.standing, vr.headLocal.y, dt);
    loco.fitHeight(this.standing);
    // snap turn on the right stick, around the head
    if (Math.abs(vr.turnX) > 0.7 && this.turnArmed) {
      this.turnArmed = false;
      const headW = this.rig.localToWorld(vr.headLocal.clone());
      this.yaw += vr.turnX > 0 ? -SNAP : SNAP;
      this.rig.rotation.y = this.yaw;
      this.rig.updateMatrixWorld();
      const nowHead = this.rig.localToWorld(vr.headLocal.clone());
      this.rig.position.add(headW.sub(nowHead));
      loco.teleport(this.rig.position.clone());
    } else if (Math.abs(vr.turnX) < 0.3) this.turnArmed = true;
    const rq = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw);
    const hl = vr.headLocal.clone().applyQuaternion(rq);
    const hands: [THREE.Vector3, THREE.Vector3] = [vr.handLocal[0].clone().applyQuaternion(rq), vr.handLocal[1].clone().applyQuaternion(rq)];
    loco.step(dt, hl, hands);
    this.rig.position.copy(loco.origin);
    this.head.copy(loco.head);
    this.headQ.copy(rq).multiply(vr.headQ);
    this.hands[0].copy(loco.hands[0]);
    this.hands[1].copy(loco.hands[1]);
    for (let i = 0; i < 2; i++) this.aimDir[i].set(0, 0, -1).applyQuaternion(rq.clone().multiply(vr.aimQ[i])).normalize();
    this.speed = loco.vel.length();
    this.body.setPose(this.head, this.headQ, this.hands[0], this.hands[1]);
    for (let i = 0; i < 2; i++) this.body.aim(i, this.aimDir[i]);
  }

  private stepFlat(dt: number) {
    const c = this.controls!, f = this.flat!;
    c.update();
    f.step(dt, c.inp);
    this.camera.position.copy(f.pos).add(new THREE.Vector3(0, FLAT.eye, 0));
    this.camera.rotation.set(c.inp.pitch, c.inp.yaw, 0, 'YXZ');
    this.camera.updateMatrixWorld();
    this.head.copy(this.camera.position);
    this.headQ.copy(this.camera.quaternion);
    // arms held out in front, swinging while running or climbing
    const swing = Math.sin(this.t * 9) * Math.min(1, Math.hypot(f.vel.x, f.vel.z) / 6);
    const climb = f.climbing ? Math.sin(this.t * 8) * 0.18 : 0;
    const off = [new THREE.Vector3(-0.3, -0.34 + climb, -0.66 + swing * 0.12), new THREE.Vector3(0.3, -0.34 - climb, -0.66 - swing * 0.12)];
    for (let i = 0; i < 2; i++) {
      this.hands[i].copy(off[i]).applyQuaternion(this.headQ).add(this.head);
      this.aimDir[i].set(0, 0, -1).applyQuaternion(this.headQ);
    }
    this.speed = f.vel.length();
    this.body.setPose(this.head, this.headQ, this.hands[0], this.hands[1]);
    for (let i = 0; i < 2; i++) this.body.aim(i, this.aimDir[i]);
  }
}
