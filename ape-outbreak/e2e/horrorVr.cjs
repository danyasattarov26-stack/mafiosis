// VR through the WebXR emulator: in the Lights Out lobby, press L1 and START on the hub computer with a fingertip
const { open, wait, check, OUT } = require('./lib.cjs');
(async () => {
  const { browser, page, errors } = await open('?emulate=quest&local&horror=0');
  await page.click('text=Enter VR');
  await page.waitForFunction(() => window.__game && window.__game.renderer.xr.isPresenting && window.__horror && window.__game.area === 'hub', null, { timeout: 30000 });
  const frames = n => page.evaluate(n => new Promise(r => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
  const setHands = (l, r) => page.evaluate(([l, r]) => { const x = window.__xr; x.controllers.left.position.set(...l); x.controllers.right.position.set(...r); }, [l, r]);
  await page.evaluate(() => { const g = window.__game, c = window.__horror.hv.hub.computer; window.__horror.addCleared([1]); g.respawn(c.clone().add(new c.constructor(0, 0, 0.75))); });
  await setHands([-0.3, 1.8, 0.1], [0.3, 1.8, 0.1]);
  await wait(800);
  const handAt = (id, dy) => page.evaluate(([id, dy]) => {
    const g = window.__game, k = window.__horror.cv.keyWorld(id);
    const w = k.clone().add(new k.constructor(0, 0.05 + dy, 0)).addScaledVector(g.aimDir[1], -0.06);
    return g.rig.worldToLocal(w).toArray();
  }, [id, dy]);
  for (const id of ['L1', 'START']) {
    await setHands([-0.3, 1.8, 0.1], await handAt(id, 0.2)); await frames(4);
    await setHands([-0.3, 1.8, 0.1], await handAt(id, 0.035)); await frames(4);
    await setHands([-0.3, 1.8, 0.1], await handAt(id, 0.2)); await frames(4);
  }
  await page.waitForFunction(() => window.__game.area === 'l1', null, { timeout: 8000 }).catch(() => {});
  check(await page.evaluate(() => window.__game.area === 'l1'), 'a fingertip on START starts LINE 9 in VR');
  await wait(1500);
  await page.screenshot({ path: OUT + '/horror-vr.png' });
  const calls = await page.evaluate(() => window.__game.renderer.info.render.calls);
  check(calls <= 120, 'VR draw calls in LINE 9: ' + calls);
  check(errors.length === 0, 'no console errors ' + errors.join(' | '));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
