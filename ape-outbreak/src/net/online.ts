import * as THREE from 'three';
import type { Game } from '../game';
import type { Match } from '../match';
import { Room, roomName, MAX_PLAYERS } from './room';
import { horrorRoom } from '../horror/state';
import { Lobby } from './lobby';
import { encodePlayer, decodePlayer, encodeZombies, decodeZombies, decodePending, PlayerMsg } from './proto';
import { GorillaView, DEFAULT_LOOK, Look } from '../render/gorilla';
import { Horde, Zombie } from '../sim/zombies';
import { Round, RoundState } from '../sim/round';
import { BLAST } from '../sim/blaster';

interface Sample { t: number; m: PlayerMsg }
export interface Remote {
  id: string; view: GorillaView; buf: Sample[]; name: string; look: Look; infected: boolean;
  head: THREE.Vector3; headQ: THREE.Quaternion; hands: [THREE.Vector3, THREE.Vector3]; seen: boolean;
}

const DELAY = 100; // ms behind the latest message, for smooth remote apes
const TOUCH = 0.35;

export class Online {
  room: Room;
  lobby = new Lobby();
  remotes = new Map<string, Remote>();
  kind: 'public' | 'private' | 'horror' | 'none' = 'none';
  code = '';
  pubN = 0;
  status = 'connecting…';
  private lastZ: ArrayBuffer | null = null;
  private lastRound: RoundState | null = null;
  private pT = 0; private zT = 0; private rT = 0; private aT = 0;
  private stunT = 0;
  private infSent = false;
  onPeersChanged: (() => void)[] = [];
  /** a horror room had no space for us */
  onFull: (() => void)[] = [];
  /** muted or blocked peers' names are hidden by the voice layer */
  hideName: (id: string, name: string) => boolean = () => false;

  constructor(public game: Game, public match: Match) {
    this.room = new Room({ name: game.me.name, look: game.me.look });
    match.host = true;
    this.wire();
    game.onFrame(dt => this.frame(dt));
    (window as any).__online = this;
  }

  private wire() {
    const r = this.room, m = this.match, g = this.game;
    r.on<ArrayBuffer>('p', (d, from) => {
      const rem = this.remotes.get(from);
      if (!rem || !(d instanceof ArrayBuffer || ArrayBuffer.isView(d))) return;
      const buf = d instanceof ArrayBuffer ? d : (d as any).buffer.slice((d as any).byteOffset, (d as any).byteOffset + (d as any).byteLength);
      rem.buf.push({ t: performance.now(), m: decodePlayer(buf) });
      if (rem.buf.length > 12) rem.buf.shift();
    });
    r.on<ArrayBuffer>('z', (d, from) => {
      if (from !== r.hostId() || m.host) return;
      const buf = d instanceof ArrayBuffer ? d : (d as any).buffer.slice((d as any).byteOffset, (d as any).byteOffset + (d as any).byteLength);
      this.lastZ = buf;
      m.horde.list = decodeZombies(buf);
      m.horde.pending = decodePending(buf);
    });
    r.on<RoundState>('round', (s, from) => {
      if (from !== r.hostId() || m.host || !s) return;
      const before = m.round;
      this.lastRound = s;
      m.round = this.rebuildRound(s);
      // tell the game about phase changes the host made
      if (before.phase !== s.phase || before.wave !== s.wave) {
        if (s.phase === 'over' && before.phase !== 'over') m.handle({ k: 'over', wave: s.wave, last: (s as any).last || '' });
        else if (s.phase === 'break' && before.phase === 'over') m.handle({ k: 'reset' });
        else if (s.phase === 'wave' && before.phase === 'break') m.handle({ k: 'waveStart', wave: s.wave });
        else if (s.phase === 'break' && before.phase === 'wave') m.handle({ k: 'waveClear', wave: before.wave });
      }
      if (!m.round.players.get(m.myId)?.infected) this.infSent = false;
    });
    r.on<{ zid: number; d: number[] }>('shot', (s, from) => {
      if (!m.host || !s) return;
      m.applyZombieHit(s.zid, new THREE.Vector3(s.d[0], s.d[1], s.d[2]), from);
    });
    r.on<{ x: number; y: number; z: number; big: boolean; by: string }>('fx', (f, from) => {
      if (m.host || from !== r.hostId()) return;
      const at = new THREE.Vector3(f.x, f.y, f.z);
      m.fx.burst(at, f.big);
      g.emit('burst', { at, by: f.by === r.selfId ? 'me' : f.by, big: f.big });
    });
    r.on<{ p: number[] }>('push', d => {
      if (!g.me.infected || !d) return;
      g.push(new THREE.Vector3(d.p[0], d.p[1], d.p[2]));
      this.stunT = BLAST.stunS;
      g.setFrozen(true);
      g.emit('pushed');
    });
    r.on<{ by: string }>('inf', (d, from) => {
      if (m.host) { const e = m.round.infect(from); if (e) { m.handle(e); this.sendRound(); } }
      const rem = this.remotes.get(from);
      if (rem) rem.infected = true;
      g.emit('someoneInfected', { id: from, by: d?.by });
    });
    r.onPeers(() => this.peersChanged());

    // the match asks us to deliver shots and infections
    m.onShot = hit => {
      if (hit.kind === 'zombie' && !m.host) r.send('shot', { zid: Number(hit.id.slice(1)), d: hit.dir.toArray() }, r.hostId());
      if (hit.kind === 'player') {
        const push = hit.dir.clone().setY(0).normalize().multiplyScalar(BLAST.playerPush).setY(2);
        r.send('push', { p: push.toArray() }, hit.id);
      }
    };
    m.playerTargets = () => g.me.infected ? [] : [...this.remotes.values()].filter(x => x.infected && x.seen).map(x => ({ id: x.id, pos: x.head.clone().add(new THREE.Vector3(0, -0.25, 0)), r: 0.5 }));
    m.remoteSurvivors = () => [...this.remotes.values()].filter(x => !x.infected && x.seen).map(x => ({ id: x.id, pos: x.head }));
    g.on('touched', () => {
      if (!r.connected() || this.infSent) return;
      this.infSent = true;
      r.send('inf', { by: (g as any).lastToucher || 'zombie' });
      // show it straight away; the host's round confirms it
      const p = m.round.players.get(m.myId);
      if (p && !m.host) p.infected = true;
    });
    m.onRound.push(e => { if (m.host) { this.sendRound(); if (e.k === 'reset') this.infSent = false; } });
    g.on('burst', b => {
      if (!m.host || !r.connected() || b.remote) return;
      r.send('fx', { x: b.at.x, y: b.at.y, z: b.at.z, big: !!b.big, by: b.by === 'me' ? r.selfId : b.by });
    });
  }

  private rebuildRound(s: RoundState): Round {
    const rd = Round.from(s);
    rd.addPlayer(this.match.myId);
    for (const id of this.room.peers.keys()) rd.addPlayer(id);
    (rd as any).lastSurvivor = (s as any).last || '';
    return rd;
  }

  private sendRound() {
    if (!this.room.connected()) return;
    const s: any = this.match.round.state();
    s.last = this.match.lastOver?.last || '';
    this.room.send('round', s);
  }

  private peersChanged() {
    const r = this.room, m = this.match, g = this.game;
    // views for new peers, gone for those who left
    for (const [id, p] of r.peers) {
      let rem = this.remotes.get(id);
      if (!rem) {
        const view = new GorillaView(p.look || DEFAULT_LOOK);
        g.scene.add(view.group);
        view.group.visible = false;
        rem = { id, view, buf: [], name: p.name, look: p.look, infected: false, head: new THREE.Vector3(), headQ: new THREE.Quaternion(), hands: [new THREE.Vector3(), new THREE.Vector3()], seen: false };
        this.remotes.set(id, rem);
      }
      if (rem.name !== p.name || JSON.stringify(rem.look) !== JSON.stringify(p.look)) { rem.name = p.name; rem.look = p.look; rem.view.setLook(p.look || DEFAULT_LOOK); rem.view.showName(this.hideName(id, p.name) ? '' : p.name); }
      if (!rem.view.nameTag && !this.hideName(id, p.name)) rem.view.showName(p.name);
      m.names.set(id, p.name);
      if (m.host) m.round.addPlayer(id);
    }
    for (const [id, rem] of this.remotes) if (!r.peers.has(id)) {
      rem.view.dispose();
      this.remotes.delete(id);
      if (m.host) m.round.removePlayer(id);
    }
    // host handover: the next oldest peer picks up the same zombies and wave
    const shouldHost = r.isHost();
    if (shouldHost && !m.host) {
      if (this.lastZ) {
        const z = decodeZombies(this.lastZ);
        m.horde = Horde.from(g.world, z, decodePending(this.lastZ));
        m.horde.bumpIds(z.reduce((a, q) => Math.max(a, q.id), 0) + 1);
      }
      if (this.lastRound) m.round = this.rebuildRound(this.lastRound);
      m.host = true;
      this.sendRound();
    } else if (!shouldHost && m.host && r.peers.size) {
      m.host = false;
    }
    if (this.kind === 'public') this.lobby.announce(this.pubN, r.peers.size + 1);
    if (r.full) { this.status = 'room full'; if (this.kind === 'public') this.joinPublic(this.pubN + 1); else if (this.kind === 'horror') for (const f of this.onFull) f(); }
    for (const f of this.onPeersChanged) f();
  }

  /** start: ?room=CODE joins that private room, else the fullest public room with space */
  async start() {
    const q = new URLSearchParams(location.search).get('room');
    try {
      if (q) await this.joinCode(q);
      else await this.joinPublic();
    } catch (e) {
      console.warn('online play unavailable', e);
      this.status = 'offline';
    }
  }

  private async enter(name: string, max = MAX_PLAYERS) {
    this.room.max = max;
    for (const rem of this.remotes.values()) rem.view.dispose();
    this.remotes.clear();
    this.lastZ = null; this.lastRound = null;
    await this.room.join(name);
    const m = this.match;
    m.myId = this.room.selfId;
    m.round = new Round();
    m.round.addPlayer(m.myId);
    for (const id of this.room.peers.keys()) m.round.addPlayer(id);
    m.host = true;
    m.horde.list.length = 0; m.horde.pending.length = 0;
    this.infSent = false;
    this.game.respawn();
    this.status = name;
    this.peersChanged();
  }

  async joinCode(code: string) {
    const name = roomName('private', code);
    this.kind = 'private';
    this.code = code.toUpperCase();
    this.lobby.announce(null);
    await this.enter(name);
    for (const f of this.onEnter) f(this.kind);
  }

  /** a Lights Out room: up to 4 apes, same code = same room */
  async joinHorror(code: string) {
    const name = horrorRoom(code);
    this.kind = 'horror';
    this.code = code.toUpperCase();
    this.lobby.announce(null);
    await this.enter(name, 4);
    for (const f of this.onEnter) f(this.kind);
  }

  /** called after every room change with the room's kind */
  onEnter: ((kind: Online['kind']) => void)[] = [];

  async joinPublic(n?: number) {
    await this.lobby.open().catch(() => {});
    if (n === undefined) {
      await new Promise(r => setTimeout(r, 2000));
      n = this.lobby.pick();
    }
    this.kind = 'public';
    this.pubN = n;
    this.code = '';
    await this.enter(roomName('public', n));
    this.lobby.announce(n, 1);
    for (const f of this.onEnter) f(this.kind);
  }

  /** leave a private room for the public ones */
  async leave() { await this.joinPublic(); }

  playerCount() { return this.room.peers.size + 1; }

  private frame(dt: number) {
    const g = this.game, m = this.match, r = this.room;
    if (this.stunT > 0) { this.stunT -= dt; if (this.stunT <= 0) g.setFrozen(false); }
    if (!r.connected()) return;
    const now = performance.now();
    this.pT -= dt; this.zT -= dt; this.rT -= dt; this.aT -= dt;
    if (this.pT <= 0) {
      this.pT = 1 / 15;
      const q = g.headQ;
      const msg: PlayerMsg = { head: g.head.toArray() as any, q: [q.x, q.y, q.z, q.w], l: g.hands[0].toArray() as any, r: g.hands[1].toArray() as any, inf: g.me.infected };
      r.send('p', encodePlayer(msg));
    }
    const city = this.kind !== 'horror';
    if (city && m.host && this.zT <= 0) { this.zT = 0.1; r.send('z', encodeZombies(m.horde.list, m.horde.pending)); this.lastZ = encodeZombies(m.horde.list, m.horde.pending); }
    if (city && m.host && this.rT <= 0) { this.rT = 0.5; this.sendRound(); this.lastRound = m.round.state(); }
    if (this.kind === 'public' && this.aT <= 0) { this.aT = 3; this.lobby.announce(this.pubN, r.peers.size + 1); }
    // remote apes, drawn 100 ms behind
    const rt = now - DELAY;
    for (const rem of this.remotes.values()) {
      const b = rem.buf;
      if (!b.length) continue;
      let a = b[0], c = b[b.length - 1];
      for (let i = 0; i < b.length - 1; i++) if (b[i].t <= rt && b[i + 1].t >= rt) { a = b[i]; c = b[i + 1]; break; }
      const k = c.t > a.t ? Math.min(1, Math.max(0, (rt - a.t) / (c.t - a.t))) : 1;
      const lerp3 = (x: number[], y: number[], out: THREE.Vector3) => out.set(x[0] + (y[0] - x[0]) * k, x[1] + (y[1] - x[1]) * k, x[2] + (y[2] - x[2]) * k);
      lerp3(a.m.head, c.m.head, rem.head);
      lerp3(a.m.l, c.m.l, rem.hands[0]);
      lerp3(a.m.r, c.m.r, rem.hands[1]);
      rem.headQ.set(a.m.q[0], a.m.q[1], a.m.q[2], a.m.q[3]).normalize().slerp(new THREE.Quaternion(c.m.q[0], c.m.q[1], c.m.q[2], c.m.q[3]).normalize(), k);
      const inf = m.round.players.get(rem.id)?.infected ?? c.m.inf;
      if (inf !== rem.infected || rem.view.infected !== inf) { rem.infected = inf; rem.view.setInfected(inf); }
      const down = g.world.raycast(rem.head, new THREE.Vector3(0, -1, 0), 30);
      rem.view.setPose(rem.head, rem.headQ, rem.hands[0], rem.hands[1], down ? rem.head.y - down.dist : NaN);
      rem.view.group.visible = true;
      rem.seen = true;
      // an infected ape's hands or head touching me infects me
      if (city && inf && !g.me.infected && m.round.phase !== 'over') {
        const mine = [g.head, g.hands[0], g.hands[1]];
        const theirs = [rem.head, rem.hands[0], rem.hands[1]];
        if (mine.some(p => theirs.some(q => p.distanceTo(q) < TOUCH))) { (g as any).lastToucher = rem.id; m.infectMe(); }
      }
    }
    void MAX_PLAYERS; void ({} as Zombie);
  }
}
