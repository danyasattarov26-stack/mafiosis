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
function toast(msg) { const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 3500); }
function fallbackImg(el, path) { el.onerror = () => { el.onerror = null; el.src = STORE + path; }; el.src = imgUrl(path); }
function bgImg(el, path) { const i = new Image(); i.onload = () => { el.style.backgroundImage = `url("${path}")`; }; i.onerror = () => { el.style.backgroundImage = `url("${STORE}${path}")`; }; i.src = path; }

/* ----- tabs ----- */
function tab(name) {
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === name));
  document.querySelectorAll('.tab').forEach(s => s.classList.toggle('on', s.id === name));
  if (name === 'library') renderLibrary();
  if (name === 'friends') renderFriends();
}
document.querySelectorAll('nav button').forEach(b => { b.onclick = () => tab(b.dataset.tab); });
$('account-btn').onclick = () => tab('friends');

/* ----- store ----- */
let heroI = 0, heroTimer = 0;
function renderHero() {
  const g = catalog.games[heroI % catalog.games.length]; if (!g) return;
  const h = $('hero'); h.innerHTML = `<div class="shot"></div><div class="info"><h3>${esc(g.name)}</h3><p>${esc(g.description)}</p><div class="muted">${esc(g.tagline)}</div><div class="tags">${esc(g.genre).split(' · ').map(t => `<span class="tag">${t}</span>`).join('')}</div><div class="price">${esc(g.price || 'Free')}</div></div>`;
  bgImg(h.querySelector('.shot'), g.image);
  h.onclick = () => openStorePage(g.id);
  $('hero-dots').innerHTML = catalog.games.map((_, i) => `<i class="${i === heroI % catalog.games.length ? 'on' : ''}" data-i="${i}"></i>`).join('');
  $('hero-dots').querySelectorAll('i').forEach(d => { d.onclick = () => { heroI = +d.dataset.i; renderHero(); restartHero(); }; });
}
function restartHero() { clearInterval(heroTimer); heroTimer = setInterval(() => { heroI++; renderHero(); }, 7000); }
function renderStore() {
  renderHero(); restartHero();
  $('store-grid').innerHTML = '';
  for (const g of catalog.games) {
    const c = document.createElement('div'); c.className = 'cap';
    c.innerHTML = `<div class="shot"></div><div class="meta"><b>${esc(g.name)}</b><small>${esc(g.genre)}</small><span class="price" style="margin:0">${esc(g.price || 'Free')}</span></div>`;
    bgImg(c.querySelector('.shot'), g.image); c.onclick = () => openStorePage(g.id);
    $('store-grid').append(c);
  }
}
function actionButtons(g, big = true) {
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
    <div class="box"><h5>What's new</h5>${(g.news || []).map(n => `<div class="news-item"><small>${esc(n.date)}</small>${esc(n.text)}</div>`).join('')}<p class="muted" style="margin-top:10px">Download: ${mb(g.size)} · Version ${esc(g.version)}</p></div></div>`;
  bgImg(p.querySelector('.shot'), g.image); fallbackImg(p.querySelector('.page-side img'), g.image);
  const acts = p.querySelector('.acts'); acts.innerHTML = actionButtons(g); acts.style.display = 'flex'; acts.style.gap = '8px'; wireActions(acts, g);
  $('store-back').onclick = () => { p.hidden = true; $('store-home').hidden = false; };
  p.dataset.id = id;
}

/* ----- library ----- */
function renderLibrary() {
  const q = $('lib-search').value.trim().toLowerCase(), list = $('lib-list'); list.innerHTML = '';
  const games = catalog.games.filter(g => !q || g.name.toLowerCase().includes(q)).sort((a, b) => (entry(b.id).installed ? 1 : 0) - (entry(a.id).installed ? 1 : 0) || a.name.localeCompare(b.name));
  $('lib-count').textContent = `(${catalog.games.length})`;
  if (!selected && games[0]) selected = games[0].id;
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
function renderGame() {
  const g = catalog.games.find(x => x.id === selected), v = $('game-view'); if (!g) { v.innerHTML = ''; return; }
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
  if (subtab === 'controls') pane.innerHTML = `<div class="keys"><kbd>F11</kbd><span>Fullscreen</span><kbd>F5</kbd><span>Reload the game</span><kbd>Ctrl + / −</kbd><span>Zoom in / out (Ctrl 0 resets)</span>${(g.keys || []).map(k => `<kbd>${esc(k.key)}</kbd><span>${esc(k.label)}</span>`).join('')}</div><p class="muted">The game's own controls are shown inside the game.</p>`;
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
    <div class="panel"><h3>Friends <span class="muted" style="font-size:14px">${online.length} online</span></h3>${me.friends.length ? me.friends.slice().sort((a, b) => (online.includes(b) ? 1 : 0) - (online.includes(a) ? 1 : 0)).map(n => friendRow(n, `<button class="btn dark" data-rem="${esc(n)}">Remove</button>`)).join('') : '<p class="muted">No friends yet. Add someone by their account name.</p>'}</div>
    ${me.outgoing.length ? `<div class="panel"><h3>Sent requests</h3>${me.outgoing.map(n => friendRow(n, `<button class="btn dark" data-rem="${esc(n)}">Cancel</button>`)).join('')}</div>` : ''}`;
  const act = async (op, name) => { const r = await api.account(op, { name }); if (r.error) { const e = $('f-err'); if (e) e.textContent = r.error; else toast(r.error); return; } me = r.me; renderMe(); subscribePresence(); renderFriends(); };
  $('f-out').onclick = async () => { await api.account('logout'); me = null; renderMe(); renderFriends(); };
  $('f-add-go').onclick = () => { const n = $('f-add').value.trim(); if (n) act('add', n).then(() => toast(`Request sent to ${n}`)); };
  $('f-add').onkeydown = e => { if (e.key === 'Enter') $('f-add-go').click(); };
  v.querySelectorAll('[data-acc]').forEach(b => { b.onclick = () => act('accept', b.dataset.acc); });
  v.querySelectorAll('[data-dec]').forEach(b => { b.onclick = () => act('decline', b.dataset.dec); });
  v.querySelectorAll('[data-rem]').forEach(b => { b.onclick = () => act('remove', b.dataset.rem); });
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
function subscribePresence() {
  if (!pool || !me) return;
  if (sub) try { sub.close(); } catch { /* already closed */ }
  const tags = me.friends.map(f => 'db10p-' + f.toLowerCase()); if (!tags.length) return;
  sub = pool.subscribeMany(RELAYS, [{ kinds: [KIND], '#t': tags, since: Math.floor(Date.now() / 1000) - 90 }], {
    onevent(ev) { try { const d = JSON.parse(ev.content), k = String(d.n || '').toLowerCase(); if (!me.friends.some(f => f.toLowerCase() === k)) return; const was = presence.get(k); presence.set(k, { at: Date.now(), game: d.g || null }); if (!was || Date.now() - was.at > 75000) { if (document.querySelector('#friends.on')) renderFriends(); } } catch { /* bad event */ } },
  });
}
setInterval(() => { if (document.querySelector('#friends.on') && me) renderFriends(); }, 30000);

/* ----- events from main.js ----- */
function refresh() {
  if (document.querySelector('#library.on')) renderGame();
  const p = $('store-page'); if (!p.hidden && p.dataset.id) openStorePage(p.dataset.id);
}
api.on('library', l => { lib = l; refresh(); if (document.querySelector('#library.on')) renderLibrary(); });
api.on('progress', p => {
  const g = catalog.games.find(x => x.id === p.id);
  if (p.phase === 'done') { dl = null; $('dl-text').textContent = `${g.name} is ready to play`; $('dl-fill').style.width = '100%'; toast(`${g.name} installed. Have fun!`); setTimeout(() => { if (!dl) { $('dl-fill').style.width = '0'; $('dl-text').textContent = 'No downloads'; } }, 5000); }
  else if (p.phase === 'error') { dl = null; $('dl-text').textContent = `${g ? g.name : 'Download'} failed: ${p.error}`; $('dl-fill').style.width = '0'; }
  else { dl = p; const pct = p.total ? Math.round(p.done / p.total * 100) : 0; $('dl-text').textContent = p.phase === 'install' ? `Installing ${g.name}…` : `Downloading ${g.name} · ${pct}% · ${mb(p.done)} of ${mb(p.total)}`; $('dl-fill').style.width = pct + '%'; }
  refresh();
});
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
