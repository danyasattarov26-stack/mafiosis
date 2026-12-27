// an iPhone-shaped browser with a pretend camera and motion sensors scans the toy bedroom, then plays in the result
const { open, wait, check, OUT } = require('./lib.cjs'); const { devices } = require('playwright');
(async () => {
  const { defaultBrowserType, ...ctx } = devices['iPhone 13 landscape'];
  const x = await open('?local&emulate=phone&res=1', { ctx }), p = x.page, G = (f, a) => p.evaluate(f, a);
  await p.waitForSelector('body.ready', { timeout: 60000 }); await p.screenshot({ path: OUT + '/ph-title.png' });
  check((await p.textContent('#play')) === 'Scan my room', 'offers to scan');
  await p.tap('#play'); await wait(200); await p.screenshot({ path: OUT + '/ph-intro.png' });
  await p.tap('#scan .go'); await p.waitForSelector('#scan .mark'); await wait(700);
  const say = () => p.textContent('#scansay');
  const at = async (a, name) => { await G(a => window.__phone.aim(...a), a); await wait(420); if (name) await p.screenshot({ path: OUT + `/${name}.png` }); await p.tap('#scan .mark'); await wait(60); };
  const R = [[-2.4, 0, -2.2], [2.4, 0, -2.2], [2.4, 0, 2.2], [-2.4, 0, 2.2]];
  for (let i = 0; i < 4; i++) await at(R[i], i === 2 && 'ph-corner');
  await p.tap('#scan .go'); await at([0.4, 2.5, -2.2], 'ph-ceiling');
  const add = async (t, a, b, top) => { await p.locator('#scan').getByRole('button', { name: t }).tap(); await at(a); await at(b); await at(top, 'ph-thing-' + t[0]); };
  await add('Bed', [-0.55, 0, 0], [-1.7, 0, 0], [-1.1, 0.5, 0]);
  await add('Table or desk', [2.1, 0, 1.5], [0.7, 0, 1.5], [1.4, 0.76, 1.5]);
  await add('Cupboard or shelf', [2.0, 0, -0.8], [2.0, 0, -1.6], [2.0, 1.3, -1.2]);
  await p.screenshot({ path: OUT + '/ph-things.png' }); await p.locator('#scan .things .go').tap();
  // look around in slow steps, as a person would
  for (let i = 0; i < 9; i++) { await G(a => { Object.assign(window.__phone.now, { yaw: a, pitch: -0.2 }); }, 3 + i * 0.17); await wait(430); }
  let n = 0; const t0 = Date.now();
  for (const pitch of [-0.75, -0.25, 0.25, 0.75]) for (let y = 0; y < 6.283; y += Math.abs(pitch) > 0.5 ? 0.7 : 0.5) { await G(([a, b]) => { Object.assign(window.__phone.now, { yaw: a, pitch: b }); }, [y, pitch]); await wait(420); if (n++ === 14) await p.screenshot({ path: OUT + '/ph-look.png' }); }
  for (let i = 0; i < 40; i++) { const m = await G(() => window.__scanner.missing); if (!m) break; await G(m => { Object.assign(window.__phone.now, { yaw: Math.atan2(-m[0], -m[2]), pitch: Math.asin(m[1]) }); }, m); await wait(500); }
  const pct = await say(); console.log(pct, Date.now() - t0, 'ms'); check(/done/.test(pct), 'whole room coloured: ' + pct);
  await p.locator('#scan .go').tap(); await p.waitForFunction(() => window.__game?.t > 1.2, null, { timeout: 60000 });
  const s = await G(() => { const s = window.__scan, c = s.plan.corners, [X, Z] = window.__phone.at; return { c: c.map(v => [+(v.x + X).toFixed(2), +(v.y + Z).toFixed(2)]), h: +s.plan.height.toFixed(2), f: s.focal, shots: s.shots, things: s.plan.things.map(t => [t.type, +t.h.toFixed(2)]), kb: Math.round(window.__game.source.data.photo?.jpg.length / 1024) }; });
  console.log(JSON.stringify(s));
  check(s.c.every(c => R.some(r => Math.hypot(c[0] - r[0], c[1] - r[2]) < 0.12)), 'corners within 12 cm'); check(Math.abs(s.h - 2.5) < 0.1, 'ceiling height'); check(Math.abs(s.f - 0.92) < 0.04, 'camera zoom worked out: ' + s.f); check(s.kb > 50, 'has pictures, KB ' + s.kb);
  await p.screenshot({ path: OUT + '/ph-menu.png' }); await p.locator('#menu .go').tap(); await wait(300);
  const look = (a, b) => G(([a, b]) => { const c = window.__game.controls; c.inp.yaw = a; c.inp.pitch = b; }, [a, b]);
  for (let i = 0; i < 4; i++) { await look(i * 1.57 + 0.4, 0.1); await wait(350); await p.screenshot({ path: OUT + `/ph-play${i}.png` }); }
  // from standing height, to compare with the real thing
  await G(() => { const g = window.__game; g.flat.frozen = true; g.flat.step = () => {}; g.flat.pos.y = 1.4 * 8; }); await look(0.5, -0.25); await wait(300); await p.screenshot({ path: OUT + '/ph-high.png' });
  check(!x.errors.length, 'no errors ' + x.errors.slice(0, 3)); 
  // a friend joins and gets the same room, pictures and all
  await G(() => window.__game.act('invite')); await p.waitForFunction(() => window.__online.code && window.__online.room.connected()); const code = await G(() => window.__online.code);
  const f = await x.ctx.newPage(); await f.goto(p.url().replace('&emulate=phone', '').replace('res=1', 'res=0.4')); await f.waitForSelector('body.ready'); await f.fill('#code', code); await f.tap('#join'); await f.waitForFunction(() => /Found/.test(document.querySelector('#msg').textContent), null, { timeout: 20000 }); await f.tap('#play'); await f.waitForFunction(() => window.__game?.t > 0.3, null, { timeout: 30000 });
  check(await f.evaluate(() => window.__game.source.data.photo?.jpg.length) === await G(() => window.__game.source.data.photo.jpg.length), 'a friend gets the pictures too'); await f.close();
  await p.reload(); await p.waitForSelector('body.ready', { timeout: 60000 }); check((await p.textContent('#play')) === 'Play in my room', 'remembers the room'); await p.screenshot({ path: OUT + '/ph-title2.png' });
  process.exit();
})().catch(e => { console.error(String(e)); process.exit(1); });
