// Runs in each game window before the game: switches on the mods picked in the launcher.
const arg = process.argv.find(a => a.startsWith('--db10-mods='));
try {
  const m = arg && JSON.parse(arg.slice('--db10-mods='.length));
  if (m && m.key) localStorage.setItem(m.key, JSON.stringify(m.ids || []));
} catch { /* the game still runs without mods */ }
