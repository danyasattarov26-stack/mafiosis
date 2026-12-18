import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DB10 } from './db10';
import { newWallet } from './wallet';

const store = new Map<string, string>();
const ok = (body: any, status = 200) => Promise.resolve({ ok: status < 400, status, json: () => Promise.resolve(body) } as any);

beforeEach(() => {
  store.clear();
  vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) });
  vi.useFakeTimers();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('db10', () => {
  it('login stores the token', async () => {
    vi.stubGlobal('fetch', vi.fn(() => ok({ token: 'T1', me: { name: 'KONG' } })));
    const db = new DB10('pc');
    expect(await db.login('kong', 'pw')).toEqual({ ok: true, name: 'KONG' });
    expect(store.get('ape:token')).toBe('T1');
    expect(db.signedIn).toBe('KONG');
  });
  it('load parses the saved wallet', async () => {
    store.set('ape:token', 'T1');
    const w = newWallet(); w.coins = 77;
    const f = vi.fn(() => ok({ save: { data: JSON.stringify(w) } }));
    vi.stubGlobal('fetch', f);
    const got = await new DB10('pc').load();
    expect(got!.coins).toBe(77);
    expect((f.mock.calls[0] as any)[0]).toContain('op=save&game=ape-outbreak');
  });
  it('debounces saves to one request in 5 s', async () => {
    store.set('ape:token', 'T1');
    const f = vi.fn(() => ok({ ok: true }));
    vi.stubGlobal('fetch', f);
    const db = new DB10('quest');
    for (let i = 0; i < 5; i++) { const w = newWallet(); w.coins = i; db.save(w); }
    await vi.advanceTimersByTimeAsync(5100);
    expect(f).toHaveBeenCalledTimes(1);
    const body = JSON.parse((f.mock.calls[0] as any)[1].body);
    expect(body).toMatchObject({ op: 'save', game: 'ape-outbreak', device: 'quest' });
    expect(JSON.parse(body.data).coins).toBe(4);
  });
  it('keeps a save queued while offline and retries', async () => {
    store.set('ape:token', 'T1');
    let fail = true;
    const f = vi.fn(() => (fail ? Promise.reject(new Error('offline')) : ok({ ok: true })));
    vi.stubGlobal('fetch', f);
    const db = new DB10('pc');
    db.save(newWallet());
    await vi.advanceTimersByTimeAsync(5100);
    expect(f).toHaveBeenCalledTimes(1);
    expect(db.pending).toBe(true);
    fail = false;
    await vi.advanceTimersByTimeAsync(30100);
    expect(f).toHaveBeenCalledTimes(2);
    expect(db.pending).toBe(false);
  });
  it('a 401 signs out', async () => {
    store.set('ape:token', 'T1');
    vi.stubGlobal('fetch', vi.fn(() => ok({ error: 'bad token' }, 401)));
    const db = new DB10('pc');
    db.signedIn = 'KONG';
    expect(await db.load()).toBeNull();
    expect(store.has('ape:token')).toBe(false);
    expect(db.signedIn).toBeNull();
  });
});
