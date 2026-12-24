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
    Social:   GET ?op=activity (friends' and your news) · ?op=event (this week's challenge)
    Creators: POST { op: 'submit', name, tagline, description, genre, cover } → { game } then upload its build with ?op=upload&game=<id>
              GET ?op=extra (community games: live ones, plus your own and, for admins, every pending one) · ?op=cover&id=
              POST { op: 'review', id, approve } (admins)
    Admins (names in DB10_ADMINS): POST { op: 'mod', action: hide|unhide|delete|ban|unban|gift|unrelease, id?, name?, game? }
              POST ?op=upload&game=&version=&part=&total=&size= (raw bytes, ≤4 MB a part) releases a game build
  One private Vercel Blob file per account (db10/users/<name>.json), written with ETag checks.
  Passwords are stored as scrypt hashes, sign-in tokens as SHA-256 hashes. Online status doesn't touch the
  server: launchers announce it to friends peer-to-peer (Nostr relays), so the store is only used for accounts.
  Without BLOB_READ_WRITE_TOKEN (local dev) accounts live in memory.
*/
import crypto from 'node:crypto';
// compressed responses carry a weak tag (W/"…") that a conditional write never matches
const strongTag = t => String(t || '').replace(/^W\//, '').replace(/-gzip"$|-br"$/, '"');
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
// Redis (Upstash) holds accounts, chats, feeds and pictures; file storage keeps only paid game builds
const KV_URL = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL, KV_TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const HAS_KV = !!(KV_URL && KV_TOKEN);
async function kv(...cmd) {
  const r = await fetch(KV_URL, { method: 'POST', headers: { authorization: `Bearer ${KV_TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify(cmd) });
  const j = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
  if (!r.ok || j.error) throw new Error(`KV: ${j.error || r.status}`);
  return j.result;
}
// each value is "<version>\n<json>"; a write names the version it read, like a file's etag ('*' = only if new)
const KV_SET = `local cur = redis.call('GET', KEYS[1])
local v = 0
if cur then v = tonumber(string.match(cur, '^(%d+)\\n')) or 0 end
if ARGV[1] == '*' then if cur then return -1 end
elseif ARGV[1] ~= '' and tonumber(ARGV[1]) ~= v then return 0 end
redis.call('SET', KEYS[1], (v + 1) .. '\\n' .. ARGV[2])
return 1`;
async function kvRead(p) {
  const s = await kv('GET', p); if (s == null) return { v: null, etag: null };
  const i = s.indexOf('\n'); return { v: JSON.parse(s.slice(i + 1)), etag: s.slice(0, i) };
}
async function kvWrite(p, v, etag) {
  const r = await kv('EVAL', KV_SET, '1', p, etag ? String(etag) : '*', JSON.stringify(v));
  if (r === 0) throw new Error('precondition failed'); if (r === -1) throw new Error('precondition failed: already exists');
}
const onBlob = p => p.startsWith('db10/paid/');
const store = HAS_KV ? {
  async read(n) { const { v, etag } = await kvRead(`db10/users/${key(n)}.json`); return { user: v, etag }; },
  async write(n, user, etag) { await kvWrite(`db10/users/${key(n)}.json`, user, etag); },
} : process.env.BLOB_READ_WRITE_TOKEN ? {
  async read(n) {
    const r = await get(`db10/users/${key(n)}.json`, { access: 'private', useCache: false, headers: { 'accept-encoding': 'identity' } });
    if (!r || r.statusCode !== 200) return { user: null, etag: null };
    return { user: JSON.parse(await new Response(r.stream).text()), etag: strongTag(r.blob.etag) };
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
  let hiccups = 0;
  for (let i = 0; i < 8; i++) {
    if (i) await new Promise(r => setTimeout(r, Math.min(1200, 80 * 2 ** i) * (0.5 + Math.random())));
    try {
      const { user, etag } = await store.read(n);
      if (!user) return null;
      const out = fn(user); if (out === false) return user;
      await store.write(n, user, etag); return user;
    } catch (e) {
      if (e instanceof BlobPreconditionFailedError || /precondition/i.test(e && e.message)) continue; // someone else wrote it: wait, then try again
      if (++hiccups <= 2) { console.warn('account update retry', n, e && e.message); continue; } // brief storage hiccup
      throw e;
    }
  }
  throw new Error('busy');
}
// small JSON files beside the accounts: reviews per game, cloud saves per player and game
async function readJson(p) {
  if (HAS_KV) return kvRead(p);
  if (!process.env.BLOB_READ_WRITE_TOKEN) { const v = memory.get(p); return { v: v ? structuredClone(v) : null, etag: v ? 'mem' : null }; }
  const r = await get(p, { access: 'private', useCache: false, headers: { 'accept-encoding': 'identity' } });
  if (!r || r.statusCode !== 200) return { v: null, etag: null };
  return { v: JSON.parse(await new Response(r.stream).text()), etag: strongTag(r.blob.etag) };
}
async function writeJson(p, v, etag) {
  if (HAS_KV) return kvWrite(p, v, etag);
  if (!process.env.BLOB_READ_WRITE_TOKEN) { memory.set(p, structuredClone(v)); return; }
  await put(p, JSON.stringify(v), { access: 'private', contentType: 'application/json', addRandomSuffix: false, allowOverwrite: !!etag, ...(etag ? { ifMatch: etag } : {}) });
}
const GAME = /^[a-z0-9-]{2,40}$/;
const POST_ID = /^[a-z0-9]{6,30}$/, FEED = 'db10/community/feed.json';
const postView = (p, n) => ({ id: p.id, name: p.name, game: p.game, text: p.text, img: !!p.img, clip: p.clip || null, w: p.w, h: p.h, at: p.at, likes: p.likes.length, liked: !!n && p.likes.includes(key(n)), ...(isAdmin(n) ? { reports: (p.reports || []).length, hidden: !!p.hidden } : {}) });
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
  if (HAS_KV && !onBlob(p)) {
    const s = await kv('GET', p); if (s == null || !s.startsWith('b:')) return null;
    const i = s.indexOf('\n'), buf = Buffer.from(s.slice(i + 1), 'base64');
    return { stream: new Blob([buf]).stream(), type: s.slice(2, i), size: buf.length };
  }
  if (!HAS_BLOB) { const v = memory.get(p); return v ? { stream: new Blob([v.buf]).stream(), type: v.type, size: v.buf.length } : null; }
  const r = await get(p, { access: 'private' });
  return r && r.statusCode === 200 ? { stream: r.stream, type: r.blob.contentType, size: r.blob.size } : null;
}
async function writeBin(p, buf, type) {
  if (HAS_KV && !onBlob(p)) { await kv('SET', p, `b:${type}\n${Buffer.from(buf).toString('base64')}`); return; }
  if (!HAS_BLOB) { memory.set(p, { buf, type }); return; }
  await put(p, buf, { access: 'private', contentType: type, addRandomSuffix: false, allowOverwrite: true });
}
async function removeBlobs(paths) {
  paths = paths.filter(Boolean); if (!paths.length) return;
  if (HAS_KV) { const k = paths.filter(p => !onBlob(p)); for (let i = 0; i < k.length; i += 100) await kv('DEL', ...k.slice(i, i + 100)); paths = paths.filter(onBlob); if (!paths.length) return; }
  if (!HAS_BLOB) { paths.forEach(p => memory.delete(p)); return; }
  for (let i = 0; i < paths.length; i += 100) await del(paths.slice(i, i + 100)).catch(() => {});
}
async function listPaths(prefix) {
  if (HAS_KV && !onBlob(prefix)) { const out = []; let c = '0'; do { const [n, keys] = await kv('SCAN', c, 'MATCH', `${prefix}*`, 'COUNT', '1000'); out.push(...keys); c = String(n); } while (c !== '0'); return out; }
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
// news for the friends feed: one shared log of the latest events
const ACT = 'db10/activity.json';
async function logEvent(ev) { try { await editJson(ACT, l => { l.push({ ...ev, at: Date.now() }); l.splice(0, Math.max(0, l.length - 400)); }); } catch { /* news is a bonus */ } }
// weekly challenges: one a week, in turn (weeks start on Monday 00:00 UTC)
const CHALLENGES = [
  { game: 'rarefied', board: 'best', goal: 5000, icon: '🏔️', text: 'Climb 5 km in one run of Rarefied' },
  { game: 'moonhop', board: 'best', goal: 1500, icon: '🌙', text: 'Score 1,500 points in Moonhop' },
  { game: 'road-dodger', board: 'best', goal: 800, icon: '🚗', text: 'Score 800 in Road Dodger 3D' },
  { game: 'moonhop', board: 'best', goal: 3000, icon: '🚀', text: 'Score 3,000 points in Moonhop' },
  { game: 'rarefied', board: 'best', goal: 15000, icon: '🛰️', text: 'Climb 15 km in one run of Rarefied' },
  { game: 'road-dodger', board: 'best', goal: 1500, icon: '🏁', text: 'Score 1,500 in Road Dodger 3D' },
];
const WEEK_MS = 7 * 864e5, WEEK0 = Date.UTC(2026, 0, 5); // a Monday
const weekNow = () => Math.floor((Date.now() - WEEK0) / WEEK_MS);
const challengeOf = w => ({ week: w, ends: WEEK0 + (w + 1) * WEEK_MS, ...CHALLENGES[((w % CHALLENGES.length) + CHALLENGES.length) % CHALLENGES.length] });
// points: earned with daily quests (three a day for each game you have), spent in the points shop on looks for your profile
// rarer looks take real grinding: a good day of quests is a few hundred points
const PRICE = { common: 300, rare: 1200, epic: 3500, legendary: 9000, mythic: 25000 };
const RARITY = {"frame-galaxy": "legendary", "frame-lava": "epic", "frame-glitch": "mythic", "banner-cherry": "rare", "banner-matrix": "epic", "banner-storm": "legendary", "title-clipper": "rare", "title-prankster": "epic", "frame-silver": "common", "frame-gold": "rare", "frame-toxic": "rare", "frame-neon": "epic", "frame-ice": "epic", "frame-fire": "legendary", "frame-rainbow": "legendary", "frame-royal": "mythic", "banner-sunset": "common", "banner-ocean": "common", "banner-forest": "rare", "banner-carbon": "rare", "banner-desert": "epic", "banner-space": "epic", "banner-synthwave": "legendary", "banner-aurora": "mythic", "color-cyan": "common", "color-pink": "common", "color-lime": "common", "color-gold": "rare", "color-flame": "legendary", "color-rainbow": "mythic", "title-rookie": "common", "title-owl": "rare", "title-sharp": "rare", "title-speed": "epic", "title-collector": "epic", "title-og": "legendary", "title-legend": "mythic"};
const SHOP = [
  ['frame-silver', 'frame', 'Silver frame', 150], ['frame-gold', 'frame', 'Gold frame', 400], ['frame-toxic', 'frame', 'Toxic frame', 500], ['frame-neon', 'frame', 'Neon frame', 600],
  ['frame-ice', 'frame', 'Ice frame', 700], ['frame-fire', 'frame', 'Fire frame', 900], ['frame-rainbow', 'frame', 'Rainbow frame', 1200], ['frame-royal', 'frame', 'Royal frame', 1500],
  ['banner-sunset', 'banner', 'Sunset', 200], ['banner-ocean', 'banner', 'Ocean', 200], ['banner-forest', 'banner', 'Forest', 250], ['banner-carbon', 'banner', 'Carbon', 300],
  ['banner-desert', 'banner', 'Desert', 400], ['banner-space', 'banner', 'Deep space', 500], ['banner-synthwave', 'banner', 'Synthwave', 800], ['banner-aurora', 'banner', 'Aurora', 900],
  ['color-cyan', 'color', 'Cyan name', 150], ['color-pink', 'color', 'Pink name', 150], ['color-lime', 'color', 'Lime name', 150], ['color-gold', 'color', 'Gold name', 250],
  ['color-flame', 'color', 'Flame name', 500], ['color-rainbow', 'color', 'Rainbow name', 1000],
  ['frame-galaxy', 'frame', 'Galaxy frame', 0], ['frame-lava', 'frame', 'Lava frame', 0], ['frame-glitch', 'frame', 'Glitch frame', 0], ['banner-cherry', 'banner', 'Cherry blossom', 0], ['banner-matrix', 'banner', 'Code rain', 0], ['banner-storm', 'banner', 'Thunderstorm', 0],
  ['title-clipper', 'title', 'Clip machine', 0], ['title-prankster', 'title', 'Certified prankster', 0],
  ['title-rookie', 'title', 'Rookie', 50], ['title-owl', 'title', 'Night owl', 200], ['title-sharp', 'title', 'Sharpshooter', 300], ['title-speed', 'title', 'Speedrunner', 300],
  ['title-collector', 'title', 'Collector', 400], ['title-og', 'title', 'DB10 OG', 800], ['title-legend', 'title', 'Legend', 1500],
].map(([id, type, name]) => ({ id, type, name, rarity: RARITY[id], price: PRICE[RARITY[id]] })).sort((a, b) => a.price - b.price);
const SLOTS = ['frame', 'banner', 'color', 'title'], LOOKS = 'db10/looks.json', START_PTS = 100;
const DAY = 864e5, dayNow = () => Math.floor(Date.now() / DAY);
const hash = s => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
const ptsOf = u => (u.pts ?? START_PTS);
// today's quests for one game: always one for play time, then one to two more from what the game has
function questsOf(g, day, u) {
  const r = hash(`${day}:${g.id}`), out = [];
  const t = r % 3; out.push({ type: 'play', goal: [10, 20, 30][t], pts: [30, 50, 80][t], text: `Play ${g.name} for ${[10, 20, 30][t]} minutes` });
  const bd = (g.boards || [])[0], goals = bd && (g.questGoals || {})[bd.id];
  if (bd) { const n = 1 + ((r >>> 4) % 3); out.push({ type: 'runs', goal: n, pts: 20 * n + 20, text: n === 1 ? `Finish a ${bd.id === 'wins' ? 'match' : 'run'} of ${g.name}` : `Finish ${n} ${bd.id === 'wins' ? 'matches' : 'runs'} of ${g.name}` }); }
  if (goals && goals.length) { const k = (r >>> 8) % goals.length, s = goals[k]; out.push({ type: 'score', goal: s, pts: [80, 120, 180][k] || 120, text: `Get ${s.toLocaleString('en')}${bd.unit === 'm' ? ' m' : bd.unit === 'pts' ? ' points' : ''} in one go in ${g.name}` }); }
  else if ((g.achievements || []).length > ((u.ach || {})[g.id] || []).length) out.push({ type: 'ach', goal: 1, pts: 100, text: `Unlock an achievement in ${g.name}` });
  else if (out.length < 3) out.push({ type: 'play2', goal: 45, pts: 120, text: `Play ${g.name} for 45 minutes in total` });
  if (out.length < 3) out.push({ type: 'launch', goal: 1, pts: 20, text: `Start ${g.name} today` });
  return out.slice(0, 3).map((q, i) => ({ ...q, id: `${day}:${g.id}:${i}` }));
}
// what the player did today, per game; a new UTC day starts from nothing
const todayOf = u => { const d = dayNow(); if (!u.q || u.q.d !== d) u.q = { d, g: {}, c: [] }; return u.q; };
const progOf = (u, gid) => { const q = todayOf(u); return (q.g[gid] = q.g[gid] || { m: 0, r: 0, s: null, a: 0, l: 0 }); };
const haveOf = (q, p) => ({ play: Math.floor(p.m), play2: Math.floor(p.m), runs: p.r, score: p.s ?? 0, ach: p.a, launch: p.l })[q.type];
function questView(g, u) {
  const q = todayOf(u), p = q.g[g.id] || { m: 0, r: 0, s: null, a: 0, l: 0 };
  return questsOf(g, q.d, u).map(x => ({ ...x, have: Math.min(x.goal, haveOf(x, p) || 0), done: (haveOf(x, p) || 0) >= x.goal, claimed: q.c.includes(x.id) }));
}
const lookOf = u => { const e = u.equip || {}; return { f: e.frame || '', c: e.color || '', t: e.title ? (SHOP.find(i => i.id === e.title) || {}).name || '' : '' }; };
const setLook = u => { const k = key(u.name), look = lookOf(u), lvl = levelOf(xpOf(u)); if (lvl > 1) look.l = lvl; return editJson(LOOKS, l => { if (look.f || look.c || look.t || look.l) l[k] = look; else if (l[k]) delete l[k]; else return false; }, () => ({})).catch(() => null); };
// analytics: what players do, one file a day; admins see it in the launcher's ANALYTICS tab.
// Never message text, passwords or notes: only what was done, in which game, and when.
const ANA = d => `db10/analytics/${d}.json`;
const TRACK_OPS = new Set(['signup', 'login', 'logout', 'deleteaccount', 'get', 'buy', 'score', 'achieve', 'played', 'claim', 'shopbuy', 'equip', 'giftpts', 'grantpts', 'post', 'review', 'like', 'add', 'accept', 'remove', 'msg', 'submit', 'profile', 'clipput']);
const CLIENT_EV = new Set(['open', 'tab', 'page', 'install', 'uninstall', 'launch', 'wish', 'big']);
const FIELDS = ['game', 'board', 'score', 'item', 'slot', 'amount', 'to', 'seconds', 'tab', 'mode', 'up', 'ids', 'v', 'os'];
const pick = o => { const r = {}; for (const f of FIELDS) { let v = o[f]; if (v === undefined || v === null || v === '') continue; if (Array.isArray(v)) v = v.slice(0, 10).map(x => String(x).slice(0, 40)); else if (typeof v === 'string') v = v.slice(0, 60); else if (typeof v !== 'number' && typeof v !== 'boolean') continue; r[f] = v; } return r; };
async function track(list) { if (!list.length) return; try { await editJson(ANA(dayNow()), l => { l.push(...list); if (l.length > 20000) l.splice(0, l.length - 20000); }); } catch { /* analytics never blocks */ } }
async function analytics(day) {
  const today = dayNow(), days = Array.from({ length: 14 }, (_, i) => today - 13 + i);
  const files = await Promise.all(days.map(d => readJson(ANA(d)).then(r => r.v || []).catch(() => [])));
  const games = {}, players = {}, perDay = days.map((d, i) => {
    const l = files[i], act = new Set(), guests = new Set(); let mins = 0, launches = 0, signups = 0;
    for (const e of l) {
      const guest = String(e.n).startsWith('guest-'); (guest ? guests : act).add(key(e.n));
      if (e.t === 'played') mins += (e.seconds || 0) / 60; if (e.t === 'launch') launches++; if (e.t === 'signup') signups++;
      if (e.game) { const g = (games[e.game] = games[e.game] || { mins: 0, launches: 0, gets: 0, installs: 0, scores: 0, players: new Set() }); g.players.add(key(e.n)); if (e.t === 'played') g.mins += (e.seconds || 0) / 60; if (e.t === 'launch') g.launches++; if (e.t === 'get') g.gets++; if (e.t === 'install') g.installs++; if (e.t === 'score') g.scores++; }
      if (!guest) { const p = (players[key(e.n)] = players[key(e.n)] || { name: e.n, events: 0, mins: 0, last: 0, first: e.at }); p.events++; p.last = Math.max(p.last, e.at); if (e.t === 'played') p.mins += (e.seconds || 0) / 60; }
    }
    return { day: d, events: l.length, players: act.size, guests: guests.size, mins: Math.round(mins), launches, signups };
  });
  const pick7 = perDay.slice(-7), uniq = n => new Set(files.slice(-n).flat().filter(e => !String(e.n).startsWith('guest-')).map(e => key(e.n))).size;
  const sel = days.includes(day) ? day : today, list = files[days.indexOf(sel)] || [];
  return {
    accounts: (await listPaths('db10/users/')).length, active1: perDay[13].players, active7: uniq(7), active14: uniq(14),
    signups7: pick7.reduce((t, d) => t + d.signups, 0), mins7: pick7.reduce((t, d) => t + d.mins, 0), launches7: pick7.reduce((t, d) => t + d.launches, 0),
    days: perDay, games: Object.entries(games).map(([id, g]) => ({ id, ...g, mins: Math.round(g.mins), players: g.players.size })).sort((a, b) => b.mins - a.mins || b.launches - a.launches),
    players: Object.values(players).map(p => ({ ...p, mins: Math.round(p.mins) })).sort((a, b) => b.last - a.last).slice(0, 200),
    day: sel, log: list.slice(-3000).reverse(),
  };
}
// games made by players: submitted, reviewed by an admin, then in the store for everyone
const CGAMES = 'db10/community-games.json', CID = /^c-[a-z0-9-]{2,40}$/;
const cgameView = (c, origin) => ({ id: c.id, name: c.name, tagline: c.tagline, description: c.description, genre: c.genre, creator: c.creator, status: c.status, community: true,
  features: [`Made by ${c.creator}, a DB10 player`, c.tagline].filter(Boolean), news: [{ date: new Date(c.liveAt || c.at).toISOString().slice(0, 10), text: c.status === 'live' ? 'Added to DB10.' : 'Waiting for review.' }],
  version: c.version || '', size: c.size || 0, zip: c.version ? `${origin}/api/account?op=download&game=${c.id}` : '', url: '', price: 'Free',
  image: `${origin}/api/account?op=cover&id=${c.id}&v=${c.coverAt || 0}`, icon: `${origin}/api/account?op=cover&id=${c.id}&v=${c.coverAt || 0}`, comingSoon: !c.version });
// 🎬 shared clips: short videos kept in parts. Space is small, so only the newest ones stay (24 in all, 6 a player)
const CLIPS = 'db10/clips/index.json', CLIP_MAX = 4_000_000, CLIP_PART = 1_200_000, CLIPS_ALL = 24, CLIPS_EACH = 6;
const clipPath = (id, i) => `db10/clips/${id}/${i}`, clipKeys = c => [...Array.from({ length: c.n }, (_, i) => clipPath(c.id, i)), imgPath(c.id)];
const clipView = c => ({ id: c.id, name: c.name, game: c.game, title: c.title, type: c.type, size: c.size, secs: c.secs, w: c.w, h: c.h, at: c.at });
async function dropClips(test) { const gone = []; await editJson(CLIPS, l => { gone.length = 0; for (let i = l.length - 1; i >= 0; i--) if (test(l[i])) gone.push(...l.splice(i, 1)); return gone.length ? true : false; }).catch(() => null); await removeBlobs(gone.flatMap(clipKeys)); return gone.length; }
// ☁️ save folders of games from anywhere (Steam, your PC…): zipped by the launcher, kept in parts, one version per game
const FS_PART = 1_200_000, FS_GAME = 8_000_000, FS_ALL = 20_000_000, fsIndex = n => `db10/saves/${key(n)}/files.json`, fsPath = (n, g, v, i) => `db10/saves/${key(n)}/f-${g}/${v}/${i}`;
// ⭐ levels: minutes played + every achievement (DB10's own for any game, and each game's)
const GACH = new Set(['start', 'h1', 'h10', 'h50', 'h100', 's10', 'week', 'long', 'clip', 'owl']);
const xpOf = u => Object.values(u.ga || {}).reduce((t, g) => t + (g.m || 0) + (g.ids || []).length * 50, 0) + Object.values(u.ach || {}).reduce((t, a) => t + a.length * 75, 0);
const levelOf = xp => Math.floor(Math.sqrt(xp / 60)) + 1; // level 2 after an hour, 5 after 16, 10 after 81
const showOf = u => ({ games: (u.show || {}).games || [], status: (u.show || {}).status || '', accent: (u.show || {}).accent || '' });
async function deleteAccount(u) {
  const n = u.name, k = key(n), gone = [];
  for (const o of new Set([...u.friends, ...u.incoming, ...u.outgoing])) await update(o, x => { x.friends = without(x.friends, n); x.incoming = without(x.incoming, n); x.outgoing = without(x.outgoing, n); }).catch(() => {});
  await editFeed(list => { for (let i = list.length - 1; i >= 0; i--) if (key(list[i].name) === k) { if (list[i].img) gone.push(imgPath(list[i].id)); list.splice(i, 1); } });
  for (const p of [...await listPaths('db10/reviews/'), ...await listPaths('db10/boards/')]) {
    await editJson(p, l => { const before = l.length; for (let i = l.length - 1; i >= 0; i--) if (key(l[i].name) === k) l.splice(i, 1); return l.length !== before; }).catch(() => {});
  }
  await editJson(AVATARS, a => { if (!(k in a)) return false; delete a[k]; }, () => ({}));
  await editJson(LOOKS, a => { if (!(k in a)) return false; delete a[k]; }, () => ({})).catch(() => null);
  await editJson(ACT, l => { const n0 = l.length; for (let i = l.length - 1; i >= 0; i--) if (key(l[i].name) === k || key(l[i].other) === k) l.splice(i, 1); return l.length !== n0; }).catch(() => {});
  await dropClips(c => key(c.name) === k);
  const chats = (await listPaths('db10/chat/')).filter(p => p.split('/').pop().replace('.json', '').split('__').includes(k));
  await removeBlobs([...gone, ...chats, ...await listPaths(`db10/saves/${k}/`), `db10/avatars/${k}`, `db10/users/${k}.json`]);
  if (!HAS_BLOB) memory.delete(k);
}
const reviewView = list => ({ up: list.filter(r => r.up).length, down: list.filter(r => !r.up).length, list: list.slice().sort((a, b) => b.at - a.at).slice(0, 30) });
const pub = u => ({ events: u.events || [], name: u.name, created: u.created, friends: u.friends, incoming: u.incoming, outgoing: u.outgoing, bio: u.bio || '', avatar: u.avatar || 0, owned: u.owned || [], unread: u.unread || {}, ach: u.ach || {}, admin: isAdmin(u.name), pts: ptsOf(u), inv: u.inv || [], equip: u.equip || {}, gifts: (u.gifts || []).slice(-20), ga: Object.fromEntries(Object.entries(u.ga || {}).map(([g, x]) => [g, x.ids || []])), xp: Math.round(xpOf(u)), lvl: levelOf(xpOf(u)), show: showOf(u) });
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
    if (op === 'avatars') { const [a, l] = await Promise.all([readJson(AVATARS), readJson(LOOKS)]); return json({ avatars: a.v || {}, looks: l.v || {} }); }
    if (op === 'shop') return json({ items: SHOP });
    if (op === 'clip') { const c = ((await readJson(CLIPS)).v || []).find(x => x.id === q.get('id')); return c ? json({ clip: clipView(c) }) : json({ error: 'This clip is gone. Only the newest clips are kept.' }, 404); }
    if (op === 'clipdata') {
      const c = ((await readJson(CLIPS)).v || []).find(x => x.id === q.get('id')); if (!c) return json({ error: 'Not found.' }, 404);
      let i = 0; const stream = new ReadableStream({ async pull(ctl) { if (i >= c.n) return ctl.close(); const b = await readBin(clipPath(c.id, i++)); if (!b) return ctl.error(new Error('part missing')); ctl.enqueue(new Uint8Array(await new Response(b.stream).arrayBuffer())); } });
      return new Response(stream, { headers: { 'content-type': c.type, 'cache-control': 'public, max-age=86400, s-maxage=86400', 'x-content-type-options': 'nosniff', ...CORS } });
    }
    if (op === 'fslist' || op === 'fsget') {
      const me = await whoAmI(request); if (!me) return json({ error: 'Please sign in again.' }, 401);
      const l = (await readJson(fsIndex(me.user.name))).v || {};
      if (op === 'fslist') return json({ saves: l });
      const f = l[game], i = +q.get('i'); if (!f || f.v !== q.get('v') || !(i >= 0 && i < f.n)) return json({ error: 'That save is gone.' }, 404);
      const b = await readBin(fsPath(me.user.name, game, f.v, i)); if (!b) return json({ error: 'That save is damaged.' }, 404);
      return json({ data: Buffer.from(await new Response(b.stream).arrayBuffer()).toString('base64') });
    }
    if (op === 'cover') { const id = q.get('id') || ''; return CID.test(id) ? image(await readBin(`db10/cgames/${id}/cover`), 'public, max-age=86400') : json({ error: 'Not found.' }, 404); }
    if (op === 'event') {
      const c = challengeOf(weekNow()), done = (await readJson(`db10/events/${c.week}.json`)).v || [];
      const me = await whoAmI(request).catch(() => null);
      return json({ ...c, done: done.length, names: done.slice(0, 30), me: !!me && done.some(n => key(n) === key(me.user.name)) });
    }
    if (op === 'extra') {
      const me = await whoAmI(request).catch(() => null), origin = new URL(request.url).origin;
      const l = ((await readJson(CGAMES)).v || []).filter(c => c.status === 'live' || (me && (isAdmin(me.user.name) || key(c.creator) === key(me.user.name)) && c.status === 'pending'));
      return json({ games: l.map(c => cgameView(c, origin)) });
    }
    if (op === 'activity') {
      const me = await whoAmI(request); if (!me) return json({ error: 'Please sign in again.' }, 401);
      const mine = new Set([...me.user.friends, me.user.name].map(key));
      const l = ((await readJson(ACT)).v || []).filter(e => mine.has(key(e.name)) || e.type === 'newgame' || (e.passed || []).some(n => key(n) === key(me.user.name)) || key(e.to) === key(me.user.name));
      return json({ events: l.slice(-60).reverse() });
    }
    if (op === 'analytics') {
      const me = await whoAmI(request); if (!me || !isAdmin(me.user.name)) return json({ error: 'Only admins can see analytics.' }, 403);
      return json(await analytics(Number(q.get('day')) || dayNow()));
    }
    if (op === 'pcs') { const me = await whoAmI(request); if (!me) return json({ error: 'Please sign in again.' }, 401); return json({ pcs: me.user.pcs || [] }); }
    if (op === 'devkeys') { const me = await whoAmI(request); if (!me) return json({ error: 'Please sign in again.' }, 401); return json({ keys: me.user.devkeys || [] }); }
    if (op === 'key') { // a player's current launcher key, so friends can check who a spectate request really comes from
      const n = q.get('name') || ''; const { user } = NAME.test(n) ? await store.read(n) : { user: null };
      return json({ pk: (user && user.pk) || null, pks: [...new Set([user && user.pk, ...((user && user.pcs) || []).map(c => c.pk)].filter(Boolean))] });
    }
    if (op === 'releases') return json({ releases: (await readJson(RELEASES)).v || {} });
    if (op === 'profile') {
      const n = q.get('name') || ''; const { user } = NAME.test(n) ? await store.read(n) : { user: null };
      if (!user) return json({ error: 'There is no player with that name.' }, 404);
      return json({ profile: { name: user.name, bio: user.bio || '', avatar: user.avatar || 0, created: user.created, friends: user.friends.length, admin: isAdmin(user.name), banned: !!user.banned, equip: user.equip || {}, look: lookOf(user), xp: Math.round(xpOf(user)), lvl: levelOf(xpOf(user)), ach: Object.values(user.ach || {}).reduce((t, a) => t + a.length, 0) + Object.values(user.ga || {}).reduce((t, g) => t + (g.ids || []).length, 0), show: { ...showOf(user), games: showOf(user).games.map(g => ({ ...g, m: Math.round(((user.ga || {})[g.id] || {}).m || 0) })) } } });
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
      let g = (await catalogOf(request)).find(x => x.id === game), rel = ((await readJson(RELEASES)).v || {})[game];
      if (CID.test(game)) {
        const c = ((await readJson(CGAMES)).v || []).find(x => x.id === game);
        if (c && c.status !== 'live') { const me = await whoAmI(request); if (!me || !(isAdmin(me.user.name) || key(me.user.name) === key(c.creator))) return json({ error: 'That game is waiting for review.' }, 403); }
        g = c; rel = c && c.version ? { version: c.version, parts: c.parts, size: c.size } : null;
      }
      if (!g || !rel) return json({ error: 'That game has no download yet.' }, 404);
      if (g.paid) { const me = await whoAmI(request); if (!me) return json({ error: 'Please sign in to download this game.' }, 401); if (!owns(me.user, g.id)) return json({ error: 'Buy the game first.' }, 403); }
      // a paused download asks for the rest with "Range: bytes=N-"; skip the bytes it already has
      const m = /^bytes=(\d+)-$/.exec(request.headers.get('range') || ''); let skip = m ? Math.min(+m[1], rel.size) : 0; const from = skip;
      let i = 0;
      const body = new ReadableStream({ async pull(c) {
        for (;;) {
          if (i >= rel.parts) { c.close(); return; }
          const b = await readBin(`db10/paid/${game}/${rel.version}/${i++}`); if (!b) { c.error(new Error('A part of the download is missing.')); return; }
          let u = new Uint8Array(await new Response(b.stream).arrayBuffer());
          if (skip >= u.length) { skip -= u.length; continue; }
          if (skip) { u = u.subarray(skip); skip = 0; }
          c.enqueue(u); return;
        }
      } });
      const h = { 'content-type': 'application/zip', 'content-length': String(rel.size - from), 'accept-ranges': 'bytes', 'cache-control': 'no-store', ...CORS };
      if (m) h['content-range'] = `bytes ${from}-${rel.size - 1}/${rel.size}`;
      return new Response(body, { status: m ? 206 : 200, headers: h });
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

async function handlePost(request) {
  const uq = new URL(request.url).searchParams;
  if (uq.get('op') === 'upload') { // an admin releases a game build, in parts of up to 4 MB
    try {
      const me = await whoAmI(request), game = uq.get('game') || '';
      let sub = null;
      if (me && CID.test(game)) { sub = ((await readJson(CGAMES)).v || []).find(x => x.id === game); if (!sub || (!isAdmin(me.user.name) && key(sub.creator) !== key(me.user.name))) return json({ error: 'That submission is not yours.' }, 403); }
      else if (!me || !isAdmin(me.user.name)) return json({ error: 'Only admins can release games.' }, 403);
      if (me.user.banned) return json({ error: 'This account has been banned.' }, 403);
      const version = uq.get('version') || '', part = +uq.get('part'), total = +uq.get('total'), size = +uq.get('size');
      if (sub && size > 150_000_000) return json({ error: 'Games can be up to 150 MB.' }, 413);
      if (!GAME.test(game) || !/^[\w.-]{1,30}$/.test(version) || !(total >= 1 && total <= 300) || !(part >= 0 && part < total) || !Number.isInteger(part)) return json({ error: 'Bad upload.' }, 400);
      const buf = Buffer.from(await request.arrayBuffer()); if (!buf.length || buf.length > 4_200_000) return json({ error: 'Bad upload part.' }, 400);
      await writeBin(`db10/paid/${game}/${version}/${part}`, buf, 'application/octet-stream');
      if (part < total - 1) return json({ ok: true });
      for (let i = 0; i < total; i++) if (!(await listPaths(`db10/paid/${game}/${version}/${i}`)).length) return json({ error: `Part ${i + 1} is missing. Upload again.` }, 400);
      if (sub) await editJson(CGAMES, l => { const c = l.find(x => x.id === game); if (!c) return false; Object.assign(c, { version, parts: total, size, upAt: Date.now() }); if (!isAdmin(me.user.name)) c.status = 'pending'; });
      else await editJson(RELEASES, r => { r[game] = { version, parts: total, size, at: Date.now() }; }, () => ({}));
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
        const u = await update(myName, x => { x.ach = x.ach || {}; const have = new Set(x.ach[g.id] || []); added = ids.filter(i => !have.has(i)); if (!added.length) return false; x.ach[g.id] = [...have, ...added]; progOf(x, g.id).a += added.length; });
        if (added.length) await logEvent({ type: 'achieve', name: myName, game: g.id, ids: added });
        return json({ added, me: pub(u) });
      }
      const bd = (g.boards || []).find(x => x.id === b.board), score = Number(b.score);
      if (!bd || !Number.isFinite(score)) return json({ error: 'Unknown board.' }, 400);
      const low = bd.order === 'asc'; let passed = [], old = null;
      await update(myName, x => { const p = progOf(x, g.id); p.r += 1; if (bd === (g.boards || [])[0]) p.s = p.s === null ? score : low ? Math.min(p.s, score) : Math.max(p.s, score); }).catch(() => null);
      const improved = await editJson(`db10/boards/${g.id}/${bd.id}.json`, l => {
        const i = l.findIndex(r => key(r.name) === key(myName)); if (i >= 0 && !(low ? score < l[i].score : score > l[i].score)) return false;
        old = i >= 0 ? l[i].score : null;
        passed = l.filter(r => key(r.name) !== key(myName) && (old === null || (low ? r.score < old : r.score > old)) && (low ? r.score > score : r.score < score)).map(r => r.name).slice(0, 10);
        if (i >= 0) l.splice(i, 1); l.push({ name: myName, score, at: Date.now() }); l.sort((x, y) => (low ? x.score - y.score : y.score - x.score)); l.length = Math.min(l.length, 200); return true;
      });
      let challenge = false;
      if (improved !== false) {
        await logEvent({ type: 'score', name: myName, game: g.id, board: bd.id, score, passed });
        const c = challengeOf(weekNow());
        if (c.game === g.id && c.board === bd.id && (low ? score <= c.goal : score >= c.goal)) {
          const fresh = await editJson(`db10/events/${c.week}.json`, l => { if (l.some(n => key(n) === key(myName))) return false; l.push(myName); return true; });
          if (fresh !== false) { challenge = true; await update(myName, x => { x.events = [...new Set([...(x.events || []), c.week])]; }); await logEvent({ type: 'event', name: myName, game: g.id, text: c.text }); }
        }
      }
      return json({ improved: improved !== false, challenge });
    }
    if (b.op === 'setdevkey') { const pk = String(b.pk || ''); if (!/^[0-9a-f]{64}$/.test(pk)) return json({ error: 'Bad key.' }, 400); await update(myName, x => { x.devkeys = [...(x.devkeys || []).filter(k => k !== pk), pk].slice(-6); }); return json({ ok: true }); }
    if (b.op === 'setpc') { // this PC, so your phone can list it, and wake it through another of your devices at home
      const id = String(b.id || ''), pk = String(b.pk || ''); if (!/^[a-z0-9]{8,24}$/.test(id) || !/^[0-9a-f]{64}$/.test(pk)) return json({ error: 'Bad PC.' }, 400);
      const nics = [].concat(b.nics || []).slice(0, 4).map(n => ({ mac: String(n.mac || '').toLowerCase(), bcast: String(n.bcast || '') })).filter(n => /^([0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(n.mac) && n.mac !== '00:00:00:00:00:00' && /^\d{1,3}(\.\d{1,3}){3}$/.test(n.bcast));
      const pcEntry = { id, pk, name: clean(String(b.name || 'PC').slice(0, 30)), os: String(b.os || '').slice(0, 10), nics, seen: Date.now() };
      await update(myName, x => { const old = (x.pcs || []).find(c => c.id === id); if (old && old.pk === pk && old.name === pcEntry.name && JSON.stringify(old.nics) === JSON.stringify(nics) && Date.now() - old.seen < 864e5) return false; x.pcs = [...(x.pcs || []).filter(c => c.id !== id), pcEntry].slice(-6); });
      return json({ ok: true });
    }
    if (b.op === 'forgetpc') { const id = String(b.id || ''); await update(myName, x => { x.pcs = (x.pcs || []).filter(c => c.id !== id); }); return json({ ok: true }); }
    if (b.op === 'setkey') { const pk = String(b.pk || ''); if (!/^[0-9a-f]{64}$/.test(pk)) return json({ error: 'Bad key.' }, 400); await update(myName, x => { if (x.pk === pk) return false; x.pk = pk; }); return json({ ok: true }); }
    if (b.op === 'quests') { // today's quests for every game in your library
      const cat = await catalogOf(request), mine = new Set(me.user.owned || []), have = new Set([].concat(b.have || []).map(String));
      const games = cat.filter(g => !g.comingSoon && !g.external && (mine.has(g.id) || have.has(g.id)));
      const u = structuredClone(me.user); todayOf(u);
      return json({ day: u.q.d, ends: (u.q.d + 1) * DAY, pts: ptsOf(u), quests: Object.fromEntries(games.map(g => [g.id, questView(g, u)])) });
    }
    if (b.op === 'clipput') { // one part of a clip; the last one makes it visible
      const id = String(b.id || ''), n = +b.n, i = +b.i, type = ['video/webm', 'video/mp4'].includes(b.type) ? b.type : null;
      if (!POST_ID.test(id) || !type || !Number.isInteger(n) || !Number.isInteger(i) || n < 1 || n > 4 || i < 0 || i >= n) return json({ error: 'Bad clip.' }, 400);
      const buf = Buffer.from(String(b.data || ''), 'base64'); if (!buf.length || buf.length > CLIP_PART) return json({ error: 'That clip is too big to share.' }, 413);
      const mine = ((await readJson(CLIPS)).v || []); if (mine.some(c => c.id === id)) return json({ error: 'That clip is already shared.' }, 409);
      const last = mine.filter(c => key(c.name) === key(myName)).pop(); if (last && Date.now() - last.at < 20_000) return json({ error: 'Wait a few seconds before sharing another clip.' }, 429);
      const own = `${key(myName)}-${id}`.toLowerCase(); // parts wait under your own name until the clip is complete, so nobody can write into someone else's
      const tmp = k => `db10/clips/tmp/${own}/${k}`; await writeBin(tmp(i), buf, type); if (HAS_KV) await kv('EXPIRE', tmp(i), '900').catch(() => null);
      if (i < n - 1) return json({ ok: true });
      const parts = await Promise.all(Array.from({ length: n }, (_, k) => readBin(tmp(k)))); if (parts.some(x => !x)) return json({ error: 'Part of the clip got lost. Try again.' }, 400);
      const size = parts.reduce((t, x) => t + x.size, 0); if (size > CLIP_MAX) { await removeBlobs(parts.map((_, k) => tmp(k))); return json({ error: 'That clip is too big to share.' }, 413); }
      const im = imageData(b.poster, 400_000), num = (v, max) => Math.max(0, Math.min(max, Math.round(+v || 0)));
      for (let k = 0; k < n; k++) await writeBin(clipPath(id, k), Buffer.from(await new Response(parts[k].stream).arrayBuffer()), type);
      if (im) await writeBin(imgPath(id), im.buf, im.type);
      const c = { id, name: myName, game: GAME.test(String(b.game || '')) ? b.game : '', title: clean(String(b.title || '').replace(/\s+/g, ' ').trim().slice(0, 80)), n, type, size, secs: num(b.secs, 120), w: num(b.w, 4000), h: num(b.h, 4000), at: Date.now() };
      const gone = []; await editJson(CLIPS, l => { gone.length = 0; l.push(c); const own2 = l.filter(x => key(x.name) === key(myName)); for (const x of own2.slice(0, Math.max(0, own2.length - CLIPS_EACH))) gone.push(...l.splice(l.indexOf(x), 1)); while (l.length > CLIPS_ALL) gone.push(l.shift()); });
      await removeBlobs([...parts.map((_, k) => tmp(k)), ...gone.flatMap(clipKeys)]);
      return json({ clip: clipView(c) });
    }
    if (b.op === 'delclip') { const n = await dropClips(c => c.id === b.id && (key(c.name) === key(myName) || isAdmin(myName))); return json(n ? { ok: true } : { error: 'You can only delete your own clips.' }, n ? 200 : 400); }
    if (b.op === 'fsput') { // one part of a zipped save folder; the last one replaces the old version
      const game = String(b.game || ''), v = String(b.v || ''), n = +b.n, i = +b.i;
      if (!GAME.test(game) || !/^[a-z0-9]{6,20}$/.test(v) || !Number.isInteger(n) || !Number.isInteger(i) || n < 1 || n > 7 || i < 0 || i >= n) return json({ error: 'Bad save.' }, 400);
      const buf = Buffer.from(String(b.data || ''), 'base64'); if (!buf.length || buf.length > FS_PART) return json({ error: 'That save is too big for the cloud.' }, 413);
      const p = k => fsPath(myName, game, v, k); await writeBin(p(i), buf, 'application/zip');
      if (i < n - 1) return json({ ok: true });
      const parts = await Promise.all(Array.from({ length: n }, (_, k) => readBin(p(k)))), size = parts.reduce((t, x) => t + (x ? x.size : 0), 0); let err = parts.some(x => !x) ? 'Part of the save got lost.' : size > FS_GAME ? 'That save is too big for the cloud (8 MB).' : null, old = null;
      const meta = { v, n, size, at: Date.now(), device: String(b.device || '').slice(0, 40), pc: String(b.pc || '').slice(0, 40), rel: String(b.rel || '').slice(0, 300), hash: String(b.hash || '').slice(0, 64), name: String(b.gname || '').slice(0, 60) };
      if (!err) await editJson(fsIndex(myName), l => { err = null; old = l[game] || null; const all = Object.entries(l).reduce((t, [g, x]) => t + (g === game ? 0 : x.size), size); if (all > FS_ALL) { err = 'Your cloud is full (20 MB). Remove a cloud save from another game first.'; return false; } l[game] = meta; }, () => ({}));
      if (err) { await removeBlobs(parts.map((_, k) => p(k))); return json({ error: err }, 413); }
      if (old && old.v !== v) await removeBlobs(Array.from({ length: old.n }, (_, k) => fsPath(myName, game, old.v, k)));
      return json({ save: meta });
    }
    if (b.op === 'fsdel') { const game = String(b.game || ''); let old = null; await editJson(fsIndex(myName), l => { old = l[game]; if (!old) return false; delete l[game]; }, () => ({})); if (old) await removeBlobs(Array.from({ length: old.n }, (_, k) => fsPath(myName, game, old.v, k))); return json({ ok: true }); }
    if (b.op === 'gsync') { // the launcher's own achievements and play time, for your level (kept per game, the highest wins)
      const added = {}; let first = false; const before = levelOf(xpOf(me.user));
      const u = await update(myName, x => {
        for (const k of Object.keys(added)) delete added[k]; first = !x.ga; x.ga = x.ga || {}; let ch = first;
        for (const [g, v] of Object.entries(b.games || {}).slice(0, 200)) {
          if (!GAME.test(g) || !v || typeof v !== 'object' || (!x.ga[g] && Object.keys(x.ga).length >= 200)) continue;
          const o = x.ga[g] || { m: 0, ids: [] }, m = Math.max(o.m, Math.min(300000, Math.round(+v.m || 0))), ids = [...new Set([...o.ids, ...[].concat(v.ids || []).filter(i => GACH.has(i))])], neu = ids.filter(i => !o.ids.includes(i));
          if (m !== o.m || neu.length) { x.ga[g] = { m, ids }; ch = true; if (neu.length) added[g] = neu; }
        }
        return ch ? undefined : false;
      });
      const lvl = levelOf(xpOf(u)); if (lvl !== before || first) await setLook(u);
      return json({ me: pub(u), added, first, up: lvl > before ? lvl : 0 });
    }
    if (b.op === 'show') { // what your profile shows off
      const games = [].concat(b.games || []).slice(0, 3).filter(g => g && GAME.test(String(g.id || ''))).map(g => ({ id: g.id, name: clean(String(g.name || '').slice(0, 60)) }));
      const u = await update(myName, x => { x.show = { games, status: clean(String(b.status || '').replace(/\s+/g, ' ').trim().slice(0, 60)), accent: /^#[0-9a-f]{6}$/i.test(b.accent || '') ? b.accent : '' }; });
      return json({ me: pub(u) });
    }
    if (b.op === 'played') { // the launcher says how long a game was open (at most 4 hours at a time)
      const g = (await catalogOf(request)).find(x => x.id === b.game); if (!g) return json({ error: 'Unknown game.' }, 400);
      const secs = Math.max(0, Math.min(4 * 3600, Number(b.seconds) || 0));
      const u = await update(myName, x => { const p = progOf(x, g.id); p.m += secs / 60; p.l = 1; });
      return json({ quests: questView(g, u), pts: ptsOf(u) });
    }
    if (b.op === 'claim') {
      const g = (await catalogOf(request)).find(x => x.id === b.game); if (!g) return json({ error: 'Unknown game.' }, 400);
      let err = null, got = 0;
      const u = await update(myName, x => { const q = questView(g, x).find(y => y.id === b.id); if (!q) { err = 'That quest is over. A new day brings new quests.'; return false; } if (q.claimed) { err = 'Already claimed.'; return false; } if (!q.done) { err = 'Finish the quest first.'; return false; } x.q.c.push(q.id); got = q.pts; x.pts = ptsOf(x) + q.pts; });
      if (err) return json({ error: err }, 400);
      return json({ got, quests: questView(g, u), me: pub(u) });
    }
    if (b.op === 'grantpts') { // admins hand out points to anyone (negative takes them away)
      if (!isAdmin(myName)) return json({ error: 'Only admins can give out points.' }, 403);
      const to = String(b.name || '').trim(), amount = Math.trunc(Number(b.amount)), note = clean(String(b.note || '').replace(/\s+/g, ' ').trim().slice(0, 80));
      if (!NAME.test(to)) return json({ error: 'Type a player name.' }, 400);
      if (!amount || Math.abs(amount) > 1000000) return json({ error: 'Give between 1 and 1,000,000 points (or a minus number to take some).' }, 400);
      let now = 0, real = to;
      const ok = await update(to, x => { real = x.name; x.pts = Math.max(0, ptsOf(x) + amount); now = x.pts; if (amount > 0) x.gifts = [...(x.gifts || []), { from: 'DB10', amount, note, at: Date.now() }].slice(-20); });
      if (!ok) return json({ error: 'There is no player with that name.' }, 404);
      await logEvent({ type: 'grant', name: myName, to: real, amount });
      return json({ ok: true, to: real, amount, pts: now });
    }
    if (b.op === 'giftpts') { // send some of your points to a friend (up to 1,000 a day)
      const to = String(b.name || ''), amount = Math.floor(Number(b.amount));
      if (!has(me.user.friends, to)) return json({ error: 'You can only gift points to friends.' }, 400);
      if (!(amount >= 10 && amount <= 1000)) return json({ error: 'Gift between 10 and 1,000 points.' }, 400);
      const them = me.user.friends.find(f => key(f) === key(to)), note = clean(String(b.note || '').replace(/\s+/g, ' ').trim().slice(0, 80));
      let err = null;
      const u = await update(myName, x => { const d = dayNow(); if (!x.gave || x.gave.d !== d) x.gave = { d, n: 0 }; if (x.gave.n + amount > 1000) { err = `You can gift ${1000 - x.gave.n} more points today.`; return false; } if (ptsOf(x) < amount) { err = `You only have ${ptsOf(x)} points.`; return false; } x.pts = ptsOf(x) - amount; x.gave.n += amount; });
      if (err) return json({ error: err }, 400);
      const ok = await update(them, x => { x.pts = ptsOf(x) + amount; x.gifts = [...(x.gifts || []), { from: myName, amount, note, at: Date.now() }].slice(-20); });
      if (!ok) { await update(myName, x => { x.pts = ptsOf(x) + amount; x.gave.n -= amount; }); return json({ error: 'There is no player with that name.' }, 404); }
      await logEvent({ type: 'gift', name: myName, to: them, amount });
      return json({ me: pub(u), to: them, amount });
    }
    if (b.op === 'shopbuy') {
      const it = SHOP.find(i => i.id === b.item); if (!it) return json({ error: "That item isn't in the shop." }, 400);
      let err = null;
      const u = await update(myName, x => { x.inv = x.inv || []; if (x.inv.includes(it.id)) { err = 'You already have it.'; return false; } if (ptsOf(x) < it.price) { err = `You need ${it.price - ptsOf(x)} more points.`; return false; } x.pts = ptsOf(x) - it.price; x.inv.push(it.id); });
      if (err) return json({ error: err }, 400);
      return json({ me: pub(u) });
    }
    if (b.op === 'equip') {
      if (!SLOTS.includes(b.slot)) return json({ error: 'Bad slot.' }, 400);
      const it = b.item ? SHOP.find(i => i.id === b.item && i.type === b.slot) : null;
      if (b.item && (!it || !(me.user.inv || []).includes(it.id))) return json({ error: "You don't have that yet." }, 400);
      const u = await update(myName, x => { x.equip = { ...(x.equip || {}) }; if (it) x.equip[b.slot] = it.id; else delete x.equip[b.slot]; });
      await setLook(u);
      return json({ me: pub(u) });
    }
    if (b.op === 'get') { // add a game to the player's library (free games; a paid one needs buying first)
      let g = (await catalogOf(request)).find(x => x.id === b.game);
      if (!g && CID.test(String(b.game || ''))) g = ((await readJson(CGAMES)).v || []).find(x => x.id === b.game && x.status === 'live');
      if (!g || g.comingSoon) return json({ error: "That game isn't available." }, 400);
      if (g.paid && !owns(me.user, g.id)) return json({ error: 'Buy the game first.' }, 403);
      let err = null; // a game with a points price costs that many points (admins get it free)
      const u = await update(myName, x => { x.owned = x.owned || []; if (x.owned.includes(g.id)) return false; if (g.pts && !isAdmin(myName)) { if (ptsOf(x) < g.pts) { err = `You need ${g.pts - ptsOf(x)} more points. Finish daily quests to earn them.`; return false; } x.pts = ptsOf(x) - g.pts; } x.owned.push(g.id); });
      if (err) return json({ error: err }, 400);
      return json({ me: pub(u || me.user) });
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
    if (b.op === 'submit') {
      const name = clean(String(b.name || '').trim().slice(0, 40)), tagline = clean(String(b.tagline || '').trim().slice(0, 100)), description = clean(String(b.description || '').trim().slice(0, 1500)), genre = String(b.genre || 'Action').slice(0, 30);
      if (name.length < 2) return json({ error: 'Give your game a name.' }, 400);
      const cover = imageData(b.cover, 1_600_000); if (!cover) return json({ error: 'Add a cover picture (JPEG, PNG or WebP, up to 1 MB).' }, 400);
      const list = (await readJson(CGAMES)).v || [];
      if (list.filter(c => key(c.creator) === key(myName) && c.status === 'pending').length >= 3 && !isAdmin(myName)) return json({ error: 'You have 3 games waiting for review already.' }, 429);
      const id = `c-${name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'game'}-${crypto.randomBytes(2).toString('hex')}`;
      await writeBin(`db10/cgames/${id}/cover`, cover.buf, cover.type);
      await editJson(CGAMES, l => { l.push({ id, name, tagline, description, genre, creator: myName, status: 'pending', at: Date.now(), coverAt: Date.now() }); });
      return json({ game: id });
    }
    if (b.op === 'approve') {
      if (!isAdmin(myName)) return json({ error: 'Only admins can do that.' }, 403);
      let c = null;
      await editJson(CGAMES, l => { c = l.find(x => x.id === b.id); if (!c) return false; c.status = b.approve ? 'live' : 'rejected'; if (b.approve) c.liveAt = Date.now(); });
      if (!c) return json({ error: 'Unknown game.' }, 404);
      if (b.approve) await logEvent({ type: 'newgame', name: c.creator, game: c.id, title: c.name });
      return json({ ok: true, status: c.status });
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
      const clip = b.clip ? ((await readJson(CLIPS)).v || []).find(c => c.id === b.clip && key(c.name) === key(myName)) : null;
      if (b.clip && !clip) return json({ error: 'That clip is gone.' }, 400);
      if (!text && !m && !clip) return json({ error: 'Write something or add a picture.' }, 400);
      const { v } = await readJson(FEED); const last = (v || []).filter(p => key(p.name) === key(myName)).pop();
      if (last && Date.now() - last.at < 20_000) return json({ error: 'Wait a few seconds before posting again.' }, 429);
      const id = Date.now().toString(36) + crypto.randomBytes(4).toString('hex');
      if (m) await writeBin(imgPath(id), Buffer.from(m[2], 'base64'), m[1]);
      const post = { id, name: myName, game, text, img: !!m, clip: clip ? clip.id : null, w: Math.round(+b.w || 0) || null, h: Math.round(+b.h || 0) || null, at: Date.now(), likes: [] };
      await editFeed(list => { list.push(post); });
      await logEvent({ type: 'post', name: myName, game, id });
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
        if (b.op === 'delpost') { if (key(p.name) !== key(myName) && !isAdmin(myName)) return { error: 'You can only delete your own posts.' }; list.splice(i, 1); return { ok: true, clip: p.clip }; }
        p.likes = p.likes.includes(key(myName)) ? p.likes.filter(x => x !== key(myName)) : [...p.likes, key(myName)];
        return { post: postView(p, myName) };
      });
      if (out.clip) await dropClips(c => c.id === out.clip);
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
      await logEvent({ type: 'friend', name: myName, other: theirName });
      await update(theirName, u => { u.outgoing = without(u.outgoing, myName); u.incoming = without(u.incoming, myName); if (!has(u.friends, myName)) u.friends.push(myName); });
      return json({ me: pub(mine) });
    }
    if (b.op === 'decline' || b.op === 'remove') {
      mine = await update(myName, u => { u.incoming = without(u.incoming, theirName); u.outgoing = without(u.outgoing, theirName); u.friends = without(u.friends, theirName); });
      await update(theirName, u => { u.incoming = without(u.incoming, myName); u.outgoing = without(u.outgoing, myName); u.friends = without(u.friends, myName); });
      return json({ me: pub(mine) });
    }
    return json({ error: 'Unknown request.' }, 400);
  } catch (e) { console.error('account', b && b.op, e && (e.stack || e.message)); return json({ error: 'Accounts are unavailable right now. Try again in a moment.' }, 503); }
}

export async function POST(request) {
  if (new URL(request.url).searchParams.get('op')) return handlePost(request);
  let b = null; try { b = await request.clone().json(); } catch { /* handlePost answers it */ }
  const tok = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  if (b && b.op === 'track') { // the launcher's own events: opened, tabs, store pages, installs, launches
    const me = tok ? await whoAmI(request).catch(() => null) : null, dev = String(b.dev || '').replace(/[^a-z0-9]/gi, '').slice(0, 12);
    const n = me ? me.user.name : dev ? `guest-${dev}` : null; if (!n) return json({ ok: true });
    await track([].concat(b.events || []).slice(0, 40).filter(e => e && CLIENT_EV.has(e.t)).map(e => ({ n, t: e.t, ...pick(e), at: Math.min(Date.now(), Number(e.at) || Date.now()) })));
    return json({ ok: true });
  }
  const res = await handlePost(request);
  if (b && res.status === 200 && TRACK_OPS.has(b.op)) {
    const n = b.op === 'signup' || b.op === 'login' ? String(b.name || '').trim() : tok.split('.')[0];
    const extra = ['add', 'accept', 'remove', 'msg', 'giftpts'].includes(b.op) ? { to: b.name } : {};
    if (NAME.test(n)) await track([{ n, t: b.op, ...pick({ ...b, ...extra }), at: Date.now() }]);
  }
  return res;
}
