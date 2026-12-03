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
    POST /api/account { op: 'like' | 'delpost' | 'report', id }  (Bearer) → { post } | { ok }
    Account:  POST { op: 'password', old, new } · { op: 'profile', bio?, avatar? (data: URL, '' removes) } · { op: 'deleteaccount', password }
              GET ?op=profile&name= · ?op=avatars (name → version) · ?op=avatar&name=
    Chat:     GET ?op=chat&with= (friends only) · POST { op: 'msg', name, text } · { op: 'read', name }
    Games:    POST { op: 'score', game, board, score } · { op: 'achieve', game, ids } · GET ?op=board&game=&board=
    Shop:     POST { op: 'buy', game } → { url, session } (Stripe Checkout) · { op: 'verify', session } → { paid, me }
              GET ?op=download&game= streams a released build (paid games: owners only) · ?op=releases
    Admins (names in DB10_ADMINS): POST { op: 'mod', action: hide|unhide|delete|ban|unban|gift|unrelease, id?, name?, game? }
              POST ?op=upload&game=&version=&part=&total=&size= (raw bytes, ≤4 MB a part) releases a game build
  One private Vercel Blob file per account (db10/users/<name>.json), written with ETag checks.
  Passwords are stored as scrypt hashes, sign-in tokens as SHA-256 hashes. Online status doesn't touch the
  server: launchers announce it to friends peer-to-peer (Nostr relays), so the store is only used for accounts.
  Without BLOB_READ_WRITE_TOKEN (local dev) accounts live in memory.
*/
import crypto from 'node:crypto';
import { get, put, del, list, BlobPreconditionFailedError } from '@vercel/blob';

const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type, authorization' };
const json = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store', ...CORS } });
export function OPTIONS() { return new Response(null, { status: 204, headers: CORS }); }

const NAME = /^[A-Za-z0-9_]{3,16}$/;
const key = n => String(n || '').toLowerCase();
const HAS_BLOB = !!process.env.BLOB_READ_WRITE_TOKEN;
const ADMINS = (process.env.DB10_ADMINS || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
const isAdmin = n => !!n && ADMINS.includes(key(n));
const owns = (u, id) => isAdmin(u.name) || (u.owned || []).includes(id);
// a light swear filter (English, Russian, Portuguese): masks words that start with these roots
const BAD = ['fuck', 'shit', 'bitch', 'cunt', 'nigg', 'fagg', 'retard', 'whore', 'slut', 'dickhead', 'pussy', 'asshole', 'bastard', 'motherf', 'хуй', 'хуе', 'пизд', 'бляд', 'блят', 'ебан', 'ебат', 'ёбан', 'сука', 'суки', 'мудак', 'гандон', 'пидор', 'пидар', 'caralh', 'porra', 'merda', 'puta', 'foda', 'fodi', 'buceta', 'cacete', 'viado', 'cabrão', 'cabrao'];
const BAD_RE = new RegExp(`(?<![\\p{L}])(?:${BAD.join('|')})\\p{L}*`, 'giu');
const clean = t => String(t || '').replace(BAD_RE, m => m[0] + '*'.repeat(m.length - 1));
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
const postView = (p, n) => ({ id: p.id, name: p.name, game: p.game, text: p.text, img: !!p.img, w: p.w, h: p.h, at: p.at, likes: p.likes.length, liked: !!n && p.likes.includes(key(n)), ...(isAdmin(n) ? { reports: (p.reports || []).length, hidden: !!p.hidden } : {}) });
const visible = p => !p.hidden && (p.reports || []).length < 3;
// read → change → write a JSON file, retried when someone else wrote it in between (fn returns false: no write)
const clash = e => e instanceof BlobPreconditionFailedError || /precondition/i.test(e && e.message);
async function editJson(p, fn, init = () => []) {
  for (let i = 0; i < 5; i++) {
    const { v, etag } = await readJson(p), data = v ?? init(), out = fn(data);
    if (out === false) return out;
    try { await writeJson(p, data, etag); return out; } catch (e) { if (clash(e)) continue; throw e; }
  }
  throw new Error('busy');
}
const editFeed = fn => editJson(FEED, list => { const o = fn(list); list.splice(0, Math.max(0, list.length - 500)); return o; });
const imgPath = id => `db10/community/img/${id}`;
const AVATARS = 'db10/avatars/index.json', RELEASES = 'db10/releases.json';
async function readBin(p) {
  if (!HAS_BLOB) { const v = memory.get(p); return v ? { stream: new Blob([v.buf]).stream(), type: v.type, size: v.buf.length } : null; }
  const r = await get(p, { access: 'private' });
  return r && r.statusCode === 200 ? { stream: r.stream, type: r.blob.contentType, size: r.blob.size } : null;
}
async function writeBin(p, buf, type) {
  if (!HAS_BLOB) { memory.set(p, { buf, type }); return; }
  await put(p, buf, { access: 'private', contentType: type, addRandomSuffix: false, allowOverwrite: true });
}
async function removeBlobs(paths) {
  paths = paths.filter(Boolean); if (!paths.length) return;
  if (!HAS_BLOB) { paths.forEach(p => memory.delete(p)); return; }
  for (let i = 0; i < paths.length; i += 100) await del(paths.slice(i, i + 100)).catch(() => {});
}
async function listPaths(prefix) {
  if (!HAS_BLOB) return [...memory.keys()].filter(k => k.startsWith(prefix));
  const out = []; let cursor;
  do { const r = await list({ prefix, cursor, limit: 1000 }); out.push(...r.blobs.map(b => b.pathname)); cursor = r.hasMore ? r.cursor : null; } while (cursor);
  return out;
}
const imageData = (d, max) => { const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(d || '')); return m && m[2].length <= max ? { type: m[1], buf: Buffer.from(m[2], 'base64') } : null; };
const chatPath = (a, b) => `db10/chat/${[key(a), key(b)].sort().join('__')}.json`;
// the store's catalog (games.json next to this API) with builds released through the API switched on
let catCache = null, catAt = 0;
async function catalogOf(request) {
  if (!catCache || Date.now() - catAt > 60000) { const r = await fetch(new URL('/games.json', request.url)); catCache = await r.json(); catAt = Date.now(); }
  const { v: rel } = await readJson(RELEASES);
  return catCache.games.map(g => (rel && rel[g.id] ? { ...g, comingSoon: false, version: rel[g.id].version, size: rel[g.id].size } : g));
}
async function deleteAccount(u) {
  const n = u.name, k = key(n), gone = [];
  for (const o of new Set([...u.friends, ...u.incoming, ...u.outgoing])) await update(o, x => { x.friends = without(x.friends, n); x.incoming = without(x.incoming, n); x.outgoing = without(x.outgoing, n); }).catch(() => {});
  await editFeed(list => { for (let i = list.length - 1; i >= 0; i--) if (key(list[i].name) === k) { if (list[i].img) gone.push(imgPath(list[i].id)); list.splice(i, 1); } });
  for (const p of [...await listPaths('db10/reviews/'), ...await listPaths('db10/boards/')]) {
    await editJson(p, l => { const before = l.length; for (let i = l.length - 1; i >= 0; i--) if (key(l[i].name) === k) l.splice(i, 1); return l.length !== before; }).catch(() => {});
  }
  await editJson(AVATARS, a => { if (!(k in a)) return false; delete a[k]; }, () => ({}));
  const chats = (await listPaths('db10/chat/')).filter(p => p.split('/').pop().replace('.json', '').split('__').includes(k));
  await removeBlobs([...gone, ...chats, ...await listPaths(`db10/saves/${k}/`), `db10/avatars/${k}`, `db10/users/${k}.json`]);
  if (!HAS_BLOB) memory.delete(k);
}
const reviewView = list => ({ up: list.filter(r => r.up).length, down: list.filter(r => !r.up).length, list: list.slice().sort((a, b) => b.at - a.at).slice(0, 30) });
const pub = u => ({ name: u.name, created: u.created, friends: u.friends, incoming: u.incoming, outgoing: u.outgoing, bio: u.bio || '', avatar: u.avatar || 0, owned: u.owned || [], unread: u.unread || {}, ach: u.ach || {}, admin: isAdmin(u.name) });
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
  const op = q.get('op');
  const image = (b, cache) => (b ? new Response(b.stream, { headers: { 'content-type': b.type || 'image/jpeg', 'cache-control': cache, 'x-content-type-options': 'nosniff', ...CORS } }) : json({ error: 'Not found.' }, 404));
  try {
    if (op === 'img') { const id = q.get('id') || ''; return POST_ID.test(id) ? image(await readBin(imgPath(id)), 'public, max-age=31536000, immutable') : json({ error: 'Not found.' }, 404); }
    if (op === 'avatar') { const n = q.get('name') || ''; return NAME.test(n) ? image(await readBin(`db10/avatars/${key(n)}`), 'public, max-age=86400') : json({ error: 'Not found.' }, 404); }
    if (op === 'avatars') return json({ avatars: (await readJson(AVATARS)).v || {} });
    if (op === 'releases') return json({ releases: (await readJson(RELEASES)).v || {} });
    if (op === 'profile') {
      const n = q.get('name') || ''; const { user } = NAME.test(n) ? await store.read(n) : { user: null };
      if (!user) return json({ error: 'There is no player with that name.' }, 404);
      return json({ profile: { name: user.name, bio: user.bio || '', avatar: user.avatar || 0, created: user.created, friends: user.friends.length, ach: Object.values(user.ach || {}).reduce((t, a) => t + a.length, 0), admin: isAdmin(user.name), banned: !!user.banned } });
    }
    if (op === 'board') {
      const board = q.get('board') || ''; if (!GAME.test(game) || !GAME.test(board)) return json({ error: 'Unknown board.' }, 400);
      return json({ list: ((await readJson(`db10/boards/${game}/${board}.json`)).v || []).slice(0, 50) });
    }
    if (op === 'chat') {
      const me = await whoAmI(request); if (!me) return json({ error: 'Please sign in again.' }, 401);
      const w = q.get('with') || ''; if (!has(me.user.friends, w)) return json({ error: 'You can only chat with friends.' }, 400);
      return json({ msgs: ((await readJson(chatPath(me.user.name, w))).v || []).slice(-100) });
    }
    if (op === 'download') {
      const g = (await catalogOf(request)).find(x => x.id === game), rel = ((await readJson(RELEASES)).v || {})[game];
      if (!g || !rel) return json({ error: 'That game has no download yet.' }, 404);
      if (g.paid) { const me = await whoAmI(request); if (!me) return json({ error: 'Please sign in to download this game.' }, 401); if (!owns(me.user, g.id)) return json({ error: 'Buy the game first.' }, 403); }
      let i = 0;
      const body = new ReadableStream({ async pull(c) {
        if (i >= rel.parts) { c.close(); return; }
        const b = await readBin(`db10/paid/${game}/${rel.version}/${i++}`); if (!b) { c.error(new Error('A part of the download is missing.')); return; }
        c.enqueue(new Uint8Array(await new Response(b.stream).arrayBuffer()));
      } });
      return new Response(body, { headers: { 'content-type': 'application/zip', 'content-length': String(rel.size), 'cache-control': 'no-store', ...CORS } });
    }
  } catch { return json({ error: 'That is unavailable right now. Try again in a moment.' }, 503); }
  if (q.get('op') === 'feed') {
    try {
      const me = await whoAmI(request).catch(() => null), n = me && me.user.name;
      const { v } = await readJson(FEED);
      const reported = q.get('reported') && isAdmin(n);
      const posts = (v || []).filter(p => (reported ? !visible(p) || (p.reports || []).length : visible(p)) && (!GAME.test(game) || p.game === game)).slice(-80).reverse().map(p => postView(p, n));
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
  const uq = new URL(request.url).searchParams;
  if (uq.get('op') === 'upload') { // an admin releases a game build, in parts of up to 4 MB
    try {
      const me = await whoAmI(request); if (!me || !isAdmin(me.user.name)) return json({ error: 'Only admins can release games.' }, 403);
      const game = uq.get('game') || '', version = uq.get('version') || '', part = +uq.get('part'), total = +uq.get('total'), size = +uq.get('size');
      if (!GAME.test(game) || !/^[\w.-]{1,30}$/.test(version) || !(total >= 1 && total <= 300) || !(part >= 0 && part < total) || !Number.isInteger(part)) return json({ error: 'Bad upload.' }, 400);
      const buf = Buffer.from(await request.arrayBuffer()); if (!buf.length || buf.length > 4_200_000) return json({ error: 'Bad upload part.' }, 400);
      await writeBin(`db10/paid/${game}/${version}/${part}`, buf, 'application/octet-stream');
      if (part < total - 1) return json({ ok: true });
      for (let i = 0; i < total; i++) if (!(await listPaths(`db10/paid/${game}/${version}/${i}`)).length) return json({ error: `Part ${i + 1} is missing. Upload again.` }, 400);
      await editJson(RELEASES, r => { r[game] = { version, parts: total, size, at: Date.now() }; }, () => ({}));
      await removeBlobs((await listPaths(`db10/paid/${game}/`)).filter(p => !p.startsWith(`db10/paid/${game}/${version}/`)));
      return json({ ok: true, released: version });
    } catch { return json({ error: 'The upload failed. Try again.' }, 503); }
  }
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
      if (user.banned) return json({ error: 'This account has been banned.' }, 403);
      return json({ token: await issueToken(user), me: pub(user) });
    }
    const me = await whoAmI(request); if (!me) return json({ error: 'Please sign in again.' }, 401);
    const myName = me.user.name, other = String(b.name || '').trim();
    const pwOk = async pw => crypto.timingSafeEqual(Buffer.from(await scrypt(String(pw || ''), me.user.salt), 'hex'), Buffer.from(me.user.hash, 'hex'));
    if (me.user.banned && !['logout', 'deleteaccount', 'password'].includes(b.op)) return json({ error: 'This account has been banned.' }, 403);
    if (b.op === 'password') {
      if (!(await pwOk(b.old))) return json({ error: 'Your current password is wrong.' }, 401);
      const pw = String(b.new || ''); if (pw.length < 6 || pw.length > 100) return json({ error: 'Passwords are 6 characters or more.' }, 400);
      const salt = crypto.randomBytes(16).toString('hex'), hash = await scrypt(pw, salt);
      await update(myName, u => { u.salt = salt; u.hash = hash; u.tokens = [sha(me.token)]; }); // signs out every other device
      return json({ ok: true });
    }
    if (b.op === 'deleteaccount') {
      if (!(await pwOk(b.password))) return json({ error: 'Wrong password.' }, 401);
      await deleteAccount(me.user); return json({ ok: true });
    }
    if (b.op === 'profile') {
      const bio = b.bio === undefined ? me.user.bio || '' : clean(String(b.bio).replace(/\s+/g, ' ').trim().slice(0, 160));
      let avatar = me.user.avatar || 0;
      if (b.avatar === '') { await removeBlobs([`db10/avatars/${key(myName)}`]); avatar = 0; }
      else if (b.avatar) { const im = imageData(b.avatar, 400_000); if (!im) return json({ error: 'Use a JPEG, PNG or WebP picture under 300 KB.' }, 400); await writeBin(`db10/avatars/${key(myName)}`, im.buf, im.type); avatar = Date.now(); }
      if (avatar !== (me.user.avatar || 0)) await editJson(AVATARS, a => { if (avatar) a[key(myName)] = avatar; else delete a[key(myName)]; }, () => ({}));
      const u = await update(myName, x => { x.bio = bio; x.avatar = avatar; });
      return json({ me: pub(u) });
    }
    if (b.op === 'msg' || b.op === 'read') {
      if (!has(me.user.friends, other)) return json({ error: 'You can only chat with friends.' }, 400);
      const them = me.user.friends.find(f => key(f) === key(other));
      if (b.op === 'read') { await update(myName, u => { const k = Object.keys(u.unread || {}).filter(x => key(x) === key(them)); if (!k.length) return false; k.forEach(x => delete u.unread[x]); }); return json({ ok: true }); }
      const text = clean(String(b.text || '').trim().slice(0, 1000)); if (!text) return json({ error: 'Write something first.' }, 400);
      const msg = { f: myName, t: text, at: Date.now() };
      await editJson(chatPath(myName, them), l => { l.push(msg); l.splice(0, Math.max(0, l.length - 200)); });
      await update(them, u => { u.unread = u.unread || {}; u.unread[myName] = (u.unread[myName] || 0) + 1; });
      return json({ msg });
    }
    if (b.op === 'score' || b.op === 'achieve') {
      const g = (await catalogOf(request)).find(x => x.id === b.game); if (!g) return json({ error: 'Unknown game.' }, 400);
      if (b.op === 'achieve') {
        const valid = new Set((g.achievements || []).map(a => a.id)), ids = [].concat(b.ids || []).map(String).filter(i => valid.has(i));
        let added = [];
        const u = await update(myName, x => { x.ach = x.ach || {}; const have = new Set(x.ach[g.id] || []); added = ids.filter(i => !have.has(i)); if (!added.length) return false; x.ach[g.id] = [...have, ...added]; });
        return json({ added, me: pub(u) });
      }
      const bd = (g.boards || []).find(x => x.id === b.board), score = Number(b.score);
      if (!bd || !Number.isFinite(score)) return json({ error: 'Unknown board.' }, 400);
      const low = bd.order === 'asc';
      const improved = await editJson(`db10/boards/${g.id}/${bd.id}.json`, l => {
        const i = l.findIndex(r => key(r.name) === key(myName)); if (i >= 0 && !(low ? score < l[i].score : score > l[i].score)) return false;
        if (i >= 0) l.splice(i, 1); l.push({ name: myName, score, at: Date.now() }); l.sort((x, y) => (low ? x.score - y.score : y.score - x.score)); l.length = Math.min(l.length, 200); return true;
      });
      return json({ improved: improved !== false });
    }
    if (b.op === 'buy' || b.op === 'verify') {
      const sk = process.env.STRIPE_SECRET_KEY; if (!sk) return json({ error: "Buying games isn't switched on yet." }, 503);
      const stripe = (p, body) => fetch(`https://api.stripe.com/v1/${p}`, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${sk}`, ...(body ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) }, body });
      if (b.op === 'buy') {
        const g = (await catalogOf(request)).find(x => x.id === b.game);
        if (!g || !g.paid) return json({ error: 'That game is free.' }, 400);
        if (g.comingSoon) return json({ error: "That game isn't out yet." }, 400);
        if (owns(me.user, g.id)) return json({ owned: true, me: pub(me.user) });
        const origin = new URL(request.url).origin;
        const r = await stripe('checkout/sessions', new URLSearchParams({ mode: 'payment', 'line_items[0][quantity]': '1', 'line_items[0][price_data][currency]': g.currency || 'eur', 'line_items[0][price_data][unit_amount]': String(g.priceCents), 'line_items[0][price_data][product_data][name]': `${g.name} (DB10)`, success_url: `${origin}/bought.html?ok=1`, cancel_url: `${origin}/bought.html?ok=0`, client_reference_id: key(myName), 'metadata[user]': key(myName), 'metadata[game]': g.id }));
        const s = await r.json().catch(() => ({})); if (!r.ok || !s.url) return json({ error: 'The shop is unavailable right now.' }, 502);
        return json({ url: s.url, session: s.id });
      }
      const sid = String(b.session || ''); if (!/^cs_[A-Za-z0-9_]{10,200}$/.test(sid)) return json({ error: 'Unknown purchase.' }, 400);
      const r = await stripe(`checkout/sessions/${sid}`), s = await r.json().catch(() => ({}));
      if (!r.ok || !s.metadata || s.metadata.user !== key(myName)) return json({ error: 'Unknown purchase.' }, 400);
      if (s.payment_status !== 'paid') return json({ paid: false });
      const u = await update(myName, x => { x.owned = x.owned || []; if (x.owned.includes(s.metadata.game)) return false; x.owned.push(s.metadata.game); });
      return json({ paid: true, me: pub(u) });
    }
    if (b.op === 'mod') {
      if (!isAdmin(myName)) return json({ error: 'Only admins can do that.' }, 403);
      const a = String(b.action || '');
      if (['hide', 'unhide', 'delete'].includes(a)) {
        const gone = [];
        const out = await editFeed(l => { const i = l.findIndex(p => p.id === b.id); if (i < 0) return { error: 'That post is gone.' }; const p = l[i];
          if (a === 'delete') { if (p.img) gone.push(imgPath(p.id)); l.splice(i, 1); } else { p.hidden = a === 'hide'; if (a === 'unhide') p.reports = []; } return { ok: true }; });
        await removeBlobs(gone); return json(out, out.error ? 400 : 200);
      }
      if (a === 'unrelease') { // take a released build down again (the game goes back to the catalog's state)
        const game = String(b.game || ''); if (!GAME.test(game)) return json({ error: 'Unknown game.' }, 400);
        await editJson(RELEASES, r => { if (!(game in r)) return false; delete r[game]; }, () => ({}));
        await removeBlobs(await listPaths(`db10/paid/${game}/`)); return json({ ok: true });
      }
      if (a === 'ban' || a === 'unban' || a === 'gift') {
        if (!NAME.test(other)) return json({ error: 'Check the name.' }, 400);
        if (a === 'gift' && !GAME.test(String(b.game || ''))) return json({ error: 'Unknown game.' }, 400);
        const u = await update(other, x => { if (a === 'gift') { x.owned = x.owned || []; if (x.owned.includes(b.game)) return false; x.owned.push(b.game); } else { x.banned = a === 'ban'; if (a === 'ban') x.tokens = []; } });
        if (!u) return json({ error: `There's no player called ${other}.` }, 404);
        if (a === 'ban') await editFeed(l => { l.forEach(p => { if (key(p.name) === key(other)) p.hidden = true; }); });
        return json({ ok: true });
      }
      return json({ error: 'Unknown action.' }, 400);
    }
    if (b.op === 'review' || b.op === 'save') {
      const game = String(b.game || '');
      if (!GAME.test(game)) return json({ error: 'Unknown game.' }, 400);
      if (b.op === 'save') {
        const data = String(b.data || ''); if (data.length > 1_500_000) return json({ error: 'That save is too big for the cloud.' }, 413);
        const at = Date.now(), p = `db10/saves/${key(myName)}/${game}.json`, { etag } = await readJson(p);
        await writeJson(p, { data, at, device: String(b.device || '').slice(0, 40) }, etag); return json({ at });
      }
      const text = clean(String(b.text || '').replace(/\s+/g, ' ').trim().slice(0, 400)), p = `db10/reviews/${game}.json`;
      for (let i = 0; i < 5; i++) {
        const { v, etag } = await readJson(p), list = (v || []).filter(r => key(r.name) !== key(myName));
        list.push({ name: myName, up: !!b.up, text, at: Date.now() });
        try { await writeJson(p, list.slice(-500), etag); return json(reviewView(list)); }
        catch (e) { if (e instanceof BlobPreconditionFailedError || /precondition/i.test(e && e.message)) continue; throw e; }
      }
      return json({ error: 'Busy, try again.' }, 503);
    }
    if (b.op === 'post') {
      const text = clean(String(b.text || '').trim().slice(0, 500)), game = GAME.test(String(b.game || '')) ? b.game : '';
      const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(b.image || ''));
      if (b.image && !m) return json({ error: 'That picture type is not supported.' }, 400);
      if (m && m[2].length > 3_000_000) return json({ error: 'That picture is too big (2 MB max).' }, 413);
      if (!text && !m) return json({ error: 'Write something or add a picture.' }, 400);
      const { v } = await readJson(FEED); const last = (v || []).filter(p => key(p.name) === key(myName)).pop();
      if (last && Date.now() - last.at < 20_000) return json({ error: 'Wait a few seconds before posting again.' }, 429);
      const id = Date.now().toString(36) + crypto.randomBytes(4).toString('hex');
      if (m) await writeBin(imgPath(id), Buffer.from(m[2], 'base64'), m[1]);
      const post = { id, name: myName, game, text, img: !!m, w: Math.round(+b.w || 0) || null, h: Math.round(+b.h || 0) || null, at: Date.now(), likes: [] };
      await editFeed(list => { list.push(post); });
      return json({ post: postView(post, myName) });
    }
    if (b.op === 'report') {
      const out = await editFeed(l => { const p = l.find(x => x.id === b.id); if (!p) return { error: 'That post is gone.' }; p.reports = [...new Set([...(p.reports || []), key(myName)])]; return { ok: true }; });
      return json(out, out.error ? 400 : 200);
    }
    if (b.op === 'like' || b.op === 'delpost') {
      const id = String(b.id || ''); if (!POST_ID.test(id)) return json({ error: 'Unknown post.' }, 400);
      const out = await editFeed(list => {
        const i = list.findIndex(p => p.id === id); if (i < 0) return { error: 'That post is gone.' };
        const p = list[i];
        if (b.op === 'delpost') { if (key(p.name) !== key(myName) && !isAdmin(myName)) return { error: 'You can only delete your own posts.' }; list.splice(i, 1); return { ok: true }; }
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
