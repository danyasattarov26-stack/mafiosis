// 10 players (9 stand-in gorillas with name tags) and 24 zombies: count draw calls and triangles per frame
const { open, wait, check, OUT } = require('./lib.cjs');
(async () => {
  const { browser, page, errors } = await open('?local&room=perf' + Date.now() % 100000);
  await page.click('text=Play');
  await page.waitForFunction(() => window.__game && window.__game.t > 0.5, null, { timeout: 30000 });
  await page.evaluate(() => {
    const g = window.__game, V = g.head.constructor, Q = g.headQ.constructor;
    const furs = ['brown', 'silver', 'ginger', 'cream', 'midnight', 'cocoa', 'frost', 'charcoal', 'brown'];
    const hats = ['cap', 'crown', 'viking', 'tophat', 'halo', 'party', 'chef', 'propeller', 'cowboy'];
    for (let i = 0; i < 9; i++) {
      const v = new g.body.constructor({ fur: furs[i], hat: hats[i], blaster: 'neon' });
      const a = i / 9 * Math.PI * 2, c = g.city.spawn.clone().add(new V(Math.cos(a) * 4, 0.85, Math.sin(a) * 4 - 2));
      v.setPose(c, new Q(), c.clone().add(new V(-0.3, -0.6, -0.3)), c.clone().add(new V(0.3, -0.6, -0.3)), g.city.spawn.y);
      v.showName('APE' + (100 + i));
      if (i % 3 === 0) v.setInfected(true);
      g.scene.add(v.group);
    }
    for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2; g.spawn(['shambler', 'runner', 'brute', 'climber', 'leaper'][i % 5], Math.cos(a) * 14, Math.sin(a) * 14); }
    g.safeT = 1e9;
    const info = g.renderer.info; info.autoReset = false;
    window.__perf = { calls: 0, tris: 0, maxCalls: 0, maxTris: 0, frames: 0 };
    g.onFrame(() => {
      const p = window.__perf;
      p.calls = info.render.calls; p.tris = info.render.triangles; p.frames++;
      if (p.frames > 3) { p.maxCalls = Math.max(p.maxCalls, p.calls); p.maxTris = Math.max(p.maxTris, p.tris); }
      info.reset();
    });
  });
  const views = [['over the city', 0, -0.1, null], ['at the stall and mirror', 0.5, -0.25, 'stall'], ['down a street', Math.PI / 2, 0, null]];
  const results = [];
  for (const [name, yaw, pitch, where] of views) {
    await page.evaluate(([yaw, pitch, where]) => {
      const g = window.__game;
      if (where === 'stall') { const s = g.city.stall; g.respawn(s.clone().add(new s.constructor(-1.5, 0, 3))); }
      else g.respawn(g.city.spawn.clone());
      g.controls.inp.yaw = yaw; g.controls.inp.pitch = pitch; window.__perf.maxCalls = 0; window.__perf.maxTris = 0; window.__perf.frames = 0;
    }, [yaw, pitch, where]);
    await wait(1500);
    const p = await page.evaluate(() => window.__perf);
    results.push(p);
    console.log(`${name}: ${p.maxCalls} draw calls, ${Math.round(p.maxTris / 1000)}k triangles (${p.frames} frames)`);
  }
  await page.screenshot({ path: OUT + '/perf.png' });
  const calls = Math.max(...results.map(r => r.maxCalls)), tris = Math.max(...results.map(r => r.maxTris));
  check(calls < 150, 'under 150 draw calls: ' + calls);
  check(tris < 400000, 'under 400k triangles: ' + tris);
  check(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
