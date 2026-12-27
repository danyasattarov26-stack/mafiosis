import * as THREE from 'three';

/** reads the headset and both controllers each frame; positions are local to the rig */
export class VRRig {
  headLocal = new THREE.Vector3(0, 1.6, 0);
  headQ = new THREE.Quaternion();
  handLocal: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(-0.25, 0.9, -0.2), new THREE.Vector3(0.25, 0.9, -0.2)];
  handQ: [THREE.Quaternion, THREE.Quaternion] = [new THREE.Quaternion(), new THREE.Quaternion()];
  /** where each controller points (its target ray), local to the rig: the grip is tilted along the handle */
  aimQ: [THREE.Quaternion, THREE.Quaternion] = [new THREE.Quaternion(), new THREE.Quaternion()];
  trigger: [boolean, boolean] = [false, false];
  ptt = false;
  /** right thumbstick x, for snap turning */
  turnX = 0;
  /** right thumbstick up (1) and down (-1), for growing and shrinking */
  growY = 0;
  /** left thumbstick: x right, y forward */
  walk = new THREE.Vector2();
  grip: [boolean, boolean] = [false, false];
  /** pressed this frame */
  hit = { trigger: [false, false], lower: [false, false], upper: [false, false], grip: [false, false] };
  private was: Record<string, boolean> = {};
  connected(side: number) { return !!this.sources[side]; }
  private grips: THREE.Group[] = [];
  private rays: THREE.Group[] = [];
  private sources: (XRInputSource | null)[] = [null, null];

  constructor(private renderer: THREE.WebGLRenderer, rig: THREE.Group, private camera: THREE.Camera) {
    for (let i = 0; i < 2; i++) {
      const grip = renderer.xr.getControllerGrip(i);
      const ctl = renderer.xr.getController(i);
      rig.add(grip, ctl);
      const idx = i;
      const onConnect = (e: any) => {
        const src: XRInputSource = e.data;
        const side = src.handedness === 'left' ? 0 : 1;
        this.sources[side] = src;
        this.grips[side] = grip;
        this.rays[side] = ctl;
        (grip as any).__side = side;
        void idx;
      };
      grip.addEventListener('connected', onConnect);
      grip.addEventListener('disconnected', () => { const s = (grip as any).__side; if (s !== undefined) this.sources[s] = null; });
    }
  }

  update() {
    this.headLocal.copy(this.camera.position);
    this.headQ.copy(this.camera.quaternion);
    this.ptt = false;
    this.turnX = this.growY = 0;
    this.walk.set(0, 0);
    for (let s = 0; s < 2; s++) {
      const grip = this.grips[s], src = this.sources[s];
      if (!grip || !src) { this.trigger[s] = this.grip[s] = false; this.edges(s, false, false, false); continue; }
      this.handLocal[s].copy(grip.position);
      this.handQ[s].copy(grip.quaternion);
      this.aimQ[s].copy((this.rays[s] || grip).quaternion);
      const gp = src.gamepad;
      if (gp) {
        this.trigger[s] = !!gp.buttons[0]?.pressed;
        this.grip[s] = !!gp.buttons[1]?.pressed;
        this.edges(s, this.trigger[s], !!gp.buttons[4]?.pressed, !!gp.buttons[5]?.pressed, this.grip[s]);
        if (s === 0 && gp.axes.length >= 4) { const x = gp.axes[2], y = -gp.axes[3]; if (Math.hypot(x, y) > 0.15) this.walk.set(x, y); }
        if (s === 1 && gp.axes.length >= 4) { this.turnX = gp.axes[2]; this.growY = -gp.axes[3]; }
      }
    }
  }

  private edges(s: number, t: boolean, lo: boolean, up: boolean, gr = false) {
    const f = (k: string, now: boolean) => { const e = now && !this.was[k + s]; this.was[k + s] = now; return e; };
    this.hit.trigger[s] = f('t', t); this.hit.lower[s] = f('l', lo); this.hit.upper[s] = f('u', up); this.hit.grip[s] = f('g', gr);
  }

  /** a short buzz on a controller */
  buzz(side: number, strength = 0.5, ms = 30) {
    const gp: any = this.sources[side]?.gamepad;
    gp?.hapticActuators?.[0]?.pulse?.(strength, ms);
    void this.renderer;
  }
}
