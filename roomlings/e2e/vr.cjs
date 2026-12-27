// the headset flow through the emulator: passthrough, a scanned room, shrink, walk, grapple, zip line, ride, back to real size
const { open, wait, check, OUT } = require('./lib.cjs');
(async () => {
  const { browser, page, errors } = await open('?emulate=quest&local', { ctx: { viewport: { width: 620, height: 380 } } });
  const G = (f, a) => page.evaluate(f, a);
  await page.waitForSelector('body.ready'); await page.click('text=Enter VR');
  await page.waitForFunction(() => window.__game?.renderer.xr.isPresenting && window.__game.panel.open, null, { timeout: 30000 });
  // seconds of game time: this machine draws slowly, so the game runs in slow motion here
  const play = async s => { const t = await G(() => window.__game.t); await page.waitForFunction(x => window.__game.t > x, t + s, { timeout: 30000 }); };
  const hand = (i, p, q) => G(([i, p, q]) => { const c = window.__xr.controllers[i ? 'right' : 'left']; c.position.set(...p); if (q) c.quaternion.set(...q); }, [i, p, q]);
  const press = async (i, b, ms = 250) => { await G(([i, b]) => window.__xr.controllers[i ? 'right' : 'left'].updateButtonValue(b, 1), [i, b]); await wait(ms); await G(([i, b]) => window.__xr.controllers[i ? 'right' : 'left'].updateButtonValue(b, 0), [i, b]); await wait(120); };
  const hold = (i, b, v) => G(([i, b, v]) => window.__xr.controllers[i ? 'right' : 'left'].updateButtonValue(b, v), [i, b, v]);
  // turn the right controller so its real aim ray goes from the hand to a world point
  const aimAt = async p => { for (let k = 0; k < 4; k++) { await G(p => {
    const g = window.__game, V = g.head.constructor, Q = g.headQ.constructor, c = window.__xr.controllers.right;
    const want = new V(...p).sub(g.hands[1]).normalize().applyQuaternion(g.rig.quaternion.clone().invert()), have = g.aims[1].clone().applyQuaternion(g.rig.quaternion.clone().invert());
    const q = new Q().setFromUnitVectors(have, want).multiply(new Q(c.quaternion.x, c.quaternion.y, c.quaternion.z, c.quaternion.w)); c.quaternion.set(q.x, q.y, q.z, q.w);
  }, p); await wait(130); } };
  const button = async id => { const p = await G(id => { const g = window.__game, r = g.panel.rects.find(r => r.id === id), m = g.panel.mesh; if (!r) return null; m.updateWorldMatrix(true, false); return m.localToWorld(new g.head.constructor((r.x + r.w / 2) / 1024 - 0.5, 0.5 - (r.y + r.h / 2) / 1024, 0)).toArray(); }, id); if (!p) throw new Error('no button ' + id); await aimAt(p); await press(1, 'trigger'); };
  await G(() => { window.__xr.position.set(0.8, 1.6, 1); });
  await hand(0, [0.55, 1.1, 0.7]); await hand(1, [1.05, 1.1, 0.7]); await wait(900);
  const a = await G(() => { const g = window.__game; return { stage: g.stage, title: g.page().title, sky: g.sky.visible, alpha: g.renderer.getClearAlpha(), size: g.size, wire: !!g.wire?.visible }; });
  check(a.stage === 'scan' && a.title === 'Your room is ready' && !a.sky && a.wire && a.size === 8, 'passthrough shows the scan: ' + JSON.stringify(a));
  await G(() => window.__game.openMenu()); await wait(200); await page.screenshot({ path: OUT + '/vr-scan.png' });
  const seen = await G(() => window.__game.head.toArray());
  await button('shrink');
  await page.waitForFunction(() => window.__game.stage === 'shrinking', null, { timeout: 8000 }); await wait(500); await page.screenshot({ path: OUT + '/vr-shrink.png' });
  await page.waitForFunction(() => window.__game.stage === 'tiny', null, { timeout: 15000 }); await wait(900);
  const b = await G(() => { const g = window.__game; return { head: g.head.toArray(), sky: g.sky.visible, size: g.size, tris: g.source.data.idx.length / 3, floor: g.room.spawn.y }; });
  check(b.sky && b.size === 1 && b.head[1] - b.floor < 2 && Math.hypot(b.head[0] - seen[0], b.head[2] - seen[2]) < 3, 'tiny, where you stood: ' + JSON.stringify(b));
  await page.waitForFunction(() => window.__game.panel.open, null, { timeout: 15000 }); await wait(300); await page.screenshot({ path: OUT + '/vr-help.png' });
  await button('close'); check(!(await G(() => window.__game.panel.open)), 'help closes'); await wait(200); await page.screenshot({ path: OUT + '/vr-tiny.png' });
  await hand(0, [0.6, 1.45, 0.6]); await hand(1, [1.0, 1.45, 0.6]); await wait(400); await page.screenshot({ path: OUT + '/vr-hands.png' }); await hand(0, [0.55, 1.1, 0.7]); await hand(1, [1.05, 1.1, 0.7]);
  // stick walking
  const w0 = await G(() => window.__game.head.toArray()); await G(() => window.__xr.controllers.left.updateAxes('thumbstick', 0, -1)); await play(1.2); await G(() => window.__xr.controllers.left.updateAxes('thumbstick', 0, 0));
  const w1 = await G(() => window.__game.head.toArray()); check(w0[2] - w1[2] > 1.2, `stick walks forward ${(w0[2] - w1[2]).toFixed(1)}`);
  // A jumps, once per landing
  await G(() => window.__game.respawn()); await play(0.6); const j0 = await G(() => window.__game.head.y); let top = j0; await hold(1, 'a-button', 1); for (let i = 0; i < 14; i++) { await play(0.07); top = Math.max(top, await G(() => window.__game.head.y)); } await hold(1, 'a-button', 0); await play(1);
  check(top - j0 > 1 && top - j0 < 3 && Math.abs((await G(() => window.__game.head.y)) - j0) < 0.3, `A jumps ${(top - j0).toFixed(1)} and lands`);
  // grapple the ceiling
  await G(() => window.__game.respawn()); await play(0.5);
  const up = await G(() => { const h = window.__game.head; return [h.x + 1, 20, h.z - 4]; }); await aimAt(up); await hold(1, 'trigger', 1); await play(3.5);
  const c = await G(() => [window.__game.head.y, window.__game.grapples[1].state]); check(c[0] > 10 && c[1] === 'on', 'grapple lifts to ' + c); await page.screenshot({ path: OUT + '/vr-grapple.png' });
  await hold(1, 'trigger', 0); await play(2.5);
  const d = await G(() => window.__game.head.y); check(d < 6, 'lets go and lands at ' + d.toFixed(1));
  // hang a zip line with B at both ends, then ride it
  await G(() => window.__game.respawn()); await play(0.4);
  const pts = await G(() => { const g = window.__game, b = g.room.world.bounds; return [[b.max.x, 11, g.head.z + 3], [b.min.x, 5, g.head.z - 1]]; });
  await aimAt(pts[0]); await press(1, 'b-button'); await aimAt(pts[1]); await page.screenshot({ path: OUT + '/vr-pending.png' }); await press(1, 'b-button');
  check((await G(() => window.__game.zips.size)) === 1, 'zip line hangs');
  await G(() => { const g = window.__game, z = [...g.zips.values()][0].zip, V = g.head.constructor, t = z.a.clone().lerp(z.b, 0.2); const off = g.hands[1].clone().sub(g.loco.origin); g.loco.teleport(t.sub(off)); });
  await hold(1, 'squeeze', 1); await play(0.25); const r0 = await G(() => [...window.__game.head.toArray(), !!window.__game.ride]); await play(0.7); const r1 = await G(() => window.__game.head.toArray());
  check(r0[3] && Math.hypot(r1[0] - r0[0], r1[2] - r0[2]) > 2, `rides the line ${Math.hypot(r1[0] - r0[0], r1[2] - r0[2]).toFixed(1)}`); await page.screenshot({ path: OUT + '/vr-ride.png' }); await hold(1, 'squeeze', 0); await play(1.5);
  // back to real size, and small again
  await press(0, 'y-button'); await play(0.3); await button('grow'); await play(0.4);
  const e = await G(() => { const g = window.__game; return { stage: g.stage, sky: g.sky.visible, room: g.room.group.visible, size: g.size, zips: g.zips.size, head: g.head.toArray() }; });
  check(e.stage === 'big' && !e.sky && !e.room && e.size === 8 && Math.abs(e.head[0] - 6.4) < 0.3, 'back to real size: ' + JSON.stringify(e)); await play(0.4); await page.screenshot({ path: OUT + '/vr-big.png' });
  check(!errors.length, 'no console errors ' + errors.slice(0, 3)); await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
