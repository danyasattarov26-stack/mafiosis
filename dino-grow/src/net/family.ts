/*
  Family rooms without a game server, for when the game isn't running on Patch (db10.fun, Vercel, anywhere).
  Up to 4 players. Browsers connect straight to each other (WebRTC through Trystero, which introduces them
  through public Nostr relays), and the same relays also carry a slower copy of every player's position, so
  family members still see each other when a direct link can't open (some phone networks block it).
*/
const RELAYS = ['wss://relay.nostr.net', 'wss://relay.primal.net', 'wss://nos.lol', 'wss://relay.damus.io', 'wss://nostr.data.haus', 'wss://relay.ditto.pub', 'wss://yabu.me', 'wss://nostr-pub.wellorder.net'];
const APP = 'rasti-dino/v1';
const KIND = 25431, TAG = 'rastidino1-';
const CH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const newCode = () => Array.from({ length: 5 }, () => CH[Math.floor(Math.random() * CH.length)]).join('');
export const goodCode = (c: string) => /^[A-Z0-9]{4,8}$/.test(c);

let trystero: Promise<any> | null = null;
let nostr: Promise<{ pool: any; sk: Uint8Array; finalize: any }> | null = null;
const getNostr = () => (nostr ||= Promise.all([import('nostr-tools/pool'), import('nostr-tools/pure')]).then(([p, k]) => ({ pool: new p.SimplePool(), sk: k.generateSecretKey(), finalize: k.finalizeEvent })));

export interface Msg { id: string; n?: string; t: number; [k: string]: unknown }
interface Peer { last: number; direct: string | null; name: string }

export class FamilyRoom {
  peers = new Map<string, Peer>();
  onMsg: (m: Msg, id: string) => void = () => {};
  onJoin: (id: string, name: string) => void = () => {};
  onLeave: (id: string) => void = () => {};
  private act: any = null;
  private room: any = null;
  private unsub: (() => void) | null = null;
  private latest: Msg | null = null;
  private relayT = 0;
  private timer: number;
  private closed = false;
  private byTry = new Map<string, string>(); // trystero peer → player id

  constructor(public code: string, public me: { id: string; name: string }) {
    (trystero ||= import('trystero')).then(({ joinRoom }) => {
      if (this.closed) return;
      this.room = joinRoom({ appId: APP, relayUrls: RELAYS, relayRedundancy: 4 }, 'dino-' + code);
      this.act = this.room.makeAction('s');
      this.act.onMessage((d: any, ctx: any) => { const tp = typeof ctx === 'string' ? ctx : ctx?.peerId; if (d && typeof d.id === 'string') { this.byTry.set(tp, d.id); this.got(d, tp); } });
      this.room.onPeerJoin(() => { if (this.latest) this.direct(this.latest); });
      this.room.onPeerLeave((ctx: any) => { const tp = typeof ctx === 'string' ? ctx : ctx?.peerId; const id = this.byTry.get(tp); const p = id && this.peers.get(id); if (p) p.direct = null; });
    }).catch(e => console.warn('direct links unavailable', e));
    getNostr().then(({ pool }) => {
      if (this.closed) return;
      const seen = new Set<string>();
      const sub = pool.subscribeMany(RELAYS, [{ kinds: [KIND], '#t': [TAG + code], since: Math.floor(Date.now() / 1000) - 10 }], {
        onevent: (ev: any) => { if (seen.has(ev.id)) return; seen.add(ev.id); if (seen.size > 2000) seen.clear(); try { const m = JSON.parse(ev.content); if (m && typeof m.id === 'string') this.got(m, null); } catch { /* not ours */ } },
      });
      this.unsub = () => { try { sub.close(); } catch { /* gone */ } };
    }).catch(e => console.warn('relays unavailable', e));
    this.timer = window.setInterval(() => this.tick(), 250);
  }

  private got(m: Msg, tp: string | null) {
    if (this.closed || m.id === this.me.id || typeof m.t !== 'number') return;
    let p = this.peers.get(m.id);
    if (m.bye) { if (p) { this.peers.delete(m.id); this.onLeave(m.id); } return; }
    const name = String(m.n ?? '').slice(0, 16);
    if (!p) {
      if (this.peers.size >= 3) return; // 4 players at most
      p = { last: 0, direct: null, name }; this.peers.set(m.id, p); this.onJoin(m.id, name);
      if (this.latest) { this.direct(this.latest); this.relay(this.latest); } // say hello back straight away
    }
    if (tp) p.direct = tp;
    if (m.t <= p.last) return; // an older copy (the relays are slower than the direct link)
    p.last = m.t; (p as any).seen = Date.now(); p.name = name || p.name;
    this.onMsg(m, m.id);
  }

  /** send my state (call a few times a second) */
  send(state: Record<string, unknown>) {
    const m: Msg = { ...state, id: this.me.id, n: this.me.name, t: Date.now() };
    this.latest = m;
    this.direct(m);
  }
  private direct(m: Msg) { try { this.act?.send(m)?.catch?.(() => {}); } catch { /* no one yet */ } }
  private relay(m: Msg) {
    getNostr().then(({ pool, sk, finalize }) => {
      const ev = finalize({ kind: KIND, created_at: Math.floor(Date.now() / 1000), tags: [['t', TAG + this.code]], content: JSON.stringify(m) }, sk);
      Promise.any(pool.publish(RELAYS, ev)).catch(() => {});
    }).catch(() => {});
  }
  private tick() {
    if (this.closed) return;
    const now = Date.now();
    for (const [id, p] of [...this.peers]) if (now - ((p as any).seen ?? now) > 12000) { this.peers.delete(id); this.onLeave(id); }
    // through the relays: often while someone has no direct link, now and then otherwise (so newcomers find us)
    const slow = [...this.peers.values()].some(p => !p.direct);
    const every = slow ? 500 : this.peers.size ? 5000 : 2000;
    if (this.latest && now - this.relayT >= every) { this.relayT = now; this.relay({ ...this.latest, t: now }); }
  }
  get directCount() { return [...this.peers.values()].filter(p => p.direct).length; }
  leave() {
    if (this.closed) return;
    const bye = { id: this.me.id, t: Date.now(), bye: 1 } as Msg;
    this.direct(bye); this.relay(bye);
    this.closed = true; clearInterval(this.timer);
    try { this.room?.leave(); } catch { /* gone */ }
    setTimeout(() => this.unsub?.(), 1500);
  }
}
