/*
  DB10 Launcher: a Steam-style home for DB10 games.
  - Store, library, friends and downloads live in ui/ (one window).
  - Each game opens in its own window: from the installed offline copy (served on db10://<game>/, with /api/
    calls passed on to the game's website) or straight from the website ("Play online").
  - Offline copies are zip files from the DB10 GitHub releases, unpacked into the user's app-data folder.
  - Play time, installed versions, enabled mods and settings are kept in library.json; the account token is
    encrypted with the OS keychain (safeStorage) when available.
  - The launcher updates itself with electron-updater from the GitHub releases.
  - Its screens (ui/) also update live from the store (launcher/ui/ui.json), with no reinstall: see checkUi().
*/
const { app, BrowserWindow, ipcMain, protocol, net, shell, safeStorage, Menu, dialog, desktopCapturer, powerSaveBlocker, session, globalShortcut, screen, Tray, nativeImage } = require('electron');
// show the PC's real local address to WebRTC, so phones on the same Wi-Fi can reach it (iPhones can't resolve the hidden .local names)
app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns');
// remote play: let the graphics card encode the stream (Chromium leaves basic H.264 to the processor by default,
// which a heavy game starves), and use it even when Chromium's list of known-bad drivers is cautious
app.commandLine.appendSwitch('enable-features', 'MediaFoundationH264CbpEncoding,MediaFoundationD3D11VideoCapture');
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('force_high_performance_gpu');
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
/* ----- live screen updates: ui/ files come from the store and are kept in app-data, one folder per ui number ----- */
const BUNDLED_UI = path.join(__dirname, 'ui'), LIVE = () => path.join(DATA(), 'ui-live');
const uiInfo = dir => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'ui.json'), 'utf8')); } catch { return null; } };
const coreOk = min => { const a = app.getVersion().split('.').map(Number), b = String(min || '0.0.0').split('.').map(Number); for (let i = 0; i < 3; i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0); return true; };
const usable = m => m && Number.isInteger(m.ui) && coreOk(m.minCore) && !(lib.badUi || []).includes(m.ui);
let uiRoot = BUNDLED_UI, uiNew = null, coreReady = false, uiOkTimer = null;
function pickUi() {
  const b = uiInfo(BUNDLED_UI) || { ui: 0 };
  let cur = null; try { cur = JSON.parse(fs.readFileSync(path.join(LIVE(), 'current.json'), 'utf8')).ui; } catch { /* none yet */ }
  const dir = cur ? path.join(LIVE(), String(cur)) : null, m = dir && uiInfo(dir);
  uiRoot = m && m.ui === cur && m.ui > b.ui && usable(m) ? dir : BUNDLED_UI;
  try { for (const d of fs.readdirSync(LIVE())) if (d !== 'current.json' && path.join(LIVE(), d) !== uiRoot) fs.rmSync(path.join(LIVE(), d), { recursive: true, force: true }); } catch { /* no live folder */ }
}
async function checkUi() {
  try {
    const r = await net.fetch(STORE + 'launcher/ui/ui.json', { cache: 'no-store' }); if (!r.ok) return;
    const m = await r.json(), have = uiInfo(uiRoot) || { ui: 0, files: {} };
    if (!usable(m) || m.ui <= Math.max(have.ui || 0, uiNew || 0) || typeof m.files !== 'object') return;
    const crypto = require('crypto'), dir = path.join(LIVE(), String(m.ui)), tmp = dir + '.part';
    fs.rmSync(tmp, { recursive: true, force: true });
    for (const [f, sha] of Object.entries(m.files)) {
      const out = path.normalize(path.join(tmp, f)); if (!out.startsWith(tmp + path.sep)) throw new Error('bad path ' + f);
      fs.mkdirSync(path.dirname(out), { recursive: true });
      const mine = path.join(uiRoot, f);
      if ((have.files || {})[f] === sha && fs.existsSync(mine)) { fs.copyFileSync(mine, out); continue; } // unchanged: copy what we have
      const res = await net.fetch(STORE + 'launcher/ui/' + f.split('/').map(encodeURIComponent).join('/'), { cache: 'no-store' });
      if (!res.ok) throw new Error('missing ' + f);
      const buf = Buffer.from(await res.arrayBuffer());
      if (crypto.createHash('sha256').update(buf).digest('hex') !== sha) throw new Error('changed while downloading ' + f);
      fs.writeFileSync(out, buf);
    }
    fs.writeFileSync(path.join(tmp, 'ui.json'), JSON.stringify(m));
    fs.rmSync(dir, { recursive: true, force: true }); fs.renameSync(tmp, dir);
    fs.writeFileSync(path.join(LIVE(), 'current.json'), JSON.stringify({ ui: m.ui }));
    uiNew = m.ui; if (!coreReady) push('update', { state: 'ready', version: m.label || 'the newest version', live: true });
  } catch { /* offline or half-published: try again later */ }
}
// a new set of screens must say it started (uiReady); if it doesn't, it's dropped and the bundled one comes back
function watchUi() {
  clearTimeout(uiOkTimer); if (uiRoot === BUNDLED_UI) return;
  const bad = (uiInfo(uiRoot) || {}).ui;
  uiOkTimer = setTimeout(() => { lib.badUi = [...(lib.badUi || []), bad].slice(-20); saveLib(); uiRoot = BUNDLED_UI; if (mainWin && !mainWin.isDestroyed()) mainWin.loadURL('db10://launcher/index.html'); }, 20000);
}
ipcMain.on('uiReady', e => { if (mainWin && e.sender === mainWin.webContents) clearTimeout(uiOkTimer); });
const entry = id => (lib.games[id] = lib.games[id] || { installed: null, playSeconds: 0, lastPlayed: 0, mods: [] });

let catalog = null, mainWin = null;
const gameWins = new Map();
let nowPlaying = null;
const push = (ch, data) => { if (ch === 'playing') nowPlaying = data; if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send(ch, data); };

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
  mergeMine(); // your own games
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
      const root = uiRoot, file = path.normalize(path.join(root, decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname)));
      if (!file.startsWith(root) || !fs.existsSync(file)) return new Response('Not found', { status: 404 });
      const r = await net.fetch(require('url').pathToFileURL(file).href), h = new Headers(r.headers); h.set('Cache-Control', 'no-cache'); // screens can change live
      return new Response(r.body, { status: r.status, headers: h });
    }
    if (u.host === 'clips') { // 🎬 clips saved with F8
      const f = path.join(CLIPS(), path.basename(decodeURIComponent(u.pathname)));
      return fs.existsSync(f) ? net.fetch(require('url').pathToFileURL(f).href) : new Response('Not found', { status: 404 });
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


/* ----- spectate and remote play: a friend watches your game, and with your OK plays it with their keyboard and mouse.
   The picture goes straight to them over WebRTC (set up in ui/app.js); input arrives here and is typed into Windows
   with SendInput. Ctrl+Shift+X (or the bar at the top of the screen) takes control back, or stops sharing. ----- */
let share = null, bar = null;
const SHARE_KEY = 'CommandOrControl+Shift+X';
function shareTarget(gameId = share && share.gameId) { // the DB10 game's own window, or the whole main screen for games from other stores
  const w = gameId && gameWins.get(gameId);
  if (w && !w.isDestroyed()) { const b = w.getContentBounds(); return { w, b }; }
  return { w: null, b: screen.getPrimaryDisplay().bounds };
}
// keep the PC awake while the launcher is open, so your phone can always reach it (the screen may still turn off)
let awakeId = null;
function keepAwake(on) { if (on && awakeId == null) awakeId = powerSaveBlocker.start('prevent-app-suspension'); if (!on && awakeId != null) { powerSaveBlocker.stop(awakeId); awakeId = null; } }
ipcMain.handle('keepAwake', (_e, on) => { keepAwake(!!on); return awakeId != null; });
function setupShareCapture() {
  session.defaultSession.setDisplayMediaRequestHandler(async (_req, cb) => {
    if (!share && !clipOn) return cb({});
    try {
      const { w } = shareTarget(share ? share.gameId : nowPlaying && nowPlaying.id), list = await desktopCapturer.getSources({ types: ['window', 'screen'] });
      const primary = String(screen.getPrimaryDisplay().id);
      const src = (w && list.find(x => x.id === w.getMediaSourceId())) || list.find(x => x.id.startsWith('screen:') && x.display_id === primary) || list.find(x => x.id.startsWith('screen:'));
      cb(src ? { video: src, ...(process.platform === 'win32' ? { audio: 'loopback' } : {}) } : {});
    } catch { cb({}); }
  });
}
function shareBar() {
  const text = share ? (share.control ? `🎮 ${share.viewer} is playing your game` : `🔴 ${share.viewer} is watching`) : '';
  if (!share) { if (bar && !bar.isDestroyed()) bar.close(); bar = null; return; }
  if (!bar || bar.isDestroyed()) {
    const d = screen.getPrimaryDisplay().workArea;
    bar = new BrowserWindow({ width: 460, height: 46, x: Math.round(d.x + d.width / 2 - 230), y: d.y + 8, frame: false, transparent: true, resizable: false, movable: true, alwaysOnTop: true, skipTaskbar: true, focusable: false, show: false,
      webPreferences: { contextIsolation: true, sandbox: true, preload: path.join(__dirname, 'preload.js') } });
    bar.setAlwaysOnTop(true, 'screen-saver'); bar.setVisibleOnAllWorkspaces(true);
    bar.loadURL('db10://launcher/sharebar.html'); bar.once('ready-to-show', () => bar.showInactive());
  }
  const send = () => bar && !bar.isDestroyed() && bar.webContents.send('sharebar', { text, control: !!share.control });
  if (bar.webContents.isLoading()) bar.webContents.once('did-finish-load', send); else send();
}
function takeBack() {
  if (!share) return; rHeld.clear(); setTimeout(focusLock, 0);
  if (share.control) { share.control = false; push('share-revoked', null); shareBar(); } else push('share-end', null);
}
ipcMain.handle('shareStart', (_e, gameId, viewer) => {
  if (share) { share.viewer = String(viewer || share.viewer).slice(0, 40); shareBar(); return { ok: true, win: process.platform === 'win32' }; } // a second person joined: keep control as it is
  share = { gameId: gameId || null, viewer: String(viewer || 'A friend').slice(0, 40), control: false }; streamPriority(true);
  try { globalShortcut.register(SHARE_KEY, takeBack); } catch { /* taken by another app */ }
  shareBar(); return { ok: true, win: process.platform === 'win32' };
});
// while sharing, the launcher's capture and encoding run above normal priority, so a heavy game can't starve them
function streamPriority(up) {
  if (process.platform !== 'win32') return;
  const os = require('os'), pr = up ? os.constants.priority.PRIORITY_ABOVE_NORMAL : os.constants.priority.PRIORITY_NORMAL;
  for (const m of app.getAppMetrics()) if (['GPU', 'Tab', 'Browser', 'Utility'].includes(m.type)) { try { os.setPriority(m.pid, pr); } catch { /* not allowed: fine */ } }
}
ipcMain.handle('shareStop', () => { streamPriority(false); share = null; rHeld.clear(); lastOutsider = null; focusLock(); try { globalShortcut.unregister(SHARE_KEY); } catch { /* fine */ } shareBar(); });
ipcMain.handle('shareControl', (_e, on) => { if (!share) return false; share.control = !!on && process.platform === 'win32'; if (!share.control) rHeld.clear(); shareBar(); focusLock(); return share.control; });
ipcMain.handle('shareEnd', () => push('share-end', null));
/* ----- 🎬 clips: the screens keep the last 30 s of your game (picture + sound); F8 anywhere saves them to Videos › DB10 Clips ----- */
const CLIP_KEY = 'F8'; let clipOn = false;
const CLIPS = () => path.join(app.getPath('videos'), 'DB10 Clips');
ipcMain.handle('clipKey', (_e, on) => {
  clipOn = !!on;
  try { if (clipOn) { if (!globalShortcut.isRegistered(CLIP_KEY)) globalShortcut.register(CLIP_KEY, () => push('clip-key', null)); } else globalShortcut.unregister(CLIP_KEY); } catch { /* another app has F8 */ }
  return clipOn;
});
ipcMain.handle('saveClip', async (_e, name, bytes) => {
  const safe = String(name || 'clip.webm').replace(/[\\/:*?"<>|]/g, '').slice(0, 120); if (!/\.(webm|mp4)$/.test(safe) || !(bytes instanceof Uint8Array) || bytes.length > 400e6) return null;
  fs.mkdirSync(CLIPS(), { recursive: true }); const f = path.join(CLIPS(), safe); fs.writeFileSync(f, Buffer.from(bytes)); return f;
});
ipcMain.handle('showClip', (_e, f) => { const d = CLIPS(); if (typeof f === 'string' && path.resolve(f).startsWith(d)) shell.showItemInFolder(f); else { fs.mkdirSync(d, { recursive: true }); shell.openPath(d); } });
ipcMain.handle('listClips', () => { try { return fs.readdirSync(CLIPS()).filter(f => /\.(webm|mp4)$/.test(f)).map(f => { const st = fs.statSync(path.join(CLIPS(), f)); return { file: f, path: path.join(CLIPS(), f), at: st.mtimeMs, size: st.size }; }).sort((a, b) => b.at - a.at).slice(0, 200); } catch { return []; } });
ipcMain.handle('shareTakeBack', () => takeBack());
ipcMain.on('shareInput', (_e, list) => { if (share && share.control && Array.isArray(list)) for (const ev of list.slice(0, 64)) { try { if (allowed(ev)) inject(ev); } catch { /* bad event */ } } });

/* ----- what a friend (or a guest from an invite link) may do while playing your PC. The settings open only with the
   secret shortcut Ctrl+Alt+Shift+P typed on this PC's own keyboard: remote input can never type it. ----- */
const PERM_KEY = 'CommandOrControl+Alt+Shift+P';
const PERM_DEFAULT = { keyboard: true, mouse: true, closeGame: false, switchApps: false, stayInGame: true, escape: true, blocked: [] };
const perm = () => ({ ...PERM_DEFAULT, ...(lib.sharePerm || {}) });
ipcMain.handle('getPerm', () => perm());
ipcMain.handle('setPerm', (_e, p) => {
  const c = perm(); for (const k of ['keyboard', 'mouse', 'closeGame', 'switchApps', 'stayInGame', 'escape']) if (typeof (p || {})[k] === 'boolean') c[k] = p[k];
  if (Array.isArray((p || {}).blocked)) c.blocked = p.blocked.map(String).filter(k => SCAN[k]).slice(0, 40);
  lib.sharePerm = c; saveLib(); focusLock(); return c;
});
let rHeld = new Set(), blockedAt = 0;
function allowed(ev) {
  const p = perm(), isKey = ev.t === 'kd' || ev.t === 'ku';
  if (ev.t === 'ku') { const had = rHeld.delete(ev.c); return had; } // only let go of keys we let through
  const no = why => { if (Date.now() - blockedAt > 1500) { blockedAt = Date.now(); push('perm-blocked', { why, viewer: share && share.viewer }); } return false; };
  if (!isKey) return p.mouse || no('mouse');
  if (!p.keyboard) return no('keyboard');
  const c = ev.c, h = k => rHeld.has(k), ctrl = h('ControlLeft') || h('ControlRight'), alt = h('AltLeft') || h('AltRight'), shift = h('ShiftLeft') || h('ShiftRight');
  if (ctrl && shift && (c === 'KeyX' || c === 'KeyP' || c === 'Escape')) return no('secret'); // take-back, settings and Task Manager: never from afar
  if (!p.closeGame && ((alt && c === 'F4') || (ctrl && (c === 'KeyW' || c === 'KeyQ')))) return no('close');
  if (!p.switchApps && ((alt && (c === 'Tab' || c === 'Escape')) || (ctrl && c === 'Escape'))) return no('switch');
  if (!p.escape && c === 'Escape') return no('esc');
  if (p.blocked.includes(c)) return no('key');
  rHeld.add(c); return true;
}
// "stay in the game": the window that was in front when they got control stays in front, and the mouse can't leave it
let focusT = null, gameHwnd = null;
function winApi() {
  if (winApi.f) return winApi.f;
  const koffi = require('koffi'), u = koffi.load('user32.dll'), RECT = koffi.struct('DB10_RECT', { left: 'int32', top: 'int32', right: 'int32', bottom: 'int32' });
  winApi.f = { RECT, fg: u.func('void* __stdcall GetForegroundWindow()'), setFg: u.func('int __stdcall SetForegroundWindow(void* h)'), rect: u.func('int __stdcall GetWindowRect(void* h, _Out_ DB10_RECT* r)'),
    clip: u.func('int __stdcall ClipCursor(DB10_RECT* r)'), iconic: u.func('int __stdcall IsIconic(void* h)'), show: u.func('int __stdcall ShowWindow(void* h, int n)'), alive: u.func('int __stdcall IsWindow(void* h)'),
    pid: u.func('uint32 __stdcall GetWindowThreadProcessId(void* h, _Out_ uint32* p)') };
  return winApi.f;
}
const ourPids = () => new Set(app.getAppMetrics().map(m => m.pid));
function fgOutsider() { const w = winApi(), h = w.fg(); if (!h) return null; const pid = [0]; w.pid(h, pid); return ourPids().has(pid[0]) ? null : h; }
function focusLock() {
  if (process.platform !== 'win32') return;
  const on = !!(share && share.control && perm().stayInGame);
  try {
    const w = winApi();
    if (!on) { if (focusT) { clearInterval(focusT); focusT = null; w.clip(null); } gameHwnd = null; return; }
    if (!gameHwnd) { const { w: gw } = shareTarget(); gameHwnd = gw ? koffi_hwnd(gw) : (lastOutsider || fgOutsider()); }
    if (!gameHwnd || focusT) return;
    focusT = setInterval(() => {
      try {
        if (!share || !share.control || !gameHwnd || !w.alive(gameHwnd)) return;
        if (w.iconic(gameHwnd)) w.show(gameHwnd, 9);
        const f = w.fg(); if (f && require('koffi').address(f) !== require('koffi').address(gameHwnd)) { winInput().key({ wVk: 0x12, wScan: 0, dwFlags: 0 }); winInput().key({ wVk: 0x12, wScan: 0, dwFlags: 2 }); w.setFg(gameHwnd); }
        const r = {}; if (w.rect(gameHwnd, r)) w.clip(r);
      } catch { /* window gone */ }
    }, 700);
  } catch { /* not Windows APIs: skip */ }
}
function koffi_hwnd(bw) { try { const b = bw.getNativeWindowHandle(); return require('koffi').decode(b, 'void*'); } catch { return null; } }
// the game window: whatever was in front (and not the launcher) most recently while you were sharing
let lastOutsider = null;
setInterval(() => { if (process.platform === 'win32' && share && !share.control) { try { const h = fgOutsider(); if (h) lastOutsider = h; } catch { /* fine */ } } }, 1000);

/* ----- wake and sleep: your phone asks another DB10 PC at home to wake this one (Wake-on-LAN), or puts this one to sleep ----- */
function pcInfo() {
  if (!lib.pcId) { lib.pcId = require('crypto').randomBytes(8).toString('hex'); saveLib(); }
  const os = require('os'), nics = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) for (const n of list || []) {
    if (n.family !== 'IPv4' || n.internal || !n.mac || n.mac === '00:00:00:00:00:00' || /virtual|vmware|vbox|hyper-v|vethernet|wsl|tailscale|zerotier|loopback/i.test(name)) continue;
    const ip = n.address.split('.').map(Number), m = n.netmask.split('.').map(Number);
    nics.push({ name, mac: n.mac, bcast: ip.map((x, i) => (x & m[i]) | (~m[i] & 255)).join('.'), wired: /ethernet|eth|lan/i.test(name) && !/wi-?fi|wlan|wireless/i.test(name) });
  }
  nics.sort((a, b) => b.wired - a.wired);
  return { id: lib.pcId, name: os.hostname().slice(0, 30), os: process.platform, nics: nics.slice(0, 4) };
}
ipcMain.handle('pcInfo', () => pcInfo());
ipcMain.handle('wakeLan', async (_e, list) => {
  const dgram = require('dgram'), sock = dgram.createSocket('udp4'); let sent = 0;
  await new Promise(r => sock.bind(() => { sock.setBroadcast(true); r(); }));
  for (const n of [].concat(list || []).slice(0, 4)) {
    const mac = String(n.mac || '').toLowerCase(); if (!/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/.test(mac)) continue;
    const m = Buffer.from(mac.split(':').map(x => parseInt(x, 16))), pkt = Buffer.concat([Buffer.alloc(6, 0xff), ...Array(16).fill(m)]);
    for (const host of [...new Set([String(n.bcast || ''), '255.255.255.255'])].filter(h => /^\d{1,3}(\.\d{1,3}){3}$/.test(h))) for (const port of [9, 7]) {
      for (let i = 0; i < 3; i++) await new Promise(r => sock.send(pkt, port, host, err => { if (!err) sent++; r(); }));
    }
  }
  sock.close(); return sent;
});
ipcMain.handle('sleepPc', () => {
  if (process.platform !== 'win32') return false;
  setTimeout(() => require('child_process').spawn('powershell.exe', ['-NoProfile', '-WindowStyle', 'Hidden', '-Command', "Add-Type -AssemblyName System.Windows.Forms; [void][System.Windows.Forms.Application]::SetSuspendState('Suspend', $false, $false)"], { detached: true, stdio: 'ignore', windowsHide: true }).unref(), 2500);
  return true;
});

// Windows input: SendInput through koffi (no compiling); scan codes, so games that read raw keys get them too
let SI = null;
function winInput() {
  if (SI) return SI;
  const koffi = require('koffi'), user32 = koffi.load('user32.dll');
  const MI = koffi.struct('DB10_MOUSEINPUT', { dx: 'int32', dy: 'int32', mouseData: 'uint32', dwFlags: 'uint32', time: 'uint32', dwExtraInfo: 'uintptr' });
  const KI = koffi.struct('DB10_KEYBDINPUT', { wVk: 'uint16', wScan: 'uint16', dwFlags: 'uint32', time: 'uint32', dwExtraInfo: 'uintptr' });
  const HI = koffi.struct('DB10_HARDWAREINPUT', { uMsg: 'uint32', wParamL: 'uint16', wParamH: 'uint16' });
  const IN = koffi.struct('DB10_INPUT', { type: 'uint32', u: koffi.union('DB10_INPUT_U', { mi: MI, ki: KI, hi: HI }) });
  const fn = user32.func('uint32 __stdcall SendInput(uint32 cInputs, DB10_INPUT *pInputs, int cbSize)'), size = koffi.sizeof(IN);
  SI = { mouse: mi => fn(1, { type: 0, u: { mi: { dx: 0, dy: 0, mouseData: 0, time: 0, dwExtraInfo: 0, ...mi } } }, size), key: ki => fn(1, { type: 1, u: { ki: { wVk: 0, time: 0, dwExtraInfo: 0, ...ki } } }, size) };
  return SI;
}
// KeyboardEvent.code → [scan code, extended]
const SCAN = (() => {
  const m = {}, row = (codes, start) => codes.split(' ').forEach((c, i) => { m[c] = [start + i, 0]; });
  row('Escape Digit1 Digit2 Digit3 Digit4 Digit5 Digit6 Digit7 Digit8 Digit9 Digit0 Minus Equal Backspace Tab KeyQ KeyW KeyE KeyR KeyT KeyY KeyU KeyI KeyO KeyP BracketLeft BracketRight Enter ControlLeft KeyA KeyS KeyD KeyF KeyG KeyH KeyJ KeyK KeyL Semicolon Quote Backquote ShiftLeft Backslash KeyZ KeyX KeyC KeyV KeyB KeyN KeyM Comma Period Slash ShiftRight NumpadMultiply AltLeft Space CapsLock F1 F2 F3 F4 F5 F6 F7 F8 F9 F10 NumLock ScrollLock Numpad7 Numpad8 Numpad9 NumpadSubtract Numpad4 Numpad5 Numpad6 NumpadAdd Numpad1 Numpad2 Numpad3 Numpad0 NumpadDecimal', 1);
  Object.assign(m, { IntlBackslash: [0x56, 0], F11: [0x57, 0], F12: [0x58, 0], NumpadEnter: [0x1c, 1], ControlRight: [0x1d, 1], NumpadDivide: [0x35, 1], AltRight: [0x38, 1], Home: [0x47, 1], ArrowUp: [0x48, 1], PageUp: [0x49, 1], ArrowLeft: [0x4b, 1], ArrowRight: [0x4d, 1], End: [0x4f, 1], ArrowDown: [0x50, 1], PageDown: [0x51, 1], Insert: [0x52, 1], Delete: [0x53, 1], ContextMenu: [0x5d, 1] });
  return m; // Windows/Meta keys are left out on purpose
})();
const BTN = { 0: [0x2, 0x4], 1: [0x20, 0x40], 2: [0x8, 0x10] };
function inject(e) {
  if (process.platform !== 'win32') return;
  const si = winInput();
  if (e.t === 'kd' || e.t === 'ku') { const k = SCAN[e.c]; if (k) si.key({ wScan: k[0], dwFlags: 0x8 | (k[1] ? 0x1 : 0) | (e.t === 'ku' ? 0x2 : 0) }); return; }
  if (e.t === 'mr') { si.mouse({ dx: Math.max(-500, Math.min(500, e.x | 0)), dy: Math.max(-500, Math.min(500, e.y | 0)), dwFlags: 0x1 }); return; } // relative (aiming, cameras)
  if (e.t === 'ma') { // absolute, as a share of the picture they see
    const { b } = shareTarget(), dip = { x: Math.round(b.x + Math.min(1, Math.max(0, e.x)) * b.width), y: Math.round(b.y + Math.min(1, Math.max(0, e.y)) * b.height) };
    const p = screen.dipToScreenPoint(dip), d = screen.getPrimaryDisplay(), W = Math.round(d.size.width * d.scaleFactor), H = Math.round(d.size.height * d.scaleFactor);
    si.mouse({ dx: Math.round(p.x * 65535 / Math.max(1, W - 1)), dy: Math.round(p.y * 65535 / Math.max(1, H - 1)), dwFlags: 0x1 | 0x8000 }); return;
  }
  if (e.t === 'md' || e.t === 'mu') { const f = BTN[e.b]; if (f) si.mouse({ dwFlags: e.t === 'md' ? f[0] : f[1] }); return; }
  if (e.t === 'mw') si.mouse({ dwFlags: 0x0800, mouseData: (Math.max(-1200, Math.min(1200, Math.round(-e.y))) >>> 0) });
}

/* ----- the launcher window ----- */
function createMain() {
  setupShareCapture();
  try { globalShortcut.register(PERM_KEY, () => { if (mainWin && !mainWin.isDestroyed()) { if (mainWin.isMinimized()) mainWin.restore(); mainWin.show(); mainWin.focus(); } push('perm-open', null); }); } catch { /* taken by another app */ }
  mainWin = new BrowserWindow({
    width: 1280, height: 800, minWidth: 900, minHeight: 600, title: 'DB10', backgroundColor: '#1b2838', icon: path.join(__dirname, 'ui', 'icon.png'),
    autoHideMenuBar: true, show: false,
    webPreferences: { contextIsolation: true, sandbox: true, backgroundThrottling: false, preload: path.join(__dirname, 'preload.js') },
  });
  Menu.setApplicationMenu(process.platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null);
  const hidden = process.argv.includes('--hidden') || lib.startHidden; if (lib.startHidden) { lib.startHidden = false; saveLib(); }
  mainWin.once('ready-to-show', () => { if (!hidden) mainWin.show(); });
  // closing the window keeps DB10 running in the tray, so your PC can still be played from your phone or a friend's
  mainWin.on('close', ev => {
    if (quitting || lib.tray === false) return;
    ev.preventDefault(); mainWin.hide();
  });
  mainWin.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  mainWin.loadURL('db10://launcher/index.html'); watchUi();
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
ipcMain.handle('forgetExe', (_e, id) => { const e = entry(id); delete e.exe; e.got = false; if ((lib.myGames || []).some(m => m.id === id)) { lib.myGames = lib.myGames.filter(m => m.id !== id); mergeMine(); } saveLib(); return lib; });
/* ----- your own games: any game on this PC (an .exe, a shortcut, a Mac app) or from your Steam library, added like Steam's "Add a game" ----- */
const myGame = m => ({ id: m.id, name: m.name, mine: true, steam: m.steam || null, external: { store: m.steam ? 'Steam' : 'your PC', buy: '' }, icon: m.icon || '', image: m.image || '', cover: m.cover || '', genre: 'Your games', description: m.steam ? 'From your Steam library. Play starts it through Steam.' : 'Added from your PC. DB10 starts it and counts your play time.', news: [], size: 0 });
function mergeMine() { if (catalog) catalog.games = catalog.games.filter(g => !g.mine).concat((lib.myGames || []).map(myGame)); }
const cleanName = f => path.basename(f).replace(/\.(exe|lnk|url|bat|app)$/i, '').replace(/[_.-]+/g, ' ').replace(/\s*(x64|x86|win64|shipping|launcher)\b/gi, '').trim() || 'My game';
async function iconOf(f) { try { const i = await app.getFileIcon(f, { size: 'large' }); return i.isEmpty() ? '' : i.toDataURL(); } catch { return ''; } }
function addMine(m) { lib.myGames = (lib.myGames || []).concat(m); const e = entry(m.id); e.exe = m.steam ? `steam://rungameid/${m.steam}` : m.exe; e.got = true; saveLib(); mergeMine(); return myGame(m); }
ipcMain.handle('addGame', async () => {
  const mac = process.platform === 'darwin';
  const r = await dialog.showOpenDialog(mainWin, { title: 'Add a game to DB10', buttonLabel: 'Add this game', properties: ['openFile'],
    filters: mac ? [{ name: 'Apps', extensions: ['app'] }] : [{ name: 'Games and shortcuts', extensions: ['exe', 'lnk', 'url', 'bat'] }, { name: 'All files', extensions: ['*'] }] });
  if (r.canceled || !r.filePaths[0]) return null;
  const f = r.filePaths[0], have = (lib.myGames || []).find(m => m.exe === f); if (have) return { game: myGame(have), lib, already: true };
  const game = addMine({ id: 'my-' + require('crypto').randomBytes(5).toString('hex'), name: cleanName(f), exe: f, icon: await iconOf(f), added: Date.now() });
  return { game, lib };
});
// Steam: finds the games installed on this PC from Steam's own library files
function steamRoots() {
  const roots = [];
  if (process.platform === 'win32') {
    try { const o = require('child_process').execFileSync('reg', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], { encoding: 'utf8', windowsHide: true }); const m = o.match(/SteamPath\s+REG_SZ\s+(.+)/); if (m) roots.push(path.normalize(m[1].trim())); } catch { /* no Steam */ }
    roots.push('C:\\Program Files (x86)\\Steam', 'C:\\Program Files\\Steam');
  } else if (process.platform === 'darwin') roots.push(path.join(app.getPath('home'), 'Library/Application Support/Steam'));
  else roots.push(path.join(app.getPath('home'), '.steam/steam'), path.join(app.getPath('home'), '.local/share/Steam'));
  const libs = new Set();
  for (const r of roots) {
    if (!fs.existsSync(path.join(r, 'steamapps'))) continue; libs.add(path.join(r, 'steamapps'));
    try { for (const m of fs.readFileSync(path.join(r, 'steamapps', 'libraryfolders.vdf'), 'utf8').matchAll(/"path"\s+"([^"]+)"/g)) libs.add(path.join(m[1].replace(/\\\\/g, '\\'), 'steamapps')); } catch { /* one library only */ }
  }
  return [...libs];
}
ipcMain.handle('steamGames', () => {
  const out = new Map(), skip = /^(Steamworks Common Redistributables|Steam Linux Runtime.*|Proton.*|SteamVR|Steam Controller.*|.*Dedicated Server)$/i;
  for (const dir of steamRoots()) {
    let files = []; try { files = fs.readdirSync(dir).filter(f => /^appmanifest_\d+\.acf$/.test(f)); } catch { continue; }
    for (const f of files) {
      try { const t = fs.readFileSync(path.join(dir, f), 'utf8'), id = (t.match(/"appid"\s+"(\d+)"/) || [])[1], name = (t.match(/"name"\s+"([^"]+)"/) || [])[1];
        if (id && name && !skip.test(name)) out.set(id, { appid: id, name, added: (lib.myGames || []).some(m => m.steam === id) }); } catch { /* unreadable */ }
    }
  }
  return [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
});
ipcMain.handle('addSteam', (_e, list) => {
  const added = [];
  for (const s of (Array.isArray(list) ? list : []).slice(0, 500)) {
    const id = String(s.appid || ''); if (!/^\d{1,10}$/.test(id) || (lib.myGames || []).some(m => m.steam === id)) continue;
    const cdn = `https://cdn.akamai.steamstatic.com/steam/apps/${id}/`;
    added.push(addMine({ id: 'steam-' + id, name: String(s.name || 'Steam game').slice(0, 80), steam: id, icon: cdn + 'capsule_231x87.jpg', image: cdn + 'library_hero.jpg', cover: cdn + 'header.jpg', added: Date.now() }));
  }
  return { added, lib };
});
ipcMain.handle('editGame', async (_e, id, what) => {
  const m = (lib.myGames || []).find(x => x.id === id); if (!m) return null;
  if (what && typeof what.name === 'string' && what.name.trim()) m.name = what.name.trim().slice(0, 80);
  if (what && what.picture) {
    const r = await dialog.showOpenDialog(mainWin, { title: `A picture for ${m.name}`, buttonLabel: 'Use this picture', properties: ['openFile'], filters: [{ name: 'Pictures', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    let im = require('electron').nativeImage.createFromPath(r.filePaths[0]); if (im.isEmpty()) return { error: "That picture couldn't be opened." };
    if (im.getSize().width > 1280) im = im.resize({ width: 1280 });
    m.image = m.cover = 'data:image/jpeg;base64,' + im.toJPEG(82).toString('base64');
  }
  saveLib(); mergeMine(); return { game: myGame(m), lib };
});

function launchExternal(g) {
  const e = entry(g.id);
  if (e.exe && /^steam:\/\/rungameid\/\d+$/.test(e.exe)) { e.lastPlayed = Date.now(); saveLib(); shell.openExternal(e.exe); push('library', lib); return; } // Steam starts it
  if (!e.exe || !fs.existsSync(e.exe)) { push('external-missing', { id: g.id }); return; }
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
ipcMain.handle('restartToUpdate', () => {
  if (coreReady && autoUpdater) { quitting = true; return autoUpdater.quitAndInstall(); }
  if (uiNew) { pickUi(); uiNew = null; if (mainWin && !mainWin.isDestroyed()) { mainWin.loadURL('db10://launcher/index.html'); watchUi(); } }
});

/* ----- the tray icon: DB10 keeps running in the background for remote play ----- */
let tray = null, quitting = false;
function showMain() { if (!mainWin || mainWin.isDestroyed()) return createMain(); if (mainWin.isMinimized()) mainWin.restore(); mainWin.show(); mainWin.focus(); }
function quitAll() { quitting = true; app.quit(); }
function autostart(on) {
  if (process.platform === 'linux' || !app.isPackaged) return;
  try { app.setLoginItemSettings({ openAtLogin: !!on, openAsHidden: true, args: ['--hidden'] }); } catch { /* not allowed */ }
}
function trayMenu() {
  if (!tray) return;
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open DB10', click: showMain },
    { type: 'separator' },
    { label: 'Keep running when I close the window', type: 'checkbox', checked: lib.tray !== false, click: m => { lib.tray = m.checked; saveLib(); } },
    { label: 'Start DB10 when my PC starts', type: 'checkbox', checked: lib.autostart !== false, click: m => { lib.autostart = m.checked; saveLib(); autostart(m.checked); } },
    { type: 'separator' },
    { label: 'Quit DB10 (remote play stops)', click: quitAll },
  ]));
}
function makeTray() {
  try {
    const img = nativeImage.createFromPath(path.join(__dirname, 'ui', 'icon.png')).resize({ width: process.platform === 'darwin' ? 18 : 16, height: process.platform === 'darwin' ? 18 : 16 });
    tray = new Tray(img); tray.setToolTip('DB10: remote play is ready'); tray.on('click', showMain); tray.on('double-click', showMain); trayMenu();
  } catch { tray = null; }
  if (lib.autostart !== false) autostart(true);
}
ipcMain.handle('quitApp', () => quitAll());
// a new launcher version installs itself while DB10 sits in the tray: only when its window is closed, nobody is playing
// your PC and no game is running. It comes back quietly in the tray afterwards. Otherwise it waits (or you press Restart).
function silentUpdate() {
  clearTimeout(silentUpdate.t);
  if (!coreReady || !autoUpdater || quitting) return;
  const busy = (mainWin && !mainWin.isDestroyed() && mainWin.isVisible()) || share || nowPlaying || gameWins.size;
  if (busy) { silentUpdate.t = setTimeout(silentUpdate, 10 * 60e3); return; }
  lib.startHidden = true; saveLib(); quitting = true;
  try { autoUpdater.quitAndInstall(true, true); } catch { quitting = false; lib.startHidden = false; saveLib(); }
}
app.on('before-quit', () => { quitting = true; });
app.on('activate', showMain);

app.on('second-instance', () => { if (mainWin) { if (mainWin.isMinimized()) mainWin.restore(); mainWin.show(); mainWin.focus(); } });
app.whenReady().then(async () => {
  loadLib(); if (!lib.device) { lib.device = require('crypto').randomUUID(); saveLib(); } pickUi(); await loadCatalog(); serve(); createMain(); makeTray();
  setTimeout(checkUi, 8000); setInterval(checkUi, 30 * 60e3);
  if (autoUpdater && app.isPackaged && process.platform !== 'darwin') {
    autoUpdater.autoDownload = true;
    autoUpdater.on('update-available', i => push('update', { state: 'downloading', version: i.version }));
    autoUpdater.on('update-downloaded', i => { coreReady = true; push('update', { state: 'ready', version: i.version }); silentUpdate(); });
    autoUpdater.checkForUpdates().catch(() => {});
    setInterval(() => autoUpdater.checkForUpdates().catch(() => {}), 3 * 3600e3);
  }
});
app.on('window-all-closed', () => { if (quitting || lib.tray === false) app.quit(); });
