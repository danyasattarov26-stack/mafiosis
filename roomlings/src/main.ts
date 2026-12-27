import { sound } from './audio';
import { Game, Source } from './game';
import { cleanCode, Online } from './net/online';
import { canScan, isPhone, Scanner } from './phone/scanner';
import { loadRoom, saveRoom } from './phone/store';
import type { RoomData } from './room/data';

const canvas = document.getElementById('c') as HTMLCanvasElement, ui = document.getElementById('ui')!;
const $ = <T extends HTMLElement>(s: string) => document.querySelector(s) as T;
const q = new URLSearchParams(location.search);
const mem = { get: (k: string) => { try { return localStorage.getItem('roomlings:' + k); } catch { return null; } }, set: (k: string, v: string) => { try { localStorage.setItem('roomlings:' + k, v); } catch { /* private mode */ } } };

async function emulate() {
  if (!import.meta.env.DEV) return;
  if (q.get('emulate') === 'phone') return (await import('./dev/fakePhone')).install();
  if (q.get('emulate') !== 'quest') return;
  const { XRDevice, metaQuest3 } = await import('iwer');
  const dev = new XRDevice(metaQuest3); dev.installRuntime({ forceInstall: true });
  (window as any).__xr = dev;
  await (await import('./dev/fakeRoom')).install(dev);
}

async function boot() {
  await emulate();
  const xr = navigator.xr, can = (m: any) => (xr ? xr.isSessionSupported(m).catch(() => false) : Promise.resolve(false));
  // Android phones say yes to VR and AR too, but the headset game can't be played on one
  const phone = isPhone(), [ar, vr] = phone ? [false, false] : await Promise.all([can('immersive-ar'), can('immersive-vr')]);
  let mine: RoomData | null = phone ? await loadRoom() : null;
  const hue = Number(mem.get('hue')) || Math.floor(Math.random() * 359) + 1; mem.set('hue', String(hue));
  const nameEl = $<HTMLInputElement>('#name'), codeEl = $<HTMLInputElement>('#code'), msg = $('#msg');
  nameEl.value = mem.get('name') || 'Tiny' + Math.floor(100 + Math.random() * 900);
  codeEl.value = cleanCode(q.get('room') || '');
  let online: Online | null = null, friend: Source | null = null;
  const main = $<HTMLButtonElement>('#play'), flat = $<HTMLButtonElement>('#flat'), join = $<HTMLButtonElement>('#join'), again = $<HTMLButtonElement>('#again');
  const label = () => {
    again.hidden = !(phone && mine && !friend && canScan());
    if (phone && !friend && (mine || canScan())) { main.textContent = mine ? 'Play in my room' : 'Scan my room'; flat.textContent = 'Play in the toy bedroom'; flat.hidden = false; return; }
    if (phone) { main.textContent = friend ? 'Enter your friend\u2019s room' : 'Play'; flat.hidden = true; return; }
    main.textContent = ar || vr ? (friend ? 'Enter your friend\u2019s room' : 'Enter VR') : 'Play'; flat.hidden = !(ar || vr); };
  label();
  const me = () => { const n = nameEl.value.trim().slice(0, 12) || 'Tiny'; mem.set('name', n); return n; };
  const fail = (t: string) => { msg.textContent = t; for (const b of [main, flat, join, again]) b.disabled = false; };

  join.onclick = async () => {
    const code = cleanCode(codeEl.value);
    if (code.length !== 6) return fail('Room codes are 6 letters and numbers.');
    msg.textContent = 'Finding your friend\u2026'; for (const b of [main, flat, join, again]) b.disabled = true;
    online?.leave(); online = new Online(me(), hue);
    try { friend = await online.join(code); label(); fail('Found them! Ready when you are.'); }
    catch { online = null; friend = null; label(); fail('Nobody is in that room right now. Check the code, and that your friend is still playing.'); }
  };

  const scan = async () => {
    const r = await new Scanner(document.body).run();
    if (!r) return;
    mine = r; label();
    try { await saveRoom(r); navigator.storage?.persist?.().catch(() => {}); } catch (e) { console.warn('not saved', e); }
    go('flat', mine);
  };
  const go = async (mode: 'vr' | 'flat', own: RoomData | null = null) => {
    for (const b of [main, flat, join, again]) b.disabled = true;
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
      if (!passthrough) { await game.setSource(friend || (own ? { kind: 'scan', data: own } : { kind: 'bedroom' })); online.flush(); game.startTiny(); }
      $('#title').remove(); if (mode === 'flat') document.body.classList.add('playing');
      game.start();
      if (mode === 'flat') { const b = document.createElement('button'); b.id = 'menuBtn'; b.textContent = 'Menu'; b.onclick = () => (game.menuOpen ? game.closeMenu() : game.openMenu()); ui.appendChild(b); game.openMenu(); }
    } catch (e) { console.error(e); session?.end().catch(() => {}); fail('Something went wrong while loading. Reload the page and try again.'); }
  };
  main.onclick = () => { if (phone && !friend && !mine && canScan()) scan(); else go(ar || vr ? 'vr' : 'flat', friend ? null : mine); };
  again.onclick = scan;
  const app = matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches || (navigator as any).standalone;
  if (phone && !app) $('#app').hidden = false;
  if (phone && !/Android/.test(navigator.userAgent)) $('#app').textContent = 'Want it like an app? In Safari, tap Share, then Add to Home Screen.';
  if (phone) {
    document.body.classList.add('phone');
    $('#upright').onclick = () => document.body.classList.add('upright');
    // a second tap or a pinch must not zoom the page while playing
    for (const e of ['gesturestart', 'dblclick']) document.addEventListener(e, x => x.preventDefault(), { passive: false });
  }
  flat.onclick = () => go('flat');
  document.body.classList.add('ready');
}
boot();
if (import.meta.env.PROD && 'serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
