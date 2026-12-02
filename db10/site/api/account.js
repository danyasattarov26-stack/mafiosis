/*
  DB10 accounts and friends.
    POST /api/account { op: 'signup' | 'login', name, password }      → { token, me }
    GET  /api/account?op=me                (Authorization: Bearer …)  → { me }
    POST /api/account { op: 'add' | 'accept' | 'decline' | 'remove', name } (Bearer) → { me }
    POST /api/account { op: 'logout' }     (Bearer)                    → { ok }
    GET  /api/account?op=reviews&game=…                                → { up, down, list }
    POST /api/account { op: 'review', game, up, text } (Bearer)        → { up, down, list }
    GET  /api/account?op=save&game=…       (Bearer)                    → { save: { data, at, device } | null }
    POST /api/account { op: 'save', game, data, device } (Bearer)      → { at }
    GET  /api/account?op=feed[&game=…]                                 → { posts }   (community, newest first)
    GET  /api/account?op=img&id=…                                      → the post's picture
    POST /api/account { op: 'post', text, game?, image? (data: URL) } (Bearer) → { post }
    POST /api/account { op: 'like' | 'delpost', id }  (Bearer)        → { post } | { ok }
  One private Vercel Blob file per account (db10/users/<name>.json), written with ETag checks.
  Passwords are stored as scrypt hashes, sign-in tokens as SHA-256 hashes. Online status doesn't touch the
  server: launchers announce it to friends peer-to-peer (Nostr relays), so the store is only used for accounts.
  Without BLOB_READ_WRITE_TOKEN (local dev) accounts live in memory.
*/
import crypto from 'node:crypto';
import { get, put, BlobPreconditionFailedError } from '@vercel/blob';

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type, authorization' };
const json = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store', ...CORS } });
export function OPTIONS() { return new Response(null, { status: 204, headers: CORS }); }

const NAME = /^[A-Za-z0-9_]{3,16}$/;
const key = n => String(n || '').toLowerCase();
const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const scrypt = (pw, salt) => new Promise((ok, no) => crypto.scrypt(pw, salt, 32, (e, k) => (e ? no(e) : ok(k.toString('hex')))));

const memory = new Map();
const store = process.env.BLOB_READ_WRITE_TOKEN ? {
  async read(n) {
    const r = await get(`db10/users/${key(n)}.json`, { access: 'private', useCache: false });
    if (!r || r.statusCode !== 200) return { user: null, etag: null };
    return { user: JSON.parse(await new Response(r.stream).text()), etag: r.blob.etag };
  },
  async write(n, user, etag) {
    await put(`db10/users/${key(n)}.json`, JSON.stringify(user), { access: 'private', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: !!etag, ...(etag ? { ifMatch: etag } : {}) });
  },
} : {
  async read(n) { const u = memory.get(key(n)); return { user: u ? structuredClone(u) : null, etag: u ? 'mem' : null }; },
  async write(n, user) { memory.set(key(n), structuredClone(user)); },
};
// read → change → write, retried if someone else wrote the same account in between
async function update(n, fn) {
  for (let i = 0; i < 5; i++) {
    const { user, etag } = await store.read(n);
    if (!user) return null;
    const out = fn(user); if (out === false) return user;
    try { await store.write(n, user, etag); return user; }
    catch (e) { if (e instanceof BlobPreconditionFailedError || /precondition/i.test(e && e.message)) continue; throw e; }
  }
  throw new Error('busy');
}
// small JSON files beside the accounts: reviews per game, cloud saves per player and game
async function readJson(p) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) { const v = memory.get(p); return { v: v ? structuredClone(v) : null, etag: v ? 'mem' : null }; }
  const r = await get(p, { access: 'private', useCache: false });
  if (!r || r.statusCode !== 200) return { v: null, etag: null };
  return { v: JSON.parse(await new Response(r.stream).text()), etag: r.blob.etag };
}
async function writeJson(p, v, etag) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) { memory.set(p, structuredClone(v)); return; }
  await put(p, JSON.stringify(v), { access: 'private', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: !!etag, ...(etag ? { ifMatch: etag } : {}) });
}
const GAME = /^[a-z0-9-]{2,40}$/;
const POST_ID = /^[a-z0-9]{6,30}$/, FEED = 'db10/community/feed.json';
const postView = (p, n) => ({ id: p.id, name: p.name, game: p.game, text: p.text, img: !!p.img, w: p.w, h: p.h, at: p.at, likes: p.likes.length, liked: !!n && p.likes.includes(key(n)) });
// read → change → write the community feed, retried on a clash
async function editFeed(fn) {
  for (let i = 0; i < 5; i++) {
    const { v, etag } = await readJson(FEED), list = v || [], out = fn(list);
    try { await writeJson(FEED, list.slice(-500), etag); return out; }
    catch (e) { if (e instanceof BlobPreconditionFailedError || /precondition/i.test(e && e.message)) continue; throw e; }
  }
  throw new Error('busy');
}
const imgPath = id => `db10/community/img/${id}`;
async function readImg(id) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) { const v = memory.get(imgPath(id)); return v ? new Response(v.buf, { headers: { 'content-type': v.type } }) : null; }
  const r = await get(imgPath(id), { access: 'private' });
  return r && r.statusCode === 200 ? new Response(r.stream, { headers: { 'content-type': r.blob.contentType || 'image/jpeg' } }) : null;
}
async function writeImg(id, buf, type) {
  if (!process.env.BLOB_READ_WRITE_TOKEN) { memory.set(imgPath(id), { buf, type }); return; }
  await put(imgPath(id), buf, { access: 'private', contentType: type, addRandomSuffix: false });
}
const reviewView = list => ({ up: list.filter(r => r.up).length, down: list.filter(r => !r.up).length, list: list.slice().sort((a, b) => b.at - a.at).slice(0, 30) });
const pub = u => ({ name: u.name, created: u.created, friends: u.friends, incoming: u.incoming, outgoing: u.outgoing });
const without = (list, n) => list.filter(x => key(x) !== key(n));
const has = (list, n) => list.some(x => key(x) === key(n));

async function issueToken(u) {
  const t = `${key(u.name)}.${crypto.randomBytes(24).toString('base64url')}`;
  await update(u.name, x => { x.tokens = [sha(t), ...(x.tokens || [])].slice(0, 8); });
  return t;
}
async function whoAmI(request) {
  const t = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const n = t.split('.')[0]; if (!n || !NAME.test(n)) return null;
  const { user } = await store.read(n);
  return user && (user.tokens || []).includes(sha(t)) ? { user, token: t } : null;
}

export async function GET(request) {
  const q = new URL(request.url).searchParams, game = q.get('game') || '';
  if (q.get('op') === 'reviews') {
    if (!GAME.test(game)) return json({ error: 'Unknown game.' }, 400);
    try { const { v } = await readJson(`db10/reviews/${game}.json`); return json(reviewView(v || [])); } catch { return json({ error: 'Reviews are unavailable right now.' }, 503); }
  }
  if (q.get('op') === 'img') {
    const id = q.get('id') || ''; if (!POST_ID.test(id)) return json({ error: 'Not found.' }, 404);
    try { const r = await readImg(id); if (!r) return json({ error: 'Not found.' }, 404); return new Response(r.body, { headers: { 'content-type': r.headers.get('content-type'), 'cache-control': 'public, max-age=31536000, immutable', ...CORS } }); } catch { return json({ error: 'Unavailable.' }, 503); }
  }
  if (q.get('op') === 'feed') {
    try {
      const me = await whoAmI(request).catch(() => null), n = me && me.user.name;
      const { v } = await readJson(FEED);
      const posts = (v || []).filter(p => !GAME.test(game) || p.game === game).slice(-80).reverse().map(p => postView(p, n));
      return json({ posts });
    } catch { return json({ error: 'The community is unavailable right now.' }, 503); }
  }
  if (q.get('op') === 'save') {
    if (!GAME.test(game)) return json({ error: 'Unknown game.' }, 400);
    try { const me = await whoAmI(request); if (!me) return json({ error: 'Please sign in again.' }, 401); const { v } = await readJson(`db10/saves/${key(me.user.name)}/${game}.json`); return json({ save: v }); } catch { return json({ error: 'Cloud saves are unavailable right now.' }, 503); }
  }
  try {
    const me = await whoAmI(request);
    return me ? json({ me: pub(me.user) }) : json({ error: 'Please sign in again.' }, 401);
  } catch { return json({ error: 'Accounts are unavailable right now.' }, 503); }
}

export async function POST(request) {
  let b; try { b = await request.json(); } catch { return json({ error: 'Bad request.' }, 400); }
  try {
    if (b.op === 'signup' || b.op === 'login') {
      const name = String(b.name || '').trim(), pw = String(b.password || '');
      if (!NAME.test(name)) return json({ error: 'Names are 3–16 letters, numbers or _.' }, 400);
      if (pw.length < 6 || pw.length > 100) return json({ error: 'Passwords are 6 characters or more.' }, 400);
      const { user } = await store.read(name);
      if (b.op === 'signup') {
        if (user) return json({ error: 'That name is taken.' }, 409);
        const salt = crypto.randomBytes(16).toString('hex');
        const u = { name, salt, hash: await scrypt(pw, salt), created: Date.now(), friends: [], incoming: [], outgoing: [], tokens: [] };
        await store.write(name, u, null);
        const token = await issueToken(u);
        return json({ token, me: pub(u) });
      }
      if (!user || !crypto.timingSafeEqual(Buffer.from(await scrypt(pw, user.salt), 'hex'), Buffer.from(user.hash, 'hex'))) return json({ error: 'Wrong name or password.' }, 401);
      return json({ token: await issueToken(user), me: pub(user) });
    }
    const me = await whoAmI(request); if (!me) return json({ error: 'Please sign in again.' }, 401);
    const myName = me.user.name, other = String(b.name || '').trim();
    if (b.op === 'review' || b.op === 'save') {
      const game = String(b.game || '');
      if (!GAME.test(game)) return json({ error: 'Unknown game.' }, 400);
      if (b.op === 'save') {
        const data = String(b.data || ''); if (data.length > 1_500_000) return json({ error: 'That save is too big for the cloud.' }, 413);
        const at = Date.now(), p = `db10/saves/${key(myName)}/${game}.json`, { etag } = await readJson(p);
        await writeJson(p, { data, at, device: String(b.device || '').slice(0, 40) }, etag); return json({ at });
      }
      const text = String(b.text || '').replace(/\s+/g, ' ').trim().slice(0, 400), p = `db10/reviews/${game}.json`;
      for (let i = 0; i < 5; i++) {
        const { v, etag } = await readJson(p), list = (v || []).filter(r => key(r.name) !== key(myName));
        list.push({ name: myName, up: !!b.up, text, at: Date.now() });
        try { await writeJson(p, list.slice(-500), etag); return json(reviewView(list)); }
        catch (e) { if (e instanceof BlobPreconditionFailedError || /precondition/i.test(e && e.message)) continue; throw e; }
      }
      return json({ error: 'Busy, try again.' }, 503);
    }
    if (b.op === 'post') {
      const text = String(b.text || '').trim().slice(0, 500), game = GAME.test(String(b.game || '')) ? b.game : '';
      const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(b.image || ''));
      if (b.image && !m) return json({ error: 'That picture type is not supported.' }, 400);
      if (m && m[2].length > 3_000_000) return json({ error: 'That picture is too big (2 MB max).' }, 413);
      if (!text && !m) return json({ error: 'Write something or add a picture.' }, 400);
      const { v } = await readJson(FEED); const last = (v || []).filter(p => key(p.name) === key(myName)).pop();
      if (last && Date.now() - last.at < 20_000) return json({ error: 'Wait a few seconds before posting again.' }, 429);
      const id = Date.now().toString(36) + crypto.randomBytes(4).toString('hex');
      if (m) await writeImg(id, Buffer.from(m[2], 'base64'), m[1]);
      const post = { id, name: myName, game, text, img: !!m, w: Math.round(+b.w || 0) || null, h: Math.round(+b.h || 0) || null, at: Date.now(), likes: [] };
      await editFeed(list => { list.push(post); });
      return json({ post: postView(post, myName) });
    }
    if (b.op === 'like' || b.op === 'delpost') {
      const id = String(b.id || ''); if (!POST_ID.test(id)) return json({ error: 'Unknown post.' }, 400);
      const out = await editFeed(list => {
        const i = list.findIndex(p => p.id === id); if (i < 0) return { error: 'That post is gone.' };
        const p = list[i];
        if (b.op === 'delpost') { if (key(p.name) !== key(myName)) return { error: 'You can only delete your own posts.' }; list.splice(i, 1); return { ok: true }; }
        p.likes = p.likes.includes(key(myName)) ? p.likes.filter(x => x !== key(myName)) : [...p.likes, key(myName)];
        return { post: postView(p, myName) };
      });
      return json(out, out.error ? 400 : 200);
    }
    if (b.op === 'logout') { await update(myName, u => { u.tokens = (u.tokens || []).filter(h => h !== sha(me.token)); }); return json({ ok: true }); }
    if (!NAME.test(other) || key(other) === key(myName)) return json({ error: 'Check the name.' }, 400);
    const { user: them } = await store.read(other);
    if (!them) return json({ error: `There's no player called ${other}.` }, 404);
    const theirName = them.name;
    let mine;
    if (b.op === 'add') {
      if (has(me.user.incoming, theirName)) b.op = 'accept'; // they already asked: just become friends
      else {
        if (has(me.user.friends, theirName)) return json({ me: pub(me.user) });
        mine = await update(myName, u => { if (has(u.outgoing, theirName)) return false; u.outgoing.push(theirName); });
        await update(theirName, u => { if (has(u.incoming, myName)) return false; u.incoming.push(myName); });
        return json({ me: pub(mine) });
      }
    }
    if (b.op === 'accept') {
      if (!has(me.user.incoming, theirName)) return json({ error: `${theirName} hasn't sent you a request.` }, 400);
      mine = await update(myName, u => { u.incoming = without(u.incoming, theirName); u.outgoing = without(u.outgoing, theirName); if (!has(u.friends, theirName)) u.friends.push(theirName); });
      await update(theirName, u => { u.outgoing = without(u.outgoing, myName); u.incoming = without(u.incoming, myName); if (!has(u.friends, myName)) u.friends.push(myName); });
      return json({ me: pub(mine) });
    }
    if (b.op === 'decline' || b.op === 'remove') {
      mine = await update(myName, u => { u.incoming = without(u.incoming, theirName); u.outgoing = without(u.outgoing, theirName); u.friends = without(u.friends, theirName); });
      await update(theirName, u => { u.incoming = without(u.incoming, myName); u.outgoing = without(u.outgoing, myName); u.friends = without(u.friends, myName); });
      return json({ me: pub(mine) });
    }
    return json({ error: 'Unknown request.' }, 400);
  } catch { return json({ error: 'Accounts are unavailable right now. Try again in a moment.' }, 503); }
}
