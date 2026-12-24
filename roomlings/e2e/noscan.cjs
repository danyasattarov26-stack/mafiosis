// a headset with no room scan: it offers one, and the toy bedroom works; and the phone layout
const { open, wait, check, OUT } = require('./lib.cjs');
(async () => {
  const phone = (async () => { const { browser, page, errors } = await open('?local&res=0.6', { ctx: { viewport: { width: 740, height: 360 }, hasTouch: true, isMobile: true } });
    await page.waitForSelector('body.ready'); await page.screenshot({ path: OUT + '/phone-title.png' }); await page.click('#play'); await page.waitForFunction(() => window.__game?.t > 1, null, { timeout: 40000 }); await wait(500); await page.screenshot({ path: OUT + '/phone-menu.png' });
    await page.click('#menu .go'); await wait(500); await page.screenshot({ path: OUT + '/phone.png' }); check(!errors.length, 'phone: no errors ' + errors); await browser.close(); })();
  const { browser, page, errors } = await open('?emulate=quest&local&noscan', { ctx: { viewport: { width: 620, height: 380 } } });
  await page.waitForSelector('body.ready'); await page.click('text=Enter VR');
  await page.waitForFunction(() => window.__game?.panel.open && window.__game.page().title === 'Scan your room', null, { timeout: 40000 }); check(!(await page.evaluate(() => window.__game.sky.visible)), 'offers to scan, over passthrough');
  await page.screenshot({ path: OUT + '/noscan.png' });
  await page.evaluate(() => window.__game.act('capture')); await wait(400); check((await page.evaluate(() => window.__game.page().lines[1])).includes('Space setup'), 'says where to scan when the button cannot');
  await page.evaluate(() => window.__game.act('toy')); await page.waitForFunction(() => window.__game.stage === 'tiny', null, { timeout: 40000 }); await wait(1500);
  const y = await page.evaluate(() => window.__game.head.y); check(y > 0.8 && y < 3, 'tiny in the toy bedroom ' + y.toFixed(1)); await page.screenshot({ path: OUT + '/noscan-tiny.png' });
  check(!errors.length, 'no errors ' + errors); await browser.close(); await phone;
})().catch(e => { console.error(e); process.exit(1); });
