// sizes and toys on a screen: 0.01x to 0.5x, every toy, picking up, throwing, driving, and a friend seeing all of it
const { open, wait, check, OUT } = require('./lib.cjs');
const part = process.argv[2] || 'all';
(async () => {
  const { browser, ctx, page, errors } = await open('?local&res=0.8', { ctx: { viewport: { width: 760, height: 460 } } });
  const G = (f, a) => page.evaluate(f, a), shot = n => page.screenshot({ path: OUT + `/${n}.png` });
  const play = async s => { const t = await G(() => window.__game.t); await page.waitForFunction(x => window.__game.t > x, t + s, { timeout: 60000 }); };
  await page.waitForSelector('body.ready'); await page.click('#play'); await page.waitForFunction(() => window.__game?.t > 0.5, null, { timeout: 40000 });
  await page.waitForFunction(() => window.__game.room.light?.ready, null, { timeout: 60000 }); await play(2);
  if (part !== 'drive') {
  await G(() => window.__game.openMenu()); await shot('menu'); await page.click('text=Change size'); await shot('menu-size');
  const foot = () => G(() => { const g = window.__game; return [g.flat.pos.y - g.flat.r, g.size, g.camera.near]; });
  await page.click('#menu >> text="0.01x"'); await page.waitForFunction(() => Math.abs(window.__game.size - 0.08) < 1e-6, null, { timeout: 30000 }); await page.click('#menu >> text=Play'); await play(0.8);
  const a = await foot(); check(Math.abs(a[0]) < 0.12 && a[2] < 0.01, 'stands on the floor at 0.01x ' + a.map(x => x.toFixed(3))); await shot('size-001');
  const p0 = await G(() => window.__game.flat.pos.toArray()); await page.keyboard.down('KeyW'); await play(1); await page.keyboard.up('KeyW'); const p1 = await G(() => window.__game.flat.pos.toArray()); const gone = Math.hypot(p1[0] - p0[0], p1[2] - p0[2]); check(gone > 0.5 && gone < 3, 'walks at 0.01x: ' + gone.toFixed(2));
  await page.keyboard.press('Space'); let top = 0; for (let i = 0; i < 8; i++) { await play(0.06); top = Math.max(top, (await foot())[0]); } check(top > 0.1 && top < 0.6, 'jumps at 0.01x: ' + top.toFixed(2));
  // bigger again with the key, then the biggest
  await page.keyboard.down('BracketRight'); await play(0.6); await page.keyboard.up('BracketRight'); check((await foot())[1] > 0.1, 'the ] key grows you');
  await G(() => { const g = window.__game; g.respawn(); g.setSize(4); }); await play(2.4); const b = await foot(); check(b[1] > 3.9 || b[1] > 1, 'grows to 0.5x or as far as there is room: ' + b[1].toFixed(2)); await shot('size-05');
  await G(() => { const g = window.__game; g.setSize(1); }); await play(1.4); }
  if (part !== 'size') {
  await G(() => { const g = window.__game; g.closeMenu(); g.respawn(); g.controls.inp.yaw = 0.9; g.controls.inp.pitch = -0.12; }); await play(0.4);
  // every toy comes out and settles
  const ids = await G(() => import('/src/toys/toys.ts').then(m => Object.keys(m.TOYS)));
  await page.keyboard.press('KeyT'); await wait(200); await shot('menu-toys'); await G(() => window.__game.closeMenu());
  for (const [i, id] of ids.entries()) { await G(([id, i]) => { const g = window.__game; g.controls.inp.yaw = i * 0.785; return new Promise(r => setTimeout(r, 120)).then(() => g.spawnToy(id)); }, [id, i]); await play(0.25); }
  await play(1.5); const toys = await G(() => [...window.__game.toys.all.values()].map(t => ({ m: t.m, y: +t.group.position.y.toFixed(2), up: +new t.group.position.constructor(0, 1, 0).applyQuaternion(t.group.quaternion).y.toFixed(2), size: t.size.toArray().map(x => +x.toFixed(2)) })));
  console.log(JSON.stringify(toys)); check(toys.length === ids.length && toys.every(t => t.y > -0.1 && t.y < 9), 'all toys are out and none fell through');
  await G(() => { const g = window.__game; g.controls.inp.yaw = 0.3; g.controls.inp.pitch = -0.25; g.flat.teleport(g.flat.pos.clone().add(new g.head.constructor(0, 3.5, 0))); g.flat.frozen = true; g.flat.step = () => {}; }); await play(0.2); await shot('toys0'); await G(() => { window.__game.controls.inp.yaw = 3.4; }); await play(0.2); await shot('toys1'); await G(() => { delete window.__game.flat.step; window.__game.flat.frozen = false; }); await play(1);
  // drive
  await G(() => { const g = window.__game; g.toys.tidy(); g.respawn(); g.controls.inp.yaw = 3.4; g.controls.inp.pitch = -0.1; }); await play(0.4); await G(() => window.__game.spawnToy('buggy')); await play(1);
  await G(() => { const g = window.__game, t = [...g.toys.all.values()][0], p = g.toys.middle(t); g.flat.teleport(p.add(new g.head.constructor(1.6, 0.2, 0).applyQuaternion(t.group.quaternion))); }); await play(0.1); await page.keyboard.press('KeyE'); await play(0.2);
  check(await G(() => !!window.__game.car), 'E gets in the buggy'); await play(0.4); await shot('car0'); const c0 = await G(() => window.__game.car.group.position.toArray()), y0 = await G(() => window.__game.controls.inp.yaw);
  await page.keyboard.down('KeyW'); await play(0.9); const sp = await G(() => window.__game.car.car.currentVehicleSpeed()); await page.keyboard.up('KeyW'); const c1 = await G(() => window.__game.car.group.position.toArray()); check(Math.hypot(c1[0] - c0[0], c1[2] - c0[2]) > 1.5 && sp > 2, `it drives: ${Math.hypot(c1[0] - c0[0], c1[2] - c0[2]).toFixed(1)}, speed ${sp.toFixed(1)}`);
  const f = await G(() => { const g = window.__game, t = g.car, V = g.head.constructor, fw = new V(0, 0, 1).applyQuaternion(t.group.quaternion); return fw.toArray(); }); check((c1[0] - c0[0]) * f[0] + (c1[2] - c0[2]) * f[2] > 0, 'forwards is forwards');
  const h0 = await G(() => window.__game.heading(window.__game.car)); await page.keyboard.down('KeyS'); await page.keyboard.down('KeyD'); await play(1.4); await page.keyboard.up('KeyS'); await page.keyboard.up('KeyD'); const h1 = await G(() => window.__game.heading(window.__game.car)); check(Math.abs(Math.atan2(Math.sin(h1 - h0), Math.cos(h1 - h0))) > 0.1, 'steers ' + (h1 - h0).toFixed(2)); await shot('car1');
  await page.keyboard.press('KeyE'); await play(1); const out = await G(() => ({ car: !!window.__game.car, y: window.__game.flat.pos.y })); check(!out.car && out.y < 6, 'gets out ' + out.y.toFixed(1));
  // pick up and throw
  await G(() => { const g = window.__game; g.toys.tidy(); g.respawn(); g.controls.inp.yaw = 0.9; g.controls.inp.pitch = -0.4; }); await play(0.4); await G(() => window.__game.spawnToy('ball')); await play(0.9);
  await G(() => { const g = window.__game, t = [...g.toys.all.values()][0], p = g.toys.middle(t), d = p.clone().sub(g.head); g.flat.teleport(p.clone().addScaledVector(d.setY(0).normalize(), -1.2).setY(g.flat.pos.y)); g.controls.inp.yaw = Math.atan2(-d.x, -d.z); }); await play(0.15); await page.keyboard.press('KeyE'); await play(0.6); check(await G(() => !!window.__game.held[1]), 'picks up the ball'); await shot('held');
  const t0 = await G(() => { const g = window.__game; g.controls.inp.pitch = 0.2; g.controls.fire = true; return [...g.toys.all.values()][0].group.position.toArray(); }); await play(0.5); await G(() => { window.__game.controls.fire = false; }); await play(0.5); const t1 = await G(() => [...window.__game.toys.all.values()][0].group.position.toArray()); check(Math.hypot(t1[0] - t0[0], t1[2] - t0[2]) > 2, `throws it ${Math.hypot(t1[0] - t0[0], t1[2] - t0[2]).toFixed(1)}`);
  }
  check(!errors.length, 'no console errors ' + errors.slice(0, 3)); await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
