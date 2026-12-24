// 🎬 Clips: keeps recording the stream into memory, throwing away anything older than ~30 seconds.
// Press save and the last 30 seconds become a video file. Nothing is written until you save.
// The recorder makes one endless file: a header, then pieces that each know their time since the start. save() keeps the
// header and the newest pieces, then rewrites their times to begin at 0 (or the video would freeze until "minute 12").
export function clipType() {
  if (typeof MediaRecorder === 'undefined') return null;
  return ['video/webm;codecs=vp8,opus', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4;codecs=avc1,mp4a', 'video/mp4'].find(t => { try { return MediaRecorder.isTypeSupported(t); } catch { return false; } }) || null;
}
export function makeClipper(stream, secs = 30, type = clipType(), bits = 5_000_000) {
  if (!type || !stream) return null;
  let rec = null, head = null, parts = []; const started = Date.now();
  try { rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: bits, audioBitsPerSecond: 128_000, videoKeyFrameIntervalDuration: 1000 }); }
  catch { try { rec = new MediaRecorder(stream, { mimeType: type }); } catch { return null; } }
  const keep = (secs + 6) * 1000; // a little more than needed, so there's always a full picture to begin with
  rec.ondataavailable = e => { if (!e.data || !e.data.size) return; if (!head) { head = e.data; return; } parts.push({ at: Date.now(), b: e.data }); while (parts.length && parts[0].at < Date.now() - keep) parts.shift(); };
  rec.start(1000);
  return {
    type, ext: type.includes('mp4') ? 'mp4' : 'webm',
    get seconds() { return Math.min(secs, Math.round((Date.now() - started) / 1000)); },
    async save() {
      if (!rec || rec.state !== 'recording') return null;
      await new Promise(r => { const f = rec.ondataavailable; rec.ondataavailable = e => { f(e); rec.ondataavailable = f; r(); }; try { rec.requestData(); } catch { r(); } setTimeout(r, 800); });
      if (!head) return null;
      const h = new Uint8Array(await head.arrayBuffer()), t = new Uint8Array(await new Blob(parts.map(p => p.b)).arrayBuffer());
      const out = type.includes('mp4') ? cutMp4(h, t, secs) : cutWebm(h, t, secs);
      return out && new Blob(out, { type: type.split(';')[0] });
    },
    stop() { if (rec) { rec.ondataavailable = null; try { rec.stop(); } catch { /* done */ } } rec = null; parts = []; head = null; },
  };
}
const cat = (...l) => { const o = new Uint8Array(l.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of l) { o.set(x, i); i += x.length; } return o; };
const be = (n, len) => { const o = new Uint8Array(len); for (let i = len - 1; i >= 0; i--) { o[i] = n % 256; n = Math.floor(n / 256); } return o; };
const rd = (b, i, len) => { let n = 0; for (let k = 0; k < len; k++) n = n * 256 + b[i + k]; return n; };

/* ----- WebM: a header, then "clusters", each with its own start time ----- */
const vlen = f => { for (let i = 0; i < 8; i++) if (f & (0x80 >> i)) return i + 1; return 0; };
function el(b, i) { // one element: where its content starts and how long it is (-1: not said)
  const il = vlen(b[i]), sl = il && vlen(b[i + il]); if (!il || !sl || i + il + sl > b.length) return null;
  let n = b[i + il] & (0xff >> sl), all = n === (0xff >> sl); for (let k = 1; k < sl; k++) { const x = b[i + il + k]; n = n * 256 + x; if (x !== 0xff) all = false; }
  return { id: rd(b, i, il), at: i, data: i + il + sl, len: all ? -1 : n };
}
function clusters(b) {
  const out = [];
  for (let i = 0; i < b.length - 12; i++) {
    if (b[i] !== 0x1F || b[i + 1] !== 0x43 || b[i + 2] !== 0xB6 || b[i + 3] !== 0x75) continue;
    const c = el(b, i), t = c && el(b, c.data); if (t && t.id === 0xE7 && t.len > 0 && t.len <= 8) out.push({ at: i, data: c.data, tcAt: t.data, tcLen: t.len, time: rd(b, t.data, t.len) });
  }
  out.forEach((c, k) => { c.end = k + 1 < out.length ? out[k + 1].at : b.length; });
  return out;
}
function blocks(b, c) { // the pictures and sounds of a cluster: track, time and whether it's a full picture
  const out = []; let i = c.data;
  while (i < c.end) {
    const e = el(b, i); if (!e || e.len < 0 || e.data + e.len > c.end) break;
    if (e.id === 0xA0) { const k = kids(b, e), g = k.find(x => x.id === 0xA1); if (g) { const n = vlen(b[g.data]); out.push({ track: b[g.data] & (0xff >> n), time: c.time + ((rd(b, g.data + n, 2) << 16) >> 16), key: !k.some(x => x.id === 0xFB) }); } }
    if (e.id === 0xA3) { const n = vlen(b[e.data]), rel = (rd(b, e.data + n, 2) << 16) >> 16; out.push({ track: b[e.data] & (0xff >> n), time: c.time + rel, key: !!(b[e.data + n + 2] & 0x80) }); }
    i = e.data + e.len; c.stop = i;
  }
  return out;
}
function kids(b, e) { const out = []; let i = e.data; const end = e.len < 0 ? b.length : e.data + e.len; while (i < end) { const k = el(b, i); if (!k) break; out.push(k); if (k.len < 0) break; i = k.data + k.len; } return out; }
export function cutWebm(h, t, secs) {
  const joined = cat(h, t), whole = clusters(joined), first = whole[0]; if (!first) return null;
  const all = whole.map(c => ({ c, bl: blocks(joined, c) }));
  const seg = kids(joined, { data: 0, len: first.at }).find(e => e.id === 0x18538067); if (!seg) return null;
  const top = kids(joined, { data: seg.data, len: first.at - seg.data }), info = top.find(e => e.id === 0x1549A966), tracks = top.find(e => e.id === 0x1654AE6B); if (!info || !tracks) return null;
  let vid = 1; for (const tr of kids(joined, tracks)) if (tr.id === 0xAE) { const k = kids(joined, tr), type = k.find(x => x.id === 0x83), num = k.find(x => x.id === 0xD7); if (type && num && joined[type.data] === 1) vid = joined[num.data]; }
  let list = all.filter(x => x.bl.length);
  for (let k = list.length - 1; k > 0; k--) if (list[k].c.time - list[k - 1].c.time > 5000) { list = list.slice(k); break; } // a hole: everything before it was thrown away
  if (!list.length) return null;
  const last = Math.max(...list.at(-1).bl.map(x => x.time)), starts = list.map((x, i) => ({ i, v: x.bl.find(y => y.track === vid) })).filter(x => x.v && x.v.key);
  if (!starts.length) return null;
  const from = starts.filter(x => list[x.i].c.time <= last - secs * 1000).pop() || starts[0]; list = list.slice(from.i);
  const t0 = list[0].c.time, dur = last - t0 + 33;
  // header with a length, and an index of where each second is, so players can show the time and jump around
  const keepInfo = kids(joined, info).filter(e => e.id !== 0x4489).map(e => joined.subarray(e.at, e.data + e.len)), f64 = new Uint8Array(8); new DataView(f64.buffer).setFloat64(0, dur);
  const infoBody = cat(...keepInfo, new Uint8Array([0x44, 0x89, 0x88]), f64), size8 = n => { const x = be(n, 8); x[0] = 0x01; return x; };
  const infoEl = cat(new Uint8Array([0x15, 0x49, 0xA9, 0x66]), size8(infoBody.length), infoBody), tracksEl = joined.subarray(tracks.at, tracks.data + tracks.len);
  const cueN = list.filter(x => { const v = x.bl.find(y => y.track === vid); return v && v.key; }), cuesLen = 12 + cueN.length * 19; let pos = infoEl.length + tracksEl.length + cuesLen; const cues = [], body = [];
  for (const x of list) {
    const c = x.c, bytes = joined.slice(c.at, c.stop), rel = c.time - t0; bytes.set(be(rel, c.tcLen), c.tcAt - c.at);
    // say how long the cluster is (the recorder leaves it open), so no player has to guess
    const inner = bytes.subarray(c.data - c.at), fixed = cat(new Uint8Array([0x1F, 0x43, 0xB6, 0x75]), size8(inner.length), inner);
    if (cueN.includes(x)) cues.push(new Uint8Array([0xBB, 0x91, 0xB3, 0x84, ...be(rel, 4), 0xB7, 0x89, 0xF7, 0x81, vid, 0xF1, 0x84, ...be(pos, 4)]));
    body.push(fixed); pos += fixed.length;
  }
  const cuesEl = cat(new Uint8Array([0x1C, 0x53, 0xBB, 0x6B]), size8(cues.length * 19), ...cues);
  return [joined.subarray(0, seg.at), new Uint8Array([0x18, 0x53, 0x80, 0x67]), size8(pos), infoEl, tracksEl, cuesEl, ...body];
}
/* ----- MP4 (Safari): a header, then "moof" pieces with a start time per track ----- */
export function cutMp4(h, t, secs) {
  const b = cat(h, t), name = i => String.fromCharCode(b[i], b[i + 1], b[i + 2], b[i + 3]);
  const boxes = (from, to) => { const out = []; let i = from; while (i + 8 <= to) { const len = rd(b, i, 4); if (len < 8 || i + len > to) break; out.push({ type: name(i + 4), at: i, data: i + 8, end: i + len }); i += len; } return out; };
  const headBoxes = boxes(0, h.length), moov = headBoxes.find(x => x.type === 'moov'); if (!moov) return null;
  const scale = {}, isVid = {};
  for (const tr of boxes(moov.data, moov.end).filter(x => x.type === 'trak')) { const k = boxes(tr.data, tr.end), tk = k.find(x => x.type === 'tkhd'), md = boxes(k.find(x => x.type === 'mdia').data, k.find(x => x.type === 'mdia').end), mh = md.find(x => x.type === 'mdhd'), hd = md.find(x => x.type === 'hdlr'), id = rd(b, tk.data + (b[tk.data] ? 20 : 12), 4); scale[id] = rd(b, mh.data + (b[mh.data] ? 20 : 12), 4); isVid[id] = name(hd.data + 8) === 'vide'; }
  let start = -1; for (let i = moov.end; i < b.length - 16; i++) if (name(i + 4) === 'moof' && name(i + 12) === 'mfhd') { start = i; break; }
  if (start < 0) return null;
  const pieces = [];
  for (let i = start; i < b.length - 16;) {
    const l = boxes(i, b.length); if (!l.length) { let j = i + 1; while (j < b.length - 16 && !(name(j + 4) === 'moof' && name(j + 12) === 'mfhd')) j++; i = j; continue; }
    for (const x of l) if (x.type === 'moof') { const tr = boxes(x.data, x.end).filter(y => y.type === 'traf').map(y => { const k = boxes(y.data, y.end), hd = k.find(z => z.type === 'tfhd'), dt = k.find(z => z.type === 'tfdt'); return hd && dt && { id: rd(b, hd.data + 4, 4), at: dt.data + 4, len: b[dt.data] ? 8 : 4 }; }).filter(Boolean); const v = tr.find(y => isVid[y.id]) || tr[0]; pieces.push({ at: x.at, end: x.end, tr, video: tr.some(y => isVid[y.id]), time: v ? rd(b, v.at, v.len) / scale[v.id] : 0 }); } else if (pieces.length && x.type === 'mdat') pieces.at(-1).end = x.end;
    i = l.at(-1).end;
  }
  let list = pieces; for (let k = list.length - 1; k > 0; k--) if (list[k].time - list[k - 1].time > 5) { list = list.slice(k); break; }
  if (!list.length) return null;
  const last = list.at(-1).time, ok = list.filter(x => x.video), from = ok.filter(x => x.time <= last - secs).pop() || ok[0] || list[0]; list = list.slice(list.indexOf(from));
  const out = [b.subarray(0, moov.end)];
  for (const p of list) { const bytes = b.slice(p.at, p.end); for (const y of p.tr) bytes.set(be(Math.max(0, Math.round(rd(b, y.at, y.len) - from.time * scale[y.id])), y.len), y.at - p.at); out.push(bytes); }
  return out;
}
// hand the file to the person: a download in a browser, a "save as" box in the launcher
export function downloadClip(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
export const clipName = (what, ext) => `DB10 clip ${String(what || 'game').replace(/[^\p{L}\p{N} _-]/gu, '').slice(0, 30)} ${new Date().toISOString().slice(0, 19).replace('T', ' ').replace(/:/g, '-')}.${ext}`;
