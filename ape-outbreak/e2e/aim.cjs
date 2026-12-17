// VR aim: with the controller held level and pointing straight ahead, the blaster and its shots point straight ahead
const { open, wait, check } = require('./lib.cjs');
(async () => {
  const { browser, page, errors } = await open('?emulate=quest&local&room=aim-' + Date.now());
  await page.click('text=Enter VR');
  await page.waitForFunction(() => window.__game && window.__game.renderer.xr.isPresenting && window.__game.t > 0.3, null, { timeout: 30000 });
  await page.evaluate(() => { const x = window.__xr; for (const c of [x.controllers.left, x.controllers.right]) { c.position.set(c === x.controllers.left ? -0.25 : 0.25, 1.3, -0.4); c.quaternion.set(0, 0, 0, 1); } });
  await wait(800);
  const r = await page.evaluate(() => {
    const g = window.__game, THREE = g.rig.position.constructor;
    const ray = g.renderer.xr.getController(1), grip = g.renderer.xr.getControllerGrip(1);
    const fwd = o => new THREE(0, 0, -1).applyQuaternion(o.getWorldQuaternion(new g.headQ.constructor()));
    const bl = new THREE(0, 0, -1).applyQuaternion(g.body.blasters[1].quaternion);
    return { aim: g.aimDir[1].toArray().map(v => +v.toFixed(2)), ray: fwd(ray).toArray().map(v => +v.toFixed(2)), grip: fwd(grip).toArray().map(v => +v.toFixed(2)), blaster: bl.toArray().map(v => +v.toFixed(2)) };
  });
  console.log(JSON.stringify(r));
  const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  check(d(r.aim, r.ray) < 0.05, 'shots follow the controller\'s pointing ray');
  check(d(r.blaster, r.ray) < 0.05, 'the blaster points along the controller\'s pointing ray');
  check(!errors.length, 'no console errors ' + errors.join(' | '));
  await browser.close();
  // flat screen: blasters point at the crosshair
  const f = await open('?local&room=aimf-' + Date.now());
  await f.page.click('text=Play');
  await f.page.waitForFunction(() => window.__game && window.__game.t > 0.5, null, { timeout: 30000 });
  const q = await f.page.evaluate(() => {
    const g = window.__game, THREE = g.rig.position.constructor;
    return [0, 1].map(i => new THREE(0, 0, -1).applyQuaternion(g.body.blasters[i].quaternion).dot(g.aimDir[i]));
  });
  check(q.every(d => d > 0.99), 'flat-screen blasters point at the crosshair (' + q.map(d => d.toFixed(2)) + ')');
  await f.browser.close();
})();
