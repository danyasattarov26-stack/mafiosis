// Lights Out, two apes on the local channel: city → lobby → level 1 → switches → caught → revived → exit → lobby → city
const { open, wait, check, OUT } = require('./lib.cjs');
const path = require('path');

const until = (page, fn, arg, ms = 30000) => page.waitForFunction(fn, arg, { timeout: ms, polling: 200 });

(async () => {
  const room = 'HZ' + Math.floor(Math.random() * 1e5);
  const A = await open(`?local&room=${room}`);
  const pageB = await A.ctx.newPage();
  const errorsB = [];
  pageB.on('console', m => { if (m.type() === 'error' && !/favicon|WebSocket|relay|wss:|net::ERR/i.test(m.text())) errorsB.push(m.text()); });
  pageB.on('pageerror', e => errorsB.push(String(e)));
  await pageB.goto(require('./lib.cjs').BASE + `?local&room=${room}`);
  const a = A.page, b = pageB;
  for (const p of [a, b]) { await p.click('text=Play'); await until(p, () => window.__online && window.__online.status !== 'connecting…'); }

  // A presses HORROR on the city computer
  await a.evaluate(() => __computer.press('HORROR'));
  await until(a, () => __game.area === 'hub' && __online.kind === 'horror');
  const code = await a.evaluate(() => __online.code);
  check(/^[A-Z0-9]{5}$/.test(code), 'HORROR takes A to the lobby, room code ' + code);
  check(await a.evaluate(() => __match.active === false), 'zombie waves pause in the lobby');
  await b.evaluate(c => __online.joinHorror(c), code);
  await until(b, () => __game.area === 'hub');
  await until(a, () => __online.playerCount() === 2 && __horror.hs.players.size === 2);
  check(true, 'B joins the lobby by code; 2 apes');

  // A starts level 1; both arrive
  await a.evaluate(() => { __horror.cv.press('L1'); });
  await wait(300);
  await a.evaluate(() => { __horror.cv.press('START'); });
  await until(a, () => __game.area === 'l1');
  await until(b, () => __game.area === 'l1');
  check(true, 'START puts both apes in LINE 9');
  await a.screenshot({ path: path.join(OUT, 'horror-e2e-start.png') });

  // keep the stretcher out of the way while A flips the switches
  await a.evaluate(() => { for (let k = 0; k < 3; k++) __horror.mons.hit(0, __horror.mons.t); });
  for (let i = 0; i < 3; i++) {
    // A flips the first two; B (not the host) flips the third, and the host must see it
    await (i < 2 ? a : b).evaluate(i => {
      const at = __horror.level.objectives[i].at, g = __game;
      // stand on a free spot about a metre from the switch
      for (const [dx, dz] of [[-0.9, 0], [0.9, 0], [0, 0.9], [0, -0.9], [-0.7, 0.7], [0.7, -0.7]]) {
        const p = at.clone(); p.x += dx; p.z += dz; p.y = at.y - 1.2;
        const c = p.clone(); c.y += 0.8;
        if (!g.world.resolveSphere(c, 0.35)) { g.respawn(p); return; }
      }
    }, i);
    await until(a, i => __horror.hs.objs[i].done, i, 8000).catch(() => {});
  }
  const done = await a.evaluate(() => __horror.hs.objs.map(o => o.done));
  check(done.every(Boolean), 'all 3 switches flipped, the third by B, seen on the host: ' + JSON.stringify(done));
  check(await a.evaluate(() => __horror.hs.exitOpen()), 'the exit opens');
  await until(b, () => window.__horror.hs.exitOpen(), null, 5000).catch(() => {});
  check(await b.evaluate(() => __horror.hs.exitOpen()), 'B sees the exit open too');

  // the stretcher catches A: jumpscare, then the cage
  await a.evaluate(() => { const m = __horror.mons.list[0]; m.state = 'patrol'; m.stunT = 0; m.immuneT = 0; m.pos.copy(__game.head).y -= 1.4; });
  await until(a, () => __horror.hs.caught.has(__match.myId), null, 5000).catch(() => {});
  const scare = await a.evaluate(() => __horror.scareT > 0 && __horror.face.visible);
  check(scare, 'the jumpscare face shows');
  await a.screenshot({ path: path.join(OUT, 'horror-e2e-caught.png') });
  await wait(500);
  const inCage = await a.evaluate(() => { const c = __horror.level.cage, h = __game.head; return h.x > c.min.x - 0.5 && h.x < c.max.x + 0.5 && h.z > c.min.z - 0.5 && h.z < c.max.z + 0.5; });
  check(inCage, 'A is in the cage');
  await a.evaluate(() => { const m = __horror.mons.list[0]; for (let k = 0; k < 3; k++) __horror.mons.hit(0, __horror.mons.t + 20 + k * 0.1); m.pos.set(m.pos.x + 30, m.pos.y, m.pos.z); });

  // B presses the revive button
  await b.evaluate(() => { const r = __horror.level.revive.clone(); r.z += 0.9; r.y -= 1.0; __game.respawn(r); });
  await until(a, () => !__horror.hs.caught.has(__match.myId), null, 8000).catch(() => {});
  check(await a.evaluate(() => !__horror.hs.caught.has(__match.myId) && !__horror.myCaught), 'B revives A');

  const coins0 = await a.evaluate(() => __meta.wallet.coins);
  // A walks out of the open exit: cleared, then both back in the lobby
  await a.evaluate(() => { const x = __horror.level.exit.clone(); x.x += 1.2; __game.respawn(x); });
  await until(a, () => __horror.hs.phase === 'cleared', null, 8000).catch(() => {});
  check(await a.evaluate(() => __horror.cleared.includes(1)), 'LEVEL 1 CLEARED (and remembered)');
  const got = await a.evaluate(c0 => ({ hat: __meta.wallet.owned.includes('hat:miner'), coins: __meta.wallet.coins - c0, horror: __meta.wallet.horror }), coins0);
  check(got.hat && got.coins === 60 && got.horror.includes(1), 'reward: miner hat and 60 coins ' + JSON.stringify(got));
  await until(b, () => __meta.wallet.owned.includes('hat:miner'), null, 5000).catch(() => {});
  check(await b.evaluate(() => __meta.wallet.owned.includes('hat:miner')), 'B earns the hat too');
  await until(a, () => __game.area === 'hub', null, 12000).catch(() => {});
  await until(b, () => __game.area === 'hub', null, 12000).catch(() => {});
  check(await a.evaluate(() => __game.area === 'hub') && await b.evaluate(() => __game.area === 'hub'), 'both back in the lobby');
  check(await a.evaluate(() => __horror.cv.term.cleared.includes(1)), 'level 2 unlocked on the lobby computer');

  // CITY: back to a public city room, zombies resume
  await a.evaluate(() => __horror.cv.press('CITY'));
  await until(a, () => __game.area === 'city' && __online.kind === 'public', null, 20000).catch(() => {});
  await wait(1500);
  check(await a.evaluate(() => __game.area === 'city' && __match.active && __online.kind === 'public'), 'CITY returns to a public city room with waves on');
  check(A.errors.length === 0, 'no errors on A ' + A.errors.join(' | '));
  check(errorsB.length === 0, 'no errors on B ' + errorsB.join(' | '));
  await A.browser.close();
})().catch(e => { console.error(e); process.exitCode = 1; process.exit(1); });
