import * as THREE from 'three';
import type { RoomData } from '../room/data';
import { dirOf } from '../room/photo';
import { FocalFinder, paint, Shot } from './paint';
import { area, around, camPos, footprint, Furniture, hitFloor, hitUpright, hitWall, phonePose, Plan, planRoom, square, Thing } from './plan';

export const isPhone = () => { const u = navigator.userAgent; return !/OculusBrowser|Quest/.test(u) && (/iPhone|iPad|iPod|Android/.test(u) || (/Macintosh/.test(u) && navigator.maxTouchPoints > 1)); };
export const canScan = () => isPhone() && !!navigator.mediaDevices?.getUserMedia && 'DeviceOrientationEvent' in window;

type Step = 'corners' | 'ceiling' | 'things' | 'look';
const THINGS: [Thing, string][] = [['bed', 'Bed'], ['couch', 'Couch'], ['table', 'Table or desk'], ['cupboard', 'Cupboard or shelf'], ['other', 'Something else']];
const CELLS = (() => { const o: THREE.Vector3[] = []; for (let p = -60; p <= 60; p += 15) { const n = Math.round(24 * Math.cos((p * Math.PI) / 180)); for (let i = 0; i < n; i++) o.push(dirOf(i / n, p / 180 + 0.5)); } return o; })();
const DEG = 180 / Math.PI, MAX_SHOTS = 80;

/** scan a room with a phone that has no AR: turn on the spot, mark the corners, and let the camera colour it in */
export class Scanner {
  private el = document.createElement('div'); private video = document.createElement('video'); private cv = document.createElement('canvas');
  private stream: MediaStream | null = null; private raf = 0; private q = new THREE.Quaternion(); private past: { t: number; q: THREE.Quaternion }[] = [];
  private step: Step = 'corners'; private plan: Plan = { corners: [], height: 2.4, things: [] }; private marks: THREE.Vector2[] = [];
  private type: Thing | null = null; private pts: THREE.Vector2[] = []; private eye = 1.55;
  private shots: Shot[] = []; private seen = new Uint8Array(CELLS.length); private finder = new FocalFinder(); private grabT = 0; private busy = false; private over = false; private sensor = false;
  private grab = document.createElement('canvas'); private tiny = document.createElement('canvas');
  private done!: (r: RoomData | null) => void;

  constructor(private root: HTMLElement) { this.el.id = 'scan'; if (import.meta.env.DEV) (window as any).__scanner = this; }
  /** a dot nobody has looked at yet (for the tests) */
  get missing() { const i = this.seen.indexOf(0); return i < 0 ? null : CELLS[i].toArray(); }

  /** resolves with the finished room, or null if they backed out */
  run(): Promise<RoomData | null> {
    this.root.appendChild(this.el);
    const p = new Promise<RoomData | null>(r => { this.done = r; });
    this.intro();
    return p;
  }
  private finish(r: RoomData | null) { this.over = true; cancelAnimationFrame(this.raf); removeEventListener('deviceorientation', this.turn); this.stream?.getTracks().forEach(t => t.stop()); this.el.remove(); this.done(r); }

  private button(label: string, on: () => void, cls = '') { const b = document.createElement('button'); b.textContent = label; b.className = cls; b.onclick = on; return b; }
  private card(title: string, lines: string[], ...els: HTMLElement[]) {
    const d = document.createElement('div'); d.className = 'sheet';
    const h = document.createElement('h2'); h.textContent = title; d.appendChild(h);
    for (const l of lines) { const x = document.createElement('p'); x.textContent = l; d.appendChild(x); }
    d.append(...els); this.el.replaceChildren(d); return d;
  }

  private intro(msg = '') {
    let cm = 165; try { cm = Number(localStorage.getItem('roomlings:tall')) || 165; } catch { /* private mode */ }
    const row = document.createElement('div'); row.className = 'tall';
    const out = document.createElement('b'), show = () => { const i = Math.round(cm / 2.54); out.textContent = `${cm} cm (${Math.floor(i / 12)}\u2032${i % 12}\u2033)`; };
    const ch = (d: number) => () => { cm = Math.max(100, Math.min(210, cm + d)); show(); };
    const less = this.button('\u2212', ch(-5)), more = this.button('+', ch(5)); less.ariaLabel = 'Shorter'; more.ariaLabel = 'Taller';
    row.append(less, out, more); show();
    this.card('Scan your room', ['Stand in the middle of your room and hold your phone at eye level. Turn on the spot and don\u2019t walk around.', 'How tall are you? This sets the size of the room.', ...(msg ? [msg] : [])], row,
      this.button('Start', () => { try { localStorage.setItem('roomlings:tall', String(cm)); } catch { /* private mode */ } this.eye = (cm / 100) * 0.935; this.begin(); }, 'go'), this.button('Cancel', () => this.finish(null)));
  }

  private async begin() {
    try {
      // iPhones only show this question straight after a tap, so it comes first
      const D: any = DeviceOrientationEvent;
      if (D.requestPermission && (await D.requestPermission()) !== 'granted') return this.intro('Roomlings needs the motion sensors to measure your room. Close this page, open it again and choose Allow.');
      addEventListener('deviceorientation', this.turn);
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
    } catch (e: any) { console.warn(e?.name || e); removeEventListener('deviceorientation', this.turn); return this.intro('Roomlings needs the camera to see your room. Allow the camera for this site, then try again.'); }
    if (this.over) return void this.stream.getTracks().forEach(t => t.stop());
    const v = this.video; v.playsInline = true; v.muted = true; v.srcObject = this.stream; await v.play().catch(() => {});
    this.draw();
    const loop = () => { if (this.over) return; this.raf = requestAnimationFrame(loop); this.frame(); }; loop();
    setTimeout(() => { if (!this.sensor && !this.over) { cancelAnimationFrame(this.raf); this.stream?.getTracks().forEach(t => t.stop()); this.intro('This phone isn\u2019t sending which way it points, so it can\u2019t scan.'); } }, 3000);
  }
  private turn = (e: DeviceOrientationEvent) => {
    if (e.alpha === null || e.beta === null || e.gamma === null) return;
    this.sensor = true;
    phonePose(e.alpha, e.beta, e.gamma, screen.orientation?.angle ?? (window as any).orientation ?? 0, this.q);
    const t = performance.now(); this.past.push({ t, q: this.q.clone() }); while (this.past.length > 2 && t - this.past[0].t > 500) this.past.shift();
  };
  /** which way it pointed a moment ago: pictures arrive late, and a tap shakes the phone */
  private ago(ms: number) { const t = performance.now() - ms; let b = this.past[this.past.length - 1]; for (const p of this.past) if (Math.abs(p.t - t) < Math.abs(b.t - t)) b = p; return b ? b.q.clone() : this.q.clone(); }
  private speed() { const b = this.past[this.past.length - 1], a = b && this.past.find(p => b.t - p.t < 260); return a && b && b.t - a.t > 60 ? (a.q.angleTo(b.q) * DEG * 1000) / (b.t - a.t) : 0; }

  // ——— what to do now ———
  private get share() { let n = 0; for (const s of this.seen) n += s; return n / this.seen.length; }
  private words(): string {
    if (this.step === 'corners') return this.marks.length < 1 ? 'Point the ring at a corner of the floor, then press Mark' : this.marks.length < 3 ? 'Now the next corner. If something is in the way, guess where it is' : 'Mark every corner, then press Done';
    if (this.step === 'ceiling') return 'Point the ring at where a wall meets the ceiling';
    if (this.step === 'things') return !this.type ? 'What else is in your room? Add the big things' : this.pts.length === 0 ? 'Point at its front corner on the floor, on one side' : this.pts.length === 1 ? 'Now its other front corner on the floor' : 'Now point at its top edge';
    return 'Slowly look at every dot, up and down too';
  }
  private draw() {
    const top = document.createElement('div'); top.className = 'top';
    const say = document.createElement('p'); say.id = 'scansay'; say.setAttribute('role', 'status'); say.textContent = this.words(); top.append(this.button('Cancel', () => this.finish(null)), say);
    const side = document.createElement('div'); side.className = 'side';
    const mark = () => side.append(this.button('Mark', () => this.mark(), 'mark'));
    if (this.step === 'corners') { if (this.marks.length) side.append(this.button('Undo', () => { this.marks.pop(); this.draw(); })); if (this.marks.length > 2) side.append(this.button('Done', () => this.closeRoom(), 'go')); mark(); }
    if (this.step === 'ceiling') { side.append(this.button('Skip', () => this.next('things'))); mark(); }
    if (this.step === 'things') {
      if (this.type) { side.append(this.button('Undo', () => { if (this.pts.length) this.pts.pop(); else this.type = null; this.draw(); })); mark(); }
      else {
        const list = document.createElement('div'); list.className = 'things';
        for (const [t, l] of THINGS) list.append(this.button(l, () => { this.type = t; this.pts = []; this.draw(); }));
        if (this.plan.things.length) list.append(this.button('Undo last', () => { this.plan.things.pop(); this.draw(); }));
        list.append(this.button(this.plan.things.length ? 'Done' : 'Nothing else', () => this.next('look'), 'go')); side.append(list);
      }
    }
    if (this.step === 'look') side.append(this.button('Finish', () => this.build(), 'go'));
    this.el.replaceChildren(this.video, this.cv, top, side);
    if (this.video.paused) this.video.play().catch(() => {});
  }
  private tell(s: string) { const d = this.el.querySelector('#scansay'); if (d) d.textContent = s; }
  private next(s: Step) { this.step = s; this.type = null; this.pts = []; this.draw(); }

  private mark() {
    const q = this.ago(90), floor = hitFloor(q, this.eye);
    navigator.vibrate?.(20);
    if (this.step === 'ceiling') {
      const h = hitWall(q, this.eye, this.plan.corners);
      if (h === null || h < this.eye + 0.15 || h > 6) return this.tell('Point higher, at the top of the wall');
      this.plan.height = h; return this.next('things');
    }
    if (this.step === 'things' && this.pts.length === 2) {
      const h = hitUpright(q, this.eye, this.pts[0], this.pts[1]);
      if (h === null || h < 0.1) return this.tell('Point at the top edge, above the line you drew');
      this.plan.things.push({ type: this.type!, a: this.pts[0], b: this.pts[1], h: Math.min(h, this.plan.height) }); this.type = null; this.pts = []; return this.draw();
    }
    if (!floor) return this.tell('Point lower, at the floor');
    if (this.step === 'corners') {
      if (this.marks.length > 2 && floor.distanceTo(this.marks[0]) < 0.35) return this.closeRoom();
      if (this.marks.some(m => m.distanceTo(floor) < 0.2)) return this.tell('You already marked that corner');
      if (this.marks.length >= 16) return this.closeRoom();
      this.marks.push(floor);
    } else {
      if (this.pts.length === 1 && this.pts[0].distanceTo(floor) < 0.12) return this.tell('That\u2019s too close to the first corner');
      this.pts.push(floor);
    }
    this.draw();
  }
  private closeRoom() {
    const c = square(this.marks);
    if (area(c) < 1.5) return this.tell('That room is too small. Undo and mark the corners again');
    this.plan.corners = c; this.next('ceiling');
  }

  // ——— every frame ———
  private get focal() { return this.finder.focal ?? 0.83; }
  private frame() {
    const W = innerWidth, H = innerHeight, r = Math.min(2, devicePixelRatio), c = this.cv, v = this.video;
    if (c.width !== Math.round(W * r) || c.height !== Math.round(H * r)) { c.width = Math.round(W * r); c.height = Math.round(H * r); }
    this.capture();
    const g = c.getContext('2d')!; g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, W, H);
    const vw = v.videoWidth || W, vh = v.videoHeight || H, f = this.focal * Math.max(vw, vh) * Math.max(W / vw, H / vh);
    const q = this.ago(50), inv = q.clone().invert(), cam = camPos(q, this.eye), P = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).sub(cam).applyQuaternion(inv);
    const line = (a: THREE.Vector3, b: THREE.Vector3) => { a = a.clone(); b = b.clone(); const n = -0.05; if (a.z > n && b.z > n) return; if (a.z > n) a.lerp(b, (a.z - n) / (a.z - b.z)); else if (b.z > n) b.lerp(a, (b.z - n) / (b.z - a.z)); g.beginPath(); g.moveTo(W / 2 + (f * a.x) / -a.z, H / 2 - (f * a.y) / -a.z); g.lineTo(W / 2 + (f * b.x) / -b.z, H / 2 - (f * b.y) / -b.z); g.stroke(); };
    const dot = (a: THREE.Vector3, s: number) => { if (a.z > -0.05) return; g.beginPath(); g.arc(W / 2 + (f * a.x) / -a.z, H / 2 - (f * a.y) / -a.z, s, 0, 7); g.fill(); };
    g.lineCap = 'round'; g.shadowColor = '#0009'; g.shadowBlur = 4;
    const at = (p: THREE.Vector2, y = 0) => P(p.x, y, p.y), aim = hitFloor(q, this.eye);
    g.lineWidth = 4; g.strokeStyle = g.fillStyle = '#7fe8ff';
    if (this.step === 'corners') {
      const m = this.marks; for (let i = 0; i + 1 < m.length; i++) line(at(m[i]), at(m[i + 1]));
      for (const p of m) { dot(at(p), 8); line(at(p), at(p, 0.5)); }
      if (m.length && aim) { g.globalAlpha = 0.5; line(at(m[m.length - 1]), at(aim)); if (m.length > 2) line(at(aim), at(m[0])); g.globalAlpha = 1; }
    } else {
      const C = this.plan.corners, h = this.step === 'ceiling' ? Math.max(this.eye, Math.min(6, hitWall(q, this.eye, C) ?? 2.4)) : this.plan.height;
      g.globalAlpha = this.step === 'look' ? 0.45 : 0.9;
      C.forEach((p, i) => { const n = C[(i + 1) % C.length]; line(at(p), at(n)); line(at(p, h), at(n, h)); line(at(p), at(p, h)); });
      g.strokeStyle = '#ffb14a';
      for (const t of this.plan.things) { const k = footprint(t, C), a = k.a, b = a.clone().addScaledVector(k.u, k.len), c2 = b.clone().addScaledVector(k.w, k.depth), d = a.clone().addScaledVector(k.w, k.depth), R = [a, b, c2, d]; R.forEach((p, i) => { const n = R[(i + 1) % 4]; line(at(p), at(n)); line(at(p, t.h), at(n, t.h)); line(at(p), at(p, t.h)); }); }
      g.fillStyle = '#ffb14a'; g.globalAlpha = 1;
      if (this.type) {
        const p = this.pts; p.forEach(x => dot(at(x), 8));
        if (p.length === 1 && aim) line(at(p[0]), at(aim));
        if (p.length === 2) { const y = Math.max(0, hitUpright(q, this.eye, p[0], p[1]) ?? 0); line(at(p[0]), at(p[1])); line(at(p[0], y), at(p[1], y)); line(at(p[0]), at(p[0], y)); line(at(p[1]), at(p[1], y)); }
      }
    }
    if (this.step === 'look') {
      g.fillStyle = '#fff'; CELLS.forEach((d, i) => { if (!this.seen[i]) dot(d.clone().applyQuaternion(inv), 7); });
      const p = Math.round(this.share * 100); this.tell(p >= 97 ? 'All done! Press Finish' : this.speed() > 45 ? `Slower, please. ${p}% coloured` : `Slowly look at every dot, up and down too. ${p}% coloured`);
    } else {
      g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.arc(W / 2, H / 2, 17, 0, 7); g.stroke(); g.fillStyle = '#fff'; g.beginPath(); g.arc(W / 2, H / 2, 3, 0, 7); g.fill();
    }
  }

  /** quietly keep a picture whenever the phone is steady and facing somewhere new */
  private capture() {
    const v = this.video, now = performance.now();
    if (this.busy || now - this.grabT < 130 || !v.videoWidth || v.videoWidth > v.videoHeight !== innerWidth > innerHeight || !this.past.length) return;
    this.grabT = now;
    if (this.speed() > 22) return;
    const q = this.ago(50), long = Math.max(v.videoWidth, v.videoHeight), k = 96 / long, tw = Math.round(v.videoWidth * k), th = Math.round(v.videoHeight * k);
    if (this.finder.pairs < 40 && (this.step === 'things' || this.step === 'look')) {
      this.tiny.width = tw; this.tiny.height = th; const g = this.tiny.getContext('2d', { willReadFrequently: true })!; g.drawImage(v, 0, 0, tw, th);
      this.finder.add(g.getImageData(0, 0, tw, th).data, tw, th, q, this.plan, this.eye);
    }
    if (this.shots.length >= MAX_SHOTS) return;
    const inv = q.clone().invert(), fx = (this.focal * long * 2) / v.videoWidth, fy = (this.focal * long * 2) / v.videoHeight, d = new THREE.Vector3(), fresh: number[] = [];
    let inView = 0, aimed = false;
    CELLS.forEach((c, i) => { d.copy(c).applyQuaternion(inv); if (d.z > -0.1 || Math.abs((fx * d.x) / -d.z) > 0.8 || Math.abs((fy * d.y) / -d.z) > 0.8) return; inView++; if (!this.seen[i]) { fresh.push(i); aimed = aimed || (Math.abs((fx * d.x) / -d.z) < 0.4 && Math.abs((fy * d.y) / -d.z) < 0.4); } });
    if (!fresh.length || (fresh.length < inView * 0.3 && !aimed)) return;
    this.busy = true;
    const s = Math.min(1, 1120 / long); this.grab.width = Math.round(v.videoWidth * s); this.grab.height = Math.round(v.videoHeight * s);
    this.grab.getContext('2d')!.drawImage(v, 0, 0, this.grab.width, this.grab.height);
    this.grab.toBlob(b => { this.busy = false; if (b) { this.shots.push({ jpg: b, q }); for (const i of fresh) this.seen[i] = 1; } }, 'image/jpeg', 0.85);
  }

  private async build() {
    this.over = true; cancelAnimationFrame(this.raf); this.stream?.getTracks().forEach(t => t.stop());
    const d = this.card('Building your room\u2026', ['This takes a few seconds.']), p = d.querySelector('p')!;
    await new Promise(f => setTimeout(f, 60));
    try {
      const room = planRoom({ ...this.plan, corners: around(this.plan.corners) });
      try { room.photo = (await paint(room, this.shots, this.focal, this.eye, k => { p.textContent = `Colouring it in: ${Math.round(k * 100)}%`; })) || undefined; } catch (e) { console.warn('no colours', e); }
      if (import.meta.env.DEV) (window as any).__scan = { plan: this.plan, focal: this.focal, shots: this.shots.length };
      this.finish(room);
    } catch (e) { console.error(e); this.card('That didn\u2019t work', ['The room couldn\u2019t be built from those marks. Please scan it again.'], this.button('OK', () => this.finish(null), 'go')); }
  }
}
