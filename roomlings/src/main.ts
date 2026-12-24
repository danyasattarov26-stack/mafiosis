import { sound } from './audio';
import { Game, Source } from './game';
import { cleanCode, Online } from './net/online';

const canvas = document.getElementById('c') as HTMLCanvasElement, ui = document.getElementById('ui')!;
const $ = <T extends HTMLElement>(s: string) => document.querySelector(s) as T;
const q = new URLSearchParams(location.search);
const mem = { get: (k: string) => { try { return localStorage.getItem('roomlings:' + k); } catch { return null; } }, set: (k: string, v: string) => { try { localStorage.setItem('roomlings:' + k, v); } catch { /* private mode */ } } };

async function emulate() {
  if (!import.meta.env.DEV || q.get('emulate') !== 'quest') return;
  const { XRDevice, metaQuest3 } = await import('iwer');
  const dev = new XRDevice(metaQuest3); dev.installRuntime({ forceInstall: true });
  (window as any).__xr = dev;
  await (await import('./dev/fakeRoom')).install(dev);
}

async function boot() {
  await emulate();
  const xr = navigator.xr, can = (m: any) => (xr ? xr.isSessionSupported(m).catch(() => false) : Promise.resolve(false));
  const [ar, vr] = await Promise.all([can('immersive-ar'), can('immersive-vr')]);
  const hue = Number(mem.get('hue')) || Math.floor(Math.random() * 359) + 1; mem.set('hue', String(hue));
  const nameEl = $<HTMLInputElement>('#name'), codeEl = $<HTMLInputElement>('#code'), msg = $('#msg');
  nameEl.value = mem.get('name') || 'Tiny' + Math.floor(100 + Math.random() * 900);
  codeEl.value = cleanCode(q.get('room') || '');
  let online: Online | null = null, friend: Source | null = null;
  const main = $<HTMLButtonElement>('#play'), flat = $<HTMLButtonElement>('#flat'), join = $<HTMLButtonElement>('#join');
  const label = () => { main.textContent = ar || vr ? (friend ? 'Enter your friend\u2019s room' : 'Enter VR') : 'Play'; flat.hidden = !(ar || vr); };
  label();
  const me = () => { const n = nameEl.value.trim().slice(0, 12) || 'Tiny'; mem.set('name', n); return n; };
  const fail = (t: string) => { msg.textContent = t; for (const b of [main, flat, join]) b.disabled = false; };

  join.onclick = async () => {
    const code = cleanCode(codeEl.value);
    if (code.length !== 6) return fail('Room codes are 6 letters and numbers.');
    msg.textContent = 'Finding your friend\u2026'; for (const b of [main, flat, join]) b.disabled = true;
    online?.leave(); online = new Online(me(), hue);
    try { friend = await online.join(code); label(); fail('Found them! Ready when you are.'); }
    catch { online = null; friend = null; label(); fail('Nobody is in that room right now. Check the code, and that your friend is still playing.'); }
  };

  const go = async (mode: 'vr' | 'flat') => {
    for (const b of [main, flat, join]) b.disabled = true;
    const passthrough = mode === 'vr' && ar && !friend;
    let session: XRSession | null = null;
    if (mode === 'vr') {
      try { session = await xr!.requestSession(passthrough ? 'immersive-ar' : 'immersive-vr', { optionalFeatures: passthrough ? ['local-floor', 'plane-detection', 'mesh-detection'] : ['local-floor'] }); }
      catch (e) { console.warn(e); return fail('Your headset said no. Put it on, then try again.'); }
    }
    msg.textContent = 'Loading\u2026';
    try {
      const game = new Game(mode, canvas, ui, hue, passthrough ? 'scan' : 'tiny');
      game.ar = passthrough;
      online = online || new Online(me(), hue);
      online.name = online.room.me.name = me();
      online.attach(game);
      (window as any).__online = online;
      sound.unlock(); addEventListener('pointerdown', () => sound.unlock());
      if (session) {
        await game.renderer.xr.setSession(session);
        session.addEventListener('end', () => location.reload());
        session.addEventListener('selectstart', () => sound.unlock());
      }
      if (!passthrough) { await game.setSource(friend || { kind: 'bedroom' }); online.flush(); game.startTiny(); }
      $('#title').remove(); if (mode === 'flat') document.body.classList.add('playing');
      game.start();
      if (mode === 'flat') { const b = document.createElement('button'); b.id = 'menuBtn'; b.textContent = 'Menu'; b.onclick = () => (game.menuOpen ? game.closeMenu() : game.openMenu()); ui.appendChild(b); game.openMenu(); }
    } catch (e) { console.error(e); session?.end().catch(() => {}); fail('Something went wrong while loading. Reload the page and try again.'); }
  };
  main.onclick = () => go(ar || vr ? 'vr' : 'flat');
  flat.onclick = () => go('flat');
  document.body.classList.add('ready');
}
boot();
if (import.meta.env.PROD && 'serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
