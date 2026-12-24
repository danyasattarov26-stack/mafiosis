// CREDITS.md, ASSETS.md and every folder's CREDITS.md → public/credits.html, the credits page the game links to.
// node tools/credits.mjs   (run before a build)
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), pub = path.join(root, 'public');
const esc = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const line = s => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/https?:\/\/[^\s),]+[^\s),.]/g, u => `<a href="${u}" rel="noopener">${u.replace(/^https?:\/\//, '').slice(0, 60)}</a>`);
const html = md => md.split('\n').map(l => /^#+ /.test(l) ? `<h3>${line(l.replace(/^#+ /, ''))}</h3>` : /^\|[\s|-]+\|$/.test(l) ? '' : /^\|/.test(l) ? `<p>${l.split('|').slice(1, -1).map(c => line(c.trim())).join(' · ')}</p>` : /^- /.test(l) ? `<p>${line(l.slice(2))}</p>` : l.trim() ? `<p>${line(l.trim())}</p>` : '').join('\n');
const parts = [fs.readFileSync(path.join(root, 'CREDITS.md'), 'utf8'), fs.readFileSync(path.join(root, 'ASSETS.md'), 'utf8').split('## Not used')[0]];
for (const d of fs.readdirSync(path.join(pub, 'models'))) { const f = path.join(pub, 'models', d, 'CREDITS.md'); if (fs.existsSync(f)) parts.push(fs.readFileSync(f, 'utf8').replace(/^# .*/, `# models/${d}`)); }
parts.push(fs.readFileSync(path.join(pub, 'sounds/CREDITS.md'), 'utf8'));
fs.writeFileSync(path.join(pub, 'credits.html'), `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>GLR7 credits</title>
<style>body{margin:0;background:#0c0b10;color:#cfcad8;font:15px/1.55 system-ui,sans-serif}main{max-width:820px;margin:auto;padding:40px 20px 80px}h1{color:#fff;font-size:34px;line-height:1.1}h3{color:#fff;margin:34px 0 8px}p{margin:5px 0;overflow-wrap:anywhere}a{color:#ffb45c}code{color:#e9e4f2}</style>
<main><p><a href="./">← Back to the game</a></p><h1>Grand Lisbon Recreation 7: credits</h1><p>Thank you to everyone who shares their work. Open-source code licences: <a href="./THIRD-PARTY-NOTICES.md">THIRD-PARTY-NOTICES</a>.</p>
${parts.map(html).join('\n')}</main></html>`);
console.log('public/credits.html written');
