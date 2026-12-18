// screenshots of the horror lobby and levels: node e2e/horrorShots.cjs [n...]
const { open, wait, OUT } = require('./lib.cjs');
const path = require('path');
const views = {
  0: [[0, 0.05]],
  1: [[-Math.PI / 2, 0], [-Math.PI / 2 - 0.5, 0.05]],
  2: [[-Math.PI / 2, 0], [-Math.PI / 2 + 0.6, 0]],
  3: [[-Math.PI / 2, -0.25], [-Math.PI / 2 + 0.9, -0.35]],
  4: [[0, 0.35], [0.6, 0.5]],
};
(async () => {
  const which = process.argv.slice(2).map(Number);
  for (const n of which.length ? which : [0, 1, 2, 3, 4]) {
    const { browser, page, errors } = await open(`?local&horror=${n}`);
    await page.click('text=Play');
    await page.waitForFunction(() => window.__horror, null, { timeout: 30000 });
    let i = 0;
    for (const [yaw, pitch] of [...views[n], ...(n ? [['monster']] : [])]) {
      await page.evaluate(([y, p]) => {
        const c = window.__game.controls, g = window.__game;
        if (y === 'monster') {
          // look at the first monster: the leviathan's eye, or a body's middle
          const mv = window.__horror.mv, t = new g.camera.position.constructor();
          if (mv.leviathan) mv.leviathan.eye.getWorldPosition(t);
          else { mv.group.children[0].getWorldPosition(t); t.y += window.__game.area === 'l4' ? 45 : 1.2; }
          const d = t.sub(g.camera.position);
          c.inp.yaw = Math.atan2(-d.x, -d.z); c.inp.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z)); if (mv.leviathan) c.inp.pitch = Math.max(c.inp.pitch, 0.12);
        } else { c.inp.yaw = y; c.inp.pitch = p; }
      }, [yaw, pitch]);
      await wait(2500);
      const f = path.join(OUT, `horror-${n}-${i++}.png`);
      await page.screenshot({ path: f });
      console.log(f);
    }
    const info = await page.evaluate(() => ({ area: window.__game.area, pos: window.__game.flat.pos.toArray().map(v => +v.toFixed(1)), calls: window.__game.renderer.info.render.calls }));
    console.log(n, JSON.stringify(info), errors.length ? 'ERRORS ' + errors.join(' | ') : 'no errors');
    await browser.close();
  }
})();
