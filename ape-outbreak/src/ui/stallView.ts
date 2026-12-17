import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import type { Game } from '../game';
import { DESK_H } from '../world/city';
import { GorillaView, FUR_COLORS, BLASTER_COLORS, DEFAULT_LOOK, Look } from '../render/gorilla';
import { COSMETICS, FREE, cosmetic } from '../meta/cosmetics';
import { Wallet, buy, equip } from '../meta/wallet';

type Tile = { id: string; x: number; z: number; w: number; d: number; color: number };
const TOP_H = 0.03;

function layout(): Tile[] {
  const tiles: Tile[] = [];
  const hats = COSMETICS.filter(c => c.kind === 'hat'), furs = COSMETICS.filter(c => c.kind === 'fur'), bl = COSMETICS.filter(c => c.kind === 'blaster');
  const row = (items: { id: string; color: number }[], z: number) =>
    items.forEach((it, i) => tiles.push({ id: it.id, x: (i - (items.length - 1) / 2) * 0.22, z, w: 0.19, d: 0.15, color: it.color }));
  row(hats.slice(0, 8).map(h => ({ id: h.id, color: h.level ? 0x6a1a1a : 0x8a5a2b })), 0.38);
  row(hats.slice(8).map(h => ({ id: h.id, color: h.level ? 0x6a1a1a : 0x8a5a2b })), 0.2);
  row(furs.map(f => ({ id: f.id, color: new THREE.Color(FUR_COLORS[f.id.slice(4)]).getHex() })), 0.02);
  row(bl.map(b => ({ id: b.id, color: new THREE.Color(BLASTER_COLORS[b.id.slice(8)].glow).getHex() })), -0.16);
  tiles.push({ id: 'BUY', x: 0.55, z: -0.36, w: 0.5, d: 0.15, color: 0x2f8a3a });
  tiles.push({ id: 'hat:none', x: -0.55, z: -0.36, w: 0.5, d: 0.15, color: 0x555a62 });
  return tiles;
}

/** the cosmetics stall: tiles you touch to try on, BUY to buy, a mannequin and a mirror */
export class StallView {
  group = new THREE.Group();
  tiles = layout();
  selected = 'hat:cap';
  onChange: (() => void) | null = null;
  private caps: THREE.InstancedMesh;
  private cool = new Map<string, number>();
  private inside: [number, number] = [-1, -1];
  private mannequin: GorillaView;
  private sign: { ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture };
  private mirror: Reflector;
  private tip = new THREE.Vector3();

  constructor(private game: Game, private wallet: () => Wallet, private signedIn: () => boolean) {
    const at = game.city.stall, top = at.y + DESK_H;
    this.group.position.set(at.x, top, at.z);
    const counter = new THREE.Mesh(new THREE.BoxGeometry(2.03, DESK_H + 0.01, 1.03), new THREE.MeshStandardMaterial({ color: 0x7a4a2a, roughness: 0.8 }));
    counter.position.y = -(DESK_H + 0.01) / 2;
    this.group.add(counter);
    // awning
    const awn = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.06, 1.4), new THREE.MeshStandardMaterial({ color: 0xc8452f, roughness: 0.9 }));
    awn.position.set(0, 1.75, -0.2);
    this.group.add(awn);
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.07, 1.8, 0.07), new THREE.MeshStandardMaterial({ color: 0x3a2a20 }));
      post.position.set(s * 1.1, 0.85, -0.75);
      this.group.add(post);
    }
    this.caps = new THREE.InstancedMesh(new THREE.BoxGeometry(1, TOP_H, 1), new THREE.MeshStandardMaterial({ roughness: 0.5 }), this.tiles.length);
    this.group.add(this.caps);
    const lc = document.createElement('canvas');
    lc.width = 2048; lc.height = 1024;
    const g = lc.getContext('2d')!;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const t of this.tiles) {
      const c = cosmetic(t.id);
      const label = t.id === 'BUY' ? 'BUY / WEAR' : t.id === 'hat:none' ? 'NO HAT' : c!.name.replace(' blasters', '').replace(' fur', '');
      g.font = 'bold 34px system-ui, sans-serif';
      g.fillStyle = '#000a'; g.fillText(label, (t.x + 1) / 2 * 2048 + 2, (t.z + 0.5) * 1024 - 12 + 2);
      g.fillStyle = '#fff'; g.fillText(label, (t.x + 1) / 2 * 2048, (t.z + 0.5) * 1024 - 12);
      if (c && c.level) { g.font = 'bold 26px system-ui'; g.fillStyle = '#ff8a6a'; g.fillText('LEVEL ' + c.level, (t.x + 1) / 2 * 2048, (t.z + 0.5) * 1024 + 26); }
      else if (c && c.price) { g.font = 'bold 30px system-ui'; g.fillStyle = '#ffd84a'; g.fillText('🪙' + c.price, (t.x + 1) / 2 * 2048, (t.z + 0.5) * 1024 + 26); }
    }
    const labels = new THREE.Mesh(new THREE.PlaneGeometry(2, 1), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(lc), transparent: true, depthWrite: false }));
    labels.rotation.x = -Math.PI / 2;
    labels.position.y = TOP_H + 0.002;
    this.group.add(labels);
    // mannequin behind the counter, trying on the selected item
    this.mannequin = new GorillaView({ ...DEFAULT_LOOK });
    const mh = new THREE.Vector3(0, 0.75, -0.85);
    this.group.add(this.mannequin.group);
    this.mannequin.setPose(mh, new THREE.Quaternion(), new THREE.Vector3(-0.35, 0.15, -0.6), new THREE.Vector3(0.35, 0.15, -0.6), -DESK_H);
    // price sign
    const sc = document.createElement('canvas'); sc.width = 512; sc.height = 192;
    this.sign = { ctx: sc.getContext('2d')!, tex: new THREE.CanvasTexture(sc) };
    this.sign.tex.colorSpace = THREE.SRGBColorSpace;
    const signMesh = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.45), new THREE.MeshBasicMaterial({ map: this.sign.tex, toneMapped: false }));
    signMesh.position.set(0, 1.25, -0.88);
    this.group.add(signMesh);
    // mirror beside the stall, facing the player's side
    this.mirror = new Reflector(new THREE.PlaneGeometry(1.4, 2.2), { textureWidth: 384, textureHeight: 512, color: 0xb8c0c8 });
    this.mirror.position.set(1.9, 0.55, 0.3);
    this.mirror.rotation.y = -Math.PI / 5;
    this.group.add(this.mirror);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.55, 2.35, 0.06), new THREE.MeshStandardMaterial({ color: 0x3a2a20 }));
    frame.position.set(0, 0, -0.04);
    this.mirror.add(frame);
    game.scene.add(this.group);
    game.on('tap', (ndc: THREE.Vector2) => this.tap(ndc));
    game.onFrame(dt => this.update(dt));
    this.refresh();
  }

  tileWorld(id: string): THREE.Vector3 {
    const t = this.tiles.find(q => q.id === id)!;
    return this.group.localToWorld(new THREE.Vector3(t.x, TOP_H, t.z));
  }

  /** a tile was touched: items are tried on, BUY buys or wears the tried-on item */
  press(id: string, hand = -1) {
    if ((this.cool.get(id) || 0) > 0) return;
    this.cool.set(id, 0.3);
    if (hand >= 0) this.game.vr?.buzz(hand, 0.5, 20);
    this.game.emit('key', id);
    const w = this.wallet();
    if (id === 'BUY') {
      const sel = this.selected;
      if (w.owned.includes(sel) || FREE.includes(sel)) equip(w, sel);
      else if (buy(w, sel)) { equip(w, sel); this.game.emit('bought', sel); }
      else this.game.emit('broke', sel);
    } else {
      this.selected = id;
      if (w.owned.includes(id) || FREE.includes(id)) equip(w, id);
    }
    this.refresh();
    this.onChange?.();
  }

  private tap(ndc: THREE.Vector2) {
    if (this.game.head.distanceTo(this.group.position) > 4) return;
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.game.camera);
    const hit = ray.intersectObject(this.caps, false)[0];
    if (hit && hit.instanceId !== undefined) this.press(this.tiles[hit.instanceId].id);
  }

  refresh() {
    const w = this.wallet();
    const m = new THREE.Matrix4(), c = new THREE.Color();
    this.tiles.forEach((t, i) => {
      const sel = t.id === this.selected;
      m.makeScale(t.w, sel ? 2 : 1, t.d).setPosition(t.x, TOP_H / 2, t.z);
      this.caps.setMatrixAt(i, m);
      c.set(t.color);
      if (t.id !== 'BUY' && !FREE.includes(t.id) && !w.owned.includes(t.id)) c.multiplyScalar(0.55);
      this.caps.setColorAt(i, c);
    });
    this.caps.instanceMatrix.needsUpdate = true;
    if (this.caps.instanceColor) this.caps.instanceColor.needsUpdate = true;
    const [kind, v] = this.selected.split(':');
    const look: Look = { ...w.look, [kind]: v } as Look;
    this.mannequin.setLook(look);
    const it = cosmetic(this.selected);
    const g = this.sign.ctx;
    g.fillStyle = '#1b1410'; g.fillRect(0, 0, 512, 192);
    g.fillStyle = '#ffe7c4'; g.font = 'bold 44px system-ui'; g.textAlign = 'center';
    g.fillText(it ? it.name : 'No hat', 256, 70);
    const owned = w.owned.includes(this.selected) || FREE.includes(this.selected);
    g.font = 'bold 40px system-ui';
    g.fillStyle = owned ? '#7dff6a' : it?.level ? '#ff8a6a' : w.coins >= (it?.price || 0) ? '#ffd84a' : '#ff7a6a';
    g.fillText(owned ? 'OWNED — touch BUY to wear' : it?.level ? 'CLEAR LEVEL ' + it.level + ' OF LIGHTS OUT' : '🪙 ' + it!.price + '  (you have ' + w.coins + ')', 256, 140);
    this.sign.tex.needsUpdate = true;
  }

  private update(dt: number) {
    for (const [k, v] of this.cool) this.cool.set(k, v - dt);
    // the mirror only renders when you're near it
    this.mirror.visible = this.game.head.distanceTo(this.group.position) < 6;
    if (this.game.vr) for (let h = 0; h < 2; h++) {
      this.tip.copy(this.game.aimDir[h]).multiplyScalar(0.06).add(this.game.hands[h]);
      this.group.worldToLocal(this.tip);
      let over = -1;
      if (this.tip.y < TOP_H + 0.1 && this.tip.y > -0.05)
        over = this.tiles.findIndex(t => Math.abs(this.tip.x - t.x) < t.w / 2 && Math.abs(this.tip.z - t.z) < t.d / 2);
      if (over >= 0 && over !== this.inside[h]) this.press(this.tiles[over].id, h);
      this.inside[h] = over;
    }
  }
}
