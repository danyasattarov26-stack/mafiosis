// The drawn pranks. Each one is make(w, h, extra) → draw(c, w, h, t, len, mouse): seconds since it began and how long it lasts.
// They only paint on top of the picture. PICTURE ones repaint the picture itself: paint(c, video, w, h, t, len).
import { MORE } from './pranks2.js';
const { sin, cos, min, max, abs, PI, random, hypot, atan2 } = Math;
const mix = (a, b, k) => a + (b - a) * k, sat = v => max(0, min(1, v)), ease = v => { v = sat(v); return v * v * (3 - 2 * v); };
const turn = (a, b) => atan2(sin(b - a), cos(b - a));
const font = (px, w = 600) => `${w} ${Math.round(px)}px "Segoe UI",system-ui,sans-serif`;

/* 🪳 runs in short dashes, stops, feels around, and bolts from the mouse where it can see it */
function roach(w, h) {
  let x = -60, y = h * (0.3 + random() * 0.4), a = 0, v = 0, gait = 0, wait = 0, tx = w * 0.35, ty = h * 0.5, last = 0, out = false;
  const next = () => { tx = w * (0.1 + random() * 0.8); ty = h * (0.12 + random() * 0.76); };
  return (c, W, H, t, len, m) => {
    const dt = min(0.05, t - last), S = max(0.6, H / 900) * 1.7; last = t;
    if (m && hypot(m.x - x, m.y - y) < 170 * S) { const q = atan2(y - m.y, x - m.x) + sin(t * 9) * 0.4; tx = max(40, min(W - 40, x + cos(q) * 420 * S)); ty = max(40, min(H - 40, y + sin(q) * 420 * S)); wait = 0; }
    if (t > len - 1.6 && !out) { out = true; wait = 0; tx = x > W / 2 ? W + 140 : -140; ty = y; }
    const d = hypot(tx - x, ty - y); let want = 0;
    if ((wait -= dt) <= 0) { if (d < 26 * S && !out) { wait = 0.25 + random() * 0.9; next(); } else { want = (out ? 1100 : 620) * S; a += turn(a, atan2(ty - y, tx - x) + sin(t * 7) * 0.25) * min(1, dt * 9); } }
    v += (want - v) * min(1, dt * 14); x += cos(a) * v * dt; y += sin(a) * v * dt; gait += v * dt / (9 * S);
    c.save(); c.translate(x, y); c.rotate(a); c.scale(S, S); c.lineCap = 'round'; c.lineJoin = 'round';
    c.save(); c.translate(5, 8); c.globalAlpha = 0.35; c.filter = 'blur(4px)'; c.fillStyle = '#000'; c.beginPath(); c.ellipse(0, 0, 40, 16, 0, 0, 7); c.fill(); c.restore();
    c.strokeStyle = '#2a1006'; // six legs, three down at a time
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) {
      const p = sin(gait + (i % 2 ? PI : 0) + (s > 0 ? PI : 0)) * (v > 20 ? 8 : 0.8), bx = 17 - i * 15, kx = bx + [11, -1, -13][i] + p, ex = kx + [9, -7, -19][i] + p * 0.7;
      c.lineWidth = 3.4; c.beginPath(); c.moveTo(bx, s * 9); c.lineTo(kx, s * 23); c.stroke(); c.lineWidth = 1.8; c.beginPath(); c.moveTo(kx, s * 23); c.lineTo(ex, s * [31, 36, 38][i]); c.stroke();
    }
    c.lineWidth = 1.3; for (const s of [-1, 1]) { const q = sin(t * 5 + s) * 9 + sin(t * 13 * s) * 3; c.beginPath(); c.moveTo(37, s * 4); c.bezierCurveTo(54, s * 10, 72, s * 16 + q, 92, s * 21 + q * 1.8); c.stroke(); c.beginPath(); c.moveTo(-37, s * 4); c.lineTo(-52, s * 10); c.stroke(); }
    let g = c.createLinearGradient(0, -16, 0, 16); g.addColorStop(0, '#5b2a0e'); g.addColorStop(0.35, '#7d3d1a'); g.addColorStop(0.55, '#5e2a0f'); g.addColorStop(1, '#2c1206');
    c.fillStyle = '#4a210c'; c.beginPath(); c.ellipse(34, 0, 8, 8.5, 0, 0, 7); c.fill(); c.fillStyle = '#120603'; for (const s of [-1, 1]) { c.beginPath(); c.ellipse(37, s * 5.4, 3, 2.2, 0, 0, 7); c.fill(); }
    c.fillStyle = g; c.beginPath(); c.moveTo(20, 0); c.bezierCurveTo(20, -18, -14, -19, -44, -4); c.quadraticCurveTo(-47, 0, -44, 4); c.bezierCurveTo(-14, 19, 20, 18, 20, 0); c.fill();
    c.strokeStyle = 'rgba(35,12,4,.75)'; c.lineWidth = 1.1; c.beginPath(); c.moveTo(18, 0); c.quadraticCurveTo(-10, 2.5, -42, 1); c.stroke(); c.lineWidth = 0.6; for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { c.beginPath(); c.moveTo(14 - i * 6, s * (3 + i * 2)); c.quadraticCurveTo(-12, s * (5 + i * 2.4), -36 + i * 4, s * (2.5 + i * 1.5)); c.stroke(); }
    c.fillStyle = '#6e3412'; c.beginPath(); c.ellipse(21, 0, 11, 14, 0, 0, 7); c.fill(); c.fillStyle = 'rgba(40,14,4,.8)'; for (const s of [-1, 1]) { c.beginPath(); c.ellipse(21, s * 5, 5, 3.6, s * 0.3, 0, 7); c.fill(); }
    c.fillStyle = 'rgba(255,225,190,.28)'; c.beginPath(); c.ellipse(-6, -8, 20, 2.6, 0.05, 0, 7); c.fill(); c.beginPath(); c.ellipse(20, -8, 6, 2, 0, 0, 7); c.fill(); c.restore();
  };
}

/* 💔 one hit, long cracks out from it and rings between them; at the end they creep back and it's whole again */
function crack(w, h) {
  const cx = w * (0.3 + random() * 0.4), cy = h * (0.3 + random() * 0.35), N = 17, R = hypot(w, h), rays = [], paths = [], shards = [], rings = [0.022, 0.05, 0.095, 0.16, 0.25, 0.37, 0.55];
  for (let i = 0; i < N; i++) { const a0 = (i + random() * 0.65) / N * PI * 2, p = [[cx, cy, 0]]; let a = a0; for (let r = 0; r < R * 0.95;) { const st = R * (0.012 + random() * 0.03); r += st; a = a0 + (a - a0) * 0.8 + (random() - 0.5) * 0.16; p.push([cx + cos(a) * r, cy + sin(a) * r, r]); if (random() < 0.07 && r > R * 0.05) break; } rays.push(p); paths.push({ p, w: 1.3 + random() * 1.1 }); }
  for (const p of rays) if (p.length > 6) for (let n = 0; n < 2; n++) { const s = p[3 + Math.floor(random() * (p.length - 4))]; let a = atan2(s[1] - cy, s[0] - cx) + (random() < 0.5 ? -1 : 1) * (0.4 + random() * 0.5), [x, y, r] = s; const q = [s]; for (let i = 0; i < 3 + random() * 6; i++) { const st = R * 0.014; a += (random() - 0.5) * 0.4; x += cos(a) * st; y += sin(a) * st; r += st; q.push([x, y, r]); } paths.push({ p: q, w: 0.8 }); }
  const at = (p, r) => p.find(q => q[2] >= r);
  for (const k of rings) for (let i = 0; i < N; i++) { const r = R * k * (0.9 + random() * 0.2), a = at(rays[i], r), b = at(rays[(i + 1) % N], r * (0.93 + random() * 0.14)); if (!a || !b || random() < k * 0.9) continue; const m = [(a[0] + b[0]) / 2 + (random() - 0.5) * 9, (a[1] + b[1]) / 2 + (random() - 0.5) * 9, r]; paths.push({ p: [a, m, b], w: 0.9 }); if (random() < 0.55) shards.push([[cx, cy, 0], a, m, b, r, 0.03 + random() * 0.12]); }
  return (c, W, H, t, len) => {
    const reach = R * (t < len - 1.8 ? sat(t / 0.11) ** 0.6 : 1 - ease((t - len + 1.8) / 1.5)) + 1, k = max(1, H / 900);
    if (t < 0.09) { c.fillStyle = `rgba(255,255,255,${0.5 * (1 - t / 0.09)})`; c.fillRect(0, 0, W, H); }
    for (const s of shards) if (s[4] < reach) { c.fillStyle = `rgba(225,240,255,${s[5]})`; c.beginPath(); const z = s[1], q = s[3]; c.moveTo(mix(cx, z[0], 0.55), mix(cy, z[1], 0.55)); c.lineTo(z[0], z[1]); c.lineTo(s[2][0], s[2][1]); c.lineTo(q[0], q[1]); c.lineTo(mix(cx, q[0], 0.55), mix(cy, q[1], 0.55)); c.fill(); }
    c.lineJoin = 'bevel'; c.lineCap = 'butt';
    for (const [dx, col, x] of [[1.6, 'rgba(0,0,0,.6)', 1.5], [0, 'rgba(238,247,255,.92)', 1]]) { c.strokeStyle = col; for (const { p, w } of paths) { if (p[0][2] > reach) continue; c.lineWidth = w * x * k; c.beginPath(); c.moveTo(p[0][0] + dx, p[0][1] + dx); for (let i = 1; i < p.length && p[i][2] <= reach; i++) c.lineTo(p[i][0] + dx, p[i][1] + dx); c.stroke(); } }
    const g = c.createRadialGradient(cx, cy, 0, cx, cy, 34 * k), f = sat(reach / (R * 0.1)); g.addColorStop(0, `rgba(255,255,255,${0.95 * f})`); g.addColorStop(0.3, `rgba(225,238,250,${0.5 * f})`); g.addColorStop(1, 'rgba(225,238,250,0)'); c.fillStyle = g; c.beginPath(); c.arc(cx, cy, 34 * k, 0, 7); c.fill();
  };
}

/* 🔄 races to 99% and stays there. Then it finishes, and it was only the first one */
function update() {
  return (c, W, H, t, len) => {
    const k = min(W / 1280, H / 720), turnover = len - 3, second = t > turnover, pc = second ? 0 : Math.floor(99 * (1 - (1 - sat(t / 3.2)) ** 2.4)), n = second ? 2 : 1;
    c.fillStyle = '#0a4f78'; c.fillRect(0, 0, W, H); c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle';
    for (let i = 0; i < 6; i++) { const q = (t * 0.62 - i * 0.055) % 1, a = -PI / 2 + ease(q < 0 ? 0 : q) * PI * 2 + sin(q * PI) * 0.5; c.globalAlpha = q < 0.02 || q > 0.96 ? 0.25 : 1; c.beginPath(); c.arc(W / 2 + cos(a) * 30 * k, H * 0.38 + sin(a) * 30 * k, 4 * k, 0, 7); c.fill(); }
    c.globalAlpha = 1; c.font = font(30 * k, 400); c.fillText(`Installing update ${n} of 847`, W / 2, H * 0.52); c.fillText(`${pc}% complete`, W / 2, H * 0.52 + 44 * k);
    c.globalAlpha = 0.75; c.font = font(18 * k, 400); c.fillText(second ? 'Well, that was a good start.' : t > 6 ? 'Almost there. Still almost there.' : 'Your game will be right back. Probably.', W / 2, H * 0.86); c.globalAlpha = 1;
  };
}

/* 🖱 six pointers that move like somebody's hand: quick to the target, slower at the end, a rest, a click */
function cursors(w, h) {
  const l = Array.from({ length: 6 }, (_, i) => ({ x: w / 2, y: h / 2, ax: w / 2, ay: h / 2, bx: w / 2, by: h / 2, t0: 0, d: 0.01, rest: i * 0.12, click: -9, fx: i % 2 ? -1 : 1, fy: i % 3 ? 1 : -1, ox: (random() - 0.5) * w * 0.7, oy: (random() - 0.5) * h * 0.7 }));
  return (c, W, H, t, len, m) => {
    const S = max(1, H / 900) * 1.15; c.lineJoin = 'round';
    l.forEach((p, i) => {
      if (m) { p.x = W / 2 + (m.x - W / 2) * p.fx + p.ox; p.y = H / 2 + (m.y - H / 2) * p.fy + p.oy; } // copies of the real one, some of them mirrored
      else { const q = (t - p.t0) / p.d; if (q >= 1 + p.rest / p.d) { p.ax = p.x; p.ay = p.y; if (random() < 0.4) p.click = t; const far = random() < 0.6 ? 0.8 : 0.16; p.bx = max(20, min(W - 40, p.x + (random() - 0.5) * W * far)); p.by = max(20, min(H - 50, p.y + (random() - 0.5) * H * far)); p.t0 = t; p.d = 0.25 + hypot(p.bx - p.ax, p.by - p.ay) / W * 0.9; p.rest = random() * 0.7; }
        const e = 1 - (1 - sat((t - p.t0) / p.d)) ** 3, bow = sin(e * PI) * 24 * p.fx; p.x = mix(p.ax, p.bx, e) + bow * 0.4; p.y = mix(p.ay, p.by, e) + bow; }
      const ck = t - p.click; if (ck < 0.3) { c.strokeStyle = `rgba(255,255,255,${0.8 * (1 - ck / 0.3)})`; c.lineWidth = 2 * S; c.beginPath(); c.arc(p.x, p.y, ck * 60 * S, 0, 7); c.stroke(); }
      c.save(); c.globalAlpha = sat(t * 3 - i * 0.4) * sat((len - t) * 3); c.translate(p.x, p.y); c.scale(S, S); c.shadowColor = 'rgba(0,0,0,.45)'; c.shadowBlur = 4; c.shadowOffsetX = c.shadowOffsetY = 2;
      c.beginPath(); for (const [x, y] of [[0, 0], [0, 17], [4, 13.4], [6.7, 19.6], [9.4, 18.4], [6.8, 12.4], [12.2, 12.2]]) c.lineTo(x, y); c.closePath(); c.fillStyle = '#fff'; c.fill(); c.shadowColor = 'transparent'; c.strokeStyle = '#000'; c.lineWidth = 1.1; c.stroke(); c.restore();
    });
  };
}

/* 🐱 strolls in along the bottom, sits down right in the middle, blinks at you, and leaves when it feels like it */
const FUR = '#e08a3c', DARK = '#b5601f', PALE = '#fbe6cd', LINE = '#4a260f';
function blob(c, fill, f) { c.beginPath(); f(); c.fillStyle = fill; c.fill(); }
function head(c, t, side, nap) { // side: 0 looking at you … 1 looking where it walks
  const s = side * 13;
  for (const e of [-1, 1]) { blob(c, FUR, () => { c.moveTo(e * 50 + s * 0.4, -22); c.quadraticCurveTo(e * 56 + s * 0.3, -70, e * 47, -82); c.quadraticCurveTo(e * 24, -70, e * 10 + s * 0.3, -46); }); blob(c, '#f2b7a4', () => { c.moveTo(e * 44 + s * 0.4, -36); c.quadraticCurveTo(e * 49 + s * 0.3, -62, e * 44, -70); c.quadraticCurveTo(e * 30, -60, e * 22 + s * 0.3, -46); }); }
  blob(c, FUR, () => { c.ellipse(0, -8, 60, 50, 0, 0, 7); });
  c.strokeStyle = DARK; c.lineWidth = 6; c.lineCap = 'round'; for (const x of [-15, 0, 15]) { c.beginPath(); c.moveTo(x + s * 0.6, -54); c.lineTo(x * 0.75 + s * 0.6, -36 + abs(x) * 0.2); c.stroke(); } for (const e of [-1, 1]) for (const y of [-6, 8]) { c.beginPath(); c.moveTo(e * 57, y); c.lineTo(e * 43, y + 1); c.stroke(); }
  blob(c, PALE, () => { c.ellipse(-12 + s, 15, 18, 14, 0, 0, 7); c.ellipse(12 + s, 15, 18, 14, 0, 0, 7); });
  const open = nap ? 0.08 : t % 3.7 < 0.16 ? 0.06 : 1;
  for (const e of [-1, 1]) { const x = e * 25 + s; if (open < 0.2) { c.strokeStyle = LINE; c.lineWidth = 3.4; c.beginPath(); c.arc(x, -13, 10, 0.25, PI - 0.25); c.stroke(); } else { blob(c, '#c9dc5a', () => c.ellipse(x, -10, 12.5, 13.5, 0, 0, 7)); blob(c, '#14160a', () => c.ellipse(x + s * 0.2, -10, 5.4, 11, 0, 0, 7)); blob(c, '#fff', () => c.arc(x - 3.5, -15, 3.2, 0, 7)); c.strokeStyle = LINE; c.lineWidth = 2.4; c.beginPath(); c.ellipse(x, -10, 12.5, 13.5, 0, PI * 1.02, PI * 1.98); c.stroke(); } }
  blob(c, '#d9756b', () => { c.moveTo(-6 + s, 6); c.quadraticCurveTo(s, 3, 6 + s, 6); c.quadraticCurveTo(3 + s, 12, s, 13); c.quadraticCurveTo(-3 + s, 12, -6 + s, 6); });
  c.strokeStyle = LINE; c.lineWidth = 2.4; c.beginPath(); c.moveTo(s, 13); c.quadraticCurveTo(-3 + s, 22, -12 + s, 19); c.moveTo(s, 13); c.quadraticCurveTo(3 + s, 22, 12 + s, 19); c.stroke();
  c.strokeStyle = 'rgba(255,255,255,.85)'; c.lineWidth = 1.5; for (const e of [-1, 1]) for (const y of [-1, 0, 1]) { c.beginPath(); c.moveTo(e * 22 + s, 15 + y * 3); c.quadraticCurveTo(e * 52 + s, 11 + y * 9, e * 78 + s, 13 + y * 14 + sin(t * 2) * 2); c.stroke(); }
}
function limb(c, x0, y0, x1, y1, x2, y2, w, col) { c.strokeStyle = col; c.lineWidth = w; c.lineCap = c.lineJoin = 'round'; c.beginPath(); c.moveTo(x0, y0); c.quadraticCurveTo(x1, y1, x2, y2); c.stroke(); c.lineWidth = w * 0.9; c.strokeStyle = PALE; c.beginPath(); c.moveTo(x2 - 1, y2); c.lineTo(x2 + 9, y2); c.stroke(); }
function cat(w, h) {
  let meow = 0;
  return (c, W, H, t, len) => {
    const S = H / 560, IN = 3.6, OUT = 3.2, sit = t > IN && t < len - OUT, leave = t >= len - OUT, k = sat(t / IN), mid = W / 2, from = -190 * S, to = W + 220 * S, x = sit ? mid : leave ? mix(mid, to, (t - len + OUT) / OUT) : mix(from, mid, k), g = t * 7.2;
    c.save(); c.translate(x, H - 8 * S); c.scale(S, S); c.lineJoin = 'round';
    c.save(); c.globalAlpha = 0.3; c.filter = 'blur(6px)'; blob(c, '#000', () => c.ellipse(sit ? 0 : -10, 2, sit ? 105 : 140, 11, 0, 0, 7)); c.restore();
    if (!sit) {
      const bob = abs(sin(g)) * 4; c.translate(0, -bob);
      const leg = (bx, ph, col) => { const p = sin(g + ph), up = max(0, cos(g + ph)) * 20; limb(c, bx, -92, bx + p * 14 + (up ? 9 : -4), -48, bx + p * 38, -9 - up + bob, 25, col); };
      leg(62, PI, DARK); leg(-84, PI * 0.45, DARK);
      c.strokeStyle = FUR; c.lineWidth = 21; c.lineCap = 'round'; c.beginPath(); c.moveTo(-108, -122); c.bezierCurveTo(-160, -130, -148 + sin(t * 3) * 12, -205, -186 + sin(t * 3) * 22, -222); c.stroke(); c.strokeStyle = DARK; c.beginPath(); c.moveTo(-181 + sin(t * 3) * 20, -217); c.lineTo(-186 + sin(t * 3) * 22, -222); c.stroke();
      blob(c, FUR, () => { c.moveTo(-122, -112); c.bezierCurveTo(-126, -166, -60, -158, -10, -152); c.bezierCurveTo(40, -148, 96, -170, 104, -120); c.bezierCurveTo(108, -74, 50, -72, 0, -72); c.bezierCurveTo(-60, -70, -120, -64, -122, -112); });
      blob(c, PALE, () => { c.moveTo(-60, -76); c.quadraticCurveTo(0, -88, 66, -80); c.quadraticCurveTo(10, -64, -60, -76); });
      c.strokeStyle = DARK; c.lineWidth = 9; for (let i = 0; i < 6; i++) { const q = -90 + i * 28; c.beginPath(); c.moveTo(q, -150 + abs(i - 3) * 2); c.quadraticCurveTo(q + 9, -128, q + 1, -112); c.stroke(); }
      leg(82, 0, FUR); leg(-66, PI * 1.45, FUR); c.translate(118, -168 + sin(g * 2) * 2); c.scale(0.92, 0.92); head(c, t, 1);
    } else {
      const q = ease((t - IN) / 0.45), out = ease((len - OUT - t) / 0.35), sq = min(q, out), br = sin(t * 2.4) * 2; c.scale(1, 0.72 + 0.28 * sq);
      c.strokeStyle = FUR; c.lineWidth = 24; c.lineCap = 'round'; const sw = sin(t * 2.2); c.beginPath(); c.moveTo(60, -18); c.bezierCurveTo(130, -4, 150, -40, 146 + sw * 16, -66 - abs(sw) * 14); c.stroke(); c.strokeStyle = DARK; c.beginPath(); c.moveTo(147 + sw * 15, -60 - abs(sw) * 13); c.lineTo(146 + sw * 16, -66 - abs(sw) * 14); c.stroke();
      blob(c, FUR, () => { c.moveTo(-44, -190); c.bezierCurveTo(-74 - br, -140, -112, -70, -92, -14); c.quadraticCurveTo(-80, 0, 0, 0); c.quadraticCurveTo(80, 0, 92, -14); c.bezierCurveTo(112, -70, 74 + br, -140, 44, -190); });
      c.strokeStyle = DARK; c.lineWidth = 9; for (const e of [-1, 1]) for (let i = 0; i < 4; i++) { c.beginPath(); c.moveTo(e * (68 + i * 9), -128 + i * 27); c.quadraticCurveTo(e * (54 + i * 7), -122 + i * 27, e * (46 + i * 7), -126 + i * 27); c.stroke(); }
      blob(c, PALE, () => { c.moveTo(-34, -176); c.quadraticCurveTo(-46, -100, -24, -66); c.lineTo(24, -66); c.quadraticCurveTo(46, -100, 34, -176); });
      for (const e of [-1, 1]) { c.strokeStyle = FUR; c.lineWidth = 33; c.lineCap = 'round'; c.beginPath(); c.moveTo(e * 25, -88); c.lineTo(e * 22, -16); c.stroke(); blob(c, PALE, () => c.ellipse(e * 24, -10, 21, 12, 0, 0, 7)); c.strokeStyle = LINE; c.lineWidth = 1.8; for (const d of [-6, 5]) { c.beginPath(); c.moveTo(e * 24 + d, -9); c.lineTo(e * 24 + d, -1); c.stroke(); } blob(c, FUR, () => c.ellipse(e * 72, -13, 30, 15, 0, 0, 7)); }
      c.translate(0, -214 + br); c.rotate(sin(t * 1.1) * 0.09); c.scale(1.18, 1.18); head(c, t, 0, t > len - OUT - 2.2 && t < len - OUT - 0.7);
      if (t > IN + 0.9 && t < IN + 2.5) { meow = 1; c.save(); c.translate(86, -72); c.rotate(0.08); c.font = font(30, 900); c.textAlign = 'left'; c.lineWidth = 7; c.strokeStyle = '#fff'; c.strokeText('meow.', 0, 0); c.fillStyle = LINE; c.fillText('meow.', 0, 0); c.restore(); }
    }
    c.restore(); void meow;
  };
}

/* 🏆 slides in with whatever you wrote */
function trophy(_w, _h, text) {
  return (c, W, H, t, len) => {
    const k = max(0.6, min(W / 1280, H / 720)), p = ease(t / 0.45) * ease((len - t) / 0.45), title = text || 'Fell for it', bw = min(W * 0.92, 500 * k), bh = 104 * k, x = W - (bw + 26 * k) * p, y = H - bh - 34 * k;
    c.save(); c.shadowColor = 'rgba(0,0,0,.55)'; c.shadowBlur = 26 * k; const g = c.createLinearGradient(x, y, x + bw, y + bh); g.addColorStop(0, '#20263a'); g.addColorStop(1, '#121624'); c.fillStyle = g; c.beginPath(); c.roundRect(x, y, bw, bh, 16 * k); c.fill(); c.shadowColor = 'transparent'; c.strokeStyle = 'rgba(255,205,80,.75)'; c.lineWidth = 2 * k; c.stroke(); c.clip();
    const sx = x - 120 * k + sat((t - 0.6) / 0.9) * (bw + 240 * k), s = c.createLinearGradient(sx - 60 * k, 0, sx + 60 * k, 0); s.addColorStop(0, 'rgba(255,255,255,0)'); s.addColorStop(0.5, 'rgba(255,235,170,.22)'); s.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = s; c.fillRect(sx - 60 * k, y, 120 * k, bh);
    c.save(); c.translate(x + 54 * k, y + bh / 2); c.scale(k, k); const au = c.createLinearGradient(-24, -28, 24, 28); au.addColorStop(0, '#fff0a8'); au.addColorStop(0.45, '#ffc93c'); au.addColorStop(1, '#b9770e');
    c.strokeStyle = au; c.lineWidth = 5; for (const e of [-1, 1]) { c.beginPath(); c.ellipse(e * 21, -15, 10, 11, 0, 0, 7); c.stroke(); } c.fillStyle = au; c.beginPath(); c.moveTo(-23, -31); c.lineTo(23, -31); c.bezierCurveTo(23, -2, 14, 8, 5, 10); c.lineTo(5, 21); c.lineTo(17, 24); c.lineTo(17, 32); c.lineTo(-17, 32); c.lineTo(-17, 24); c.lineTo(-5, 21); c.lineTo(-5, 10); c.bezierCurveTo(-14, 8, -23, -2, -23, -31); c.fill(); c.fillStyle = 'rgba(255,255,255,.55)'; c.beginPath(); c.ellipse(-12, -17, 3.4, 9, 0.15, 0, 7); c.fill(); c.restore();
    c.textAlign = 'left'; c.textBaseline = 'middle'; c.fillStyle = '#ffd25e'; c.font = font(15 * k, 700); c.fillText('ACHIEVEMENT UNLOCKED', x + 104 * k, y + 25 * k); c.fillStyle = '#fff'; let px = 25; const room = bw - 122 * k; do { c.font = font(px * k, 800); px--; } while (c.measureText(title).width > room && px > 11); c.fillText(title, x + 104 * k, y + 54 * k, room); c.fillStyle = 'rgba(255,255,255,.6)'; c.font = font(14 * k, 500); c.fillText('Only 0.1% of players are this good at it', x + 104 * k, y + 81 * k, room); c.restore();
  };
}
export const DRAWN = { bug: roach, crack, update, cursors, cat, trophy, ...MORE };

const copy = (v, w, h) => { const q = document.createElement('canvas'); q.width = w; q.height = h; q.getContext('2d').drawImage(v, 0, 0, w, h); return q; };
/* 📶 the picture sticks, jumps ahead, and now and then snaps back to a moment ago */
function lag() {
  let due = 0, old = null, oldAt = 0, stuck = 0;
  return (c, v, w, h, t) => { if (t < due) return stuck > 0.45; if (old && random() < 0.28) c.drawImage(old, 0, 0, w, h); else c.drawImage(v, 0, 0, w, h); if (t - oldAt > 1.3) { old = copy(v, w, h); oldAt = t; } stuck = random() < 0.4 ? 0.5 + random() * 0.9 : 0.05 + random() * 0.22; due = t + stuck; return stuck > 0.45; };
}
/* 🌀 a slow sway with a second, late picture swimming over the first */
function drunk() {
  return (c, v, w, h, t, len) => { const k = ease(t / 2) * ease((len - t) / 1.5), one = (p, a) => { c.save(); c.globalAlpha = a; c.translate(w / 2 + sin(p * 1.1) * w * 0.035 * k, h / 2 + cos(p * 0.8) * h * 0.035 * k); c.rotate(sin(p * 0.9) * 0.1 * k); const z = 1 + (0.24 + sin(p * 1.4) * 0.05) * k; c.scale(z * (1 + sin(p * 2) * 0.03 * k), z); c.drawImage(v, -w / 2, -h / 2, w, h); c.restore(); }; one(t, 1); one(t + 1.1, 0.38 * k); };
}
/* 🔍 shrinks to a stamp, stays there a while, and springs back */
function tiny() {
  return (c, v, w, h, t, len) => { const back = t - (len - 0.9), z = back > 0 ? mix(0.07, 1, 1 - Math.exp(-7 * back) * cos(back * 13)) : mix(1, 0.07, ease(t / 6.5)); const g = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w * 0.6); g.addColorStop(0, '#232a3d'); g.addColorStop(1, '#0a0d15'); c.fillStyle = g; c.fillRect(0, 0, w, h); c.save(); c.translate(w / 2, h / 2); c.scale(z, z); c.shadowColor = 'rgba(0,0,0,.7)'; c.shadowBlur = 30; c.drawImage(v, -w / 2, -h / 2, w, h); c.restore(); };
}
export const PICTURE = { lag, drunk, tiny };
