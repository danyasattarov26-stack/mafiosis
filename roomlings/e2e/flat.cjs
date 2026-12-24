// the toy bedroom on a screen: loads, walk, grapple, hang and ride a zip line
const { open, wait, check, OUT } = require('./lib.cjs');
(async () => {
  const { browser, page, errors } = await open('?local&res=0.6');
  await page.waitForSelector('body.ready'); await page.screenshot({ path: OUT + '/title.png' });
  await page.click('#play');
  await page.waitForFunction(() => window.__game?.t > 1, null, { timeout: 60000 });
  await wait(3500); await page.evaluate(() => window.__game.closeMenu()); await wait(300);
  await page.screenshot({ path: OUT + '/flat.png' });
  const G = f => page.evaluate(f);
  const look = (p, y) => page.evaluate(([p, y]) => { const c = window.__game.controls; c.inp.pitch = p; c.inp.yaw = y; }, [p, y]);
  const shots = [[-0.15, 0.7], [-0.1, 2.3], [-0.1, -2.3], [0.1, -0.8]];
  for (let i = 0; i < 4; i++) { await look(...shots[i]); await wait(500); await page.screenshot({ path: OUT + `/flat${i}.png` }); }
  console.log(await G(() => JSON.stringify({ info: window.__game.renderer.info.render, pos: window.__game.flat.pos.toArray(), b: window.__game.room.world.bounds })));
  // walk
  const p0 = await G(() => window.__game.flat.pos.toArray()); await look(0, 0); await page.keyboard.down('KeyW'); await wait(1200); await page.keyboard.up('KeyW');
  const p1 = await G(() => window.__game.flat.pos.toArray()); check(Math.hypot(p1[0] - p0[0], p1[2] - p0[2]) > 1, 'walks');
  // grapple to the ceiling
  await G(() => { const g = window.__game; g.respawn(); g.controls.inp.pitch = 1.0; g.controls.inp.yaw = 0; }); await wait(400); await G(() => { window.__game.controls.fire = true; }); await wait(4500);
  const top = await G(() => [window.__game.flat.pos.y, window.__game.grapples[1].state]); check(top[0] > 5 && top[1] === 'on', 'grapple lifts to ' + top);
  await page.screenshot({ path: OUT + '/grapple.png' });
  await G(() => { window.__game.controls.fire = false; }); await wait(2500);
  // zip line between two aimed points, through the real buttons
  await G(() => { const g = window.__game; g.respawn(); }); await look(0.5, 0.2); await wait(400); await page.keyboard.press('KeyQ'); await wait(200);
  await look(0.02, 3.0); await wait(400); await page.screenshot({ path: OUT + '/pending.png' }); await page.keyboard.press('KeyQ'); await wait(300);
  check((await G(() => window.__game.zips.size)) === 1, 'zip line placed: ' + (await G(() => document.getElementById('say').textContent)));
  await G(() => { const g = window.__game, z = [...g.zips.values()][0].zip; g.flat.teleport(z.a.clone().lerp(z.b, 0.25).add(new z.a.constructor(0, -1, 0))); }); await wait(60);
  const r0 = await G(() => window.__game.flat.pos.toArray()); await page.keyboard.press('KeyE'); await wait(700);
  await page.screenshot({ path: OUT + '/ride.png' });
  const r1 = await G(() => [...window.__game.flat.pos.toArray(), !!window.__game.ride]); check(Math.hypot(r1[0] - r0[0], r1[2] - r0[2]) > 1.5, 'rides ' + r1);
  check(!errors.length, 'no console errors ' + errors.slice(0, 3)); await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
