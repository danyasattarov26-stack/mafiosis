/* DB10 Launcher UI: store, library, friends and downloads. Talks to main.js through window.db10 (preload.js). */
const $ = id => document.getElementById(id);
const api = window.db10;
const STORE = 'https://db10-games.vercel.app/';
let catalog = { games: [] }, lib = { games: {} }, me = null, playing = null, presence = new Map(), selected = null, dl = null;

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const img = p => (/^https?:/.test(p) ? p : p); // images ship with the launcher (ui/img); newer games load from the store
const imgUrl = p => `${p}`;
const entry = id => lib.games[id] || { installed: null, playSeconds: 0, lastPlayed: 0, mods: [] };
const hours = s => (s < 3600 ? `${Math.max(0, Math.round(s / 60))} minutes` : `${(s / 3600).toFixed(1)} hours`);
const ago = t => { if (!t) return 'Never'; const d = (Date.now() - t) / 864e5; return d < 1 ? 'Today' : d < 2 ? 'Yesterday' : `${Math.floor(d)} days ago`; };
const mb = b => `${(b / 1048576).toFixed(1)} MB`;
function toast(msg, node, ms = 3500) { const t = $('toast'); t.textContent = msg; if (node) t.append(node); t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, ms); }
function fallbackImg(el, path) { el.onerror = () => { el.onerror = null; el.src = STORE + path; }; el.src = imgUrl(path); }
function bgImg(el, path) { const i = new Image(); i.onload = () => { el.style.backgroundImage = `url("${path}")`; }; i.onerror = () => { el.style.backgroundImage = `url("${STORE}${path}")`; }; i.src = path; }

/* ----- tabs ----- */
function tab(name) {
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === name));
  document.querySelectorAll('.tab').forEach(s => s.classList.toggle('on', s.id === name));
  if (name === 'library') renderLibrary();
  if (name === 'friends') renderFriends();
  if (name === 'profile') renderProfile();
  if (name === 'community') renderCommunity();
}
document.querySelectorAll('nav button').forEach(b => { b.onclick = () => tab(b.dataset.tab); });
$('account-btn').onclick = () => tab('friends');

/* ----- store ----- */
let heroI = 0, heroTimer = 0, storeFilter = 'All';
$('store-sort').onchange = () => renderStore();
function renderHero() {
  const feat = catalog.games.filter(x => !x.comingSoon), g = feat[heroI % feat.length]; if (!g) return;
  const h = $('hero'); h.innerHTML = `<div class="shot"></div><div class="info"><h3>${esc(g.name)}</h3><p>${esc(g.description)}</p><div class="muted">${esc(g.tagline)}</div><div class="tags">${esc(g.genre).split(' · ').map(t => `<span class="tag">${t}</span>`).join('')}</div><div class="price">${esc(g.price || 'Free')}</div></div>`;
  bgImg(h.querySelector('.shot'), g.image);
  h.onclick = () => openStorePage(g.id);
  $('hero-dots').innerHTML = feat.map((_, i) => `<i class="${i === heroI % feat.length ? 'on' : ''}" data-i="${i}"></i>`).join('');
  $('hero-dots').querySelectorAll('i').forEach(d => { d.onclick = () => { heroI = +d.dataset.i; renderHero(); restartHero(); }; });
}
function restartHero() { clearInterval(heroTimer); heroTimer = setInterval(() => { heroI++; renderHero(); }, 7000); }
function renderStore() {
  renderHero(); restartHero();
  const genres = ['All', ...new Set(catalog.games.map(g => g.genre.split(' · ')[0]))];
  $('store-filters').innerHTML = genres.map(x => `<button class="${x === storeFilter ? 'on' : ''}">${esc(x)}</button>`).join('');
  $('store-filters').querySelectorAll('button').forEach(b => { b.onclick = () => { storeFilter = b.textContent; renderStore(); }; });
  const sort = $('store-sort').value, newest = g => (g.news && g.news[0] ? g.news[0].date : '');
  const list = catalog.games.filter(g => storeFilter === 'All' || g.genre.split(' · ')[0] === storeFilter).slice()
    .sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name) : sort === 'newest' ? newest(b).localeCompare(newest(a)) : sort === 'size' ? (a.size || 1e12) - (b.size || 1e12) : 0);
  $('store-grid').innerHTML = '';
  for (const g of list) {
    const c = document.createElement('div'); c.className = 'cap' + (g.comingSoon ? ' soon-cap' : '');
    c.innerHTML = `<div class="shot"></div><div class="meta"><img alt=""><b>${esc(g.name)}</b><small>${esc(g.genre)}</small>${g.comingSoon ? '<span class="soon">Coming soon</span>' : `<span class="price" style="margin:0">${esc(g.price || 'Free')}</span>`}</div>`;
    bgImg(c.querySelector('.shot'), g.image); fallbackImg(c.querySelector('img'), g.icon); c.onclick = () => openStorePage(g.id);
    $('store-grid').append(c);
  }
}
function actionButtons(g, big = true) {
  if (g.comingSoon) return '<button class="btn install" disabled>Coming soon</button>';
  const e = entry(g.id), busy = dl && dl.id === g.id, needsUpdate = e.installed && e.installed !== g.version;
  if (busy) return `<button class="btn install" disabled>${dl.phase === 'install' ? 'Installing…' : `Downloading ${dl.total ? Math.round(dl.done / dl.total * 100) : 0}%`}</button>`;
  if (!e.installed) return `<button class="btn install" data-act="install">Install</button><button class="btn dark" data-act="online">Play online</button>`;
  return `<button class="btn play" data-act="play">▶ Play</button>${needsUpdate ? '<button class="btn install" data-act="install" style="font-size:15px;padding:9px 18px">Update</button>' : ''}<button class="btn dark" data-act="online">Play online</button>`;
}
function wireActions(root, g) {
  root.querySelectorAll('[data-act]').forEach(b => {
    b.onclick = async () => {
      const a = b.dataset.act;
      if (a === 'install') { if (dl) return toast('Another download is running.'); dl = { id: g.id, phase: 'download', done: 0, total: g.size }; refresh(); const r = await api.install(g.id); if (r && r.error) toast(r.error); }
      if (a === 'play') api.launch(g.id, 'offline');
      if (a === 'online') api.launch(g.id, 'online');
      if (a === 'uninstall') { if (confirm(`Uninstall ${g.name}? Your progress is kept.`)) { lib = await api.uninstall(g.id); refresh(); } }
      if (a === 'folder') api.openFolder(g.id);
      if (a === 'browser') api.openExternal(g.url);
    };
  });
}
function openStorePage(id) {
  const g = catalog.games.find(x => x.id === id); if (!g) return;
  tab('store'); $('store-home').hidden = true; const p = $('store-page'); p.hidden = false;
  p.innerHTML = `<button class="back" id="store-back">‹ All games</button>
    <h1 class="page-title">${esc(g.name)}</h1><div class="page-genre">${esc(g.genre)} · ${esc(g.tagline)}</div>
    <div class="page-top"><div class="shot"></div><div class="page-side"><img alt=""><p>${esc(g.description)}</p><div class="tags">${esc(g.genre).split(' · ').map(t => `<span class="tag">${t}</span>`).join(' ')}</div></div></div>
    <div class="buybox"><h4>Play ${esc(g.name)}</h4><span class="price" style="margin:0">${esc(g.price || 'Free')}</span><span class="acts"></span></div>
    <div class="cols"><div class="box"><h5>About this game</h5><ul>${g.features.map(f => `<li>${esc(f)}</li>`).join('')}</ul></div>
    <div class="box"><h5>What's new</h5>${(g.news || []).map(n => `<div class="news-item"><small>${esc(n.date)}</small>${esc(n.text)}</div>`).join('')}${g.comingSoon ? '<p class="muted" style="margin-top:10px">Not out yet. Check back soon!</p>' : `<p class="muted" style="margin-top:10px">Download: ${mb(g.size)} · Version ${esc(g.version)}</p>`}</div></div>${g.comingSoon ? '' : '<div class="box" style="margin-top:16px" id="reviews"><h5>Player reviews</h5><p class="muted">Loading…</p></div>'}`;
  bgImg(p.querySelector('.shot'), g.image); fallbackImg(p.querySelector('.page-side img'), g.image);
  const acts = p.querySelector('.acts'); acts.innerHTML = actionButtons(g); acts.style.display = 'flex'; acts.style.gap = '8px'; wireActions(acts, g);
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
  const games = catalog.games.filter(g => !g.comingSoon && (!q || g.name.toLowerCase().includes(q))).sort((a, b) => (entry(b.id).installed ? 1 : 0) - (entry(a.id).installed ? 1 : 0) || a.name.localeCompare(b.name));
  $('lib-count').textContent = `(${games.length})`;
  $('lib-home').classList.toggle('on', !selected);
  for (const g of games) {
    const li = document.createElement('li'); li.className = `${entry(g.id).installed ? 'installed' : ''} ${selected === g.id ? 'on' : ''}`;
    li.innerHTML = `<img alt=""><span>${esc(g.name)}</span>${playing && playing.id === g.id ? '<span class="run">Running</span>' : ''}`;
    fallbackImg(li.querySelector('img'), g.icon);
    li.onclick = () => { selected = g.id; renderLibrary(); };
    li.ondblclick = () => api.launch(g.id, entry(g.id).installed ? 'offline' : 'online');
    list.append(li);
  }
  renderGame();
}
$('lib-search').oninput = renderLibrary;
let subtab = 'news';
$('lib-home').onclick = () => { selected = null; renderLibrary(); };
function renderHome() {
  const v = $('game-view'), all = catalog.games.filter(g => !g.comingSoon);
  const recent = all.filter(g => entry(g.id).lastPlayed).sort((a, b) => entry(b.id).lastPlayed - entry(a.id).lastPlayed).slice(0, 8);
  const tile = g => `<div class="tile" data-id="${g.id}"><div class="shot" data-img="${esc(g.image)}"></div><div class="t">${esc(g.name)}<small>${entry(g.id).lastPlayed ? ago(entry(g.id).lastPlayed) + ' · ' + hours(entry(g.id).playSeconds || 0) : entry(g.id).installed ? 'Installed' : 'Not installed'}</small></div></div>`;
  v.innerHTML = `<div class="home"><h3>RECENTLY PLAYED</h3>${recent.length ? `<div class="row">${recent.map(tile).join('')}</div>` : '<p class="muted">Nothing yet. Pick a game and press Play!</p>'}<h3>ALL GAMES (${all.length})</h3><div class="row" style="flex-wrap:wrap">${all.map(tile).join('')}</div></div>`;
  v.querySelectorAll('.tile').forEach(t => { bgImg(t.querySelector('.shot'), t.querySelector('.shot').dataset.img); t.onclick = () => { selected = t.dataset.id; renderLibrary(); }; t.ondblclick = () => api.launch(t.dataset.id, entry(t.dataset.id).installed ? 'offline' : 'online'); });
}
function renderGame() {
  const g = catalog.games.find(x => x.id === selected), v = $('game-view'); if (!g) { renderHome(); return; }
  const e = entry(g.id);
  v.innerHTML = `<div class="game-hero"><h1>${esc(g.name)}</h1></div>
    <div class="actionbar"><span class="acts" style="display:flex;gap:8px"></span>
      <div class="stat">Last played<b>${ago(e.lastPlayed)}</b></div><div class="stat">Play time<b>${hours(e.playSeconds || 0)}</b></div>
      <div class="stat">${e.installed ? 'Installed' : 'Size'}<b>${e.installed ? 'Version ' + esc(e.installed) : mb(g.size)}</b></div></div>
    <div class="subtabs"><button data-st="news">What's new</button>${g.mods ? `<button data-st="mods">Mods (${g.mods.list.length})</button>` : ''}<button data-st="controls">Controls</button><button data-st="manage">Manage</button></div>
    <div class="subpane" id="subpane"></div>`;
  bgImg(v.querySelector('.game-hero'), g.image);
  const acts = v.querySelector('.acts'); acts.innerHTML = actionButtons(g); wireActions(acts, g);
  if (subtab === 'mods' && !g.mods) subtab = 'news';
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
  if (subtab === 'controls') pane.innerHTML = `<div class="keys"><kbd>F11</kbd><span>Fullscreen</span><kbd>F5</kbd><span>Reload the game</span><kbd>F12</kbd><span>Screenshot (share it in Community)</span><kbd>Ctrl + / −</kbd><span>Zoom in / out (Ctrl 0 resets)</span>${(g.keys || []).map(k => `<kbd>${esc(k.key)}</kbd><span>${esc(k.label)}</span>`).join('')}</div><p class="muted">The game's own controls are shown inside the game.</p>`;
  if (subtab === 'manage') {
    pane.innerHTML = `<div style="display:flex;gap:8px;flex-wrap:wrap">${e.installed ? '<button class="btn dark" data-act="folder">Open install folder</button><button class="btn dark" data-act="uninstall">Uninstall</button>' : ''}<button class="btn dark" data-act="browser">Open in your browser</button></div><p class="muted">Installed games are kept in the launcher's folder. Saves made in the installed and the online version are separate.</p>`;
    wireActions(pane, g);
  }
}

/* ----- friends + accounts ----- */
function renderMe() {
  $('me-name').textContent = me ? me.name : 'Sign in';
  $('me-avatar').textContent = me ? me.name[0].toUpperCase() : '?';
  const n = me ? me.incoming.length : 0; $('req-badge').hidden = !n; $('req-badge').textContent = n;
}
function friendRow(name, extra = '') {
  const p = presence.get(name.toLowerCase()), live = p && Date.now() - p.at < 75000, game = live && p.game && catalog.games.find(g => g.id === p.game);
  const cls = live ? (game ? 'ingame' : 'online') : '';
  return `<div class="friend ${cls}"><span class="avatar">${esc(name[0].toUpperCase())}</span><div class="who"><b>${esc(name)}</b><small>${live ? (game ? 'Playing ' + esc(game.name) : 'Online') : 'Offline'}</small></div>${extra}</div>`;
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
  v.innerHTML = `<div class="panel"><div style="display:flex;align-items:center;gap:14px"><span class="avatar" style="width:56px;height:56px;font-size:26px">${esc(me.name[0].toUpperCase())}</span><div style="flex:1"><h3 style="margin:0">${esc(me.name)}</h3><div class="muted">${playing ? 'Playing ' + esc(playing.name) : 'Online'} · ${me.friends.length} friends</div></div><button class="btn dark" id="f-out">Sign out</button></div></div>
    <div class="panel"><h3>Add a friend</h3><div class="addrow"><input id="f-add" maxlength="16" placeholder="Their account name"><button class="btn install" id="f-add-go" style="font-size:15px;padding:9px 20px">Send request</button></div><p class="err" id="f-err"></p></div>
    ${me.incoming.length ? `<div class="panel"><h3>Friend requests</h3>${me.incoming.map(n => friendRow(n, `<button class="btn play" style="font-size:13px;padding:5px 12px" data-acc="${esc(n)}">Accept</button><button class="btn dark" data-dec="${esc(n)}">Ignore</button>`)).join('')}</div>` : ''}
    <div class="panel"><h3>Friends <span class="muted" style="font-size:14px">${online.length} online</span></h3>${me.friends.length ? me.friends.slice().sort((a, b) => (online.includes(b) ? 1 : 0) - (online.includes(a) ? 1 : 0)).map(n => friendRow(n, `<button class="btn install" style="font-size:13px;padding:5px 12px" data-inv="${esc(n)}">Invite</button><button class="btn dark" data-rem="${esc(n)}">Remove</button>`)).join('') : '<p class="muted">No friends yet. Add someone by their account name.</p>'}</div>
    ${me.outgoing.length ? `<div class="panel"><h3>Sent requests</h3>${me.outgoing.map(n => friendRow(n, `<button class="btn dark" data-rem="${esc(n)}">Cancel</button>`)).join('')}</div>` : ''}`;
  const act = async (op, name) => { const r = await api.account(op, { name }); if (r.error) { const e = $('f-err'); if (e) e.textContent = r.error; else toast(r.error); return; } me = r.me; renderMe(); subscribePresence(); renderFriends(); };
  $('f-out').onclick = async () => { await api.account('logout'); me = null; renderMe(); renderFriends(); };
  $('f-add-go').onclick = () => { const n = $('f-add').value.trim(); if (n) act('add', n).then(() => toast(`Request sent to ${n}`)); };
  $('f-add').onkeydown = e => { if (e.key === 'Enter') $('f-add-go').click(); };
  v.querySelectorAll('[data-acc]').forEach(b => { b.onclick = () => act('accept', b.dataset.acc); });
  v.querySelectorAll('[data-dec]').forEach(b => { b.onclick = () => act('decline', b.dataset.dec); });
  v.querySelectorAll('[data-rem]').forEach(b => { b.onclick = () => act('remove', b.dataset.rem); });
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
    subscribePresence();
  } catch { /* presence is a bonus: the launcher works without it */ }
}
function beat() {
  if (!me || !pool) return;
  const ev = nostr.finalizeEvent({ kind: KIND, created_at: Math.floor(Date.now() / 1000), tags: [['t', 'db10p-' + me.name.toLowerCase()]], content: JSON.stringify({ n: me.name, g: playing ? playing.id : null }) }, sk);
  Promise.any(pool.publish(RELAYS, ev)).catch(() => {});
}
function sendInvite(friend, gameId) {
  if (!pool || !me) return toast('Invites need you to be signed in and online.');
  const ev = nostr.finalizeEvent({ kind: KIND, created_at: Math.floor(Date.now() / 1000), tags: [['t', 'db10i-' + friend.toLowerCase()]], content: JSON.stringify({ from: me.name, g: gameId, invite: 1 }) }, sk);
  Promise.any(pool.publish(RELAYS, ev)).then(() => toast(`Invite sent to ${friend}`)).catch(() => toast('Could not send the invite. Check your internet.'));
}
let inviteSub = null;
function subscribeInvites() {
  if (!pool || !me) return; if (inviteSub) try { inviteSub.close(); } catch { /* closed */ }
  inviteSub = pool.subscribeMany(RELAYS, [{ kinds: [KIND], '#t': ['db10i-' + me.name.toLowerCase()], since: Math.floor(Date.now() / 1000) - 60 }], {
    onevent(ev) { try { const d = JSON.parse(ev.content), g = catalog.games.find(x => x.id === d.g); if (!d.invite || !g || !me.friends.some(f => f.toLowerCase() === String(d.from).toLowerCase())) return;
      const join = document.createElement('button'); join.className = 'btn play'; join.style.fontSize = '14px'; join.style.padding = '6px 16px'; join.textContent = '▶ Join';
      join.onclick = () => { $('toast').hidden = true; api.launch(g.id, entry(g.id).installed ? 'offline' : 'online'); };
      const wrap = document.createElement('div'); wrap.className = 'invite-toast'; wrap.append(join); toast(`${d.from} invites you to play ${g.name}`, wrap, 30000); } catch { /* bad invite */ } },
  });
}
function subscribePresence() {
  subscribeInvites();
  if (!pool || !me) return;
  if (sub) try { sub.close(); } catch { /* already closed */ }
  const tags = me.friends.map(f => 'db10p-' + f.toLowerCase()); if (!tags.length) return;
  sub = pool.subscribeMany(RELAYS, [{ kinds: [KIND], '#t': tags, since: Math.floor(Date.now() / 1000) - 90 }], {
    onevent(ev) { try { const d = JSON.parse(ev.content), k = String(d.n || '').toLowerCase(); if (!me.friends.some(f => f.toLowerCase() === k)) return; const was = presence.get(k); presence.set(k, { at: Date.now(), game: d.g || null }); if (!was || Date.now() - was.at > 75000) { if (document.querySelector('#friends.on')) renderFriends(); } } catch { /* bad event */ } },
  });
}
setInterval(() => { if (document.querySelector('#friends.on') && me) renderFriends(); }, 30000);

/* ----- profile + badges (from this PC's library and your account) ----- */
const BADGES = [
  ['first', '🎮', 'First steps', 'Play any game', L => played(L) >= 1],
  ['explorer', '🧭', 'Explorer', 'Play 5 different games', L => played(L) >= 5],
  ['all', '🌍', 'Completionist', 'Play every DB10 game', L => played(L) >= catalog.games.filter(g => !g.comingSoon).length],
  ['collector', '📦', 'Collector', 'Install 5 games', L => Object.values(L.games).filter(e => e.installed).length >= 5],
  ['hour', '⏱️', 'Getting into it', 'Play for 1 hour in total', L => total(L) >= 3600],
  ['ten', '🔥', 'Dedicated', 'Play for 10 hours in total', L => total(L) >= 36000],
  ['hundred', '👑', 'Legend', 'Play for 100 hours in total', L => total(L) >= 360000],
  ['friend', '🤝', 'Friendly', 'Add a friend', () => !!(me && me.friends.length)],
  ['critic', '📝', 'Critic', 'Review a game', L => !!L.reviewed],
  ['modder', '🧩', 'Modder', 'Switch on a mod', L => Object.values(L.games).some(e => (e.mods || []).length)],
  ['cloud', '☁️', 'In the cloud', 'Sync a cloud save', L => Object.values(L.games).some(e => e.syncedAt)],
  ['shutter', '📸', 'Shutterbug', 'Share a post in Community', () => { try { return !!localStorage.getItem('db10-posted'); } catch { return false; } }],
];
const played = L => Object.values(L.games).filter(e => e.lastPlayed).length;
const total = L => Object.values(L.games).reduce((t, e) => t + (e.playSeconds || 0), 0);
function renderProfile() {
  const v = $('profile-view'), fav = catalog.games.filter(g => entry(g.id).playSeconds).sort((a, b) => entry(b.id).playSeconds - entry(a.id).playSeconds)[0];
  const got = BADGES.filter(b => b[4](lib));
  v.innerHTML = `<div class="panel"><div style="display:flex;align-items:center;gap:16px"><span class="avatar" style="width:72px;height:72px;font-size:34px">${esc(me ? me.name[0].toUpperCase() : '?')}</span><div><h3 style="margin:0;font-size:24px">${esc(me ? me.name : 'Player')}</h3><div class="muted">${me ? `${me.friends.length} friends` : 'Sign in on the FRIENDS tab to get a DB10 account.'}</div></div></div>
    <div class="stats"><div class="stat">Total play time<b>${hours(total(lib))}</b></div><div class="stat">Games played<b>${played(lib)} of ${catalog.games.filter(g => !g.comingSoon).length}</b></div><div class="stat">Favourite game<b>${fav ? esc(fav.name) : '—'}</b></div><div class="stat">Badges<b>${got.length} of ${BADGES.length}</b></div></div></div>
    <div class="panel"><h3>Badges</h3><div class="badges">${BADGES.map(b => `<div class="badge-card ${got.includes(b) ? '' : 'off'}"><div class="b">${b[1]}</div><b>${b[2]}</b><small>${b[3]}</small></div>`).join('')}</div></div>
    <div class="panel"><h3>Play time per game</h3>${catalog.games.filter(g => entry(g.id).playSeconds).sort((a, b) => entry(b.id).playSeconds - entry(a.id).playSeconds).map(g => `<div class="friend"><img src="${esc(g.icon)}" style="width:32px;height:32px;border-radius:4px" alt=""><div class="who"><b style="color:#fff">${esc(g.name)}</b><small>${hours(entry(g.id).playSeconds)} · last played ${ago(entry(g.id).lastPlayed).toLowerCase()}</small></div></div>`).join('') || '<p class="muted">Play something and it shows up here.</p>'}</div>`;
  checkNewBadges(got);
}
function checkNewBadges(got = BADGES.filter(b => b[4](lib))) {
  let seen; try { seen = JSON.parse(localStorage.getItem('db10-badges') || '[]'); } catch { seen = []; }
  const fresh = got.filter(b => !seen.includes(b[0]));
  if (fresh.length && seen.length + fresh.length > 0) { if (seen.length || fresh.length < got.length || got.length) toast(`🏅 Badge unlocked: ${fresh.map(b => b[2]).join(', ')}`); }
  try { localStorage.setItem('db10-badges', JSON.stringify(got.map(b => b[0]))); } catch { /* fine */ }
}

/* ----- community: screenshots and posts from DB10 players ----- */
const API_IMG = id => `${STORE}api/account?op=img&id=${id}`;
let feedGame = '', composing = null; // composing = { image, w, h } while writing a post
const gameName = id => (catalog.games.find(g => g.id === id) || {}).name || '';
function timeAgo(t) { const s = (Date.now() - t) / 1000; return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)}m ago` : s < 86400 ? `${Math.floor(s / 3600)}h ago` : `${Math.floor(s / 86400)}d ago`; }
function shrink(src, max = 1600) { // → a JPEG data: URL no wider/taller than max
  return new Promise((ok, no) => { const i = new Image(); i.onload = () => { const k = Math.min(1, max / Math.max(i.width, i.height)), c = document.createElement('canvas'); c.width = Math.round(i.width * k); c.height = Math.round(i.height * k); c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); ok({ image: c.toDataURL('image/jpeg', 0.86), w: c.width, h: c.height }); }; i.onerror = no; i.src = src; });
}
async function renderCommunity() {
  const v = $('community-view'), games = catalog.games.filter(g => !g.comingSoon);
  const opts = sel => `<option value="">All games</option>${games.map(g => `<option value="${g.id}" ${g.id === sel ? 'selected' : ''}>${esc(g.name)}</option>`).join('')}`;
  v.innerHTML = `<div class="comm-head"><div><h2>Community</h2><p class="muted">Screenshots, high scores and builds from DB10 players. Press <kbd>F12</kbd> in any game to take a screenshot.</p></div>
    <select id="feed-game">${opts(feedGame)}</select><button class="btn install small" id="share-btn">＋ Share</button></div>
    <div id="composer"></div><div class="feed" id="feed"><p class="muted">Loading…</p></div>`;
  $('feed-game').onchange = e => { feedGame = e.target.value; loadFeed(); };
  $('share-btn').onclick = () => openComposer();
  if (composing) openComposer();
  loadFeed();
}
async function openComposer() {
  const c = $('composer');
  if (!me) { c.innerHTML = `<div class="panel">Sign in on the FRIENDS tab to post. <button class="btn" id="go-signin">Sign in</button></div>`; $('go-signin').onclick = () => tab('friends'); return; }
  composing = composing || {};
  const shots = await api.shots(), games = catalog.games.filter(g => !g.comingSoon);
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
  const r = await api.apiGet(feedGame ? { op: 'feed', game: feedGame } : { op: 'feed' });
  if (!r || r.error) { f.innerHTML = `<p class="muted">${esc((r && r.error) || 'The community is unavailable right now.')}</p>`; return; }
  if (!r.posts.length) { f.innerHTML = `<div class="empty"><div class="big">📸</div><b>Nothing here yet</b><p class="muted">Be the first: press F12 in a game, then Share.</p></div>`; return; }
  f.innerHTML = r.posts.map(p => `<article class="post" data-id="${p.id}">${p.img ? `<img class="pic" loading="lazy" src="${API_IMG(p.id)}" ${p.w ? `style="aspect-ratio:${p.w}/${p.h}"` : ''} alt="">` : ''}
    <div class="pbody">${p.text ? `<p>${esc(p.text)}</p>` : ''}<div class="pmeta"><span class="avatar sm">${esc(p.name[0].toUpperCase())}</span><b>${esc(p.name)}</b>${p.game && gameName(p.game) ? `<span class="tag" data-g="${p.game}">${esc(gameName(p.game))}</span>` : ''}<small>${timeAgo(p.at)}</small><span class="spacer"></span>
    ${me && p.name.toLowerCase() === me.name.toLowerCase() ? '<button class="ico del" title="Delete">🗑</button>' : ''}<button class="ico like ${p.liked ? 'on' : ''}">♥ <span>${p.likes}</span></button></div></div></article>`).join('');
  f.querySelectorAll('.post').forEach(el => {
    const id = el.dataset.id, pic = el.querySelector('.pic');
    if (pic) pic.onclick = () => lightbox(pic.src);
    const t = el.querySelector('.tag'); if (t) t.onclick = () => { feedGame = t.dataset.g; $('feed-game').value = feedGame; loadFeed(); };
    el.querySelector('.like').onclick = async () => { if (!me) { toast('Sign in on the FRIENDS tab to like posts'); return; } try { const r2 = await api.account('like', { id }); el.querySelector('.like').classList.toggle('on', r2.post.liked); el.querySelector('.like span').textContent = r2.post.likes; } catch (e) { toast(e.message); } };
    const d = el.querySelector('.del'); if (d) d.onclick = async () => { if (!confirm('Delete this post?')) return; try { await api.account('delpost', { id }); el.remove(); } catch (e) { toast(e.message); } };
  });
}
function lightbox(src) { const l = document.createElement('div'); l.className = 'lightbox'; l.innerHTML = `<img src="${src}">`; l.onclick = () => l.remove(); document.body.append(l); }

/* ----- events from main.js ----- */
function refresh() {
  if (document.querySelector('#library.on')) renderGame();
  const p = $('store-page'); if (!p.hidden && p.dataset.id) openStorePage(p.dataset.id);
}
api.on('library', l => { lib = Object.assign(l, { reviewed: lib.reviewed || l.reviewed }); checkNewBadges(); refresh(); if (document.querySelector('#library.on')) renderLibrary(); });
api.on('progress', p => {
  const g = catalog.games.find(x => x.id === p.id);
  if (p.phase === 'done') { dl = null; $('dl-text').textContent = `${g.name} is ready to play`; $('dl-fill').style.width = '100%'; toast(`${g.name} installed. Have fun!`); setTimeout(() => { if (!dl) { $('dl-fill').style.width = '0'; $('dl-text').textContent = 'No downloads'; } }, 5000); }
  else if (p.phase === 'error') { dl = null; $('dl-text').textContent = `${g ? g.name : 'Download'} failed: ${p.error}`; $('dl-fill').style.width = '0'; }
  else { dl = p; const pct = p.total ? Math.round(p.done / p.total * 100) : 0; $('dl-text').textContent = p.phase === 'install' ? `Installing ${g.name}…` : `Downloading ${g.name} · ${pct}% · ${mb(p.done)} of ${mb(p.total)}`; $('dl-fill').style.width = pct + '%'; }
  refresh();
});
api.on('cloud', c => { const g = catalog.games.find(x => x.id === c.id); if (g) toast(c.restored ? `☁️ Loaded your cloud save for ${g.name}` : `☁️ ${g.name} progress saved to the cloud`); });
api.on('shot', s => { const b = document.createElement('button'); b.className = 'btn small'; b.textContent = 'Share'; b.onclick = async () => { $('toast').hidden = true; composing = { game: s.id }; Object.assign(composing, await shrink(await api.shotData(s.file))); tab('community'); }; toast(`📸 Screenshot saved (${gameName(s.id)})`, b, 6000); });
api.on('playing', p => { playing = p; beat(); if (document.querySelector('#library.on')) renderLibrary(); });
api.on('update', u => { const b = $('update-pill'); b.hidden = false; if (u.state === 'ready') { b.textContent = `Restart to update to ${u.version}`; b.onclick = () => api.restartToUpdate(); } else { b.textContent = `Downloading update ${u.version}…`; b.onclick = null; } });

/* ----- start ----- */
(async () => {
  [catalog, lib] = await Promise.all([api.catalog(), api.library()]);
  $('ver').textContent = `DB10 Launcher ${await api.version()}`;
  renderStore();
  if (await api.hasToken()) { const r = await api.account('me'); if (r && r.me) { me = r.me; startPresence(); } }
  renderMe();
})();
