// 🎬 Clips: keeps recording the stream into memory, throwing away anything older than ~30 seconds.
// Press save and the last 30 seconds become a video file. Nothing is written until you save.
// A recording's first piece holds the file header; after it, each piece starts on a key frame (one a second), so
// header + the newest pieces is still a playable video.
export function clipType() {
  if (typeof MediaRecorder === 'undefined') return null;
  return ['video/webm;codecs=vp8,opus', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4;codecs=avc1,mp4a', 'video/mp4'].find(t => { try { return MediaRecorder.isTypeSupported(t); } catch { return false; } }) || null;
}
export function makeClipper(stream, secs = 30) {
  const type = clipType(); if (!type || !stream) return null;
  let rec = null, head = null, parts = [], started = 0, stopped = false;
  const begin = () => {
    head = null; parts = []; started = Date.now();
    try { rec = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 5_000_000, audioBitsPerSecond: 128_000, videoKeyFrameIntervalDuration: 1000 }); }
    catch { try { rec = new MediaRecorder(stream, { mimeType: type }); } catch { rec = null; return; } }
    rec.ondataavailable = e => { if (!e.data || !e.data.size) return; if (!head) { head = e.data; return; } parts.push({ at: Date.now(), b: e.data }); const cut = Date.now() - secs * 1000 - 1500; while (parts.length && parts[0].at < cut) parts.shift(); };
    rec.onerror = () => {};
    rec.start(1000);
  };
  begin();
  // start a fresh recording every 10 minutes, so the time inside the file stays small (some players dislike a clip that starts at 2:43:10)
  const fresh = setInterval(() => { if (stopped || !rec) return; if (Date.now() - started > 600000) { const old = rec; old.ondataavailable = null; try { old.stop(); } catch { /* done */ } begin(); } }, 30000);
  return {
    type, ext: type.includes('mp4') ? 'mp4' : 'webm',
    get seconds() { return Math.min(secs, Math.round((Date.now() - started) / 1000)); },
    async save() {
      if (!rec || rec.state !== 'recording') return null;
      await new Promise(r => { const f = rec.ondataavailable; rec.ondataavailable = e => { f(e); rec.ondataavailable = f; r(); }; try { rec.requestData(); } catch { r(); } setTimeout(r, 800); });
      if (!head) return null;
      return new Blob([head, ...parts.map(p => p.b)], { type: type.split(';')[0] });
    },
    stop() { stopped = true; clearInterval(fresh); if (rec) { rec.ondataavailable = null; try { rec.stop(); } catch { /* done */ } } rec = null; parts = []; head = null; },
  };
}
// hand the file to the person: a download in a browser, a "save as" box in the launcher
export function downloadClip(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
export const clipName = (what, ext) => `DB10 clip ${String(what || 'game').replace(/[^\p{L}\p{N} _-]/gu, '').slice(0, 30)} ${new Date().toISOString().slice(0, 19).replace('T', ' ').replace(/:/g, '-')}.${ext}`;
