// Runs in each game window before the game: restores a newer cloud save, then switches on the mods picked in the launcher.
const { ipcRenderer } = require('electron');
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
