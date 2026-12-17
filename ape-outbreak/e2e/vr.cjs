// VR through the WebXR emulator: hands on the roof, slap backwards, lift; the gorilla flies forward
const { open, wait, check, OUT } = require('./lib.cjs');
(async () => {
  const { browser, page, errors } = await open('?emulate=quest&local&room=vr-' + Date.now());
  await page.click('text=Enter VR');
  await page.waitForFunction(() => window.__game && window.__game.renderer.xr.isPresenting && window.__game.t > 0.3, null, { timeout: 30000 });
  const frames = n => page.evaluate(n => new Promise(r => { let k = 0; const f = () => (++k >= n ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
  const setHands = (l, r) => page.evaluate(([l, r]) => { const x = window.__xr; x.controllers.left.position.set(...l); x.controllers.right.position.set(...r); }, [l, r]);
  // settle with hands down on the roof
  await setHands([-0.25, 0.5, -0.5], [0.25, 0.5, -0.5]);
  await wait(1500);
  const before = await page.evaluate(() => window.__game.rig.position.toArray());
  const touching = await page.evaluate(() => window.__game.loco.touching.slice());
  check(touching[0] || touching[1], 'hands rest on the roof (' + touching + ')');
  // slap backwards over 4 frames, then lift
  for (let i = 1; i <= 4; i++) { const z = -0.5 + 0.2 * i; await setHands([-0.25, 0.5, z], [0.25, 0.5, z]); await frames(1); }
  await setHands([-0.25, 1.3, 0.2], [0.25, 1.3, 0.2]);
  const t0 = Date.now();
  let moved = 0;
  while (Date.now() - t0 < 1000) {
    await frames(1);
    const p = await page.evaluate(() => window.__game.rig.position.toArray());
    moved = Math.max(moved, before[2] - p[2]);
  }
  check(moved > 1, `rig moved forward ${moved.toFixed(2)} m within 1 s`);
  await page.screenshot({ path: OUT + '/vr.png' });
  if (process.env.APE_EXTRA) await require(process.env.APE_EXTRA)(page, check);
  check(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
