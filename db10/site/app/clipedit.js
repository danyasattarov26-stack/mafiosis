// ✂ The clip editor: cut the start and end, slow it down, mute it, add a caption, then save a copy or share it.
// Sharing makes a smaller video (480p, under 4 MB) so it opens fast on any phone.
export async function editClip({ blob, name, modal, esc, toast, canShare, mod, save, share }) {
  const m = modal(`<h3 style="margin:0">✂ ${esc(name.replace(/\.\w+$/, ''))}</h3><div class="ced" style="display:flex;flex-direction:column;gap:10px;overflow:auto"><video playsinline></video>
    <label><b>Start</b><input type="range" id="ce-a" min="0" max="1000" value="0"><span id="ce-at"></span></label><label><b>End</b><input type="range" id="ce-b" min="0" max="1000" value="1000"><span id="ce-bt"></span></label>
    <label><b>Speed</b><select id="ce-s"><option value="0.5">🐌 Slow motion (½)</option><option value="1" selected>Normal</option><option value="2">⏩ Double</option></select><input type="checkbox" id="ce-m" style="width:auto"> No sound</label>
    <label><b>Caption</b><input type="text" id="ce-t" maxlength="60" placeholder="Shown at the bottom of the video"></label><div class="muted" id="ce-st" style="font-size:13px"></div></div>
    <div style="display:flex;gap:8px;flex-wrap:wrap" id="ce-go"><button class="btn dark small" id="ce-play">▶ Preview</button><span style="flex:1"></span><button class="btn dark small" id="ce-x">Close</button><button class="btn dark small" id="ce-save">💾 Save a copy</button><button class="btn play small" id="ce-share">🔗 Share</button></div>`);
  const q = i => m.querySelector('#ce-' + i), v = m.querySelector('video'), url = URL.createObjectURL(blob); let busy = false, gone = false, ac = null, out = null;
  m.onclick = e => { if (e.target === m && !busy) close(); }; // a render isn't lost by a stray click
  const close = () => { gone = true; m.remove(); v.pause(); v.src = ''; URL.revokeObjectURL(url); if (ac) ac.close(); };
  v.src = url; v.volume = 0.6; await new Promise(r => { v.onloadedmetadata = v.onerror = r; setTimeout(r, 4000); });
  if (!Number.isFinite(v.duration)) { v.currentTime = 1e6; await new Promise(r => { v.onseeked = r; setTimeout(r, 3000); }); v.currentTime = 0; } // clips from before 1.11 don't say how long they are
  const D = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0; if (!D) { close(); return toast("That clip couldn't be opened."); }
  const st = t => { q('st').textContent = t; }, a = () => q('a').value / 1000 * D, b = () => q('b').value / 1000 * D, sp = () => +q('s').value, len = () => (b() - a()) / sp();
  const show = () => { q('at').textContent = a().toFixed(1) + ' s'; q('bt').textContent = b().toFixed(1) + ' s'; st(`${len().toFixed(1)} seconds long`); };
  q('a').oninput = () => { if (b() - a() < 1) q('a').value = Math.max(0, (b() - 1) / D * 1000); v.pause(); v.currentTime = a(); show(); };
  q('b').oninput = () => { if (b() - a() < 1) q('b').value = Math.min(1000, (a() + 1) / D * 1000); v.pause(); v.currentTime = Math.max(0, b() - 0.05); show(); }; show();
  q('play').onclick = () => { v.currentTime = a(); v.playbackRate = sp(); v.muted = q('m').checked; v.play(); }; v.ontimeupdate = () => { if (!busy && v.currentTime >= b()) v.pause(); };
  q('x').onclick = close; if (!canShare) { q('share').disabled = true; q('share').title = 'Sign in first'; }
  const seek = t => new Promise(r => { v.onseeked = r; v.currentTime = t; setTimeout(r, 2500); });
  async function render(maxW, bits, say) { // plays the chosen part once and records it with the changes
    const k = Math.min(1, maxW / v.videoWidth), W = Math.round(v.videoWidth * k / 2) * 2, H = Math.round(v.videoHeight * k / 2) * 2, c = document.createElement('canvas'), x = c.getContext('2d', { alpha: false }), cap = q('t').value.trim(); c.width = W; c.height = H;
    v.pause(); v.muted = false; v.playbackRate = sp(); await seek(a());
    if (!ac) { ac = new AudioContext(); const src = ac.createMediaElementSource(v); out = { gain: ac.createGain(), hear: ac.createGain() }; src.connect(out.gain); src.connect(out.hear); out.hear.connect(ac.destination); } await ac.resume();
    const dest = ac.createMediaStreamDestination(); out.gain.connect(dest); out.gain.gain.value = q('m').checked ? 0 : 1 / Math.max(0.05, v.volume); out.hear.gain.value = 0;
    const draw = () => { x.drawImage(v, 0, 0, W, H); if (cap) { let f = Math.round(H / 13); x.font = `800 ${f}px system-ui,sans-serif`; const w = x.measureText(cap).width; if (w > W * 0.92) { f = Math.floor(f * W * 0.92 / w); x.font = `800 ${f}px system-ui,sans-serif`; } x.textAlign = 'center'; x.lineJoin = 'round'; x.lineWidth = f / 4; x.strokeStyle = 'rgba(0,0,0,.85)'; x.strokeText(cap, W / 2, H - f * 0.9); x.fillStyle = '#fff'; x.fillText(cap, W / 2, H - f * 0.9); } };
    draw(); const pk = Math.min(1, 640 / W), pc = document.createElement('canvas'); pc.width = Math.round(W * pk); pc.height = Math.round(H * pk); pc.getContext('2d').drawImage(c, 0, 0, pc.width, pc.height); const poster = pc.toDataURL('image/jpeg', 0.8);
    const s = c.captureStream(30); s.addTrack(dest.stream.getAudioTracks()[0]); const secs = len(), rec = mod.makeClipper(s, secs + 3, mod.clipType(), bits); if (!rec) throw new Error("This PC can't make videos.");
    await v.play(); const t0 = Date.now(); let ended = false; v.onended = () => { ended = true; };
    await new Promise(r => { const iv = setInterval(() => { draw(); say(Math.min(0.99, (v.currentTime - a()) / Math.max(0.1, b() - a()))); if (gone || ended || v.currentTime >= b() || Date.now() - t0 > (secs + 8) * 1000) { clearInterval(iv); r(); } }, 1000 / 30); });
    v.pause(); v.onended = null; const f = gone ? null : await rec.save(); rec.stop(); s.getTracks().forEach(t => t.stop()); out.gain.disconnect(dest); out.hear.gain.value = 1; if (!f && !gone) throw new Error('The video came out empty. Try again.'); return { f, ext: rec.ext, poster, w: W, h: H, secs };
  }
  const run = fn => async () => { if (busy) return; busy = true; m.querySelectorAll('button,input,select').forEach(e => { e.disabled = true; }); try { await fn(); } catch (e) { st(e.message); } busy = false; if (gone) return; m.querySelectorAll('button,input,select').forEach(e => { e.disabled = false; }); if (!canShare) q('share').disabled = true; };
  q('save').onclick = run(async () => { const r = await render(1280, 6_000_000, p => st(`Making the video… ${Math.round(p * 100)}%`)); if (r.f) { await save(r.f, r.ext); st('Saved.'); } });
  q('share').onclick = run(async () => {
    let bits = Math.min(2_200_000, 3_500_000 * 8 / len() - 128_000), r = null;
    if (len() > 61) throw new Error('Shared clips can be up to 60 seconds. Cut it a little shorter.');
    for (let i = 0; i < 3; i++) { r = await render(854, bits, p => st(`Making the video… ${Math.round(p * 100)}%`)); if (!r.f) return; if (r.f.size <= 3_950_000) break; bits *= 0.6; r = null; } if (!r) throw new Error('That clip is too big to share. Cut it a little shorter.');
    const s = await share(r.f, { title: q('t').value.trim() || name.replace(/\.\w+$/, ''), secs: r.secs, w: r.w, h: r.h, poster: r.poster }, p => st(`Uploading… ${Math.round(p * 100)}%`)); if (gone) return;
    navigator.clipboard.writeText(s.url).catch(() => {}); st(''); q('go').innerHTML = `<span class="muted" style="flex:1 1 100%;user-select:text">🔗 Link copied: ${esc(s.url)}<br>Anyone with the link can watch it. Only the newest 24 clips on DB10 are kept.</span><button class="btn dark small" id="ce-x2">Done</button><button class="btn play small" id="ce-post">📣 Post to Community</button>`;
    q('x2').onclick = close; q('post').onclick = async () => { q('post').disabled = true; try { await s.post(q('t').value.trim()); toast('📣 Posted to the community'); close(); } catch (e) { st(e.message); q('post').disabled = false; } };
  });
}
