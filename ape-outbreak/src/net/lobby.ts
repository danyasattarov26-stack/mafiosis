import { connect, Transport } from './transport';
import { APP_ID, pickPublic } from './room';

/** a shared room where every public room says how full it is, so newcomers fill rooms in order */
export class Lobby {
  private t: Transport | null = null;
  private seen = new Map<string, { n: number; count: number; at: number }>();
  private timer: any = null;
  private mine: { n: number; count: number } | null = null;

  async open() {
    if (this.t) return;
    this.t = await connect(APP_ID, 'ape-lobby');
    this.t.on('room', (d, from) => { if (d && Number.isFinite(d.n)) this.seen.set(from, { n: d.n, count: d.count, at: Date.now() }); });
    this.t.onLeave(p => this.seen.delete(p));
    this.timer = setInterval(() => { if (this.mine) this.t?.send('room', this.mine); }, 3000);
  }

  /** while in public room n with count players */
  announce(n: number | null, count = 0) {
    this.mine = n === null ? null : { n, count };
    if (this.mine) this.t?.send('room', this.mine);
  }

  counts(): Map<number, number> {
    const m = new Map<number, number>();
    const now = Date.now();
    for (const s of this.seen.values()) if (now - s.at < 8000) m.set(s.n, Math.max(m.get(s.n) || 0, s.count));
    return m;
  }

  pick(): number { return pickPublic(this.counts()); }

  close() { clearInterval(this.timer); this.t?.leave(); this.t = null; }
}
