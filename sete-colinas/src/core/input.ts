// Keyboard, mouse and gamepad folded into one set of actions.
export class Input {
  private down = new Set<string>();
  private pressed = new Set<string>();
  mouseDX = 0; mouseDY = 0; wheel = 0;
  mouseDown = false; mouseClicked = false; rightDown = false;
  locked = false;
  lastDevice: "kb" | "pad" = "kb";
  pad: Gamepad | null = null;
  private padPrev: boolean[] = [];
  private padPressed = new Set<number>();
  lookSens = 1;
  padLookSens = 1;
  canvas: HTMLElement;
  onUnlock: (() => void) | null = null;
  /** on-screen touch controls: a virtual pad (axes 0-3, buttons by standard index) */
  touchAxes = [0, 0, 0, 0];
  touchBtn: boolean[] = new Array(17).fill(false);
  private touchPrev: boolean[] = new Array(17).fill(false);
  touch = false;

  constructor(canvas: HTMLElement) {
    this.canvas = canvas;
    window.addEventListener("keydown", (e) => {
      if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Tab", "F3", "F1"].includes(e.code)) e.preventDefault();
      if (!e.repeat) this.pressed.add(e.code);
      this.down.add(e.code);
      this.lastDevice = "kb";
    });
    window.addEventListener("keyup", (e) => this.down.delete(e.code));
    window.addEventListener("blur", () => this.down.clear());
    window.addEventListener("mousemove", (e) => {
      if (!this.locked) return;
      this.mouseDX += e.movementX; this.mouseDY += e.movementY;
    });
    window.addEventListener("wheel", (e) => { this.wheel += Math.sign(e.deltaY); }, { passive: true });
    canvas.addEventListener("mousedown", (e) => {
      this.lastDevice = "kb";
      if (e.button === 0) { this.mouseDown = true; this.mouseClicked = true; }
      if (e.button === 2) this.rightDown = true;
    });
    canvas.addEventListener("contextmenu", (e) => e.preventDefault());
    window.addEventListener("mouseup", (e) => { if (e.button === 0) this.mouseDown = false; if (e.button === 2) this.rightDown = false; });
    document.addEventListener("pointerlockchange", () => {
      const was = this.locked;
      this.locked = document.pointerLockElement === canvas;
      if (was && !this.locked) this.onUnlock?.();
    });
  }

  async lock() {
    if (this.touch) { this.locked = true; return; }
    if (this.locked) return;
    try { await (this.canvas as any).requestPointerLock?.(); } catch { /* user gesture missing or refused */ }
  }

  /** Call once per frame before reading actions. */
  poll() {
    this.pad = null;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) if (p && p.mapping === "standard") { this.pad = p; break; }
    this.padPressed.clear();
    for (let i = 0; i < 17; i++) { if (this.touchBtn[i] && !this.touchPrev[i]) this.padPressed.add(i); this.touchPrev[i] = this.touchBtn[i]; }
    if (this.pad) {
      this.pad.buttons.forEach((b, i) => {
        if (b.pressed && !this.padPrev[i]) { this.padPressed.add(i); this.lastDevice = "pad"; }
        this.padPrev[i] = b.pressed;
      });
      if (Math.hypot(this.pad.axes[0], this.pad.axes[1]) > 0.5 || Math.hypot(this.pad.axes[2], this.pad.axes[3]) > 0.5) this.lastDevice = "pad";
    }
    const f = this.trig(7) > 0.4; this.padFireHit = f && !this.padFirePrev; this.padFirePrev = f;
  }

  /** press a key for one frame (touch buttons for keyboard-only actions) */
  tapKey(code: string) { this.pressed.add(code); }
  holdKey(code: string, on: boolean) { if (on) { this.down.add(code); this.pressed.add(code); } else this.down.delete(code); }
  /** the one button of the little games (fishing, singing, dancing): Space, the mouse, the pad's A or the jump button */
  get act() { return this.down.has("Space") || this.mouseDown || !!this.pad?.buttons[0]?.pressed || this.touchBtn[0]; }
  /** Call at end of frame. */
  endFrame() { this.pressed.clear(); this.mouseDX = 0; this.mouseDY = 0; this.wheel = 0; this.mouseClicked = false; }
  clearHeld() { this.down.clear(); }

  key(c: string) { return this.down.has(c); }
  hit(c: string) { return this.pressed.has(c); }
  btn(i: number) { return !!this.pad?.buttons[i]?.pressed || this.touchBtn[i]; }
  btnHit(i: number) { return this.padPressed.has(i); }
  trig(i: number) { return Math.max(this.pad?.buttons[i]?.value ?? 0, this.touchBtn[i] ? 1 : 0); }

  private stick(ax: number, ay: number) {
    const tx = this.touchAxes[ax], ty = this.touchAxes[ay];
    if (tx || ty) return [tx, ty];
    if (!this.pad) return [0, 0];
    const x = this.pad.axes[ax] ?? 0, y = this.pad.axes[ay] ?? 0;
    const m = Math.hypot(x, y);
    if (m < 0.15) return [0, 0];
    const s = Math.min(1, (m - 0.15) / 0.85) / m;
    return [x * s, y * s];
  }
  get leftStick() { return this.stick(0, 1); }
  get rightStick() { return this.stick(2, 3); }

  // ---- actions ----
  /** -1..1 left/right */
  get steer() { return (this.key("KeyD") || this.key("ArrowRight") ? 1 : 0) - (this.key("KeyA") || this.key("ArrowLeft") ? 1 : 0) + this.leftStick[0]; }
  /** -1..1 forward/back (W = +1) */
  get forward() { return (this.key("KeyW") || this.key("ArrowUp") ? 1 : 0) - (this.key("KeyS") || this.key("ArrowDown") ? 1 : 0) - this.leftStick[1]; }
  get throttle() { return Math.max(this.key("KeyW") || this.key("ArrowUp") ? 1 : 0, this.trig(7), this.touch ? Math.min(1, -this.touchAxes[1] * 1.4) : 0); }
  get brake() { return Math.max(this.key("KeyS") || this.key("ArrowDown") ? 1 : 0, this.trig(6), this.touch ? Math.min(1, this.touchAxes[1] * 1.4) : 0); }
  get handbrake() { return this.key("Space") || this.btn(0); }
  get sprint() { return this.key("ShiftLeft") || this.key("ShiftRight") || this.btn(10) || this.btn(1); }
  get up() { return Math.max(this.key("ShiftLeft") || this.key("ShiftRight") ? 1 : 0, this.trig(7)); }
  get down_() { return Math.max(this.key("ControlLeft") || this.key("ControlRight") || this.key("KeyZ") ? 1 : 0, this.trig(6)); }
  get yaw() { return (this.key("KeyE") ? 1 : 0) - (this.key("KeyQ") ? 1 : 0) + (this.btn(5) ? 1 : 0) - (this.btn(4) ? 1 : 0); }
  get lean() { return (this.key("ShiftLeft") || this.key("ShiftRight") || this.btn(4) ? 1 : 0) - (this.key("ControlLeft") || this.key("KeyZ") ? 1 : 0); }
  get jumpHit() { return this.hit("Space") || this.btnHit(0); }
  get enterHit() { return this.hit("KeyF") || this.btnHit(3); }
  get horn() { return this.key("KeyH") || this.btn(11); }
  /** hold to aim (right mouse / left trigger) */
  get aimDown() { return this.rightDown || this.trig(6) > 0.4; }
  /** fire held (left mouse / right trigger) and fire pressed this frame */
  get fireDown() { return (this.locked && this.mouseDown) || this.trig(7) > 0.4; }
  private padFirePrev = false; padFireHit = false;
  get fireHit() { return (this.locked && this.mouseClicked) || this.padFireHit || this.btnHit(2); }
  get punchHit() { return (this.locked && this.mouseClicked) || this.btnHit(2); }
  get mapHit() { return this.hit("KeyM") || this.btnHit(8); }
  get pauseHit() { return this.hit("Escape") || this.hit("KeyP") || this.btnHit(9); }
  get radioHit() { return this.hit("KeyR") || this.btnHit(15); }
  get cameraHit() { return this.hit("KeyC"); }
  get debugHit() { return this.hit("F3"); }
  get anyHit() { return this.pressed.size > 0 || this.padPressed.size > 0 || this.mouseClicked; }
}
