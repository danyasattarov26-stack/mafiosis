/* DB10 Launcher UI: store, library, friends and downloads. Talks to main.js through window.db10 (preload.js). */
const $ = id => document.getElementById(id);
const api = Object.assign({}, window.db10);
import * as clipMod from './clip.js';
import { PAD_MAPS, makePad, padName } from './pad.js';
import { makeStage, makeFunBar, makeRoom, makeLimiter, cleanFx, fxStyle, pictureRect } from './fx.js';
import { editClip } from './clipedit.js';
fxStyle();
// analytics: what happens in the launcher goes to the account server in small batches (admins see it)
let trackQ = []; const devId = (() => { try { let d = localStorage.getItem('db10-dev'); if (!d) { d = Math.random().toString(36).slice(2, 10); localStorage.setItem('db10-dev', d); } return d; } catch { return 'x'; } })();
function track(t, data = {}) { trackQ.push({ t, ...data, at: Date.now() }); if (trackQ.length >= 30) flushTrack(); }
function flushTrack() { if (!trackQ.length) return; const events = trackQ.splice(0); api.account('track', { events, dev: devId }).catch(() => {}); }
setInterval(flushTrack, 20000); addEventListener('beforeunload', flushTrack);
for (const [k, t] of [['install', 'install'], ['uninstall', 'uninstall'], ['launch', 'launch']]) { const f = api[k]; if (f) api[k] = (id, mode, ...r) => { track(t, { game: id, ...(t === 'launch' ? { mode } : {}) }); return f(id, mode, ...r); }; }
const STORE = 'https://db10-games.vercel.app/';
let catalog = { games: [] }, lib = { games: {} }, me = null, playing = null, presence = new Map(), selected = null, dl = null;

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const img = p => (/^https?:/.test(p) ? p : p); // images ship with the launcher (ui/img); newer games load from the store
const imgUrl = p => `${p}`;
const entry = id => lib.games[id] || { installed: null, playSeconds: 0, lastPlayed: 0, mods: [] };
const hours = s => (s < 3600 ? `${Math.max(0, Math.round(s / 60))} minutes` : `${(s / 3600).toFixed(1)} hours`);
const ago = t => { if (!t) return 'Never'; const d = (Date.now() - t) / 864e5; return d < 1 ? 'Today' : d < 2 ? 'Yesterday' : `${Math.floor(d)} days ago`; };
const mb = b => `${(b / 1048576).toFixed(1)} MB`;
let looks = {}, shopItems = null, quests = null; // looks: everyone's frame, name colour and title
// a player's name in their name colour
const NM = name => { const n = String(name || ''), lk = looks[n.toLowerCase()]; return `<span class="nm ${lk && lk.c ? lk.c : ''}">${esc(n)}</span>`; };
let avatars = {}, buying = null, queued = [], paused = {}; // paused = { id: percent }
// a player's picture (or their initial), clickable to open their profile
const AV = (name, cls = '', style = '') => { const n = String(name || '?'), v = avatars[n.toLowerCase()], lk = looks[n.toLowerCase()]; return `<span class="avatar ${cls} ${lk && lk.f ? 'fr ' + lk.f : ''}" style="${style}" data-profile="${esc(n)}">${v ? `<img src="${STORE}api/account?op=avatar&name=${encodeURIComponent(n)}&v=${v}" alt="">` : esc(n[0].toUpperCase())}</span>`; };
const ownsGame = g => !(g.paid || g.pts) || (me && (me.admin || (me.owned || []).includes(g.id)));
// in your library: you pressed Get (or bought it); like Steam, Get → Install → Play
const gotGame = g => { const e = entry(g.id); return !!(e.got || e.installed || (me && (me.owned || []).includes(g.id))); };
const shop = () => catalog.games.filter(g => !g.mine); // store games (not ones you added yourself)
async function getGame(g) {
  lib = await api.setGot(g.id, true);
  if (me) { const r = await api.account('get', { game: g.id }).catch(() => null); if (r && r.me) { me = r.me; renderMe(); } }
  toast(`${g.name} is in your library. ${!g.zip && g.url ? 'Press Play.' : 'Install it to play.'}`); refresh(); if (document.querySelector('#library.on')) renderLibrary();
}
function playOrInstall(g) {
  if (!gotGame(g)) return openStorePage(g.id);
  if (g.external) return entry(g.id).exe ? api.launch(g.id, 'offline') : openStorePage(g.id);
  if (entry(g.id).installed) return api.launch(g.id, 'offline');
  if (!g.zip && g.url) return api.web ? api.launch(g.id, 'online') : api.openExternal(g.url);
  if (!dl) { api.install(g.id); toast(`Installing ${g.name}…`); } else toast(`${g.name} will install after the current download.`);
}
const wishlist = () => { try { return JSON.parse(localStorage.getItem('db10-wishlist') || '[]'); } catch { return []; } };
const setWishlist = l => { try { localStorage.setItem('db10-wishlist', JSON.stringify(l)); } catch { /* fine */ } };
const unreadTotal = () => (me ? Object.values(me.unread || {}).reduce((t, n) => t + n, 0) : 0);
async function loadAvatars() { const r = await api.apiGet({ op: 'avatars' }); if (r && r.avatars) avatars = r.avatars; if (r && r.looks) looks = r.looks; }
function inputToast(msg, placeholder, label, fn) { // a toast with a text box (Electron has no prompt())
  const wrap = document.createElement('div'); wrap.className = 'invite-toast';
  const i = document.createElement('input'); i.placeholder = placeholder; i.maxLength = 16; i.className = 'toast-input';
  const b = document.createElement('button'); b.className = 'btn install small'; b.textContent = label; b.onclick = () => { $('toast').hidden = true; if (i.value.trim()) fn(i.value.trim()); };
  i.onkeydown = e => { if (e.key === 'Enter') b.click(); };
  wrap.append(i, b); toast(msg, wrap, 30000); setTimeout(() => i.focus(), 50);
}
document.addEventListener('click', e => { const t = e.target.closest('[data-profile]'); if (t && !t.closest('#account-btn')) { e.stopPropagation(); showProfile(t.dataset.profile); } }, true);
async function showProfile(name) {
  const r = await api.apiGet({ op: 'profile', name }); if (!r || r.error) { toast((r && r.error) || 'That profile is unavailable.'); return; }
  const p = r.profile, m = document.createElement('div'); m.className = 'lightbox modal-wrap';
  const friend = me && me.friends.some(f => f.toLowerCase() === p.name.toLowerCase()), self = me && me.name.toLowerCase() === p.name.toLowerCase();
  m.innerHTML = `<div class="modal"><div class="prof-head ${(p.equip || {}).banner || ''}">${AV(p.name, '', 'width:84px;height:84px;font-size:38px')}<div><h2>${NM(p.name)}${p.look && p.look.t ? ` <span class="ptitle">${esc(p.look.t)}</span>` : ''}${p.admin ? ' <span class="tag">Admin</span>' : ''}${p.banned ? ' <span class="soon">Banned</span>' : ''}</h2>${p.show && p.show.status ? `<div>${esc(p.show.status)}</div>` : ''}<div class="muted">${p.lvl ? `⭐ Level ${p.lvl} · ` : ''}On DB10 since ${new Date(p.created).toLocaleDateString()} · ${p.friends} friends · ${p.ach} achievements</div></div></div>
    <p class="bio">${p.bio ? esc(p.bio) : '<span class="muted">No bio yet.</span>'}</p>${p.show && p.show.games.length ? `<div class="showcase">${p.show.games.map(g => `<div><b>${esc(g.name)}</b><small>${hours((g.m || 0) * 60)}</small></div>`).join('')}</div>` : ''}
    <div style="display:flex;gap:8px;flex-wrap:wrap">${friend ? '<button class="btn install small" data-m="chat">💬 Message</button><button class="btn dark small" data-m="pts">🪙 Gift points</button>' : !self && me ? '<button class="btn install small" data-m="add">Add friend</button>' : ''}
    ${me && me.admin && !self ? `<button class="btn dark small" data-m="gift">🎁 Gift a game</button><button class="btn dark small" data-m="${p.banned ? 'unban' : 'ban'}">${p.banned ? 'Unban' : '⛔ Ban'}</button>` : ''}<span class="spacer"></span><button class="btn dark small" data-m="close">Close</button></div></div>`;
  if (p.show && /^#[0-9a-f]{6}$/i.test(p.show.accent)) m.querySelector('.modal').style.boxShadow = `0 0 0 2px ${p.show.accent}, 0 20px 80px ${p.show.accent}55`;
  m.onclick = e => { if (e.target === m) m.remove(); };
  m.querySelectorAll('[data-m]').forEach(b => { b.onclick = async () => {
    const a = b.dataset.m; if (a === 'close') { m.remove(); return; }
    if (a === 'chat') { m.remove(); openChat(p.name); return; }
    if (a === 'add') { const x = await api.account('add', { name: p.name }); if (x.error) toast(x.error); else { me = x.me; renderMe(); toast(`Request sent to ${p.name}`); } m.remove(); return; }
    if (a === 'gift') { m.remove(); giftDialog(p.name); return; }
    if (a === 'pts') { m.remove(); giftPoints(p.name); return; }
    if ((a === 'ban' || a === 'unban') && (a === 'unban' || confirm(`Ban ${p.name}? They are signed out and their posts are hidden.`))) { const x = await api.account('mod', { action: a, name: p.name }); toast(x.error || `${p.name} is ${a === 'ban' ? 'banned' : 'unbanned'}.`); m.remove(); }
  }; });
  document.body.append(m);
}
// send points to a friend: how many, and an optional note
function giftPoints(name) {
  if (!me) return toast('Sign in first.');
  const wrap = document.createElement('div'); wrap.className = 'invite-toast';
  const n = document.createElement('input'); n.type = 'number'; n.min = 10; n.max = 1000; n.step = 10; n.value = Math.min(100, Math.max(10, me.pts || 0)); n.className = 'toast-input'; n.style.width = '90px';
  const note = document.createElement('input'); note.placeholder = 'Note (optional)'; note.maxLength = 80; note.className = 'toast-input';
  const b = document.createElement('button'); b.className = 'btn play small'; b.textContent = 'Send 🪙';
  b.onclick = async () => { b.disabled = true; const r = await api.account('giftpts', { name, amount: +n.value, note: note.value }).catch(e => ({ error: e.message })); if (r.error) { toast(r.error); return; } me = r.me; renderMe(); toast(`🎁 Sent ${r.amount} points to ${r.to}`); if (document.querySelector('#rewards.on')) renderRewards(); };
  n.onkeydown = note.onkeydown = e => { if (e.key === 'Enter') b.click(); };
  wrap.append(n, note, b); toast(`Gift points to ${name} (you have ${(me.pts || 0).toLocaleString()}, up to 1,000 a day):`, wrap, 30000); setTimeout(() => n.focus(), 50);
}
// points friends sent you since you last looked
function checkGifts() {
  if (!me) return; let seen = 0; try { seen = +localStorage.getItem('db10-gifts-' + me.name.toLowerCase()) || 0; } catch { /* fine */ }
  const fresh = (me.gifts || []).filter(g => g.at > seen); if (!fresh.length) return;
  try { localStorage.setItem('db10-gifts-' + me.name.toLowerCase(), String(Math.max(...fresh.map(g => g.at)))); } catch { /* fine */ }
  const tot = fresh.reduce((t, g) => t + g.amount, 0), who = [...new Set(fresh.map(g => g.from))];
  toast(`🎁 ${who.join(', ')} gifted you ${tot.toLocaleString()} points${fresh.length === 1 && fresh[0].note ? `: “${fresh[0].note}”` : '!'}`, null, 8000);
}
function giftDialog(name, gameId) {
  const paid = catalog.games.filter(g => g.paid);
  const go = async (who, id) => { const x = await api.account('mod', { action: 'gift', name: who, game: id }); toast(x.error || `🎁 ${catalog.games.find(g => g.id === id).name} gifted to ${who}`); };
  if (name && gameId) return go(name, gameId);
  if (gameId) return inputToast(`Gift ${catalog.games.find(g => g.id === gameId).name} to:`, 'Account name', 'Gift', n => go(n, gameId));
  const sel = document.createElement('select'); sel.innerHTML = paid.map(g => `<option value="${g.id}">${esc(g.name)}</option>`).join('');
  const b = document.createElement('button'); b.className = 'btn install small'; b.textContent = 'Gift'; b.onclick = () => { $('toast').hidden = true; go(name, sel.value); };
  const wrap = document.createElement('div'); wrap.className = 'invite-toast'; wrap.append(sel, b); toast(`Gift ${name} a game:`, wrap, 20000);
}
function toast(msg, node, ms = 3500) { const t = $('toast'); t.textContent = msg; if (node) t.append(node); t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, ms); }
function fallbackImg(el, path) { el.onerror = () => { el.onerror = null; if (/^(https?|data):/.test(path || '')) el.style.visibility = 'hidden'; else el.src = STORE + path; }; el.src = imgUrl(path); }
function bgImg(el, path) { const i = new Image(); i.onload = () => { el.style.backgroundImage = `url("${path}")`; }; i.onerror = () => { el.style.backgroundImage = `url("${STORE}${path}")`; }; i.src = path; }

/* ----- tabs ----- */
function tab(name) {
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === name));
  document.querySelectorAll('.tab').forEach(s => s.classList.toggle('on', s.id === name));
  if (name === 'library') renderLibrary();
  if (name === 'friends') renderFriends();
  if (name === 'profile') renderProfile();
  if (name === 'rewards') renderRewards();
  if (name === 'analytics') renderAnalytics();
  track('tab', { tab: name });
  if (name === 'community') renderCommunity();
}
document.querySelectorAll('nav button').forEach(b => { b.onclick = () => tab(b.dataset.tab); });
$('account-btn').onclick = () => tab('friends');
$('big-btn').onclick = () => openBig();

/* ----- store ----- */
let heroI = 0, heroTimer = 0, storeFilter = 'All';
$('store-sort').onchange = () => renderStore();
function renderHero() {
  const feat = shop().filter(x => !x.comingSoon), g = feat[heroI % feat.length]; if (!g) return;
  const h = $('hero'); h.innerHTML = `<div class="shot"></div><div class="info"><h3>${esc(g.name)}</h3><p>${esc(g.description)}</p><div class="muted">${esc(g.tagline)}</div><div class="tags">${esc(g.genre).split(' · ').map(t => `<span class="tag">${t}</span>`).join('')}</div><div class="price">${esc(g.price || 'Free')}</div></div>`;
  bgImg(h.querySelector('.shot'), g.image);
  h.onclick = () => openStorePage(g.id);
  $('hero-dots').innerHTML = feat.map((_, i) => `<i class="${i === heroI % feat.length ? 'on' : ''}" data-i="${i}"></i>`).join('');
  $('hero-dots').querySelectorAll('i').forEach(d => { d.onclick = () => { heroI = +d.dataset.i; renderHero(); restartHero(); }; });
}
function restartHero() { clearInterval(heroTimer); heroTimer = setInterval(() => { heroI++; renderHero(); }, 7000); }
function renderStore() {
  renderHero(); restartHero();
  const genres = ['All', ...(wishlist().length ? ['♥ Wishlist'] : []), ...new Set(shop().map(g => g.genre.split(' · ')[0]))];
  $('store-filters').innerHTML = genres.map(x => `<button class="${x === storeFilter ? 'on' : ''}">${esc(x)}</button>`).join('');
  $('store-filters').querySelectorAll('button').forEach(b => { b.onclick = () => { storeFilter = b.textContent; renderStore(); }; });
  const sort = $('store-sort').value, newest = g => (g.news && g.news[0] ? g.news[0].date : '');
  const list = shop().filter(g => storeFilter === 'All' || (storeFilter === '♥ Wishlist' ? wishlist().includes(g.id) : g.genre.split(' · ')[0] === storeFilter)).slice()
    .sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name) : sort === 'newest' ? newest(b).localeCompare(newest(a)) : sort === 'size' ? (a.size || 1e12) - (b.size || 1e12) : 0);
  $('store-grid').innerHTML = '';
  for (const g of list) {
    const c = document.createElement('div'); c.className = 'cap' + (g.comingSoon ? ' soon-cap' : '');
    c.innerHTML = `<div class="shot"></div><div class="meta"><img alt=""><b>${esc(g.name)}</b><small>${esc(g.genre)}${g.community ? ` · by ${esc(g.creator)}` : ''}</small>${g.community && g.status !== 'live' ? `<span class="soon">${g.status === 'rejected' ? 'Not approved' : 'Waiting for review'}</span>` : g.comingSoon ? `<span class="soon">Coming soon${g.paid ? ' · ' + esc(g.price) : ''}</span>` : `<span class="price" style="margin:0">${g.paid && ownsGame(g) ? 'Owned' : esc(g.price || 'Free')}</span>`}</div>`;
    bgImg(c.querySelector('.shot'), g.image); fallbackImg(c.querySelector('img'), g.icon); c.onclick = () => openStorePage(g.id);
    $('store-grid').append(c);
  }
}
function actionButtons(g, big = true) {
  if (g.comingSoon) return `<button class="btn install" disabled>Coming soon</button><button class="btn dark" data-act="wish">${wishlist().includes(g.id) ? '♥ On your wishlist' : '♡ Add to wishlist'}</button>`;
  const e = entry(g.id), busy = dl && dl.id === g.id, needsUpdate = e.installed && e.installed !== g.version, online = (g.url || g.p2p) && e.installed ? '<button class="btn dark" data-act="online">🌐 Play online</button>' : '';
  if (busy) return `<button class="btn install" disabled>${dl.phase === 'install' ? 'Installing…' : `Downloading ${dl.total ? Math.round(dl.done / dl.total * 100) : 0}%`}</button>${dl.phase === 'install' ? '' : '<button class="btn dark" data-act="pause">❚❚ Pause</button>'}`;
  if (g.external) return e.exe && !api.web
    ? `<button class="btn play" data-act="play">▶ Play</button>${g.mine ? '' : '<button class="btn dark" data-act="pickexe">Change game file…</button><button class="btn dark" data-act="forgetexe">Remove</button>'}`
    : `<button class="btn install" data-act="extbuy">Buy · ${esc(g.external.store)}</button>${api.web ? '<span class="muted" style="align-self:center">Already own it? Add it in the DB10 launcher.</span>' : '<button class="btn dark" data-act="pickexe">I already own the game</button>'}`;
  if (queued.includes(g.id)) return '<button class="btn install" disabled>Queued</button><button class="btn dark" data-act="pause">Cancel</button>';
  if (g.pts && !ownsGame(g)) return `<button class="btn play" data-act="ptsbuy">Buy · 🪙 ${g.pts.toLocaleString()}</button>${me ? `<span class="muted" style="align-self:center">You have 🪙 ${(me.pts || 0).toLocaleString()}</span>` : ''}`;
  if (api.web) return ownsGame(g) && g.url ? '<button class="btn play" data-act="browser">▶ Play in your browser</button>' : `<a class="btn install" href="/launcher/" target="_top">${g.url ? 'Sign in to play' : 'Play it in the DB10 launcher'}</a>`;
  if (!ownsGame(g)) return buying && buying.id === g.id ? '<button class="btn install" disabled>Waiting for payment…</button><button class="btn dark" data-act="buy">Open checkout again</button>' : `<button class="btn install" data-act="buy">Buy · ${esc(g.price)}</button>`;
  if (!gotGame(g)) return `<button class="btn install" data-act="get">＋ Get${g.paid ? '' : ' · Free'}</button>`;
  if (!e.installed && !g.zip && g.url) return '<button class="btn play" data-act="browser">▶ Play in your browser</button>'; // too big to download
  if (!e.installed) return `<button class="btn install" data-act="install">${paused[g.id] != null ? `▶ Resume download (${paused[g.id]}%)` : '⬇ Install'}</button>`;
  return `<button class="btn play" data-act="play">▶ Play${g.url ? ' offline' : ''}</button>${needsUpdate ? '<button class="btn install" data-act="install" style="font-size:15px;padding:9px 18px">Update</button>' : ''}${online}`;
}
function wireActions(root, g) {
  root.querySelectorAll('[data-act]').forEach(b => {
    b.onclick = async () => {
      const a = b.dataset.act;
      if (a === 'install') { const r = await api.install(g.id); if (r && r.error) toast(r.error); else if (r && r.queued) toast(`${g.name} is queued. It starts when the current download is done.`); }
      if (a === 'pause') await api.pauseDownload(g.id);
      if (a === 'verify') { const r = await api.verify(g.id); if (r.error) return toast(r.error); if (!r.bad) return toast(`✔ All ${r.checked} files of ${g.name} are fine.`); const fix = document.createElement('button'); fix.className = 'btn install small'; fix.textContent = 'Repair'; fix.onclick = () => { $('toast').hidden = true; api.install(g.id); }; toast(`${r.bad} of ${r.checked} files of ${g.name} are missing or damaged.`, fix, 15000); }
      if (a === 'approve' || a === 'reject') { const x = await api.account('approve', { id: g.id, approve: a === 'approve' }); toast(x.error || (a === 'approve' ? `🎉 ${g.name} is live in the store` : `${g.name} was rejected`)); catalog = await api.reloadCatalog(); renderStore(); openStorePage(g.id); }
      if (a === 'cbuild') uploadBuild(g);
      if (a === 'play') api.launch(g.id, 'offline');
      if (a === 'wish') { const l = wishlist(), i = l.indexOf(g.id); if (i >= 0) l.splice(i, 1); else l.push(g.id); setWishlist(l); toast(i >= 0 ? `Removed ${g.name} from your wishlist` : `♥ ${g.name} is on your wishlist. We'll tell you the moment it's out.`); refresh(); renderStore(); }
      if (a === 'buy') buyGame(g);
      if (a === 'get') getGame(g);
      if (a === 'extbuy') { if (api.web) window.open(g.external.buy, '_blank', 'noopener'); else api.openExternal(g.external.buy); }
      if (a === 'pickexe') { toast(`Pick ${g.name}'s game file: the .exe (or its shortcut) on Windows, the app on a Mac.`); lib = await api.pickExe(g.id); if (entry(g.id).exe) toast(`✔ ${g.name} is in your library. Press Play to start it.`); refresh(); if (!$('store-page').hidden) openStorePage(g.id); if (document.querySelector('#library.on')) renderLibrary(); }
      if (a === 'forgetexe') { if (!confirm(`Remove ${g.name} from DB10? The game itself stays on your PC.`)) return; lib = await api.forgetExe(g.id); if (g.mine) { catalog.games = catalog.games.filter(x => x.id !== g.id); selected = null; } refresh(); if (!$('store-page').hidden) openStorePage(g.id); if (document.querySelector('#library.on')) renderLibrary(); }
      if (a === 'ptsbuy') { if (!me) { toast('Sign in on the FRIENDS tab to buy games with points.'); return; } if ((me.pts || 0) < g.pts) { toast(`You need ${(g.pts - (me.pts || 0)).toLocaleString()} more points. Finish daily quests in REWARDS to earn them.`); return; } if (!confirm(`Buy ${g.name} for ${g.pts.toLocaleString()} points?`)) return; const r = await api.account('get', { game: g.id }).catch(e => ({ error: e.message })); if (r.error) { toast(r.error); return; } me = r.me; renderMe(); lib = await api.setGot(g.id, true); toast(`🎉 ${g.name} is yours! Install it to play.`); refresh(); openStorePage(g.id); }
      if (a === 'release-folder' || a === 'release-zip') { const r = await api.release(g.id, a === 'release-zip' ? 'zip' : 'folder'); if (r && r.error) toast(r.error); }
      if (a === 'gift') giftDialog(null, g.id);
      if (a === 'unrelease' && confirm(`Take the ${g.name} build down? Players can't download it until you upload one again.`)) { const x = await api.account('mod', { action: 'unrelease', game: g.id }); toast(x.error || `${g.name} build taken down`); catalog = await api.reloadCatalog(); renderStore(); openStorePage(g.id); }
      if (a === 'online') api.launch(g.id, 'online');
      if (a === 'uninstall') { if (confirm(`Uninstall ${g.name}? Your progress is kept.`)) { lib = await api.uninstall(g.id); refresh(); } }
      if (a === 'folder') api.openFolder(g.id);
      if (a === 'browser') api.openExternal(api.web ? location.origin + '/' + g.id : g.url); // web: the short db10.fun link
    };
  });
}
function openStorePage(id) {
  const g = catalog.games.find(x => x.id === id); if (!g) return;
  tab('store'); track('page', { game: id }); $('store-home').hidden = true; const p = $('store-page'); p.hidden = false;
  p.innerHTML = `<button class="back" id="store-back">‹ All games</button>
    <h1 class="page-title">${esc(g.name)}</h1><div class="page-genre">${esc(g.genre)} · ${esc(g.tagline)}${g.community ? ` · <span class="tag">Community</span> made by <b data-profile="${esc(g.creator)}" style="cursor:pointer">${esc(g.creator)}</b>` : ''}</div>
    <div class="page-top"><div class="shot"></div><div class="page-side"><img alt=""><p>${esc(g.description)}</p><div class="tags">${esc(g.genre).split(' · ').map(t => `<span class="tag">${t}</span>`).join(' ')}</div></div></div>
    <div class="buybox"><h4>${g.paid && !ownsGame(g) && !g.comingSoon ? 'Buy' : 'Play'} ${esc(g.name)}</h4><span class="price" style="margin:0">${g.paid && ownsGame(g) && !g.comingSoon ? 'In your library' : esc(g.price || 'Free')}</span><span class="acts"></span></div>
    ${g.community && me && (me.admin || me.name.toLowerCase() === g.creator.toLowerCase()) ? `<div class="box admin-box"><h5>${me.admin ? 'Community game' : 'Your game'} · ${g.status === 'live' ? 'Live in the store' : g.status === 'rejected' ? 'Not approved' : g.version ? 'Waiting for review' : 'Needs a build'}</h5><p class="muted">${g.version ? `Build ${esc(g.version)} · ${mb(g.size)}.` : 'Upload a zip of your game to send it for review.'} A new build goes back to review before players get it.</p><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn dark small" data-act="cbuild">⬆ Upload a build (.zip)…</button>${me.admin && g.status !== 'live' && g.version ? '<button class="btn play small" data-act="approve">✔ Approve</button>' : ''}${me.admin && g.status !== 'rejected' ? '<button class="btn dark small" data-act="reject">✖ Reject</button>' : ''}</div></div>` : ''}
    ${me && me.admin && !g.community ? `<div class="box admin-box"><h5>Admin</h5><p class="muted">Put a build of ${esc(g.name)} in place: pick the game's folder (with index.html) or a zip of it. It goes live for ${g.paid ? 'everyone who owns it' : 'everyone'} straight away${g.comingSoon ? ' and the game stops being "Coming soon"' : ''}.</p><div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn install small" data-act="release-folder">⬆ Upload game folder…</button><button class="btn dark small" data-act="release-zip">Upload .zip…</button>${g.paid ? '<button class="btn dark small" data-act="gift">🎁 Gift to a player…</button>' : ''}${g.released ? '<button class="btn dark small" data-act="unrelease">Take this build down</button>' : ''}</div></div>` : ''}
    <div class="cols"><div class="box"><h5>About this game</h5><ul>${(g.features || []).map(f => `<li>${esc(f)}</li>`).join('')}</ul></div>
    <div class="box"><h5>What's new</h5>${(g.news || []).map(n => `<div class="news-item"><small>${esc(n.date)}</small>${esc(n.text)}</div>`).join('')}${g.comingSoon ? '<p class="muted" style="margin-top:10px">Not out yet. Check back soon!</p>' : (g.external ? `<p class="muted" style="margin-top:10px">Sold on ${esc(g.external.store)}. DB10 starts the copy on your PC.</p>` : `<p class="muted" style="margin-top:10px">Download: ${mb(g.size)} · Version ${esc(g.version)}</p>`)}</div></div>${g.comingSoon ? '' : '<div class="box" style="margin-top:16px" id="reviews"><h5>Player reviews</h5><p class="muted">Loading…</p></div>'}`;
  bgImg(p.querySelector('.shot'), g.image); fallbackImg(p.querySelector('.page-side img'), g.image);
  const acts = p.querySelector('.acts'); acts.innerHTML = actionButtons(g); acts.style.display = 'flex'; acts.style.gap = '8px'; wireActions(acts, g);
  p.querySelectorAll('.admin-box').forEach(adm => wireActions(adm, g));
  $('store-back').onclick = () => { p.hidden = true; $('store-home').hidden = false; };
  p.dataset.id = id;
  if (!g.comingSoon) loadReviews(g);
}

async function loadReviews(g, data) {
  const box = $('reviews'); if (!box) return;
  const r = data || await api.apiGet({ op: 'reviews', game: g.id });
  if (!r || r.error) { box.innerHTML = '<h5>Player reviews</h5><p class="muted">Reviews are unavailable right now.</p>'; return; }
  const n = r.up + r.down, pct = n ? Math.round(r.up / n * 100) : 0, mine = me && r.list.find(x => x.name.toLowerCase() === me.name.toLowerCase());
  box.innerHTML = `<h5>Player reviews</h5><p>${n ? `<b style="color:${pct >= 70 ? '#66c0f4' : pct >= 40 ? '#b9a074' : '#a34c25'}">${pct >= 80 ? 'Very positive' : pct >= 70 ? 'Mostly positive' : pct >= 40 ? 'Mixed' : 'Mostly negative'}</b> · ${pct}% of ${n} review${n === 1 ? '' : 's'} are positive` : 'No reviews yet. Be the first!'}</p>
    ${me ? `<div class="thumbs"><button class="btn dark ${mine && mine.up ? 'on' : ''}" data-up="1">👍</button> <button class="btn dark ${mine && !mine.up ? 'on' : ''}" data-up="0">👎</button></div><textarea class="rev" maxlength="400" placeholder="What did you think? (optional)">${esc(mine ? mine.text : '')}</textarea>` : '<p class="muted">Sign in (FRIENDS tab) to write a review.</p>'}
    ${r.list.map(x => `<div class="review">${x.up ? '👍' : '👎'} <b>${esc(x.name)}</b> <small class="muted">${new Date(x.at).toLocaleDateString()}</small><div>${esc(x.text)}</div></div>`).join('')}`;
  box.querySelectorAll('[data-up]').forEach(b => { b.onclick = async () => { const res = await api.account('review', { game: g.id, up: b.dataset.up === '1', text: box.querySelector('textarea').value }); if (res.error) return toast(res.error); lib.reviewed = true; api.setFlag && api.setFlag('reviewed'); toast('Thanks for your review!'); loadReviews(g, res); }; });
}

/* ----- library ----- */
function renderLibrary() {
  const q = $('lib-search').value.trim().toLowerCase(), list = $('lib-list'); list.innerHTML = '';
  const games = catalog.games.filter(g => !g.comingSoon && (api.web || gotGame(g)) && (!q || g.name.toLowerCase().includes(q))).sort((a, b) => (entry(b.id).installed ? 1 : 0) - (entry(a.id).installed ? 1 : 0) || a.name.localeCompare(b.name));
  $('lib-count').textContent = `(${games.length})`;
  $('lib-home').classList.toggle('on', !selected);
  for (const g of games) {
    const li = document.createElement('li'); li.className = `${entry(g.id).installed ? 'installed' : ''} ${selected === g.id ? 'on' : ''}`;
    li.innerHTML = `<img alt=""><span>${esc(g.name)}</span>${playing && playing.id === g.id ? '<span class="run">Running</span>' : ''}`;
    fallbackImg(li.querySelector('img'), g.icon);
    li.onclick = () => { selected = g.id; renderLibrary(); };
    li.ondblclick = () => playOrInstall(g);
    list.append(li);
  }
  renderGame();
}
$('lib-search').oninput = renderLibrary;
/* ----- add your own games (any game on this PC, or your Steam library), like Steam's "Add a game" ----- */
function putMine(list, sel) {
  for (const g of list) { const i = catalog.games.findIndex(x => x.id === g.id); if (i >= 0) catalog.games[i] = g; else catalog.games.push(g); }
  if (sel) { selected = sel; subtab = 'news'; } renderLibrary();
}
function modal(html) {
  const m = document.createElement('div'); m.className = 'db-modal';
  m.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:50;display:flex;align-items:center;justify-content:center';
  m.innerHTML = `<div style="background:#1e2633;border:1px solid #3a4658;border-radius:10px;padding:20px;width:min(520px,92vw);max-height:80vh;display:flex;flex-direction:column;gap:12px">${html}</div>`;
  m.onclick = e => { if (e.target === m) m.remove(); }; document.body.append(m); return m;
}
async function addGameFile() {
  const r = await api.addGame(); if (!r) return; lib = r.lib; putMine([r.game], r.game.id);
  toast(r.already ? `${r.game.name} is already in your library.` : `✔ Added ${r.game.name}. Rename it or give it a picture in Manage.`);
}
async function importSteam() {
  const list = await api.steamGames();
  if (!list.length) return toast("Couldn't find Steam games on this PC. Is Steam installed? You can still add any game with “Pick a game file”.", null, 7000);
  const fresh = list.filter(s => !s.added);
  const m = modal(`<h3 style="margin:0">Your Steam games (${list.length})</h3><p class="muted" style="margin:0">Pick the ones to show in DB10. Play starts them through Steam.</p>
    <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="st-all" checked style="width:auto"> Select all</label>
    <div style="overflow:auto;display:flex;flex-direction:column;gap:4px">${list.map(s => `<label style="display:flex;gap:8px;align-items:center;${s.added ? 'opacity:.5' : ''}"><input type="checkbox" style="width:auto" data-app="${esc(s.appid)}" ${s.added ? 'disabled' : 'checked'}> ${esc(s.name)}${s.added ? ' <small class="muted">(already added)</small>' : ''}</label>`).join('')}</div>
    <div style="display:flex;gap:8px;justify-content:flex-end"><button class="btn dark" id="st-no">Cancel</button><button class="btn play" id="st-ok">Add games</button></div>`);
  const boxes = [...m.querySelectorAll('[data-app]:not([disabled])')];
  const count = () => { m.querySelector('#st-ok').textContent = `Add ${boxes.filter(b => b.checked).length} games`; };
  m.querySelector('#st-all').onchange = e => { boxes.forEach(b => (b.checked = e.target.checked)); count(); }; boxes.forEach(b => (b.onchange = count)); count();
  m.querySelector('#st-no').onclick = () => m.remove();
  m.querySelector('#st-ok').onclick = async () => {
    const pick = fresh.filter(s => boxes.find(b => b.dataset.app === s.appid && b.checked)); m.remove(); if (!pick.length) return;
    const r = await api.addSteam(pick); lib = r.lib; putMine(r.added, r.added[0] && r.added[0].id); toast(`✔ Added ${r.added.length} Steam game${r.added.length === 1 ? '' : 's'} to your library.`);
  };
}
if ($('add-game')) {
  if (api.web || !api.addGame) $('add-game').hidden = true;
  else $('add-game').onclick = () => {
    const m = modal(`<h3 style="margin:0">Add a game</h3><p class="muted" style="margin:0">Any game on your PC can live in your DB10 library: press Play here to start it.</p>
      <button class="btn play" id="ag-file">📁 Pick a game file… <small style="font-weight:400">(.exe or shortcut)</small></button>
      <button class="btn dark" id="ag-steam">🎮 Import from Steam…</button><button class="btn dark" id="ag-no">Cancel</button>`);
    m.querySelector('#ag-file').onclick = () => { m.remove(); addGameFile(); };
    m.querySelector('#ag-steam').onclick = () => { m.remove(); importSteam(); };
    m.querySelector('#ag-no').onclick = () => m.remove();
  };
}

let subtab = 'news';
// 📊 play time per day, kept on this PC (the launcher's own total stays the main number)
const playlog = () => { try { return JSON.parse(localStorage.getItem('db10-playlog') || '{}'); } catch { return {}; } };
const dayKey = t => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
let playStart = null;
function playLog(was, p) {
  if (p && (!was || was.id !== p.id)) playStart = { id: p.id, at: Date.now() };
  if ((!p || (was && p && was.id !== p.id)) && playStart) {
    const L = playlog(), e = L[playStart.id] || (L[playStart.id] = { days: {}, sessions: 0, first: playStart.at, longest: 0 }), secs = Math.round((Date.now() - playStart.at) / 1000);
    if (secs > 20) { e.days[dayKey(playStart.at)] = (e.days[dayKey(playStart.at)] || 0) + secs; e.sessions++; e.longest = Math.max(e.longest || 0, secs); for (const k of Object.keys(e.days).sort().slice(0, -60)) delete e.days[k]; }
    try { localStorage.setItem('db10-playlog', JSON.stringify(L)); } catch { /* full */ }
    playStart = p && was && p.id !== was.id ? { id: p.id, at: Date.now() } : null;
  }
}
function renderStats(g, pane) {
  const e = entry(g.id), L = playlog()[g.id] || { days: {}, sessions: 0 }, days = [];
  for (let i = 13; i >= 0; i--) { const t = Date.now() - i * 864e5; days.push({ k: dayKey(t), d: new Date(t), s: L.days[dayKey(t)] || 0 }); }
  const max = Math.max(600, ...days.map(x => x.s)), week = days.slice(7).reduce((a, x) => a + x.s, 0), ach = g.achievements ? ((me && me.ach && me.ach[g.id]) || []).length : null;
  pane.innerHTML = `<div class="stats-grid">
      <div class="stat-card"><small>Total play time</small><b>${hours(e.playSeconds || 0)}</b></div>
      <div class="stat-card"><small>This week</small><b>${hours(week)}</b></div>
      <div class="stat-card"><small>Sessions</small><b>${L.sessions || (e.lastPlayed ? '1+' : 0)}</b></div>
      <div class="stat-card"><small>Longest session</small><b>${L.longest ? hours(L.longest) : '—'}</b></div>
      <div class="stat-card"><small>Last played</small><b>${ago(e.lastPlayed)}</b></div>
      ${ach != null ? `<div class="stat-card"><small>Achievements</small><b>${ach} / ${g.achievements.length}</b></div>` : ''}</div>
    <h5 style="margin:18px 0 8px">Last 14 days</h5>
    <div class="bars">${days.map(x => `<div class="bar" title="${x.d.toLocaleDateString()} · ${hours(x.s)}"><i style="height:${Math.round(x.s / max * 100)}%"></i><small>${x.d.toLocaleDateString(undefined, { weekday: 'narrow' })}</small></div>`).join('')}</div>
    <p class="muted" style="margin-top:10px">Day-by-day time is counted on this PC from now on; the total includes everything before.</p>`;
}
async function renderMedia(g, pane) {
  pane.innerHTML = `${g.trailer ? `<h5>Trailer</h5><video class="trailer" src="${esc(g.trailer)}" controls preload="metadata"></video>` : ''}
    <div style="display:flex;align-items:center;gap:10px"><h5 style="margin:0">🎬 Your clips</h5><span class="spacer"></span>${api.listClips ? '<button class="btn dark small" id="clips-dir">📁 Clips folder</button>' : ''}<label class="muted" style="display:flex;gap:6px;align-items:center;font-size:13px"><input type="checkbox" id="clips-on" ${clipsOff() ? '' : 'checked'}> Record clips while I play (F8 saves the last 30 s)</label></div>
    <div class="media-grid" id="clip-list"><p class="muted">Loading…</p></div>
    <h5 style="margin-top:18px">📸 Your screenshots <span class="muted" style="font-weight:400">(F12 in a game)</span></h5><div class="media-grid" id="shot-list"></div>`;
  $('clips-on').onchange = e => { try { localStorage.setItem('db10-clips', e.target.checked ? '1' : '0'); } catch { /* fine */ } if (!e.target.checked && !spHosts.length) stopHostClips(); else if (e.target.checked && playing) startHostClips(); };
  if ($('clips-dir')) $('clips-dir').onclick = () => api.showClip(null);
  const want = String(g.name).replace(/[^\p{L}\p{N} _-]/gu, '').slice(0, 30).toLowerCase();
  const clips = api.listClips ? (await api.listClips()).filter(c => c.file.toLowerCase().startsWith(`db10 clip ${want} `)) : [];
  $('clip-list').innerHTML = clips.length ? clips.map(c => `<div class="media"><video src="db10://clips/${encodeURIComponent(c.file)}" controls preload="metadata"></video><small>${ago(c.at)} · ${mb(c.size)} <a href="#" data-show="${esc(c.path)}">Show</a>${api.readClip ? ` · <a href="#" data-edit="${esc(c.file)}">✂ Edit &amp; share</a> · <a href="#" data-del="${esc(c.file)}">Delete</a>` : ''}</small></div>`).join('') : `<p class="muted">${api.listClips ? `No clips of ${esc(g.name)} yet. Press F8 while playing to save the last 30 seconds, picture and sound.` : 'Clips arrive with launcher 1.10. Update from the tray or the top bar.'}</p>`;
  pane.querySelectorAll('[data-show]').forEach(a => { a.onclick = ev => { ev.preventDefault(); api.showClip(a.dataset.show); }; });
  pane.querySelectorAll('[data-edit]').forEach(a => { a.onclick = async ev => { ev.preventDefault(); const b = await api.readClip(a.dataset.edit); if (!b) return toast("That clip couldn't be opened."); openClip(new Blob([b], { type: a.dataset.edit.endsWith('mp4') ? 'video/mp4' : 'video/webm' }), a.dataset.edit, g.id); }; });
  pane.querySelectorAll('[data-del]').forEach(a => { a.onclick = async ev => { ev.preventDefault(); if (confirm('Move this clip to the recycle bin?') && await api.deleteClip(a.dataset.del)) renderGame(); }; });
  const shots = (await api.shots().catch(() => [])).filter(x => x.game === g.id);
  $('shot-list').innerHTML = shots.length ? shots.map(x => `<div class="media"><img src="db10://shots/${x.file}" alt=""><small>${ago(x.at)}</small></div>`).join('') : '<p class="muted">No screenshots yet.</p>';
}
$('lib-home').onclick = () => { selected = null; renderLibrary(); };
function renderHome() {
  const v = $('game-view'), all = catalog.games.filter(g => !g.comingSoon && (api.web || gotGame(g)));
  const recent = all.filter(g => entry(g.id).lastPlayed).sort((a, b) => entry(b.id).lastPlayed - entry(a.id).lastPlayed).slice(0, 8);
  const tile = g => `<div class="tile ${g.cover ? 'cv' : ''}" data-id="${g.id}"><div class="shot" data-img="${esc(g.cover || g.image)}"></div><div class="t">${esc(g.name)}<small>${entry(g.id).lastPlayed ? ago(entry(g.id).lastPlayed) + ' · ' + hours(entry(g.id).playSeconds || 0) : entry(g.id).installed ? 'Installed' : 'Not installed'}</small></div></div>`;
  v.innerHTML = `<div class="home"><h3>RECENTLY PLAYED</h3>${recent.length ? `<div class="row">${recent.map(tile).join('')}</div>` : '<p class="muted">Nothing yet. Pick a game and press Play!</p>'}<h3>YOUR GAMES (${all.length})</h3>${all.length ? `<div class="row" style="flex-wrap:wrap">${all.map(tile).join('')}</div>` : '<p class="muted">Your library is empty. Find a game in the STORE and press Get.</p>'}</div>`;
  v.querySelectorAll('.tile').forEach(t => { bgImg(t.querySelector('.shot'), t.querySelector('.shot').dataset.img); t.onclick = () => { selected = t.dataset.id; renderLibrary(); }; t.ondblclick = () => playOrInstall(catalog.games.find(g => g.id === t.dataset.id)); });
}
function renderGame() {
  const g = catalog.games.find(x => x.id === selected), v = $('game-view'); if (!g) { renderHome(); return; }
  const e = entry(g.id);
  v.innerHTML = `<div class="game-hero"><h1>${esc(g.name)}</h1></div>
    <div class="actionbar"><span class="acts" style="display:flex;gap:8px"></span>
      <div class="stat">Last played<b>${ago(e.lastPlayed)}</b></div><div class="stat">Play time<b>${hours(e.playSeconds || 0)}</b></div>
      ${g.mine ? `<div class="stat">From<b>${g.steam ? 'Steam' : 'Your PC'}</b></div>` : `<div class="stat">${e.installed ? 'Installed' : 'Size'}<b>${e.installed ? 'Version ' + esc(e.installed) : mb(g.size)}</b></div>`}</div>
    <div class="subtabs"><button data-st="news">What's new</button>${g.mods ? `<button data-st="mods">Mods (${g.mods.list.length})</button>` : ''}<button data-st="ach">🏆 Achievements (${((me && me.ach && me.ach[g.id]) || []).length + gotGach(g).length}/${(g.achievements || []).length + GACH.length})</button>${g.boards ? '<button data-st="board">Leaderboard</button>' : ''}${me ? '<button data-st="quests">Daily quests</button>' : ''}<button data-st="stats">📊 Stats</button><button data-st="media">🎬 Clips &amp; shots</button><button data-st="controls">Controls</button><button data-st="manage">Manage</button></div>
    <div class="subpane" id="subpane"></div>`;
  if (g.mine && !g.image) { const h = v.querySelector('.game-hero'); h.style.background = 'linear-gradient(135deg,#2a3a55,#141b26)'; if (g.icon) h.insertAdjacentHTML('afterbegin', `<img src="${esc(g.icon)}" alt="" style="width:64px;height:64px;image-rendering:auto;margin-bottom:8px">`); }
  else bgImg(v.querySelector('.game-hero'), g.image);
  const acts = v.querySelector('.acts'); acts.innerHTML = actionButtons(g); wireActions(acts, g);
  if ((subtab === 'quests' && !me) || (subtab === 'mods' && !g.mods) || (subtab === 'board' && !g.boards)) subtab = 'news';
  v.querySelectorAll('[data-st]').forEach(b => { b.classList.toggle('on', b.dataset.st === subtab); b.onclick = () => { subtab = b.dataset.st; renderGame(); }; });
  const pane = $('subpane');
  if (subtab === 'news') pane.innerHTML = `<p>${esc(g.description)}</p>${(g.news || []).map(n => `<div class="news-item"><small>${esc(n.date)}</small>${esc(n.text)}</div>`).join('')}`;
  if (subtab === 'mods') {
    pane.innerHTML = `<p class="muted">Official mods for ${esc(g.name)}. Switch them on, then play: they work in both the installed and the online version.</p>`;
    for (const m of g.mods.list) {
      const on = (e.mods || []).includes(m.id), row = document.createElement('div'); row.className = 'mod';
      row.innerHTML = `<div><b>${esc(m.name)}</b><small>${esc(m.description)} · v${esc(m.version)} · by ${esc(m.author)}</small></div><button class="switch" role="switch" aria-checked="${on}" aria-label="${esc(m.name)}"></button>`;
      row.querySelector('.switch').onclick = async () => { const ids = new Set(e.mods || []); if (on) ids.delete(m.id); else ids.add(m.id); lib = await api.setMods(g.id, [...ids]); renderGame(); if (playing && playing.id === g.id) toast('Restart the game to apply mods.'); };
      pane.append(row);
    }
  }
  if (subtab === 'ach') {
    const have = (me && me.ach && me.ach[g.id]) || [];
    pane.innerHTML = `${me ? '' : '<p class="muted">Sign in on the FRIENDS tab to earn achievements.</p>'}${g.achievements ? `<h5 style="margin:0 0 8px">${esc(g.name)} achievements</h5>` : ''}<div class="badges">${(g.achievements || []).map(a => `<div class="badge-card ${have.includes(a.id) ? '' : 'off'}"><div class="b">${a.icon}</div><b>${esc(a.name)}</b><small>${esc(a.desc)}</small></div>`).join('')}</div>${g.achievements ? '<div style="height:16px"></div>' : ''}${gachHtml(g)}<p class="muted">Achievements are checked when you close the game. They work for every game, also Steam ones and games you added, and raise your level.</p>`;
  }
  if (subtab === 'board') {
    pane.innerHTML = '<p class="muted">Loading…</p>';
    Promise.all(g.boards.map(b => api.apiGet({ op: 'board', game: g.id, board: b.id }).then(r => [b, (r && r.list) || []]))).then(rows => {
      if (subtab !== 'board' || selected !== g.id) return;
      pane.innerHTML = rows.map(([b, l]) => `<h3 class="board-title">${esc(b.name)}</h3>${l.length ? `<div class="board">${l.map((r, i) => `<div class="brow ${me && r.name.toLowerCase() === me.name.toLowerCase() ? 'me' : ''}"><span class="rank">${i < 3 ? ['🥇', '🥈', '🥉'][i] : i + 1}</span>${AV(r.name, 'sm')}<b data-profile="${esc(r.name)}">${esc(r.name)}</b><span class="spacer"></span><span class="score">${Number(r.score).toLocaleString()} ${esc(b.unit || '')}</span></div>`).join('')}</div>` : '<p class="muted">No scores yet. Play and be the first!</p>'}`).join('') + `<p class="muted">${me ? 'Your best is sent when you close the game.' : 'Sign in on the FRIENDS tab to get on the board.'}</p>`;
    });
  }
  if (subtab === 'quests') { pane.innerHTML = '<p class="muted">Loading…</p>'; loadQuests().then(() => { if (subtab !== 'quests' || selected !== g.id) return; pane.innerHTML = questBlock(g) || `<p class="muted">Get ${esc(g.name)} to get its daily quests.</p>`; wireQuests(pane, renderGame); }); }
  if (subtab === 'stats') renderStats(g, pane);
  if (subtab === 'media') renderMedia(g, pane);
  if (subtab === 'controls') pane.innerHTML = `<div class="keys"><kbd>F11</kbd><span>Fullscreen</span><kbd>F5</kbd><span>Reload the game</span><kbd>F12</kbd><span>Screenshot (share it in Community)</span><kbd>Ctrl + / −</kbd><span>Zoom in / out (Ctrl 0 resets)</span>${(g.keys || []).map(k => `<kbd>${esc(k.key)}</kbd><span>${esc(k.label)}</span>`).join('')}</div><p class="muted">The game's own controls are shown inside the game.</p>`;
  if (subtab === 'manage') {
    pane.innerHTML = `<div style="display:flex;gap:8px;flex-wrap:wrap">${e.installed ? '<button class="btn dark" data-act="verify">Verify files</button><button class="btn dark" data-act="folder">Open install folder</button><button class="btn dark" data-act="uninstall">Uninstall</button>' : ''}${g.url ? '<button class="btn dark" data-act="browser">Open in your browser</button>' : ''}</div><p class="muted">Installed games are kept in the launcher's folder. Saves made in the installed and the online version are separate.</p>`;
    wireActions(pane, g);
    if (g.external && canBl()) {
      const l = document.createElement('label'); l.style.cssText = 'display:flex;gap:10px;align-items:flex-start;cursor:pointer;margin-top:14px';
      l.innerHTML = `<input type="checkbox" class="bl-on" style="margin-top:3px" ${lib.borderless ? 'checked' : ''}><span><b>🪟 Switch my games to borderless automatically</b><br><span class="muted" style="font-size:13px">${BL_TIP} For every game you start from DB10 or Steam.</span></span>`;
      l.querySelector('input').onchange = e => setBorderless(e.target.checked); pane.append(l);
    }
    if (g.external && api.saveFolder) { const fb = document.createElement('div'); pane.append(fb); renderFolder(g, fb); }
    if (g.mine && api.editGame) {
      const box = document.createElement('div'); box.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;margin-top:12px';
      box.innerHTML = `<button class="btn dark" id="my-rename">✏ Rename</button><button class="btn dark" id="my-pic">🖼 Change picture…</button>${g.steam ? '' : '<button class="btn dark" data-act="pickexe">Change game file…</button>'}<button class="btn dark" data-act="forgetexe">Remove from library</button>`;
      pane.prepend(box); wireActions(box, g);
      box.querySelector('#my-rename').onclick = () => inputToast(`New name for ${g.name}:`, 'Name', 'Rename', async n => { const r = await api.editGame(g.id, { name: n }); if (r && r.game) { lib = r.lib; putMine([r.game], g.id); } });
      box.querySelector('#my-pic').onclick = async () => { const r = await api.editGame(g.id, { picture: true }); if (r && r.error) toast(r.error); else if (r && r.game) { lib = r.lib; putMine([r.game], g.id); } };
    }
  }
}

/* ----- friends + accounts ----- */
function renderMe() {
  $('me-name').textContent = me ? me.name : 'Sign in';
  $('me-avatar').innerHTML = me && avatars[me.name.toLowerCase()] ? `<img src="${STORE}api/account?op=avatar&name=${encodeURIComponent(me.name)}&v=${avatars[me.name.toLowerCase()]}" alt="">` : esc(me ? me.name[0].toUpperCase() : '?');
  checkGifts();
  $('nav-ana').hidden = !(me && me.admin); if (api.funKey && renderMe.fun !== !!me) { renderMe.fun = !!me; api.funKey(renderMe.fun); }
  $('me-pts').hidden = !me; if (me) { $('me-pts').textContent = `🪙 ${(me.pts || 0).toLocaleString()}`; $('me-pts').onclick = () => tab('rewards'); }
  const n = me ? me.incoming.length + unreadTotal() : 0; $('req-badge').hidden = !n; $('req-badge').textContent = n;
}
function friendRow(name, extra = '') {
  const p = presence.get(name.toLowerCase()), live = p && Date.now() - p.at < 75000, game = live && p.game && catalog.games.find(g => g.id === p.game);
  const cls = live ? (game ? 'ingame' : 'online') : '';
  const watch = live && game && !api.web ? `<button class="btn dark" style="font-size:13px;padding:5px 12px" data-watch="${esc(name)}" title="Ask to watch ${esc(name)} play">👁 Watch</button>` : '';
  const join = live && game && p.room && (game.url || game.p2p) ? `<button class="btn play" style="font-size:13px;padding:5px 12px" data-joinroom="${esc(name)}">⚔ Join</button>` : '';
  return `<div class="friend ${cls}">${AV(name)}<div class="who"><b data-profile="${esc(name)}">${NM(name)}</b><small>${live ? (game ? (p.room ? 'In a ' + esc(game.name) + ' match' : 'Playing ' + esc(game.name)) : 'Online') : 'Offline'}</small></div>${watch}${join}${extra}</div>`;
}
function renderFriends() {
  const v = $('friends-view');
  if (!me) {
    v.innerHTML = `<div class="panel" style="max-width:420px;margin:30px auto"><h3>Sign in to DB10</h3>
      <div class="field"><label for="f-name">Account name</label><input id="f-name" maxlength="16" autocomplete="username"></div>
      <div class="field"><label for="f-pass">Password</label><input id="f-pass" type="password" maxlength="100" autocomplete="current-password"></div>
      <div style="display:flex;gap:8px;margin-top:14px"><button class="btn install" id="f-login" style="font-size:15px;padding:9px 24px">Sign in</button><button class="btn dark" id="f-signup">Create account</button></div>
      <p class="err" id="f-err"></p><p class="muted">Names are 3–16 letters, numbers or _. Passwords are 6 characters or more.</p></div>`;
    const go = async op => { $('f-err').textContent = ''; const r = await api.account(op, { name: $('f-name').value.trim(), password: $('f-pass').value }); if (r.error) { $('f-err').textContent = r.error; return; } me = r.me; renderMe(); startPresence(); renderFriends(); toast(op === 'signup' ? `Welcome to DB10, ${me.name}!` : `Signed in as ${me.name}`); };
    $('f-login').onclick = () => go('login'); $('f-signup').onclick = () => go('signup');
    $('f-pass').onkeydown = e => { if (e.key === 'Enter') go('login'); };
    return;
  }
  const online = me.friends.filter(f => { const p = presence.get(f.toLowerCase()); return p && Date.now() - p.at < 75000; });
  v.innerHTML = `<div class="panel"><div style="display:flex;align-items:center;gap:14px">${AV(me.name, '', 'width:56px;height:56px;font-size:26px')}<div style="flex:1"><h3 style="margin:0">${esc(me.name)}</h3><div class="muted">${playing ? 'Playing ' + esc(playing.name) : 'Online'} · ${me.friends.length} friends</div></div><button class="btn dark" id="f-out">Sign out</button></div></div>
    <div class="panel"><h3>Add a friend</h3><div class="addrow"><input id="f-add" maxlength="16" placeholder="Their account name"><button class="btn install" id="f-add-go" style="font-size:15px;padding:9px 20px">Send request</button></div><p class="err" id="f-err"></p></div>
    ${me.incoming.length ? `<div class="panel"><h3>Friend requests</h3>${me.incoming.map(n => friendRow(n, `<button class="btn play" style="font-size:13px;padding:5px 12px" data-acc="${esc(n)}">Accept</button><button class="btn dark" data-dec="${esc(n)}">Ignore</button>`)).join('')}</div>` : ''}
    <div class="panel"><h3 style="display:flex;align-items:center;gap:10px">Friends <span class="muted" style="font-size:14px">${online.length} online</span><span class="spacer" style="flex:1"></span><label class="muted" style="font-size:13px;font-weight:400;display:flex;gap:6px;align-items:center"><input type="checkbox" id="f-notify" ${notifyOn() ? 'checked' : ''}> Tell me when friends start playing</label></h3>${me.friends.length ? me.friends.slice().sort((a, b) => (online.includes(b) ? 1 : 0) - (online.includes(a) ? 1 : 0)).map(n => friendRow(n, `<button class="btn dark chat-btn" data-chat="${esc(n)}">💬${(me.unread || {})[n] ? `<span class="badge">${me.unread[n]}</span>` : ''}</button><button class="btn dark" data-party="${esc(n)}" title="Talk: invite ${esc(n)} to a voice party">🎙</button><button class="btn install" style="font-size:13px;padding:5px 12px" data-inv="${esc(n)}">Invite</button><button class="btn dark" data-rem="${esc(n)}">Remove</button>`)).join('') : '<p class="muted">No friends yet. Add someone by their account name.</p>'}</div>
    ${me.outgoing.length ? `<div class="panel"><h3>Sent requests</h3>${me.outgoing.map(n => friendRow(n, `<button class="btn dark" data-rem="${esc(n)}">Cancel</button>`)).join('')}</div>` : ''}
    <div class="panel"><h3>Activity</h3><div id="activity"><p class="muted">Loading…</p></div></div>`;
  loadActivity();
  const act = async (op, name) => { const r = await api.account(op, { name }); if (r.error) { const e = $('f-err'); if (e) e.textContent = r.error; else toast(r.error); return; } me = r.me; renderMe(); subscribePresence(); renderFriends(); };
  $('f-out').onclick = async () => { await api.account('logout'); me = null; renderMe(); renderFriends(); };
  $('f-add-go').onclick = () => { const n = $('f-add').value.trim(); if (n) act('add', n).then(() => toast(`Request sent to ${n}`)); };
  $('f-add').onkeydown = e => { if (e.key === 'Enter') $('f-add-go').click(); };
  v.querySelectorAll('[data-acc]').forEach(b => { b.onclick = () => act('accept', b.dataset.acc); });
  v.querySelectorAll('[data-dec]').forEach(b => { b.onclick = () => act('decline', b.dataset.dec); });
  v.querySelectorAll('[data-rem]').forEach(b => { b.onclick = () => act('remove', b.dataset.rem); });
  v.querySelectorAll('[data-chat]').forEach(b => { b.onclick = () => openChat(b.dataset.chat); });
  v.querySelectorAll('[data-joinroom]').forEach(b => { b.onclick = () => joinFriend(b.dataset.joinroom); });
  v.querySelectorAll('[data-watch]').forEach(b => { b.onclick = () => watchFriend(b.dataset.watch); });
  v.querySelectorAll('[data-party]').forEach(b => { b.onclick = () => partyInvite(b.dataset.party); });
  if ($('f-notify')) $('f-notify').onchange = e => { try { localStorage.setItem('db10-fnotify', e.target.checked ? '1' : '0'); } catch { /* fine */ } };
  v.querySelectorAll('[data-inv]').forEach(b => { b.onclick = () => {
    const sel = document.createElement('select'); sel.innerHTML = catalog.games.filter(g => !g.comingSoon).map(g => `<option value="${g.id}" ${(playing ? playing.id : selected) === g.id ? 'selected' : ''}>${esc(g.name)}</option>`).join('');
    const go = document.createElement('button'); go.className = 'btn install'; go.textContent = 'Send invite'; go.onclick = () => { sendInvite(b.dataset.inv, sel.value); $('toast').hidden = true; };
    const wrap = document.createElement('div'); wrap.className = 'invite-toast'; wrap.append(sel, go); toast(`Invite ${b.dataset.inv} to:`, wrap, 15000);
  }; });
}

/* ----- presence: launchers tell friends they're online (and what they play) over public Nostr relays ----- */
const RELAYS = ['wss://relay.nostr.net', 'wss://relay.primal.net', 'wss://nostr.data.haus', 'wss://relay.ditto.pub', 'wss://yabu.me', 'wss://nostr-pub.wellorder.net'];
const KIND = 25418;
let nostr = null, pool = null, sk = null, sub = null, beatTimer = 0;
async function startPresence() {
  try {
    if (!nostr) { nostr = await import('./nostr.js'); pool = new nostr.SimplePool(); sk = nostr.generateSecretKey(); }
    clearInterval(beatTimer); beat(); beatTimer = setInterval(beat, 30000);
    if (me) { const pk = nostr.finalizeEvent({ kind: 1, created_at: 0, tags: [], content: '' }, sk).pubkey; api.account('setkey', { pk }).catch(() => {}); registerPc(pk); }
    subscribePresence();
  } catch { /* presence is a bonus: the launcher works without it */ }
}
function beat() {
  if (!me || !pool) return;
  const ev = nostr.finalizeEvent({ kind: KIND, created_at: Math.floor(Date.now() / 1000), tags: [['t', 'db10p-' + me.name.toLowerCase()]], content: JSON.stringify({ n: me.name, g: playing ? playing.id : null, r: playing && playing.room ? playing.room : null }) }, sk);
  Promise.any(pool.publish(RELAYS, ev)).catch(() => {});
}
function sendInvite(friend, gameId) {
  if (!pool || !me) return toast('Invites need you to be signed in and online.');
  const ev = nostr.finalizeEvent({ kind: KIND, created_at: Math.floor(Date.now() / 1000), tags: [['t', 'db10i-' + friend.toLowerCase()]], content: JSON.stringify({ from: me.name, g: gameId, invite: 1, r: playing && playing.id === gameId && playing.room ? playing.room : null }) }, sk);
  Promise.any(pool.publish(RELAYS, ev)).then(() => toast(`Invite sent to ${friend}`)).catch(() => toast('Could not send the invite. Check your internet.'));
}
let inviteSub = null;
function subscribeInvites() {
  if (!pool || !me) return; if (inviteSub) try { inviteSub.close(); } catch { /* closed */ }
  inviteSub = pool.subscribeMany(RELAYS, { kinds: [KIND], '#t': ['db10i-' + me.name.toLowerCase(), 'db10m-' + me.name.toLowerCase(), 'db10s-' + me.name.toLowerCase()], since: Math.floor(Date.now() / 1000) - 60 }, {
    onevent(ev) { try { const d = JSON.parse(ev.content); if (d.sp) { spSignal(d, ev.pubkey); return; } if (d.msg) { chatPing(String(d.from || '')); return; } const g = catalog.games.find(x => x.id === d.g); if (!d.invite || !g || !me.friends.some(f => f.toLowerCase() === String(d.from).toLowerCase())) return;
      const join = document.createElement('button'); join.className = 'btn play'; join.style.fontSize = '14px'; join.style.padding = '6px 16px'; join.textContent = '▶ Join';
      join.onclick = () => { $('toast').hidden = true; if (!entry(g.id).installed) { toast(`Install ${g.name} first, then join ${d.from}.`); tab('store'); openStorePage(g.id); return; } if (d.r && g.url) api.launch(g.id, 'online', String(d.r)); else api.launch(g.id, 'offline'); };
      const wrap = document.createElement('div'); wrap.className = 'invite-toast'; wrap.append(join); toast(`${d.from} invites you to play ${g.name}`, wrap, 30000); } catch { /* bad invite */ } },
  });
}
// 🔔 "Alex started playing Moonhop": Watch them (remote play), or start the same game (joining their room when it has one)
const presStart = Date.now(), toldPlaying = new Map();
const notifyOn = () => { try { return localStorage.getItem('db10-fnotify') !== '0'; } catch { return true; } };
function friendStarted(name, gameId, room) {
  if (!name || !notifyOn() || Date.now() - presStart < 45000) return; // the first minute is everyone already playing, not news
  const key = name.toLowerCase() + '|' + gameId; if (Date.now() - (toldPlaying.get(key) || 0) < 20 * 60e3) return; toldPlaying.set(key, Date.now());
  const g = catalog.games.find(x => x.id === gameId), gname = g ? g.name : 'a game';
  const wrap = document.createElement('div'); wrap.className = 'invite-toast';
  const w = document.createElement('button'); w.className = 'btn dark small'; w.textContent = '👁 Watch'; w.onclick = () => { $('toast').hidden = true; watchFriend(name); };
  wrap.append(w);
  if (g && !g.comingSoon) {
    const j = document.createElement('button'); j.className = 'btn play small'; j.textContent = room ? '▶ Join them' : '▶ Play too';
    j.onclick = () => { $('toast').hidden = true; const got = g.external ? entry(g.id).exe : entry(g.id).installed; if (!got) { tab('store'); openStorePage(g.id); return toast(`Get ${g.name} first, then join ${name}.`); } if (room && g.url) api.launch(g.id, 'online', room); else api.launch(g.id, 'offline'); };
    wrap.prepend(j);
  }
  const off = document.createElement('button'); off.className = 'btn dark small'; off.textContent = '🔕'; off.title = 'Stop telling me when friends start playing'; off.onclick = () => { $('toast').hidden = true; try { localStorage.setItem('db10-fnotify', '0'); } catch { /* fine */ } toast('OK, no more "started playing" pop-ups. Turn them back on in FRIENDS.'); };
  wrap.append(off);
  toast(`🎮 ${name} started playing ${gname}`, wrap, 15000); ovNote(`🎮 ${name} started playing ${gname}`);
  if (document.hidden && 'Notification' in window && !playing) { try { new Notification(`${name} started playing ${gname}`, { body: 'Open DB10 to watch or join them.', silent: true }); } catch { /* not allowed */ } }
}
function subscribePresence() {
  subscribeInvites();
  if (!pool || !me) return;
  if (sub) try { sub.close(); } catch { /* already closed */ }
  const tags = me.friends.map(f => 'db10p-' + f.toLowerCase()); if (!tags.length) return;
  sub = pool.subscribeMany(RELAYS, { kinds: [KIND], '#t': tags, since: Math.floor(Date.now() / 1000) - 90 }, {
    onevent(ev) { try { const d = JSON.parse(ev.content), k = String(d.n || '').toLowerCase(); if (!me.friends.some(f => f.toLowerCase() === k)) return; const was = presence.get(k); presence.set(k, { at: Date.now(), game: d.g || null, room: typeof d.r === 'string' ? d.r : null }); if (d.g && (!was || was.game !== d.g || Date.now() - was.at > 300000)) friendStarted(me.friends.find(f => f.toLowerCase() === k), d.g, typeof d.r === 'string' ? d.r : null); if (was && was.room !== (d.r || null) && document.querySelector('#friends.on')) renderFriends(); if (!was || Date.now() - was.at > 75000) { if (document.querySelector('#friends.on')) renderFriends(); } } catch { /* bad event */ } },
  });
}
setInterval(() => { if (document.querySelector('#friends.on') && me) renderFriends(); }, 30000);

/* ----- profile + badges (from this PC's library and your account) ----- */
const BADGES = [
  ['first', '🎮', 'First steps', 'Play any game', L => played(L) >= 1],
  ['explorer', '🧭', 'Explorer', 'Play 5 different games', L => played(L) >= 5],
  ['all', '🌍', 'Completionist', 'Play every DB10 game', L => played(L) >= shop().filter(g => !g.comingSoon).length],
  ['collector', '📦', 'Collector', 'Install 5 games', L => Object.values(L.games).filter(e => e.installed).length >= 5],
  ['hour', '⏱️', 'Getting into it', 'Play for 1 hour in total', L => total(L) >= 3600],
  ['ten', '🔥', 'Dedicated', 'Play for 10 hours in total', L => total(L) >= 36000],
  ['hundred', '👑', 'Legend', 'Play for 100 hours in total', L => total(L) >= 360000],
  ['friend', '🤝', 'Friendly', 'Add a friend', () => !!(me && me.friends.length)],
  ['critic', '📝', 'Critic', 'Review a game', L => !!L.reviewed],
  ['modder', '🧩', 'Modder', 'Switch on a mod', L => Object.values(L.games).some(e => (e.mods || []).length)],
  ['cloud', '☁️', 'In the cloud', 'Sync a cloud save', L => Object.values(L.games).some(e => e.syncedAt)],
  ['weekly', '🗓️', 'Weekly hero', 'Finish a weekly challenge', () => !!(me && (me.events || []).length)],
  ['shutter', '📸', 'Shutterbug', 'Share a post in Community', () => { try { return !!localStorage.getItem('db10-posted'); } catch { return false; } }],
];
const played = L => Object.values(L.games).filter(e => e.lastPlayed).length;
const total = L => Object.values(L.games).reduce((t, e) => t + (e.playSeconds || 0), 0);
/* ----- rewards: daily quests for each of your games, and the points shop ----- */
const SLOT_NAMES = { frame: 'Frames', banner: 'Banners', color: 'Name colours', title: 'Titles' };
let shopSlot = 'frame';
async function loadShop() { if (!shopItems) { const r = await api.apiGet({ op: 'shop' }).catch(() => null); shopItems = (r && r.items) || []; } }
async function loadQuests() { if (!me) return; const have = shop().filter(g => gotGame(g)).map(g => g.id); const r = await api.account('quests', { have }).catch(() => null); if (r && r.quests) quests = r; }
function questBlock(g) {
  const l = quests && quests.quests[g.id]; if (!l) return '';
  return l.map(q => `<div class="quest ${q.claimed ? 'claimed' : q.done ? 'ready' : ''}"><div class="q-text"><b>${esc(q.text)}</b><div class="q-bar"><i style="width:${Math.round(100 * q.have / q.goal)}%"></i></div><small>${q.type === 'play' || q.type === 'play2' ? `${q.have} of ${q.goal} min` : q.type === 'score' ? `Best today: ${q.have.toLocaleString()}` : `${q.have} of ${q.goal}`}</small></div>
    ${q.claimed ? '<span class="q-pts done">✔ Claimed</span>' : q.done ? `<button class="btn play small" data-claim="${esc(q.id)}" data-game="${esc(g.id)}">Claim 🪙 ${q.pts}</button>` : `<span class="q-pts">🪙 ${q.pts}</span>`}</div>`).join('');
}
function wireQuests(root, redraw) {
  root.querySelectorAll('[data-claim]').forEach(b => { b.onclick = async () => {
    b.disabled = true; const r = await api.account('claim', { game: b.dataset.game, id: b.dataset.claim }).catch(e => ({ error: e.message }));
    if (r.error) { toast(r.error); b.disabled = false; return; }
    me = r.me; quests.quests[b.dataset.game] = r.quests; renderMe(); toast(`🪙 +${r.got} points`); redraw();
  }; });
}
function itemPreview(i) {
  if (i.type === 'frame') return `<span class="avatar fr ${i.id}" style="width:52px;height:52px;font-size:24px;cursor:default">${me ? esc(me.name[0].toUpperCase()) : '?'}</span>`;
  if (i.type === 'banner') return `<span class="ban-prev ${i.id}"></span>`;
  if (i.type === 'color') return `<span class="nm ${i.id}" style="font-size:20px;font-weight:800">${esc(me ? me.name : 'Player')}</span>`;
  return `<span class="ptitle">${esc(i.name)}</span>`;
}
function itemCards(list) {
  const eq = (me && me.equip) || {}, inv = (me && me.inv) || [];
  return `<div class="shop-grid">${list.map(i => { const own = inv.includes(i.id), on = eq[i.type] === i.id;
    return `<div class="shop-item rb-${i.rarity} ${on ? 'on' : ''}"><div class="si-prev">${itemPreview(i)}</div><b>${esc(i.name)}</b><small class="rar r-${i.rarity}">${i.rarity}</small>
      ${on ? `<button class="btn dark small" data-unequip="${i.type}">✔ Wearing · take off</button>` : own ? `<button class="btn install small" data-equip="${i.id}" data-slot="${i.type}">Wear</button>` : `<button class="btn ${me && me.pts >= i.price ? 'play' : 'dark'} small" data-buy="${i.id}">🪙 ${i.price.toLocaleString()}</button>`}</div>`; }).join('')}</div>`;
}
function wireItems(root, redraw) {
  const after = async r => { if (r.error) return toast(r.error); me = r.me; await loadAvatars(); renderMe(); redraw(); };
  root.querySelectorAll('[data-buy]').forEach(b => { b.onclick = async () => { const i = shopItems.find(x => x.id === b.dataset.buy); if (me.pts < i.price) return toast(`You need ${i.price - me.pts} more points. Finish daily quests to earn them.`); if (!confirm(`Buy ${i.name} for ${i.price} points?`)) return; const r = await api.account('shopbuy', { item: i.id }).catch(e => ({ error: e.message })); if (!r.error) { toast(`${i.name} is yours. Wear it from here or your profile.`); const r2 = await api.account('equip', { slot: i.type, item: i.id }).catch(() => null); if (r2 && r2.me) r.me = r2.me; } after(r); }; });
  root.querySelectorAll('[data-equip]').forEach(b => { b.onclick = async () => after(await api.account('equip', { slot: b.dataset.slot, item: b.dataset.equip }).catch(e => ({ error: e.message }))); });
  root.querySelectorAll('[data-unequip]').forEach(b => { b.onclick = async () => after(await api.account('equip', { slot: b.dataset.unequip, item: '' }).catch(e => ({ error: e.message }))); });
}
async function renderRewards() {
  const v = $('rewards-view');
  if (!me) { v.innerHTML = '<div class="panel"><h3>Rewards</h3><p>Sign in on the FRIENDS tab to get daily quests for your games, earn points and spend them on frames, banners, name colours and titles for your profile.</p></div>'; return; }
  if (!quests) v.innerHTML = '<div class="panel"><p class="muted">Loading your quests…</p></div>';
  await Promise.all([loadShop(), loadQuests()]);
  if (!document.querySelector('#rewards.on')) return;
  const left = quests ? Math.max(0, quests.ends - Date.now()) : 0, games = catalog.games.filter(g => quests && quests.quests[g.id]);
  const ready = games.reduce((t, g) => t + quests.quests[g.id].filter(q => q.done && !q.claimed).length, 0);
  v.innerHTML = `<div class="panel rew-head"><div class="rew-pts">🪙 <b>${(me.pts || 0).toLocaleString()}</b><small>points</small></div><div><h3 style="margin:0">Daily quests</h3><div class="muted">Three quests a day for every game in your library. New ones in ${Math.floor(left / 36e5)}h ${Math.floor(left % 36e5 / 6e4)}m.${ready ? ` <b style="color:var(--blue)">${ready} ready to claim!</b>` : ''}</div></div></div>
    ${games.length ? games.map(g => `<div class="panel quest-game"><div class="qg-head"><img src="${esc(g.icon)}" alt=""><b>${esc(g.name)}</b><span class="spacer"></span><button class="btn install small" data-qplay="${esc(g.id)}">${api.web || entry(g.id).installed ? '▶ Play' : 'Install'}</button></div>${questBlock(g)}</div>`).join('') : '<div class="panel"><p class="muted">Get a game from the STORE and its daily quests show up here.</p></div>'}
    <div class="panel"><h3>Gift points</h3><p class="muted" style="margin-top:0">Send points to a friend, up to 1,000 a day.</p>${me.friends.length ? `<div class="gift-row">${me.friends.map(f => `<button class="btn dark small" data-giftpts="${esc(f)}">${AV(f, 'sm').replace('data-profile=', 'data-n=')} ${NM(f)}</button>`).join('')}</div>` : '<p class="muted">Add friends on the FRIENDS tab to gift them points.</p>'}
      ${(me.gifts || []).length ? `<h3 style="margin-top:16px;font-size:15px">Gifts you got</h3>${me.gifts.slice().reverse().slice(0, 5).map(g => `<div class="muted" style="margin:4px 0">🎁 <b data-profile="${esc(g.from)}">${NM(g.from)}</b> sent you 🪙 ${g.amount.toLocaleString()}${g.note ? ` · “${esc(g.note)}”` : ''} · ${ago(g.at).toLowerCase()}</div>`).join('')}` : ''}</div>
    <div class="panel"><h3>Points shop</h3><div class="subtabs">${Object.entries(SLOT_NAMES).map(([k, n]) => `<button data-slot-tab="${k}" class="${shopSlot === k ? 'on' : ''}">${n}</button>`).join('')}</div>${itemCards(shopItems.filter(i => i.type === shopSlot))}</div>`;
  wireQuests(v, renderRewards); wireItems(v, renderRewards);
  v.querySelectorAll('[data-slot-tab]').forEach(b => { b.onclick = () => { shopSlot = b.dataset.slotTab; renderRewards(); }; });
  v.querySelectorAll('[data-giftpts]').forEach(b => { b.onclick = () => giftPoints(b.dataset.giftpts); });
  v.querySelectorAll('[data-qplay]').forEach(b => { b.onclick = () => { const g = catalog.games.find(x => x.id === b.dataset.qplay); if (api.web) api.launch(g.id, 'online'); else playOrInstall(g); }; });
}

/* ----- analytics (admins only): who plays what, and everything players did each day ----- */
let anaDay = null, anaFilter = '';
const EVT = { signup: '🆕 signed up', login: '🔑 signed in', logout: '🚪 signed out', deleteaccount: '🗑️ deleted their account', open: '🖥️ opened DB10', tab: '📑 opened tab', page: '🛒 looked at', get: '➕ got', buy: '💳 bought', install: '⬇️ installed', uninstall: '❌ uninstalled', launch: '▶️ launched', played: '⏱️ played', score: '📈 scored in', achieve: '🏆 unlocked in', claim: '🎯 claimed a quest in', shopbuy: '🛍️ bought', equip: '👕 wore', giftpts: '🎁 gifted points to', grantpts: '🪙 gave admin points to', post: '📸 posted', review: '⭐ reviewed', like: '❤️ liked a post', add: '👋 sent a friend request to', accept: '🤝 became friends with', remove: '💔 unfriended', msg: '💬 messaged', submit: '📦 submitted a game', profile: '✏️ edited their profile', wish: '♡ wishlisted', big: '📺 big-screen mode' };
function evText(e) {
  const x = [e.game ? gameName(e.game) : '', e.tab || '', e.item || '', e.to || '', e.seconds != null ? `for ${Math.round(e.seconds / 60)} min` : '', e.score != null ? `(${Number(e.score).toLocaleString()})` : '', e.amount != null ? `🪙 ${e.amount}` : '', e.mode && e.mode !== 'offline' ? `(${e.mode})` : '', e.v ? `v${e.v}` : '', e.os || ''].filter(Boolean).join(' ');
  return `${EVT[e.t] || e.t} ${esc(x)}`;
}
async function renderAnalytics() {
  const v = $('analytics-view'); if (!me || !me.admin) { v.innerHTML = '<div class="panel">Admins only.</div>'; return; }
  v.innerHTML = '<div class="panel"><p class="muted">Loading analytics…</p></div>';
  const r = await api.apiGet({ op: 'analytics', ...(anaDay ? { day: anaDay } : {}) }); if (!r || r.error) { v.innerHTML = `<div class="panel">${esc((r && r.error) || 'Unavailable.')}</div>`; return; }
  anaDay = r.day; const max = Math.max(1, ...r.days.map(d => d.players + d.guests)), dname = d => new Date(d * 864e5).toLocaleDateString([], { month: 'short', day: 'numeric' });
  const f = anaFilter.toLowerCase(), log = r.log.filter(e => !f || [e.n, e.t, e.game, e.to, e.item].some(x => String(x || '').toLowerCase().includes(f)));
  v.innerHTML = `<div class="stats ana-stats">${[['Accounts', r.accounts], ['Active today', r.active1], ['Active 7 days', r.active7], ['New 7 days', r.signups7], ['Play time 7 days', hours(r.mins7 * 60)], ['Launches 7 days', r.launches7]].map(([k, n]) => `<div class="stat">${k}<b>${n}</b></div>`).join('')}</div>
    <div class="panel"><h3>Daily players · last 14 days</h3><div class="ana-chart">${r.days.map(d => `<div class="bar ${d.day === r.day ? 'on' : ''}" data-day="${d.day}" title="${dname(d.day)}: ${d.players} players, ${d.guests} guests, ${d.mins} min played, ${d.launches} launches, ${d.signups} sign-ups"><i style="height:${100 * d.players / max}%"></i><s style="height:${100 * d.guests / max}%"></s><small>${dname(d.day)}</small></div>`).join('')}</div><p class="muted">Blue: signed-in players. Grey: guests. Click a day to see its events.</p></div>
    <div class="panel"><h3>Games · last 14 days</h3><table class="ana-t"><tr><th>Game</th><th>Players</th><th>Play time</th><th>Launches</th><th>Gets</th><th>Installs</th><th>Scores</th></tr>${r.games.map(g => `<tr><td>${esc(gameName(g.id))}</td><td>${g.players}</td><td>${hours(g.mins * 60)}</td><td>${g.launches}</td><td>${g.gets}</td><td>${g.installs}</td><td>${g.scores}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">Nothing yet.</td></tr>'}</table></div>
    <div class="panel"><h3>Players · last 14 days</h3><table class="ana-t"><tr><th>Player</th><th>Actions</th><th>Play time</th><th>Last seen</th></tr>${r.players.map(p => `<tr><td><b data-profile="${esc(p.name)}">${NM(p.name)}</b> <a href="#" data-pf="${esc(p.name)}" class="muted">events</a></td><td>${p.events}</td><td>${hours(p.mins * 60)}</td><td>${new Date(p.last).toLocaleString()}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">Nothing yet.</td></tr>'}</table></div>
    <div class="panel"><h3>Everything on ${dname(r.day)} (${log.length})</h3><input id="ana-f" placeholder="Filter by player, game or action" value="${esc(anaFilter)}" class="ana-in"><div class="ana-log">${log.slice(0, 1500).map(e => `<div><small>${new Date(e.at).toLocaleTimeString()}</small> <b>${String(e.n).startsWith('guest-') ? `<span class="muted">${esc(e.n)}</span>` : `<span data-profile="${esc(e.n)}">${NM(e.n)}</span>`}</b> ${evText(e)}</div>`).join('') || '<p class="muted">No events.</p>'}</div></div>`;
  v.querySelectorAll('[data-day]').forEach(b => { b.onclick = () => { anaDay = +b.dataset.day; renderAnalytics(); }; });
  v.querySelectorAll('[data-pf]').forEach(b => { b.onclick = e => { e.preventDefault(); anaFilter = b.dataset.pf; renderAnalytics(); }; });
  const inp = $('ana-f'); inp.onchange = () => { anaFilter = inp.value.trim(); renderAnalytics(); };
  // admin: give out points to anyone
  const gp = document.createElement('div'); gp.className = 'panel';
  gp.innerHTML = `<h3>🪙 Give points</h3><p class="muted">Send points to any player. A minus number takes points away.</p><div class="gift-row"><input id="gp-name" placeholder="Player name" maxlength="16"><input id="gp-amt" type="number" placeholder="Amount" style="width:120px"><input id="gp-note" placeholder="Note (optional)" maxlength="80"><button class="btn play small" id="gp-go">Give</button></div>`;
  v.prepend(gp);
  $('gp-go').onclick = async () => {
    const name = $('gp-name').value.trim(), amount = Math.trunc(+$('gp-amt').value);
    if (!name || !amount) { toast('Type a player name and an amount.'); return; }
    if (!confirm(`${amount > 0 ? 'Give' : 'Take'} ${Math.abs(amount).toLocaleString()} points ${amount > 0 ? 'to' : 'from'} ${name}?`)) return;
    const r = await api.account('grantpts', { name, amount, note: $('gp-note').value.trim() }).catch(e => ({ error: e.message }));
    if (!r || r.error) { toast((r && r.error) || 'Could not give points.'); return; }
    toast(`Done: ${r.to} now has 🪙 ${r.pts.toLocaleString()}.`); $('gp-amt').value = ''; $('gp-note').value = '';
    if (me && r.to.toLowerCase() === me.name.toLowerCase()) { me.pts = r.pts; renderMe && renderMe(); }
  };
}

function renderProfile() {
  const v = $('profile-view'), fav = catalog.games.filter(g => entry(g.id).playSeconds).sort((a, b) => entry(b.id).playSeconds - entry(a.id).playSeconds)[0];
  const got = BADGES.filter(b => b[4](lib));
  const eq = (me && me.equip) || {}, tname = eq.title && shopItems ? (shopItems.find(i => i.id === eq.title) || {}).name : '';
  v.innerHTML = `<div class="panel"><div class="prof-head ${eq.banner || ''}">${me ? AV(me.name, '', 'width:72px;height:72px;font-size:34px') : '<span class="avatar" style="width:72px;height:72px;font-size:34px">?</span>'}<div><h3 style="margin:0;font-size:24px">${me ? NM(me.name) : 'Player'}${tname ? ` <span class="ptitle">${esc(tname)}</span>` : ''}${me && me.admin ? ' <span class="tag">Admin</span>' : ''}</h3><div class="muted">${me ? `${me.friends.length} friends${me.bio ? ' · ' + esc(me.bio) : ''}` : 'Sign in on the FRIENDS tab to get a DB10 account.'}</div></div></div>${me && me.lvl ? xpBar() : ''}
    <div class="stats"><div class="stat">Total play time<b>${hours(total(lib))}</b></div><div class="stat">Games played<b>${played(lib)} of ${shop().filter(g => !g.comingSoon).length}</b></div><div class="stat">Favourite game<b>${fav ? esc(fav.name) : '—'}</b></div><div class="stat">Badges<b>${got.length} of ${BADGES.length}</b></div></div></div>
    ${me ? `<div class="panel"><h3>Customize your profile <span class="muted" style="font-size:14px">· 🪙 ${(me.pts || 0).toLocaleString()} points</span></h3><div id="custom-view"><p class="muted">Loading…</p></div></div>` : ''}
    ${me && me.show ? `<div class="panel"><h3>Show off</h3><div class="set-row"><b>Status</b><input id="sh-st" maxlength="60" value="${esc(me.show.status)}" placeholder="What are you up to?"></div><div class="set-row"><b>Favourite games</b>${[0, 1, 2].map(i => `<select class="sh-g"><option value="">None</option>${catalog.games.filter(g => entry(g.id).playSeconds || (me.show.games[i] || {}).id === gid(g)).map(g => `<option value="${gid(g)}" ${(me.show.games[i] || {}).id === gid(g) ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select>`).join('')}</div><div class="set-row"><b>Profile colour</b><input type="color" id="sh-c" value="${me.show.accent || '#7c5cff'}"><label><input type="checkbox" id="sh-con" ${me.show.accent ? 'checked' : ''}> Glow around my profile</label><span class="spacer"></span><button class="btn install small" id="sh-go">Save</button></div></div>` : ''}
    <div class="panel"><h3>Badges</h3><div class="badges">${BADGES.map(b => `<div class="badge-card ${got.includes(b) ? '' : 'off'}"><div class="b">${b[1]}</div><b>${b[2]}</b><small>${b[3]}</small></div>`).join('')}</div></div>
    <div class="panel"><h3>Appearance</h3><div class="themes">${Object.entries(THEMES).map(([k, t]) => `<button class="theme-chip ${theme() === k ? 'on' : ''}" data-theme="${k}" style="--c1:rgb(${t[1]});--c2:rgb(${t[2]})"><i></i>${t[0]}</button>`).join('')}</div>
      <div class="set-row"><b>My own colours</b>${[0, 1, 2].map(i => `<input type="color" class="cust-c" value="${custom()[i]}" title="${['Main colour', 'Second colour', 'Background'][i]}">`).join('')}</div>
      <div class="set-row"><b>Wallpaper</b><label class="btn dark small">Pick a picture…<input type="file" accept="image/png,image/jpeg,image/webp" hidden id="wall-in"></label>${wall() ? '<button class="btn dark small" id="wall-rm">Remove</button>' : ''}</div>
      <p class="muted">Big-screen mode is made for TVs and controllers: arrows or the D-pad to move, Enter or A to play, Esc or B to leave.</p><button class="btn install small" id="go-big">📺 Big-screen mode</button></div>
    ${me ? `<div class="panel"><h3>Account settings</h3>
      <div class="set-row"><b>Profile picture</b><div>${AV(me.name, '', 'width:48px;height:48px;font-size:22px')}</div><label class="btn dark small">Change…<input type="file" accept="image/png,image/jpeg,image/webp" hidden id="set-av"></label>${me.avatar ? '<button class="btn dark small" id="set-av-rm">Remove</button>' : ''}</div>
      <div class="set-row"><b>Bio</b><input id="set-bio" maxlength="160" value="${esc(me.bio || '')}" placeholder="Say something about yourself"><button class="btn dark small" id="set-bio-go">Save</button></div>
      <div class="set-row"><b>Password</b><input id="set-old" type="password" placeholder="Current password" autocomplete="current-password"><input id="set-new" type="password" placeholder="New password" autocomplete="new-password"><button class="btn dark small" id="set-pw-go">Change</button></div>
      <p class="err" id="set-err"></p>
      <details class="danger"><summary>Delete my account</summary><p>This deletes your account, friends, posts, reviews, cloud saves and messages for good. Games installed on this PC stay.</p><div class="set-row"><input id="set-del-pw" type="password" placeholder="Your password"><button class="btn small danger-btn" id="set-del-go">Delete my account</button></div></details></div>` : ''}
    <div class="panel"><h3>Play time per game</h3>${catalog.games.filter(g => entry(g.id).playSeconds).sort((a, b) => entry(b.id).playSeconds - entry(a.id).playSeconds).map(g => `<div class="friend"><img src="${esc(g.icon)}" style="width:32px;height:32px;border-radius:4px" alt=""><div class="who"><b style="color:#fff">${esc(g.name)}</b><small>${hours(entry(g.id).playSeconds)} · last played ${ago(entry(g.id).lastPlayed).toLowerCase()}</small></div></div>`).join('') || '<p class="muted">Play something and it shows up here.</p>'}</div>`;
  checkNewBadges(got);
  v.querySelectorAll('.theme-chip').forEach(b => { b.onclick = () => { try { localStorage.setItem('db10-theme', b.dataset.theme); } catch { /* fine */ } applyTheme(); renderProfile(); }; });
  $('go-big').onclick = openBig;
  v.querySelectorAll('.cust-c').forEach(i => { i.onchange = () => { try { localStorage.setItem('db10-custom', JSON.stringify([...v.querySelectorAll('.cust-c')].map(x => x.value))); localStorage.setItem('db10-theme', 'custom'); } catch { /* fine */ } applyTheme(); renderProfile(); }; });
  $('wall-in').onchange = e => { const f = e.target.files[0]; if (!f) return; const rd = new FileReader(); rd.onload = async () => { try { localStorage.setItem('db10-wall', (await shrink(rd.result, 1920)).image); applyTheme(); renderProfile(); } catch { toast("That picture couldn't be used."); } }; rd.readAsDataURL(f); };
  if ($('wall-rm')) $('wall-rm').onclick = () => { localStorage.removeItem('db10-wall'); applyTheme(); renderProfile(); };
  if ($('sh-go')) $('sh-go').onclick = async () => { const ids = [...new Set([...v.querySelectorAll('.sh-g')].map(x => x.value).filter(Boolean))], r = await api.account('show', { status: $('sh-st').value, accent: $('sh-con').checked ? $('sh-c').value : '', games: ids.map(id => ({ id, name: (catalog.games.find(g => gid(g) === id) || {}).name || '' })) }); if (r.error) return toast(r.error); me = r.me; renderProfile(); toast('Profile saved'); };
  if (!me) return;
  loadShop().then(() => { const c = $('custom-view'); if (!c) return; const mine = shopItems.filter(i => (me.inv || []).includes(i.id)); c.innerHTML = (mine.length ? itemCards(mine) : '<p class="muted">You have nothing to wear yet.</p>') + '<p class="muted">Earn points with daily quests and spend them in the <a href="#" id="go-rew" style="color:var(--blue)">points shop</a> on frames, banners, name colours and titles.</p>'; wireItems(c, renderProfile); $('go-rew').onclick = e => { e.preventDefault(); tab('rewards'); }; if (eq.title && !tname) renderProfile(); });
  const err = t => { $('set-err').textContent = t || ''; };
  const save = async (body, ok) => { err(); const r = await api.account('profile', body); if (r.error) return err(r.error); me = r.me; await loadAvatars(); renderMe(); renderProfile(); toast(ok); };
  $('set-av').onchange = async e => { const f = e.target.files[0]; if (!f) return; const rd = new FileReader(); rd.onload = async () => { try { const c = await shrink(rd.result, 256); save({ avatar: c.image }, 'Profile picture updated'); } catch { err("That picture couldn't be opened."); } }; rd.readAsDataURL(f); };
  if ($('set-av-rm')) $('set-av-rm').onclick = () => save({ avatar: '' }, 'Profile picture removed');
  $('set-bio-go').onclick = () => save({ bio: $('set-bio').value }, 'Bio saved');
  $('set-pw-go').onclick = async () => { err(); const r = await api.account('password', { old: $('set-old').value, new: $('set-new').value }); if (r.error) return err(r.error); $('set-old').value = $('set-new').value = ''; toast('Password changed. Other devices are signed out.'); };
  $('set-del-go').onclick = async () => { err(); if (!confirm('Delete your DB10 account for good? This cannot be undone.')) return; const r = await api.account('deleteaccount', { password: $('set-del-pw').value }); if (r.error) return err(r.error); me = null; renderMe(); renderProfile(); toast('Your account was deleted.'); };
}

/* ----- downloads bar: pause / resume the running download ----- */
function dlCtl() {
  const b = $('dl-ctl'); if (!b) return;
  const pid = Object.keys(paused)[0];
  if (dl && dl.phase === 'download') { b.hidden = false; b.textContent = '❚❚ Pause'; b.onclick = () => api.pauseDownload(dl.id); }
  else if (!dl && pid) { b.hidden = false; b.textContent = '▶ Resume'; b.onclick = () => api.install(pid); }
  else b.hidden = true;
}

/* ----- weekly challenge (the same for everyone; finishing it gives a badge) ----- */
async function renderChallenge() {
  const el = $('challenge'); if (!el) return;
  const c = await api.apiGet({ op: 'event' }).catch(() => null); if (!c || c.error || !c.game) { el.hidden = true; return; }
  const g = catalog.games.find(x => x.id === c.game); if (!g) { el.hidden = true; return; }
  const left = Math.max(0, c.ends - Date.now()), d = Math.floor(left / 864e5), h = Math.floor(left % 864e5 / 36e5);
  el.hidden = false;
  el.innerHTML = `<div class="ch-icon">${c.icon}</div><div class="ch-text"><small>WEEKLY CHALLENGE · ${d ? `${d}d ` : ''}${h}h left</small><b>${esc(c.text)}</b><span class="muted">${c.done ? `${c.done} player${c.done > 1 ? 's have' : ' has'} done it${c.names.length ? ': ' + c.names.slice(0, 5).map(esc).join(', ') + (c.done > 5 ? '…' : '') : ''}` : 'Nobody has done it yet. Be the first!'}</span></div>${c.me ? '<span class="ch-done">✔ Done · 🗓️ badge earned</span>' : `<button class="btn install" id="ch-go">Play ${esc(g.name)}</button>`}`;
  const go = $('ch-go'); if (go) go.onclick = () => { if (!me) toast('Sign in on the FRIENDS tab so your score counts.'); openStorePage(g.id); };
}

/* ----- friend activity ----- */
function joinFriend(name) {
  const p = presence.get(name.toLowerCase()), g = p && catalog.games.find(x => x.id === p.game);
  if (!g || !p.room) return toast(`${name} isn't in a match right now.`);
  if (!entry(g.id).installed) { toast(`Install ${g.name} first, then join ${name}.`); tab('store'); return openStorePage(g.id); }
  toast(`Joining ${name} in ${g.name}…`); api.launch(g.id, 'online', p.room);
}
function actText(e) {
  const g = catalog.games.find(x => x.id === e.game), gn = esc(e.title || (g ? g.name : 'a game')), who = `<b data-profile="${esc(e.name)}">${NM(e.name)}</b>`;
  const mine = me && e.name.toLowerCase() === me.name.toLowerCase();
  if (e.type === 'achieve') { const a = (e.ids || []).map(id => ((g && g.achievements) || []).find(x => x.id === id)).filter(Boolean); return `🏆 ${who} unlocked ${a.length ? a.map(x => `${x.icon} ${esc(x.name)}`).join(', ') : 'an achievement'} in ${gn}`; }
  if (e.type === 'score') return `${(e.passed || []).some(n => me && n.toLowerCase() === me.name.toLowerCase()) && !mine ? '🏁' : '📈'} ${who} scored ${Number(e.score).toLocaleString()} in ${gn}${(e.passed || []).length ? ` and beat ${e.passed.map(n => me && n.toLowerCase() === me.name.toLowerCase() ? '<b>your</b>' : esc(n) + "'s").join(', ')} score` : ''}`;
  if (e.type === 'gift') return `🎁 ${who} gifted ${me && String(e.to).toLowerCase() === me.name.toLowerCase() ? '<b>you</b>' : `<b data-profile="${esc(e.to)}">${NM(e.to)}</b>`} ${Number(e.amount).toLocaleString()} points`;
  if (e.type === 'event') return `🗓️ ${who} finished the weekly challenge: ${esc(e.text)}`;
  if (e.type === 'post') return `📸 ${who} shared a post${g ? ' about ' + gn : ''} in Community`;
  if (e.type === 'friend') return `🤝 ${who} and <b data-profile="${esc(e.other)}">${esc(e.other)}</b> are now friends`;
  if (e.type === 'newgame') return `🆕 New community game: <b data-game="${esc(e.game)}" style="cursor:pointer">${gn}</b> by ${who}`;
  return '';
}
async function loadActivity(startup = false) {
  const r = await api.apiGet({ op: 'activity' }).catch(() => null), list = (r && r.events) || [];
  if (startup) { // tell the player who beat their score since last time
    let seen = 0; try { seen = +localStorage.getItem('db10-act-seen') || 0; } catch { /* fine */ }
    const beat = list.filter(e => e.type === 'score' && e.at > seen && (e.passed || []).some(n => n.toLowerCase() === me.name.toLowerCase()));
    if (beat.length && seen) { const e = beat[0], g = catalog.games.find(x => x.id === e.game); if (g) setTimeout(() => toast(`🏁 ${e.name} beat your score in ${g.name}! Go take it back.`, null, 8000), 4000); }
    try { localStorage.setItem('db10-act-seen', String(list[0] ? list[0].at : Date.now())); } catch { /* fine */ }
    return;
  }
  const el = $('activity'); if (!el) return;
  // friends in an online match right now, with a button to jump in
  const live = me.friends.map(n => [n, presence.get(n.toLowerCase())]).filter(([, p]) => p && p.room && Date.now() - p.at < 75000).map(([n, p]) => [n, catalog.games.find(g => g.id === p.game)]).filter(([, g]) => g && g.url);
  const liveHtml = live.map(([n, g]) => `<div class="act">${AV(n, 'sm')}<span>⚔️ <b data-profile="${esc(n)}">${esc(n)}</b> is in a ${esc(g.name)} match. Jump in!</span><button class="btn play" style="font-size:13px;padding:5px 12px" data-joinroom="${esc(n)}">Join</button></div>`).join('');
  el.innerHTML = liveHtml + (list.length ? list.slice(0, 30).map(e => `<div class="act">${AV(e.name, 'sm')}<span>${actText(e)}</span><small>${timeAgo(e.at)}</small></div>`).join('') : '<p class="muted">Nothing yet. When you and your friends play, unlock achievements and beat scores, it shows up here.</p>');
  el.querySelectorAll('[data-joinroom]').forEach(b => { b.onclick = () => joinFriend(b.dataset.joinroom); });
  el.querySelectorAll('[data-watch]').forEach(b => { b.onclick = () => watchFriend(b.dataset.watch); });
  el.querySelectorAll('[data-game]').forEach(b => { b.onclick = () => openStorePage(b.dataset.game); });
}

/* ----- creators: players submit their own games; an admin approves them for the store ----- */
function openSubmit() {
  if (!me) { toast('Sign in on the FRIENDS tab to submit a game.'); tab('friends'); return; }
  const genres = ['Action', 'Arcade', 'Platformer', 'Puzzle', 'Racing', 'Shooter', 'Strategy', 'Simulation', 'Adventure', 'Horror', 'Sports', 'Other'];
  const m = document.createElement('div'); m.className = 'lightbox modal-wrap';
  m.innerHTML = `<div class="modal submit"><h2>Submit your game</h2><p class="muted">Made a browser game? Send it in. An admin plays it, and once it's approved everyone can find it in the store.</p>
    <div class="field"><label>Name</label><input id="s-name" maxlength="40"></div>
    <div class="field"><label>One-line pitch</label><input id="s-tag" maxlength="100" placeholder="Jump between moons before your air runs out"></div>
    <div class="field"><label>Description</label><textarea id="s-desc" maxlength="1500" rows="4"></textarea></div>
    <div class="field"><label>Genre</label><select id="s-genre">${genres.map(x => `<option>${x}</option>`).join('')}</select></div>
    <div class="field"><label>Cover picture (wide works best)</label><input id="s-cover" type="file" accept="image/png,image/jpeg,image/webp"></div>
    <div class="field"><label>Game (.zip with index.html at the top, up to 150 MB)</label><input id="s-zip" type="file" accept=".zip,application/zip"></div>
    <p class="err" id="s-err"></p><div style="display:flex;gap:8px"><button class="btn install" id="s-go">Send for review</button><span class="spacer"></span><button class="btn dark" id="s-x">Cancel</button></div></div>`;
  document.body.append(m);
  m.onclick = e => { if (e.target === m) m.remove(); }; $('s-x').onclick = () => m.remove();
  const err = t => { $('s-err').textContent = t || ''; };
  $('s-go').onclick = async () => {
    err(); const cf = $('s-cover').files[0], zf = $('s-zip').files[0];
    if (!cf) return err('Add a cover picture.'); if (!zf) return err('Add your game as a .zip.');
    const zipErr = await checkZip(zf); if (zipErr) return err(zipErr);
    $('s-go').disabled = true; $('s-go').textContent = 'Sending…';
    try {
      const cover = await shrink(await new Promise((ok, no) => { const rd = new FileReader(); rd.onload = () => ok(rd.result); rd.onerror = no; rd.readAsDataURL(cf); }), 1280);
      const r = await api.account('submit', { name: $('s-name').value, tagline: $('s-tag').value, description: $('s-desc').value, genre: $('s-genre').value, cover: cover.image });
      if (r.error) throw new Error(r.error);
      const up = await sendZip(r.game, zf, '1.0'); if (up.error) throw new Error(up.error);
      const nm = $('s-name').value || 'Your game'; m.remove(); toast(`📬 ${nm} was sent for review. You'll see it in the store once an admin approves it.`, null, 8000);
      catalog = await api.reloadCatalog(); renderStore();
    } catch (e) { err(e.message || 'That did not work.'); $('s-go').disabled = false; $('s-go').textContent = 'Send for review'; }
  };
}
async function checkZip(f) { // the zip's file list sits at its end: look there for a top-level index.html
  if (!/\.zip$/i.test(f.name)) return 'The game has to be a .zip file.';
  if (f.size > 150e6) return 'Games can be up to 150 MB.';
  const tail = new TextDecoder('latin1').decode(await f.slice(Math.max(0, f.size - 4e6)).arrayBuffer());
  return /PK\x01\x02[\s\S]{24}\x0a\x00[\s\S]{16}index\.html/.test(tail) ? '' : "The zip needs index.html at the top, not inside a folder. Zip the game's files, not the folder they're in.";
}
async function sendZip(game, f, version) {
  const PART = 4e6, total = Math.max(1, Math.ceil(f.size / PART));
  for (let i = 0; i < total; i++) {
    const buf = await f.slice(i * PART, (i + 1) * PART).arrayBuffer();
    $('dl-text').textContent = `Uploading your game · ${Math.round(i / total * 100)}%`; $('dl-fill').style.width = Math.round(i / total * 100) + '%';
    const r = await api.uploadPart({ op: 'upload', game, version, part: i, total, size: f.size }, buf); if (r.error) return r;
  }
  $('dl-text').textContent = 'Upload done'; $('dl-fill').style.width = '0';
  return { ok: true };
}
function uploadBuild(g) {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.zip,application/zip';
  inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return; const e = await checkZip(f); if (e) return toast(e);
    const v = String(Math.round((parseFloat(g.version) || 1) * 10 + 1) / 10).replace(/^(\d+)$/, '$1.0');
    const r = await sendZip(g.id, f, v); toast(r.error || `⬆ Build ${v} of ${g.name} uploaded${me.admin ? '' : '. It goes back to review'}.`);
    catalog = await api.reloadCatalog(); renderStore(); openStorePage(g.id);
  };
  inp.click();
}

const THEMES = { midnight: ['Midnight', '59,130,246', '139,92,246', '#0e1522', '#141d2c'], classic: ['Classic', '26,159,255', '102,192,244', '#1b2838', '#16202d'], sunset: ['Sunset', '249,115,22', '236,72,153', '#1a1018', '#24161f'], forest: ['Forest', '34,197,94', '20,184,166', '#0c1612', '#12201a'], candy: ['Candy', '236,72,153', '168,85,247', '#170f1f', '#21142c'], mono: ['Mono', '148,163,184', '226,232,240', '#0f1012', '#17181b'], crimson: ['Crimson', '225,29,72', '251,146,60', '#170b0f', '#221116'], gold: ['Gold', '234,179,8', '217,119,6', '#14110a', '#1f1a0f'], cyber: ['Cyber', '34,211,238', '244,63,218', '#0a0f1c', '#111a2e'], ice: ['Ice', '125,211,252', '165,180,252', '#0c141c', '#132029'] };
const custom = () => { try { const c = JSON.parse(localStorage.getItem('db10-custom')); if (Array.isArray(c) && c.length === 3 && c.every(x => /^#[0-9a-f]{6}$/i.test(x))) return c; } catch { /* none */ } return ['#7c5cff', '#ff4d8d', '#10131c']; };
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const wall = () => { try { return localStorage.getItem('db10-wall') || ''; } catch { return ''; } };
const theme = () => { try { const t = localStorage.getItem('db10-theme'); return THEMES[t] || t === 'custom' ? t : 'midnight'; } catch { return 'midnight'; } };
function applyTheme() {
  let t = THEMES[theme()]; const r = document.documentElement.style, w = wall();
  if (!t) { const [a, b, c] = custom(), d = rgb(c), k = Math.min(1, 60 / Math.max(1, ...d)), bg = d.map(x => Math.round(x * k)); t = ['', rgb(a).join(), rgb(b).join(), `rgb(${bg})`, `rgb(${bg.map(x => Math.min(255, x + 12))})`]; } // backgrounds stay dark so text is readable
  document.body.style.background = w ? `linear-gradient(rgba(8,10,16,.72),rgba(8,10,16,.82)), url("${w}") center/cover fixed` : '';
  r.setProperty('--a1', t[1]); r.setProperty('--a2', t[2]); r.setProperty('--bg', t[3]); r.setProperty('--card', t[4]); r.setProperty('--blue2', `rgb(${t[1]})`); r.setProperty('--violet', `rgb(${t[2]})`); }

/* ----- chat with friends: messages are kept on the DB10 server; a Nostr ping tells the friend's launcher to fetch ----- */
let chatWith = null, chatTimer = 0;
async function openChat(name) {
  if (!me) return; chatWith = name; let c = $('chat');
  if (!c) { c = document.createElement('aside'); c.id = 'chat'; document.body.append(c); }
  c.innerHTML = `<header>${AV(name, 'sm')}<b data-profile="${esc(name)}">${esc(name)}</b><span class="spacer"></span><button class="ico" id="chat-x" title="Close">✕</button></header><div class="msgs" id="msgs"><p class="muted">Loading…</p></div><form id="chat-f"><input id="chat-in" maxlength="1000" placeholder="Message ${esc(name)}" autocomplete="off"><button class="btn install small">Send</button></form>`;
  c.hidden = false;
  $('chat-x').onclick = () => { c.hidden = true; chatWith = null; clearInterval(chatTimer); };
  $('chat-f').onsubmit = async e => { e.preventDefault(); const t = $('chat-in').value.trim(); if (!t) return; $('chat-in').value = ''; const r = await api.account('msg', { name, text: t }); if (r.error) { toast(r.error); return; } appendMsgs([r.msg]); pingFriend(name); };
  await loadChat(); setTimeout(() => $('chat-in') && $('chat-in').focus(), 50);
  clearInterval(chatTimer); chatTimer = setInterval(() => { if (chatWith) loadChat(); }, 10000);
}
let chatSeen = 0;
async function loadChat() {
  const name = chatWith; if (!name) return;
  const r = await api.apiGet({ op: 'chat', with: name }); if (chatWith !== name || !$('msgs')) return;
  if (r.error) { $('msgs').innerHTML = `<p class="muted">${esc(r.error)}</p>`; return; }
  $('msgs').innerHTML = r.msgs.length ? '' : `<p class="muted">Say hi to ${esc(name)}!</p>`; chatSeen = 0; appendMsgs(r.msgs);
  if (me.unread && Object.keys(me.unread).some(k => k.toLowerCase() === name.toLowerCase())) { Object.keys(me.unread).filter(k => k.toLowerCase() === name.toLowerCase()).forEach(k => delete me.unread[k]); api.account('read', { name }); renderMe(); if (document.querySelector('#friends.on')) renderFriends(); }
}
function appendMsgs(list) {
  const box = $('msgs'); if (!box) return; if (box.querySelector('.muted')) box.innerHTML = '';
  for (const m of list) { if (m.at <= chatSeen) continue; chatSeen = m.at; const mine = m.f.toLowerCase() === me.name.toLowerCase(); const d = document.createElement('div'); d.className = 'msg' + (mine ? ' mine' : ''); d.innerHTML = `<p>${esc(m.t)}</p><small>${timeAgo(m.at)}</small>`; box.append(d); }
  box.scrollTop = box.scrollHeight;
}
function pingFriend(name) { if (!pool || !me) return; const ev = nostr.finalizeEvent({ kind: KIND, created_at: Math.floor(Date.now() / 1000), tags: [['t', 'db10m-' + name.toLowerCase()]], content: JSON.stringify({ from: me.name, msg: 1 }) }, sk); Promise.any(pool.publish(RELAYS, ev)).catch(() => {}); }
function chatPing(from) {
  const f = me && me.friends.find(x => x.toLowerCase() === from.toLowerCase()); if (!f) return;
  if (chatWith && chatWith.toLowerCase() === f.toLowerCase() && !$('chat').hidden) { loadChat(); return; }
  me.unread = me.unread || {}; me.unread[f] = (me.unread[f] || 0) + 1; renderMe(); if (document.querySelector('#friends.on')) renderFriends();
  const b = document.createElement('button'); b.className = 'btn install small'; b.textContent = 'Open'; b.onclick = () => { $('toast').hidden = true; openChat(f); };
  toast(`💬 New message from ${f}`, b, 8000); ovNote(`💬 New message from ${f} · ${ovKey()} to answer`);
}

/* ----- big-screen mode (TV + controller) ----- */
let bigI = 0, bigOn = false, padPrev = {}, padAt = 0;
function bigGames() { return catalog.games.filter(g => !g.comingSoon && ownsGame(g) && gotGame(g)).sort((a, b) => (entry(b.id).lastPlayed || 0) - (entry(a.id).lastPlayed || 0)); }
function openBig() {
  let b = $('big'); if (!b) { b = document.createElement('div'); b.id = 'big'; document.body.append(b); }
  bigOn = true; b.hidden = false; api.fullscreen(true); bigI = 0; renderBig(); requestAnimationFrame(pollPad);
}
function closeBig() { bigOn = false; const b = $('big'); if (b) b.hidden = true; api.fullscreen(false); }
function renderBig() {
  const b = $('big'), list = bigGames(); if (!list.length) return; bigI = (bigI + list.length) % list.length; const g = list[bigI], e = entry(g.id);
  b.innerHTML = `<div class="big-bg" style="background-image:url('${esc(g.image)}')"></div><div class="big-top"><img src="img/db10-icon.png" alt=""><b>DB10</b><span class="spacer"></span><span>${me ? esc(me.name) : ''}</span><span id="big-clock">${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span><button class="btn dark small" id="big-x">Exit ✕</button></div>
    <div class="big-info"><h1>${esc(g.name)}</h1><p>${esc(g.tagline)}</p><div class="muted">${e.installed ? 'Installed' : 'Not installed'} · ${hours(e.playSeconds || 0)} played</div><button class="btn play" id="big-play">${e.installed ? '▶ Play' : '⬇ Install'}</button></div>
    <div class="big-row">${list.map((x, i) => `<div class="big-tile ${i === bigI ? 'on' : ''}" data-i="${i}" style="background-image:url('${esc(x.image)}')"><span>${esc(x.name)}</span></div>`).join('')}</div>
    <div class="big-help">← → Move · Enter / Ⓐ Play · Esc / Ⓑ Exit</div>`;
  b.querySelectorAll('.big-tile').forEach(t => { t.onclick = () => { if (+t.dataset.i === bigI) bigPlay(); else { bigI = +t.dataset.i; renderBig(); } }; });
  $('big-x').onclick = closeBig; $('big-play').onclick = bigPlay;
  const on = b.querySelector('.big-tile.on'); if (on) on.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  b.querySelectorAll('.big-tile').forEach(t => { const i = new Image(); i.onerror = () => { t.style.backgroundImage = `url('${STORE}${catalog.games.find(x => x.name === t.textContent).image}')`; }; i.src = t.style.backgroundImage.slice(5, -2); });
}
function bigPlay() {
  const g = bigGames()[bigI], e = entry(g.id);
  playOrInstall(g);
}
document.addEventListener('keydown', e => {
  if (!bigOn) return;
  if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { bigI++; renderBig(); e.preventDefault(); }
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { bigI--; renderBig(); e.preventDefault(); }
  else if (e.key === 'Enter') { bigPlay(); e.preventDefault(); }
  else if (e.key === 'Escape') { closeBig(); e.preventDefault(); }
});
function pollPad() {
  if (!bigOn) return;
  const p = [...(navigator.getGamepads ? navigator.getGamepads() : [])].find(Boolean);
  if (p && !document.hidden) {
    const now = performance.now(), x = p.axes[0] || 0, btn = i => p.buttons[i] && p.buttons[i].pressed;
    const dir = btn(15) || x > 0.6 ? 1 : btn(14) || x < -0.6 ? -1 : 0;
    if (dir && now - padAt > 220) { padAt = now; bigI += dir; renderBig(); } else if (!dir) padAt = 0;
    if (btn(0) && !padPrev.a) bigPlay(); if (btn(1) && !padPrev.b) closeBig();
    padPrev = { a: btn(0), b: btn(1) };
  }
  requestAnimationFrame(pollPad);
}
setInterval(() => { const c = $('big-clock'); if (c) c.textContent = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); }, 20000);

/* ----- buying ----- */
async function buyGame(g) {
  if (!me) { toast('Sign in on the FRIENDS tab to buy games.'); tab('friends'); return; }
  const r = await api.buy(g.id); if (r.error) { toast(r.error); return; }
  if (r.owned) { me = r.me; toast(`${g.name} is already yours`); refresh(); return; }
  buying = { id: g.id, session: r.session, until: Date.now() + 30 * 60000 }; refresh();
  toast('Finish paying in your browser. The game unlocks here by itself.', null, 8000);
  const tick = async () => {
    if (!buying || buying.session !== r.session) return;
    const v = await api.account('verify', { session: r.session });
    if (v && v.paid) { me = v.me; buying = null; toast(`🎉 ${g.name} is yours! Installing…`, null, 6000); renderStore(); refresh(); if (!dl) { dl = { id: g.id, phase: 'download', done: 0, total: g.size }; refresh(); const x = await api.install(g.id); if (x && x.error) toast(x.error); } return; }
    if (Date.now() > buying.until) { buying = null; refresh(); return; }
    setTimeout(tick, 4000);
  };
  setTimeout(tick, 4000);
}
function checkNewBadges(got = BADGES.filter(b => b[4](lib))) {
  let seen; try { seen = JSON.parse(localStorage.getItem('db10-badges') || '[]'); } catch { seen = []; }
  const fresh = got.filter(b => !seen.includes(b[0]));
  if (fresh.length && seen.length + fresh.length > 0) { if (seen.length || fresh.length < got.length || got.length) toast(`🏅 Badge unlocked: ${fresh.map(b => b[2]).join(', ')}`); }
  try { localStorage.setItem('db10-badges', JSON.stringify(got.map(b => b[0]))); } catch { /* fine */ }
}

/* ----- community: screenshots and posts from DB10 players ----- */
const API_IMG = id => `${STORE}api/account?op=img&id=${id}`;
let feedGame = '', feedReported = false, composing = null; // composing = { image, w, h } while writing a post
const gameName = id => (catalog.games.find(g => g.id === id) || {}).name || '';
function timeAgo(t) { const s = (Date.now() - t) / 1000; return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : `${Math.floor(s / 86400)}d ago`; }
function shrink(src, max = 1600) { // → a JPEG data: URL no wider/taller than max
  return new Promise((ok, no) => { const i = new Image(); i.onload = () => { const k = Math.min(1, max / Math.max(i.width, i.height)), c = document.createElement('canvas'); c.width = Math.round(i.width * k); c.height = Math.round(i.height * k); c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); ok({ image: c.toDataURL('image/jpeg', 0.86), w: c.width, h: c.height }); }; i.onerror = no; i.src = src; });
}
async function renderCommunity() {
  const v = $('community-view'), games = shop().filter(g => !g.comingSoon);
  const opts = sel => `<option value="">All games</option>${games.map(g => `<option value="${g.id}" ${g.id === sel ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}`;
  v.innerHTML = `<div class="comm-head"><div><h2>Community</h2><p class="muted">Screenshots, high scores and builds from DB10 players. Press <kbd>F12</kbd> in any game to take a screenshot.</p></div>
    ${me && me.admin ? `<button class="btn dark small ${feedReported ? 'on' : ''}" id="feed-rep">${feedReported ? '← All posts' : '⚑ Reported'}</button>` : ''}<select id="feed-game">${opts(feedGame)}</select><button class="btn install small" id="share-btn">＋ Share</button></div>
    <div id="composer"></div><div class="feed" id="feed"><p class="muted">Loading…</p></div>`;
  $('feed-game').onchange = e => { feedGame = e.target.value; loadFeed(); };
  $('share-btn').onclick = () => openComposer();
  if ($('feed-rep')) $('feed-rep').onclick = () => { feedReported = !feedReported; renderCommunity(); };
  if (composing) openComposer();
  loadFeed();
}
async function openComposer() {
  const c = $('composer');
  if (!me) { c.innerHTML = `<div class="panel">Sign in on the FRIENDS tab to post. <button class="btn" id="go-signin">Sign in</button></div>`; $('go-signin').onclick = () => tab('friends'); return; }
  composing = composing || {};
  const shots = await api.shots(), games = shop().filter(g => !g.comingSoon);
  c.innerHTML = `<div class="panel composer"><h3>Share with the community</h3>
    <div class="pick">${shots.length ? shots.map(s => `<img src="db10://shots/${s.file}" data-f="${s.file}" data-g="${s.game}" title="${esc(gameName(s.game))} · ${ago(s.at)}">`).join('') : '<span class="muted">No screenshots yet: press F12 while playing.</span>'}
      <label class="btn dark small">Choose a file…<input type="file" accept="image/png,image/jpeg,image/webp" hidden id="pick-file"></label><button class="btn dark small" id="open-shots">Screenshots folder</button></div>
    <div class="preview" id="preview">${composing.image ? `<img src="${composing.image}">` : ''}</div>
    <textarea class="rev" id="post-text" maxlength="500" placeholder="Say something about it…">${esc(composing.text || '')}</textarea>
    <div class="addrow"><select id="post-game"><option value="">No game</option>${games.map(g => `<option value="${g.id}" ${g.id === composing.game ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}</select><span class="spacer"></span><button class="btn dark" id="post-cancel">Cancel</button><button class="btn play small" id="post-go">Post</button></div><p class="err" id="post-err"></p></div>`;
  const setImg = async (src, game) => { try { Object.assign(composing, await shrink(src)); if (game) { composing.game = game; $('post-game').value = game; } $('preview').innerHTML = `<img src="${composing.image}"><button class="x" title="Remove">✕</button>`; $('preview').querySelector('.x').onclick = () => { delete composing.image; $('preview').innerHTML = ''; }; } catch { $('post-err').textContent = "That picture couldn't be opened."; } };
  if (composing.image) setImg(composing.image);
  c.querySelectorAll('.pick img').forEach(i => { i.onclick = async () => { c.querySelectorAll('.pick img').forEach(x => x.classList.toggle('on', x === i)); setImg(await api.shotData(i.dataset.f), i.dataset.g); }; });
  $('pick-file').onchange = e => { const f = e.target.files[0]; if (!f) return; const r = new FileReader(); r.onload = () => setImg(r.result); r.readAsDataURL(f); };
  $('open-shots').onclick = () => api.openShots();
  $('post-text').oninput = e => { composing.text = e.target.value; };
  $('post-game').onchange = e => { composing.game = e.target.value; };
  $('post-cancel').onclick = () => { composing = null; c.innerHTML = ''; };
  $('post-go').onclick = async () => {
    const b = $('post-go'); b.disabled = true; $('post-err').textContent = '';
    try { await api.account('post', { text: $('post-text').value, game: $('post-game').value, image: composing.image, w: composing.w, h: composing.h }); composing = null; c.innerHTML = ''; toast('Posted to the community'); try { localStorage.setItem('db10-posted', '1'); } catch { /* fine */ } checkNewBadges(); loadFeed(); }
    catch (e) { $('post-err').textContent = e.message.replace(/^Error invoking remote method '\w+': (Error: )?/, ''); b.disabled = false; }
  };
  c.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
async function loadFeed() {
  const f = $('feed'); if (!f) return;
  const q = { op: 'feed' }; if (feedGame) q.game = feedGame; if (feedReported) q.reported = 1;
  const r = await api.apiGet(q);
  if (!r || r.error) { f.innerHTML = `<p class="muted">${esc((r && r.error) || 'The community is unavailable right now.')}</p>`; return; }
  if (!r.posts.length) { f.innerHTML = `<div class="empty"><div class="big">📸</div><b>Nothing here yet</b><p class="muted">Be the first: press F12 in a game, then Share.</p></div>`; return; }
  f.innerHTML = r.posts.map(p => `<article class="post" data-id="${p.id}">${p.clip ? `<button class="clip-play" data-clip="${esc(p.clip)}" style="background-image:url('${API_IMG(p.clip)}')"><span>▶</span></button>` : p.img ? `<img class="pic" loading="lazy" src="${API_IMG(p.id)}" ${p.w ? `style="aspect-ratio:${p.w}/${p.h}"` : ''} alt="">` : ''}
    <div class="pbody">${p.text ? `<p>${esc(p.text)}</p>` : ''}<div class="pmeta">${AV(p.name, 'sm')}<b data-profile="${esc(p.name)}">${esc(p.name)}</b>${p.hidden ? '<span class="soon">hidden</span>' : ''}${p.reports ? `<span class="soon">⚑ ${p.reports}</span>` : ''}${p.game && gameName(p.game) ? `<span class="tag" data-g="${p.game}">${esc(gameName(p.game))}</span>` : ''}<small>${timeAgo(p.at)}</small><span class="spacer"></span>
    ${me && !me.admin && p.name.toLowerCase() !== me.name.toLowerCase() ? '<button class="ico rep" title="Report">⚑</button>' : ''}${me && me.admin ? `<button class="ico hide" title="${p.hidden ? 'Show again' : 'Hide'}">${p.hidden || p.reports ? '👁' : '🙈'}</button>` : ''}${me && (me.admin || p.name.toLowerCase() === me.name.toLowerCase()) ? '<button class="ico del" title="Delete">🗑</button>' : ''}<button class="ico like ${p.liked ? 'on' : ''}">♥ <span>${p.likes}</span></button></div></div></article>`).join('');
  f.querySelectorAll('.post').forEach(el => {
    const id = el.dataset.id, pic = el.querySelector('.pic');
    if (pic) pic.onclick = () => lightbox(pic.src); const cp = el.querySelector('.clip-play'); if (cp) cp.onclick = () => playClip(cp);
    const t = el.querySelector('.tag'); if (t) t.onclick = () => { feedGame = t.dataset.g; $('feed-game').value = feedGame; loadFeed(); };
    el.querySelector('.like').onclick = async () => { if (!me) { toast('Sign in on the FRIENDS tab to like posts'); return; } try { const r2 = await api.account('like', { id }); el.querySelector('.like').classList.toggle('on', r2.post.liked); el.querySelector('.like span').textContent = r2.post.likes; } catch (e) { toast(e.message); } };
    const rp = el.querySelector('.rep'); if (rp) rp.onclick = async () => { if (!confirm('Report this post to the DB10 admins?')) return; const x = await api.account('report', { id }); toast(x.error || 'Thanks. The admins will take a look.'); rp.disabled = true; };
    const hd = el.querySelector('.hide'); if (hd) hd.onclick = async () => { const p = r.posts.find(x => x.id === id), act = p.hidden || p.reports ? 'unhide' : 'hide'; const x = await api.account('mod', { action: act, id }); toast(x.error || (act === 'hide' ? 'Post hidden' : 'Post visible again')); loadFeed(); };
    const d = el.querySelector('.del'); if (d) d.onclick = async () => { if (!confirm('Delete this post?')) return; try { await api.account('delpost', { id }); el.remove(); } catch (e) { toast(e.message); } };
  });
}
function lightbox(src) { const l = document.createElement('div'); l.className = 'lightbox'; l.innerHTML = `<img src="${src}">`; l.onclick = () => l.remove(); document.body.append(l); }

/* ----- events from main.js ----- */
function refresh() {
  if (document.querySelector('#library.on')) renderGame();
  const p = $('store-page'); if (document.querySelector('#store.on') && !p.hidden && p.dataset.id) openStorePage(p.dataset.id);
}
api.on('library', l => { lib = Object.assign(l, { reviewed: lib.reviewed || l.reviewed }); checkNewBadges(); refresh(); if (document.querySelector('#library.on')) renderLibrary(); });
api.on('progress', async p => {
  const g = catalog.games.find(x => x.id === p.id);
  if (p.phase === 'upload') { const pct = p.total ? Math.round(p.done / p.total * 100) : 0; $('dl-text').textContent = `Uploading ${g.name} · ${pct}%`; $('dl-fill').style.width = pct + '%'; return; }
  if (p.phase === 'released') { $('dl-text').textContent = `${g.name} ${p.version} is live`; $('dl-fill').style.width = '0'; toast(`🚀 ${g.name} build ${p.version} is live!`); catalog = await api.reloadCatalog(); renderStore(); refresh(); return; }
  if (p.phase === 'paused') { dl = null; paused[p.id] = p.total ? Math.round(p.done / p.total * 100) : 0; $('dl-text').textContent = `${g.name} paused at ${paused[p.id]}%`; dlCtl(); refresh(); return; }
  delete paused[p.id];
  if (p.phase === 'done') { dl = null; $('dl-text').textContent = `${g.name} is ready to play`; $('dl-fill').style.width = '100%'; toast(`${g.name} installed. Have fun!`); setTimeout(() => { if (!dl) { $('dl-fill').style.width = '0'; $('dl-text').textContent = 'No downloads'; } }, 5000); }
  else if (p.phase === 'error') { dl = null; $('dl-text').textContent = `${g ? g.name : 'Download'} failed: ${p.error}`; $('dl-fill').style.width = '0'; }
  else { dl = p; const pct = p.total ? Math.round(p.done / p.total * 100) : 0; $('dl-text').textContent = (p.phase === 'install' ? `Installing ${g.name}…` : `Downloading ${g.name} · ${pct}% · ${mb(p.done)} of ${mb(p.total)}`) + (queued.length ? ` · ${queued.length} queued` : ''); $('dl-fill').style.width = pct + '%'; }
  dlCtl(); refresh();
});
api.on('queue', q => { queued = q; dlCtl(); refresh(); });
api.on('cloud', c => { const g = catalog.games.find(x => x.id === c.id); if (g) toast(c.conflict ? `☁️ ${g.name}: your other PC has newer progress. You'll be asked which one to use next time you press Play.` : c.restored ? `☁️ Loaded your cloud save for ${g.name}` : `☁️ ${g.name} progress saved to the cloud`); });
api.on('shot', s => { const b = document.createElement('button'); b.className = 'btn small'; b.textContent = 'Share'; b.onclick = async () => { $('toast').hidden = true; composing = { game: s.id }; Object.assign(composing, await shrink(await api.shotData(s.file))); tab('community'); }; toast(`📸 Screenshot saved (${gameName(s.id)})`, b, 6000); });
api.on('achieved', a => { const g = catalog.games.find(x => x.id === a.id); if (a.me) me = a.me; for (const id of a.added) { const x = ((g && g.achievements) || []).find(y => y.id === id); if (x) { toast(`🏆 Achievement unlocked: ${x.icon} ${x.name}`, null, 6000); ovNote(`🏆 ${x.icon} ${x.name}`, 6000); } } refresh(); });
api.on('quests', r => { if (!r || !r.quests) return; if (quests) quests.quests[r.id] = r.quests; const n = r.quests.filter(q => q.done && !q.claimed).length; if (n) toast(`🎯 ${n} daily quest${n > 1 ? 's' : ''} ready to claim in REWARDS`, null, 6000); if (document.querySelector('#rewards.on')) renderRewards(); });
api.on('external-missing', x => { const g = catalog.games.find(y => y.id === x.id); toast(`Couldn't find ${g ? g.name : 'the game'} where you pointed DB10. Press "Change game file…" on its page.`, null, 7000); });
api.on('playing', p => { const was = playing; playing = p; if (!p) blState = null; if (!p && spHosts.length) stopAllHosts(true); playLog(was, p); if (p && !was) setTimeout(() => { if (playing) startHostClips(); }, 4000); if (!p && !spHosts.length) stopHostClips(); beat(); if (!p) { ovUp = false; setTimeout(syncXp, 2500); } else if (!was) setTimeout(() => ovNote(`${ovKey()} opens DB10 over the game · F8 saves a clip`, 6000), 6000); if (document.querySelector('#library.on')) renderLibrary(); });
// new screens put themselves on once nobody needs these: no game, no stream, no call, nothing open or half-written, and a minute
// without a click or a key. The button stays for whoever wants it now
let touched = Date.now(), selfT = 0; for (const n of ['pointerdown', 'pointermove', 'keydown', 'wheel']) addEventListener(n, () => { touched = Date.now(); }, { passive: true, capture: true });
const inUse = () => !!(playing || spHosts.length || spView || party || asks.size || composing || gameClip) || !!document.querySelector('.db-modal, .ce, dialog[open]') || [...document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([type=range]), textarea')].some(i => i.value && i.value !== i.defaultValue && i.offsetParent) || Date.now() - touched < 60000;
function selfUpdate(live) {
  clearInterval(selfT); if (!live || api.web) return;
  selfT = setInterval(() => { if (inUse()) return; clearInterval(selfT); const t = document.querySelector('.tab.on'); try { sessionStorage.setItem('db10-back', t ? t.id : ''); } catch { /* fine */ } api.restartToUpdate(); }, 5000);
}
api.on('update', u => { selfUpdate(u.state === 'ready' && u.live); const b = $('update-pill'); b.hidden = false; if (u.state === 'ready') { b.textContent = u.live ? '✨ New update ready: click to refresh' : `Restart to update to ${u.version}`; b.onclick = () => api.restartToUpdate(); } else { b.textContent = `Downloading update ${u.version}…`; b.onclick = null; } });


/* ----- spectate and remote play: watch a friend's game, and play it with their OK. Requests go through the
   relays (checked against the friend's key on the account server); the picture and input go straight between
   the two launchers over WebRTC. main.js captures the game and types the input (Windows). ----- */
const SP_ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
let spView = null; const spKeys = new Map();
// up to two people can be connected at once (you + a friend, or two friends): they share one screen capture,
// each gets a player number, and controllers on player 2 press the other side of the keyboard
const spHosts = [], MAX_VIEWERS = 6; // two can play, the rest watch
let spTv = false; let spCap = null;
const hostBySid = sid => spHosts.find(h => h.sid === sid) || null;
function spSend(to, obj) { if (!pool || !me) return; const ev = nostr.finalizeEvent({ kind: KIND, created_at: Math.floor(Date.now() / 1000), tags: [['t', 'db10s-' + to.toLowerCase()]], content: JSON.stringify({ sp: 1, from: me.name, ...obj }) }, sk); Promise.any(pool.publish(RELAYS, ev)).catch(() => {}); }
async function spKey(name) { const k = name.toLowerCase(), c = spKeys.get(k); if (c && Date.now() - c.at < 20000) return c.pk; const r = await api.apiGet({ op: 'key', name }).catch(() => null); spKeys.set(k, { pk: r && r.pk, at: Date.now() }); return r && r.pk; }
const spIce = async (pc, q, c) => { try { if (pc.remoteDescription) await pc.addIceCandidate(c); else q.push(c); } catch { /* stale */ } };
const spFlush = async (pc, q) => { for (const c of q.splice(0)) { try { await pc.addIceCandidate(c); } catch { /* stale */ } } };
const asks = new Map(); let askN = 0; // questions waiting for an answer: also answerable from the in-game overlay
function ovNote(text, ms) { if (api.ovSend && playing) api.ovSend({ t: 'note', text, ms }); }
function addAsk(msg, yes, no, ms) { const id = 'a' + ++askN; asks.set(id, { id, msg, yes, no }); setTimeout(() => { asks.delete(id); ovState(); }, ms); ovNote(`${msg}  ⟶ ${ovKey()} to answer`, 9000); ovState(); return () => { asks.delete(id); ovState(); }; }
function askToast(msg, yes0, no0, ms = 25000, extra = null) { // extra: a second way to say yes
  const wrap = document.createElement('div'); wrap.className = 'invite-toast'; let done = false;
  const end = f => () => { if (done) return; done = true; drop(); $('toast').hidden = true; f(); }, yes = end(yes0), no = end(no0), drop = addAsk(msg, yes, no, ms);
  const b1 = document.createElement('button'); b1.className = 'btn play small'; b1.textContent = 'Allow';
  const b2 = document.createElement('button'); b2.className = 'btn dark small'; b2.textContent = 'Deny';
  b1.onclick = yes; b2.onclick = no;
  wrap.append(b1, b2); if (extra) { const b3 = document.createElement('button'); b3.className = 'btn dark small'; b3.id = 'ask-extra'; b3.textContent = extra.label; b3.title = extra.tip; b3.onclick = () => { extra.run(); yes(); }; b1.after(b3); }
  toast(msg, wrap, ms); setTimeout(() => { if (!done) { done = true; no0(); } }, ms);
}
// auto borderless: main.js switches the game; this is the toggle, what happened, and a hint for whoever is watching
const BL_TIP = 'Full-screen games switch to borderless by themselves, so DB10 can show on top of them. The game looks the same.';
async function setBorderless(on) { const l = await api.setBorderless(on); if (l) lib = l; document.querySelectorAll('.bl-on').forEach(c => { c.checked = !!lib.borderless; }); }
const canBl = () => !!api.setBorderless && navigator.platform.indexOf('Win') === 0;
let blState = null;
const tellViewers = m => { for (const h of spHosts) { try { h.dc.send(JSON.stringify(m)); } catch { /* closed */ } } };
api.on('borderless', ({ state }) => {
  blState = state; tellViewers({ t: 'bl', s: state });
  if (state === 'done') ovNote('🪟 Your game is borderless now, so DB10 can show on top of it', 5000);
  else if (state === 'refused') toast("🪟 This game won't switch to borderless from outside. Pick Borderless or Windowed in the game's own video settings.", null, 12000);
  else if (state === 'admin') toast("🪟 Couldn't switch this game to borderless, probably because it runs as administrator. Pick Borderless in the game's own video settings.", null, 12000);
});
async function spSignal(d, pubkey) {
  const from = String(d.from || '');
  if (d.guest) return guestSignal(d, pubkey);
  if (me && from.toLowerCase() === me.name.toLowerCase()) return remoteSignal(d, pubkey);
  if (String(d.ty || '').startsWith('pty')) { if (me && pubkey && (await spKey(from)) === pubkey) partySignal(d, from); return; }
  if (!me || !me.friends.some(f => f.toLowerCase() === from.toLowerCase())) return;
  if (!pubkey || (await spKey(from)) !== pubkey) return; // not really your friend
  if (d.ty === 'watch') {
    if (spHosts.length >= MAX_VIEWERS) return spSend(from, { ty: 'no', sid: d.sid, why: 'busy' });
    if (!playing) return spSend(from, { ty: 'no', sid: d.sid, why: 'idle' });
    const g = catalog.games.find(x => x.id === playing.id), p2 = spHosts.length ? ` too (with ${spHosts.map(h => h.label).join(', ')})` : '';
    askToast(`👁 ${from} wants to watch you play ${playing.name}${p2}.${g && g.external ? ' They will see your whole main screen.' : ''}`, () => startHost(from, d.sid), () => spSend(from, { ty: 'no', sid: d.sid, why: 'denied' }), 25000,
      canBl() && g && g.external && !lib.borderless ? { label: 'Allow + auto borderless', tip: BL_TIP, run: () => setBorderless(true) } : null);
  } else if (hostBySid(d.sid) && hostBySid(d.sid).viewer.toLowerCase() === from.toLowerCase()) {
    await hostSignal(hostBySid(d.sid), d);
  } else if (spView && d.sid === spView.sid && from.toLowerCase() === spView.name.toLowerCase()) {
    if (d.ty === 'offer') viewOffer(d);
    else if (d.ty === 'ice') { if (spView.pc) spIce(spView.pc, spView.q, d.c); else spView.q.push(d.c); }
    else if (d.ty === 'no') { closeViewer(false); toast({ busy: `${from} is already sharing with someone.`, idle: `${from} isn't playing anything right now.`, denied: `${from} said no this time.`, capture: `${from}'s game couldn't be captured.` }[d.why] || `${from} can't share right now.`); }
    else if (d.ty === 'stop') { closeViewer(false); toast(`${from} stopped sharing.`); }
  }
}

// this PC in your account: your phone lists it, and can wake it through another DB10 PC at home
let myPc = null;
async function registerPc(pk) {
  if (!api.pcInfo) return;
  try { myPc = await api.pcInfo(); await api.account('setpc', { ...myPc, pk }); } catch { /* next start */ }
}
// invite links: db10.fun/play?join=you&code=… lets anyone watch, and play if you allow it (within your permissions)
let invite = null;
function makeInvite() {
  invite = { code: Array.from(crypto.getRandomValues(new Uint8Array(9)), b => 'abcdefghjkmnpqrstuvwxyz23456789'[b % 31]).join(''), until: Date.now() + 2 * 3600e3 };
  return `https://db10.fun/play/?join=${encodeURIComponent(me.name)}&code=${invite.code}`;
}
async function guestSignal(d, pubkey) {
  if (!me || !pubkey) return;
  const h = hostBySid(d.sid), mine = h && h.guest && h.guest.pk === pubkey;
  if (mine) { if (d.ty === 'stop') toast(`${h.guest.name} left.`); await hostSignal(h, d); return; }
  if (d.ty !== 'join' || !invite || d.code !== invite.code || Date.now() > invite.until || !(Date.now() - (d.at || 0) < 30000)) return;
  const name = String(d.name || 'Guest').replace(/[^\p{L}\p{N} _-]/gu, '').slice(0, 16) || 'Guest';
  if (spHosts.length >= MAX_VIEWERS) return spSend(me.name, { ty: 'no', sid: d.sid, guest: 1, why: 'busy' });
  if (guestSignal.asking) return; guestSignal.asking = true;
  const wrap = document.createElement('div'); wrap.className = 'invite-toast'; let done = false;
  const drop = addAsk(`🔗 ${name} opened your invite link and wants to play.`, () => go(true), () => go(null), 40000);
  const go = ctl => { if (done) return; done = true; drop(); guestSignal.asking = false; $('toast').hidden = true; if (ctl === null) return spSend(me.name, { ty: 'no', sid: d.sid, guest: 1, why: 'no' }); startHost(me.name, d.sid, true, { name, pk: pubkey, control: ctl }); };
  for (const [t, ctl, cls] of [['🎮 Let them play', true, 'btn play small'], ['👁 Just watch', false, 'btn dark small'], ['No', null, 'btn dark small']]) { const b = document.createElement('button'); b.className = cls; b.textContent = t; b.onclick = () => go(ctl); wrap.append(b); }
  toast(`🔗 ${name} opened your invite link and wants to join.`, wrap, 40000); setTimeout(() => { if (!done) { guestSignal.asking = false; spSend(me.name, { ty: 'no', sid: d.sid, guest: 1, why: 'no' }); } }, 40000);
}
// what friends and guests may do while playing your PC: opened only by Ctrl+Alt+Shift+P on this PC's own keyboard
const PERM_TXT = { keyboard: '⌨ Use the keyboard', mouse: '🖱 Use the mouse', closeGame: '❌ Close the game (Alt+F4, Ctrl+W, Ctrl+Q)', switchApps: '🔀 Switch apps (Alt+Tab, Start menu)', stayInGame: '🪟 Use other windows and the desktop (off: they stay inside the game)', escape: '⎋ Press Esc', guestsFree: '🔗 The same for people from invite links (off: they always stay inside the game)' };
async function permPanel() {
  if (!api.getPerm || document.querySelector('.perm-modal')) return;
  let p = await api.getPerm();
  const m = modal(`<h3 style="margin:0">🔒 What guests can do on this PC</h3><div class="muted" style="font-size:13px">Only someone at this keyboard can open this (Ctrl+Alt+Shift+P). People playing from afar can never type that shortcut. Everything starts switched on.</div><div id="perm-list" style="display:flex;flex-direction:column;gap:8px"></div>
    <div><b>Extra keys they can't press</b> <span class="muted" style="font-size:12px">(click Add, then press the key)</span><div id="perm-keys" style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px"></div></div>
    <div style="display:flex;gap:8px;justify-content:flex-end"><button class="btn dark small" id="perm-add">＋ Add key</button><button class="btn play small" id="perm-ok">Done</button></div>`);
  m.classList.add('perm-modal');
  const draw = () => {
    m.querySelector('#perm-list').innerHTML = ''; m.querySelector('#perm-keys').innerHTML = '';
    for (const k of Object.keys(PERM_TXT)) { const l = document.createElement('label'); l.style.cssText = 'display:flex;gap:10px;align-items:center;cursor:pointer'; const c = document.createElement('input'); c.type = 'checkbox'; c.checked = k === 'stayInGame' ? !p[k] : !!p[k]; c.onchange = async () => { p = await api.setPerm({ [k]: k === 'stayInGame' ? !c.checked : c.checked }); }; l.append(c, document.createTextNode(PERM_TXT[k])); m.querySelector('#perm-list').append(l); }
    for (const k of p.blocked) { const b = document.createElement('button'); b.className = 'btn dark small'; b.textContent = k.replace(/^Key|^Digit/, '') + ' ✕'; b.onclick = async () => { p = await api.setPerm({ blocked: p.blocked.filter(x => x !== k) }); draw(); }; m.querySelector('#perm-keys').append(b); }
  };
  draw();
  m.querySelector('#perm-add').onclick = e => { const b = e.target; b.textContent = 'Press a key…'; const f = async ev => { ev.preventDefault(); removeEventListener('keydown', f, true); p = await api.setPerm({ blocked: [...new Set([...p.blocked, ev.code])] }); b.textContent = '＋ Add key'; draw(); }; addEventListener('keydown', f, true); };
  m.querySelector('#perm-ok').onclick = () => m.remove();
}
api.on('perm-open', () => permPanel());
const BLOCK_TXT = { close: 'close the game', switch: 'switch to another app', esc: 'press Esc', key: 'press a blocked key', keyboard: 'use the keyboard', mouse: 'use the mouse', secret: 'use a locked shortcut' };
api.on('perm-blocked', d => { const why = BLOCK_TXT[d && d.why] || 'do that'; toast(`🔒 Blocked: ${d && d.viewer ? d.viewer : 'they'} tried to ${why}.`); for (const h of spHosts) { try { h.dc.send(JSON.stringify({ t: 'blocked', why })); } catch { /* closed */ } } });

// remote play from your own phone (db10.fun/play): same account, so no prompt; checked against the phone's key
let devKeys = { at: 0, keys: [] }, myPub = null;
async function remoteSignal(d, pubkey) {
  if (!pubkey || pubkey === (myPub = myPub || nostr.finalizeEvent({ kind: 1, created_at: 0, tags: [], content: '' }, sk).pubkey)) return;
  if (!devKeys.keys.includes(pubkey) || Date.now() - devKeys.at > 60000) { const r = await api.apiGet({ op: 'devkeys' }).catch(() => null); devKeys = { at: Date.now(), keys: (r && r.keys) || [] }; }
  if (!devKeys.keys.includes(pubkey) || !(Date.now() - (d.at || 0) < 30000)) return; // ignore replays of old taps
  const me1 = me.name;
  if (d.ty === 'wake') { // your phone asks: wake that PC. Any other DB10 PC at home sends the wake-up signal on the home network
    if (myPc && d.target === myPc.id) return;
    const sent = api.wakeLan ? await api.wakeLan(d.nics || []).catch(() => 0) : 0;
    spSend(me1, { ty: 'woke', sid: d.sid, by: myPc ? myPc.name : 'a PC', sent }); return;
  }
  if (d.to && myPc && d.to !== myPc.id) return; // meant for another of your PCs
  if (d.ty === 'sleep') { stopAllHosts(true); const ok = api.sleepPc ? await api.sleepPc() : false; spSend(me1, { ty: 'sleeping', sid: d.sid, ok, id: myPc && myPc.id }); return; }
  if (d.ty === 'hello') {
    const abs = u => (!u ? '' : /^(https?|data):/.test(u) ? (u.length > 200000 ? '' : u) : STORE + u);
    const games = catalog.games.filter(g => (g.external ? entry(g.id).exe : entry(g.id).installed)).map(g => ({ id: g.id, name: g.name, icon: abs(g.icon), cover: abs(g.cover || g.image), genre: g.genre || '', last: entry(g.id).lastPlayed || 0, secs: entry(g.id).playSeconds || 0 }));
    spSend(me1, { ty: 'pc', sid: d.sid, games, playing: playing ? playing.id : null, sharing: spHosts.length > 0, id: myPc && myPc.id, name: myPc && myPc.name, canSleep: !!api.sleepPc && navigator.platform.indexOf('Win') === 0 });
  } else if (d.ty === 'launch') { const g = catalog.games.find(x => x.id === d.game); if (g && (g.external ? entry(g.id).exe : entry(g.id).installed)) api.launch(g.id, 'offline'); }
  else if (d.ty === 'watch') { for (const h of spHosts.filter(x => x.remote && !x.guest)) stopHost(true, h); if (spHosts.length >= MAX_VIEWERS) stopHost(true, spHosts[spHosts.length - 1]); startHost(me1, d.sid, true); }
  else if (hostBySid(d.sid) && hostBySid(d.sid).remote && !hostBySid(d.sid).guest) await hostSignal(hostBySid(d.sid), d);
}
// H.264 High/Main first: graphics cards encode those (Constrained Baseline often ends up on the processor), then Baseline, then VP8
// ask the PC which formats its graphics card encodes at 720p60 (Chromium answers "powerEfficient" for hardware)
let hwSeen = null;
async function hwRank() {
  if (!hwSeen) {
    hwSeen = {};
    const kinds = [['h264', 'video/H264;profile-level-id=640028'], ['h264b', 'video/H264;profile-level-id=42e01f'], ['vp9', 'video/VP9'], ['av1', 'video/AV1'], ['vp8', 'video/VP8']];
    await Promise.all(kinds.map(async ([k, contentType]) => { try { const r = await navigator.mediaCapabilities.encodingInfo({ type: 'webrtc', video: { contentType, width: 1280, height: 720, bitrate: 4_500_000, framerate: 60 } }); hwSeen[k] = !!(r.supported && r.powerEfficient); } catch { hwSeen[k] = false; } }));
    console.log('hardware encoders', hwSeen);
  }
  const hw = x => { const m = x.mimeType.toLowerCase(); if (m.includes('h264')) { const f = (x.sdpFmtpLine || '').toLowerCase(); return /profile-level-id=42/.test(f) ? hwSeen.h264b || hwSeen.h264 : hwSeen.h264; } return m.includes('vp9') ? hwSeen.vp9 : m.includes('av1') ? hwSeen.av1 : m.includes('vp8') ? hwSeen.vp8 : false; };
  // hardware first (H.264 before VP9 before AV1: phones decode it best), then the usual order
  const fam = x => /h264/i.test(x.mimeType) ? 0 : /vp9/i.test(x.mimeType) ? 1 : /av1/i.test(x.mimeType) ? 2 : 3;
  return x => /rtx|red|ulpfec|flexfec/i.test(x.mimeType) ? 100 : hw(x) ? fam(x) * 10 + codecRank(x) : 50 + codecRank(x);
}
const codecRank = x => {
  if (/h264/i.test(x.mimeType)) { const f = x.sdpFmtpLine || '', p = ((f.match(/profile-level-id=([0-9a-f]{6})/i) || [])[1] || '').toLowerCase(), b = p.startsWith('64') ? 0 : p.startsWith('4d') ? 1 : p.startsWith('42e0') ? 2 : 3; return /packetization-mode=1/.test(f) ? b : b + 4; }
  return /vp8/i.test(x.mimeType) ? 8 : /rtx|red|ulpfec|flexfec/i.test(x.mimeType) ? 10 : 9;
};
// ---- you share ----
async function startHost(viewer, sid, remote = false, guest = null) {
  const label = guest ? guest.name : remote ? 'Your phone' : viewer, first = !spHosts.length && !spCap;
  // the second person shares the first one's capture (one capture, two streams), so it costs the game almost nothing extra
  const info = first ? await api.shareStart(playing ? playing.id : null, label) : { win: navigator.platform.indexOf('Win') === 0 };
  if (!first && api.multiShare) api.shareStart(playing ? playing.id : null, [...spHosts.map(h => h.label), label].join(' + '));
  let stream = spCap;
  if (!stream) { await startHostClips(); if (gameClip && gameClip.cap) { stream = spCap = gameClip.cap.clone(); for (const at of stream.getAudioTracks()) at.contentHint = 'music'; } } // the clip recorder already captures the game: share that
  // 720p by default: full-screen 1440p/4K at 60 fps is too much to encode and too much for most home uploads, which is what causes lag
  if (!stream) {
    try { stream = spCap = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: remote ? 60 : 30, max: 60 }, width: { max: 1280 }, height: { max: 720 } }, audio: true }); }
    catch { if (!spHosts.length) await api.shareStop(); spSend(viewer, { ty: 'no', sid, why: 'capture' }); toast("Couldn't capture your game, so sharing didn't start."); return; }
    for (const at of stream.getAudioTracks()) at.contentHint = 'music'; // game sound: keep it full and clear rather than tuned for speech
  }
  const pc = new RTCPeerConnection({ iceServers: SP_ICE }), dc = pc.createDataChannel('ctl');
  // mouse movement on its own channel that never waits for lost packets: an old movement is worth nothing, so it's dropped
  const mv = pc.createDataChannel('mv', { ordered: false, maxRetransmits: 0 });
  mv.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch { return; } if (m.t === 'in') hostMsg(m, hostBySid(sid)); };
  stream.getTracks().forEach(t => pc.addTrack(t, stream));
  for (const sn of pc.getSenders()) if (sn.track && sn.track.kind === 'audio') { const p = sn.getParameters(); if (!p.encodings || !p.encodings.length) p.encodings = [{}]; p.encodings[0].maxBitrate = 160000; sn.setParameters(p).catch(() => {}); }
  const rank = await hwRank(); // formats this PC's graphics card can encode go first, so the game keeps the processor
  for (const t of pc.getTransceivers()) { if (t.sender.track && t.sender.track.kind === 'video' && t.setCodecPreferences) { try { const c = RTCRtpSender.getCapabilities('video').codecs; t.setCodecPreferences([...c].sort((a, b) => rank(a) - rank(b))); } catch { /* keep defaults */ } } } // H.264 first: the graphics card encodes it, leaving the processor to the game (VP8 is the fallback)
  const vt = stream.getVideoTracks()[0]; if (vt) vt.contentHint = 'motion'; // games: keep it smooth rather than sharp
  const slots = spHosts.map(x => x.slot), slot = [1, 2].find(n => !slots.includes(n)) || 3; // 3: watches
  const h = { viewer, label, remote, sid, pc, dc, mv, stream, q: [], guest, slot }; spHosts.push(h);
  dc.addEventListener('open', () => { try { dc.send(JSON.stringify({ t: 'slot', n: slot, of: spHosts.length, clips: !!(gameClip && gameClip.clipper), fx: api.ovSend ? 1 : 0 })); if (blState && blState !== 'done') dc.send(JSON.stringify({ t: 'bl', s: blState })); if (spTv) dc.send(JSON.stringify({ t: 'fx', m: { k: 'tv', on: true, by: me.name } })); peopleChanged(); } catch { /* closed */ } for (const o of spHosts) if (o !== h) { try { o.dc.send(JSON.stringify({ t: 'slot', n: o.slot, of: spHosts.length, other: label, on: slot })); } catch { /* closed */ } } });
  // tell the phone how the PC side is doing: which encoder, and whether the processor or the network holds it back
  h.stats = setInterval(async () => {
    if (!dc || dc.readyState !== 'open') return;
    try { const st = await pc.getStats(); let o = null, codec = ''; const cs = {}; st.forEach(r => { if (r.type === 'codec') cs[r.id] = r.mimeType; });
      st.forEach(r => { if (r.type === 'outbound-rtp' && r.kind === 'video') { o = r; codec = cs[r.codecId] || ''; } });
      if (o && pc.connectionState === 'connected') { h.still = (o.framesPerSecond || 0) < 1 ? (h.still || 0) + 1 : 0; if (h.still === 3 && Date.now() - (recapture.at || 0) > 20000) { recapture.at = Date.now(); recapture(h); } }
      if (o) dc.send(JSON.stringify({ t: 'st', codec: codec.replace('video/', ''), hw: o.powerEfficientEncoder, enc: o.encoderImplementation || '', lim: o.qualityLimitationReason || 'none', fps: Math.round(o.framesPerSecond || 0) }));
    } catch { /* closed */ }
  }, 2000);
  await setQuality(h, slot > 2 ? 'party' : remote ? 'balanced' : 'watch');
  pc.onicecandidate = e => { if (e.candidate) spSend(viewer, { ty: 'ice', sid, c: e.candidate.toJSON() }); };
  pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(pc.connectionState)) stopHost(true, h); };
  dc.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch { return; } hostMsg(m, h); };
  await pc.setLocalDescription(await pc.createOffer());
  spSend(viewer, { ty: 'offer', sid, sdp: pc.localDescription, win: info.win, game: playing ? playing.name : 'your desktop', ...(guest ? { guest: 1 } : {}) });
  if (slot > 2) toast(`👁 ${label} joined to watch.`);
  else if (spHosts.length > 1) toast(`🎮 ${label} joined as player 2. Their controller uses the arrow keys + Enter side of the keyboard.`, null, 7000);
  else if (guest) toast(guest.control ? `🔗 ${guest.name} is joining and can play. Ctrl+Shift+X takes control back, Ctrl+Alt+Shift+P sets what they can do.` : `🔗 ${guest.name} is joining to watch.`, null, 7000);
  else if (remote) { await hostCtl(h, true); toast('📱 Your phone is playing on this PC. Ctrl+Shift+X stops it.', null, 6000); }
  else toast(`🔴 ${viewer} is watching. Ctrl+Shift+X or the bar at the top stops it.`, null, 6000);
}
// the picture froze (some games stop the screen capture when they go full screen or the PC is busy): capture again
async function recapture(h) {
  try {
    const q = QUAL[h.qual] || QUAL.balanced, s = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: q.fps, max: 60 }, width: { max: q.w }, height: { max: q.h } }, audio: false });
    const nt = s.getVideoTracks()[0]; if (!nt || !spHosts.includes(h) || !spCap) { s.getTracks().forEach(t => t.stop()); return; }
    nt.contentHint = 'motion'; const old = spCap.getVideoTracks()[0];
    for (const x of spHosts) for (const sn of x.pc.getSenders()) if (sn.track && sn.track.kind === 'video') await sn.replaceTrack(nt);
    if (old) { spCap.removeTrack(old); old.stop(); } spCap.addTrack(nt); restartHostClips();
    for (const x of spHosts) { await setQuality(x, x.qual); x.still = 0; }
  } catch { /* try again next time it freezes */ }
}
// WebRTC starts sending at a few hundred kbps and climbs slowly, so the first seconds look like a blurry 270p.
// Asking it to start at 2.5 Mbps gives a sharp picture from the start (it still slows down if the connection can't keep up).
function fastStart(desc) {
  if (!desc || typeof desc.sdp !== 'string') return desc;
  let sdp = desc.sdp; const NL = sdp.includes('\r\n') ? '\r\n' : '\n';
  for (const [, pt] of sdp.matchAll(/a=rtpmap:(\d+) (?:VP8|VP9|H264|AV1)\/90000/g)) {
    const re = new RegExp(`a=fmtp:${pt} ([^\\r\\n]*)`), m = sdp.match(re);
    if (m) { if (!m[1].includes('x-google-start-bitrate')) sdp = sdp.replace(re, l => `${l};x-google-start-bitrate=2500`); }
    else sdp = sdp.replace(new RegExp(`(a=rtpmap:${pt} [^\\r\\n]*)`), `$1${NL}a=fmtp:${pt} x-google-start-bitrate=2500`);
  }
  return { type: desc.type, sdp };
}
// stream quality, picked on the phone: smaller pictures and fewer bits mean less lag on slow connections
const QUAL = { smooth: { w: 854, h: 480, br: 2_000_000, fps: 60 }, balanced: { w: 1280, h: 720, br: 4_500_000, fps: 60 }, sharp: { w: 1920, h: 1080, br: 9_000_000, fps: 60 }, watch: { w: 1280, h: 720, br: 3_500_000, fps: 30 }, party: { w: 854, h: 480, br: 1_200_000, fps: 30 } };
async function setQuality(h, name) { // everyone shares one capture: it's as good as the best anyone picked, and each stream is shrunk to its own size
  const vt = h.stream.getVideoTracks()[0]; if (!vt) return; h.qual = name;
  const all = (spHosts.includes(h) ? spHosts : [...spHosts, h]).map(x => QUAL[x.qual] || QUAL.balanced), top = { w: Math.max(...all.map(q => q.w)), h: Math.max(...all.map(q => q.h)), fps: Math.max(...all.map(q => q.fps)) };
  try { await vt.applyConstraints({ width: { max: top.w }, height: { max: top.h }, frameRate: { max: top.fps } }); } catch { /* keep what we have */ }
  const s = vt.getSettings();
  for (const x of spHosts.includes(h) ? spHosts : [...spHosts, h]) for (const sn of x.pc.getSenders()) {
    if (!sn.track || sn.track.kind !== 'video') continue; const q = QUAL[x.qual] || QUAL.balanced;
    const p = sn.getParameters(); if (!p.encodings || !p.encodings.length) p.encodings = [{}];
    Object.assign(p.encodings[0], { maxBitrate: q.br, maxFramerate: q.fps, scaleResolutionDownBy: s.width && s.width > q.w ? s.width / q.w : 1 });
    p.degradationPreference = 'maintain-framerate'; await sn.setParameters(p).catch(() => {});
  }
}
async function hostSignal(h, d) {
  if (d.ty === 'answer') { await h.pc.setRemoteDescription(fastStart(d.sdp)).catch(() => h.pc.setRemoteDescription(d.sdp)).catch(() => {}); spFlush(h.pc, h.q); }
  else if (d.ty === 'ice') spIce(h.pc, h.q, d.c);
  else if (d.ty === 'stop') stopHost(false, h);
}
const hostCtl = async (h, on) => { const ok = await api.shareControl(on || spHosts.some(x => x !== h && x.ctl), spHosts.some(x => x.guest && (x === h ? on : x.ctl))); h.ctl = on && ok; peopleChanged(); return ok; };
function hostMsg(m, h) {
  if (!h || !spHosts.includes(h)) return;
  if (m.t === 'in') { if (h.ctl || !spHosts.some(x => x.ctl) || h.remote) api.shareInput(m.l); }
  else if (m.t === 'clip') saveHostClip(h);
  else if (m.t === 'q' && QUAL[m.v] && !['watch', 'party'].includes(m.v) && h.slot < 3) setQuality(h, m.v);
  else if (m.t === 'fx') hostFx(m.m, h);
  else if (m.t === 'fxr') { clearTimeout(h.funT); if (m.s === 'off') ovNote(`${hostName(h)} has pranks switched off.`); }
  else if (m.t === 'ctlreq') {
    if (h.slot > 2) return h.dc.send(JSON.stringify({ t: 'ctlno', why: 'full' }));
    if (h.guest) { if (!h.guest.control) return h.dc.send(JSON.stringify({ t: 'ctlno', why: 'watch' })); hostCtl(h, true).then(ok => h.dc.send(JSON.stringify({ t: ok ? 'ctlok' : 'ctlno', why: 'os' }))); return; }
    if (h.remote) { hostCtl(h, true).then(ok => h.dc.send(JSON.stringify({ t: ok ? 'ctlok' : 'ctlno', why: 'os' }))); return; }
    if (h.asking) return;
    if (!h.dcWin && navigator.platform.indexOf('Win') !== 0) return h.dc.send(JSON.stringify({ t: 'ctlno', why: 'os' }));
    h.asking = true;
    askToast(`🎮 ${h.viewer} wants to play your game with their keyboard and mouse. They can also close it and use your other windows, like sitting at your PC. Ctrl+Shift+X takes control back any time.`, async () => { h.asking = false; if (!spHosts.includes(h)) return; const ok = await hostCtl(h, true); h.dc.send(JSON.stringify({ t: ok ? 'ctlok' : 'ctlno', why: 'os' })); }, () => { h.asking = false; if (spHosts.includes(h)) h.dc.send(JSON.stringify({ t: 'ctlno', why: 'denied' })); });
  } else if (m.t === 'ctlstop') { hostCtl(h, false); }
  else if (m.t === 'bye') stopHost(false, h);
}
function stopHost(tell, h = spHosts[0]) {
  if (!h || !spHosts.includes(h)) return; spHosts.splice(spHosts.indexOf(h), 1); clearInterval(h.stats); setTimeout(peopleChanged, 0);
  if (tell) { try { h.dc.send(JSON.stringify({ t: 'bye' })); } catch { /* closed */ } spSend(h.viewer, { ty: 'stop', sid: h.sid }); }
  setTimeout(() => { try { h.pc.close(); } catch { /* gone */ } }, 300);
  if (!spHosts.length) { spTv = false; if (!playing) stopHostClips(); if (spCap) spCap.getTracks().forEach(t => t.stop()); spCap = null; api.shareStop(); }
  else { if (h.ctl && !spHosts.some(x => x.ctl)) api.shareControl(false); if (api.multiShare) api.shareStart(playing ? playing.id : null, spHosts.map(x => x.label).join(' + ')); for (const o of spHosts) { try { o.dc.send(JSON.stringify({ t: 'slot', n: o.slot, of: spHosts.length })); } catch { /* closed */ } } }
  toast(`Stopped sharing with ${h.label.toLowerCase() === 'your phone' ? 'your phone' : h.label}.`);
}
function stopAllHosts(tell) { for (const h of [...spHosts]) stopHost(tell, h); }
api.on('share-revoked', () => { setTimeout(peopleChanged, 50); for (const h of [...spHosts]) { if (h.remote && !h.guest) { stopHost(true, h); continue; } h.ctl = false; try { h.dc.send(JSON.stringify({ t: 'ctloff' })); } catch { /* closed */ } } if (spHosts.length) toast('You took back control.'); });
api.on('share-end', () => stopAllHosts(true));

// 🎬 clips, like Medal: while you play, the launcher keeps the last 30 seconds of your game, picture AND sound, in memory.
// F8 (anywhere, even inside the game) or Ctrl+Shift+S here saves it to Videos › DB10 Clips. Nothing is saved until you press it.
let gameClip = null; // { cap, clipper }
async function startHostClips() {
  if (gameClip || clipsOff() || !clipMod.clipType() || api.web) return;
  gameClip = { cap: null, clipper: null };
  if (api.clipKey) await api.clipKey(true); // lets this capture through (and turns on F8)
  try {
    const cap = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 60, max: 60 }, width: { max: 1280 }, height: { max: 720 } }, audio: true });
    if (!gameClip) { cap.getTracks().forEach(t => t.stop()); return; }
    const vt = cap.getVideoTracks()[0]; if (vt) vt.contentHint = 'motion';
    gameClip.cap = cap; gameClip.clipper = clipMod.makeClipper(cap, 30);
  } catch { gameClip = null; if (api.clipKey && !spHosts.length) api.clipKey(false); }
}
function stopHostClips() { const g = gameClip; gameClip = null; if (!g) return; if (g.clipper) g.clipper.stop(); if (g.cap) g.cap.getTracks().forEach(t => t.stop()); if (api.clipKey) api.clipKey(false); }
function restartHostClips() { /* the clip recorder keeps its own capture */ }
const clipsOff = () => { try { return localStorage.getItem('db10-clips') === '0'; } catch { return false; } };
async function saveHostClip(h) {
  const hostClip = gameClip && gameClip.clipper;
  if (!hostClip) { if (h) try { h.dc.send(JSON.stringify({ t: 'clip', ok: false })); } catch { /* closed */ } return toast('Clips are off (or this PC can\'t record).'); }
  const b = await hostClip.save(); if (!b) return toast('🎬 Nothing to save yet: clips need a few seconds of play first.');
  const name = clipMod.clipName(playing ? playing.name : 'desktop', hostClip.ext);
  const where = api.saveClip ? await api.saveClip(name, new Uint8Array(await b.arrayBuffer())).catch(() => null) : null;
  if (!where) clipMod.downloadClip(b, name);
  if (api.markGame && playing) api.markGame(playing.id, 'clip').then(l => { if (l) { lib = l; syncXp(); } }); ovNote('🎬 Clip saved');
  if (h) try { h.dc.send(JSON.stringify({ t: 'clip', ok: true, by: h.label })); } catch { /* closed */ }
  const open = document.createElement('span'); open.style.cssText = 'display:inline-flex;gap:6px;margin-left:8px'; const o1 = document.createElement('button'); o1.className = 'btn dark small'; o1.textContent = '📁 Show'; o1.onclick = () => api.showClip && api.showClip(where); const gid0 = playing && playing.id, o2 = document.createElement('button'); o2.className = 'btn play small'; o2.textContent = '✂ Edit & share'; o2.onclick = () => { $('toast').hidden = true; openClip(b, name, gid0); }; open.append(o2, o1);
  toast(`🎬 Saved the last ${hostClip.seconds} seconds${h ? ` (${h.label} pressed clip)` : ''}${where ? ' to Videos › DB10 Clips' : ''}.`, where && api.showClip ? open : null, 7000);
}
addEventListener('keydown', e => { if (e.ctrlKey && e.shiftKey && e.code === 'KeyS' && gameClip) { e.preventDefault(); saveHostClip(null); } });
api.on('clip-key', () => { if (gameClip) saveHostClip(null); else toast('🎬 Clips start recording when you play a game.'); });
// ---- you watch ----
function watchFriend(name) {
  if (spView) return toast('You are already watching someone.'); if (!pool) return toast('Sign in first.');
  spView = { name, sid: Math.random().toString(36).slice(2, 10), q: [], held: new Set(), buf: [], dx: 0, dy: 0 };
  spSend(name, { ty: 'watch', sid: spView.sid }); openViewer();
  spView.wait = setTimeout(() => { if (spView && !spView.pc) { closeViewer(true); toast(`${name} didn't answer.`); } }, 45000);
}
function openViewer() {
  const v = spView, el = document.createElement('div'); el.className = 'sp-wrap'; el.id = 'sp';
  el.innerHTML = `<div class="sp-top"><b id="sp-who">👁 ${esc(v.name)}</b><span class="muted" id="sp-game"></span><span class="spacer"></span><span id="sp-st" class="muted">Asking ${esc(v.name)}…</span>
    <button class="btn dark small" id="sp-ctl" hidden>🎮 Ask to play</button><button class="btn dark small" id="sp-lock" hidden>🔒 Lock mouse</button>
    <select id="sp-map" title="What your controller presses" hidden>${Object.entries(PAD_MAPS).filter(([k]) => k !== 'p2').map(([k, m]) => `<option value="${k}">🎮 ${m.name}</option>`).join('')}</select>
    <label class="sp-vol" title="Their game's sound">🔊<input type="range" id="sp-vol" min="0" max="100" value="80"></label><button class="btn dark small" id="sp-draw" title="Draw on the game: it fades after 3 seconds" hidden>✏️</button><button class="btn dark small" id="sp-clip" title="Save the last 30 seconds as a video">🎬 Clip</button><button class="btn dark small" id="sp-fs">⛶</button><button class="btn small danger-btn" id="sp-x">✕ Stop</button></div>
    <div class="sp-box" id="sp-box"><video id="sp-v" autoplay playsinline></video></div>`;
  document.body.append(el);
  $('sp-x').onclick = () => closeViewer(true); $('sp-fs').onclick = () => { if (document.fullscreenElement) document.exitFullscreen(); else el.requestFullscreen().catch(() => {}); };
  if (!el.requestFullscreen) $('sp-fs').hidden = true; // iPhones have no full screen for this
  $('sp-ctl').onclick = () => { if (v.control) { v.control = false; releaseKeys(); dcSend({ t: 'ctlstop' }); ctlUi(); } else { dcSend({ t: 'ctlreq' }); $('sp-st').textContent = `Asked ${v.name} if you can play…`; } };
  $('sp-draw').onclick = () => togglePen();
  $('sp-lock').onclick = () => $('sp-v').requestPointerLock();
  const vid = $('sp-v'), box = $('sp-box');
  { // a finger held on the name for two seconds does what the shortcut does on a PC (admins only, and nothing shows it)
    const who = $('sp-who'); let t = 0, x = 0, y = 0; const off = () => { clearTimeout(t); t = 0; };
    who.onpointerdown = e => { if (e.pointerType !== 'touch') return; off(); x = e.clientX; y = e.clientY; t = setTimeout(() => { t = 0; if (spView === v) toggleFun(); }, 2000); };
    who.onpointermove = e => { if (t && Math.hypot(e.clientX - x, e.clientY - y) > 24) off(); };
    who.onpointerup = who.onpointercancel = off; who.oncontextmenu = e => e.preventDefault();
  }
  v.stage = makeStage(box, { me: () => (me ? me.name : ''), rect: () => pictureRect(vid, box), video: async () => vid, vol: () => (vid.muted ? 0 : vid.volume), avatar: avUrl, onPhoto: c => keepPhoto(c) });
  const vol = () => { try { return +(localStorage.getItem('db10-sp-vol') ?? 80); } catch { return 80; } };
  $('sp-vol').value = vol(); vid.volume = vol() / 100;
  $('sp-vol').oninput = e => { vid.volume = e.target.value / 100; vid.muted = false; try { localStorage.setItem('db10-sp-vol', e.target.value); } catch { /* fine */ } };
  $('sp-clip').onclick = async () => { if (!v.clip) return toast('Nothing to clip yet.'); const b = await v.clip.save(); if (!b) return toast('Nothing to clip yet.'); clipMod.downloadClip(b, clipMod.clipName(v.name, v.clip.ext)); toast(`🎬 Saved the last ${v.clip.seconds} seconds.`); };
  try { $('sp-map').value = localStorage.getItem('db10-sp-map') || 'general'; } catch { /* fine */ }
  $('sp-map').onchange = e => { try { localStorage.setItem('db10-sp-map', e.target.value); } catch { /* fine */ } };
  v.pads = []; v.slot = 1;
  v.padOn = e => { if (v.control) toast(`🎮 ${padName(e.gamepad.id)} connected: it plays ${v.name}'s game${v.slot === 2 ? ' as player 2' : ''}.`); ctlUi(); };
  addEventListener('gamepadconnected', v.padOn);
  vid.onmousemove = e => { if (!v.control) return; if (document.pointerLockElement === vid) { v.dx += e.movementX; v.dy += e.movementY; } else { const p = vidPoint(vid, e); if (p) v.abs = p; } };
  vid.onmousedown = e => { if (v.control) { e.preventDefault(); const p = vidPoint(vid, e); if (p && document.pointerLockElement !== vid) v.buf.push({ t: 'ma', ...p }); v.buf.push({ t: 'md', b: e.button }); } };
  vid.onmouseup = e => { if (v.control) v.buf.push({ t: 'mu', b: e.button }); };
  vid.oncontextmenu = e => e.preventDefault();
  vid.onwheel = e => { if (v.control) { e.preventDefault(); v.buf.push({ t: 'mw', y: e.deltaY }); } };
  v.keys = e => { if (!v.control || !document.getElementById('sp') || /^(INPUT|SELECT|TEXTAREA)$/.test((document.activeElement || {}).tagName) || (e.ctrlKey && e.altKey && e.shiftKey)) return; if (e.repeat) { e.preventDefault(); return; } e.preventDefault(); const t = e.type === 'keydown' ? 'kd' : 'ku'; if (t === 'kd') v.held.add(e.code); else v.held.delete(e.code); v.buf.push({ t, c: e.code }); };
  v.blur = () => { releaseKeys(); for (const p of v.pads) if (p) p.release(); };
  addEventListener('keydown', v.keys, true); addEventListener('keyup', v.keys, true); addEventListener('blur', v.blur);
  v.tick = setInterval(() => { // send input in small bundles, about 60 a second
    if (!v.control) { for (const p of v.pads) if (p) p.release(); if (!v.buf.length) return; }
    else { // controllers: player 1 uses the picked preset; player 2 (or a second controller here) the other side of the keyboard
      const gps = [...(navigator.getGamepads ? navigator.getGamepads() : [])].filter(Boolean);
      gps.forEach((gp, i) => { if (i > 1) return; const p = v.pads[i] || (v.pads[i] = makePad(x => v.buf.push(x))); p.tick(gp, PAD_MAPS[v.slot === 2 || i === 1 ? 'p2' : ($('sp-map') ? $('sp-map').value : 'general')]); });
    }
    if (v.dx || v.dy) { v.buf.push({ t: 'mr', x: v.dx, y: v.dy }); v.dx = v.dy = 0; }
    if (v.abs) { v.buf.unshift({ t: 'ma', ...v.abs }); v.abs = null; }
    if (!v.buf.length) return;
    const l = v.buf.splice(0); // movement alone goes on the fast channel; anything with clicks or keys keeps its order on the main one
    if (v.mv && v.mv.readyState === 'open' && l.every(x => x.t === 'mr' || x.t === 'ma')) { try { v.mv.send(JSON.stringify({ t: 'in', l })); return; } catch { /* use the main channel */ } }
    dcSend({ t: 'in', l });
  }, 16);
}
function vidPoint(vid, e) { // where on their screen you pointed (the picture is letterboxed to fit)
  if (!vid.videoWidth) return null; const b = $('sp-box').getBoundingClientRect(), r = pictureRect(vid, $('sp-box')), x = (e.clientX - b.left - r.x) / r.w, y = (e.clientY - b.top - r.y) / r.h;
  return x >= 0 && x <= 1 && y >= 0 && y <= 1 ? { x: +x.toFixed(4), y: +y.toFixed(4) } : null;
}
function releaseKeys() { const v = spView; if (!v || !v.held.size) return; v.buf.push(...[...v.held].map(c => ({ t: 'ku', c }))); v.held.clear(); }
function dcSend(m) { try { if (spView && spView.dc && spView.dc.readyState === 'open') spView.dc.send(JSON.stringify(m)); } catch { /* closed */ } }
function ctlUi() {
  const v = spView; if (!v || !$('sp-ctl')) return;
  $('sp-draw').hidden = !v.dc || !v.fx; $('sp-ctl').hidden = !v.dc || v.win === false || v.slot > 2; $('sp-ctl').textContent = v.control ? '✋ Stop playing' : '🎮 Ask to play'; $('sp-lock').hidden = !v.control;
  const pad = [...(navigator.getGamepads ? navigator.getGamepads() : [])].some(Boolean); $('sp-map').hidden = !v.control || !pad || v.slot === 2;
  $('sp-st').textContent = (v.of > 1 && v.slot < 3 ? `P${v.slot} · ` : '') + (v.control ? (v.slot === 2 ? 'You are player 2: your controller (or the arrow keys + Enter) is yours.' : 'You are playing. Lock the mouse to aim or look around; Esc unlocks it.') : `Watching ${v.name}`);
}
async function viewOffer(d) {
  const v = spView; if (v.pc) return; clearTimeout(v.wait); v.win = d.win;
  const pc = v.pc = new RTCPeerConnection({ iceServers: SP_ICE });
  pc.ontrack = e => { const vid = $('sp-v'); if (vid && vid.srcObject !== e.streams[0]) { vid.srcObject = e.streams[0]; vid.muted = false; } if (!v.clip && e.track.kind === 'video') setTimeout(() => { if (spView === v && !v.clip) v.clip = clipMod.makeClipper(e.streams[0], 30); }, 1500); };
  pc.ondatachannel = e => { if (e.channel.label === 'mv') { v.mv = e.channel; return; } v.dc = e.channel; v.dc.onopen = ctlUi; v.dc.onmessage = x => { let m; try { m = JSON.parse(x.data); } catch { return; }
    if (m.t === 'bl') { const why = { need: `🪟 ${v.name}'s game is in full screen, so your drawings and pop-ups can't show over it. Ask them to switch on "auto borderless" (right-click the DB10 icon by the clock).`, refused: `🪟 ${v.name}'s game won't switch to borderless by itself. It has to be picked in the game's video settings.`, done: `🪟 ${v.name}'s game is borderless now.` }; why.admin = why.refused; if (Object.hasOwn(why, m.s)) toast(why[m.s], null, 9000); }
    else if (m.t === 'ctlok') { v.control = true; toast(`🎮 You're playing ${v.name}'s game!`); }
    else if (m.t === 'ctlno') { v.control = false; toast(m.why === 'full' ? 'Two people are playing already, so you can only watch for now.' : m.why === 'os' ? 'Playing someone else\'s game works when they are on Windows.' : `${v.name} said no to playing.`); }
    else if (m.t === 'ctloff') { v.control = false; releaseKeys(); toast(`${v.name} took back control.`); }
    else if (m.t === 'bye') { closeViewer(false); toast(`${v.name} stopped sharing.`); return; }
    else if (m.t === 'slot') { const was = v.slot; v.slot = m.n || 1; v.of = m.of || 1; if (m.fx) { v.fx = true; ctlUi(); } if (m.other) toast(m.on > 2 ? `👁 ${m.other} is watching too.` : `🎮 ${m.other} joined ${v.name}'s game as player 2.`); if (was !== v.slot) for (const p of v.pads) if (p) p.release(); }
    else if (m.t === 'fx') { viewFx(m); return; }
    else if (m.t === 'fxr') { funAnswer(v.name, m.s); return; }
    ctlUi(); }; };
  pc.onicecandidate = e => { if (e.candidate) spSend(v.name, { ty: 'ice', sid: v.sid, c: e.candidate.toJSON() }); };
  pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') { closeViewer(true); toast(`Couldn't connect to ${v.name}. One of your networks may block direct connections.`); } };
  await pc.setRemoteDescription(d.sdp); await spFlush(pc, v.q);
  await pc.setLocalDescription(await pc.createAnswer());
  spSend(v.name, { ty: 'answer', sid: v.sid, sdp: pc.localDescription });
  if ($('sp-game')) $('sp-game').textContent = d.game ? `playing ${d.game}` : ''; if ($('sp-st')) $('sp-st').textContent = 'Connecting…';
}
function closeViewer(tell) {
  const v = spView; if (!v) return; spView = null;
  if (tell) { try { if (v.dc && v.dc.readyState === 'open') v.dc.send(JSON.stringify({ t: 'bye' })); } catch { /* closed */ } spSend(v.name, { ty: 'stop', sid: v.sid }); }
  if (v.fun) v.fun.destroy(); if (v.room) v.room.destroy(); if (v.stage) v.stage.destroy();
  clearTimeout(v.wait); clearInterval(v.tick); removeEventListener('gamepadconnected', v.padOn); if (v.clip) v.clip.stop(); removeEventListener('keydown', v.keys, true); removeEventListener('keyup', v.keys, true); removeEventListener('blur', v.blur);
  if (document.pointerLockElement) document.exitPointerLock(); if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  setTimeout(() => { try { if (v.pc) v.pc.close(); } catch { /* gone */ } }, 300); const el = $('sp'); if (el) el.remove();
}

/* ----- 🎉 fun: drawings, reactions, sounds, pranks, photo booth, watch party (ui/fx.js). It opens only with the secret shortcut
   Ctrl+Alt+Shift+F (on a phone: hold the name at the top), and nothing on screen says it's there. The PC being watched decides what
   gets through: its owner's friends and admins, never invited guests. Anyone can shut it off for themselves in the same secret window. ----- */
const admins = new Map(), AIMED = ['draw', 'ping', 'emo', 'snd', 'prank'];
async function adminOf(name) {
  const k = String(name || '').toLowerCase(); if (!k) return false; if (me && k === me.name.toLowerCase()) return !!me.admin;
  const c = admins.get(k); if (c && Date.now() - c.at < 300000) return c.v;
  const r = await api.apiGet({ op: 'profile', name }).catch(() => null), v = !!(r && r.profile && r.profile.admin && r.profile.name.toLowerCase() === k); if (r && !r.error) admins.set(k, { v, at: Date.now() }); return v;
}
// admins are left alone unless they say so, everyone else is fair game to their friends until they say no
const funOnMe = () => { let v = null; try { v = localStorage.getItem('db10-funme'); } catch { /* fine */ } return v === null ? !(me && me.admin) : v === '1'; };
function setFunMe(on) { // switching it off also ends whatever is on this screen right now
  try { localStorage.setItem('db10-funme', on ? '1' : '0'); } catch { /* fine */ }
  if (!on) { if (spHosts.length && api.ovSend) api.ovSend({ t: 'fx', m: { k: 'stop' } }); if (spView && spView.stage) spView.stage.apply({ k: 'stop' }); } ovState();
}
let funSeen = false; // the overlay's button only shows once you've opened it yourself
const safeFromFun = k => k !== 'draw' && AIMED.includes(k) && !!me && !funOnMe();
const avUrl = n => { const v = avatars[String(n || '').toLowerCase()]; return v ? `${STORE}api/account?op=avatar&name=${encodeURIComponent(n)}&v=${v}` : ''; };
const hostName = h => (h.remote && !h.guest ? `${me.name} 📱`.slice(0, 20) : h.label);
const spPeople = () => [{ n: me.name, r: 'host' }, ...spHosts.map(h => ({ n: hostName(h), r: h.ctl ? 'play' : 'watch' }))];
function fxSend(m, except) { const q = spCap && spCap.getAudioTracks().length ? 1 : 0; for (const h of spHosts) if (h !== except) { try { h.dc.send(JSON.stringify({ t: 'fx', m, q })); } catch { /* closed */ } } }
function peopleChanged() { if (!me || !spHosts.length) return; const m = { k: 'ppl', l: spPeople() }; fxSend(m); if (api.ovSend) api.ovSend({ t: 'fx', m }); ovState(); }
// something fun arrives from a viewer (h), or from this PC's own overlay (no h)
async function hostFx(raw, h) {
  const m = cleanFx(raw); if (!m || !me || m.k === 'ppl' || !spHosts.length) return;
  const lim = h ? h.lim || (h.lim = makeLimiter()) : hostFx.lim || (hostFx.lim = makeLimiter()); if (!lim(m.k)) return;
  const tell = s => { if (h && AIMED.includes(m.k)) try { h.dc.send(JSON.stringify({ t: 'fxr', s })); } catch { /* closed */ } }; // so they know why nothing happens
  if (m.k === 'say') { if (!spTv) return; } else if (h && (h.guest || !(h.remote || isFriend(h.viewer) || await adminOf(h.viewer)))) return tell('friend');
  tell(!h || h.remote || !safeFromFun(m.k) ? (!api.ovSend ? 'old' : blState && blState !== 'done' ? 'full' : 'ok') : 'off');
  if (!h && m.k === 'prank') for (const o of spHosts) if (!o.remote) { clearTimeout(o.funT); o.funT = setTimeout(() => ovNote(`${hostName(o)}'s DB10 is out of date, so they didn't see that. It updates by itself when nobody is using it.`, 7000), 4000); }
  m.by = h ? hostName(h) : me.name;
  if (m.k === 'say') { tvChat.push({ t: h ? `${m.by}: ${m.text}` : m.text, mine: !h }); tvChat.splice(0, tvChat.length - 60); if (ovTalk === 'Watch party') ovChat(ovTalk); }
  if (m.k === 'tv') { spTv = m.on; if (m.on) tvChat.length = 0; ovNote(m.on ? `🛋 Watch party! Chat from ${ovKey()}.` : 'The watch party is over.'); peopleChanged(); }
  fxSend(m, m.k === 'say' || m.k === 'tv' ? null : h);
  if (h && (h.remote || !safeFromFun(m.k)) && api.ovSend && m.k !== 'tv') api.ovSend({ t: 'fx', m });
  ovState();
}
function viewFx({ m: raw, q }) { // something fun arrives from the PC you're watching
  const v = spView, m = cleanFx(raw); if (!v || !m || !v.stage) return; v.lim = v.lim || makeLimiter(); if (m.k !== 'ppl' && !v.lim(m.k)) return;
  if (m.k === 'prank') dcSend({ t: 'fxr', s: safeFromFun(m.k) ? 'off' : 'ok' });
  if (safeFromFun(m.k)) return; // (who sent it was checked by the PC you're watching)
  if (m.k === 'ppl') { v.stage.apply(m); if (v.room) v.room.people(m.l); return; }
  if (m.k === 'tv') return setRoom(m.on);
  if (m.k === 'say' && v.room) return v.room.msg(m.by, m.text);
  v.stage.apply(m, !!q && !$('sp-v').muted);
}
function setRoom(on) {
  const v = spView; if (!v) return; if (v.fun) v.fun.setTv(on);
  if (on && !v.room) { v.room = makeRoom($('sp-box'), { me: me.name, avatar: avUrl, say: t => dcSend({ t: 'fx', m: { k: 'say', text: t } }) }); v.room.people(v.stage.people); toast('🛋 Watch party! Grab a seat and say hi in the chat.'); }
  else if (!on && v.room) { v.room.destroy(); v.room = null; }
}
// a PC with older screens drops it without a word, so no answer means it needs a restart
let funWait = 0, funTold = 0;
const funWhy = t => { if (Date.now() - funTold > 6000) { funTold = Date.now(); toast(t); } };
function funAsk(n) { if (!funWait) funWait = setTimeout(() => { funWait = 0; funWhy(`${n}'s DB10 is out of date, so it ignored that. It updates by itself when nobody is using it, or right away with "New update ready" at the top of DB10 on that PC.`); }, 4000); }
function funAnswer(n, s) {
  clearTimeout(funWait); funWait = 0; const bar = spView && spView.fun;
  if (s === 'ok') { if (bar && bar.arrived()) toast(`✅ It's on ${n}'s screen`); return; }
  if (s === 'full') return funWhy(`🪟 ${n} can't see it: their game is in full screen. It has to be borderless or in a window (they can switch on "auto borderless" by right-clicking DB10 next to the clock).`);
  funWhy(s === 'off' ? `${n} has this switched off (on that PC: Ctrl+Alt+Shift+F, then "Let friends use it on me").` : s === 'friend' ? `That only works between friends, and not from an invite link. Add ${n} as a friend first.` : `${n}'s launcher is too old for that. It needs 1.11 or newer.`);
}
function togglePen() { // the ✏️ button while you watch: just the pen, for everyone
  const v = spView; if (!me || !v || !v.dc || !v.fx) return; const off = () => { if (v.fun) { v.fun.destroy(); v.fun = null; } }; if (v.fun) return off();
  if (document.pointerLockElement) document.exitPointerLock();
  v.fun = makeFunBar($('sp-box'), { pen: off, stage: v.stage, rect: () => pictureRect($('sp-v'), $('sp-box')), send: m => { dcSend({ t: 'fx', m }); funAsk(v.name); } });
}
function toggleFun() {
  if (!me) return; funSeen = true;
  const v = spView;
  if (v && v.dc) {
    if (v.fun) { const pen = v.fun.pen; v.fun.destroy(); v.fun = null; if (!pen) return; }
    if (!v.fx) return toast(`${v.name}'s launcher is too old for the fun stuff. It needs 1.11 or newer.`);
    if (document.pointerLockElement) document.exitPointerLock();
    v.fun = makeFunBar($('sp-box'), { wait: true, onMe: { get: funOnMe, set: setFunMe }, stage: v.stage, rect: () => pictureRect($('sp-v'), $('sp-box')), tv: !!v.room, target: `on ${v.name}'s screen`, send: m => { dcSend({ t: 'fx', m }); if (AIMED.includes(m.k)) funAsk(v.name); } }); return;
  }
  if (spHosts.length && api.ovMode) { ovState(); if (ovUp) api.ovMode('fx'); else api.ovMode('open', 'fun'); return; }
  if (document.querySelector('.fun-modal')) return document.querySelector('.fun-modal').remove();
  const m = modal(`<h3 style="margin:0">🎉 Secret fun mode</h3><p style="margin:0">It works while a friend is watching you, or while you watch or play on a friend's PC. Press <kbd>Ctrl+Alt+Shift+F</kbd> then (on a phone, hold your friend's name at the top for 2 seconds, or the sound button on db10.fun/play): drawing, pings, reactions, sounds, pranks, the photo booth and the watch party.</p><p class="muted" style="margin:0">It's a secret: nothing in DB10 shows it's here. It only works between friends.</p>
    <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="fun-me" ${funOnMe() ? 'checked' : ''}> Let friends use it on me</label><div style="text-align:right"><button class="btn play small" id="fun-ok">Done</button></div>`); m.classList.add('fun-modal');
  m.querySelector('#fun-me').onchange = e => setFunMe(e.target.checked); m.querySelector('#fun-ok').onclick = () => m.remove();
}
async function keepPhoto(c, bytes) { // the photo booth's picture goes with your screenshots
  if (!api.saveShot) return; bytes = bytes || new Uint8Array(await (await new Promise(ok => c.toBlob(ok, 'image/png'))).arrayBuffer());
  const file = await api.saveShot('photo-booth', bytes).catch(() => null); if (!file) return;
  const b = document.createElement('button'); b.className = 'btn small'; b.textContent = 'Share'; b.onclick = async () => { $('toast').hidden = true; composing = {}; Object.assign(composing, await shrink(await api.shotData(file))); tab('community'); }; toast('📸 Photo booth picture saved with your screenshots', b, 8000);
}

/* ----- the in-game overlay (Shift+Tab): this window tells it what to show and does what you press there ----- */
let ovUp = false;
const ovKey = () => { const g = playing && catalog.games.find(x => x.id === playing.id); return g && g.steam ? 'Shift+F1' : 'Shift+Tab'; };
function ovState() {
  if (!(ovUp || spHosts.length) || !api.ovSend) return; const now = Date.now(), av = {}; for (const p of me ? spPeople() : []) av[p.n.toLowerCase()] = avUrl(p.n);
  api.ovSend({ t: 'state', me: me && me.name, onMe: funOnMe(), fun: !!me && (me.admin || funSeen), tv: spTv, av, playing: playing ? playing.name : '', party: party ? { members: party.members, muted: party.muted } : null,
    hosts: spHosts.map(h => ({ sid: h.sid, n: hostName(h), ctl: !!h.ctl })), asks: [...asks.values()].map(a => ({ id: a.id, msg: a.msg })),
    friends: [...(spTv ? [{ n: 'Watch party', live: true, game: '' }] : []), ...(me ? me.friends : []).map(n => { const p = presence.get(n.toLowerCase()), live = !!(p && now - p.at < 75000), g = live && p.game && catalog.games.find(x => x.id === p.game); return { n, live, game: g ? g.name : '', unread: (me.unread || {})[n] || 0 }; }).sort((a, b) => b.live - a.live)] });
}
setInterval(ovState, 3000);
const tvChat = [];
async function ovChat(name) {
  if (name === 'Watch party') return api.ovSend({ t: 'chat', name, l: tvChat });
  const r = await api.apiGet({ op: 'chat', with: name }).catch(() => null); if (!r || r.error || !me) return;
  api.ovSend({ t: 'chat', name, l: r.msgs.slice(-60).map(m => ({ t: m.t, mine: m.f.toLowerCase() === me.name.toLowerCase() })) });
  const k = Object.keys(me.unread || {}).find(x => x.toLowerCase() === name.toLowerCase()); if (k) { delete me.unread[k]; api.account('read', { name }); renderMe(); }
}
let ovTalk = null; setInterval(() => { if (ovUp && ovTalk) ovChat(ovTalk); }, 6000);
api.on('ov-msg', async m => {
  if (m.t === 'fun') return toggleFun();
  if (m.t === 'opened') { ovUp = true; return ovState(); } if (m.t === 'closed') { ovUp = false; ovTalk = null; return; }
  if (m.t === 'ready') { peopleChanged(); return; }
  if (m.t === 'fx') return hostFx(m.m, null);
  if (m.t === 'photo' && m.bytes) return keepPhoto(null, m.bytes);
  if (m.t !== 'cmd') return;
  const f = n => me && me.friends.find(x => x === n);
  if (m.c === 'clip') saveHostClip(null);
  else if (m.c === 'chat' && (f(m.a) || m.a === 'Watch party')) { ovTalk = m.a; ovChat(m.a); }
  else if (m.c === 'msg' && m.a && m.a.n === 'Watch party') { await hostFx({ k: 'say', text: m.a.t }, null); ovChat(m.a.n); }
  else if (m.c === 'msg' && m.a && f(m.a.n)) { const r = await api.account('msg', { name: m.a.n, text: String(m.a.t).slice(0, 1000) }); if (r.error) ovNote(r.error); else { pingFriend(m.a.n); ovChat(m.a.n); } }
  else if (m.c === 'party' && f(m.a)) partyInvite(m.a);
  else if (m.c === 'mute' && party) { party.muted = !party.muted; for (const t of party.mic.getAudioTracks()) t.enabled = !party.muted; partyBar(); }
  else if (m.c === 'funme') setFunMe(!!m.a);
  else if (m.c === 'leave') partyLeave();
  else if (m.c === 'stop') { const h = hostBySid(m.a); if (h) stopHost(true, h); }
  else if ((m.c === 'yes' || m.c === 'no') && asks.has(m.a)) asks.get(m.a)[m.c]();
  ovState();
});

/* ----- ⭐ level: DB10's own achievements, the same for every game (yours too), and the points they give your profile ----- */
const GACH = [['start', '🎬', 'First launch', 'Play it once', e => e.playSeconds > 0 || e.sessions > 0], ['h1', '⏱️', 'One hour in', 'Play for 1 hour', e => e.playSeconds >= 3600], ['h10', '🔥', 'Hooked', 'Play for 10 hours', e => e.playSeconds >= 36000], ['h50', '💎', 'Expert', 'Play for 50 hours', e => e.playSeconds >= 180000], ['h100', '👑', 'Legend', 'Play for 100 hours', e => e.playSeconds >= 360000],
  ['s10', '🔁', 'Regular', 'Play 10 times', e => e.sessions >= 10], ['week', '📅', 'Seven days', 'Play on 7 different days', e => (e.days || []).length >= 7], ['long', '🏃', 'Marathon', 'Play 3 hours in one go', e => e.longest >= 10800], ['clip', '🎬', 'Highlight reel', 'Save a clip (F8)', e => !!e.clip], ['owl', '🦉', 'Night owl', 'Play between midnight and 4', e => !!e.owl]];
const fnv = t => { let a = 0x811c9dc5, b = 0x1b873593; for (const c of t) { a = Math.imul(a ^ c.codePointAt(0), 0x01000193); b = Math.imul(b ^ c.codePointAt(0), 0x85ebca6b) ^ (b >>> 13); } return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0'); };
const gid = g => (g.mine && !g.steam ? 'x-' + fnv(g.name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')) : g.id); // your own games have the same id on every PC
const gotGach = g => { const e = entry(g.id), had = (me && me.ga && me.ga[gid(g)]) || []; return GACH.filter(a => had.includes(a[0]) || a[4]({ playSeconds: 0, sessions: 0, longest: 0, ...e })).map(a => a[0]); };
let xpBusy = false;
async function syncXp() {
  if (!me || !me.ga || api.web || xpBusy) return; const games = {};
  for (const g of catalog.games) { const e = entry(g.id); if (!e.playSeconds && !e.sessions) continue; games[gid(g)] = { m: Math.round((e.playSeconds || 0) / 60), ids: gotGach(g) }; }
  const sig = me.name + JSON.stringify(games); try { if (localStorage.getItem('db10-xpsig') === sig) return; } catch { /* fine */ }
  xpBusy = true; const r = await api.account('gsync', { games }).catch(() => null); xpBusy = false; if (!r || r.error) return;
  me = r.me; try { localStorage.setItem('db10-xpsig', sig); } catch { /* fine */ }
  if (!r.first) for (const [k, ids] of Object.entries(r.added)) { const g = catalog.games.find(x => gid(x) === k); for (const id of ids) { const a = GACH.find(x => x[0] === id); if (a && g) { const t = `🏆 ${a[1]} ${a[2]} in ${g.name}`; toast(t, null, 6000); ovNote(t, 6000); } } }
  if (r.up && !r.first) setTimeout(() => { toast(`⭐ Level up! You are level ${r.up} now.`, null, 7000); ovNote(`⭐ Level ${r.up}!`, 7000); }, 1500);
  renderMe(); if (document.querySelector('#profile.on')) renderProfile();
}
setInterval(syncXp, 5 * 60e3);
const xpBar = () => { const l = me.lvl || 1, lo = 60 * (l - 1) ** 2, hi = 60 * l ** 2, x = me.xp || 0; return `<div class="xp"><b>⭐ Level ${l}</b><div><i style="width:${Math.round(100 * (x - lo) / (hi - lo))}%"></i></div><small>${(hi - x).toLocaleString()} XP to level ${l + 1}</small></div>`; };
function gachHtml(g) { const have = gotGach(g); return `<h5 style="margin:0 0 8px">DB10 achievements <span class="muted" style="font-weight:400">· ${have.length} of ${GACH.length} · 50 XP each</span></h5><div class="badges">${GACH.map(a => `<div class="badge-card ${have.includes(a[0]) ? '' : 'off'}"><div class="b">${a[1]}</div><b>${a[2]}</b><small>${a[3]}</small></div>`).join('')}</div>`; }

/* ----- ☁️ cloud saves for games from anywhere ----- */
async function renderFolder(g, box) {
  if (!api.saveFolder || !g.external) return; box.innerHTML = '<h5 style="margin:18px 0 6px">☁️ Cloud saves</h5><p class="muted">Loading…</p>';
  if (!me) { box.lastChild.textContent = 'Sign in on the FRIENDS tab to keep this game\'s saves in the cloud.'; return; }
  const draw = r => {
    if (!box.isConnected) return; const c = r.cloud, used = r.used != null ? ` · ${(r.used / 1e6).toFixed(1)} of 20 MB used` : '';
    box.innerHTML = `<h5 style="margin:18px 0 6px">☁️ Cloud saves <span class="muted" style="font-weight:400">${used}</span></h5><p class="muted" style="margin:0 0 8px">${r.dir ? `Folder: ${esc(r.dir)}<br>${c ? `In the cloud: ${timeAgo(c.at)} from ${esc(c.pc || 'a PC')} · ${(c.size / 1e6).toFixed(2)} MB` : 'Nothing in the cloud yet.'}<br>DB10 saves it after you play and loads newer progress from your other PC before you play.${g.steam ? ' Many Steam games already have Steam Cloud: then you don\'t need this.' : ''}` : `Show DB10 where ${esc(g.name)} keeps its saves, and your progress follows you to other PCs.${c ? ` There is a cloud save from ${esc(c.pc || 'another PC')}, ${timeAgo(c.at)}.` : ''}`}</p><div class="fs-btns" style="display:flex;gap:8px;flex-wrap:wrap"></div><p class="err"></p>`;
    const w = box.querySelector('.fs-btns'), add = (t, op, arg, cls = 'dark') => { const b = document.createElement('button'); b.className = `btn ${cls} small`; b.textContent = t; b.onclick = async () => { if (op === 'off' && arg && !confirm(`Delete the cloud save of ${g.name}? The saves on this PC stay.`)) return; b.disabled = true; const x = await api.saveFolder(g.id, op, arg); if (x.ok) toast(`☁️ ${g.name} saved to the cloud`); else if (x.restored) toast(`☁️ Loaded your cloud save for ${g.name}`); else if (x.same) toast('☁️ Everything is up to date'); lib = await api.library(); const n = await api.saveFolder(g.id, 'info'); draw({ ...n, error: x.error }); }; w.append(b); };
    if (r.dir) { add('↻ Sync now', 'sync', null, 'install'); add('Change folder…', 'pick'); add('Backups', 'backups'); add('Turn off', 'off'); if (c) add('Delete cloud save', 'off', true); }
    else { for (const d of r.suggest || []) add('✔ ' + (d.length > 60 ? '…' + d.slice(-58) : d), 'use', d, 'install'); add('📁 Pick the folder…', 'pick'); }
    if (r.error) box.querySelector('.err').textContent = r.error;
  };
  draw(await api.saveFolder(g.id, 'info'));
}

/* ----- ✂ clips: edit and share ----- */
function openClip(blob, name, gameId) {
  const g = catalog.games.find(x => x.id === gameId), shopGame = g && !g.mine ? g.id : '';
  editClip({ blob, name, modal, esc, toast, canShare: !!me, mod: clipMod,
    save: async (b, ext) => { const n = name.replace(/\.\w+$/, '') + ` edit ${Date.now() % 100000}.${ext}`, f = api.saveClip ? await api.saveClip(n, new Uint8Array(await b.arrayBuffer())) : null; if (!f) clipMod.downloadClip(b, n); toast('🎬 Saved the edited clip next to the original'); if (document.querySelector('#library.on') && subtab === 'media') renderGame(); },
    share: async (b, info, step) => {
      const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8), bytes = new Uint8Array(await b.arrayBuffer()), P = 1_100_000, n = Math.ceil(bytes.length / P); let r = null;
      for (let i = 0; i < n; i++) { step(i / n); const part = bytes.subarray(i * P, (i + 1) * P); let bin = ''; for (let k = 0; k < part.length; k += 32768) bin += String.fromCharCode(...part.subarray(k, k + 32768)); r = await api.account('clipput', { id, n, i, type: b.type.split(';')[0], data: btoa(bin), ...(i === n - 1 ? { ...info, game: shopGame } : {}) }); if (r.error) throw new Error(r.error); }
      return { id, url: `https://db10.fun/clip/?id=${id}`, post: async text => { const x = await api.account('post', { text, game: shopGame, clip: id }); if (x.error) throw new Error(x.error); try { localStorage.setItem('db10-posted', '1'); } catch { /* fine */ } } };
    } });
}
async function playClip(btn) { // in the community feed
  btn.disabled = true; btn.classList.add('loading');
  try { const r = await fetch(`${STORE}api/account?op=clipdata&id=${btn.dataset.clip}`); if (!r.ok) throw 0; const v = document.createElement('video'); v.controls = v.autoplay = v.loop = true; v.className = 'pic'; v.src = URL.createObjectURL(await r.blob()); v.volume = 0.6; btn.replaceWith(v); } catch { btn.disabled = false; btn.classList.remove('loading'); toast('This clip is gone: only the newest clips are kept.'); }
}

/* ----- start ----- */
(async () => {
  [catalog, lib] = await Promise.all([api.catalog(), api.library()]);
  $('ver').textContent = `DB10 Launcher ${await api.version()}`;
  applyTheme(); await loadAvatars().catch(() => {});
  renderStore();
  if (api.uiReady) api.uiReady(); // tells the launcher these screens started fine
  if (await api.hasToken()) { const r = await api.account('me'); if (r && r.me) { me = r.me; startPresence(); setTimeout(syncXp, 5000); } }
  try { const t = sessionStorage.getItem('db10-back'); sessionStorage.removeItem('db10-back'); if (t && document.querySelector(`nav [data-tab="${t}"]:not([hidden])`)) tab(t); } catch { /* fine */ }
  renderMe(); track('open', { v: await api.version(), os: api.web ? 'web' : navigator.platform });
  // wishlisted games that came out since last time
  const out = wishlist().map(id => catalog.games.find(g => g.id === id)).filter(g => g && !g.comingSoon);
  for (const g of out) { const b = document.createElement('button'); b.className = 'btn install small'; b.textContent = 'Take a look'; b.onclick = () => { $('toast').hidden = true; openStorePage(g.id); }; toast(`🎉 ${g.name} from your wishlist is out now!`, b, 15000); }
  if (out.length) setWishlist(wishlist().filter(id => !out.some(g => g.id === id)));
  renderChallenge(); if (me) loadActivity(true);
  $('submit-go').onclick = openSubmit;
  if (me && unreadTotal()) toast(`💬 You have ${unreadTotal()} unread message${unreadTotal() > 1 ? 's' : ''}. See the FRIENDS tab.`);
})();

// 📱 phone play: the link, and keeping the PC awake so the phone can always reach it
const awakeOn = () => { try { return localStorage.getItem('db10-awake') !== '0'; } catch { return true; } };
if (api.keepAwake) api.keepAwake(awakeOn());
document.getElementById('phone-btn').onclick = () => {
  const wrap = document.createElement('div'); wrap.className = 'invite-toast';
  const t = document.createElement('button'); t.className = 'btn small'; const lab = () => (t.textContent = awakeOn() ? '☕ Keep PC awake: ON' : '💤 Keep PC awake: OFF'); lab();
  t.onclick = () => { try { localStorage.setItem('db10-awake', awakeOn() ? '0' : '1'); } catch {} if (api.keepAwake) api.keepAwake(awakeOn()); lab(); };
  const x = document.createElement('button'); x.className = 'btn small'; x.textContent = 'Close'; x.onclick = () => wrap.remove();
  const inv = document.createElement('button'); inv.className = 'btn play small'; inv.textContent = '🔗 Copy invite link';
  inv.onclick = () => { if (!me) return toast('Sign in first.'); const url = makeInvite(); navigator.clipboard.writeText(url).catch(() => {}); toast(`🔗 Invite link copied (works for 2 hours): ${url}  You'll be asked before anyone joins. Ctrl+Alt+Shift+P sets what they can do.`, null, 12000); };
  wrap.append(inv, t, x); toast('📱 On your phone, open db10.fun/play and sign in with this account. Keep this launcher open.', wrap, 30000);
};

/* ----- 🎙 voice party: talk with friends while you play. Peer to peer like remote play, so voices never pass a server.
   Everyone connects to everyone (fine for a handful of people). Invites come only from friends. ----- */
let party = null; // { id, members: [names], left: Set, peers: Map(lower name -> { pc, q, audio }), mic, muted }
const isFriend = n => me && me.friends.some(f => f.toLowerCase() === String(n).toLowerCase());
const PARTY_MAX = 6;
async function partyMic() {
  return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
}
async function partyInvite(friend) {
  if (!pool || !me) return toast('Sign in first.');
  if (!party) {
    let mic; try { mic = await partyMic(); } catch { return toast("🎙 Couldn't use your microphone. Check one is plugged in and allowed."); }
    party = { id: Math.random().toString(36).slice(2, 10), members: [me.name], left: new Set(), peers: new Map(), mic, muted: false, invited: new Set() };
    partyBar();
  }
  if (party.members.length >= PARTY_MAX) return toast(`Parties hold up to ${PARTY_MAX} people.`);
  party.invited.add(friend.toLowerCase());
  spSend(friend, { ty: 'pty-inv', pid: party.id, members: party.members });
  toast(`🎙 Invited ${friend} to your voice party.`);
}
function partySignal(d, from) {
  const lf = from.toLowerCase();
  if (d.ty === 'pty-inv') {
    if (!isFriend(from)) return;
    if (party && party.id === d.pid) return;
    askToast(`🎙 ${from} invites you to a voice party${party ? ' (you will leave your current one)' : ''}.`, async () => {
      let mic; try { mic = await partyMic(); } catch { return toast("🎙 Couldn't use your microphone. Check one is plugged in and allowed."); }
      if (party) partyLeave(true);
      party = { id: d.pid, members: [...new Set([...(d.members || []).map(String), from, me.name])].slice(0, PARTY_MAX), left: new Set(), peers: new Map(), mic, muted: false, invited: new Set() };
      spSend(from, { ty: 'pty-join', pid: d.pid }); partyBar();
    }, () => spSend(from, { ty: 'pty-no', pid: d.pid }), 30000);
    return;
  }
  if (!party || d.pid !== party.id) return;
  const known = party.members.some(m => m.toLowerCase() === lf);
  if (d.ty === 'pty-no') { if (party.invited.has(lf)) toast(`${from} can't talk right now.`); return; }
  if (d.ty === 'pty-join') { // someone I invited said yes: tell everyone who's in
    if (!party.invited.has(lf) || party.members.length >= PARTY_MAX) return;
    party.invited.delete(lf); party.left.delete(lf); if (!known) party.members.push(from);
    for (const m of party.members) if (m.toLowerCase() !== me.name.toLowerCase()) spSend(m, { ty: 'pty-mem', pid: party.id, members: party.members });
    toast(`🎙 ${from} joined the party.`); partyConnect(); partyBar(); return;
  }
  // the party id is only ever sent to the people in it, so knowing it means you're in (messages can arrive out of order)
  if (!known && d.ty !== 'pty-bye') { if (party.left.has(lf) || party.members.length >= PARTY_MAX) return; party.members.push(from); partyBar(); }
  if (d.ty === 'pty-mem') { for (const m of (d.members || []).map(String).slice(0, PARTY_MAX)) if (!party.left.has(m.toLowerCase()) && !party.members.some(x => x.toLowerCase() === m.toLowerCase())) party.members.push(m); partyConnect(); partyBar(); }
  else if (d.ty === 'pty-off') partyAnswer(from, d);
  else if (d.ty === 'pty-ans') { const p = party.peers.get(lf); if (p && p.pc.signalingState === 'have-local-offer') p.pc.setRemoteDescription(d.sdp).then(() => spFlush(p.pc, p.q)).catch(() => {}); }
  else if (d.ty === 'pty-ice') { const p = party.peers.get(lf); if (p) spIce(p.pc, p.q, d.c); }
  else if (d.ty === 'pty-bye') { partyDrop(lf); party.left.add(lf); party.members = party.members.filter(m => m.toLowerCase() !== lf); toast(`🎙 ${from} left the party.`); partyBar(); }
}
function partyPeer(name) {
  const lf = name.toLowerCase(); let p = party.peers.get(lf); if (p) return p;
  const pc = new RTCPeerConnection({ iceServers: SP_ICE }); p = { pc, q: [], name, audio: new Audio() }; party.peers.set(lf, p);
  p.audio.autoplay = true;
  for (const t of party.mic.getAudioTracks()) pc.addTrack(t, party.mic);
  pc.ontrack = e => { p.audio.srcObject = e.streams[0]; p.audio.play().catch(() => {}); talkMeter(p, e.streams[0]); };
  pc.onicecandidate = e => { if (e.candidate && party) spSend(name, { ty: 'pty-ice', pid: party.id, c: e.candidate.toJSON() }); };
  pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed' && party) { partyDrop(lf); toast(`🎙 Couldn't reach ${name} directly (their network blocks it).`); } partyBar(); };
  return p;
}
async function partyConnect() { // the name that sorts first calls the other, so each pair connects once
  if (!party) return;
  for (const m of party.members) {
    const lf = m.toLowerCase(); if (lf === me.name.toLowerCase() || party.peers.has(lf) || !(me.name.toLowerCase() < lf)) continue;
    const p = partyPeer(m); await p.pc.setLocalDescription(await p.pc.createOffer());
    spSend(m, { ty: 'pty-off', pid: party.id, sdp: p.pc.localDescription });
  }
}
async function partyAnswer(from, d) {
  const old = party.peers.get(from.toLowerCase()); if (old) partyDrop(from.toLowerCase());
  const p = partyPeer(from); await p.pc.setRemoteDescription(d.sdp).catch(() => {}); await spFlush(p.pc, p.q);
  await p.pc.setLocalDescription(await p.pc.createAnswer()); spSend(from, { ty: 'pty-ans', pid: party.id, sdp: p.pc.localDescription });
}
function partyDrop(lf) { const p = party && party.peers.get(lf); if (!p) return; party.peers.delete(lf); clearInterval(p.meter); try { p.pc.close(); } catch { /* gone */ } p.audio.srcObject = null; }
function partyLeave(quiet) {
  if (!party) return; const P = party;
  for (const m of P.members) if (m.toLowerCase() !== me.name.toLowerCase()) spSend(m, { ty: 'pty-bye', pid: P.id });
  for (const lf of [...P.peers.keys()]) partyDrop(lf);
  P.mic.getTracks().forEach(t => t.stop()); party = null; partyBar(); if (!quiet) toast('🎙 You left the party.');
}
let talkCtx = null;
function talkMeter(p, stream) { // who's talking lights up
  try { talkCtx = talkCtx || new AudioContext(); const an = talkCtx.createAnalyser(); an.fftSize = 512; talkCtx.createMediaStreamSource(stream).connect(an); const buf = new Uint8Array(an.fftSize);
    clearInterval(p.meter); p.meter = setInterval(() => { an.getByteTimeDomainData(buf); let x = 0; for (const v of buf) x = Math.max(x, Math.abs(v - 128)); const t = x > 14; if (t !== p.talk) { p.talk = t; const el = document.querySelector(`#party-bar [data-who="${CSS.escape(p.name.toLowerCase())}"]`); if (el) el.classList.toggle('talk', t); } }, 120);
  } catch { /* no meter */ }
}
function partyBar() {
  let bar = $('party-bar');
  if (!party) { if (bar) bar.remove(); return; }
  if (!bar) { bar = document.createElement('div'); bar.id = 'party-bar'; document.body.append(bar); }
  const others = party.members.filter(m => m.toLowerCase() !== me.name.toLowerCase());
  bar.innerHTML = `<b>🎙 Party</b><span class="who">${others.length ? others.map(m => { const p = party.peers.get(m.toLowerCase()), ok = p && p.pc.connectionState === 'connected'; return `<span data-who="${esc(m.toLowerCase())}" title="${ok ? 'connected' : 'connecting…'}">${ok ? '' : '⏳ '}${esc(m)}</span>`; }).join('') : '<span class="muted">Invite friends with 🎙 in FRIENDS</span>'}</span>
    <button class="btn dark small" id="pty-mute">${party.muted ? '🔇 Unmute' : '🎤 Mute'}</button><button class="btn small danger-btn" id="pty-leave">Leave</button>`;
  $('pty-mute').onclick = () => { party.muted = !party.muted; for (const t of party.mic.getAudioTracks()) t.enabled = !party.muted; partyBar(); };
  $('pty-leave').onclick = () => partyLeave();
}
addEventListener('beforeunload', () => { if (party) partyLeave(true); });
