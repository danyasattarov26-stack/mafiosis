// draws the title picture and the app icons from the game itself
const { open, wait, OUT } = require('./lib.cjs'); const fs = require('fs');
(async () => {
  const { browser, page } = await open('?local&res=1');
  await page.waitForSelector('body.ready'); await page.click('#play');
  await page.waitForFunction(() => window.__game?.t > 0.5, null, { timeout: 60000 }); await wait(4000);
  await page.evaluate(async () => {
    const g = window.__game, { Avatar } = await import('/src/render/avatar.ts'), { Rope, ZipView } = await import('/src/render/lines.ts'); g.closeMenu(); const V = g.head.constructor, Q = g.headQ.constructor;
    while (!g.room.bake(50)); g.renderer.setAnimationLoop(null); g.me.group.visible = false;
    const a = new Avatar(30, false), b = new Avatar(200, false), r = new Rope(35); g.scene.add(a.group, b.group, r.group);
    await new Promise(r => setTimeout(r, 1000));
    const z = new ZipView({ id: 'x', a: new V(-1, 6.6, -9), b: new V(7, 2.6, 12), hue: 160 }); g.scene.add(z.group);
    const face = (x, y, z) => new Q().setFromUnitVectors(new V(0, 0, -1), new V(x, y, z).normalize());
    for (let i = 0; i < 90; i++) { a.pose(new V(1.8, 2.0, 5.2), face(-0.25, 0.1, 1), [new V(1.2, 1.5, 5.6), new V(2.45, 2.45, 5.35)], [new V(-0.3, 0, 1).normalize(), new V(0.5, 1, -0.4).normalize()]);
      b.pose(new V(3.7, 3.1, 1.5), face(-0.1, -0.1, 1), [new V(3.4, 4.05, 1.6), new V(4.1, 4.0, 1.5)], [new V(0, 0.2, 1).normalize(), new V(0, 0.2, 1).normalize()]); }
    r.show(a.muzzle[1], new V(8, 12, -3));
    window.__shot = (w, h, fov, p, t, q) => { const c = g.camera; g.renderer.setPixelRatio(1); g.renderer.setSize(w, h, false); c.fov = fov; c.aspect = w / h; c.updateProjectionMatrix(); c.position.set(...p); c.lookAt(...t); g.sky.position.copy(c.position); g.renderer.render(g.scene, c); return g.renderer.domElement.toDataURL('image/png', q); };
  });
  const take = async (name, ...v) => fs.writeFileSync(OUT + '/' + name, Buffer.from((await page.evaluate(v => window.__shot(...v), v)).split(',')[1], 'base64'));
  await take('art-title.png', 1920, 1080, 48, [1.0, 1.5, 11], [0.6, 2.4, 0]);
  await take('art-icon.png', 1024, 1024, 30, [1.0, 2.0, 8.6], [1.85, 1.85, 5.2]);
  await take('art-cover.png', 800, 1200, 48, [1.6, 1.7, 9.6], [2.3, 2.9, 3]);
  await browser.close();
})();
