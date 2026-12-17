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
  if (process.env.APE_EXTRA) await require(process.env.APE_EXTRA)(page, check);
  check(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
