// Temporary: runs the lookup over a fixed sample of answers so it can be checked in one go.
const { explain: find } = require('../explain.js');
const D = require('../data.json');
module.exports = async (req, res) => {
  const from = +req.query.from || 0, count = Math.min(+req.query.count || 12, 25);
  let r = 7; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
  const picks = [['Dumbo Octopus', 'Name a sea creature', 'Sky'], ['Planes', 'Name a Disney or Pixar movie', 'Sky'], ['Mercury', 'Name a planet', 'Sky']];
  D.forEach((w, wi) => { const L = w.L.filter(l => !l[3]); for (let k = 0; k < (wi ? 12 : 120); k++) { const l = L[Math.floor(rnd() * L.length)]; const a = l[2][Math.floor(rnd() * Math.min(l[2].length, 30))]; picks.push([a[0], l[0], w.n]); } });
  const out = [];
  for (const [a, p, w] of picks.slice(from, from + count)) {
    await new Promise(r => setTimeout(r, 400));
    try { const x = await find(a, p, w); out.push(`${x.status} ${x.source || ''} | ${a} | ${p} [${w}] -> ${x.page ? `${x.page.title} — ${(x.page.description || '').slice(0, 70)} (n${x.best.name} c${x.best.ctx})` : ''}`); }
    catch (e) { out.push(`ERR | ${a} | ${e.message}`); }
  }
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).send(`total ${picks.length}\n` + out.join('\n'));
};
