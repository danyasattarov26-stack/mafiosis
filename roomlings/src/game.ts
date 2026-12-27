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
import { openPhoto } from './room/photo';
import { buildRoom, hasRoom, readScan, Scan, thingsIn } from './room/scan';
import { Grapple } from './sim/grapple';
import { Locomotion, nextStanding } from './sim/locomotion';
import { checkLine, nearest, Ride, Zip, ZIP } from './sim/zip';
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
  /** 1 when tiny, 8 at real size */
  size = 1;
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
  online: { status: () => string[]; items: () => { id: string; label: string; primary?: boolean }[]; act: (id: string) => boolean } | null = null;
  onZip: (z: Zip) => void = () => {}; onUnzip: (id: string) => void = () => {}; onFrame: (dt: number) => void = () => {};
  private aim = [new Aim(), new Aim()];
  private vignette: Vignette;
  private fadeMat = new THREE.MeshBasicMaterial({ color: '#0d0a14', transparent: true, opacity: 0, depthTest: false });
  private fadeMesh: THREE.Mesh; private fadeTo = 0;
  private sky: THREE.Mesh; private occluder: THREE.Mesh | null = null; private wire: THREE.LineSegments | null = null;
  private sun: THREE.DirectionalLight;
  private toast: THREE.Mesh; private toastC = document.createElement('canvas'); private toastTex: THREE.CanvasTexture; private toastT = 0;
  private yaw = 0; private turnArmed = true; private standing = 0; private last = performance.now();
  private scan: Scan | null = null; private scanStamp = ''; private scanT = 0; private anchor: { space: any; m: THREE.Matrix4 } | null = null;
  private stageT = 0; private asked = false; private busy = false;
  private anim: { t: number; from: THREE.Vector3; to: THREE.Vector3 } | null = null;
  private menuAt = 0; private helped = false; private tipped = false; private stuck = 0; private hue: number; private wasSlip = false; private footing = 0;

  constructor(public mode: 'vr' | 'flat', canvas: HTMLCanvasElement, private ui: HTMLElement, hue: number, startStage: Stage) {
    this.hue = hue;
    this.stage = startStage;
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' }));
    r.setPixelRatio(mode === 'vr' ? 1 : Math.min(devicePixelRatio, Number(new URLSearchParams(location.search).get('res')) || (mode === 'flat' && matchMedia('(pointer: coarse)').matches ? 2 : 1.5)));
    r.setSize(innerWidth, innerHeight, false);
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.shadowMap.autoUpdate = false;
    this.camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.05, 500);
    this.rig.add(this.camera); this.scene.add(this.rig);
    const pm = new THREE.PMREMGenerator(r); this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture; pm.dispose();
    this.scene.environmentIntensity = 0.5;
    this.scene.add(new THREE.HemisphereLight('#fff4e2', '#d9bd9f', 1.25));
    this.sun = new THREE.DirectionalLight('#ffe9c8', 2.1);
    this.sun.castShadow = true; this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 0.12; this.sun.shadow.radius = 3;
    this.scene.add(this.sun, this.sun.target);
    // an opaque dome: in a passthrough session this is what hides the real world
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(300, 24, 12), new THREE.MeshBasicMaterial({ color: '#cfe0ea', side: THREE.BackSide, toneMapped: false, depthTest: false, depthWrite: false }));
    this.sky.frustumCulled = false; this.sky.renderOrder = -10; this.scene.add(this.sky);
    this.me = new Avatar(hue, true); this.scene.add(this.me.group);
    for (const x of [...this.ropes, ...this.aim]) this.scene.add(x.group);
    this.scene.add(this.panel.mesh);
    this.vignette = new Vignette(this.camera);
    this.vignette.enabled = mode === 'vr' && store.get('comfort') !== 'off';
    this.fadeMesh = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), this.fadeMat); this.fadeMesh.position.z = -0.25; this.fadeMesh.renderOrder = 1000; this.fadeMesh.frustumCulled = false; this.camera.add(this.fadeMesh);
    this.toastC.width = 1024; this.toastC.height = 128; this.toastTex = new THREE.CanvasTexture(this.toastC); this.toastTex.colorSpace = THREE.SRGBColorSpace;
    this.toast = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.1125), new THREE.MeshBasicMaterial({ map: this.toastTex, transparent: true, depthTest: false, toneMapped: false }));
    this.toast.position.set(0, -0.28, -1.1); this.toast.renderOrder = 60; this.toast.visible = false; this.toast.frustumCulled = false; this.camera.add(this.toast);
    const l = new THREE.AudioListener(); this.camera.add(l); sound.listener = l;
    if (mode === 'vr') {
      r.xr.enabled = true; r.xr.setReferenceSpaceType('local-floor'); r.xr.setFoveation(1);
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
    if (this.room) { this.scene.remove(this.room.group); }
    if (this.occluder) this.scene.remove(this.occluder);
    this.source = s; this.room = room; this.ownScan = false;
    this.clearZips();
    this.scene.add(room.group);
    this.occluder = new THREE.Mesh(room.world.geometry, new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 }));
    this.occluder.renderOrder = -5; this.scene.add(this.occluder);
    const b = room.world.bounds, c = b.getCenter(new THREE.Vector3()), rad = b.getSize(new THREE.Vector3()).length() / 2;
    this.sun.target.position.copy(c); this.sun.position.copy(c).add(new THREE.Vector3(0.55, 1, 0.25).normalize().multiplyScalar(rad + 5));
    const sc = this.sun.shadow.camera; sc.left = sc.bottom = -rad; sc.right = sc.top = rad; sc.near = 1; sc.far = rad * 2 + 10; sc.updateProjectionMatrix();
    this.renderer.shadowMap.needsUpdate = true;
    const at = room.spawn.clone();
    if (this.mode === 'vr') {
      this.loco = new Locomotion(room.world, at);
      this.loco.onTouch = (i, _n, sp) => { if (sp > 0.6 && this.stage === 'tiny') { this.vr!.buzz(i, Math.min(1, sp / 5), 20); sound.play('pat', this.hands[i], Math.min(1, sp / 4)); } };
    } else this.flat = new FlatMover(room.world, at.add(new THREE.Vector3(0, FLAT.r + 0.05, 0)));
    this.look();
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
    const p = this.room.spawn.clone();
    this.drop();
    if (this.loco) { const h = this.vr!.headLocal.clone().applyAxisAngle(UP, this.yaw); this.loco.teleport(new THREE.Vector3(p.x - h.x, p.y + 1.1 - h.y, p.z - h.z)); }
    this.flat?.teleport(p.add(new THREE.Vector3(0, FLAT.r + 0.05, 0)));
  }
  /** let go of every rope and line */
  private drop() { this.grapples.forEach(g => g.release()); this.ride = null; }

  startTiny() { this.stage = 'tiny'; this.rig.scale.setScalar(1); this.size = 1; this.stageT = 0; this.look(); this.fadeMat.opacity = 1; this.respawn(); }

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
      this.anim = { t: 0, from, to: toy ? this.room!.spawn.clone() : this.room!.world.freeSpot(from) };
      this.room!.spawn.copy(this.anim.to);
      this.yaw = new THREE.Euler().setFromQuaternion(this.rig.quaternion, 'YXZ').y;
      this.stage = 'shrinking'; this.fadeMat.opacity = 1; this.look();
      sound.play('shrink');
    } catch (e) { console.error(e); this.say("That scan didn't work. Try the toy bedroom."); } finally { this.busy = false; }
  }

  grow() { this.drop(); this.pending = null; this.stage = 'big'; this.stageT = 0; this.fadeMat.opacity = 1; this.panel.hide(); this.look(); sound.play('grow'); }

  // ——— zip lines ———
  addZip(z: Zip, mine: boolean) {
    if (this.zips.has(z.id) || this.zips.size >= ZIP.limit * 4) return;
    const view = new ZipView(z, this.room?.world); this.scene.add(view.group);
    this.zips.set(z.id, { zip: z, view, mine });
  }
  removeZip(id: string) { const z = this.zips.get(id); if (!z) return; z.view.dispose(); this.zips.delete(id); if (this.ride?.zip.id === id) this.ride = null; }
  clearZips() { for (const id of [...this.zips.keys()]) this.removeZip(id); this.pending = null; }

  private target(i: number): THREE.Vector3 | null {
    const from = this.mode === 'flat' ? this.head : this.hands[i];
    const h = this.room?.world.raycast(from, this.aims[i], 60);
    return h ? from.clone().addScaledVector(this.aims[i], h.dist).addScaledVector(h.normal, 0.3) : null;
  }
  zipPoint(i: number) {
    const p = this.target(i);
    if (!p || !this.room) { this.say('Aim at something to hang the zip line from'); sound.play('no'); return; }
    if (!this.pending) { this.pending = p; this.say('Now aim at where the zip line should end'); sound.play('place', p); return; }
    const why = checkLine(this.room.world, this.pending, p);
    if (why) { this.say(why); sound.play('no'); return; }
    if ([...this.zips.values()].filter(z => z.mine).length >= ZIP.limit) { this.say("That's all your zip lines. Undo one first."); sound.play('no'); return; }
    const z: Zip = { id: Math.random().toString(36).slice(2, 10), a: this.pending, b: p, hue: this.hue };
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
    this.ride = new Ride(best, hand, new THREE.Vector3(0, 0, -1).applyQuaternion(this.headQ), vel);
    this.rideHand = i; this.vr?.buzz(i, 0.8, 60); sound.play('bite', hand);
    return true;
  }

  /** ropes and lines pull on vel; returns true while hanging from one */
  private swing(dt: number, vel: THREE.Vector3, at: (i: number) => THREE.Vector3): boolean {
    this.rideCool = Math.max(0, this.rideCool - dt);
    if (this.ride && !this.ride.step(dt, at(this.rideHand), vel)) { this.ride = null; this.rideCool = 0.5; }
    let on = !!this.ride;
    for (let i = 0; i < 2; i++) {
      const g = this.grapples[i], r = g.step(dt, at(i), vel);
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
    this.toastTex.needsUpdate = true; this.toast.visible = true; this.toastT = secs;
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
    if (this.stage === 'big') return { title: 'Real size', lines: ['Your friends and zip lines are in your real room. Press B to pin a zip line between two spots.', ...(on?.status() || [])], items: [{ id: 'shrink', label: 'SHRINK ME', primary: true }, ...(on?.items() || []), { id: 'close', label: 'Close' }] };
    const vr = this.mode === 'vr';
    const help = vr
      ? ['A: jump. Left stick: walk. Or push off things with your hands to crawl and climb.', 'Trigger: hold to grapple and swing.', 'B: put up a zip line, once at each end. X removes it.', 'Grip: hold near a zip line to ride. Y: menu.']
      : this.controls?.touch ? ['Left thumb walks, right thumb looks. Hold Grapple to swing, and slide your thumb to aim.', 'Press Zip line at each end to hang one. Go near it and press Ride.'] : ['WASD and Space. Hold left click to grapple. Q (or right click) at each end hangs a zip line, E rides it, Z removes it.'];
    if (this.source?.kind === 'scan' && this.source.data.photo && !on?.status().length) help.push('Friends you invite will see the pictures of your room.');
    const items = [...(on?.items() || [])];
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
  openMenu() { if (this.mode === 'vr') { this.placePanel(); this.panel.show(this.page()); } else { document.exitPointerLock?.(); this.dom(); } }
  closeMenu() { this.panel.hide(); document.getElementById('menu')?.remove(); }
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
    if (this.mode === 'vr') this.frameVR(dt, xf); else if (this.room) this.frameFlat(dt);
    if (this.room && this.stage !== 'shrinking') this.room.bake(this.mode === 'vr' ? 2.5 : 6);
    for (let i = 0; i < 2; i++) { const g = this.grapples[i]; this.ropes[i].show(g.state === 'idle' ? null : this.me.muzzle[i], g.hook); }
    for (const { zip, view } of this.zips.values()) if (this.ride?.zip === zip) view.ride(this.ride.t); else view.step(dt);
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
    this.rig.position.multiplyScalar(K); this.rig.scale.setScalar(K); this.size = K;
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
      const e = THREE.MathUtils.smoothstep(Math.min(1, a.t), 0, 1), s = Math.pow(K, 1 - e);
      const hl = vr.headLocal.clone().applyAxisAngle(UP, this.yaw);
      this.rig.quaternion.setFromAxisAngle(UP, this.yaw); this.rig.scale.setScalar(s); this.size = s;
      this.rig.position.lerpVectors(a.from, a.to, e).sub(new THREE.Vector3(hl.x * s, 0, hl.z * s));
      this.fromRig();
      if (a.t >= 1) {
        this.anim = null; this.stage = 'tiny'; this.stageT = 0; this.size = 1; this.rig.scale.setScalar(1);
        this.loco!.teleport(this.rig.position.clone()); this.look();
      }
    } else if (this.room) this.stepTiny(dt);
    this.rig.updateMatrixWorld(true);
    this.tools();
    this.me.pose(this.head, this.headQ, this.hands, this.aims, this.size);
    this.vignette.update(this.stage === 'tiny' ? this.loco!.vel.length() : this.stage === 'shrinking' ? 7 : 0);
  }

  /** head, hands and aim straight from the headset */
  private fromRig() {
    const vr = this.vr!; this.rig.updateMatrixWorld(true);
    this.head.copy(vr.headLocal).applyMatrix4(this.rig.matrixWorld);
    this.headQ.copy(this.rig.quaternion).multiply(vr.headQ);
    for (let i = 0; i < 2; i++) { this.hands[i].copy(vr.handLocal[i]).applyMatrix4(this.rig.matrixWorld); this.aims[i].set(0, 0, -1).applyQuaternion(vr.aimQ[i]).applyQuaternion(this.rig.quaternion); }
  }

  private stepTiny(dt: number) {
    const vr = this.vr!, L = this.loco!;
    this.standing = nextStanding(this.standing, vr.headLocal.y, dt); L.fitHeight(this.standing);
    if (Math.abs(vr.turnX) > 0.7 && this.turnArmed) {
      this.turnArmed = false;
      const v = L.vel.clone(), h0 = vr.headLocal.clone().applyAxisAngle(UP, this.yaw);
      this.yaw += vr.turnX > 0 ? -SNAP : SNAP;
      L.teleport(L.origin.clone().add(h0.sub(vr.headLocal.clone().applyAxisAngle(UP, this.yaw)))); L.vel.copy(v);
    } else if (Math.abs(vr.turnX) < 0.3) this.turnArmed = true;
    const rq = new THREE.Quaternion().setFromAxisAngle(UP, this.yaw);
    const hl = vr.headLocal.clone().applyQuaternion(rq);
    const hh: [THREE.Vector3, THREE.Vector3] = [vr.handLocal[0].clone().applyQuaternion(rq), vr.handLocal[1].clone().applyQuaternion(rq)];
    for (let i = 0; i < 2; i++) this.aims[i].set(0, 0, -1).applyQuaternion(rq.clone().multiply(vr.aimQ[i]));
    if (this.ride && !vr.grip[this.rideHand]) { this.ride = null; this.rideCool = 0.3; }
    if (!this.ride && this.rideCool <= 0) for (let i = 0; i < 2; i++) if (vr.grip[i] && this.tryRide(i, this.hands[i], ZIP.reach, L.vel)) break;
    for (let i = 0; i < 2; i++) if (this.grapples[i].state !== 'idle' && !vr.trigger[i]) this.grapples[i].release();
    // A jumps: off the floor, off a wall you're holding, or out of a ride or a swing
    this.footing = L.grounded || L.touching[0] || L.touching[1] ? 0.2 : this.footing - dt;
    const hung = !!this.ride || this.grapples.some(g => g.state === 'on'), jumped = vr.hit.lower[1] && (hung || this.footing > 0);
    if (jumped) {
      const wall = L.touching[1] ? L.normals[1] : L.touching[0] ? L.normals[0] : null;
      if (hung) { this.drop(); this.rideCool = 0.5; }
      L.vel.y = Math.max(L.vel.y, 0) * 0.5 + (hung ? 4 : 6); if (wall) { L.vel.x += wall.x * 3; L.vel.z += wall.z * 3; }
      this.footing = 0; vr.buzz(1, 0.5, 30); sound.play('jump', this.head);
    }
    const on = this.swing(dt, L.vel, i => this.hands[i]);
    const walking = !on && vr.walk.length() > 0.15;
    if (walking) {
      const y = new THREE.Euler().setFromQuaternion(this.headQ, 'YXZ').y, w = new THREE.Vector3(vr.walk.x, 0, -vr.walk.y).applyAxisAngle(UP, y).multiplyScalar(3.8);
      const f = 1 - Math.exp(-(L.grounded ? 12 : 3) * dt); L.vel.x += (w.x - L.vel.x) * f; L.vel.z += (w.z - L.vel.z) * f;
    }
    // with a rope or the stick, hands slide instead of holding you to the ground
    L.slip = on || walking || jumped || (this.wasSlip && !L.grounded && L.vel.y > 1); this.wasSlip = L.slip;
    if (this.ride) L.vel.y += L.opts.gravity * dt; // a zip line carries your weight
    L.step(dt, hl, hh);
    this.rig.position.copy(L.origin); this.rig.quaternion.copy(rq);
    this.head.copy(L.head); this.headQ.copy(rq).multiply(vr.headQ);
    this.hands[0].copy(L.hands[0]); this.hands[1].copy(L.hands[1]);
    this.lost(dt, L.head);
    sound.rush(L.vel.length(), !!this.ride);
    if (!this.helped && this.stageT > 0.7) { this.helped = true; this.openMenu(); }
    // the board follows if you leave it behind
    if (this.panel.open && this.t - this.menuAt > 1 && this.panel.mesh.position.distanceTo(this.head) > 3.2) this.closeMenu();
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
        const h = this.room!.world.raycast(this.hands[i], this.aims[i], 45);
        const to = this.hands[i].clone().addScaledVector(this.aims[i], h ? h.dist : 45);
        if (h && this.grapples[i].state === 'idle') aim.at(this.pending || !tiny ? this.hands[i] : to, to, this.size); else aim.hide();
        if (tiny && vr.hit.trigger[i] && !(this.ride && this.rideHand === i)) {
          const ok = this.grapples[i].fire(this.room!.world, this.hands[i], this.aims[i]);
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
    if (!this.pending) { this.aim[0].pending(null); return; }
    const b = this.target(i);
    this.aim[0].pending(this.pending, b, !!b && !checkLine(this.room!.world, this.pending, b));
  }

  private frameFlat(dt: number) {
    const c = this.controls!, f = this.flat!;
    c.enabled = !this.menuOpen || c.touch;
    c.update();
    for (const a of c.acts.splice(0)) {
      if (a === 'menu') { if (this.menuOpen) this.closeMenu(); else this.openMenu(); }
      if (this.menuOpen) continue;
      if (a === 'zip') this.zipPoint(1);
      if (a === 'undo') this.undoZip();
      if (a === 'ride') { if (this.ride) this.ride = null; else if (!this.tryRide(1, f.pos.clone().setY(f.pos.y + 0.9), REACH, f.vel)) this.say('Get closer to a zip line to ride it'); }
    }
    if (c.touch) { const h = f.pos.clone().setY(f.pos.y + 0.9), z = [...this.zips.values()]; c.hint({ near: z.some(x => nearest(x.zip, h).d < REACH), riding: !!this.ride, pending: !!this.pending, mine: z.some(x => x.mine), hidden: this.menuOpen }); }
    const g = this.grapples[1];
    if (c.fire && !this.menuOpen) {
      if (g.state === 'idle' && !this.held) { this.ride = null; const ok = g.fire(this.room!.world, this.head, this.aims[1]); sound.play('shoot'); if (!ok) sound.play('no'); }
      this.held = true;
    } else { this.held = false; if (g.state !== 'idle') g.release(); }
    if (this.ride && c.inp.jump) { this.ride = null; f.vel.y = 4; }
    const on = this.swing(dt, f.vel, () => f.pos.clone().setY(f.pos.y + 0.9));
    f.tether = on;
    if (this.ride) f.vel.y += FLAT.gravity * dt;
    f.step(dt, c.inp);
    this.lost(dt, f.pos);
    this.camera.position.copy(f.pos); this.camera.position.y += FLAT.eye;
    this.camera.rotation.set(c.inp.pitch, c.inp.yaw, 0, 'YXZ'); this.camera.updateMatrixWorld();
    this.head.copy(this.camera.position); this.headQ.copy(this.camera.quaternion);
    const sw = f.grounded ? Math.sin(this.t * 9) * Math.min(1, Math.hypot(f.vel.x, f.vel.z) / 6) * 0.1 : 0;
    for (let i = 0; i < 2; i++) {
      this.hands[i].set(i ? 0.32 : -0.32, -0.32 + (this.ride ? 0.55 : 0), -0.62 + (i ? sw : -sw)).applyQuaternion(this.headQ).add(this.head);
      this.aims[i].set(0, 0, -1).applyQuaternion(this.headQ);
    }
    this.me.pose(this.head, this.headQ, this.hands, this.aims);
    this.preview(1);
    sound.rush(f.vel.length(), !!this.ride);
  }
  private held = false;
}
