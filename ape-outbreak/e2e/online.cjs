// three pages in one room over the local transport: peers, zombies, infection, host handover
const { chromium } = require('playwright');
const { open, wait, check, OUT } = require('./lib.cjs');
(async () => {
  const room = 'T' + Math.floor(Math.random() * 1e6);
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: 640, height: 400 } });
  const pages = [], errors = [];
  for (let i = 0; i < 3; i++) {
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(String(e)));
    page.on('console', m => { if (m.type() === 'error' && !/favicon|WebSocket|net::ERR/i.test(m.text())) errors.push(m.text()); });
    await page.goto(require('./lib.cjs').BASE + `?local&res=0.35&room=${room}`);
    await page.waitForSelector('button:has-text("Play")');
    // a JS click: with three software-rendered pages, real input events wait seconds for the busy compositor
    await page.$eval('button:has-text("Play")', b => b.click());
    await page.waitForFunction(() => window.__online, null, { polling: 250, timeout: 20000 });
    pages.push(page);
    await wait(400);
  }
  await Promise.all(pages.map(p => p.waitForFunction(() => window.__online && window.__online.room.peers.size === 2, null, { polling: 250, timeout: 20000 }).catch(() => {})));
  const counts = await Promise.all(pages.map(p => p.evaluate(() => window.__online ? window.__online.room.peers.size : -1)));
  if (counts.includes(-1)) console.log('errors', errors);
  check(counts.every(c => c === 2), 'every page sees 2 others: ' + counts);
  await Promise.all(pages.map(p => p.waitForFunction(() => window.__online.remotes.size === 2 && [...window.__online.remotes.values()].every(r => r.seen), null, { polling: 250, timeout: 10000 }).catch(() => {})));
  const hosts = await Promise.all(pages.map(p => p.evaluate(() => window.__match.host)));
  check(hosts.filter(Boolean).length === 1, 'exactly one host: ' + hosts);
  const hi = hosts.indexOf(true);
  const host = pages[hi], others = pages.filter((_, i) => i !== hi);
  await host.evaluate(() => { const g = window.__game; g.spawn('shambler', 40, 40); g.spawn('shambler', -40, 40); g.spawn('brute', 40, -40); });
  await wait(1500);
  const lists = await Promise.all(pages.map(p => p.evaluate(() => window.__match.horde.list.map(z => [z.id, z.pos.x, z.pos.y, z.pos.z]))));
  const hostList = lists[hi];
  let match = hostList.length >= 3;
  for (const l of lists) for (const [id, x, y, z] of hostList) {
    const o = l.find(q => q[0] === id);
    if (!o || Math.hypot(o[1] - x, o[2] - y, o[3] - z) > 0.5) match = false;
  }
  check(match, `zombie lists match within 0.5 m (${lists.map(l => l.length)})`);
  // infection on one client shows on the others
  const victim = others[0];
  const vid = await victim.evaluate(() => { window.__match.infectMe(); return window.__match.myId; });
  await wait(1500);
  const seen = await Promise.all(pages.map(p => p.evaluate(id => !!window.__match.round.players.get(id)?.infected, vid)));
  check(seen.every(Boolean), 'infection shows on every page: ' + seen);
  const sizes = await Promise.all(pages.map(p => p.evaluate(() => window.__match.round.players.size)));
  check(sizes.every(n => n === 3), 'every page counts 3 players: ' + sizes);
  await others[1].screenshot({ path: OUT + '/online.png' });
  // close the host: the zombies and the wave carry on
  const before = await host.evaluate(() => ({ wave: window.__match.round.wave, ids: window.__match.horde.list.map(z => z.id) }));
  await host.close();
  await wait(3500);
  const after = await Promise.all(others.map(p => p.evaluate(() => ({ host: window.__match.host, wave: window.__match.round.wave, ids: window.__match.horde.list.map(z => z.id), peers: window.__online.room.peers.size }))));
  check(after.filter(a => a.host).length === 1, 'one new host: ' + after.map(a => a.host));
  check(after.every(a => a.peers === 1), 'both see one other');
  const nh = after.find(a => a.host) || after[0];
  check(nh.wave === before.wave, `same wave after handover (${before.wave} → ${nh.wave})`);
  check(nh.ids.length > 0 && before.ids.filter(id => nh.ids.includes(id)).length >= Math.min(3, before.ids.length) - 1, `zombies kept alive (${before.ids.length} → ${nh.ids.length})`);
  // proximity voice: a listener 10 m away hears, one 40 m away doesn't
  const [near, far] = others;
  const ids = await Promise.all(others.map(p => p.evaluate(() => window.__match.myId)));
  await near.evaluate(() => { const g = window.__game; g.respawn(new (g.head.constructor)(0, 15, 0)); window.__voiceIn = new Set(); });
  await far.evaluate(() => { const g = window.__game; g.respawn(new (g.head.constructor)(18, 0.1, 40)); window.__voiceIn = new Set(); });
  await wait(3000);
  const nearIn = await near.evaluate(() => [...(window.__voiceIn || [])]);
  const farIn = await far.evaluate(() => [...(window.__voiceIn || [])]);
  const dist = await near.evaluate(() => [...window.__online.remotes.values()].map(r => r.head.distanceTo(window.__game.head).toFixed(1)));
  check(farIn.includes(ids[0]) === false && nearIn.length === 0, `no one is in voice range of the far ape (${dist})`);
  await far.evaluate(() => { const g = window.__game; g.respawn(new (g.head.constructor)(8, 15, 6)); });
  await wait(3000);
  const nearIn2 = await near.evaluate(() => [...(window.__voiceIn || [])]);
  const farIn2 = await far.evaluate(() => [...(window.__voiceIn || [])]);
  check(nearIn2.includes(ids[1]) && farIn2.includes(ids[0]), `apes 10 m apart hear each other (${nearIn2.length}/${farIn2.length})`);
  const incoming = await near.evaluate(() => window.__voice.incoming.size);
  check(incoming >= 1, 'a positional voice plays: ' + incoming);
  if (process.env.APE_EXTRA) await require(process.env.APE_EXTRA)(others, check);
  check(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
