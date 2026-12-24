// a headset host invites a screen player into the scanned room; both see each other, ropes and zip lines
const { open, wait, check, OUT } = require('./lib.cjs');
(async () => {
  const net = process.env.RL_NET ? '' : '&local';
  const small = { ctx: { viewport: { width: 640, height: 400 } } };
  const h = await open('?emulate=quest' + net, small);
  await h.page.waitForSelector('body.ready'); await h.page.click('text=Enter VR');
  await h.page.waitForFunction(() => window.__game?.stage === 'scan' && window.__game.panel.open && window.__game.page().title === 'Your room is ready', null, { timeout: 30000 });
  await h.page.evaluate(() => { window.__xr.position.set(0.8, 1.6, 1); window.__game.act('shrink'); });
  await h.page.waitForFunction(() => window.__game.stage === 'tiny', null, { timeout: 30000 });
  await h.page.evaluate(() => { const g = window.__game, V = g.head.constructor; const z = { id: 'first', a: new V(2, 10, 6), b: new V(-8, 5, 2), hue: 200 }; g.addZip(z, true); g.act('invite'); });
  await h.page.waitForFunction(() => window.__online.code && window.__online.room.connected(), null, { timeout: 30000 });
  const code = await h.page.evaluate(() => window.__online.code); console.log('code', code);
  const page = net ? await h.ctx.newPage() : (await open('', { browser: await require('playwright').chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] }), ...small })).page;
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto((process.env.RL_URL || 'http://localhost:5310/') + '?res=0.6' + net);
  await page.waitForSelector('body.ready'); await page.fill('#name', 'Buddy');
  await page.fill('#code', code.toLowerCase()); await page.click('#join');
  await page.waitForFunction(() => /Found|Nobody/.test(document.querySelector('#msg').textContent), null, { timeout: 60000 });
  check(/Found/.test(await page.textContent('#msg')), 'friend finds the room');
  await page.click('#play'); await page.waitForFunction(() => window.__game?.t > 1, null, { timeout: 30000 });
  await page.waitForFunction(() => window.__online.peers.size === 1, null, { timeout: 20000 }); await h.page.waitForFunction(() => window.__online.peers.size === 1, null, { timeout: 20000 });
  const f = await page.evaluate(() => ({ kind: window.__game.source.kind, tris: window.__game.source.data?.idx.length / 3, zips: [...window.__game.zips.keys()], names: [...window.__online.room.peers.values()].map(p => p.name) }));
  check(f.kind === 'scan' && f.zips.includes('first'), 'same scanned room, with its zip line: ' + JSON.stringify(f));
  // friend hangs one more and stands in front of the host
  await page.evaluate(() => { const g = window.__game, V = g.head.constructor; g.closeMenu(); const z = { id: 'second', a: new V(4, 9, 0), b: new V(-6, 6, 8), hue: 20 }; g.addZip(z, true); g.onZip(z); });
  await h.page.waitForFunction(() => window.__game.zips.has('second'), null, { timeout: 8000 }); check(true, 'host sees the new zip line');
  await page.evaluate(() => { const g = window.__game, o = [...window.__online.peers.values()][0]; g.flat.teleport(o.head.clone().add(new o.head.constructor(0.4, -0.6, -2.6))); g.controls.inp.yaw = Math.PI; g.controls.inp.pitch = 0; });
  await h.page.evaluate(() => window.__game.closeMenu()); await wait(2500);
  const gap = await h.page.evaluate(() => { const g = window.__game, p = [...window.__online.peers.values()][0]; return p.now.head.distanceTo(g.head); }); check(gap < 4, 'friend stands ' + gap.toFixed(1) + ' away');
  await h.page.screenshot({ path: OUT + '/host-sees.png' }); await page.screenshot({ path: OUT + '/friend-sees.png' });
  // host grows: friend sees a giant
  await h.page.evaluate(() => window.__game.grow()); await wait(1500);
  const s = await page.evaluate(() => [...window.__online.peers.values()][0].now.size); check(s > 6, 'host at real size looks like a giant: ' + s.toFixed(1)); 
  await page.evaluate(() => { const g = window.__game; g.controls.inp.pitch = 0.9; }); await wait(600); await page.screenshot({ path: OUT + '/giant.png' });
  await page.close(); await h.page.waitForFunction(() => window.__online.peers.size === 0, null, { timeout: 25000 }); check(true, 'leaving is noticed');
  // a wrong code
  check(!h.errors.length && !errs.length, 'no console errors ' + h.errors.concat(errs).slice(0, 3)); process.exit();
})().catch(e => { console.error(e); process.exit(1); });
