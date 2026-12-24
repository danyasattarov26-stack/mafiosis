// the live site: loads clean, and two separate browsers meet over the internet by code
const { open, wait, check, OUT } = require('./lib.cjs');
(async () => {
  const small = { ctx: { viewport: { width: 640, height: 400 } } };
  const [a, b] = await Promise.all([open('?res=0.5', small), open('?res=0.5', small)]);
  for (const x of [a, b]) await x.page.waitForSelector('body.ready');
  await a.page.click('#play'); await a.page.waitForFunction(() => window.__game?.t > 0.5, null, { timeout: 60000 }); check(true, 'loads and plays');
  await a.page.evaluate(() => window.__game.act('invite'));
  await a.page.waitForFunction(() => window.__online.code && window.__online.room.connected(), null, { timeout: 30000 });
  const code = await a.page.evaluate(() => window.__online.code);
  await b.page.fill('#code', code); await b.page.click('#join');
  await b.page.waitForFunction(() => /Found|Nobody/.test(document.querySelector('#msg').textContent), null, { timeout: 45000 });
  const m = await b.page.textContent('#msg'); check(/Found/.test(m), 'joined over the internet: ' + m);
  if (/Found/.test(m)) { await b.page.click('#play'); await a.page.waitForFunction(() => window.__online.peers.size === 1, null, { timeout: 40000 }); check(true, 'they see each other'); }
  check(!a.errors.length && !b.errors.length, 'no console errors ' + a.errors.concat(b.errors).slice(0, 3)); process.exit();
})().catch(e => { console.error(String(e)); process.exit(1); });
