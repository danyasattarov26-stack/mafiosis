/*
  Family play through Patch rooms: a grown-up taps "invite family", Patch copies a link,
  and whoever opens it appears in his world as their own animal. Up to 4 players.
  Each player sends where their animal is a few times a second; everyone draws the others.
  Only works when the game runs on Patch; anywhere else he just plays alone.
*/
import * as THREE from 'three';
import { Creature, type Motion } from '../render/creature';
import { BY_KEY } from '../data/tree';
import type { Game } from '../game/game';
import { sound } from '../audio';
import { lerpAngle } from '../game/wild';

interface State { k: string; x: number; y: number; z: number; r: number; s: number; m: Motion }
interface Friend { c: Creature; key: string; pos: THREE.Vector3; to: THREE.Vector3; yaw: number; toYaw: number; s: number; toS: number; m: Motion; tag: THREE.Sprite }

const patch = () => (window as any).patch;
export const canPlayOnline = () => !!patch()?.rooms;

export class Net {
  room: any = null;
  friends = new Map<string, Friend>();
  onChange: () => void = () => {};
  private sendT = 0;

  constructor(private game: Game) {
    game.tickers.push(dt => this.tick(dt));
  }

  /** join the room of the link he was opened from (or the one before a reload) */
  async autoJoin() {
    try {
      const pt = patch(); if (!pt?.rooms) return;
      const code = (await pt.getLaunch?.())?.room;
      if (code) this.use(await pt.rooms.join(code));
    } catch (e) { console.warn('room', e); }
  }

  /** make a room (if there isn't one) and copy its invite link; answers what to show the grown-up */
  async invite(): Promise<string> {
    const pt = patch(); if (!pt?.rooms) return 'Семейная игра работает, когда игра открыта на Patch.';
    try {
      if (!this.room) this.use(await pt.rooms.create({ max: 4, keep: 30 }));
      const { link, copied } = await this.room.invite();
      return copied ? 'Ссылка скопирована! Отправьте её семье.' : link;
    } catch (e: any) { return 'Не получилось: ' + (e?.code ?? e); }
  }
  get code(): string | null { return this.room?.code ?? null; }

  private use(room: any) {
    this.room = room;
    room.on('message', (m: State, from: string) => this.got(m, from));
    room.on('join', () => { sound.say('friend'); this.sendT = 1; this.onChange(); });
    room.on('leave', (pl: any) => { this.drop(pl.id); this.onChange(); });
    room.on('close', (e: any) => {
      for (const id of [...this.friends.keys()]) this.drop(id);
      const code = room.code; this.room = null; this.onChange();
      if (e?.code === 'lost') setTimeout(() => patch()?.rooms?.join(code).then((r: any) => this.use(r)).catch(() => {}), 2000);
    });
    room.on('error', () => {});
    this.onChange();
  }

  private got(m: State, from: string) {
    if (!m || typeof m.k !== 'string' || !BY_KEY[m.k]) return;
    let f = this.friends.get(from);
    if (f && f.key !== m.k) { f.c.dispose(); f.tag.removeFromParent(); this.friends.delete(from); f = undefined; }
    if (!f) {
      const c = new Creature(BY_KEY[m.k], { shadows: false });
      const name = this.room?.players?.find((p: any) => p.id === from)?.name ?? '';
      const tag = nameTag(name); this.game.scene.add(c.obj, tag);
      f = { c, key: m.k, pos: new THREE.Vector3(m.x, m.y, m.z), to: new THREE.Vector3(), yaw: m.r, toYaw: m.r, s: m.s, toS: m.s, m: 'idle', tag };
      this.friends.set(from, f);
      this.onChange();
    }
    f.to.set(m.x, m.y, m.z); f.toYaw = m.r; f.toS = m.s; f.m = m.m;
  }
  private drop(id: string) { const f = this.friends.get(id); if (f) { f.c.dispose(); f.tag.removeFromParent(); this.friends.delete(id); } }

  private tick(dt: number) {
    for (const f of this.friends.values()) {
      f.pos.lerp(f.to, Math.min(1, dt * 8)); f.yaw = lerpAngle(f.yaw, f.toYaw, Math.min(1, dt * 8)); f.s += (f.toS - f.s) * Math.min(1, dt * 3);
      f.c.obj.position.copy(f.pos); f.c.obj.rotation.y = f.yaw; f.c.obj.scale.setScalar(f.s);
      f.c.setMotion(f.m); f.c.update(dt);
      f.tag.position.copy(f.pos).setY(f.pos.y + f.s * 0.9 + 0.3); f.tag.scale.set(f.s * 1.6 + 0.6, (f.s * 1.6 + 0.6) / 4, 1);
    }
    if (!this.room) return;
    this.sendT -= dt;
    if (this.sendT <= 0) {
      this.sendT = 0.125;
      const g = this.game;
      try { this.room.send({ k: g.animal.key, x: +g.pos.x.toFixed(2), y: +g.pos.y.toFixed(2), z: +g.pos.z.toFixed(2), r: +g.yaw.toFixed(2), s: +g.size.toFixed(3), m: g.motion } satisfies State); } catch { /* too fast: next time */ }
    }
  }
}

function nameTag(name: string) {
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64;
  const x = cv.getContext('2d')!;
  x.fillStyle = 'rgba(255,255,255,0.85)'; x.beginPath(); x.roundRect(4, 4, 248, 56, 28); x.fill();
  x.fillStyle = '#2d3a52'; x.font = 'bold 32px system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText('❤ ' + (name || 'Друг').slice(0, 12), 128, 34);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), depthTest: false, transparent: true }));
  s.renderOrder = 5; return s;
}
