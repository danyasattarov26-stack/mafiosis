const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const BASE = process.env.RL_URL || 'http://localhost:5310/';
const OUT = path.join(__dirname, 'out');
fs.mkdirSync(OUT, { recursive: true });
const wait = ms => new Promise(r => setTimeout(r, ms));

async function open(query = '', opts = {}) {
  const browser = opts.browser || await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-features=WebRtcHideLocalIpsWithMdns', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 680 }, ...(opts.ctx || {}) });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', m => { if (m.type() === 'error' && !/favicon|WebSocket|relay|wss:|net::ERR/i.test(m.text())) errors.push(m.text()); });
  page.on('pageerror', e => /onBaseLayerSet/.test(e.stack) /* the emulator's own */ || errors.push(String(e.stack || e)));
  await page.goto(BASE + query);
  return { browser, ctx, page, errors };
}

function check(ok, msg) {
  if (!ok) { console.error('FAIL: ' + msg); process.exitCode = 1; }
  else console.log('ok: ' + msg);
}

module.exports = { open, wait, check, OUT, BASE };
