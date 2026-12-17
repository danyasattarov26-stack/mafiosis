import * as THREE from 'three';
import type { Game } from '../game';
import { DESK_H } from '../world/city';
import type { Online } from '../net/online';
import type { Voice } from '../net/voice';
import { Terminal, keysFor, HUB_KEYS, LEVEL_KEYS, MODE_KEYS, TermAction, TermVariant } from './terminal';

type Key = { id: string; x: number; z: number; w: number; d: number; color: number };
const KEY_H = 0.03;
const PITCH = 0.15;

/** where every key sits on the desk top, in desk space (x across, z toward the player) */
function layout(variant: TermVariant): Key[] {
  const keys: Key[] = [];
  const row = (ids: string[], z: number, w: number, pitch: number, color: number) =>
    ids.forEach((id, i) => keys.push({ id, x: (i - (ids.length - 1) / 2) * pitch, z, w, d: 0.13, color }));
  row('0123456789'.split(''), 0.38, 0.13, PITCH, 0x3a3f48);
  row('ABCDEFGHIJKLM'.split(''), 0.22, 0.13, PITCH, 0x3a3f48);
  row('NOPQRSTUVWXYZ'.split(''), 0.06, 0.13, PITCH, 0x3a3f48);
  keys.push({ id: 'DEL', x: -0.55, z: -0.1, w: 0.5, d: 0.13, color: 0x9a3030 });
  keys.push({ id: 'ENTER', x: 0.55, z: -0.1, w: 0.5, d: 0.13, color: 0x2f8a3a });
  if (variant === 'city') {
    row(MODE_KEYS.filter(k => k !== 'HORROR'), -0.26, 0.24, 0.265, 0x2d5a9a);
    keys.push({ id: 'HORROR', x: 0, z: -0.1, w: 0.5, d: 0.13, color: 0x8a1a1a });
  } else {
    row(HUB_KEYS, -0.26, 0.32, 0.36, 0x6a2020);
    row(LEVEL_KEYS, -0.1, 0.13, 0.15, 0x6a5a20);
  }
  for (const k of keysFor(variant)) if (!keys.find(q => q.id === k)) throw new Error('key not laid out: ' + k);
  return keys;
}

/** the chunky rooftop computer: keys you press with a finger (VR) or a click/tap (flat) */
export class ComputerView {
  group = new THREE.Group();
  term: Terminal;
  keys: Key[];
  signedIn: () => string | null = () => null;
  onAction: ((a: TermAction) => void) | null = null;
  private caps: THREE.InstancedMesh;
  private sink: number[];
  private cool: number[];
  private inside: [number, number] = [-1, -1];
  private screenCtx: CanvasRenderingContext2D;
  private screenTex: THREE.CanvasTexture;
  private redrawT = 0;
  private lastScreen = '';
  private m = new THREE.Matrix4();
  private c = new THREE.Color();

  constructor(private game: Game, private online: Online, private voice: Voice, variant: TermVariant = 'city', at = game.city.computer) {
    this.term = new Terminal(variant);
    this.keys = layout(variant);
    const top = at.y + DESK_H;
    this.group.position.set(at.x, top, at.z);
    // desk and case
    const deskMat = new THREE.MeshStandardMaterial({ color: 0x6b6f78, roughness: 0.7, metalness: 0.2 });
    const desk = new THREE.Mesh(new THREE.BoxGeometry(2.03, DESK_H + 0.01, 1.03), deskMat);
    desk.position.y = -(DESK_H + 0.01) / 2;
    this.group.add(desk);
    const monitor = new THREE.Mesh(new THREE.BoxGeometry(1.95, 1.05, 0.14), new THREE.MeshStandardMaterial({ color: 0x2a2c31, roughness: 0.6 }));
    monitor.position.set(0, 0.62, -0.44);
    monitor.rotation.x = -0.12;
    this.group.add(monitor);
    // screen
    const sc = document.createElement('canvas');
    sc.width = 1024; sc.height = 512;
    this.screenCtx = sc.getContext('2d')!;
    this.screenTex = new THREE.CanvasTexture(sc);
    this.screenTex.colorSpace = THREE.SRGBColorSpace;
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.9), new THREE.MeshBasicMaterial({ map: this.screenTex, toneMapped: false }));
    screen.position.set(0, 0, 0.072);
    monitor.add(screen);
    // keys: one instanced mesh of caps, one plane of labels
    this.caps = new THREE.InstancedMesh(new THREE.BoxGeometry(1, KEY_H, 1), new THREE.MeshStandardMaterial({ roughness: 0.5 }), this.keys.length);
    this.sink = this.keys.map(() => 0);
    this.cool = this.keys.map(() => 0);
    this.keys.forEach((k, i) => this.caps.setColorAt(i, this.c.set(k.color)));
    this.group.add(this.caps);
    this.layoutCaps();
    const lc = document.createElement('canvas');
    lc.width = 2048; lc.height = 1024;
    const g = lc.getContext('2d')!;
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const k of this.keys) {
      g.font = `bold ${k.id.length > 1 ? 40 : 76}px system-ui, sans-serif`;
      g.fillText(k.id, (k.x + 1) / 2 * 2048, (k.z + 0.5) * 1024);
    }
    const lt = new THREE.CanvasTexture(lc);
    lt.anisotropy = 4;
    const labels = new THREE.Mesh(new THREE.PlaneGeometry(2, 1), new THREE.MeshBasicMaterial({ map: lt, transparent: true, depthWrite: false }));
    labels.rotation.x = -Math.PI / 2;
    labels.position.y = KEY_H + 0.002;
    this.group.add(labels);
    game.scene.add(this.group);
    game.on('tap', (ndc: THREE.Vector2) => this.tap(ndc));
    game.onFrame(dt => this.update(dt));
    this.drawScreen();
  }

  private layoutCaps() {
    this.keys.forEach((k, i) => {
      this.m.makeScale(k.w, 1, k.d).setPosition(k.x, KEY_H / 2 - this.sink[i], k.z);
      this.caps.setMatrixAt(i, this.m);
    });
    this.caps.instanceMatrix.needsUpdate = true;
    if (this.caps.instanceColor) this.caps.instanceColor.needsUpdate = true;
  }

  /** world centre of a key's top (for tests and aiming) */
  keyWorld(id: string): THREE.Vector3 {
    const k = this.keys.find(q => q.id === id)!;
    return this.group.localToWorld(new THREE.Vector3(k.x, KEY_H, k.z));
  }

  press(id: string, hand = -1) {
    const i = this.keys.findIndex(k => k.id === id);
    if (i < 0 || this.cool[i] > 0) return;
    this.cool[i] = 0.25;
    this.sink[i] = 0.018;
    this.caps.setColorAt(i, this.c.set(0xffd23a));
    this.layoutCaps();
    if (hand >= 0) this.game.vr?.buzz(hand, 0.6, 20);
    this.game.emit('key', id);
    const a = this.term.press(id);
    if (a) this.onAction?.(a);
    this.drawScreen();
  }

  private tap(ndc: THREE.Vector2) {
    if (this.game.head.distanceTo(this.group.position) > 4) return;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.game.camera);
    const hit = ray.intersectObject(this.caps, false)[0];
    if (hit && hit.instanceId !== undefined) this.press(this.keys[hit.instanceId].id);
  }

  private tip = new THREE.Vector3();
  private update(dt: number) {
    let changed = false;
    for (let i = 0; i < this.keys.length; i++) {
      if (this.cool[i] > 0) this.cool[i] -= dt;
      if (this.sink[i] > 0 && this.cool[i] <= 0.12) { this.sink[i] = 0; this.caps.setColorAt(i, this.c.set(this.keys[i].color)); changed = true; }
    }
    if (changed) this.layoutCaps();
    // VR: a fingertip (hand + 6 cm forward) that enters a key presses it
    if (this.game.vr) for (let h = 0; h < 2; h++) {
      this.tip.copy(this.game.aimDir[h]).multiplyScalar(0.06).add(this.game.hands[h]);
      this.group.worldToLocal(this.tip);
      let over = -1;
      if (this.tip.y < KEY_H + 0.1 && this.tip.y > -0.05)
        over = this.keys.findIndex(k => Math.abs(this.tip.x - k.x) < k.w / 2 && Math.abs(this.tip.z - k.z) < k.d / 2);
      if (over >= 0 && over !== this.inside[h]) this.press(this.keys[over].id, h);
      this.inside[h] = over;
    }
    this.redrawT -= dt;
    if (this.redrawT <= 0) { this.redrawT = 0.5; this.drawScreen(); }
  }

  private drawScreen() {
    const o = this.online;
    const room = o.kind === 'private' || o.kind === 'horror' ? 'CODE ' + o.code : o.kind === 'public' ? 'PUBLIC ' + (o.pubN + 1) : o.status.toUpperCase();
    const rem = [...o.remotes.values()];
    const muted = new Set(rem.filter(r => this.voice.muted.has(r.id)).map(r => r.name));
    const lines = this.term.screen({ room, players: [this.game.me.name, ...rem.map(r => r.name)], muted, signedIn: this.signedIn() });
    const key = lines.join('\n');
    if (key === this.lastScreen) return;
    this.lastScreen = key;
    const g = this.screenCtx;
    g.fillStyle = '#061a0c'; g.fillRect(0, 0, 1024, 512);
    g.fillStyle = '#56ff8a'; g.font = 'bold 34px ui-monospace, Menlo, monospace'; g.textBaseline = 'top';
    lines.forEach((l, i) => g.fillText(l, 24, 14 + i * 41));
    this.screenTex.needsUpdate = true;
  }
}

/** the computer's actions, wired to the game */
export function setupComputer(game: Game, online: Online, voice: Voice): ComputerView {
  const cv = new ComputerView(game, online, voice);
  try { const c = localStorage.getItem('ape:comfort'); if (c === '0') { game.vignette.enabled = false; cv.term.comfort = false; } } catch { /* private mode */ }
  try { const m = localStorage.getItem('ape:mic') as any; if (m === 'off' || m === 'ptt') { voice.setMic(m); cv.term.mic = m; } } catch { /* private mode */ }
  cv.onAction = a => {
    switch (a.k) {
      case 'join': online.joinCode(a.code).catch(() => { cv.term.note = 'COULD NOT JOIN'; }); break;
      case 'leave': online.leave(); break;
      case 'name':
        game.me.name = a.name;
        try { localStorage.setItem('ape:name', a.name); } catch { /* private mode */ }
        cv.term.note = 'NAME SET';
        break;
      case 'mic': voice.setMic(a.mode); try { localStorage.setItem('ape:mic', a.mode); } catch { /* */ } break;
      case 'comfort': if (game.mode === 'vr') game.vignette.enabled = a.on; try { localStorage.setItem('ape:comfort', a.on ? '1' : '0'); } catch { /* */ } break;
      case 'signin': cv.term.note = 'SIGNING IN…'; game.emit('signin', a); break;
      default: game.emit('term', a);
    }
  };
  (window as any).__computer = cv;
  return cv;
}
