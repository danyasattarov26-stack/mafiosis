/*
  Real online test: two separate browser sessions play a duel through the public Nostr relays
  (needs internet). NODE_PATH=$(npm root -g) node tests/online-relay.cjs [rounds]
*/
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..'), ROUNDS = +(process.argv[2] || 3);
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  const file = path.join(ROOT, url === '/' ? 'index.html' : url);
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': file.endsWith('.html') ? 'text/html; charset=utf-8' : file.endsWith('.js') ? 'text/javascript' : 'text/plain' });
  fs.createReadStream(file).pipe(res);
});
(async () => {
  await new Promise(r => server.listen(0, r));
  const base = `http://localhost:${server.address().port}/`;
  // In a sandbox behind a proxy, route the browser through it (the relay is reached over WebSockets).
  const px = process.env.HTTPS_PROXY || process.env.https_proxy;
  const u = px && new URL(px);
  const browser = await chromium.launch(u ? { proxy: { server: u.protocol + '//' + u.host, bypass: 'localhost,127.0.0.1', username: decodeURIComponent(u.username), password: decodeURIComponent(u.password) } } : {});
  const t0 = Date.now(), log = m => console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s  ${m}`);
  const errs = [];
  const open = async () => {
    const ctx = await browser.newContext({ viewport: { width: 360, height: 760 }, ignoreHTTPSErrors: !!u });
    const pg = await ctx.newPage();
    pg.on('pageerror', e => errs.push(String(e)));
    await pg.route(/fonts\.(googleapis|gstatic)\.com/, r => r.fulfill({ status: 200, body: '' }));
    await pg.goto(base); await pg.evaluate(() => { window.Rarefied.state.settings.auto = false; });
    return pg;
  };
  const host = await open(), guest = await open();
  await host.click('#start-friends'); await host.click('#kind-party'); await host.click('#mp-create');
  const code = (await host.textContent('#mp-code')).trim(); log('room ' + code);
  await guest.click('#start-friends'); await guest.fill('#mp-code-in', code); await guest.click('#mp-join');
  await host.waitForSelector('#mp-start:not([disabled])', { timeout: 60000 }); log('host sees friend: ' + await host.textContent('#mp-status'));
  log('guest: ' + await guest.textContent('#mp-status'));
  await host.click('#mp-start');
  for (let q = 0; q < ROUNDS; q++) {
    for (const pg of [host, guest]) await pg.waitForSelector('#answer:not([disabled])', { timeout: 60000 });
    log(`Q${q + 1}: ${await host.textContent('#prompt-text')} | guest: ${await guest.textContent('#prompt-text')}`);
    for (const [pg, i] of [[host, 0], [guest, -1]]) { await pg.fill('#answer', await pg.evaluate(i => window.Rarefied.sampleAnswer(window.Rarefied.state.mp.cur, i), i)); await pg.click('#submit'); }
    for (const pg of [host, guest]) await pg.waitForSelector('#mp-reveal:not([hidden])', { timeout: 60000 });
    log('both revealed');
    await guest.click('#mp-next'); await host.click('#mp-next');
  }
  log('ok, errors: ' + (errs.length ? errs.join(' | ') : 'none'));
  await browser.close(); server.close(); process.exit(errs.length ? 1 : 0);
})().catch(e => { console.error(e.message); process.exit(1); });
