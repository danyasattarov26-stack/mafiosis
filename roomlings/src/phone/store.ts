import { pack, RoomData, unpack } from '../room/data';
import { goodPhoto } from '../room/photo';

/** the scanned room stays on this phone, so it only has to be scanned once */
const open = () => new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open('roomlings', 1); r.onupgradeneeded = () => r.result.createObjectStore('rooms'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
async function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try { return await new Promise<T>((ok, no) => { const t = db.transaction('rooms', mode), r = f(t.objectStore('rooms')); t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error); }); } finally { db.close(); }
}
export async function saveRoom(d: RoomData) { const room = await pack(d); await run('readwrite', s => s.put({ room, photo: d.photo || null }, 'mine')); }
export async function loadRoom(): Promise<RoomData | null> {
  try { const x: any = await run('readonly', s => s.get('mine')); if (!x) return null; const d = await unpack(x.room); d.photo = goodPhoto(x.photo) || undefined; return d; } catch { return null; }
}
