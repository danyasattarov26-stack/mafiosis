// db10.fun/roomlings: the game runs inside DB10's page, VR is allowed there, and two players meet by code
const { open, wait, check, OUT } = require('./lib.cjs');
(async () => {
  const small = { ctx: { viewport: { width: 640, height: 400 } } };
  const [a, b] = await Promise.all([open('?res=0.5', small), open('?res=0.5', small)]);
  const frame = async x => { const h = await x.page.waitForSelector('iframe', { state: 'attached' }); const f = await h.contentFrame(); await f.waitForSelector('body.ready', { timeout: 60000 }); return f; };
  const [fa, fb] = await Promise.all([frame(a), frame(b)]);
  await a.page.screenshot({ path: OUT + '/db10.png' });
  const allow = await fa.evaluate(() => ['xr-spatial-tracking', 'microphone'].map(f => document.featurePolicy.allowsFeature(f))); check(allow.every(Boolean), 'VR and voice allowed in the frame ' + allow);
  await fa.click('#play'); await fa.waitForFunction(() => window.__game?.t > 0.5, null, { timeout: 60000 }); check(true, 'plays');
  await fa.evaluate(() => window.__game.act('invite'));
  await fa.waitForFunction(() => window.__online.code && window.__online.room.connected(), null, { timeout: 30000 });
  await fb.fill('#code', await fa.evaluate(() => window.__online.code)); await fb.click('#join');
  await fb.waitForFunction(() => /Found|Nobody/.test(document.querySelector('#msg').textContent), null, { timeout: 45000 });
  const m = await fb.textContent('#msg'); check(/Found/.test(m), 'joined: ' + m);
  if (/Found/.test(m)) { await fb.click('#play'); await fa.waitForFunction(() => window.__online.peers.size === 1, null, { timeout: 40000 }); check(true, 'they see each other'); }
  check(!a.errors.length && !b.errors.length, 'no console errors ' + a.errors.concat(b.errors).slice(0, 3)); process.exit();
})().catch(e => { console.error(String(e)); process.exit(1); });
