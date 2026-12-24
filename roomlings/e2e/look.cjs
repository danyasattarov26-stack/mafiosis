// views of the bedroom and an avatar, for eyes only
const { open, wait, OUT } = require('./lib.cjs');
(async () => {
  const { browser, page } = await open('?local&res=0.8');
  await page.waitForSelector('body.ready'); await page.click('#play');
  await page.waitForFunction(() => window.__game?.t > 0.5, null, { timeout: 60000 }); await wait(3000);
  await page.evaluate(async () => {
    const g = window.__game, { Avatar } = await import('/src/render/avatar.ts'); g.closeMenu(); const V = g.head.constructor;
    g.renderer.setAnimationLoop(null);
    const a = new Avatar(20, false); g.scene.add(a.group); a.setName('Max'); await new Promise(r => setTimeout(r, 800));
    a.pose(new V(-0.5, 1.3, 3), new g.headQ.constructor(), [new V(-0.9, 0.9, 2.6), new V(0, 1.1, 2.4)], [new V(0, 0, -1), new V(0.3, 0.3, -1).normalize()]);
    window.__shot = (px, py, pz, tx, ty, tz) => { const c = g.camera; c.position.set(px, py, pz); c.lookAt(tx, ty, tz); g.me.group.visible = false; g.sky.position.copy(c.position); g.renderer.render(g.scene, c); return g.renderer.domElement.toDataURL('image/jpeg', 0.85); };
  });
  const V = [[17, 17, 15, -5, 2, -5], [-17, 16, -15, 8, 2, 6], [1.2, 1.5, 0.6, -0.5, 0.9, 3], [-6, 3, 3.5, -3.5, 0.6, 0.5], [2, 14, 1, 2, 0, 0.9]];
  for (let i = 0; i < V.length; i++) { const u = await page.evaluate(v => window.__shot(...v), V[i]); require('fs').writeFileSync(OUT + `/look${i}.jpg`, Buffer.from(u.split(',')[1], 'base64')); }
  await browser.close();
})();
