/*
  VR driving (WebXR). You sit in the driver's seat with two gloved hands:
  - grip (side button) near the steering wheel rim to hold it, and turn it with one or both hands;
  - grip the gear knob and move it through the H-pattern (1-2 left, 3-4, 5-6/7, reverse far right and up);
  - grip the handbrake lever beside the seat and pull it up;
  - right trigger is the throttle, left trigger the brake.
  The gearbox is automatic unless you grab the gear lever (that switches to manual); the menu switches it back.
  Buttons: left X recover, left Y opens the menu (point and pull the trigger), left stick press recentre your seat,
  right A thrusters (flying car) or launch (crash lab), right B rocket boost, right stick up/down climb/descend,
  right stick press back to start.
*/
import * as THREE from 'three';
import type { CarView, CarState } from '../render/carMesh';
import type { Spec } from '../cars/specs';

type Hold = null | 'wheel' | 'shifter' | 'handbrake';
interface Hand {
  grip: THREE.Group; glove: THREE.Group; fingers: THREE.Group; source: XRInputSource | null; side: 1 | -1;
  holding: Hold; wheelOff: number; prev: boolean[];
  ray: THREE.Group; laser: THREE.Line; dot: THREE.Mesh; near: Hold;
}
export interface MenuItem { label: string; act?: () => void; left?: () => void; right?: () => void; on?: boolean }

const WHEEL_LOCK = 2.4;          // radians of wheel turn for full steering lock
const COLS = [0.06, 0.02, -0.02, -0.06];   // gear lever columns, car-left to car-right (+x is the driver's left)

function makeGlove(side: 1 | -1) {
  const g = new THREE.Group();
  const leather = new THREE.MeshStandardMaterial({ color: '#1d1f24', roughness: 0.75 });
  const accent = new THREE.MeshStandardMaterial({ color: '#e63946', roughness: 0.6 });
  const sleeve = new THREE.MeshStandardMaterial({ color: '#2c3e57', roughness: 0.9 });
  // grip space: the controller handle runs along Z, the back of the hand faces +X (right hand) or −X (left)
  const fist = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.085, 0.1), leather);
  fist.position.set(0.022 * side, 0, 0.005);
  const strap = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.03, 0.03), accent);
  strap.position.set(0.024 * side, 0.03, 0.04);
  const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.012, 0.045, 4, 8).rotateX(Math.PI / 2), leather);
  thumb.position.set(0.004 * side, -0.022, -0.06);
  const fingers = new THREE.Group();
  fingers.position.set(0.02 * side, -0.042, 0.005);
  for (let i = 0; i < 4; i++) {
    const f = new THREE.Mesh(new THREE.CapsuleGeometry(0.0095, 0.05, 4, 8).translate(0, -0.032, 0), leather);
    f.position.z = -0.034 + i * 0.023;
    fingers.add(f);
  }
  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.042, 0.05, 14), accent);
  const wrist = new THREE.Group(); wrist.position.set(0.02 * side, 0.035, 0.06);
  wrist.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0.55, 0.84).normalize());
  wrist.add(cuff); void sleeve;
  g.add(fist, strap, thumb, fingers, wrist);
  return { g, fingers };
}

export class VR {
  supported = false; active = false;
  rig = new THREE.Group();
  hands: Hand[] = [];
  wheelAngle = 0; steer = 0;
  throttle = 0; brake = 0; hand = 0; lift = 0; boost = 0;
  auto = true;
  /** the in-VR menu: main.ts fills in the rows each time it opens */
  menuItems: () => MenuItem[] = () => [];
  menuOpen = false;
  private menu: { mesh: THREE.Mesh; canvas: HTMLCanvasElement; tex: THREE.CanvasTexture; items: MenuItem[]; hover: number; hx: number } | null = null;
  private body = new THREE.Group();
  private arms: { upper: THREE.Mesh; fore: THREE.Mesh; elbow: THREE.Mesh }[] = [];
  private hintT = 0;
  knob = { x: 0, z: 0 }; gear = 0;
  private headOff = new THREE.Vector3(); private headYaw = 0; private recenterIn = 0;
  private actions = new Set<string>();
  private screen: { canvas: HTMLCanvasElement; tex: THREE.CanvasTexture; t: number } | null = null;
  private flash = { text: '', t: 0 };
  onStart: () => void = () => {}; onEnd: () => void = () => {};

  constructor(private renderer: THREE.WebGLRenderer, scene: THREE.Scene, private camera: THREE.PerspectiveCamera) {
    renderer.xr.enabled = true;
    renderer.xr.setReferenceSpaceType('local');
    this.rig.matrixAutoUpdate = false;
    scene.add(this.rig);
    for (let i = 0; i < 2; i++) {
      const grip = renderer.xr.getControllerGrip(i);
      const side: 1 | -1 = i === 0 ? -1 : 1;
      const { g, fingers } = makeGlove(side);
      grip.add(g); this.rig.add(grip);
      const ray = renderer.xr.getController(i); this.rig.add(ray);
      const laser = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]), new THREE.LineBasicMaterial({ color: '#ffb400' }));
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.008, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffb400' }));
      laser.visible = dot.visible = false; ray.add(laser); this.rig.add(dot);
      const h: Hand = { grip, glove: g, fingers, source: null, side, holding: null, wheelOff: 0, prev: [], ray, laser, dot, near: null };
      grip.addEventListener('connected', (e: any) => {
        h.source = e.data as XRInputSource;
        const s: 1 | -1 = h.source.handedness === 'left' ? -1 : 1;
        if (s !== h.side) { grip.remove(h.glove); const ng = makeGlove(s); h.glove = ng.g; h.fingers = ng.fingers; h.side = s; grip.add(ng.g); }
      });
      grip.addEventListener('disconnected', () => { h.source = null; h.holding = null; });
      this.hands.push(h);
    }
    this.buildBody(scene);
    renderer.xr.addEventListener('sessionstart', () => {
      this.active = true; this.rig.add(camera); this.recenterIn = 0.6; this.body.visible = true;
      renderer.xr.setFoveation?.(1);
      this.onStart();
    });
    renderer.xr.addEventListener('sessionend', () => {
      this.active = false; this.body.visible = false; this.closeMenu(); scene.add(camera); camera.position.set(0, 2, 5); camera.quaternion.identity();
      this.onEnd();
    });
    const xr = (navigator as any).xr;
    if (xr?.isSessionSupported) xr.isSessionSupported('immersive-vr').then((ok: boolean) => { this.supported = ok; document.body.classList.toggle('has-vr', ok); }).catch(() => {});
  }

  async enter() {
    const xr = (navigator as any).xr; if (!xr) return;
    const session = await xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'] });
    await this.renderer.xr.setSession(session);
  }
  exit() { this.renderer.xr.getSession()?.end(); }

  /** one-shot actions pressed this frame: recover, home, fly, launch */
  hit(a: string) { return this.actions.has(a); }
  /** what the physics should get as the gear: null for the automatic */
  gearFor(spec: Spec) { if (this.auto) return null; return Math.min(this.gear, spec.gears.length); }
  say(text: string) { this.flash = { text, t: 3 }; }
  recenter() { this.recenterIn = 0.05; }

  update(dt: number, view: CarView, st: CarState, spec: Spec) {
    this.actions.clear();
    const car = (view as any).interior.matrix as THREE.Matrix4;   // car layout → world
    this.spec = spec;
    const ck = view.cockpit;
    // ---- seat the player: car frame × eye position × recentre ----
    const eye = new THREE.Vector3(spec.driver.x, spec.driver.y + 0.12, spec.driver.z);
    if (this.recenterIn > 0) {
      this.recenterIn -= dt;
      if (this.recenterIn <= 0) {
        this.headOff.copy(this.camera.position);
        const e = new THREE.Euler().setFromQuaternion(this.camera.quaternion, 'YXZ'); this.headYaw = e.y;
      }
    }
    const M = this.rig.matrix.copy(car).multiply(new THREE.Matrix4().makeTranslation(eye.x, eye.y, eye.z))
      .multiply(new THREE.Matrix4().makeRotationY(-this.headYaw + Math.PI))
      .multiply(new THREE.Matrix4().makeTranslation(-this.headOff.x, -this.headOff.y, -this.headOff.z));
    void M;
    this.rig.updateMatrixWorld(true);
    // the XR camera looks down −Z; the car's front is +Z, hence the half turn above

    const inv = car.clone().invert();
    ck.wheel.updateMatrix(); ck.shifter.updateMatrix(); ck.handbrake.updateMatrix();
    const wheelInv = ck.wheel.matrix.clone().invert();
    const knobLocal = new THREE.Vector3(this.knob.x, 0, this.knob.z).add(ck.shifter.position);
    const hbGrip = new THREE.Vector3(0, 0, 0.22).applyMatrix4(ck.handbrake.matrix);
    let thr = 0, brk = 0, wheelHands = 0, wheelSum = 0, liftAxis = 0, boost = 0, stickSteer = 0, pull = -1;
    if (this.menuOpen) this.placeMenu();
    this.hintT -= dt;

    for (const h of this.hands) {
      const gp = h.source?.gamepad; if (!gp) continue;
      const b = (i: number) => gp.buttons[i]?.value ?? 0;
      const pressed = (i: number) => { const on = b(i) > 0.5, was = h.prev[i]; h.prev[i] = on; return on && !was; };
      const left = h.source!.handedness === 'left';
      const squeeze = b(1);
      // curl the fingers in toward the palm (the back of the hand faces +X on the right hand, −X on the left)
      h.fingers.rotation.z = -h.side * (0.15 + Math.max(squeeze, h.holding ? 1 : 0, b(0) * 0.5) * 1.35);
      if (pressed(5) && left) { if (this.menuOpen) this.closeMenu(); else this.openMenu(); }
      if (this.menuOpen) { this.pointMenu(h, pressed(0)); pressed(1); pressed(4); pressed(3); continue; }
      h.laser.visible = h.dot.visible = false;
      if (left) {
        brk = Math.max(brk, b(0));
        if (Math.abs(gp.axes[2] ?? 0) > 0.15) stickSteer = gp.axes[2];
        if (pressed(4)) this.actions.add('recover');
        if (pressed(3)) this.recenter();
      } else {
        thr = Math.max(thr, b(0));
        boost = Math.max(boost, b(5));
        if (Math.abs(gp.axes[3] ?? 0) > 0.2) liftAxis = -(gp.axes[3] ?? 0);
        if (pressed(4)) { this.actions.add('fly'); this.actions.add('launch'); }
        if (pressed(3)) this.actions.add('home');
      }
      // ---- grabbing ----
      const world = new THREE.Vector3().setFromMatrixPosition(h.grip.matrixWorld);
      const local = world.clone().applyMatrix4(inv);
      const grabbing = squeeze > 0.5, grabNow = pressed(1);
      if (!grabbing && h.holding) { h.holding = null; this.pulse(h, 0.2, 20); }
      // what this hand could grab right now (lights up a hint on the dash screen)
      const w0 = local.clone().applyMatrix4(wheelInv), r0 = Math.hypot(w0.x, w0.y);
      const near: Hold = Math.abs(r0 - ck.wheelR) < 0.1 && Math.abs(w0.z) < 0.12 ? 'wheel' : local.distanceTo(knobLocal) < 0.15 ? 'shifter' : local.distanceTo(hbGrip) < 0.15 ? 'handbrake' : null;
      if (near && near !== h.near && !h.holding && near !== 'wheel' && this.hintT <= 0) {
        this.say(near === 'shifter' ? 'Squeeze GRIP to grab the gear lever' : 'Squeeze GRIP and pull up: handbrake'); this.hintT = 6; this.pulse(h, 0.15, 15);
      }
      h.near = near;
      if (grabNow && !h.holding) {
        if (near === 'wheel') { h.holding = 'wheel'; h.wheelOff = Math.atan2(w0.y, w0.x) - this.wheelAngle; }
        else if (near === 'shifter') {
          h.holding = 'shifter';
          if (this.auto) {   // grabbing the lever means you want to shift yourself: go manual, starting in 1st
            this.auto = false; this.gear = 1; this.knob = { x: COLS[0], z: 0.055 };
            this.say('Manual: 1-2 left, 3-4 middle, R far right. Menu (Y) = automatic');
          }
        }
        else if (near === 'handbrake') h.holding = 'handbrake';
        if (h.holding) this.pulse(h, 0.5, 30);
      }
      if (h.holding === 'wheel') {
        const w = local.clone().applyMatrix4(wheelInv);
        let want = Math.atan2(w.y, w.x) - h.wheelOff;
        while (want - this.wheelAngle > Math.PI) want -= Math.PI * 2;
        while (want - this.wheelAngle < -Math.PI) want += Math.PI * 2;
        wheelSum += want; wheelHands++;
      } else if (h.holding === 'shifter') this.moveKnob(local.x - ck.shifter.position.x, local.z - ck.shifter.position.z, spec, h);
      else if (h.holding === 'handbrake') pull = Math.max(pull, Math.max(0, Math.min(1, (local.y - ck.handbrake.position.y - 0.02) / 0.13)));
    }
    this.updateArms(car, inv, ck.seatY);
    if (this.menuOpen) { thr = 0; brk = 0; pull = 1; liftAxis = 0; boost = 0; }
    const LOCK = ck.lock || WHEEL_LOCK, AL = Math.abs(LOCK);   // a bike's bars turn a little, the other way round
    if (wheelHands) this.wheelAngle = Math.max(-AL, Math.min(AL, wheelSum / wheelHands));
    else if (stickSteer) this.wheelAngle += (stickSteer * LOCK - this.wheelAngle) * Math.min(1, dt * 8);
    else this.wheelAngle *= Math.exp(-dt * 2.5);    // self-centring
    this.steer = this.wheelAngle / LOCK;
    this.throttle = thr; this.brake = brk; this.lift = liftAxis; this.boost = boost;
    this.hand = pull >= 0 ? pull : Math.max(0, this.hand - dt * 4);   // the lever springs back down when let go
    // ---- move the levers in the model ----
    ck.knob.position.set(this.knob.x, 0, this.knob.z);
    ck.knob.rotation.set(this.knob.z * 4, 0, -this.knob.x * 4);
    ck.handbrake.rotation.x = -0.15 - this.hand * 0.75;
    this.drawScreen(dt, view, st, spec);
  }

  // ---------------- the menu: a board floating in front of you; point a controller at a row and pull the trigger ----------------
  openMenu() {
    if (!this.menu) {
      const canvas = document.createElement('canvas'); canvas.width = 640; canvas.height = 720;
      const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace;
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.63), new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false, depthTest: false }));
      mesh.renderOrder = 10; this.rig.add(mesh);
      this.menu = { mesh, canvas, tex, items: [], hover: -1, hx: 0.5 };
    }
    this.menuOpen = true; this.menu.mesh.visible = true; this.placeMenu(true); this.drawMenu();
  }
  closeMenu() {
    this.menuOpen = false; if (this.menu) this.menu.mesh.visible = false;
    for (const h of this.hands) h.laser.visible = h.dot.visible = false;
  }
  private placeMenu(snap = false) {
    const m = this.menu!; if (!snap) return;
    const e = new THREE.Euler().setFromQuaternion(this.camera.quaternion, 'YXZ');
    const fwd = new THREE.Vector3(-Math.sin(e.y), 0, -Math.cos(e.y));
    m.mesh.position.copy(this.camera.position).addScaledVector(fwd, 0.55); m.mesh.position.y -= 0.05;
    m.mesh.rotation.set(-0.15, e.y, 0, 'YXZ');
  }
  private drawMenu() {
    const m = this.menu!; m.items = this.menuItems();
    const g = m.canvas.getContext('2d')!, W = 640, rowH = 72, top = 96;
    g.clearRect(0, 0, W, 720);
    g.fillStyle = 'rgba(13,15,20,0.94)'; g.beginPath(); g.roundRect(0, 0, W, 720, 36); g.fill();
    g.fillStyle = '#ffb400'; g.font = 'bold 44px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('CRUMPLE ZONE', W / 2, 52);
    m.items.forEach((it, i) => {
      const y = top + i * rowH, hov = i === m.hover;
      g.fillStyle = hov ? '#e63946' : it.on ? '#2c3e57' : '#1d2028'; g.beginPath(); g.roundRect(28, y, W - 56, rowH - 12, 16); g.fill();
      g.fillStyle = '#fff'; g.font = 'bold 32px system-ui'; g.textAlign = 'center';
      if (it.left || it.right) {
        g.fillText('◀', 70, y + (rowH - 12) / 2); g.fillText('▶', W - 70, y + (rowH - 12) / 2);
        if (hov) { g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(m.hx < 0.3 ? 28 : m.hx > 0.7 ? W - 140 : 28, y, m.hx < 0.3 || m.hx > 0.7 ? 112 : 0, rowH - 12); g.fillStyle = '#fff'; }
      }
      g.fillText(it.label, W / 2, y + (rowH - 12) / 2);
    });
    g.fillStyle = '#a5abb6'; g.font = '24px system-ui'; g.fillText('Point and pull the trigger  ·  Y closes', W / 2, 692);
    m.tex.needsUpdate = true;
  }
  private rc = new THREE.Raycaster();
  private pointMenu(h: Hand, click: boolean) {
    const m = this.menu!; h.ray.updateMatrixWorld();
    const o = new THREE.Vector3().setFromMatrixPosition(h.ray.matrixWorld), dir = new THREE.Vector3(0, 0, -1).transformDirection(h.ray.matrixWorld);
    this.rc.set(o, dir); m.mesh.updateMatrixWorld();
    const hit = this.rc.intersectObject(m.mesh, false)[0];
    h.laser.visible = true; h.laser.scale.z = hit ? hit.distance : 0.6;
    h.dot.visible = !!hit;
    if (!hit || !hit.uv) return;
    h.dot.position.copy(this.rig.worldToLocal(hit.point.clone()));
    const px = hit.uv.x * 640, py = (1 - hit.uv.y) * 720, i = Math.floor((py - 96) / 72);
    const over = py >= 96 && i < m.items.length && px > 28 && px < 612 ? i : -1;
    if (over !== m.hover || (over >= 0 && Math.abs(hit.uv.x - m.hx) > 0.05)) { if (over !== m.hover && over >= 0) this.pulse(h, 0.12, 10); m.hover = over; m.hx = hit.uv.x; this.drawMenu(); }
    if (click && over >= 0) {
      const it = m.items[over]; this.pulse(h, 0.6, 30);
      if (it.left && hit.uv.x < 0.3) it.left(); else if (it.right && hit.uv.x > 0.7) it.right(); else if (it.act) it.act(); else if (it.right) it.right();
      if (this.menuOpen) this.drawMenu();
    }
  }

  // ---------------- your body: torso and legs in the seat, arms that reach to wherever your hands are ----------------
  private buildBody(scene: THREE.Scene) {
    const B = this.body; B.matrixAutoUpdate = false; B.visible = false; scene.add(B);
    const shirt = new THREE.MeshStandardMaterial({ color: '#2c3e57', roughness: 0.9 });
    const jeans = new THREE.MeshStandardMaterial({ color: '#25324a', roughness: 0.95 });
    const shoe = new THREE.MeshStandardMaterial({ color: '#15161a', roughness: 0.7 });
    const limb = (r0: number, r1: number, m: THREE.Material) => new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, 1, 12).translate(0, 0.5, 0), m);
    const parts = { torso: new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.3, 4, 12), shirt), legs: [] as THREE.Object3D[] };
    parts.torso.scale.set(1.15, 1, 0.75); B.add(parts.torso); B.userData.torso = parts.torso;
    for (let i = 0; i < 2; i++) {
      const thigh = limb(0.075, 0.065, jeans), shin = limb(0.06, 0.05, jeans), foot = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 0.26), shoe);
      B.add(thigh, shin, foot); parts.legs.push(thigh, shin, foot);
    }
    B.userData.legs = parts.legs;
    for (let i = 0; i < 2; i++) {
      const upper = limb(0.045, 0.04, shirt), fore = limb(0.038, 0.034, shirt);
      const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.041, 10, 8), shirt);
      B.add(upper, fore, elbow); this.arms.push({ upper, fore, elbow });
    }
  }
  private seated = '';
  private bone(m: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3) {
    const d = b.clone().sub(a), L = d.length();
    m.position.copy(a); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.divideScalar(L || 1)); m.scale.set(1, L, 1);
  }
  /** place the torso and legs for this car (once per car), then bend the arms to reach the hands */
  private updateArms(car: THREE.Matrix4, inv: THREE.Matrix4, seatY: number) {
    const B = this.body; B.matrix.copy(car); B.matrixWorldNeedsUpdate = true;
    const spec = this.spec!, d = spec.driver, key = spec.id;
    const hip = new THREE.Vector3(d.x, seatY + 0.02, d.z - 0.05), sh = d.y - 0.14;
    if (this.seated !== key + seatY) {
      this.seated = key + seatY;
      const t = B.userData.torso as THREE.Mesh; t.position.set(d.x, (hip.y + sh) / 2, d.z - 0.12); t.rotation.x = -0.12; t.scale.y = Math.max(0.5, (sh - hip.y) / 0.6);
      const legs = B.userData.legs as THREE.Object3D[], big = d.y > 1.6;
      for (let i = 0; i < 2; i++) {
        const sx = d.x + (i ? -0.11 : 0.11);
        const h0 = new THREE.Vector3(sx, hip.y, hip.z + 0.05), knee = new THREE.Vector3(sx, hip.y + (big ? 0.02 : 0.12), hip.z + (big ? 0.42 : 0.46));
        const ankle = new THREE.Vector3(sx, hip.y - (big ? 0.4 : 0.3), knee.z + (big ? 0.1 : 0.22));
        this.bone(legs[i * 3], h0, knee); this.bone(legs[i * 3 + 1], knee, ankle);
        legs[i * 3 + 2].position.set(sx, ankle.y - 0.02, ankle.z + 0.07); legs[i * 3 + 2].rotation.x = -0.4;
      }
    }
    const L1 = 0.3, L2 = 0.29;
    this.hands.forEach((h, i) => {
      const a = this.arms[i], show = !!h.source; a.upper.visible = a.fore.visible = a.elbow.visible = show; if (!show) return;
      // shoulder in the car frame: +x is your left
      const S = new THREE.Vector3(d.x - h.side * 0.19, sh, d.z - 0.12);
      h.glove.updateMatrixWorld();
      const H = new THREE.Vector3(0.02 * h.side, 0.035, 0.07).applyMatrix4(h.glove.matrixWorld).applyMatrix4(inv);
      const v = H.clone().sub(S); let dist = v.length(); const dir = v.clone().divideScalar(dist || 1);
      dist = Math.min(dist, (L1 + L2) * 0.999);
      const Hc = S.clone().addScaledVector(dir, dist);
      // elbows hang down and a little out
      const pole = new THREE.Vector3(-h.side * 0.6, -1, -0.2); pole.addScaledVector(dir, -pole.dot(dir)).normalize();
      const x = (L1 * L1 - L2 * L2 + dist * dist) / (2 * dist), y = Math.sqrt(Math.max(0, L1 * L1 - x * x));
      const E = S.clone().addScaledVector(dir, x).addScaledVector(pole, y);
      this.bone(a.upper, S, E); this.bone(a.fore, E, Hc); a.elbow.position.copy(E);
    });
    B.updateMatrixWorld(true);
  }
  private spec: Spec | null = null;

  private moveKnob(tx: number, tz: number, spec: Spec, h: Hand) {
    const k = this.knob, n = spec.gears.length;
    tx = Math.max(-0.065, Math.min(0.065, tx)); tz = Math.max(-0.065, Math.min(0.065, tz));
    // which slots exist: column c forward is gear 2c+1, back is 2c+2; the last column forward is reverse
    const slot = (c: number, fwd: boolean) => (c === 3 ? (fwd ? -1 : null) : (fwd ? 2 * c + 1 : 2 * c + 2) <= n ? (fwd ? 2 * c + 1 : 2 * c + 2) : null);
    const near = COLS.findIndex(x => Math.abs(x - k.x) < 0.012);
    if (Math.abs(k.z) < 0.012) {
      k.x = tx;
      const c = COLS.findIndex(x => Math.abs(x - tx) < 0.014);
      if (c >= 0) { k.x = COLS[c]; const fwd = tz > 0; k.z = slot(c, fwd) != null ? tz : 0; }
      else k.z = 0;
    } else if (near >= 0) {
      const fwd = k.z > 0;
      k.z = fwd ? Math.max(0, tz) : Math.min(0, tz);
    }
    const c = COLS.findIndex(x => Math.abs(x - k.x) < 0.012);
    const g = c >= 0 && Math.abs(k.z) > 0.04 ? slot(c, k.z > 0) ?? 0 : 0;
    if (g !== this.gear) { this.gear = g; this.pulse(h, 0.7, 25); }
  }

  private pulse(h: Hand, strength: number, ms: number) {
    const a = (h.source?.gamepad as any)?.hapticActuators?.[0];
    try { a?.pulse?.(strength, ms); } catch { /* no rumble */ }
  }
  rumble(strength: number) { for (const h of this.hands) this.pulse(h, Math.min(1, strength), 60); }

  private drawScreen(dt: number, view: CarView, st: CarState, spec: Spec) {
    const d = view.cockpit.display; if (!d) return;
    d.visible = true;
    if (!this.screen) {
      const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 256;
      const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace;
      this.screen = { canvas, tex, t: 0 };
    }
    const S = this.screen; (d.material as THREE.MeshBasicMaterial).map = S.tex;
    S.t -= dt; this.flash.t -= dt; if (S.t > 0) return; S.t = 0.1;
    const g = S.canvas.getContext('2d')!, live = st as CarState & { rpm?: number; gear?: number; jets?: number[] };
    g.fillStyle = '#0d0f14'; g.fillRect(0, 0, 512, 256);
    g.fillStyle = '#ffb400'; g.font = 'bold 120px system-ui'; g.textAlign = 'left';
    g.fillText(String(Math.round(Math.abs(st.speed) * 3.6)), 24, 130);
    g.fillStyle = '#a5abb6'; g.font = 'bold 30px system-ui'; g.fillText('km/h', 28, 172);
    const gearTxt = this.auto ? (live.gear === -1 ? 'R' : `A${live.gear ?? ''}`) : this.gear === -1 ? 'R' : this.gear === 0 ? 'N' : String(this.gear);
    g.textAlign = 'right'; g.fillStyle = '#ffffff'; g.font = 'bold 110px system-ui'; g.fillText(gearTxt, 488, 130);
    const rpm = (live.rpm ?? 0) / spec.maxRpm;
    g.fillStyle = '#2b2f38'; g.fillRect(24, 190, 464, 16); g.fillStyle = rpm > 0.9 ? '#e63946' : '#4cc38a'; g.fillRect(24, 190, 464 * Math.min(1, rpm), 16);
    g.textAlign = 'left'; g.font = 'bold 26px system-ui'; g.fillStyle = st.health > 0.5 ? '#4cc38a' : '#e63946';
    g.fillText(`Engine ${Math.round(st.health * 100)}%${this.hand > 0.1 ? '  ·  HANDBRAKE' : ''}${live.jets && (live.jets[0] > 0.05) ? '  ·  FLYING' : ''}`, 24, 240);
    if (this.flash.t > 0) { g.fillStyle = 'rgba(230,57,70,0.92)'; g.fillRect(0, 0, 512, 52); g.fillStyle = '#fff'; g.textAlign = 'center'; let fs = 30; do { g.font = `bold ${fs}px system-ui`; fs -= 2; } while (fs > 14 && g.measureText(this.flash.text).width > 496); g.fillText(this.flash.text, 256, 36); }
    S.tex.needsUpdate = true;
  }
}
