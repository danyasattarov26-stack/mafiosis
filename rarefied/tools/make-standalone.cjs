// Builds one self-contained HTML file of the game: sounds, the Nostr client and the favicon inlined,
// the leaderboard pointed at the live site. Usage: node tools/make-standalone.cjs out.html
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), out = process.argv[2] || 'rarefied-standalone.html';
const LIVE = 'https://rarefied-sigma.vercel.app/';
let html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const rep = (a, b) => { if (!html.includes(a)) throw new Error('missing: ' + a.slice(0, 60)); html = html.replace(a, b); };
const sounds = {};
for (const f of fs.readdirSync(path.join(root, 'sounds'))) if (f.endsWith('.mp3')) sounds[f.slice(0, -4)] = fs.readFileSync(path.join(root, 'sounds', f)).toString('base64');
const nostr = fs.readFileSync(path.join(root, 'vendor/nostr.js'), 'utf8');
const fav = 'data:image/png;base64,' + fs.readFileSync(path.join(root, 'icons/favicon-32.png')).toString('base64');
const touch = 'data:image/png;base64,' + fs.readFileSync(path.join(root, 'icons/apple-touch-icon.png')).toString('base64');
rep("const SCORES_API = 'api/scores';", `const SCORES_API = '${LIVE}api/scores';`);
rep("await import('./vendor/nostr.js')", "await import(URL.createObjectURL(new Blob([document.getElementById('nostr-src').textContent], { type: 'text/javascript' })))");
rep("fetch(`sounds/${name}.mp3`)", "fetch(`data:audio/mpeg;base64,${SOUND_DATA[name] || ''}`)");
rep("const SFX = {}, AMB = {};", "const SFX = {}, AMB = {};\nconst SOUND_DATA = JSON.parse(document.getElementById('sound-data').textContent);");
rep('<link rel="manifest" href="manifest.webmanifest">\n', '');
rep('href="icons/favicon-32.png"', `href="${fav}"`);
rep('href="icons/apple-touch-icon.png"', `href="${touch}"`);
const extra = `<script type="text/plain" id="nostr-src">${nostr.replace(/<\/script/gi, '<\\/script')}</script>\n<script type="application/json" id="sound-data">${JSON.stringify(sounds)}</script>\n`;
rep('<script type="application/json" id="rarefied-data">', extra + '<script type="application/json" id="rarefied-data">');
// the Install app item and challenge links make sense on the website only: point them there
rep("return `${location.origin}${location.pathname}?w=", "return `" + LIVE + "?w=");
fs.writeFileSync(out, html);
console.log(out, (fs.statSync(out).size / 1048576).toFixed(1) + ' MB');
