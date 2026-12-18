import { Wallet, parseWallet } from './wallet';

const API = 'https://db10.fun/api/account';
const GAME = 'ape-outbreak';
const TOKEN = 'ape:token', WHO = 'ape:account';
const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k: string, v: string | null) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* private mode */ } };

/** the DB10 account: sign in, cloud wallet, best-wave board. Never blocks play. */
export class DB10 {
  signedIn: string | null = null;
  pending = false;
  private queued: Wallet | null = null;
  private timer: any = null;
  private retry: any = null;

  constructor(private device: 'quest' | 'pc' | 'phone') {
    if (get(TOKEN)) this.signedIn = get(WHO) || 'ape';
  }

  private async call(method: 'GET' | 'POST', body?: any, query = ''): Promise<any> {
    const token = get(TOKEN);
    const res = await fetch(API + query, {
      method,
      headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.status === 401) { this.signOut(); throw new Error('signed out'); }
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error || 'HTTP ' + res.status);
    return j;
  }

  signOut() { set(TOKEN, null); set(WHO, null); this.signedIn = null; }

  async login(name: string, password: string): Promise<{ ok: true; name: string } | { ok: false; error: string }> {
    try {
      const j = await this.call('POST', { op: 'login', name, password });
      if (!j.token) return { ok: false, error: j.error || 'could not sign in' };
      const who = j.me?.name || name;
      set(TOKEN, j.token); set(WHO, who);
      this.signedIn = who;
      return { ok: true, name: who };
    } catch (e: any) { return { ok: false, error: String(e?.message || e) }; }
  }

  async load(): Promise<Wallet | null> {
    if (!get(TOKEN)) return null;
    try {
      const j = await this.call('GET', undefined, `?op=save&game=${GAME}`);
      return parseWallet(j?.save?.data ?? null);
    } catch { return null; }
  }

  /** debounced 5 s; a failed send stays queued and goes with the next save, or in 30 s */
  save(w: Wallet) {
    if (!get(TOKEN)) return;
    this.queued = JSON.parse(JSON.stringify(w));
    this.pending = true;
    if (this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; this.flush(); }, 5000);
  }

  private async flush() {
    if (!this.queued) return;
    const w = this.queued;
    clearTimeout(this.retry); this.retry = null;
    try {
      await this.call('POST', { op: 'save', game: GAME, data: JSON.stringify(w), device: this.device });
      if (this.queued === w) { this.queued = null; this.pending = false; }
    } catch {
      if (!get(TOKEN)) { this.queued = null; this.pending = false; return; }
      this.retry = setTimeout(() => this.flush(), 30000);
    }
  }

  /** a Lights Out clear time, on that level's board (lower is better) */
  postHorror(n: number, seconds: number) {
    if (!get(TOKEN) || !(seconds > 0) || ![1, 2, 3, 4].includes(n)) return;
    this.call('POST', { op: 'score', game: GAME, board: 'horror' + n, score: Math.round(seconds) }).catch(() => { /* not on the board yet */ });
  }

  postBest(wave: number) {
    if (!get(TOKEN) || wave < 1) return;
    this.call('POST', { op: 'score', game: GAME, board: 'best', score: wave }).catch(() => { /* next round */ });
  }
}
