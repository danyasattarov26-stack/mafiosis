// the room a headset scan turns into, from a few places: node e2e/room.cjs [turn]
const { open, wait, check, OUT } = require('./lib.cjs'); const T = process.argv[2] || '0.42';
(async () => {
  const { browser, page, errors } = await open(`?emulate=quest&local&turn=${T}`, { ctx: { viewport: { width: 900, height: 600 } } });
  await page.waitForSelector('body.ready');
  await page.evaluate(async t => {
    const [{ Game }, { fakeScan }, { buildRoom }] = await Promise.all([import('/src/game.ts'), import('/src/dev/fakeRoom.ts'), import('/src/room/scan.ts')]);
    const g = new Game('flat', document.getElementById('c'), document.getElementById('ui'), 200, 'tiny'), V = g.head.constructor, M = g.rig.matrix.constructor;
    const s = fakeScan(t), d = buildRoom({ meshes: s.meshes.map(m => ({ ...m, m: new M() })), planes: s.planes }, new V(0.8, 0, 1)); console.log(JSON.stringify(d.things));
    await g.setSource({ kind: 'scan', data: d }); const t0 = performance.now(); while (!g.room.light.ready) await new Promise(r => setTimeout(r, 50)); window.__took = Math.round(performance.now() - t0); g.room.light.finish(); g.room.light.onReady(); document.getElementById('title').remove(); g.fadeMat.opacity = 0; g.fadeMesh.visible = false; g.look();
    const at = (x, y, z) => new V(x, y, z).applyAxisAngle(new V(0, 1, 0), t).multiplyScalar(8);
    g.addZip({ id: 'a', a: at(-1.96, 1.9, 1.2), b: at(1.5, 0.75, -1.96), hue: 35 }, true);
    window.__shot = (p, q, f) => { const c = g.camera; c.fov = f; c.updateProjectionMatrix(); c.position.copy(at(...p)); c.lookAt(at(...q)); c.updateMatrixWorld(); g.me.group.visible = false; g.sky.position.copy(c.position); g.renderer.render(g.scene, c); return c.parent, g.renderer.domElement.toDataURL('image/jpeg', 0.88); };
  }, Number(T)); await wait(2500);
  console.log('light took', await page.evaluate(() => window.__took), 'ms');
  const V = [[[-1.72, 1.86, 0.78], [-1.72, 1.86, 1.05], 60], [[-1.4, 1.75, 0.55], [-1.75, 1.83, 0.95], 45], [[1.7, 1.7, 1.7], [-1, 0.6, -1], 75], [[-1.7, 1.7, -1.4], [1, 0.7, 1], 75], [[0.4, 0.15, 0.7], [-0.7, 0.5, -1.4], 80], [[-0.6, 1.4, 0.4], [-2, 1.5, 0.3], 70], [[-1.75, 1.95, 1.05], [-0.9, 1.6, 0.4], 60], [[1.3, 1.0, -1.6], [1.5, 0.75, -1.96], 60]];
  for (let i = 0; i < V.length; i++) { const u = await page.evaluate(v => window.__shot(...v), V[i]); require('fs').writeFileSync(OUT + `/room${i}.jpg`, Buffer.from(u.split(',')[1], 'base64')); }
  check(!errors.length, 'no errors ' + errors); await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
