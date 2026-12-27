import * as THREE from 'three';
import { sound } from '../audio';
import type { Game, Source } from '../game';
import { Avatar } from '../render/avatar';
import { Rope } from '../render/lines';
import { fromB64, pack, toB64, unpack } from '../room/data';
import { readThings } from '../room/fit';
import { goodPhoto, MAX_JPG } from '../room/photo';
import { BIG, SMALL } from '../sim/scale';
import type { Zip } from '../sim/zip';
import { Blob } from '../render/blob';
import { ALL, ToyInfo, TOYS, ToyState } from '../toys/toys';
import { Room, roomName } from './room';
import { Voice } from './voice';

const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', RATE = 1 / 15;
export const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), b => ABC[b % 32]).join('');
export const cleanCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);

const r3 = (v: THREE.Vector3) => [+v.x.toFixed(4), +v.y.toFixed(4), +v.z.toFixed(4)];
const okSize = (s: any, max = BIG) => typeof s === 'number' && s >= SMALL * 0.99 && s <= max * 1.01, ID = /^[a-z0-9]{1,12}$/, zipOut = (z: Zip) => ({ id: z.id, a: r3(z.a), b: r3(z.b), hue: z.hue, k: z.k || 1 });
/** a list of n sane numbers, or null: everything here comes from other players */
export function nums(a: any, n: number, max = 2000): number[] | null { return Array.isArray(a) && a.length === n && a.every(x => typeof x === 'number' && Number.isFinite(x) && Math.abs(x) < max) ? a : null; }
export function readZip(d: any): Zip | null {
  const a = nums(d?.a, 3), b = nums(d?.b, 3);
  if (!a || !b || typeof d.id !== 'string' || !ID.test(d.id)) return null;
  return { id: d.id, a: new THREE.Vector3(...a), b: new THREE.Vector3(...b), hue: Number.isFinite(d.hue) ? d.hue : 0, k: okSize(d.k) ? d.k : 1 };
}
export function readToy(d: any): ToyInfo | null { return d && typeof d.id === 'string' && ID.test(d.id) && typeof d.m === 'string' && Object.hasOwn(TOYS, d.m) && okSize(d.k) && typeof d.by === 'string' && d.by.length <= 64 ? { id: d.id, m: d.m, k: d.k, by: d.by, v: Number.isInteger(d.v) && d.v >= 0 && d.v < 26 ? d.v : 0 } : null; }
export function readState(d: any): ToyState | null {
  const p = nums(d?.p, 3), q = nums(d?.q, 4, 1.1), v = nums(d?.v, 3), w = nums(d?.w, 3);
  if (!p || !q || !v || !w || typeof d.id !== 'string' || !ID.test(d.id) || !Number.isInteger(d.n) || d.n < 1 || d.n > 1e6 || Math.hypot(...q) < 0.5) return null;
  return { id: d.id, n: d.n, p, q, v, w, s: Math.abs(d.s) < 1.2 ? d.s : 0, u: d.u ? 1 : 0 };
}

interface Peer { av: Avatar; shade: Blob; ropes: Rope[]; head: THREE.Vector3; q: THREE.Quaternion; hands: THREE.Vector3[]; aims: THREE.Vector3[]; hooks: (THREE.Vector3 | null)[]; size: number; ride: [string, number] | null; now: { head: THREE.Vector3; q: THREE.Quaternion; hands: THREE.Vector3[]; aims: THREE.Vector3[]; size: number } | null }

export class Online {
  room: Room; voice: Voice; code = '';
  peers = new Map<string, Peer>();
  game: Game | null = null;
  private creator = false; private creatorId = ''; private blob: any = null; private sent = new Map<string, number>(); private sendT = 0;
  private waiting: ((s: Source) => void) | null = null;
  private early: Zip[] = []; private box: { i: ToyInfo; o: string; s: ToyState }[] = [];

  constructor(public name: string, public hue: number) {
    this.room = new Room({ name, look: { hue } });
    this.voice = new Voice(this.room);
    this.voice.attach = id => this.peers.get(id)?.av.head || null;
    const R = this.room;
    R.on<any>('want', (_d, from) => this.give(from));
    R.on<any>('world', async (d, from) => {
      if (!this.waiting) return;
      try {
        const s: Source = d.k === 'bedroom' ? { kind: 'bedroom' } : { kind: 'scan', data: await unpack(fromB64(String(d.d))) };
        if (s.kind === 'scan' && typeof d.ph?.d === 'string' && d.ph.d.length < MAX_JPG * 1.4) s.data.photo = goodPhoto({ jpg: fromB64(d.ph.d), eye: d.ph.e }) || undefined;
        if (s.kind === 'scan' && d.th) s.data.things = readThings(d.th) || undefined;
        this.creatorId = typeof d.by === 'string' ? d.by : from;
        this.blob = d;
        const f = this.waiting; this.waiting = null; f?.(s);
      } catch (e) { console.warn('ignored a bad room', e); }
    });
    R.on<any>('zip', d => { const z = readZip(d); if (z) this.zipIn(z); });
    R.on<any>('zips', d => { if (Array.isArray(d)) for (const x of d.slice(0, 96)) { const z = readZip(x); if (z) this.zipIn(z); } });
    R.on<any>('unzip', d => { if (typeof d === 'string') { this.game?.removeZip(d); this.early = this.early.filter(z => z.id !== d); } });
    const toy = (d: any, from: string) => { const i = readToy(d?.i), s = readState(d?.s); if (!i || !s || i.id !== s.id) return; const x = { i, s, o: from }; if (this.game?.toys) this.game.toys.add(i, from, s).catch(e => console.warn('no toy', e)); else if (this.box.length < ALL) this.box.push(x); };
    R.on<any>('toy', (d, from) => toy(d, from));
    R.on<any>('toys', d => { if (Array.isArray(d)) for (const x of d.slice(0, ALL)) toy(x, typeof x?.o === 'string' && x.o !== this.room.selfId ? x.o : ''); });
    R.on<any>('ts', (d, from) => { if (Array.isArray(d)) for (const x of d.slice(0, ALL)) { const s = readState(x); if (s) this.game?.toys?.hear(s, from); } });
    R.on<any>('toyx', d => { if (Array.isArray(d)) { const ids = d.slice(0, ALL).filter(x => typeof x === 'string'); this.game?.toys?.remove(ids); this.box = this.box.filter(t => !ids.includes(t.i.id)); } });
    R.on<any>('size', (d, from) => { const n = this.room.peers.get(from)?.name; if (n && okSize(d)) this.game?.setSize(d, n); });
    R.on<any>('p', (d, from) => this.pose(d, from));
    R.onPeers(() => this.changed());
  }

  private zipIn(z: Zip) { if (this.game?.room) this.game.addZip(z, false); else if (this.early.length < 96) this.early.push(z); }

  attach(g: Game) {
    this.game = g;
    g.onZip = z => this.room.send('zip', zipOut(z));
    g.onUnzip = id => this.room.send('unzip', id);
    g.onFrame = dt => this.frame(dt);
    g.onRoom = () => { const T = g.toys!; T.me = this.room.selfId || 'me'; T.onAdd = (i, s) => this.room.send('toy', { i, s }); T.onStates = s => { if (this.code && this.room.peers.size) this.room.send('ts', s); }; T.onRemove = ids => this.room.send('toyx', ids); };
    g.online = {
      status: () => !this.code ? [] : [`Room code: ${this.code}`, this.peers.size ? `Here with you: ${[...this.room.peers.values()].map(p => p.name).join(', ')}` : 'Waiting for friends. They open the game and type the code.'],
      items: () => !this.code ? [{ id: 'invite', label: 'Invite friends' }] : [{ id: 'mic', label: this.voice.status === 'listen-only' ? 'No microphone' : this.voice.mode === 'on' ? 'Mic: on' : 'Mic: off' }, { id: 'leave', label: 'Stop sharing' }],
      friends: () => this.peers.size,
      act: id => {
        if (id === 'give') { this.room.send('size', +Math.min(BIG, g.size).toFixed(4)); g.say(`Everyone is getting your size`); return true; }
        if (id === 'invite') { if (g.source) this.host(); return true; }
        if (id === 'mic') { this.voice.setMic(this.voice.mode === 'on' ? 'off' : 'on'); return true; }
        if (id === 'leave') { this.leave(); return true; }
        return false;
      },
    };
    this.voice.listener = sound.listener;
    if (this.code) this.talk();
  }
  /** after the room is built: lines that arrived before it */
  flush() { for (const z of this.early.splice(0)) this.game!.addZip(z, false); for (const x of this.box.splice(0)) this.game!.toys!.add(x.i, x.o, x.s).catch(e => console.warn('no toy', e)); }

  private talk() { this.voice.start().then(() => this.game?.refresh()); }

  /** open this room to anyone with the code */
  async host() {
    if (this.code) return;
    this.creator = true; this.blob = null; this.code = newCode();
    this.game?.refresh();
    try { await this.room.join(roomName('private', this.code), this.code); this.creatorId = this.room.selfId; this.game?.toys?.rename(this.room.selfId); this.talk(); this.game?.say(`Room code ${this.code}. Friends can see ${this.game.source?.kind === 'scan' ? (this.game.source.data.photo ? 'the pictures of your room' : "your room's shape") : 'this room'}.`, 7); }
    catch (e) { console.warn(e); this.code = ''; this.creator = false; this.game?.say("Couldn't get online. Check your internet."); }
    this.game?.refresh();
  }

  leave() { this.game?.toys?.alone(); this.room.leave(); this.code = ''; this.creator = false; this.creatorId = ''; this.blob = null; this.sent.clear(); this.game?.refresh(); }

  /** go into a friend's room; resolves with the room to play in */
  async join(code: string, ms = 30000): Promise<Source> {
    this.code = code;
    const got = new Promise<Source>(r => { this.waiting = r; });
    let ask: any, stop: any;
    try {
      await this.room.join(roomName('private', code), code);
      this.room.send('want', 1);
      ask = setInterval(() => this.room.send('want', 1), 2000);
      return await Promise.race([got, new Promise<Source>((_, no) => { stop = setTimeout(() => no(new Error('nobody')), ms); })]);
    } catch (e) { this.waiting = null; this.leave(); throw e; } finally { clearInterval(ask); clearTimeout(stop); }
  }

  /** the maker of the room hands it over; if they've gone, whoever is first by id does */
  private async give(to: string) {
    const g = this.game;
    if (!g?.source || !this.code || Date.now() - (this.sent.get(to) || 0) < 10000) return;
    const first = [this.room.selfId, ...this.room.peers.keys()].filter(id => id !== to).sort()[0];
    if (!this.creator && (this.room.peers.has(this.creatorId) || first !== this.room.selfId)) return;
    this.sent.set(to, Date.now());
    if (!this.blob) this.blob = g.source.kind === 'bedroom' ? { k: 'bedroom', by: this.room.selfId } : { k: 'scan', by: this.room.selfId, d: toB64(await pack(g.source.data)), th: g.source.data.things?.map(t => ({ ...t, p: t.p.map(v => +v.toFixed(3)), s: t.s.map(v => +v.toFixed(3)), r: +t.r.toFixed(4) })), ...(g.source.data.photo ? { ph: { d: toB64(g.source.data.photo.jpg), e: g.source.data.photo.eye } } : {}) };
    this.room.send('world', this.blob, to);
    this.room.send('zips', [...g.zips.values()].map(({ zip: z }) => zipOut(z)), to);
    if (g.toys?.all.size) this.room.send('toys', g.toys.list(), to);
  }
  /** the room changed under a hosted game */
  changedRoom() { this.blob = null; }

  private pose(d: any, from: string) {
    const g = this.game, info = this.room.peers.get(from);
    if (!g?.room || !info || !d) return;
    const h = nums(d.h, 3), q = nums(d.q, 4, 2), l = nums(d.l, 6), a = nums(d.a, 6, 2);
    if (!h || !q || !l || !a) return;
    let p = this.peers.get(from);
    if (!p) {
      p = { av: new Avatar(info.look.hue, false), shade: new Blob(0.55), ropes: [new Rope(35), new Rope(190)], head: new THREE.Vector3(), q: new THREE.Quaternion(), hands: [new THREE.Vector3(), new THREE.Vector3()], aims: [new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 0, -1)], hooks: [null, null], size: 1, ride: null, now: null };
      g.scene.add(p.av.group, p.shade.mesh, ...p.ropes.map(r => r.group));
      this.peers.set(from, p);
      sound.play('join'); g.say(`${info.name} is here!`); g.refresh();
    }
    p.av.setName(info.name);
    p.head.set(h[0], h[1], h[2]); p.q.set(q[0], q[1], q[2], q[3]).normalize();
    for (let i = 0; i < 2; i++) { p.hands[i].fromArray(l, i * 3); p.aims[i].fromArray(a, i * 3); if (p.aims[i].lengthSq() < 0.01) p.aims[i].set(0, 0, -1); p.aims[i].normalize(); const k = nums(d.g?.[i], 3); p.hooks[i] = k ? new THREE.Vector3(...k) : null; }
    p.ride = Array.isArray(d.z) && typeof d.z[0] === 'string' && d.z[1] >= 0 && d.z[1] <= 1 ? [d.z[0], d.z[1]] : null;
    p.size = okSize(d.s, 8) ? d.s : 1;
  }

  private changed() {
    for (const [id, p] of this.peers) if (!this.room.peers.has(id)) { p.av.dispose(); p.shade.dispose(); this.game?.toys?.left(id, [this.room.selfId, ...this.room.peers.keys()].sort()[0] === this.room.selfId); p.ropes.forEach(r => r.group.removeFromParent()); this.peers.delete(id); this.sent.delete(id); }
    this.game?.refresh();
  }

  private frame(dt: number) {
    const g = this.game!, f = 1 - Math.exp(-14 * dt);
    for (const p of this.peers.values()) {
      if (!p.now || p.now.head.distanceTo(p.head) > 6 * p.size) p.now = { head: p.head.clone(), q: p.q.clone(), hands: p.hands.map(h => h.clone()), aims: p.aims.map(h => h.clone()), size: p.size };
      const n = p.now;
      n.head.lerp(p.head, f); n.q.slerp(p.q, f); n.size += (p.size - n.size) * f;
      for (let i = 0; i < 2; i++) { n.hands[i].lerp(p.hands[i], f); n.aims[i].lerp(p.aims[i], f).normalize(); }
      if (p.ride) g.zips.get(p.ride[0])?.view.ride(p.ride[1]);
      if (g.room) { const b = n.head.clone(); b.y -= 0.35 * n.size; p.shade.show(g.room.world, b, 0.55 * n.size, 0.55 * n.size, 0.4 * n.size, 0); }
      p.av.pose(n.head, n.q, n.hands, n.aims, n.size);
      for (let i = 0; i < 2; i++) p.ropes[i].show(p.hooks[i] ? p.av.muzzle[i] : null, p.hooks[i] || undefined, n.size);
    }
    if (!this.code || !this.room.connected()) return;
    this.voice.update(g.head, [...this.peers].map(([id, p]) => ({ id, pos: p.head, name: this.room.peers.get(id)?.name })), false, dt);
    this.sendT -= dt;
    if (this.sendT > 0 || !this.room.peers.size || !g.room || g.stage === 'scan') return;
    this.sendT = RATE;
    this.room.send('p', { h: r3(g.head), q: g.headQ.toArray().map((x: number) => +x.toFixed(3)), l: [...r3(g.hands[0]), ...r3(g.hands[1])], a: [...r3(g.aims[0]), ...r3(g.aims[1])], s: +g.size.toFixed(4), z: g.ride ? [g.ride.zip.id, +g.ride.t.toFixed(4)] : 0, g: g.grapples.map(x => (x.state === 'idle' ? null : r3(x.hook))) });
  }
}
