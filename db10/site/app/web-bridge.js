// DB10 on the web: gives the launcher's screens (app.js) the same window.db10 the desktop launcher has,
// using the website's API directly. Downloads, installs and screenshots stay in the desktop launcher.
(() => {
  const API = '/api/account', TOKEN = 'db10-token';
  const tok = () => { try { return localStorage.getItem(TOKEN); } catch { return null; } };
  const setTok = t => { try { if (t) localStorage.setItem(TOKEN, t); else localStorage.removeItem(TOKEN); } catch { /* private mode */ } };
  const auth = () => (tok() ? { authorization: `Bearer ${tok()}` } : {});
  const local = p => (p && !/^https?:|^\//.test(p) ? '/' + p : p);
  let catalog = null;
  async function loadCatalog() {
    catalog = await (await fetch('/games.json', { cache: 'no-store' })).json();
    if (catalog.external) { catalog.games = catalog.games.concat(catalog.external); delete catalog.external; }
    try { const extra = (await (await fetch(`${API}?op=extra`, { cache: 'no-store', headers: auth() })).json()).games || []; catalog.games = catalog.games.filter(g => !g.community).concat(extra); } catch { /* fine */ }
    try { const rel = (await (await fetch(`${API}?op=releases`, { cache: 'no-store' })).json()).releases || {}; for (const g of catalog.games) if (rel[g.id]) Object.assign(g, { comingSoon: false, released: true, version: rel[g.id].version, size: rel[g.id].size }); } catch { /* fine */ }
    for (const g of catalog.games) { g.image = local(g.image); g.icon = local(g.icon); }
    return catalog;
  }
  async function account(op, body = {}) {
    try {
      const h = { 'content-type': 'application/json', ...auth() };
      const r = op === 'me' ? await fetch(`${API}?op=me`, { headers: h, cache: 'no-store' }) : await fetch(API, { method: 'POST', headers: h, body: JSON.stringify({ op, ...body }) });
      const j = await r.json().catch(() => ({ error: 'Accounts are unavailable right now.' }));
      if (j.token) setTok(j.token);
      if (op === 'logout' || (op === 'deleteaccount' && r.ok) || r.status === 401) setTok(null);
      return r.ok ? j : { error: j.error || 'Something went wrong.' };
    } catch { return { error: 'You seem to be offline.' }; }
  }
  const lib = () => { try { return JSON.parse(localStorage.getItem('db10-web-lib')) || { games: {} }; } catch { return { games: {} }; } };
  // the game plays in another tab: the time until you come back here counts toward daily quests (at most 4 hours)
  let open = null; const handlers = {};
  function playedSince(id) { report(); open = { id, at: Date.now() }; }
  function report() { if (!open || !tok()) { open = null; return; } const o = open; open = null; const seconds = Math.min(4 * 3600, Math.round((Date.now() - o.at) / 1000)); account('played', { game: o.id, seconds }).then(r => { const f = handlers.quests; if (f) f({ id: o.id, ...r }); }).catch(() => {}); }
  addEventListener('focus', () => { if (open && Date.now() - open.at > 5000) report(); });
  const launcherOnly = async () => ({ error: 'That needs the DB10 launcher on your computer.' });
  window.db10 = {
    web: true,
    catalog: () => loadCatalog(), reloadCatalog: () => loadCatalog(),
    library: async () => lib(), setFlag: async () => lib(),
    apiGet: async params => { try { return await (await fetch(`${API}?${new URLSearchParams(params)}`, { headers: auth(), cache: 'no-store' })).json(); } catch { return { error: 'Unavailable right now.' }; } },
    account, hasToken: async () => !!tok(), version: async () => 'on the web',
    shots: async () => [], shotData: async () => null, openShots: async () => {},
    buy: async id => { const r = await account('buy', { game: id }); if (r.url) location.href = r.url; return r; },
    release: launcherOnly, install: launcherOnly, verify: launcherOnly, pauseDownload: async () => {}, uninstall: async () => lib(), setMods: async () => lib(), setGot: async () => lib(), openFolder: async () => {},
    launch: async (id, _mode, room) => { const g = (catalog.games || []).find(x => x.id === id); if (g && g.url) { playedSince(id); window.open(g.url + (room && /^[A-Za-z0-9]{4,8}$/.test(room) ? (g.url.includes('?') ? '&' : '?') + 'room=' + room : ''), '_blank', 'noopener'); } },
    openExternal: async url => { window.open(url, '_blank', 'noopener'); },
    fullscreen: async on => { try { if (on) await document.documentElement.requestFullscreen(); else if (document.fullscreenElement) await document.exitFullscreen(); } catch { /* fine */ } },
    restartToUpdate: async () => {},
    uploadPart: async (q, buf) => { try { return await (await fetch(`${API}?${new URLSearchParams(q)}`, { method: 'POST', headers: { ...auth(), 'content-type': 'application/octet-stream' }, body: buf })).json(); } catch { return { error: 'The upload failed.' }; } },
    on: (ev, fn) => { handlers[ev] = fn; },
  };
})();
