// One page per game (site/p/<id>.html): same player as g.html, but with that game's own name, home-screen icon
// (iPhone reads it from the page itself) and link preview. Run after changing games.json or g.html:  node tools/pages.mjs
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const site = path.join(path.dirname(fileURLToPath(import.meta.url)), '../site'), out = path.join(site, 'p');
const g0 = fs.readFileSync(path.join(site, 'g.html'), 'utf8'), { games } = JSON.parse(fs.readFileSync(path.join(site, 'games.json'), 'utf8'));
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const short = Object.entries(Function('return ' + g0.match(/const SHORT = (\{[\s\S]*?\});/)[1])());
fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out);
const v = JSON.parse(fs.readFileSync(path.join(site, 'vercel.json'), 'utf8')), rewrites = [];
for (const g of games) {
  if (g.id === 'glr7' || g.id === 'roomlings' || !fs.existsSync(path.join(site, `img/app/${g.id}-180.png`))) continue;
  const head = `<title>${esc(g.name)} · DB10</title>
<meta name="description" content="${esc(g.tagline)}">
<link rel="icon" href="/img/${g.id}-icon.png">
<link rel="apple-touch-icon" href="/img/app/${g.id}-180.png">
<link rel="manifest" href="/img/app/${g.id}.webmanifest">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="${esc(g.name)}">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="theme-color" content="#000000">
<meta property="og:title" content="${esc(g.name)}">
<meta property="og:description" content="${esc(g.tagline)}">
<meta property="og:image" content="https://db10.fun/${g.image}">`;
  fs.writeFileSync(path.join(out, `${g.id}.html`), g0.replace('<title>DB10</title>\n<link rel="icon" href="/favicon.png">', head));
  for (const s of new Set([g.id, ...short.filter(([, id]) => id === g.id).map(([k]) => k)])) rewrites.push({ source: '/' + s, destination: `/p/${g.id}.html` });
}
// Roomlings is served straight from its own site under db10.fun: iPhones block the camera inside a frame from another site
rewrites.push({ source: '/roomlings/:path*', destination: 'https://roomlings.vercel.app/:path*' });
v.rewrites = rewrites;
v.redirects = [['/glr', '/glr7/'], ['/lisbon', '/glr7/'], ['/gta7', '/glr7/'], ['/gta7/:path*', '/glr7/'], ['/sete-colinas', '/glr7/'], ['/roomlings', '/roomlings/']].map(([source, destination]) => ({ source, destination, permanent: false }));
v.headers = [...v.headers.filter(h => !h.source.startsWith('/glr7')), { source: '/glr7/assets/(.*)', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] }, { source: '/glr7/(models|data|sounds)/(.*)', headers: [{ key: 'Cache-Control', value: 'public, max-age=86400, stale-while-revalidate=604800' }] }];
fs.writeFileSync(path.join(site, 'vercel.json'), JSON.stringify(v, null, 2) + '\n');
console.log(rewrites.length, 'short links,', fs.readdirSync(out).length, 'pages');
