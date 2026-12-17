/** how peers reach each other: Trystero (WebRTC, introduced over Nostr relays), or a BroadcastChannel for local tests */
export interface Transport {
  selfId: string;
  send(kind: string, data: any, to?: string | string[]): void;
  on(kind: string, fn: (data: any, from: string) => void): void;
  onJoin(fn: (peer: string) => void): void;
  onLeave(fn: (peer: string) => void): void;
  leave(): void;
  /** the Trystero room, for voice; null on the local transport */
  trystero: any;
}

export const RELAYS = ['wss://relay.nostr.net', 'wss://relay.primal.net', 'wss://nos.lol', 'wss://relay.damus.io', 'wss://nostr.data.haus', 'wss://relay.ditto.pub', 'wss://yabu.me', 'wss://nostr-pub.wellorder.net'];

export const useLocal = () => typeof location !== 'undefined' && new URLSearchParams(location.search).has('local');

export async function connect(appId: string, name: string, local = useLocal()): Promise<Transport> {
  return local ? new LocalTransport(name) : trysteroTransport(appId, name);
}

async function trysteroTransport(appId: string, name: string): Promise<Transport> {
  const { joinRoom } = await import('trystero');
  const room: any = joinRoom({ appId, relayUrls: RELAYS, relayRedundancy: 4 } as any, name);
  const self = await room.getSelf();
  const actions = new Map<string, any>();
  const act = (k: string) => { let a = actions.get(k); if (!a) actions.set(k, (a = room.makeAction(k))); return a; };
  return {
    selfId: self.peerId,
    send: (kind, data, to) => { act(kind).send(data, to ? { target: to } : undefined).catch(() => {}); },
    on: (kind, fn) => { act(kind).onMessage((d: any, ctx: any) => fn(d, ctx.peerId)); },
    onJoin: fn => room.onPeerJoin((c: any) => fn(c.peerId)),
    onLeave: fn => room.onPeerLeave((c: any) => fn(c.peerId)),
    leave: () => { room.leave().catch(() => {}); },
    trystero: room,
  };
}

/** same-browser peers over a BroadcastChannel; used by the tests with ?local */
export class LocalTransport implements Transport {
  selfId = Math.random().toString(36).slice(2, 10);
  trystero = null;
  private ch: BroadcastChannel;
  private seen = new Map<string, number>();
  private handlers = new Map<string, ((d: any, from: string) => void)[]>();
  private joins: ((p: string) => void)[] = [];
  private leaves: ((p: string) => void)[] = [];
  private timer: any;
  private closed = false;

  constructor(name: string) {
    this.ch = new BroadcastChannel('ape-local:' + name);
    this.ch.onmessage = e => this.got(e.data);
    this.timer = setInterval(() => {
      this.post({ k: '_hb' });
      const now = Date.now();
      for (const [p, t] of this.seen) if (now - t > 5000) this.drop(p);
    }, 400);
    addEventListener('pagehide', () => this.leave());
    this.post({ k: '_hb' });
  }

  private post(m: any) { if (!this.closed) this.ch.postMessage({ ...m, from: this.selfId }); }
  private drop(p: string) { if (this.seen.delete(p)) for (const f of this.leaves) f(p); }

  private got(m: any) {
    if (this.closed || !m || m.from === this.selfId) return;
    if (m.k === '_bye') return this.drop(m.from);
    if (!this.seen.has(m.from)) { this.seen.set(m.from, Date.now()); for (const f of this.joins) f(m.from); }
    this.seen.set(m.from, Date.now());
    if (m.to && !(Array.isArray(m.to) ? m.to.includes(this.selfId) : m.to === this.selfId)) return;
    if (m.k === '_hb') return;
    for (const f of this.handlers.get(m.k) || []) f(m.d, m.from);
  }

  send(kind: string, data: any, to?: string | string[]) { this.post({ k: kind, d: data, to }); }
  on(kind: string, fn: (d: any, from: string) => void) { (this.handlers.get(kind) || this.handlers.set(kind, []).get(kind)!).push(fn); }
  onJoin(fn: (p: string) => void) { this.joins.push(fn); }
  onLeave(fn: (p: string) => void) { this.leaves.push(fn); }
  leave() { if (this.closed) return; this.post({ k: '_bye' }); this.closed = true; clearInterval(this.timer); this.ch.close(); }
}
