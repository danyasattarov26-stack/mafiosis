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
    addEventListener('keydown', e => { if (!this.enabled) return; if (!e.repeat) { const a = ({ KeyQ: 'zip', KeyZ: 'undo', KeyE: 'ride', KeyM: 'menu', Tab: 'menu', KeyT: 'toys' } as any)[e.code]; if (a) { this.acts.push(a); e.preventDefault(); } } this.keys.add(e.code); if (e.code === 'Space') e.preventDefault(); });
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

  private btns = new Map<string, HTMLButtonElement>();
  private icon(d: string) { return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`; }
  /** thumb buttons; a thumb that slides off one keeps looking around, so you can aim while you hold it */
  private buildTouchUI() {
    const pad = document.createElement('div'); pad.id = 'pad'; this.ui.appendChild(pad);
    const btn = (id: string, label: string, icon: string, down: () => void, up: () => void = () => {}) => {
      const b = document.createElement('button'); b.id = 'b-' + id; b.className = 'tb'; b.innerHTML = this.icon(icon) + '<span></span>'; b.lastElementChild!.textContent = label;
      let finger = -1; const p = new THREE.Vector2();
      b.addEventListener('touchstart', e => { e.preventDefault(); if (finger >= 0) return; const t = e.changedTouches[0]; finger = t.identifier; p.set(t.clientX, t.clientY); b.classList.add('on'); down(); }, { passive: false });
      b.addEventListener('touchmove', e => { e.preventDefault(); for (const t of Array.from(e.changedTouches)) if (t.identifier === finger) { this.look(t.clientX - p.x, t.clientY - p.y); p.set(t.clientX, t.clientY); } }, { passive: false });
      const end = (e: TouchEvent) => { e.preventDefault(); for (const t of Array.from(e.changedTouches)) if (t.identifier === finger) { finger = -1; b.classList.remove('on'); up(); } };
      b.addEventListener('touchend', end, { passive: false }); b.addEventListener('touchcancel', end);
      pad.appendChild(b); this.btns.set(id, b);
    };
    btn('grapple', 'Grapple', 'M12 3v11M12 14a5 5 0 0 1-5-5M12 14a5 5 0 0 0 5-5M12 14v7M4.5 11 7 8.5l2.5 2.5M14.5 11 17 8.5l2.5 2.5', () => { this.fire = true; }, () => { this.fire = false; });
    btn('jump', 'Jump', 'M12 20V5M6 11l6-6 6 6', () => { this.inp.jump = true; }, () => { this.inp.jump = false; });
    btn('zip', 'Zip line', 'M3 5l18 7M9 7.5v5M6.5 12.5h5v6h-5z', () => { this.acts.push('zip'); });
    btn('undo', 'Undo', 'M8 5 4 9l4 4M4 9h10a5.5 5.5 0 0 1 0 11h-3', () => { this.acts.push('undo'); });
    btn('ride', 'Ride', 'M4 12h15M13 6l6 6-6 6', () => { this.acts.push('ride'); });
    this.stickEl = document.createElement('div'); this.stickEl.id = 'stick'; this.knob = document.createElement('div'); this.stickEl.appendChild(this.knob); this.ui.appendChild(this.stickEl);
  }
  /** only show what can be used right now */
  hint(s: { /** what the action button does now, if anything */ act: string; holding: boolean; pending: boolean; mine: boolean; hidden: boolean }) {
    if (!this.btns.size) return;
    const set = (id: string, on: boolean, label?: string) => { const b = this.btns.get(id)!; b.classList.toggle('off', !on); if (label && b.lastElementChild!.textContent !== label) b.lastElementChild!.textContent = label; };
    document.getElementById('pad')!.classList.toggle('off', s.hidden);
    set('ride', !!s.act, s.act || undefined); set('grapple', true, s.holding ? 'Throw' : 'Grapple'); set('zip', true, s.pending ? 'End here' : 'Zip line'); set('undo', s.pending || s.mine, s.pending ? 'Cancel' : 'Undo');
  }
  private look(dx: number, dy: number) {
    const k = 0.0052 * Math.min(1.3, 600 / Math.max(innerWidth, innerHeight) + 0.35);
    this.inp.yaw -= dx * k; this.inp.pitch = Math.max(-1.45, Math.min(1.45, this.inp.pitch - dy * k));
  }

  private onTouch(e: TouchEvent, kind: 'start' | 'move' | 'end') {
    if (!this.enabled) return;
    e.preventDefault();
    for (const t of Array.from(e.changedTouches)) {
      const left = t.clientX < innerWidth * 0.4;
      if (kind === 'start') {
        if (left && this.stickId < 0) {
          this.stickId = t.identifier; this.stickO.set(t.clientX, t.clientY);
          if (this.stickEl) { this.stickEl.classList.add('on'); this.stickEl.style.left = t.clientX + 'px'; this.stickEl.style.top = t.clientY + 'px'; }
        } else if (this.lookId < 0) { this.lookId = t.identifier; this.lookP.set(t.clientX, t.clientY); this.lookMoved = 0; }
      } else if (kind === 'move') {
        if (t.identifier === this.stickId) {
          const dx = t.clientX - this.stickO.x, dy = t.clientY - this.stickO.y;
          const l = Math.min(1, Math.hypot(dx, dy) / 50), a = Math.atan2(dy, dx);
          this.inp.move.set(Math.cos(a) * l, -Math.sin(a) * l);
          if (this.knob) this.knob.style.transform = `translate(${Math.cos(a) * l * 42}px,${Math.sin(a) * l * 42}px)`;
        } else if (t.identifier === this.lookId) {
          const dx = t.clientX - this.lookP.x, dy = t.clientY - this.lookP.y;
          this.lookMoved += Math.abs(dx) + Math.abs(dy);
          this.look(dx, dy);
          this.lookP.set(t.clientX, t.clientY);
        }
      } else {
        if (t.identifier === this.stickId) { this.stickId = -1; this.inp.move.set(0, 0); if (this.stickEl) { this.stickEl.classList.remove('on'); this.stickEl.style.left = this.stickEl.style.top = ''; } if (this.knob) this.knob.style.transform = ''; }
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
    this.inp.grow = (k.has('BracketRight') || k.has('Equal') ? 1 : 0) - (k.has('BracketLeft') || k.has('Minus') ? 1 : 0);
    this.ptt = k.has('KeyV');
  }
}
