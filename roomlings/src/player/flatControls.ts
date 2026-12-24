import * as THREE from 'three';
import type { FlatInput } from './flat';

/** keyboard + mouse (pointer lock) on PC; thumbstick, swipe-look and buttons on phones */
export class FlatControls {
  inp: FlatInput = { move: new THREE.Vector2(), yaw: 0, pitch: 0, jump: false };
  fire = false;
  /** one-shot actions from keys and buttons: zip, undo, ride, menu */
  acts: string[] = [];
  ptt = false;
  touch: boolean;
  /** a tap or click that did not look around: screen position in -1..1 */
  taps: THREE.Vector2[] = [];
  private keys = new Set<string>();
  private stickId = -1; private stickO = new THREE.Vector2();
  private lookId = -1; private lookP = new THREE.Vector2(); private lookMoved = 0;
  private stickEl: HTMLDivElement | null = null; private knob: HTMLDivElement | null = null;
  enabled = true;

  constructor(private canvas: HTMLCanvasElement, private ui: HTMLElement) {
    this.touch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
    addEventListener('keydown', e => { if (!this.enabled) return; if (!e.repeat) { const a = ({ KeyQ: 'zip', KeyZ: 'undo', KeyE: 'ride', KeyM: 'menu', Tab: 'menu' } as any)[e.code]; if (a) { this.acts.push(a); e.preventDefault(); } } this.keys.add(e.code); if (e.code === 'Space') e.preventDefault(); });
    addEventListener('keyup', e => this.keys.delete(e.code));
    addEventListener('blur', () => { this.keys.clear(); this.fire = false; });
    canvas.addEventListener('mousedown', e => {
      if (!this.enabled || this.touch) return;
      if (document.pointerLockElement !== canvas) {
        canvas.requestPointerLock?.();
        const r = canvas.getBoundingClientRect();
        this.taps.push(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1));
        return;
      }
      if (e.button === 2) this.acts.push('zip');
      if (e.button === 0) { this.fire = true; this.taps.push(new THREE.Vector2(0, 0)); }
    });
    addEventListener('mouseup', e => { if (e.button === 0) this.fire = false; });
    addEventListener('mousemove', e => {
      if (document.pointerLockElement !== canvas) return;
      this.inp.yaw -= e.movementX * 0.0025;
      this.inp.pitch = Math.max(-1.45, Math.min(1.45, this.inp.pitch - e.movementY * 0.0025));
    });
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    if (this.touch) this.buildTouchUI();
    canvas.addEventListener('touchstart', e => this.onTouch(e, 'start'), { passive: false });
    canvas.addEventListener('touchmove', e => this.onTouch(e, 'move'), { passive: false });
    canvas.addEventListener('touchend', e => this.onTouch(e, 'end'), { passive: false });
    canvas.addEventListener('touchcancel', e => this.onTouch(e, 'end'), { passive: false });
  }

  private buildTouchUI() {
    const btn = (label: string, css: string, down: () => void, up: () => void) => {
      const b = document.createElement('div');
      b.textContent = label;
      b.style.cssText = `position:absolute;width:76px;height:76px;border-radius:50%;background:rgba(255,255,255,.16);border:2px solid rgba(255,255,255,.4);display:flex;align-items:center;justify-content:center;font:700 14px system-ui;color:#fff;touch-action:none;${css}`;
      b.addEventListener('touchstart', e => { e.preventDefault(); down(); });
      b.addEventListener('touchend', e => { e.preventDefault(); up(); });
      b.addEventListener('touchcancel', () => up());
      this.ui.appendChild(b);
      return b;
    };
    btn('JUMP', 'right:22px;bottom:30px;', () => { this.inp.jump = true; }, () => { this.inp.jump = false; });
    btn('ZIP', 'right:22px;bottom:118px;', () => { this.acts.push('zip'); }, () => {});
    btn('RIDE', 'right:22px;bottom:206px;', () => { this.acts.push('ride'); }, () => {});
    btn('GRAPPLE', 'right:112px;bottom:70px;width:92px;height:92px;background:rgba(255,150,40,.4);', () => { this.fire = true; }, () => { this.fire = false; });
    this.stickEl = document.createElement('div');
    this.stickEl.style.cssText = 'position:absolute;width:120px;height:120px;border-radius:50%;border:2px solid rgba(255,255,255,.35);background:rgba(255,255,255,.08);display:none;pointer-events:none';
    this.knob = document.createElement('div');
    this.knob.style.cssText = 'position:absolute;left:35px;top:35px;width:50px;height:50px;border-radius:50%;background:rgba(255,255,255,.5)';
    this.stickEl.appendChild(this.knob);
    this.ui.appendChild(this.stickEl);
  }

  private onTouch(e: TouchEvent, kind: 'start' | 'move' | 'end') {
    if (!this.enabled) return;
    e.preventDefault();
    for (const t of Array.from(e.changedTouches)) {
      const left = t.clientX < innerWidth * 0.4;
      if (kind === 'start') {
        if (left && this.stickId < 0) {
          this.stickId = t.identifier; this.stickO.set(t.clientX, t.clientY);
          if (this.stickEl) { this.stickEl.style.display = 'block'; this.stickEl.style.left = t.clientX - 60 + 'px'; this.stickEl.style.top = t.clientY - 60 + 'px'; }
        } else if (this.lookId < 0) { this.lookId = t.identifier; this.lookP.set(t.clientX, t.clientY); this.lookMoved = 0; }
      } else if (kind === 'move') {
        if (t.identifier === this.stickId) {
          const dx = t.clientX - this.stickO.x, dy = t.clientY - this.stickO.y;
          const l = Math.min(1, Math.hypot(dx, dy) / 50), a = Math.atan2(dy, dx);
          this.inp.move.set(Math.cos(a) * l, -Math.sin(a) * l);
          if (this.knob) { this.knob.style.left = 35 + Math.cos(a) * l * 40 + 'px'; this.knob.style.top = 35 + Math.sin(a) * l * 40 + 'px'; }
        } else if (t.identifier === this.lookId) {
          const dx = t.clientX - this.lookP.x, dy = t.clientY - this.lookP.y;
          this.lookMoved += Math.abs(dx) + Math.abs(dy);
          this.inp.yaw -= dx * 0.006;
          this.inp.pitch = Math.max(-1.45, Math.min(1.45, this.inp.pitch - dy * 0.006));
          this.lookP.set(t.clientX, t.clientY);
        }
      } else {
        if (t.identifier === this.stickId) { this.stickId = -1; this.inp.move.set(0, 0); if (this.stickEl) this.stickEl.style.display = 'none'; }
        if (t.identifier === this.lookId) {
          this.lookId = -1;
          if (this.lookMoved < 12) this.taps.push(new THREE.Vector2((t.clientX / innerWidth) * 2 - 1, -(t.clientY / innerHeight) * 2 + 1));
        }
      }
    }
  }

  update() {
    if (this.touch && this.stickId >= 0) return void (this.ptt = this.keys.has('KeyV'));
    const k = this.keys;
    const x = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const y = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    if (!this.touch || x || y) this.inp.move.set(x, y);
    if (!this.touch) this.inp.jump = k.has('Space');
    this.ptt = k.has('KeyV');
  }
}
