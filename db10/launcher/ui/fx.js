// 🎉 The fun layer of remote play: drawings, pings, reactions, sounds, pranks, the photo booth and the watch-party room.
// The same code runs in the launcher's viewer, on the phone page and in the see-through overlay on top of the game.
// Everything is short and ends by itself; nothing here can touch files, input or the game.
import { DRAWN, PICTURE } from './pranks.js';
export const EMOJIS = ['😂', '😱', '🔥', '💀', '❤️', '👏', '🤡', '🎉', '😭', '👀', '🍌', '💩'];
export const SOUNDS = { horn: '📯 Air horn', boom: '💥 Boom', womp: '🎺 Womp womp', drum: '🥁 Ba-dum tss', ding: '🔔 Ding', quack: '🦆 Quack', crickets: '🦗 Crickets', clap: '👏 Clapping' };
export const PRANKS = { crash: ['💥 Fake crash', 3000], flip: ['🙃 Upside down', 10000], mirror: ['🪞 Mirror', 10000], potato: ['🥔 Potato mode', 15000],
  bug: ['🪳 Bug on the screen', 14000], crack: ['💔 Cracked screen', 11000], update: ['🔄 Fake update', 13000], cursors: ['🖱 Fake cursors', 13000], lag: ['📶 Fake lag', 12000], drunk: ['🌀 Drunk mode', 14000], tiny: ['🔍 Tiny screen', 11000], cat: ['🐱 Cat attack', 14000], trophy: ['🏆 Fake achievement', 7000],
  ducks: ['🦆 Duck parade', 14000], chicken: ['🐔 Chicken judge', 11000], grandma: ['👵 Grandma calling', 15000], roast: ['🎤 Commentator', 15000], paper: ['🧻 Toilet paper', 11000], robot: ['🤖 Are you a robot?', 12500], dirt: ['🧼 Dirty screen', 14000], battery: ['🔋 Low battery', 10500], receipt: ['💸 Fake receipt', 11500] };
// what you hear, and when (ms)
const CUES = { crack: [['crack', 0]], trophy: [['unlock', 150]], cat: [['meow', 4500]], ducks: [['quack', 900], ['quack', 2400], ['quack', 4200], ['quack', 4900], ['quack', 5600], ...[...Array(14)].map((_, i) => ['quack', 6800 + i * 370])], chicken: [['cluck', 700], ['cluck', 7300]], grandma: [0, 1100, 2200, 4200, 5300, 7900, 9000].map(t => ['ring', t + 100]).concat([['ding', 11500], ['ding', 12300], ['ding', 13100]]),
  roast: [['clap', 300], ['womp', 7600]], paper: [['swish', 200], ['swish', 1300], ['swish', 2400]], robot: [...[...Array(9)].map((_, i) => ['tick', 2200 + i * 420]), ['womp', 6600], ['unlock', 8600]], battery: [['ding', 300], ['ding', 2600], ['ding', 4400], ['womp', 6200], ['unlock', 7000]], receipt: [...[...Array(9)].map((_, i) => ['print', 500 + i * 420]), ['ding', 4700], ['snap', 7450]] };
const SEEN = ['bug', 'crack', 'cursors', 'cat', 'trophy', 'ducks', 'chicken', 'grandma', 'roast', 'dirt', 'battery', 'receipt']; // small enough that whoever sends them can watch along
export const COLORS = ['#ff4d6d', '#ffd23f', '#3ddc84', '#4cc9f0', '#ffffff'];
const BRUSH = [0.5, 1, 2.5, 5, 10]; // brush sizes, times the normal line
const num = (v, lo = 0, hi = 1) => (Number.isFinite(+v) ? Math.max(lo, Math.min(hi, +v)) : null);
const cleanText = (t, n) => String(t ?? '').replace(/[\u0000-\u001f\u200e\u200f\u202a-\u202e]/g, ' ').trim().slice(0, n);
// anything that arrives from another PC goes through here: unknown kinds and odd values are dropped
export function cleanFx(m) {
  if (!m || typeof m !== 'object') return null; const by = cleanText(m.by, 20), k = m.k;
  if (k === 'draw') { const p = (Array.isArray(m.p) ? m.p : []).slice(0, 60).map(q => [num(q && q[0]), num(q && q[1])]).filter(q => q[0] != null && q[1] != null); return p.length ? { k, by, p, c: COLORS.includes(m.c) ? m.c : COLORS[0], s: String(m.s || '').slice(0, 12), z: BRUSH.includes(m.z) ? m.z : 1 } : null; }
  if (k === 'ping') { const x = num(m.x), y = num(m.y); return x == null || y == null ? null : { k, by, x, y }; }
  if (k === 'emo') return EMOJIS.includes(m.e) ? { k, by, e: m.e } : null;
  if (k === 'snd') return Object.hasOwn(SOUNDS, m.s) ? { k, by, s: m.s } : null;
  if (k === 'prank') return Object.hasOwn(PRANKS, m.p) ? { k, by, p: m.p, ...(m.p === 'trophy' ? { x: cleanText(m.x, 40) } : {}) } : null;
  if (k === 'photo' || k === 'stop') return { k, by };
  if (k === 'tv') return { k, by, on: !!m.on };
  if (k === 'say') { const t = cleanText(m.text, 200); return t ? { k, by, text: t } : null; }
  if (k === 'ppl') return { k, by, l: (Array.isArray(m.l) ? m.l : []).slice(0, 8).map(x => ({ n: cleanText(x && x.n, 20), r: ['host', 'play', 'watch'].includes(x && x.r) ? x.r : 'watch' })) };
  return null;
}
// at most this many of each kind in a while, whoever sends them: { kind: [how many, in ms] }
const LIMITS = { draw: [40, 1000], ping: [6, 3000], emo: [12, 3000], snd: [3, 3000], prank: [2, 4000], stop: [4, 4000], photo: [1, 9000], tv: [4, 5000], say: [6, 6000] };
export function makeLimiter() { const seen = {}; return k => { const [n, ms] = LIMITS[k] || [5, 1000], now = Date.now(), l = (seen[k] = (seen[k] || []).filter(t => now - t < ms)); if (l.length >= n) return false; l.push(now); return true; }; }

/* ----- sounds, made on the spot (no files) ----- */
let ac = null;
export function playSound(name, vol = 0.5) {
  try {
    ac = ac || new AudioContext(); if (ac.state === 'suspended') ac.resume();
    const t = ac.currentTime + 0.02, out = ac.createGain(); out.gain.value = Math.max(0, Math.min(1, vol)) * 0.5; out.connect(ac.destination);
    const tone = (type, f0, f1, at, len, g = 0.5) => { const o = ac.createOscillator(), a = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t + at); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + at + len); a.gain.setValueAtTime(0.0001, t + at); a.gain.exponentialRampToValueAtTime(g, t + at + 0.015); a.gain.exponentialRampToValueAtTime(0.0001, t + at + len); o.connect(a).connect(out); o.start(t + at); o.stop(t + at + len + 0.05); };
    const hiss = (at, len, g, freq, q = 1, type = 'bandpass') => { const n = Math.floor(ac.sampleRate * len), b = ac.createBuffer(1, n, ac.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2; const s = ac.createBufferSource(), f = ac.createBiquadFilter(), a = ac.createGain(); s.buffer = b; f.type = type; f.frequency.value = freq; f.Q.value = q; a.gain.value = g; s.connect(f).connect(a).connect(out); s.start(t + at); };
    if (name === 'horn') for (const [at, len] of [[0, 0.14], [0.18, 0.14], [0.36, 0.7]]) for (const f of [466, 470, 587]) tone('sawtooth', f, f * 0.985, at, len, 0.22);
    else if (name === 'boom') { tone('sine', 130, 28, 0, 1.3, 0.95); hiss(0, 0.6, 0.6, 220, 0.6, 'lowpass'); }
    else if (name === 'womp') [[0, 311, 300], [0.32, 293, 283], [0.64, 277, 266], [0.96, 261, 196]].forEach(([at, a, b], i) => tone('sawtooth', a, b, at, i === 3 ? 0.9 : 0.28, 0.3));
    else if (name === 'drum') { tone('sine', 190, 90, 0, 0.18, 0.8); tone('sine', 150, 70, 0.2, 0.2, 0.8); hiss(0.48, 0.7, 0.6, 7500, 0.6, 'highpass'); }
    else if (name === 'ding') { tone('sine', 1318, 1318, 0, 0.9, 0.5); tone('sine', 2637, 2637, 0, 0.5, 0.18); }
    else if (name === 'quack') [0, 0.22].forEach(at => { tone('sawtooth', 520, 260, at, 0.15, 0.35); tone('square', 780, 390, at, 0.12, 0.12); });
    else if (name === 'crickets') for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) tone('sine', 4300, 4250, i * 0.55 + j * 0.05, 0.035, 0.22);
    else if (name === 'clap') for (let i = 0; i < 34; i++) hiss(Math.random() * 1.5, 0.05, 0.4 * Math.random() + 0.15, 1100 + Math.random() * 1500, 1.2);
    else if (name === 'tick') tone('square', 880, 880, 0, 0.07, 0.25);
    else if (name === 'snap') hiss(0, 0.13, 0.9, 4500, 0.7);
    else if (name === 'crack') { hiss(0, 0.05, 1, 5200, 0.5, 'highpass'); hiss(0.01, 0.35, 0.7, 2600, 0.8); for (let i = 0; i < 9; i++) { const f = 2600 + Math.random() * 4200; tone('sine', f, f * 0.97, 0.04 + Math.random() * 0.4, 0.12, 0.14); } }
    else if (name === 'unlock') [[0, 659], [0.09, 880], [0.18, 1318]].forEach(([at, f]) => { tone('triangle', f, f, at, 0.6, 0.35); tone('sine', f * 2, f * 2, at, 0.35, 0.1); });
    else if (name === 'meow') { const o = ac.createOscillator(), f = ac.createBiquadFilter(), a = ac.createGain(); o.type = 'sawtooth'; o.frequency.setValueAtTime(430, t); o.frequency.linearRampToValueAtTime(720, t + 0.18); o.frequency.linearRampToValueAtTime(640, t + 0.42); o.frequency.linearRampToValueAtTime(380, t + 0.8); f.type = 'bandpass'; f.Q.value = 3; f.frequency.setValueAtTime(700, t); f.frequency.linearRampToValueAtTime(1900, t + 0.28); f.frequency.linearRampToValueAtTime(800, t + 0.8); a.gain.setValueAtTime(0.0001, t); a.gain.exponentialRampToValueAtTime(0.7, t + 0.09); a.gain.setValueAtTime(0.7, t + 0.45); a.gain.exponentialRampToValueAtTime(0.0001, t + 0.85); o.connect(f).connect(a).connect(out); o.start(t); o.stop(t + 0.9); }
    else if (name === 'cluck') [[0, 0.07], [0.13, 0.07], [0.26, 0.07], [0.42, 0.3]].forEach(([at, len], i) => { tone('sawtooth', i === 3 ? 620 : 480, i === 3 ? 900 : 400, at, len, 0.22); tone('square', i === 3 ? 1240 : 960, i === 3 ? 1700 : 800, at, len, 0.06); });
    else if (name === 'ring') [523, 659, 784, 659, 784, 1046].forEach((f, i) => tone('triangle', f, f, i * 0.11, 0.2, 0.3));
    else if (name === 'swish') hiss(0, 1.6, 0.35, 1800, 0.5);
    else if (name === 'print') for (let i = 0; i < 6; i++) hiss(i * 0.04, 0.03, 0.4, 2400, 2);
    else if (name === 'pop') tone('sine', 500, 1100, 0, 0.1, 0.35);
  } catch { /* no sound */ }
}

/* ----- the stage: draws everything on top of the picture -----
   box: the element to cover · rect(): where the picture is inside it {x,y,w,h} · video(): a playing <video> of the picture (or
   a promise of one) for the pranks that change it · vol(): 0..1 · avatar(name): picture address or '' · onPhoto(canvas) */
export function makeStage(box, o) {
  const root = document.createElement('div'); root.className = 'fx-stage'; box.append(root);
  const cv = document.createElement('canvas'), pk = document.createElement('canvas'); pk.className = 'fx-prank'; pk.hidden = true; root.append(pk, cv);
  const ctx = cv.getContext('2d'); let strokes = [], pings = [], raf = 0, prank = null, people = [], shots = [], dead = false, mouse = null;
  const onMouse = e => { const b = box.getBoundingClientRect(), r = rect(), x = e.clientX - b.left - r.x, y = e.clientY - b.top - r.y; mouse = e.pointerType === 'mouse' && x >= 0 && y >= 0 && x <= r.w && y <= r.h ? { x, y } : null; }; addEventListener('pointermove', onMouse, { passive: true });
  const size = () => { const w = box.clientWidth, h = box.clientHeight, d = Math.min(2, devicePixelRatio || 1); if (cv.width !== Math.round(w * d) || cv.height !== Math.round(h * d)) { cv.width = Math.round(w * d); cv.height = Math.round(h * d); } return d; };
  const rect = () => o.rect() || { x: 0, y: 0, w: box.clientWidth, h: box.clientHeight };
  function frame() {
    raf = 0; if (dead) return; const now = Date.now(), d = size(), r = rect(); ctx.setTransform(d, 0, 0, d, 0, 0); ctx.clearRect(0, 0, box.clientWidth, box.clientHeight);
    strokes = strokes.filter(s => now - s.at < 3200); pings = pings.filter(p => now - p.at < 2600);
    ctx.lineCap = ctx.lineJoin = 'round';
    for (const s of strokes) {
      ctx.globalAlpha = Math.max(0, Math.min(1, (3200 - (now - s.at)) / 700)); ctx.strokeStyle = s.c; ctx.lineWidth = Math.max(3, r.w / 220) * (s.z || 1); ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = 4;
      ctx.beginPath(); s.p.forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo'](r.x + x * r.w, r.y + y * r.h)); if (s.p.length === 1) ctx.lineTo(r.x + s.p[0][0] * r.w + 0.1, r.y + s.p[0][1] * r.h); ctx.stroke();
    }
    for (const p of pings) {
      const a = (now - p.at) / 2600, x = r.x + p.x * r.w, y = r.y + p.y * r.h; ctx.globalAlpha = Math.min(1, (1 - a) * 2); ctx.strokeStyle = '#ffd23f'; ctx.fillStyle = '#ffd23f'; ctx.lineWidth = 4;
      for (const off of [0, 0.33]) { const q = ((now - p.at) / 900 + off) % 1; ctx.globalAlpha = (1 - q) * Math.min(1, (1 - a) * 2); ctx.beginPath(); ctx.arc(x, y, 8 + q * 44, 0, 7); ctx.stroke(); }
      ctx.globalAlpha = Math.min(1, (1 - a) * 2); const b = Math.abs(Math.sin((now - p.at) / 160)) * 10; ctx.beginPath(); ctx.moveTo(x, y - 6 - b); ctx.lineTo(x - 13, y - 30 - b); ctx.lineTo(x + 13, y - 30 - b); ctx.fill();
      if (p.by) { ctx.font = '700 14px system-ui,sans-serif'; ctx.textAlign = 'center'; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,.75)'; ctx.strokeText(p.by, x, y - 38 - b); ctx.fillStyle = '#fff'; ctx.fillText(p.by, x, y - 38 - b); }
    }
    ctx.globalAlpha = 1; ctx.shadowBlur = 0;
    if (prank && prank.v) drawPrank(r);
    if (prank && prank.draw) { ctx.save(); ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip(); ctx.translate(r.x, r.y); prank.draw(ctx, r.w, r.h, (now - prank.t0) / 1000, prank.len, mouse); ctx.restore(); }
    if (prank && prank.stuck) { const x = r.x + r.w / 2, y = r.y + r.h / 2; ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 5; ctx.shadowColor = '#000'; ctx.shadowBlur = 8; ctx.beginPath(); ctx.arc(x, y, 24, now / 160, now / 160 + 4.4); ctx.stroke(); ctx.shadowBlur = 0; }
    if (strokes.length || pings.length || prank) raf = requestAnimationFrame(frame);
  }
  const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };
  function drawPrank(r) {
    const v = prank.v, vw = v.videoWidth, vh = v.videoHeight; if (!vw || !vh) return;
    const k = prank.p === 'potato', W = k ? 64 : Math.min(1280, Math.round(r.w)), H = k ? 36 : Math.round(W * r.h / r.w); if (pk.width !== W || pk.height !== H) { pk.width = W; pk.height = H; }
    Object.assign(pk.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px', imageRendering: k ? 'pixelated' : 'auto' }); pk.hidden = false;
    const c = pk.getContext('2d'); if (prank.paint) { prank.stuck = prank.paint(c, v, W, H, (Date.now() - prank.t0) / 1000, prank.len) === true; return; } c.save(); if (prank.p === 'flip') { c.translate(W, H); c.rotate(Math.PI); } if (prank.p === 'mirror') { c.translate(W, 0); c.scale(-1, 1); }
    c.drawImage(v, 0, 0, W, H); c.restore();
  }
  const add = (cls, html, ms) => { const e = document.createElement('div'); e.className = cls; e.innerHTML = html; root.append(e); if (ms) setTimeout(() => e.remove(), ms); return e; };
  const text = (cls, t, ms) => { const e = add(cls, '', ms); e.textContent = t; return e; };
  let noteBox = null;
  function note(t, ms = 5000) { noteBox = noteBox && noteBox.isConnected ? noteBox : add('fx-notes', ''); const e = document.createElement('div'); e.textContent = t; noteBox.append(e); while (noteBox.children.length > 5) noteBox.firstChild.remove(); setTimeout(() => e.remove(), ms); }
  async function startPrank(p, by, x) {
    if (prank || !PRANKS[p]) return; const ms = PRANKS[p][1], me = prank = { p, v: null, len: ms / 1000, t0: Date.now() }, later = [];
    let end = null; const cue = (s, at) => later.push(setTimeout(() => playSound(s, o.vol()), at));
    if (p === 'crash') end = add('fx-crash', '<div><b>🍌</b><h1>Oh no! Your game slipped on a banana.</h1><p>Collecting banana pieces… <span>0</span>%</p><small>ERROR CODE: BANANA_67</small></div>');
    else if (DRAWN[p]) { const r = rect(); const who = p === 'robot' && o.me ? o.me() : '', face = who ? { name: who, img: null } : null; if (who && o.avatar && o.avatar(who)) { face.img = new Image(); face.img.src = o.avatar(who); } me.draw = DRAWN[p](r.w, r.h, x, face); for (const [s, at] of CUES[p] || []) cue(s, at); kick(); }
    else { try { me.v = await o.video(p); } catch { me.v = null; } if (!me.v || prank !== me) { if (prank === me) prank = null; if (me.v && me.v.fxStop) me.v.fxStop(); return; } me.t0 = Date.now(); if (PICTURE[p]) me.paint = PICTURE[p](); kick(); }
    const t0 = Date.now(), n = end && end.querySelector('span'), iv = n && setInterval(() => { n.textContent = Math.min(100, Math.round((Date.now() - t0) / ms * 100)); }, 90);
    me.stop = () => { if (prank !== me) return; clearInterval(iv); clearTimeout(me.t); later.forEach(clearTimeout); prank = null; pk.hidden = true; if (end) end.remove(); if (me.v && me.v.fxStop) me.v.fxStop(); };
    me.t = setTimeout(() => { me.stop(); text('fx-gotcha', `😂 Pranked by ${by || 'a friend'}!`, 2600); playSound('drum', o.vol() * 0.6); }, ms);
  }
  async function photo() {
    for (const n of [3, 2, 1]) { text('fx-count', String(n), 950); playSound('tick', o.vol()); await new Promise(r => setTimeout(r, 1000)); if (dead) return; }
    add('fx-flash', '', 700); playSound('snap', o.vol());
    try { const v = await o.video('photo'); const c = await photoCard(v, people, o); if (v && v.fxStop) v.fxStop(); if (dead) return;
      const f = add('fx-photo', '', 7000); const im = document.createElement('canvas'); im.width = c.width; im.height = c.height; im.getContext('2d').drawImage(c, 0, 0); f.append(im); if (o.onPhoto) o.onPhoto(c); } catch { /* no picture to take */ }
  }
  const endPrank = () => { if (prank && prank.stop) prank.stop(); prank = null; pk.hidden = true; kick(); };
  return {
    root, note, get people() { return people; }, set people(l) { people = l; }, get pranked() { return !!prank; },
    apply(m, quiet = false) { // quiet: the sound already comes with their game's sound
      if (dead) return;
      if (m.k === 'draw') { const last = strokes.find(s => s.s && s.s === m.s && s.by === m.by); if (last) { last.p.push(...m.p); last.at = Date.now(); if (last.p.length > 3000) last.p.splice(0, 1000); } else strokes.push({ ...m, p: m.p.slice(), at: Date.now() }); kick(); }
      else if (m.k === 'ping') { pings.push({ ...m, at: Date.now() }); if (!quiet) playSound('pop', o.vol() * 0.7); kick(); }
      else if (m.k === 'emo') { const r = rect(), e = add('fx-emo', '', 2600); e.textContent = m.e; e.style.left = r.x + r.w * (0.1 + Math.random() * 0.8) + 'px'; e.style.top = r.y + r.h * 0.82 + 'px'; e.style.setProperty('--dx', Math.round(Math.random() * 120 - 60) + 'px'); }
      else if (m.k === 'snd') { if (!quiet) playSound(m.s, o.vol()); }
      else if (m.k === 'prank') startPrank(m.p, m.by, m.x);
      else if (m.k === 'stop') endPrank();
      else if (m.k === 'photo') photo();
      else if (m.k === 'ppl') people = m.l;
      else if (m.k === 'say') note(`${m.by}: ${m.text}`, 8000);
    },
    clear() { strokes = []; pings = []; if (prank && prank.stop) prank.stop(); prank = null; pk.hidden = true; },
    destroy() { dead = true; removeEventListener('pointermove', onMouse); cancelAnimationFrame(raf); if (prank && prank.stop) prank.stop(); root.remove(); },
  };
}
// 📸 the photo: the game in a frame with everyone's picture and name around it
async function photoCard(v, people, o) {
  const W = 1280, H = 860, c = document.createElement('canvas'), x = c.getContext('2d'); c.width = W; c.height = H;
  const g = x.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#5b2be0'); g.addColorStop(1, '#ff4d8d'); x.fillStyle = g; x.fillRect(0, 0, W, H);
  for (let i = 0; i < 90; i++) { x.fillStyle = `hsla(${Math.random() * 360},90%,70%,.75)`; x.save(); x.translate(Math.random() * W, Math.random() * H); x.rotate(Math.random() * 6); x.fillRect(-6, -3, 12, 6); x.restore(); }
  const iw = 1000, ih = 563, ix = 140, iy = 60; x.fillStyle = '#fff'; x.fillRect(ix - 16, iy - 16, iw + 32, ih + 32); x.fillStyle = '#0b0d12'; x.fillRect(ix, iy, iw, ih);
  if (v && v.videoWidth) { const k = Math.min(iw / v.videoWidth, ih / v.videoHeight), w = v.videoWidth * k, h = v.videoHeight * k; x.drawImage(v, ix + (iw - w) / 2, iy + (ih - h) / 2, w, h); }
  const l = people.length ? people : [{ n: 'DB10' }], gap = Math.min(190, 1160 / l.length), x0 = W / 2 - gap * (l.length - 1) / 2;
  const pics = await Promise.all(l.map(p => new Promise(ok => { const u = o.avatar && o.avatar(p.n); if (!u) return ok(null); const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = () => ok(null); i.src = u; setTimeout(() => ok(null), 4000); })));
  l.forEach((p, i) => {
    const cx = x0 + gap * i, cy = 690 + (i % 2) * 14, R = 62; x.save(); x.beginPath(); x.arc(cx, cy, R + 6, 0, 7); x.fillStyle = '#fff'; x.fill(); x.beginPath(); x.arc(cx, cy, R, 0, 7); x.clip();
    if (pics[i]) x.drawImage(pics[i], cx - R, cy - R, R * 2, R * 2); else { x.fillStyle = `hsl(${[...p.n].reduce((t, q) => t + q.charCodeAt(0) * 37, 0) % 360},60%,45%)`; x.fillRect(cx - R, cy - R, R * 2, R * 2); x.fillStyle = '#fff'; x.font = '800 64px system-ui,sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText((p.n[0] || '?').toUpperCase(), cx, cy + 4); }
    x.restore(); x.fillStyle = '#fff'; x.font = '700 24px system-ui,sans-serif'; x.textAlign = 'center'; x.textBaseline = 'alphabetic'; x.fillText(p.n, cx, cy + R + 36, gap - 8);
  });
  x.font = '600 18px system-ui,sans-serif'; x.textAlign = 'right'; x.fillStyle = 'rgba(255,255,255,.85)'; x.fillText(`DB10 photo booth · ${new Date().toLocaleDateString()}`, W - 24, H - 18);
  return c;
}

/* ----- the secret fun bar: tools for whoever may use them. send(fx) goes to everyone else, stage shows it here too ----- */
export function makeFunBar(host, { send, stage, rect, tv, target, onMe, wait, pen }) { // pen: only the pen, with this called when it's put away. // wait: show a prank here only once the other PC says it's on (arrived)
  const bar = document.createElement('div'); bar.className = 'fx-bar'; const lim = makeLimiter(); let tool = null, color = COLORS[0], tvOn = !!tv;
  const layer = document.createElement('div'); layer.className = 'fx-aim'; layer.hidden = true; host.append(layer, bar);
  const go = (m, here = true) => { const f = cleanFx(m); if (!f || !lim(f.k)) return false; send(f); if (here) stage.apply(f); return true; };
  const btn = (t, title, fn, cls = '') => { const b = document.createElement('button'); b.textContent = t; b.title = title; b.className = cls; b.onclick = () => fn(b); return b; };
  const row = (label, ...l) => { const d = document.createElement('div'); d.className = 'fx-row'; const s = document.createElement('small'); s.textContent = label; d.append(s, ...l); bar.append(d); return d; };
  const tools = {}; const pick = t => { tool = tool === t ? null : t; for (const [k, b] of Object.entries(tools)) b.classList.toggle('on', k === tool); layer.hidden = !tool; bar.classList.toggle('aiming', !!tool); };
  tools.draw = btn('✏️ Draw', 'Draw on the game: it fades after 3 seconds', () => pick('draw')); tools.ping = btn('📍 Ping', 'Click the picture to show where to look', () => pick('ping'));
  const cols = COLORS.map(c => { const b = btn('', 'Pen colour', () => { color = c; dot.style.background = c; cols.forEach(x => x.classList.toggle('on', x === b)); if (tool !== 'draw') pick('draw'); }, 'dot'); b.style.background = c; return b; }); cols[0].classList.add('on');
  let brush = 1; try { const z = +localStorage.getItem('db10-brush'); if (BRUSH.includes(z)) brush = z; } catch { /* fine */ }
  const dot = document.createElement('i'), sizeB = btn('', 'Brush size: press to change it, or turn the mouse wheel while you draw', () => resize(1, true), 'size'); sizeB.append(dot);
  const resize = (by, round) => { const n = BRUSH.length, i = BRUSH.indexOf(brush) + by; brush = BRUSH[round ? (i + n) % n : Math.max(0, Math.min(n - 1, i))]; dot.style.width = dot.style.height = [4, 7, 11, 16, 22][BRUSH.indexOf(brush)] + 'px'; dot.style.background = color; try { localStorage.setItem('db10-brush', brush); } catch { /* fine */ } }; resize(0);
  layer.onwheel = e => { if (tool !== 'draw') return; e.preventDefault(); resize(e.deltaY < 0 ? 1 : -1); };
  if (pen) { bar.classList.add('pen'); tools.draw.textContent = '✏️'; row('', tools.draw, ...cols, sizeB, btn('✕ Done', 'Put the pen away', () => pen())); pick('draw'); }
  else row('Point', tools.draw, ...cols, sizeB, tools.ping);
  if (!pen) {
    row('React', ...EMOJIS.map(e => btn(e, 'Send ' + e, () => go({ k: 'emo', e }), 'emo')));
    row('Sounds', ...Object.entries(SOUNDS).map(([s, t]) => btn(t, 'Everyone hears it', () => go({ k: 'snd', s }))));
  }
  let live = null, held = null; const over = () => { if (live) { clearTimeout(live.t); live.b.classList.remove('on'); live = null; } };
  const halt = () => { held = null; if (!go({ k: 'stop' })) return false; over(); return true; };
  const doPrank = (p, b, x) => { if (live && !halt()) return; if (!go({ k: 'prank', p, x }, !wait && SEEN.includes(p))) return; held = wait ? { p, x } : null; b.classList.add('on'); live = { b, t: setTimeout(over, PRANKS[p][1]) }; };
  let trophyB = null; const ask = document.createElement('form'), say = document.createElement('input'); ask.className = 'fx-row fx-ask'; ask.hidden = true; say.maxLength = 40; say.placeholder = 'Worst driver in Lisbon'; say.autocomplete = 'off'; ask.append(document.createElement('small'), say, btn('Send', 'It pops up on their screen', () => {}));
  for (const n of ['keydown', 'keyup']) say.addEventListener(n, e => { e.stopPropagation(); if (n === 'keydown' && e.key === 'Escape') { ask.hidden = true; say.blur(); } }); // what you type here stays here
  ask.onsubmit = e => { e.preventDefault(); ask.hidden = true; say.blur(); doPrank('trophy', trophyB, say.value.trim() || say.placeholder); };
  if (!pen) row('Prank', ...Object.entries(PRANKS).map(([p, [t, ms]]) => btn(t, `For ${ms / 1000} seconds, ${target || 'on their screen'}. Press again to stop it early`, b => { if (live && live.b === b) return halt(); if (p !== 'trophy') return doPrank(p, b); trophyB = b; ask.hidden = !ask.hidden; if (!ask.hidden) say.focus(); }, 'prank')));
  bar.append(ask);
  const tvB = btn('🛋 Watch party', 'Turns the picture into a TV with everyone on the sofa and a chat', () => { tvOn = !tvOn; if (go({ k: 'tv', on: tvOn })) tvB.classList.toggle('on', tvOn); else tvOn = !tvOn; }); tvB.classList.toggle('on', tvOn);
  if (onMe && !pen) { const t = () => onMe.get() ? '🎯 Pranks on me: on' : '🛡 Pranks on me: off', b = btn(t(), 'Off: nobody can prank you, and one that is running stops', () => { onMe.set(!onMe.get()); b.textContent = t(); b.classList.toggle('on', !onMe.get()); }); b.classList.toggle('on', !onMe.get()); row('Me', b); }
  if (!pen) row('Together', btn('📸 Photo booth', '3, 2, 1, cheese!', () => go({ k: 'photo' })), tvB);
  let sid = '', pts = [], last = 0; const at = e => { const r = rect(), b = layer.getBoundingClientRect(), x = (e.clientX - b.left - r.x) / r.w, y = (e.clientY - b.top - r.y) / r.h; return x >= 0 && x <= 1 && y >= 0 && y <= 1 ? [+x.toFixed(4), +y.toFixed(4)] : null; };
  const flush = () => { if (!pts.length) return; const p = pts; pts = [p[p.length - 1]]; go({ k: 'draw', c: color, s: sid, p, z: brush }); last = Date.now(); };
  layer.onpointerdown = e => { e.preventDefault(); const p = at(e); if (!p) return; if (tool === 'ping') { go({ k: 'ping', x: p[0], y: p[1] }); return; } layer.setPointerCapture(e.pointerId); sid = Math.random().toString(36).slice(2, 9); pts = [p]; flush(); };
  layer.onpointermove = e => { if (!sid || tool !== 'draw') return; const p = at(e); if (p) { pts.push(p); if (Date.now() - last > 45 || pts.length > 40) flush(); } };
  layer.onpointerup = layer.onpointercancel = () => { if (sid && pts.length > 1) flush(); sid = ''; pts = []; };
  layer.oncontextmenu = e => { e.preventDefault(); if (pen) pen(); else pick(tool); };
  return { bar, layer, pen: !!pen, arrived() { const q = held; held = null; if (q && SEEN.includes(q.p)) stage.apply(cleanFx({ k: 'prank', ...q })); return !!q; }, setTv(on) { tvOn = on; tvB.classList.toggle('on', on); }, destroy() { bar.remove(); layer.remove(); } };
}

/* ----- the watch-party room: your screen becomes a TV, everyone sits in front of it, and there's a chat ----- */
export function makeRoom(box, { say, avatar, me }) {
  const seats = document.createElement('div'), chat = document.createElement('div'); seats.className = 'fx-seats'; chat.className = 'fx-chat';
  chat.innerHTML = '<div class="l"></div><form><input maxlength="200" placeholder="Say something…" autocomplete="off"><button>➤</button></form>'; box.append(seats, chat); box.classList.add('fx-tv');
  const list = chat.querySelector('.l'), inp = chat.querySelector('input');
  chat.querySelector('form').onsubmit = e => { e.preventDefault(); const t = inp.value.trim(); if (!t) return; inp.value = ''; say(t); };
  return {
    people(l) { seats.replaceChildren(...l.map((p, i) => { const s = document.createElement('div'); s.className = 'seat' + (p.n === me ? ' me' : ''); s.dataset.n = p.n; const a = document.createElement('i'), u = avatar(p.n); if (u) { const im = document.createElement('img'); im.src = u; im.onerror = () => { im.remove(); a.textContent = p.n[0].toUpperCase(); }; a.append(im); } else a.textContent = (p.n[0] || '?').toUpperCase(); const b = document.createElement('b'); b.textContent = `${p.r === 'host' ? '👑 ' : p.r === 'play' ? '🎮 ' : ''}${p.n}`; s.append(a, b); s.style.animationDelay = i * 0.3 + 's'; return s; })); },
    msg(by, text) { const d = document.createElement('div'), b = document.createElement('b'); b.textContent = by + ' '; d.append(b, text); list.append(d); while (list.children.length > 80) list.firstChild.remove(); list.scrollTop = list.scrollHeight; const s = [...seats.children].find(x => x.dataset.n === by); if (s) { const o = s.querySelector('em'); if (o) o.remove(); const e = document.createElement('em'); e.textContent = text.slice(0, 60); s.append(e); setTimeout(() => e.remove(), 4000); } },
    destroy() { seats.remove(); chat.remove(); box.classList.remove('fx-tv'); },
  };
}
// where a letterboxed <video> really shows its picture, inside `box`
export function pictureRect(vid, box) {
  const r = vid.getBoundingClientRect(), b = box.getBoundingClientRect(), cs = getComputedStyle(vid), pl = parseFloat(cs.borderLeftWidth) || 0, pt = parseFloat(cs.borderTopWidth) || 0, W = r.width - pl * 2, H = r.height - pt * 2, vw = vid.videoWidth || 16, vh = vid.videoHeight || 9;
  const k = Math.min(W / vw, H / vh), w = vw * k, h = vh * k; return { x: r.left - b.left + pl + (W - w) / 2, y: r.top - b.top + pt + (H - h) / 2, w, h };
}
export const FX_CSS = `
.fx-stage{position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:5;font-family:system-ui,"Segoe UI",sans-serif}
.fx-stage>canvas{position:absolute;inset:0;width:100%;height:100%}.fx-stage>canvas.fx-prank{inset:auto;image-rendering:pixelated;background:#000}.fx-stage [hidden],.fx-aim[hidden]{display:none!important}
.fx-emo{position:absolute;font-size:64px;animation:fxup 2.6s ease-out forwards}@keyframes fxup{0%{transform:translateY(20px) scale(.3);opacity:0}12%{opacity:1;transform:translateY(0) scale(1.15)}100%{transform:translate(var(--dx,0),-55vh) scale(1);opacity:0}}
.fx-crash{position:absolute;inset:0;background:#4b2bd6;color:#fff;display:grid;place-items:center;text-align:center;animation:fxshake .25s 3}.fx-crash b{font-size:120px;display:block;animation:fxspin 1.2s linear infinite}.fx-crash h1{font-size:34px;margin:10px 20px}.fx-crash p{font-size:20px;margin:6px}.fx-crash small{opacity:.7}
@keyframes fxshake{50%{transform:translate(8px,-6px)}}@keyframes fxspin{to{transform:rotate(360deg)}}
.fx-gotcha{position:absolute;left:50%;top:42%;transform:translate(-50%,-50%);background:#ffd23f;color:#1b1300;font-weight:900;font-size:34px;padding:14px 26px;border-radius:18px;box-shadow:0 12px 40px rgba(0,0,0,.5);animation:fxpop .35s;white-space:nowrap;max-width:94%}@keyframes fxpop{0%{transform:translate(-50%,-50%) scale(.2) rotate(-14deg)}70%{transform:translate(-50%,-50%) scale(1.12) rotate(3deg)}}
.fx-count{position:absolute;inset:0;display:grid;place-items:center;font-size:200px;font-weight:900;color:#fff;text-shadow:0 8px 40px #000;animation:fxcount .95s forwards}@keyframes fxcount{0%{transform:scale(1.8);opacity:0}25%{transform:scale(1);opacity:1}100%{opacity:0;transform:scale(.7)}}
.fx-flash{position:absolute;inset:0;background:#fff;animation:fxflash .7s forwards}@keyframes fxflash{to{opacity:0}}
.fx-photo{position:absolute;right:24px;bottom:24px;width:min(420px,60%);transform:rotate(-3deg);box-shadow:0 18px 60px rgba(0,0,0,.7);animation:fxphoto 7s forwards;border-radius:6px;overflow:hidden}.fx-photo canvas{width:100%;display:block}@keyframes fxphoto{0%{transform:translateY(60px) rotate(8deg);opacity:0}7%{opacity:1;transform:rotate(-3deg)}90%{opacity:1}100%{opacity:0}}
.fx-notes{position:absolute;left:18px;bottom:18px;display:flex;flex-direction:column;gap:6px;max-width:min(420px,70%)}.fx-notes div{background:rgba(12,16,26,.88);color:#fff;border-radius:12px;padding:8px 14px;font-size:15px;box-shadow:0 6px 20px rgba(0,0,0,.4);overflow-wrap:anywhere}
.fx-aim{position:absolute;inset:0;z-index:6;cursor:crosshair;touch-action:none}
.fx-bar{position:absolute;left:50%;bottom:14px;transform:translateX(-50%);z-index:8;background:rgba(14,18,30,.94);color:#fff;border:1px solid rgba(255,255,255,.14);border-radius:16px;padding:10px 14px;display:flex;flex-direction:column;gap:6px;width:max-content;max-width:min(860px,96%);box-shadow:0 16px 50px rgba(0,0,0,.6);font:13px system-ui,"Segoe UI",sans-serif}
.fx-bar button.size{width:34px;height:32px;padding:0;display:inline-grid;place-items:center}.fx-bar button.size i{border-radius:50%;box-shadow:0 0 0 1px rgba(0,0,0,.4)}.fx-bar.pen{padding:7px 10px}.fx-bar.pen small{display:none}
.fx-row{display:flex;gap:5px;align-items:center;flex-wrap:wrap}.fx-row small{width:62px;opacity:.6}.fx-bar button{border:0;border-radius:9px;background:rgba(255,255,255,.1);color:#fff;font:inherit;padding:6px 10px;cursor:pointer}.fx-ask[hidden]{display:none!important}.fx-ask input{flex:1;min-width:0;border:0;border-radius:9px;background:rgba(255,255,255,.12);color:#fff;font:inherit;font-size:16px;padding:6px 10px}.fx-bar button:hover{background:rgba(255,255,255,.2)}.fx-bar button.on{background:#7c5cff}.fx-bar button.emo{font-size:20px;padding:2px 6px}.fx-bar button.prank{background:rgba(255,77,109,.28)}.fx-bar button.prank.on{background:#ff4d6d}.fx-bar button.dot{width:20px;height:20px;padding:0;border-radius:50%}.fx-bar button.dot.on{outline:2px solid #fff;outline-offset:2px}
.fx-tv{background:radial-gradient(900px 420px at 40% 20%,#3a2a5c,#140f22 75%)!important}.fx-tv>video{border:14px solid #15151b!important;border-radius:16px;box-shadow:0 0 0 2px #2c2c38,0 0 90px rgba(140,110,255,.4);box-sizing:border-box;margin:18px 330px 96px 24px!important;width:auto!important;height:auto!important;min-width:0}
.fx-seats{position:absolute;left:24px;right:330px;bottom:0;display:flex;justify-content:center;align-items:flex-end;gap:14px;height:104px;z-index:4;background:linear-gradient(transparent 38%,#5a3560 38%,#3c2342);border-radius:40px 40px 0 0;pointer-events:none}
.seat{position:relative;text-align:center;color:#fff;font:600 12px system-ui,sans-serif;animation:fxbob 2.6s ease-in-out infinite;padding-bottom:8px}.seat i{display:grid;place-items:center;width:58px;height:58px;border-radius:50%;background:#7c5cff;font:800 26px system-ui;overflow:hidden;margin:0 auto 4px;border:3px solid rgba(255,255,255,.25)}.seat.me i{border-color:#3ddc84}.seat img{width:100%;height:100%;object-fit:cover}.seat em{position:absolute;bottom:92px;left:50%;transform:translateX(-50%);background:#fff;color:#111;border-radius:12px;padding:5px 10px;font:600 13px system-ui;width:max-content;max-width:180px}@keyframes fxbob{50%{transform:translateY(-5px)}}
.fx-chat{position:absolute;right:16px;top:18px;bottom:16px;width:298px;display:flex;flex-direction:column;background:rgba(12,14,24,.8);border-radius:16px;z-index:4;color:#fff;font:14px system-ui,sans-serif}.fx-chat .l{flex:1;overflow:auto;padding:12px;display:flex;flex-direction:column;gap:6px}.fx-chat .l div{overflow-wrap:anywhere}.fx-chat .l b{color:#b9a5ff}.fx-chat form{display:flex;gap:6px;padding:10px}.fx-chat input{flex:1;min-width:0;border:0;border-radius:10px;background:rgba(255,255,255,.1);color:#fff;padding:9px 12px;font:inherit}.fx-chat button{border:0;border-radius:10px;background:#7c5cff;color:#fff;padding:0 14px;cursor:pointer}
@media (max-width:820px){.fx-tv>video{margin:8px 8px 70px 8px!important;border-width:6px!important}.fx-seats{left:8px;right:8px;height:74px}.seat i{width:38px;height:38px;font-size:18px}.fx-chat{width:200px;top:auto;height:150px;bottom:80px;right:8px;opacity:.85}}
@media (pointer:coarse) and (max-width:1000px){.fx-bar{bottom:6px;padding:8px 10px;gap:7px;width:auto;left:6px;right:6px;transform:none;max-width:none;max-height:calc(100% - 12px);overflow-y:auto;overscroll-behavior:contain;user-select:none;-webkit-user-select:none}.fx-row{flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none;flex:none}.fx-row::-webkit-scrollbar{display:none}.fx-row small{width:auto;min-width:54px;flex:none}.fx-bar button{flex:none;min-height:36px;touch-action:manipulation}.fx-bar button.dot{width:28px;height:28px;min-height:0;margin:0 2px}.fx-bar.aiming .fx-row:not(:first-child){display:none}}
@media (prefers-reduced-motion:reduce){.seat{animation:none}}`;
export function fxStyle() { if (document.getElementById('fx-css')) return; const s = document.createElement('style'); s.id = 'fx-css'; s.textContent = FX_CSS; document.head.append(s); }
