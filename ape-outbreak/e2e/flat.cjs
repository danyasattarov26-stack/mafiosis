// flat-screen play: run to a wall, climb it
const { open, wait, check, OUT } = require('./lib.cjs');
(async () => {
  const { browser, page, errors } = await open('?local&room=flat-' + Date.now());
  await page.click('text=Play');
  await page.waitForFunction(() => window.__game && window.__game.t > 0.5, null, { timeout: 30000 });
  // stand in the street facing the spawn building's west wall, hold W
  await page.evaluate(() => {
    const g = window.__game;
    g.flat.teleport(new g.head.constructor(-14.5, 0.45, 0));
    g.controls.inp.yaw = -Math.PI / 2; g.controls.inp.pitch = 0.2;
  });
  await page.keyboard.down('KeyW');
  await page.waitForFunction(() => window.__game.flat.pos.y > 8, null, { timeout: 20000 }).catch(() => {});
  const y = await page.evaluate(() => window.__game.flat.pos.y);
  check(y > 8, `climbed the wall (y = ${y.toFixed(2)})`);
  await wait(1500);
  await page.keyboard.up('KeyW');
  await page.evaluate(() => { window.__game.controls.inp.yaw = Math.PI * 0.75; window.__game.controls.inp.pitch = -0.15; });
  await wait(600);
  await page.screenshot({ path: OUT + '/flat.png' });
  // blasters: a shambler 10 m ahead on the roof bursts after a second of fire
  await page.evaluate(() => {
    const g = window.__game; g.respawn(g.city.spawn.clone()); g.safeT = 0; g.controls.inp.yaw = 0; g.controls.inp.pitch = -0.06;
    window.__bursts = 0; g.on('burst', () => window.__bursts++);
    window.__match.horde.list.length = 0; window.__match.horde.pending.length = 0;
    g.spawn('shambler', 0, -10);
  });
  await wait(300);
  await page.evaluate(() => { window.__game.controls.fire = true; });
  await wait(1200);
  await page.evaluate(() => { window.__game.controls.fire = false; });
  const bursts = await page.evaluate(() => window.__bursts);
  check(bursts >= 1, `shambler burst (${bursts})`);
  await page.screenshot({ path: OUT + '/blast.png' });
  const coins0 = await page.evaluate(() => window.__meta.wallet.coins);
  check(coins0 >= 1, 'bursting earns coins: ' + coins0);
  // the stall: earn enough for a cap, click its tile, then BUY
  await page.evaluate(() => {
    const g = window.__game, m = window.__meta;
    for (let i = 0; i < 12; i++) m.earn('wave');
    window.__match.horde.list.length = 0;
    const s = g.city.stall; g.respawn(s.clone().add(new s.constructor(0, 0, 1.6))); g.safeT = 5;
    g.controls.inp.yaw = 0; g.controls.inp.pitch = -0.75;
  });
  await wait(600);
  const clickTile = async id => {
    // a tap on the tile, as a phone would send it
    await page.evaluate(id => { const g = window.__game, v = window.__meta.stall.tileWorld(id).project(g.camera); g.controls.taps.push(new v.constructor(v.x, v.y, 0)); }, id);
    await wait(400);
  };
  await clickTile('hat:cap');
  await clickTile('BUY');
  const after = await page.evaluate(() => ({ coins: window.__meta.wallet.coins, owned: window.__meta.wallet.owned, hat: window.__game.me.look.hat }));
  check(after.owned.includes('hat:cap') && after.hat === 'cap', `bought and wearing a cap (${JSON.stringify(after)})`);
  await page.screenshot({ path: OUT + '/stall.png' });
  await page.reload();
  await page.click('text=Play');
  await page.waitForFunction(() => window.__game && window.__game.t > 0.5 && window.__meta, null, { timeout: 30000 });
  const kept = await page.evaluate(() => ({ hat: window.__game.me.look.hat, coins: window.__meta.wallet.coins }));
  check(kept.hat === 'cap' && kept.coins === after.coins, 'after a reload the cap is still worn: ' + JSON.stringify(kept));
  // standing still until a zombie gets me: the round ends
  await page.evaluate(() => { window.__game.safeT = 0; window.__game.spawn('runner', 2, -2); });
  await page.waitForFunction(() => window.__match.billboard.lines[0] === 'ROUND OVER', null, { timeout: 20000 }).catch(() => {});
  const lines = await page.evaluate(() => window.__match.billboard.lines);
  check(lines[0] === 'ROUND OVER', 'billboard: ' + lines.join(' / '));
  await page.evaluate(() => { const g = window.__game; g.controls.inp.yaw = Math.PI; g.controls.inp.pitch = 0.05; });
  await wait(500);
  await page.screenshot({ path: OUT + '/over.png' });
  if (process.env.APE_EXTRA) await require(process.env.APE_EXTRA)(page, check);
  check(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
