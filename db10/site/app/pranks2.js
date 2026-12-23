// More drawn pranks, same shape as pranks.js: make(w, h, extra, face) → draw(c, w, h, t, len). face: { name, img } of whoever is at this screen.
const { sin, cos, min, max, abs, PI, random, floor } = Math;
const sat = v => max(0, min(1, v)), ease = v => { v = sat(v); return v * v * (3 - 2 * v); }, mix = (a, b, k) => a + (b - a) * k;
const back = v => { v = sat(v) - 1; return 1 + 2.4 * v * v * v + 1.4 * v * v; }; // a little past the end, then settles
const font = (px, w = 600) => `${w} ${Math.round(px)}px "Segoe UI",system-ui,sans-serif`;
const box = (c, x, y, w, h, r, fill) => { c.beginPath(); c.roundRect(x, y, w, h, r); c.fillStyle = fill; c.fill(); };
const oval = (c, x, y, a, b, fill, rot = 0) => { c.beginPath(); c.ellipse(x, y, a, b, rot, 0, 7); c.fillStyle = fill; c.fill(); };
const shape = (c, fill, f, line, lw = 2) => { c.beginPath(); f(c); c.fillStyle = fill; c.fill(); if (line) { c.strokeStyle = line; c.lineWidth = lw; c.stroke(); } };
const put = (c, s, x, y, f, fill, align = 'left') => { c.font = f; c.fillStyle = fill; c.textAlign = align; c.textBaseline = 'middle'; c.fillText(s, x, y); };
const shade = (c, blur = 24, y = 8, a = 0.5) => { c.shadowColor = `rgba(0,0,0,${a})`; c.shadowBlur = blur; c.shadowOffsetY = y; };
const flat = c => { c.shadowColor = 'transparent'; c.shadowBlur = c.shadowOffsetY = 0; };
const shuffle = l => l.map(v => [random(), v]).sort((a, b) => a[0] - b[0]).map(v => v[1]);

/* one duck, then five, then a hundred */
function duckPic(px, step) { // about 100 wide, feet on y = 96
  const q = document.createElement('canvas'); q.width = q.height = Math.ceil(px); const c = q.getContext('2d'); c.scale(px / 110, px / 110); c.translate(4, 4); c.lineCap = c.lineJoin = 'round';
  const a = step / 8 * PI * 2, L = '#8a5a00';
  for (const s of [0, PI]) { const f = sin(a + s) * 11, up = max(0, cos(a + s)) * 7; c.strokeStyle = '#f07f13'; c.lineWidth = 5; c.beginPath(); c.moveTo(45, 76); c.lineTo(45 + f, 95 - up); c.lineTo(56 + f, 95 - up); c.stroke(); }
  c.translate(0, abs(sin(a)) * -2.5);
  shape(c, '#ffd83a', p => { p.moveTo(4, 44); p.quadraticCurveTo(14, 56, 28, 48); p.quadraticCurveTo(46, 42, 58, 46); p.quadraticCurveTo(84, 50, 78, 68); p.quadraticCurveTo(70, 86, 42, 84); p.quadraticCurveTo(10, 82, 4, 44); }, L);
  shape(c, '#f6bf1c', p => { p.moveTo(24, 58); p.quadraticCurveTo(44, 50, 58, 60); p.quadraticCurveTo(50, 76, 32, 74); p.quadraticCurveTo(24, 70, 24, 58); }, L);
  shape(c, '#ff8a1f', p => { p.moveTo(84, 25); p.quadraticCurveTo(98, 24, 101, 31); p.quadraticCurveTo(94, 37, 82, 35); p.closePath(); }, L);
  shape(c, '#ffd83a', p => { p.arc(70, 29, 18, 0, 7); }, L); c.beginPath(); c.fillStyle = '#ffd83a'; c.arc(67, 42, 11, 0, 7); c.fill();
  oval(c, 76, 24, 5, 6, '#fff'); oval(c, 77.5, 24.5, 3, 4, '#1a1200'); oval(c, 78.6, 23, 1.1, 1.3, '#fff'); oval(c, 66, 35, 4, 2.4, 'rgba(255,120,60,.45)'); return q;
}
function ducks(w, h) {
  const big = h * 0.24, pics = [...Array(8)].map((_, i) => duckPic(Math.min(420, big * 1.6), i)), l = [{ at: 0.2, y: 0.97, s: 1.15, d: 4.2 }];
  for (let i = 0; i < 5; i++) l.push({ at: 3.4 + i * 0.32, y: 0.97, s: 0.85, d: 3.8 });
  for (let i = 0; i < 100; i++) l.push({ at: 6.4 + random() * 3.3, y: 0.3 + 0.72 * ((i * 0.618) % 1), s: 0.45 + 0.5 * ((i * 0.618) % 1), d: 3 + random() * 0.9 });
  l.forEach(d => { d.p = random() * 8; }); l.sort((a, b) => a.y - b.y);
  return (c, W, H, t) => { for (const d of l) { const k = (t - d.at) / d.d; if (k < 0 || k > 1) continue; const s = big * d.s; c.drawImage(pics[floor(t * 13 + d.p) % 8], -s + k * (W + s), H * d.y - s * 0.92, s, s); } };
}

/* a chicken slides in, looks at you, and is not impressed */
function chicken() {
  const word = shuffle(['Really?', 'Tragic.', 'I expected more.', 'Bwok. No.', 'My eggs play better.'])[0], L = '#3a2a20';
  return (c, W, H, t, len) => {
    const s = H / 620, inn = back(t / 0.9), out = ease((t - (len - 1.3)) / 1); c.save(); c.translate(W - 230 * s * inn + 330 * s * out + (1 - inn) * 60 * s, H + 14 * s); c.scale(s, s); c.lineJoin = c.lineCap = 'round';
    const shake = t > 4.2 && t < 7.6 ? sin((t - 4.2) * PI * 2 / 1.7) : 0, blink = (t % 2.7) > 2.58, breath = sin(t * 2) * 3;
    shape(c, '#fff', p => { p.moveTo(-150, 20); p.quadraticCurveTo(-170, -170, -70, -230); p.lineTo(70, -230); p.quadraticCurveTo(170, -170, 150, 20); }, L, 5);
    for (const q of [-1, 1]) shape(c, '#f1ece2', p => { p.moveTo(q * 96, -168 + breath); p.quadraticCurveTo(q * 176, -120, q * 146, -14); p.quadraticCurveTo(q * 120, -40, q * 112, -18); p.quadraticCurveTo(q * 92, -60, q * 96, -168 + breath); }, L, 4);
    c.strokeStyle = '#d9d0c0'; c.lineWidth = 4; for (const [x, y] of [[-40, -120], [10, -100], [46, -132], [-14, -60], [36, -50]]) { c.beginPath(); c.arc(x, y, 14, 0.3, PI - 0.3); c.stroke(); }
    c.translate(shake * 14, -300 + breath); c.rotate(shake * 0.05); const f = shake * 26; // the face turns
    for (const [x, r] of [[-30, 20], [0, 27], [30, 19]]) shape(c, '#e5342f', p => { p.arc(x - f * 0.4, -92, r, 0, 7); }, L, 4);
    shape(c, '#fff', p => { p.ellipse(0, -10, 84, 92, 0, 0, 7); }, L, 5); c.fillStyle = '#fff'; c.fillRect(-64, 50, 128, 34);
    shape(c, '#e5342f', p => { p.ellipse(f - 9, 46, 11, 22, 0.15, 0, 7); p.ellipse(f + 9, 46, 11, 22, -0.15, 0, 7); }, L, 3);
    shape(c, '#ffab25', p => { p.moveTo(f - 24, 10); p.quadraticCurveTo(f, -14, f + 24, 10); p.quadraticCurveTo(f, 46, f - 24, 10); }, L, 4); c.beginPath(); c.moveTo(f - 22, 11); c.quadraticCurveTo(f, 20, f + 22, 11); c.stroke();
    for (const q of [-1, 1]) { const x = q * 38 + f * 0.8; shape(c, '#fff', p => { p.arc(x, -24, 21, 0, 7); }, L, 4); oval(c, x - 5 + f * 0.1, -20, 9, 10, '#1b1410'); oval(c, x - 8 + f * 0.1, -24, 3, 3, '#fff'); const lid = blink ? 1 : 0.42; c.save(); c.beginPath(); c.arc(x, -24, 21, 0, 7); c.clip(); c.fillStyle = '#f3dfc4'; c.fillRect(x - 24, -46, 48, 44 * lid); c.fillStyle = L; c.fillRect(x - 24, -46 + 44 * lid, 48, 4); c.restore(); c.strokeStyle = L; c.lineWidth = 7; c.beginPath(); c.moveTo(x - 20, -58 - q * 5); c.lineTo(x + 20, -58 + q * 5); c.stroke(); }
    c.restore();
    const b = back((t - 7.3) / 0.35) * (1 - out); if (t > 7.3 && b > 0) { c.save(); c.translate(W - 400 * s, H - 400 * s); c.scale(b, b); c.font = font(34 * s, 800); const m = c.measureText(word).width + 48 * s; shade(c, 14, 4, 0.35); shape(c, '#fff', p => { p.roundRect(-m, -34 * s, m, 68 * s, 26 * s); p.moveTo(-34 * s, 28 * s); p.lineTo(24 * s, 58 * s); p.lineTo(-70 * s, 32 * s); }); flat(c); put(c, word, -m / 2, 0, font(34 * s, 800), '#1b1410', 'center'); c.restore(); }
  };
}

/* Grandma won't take no for an answer */
function granny(c, x, y, r) {
  c.save(); c.beginPath(); c.arc(x, y, r, 0, 7); c.fillStyle = '#f7b6c8'; c.fill(); c.clip(); c.translate(x, y); c.scale(r / 50, r / 50);
  oval(c, 0, 62, 44, 34, '#7d5bb5'); oval(c, 0, -34, 15, 13, '#dfe3ea'); oval(c, 0, -4, 33, 32, '#dfe3ea'); oval(c, 0, 4, 25, 28, '#f6cfb0'); shape(c, '#dfe3ea', p => { p.moveTo(-27, -2); p.quadraticCurveTo(-22, -28, 0, -27); p.quadraticCurveTo(22, -28, 27, -2); p.quadraticCurveTo(12, -16, 0, -15); p.quadraticCurveTo(-12, -16, -27, -2); });
  c.strokeStyle = '#6b4b2a'; c.lineWidth = 2.4; for (const q of [-1, 1]) { c.beginPath(); c.arc(q * 11, 3, 8.5, 0, 7); c.fillStyle = 'rgba(255,255,255,.45)'; c.fill(); c.stroke(); oval(c, q * 11, 4, 2.6, 3.2, '#2b1b10'); oval(c, q * 17, 15, 5, 3, 'rgba(240,110,110,.45)'); } c.beginPath(); c.moveTo(-2.5, 3); c.lineTo(2.5, 3); c.stroke();
  c.strokeStyle = '#a33b3b'; c.beginPath(); c.arc(0, 12, 9, 0.35, PI - 0.35); c.stroke(); c.restore();
}
function grandma() {
  const calls = [[0, 3.6, 'Video call…'], [4.2, 7.4, 'Calling again…'], [7.9, 11, 'I know you are there.']];
  return (c, W, H, t, len) => {
    const s = H / 620; c.save(); c.translate(W / 2, 0); c.scale(s, s);
    const n = calls.findIndex(q => t >= q[0] && t < q[1] + 0.35);
    if (n >= 0) {
      const [a, z, msg] = calls[n], y = mix(-160, 26, back((t - a) / 0.45)) - 200 * ease((t - z) / 0.35), ring = t < z - 0.5, press = t > z - 0.55, j = ring && (t - a) % 1.1 < 0.5 ? sin(t * 70) * 3 : 0;
      c.save(); c.translate(j, y); shade(c); box(c, -270, 0, 540, 116, 30, '#1b1f2b'); flat(c); granny(c, -208, 58, 40);
      put(c, 'Grandma ❤️', -152, 42, font(27, 800), '#fff'); put(c, press ? 'Declined' : msg, -152, 76, font(18), press ? '#ff8b8b' : '#aeb7c9');
      for (const [x, col, r] of [[140, '#e5484d', 2.36], [218, '#2fbf6b', 0]]) { const k = press && x === 140 ? 0.82 : 1 + (x === 218 && ring ? abs(sin(t * 5)) * 0.08 : 0); c.save(); c.translate(x, 58); c.scale(k, k); oval(c, 0, 0, 31, 31, col); c.rotate(r - 0.78); c.strokeStyle = '#fff'; c.lineWidth = 7; c.lineCap = 'round'; c.beginPath(); c.arc(0, -9, 16, 0.5, PI - 0.5); c.stroke(); c.restore(); }
      c.restore();
    }
    if (t > 11.5) { const l = ['👵 47 missed calls', 'Have you eaten today?', 'Put a jacket on. I can see you.']; l.forEach((m, i) => { const k = back((t - 11.5 - i * 0.8) / 0.35), out = ease((t - len + 0.4) / 0.4); if (t < 11.5 + i * 0.8) return; c.save(); c.globalAlpha = sat(k) * (1 - out); c.translate(0, 26 + i * 66 - (1 - k) * 30); shade(c, 16, 5, 0.4); box(c, -270, 0, 540, 58, 20, '#1b1f2b'); flat(c); granny(c, -236, 29, 20); put(c, m, -204, 30, font(22, 700), '#fff'); c.restore(); }); }
    c.restore();
  };
}

/* a commentator who has seen better */
const ROASTS = ['Oh no. He has done it again.', 'Bold strategy. Terrible, but bold.', 'I have seen toasters with better reactions.', 'And the crowd goes… home.', 'That was on purpose, right? RIGHT?', 'His keyboard has asked for a transfer.', 'Experts call this move "a mistake".', 'Somewhere, a tutorial is crying.', 'The controller may not be plugged in.', 'Still loading… no, sorry, that is the player.', 'My grandma just asked to take over.', 'We apologise to everyone watching at home.', 'Incredible! Nobody has ever been this average.'].map(s => s.replace('He has', 'They have').replace('His keyboard', 'That keyboard'));
function roast() {
  const l = shuffle(ROASTS).slice(0, 4);
  return (c, W, H, t, len) => {
    const s = min(H / 620, W / 960), y = mix(150, 0, back(t / 0.5)) + 170 * ease((t - len + 0.5) / 0.45), n = min(3, floor(max(0, t - 0.5) / ((len - 1) / 4))), k = t - 0.5 - n * (len - 1) / 4, msg = l[n].slice(0, floor(max(0, k) * 34));
    c.save(); c.translate(W / 2, H - 132 * s + y * s); c.scale(s, s); shade(c); box(c, -420, 0, 840, 100, 16, '#10172a'); flat(c); box(c, -420, 0, 116, 100, [16, 0, 0, 16], '#d9213a'); put(c, '🎙️', -362, 40, font(38), '#fff', 'center'); c.globalAlpha = t % 1 < 0.6 ? 1 : 0.35; put(c, '● LIVE', -362, 80, font(15, 800), '#fff', 'center'); c.globalAlpha = 1;
    put(c, 'DB10 SPORTS · COMMENTARY', -284, 26, font(14, 800), '#ffd23f'); put(c, msg, -284, 62, font(29, 700), '#fff');
    for (let i = 0; i < 9; i++) { const b = msg.length < l[n].length ? 5 + abs(sin(t * 13 + i * 1.7)) * 20 : 4; c.fillStyle = '#4cc9f0'; c.fillRect(326 + i * 9, 26 - b / 2, 5, b); } c.restore();
  };
}

/* three rolls let go */
function paper(w, h) {
  const rolls = shuffle([0, 1, 2]).map((i, n) => ({ x: i / 3, at: 0.2 + n * 1.1, sway: random() * 6 }));
  return (c, W, H, t, len) => {
    const fall = max(0, t - len + 1.7), R = W * 0.055, sw = W / 3 + 4;
    for (const r of rolls) {
      const k = sat((t - r.at) / 2.6); if (t < r.at) continue; const y = (H + R * 3) * k * k * 0.75 + (H + R * 3) * k * 0.25, drop = fall > 0 ? fall * fall * H * 0.75 * (0.8 + r.x * 0.5) : 0, x = r.x * W - 2;
      c.save(); c.translate(x, drop); shade(c, 18, 0, 0.35); c.fillStyle = '#fbfaf6'; c.beginPath(); const e = sin(t * 2 + r.sway) * 5; c.moveTo(0, -4); c.lineTo(sw, -4); c.quadraticCurveTo(sw + e, y / 2, sw, y); c.lineTo(0, y); c.quadraticCurveTo(e, y / 2, 0, -4); c.fill(); flat(c); c.save(); c.clip();
      const step = W * 0.13; c.strokeStyle = '#d5d1c4'; c.lineWidth = 2; c.setLineDash([9, 7]); for (let q = y % step; q < y; q += step) { c.beginPath(); c.moveTo(0, q); c.lineTo(sw, q); c.stroke(); } c.setLineDash([]);
      c.fillStyle = '#e9e5d9'; for (let q = (y % step) - step / 2, i = 0; q < y; q += step / 3, i++) for (let j = 0; j < 6; j++) { c.beginPath(); c.arc((j + (i % 2 ? 0.75 : 0.25)) * sw / 6, q, W * 0.0045, 0, 7); c.fill(); } c.restore();
      const rr = R * (1 - k * 0.45); if (y - rr < H) { const g = c.createLinearGradient(0, y - rr, 0, y + rr); g.addColorStop(0, '#fff'); g.addColorStop(0.6, '#efece2'); g.addColorStop(1, '#b9b4a4'); shade(c, 22, 10, 0.45); box(c, -3, y - rr, sw + 6, rr * 2, rr * 0.35, g); flat(c); for (const q of [-3, sw - rr * 0.45]) { oval(c, q + rr * 0.24, y, rr * 0.24, rr * 0.93, '#e2ddcf'); oval(c, q + rr * 0.24, y, rr * 0.1, rr * 0.38, '#a8814f'); } } c.restore();
    }
    if (t > 4.6 && !fall) { const k = back((t - 4.6) / 0.4); c.save(); c.translate(W / 2, H * 0.45); c.scale(k, k); c.rotate(-0.05); put(c, 'Out of paper? Not anymore.', 0, 0, font(H * 0.07, 900), '#3a352a', 'center'); c.restore(); }
  };
}

/* prove you're human */
function robot(_w, _h, _x, face) {
  const order = shuffle([0, 1, 2, 3, 4, 5, 6, 7, 8]), name = (face && face.name) || 'You', at = i => 2.2 + i * 0.42;
  const tint = [0, 40, 80, 130, 175, 215, 260, 300, 335];
  return (c, W, H, t, len) => {
    const s = H / 620, k = back(t / 0.4) * (1 - ease((t - len + 0.35) / 0.35)); c.fillStyle = `rgba(0,0,0,${0.45 * sat(k)})`; c.fillRect(0, 0, W, H); if (k <= 0) return;
    c.save(); c.translate(W / 2, H / 2); c.scale(s * k, s * k); if (t > 6.6 && t < 7.1) c.translate(sin(t * 60) * 7, 0); shade(c); box(c, -200, -275, 400, 550, 8, '#fff'); flat(c); box(c, -190, -265, 380, 92, 4, '#3f7de0');
    put(c, 'Click all the squares with', -172, -240, font(17), '#fff'); put(c, 'BAD PLAYERS', -172, -209, font(29, 800), '#fff');
    for (let i = 0; i < 9; i++) {
      const x = -186 + (i % 3) * 126, y = -164 + floor(i / 3) * 126, on = t > at(order.indexOf(i)), q = on ? 0.86 : 1; c.save(); c.translate(x + 60, y + 60); c.scale(q, q); c.beginPath(); c.rect(-60, -60, 120, 120); c.clip(); c.fillStyle = `hsl(${tint[i]},52%,48%)`; c.fillRect(-60, -60, 120, 120);
      c.rotate((i % 3 - 1) * 0.12); const z = 1.1 + (i * 7 % 5) * 0.16; if (i % 2) c.scale(-z, z); else c.scale(z, z); if (face && face.img && face.img.naturalWidth) c.drawImage(face.img, -60, -60, 120, 120); else { if (i % 2) c.scale(-1, 1); put(c, name[0].toUpperCase(), 0, 4, font(76, 800), '#fff', 'center'); } c.restore();
      if (on) { oval(c, x + 14, y + 14, 15, 15, '#3f7de0'); c.strokeStyle = '#fff'; c.lineWidth = 4; c.lineCap = c.lineJoin = 'round'; c.beginPath(); c.moveTo(x + 7, y + 14); c.lineTo(x + 12, y + 20); c.lineTo(x + 21, y + 9); c.stroke(); }
    }
    if (t < 6.5) { box(c, 86, 224, 104, 40, 4, '#3f7de0'); put(c, 'VERIFY', 138, 245, font(17, 800), '#fff', 'center'); put(c, t < 2 ? 'Take your time.' : 'Hmm…', -184, 245, font(16), '#777'); }
    else if (t < 8.6) put(c, 'Not enough. Checking your last game…', 0, 245, font(17, 700), '#d9213a', 'center');
    else { put(c, 'Human ✅   Good at games ❌', 0, 245, font(21, 800), '#1c8a4a', 'center'); const z = back((t - 8.6) / 0.35); c.save(); c.translate(0, 26); c.rotate(-0.2); c.scale(z, z); c.lineWidth = 7; c.strokeStyle = '#d9213a'; c.fillStyle = 'rgba(255,255,255,.93)'; c.beginPath(); c.roundRect(-178, -40, 356, 80, 10); c.fill(); c.stroke(); put(c, '100% BAD PLAYER', 0, 2, font(35, 900), '#d9213a', 'center'); c.restore(); } c.restore();
  };
}

/* somebody touched the screen with greasy fingers */
function print(px) {
  const q = document.createElement('canvas'); q.width = px; q.height = Math.round(px * 1.4); const c = q.getContext('2d'); c.scale(px / 100, px / 100); c.beginPath(); c.ellipse(50, 70, 42, 62, 0, 0, 7); c.clip();
  const g = c.createRadialGradient(50, 70, 8, 50, 70, 64); g.addColorStop(0, 'rgba(235,240,245,.30)'); g.addColorStop(0.75, 'rgba(235,240,245,.20)'); g.addColorStop(1, 'rgba(235,240,245,0)'); c.fillStyle = g; c.fillRect(0, 0, 100, 140);
  c.lineCap = 'round'; for (let i = 1; i < 19; i++) { const r = i * 3.7; c.lineWidth = 1.7; c.strokeStyle = `rgba(250,252,255,${0.34 + random() * 0.2})`; c.setLineDash([9 + random() * 26, 1.5 + random() * 3]); c.lineDashOffset = random() * 30; c.beginPath(); for (let a = PI * 0.96; a < PI * 2.04; a += 0.08) { const n = sin(a * 3 + i * 0.4) * 1.3; c.lineTo(50 + cos(a) * (r * 0.78 + n), 66 + sin(a) * (r + n)); } c.lineTo(50 + r * 0.8 + 3, 140); c.moveTo(50 - r * 0.78, 66); c.lineTo(50 - r * 0.8 - 3, 140); c.stroke(); }
  c.setLineDash([]); c.globalCompositeOperation = 'destination-out'; for (let i = 0; i < 26; i++) { c.globalAlpha = random() * 0.7; oval(c, random() * 100, random() * 140, 1 + random() * 5, 1 + random() * 3, '#000', random() * 3); } return q;
}
function dirt(w, h) {
  const px = Math.round(h * 0.2), p = [[0.62, 0.3, 0.35, 0.8, 1], [0.7, 0.36, 0.5, 4, 0.92], [0.25, 0.55, -0.4, 6.6, 1.1]].map(([x, y, r, at, s]) => ({ x, y, r, at, s, q: print(px) }));
  const smear = [...Array(16)].map((_, i) => ({ o: i * h * 0.0068, a: 0.05 + random() * 0.12, l: random() * 0.05 }));
  return (c, W, H, t, len) => {
    const out = 1 - ease((t - len + 0.4) / 0.4); for (const f of p) { const k = sat((t - f.at) / 0.25); if (!k) continue; c.save(); c.globalAlpha = k * out; c.translate(f.x * W, f.y * H); c.rotate(f.r); c.scale(f.s, f.s); c.drawImage(f.q, -px / 2, -px * 0.7); c.restore(); }
    const m = ease((t - 8.4) / 0.9); if (m > 0) { c.save(); c.globalAlpha = out; c.lineCap = 'round'; for (const l of smear) { c.strokeStyle = `rgba(240,245,250,${l.a * 1.7})`; c.lineWidth = H * 0.006; c.beginPath(); c.moveTo(W * (0.36 + l.l), H * 0.66 + l.o); c.quadraticCurveTo(W * 0.5, H * 0.56 + l.o, W * (0.36 + (0.32 - l.l) * m), H * 0.66 + l.o - H * 0.02 * m); c.stroke(); } c.restore(); }
    if (t > len - 2.8) { const k = back((t - len + 2.8) / 0.35); c.save(); c.globalAlpha = out; c.translate(W / 2, H * 0.86); c.scale(k, k); c.font = font(H * 0.042, 800); const mm = c.measureText('Did you just wipe your screen? 🧽').width + H * 0.07; shade(c, 14, 4); box(c, -mm / 2, -H * 0.042, mm, H * 0.084, H * 0.042, '#1b1f2b'); flat(c); put(c, 'Did you just wipe your screen? 🧽', 0, 0, font(H * 0.042, 800), '#fff', 'center'); c.restore(); }
  };
}

/* 3% left, on a PC with a plug */
function battery() {
  return (c, W, H, t, len) => {
    const s = H / 620, k = back(t / 0.45) * (1 - ease((t - len + 0.4) / 0.35)), n = t < 2.6 ? 3 : t < 4.4 ? 2 : t < 6.2 ? 1 : 0, joke = t > 7; c.save(); if (n === 0 && !joke) { c.fillStyle = `rgba(0,0,0,${sat((t - 6.2) / 0.5) * 0.82})`; c.fillRect(0, 0, W, H); }
    c.translate(W - 390 * s * k - 20 * s * k + (1 - k) * 30 * s, H - 200 * s); c.scale(s, s); shade(c); box(c, 0, 0, 390, 126, 16, '#22262f'); flat(c);
    c.strokeStyle = '#fff'; c.lineWidth = 5; c.beginPath(); c.roundRect(26, 38, 82, 46, 9); c.stroke(); box(c, 111, 51, 8, 20, 3, '#fff'); if (n && t % 0.8 < 0.5) box(c, 32, 44, 5 + n * 4, 34, 4, '#ff4040'); if (joke) put(c, '🔌', 67, 62, font(30), '#fff', 'center');
    put(c, joke ? 'Wait. This is a PC.' : `Battery critically low: ${n}%`, 140, 46, font(19, 800), '#fff'); put(c, joke ? "You're plugged in 😂" : n ? 'Plug in your charger now' : 'Goodbye…', 140, 78, font(16), '#b9c1d0'); c.restore();
  };
}

/* somebody's been shopping */
function receipt() {
  const l = [['400 × rubber duck', '€1,880.00'], ['1 × duck throne', '€89.00'], ['1 × "World\'s Okayest', ''], ['     Gamer" mug', '€9.00'], ['Express quacking', '€21.00']];
  return (c, W, H, t, len) => {
    const s = H / 620, rows = floor(max(0, t - 0.5) / 0.42), y = H - 540 * s * ease(t / 3.4) + 620 * s * ease((t - len + 0.5) / 0.5); c.save(); c.translate(W * 0.74, y); c.scale(s, s); c.rotate(0.03); shade(c, 30, 10);
    shape(c, '#fdfcf7', p => { p.moveTo(-150, 0); for (let i = 0; i < 20; i++) p.lineTo(-150 + i * 15 + 7.5, i % 2 ? 0 : -9); p.lineTo(150, 0); p.lineTo(150, 620); p.lineTo(-150, 620); }); flat(c); const mono = (px, w = 600) => `${w} ${px}px "Consolas","DejaVu Sans Mono",monospace`;
    put(c, '🦆 DUCK WORLD', 0, 38, font(26, 900), '#222', 'center'); put(c, 'Thank you for your order!', 0, 68, mono(14), '#555', 'center'); put(c, '- - - - - - - - - - - - - - - -', 0, 92, mono(13), '#999', 'center');
    l.forEach(([a, b], i) => { if (rows <= i + 1) return; put(c, a, -134, 120 + i * 29, mono(14.5), '#222'); put(c, b, 134, 120 + i * 29, mono(14.5), '#222', 'right'); });
    if (rows > 7) { put(c, '- - - - - - - - - - - - - - - -', 0, 270, mono(13), '#999', 'center'); put(c, 'TOTAL', -134, 302, mono(24, 800), '#111'); put(c, '€1,999.00', 134, 302, mono(24, 800), '#111', 'right'); }
    if (rows > 9) { put(c, 'PAID ✔', 0, 344, mono(20, 800), '#1c8a4a', 'center'); put(c, 'Ducks cannot be returned.', 0, 374, mono(14), '#555', 'center'); put(c, 'They have seen too much.', 0, 396, mono(14), '#555', 'center'); }
    if (rows > 10) { let x = -110; for (let i = 0; x < 110; i++) { const q = 2 + (i * 7 % 4) * 1.6; c.fillStyle = '#111'; c.fillRect(x, 424, q, 54); x += q + 2 + (i * 5 % 3) * 1.6; } }
    if (t > 7.4) { const k = back((t - 7.4) / 0.3), z = mix(2.2, 1, sat(k)); c.globalAlpha = sat((t - 7.4) / 0.15); c.translate(0, 230); c.rotate(-0.22); c.scale(z, z); c.fillStyle = 'rgba(255,255,255,.95)'; c.strokeStyle = '#d9213a'; c.lineWidth = 7; c.beginPath(); c.roundRect(-172, -42, 344, 84, 12); c.fill(); c.stroke(); put(c, 'JUST KIDDING 😂', 0, 2, font(35, 900), '#d9213a', 'center'); } c.restore();
  };
}
export const MORE = { ducks, chicken, grandma, roast, paper, robot, dirt, battery, receipt };
