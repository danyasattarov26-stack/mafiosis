// Copies the launcher's screens to the website (site/app/) so DB10 also works in a browser.
// Run after changing launcher/ui:  node tools/sync-web.mjs
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), ui = path.join(root, 'launcher/ui'), out = path.join(root, 'site/app');
for (const f of ['app.js', 'style.css', 'nostr.js', 'pad.js', 'clip.js', 'fx.js', 'pranks.js', 'pranks2.js', 'clipedit.js']) fs.copyFileSync(path.join(ui, f), path.join(out, f));
let html = fs.readFileSync(path.join(ui, 'index.html'), 'utf8');
html = html.replace('<html lang="en">', '<html lang="en" class="web">')
  .replace(/<meta http-equiv="Content-Security-Policy"[^>]*>\n?/, '')
  .replace('<script type="module" src="app.js"></script>', '<script src="web-bridge.js"></script>\n<script type="module" src="app.js"></script>')
  .replace('<title>DB10</title>', '<title>DB10</title>\n<link rel="icon" href="/img/db10-icon.png">\n<link rel="apple-touch-icon" href="/img/app/db10-180.png">\n<link rel="manifest" href="/img/app/db10.webmanifest">\n<meta name="apple-mobile-web-app-title" content="DB10">\n<meta name="apple-mobile-web-app-capable" content="yes">')
  .replace(/src="img\//g, 'src="/img/')
  .replace('</nav>', '</nav>\n  <a class="get-app" href="/launcher/">Get the launcher</a>');
fs.writeFileSync(path.join(out, 'index.html'), html);
console.log('site/app updated');
