// Auto borderless (Windows): turns a game's exclusive full screen or framed window into a borderless window that fills its monitor,
// so the overlay can show on top of it. Works from the outside, on the window only: nothing is loaded into the game.
const FRAME = 0x00C00000 | 0x00040000 | 0x00080000 | 0x00020000 | 0x00010000; // caption, sizing border, system menu, minimise, maximise
function makeApi(koffi) {
  const u = koffi.load('user32.dll'), k = koffi.load('kernel32.dll'), sh = koffi.load('shell32.dll');
  const RECT = koffi.struct('DB10_BRECT', { left: 'int32', top: 'int32', right: 'int32', bottom: 'int32' });
  koffi.struct('DB10_MONITORINFO', { cbSize: 'uint32', mon: RECT, work: RECT, flags: 'uint32' });
  return {
    addr: h => String(koffi.address(h)),
    fg: u.func('void* __stdcall GetForegroundWindow()'), alive: u.func('int __stdcall IsWindow(void* h)'), hung: u.func('int __stdcall IsHungAppWindow(void* h)'),
    pid: u.func('uint32 __stdcall GetWindowThreadProcessId(void* h, _Out_ uint32* p)'), rect: u.func('int __stdcall GetWindowRect(void* h, _Out_ DB10_BRECT* r)'),
    get: u.func('intptr __stdcall GetWindowLongPtrW(void* h, int i)'), set: u.func('intptr __stdcall SetWindowLongPtrW(void* h, int i, intptr v)'),
    pos: u.func('int __stdcall SetWindowPos(void* h, void* after, int x, int y, int w, int hh, uint32 f)'), show: u.func('int __stdcall ShowWindowAsync(void* h, int n)'),
    zoomed: u.func('int __stdcall IsZoomed(void* h)'), iconic: u.func('int __stdcall IsIconic(void* h)'), monitor: u.func('void* __stdcall MonitorFromWindow(void* h, uint32 f)'), monInfo: u.func('int __stdcall GetMonitorInfoW(void* m, _Inout_ DB10_MONITORINFO* i)'),
    cls: u.func('int __stdcall GetClassNameW(void* h, _Out_ uint16* s, int n)'),
    open: k.func('void* __stdcall OpenProcess(uint32 a, int i, uint32 pid)'), close: k.func('int __stdcall CloseHandle(void* h)'), image: k.func('int __stdcall QueryFullProcessImageNameW(void* p, uint32 f, _Out_ uint16* s, _Inout_ uint32* n)'),
    quns: sh.func('int __stdcall SHQueryUserNotificationState(_Out_ int* s)'),
    monSize: koffi.sizeof('DB10_MONITORINFO'),
  };
}
// changing a window waits for its program to answer, so it happens on another thread: a busy game can't freeze DB10
const setStyle = (a, h, v) => new Promise(ok => a.set.async(h, -16, v, () => ok()));
const wstr = (a, n) => String.fromCharCode(...a.slice(0, n));

// o: { koffi, altEnter(), ours() → Set of our own process ids, wants() → null or { on, match(exePath) }, say(state, exe) }
function createBorderless(o) {
  let w = null; const seen = new Map(); // window → what we did to it, and how it was
  const api = () => w || (w = makeApi.f || (makeApi.f = makeApi(o.koffi)));
  const exeOf = pid => { const a = api(), p = a.open(0x1000, 0, pid); if (!p) return ''; try { const b = new Array(1024).fill(0), n = [1024]; return a.image(p, 0, b, n) ? wstr(b, n[0]) : ''; } finally { a.close(p); } };
  const exclusive = () => { if (o.exclusiveTest) return o.exclusiveTest(); const s = [0]; return api().quns(s) === 0 && s[0] === 3; }; // Windows itself says: a full-screen Direct3D game owns the screen
  const style = h => Number(api().get(h, -16));
  function monitorOf(h) { const a = api(), i = { cbSize: a.monSize, mon: {}, work: {}, flags: 0 }; return a.monInfo(a.monitor(h, 2), i) ? i.mon : null; }
  async function strip(h, s) {
    const a = api(), m = monitorOf(h); if (!m) return false;
    if (!s.was) { const r = {}; a.rect(h, r); s.was = { style: style(h), r, zoomed: !!a.zoomed(h) }; }
    if (a.zoomed(h)) a.show(h, 9);
    await setStyle(a, h, style(h) & ~FRAME); if (!a.alive(h)) return false;
    a.pos(h, null, m.left, m.top, m.right - m.left, m.bottom - m.top, 0x20 | 0x4 | 0x200 | 0x4000);
    return !(style(h) & 0x00C00000); // still framed: the game runs as administrator, so Windows doesn't let us
  }
  function tick(now = Date.now()) {
    const a = api(), want = o.wants(); for (const [k, s] of seen) if (!a.alive(s.h)) seen.delete(k);
    if (!want) return;
    const h = a.fg(); if (!h || a.hung(h) || a.iconic(h)) return;
    const pid = [0]; a.pid(h, pid); if (o.ours().has(pid[0])) return;
    const id = a.addr(h); let s = seen.get(id); if (!s) seen.set(id, s = { h, since: now, tries: 0, enters: 0 });
    if (s.given || s.busy) return;
    const say = (state, once = true) => { if (once && s.said === state) return; s.said = state; o.say(state, exeOf(pid[0])); };
    if (exclusive()) {
      if (!want.on) return say('need');
      if (s.enterAt && now - s.enterAt < 3000) return; // give it time to change
      if (s.enters >= 2) { s.given = true; return say('refused'); } // it ignores Alt+Enter: only its own settings can change it
      s.enters++; s.enterAt = now; o.altEnter(); return;
    }
    if (!want.on) return;
    const left = s.enterAt && !s.done; // just came out of exclusive full screen
    if (!left && (now - s.since < 6000 || !want.match(exeOf(pid[0])))) return; // a normal window: only the game itself, and not a start-up window
    if (left && now - s.enterAt < 800) return;
    if (!(style(h) & 0x00C00000) && !left) return; // already borderless
    const c = new Array(64).fill(0), cn = wstr(c, a.cls(h, c, 64)); if (cn === '#32770') return; // a dialog box
    const r = {}; a.rect(h, r); if (!left && !s.done && (r.right - r.left < 900 || r.bottom - r.top < 500)) return; // a small start-up window
    if (s.tries >= 4) { s.given = true; return; } // it keeps putting its frame back
    s.tries++;
    s.busy = true; return strip(h, s).then(ok => { s.busy = false; if (s.undone) return; if (ok) { s.done = true; say('done'); } else { s.given = true; say('admin'); } });
  }
  function undo() { // switched off: framed windows go back to how they were
    if (!w) return; const a = w; for (const s of seen.values()) { s.undone = true; if (!s.was || !a.alive(s.h)) continue; const r = s.was.r; setStyle(a, s.h, s.was.style).then(() => { if (!a.alive(s.h)) return; a.pos(s.h, null, r.left, r.top, r.right - r.left, r.bottom - r.top, 0x20 | 0x4 | 0x200 | 0x4000); if (s.was.zoomed) a.show(s.h, 3); }); }
    seen.clear();
  }
  return { tick, undo, exclusive, exeOf, reset: () => seen.clear() };
}
module.exports = { createBorderless };
