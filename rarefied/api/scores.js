/*
  Rarefied leaderboards (adapted from STANDSTILL's).
    GET  /api/scores?board=ten            → { board, top: [{ name, value }], count }
    POST /api/scores { board, name, value } → { board, top, count, rank, best }
  Boards: ten, endless, daily-YYYY-MM-DD, each optionally with a world suffix (-mine, -obby, -heist, -football, -abyss, -time); stored under rarefied-v2/ (the v1 boards were retired when the climb was rebalanced). Value = altitude in metres, higher is better; each name keeps its best.
  One private Vercel Blob file per board, written with ETag checks so simultaneous posts can't overwrite each other.
  Without BLOB_READ_WRITE_TOKEN (local dev) scores live in memory.
*/
import { get, put, BlobPreconditionFailedError } from '@vercel/blob';

const KEEP = 200, SHOW = 10;
const validBoard = b => typeof b === 'string' && /^(ten|endless|daily-\d{4}-\d{2}-\d{2})(-(mine|obby|heist|football|abyss|time))?$/.test(b);
const cleanName = n => String(n ?? '').toUpperCase().replace(/[^A-Z0-9 _-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 12) || 'ANON';
const validValue = v => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1e13;

function insert(list, name, value) {
  const old = list.find(e => e.name === name);
  if (old) { if (value > old.value) { old.value = value; old.at = Date.now(); } }
  else list.push({ name, value, at: Date.now() });
  list.sort((a, b) => b.value - a.value || a.at - b.at);
  return list.slice(0, KEEP);
}

const memory = new Map();
const store = process.env.BLOB_READ_WRITE_TOKEN ? {
  async read(board) {
    const r = await get(`rarefied-v2/${board}.json`, { access: 'private', useCache: false });
    if (!r || r.statusCode !== 200) return { list: [], etag: null };
    return { list: JSON.parse(await new Response(r.stream).text()), etag: r.blob.etag };
  },
  async write(board, list, etag) {
    await put(`rarefied-v2/${board}.json`, JSON.stringify(list), {
      access: 'private', contentType: 'application/json', addRandomSuffix: false,
      allowOverwrite: !!etag, ...(etag ? { ifMatch: etag } : {}),
    });
  },
} : {
  async read(board) { return { list: structuredClone(memory.get(board) || []), etag: 'mem' }; },
  async write(board, list) { memory.set(board, list); },
};

// Open to any origin so the one-file version of the game (opened from a phone or computer) can use the boards too.
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type' };
const json = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store', ...CORS } });
export function OPTIONS() { return new Response(null, { status: 204, headers: CORS }); }
const view = (board, list) => ({ board, top: list.slice(0, SHOW).map(({ name, value }) => ({ name, value })), count: list.length });

export async function GET(request) {
  const board = new URL(request.url).searchParams.get('board');
  if (!validBoard(board)) return json({ error: 'unknown board' }, 400);
  try { const { list } = await store.read(board); return json(view(board, list)); }
  catch { return json({ error: 'storage unavailable' }, 503); }
}

export async function POST(request) {
  let body;
  try { body = await request.json(); } catch { return json({ error: 'bad json' }, 400); }
  const board = body && body.board, name = cleanName(body && body.name), value = body && body.value;
  if (!validBoard(board)) return json({ error: 'unknown board' }, 400);
  if (!validValue(value)) return json({ error: 'bad value' }, 400);
  const v = Math.round(value);
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const { list, etag } = await store.read(board);
      const next = insert(list, name, v);
      await store.write(board, next, etag);
      const i = next.findIndex(e => e.name === name);
      return json({ ...view(board, next), rank: i >= 0 ? i + 1 : null, best: i >= 0 ? next[i].value : v });
    } catch (e) {
      if (e instanceof BlobPreconditionFailedError || /precondition|already exists/i.test(e && e.message)) continue;
      return json({ error: 'storage unavailable' }, 503);
    }
  }
  return json({ error: 'busy, try again' }, 503);
}
