// Runs in each game window before the game: restores a newer cloud save, then switches on the mods picked in the launcher.
const { ipcRenderer, contextBridge } = require('electron');
const gameArg = process.argv.find(a => a.startsWith('--db10-game='));
try {
  const saved = gameArg && ipcRenderer.sendSync('db10-save', gameArg.slice('--db10-game='.length));
  if (saved) { const o = JSON.parse(saved); localStorage.clear(); for (const [k, v] of Object.entries(o)) localStorage.setItem(k, v); }
} catch { /* play on with this PC's own progress */ }
const arg = process.argv.find(a => a.startsWith('--db10-mods='));
try {
  const m = arg && JSON.parse(arg.slice('--db10-mods='.length));
  if (m && m.key) localStorage.setItem(m.key, JSON.stringify(m.ids || []));
} catch { /* the game still runs without mods */ }
// The DB10 game kit: a game can check for window.DB10 and report scores and achievements to the player's DB10 account.
//   if (window.DB10) { DB10.submitScore('best', 1234); DB10.unlock('first-win'); const { name } = await DB10.player(); }
// Boards and achievements must be listed for the game in the store's games.json ("boards", "achievements").
try {
  const id = gameArg ? gameArg.slice('--db10-game='.length) : '';
  contextBridge.exposeInMainWorld('DB10', {
    launcher: true, game: id,
    submitScore: (board, score) => ipcRenderer.invoke('sdk', id, 'score', { board, score }),
    unlock: ids => ipcRenderer.invoke('sdk', id, 'achieve', { ids }),
    player: () => ipcRenderer.invoke('sdk', id, 'player'),
  });
} catch { /* the game runs without the kit */ }
// Games played on another site inside this window (a Patch play page) talk to the launcher with postMessage:
//   { db10: 'room', code }   the online room it's in, so friends see "Join duel"
//   { db10: 'score', board, score, unlock: [ids] }
try {
  const id = gameArg ? gameArg.slice('--db10-game='.length) : '';
  window.addEventListener('message', e => {
    const d = e.data; if (!d || typeof d !== 'object' || typeof d.db10 !== 'string' || e.source === window) return;
    if (d.db10 === 'room') ipcRenderer.send('game-room', id, typeof d.code === 'string' ? d.code : null);
    if (d.db10 === 'score') {
      if (typeof d.board === 'string' && Number.isFinite(d.score)) ipcRenderer.invoke('sdk', id, 'score', { board: d.board, score: d.score });
      if (Array.isArray(d.unlock) && d.unlock.length) ipcRenderer.invoke('sdk', id, 'achieve', { ids: d.unlock.filter(x => typeof x === 'string').slice(0, 10) });
    }
  });
} catch { /* the game runs without it */ }
