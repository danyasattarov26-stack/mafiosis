// The see-through window on top of the game (see main.js). It shows what the main window tells it, and sends back what you press.
import { makeStage, makeFunBar, fxStyle, cleanFx } from './fx.js';
const $ = id => document.getElementById(id), api = window.db10; fxStyle();
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const cmd = (c, a) => api.ovSend({ t: 'cmd', c, a });
let st = { friends: [], party: null, hosts: [], asks: [] }, open = false, fun = null, chatWith = null;
// pranks and photos need the game's picture: a short capture of its own (this window is never part of it)
async function grab() {
  const s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 30, max: 60 }, width: { max: 1280 }, height: { max: 720 } }, audio: false });
  const v = document.createElement('video'); v.muted = true; v.srcObject = s; v.fxStop = () => { s.getTracks().forEach(t => t.stop()); v.srcObject = null; };
  await v.play(); for (let i = 0; i < 40 && !v.videoWidth; i++) await new Promise(r => setTimeout(r, 25)); return v;
}
const stage = makeStage(document.body, { me: () => st.me || '', rect: () => ({ x: 0, y: 0, w: innerWidth, h: innerHeight }), vol: () => 0.6, avatar: n => (st.av || {})[n.toLowerCase()] || '',
  video: async what => { const safe = (await api.ovInfo()).hidden; if (what !== 'photo' && !safe) throw new Error('would film itself'); if (what === 'photo' && !safe) { stage.root.style.visibility = 'hidden'; await new Promise(r => setTimeout(r, 120)); } try { return await grab(); } finally { stage.root.style.visibility = ''; } },
  onPhoto: c => c.toBlob(async b => api.ovSend({ t: 'photo', bytes: new Uint8Array(await b.arrayBuffer()) }), 'image/png') });
api.on('ov-msg', m => {
  if (m.t === 'fx') { const f = cleanFx(m.m); if (f) stage.apply(f); }
  else if (m.t === 'note') stage.note(String(m.text), m.ms || 5000);
  else if (m.t === 'state') { st = m; draw(); }
  else if (m.t === 'chat') { if (m.name === chatWith) msgs(m.l); }
  else if (m.t === 'clear') stage.clear();
  else if (m.t === 'mode') { open = m.open; setFun(open && (m.tab === 'fun' || m.tab === 'draw') ? m.tab : false); $('panel').hidden = !open; draw(); }
});
function setFun(on) {
  const pen = on === 'draw'; if (!!fun === !!on && (!fun || fun.pen === pen)) return; if (fun) { fun.destroy(); fun = null; } $('panel').classList.toggle('fun', !!on); $('panel').classList.toggle('pen', pen);
  if (on) fun = makeFunBar(document.body, { pen: pen ? () => api.ovMode('fx') : null, onMe: { get: () => st.onMe !== false, set: on => { st.onMe = on; cmd('funme', on); } }, stage, rect: () => ({ x: 0, y: 0, w: innerWidth, h: innerHeight }), tv: st.tv, send: f => api.ovSend({ t: 'fx', m: f }), target: 'on everyone who is watching you' });
}
function msgs(l) { const b = $('msgs'); b.replaceChildren(...l.map(m => el('p', m.t, m.mine ? 'me' : ''))); b.scrollTop = b.scrollHeight; }
function pick(n) { chatWith = n; $('cname').textContent = n.toUpperCase(); $('ci').placeholder = `Message ${n}`; $('msgs').replaceChildren(el('small', 'Loading…')); cmd('chat', n); draw(); $('ci').focus(); }
function draw() {
  if (!open) return;
  $('now').textContent = st.playing ? `· ${st.playing}` : ''; $('clock').textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  $('drawbtn').hidden = !st.hosts.length;
  $('funbtn').hidden = !st.fun || !st.hosts.length; $('funbtn').textContent = fun ? '👥 Friends' : '🎉 Fun';
  $('fr').replaceChildren(...(st.friends.length ? st.friends.map(f => { const d = el('div', null, 'fr' + (f.n === chatWith ? ' on' : '')), i = el('i', null, f.live ? 'live' : ''), s = el('span', f.n); s.append(el('small', f.live ? (f.game ? 'Playing ' + f.game : 'Online') : 'Offline')); d.append(i, s); if (f.unread) d.append(el('em', f.unread)); if (f.live && f.n !== 'Watch party') { const b = el('button', '🎙'); b.title = 'Invite to your voice party'; b.onclick = e => { e.stopPropagation(); cmd('party', f.n); }; d.append(b); } d.onclick = () => pick(f.n); return d; }) : [el('small', st.me ? 'No friends yet.' : 'Sign in to DB10 to see your friends.')]));
  const p = $('pty'); if (st.party) { const mu = el('button', st.party.muted ? '🔇 Unmute' : '🎤 Mute'), lv = el('button', 'Leave', 'red'); mu.onclick = () => cmd('mute'); lv.onclick = () => cmd('leave'); p.replaceChildren(el('div', st.party.members.join(', ')), mu, document.createTextNode(' '), lv); } else p.replaceChildren(el('small', 'Press 🎙 next to a friend to talk.'));
  $('wh').hidden = !st.hosts.length; $('watch').replaceChildren(...st.hosts.map(h => { const d = el('div', null, 'fr'), x = el('button', 'Stop', 'red'); d.append(el('span', `${h.ctl ? '🎮' : '👁'} ${h.n}`), x); x.onclick = () => cmd('stop', h.sid); return d; }));
  $('asks').replaceChildren(...st.asks.map(a => { const d = el('div'), y = el('button', 'Allow', 'go'), n = el('button', 'Deny'); d.append(el('span', a.msg), y, n); y.onclick = () => cmd('yes', a.id); n.onclick = () => cmd('no', a.id); return d; }));
}
$('close').onclick = () => api.ovMode('fx'); $('clip').onclick = () => cmd('clip'); $('drawbtn').onclick = () => { setFun('draw'); draw(); }; $('funbtn').onclick = () => { setFun(!fun); draw(); };
$('cf').onsubmit = e => { e.preventDefault(); const t = $('ci').value.trim(); if (!t || !chatWith) return; $('ci').value = ''; cmd('msg', { n: chatWith, t }); };
addEventListener('keydown', e => { if (e.key === 'Escape') api.ovMode('fx'); if (e.key === 'Tab') e.preventDefault(); });
