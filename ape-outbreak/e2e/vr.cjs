// VR through the WebXR emulator: hands on the roof, slap backwards, lift; the gorilla flies forward
const { open, wait, check, OUT } = require('./lib.cjs');
(async () => {
  const { browser, page, errors } = await open('?emulate=quest&local&room=vr-' + Date.now());
  await page.click('text=Enter VR');
  await page.waitForFunction(() => window.__game && window.__game.renderer.xr.isPresenting && window.__game.t > 0.3, null, { timeout: 30000 });
  const frames = n => page.evaluate(n => new Promise(r => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
  const setHands = (l, r) => page.evaluate(([l, r]) => { const x = window.__xr; x.controllers.left.position.set(...l); x.controllers.right.position.set(...r); }, [l, r]);
  // settle with hands down on the roof, from the middle of the spawn roof
  await page.evaluate(() => { const g = window.__game; g.respawn(g.city.spawn.clone()); });
  await setHands([-0.25, 0.5, -0.5], [0.25, 0.5, -0.5]);
  await wait(1500);
  const before = await page.evaluate(() => window.__game.rig.position.toArray());
  const touching = await page.evaluate(() => window.__game.loco.touching.slice());
  check(touching[0] || touching[1], 'hands rest on the roof (' + touching + ')');
  // slap backwards over 4 frames, then lift (driven inside the page, one step per animation frame)
  await page.evaluate(() => new Promise(r => {
    const x = window.__xr; let i = 0;
    const f = () => {
      i++;
      if (i <= 4) { const z = -0.5 + 0.2 * i; x.controllers.left.position.set(-0.25, 0.5, z); x.controllers.right.position.set(0.25, 0.5, z); requestAnimationFrame(f); }
      else { x.controllers.left.position.set(-0.25, 1.3, 0.2); x.controllers.right.position.set(0.25, 1.3, 0.2); r(); }
    };
    requestAnimationFrame(f);
  }));
  const t0 = Date.now();
  let moved = 0;
  while (Date.now() - t0 < 1000) {
    await frames(1);
    const p = await page.evaluate(() => window.__game.rig.position.toArray());
    moved = Math.max(moved, before[2] - p[2]);
  }
  check(moved > 1, `rig moved forward ${moved.toFixed(2)} m within 1 s`);
  await page.screenshot({ path: OUT + '/vr.png' });
  // the computer: stand at it and type a room code with a fingertip
  await page.evaluate(() => { const g = window.__game, c = g.city.computer; g.respawn(c.clone().add(new c.constructor(0, 0, 0.75))); });
  await setHands([-0.3, 1.8, 0.1], [0.3, 1.8, 0.1]);
  await wait(800);
  console.log('at computer', await page.evaluate(() => window.__game.head.toArray().map(v => +v.toFixed(2)) + ' key ' + window.__computer.keyWorld('ROOM').toArray().map(v => +v.toFixed(2))));
  const handAt = (id, dy) => page.evaluate(([id, dy]) => {
    const g = window.__game, k = window.__computer.keyWorld(id);
    const w = k.clone().add(new k.constructor(0, 0.05 + dy, 0)).addScaledVector(g.aimDir[1], -0.06);
    return g.rig.worldToLocal(w).toArray();
  }, [id, dy]);
  for (const id of ['ROOM', 'Q', '7', 'ENTER']) {
    await setHands([-0.3, 1.8, 0.1], await handAt(id, 0.2)); await frames(4);
    await setHands([-0.3, 1.8, 0.1], await handAt(id, 0.035)); await frames(4);
    await setHands([-0.3, 1.8, 0.1], await handAt(id, 0.2)); await frames(4);
    if (process.env.APE_DEBUG) console.log(id, await page.evaluate(() => JSON.stringify([window.__game.head.toArray().map(v => +v.toFixed(2)), window.__game.loco.touching, window.__computer.term.text, window.__game.loco.vel.toArray().map(v => +v.toFixed(2))])));
  }
  await page.waitForFunction(() => window.__online.room.name === 'ape-priv-Q7', null, { timeout: 8000 }).catch(() => {});
  const rn = await page.evaluate(() => [window.__online.room.name, window.__computer.term.text]);
  check(rn[0] === 'ape-priv-Q7', 'typing Q7 on the computer joins ' + rn);
  await page.screenshot({ path: OUT + '/computer.png' });
  if (process.env.APE_EXTRA) await require(process.env.APE_EXTRA)(page, check);
  check(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
