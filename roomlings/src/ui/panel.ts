import * as THREE from 'three';

export interface Item { id: string; label: string; primary?: boolean }
export interface Page { title: string; lines: string[]; items: Item[] }
const W = 1024, PAD = 48;

/** a floating board with buttons, for the headset */
export class Panel {
  mesh: THREE.Mesh;
  hover = '';
  private c = document.createElement('canvas');
  private g: CanvasRenderingContext2D;
  private tex: THREE.CanvasTexture;
  private rects: { id: string; x: number; y: number; w: number; h: number }[] = [];
  private page: Page | null = null;
  private key = '';
  private ray = new THREE.Raycaster();
  constructor() {
    this.c.width = W; this.c.height = 1024;
    this.g = this.c.getContext('2d')!;
    this.tex = new THREE.CanvasTexture(this.c);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, side: THREE.DoubleSide, depthTest: false }));
    this.mesh.renderOrder = 50;
    this.mesh.visible = false;
  }
  get open() { return this.mesh.visible; }
  show(p: Page) { this.page = p; this.mesh.visible = true; this.draw(); }
  hide() { this.mesh.visible = false; this.hover = ''; }

  /** the button a ray points at, and how far away the board is */
  point(from: THREE.Vector3, dir: THREE.Vector3): { id: string; dist: number } | null {
    if (!this.open) return null;
    this.ray.set(from, dir);
    this.mesh.updateWorldMatrix(true, false);
    const h = this.ray.intersectObject(this.mesh)[0];
    if (!h?.uv) return null;
    const x = h.uv.x * W, y = (1 - h.uv.y) * 1024;
    const r = this.rects.find(r => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
    return { id: r ? r.id : '', dist: h.distance };
  }
  setHover(id: string) { if (id !== this.hover) { this.hover = id; this.draw(); } }

  private draw() {
    const p = this.page!, k = JSON.stringify(p) + this.hover;
    if (k === this.key) return;
    this.key = k;
    const g = this.g;
    g.clearRect(0, 0, W, 1024);
    g.fillStyle = 'rgba(38,30,52,.94)'; g.beginPath(); g.roundRect(0, 0, W, 1024, 56); g.fill();
    g.textAlign = 'left'; g.textBaseline = 'top';
    g.fillStyle = '#ffd27a'; g.font = '900 76px system-ui'; g.fillText(p.title, PAD, PAD);
    let y = PAD + 104;
    g.fillStyle = '#efe7f5'; g.font = '500 38px system-ui';
    for (const l of p.lines) {
      let cur = '';
      for (const w of l.split(' ')) { if (g.measureText(cur + w).width > W - PAD * 2) { g.fillText(cur.trim(), PAD, y); y += 48; cur = ''; } cur += w + ' '; }
      g.fillText(cur.trim(), PAD, y); y += 54;
    }
    this.rects = [];
    const n = p.items.length, cols = n > 4 ? 2 : 1, rows = Math.ceil(n / cols), gap = 22;
    const h = Math.min(120, (1024 - PAD - y - 10 - gap * (rows - 1)) / rows), w = (W - PAD * 2 - gap * (cols - 1)) / cols;
    let top = 1024 - PAD - rows * h - gap * (rows - 1);
    p.items.forEach((it, i) => {
      const x = PAD + (i % cols) * (w + gap), yy = top + Math.floor(i / cols) * (h + gap), hot = this.hover === it.id;
      g.fillStyle = it.primary ? (hot ? '#ffc65c' : '#ff9d4a') : hot ? '#8f7bb8' : '#5a4a78';
      g.beginPath(); g.roundRect(x, yy, w, h, 28); g.fill();
      g.fillStyle = it.primary ? '#2b1a10' : '#fff'; g.font = '800 42px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(it.label, x + w / 2, yy + h / 2 + 2, w - 24);
      this.rects.push({ id: it.id, x, y: yy, w, h });
    });
    this.tex.needsUpdate = true;
  }
}
