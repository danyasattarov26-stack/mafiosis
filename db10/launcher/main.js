/*
  DB10 Launcher: a Steam-style home for DB10 games.
  - Store, library, friends and downloads live in ui/ (one window).
  - Each game opens in its own window: from the installed offline copy (served on db10://<game>/, with /api/
    calls passed on to the game's website) or straight from the website ("Play online").
  - Offline copies are zip files from the DB10 GitHub releases, unpacked into the user's app-data folder.
  - Play time, installed versions, enabled mods and settings are kept in library.json; the account token is
    encrypted with the OS keychain (safeStorage) when available.
  - The launcher updates itself with electron-updater from the GitHub releases.
*/
const { app, BrowserWindow, ipcMain, protocol, net, shell, safeStorage, Menu, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const AdmZip = require('adm-zip');
let autoUpdater = null; try { ({ autoUpdater } = require('electron-updater')); } catch { /* dev runs without it */ }

const STORE = process.env.DB10_STORE || 'https://db10-games.vercel.app/'; // DB10_STORE: point a test copy at a local server
const ACCOUNT_API = STORE + 'api/account';
app.setAppUserModelId('fun.db10.launcher');
if (!app.requestSingleInstanceLock()) app.quit();
protocol.registerSchemesAsPrivileged([{ scheme: 'db10', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);

const DATA = () => app.getPath('userData');
const GAMES_DIR = () => path.join(DATA(), 'games');
const libFile = () => path.join(DATA(), 'library.json');
let lib = { games: {}, settings: { closeToLibrary: true } };
function loadLib() { try { lib = Object.assign(lib, JSON.parse(fs.readFileSync(libFile(), 'utf8'))); } catch { /* first run */ } }
function saveLib() { try { fs.writeFileSync(libFile(), JSON.stringify(lib, null, 1)); } catch { /* disk full */ } push('library', lib); }
const entry = id => (lib.games[id] = lib.games[id] || { installed: null, playSeconds: 0, lastPlayed: 0, mods: [] });

let catalog = null, mainWin = null;
const gameWins = new Map();
const push = (ch, data) => { if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send(ch, data); };

/* ----- catalog: from the store, with the copy that ships in the launcher as a fallback ----- */
async function loadCatalog() {
  try { const r = await net.fetch(STORE + 'games.json', { cache: 'no-store' }); if (r.ok) catalog = await r.json(); } catch { /* offline */ }
  if (!catalog) catalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'catalog', 'games.json'), 'utf8'));
  if (catalog.external) { catalog.games = catalog.games.filter(g => !g.external).concat(catalog.external); delete catalog.external; } // games bought elsewhere (Steam…), played from here
  catalog.offline = !catalog.store;
  // builds an admin released from the launcher switch a game on without a new catalog
  try { // games made by players, approved by an admin (plus your own and, for admins, pending ones)
    const t = readToken(), r = await net.fetch(ACCOUNT_API + '?op=extra', { cache: 'no-store', headers: t ? { authorization: `Bearer ${t}` } : {} });
    const extra = (await r.json()).games || []; catalog.games = catalog.games.filter(g => !g.community).concat(extra);
  } catch { /* offline */ }
  try { const r = await net.fetch(ACCOUNT_API + '?op=releases', { cache: 'no-store' }); const rel = (await r.json()).releases || {}; for (const g of catalog.games) if (rel[g.id]) Object.assign(g, { comingSoon: false, released: true, version: rel[g.id].version, size: rel[g.id].size, zip: g.zip || `${ACCOUNT_API}?op=download&game=${g.id}` }); } catch { /* offline */ }
  return catalog;
}
const gameOf = id => catalog && catalog.games.find(g => g.id === id);

/* ----- install / update / uninstall ----- */
const installDir = id => path.join(GAMES_DIR(), id);
/* downloads run one at a time from a queue; a paused one keeps its partial file and resumes with a Range request */
const queue = []; let active = null;
const MANIFESTS = () => path.join(DATA(), 'manifests');
function enqueue(id) {
  if ((active && active.id === id) || queue.includes(id)) return;
  queue.push(id); push('queue', queue.slice()); pump();
}
async function pump() {
  if (active || !queue.length) return;
  const id = queue.shift(); push('queue', queue.slice());
  active = { id, ctrl: new AbortController(), done: 0, total: 0 };
  try { await install(id, active.ctrl.signal); }
  catch (err) { if (active.paused) push('progress', { id, phase: 'paused', done: active.done, total: active.total }); else push('progress', { id, phase: 'error', error: err.message }); }
  active = null; pump();
}
function pauseDownload(id) {
  if (active && active.id === id) { active.paused = true; active.ctrl.abort(); return; }
  const i = queue.indexOf(id); if (i >= 0) { queue.splice(i, 1); push('queue', queue.slice()); }
}
async function install(id, signal) {
  const g = gameOf(id); if (!g || !g.zip) throw new Error('This game has no download yet.');
  const tmp = path.join(DATA(), `${id}.download.zip`), verFile = tmp + '.version';
  let have = 0;
  try { if (fs.readFileSync(verFile, 'utf8') === g.version) have = fs.statSync(tmp).size; } catch { /* nothing to resume */ }
  if (!have) fs.rmSync(tmp, { force: true });
  fs.writeFileSync(verFile, g.version || '');
  const headers = g.zip.startsWith(ACCOUNT_API) ? { authorization: `Bearer ${readToken()}` } : {};
  if (have) headers.range = `bytes=${have}-`;
  push('progress', { id, phase: 'download', done: have, total: g.size || 0 });
  const r = await net.fetch(g.zip, { headers, signal });
  if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error || `Download failed (${r.status}).`); }
  const resumed = r.status === 206, start = resumed ? have : 0;
  const total = start + (+r.headers.get('content-length') || 0) || g.size || 0, out = fs.createWriteStream(tmp, { flags: resumed ? 'a' : 'w' }), reader = r.body.getReader();
  let done = start, last = 0; active.total = total; active.done = done;
  try {
    for (;;) {
      const { value, done: end } = await reader.read(); if (end) break;
      done += value.length; active.done = done; out.write(Buffer.from(value));
      if (Date.now() - last > 120) { last = Date.now(); push('progress', { id, phase: 'download', done, total }); }
    }
  } finally { await new Promise(ok => out.end(ok)); }
  push('progress', { id, phase: 'install', done: total, total });
  const dir = installDir(id); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  const zip = new AdmZip(tmp); zip.extractAllTo(dir, true);
  const files = {}; for (const e of zip.getEntries()) if (!e.isDirectory) files[e.entryName] = e.header.size;
  fs.mkdirSync(MANIFESTS(), { recursive: true }); fs.writeFileSync(path.join(MANIFESTS(), `${id}.json`), JSON.stringify(files));
  fs.rmSync(tmp, { force: true }); fs.rmSync(verFile, { force: true });
  Object.assign(entry(id), { installed: g.version, installedAt: Date.now() }); saveLib();
  push('progress', { id, phase: 'done' });
}
// checks an installed game's files against the list saved when it was installed
function verify(id) {
  let files; try { files = JSON.parse(fs.readFileSync(path.join(MANIFESTS(), `${id}.json`), 'utf8')); } catch { return { error: 'This game was installed before file checks existed. Reinstall it once to enable them.' }; }
  let bad = 0; const dir = installDir(id);
  for (const [f, size] of Object.entries(files)) { try { if (fs.statSync(path.join(dir, f)).size !== size) bad++; } catch { bad++; } }
  return { checked: Object.keys(files).length, bad };
}
function uninstall(id) { fs.rmSync(installDir(id), { recursive: true, force: true }); entry(id).installed = null; saveLib(); }

/* ----- db10://<game>/… serves the offline copy; /api/… goes to the game's website ----- */
function serve() {
  protocol.handle('db10', async req => {
    const u = new URL(req.url);
    if (u.host === 'launcher') { // the launcher's own pages
      const root = path.join(__dirname, 'ui'), file = path.normalize(path.join(root, decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname)));
      if (!file.startsWith(root) || !fs.existsSync(file)) return new Response('Not found', { status: 404 });
      return net.fetch(require('url').pathToFileURL(file).href);
    }
    if (u.host === 'shots') { // screenshots taken with F12
      const f = path.join(SHOTS(), path.basename(decodeURIComponent(u.pathname)));
      return fs.existsSync(f) ? net.fetch(require('url').pathToFileURL(f).href) : new Response('Not found', { status: 404 });
    }
    const g = gameOf(u.host);
    if (!g) return new Response('Unknown game', { status: 404 });
    if (u.pathname.startsWith('/api/')) {
      const init = { method: req.method, headers: req.headers };
      if (!['GET', 'HEAD'].includes(req.method)) { init.body = await req.arrayBuffer(); }
      return net.fetch(new URL(u.pathname + u.search, g.url).href, init);
    }
    const root = installDir(g.id);
    let file = path.normalize(path.join(root, decodeURIComponent(u.pathname)));
    if (!file.startsWith(root)) return new Response('No', { status: 403 });
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = fs.existsSync(path.join(file, 'index.html')) ? path.join(file, 'index.html') : path.join(root, 'index.html');
    return net.fetch(require('url').pathToFileURL(file).href);
  });
}

/* ----- playing ----- */
// room: a friend's online room (a duel) to join, for games that play online with rooms
const roomUrl = (g, room) => g.url + (room ? (g.url.includes('?') ? '&' : '?') + 'room=' + encodeURIComponent(room) : '');
async function launch(id, mode, room) {
  const g = gameOf(id); if (!g) return;
  if (g.external) return launchExternal(g);
  if (room && !/^[A-Za-z0-9]{4,8}$/.test(room)) room = null;
  if (room && !g.url && !g.p2p) return;
  if (!entry(id).installed) return; // like Steam: a game plays once it's installed, offline or online
  if (gameWins.has(id)) { const w = gameWins.get(id); if (w.isMinimized()) w.restore(); w.focus(); if (room) w.loadURL(g.p2p ? `db10://${id}/?room=${room}` : roomUrl(g, room)); return; }
  const e = entry(id), offline = g.p2p || (mode !== 'online' && !room && e.installed); // p2p games play online from the installed copy
  const cloud = await fetchCloudSave(id); if (cloud) { pendingSave.set(id, cloud.data); e.syncedAt = cloud.at; push('cloud', { id, restored: true }); }
  const w = new BrowserWindow({
    width: 1280, height: 800, minWidth: 380, minHeight: 520, title: g.name, backgroundColor: g.bg || '#000000', autoHideMenuBar: true, show: false,
    icon: path.join(__dirname, 'ui', g.icon && !/^https?:/.test(g.icon) ? g.icon : 'icon.png'),
    webPreferences: { contextIsolation: true, sandbox: false, preload: path.join(__dirname, 'preload-game.js'), additionalArguments: [`--db10-game=${id}`, `--db10-mods=${JSON.stringify(g.mods ? { key: g.mods.storageKey, ids: e.mods || [] } : null)}`] },
  });
  const state = e.window; if (state) { w.setBounds(state); if (state.maximized) w.maximize(); if (state.fullscreen) w.setFullScreen(true); }
  w.once('ready-to-show', () => w.show());
  const home = offline ? `db10://${id}/` + (g.p2p && room ? `?room=${room}` : '') : roomUrl(g, room);
  const same = u => { try { const a = new URL(u); return offline ? a.protocol === 'db10:' : a.host === new URL(g.url).host; } catch { return false; } };
  w.webContents.setWindowOpenHandler(({ url }) => { if (same(url)) return { action: 'allow' }; shell.openExternal(url); return { action: 'deny' }; });
  w.webContents.on('will-navigate', (ev, url) => { if (!same(url)) { ev.preventDefault(); shell.openExternal(url); } });
  w.webContents.on('did-fail-load', (_e, code, _d, _u, main) => { if (main && code !== -3 && !offline) w.loadFile(path.join(__dirname, 'ui', 'offline.html'), { query: { name: g.name } }); });
  w.webContents.on('before-input-event', (ev, input) => {
    if (input.type !== 'keyDown') return;
    if ((input.key === 'F11' || (input.meta && input.control && input.key.toLowerCase() === 'f'))) { w.setFullScreen(!w.isFullScreen()); ev.preventDefault(); }
    else if (input.key === 'F12') { ev.preventDefault(); takeShot(w, g); }
    else if (input.key === 'F5' || ((input.control || input.meta) && input.key.toLowerCase() === 'r')) { w.loadURL(home); ev.preventDefault(); }
    else if (input.control && (input.key === '=' || input.key === '+')) { w.webContents.setZoomFactor(Math.min(3, w.webContents.getZoomFactor() + 0.1)); ev.preventDefault(); }
    else if (input.control && input.key === '-') { w.webContents.setZoomFactor(Math.max(0.5, w.webContents.getZoomFactor() - 0.1)); ev.preventDefault(); }
    else if (input.control && input.key === '0') { w.webContents.setZoomFactor(1); ev.preventDefault(); }
    else { const k = (g.keys || []).find(x => x.key === input.key); if (k) { w.webContents.executeJavaScript(k.js).catch(() => {}); ev.preventDefault(); } }
  });
  const started = Date.now();
  const saveWin = () => { if (!w.isDestroyed()) e.window = { ...w.getNormalBounds(), maximized: w.isMaximized(), fullscreen: w.isFullScreen() }; };
  let grabbed = false;
  w.on('close', ev => {
    saveWin();
    if (grabbed || !readToken()) return;
    ev.preventDefault(); grabbed = true;
    w.webContents.executeJavaScript('JSON.stringify(Object.fromEntries(Object.entries(localStorage)))').catch(() => null)
      .then(data => { uploadSave(id, data); trackStats(g, data); if (!w.isDestroyed()) w.destroy(); });
  });
  w.on('closed', () => {
    gameWins.delete(id);
    const secs = Math.round((Date.now() - started) / 1000);
    e.playSeconds = (e.playSeconds || 0) + secs; e.lastPlayed = Date.now(); saveLib();
    push('playing', null);
    if (readToken()) account('played', { game: id, seconds: secs }).then(r => push('quests', { id, ...r })).catch(() => {}); // counts toward daily quests
    if (mainWin && !mainWin.isDestroyed()) mainWin.show();
  });
  gameWins.set(id, w);
  e.lastPlayed = Date.now(); saveLib();
  push('playing', { id, name: g.name });
  w.loadURL(home);
}

/* ----- account token (encrypted at rest when the OS allows it) ----- */
const tokenFile = () => path.join(DATA(), 'account.bin');
function readToken() { try { const b = fs.readFileSync(tokenFile()); return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(b) : b.toString(); } catch { return null; } }
function writeToken(t) { if (!t) { fs.rmSync(tokenFile(), { force: true }); return; } fs.writeFileSync(tokenFile(), safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(t) : Buffer.from(t)); }
async function apiGet(params) {
  const token = readToken();
  const r = await net.fetch(ACCOUNT_API + '?' + new URLSearchParams(params), { headers: token ? { authorization: `Bearer ${token}` } : {}, cache: 'no-store' });
  return r.json().catch(() => ({ error: 'Unavailable right now.' }));
}
/* ----- cloud saves: a game's storage is saved to the DB10 account when its window closes, and restored on
   another PC when the cloud copy is newer than what this PC last synced ----- */
const pendingSave = new Map();
/* ----- the DB10 game kit: games call window.DB10.submitScore / unlock (see preload-game.js); games that don't
   are tracked from their saved data when their window closes, using "track" in the catalog ----- */
async function sdk(id, op, a = {}) {
  if (!readToken()) return { error: 'Sign in to DB10 to save scores and achievements.' };
  try {
    if (op === 'score') return await account('score', { game: id, board: String(a.board), score: +a.score });
    if (op === 'achieve') { const r = await account('achieve', { game: id, ids: [].concat(a.ids || []) }); if (r.added && r.added.length) push('achieved', { id, added: r.added, me: r.me }); return { added: r.added }; }
    if (op === 'player') { const r = await account('me'); return { name: r.me.name }; }
  } catch (err) { return { error: err.message }; }
  return { error: 'Unknown request.' };
}
async function trackStats(g, data) {
  const t = g.track; if (!t || !data) return;
  let o; try { o = JSON.parse(data); } catch { return; }
  let best = 0, keys = 0;
  for (const [k, v] of Object.entries(o)) {
    if (k !== t.prefix && !k.startsWith(t.prefix + '@')) continue;
    let j; try { j = JSON.parse(v); } catch { continue; }
    const sc = Math.max(0, ...t.fields.map(f => +(j && j[f]) || 0)); if (sc > 0) { keys++; best = Math.max(best, sc); }
  }
  if (best > 0 && t.board) await sdk(g.id, 'score', { board: t.board, score: best });
  const ids = Object.entries(t.achievements || {}).filter(([, [kind, n]]) => (kind === 'score' ? best : keys) >= n).map(([x]) => x);
  if (ids.length) await sdk(g.id, 'achieve', { ids });
}
/* ----- admins release a game build from the launcher: a folder with index.html, or a zip of one ----- */
async function release(id, kind) {
  const g = gameOf(id); if (!g) return { error: 'Unknown game.' };
  const pick = await dialog.showOpenDialog(mainWin, kind === 'zip' ? { title: `Pick the ${g.name} build (.zip)`, filters: [{ name: 'Zip', extensions: ['zip'] }], properties: ['openFile'] } : { title: `Pick the ${g.name} folder (the one with index.html)`, properties: ['openDirectory'] });
  if (pick.canceled || !pick.filePaths[0]) return { cancelled: true };
  const src = pick.filePaths[0]; let buf;
  try {
    if (kind === 'zip') { buf = fs.readFileSync(src); if (!new AdmZip(buf).getEntry('index.html')) return { error: 'The zip needs index.html at its top level (zip the files, not the folder).' }; }
    else { if (!fs.existsSync(path.join(src, 'index.html'))) return { error: 'That folder has no index.html.' }; const z = new AdmZip(); z.addLocalFolder(src); buf = z.toBuffer(); }
  } catch (err) { return { error: `Couldn't read that: ${err.message}` }; }
  const d = new Date(), pad = n => String(n).padStart(2, '0'), version = `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}.${pad(d.getHours())}${pad(d.getMinutes())}`;
  const PART = 4_000_000, total = Math.ceil(buf.length / PART), token = readToken();
  for (let i = 0; i < total; i++) {
    push('progress', { id, phase: 'upload', done: i * PART, total: buf.length });
    let r = null, j = {};
    for (let t = 0; t < 3; t++) {
      try { r = await net.fetch(`${ACCOUNT_API}?${new URLSearchParams({ op: 'upload', game: id, version, part: i, total, size: buf.length })}`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/octet-stream' }, body: buf.subarray(i * PART, (i + 1) * PART) }); j = await r.json().catch(() => ({})); } catch { r = null; }
      if (r && (r.ok || r.status < 500)) break;
    }
    if (!r || !r.ok) { const error = j.error || 'The upload failed. Check your internet and try again.'; push('progress', { id, phase: 'error', error }); return { error }; }
  }
  catalog = null; await loadCatalog();
  push('progress', { id, phase: 'released', version });
  return { ok: true, version, size: buf.length };
}
/* ----- screenshots: F12 in a game window saves a PNG that can be shared in the Community tab ----- */
const SHOTS = () => path.join(DATA(), 'screenshots');
async function takeShot(w, g) {
  try {
    const im = await w.webContents.capturePage(); fs.mkdirSync(SHOTS(), { recursive: true });
    const file = `${g.id}_${Date.now()}.png`; fs.writeFileSync(path.join(SHOTS(), file), im.toPNG());
    push('shot', { id: g.id, file });
  } catch { /* nothing to capture */ }
}
function listShots() {
  try { return fs.readdirSync(SHOTS()).filter(f => /^[a-z0-9-]+_\d+\.png$/.test(f)).map(f => ({ file: f, game: f.split('_')[0], at: +f.split('_')[1].slice(0, -4) })).sort((a, b) => b.at - a.at).slice(0, 30); } catch { return []; }
}
async function fetchCloudSave(id) {
  if (!readToken()) return null;
  try { const r = await apiGet({ op: 'save', game: id }); const s = r && r.save; if (s && s.device !== lib.device && s.at > (entry(id).syncedAt || 0)) return s; } catch { /* offline */ }
  return null;
}
async function uploadSave(id, data) {
  if (!readToken() || !data) return;
  try { const r = await account('save', { game: id, data, device: lib.device }); if (r && r.at) { entry(id).syncedAt = r.at; saveLib(); push('cloud', { id, at: r.at }); } } catch { /* try next time */ }
}
async function account(op, body = {}) {
  const token = readToken(), headers = { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) };
  const r = op === 'me' ? await net.fetch(ACCOUNT_API + '?op=me', { headers, cache: 'no-store' }) : await net.fetch(ACCOUNT_API, { method: 'POST', headers, body: JSON.stringify({ op, ...body }) });
  const j = await r.json().catch(() => ({ error: 'Accounts are unavailable right now.' }));
  if (j.token) writeToken(j.token);
  if (op === 'logout' || (op === 'deleteaccount' && r.ok) || r.status === 401) writeToken(null);
  if (!r.ok) throw new Error(j.error || 'Something went wrong.');
  return j;
}

/* ----- the launcher window ----- */
function createMain() {
  mainWin = new BrowserWindow({
    width: 1280, height: 800, minWidth: 900, minHeight: 600, title: 'DB10', backgroundColor: '#1b2838', icon: path.join(__dirname, 'ui', 'icon.png'),
    autoHideMenuBar: true, show: false,
    webPreferences: { contextIsolation: true, sandbox: true, preload: path.join(__dirname, 'preload.js') },
  });
  Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null);
  mainWin.once('ready-to-show', () => mainWin.show());
  mainWin.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  mainWin.loadURL('db10://launcher/index.html');
}

ipcMain.on('db10-save', (ev, id) => { ev.returnValue = pendingSave.get(id) || null; pendingSave.delete(id); });
ipcMain.handle('setFlag', (_e, f) => { if (['reviewed'].includes(f)) { lib[f] = true; saveLib(); } });
ipcMain.handle('shots', () => listShots());
// a game window says which online room it's in, so friends can join it from the launcher
ipcMain.on('game-room', (e, id, code) => { const w = gameWins.get(id), g = gameOf(id); if (!w || w.isDestroyed() || w.webContents !== e.sender || !g) return; push('playing', { id, name: g.name, room: typeof code === 'string' && /^[A-Za-z0-9]{4,8}$/.test(code) ? code : null }); });
ipcMain.handle('sdk', (e, id, op, a) => { const w = gameWins.get(id); return w && !w.isDestroyed() && w.webContents === e.sender ? sdk(id, op, a) : { error: 'Not a DB10 game window.' }; });
ipcMain.handle('buy', async (_e, id) => { try { const r = await account('buy', { game: id }); if (r.url) shell.openExternal(r.url); return r; } catch (err) { return { error: err.message }; } });
ipcMain.handle('release', (_e, id, kind) => release(id, kind));
ipcMain.handle('fullscreen', (_e, on) => { if (mainWin && !mainWin.isDestroyed()) mainWin.setFullScreen(!!on); });
ipcMain.handle('reloadCatalog', async () => { catalog = null; return loadCatalog(); });
ipcMain.handle('shotData', (_e, f) => { const p = path.join(SHOTS(), path.basename(String(f))); return fs.existsSync(p) ? 'data:image/png;base64,' + fs.readFileSync(p).toString('base64') : null; });
ipcMain.handle('openShots', () => { fs.mkdirSync(SHOTS(), { recursive: true }); shell.openPath(SHOTS()); });
ipcMain.handle('apiGet', (_e, params) => apiGet(params));
ipcMain.handle('catalog', () => loadCatalog());
ipcMain.handle('library', () => lib);
ipcMain.handle('install', (_e, id) => { enqueue(id); return { ok: true, queued: queue.includes(id) }; });
ipcMain.handle('pauseDownload', (_e, id) => pauseDownload(id));
ipcMain.handle('verify', (_e, id) => verify(id));
// a player's game submission: the renderer reads the zip, main uploads it in parts with the account's token
ipcMain.handle('uploadPart', async (_e, q, buf) => {
  const r = await net.fetch(`${ACCOUNT_API}?${new URLSearchParams(q)}`, { method: 'POST', headers: { authorization: `Bearer ${readToken()}`, 'content-type': 'application/octet-stream' }, body: Buffer.from(buf) });
  return r.json().catch(() => ({ error: 'The upload failed.' }));
});
ipcMain.handle('uninstall', (_e, id) => { uninstall(id); return lib; });
// games from other stores (Steam, Minecraft…): you point DB10 at the game on your PC and Play starts it
ipcMain.handle('pickExe', async (_e, id) => {
  const g = gameOf(id); if (!g || !g.external) return lib;
  const mac = process.platform === 'darwin';
  const r = await dialog.showOpenDialog(mainWin, { title: `Where is ${g.name}?`, buttonLabel: 'This is the game', properties: ['openFile'],
    filters: mac ? [{ name: 'Apps', extensions: ['app'] }] : [{ name: 'Games and shortcuts', extensions: ['exe', 'lnk', 'url', 'bat'] }, { name: 'All files', extensions: ['*'] }] });
  if (r.canceled || !r.filePaths[0]) return lib;
  const e = entry(id); e.exe = r.filePaths[0]; e.got = true; saveLib(); return lib;
});
ipcMain.handle('forgetExe', (_e, id) => { const e = entry(id); delete e.exe; e.got = false; saveLib(); return lib; });
function launchExternal(g) {
  const e = entry(g.id); if (!e.exe || !fs.existsSync(e.exe)) { push('external-missing', { id: g.id }); return; }
  e.lastPlayed = Date.now(); saveLib();
  if (/\.exe$/i.test(e.exe)) { // started by us, so its play time counts
    const started = Date.now();
    try {
      const c = require('child_process').spawn(e.exe, [], { cwd: path.dirname(e.exe), detached: true, stdio: 'ignore' });
      push('playing', { id: g.id, name: g.name });
      c.on('exit', () => { e.playSeconds = (e.playSeconds || 0) + Math.round((Date.now() - started) / 1000); saveLib(); push('playing', null); push('library', lib); });
      c.on('error', () => { push('playing', null); shell.openPath(e.exe); });
      c.unref();
    } catch { shell.openPath(e.exe); }
  } else shell.openPath(e.exe); // shortcuts and Mac apps
  push('library', lib);
}
ipcMain.handle('launch', (_e, id, mode, room) => { launch(id, mode, room); if (lib.settings.closeToLibrary && mainWin) mainWin.minimize(); });
ipcMain.handle('setGot', (_e, id, on) => { if (!gameOf(id)) return lib; entry(id).got = !!on; saveLib(); return lib; });
ipcMain.handle('setMods', (_e, id, ids) => { entry(id).mods = ids; saveLib(); return lib; });
ipcMain.handle('openFolder', (_e, id) => shell.openPath(installDir(id)));
ipcMain.handle('openExternal', (_e, url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });
ipcMain.handle('account', async (_e, op, body) => { try { return await account(op, body); } catch (err) { return { error: err.message }; } });
ipcMain.handle('hasToken', () => !!readToken());
ipcMain.handle('version', () => app.getVersion());
ipcMain.handle('restartToUpdate', () => { if (autoUpdater) autoUpdater.quitAndInstall(); });

app.on('second-instance', () => { if (mainWin) { if (mainWin.isMinimized()) mainWin.restore(); mainWin.show(); mainWin.focus(); } });
app.whenReady().then(async () => {
  loadLib(); if (!lib.device) { lib.device = require('crypto').randomUUID(); saveLib(); } await loadCatalog(); serve(); createMain();
  if (autoUpdater && app.isPackaged && process.platform !== 'darwin') {
    autoUpdater.autoDownload = true;
    autoUpdater.on('update-available', i => push('update', { state: 'downloading', version: i.version }));
    autoUpdater.on('update-downloaded', i => push('update', { state: 'ready', version: i.version }));
    autoUpdater.checkForUpdates().catch(() => {});
    setInterval(() => autoUpdater.checkForUpdates().catch(() => {}), 3 * 3600e3);
  }
});
app.on('window-all-closed', () => app.quit());
