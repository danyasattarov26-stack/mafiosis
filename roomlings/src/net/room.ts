import { connect, Transport } from './transport';
export interface Look { hue: number }

export const APP_ID = 'roomlings/v1', MAX_PLAYERS = 10, PUB_POOL = 8;

export function roomName(kind: 'public', n: number): string;
export function roomName(kind: 'private', code: string): string;
export function roomName(kind: 'public' | 'private', v: number | string): string {
  if (kind === 'public') return 'rl-pub-' + v;
  const code = String(v).toUpperCase();
  if (!/^[A-Z0-9]{1,8}$/.test(code)) throw new Error('bad room code');
  return 'rl-' + code;
}

/** the longest-connected peer hosts; ties by id */
export function pickHost(peers: { id: string; since: number }[]): string {
  let best = peers[0];
  for (const p of peers) if (p.since < best.since || (p.since === best.since && p.id < best.id)) best = p;
  return best ? best.id : '';
}

/** lowest public room that has space, else the lowest unused number */
export function pickPublic(counts: Map<number, number>): number {
  const used = [...counts.keys()].sort((a, b) => a - b);
  for (const n of used) if ((counts.get(n) || 0) < MAX_PLAYERS && (counts.get(n) || 0) > 0) return n;
  for (let n = 1; ; n++) if (!counts.has(n) || (counts.get(n) || 0) === 0) return n;
}

export interface PeerInfo { name: string; since: number; look: Look }

export class Room {
  peers = new Map<string, PeerInfo>();
  name = '';
  selfId = '';
  since = 0;
  full = false;
  /** most apes in this room (horror rooms take 4) */
  max = MAX_PLAYERS;
  trysteroRoom: any = null;
  private t: Transport | null = null;
  private handlers = new Map<string, ((d: any, from: string) => void)[]>();
  private peerFns: (() => void)[] = [];
  private helloT: any = null;

  constructor(public me: { name: string; look: Look }) {}

  async join(name: string, password?: string): Promise<void> {
    this.leave();
    this.name = name;
    this.since = Date.now();
    this.full = false;
    const t = await connect(APP_ID, name, password);
    this.t = t;
    this.selfId = t.selfId;
    this.trysteroRoom = t.trystero;
    t.on('hello', (d, from) => {
      if (!d || typeof d.name !== 'string') return;
      const isNew = !this.peers.has(from);
      this.peers.set(from, { name: String(d.name).slice(0, 12), since: Number(d.since) || Date.now(), look: { hue: Number.isFinite(d.look?.hue) ? d.look.hue : 0 } });
      if (d.reply !== false) this.hello(from, false);
      this.checkFull();
      this.changed();
    });
    t.onJoin(p => this.hello(p));
    t.onLeave(p => { if (this.peers.delete(p)) this.changed(); });
    for (const [k, fns] of this.handlers) for (const fn of fns) t.on(k, fn);
    this.hello();
    this.helloT = setInterval(() => this.hello(undefined, false), 5000);
  }

  private checkFull() {
    if (this.peers.size < this.max) return;
    const older = [...this.peers.values()].filter(p => p.since < this.since).length;
    if (older >= this.max) this.full = true;
  }

  hello(to?: string, reply = true) {
    this.t?.send('hello', { name: this.me.name, look: this.me.look, since: this.since, reply }, to);
  }

  leave() {
    if (this.helloT) clearInterval(this.helloT);
    this.helloT = null;
    if (this.t) { this.t.leave(); this.t = null; }
    if (this.peers.size) { this.peers.clear(); this.changed(); }
    this.trysteroRoom = null;
  }

  connected() { return !!this.t; }

  isHost(): boolean {
    if (!this.t) return true;
    return pickHost([{ id: this.selfId, since: this.since }, ...[...this.peers].map(([id, p]) => ({ id, since: p.since }))]) === this.selfId;
  }

  hostId(): string {
    return pickHost([{ id: this.selfId, since: this.since }, ...[...this.peers].map(([id, p]) => ({ id, since: p.since }))]);
  }

  send<T>(kind: string, data: T, to?: string) { this.t?.send(kind, data, to); }

  on<T>(kind: string, fn: (data: T, from: string) => void) {
    (this.handlers.get(kind) || this.handlers.set(kind, []).get(kind)!).push(fn as any);
    this.t?.on(kind, fn as any);
  }

  onPeers(fn: () => void) { this.peerFns.push(fn); }
  private changed() { for (const f of this.peerFns) f(); }
}
