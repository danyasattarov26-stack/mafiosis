import * as THREE from 'three';

/** the big board on the spawn roof: wave, countdown, round over, survivors */
export class Billboard {
  group = new THREE.Group();
  lines: string[] = [];
  private canvas = document.createElement('canvas');
  private tex: THREE.CanvasTexture;
  private key = '';

  constructor(at: THREE.Vector3, faceTo: THREE.Vector3) {
    this.canvas.width = 1024; this.canvas.height = 512;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    const board = new THREE.Mesh(new THREE.PlaneGeometry(7, 3.5), new THREE.MeshBasicMaterial({ map: this.tex, fog: false }));
    board.position.y = 4.2;
    const back = new THREE.Mesh(new THREE.BoxGeometry(7.3, 3.8, 0.15), new THREE.MeshLambertMaterial({ color: '#2a2526' }));
    back.position.set(0, 4.2, -0.1);
    this.group.add(board, back);
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.2, 2.4, 0.2), new THREE.MeshLambertMaterial({ color: '#2a2526' }));
      post.position.set(s * 2.8, 1.2, -0.1);
      this.group.add(post);
    }
    this.group.position.copy(at);
    this.group.lookAt(faceTo.x, at.y, faceTo.z);
    this.set(['APE OUTBREAK']);
  }

  set(lines: string[]) {
    const key = lines.join('\n');
    if (key === this.key) return;
    this.key = key;
    this.lines = lines;
    const g = this.canvas.getContext('2d')!;
    const grd = g.createLinearGradient(0, 0, 0, 512);
    grd.addColorStop(0, '#1b1320'); grd.addColorStop(1, '#2b1a1a');
    g.fillStyle = grd; g.fillRect(0, 0, 1024, 512);
    g.strokeStyle = '#ff7a3a'; g.lineWidth = 10; g.strokeRect(10, 10, 1004, 492);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const sizes = [110, 64, 52, 46];
    let y = lines.length === 1 ? 256 : 120;
    lines.forEach((l, i) => {
      const s = sizes[Math.min(i, sizes.length - 1)];
      g.font = `900 ${s}px system-ui, sans-serif`;
      g.fillStyle = i === 0 ? '#ffe7c4' : '#e6c9b8';
      g.fillText(l, 512, y, 960);
      y += s * 1.25 + (i === 0 ? 20 : 0);
    });
    this.tex.needsUpdate = true;
  }
}
