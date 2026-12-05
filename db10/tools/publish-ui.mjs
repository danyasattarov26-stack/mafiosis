// Publishes the launcher's screens (launcher/ui) as a live update: launchers download the changed files on their
// own, no reinstall. Run after changing launcher/ui, then commit and deploy the site:  node tools/publish-ui.mjs
// Bump MIN_CORE when the screens need something new from main.js/preload.js (then a normal launcher release is needed too).
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { fileURLToPath } from 'node:url';
const MIN_CORE = '1.5.0';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), ui = path.join(root, 'launcher/ui'), out = path.join(root, 'site/launcher/ui');
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
const old = (() => { try { return JSON.parse(fs.readFileSync(path.join(ui, 'ui.json'), 'utf8')); } catch { return { ui: 0, files: {} }; } })();
const files = {};
for (const f of walk(ui)) { const rel = path.relative(ui, f).split(path.sep).join('/'); if (rel === 'ui.json') continue; files[rel] = crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'); }
const same = JSON.stringify(files) === JSON.stringify(old.files) && old.minCore === MIN_CORE;
const version = JSON.parse(fs.readFileSync(path.join(root, 'launcher/package.json'), 'utf8')).version;
const m = same ? old : { ui: (old.ui || 0) + 1, minCore: MIN_CORE, label: `screens #${(old.ui || 0) + 1}`, built: new Date().toISOString(), core: version, files };
fs.writeFileSync(path.join(ui, 'ui.json'), JSON.stringify(m, null, 1));
fs.rmSync(out, { recursive: true, force: true });
for (const rel of Object.keys(files)) { const to = path.join(out, rel); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(path.join(ui, rel), to); }
fs.writeFileSync(path.join(out, 'ui.json'), JSON.stringify(m, null, 1));
console.log(same ? `no changes (ui ${m.ui})` : `published ui ${m.ui} (${Object.keys(files).length} files)`);
