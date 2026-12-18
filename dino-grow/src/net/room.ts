/*
  Family play: a grown-up taps "invite family" and sends the link (or the short code); whoever opens it
  appears in his world as their own animal. Up to 4 players. Each player sends where their animal is a few
  times a second; everyone draws the others. Tapping a friend's heart takes him to that friend.
  On Patch it uses Patch's rooms; everywhere else (db10.fun, Vercel) our own rooms in family.ts.
*/
import * as THREE from 'three';
import { Creature, type Motion } from '../render/creature';
import { BY_KEY } from '../data/tree';
import type { Game } from '../game/game';
import { sound } from '../audio';
import { lerpAngle } from '../game/wild';
import { FamilyRoom, newCode, goodCode } from './family';

interface State { k: string; x: number; y: number; z: number; r: number; s: number; m: Motion; roar?: number }
interface Friend { c: Creature; key: string; name: string; pos: THREE.Vector3; to: THREE.Vector3; yaw: number; toYaw: number; s: number; toS: number; m: Motion; tag: THREE.Sprite; roar: number }

const patch = () => (window as any).patch;
const onPatch = () => !!patch()?.rooms;
/** family play works anywhere a browser can talk to another one */
export const canPlayOnline = () => onPatch() || typeof RTCPeerConnection === 'function' || typeof WebSocket === 'function';

const NAME_KEY = 'dino-grow:name', ROOM_KEY = 'dino-grow:room';
export function myName(): string { try { return localStorage.getItem(NAME_KEY) || ''; } catch { return ''; } }
export function setMyName(n: string) { try { localStorage.setItem(NAME_KEY, n.trim().slice(0, 16)); } catch { /* private mode */ } }
const myId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

/** the address to send: db10.fun/dino when the game is shown inside db10.fun, else this page */
function shareBase(): string {
  try {
    if (window.top !== window && document.referrer) { const u = new URL(document.referrer); return u.origin + u.pathname; }
  } catch { /* not allowed to look */ }
  return location.origin + location.pathname;
}

export class Net {
  room: any = null;           // a Patch room
  fam: FamilyRoom | null = null;
  friends = new Map<string, Friend>();
  onChange: () => void = () => {};
  private sendT = 0;
  private roarT = 0;
  private id = myId();

  constructor(private game: Game) {
    game.tickers.push(dt => this.tick(dt));
    game.onRoar = () => { this.roarT = Date.now(); this.sendT = 0; };
  }

  /** join the room of the link he was opened from (or the one before a reload) */
  async autoJoin() {
    try {
      if (onPatch()) {
        const code = (await patch().getLaunch?.())?.room;
        if (code) this.use(await patch().rooms.join(code));
        return;
      }
      const q = new URLSearchParams(location.search).get('room');
      let code = q ? q.toUpperCase() : null;
      if (!code) try { code = sessionStorage.getItem(ROOM_KEY); } catch { /* none */ }
      if (code && goodCode(code)) this.joinCode(code);
    } catch (e) { console.warn('room', e); }
  }

  /** join a family room by its code */
  joinCode(code: string) {
    code = code.toUpperCase().trim();
    if (!goodCode(code)) return false;
    if (this.fam?.code === code) return true;
    this.leave();
    const f = this.fam = new FamilyRoom(code, { id: this.id, name: myName() || 'Друг' });
    try { sessionStorage.setItem(ROOM_KEY, code); } catch { /* private mode */ }
    f.onMsg = (m, id) => this.got(m as unknown as State, id, (m.n as string) || '');
    f.onJoin = () => { sound.say('friend'); this.sendT = 0; this.onChange(); };
    f.onLeave = id => { this.drop(id); this.onChange(); };
    this.onChange();
    return true;
  }

  /** make a room (if there isn't one) and share its invite; answers what to show the grown-up */
  async invite(): Promise<string> {
    if (onPatch()) {
      try {
        if (!this.room) this.use(await patch().rooms.create({ max: 4, keep: 30 }));
        const { link, copied } = await this.room.invite();
        return copied ? 'Ссылка скопирована! Отправьте её семье.' : link;
      } catch (e: any) { return 'Не получилось: ' + (e?.code ?? e); }
    }
    if (!this.fam) this.joinCode(newCode());
    const code = this.fam!.code, url = `${shareBase()}?room=${code}`;
    const text = `Поиграй со мной в «Расти, Дино!» 🦖 Код: ${code}`;
    try { if (navigator.share) { await navigator.share({ title: 'Расти, Дино!', text, url }); return `Отправлено! Код комнаты: ${code}`; } } catch { /* closed the share sheet: copy instead */ }
    try { await navigator.clipboard.writeText(`${text}\n${url}`); return `Ссылка скопирована! Код комнаты: ${code}`; } catch { /* no clipboard */ }
    return `Код комнаты: ${code} · ${url}`;
  }
  get code(): string | null { return this.room?.code ?? this.fam?.code ?? null; }
  get players() { return this.friends.size + 1; }

  leave() {
    try { this.room?.leave?.(); } catch { /* gone */ }
    this.fam?.leave(); this.fam = null; this.room = null;
    try { sessionStorage.removeItem(ROOM_KEY); } catch { /* private mode */ }
    for (const id of [...this.friends.keys()]) this.drop(id);
    this.onChange();
  }

  private use(room: any) {
    this.room = room;
    room.on('message', (m: State, from: string) => this.got(m, from, room.players?.find((p: any) => p.id === from)?.name ?? ''));
    room.on('join', () => { sound.say('friend'); this.sendT = 0; this.onChange(); });
    room.on('leave', (pl: any) => { this.drop(pl.id); this.onChange(); });
    room.on('close', (e: any) => {
      for (const id of [...this.friends.keys()]) this.drop(id);
      const code = room.code; this.room = null; this.onChange();
      if (e?.code === 'lost') setTimeout(() => patch()?.rooms?.join(code).then((r: any) => this.use(r)).catch(() => {}), 2000);
    });
    room.on('error', () => {});
    this.onChange();
  }

  private got(m: State, from: string, name: string) {
    if (!m || typeof m.k !== 'string' || !BY_KEY[m.k] || ![m.x, m.y, m.z, m.r, m.s].every(Number.isFinite)) return;
    let f = this.friends.get(from);
    if (f && f.key !== m.k) { f.c.dispose(); f.tag.removeFromParent(); this.friends.delete(from); f = undefined; }
    if (!f) {
      const c = new Creature(BY_KEY[m.k], { shadows: false });
      const tag = nameTag(name); this.game.scene.add(c.obj, tag);
      f = { c, key: m.k, name, pos: new THREE.Vector3(m.x, m.y, m.z), to: new THREE.Vector3(), yaw: m.r, toYaw: m.r, s: m.s, toS: m.s, m: 'idle', tag, roar: m.roar ?? 0 };
      this.friends.set(from, f);
      this.onChange();
    }
    f.to.set(m.x, m.y, m.z); f.toYaw = m.r; f.toS = Math.max(0.01, m.s); f.m = m.m;
    if (m.roar && m.roar !== f.roar) {
      f.roar = m.roar; f.c.flash = 1;
      const d = f.pos.distanceTo(this.game.pos);
      if (d < 60 + f.s * 20) sound.call(BY_KEY[m.k].sound, f.s, Math.max(0.15, 1 - d / (60 + f.s * 20)));
    }
  }
  private drop(id: string) { const f = this.friends.get(id); if (f) { f.c.dispose(); f.tag.removeFromParent(); this.friends.delete(id); } }

  /** take him next to a friend */
  goTo(id: string) {
    const f = this.friends.get(id); if (!f) return;
    this.game.teleport(f.pos.x + f.s * 1.2 + this.game.size, f.pos.z + f.s * 0.5);
  }
  list() { return [...this.friends.entries()].map(([id, f]) => ({ id, name: f.name, key: f.key })); }

  private tick(dt: number) {
    for (const f of this.friends.values()) {
      // a big jump (teleport, new animal) snaps instead of sliding across the island
      if (f.pos.distanceTo(f.to) > 40 + f.s * 10) f.pos.copy(f.to);
      f.pos.lerp(f.to, Math.min(1, dt * 6)); f.yaw = lerpAngle(f.yaw, f.toYaw, Math.min(1, dt * 8)); f.s += (f.toS - f.s) * Math.min(1, dt * 3);
      f.c.obj.position.copy(f.pos); f.c.obj.rotation.y = f.yaw; f.c.obj.scale.setScalar(f.s);
      f.c.setMotion(f.m); f.c.update(dt);
      f.tag.position.copy(f.pos).setY(f.pos.y + f.s * 0.9 + 0.3); f.tag.scale.set(f.s * 1.6 + 0.6, (f.s * 1.6 + 0.6) / 4, 1);
    }
    if (!this.room && !this.fam) return;
    this.sendT -= dt;
    if (this.sendT <= 0) {
      this.sendT = 0.125;
      const g = this.game;
      const st: State = { k: g.animal.key, x: +g.pos.x.toFixed(2), y: +g.pos.y.toFixed(3), z: +g.pos.z.toFixed(2), r: +g.yaw.toFixed(2), s: +g.size.toFixed(4), m: g.motion, roar: this.roarT };
      try { if (this.fam) this.fam.send(st as any); else this.room.send(st); } catch { /* too fast: next time */ }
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
