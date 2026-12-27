// thumbs on glass: stick, look, grapple while aiming, zip line and ride buttons; upright phones; Android phones that claim VR
const { open, wait, check, OUT } = require('./lib.cjs'); const { devices } = require('playwright');
(async () => {
  const strip = d => { const { defaultBrowserType, ...c } = devices[d]; return c; };
  const x = await open('?local&res=0.5', { ctx: strip('iPhone SE landscape') }), p = x.page, G = (f, a) => p.evaluate(f, a);
  await p.waitForSelector('body.ready'); await p.screenshot({ path: OUT + '/to-title.png' });
  await p.tap('#flat'); await p.waitForFunction(() => window.__game?.t > 1, null, { timeout: 60000 }); await p.screenshot({ path: OUT + '/to-menu.png' });
  const fits = await G(() => { const r = document.querySelector('#menu .go').getBoundingClientRect(); return r.bottom <= innerHeight && document.querySelector('#menu').scrollHeight <= document.querySelector('#menu').clientHeight + 1; }); check(fits, 'menu fits a small phone');
  for (const [id, n] of [['sizes', 'size'], ['toys', 'toy']]) { await G(id => window.__game.act(id), id); await wait(200); const ok = await G(() => { const m = document.querySelector('#menu'); return m.scrollHeight <= m.clientHeight + 1 && m.getBoundingClientRect().bottom <= innerHeight; }); check(ok, n + ' menu fits too'); await p.screenshot({ path: OUT + `/touch-${n}.png` }); await G(() => window.__game.act('back')); }
  await p.locator('#menu .go').tap(); await wait(300);
  const cdp = await x.ctx.newCDPSession(p), T = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([id, x, y]) => ({ id, x, y })) });
  const mid = async s => { const b = await p.locator(s).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  const st = () => G(() => { const g = window.__game; return { p: g.flat.pos.toArray(), yaw: g.controls.inp.yaw, pitch: g.controls.inp.pitch, g: g.grapples[1].state, ride: !!g.ride, zips: g.zips.size }; });
  const look = (y, pi) => G(([y, pi]) => { const c = window.__game.controls; c.inp.yaw = y; c.inp.pitch = pi; }, [y, pi]);
  // both thumbs at once
  const a = await st(); await T('touchStart', [[1, 110, 230]]); await T('touchMove', [[1, 110, 180]]); await T('touchStart', [[1, 110, 180], [2, 380, 100]]); await T('touchMove', [[1, 110, 180], [2, 440, 100]]); await wait(900); const b = await st(); await T('touchEnd', []);
  check(Math.hypot(b.p[0] - a.p[0], b.p[2] - a.p[2]) > 1, 'left thumb walks'); check(Math.abs(b.yaw - a.yaw) > 0.1, 'right thumb looks');
  // hold grapple and slide to aim
  await G(() => window.__game.respawn()); await look(0, 1.0); await wait(300); const [gx, gy] = await mid('#b-grapple');
  await T('touchStart', [[3, gx, gy]]); await p.waitForFunction(() => window.__game.flat.pos.y > 2.5, null, { timeout: 15000 }).catch(() => {}); const c = await st(); await T('touchMove', [[3, gx - 40, gy]]); await wait(200); const d = await st(); await p.screenshot({ path: OUT + '/to-grapple.png' });
  check(c.g === 'on' && d.g === 'on' && c.p[1] > 2, 'grapple holds: ' + c.g + ' ' + c.p[1].toFixed(1)); check(Math.abs(d.yaw - c.yaw) > 0.05, 'aims while holding'); await T('touchEnd', []); await wait(400); check((await st()).g === 'idle', 'lets go');
  // zip line
  await G(() => window.__game.respawn()); await look(0.2, 0.5); await wait(1200); check(await p.locator('#b-ride.off').count() === 1, 'Ride hidden when there is nothing to ride');
  await p.tap('#b-zip'); await wait(200); check((await p.textContent('#b-zip')) === 'End here', 'zip button says what is next'); await look(3, 0.02); await wait(300); await p.screenshot({ path: OUT + '/to-zip.png' }); await p.tap('#b-zip'); await wait(300); check((await st()).zips === 1, 'zip line hung');
  await G(() => { const g = window.__game, z = [...g.zips.values()][0].zip; g.flat.teleport(z.a.clone().lerp(z.b, 0.25).add(new z.a.constructor(0, -1, 0))); }); await wait(60); { const [x, y] = await mid('#b-ride'); await T('touchStart', [[4, x, y]]); await T('touchEnd', []); } await wait(250); check((await st()).ride, 'rides'); await p.screenshot({ path: OUT + '/to-ride.png' });
  check(!x.errors.length, 'no errors ' + x.errors.slice(0, 3)); await x.browser.close();
  // upright: asks to turn, and can be told no
  const u = await open('?local&res=0.5', { ctx: strip('iPhone 13') }); await u.page.waitForSelector('body.ready'); await u.page.screenshot({ path: OUT + '/to-up-title.png' }); await u.page.tap('#flat'); await u.page.waitForFunction(() => window.__game?.t > 0.5, null, { timeout: 60000 }); await u.page.screenshot({ path: OUT + '/to-turn.png' });
  await u.page.tap('#upright'); await u.page.locator('#menu .go').tap(); await wait(300); await u.page.screenshot({ path: OUT + '/to-up.png' }); check(!u.errors.length, 'upright works'); await u.browser.close();
  // Android with VR and AR support still gets the phone game
  const n = await open('about', { ctx: strip('Pixel 7 landscape') }); await n.page.addInitScript(() => Object.defineProperty(navigator, 'xr', { value: { isSessionSupported: async () => true, addEventListener() {} } })); await n.page.goto(require('./lib.cjs').BASE + '?local'); await n.page.waitForSelector('body.ready');
  check((await n.page.textContent('#play')) === 'Scan my room', 'Android phone gets the phone start screen'); process.exit();
})().catch(e => { console.error(String(e)); process.exit(1); });
