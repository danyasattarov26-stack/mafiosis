// Controllers (Xbox, PlayStation, Switch Pro, most USB/Bluetooth pads) on the device you play FROM:
// sticks and buttons turn into keys and mouse on the PC, using a preset per kind of game.
// Player 2 gets a different set of keys (arrows + Enter...), so split-screen games can tell the two apart.
// Standard pad buttons: 0 A/✕, 1 B/○, 2 X/□, 3 Y/△, 4 LB, 5 RB, 6 LT, 7 RT, 8 View/Share, 9 Menu/Options, 10 L-stick, 11 R-stick, 12-15 D-pad ↑↓←→
export const PAD_MAPS = {
  general: { name: 'General', ls: ['KeyW', 'KeyA', 'KeyS', 'KeyD'], rs: 'mouse',
    b: { 0: 'Space', 1: 'ShiftLeft', 2: 'KeyE', 3: 'KeyQ', 4: 'WU', 5: 'WD', 6: 'M2', 7: 'M0', 8: 'Tab', 9: 'Escape', 10: 'ControlLeft', 11: 'KeyC', 12: 'Digit1', 13: 'Digit3', 14: 'Digit4', 15: 'Digit2' } },
  drive: { name: 'Driving', ls: [null, 'ArrowLeft', null, 'ArrowRight'], rs: null,
    b: { 0: 'Space', 1: 'KeyC', 2: 'KeyR', 3: 'KeyC', 4: 'KeyZ', 5: 'KeyQ', 6: 'ArrowDown', 7: 'ArrowUp', 8: 'Tab', 9: 'Escape', 12: 'ArrowUp', 13: 'ArrowDown', 14: 'ArrowLeft', 15: 'ArrowRight' } },
  minecraft: { name: 'Minecraft', ls: ['KeyW', 'KeyA', 'KeyS', 'KeyD'], rs: 'mouse',
    b: { 0: 'Space', 1: 'ShiftLeft', 2: 'KeyQ', 3: 'KeyE', 4: 'WU', 5: 'WD', 6: 'M2', 7: 'M0', 8: 'F5', 9: 'Escape', 10: 'ControlLeft', 11: 'F5', 12: 'F5', 13: 'KeyQ', 14: 'WU', 15: 'WD' } },
  mouse: { name: 'Mouse only', ls: 'mouse', rs: null, b: { 0: 'M0', 1: 'M2', 9: 'Escape', 12: 'WU', 13: 'WD' } },
  // player 2: the other side of the keyboard, how most local multiplayer PC games set up the second player
  p2: { name: 'Player 2', ls: ['ArrowUp', 'ArrowLeft', 'ArrowDown', 'ArrowRight'], rs: null,
    b: { 0: 'Enter', 1: 'ShiftRight', 2: 'Slash', 3: 'Period', 4: 'Comma', 5: 'Quote', 6: 'ControlRight', 7: 'Numpad0', 8: 'Backspace', 9: 'Backspace', 12: 'ArrowUp', 13: 'ArrowDown', 14: 'ArrowLeft', 15: 'ArrowRight' } },
};
export const padName = id => /xbox|xinput|045e/i.test(id) ? 'Xbox controller' : /playstation|dualsense|dualshock|054c|wireless controller/i.test(id) ? 'PlayStation controller' : /switch|057e|pro controller/i.test(id) ? 'Switch controller' : 'controller';

// one per controller: call tick() about 60 times a second with the map to use; push() gets {t:'kd',c} / {t:'mr',x,y} … like the keyboard does
export function makePad(push) {
  const held = new Set(), want = new Map(); let fx = 0, fy = 0; const ax = new Map();
  const on = (c, v) => {
    if (!c) return; const k = c, was = held.has(k); if (v === was) return; v ? held.add(k) : held.delete(k);
    if (c === 'WU' || c === 'WD') { if (v) push({ t: 'mw', y: c === 'WU' ? -120 : 120 }); return; }
    if (c[0] === 'M' && c.length === 2) push({ t: v ? 'md' : 'mu', b: +c[1] }); else push({ t: v ? 'kd' : 'ku', c });
  };
  const stickKeys = (x, y, keys, id) => { // a stick as 4 keys, with a little give so it doesn't flicker at the edge
    const p = ax.get(id) || {}, th = (k, val, s) => { const lit = p[k] ? val > 0.3 : val > 0.45; p[k] = lit; if (keys[s]) want.set(keys[s], want.get(keys[s]) || lit); };
    th('u', -y, 0); th('l', -x, 1); th('d', y, 2); th('r', x, 3); ax.set(id, p);
  };
  const stickMouse = (x, y, fast) => {
    const dz = 0.14, f = v => { const a = Math.abs(v); return a < dz ? 0 : Math.sign(v) * ((a - dz) / (1 - dz)) ** 2; };
    fx += f(x) * (fast ? 26 : 17); fy += f(y) * (fast ? 26 : 17);
    const dx = Math.trunc(fx), dy = Math.trunc(fy); if (dx || dy) { fx -= dx; fy -= dy; push({ t: 'mr', x: dx, y: dy }); }
  };
  return {
    tick(gp, map) {
      if (!gp || !map) return;
      const a = gp.axes || [], bt = gp.buttons || [], val = i => (bt[i] ? (typeof bt[i] === 'object' ? (bt[i].pressed ? Math.max(bt[i].value || 0, 0.5) : bt[i].value || 0) : bt[i]) : 0);
      if (Array.isArray(map.ls)) stickKeys(a[0] || 0, a[1] || 0, map.ls, 'l'); else if (map.ls === 'mouse') stickMouse(a[0] || 0, a[1] || 0, val(10) > 0.5);
      if (Array.isArray(map.rs)) stickKeys(a[2] || 0, a[3] || 0, map.rs, 'r'); else if (map.rs === 'mouse') stickMouse(a[2] || 0, a[3] || 0, false);
      for (const [i, c] of Object.entries(map.b)) want.set(c, want.get(c) || val(+i) > 0.35);
      for (const c of held) if (!want.has(c)) want.set(c, false); // the map changed: let go of keys it no longer uses
      for (const [c, v] of want) on(c, v); want.clear();
    },
    release() { for (const c of [...held]) on(c, false); ax.clear(); fx = fy = 0; },
  };
}
