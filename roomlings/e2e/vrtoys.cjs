// a headset player changes size, grabs, throws and drives toys; a friend on a screen sees it all, plays with the same toys and shares their size
const { open, wait, check, OUT } = require('./lib.cjs');
const part = process.argv[2] || 'all';
(async () => {
  const small = { ctx: { viewport: { width: 560, height: 350 } } }, h = await open('?emulate=quest&local', small), H = (f, a) => h.page.evaluate(f, a);
  await h.page.waitForSelector('body.ready'); await h.page.click('text=Enter VR');
  await h.page.waitForFunction(() => window.__game?.stage === 'scan' && window.__game.panel.open && window.__game.page().title === 'Your room is ready', null, { timeout: 40000 });
  await H(() => { window.__xr.position.set(0.8, 1.6, 1); window.__xr.controllers.left.position.set(0.55, 1.1, 0.7); window.__xr.controllers.right.position.set(1.05, 1.1, 0.7); window.__game.act('shrink'); });
  await h.page.waitForFunction(() => window.__game.stage === 'tiny', null, { timeout: 40000 });
  const play = async s => { const t = await H(() => window.__game.t); await h.page.waitForFunction(x => window.__game.t > x, t + s, { timeout: 40000 }); };
  const stick = (i, x, y) => H(([i, x, y]) => window.__xr.controllers[i ? 'right' : 'left'].updateAxes('thumbstick', x, y), [i, x, y]);
  const hold = (i, b, v) => H(([i, b, v]) => window.__xr.controllers[i ? 'right' : 'left'].updateButtonValue(b, v), [i, b, v]);
  const sizeIs = s => h.page.waitForFunction(s => Math.abs(window.__game.size / s - 1) < 0.01, s, { timeout: 40000 }).then(() => true, () => false);
  const st = () => H(() => { const g = window.__game; return { s: +g.size.toFixed(3), eye: +(g.head.y - g.room.floor).toFixed(3), y: g.rig.scale.x, near: g.camera.near }; });
  // stick up and down, once the help that opens by itself is closed
  await h.page.waitForFunction(() => window.__game.panel.open, null, { timeout: 20000 }); await H(() => window.__game.closeMenu()); await play(0.3);
  if (part !== 'grab') { await stick(1, 0, 1); await play(0.7); await stick(1, 0, 0); const a = await st(); check(a.s < 0.75, 'right stick down shrinks ' + JSON.stringify(a));
  await stick(1, 0, -1); await play(0.4); await stick(1, 0, 0); const b = await st(); check(b.s > a.s, 'stick up grows ' + b.s);
  await H(() => { window.__game.respawn(); window.__game.setSize(0.08); }); check(await sizeIs(0.08), 'gets to 0.01x'); await play(0.6); const c = await st(); check(c.eye > 0.03 && c.eye < 0.4, 'eyes just off the floor ' + JSON.stringify(c)); await H(() => { window.__game.toast?.hide?.(); window.__xr.controllers.left.position.set(0.2, 1, 1.4); window.__xr.controllers.right.position.set(1.4, 1, 1.4); }); await play(0.2);
  // nothing may be cut off at any size: the far wall is still there, not the bare sky behind it
  const buf = await h.page.screenshot({ path: OUT + '/vr-001.png' }), px = await H(async b => { const i = new Image(); i.src = 'data:image/png;base64,' + b; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const x = c.getContext('2d'); x.drawImage(i, 0, 0); let n = 0; const d = x.getImageData(0, 0, i.width, i.height / 2).data; for (let k = 0; k < d.length; k += 4) if (Math.abs(d[k] - 247) < 8 && Math.abs(d[k + 1] - 202) < 10 && Math.abs(d[k + 2] - 138) < 14) n++; return n / (d.length / 4); }, buf.toString('base64')); check(px < 0.05, 'no part of the room is cut off at 0.01x: ' + (px * 100).toFixed(1) + '% bare');
  }
  await H(() => { window.__game.respawn(); window.__game.setSize(1); }); check(await sizeIs(1), 'back to toy size'); await H(() => window.__game.respawn()); await play(0.5);
  // a toy is out before the friend comes
  await H(() => window.__game.spawnToy('ball')); await play(0.8);
  await H(() => window.__game.act('invite')); await h.page.waitForFunction(() => window.__online.code && window.__online.room.connected(), null, { timeout: 30000 }); const code = await H(() => window.__online.code);
  const page = await h.ctx.newPage(), errs = [], F = (f, a) => page.evaluate(f, a); page.on('pageerror', e => errs.push(String(e))); page.on('console', m => m.type() === 'error' && !/WebSocket|wss|ERR/.test(m.text()) && errs.push(m.text()));
  await page.goto((process.env.RL_URL || 'http://localhost:5310/') + '?res=0.6&local'); await page.waitForSelector('body.ready'); await page.fill('#name', 'Buddy'); await page.fill('#code', code.toLowerCase()); await page.click('#join');
  await page.waitForFunction(() => /Found|Nobody/.test(document.querySelector('#msg').textContent), null, { timeout: 40000 }); await page.click('#play');
  await page.waitForFunction(() => window.__online.peers.size === 1 && window.__game.toys?.all.size === 1, null, { timeout: 40000 }); check(true, 'a friend who comes later gets the toy');
  const far = () => Promise.all([H(() => [...window.__game.toys.all.values()].map(t => [t.id, t.group.position.toArray()])), F(() => [...window.__game.toys.all.values()].map(t => [t.id, t.group.position.toArray()]))]).then(([x, y]) => Math.max(...x.map(([id, p]) => { const q = y.find(z => z[0] === id); return q ? Math.hypot(p[0] - q[1][0], p[1] - q[1][1], p[2] - q[1][2]) : 99; })));
  // grab with the grip and throw, reaching out
  if (part !== 'drive') {
  await H(() => window.__xr.controllers.right.position.set(1.05, 1, 0.35)); await play(0.2); await H(() => { const g = window.__game, t = [...g.toys.all.values()][0], p = g.toys.middle(t); g.loco.teleport(p.sub(g.hands[1].clone().sub(g.loco.origin)).add(new g.head.constructor(0, 0.4, 0.1))); }); await hold(1, 'squeeze', 1); await play(0.3); check(await H(() => !!window.__game.held[1]), 'grip picks up the ball ' + await H(() => { const g = window.__game, t = [...g.toys.all.values()][0], f = v => v.toArray().map(x => +x.toFixed(2)); return JSON.stringify({ hand: f(g.hands[1]), ball: f(g.toys.middle(t)), head: f(g.head), grip: g.vr.grip, big: g.toys.big(t), owner: t.owner === g.toys.me, busy: t.busy, menu: g.menuOpen, stage: g.stage, car: !!g.car, size: g.size }); }));
  const p0 = await H(() => [...window.__game.toys.all.values()][0].group.position.toArray());
  await H(() => { const c = window.__xr.controllers.right, g = window.__game; let k = 0; const f = () => { if (k++ < 6) { c.position.z -= 0.07; c.position.y += 0.03; setTimeout(f, 40); } else c.updateButtonValue('squeeze', 0); }; f(); }); await play(0.9); await hold(1, 'squeeze', 0);
  const p1 = await H(() => [...window.__game.toys.all.values()][0].group.position.toArray()); check(Math.hypot(p1[0] - p0[0], p1[2] - p0[2]) > 1, 'thrown ' + Math.hypot(p1[0] - p0[0], p1[2] - p0[2]).toFixed(1)); await play(1.5); await wait(800); const d1 = await far(); check(d1 < 0.8, 'friend sees it in the same place, off by ' + d1.toFixed(2));
  await H(() => window.__xr.controllers.right.position.set(1.05, 1.1, 0.7));
  // the friend kicks it off somewhere
  await F(() => { const g = window.__game, t = [...g.toys.all.values()][0]; g.closeMenu(); g.toys.take(t); t.body.setLinvel({ x: 3, y: 4, z: 2 }, true); }); await wait(3500); const own = await H(() => { const g = window.__game, t = [...g.toys.all.values()][0]; return t.owner !== g.toys.me; }); check(own && (await far()) < 0.8, 'the friend can take over the ball, off by ' + (await far()).toFixed(2));
  }
  if (part !== 'grab') {
  // drive
  await H(() => window.__game.respawn()); await play(0.4); await H(() => window.__game.spawnToy('buggy')); await play(1);
  await H(() => { const g = window.__game, t = [...g.toys.all.values()].find(t => t.m === 'buggy'), p = g.toys.middle(t).add(new g.head.constructor(1.6, 0.4, 0).applyQuaternion(t.group.quaternion)); g.loco.teleport(p.sub(g.hands[1].clone().sub(g.loco.origin))); }); await hold(1, 'squeeze', 1); await play(0.2); await hold(1, 'squeeze', 0); check(await H(() => !!window.__game.car), 'grip gets in the buggy');
  const c0 = await H(() => window.__game.car?.group.position.toArray()); await play(0.3); await h.page.screenshot({ path: OUT + '/vr-car.png' }); await stick(0, 0, -1); await play(0.8); await stick(0, 0, 0); const c1 = await H(() => [...window.__game.car.group.position.toArray(), window.__game.head.y]); check(Math.hypot(c1[0] - c0[0], c1[2] - c0[2]) > 1, 'left stick drives ' + Math.hypot(c1[0] - c0[0], c1[2] - c0[2]).toFixed(1));
  await wait(600); await F(() => { const g = window.__game, o = [...window.__online.peers.values()][0]; g.flat.teleport(o.head.clone().add(new o.head.constructor(-3.2, 0.4, -3.2))); g.controls.inp.yaw = Math.PI * 1.25; g.controls.inp.pitch = -0.15; }); await wait(1300); await page.screenshot({ path: OUT + '/friend-car.png' });
  await hold(1, 'a-button', 1); await play(0.2); await hold(1, 'a-button', 0); await play(0.8); check(await H(() => !window.__game.car), 'A gets out');
  // sizes across
  await H(() => { window.__game.respawn(); window.__game.setSize(3); }); await sizeIs(3); await wait(900); const fs = await F(() => [...window.__online.peers.values()][0].now.size); check(Math.abs(fs - 3) < 0.2 || fs > 1.5, 'friend sees the bigger size ' + fs.toFixed(2));
  }
  if (part !== 'drive') { await F(() => { window.__game.setSize(0.25); }); await page.waitForFunction(() => window.__game.size < 0.26, null, { timeout: 30000 }); await F(() => window.__game.act('give')); check(await sizeIs(0.25), 'a friend can hand out their size'); await wait(700); }
  await H(() => window.__game.toys.tidy()); await wait(700); check(await F(() => window.__game.toys.all.size) === 0, 'tidying up is seen by the friend');
  check(!h.errors.length && !errs.length, 'no console errors ' + h.errors.concat(errs).slice(0, 3)); process.exit();
})().catch(e => { console.error(e); process.exit(1); });
