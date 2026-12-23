// Sound: recorded CC0 samples from Freesound (public/sounds, see CREDITS.md) for guns, cars, sirens, the city
// and the fair, with the old synthesised effects as a fallback until the files have loaded.
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noise: AudioBuffer | null = null;

function ac() {
  if (!ctx) {
    try { ctx = new AudioContext(); } catch { return null; }
    master = ctx.createGain(); master.gain.value = 0.5; master.connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate * 1.5, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    loadSamples(ctx);
  }
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}
/** call from a user gesture so the browser lets sound play */
export function unlockAudio() { ac(); }

/** listener position for distance falloff */
const L = { x: 0, z: 0, yaw: 0 };
export function setListener(x: number, z: number, yaw = 0) { L.x = x; L.z = z; L.yaw = yaw; hear(); }
const falloff = (x?: number, z?: number) => (x === undefined || z === undefined ? 1 : 1 / (1 + Math.hypot(x - L.x, z - L.z) / 18));

// ---------- samples ----------
const FILES = ["engine", "city", "birds", "pistol", "shotgun", "rifle", "punch", "explosion", "crash", "horn", "siren",
  "tram", "thud", "screech", "heli", "scream", "chain", "reload", "cash", "chuva", "trovao", "ladrar", "miar", "gaivota", "asas", "estadio", "golo"] as const;
export type SoundKey = typeof FILES[number] | "cavaquinho" | "metro" | "marcha";
const BUF: Partial<Record<SoundKey, AudioBuffer>> = {};
/** the busker's tune: our own little fado-ish waltz, plucked string by string (Karplus–Strong) */
function cavaquinho(c: AudioContext) {
  const sr = 22050, beat = 0.31, chords = [[62, 69, 74, 77], [57, 64, 69, 73], [57, 67, 70, 76], [62, 69, 74, 77], [62, 67, 70, 74], [62, 65, 69, 74], [57, 64, 67, 73], [62, 69, 74, 77]];
  const tune = [77, 76, 74, 73, 74, 76, 70, 69, 67, 69, 70, 69, 70, 74, 79, 77, 76, 74, 73, 76, 69, 74, 74, 0], len = Math.floor(chords.length * 6 * beat * sr), b = c.createBuffer(1, len, sr), d = b.getChannelData(0);
  const pluck = (at: number, midi: number, v: number, damp: number) => { const n = Math.round(sr / (440 * 2 ** ((midi - 69) / 12))), q = new Float32Array(n); let l = 0; for (let i = 0; i < n; i++) { l = l * 0.45 + (Math.random() * 2 - 1) * 0.55; q[i] = l; }
    const s0 = Math.floor(at * sr), m = Math.floor(sr * 1.5); for (let i = 0; i < m; i++) { const k = i % n, x = q[k]; q[k] = (x + q[(k + 1) % n]) * 0.5 * damp; d[(s0 + i) % len] += x * v * Math.min(1, (m - i) / 2000); } };
  chords.forEach((ch, i) => { for (let k = 0; k < 6; k++) { const t = (i * 6 + k) * beat; if (k === 0) pluck(t, ch[0] - 0, 0.34, 0.996); else if (k % 2) ch.slice(1).forEach((m, j) => pluck(t + j * 0.012, m, 0.13, 0.985)); } for (let k = 0; k < 3; k++) { const m = tune[i * 3 + k]; if (m) pluck((i * 6 + k * 2) * beat + Math.random() * 0.015, m + 12, 0.42, 0.994); } });
  BUF.cavaquinho = b;
}
/** steel wheels in a tunnel: a low roar with a whine on it and the joints going by */
function rails(c: AudioContext) {
  const sr = 22050, len = sr * 4, b = c.createBuffer(1, len, sr), d = b.getChannelData(0); let a = 0, h = 0; for (let i = 0; i < len; i++) { const n = Math.random() * 2 - 1, t = i / sr; a += (n - a) * 0.025; h += (n - h) * 0.3; const k = t % 0.8, j = Math.exp(-k * 38) + (k > 0.13 ? Math.exp(-(k - 0.13) * 38) : 0); d[i] = a * 2.4 + h * 0.05 + (Math.sin(t * 6.2832 * 170) + Math.sin(t * 6.2832 * 343)) * 0.022 + j * a * 5; }
  const f = 2000; for (let i = 0; i < f; i++) d[i] = d[i] * i / f + d[len - f + i] * (1 - i / f); BUF.metro = b;
}
function loadSamples(c: AudioContext) {
  setTimeout(() => rails(c), 2500);
  setTimeout(() => cavaquinho(c), 1500);
  for (const k of FILES) {
    fetch(`${import.meta.env.BASE_URL}sounds/${k}.mp3`).then((r) => r.arrayBuffer()).then((a) => c.decodeAudioData(a))
      .then((b) => { BUF[k] = b; }).catch(() => { /* keep the synth fallback */ });
  }
}
/** a piece of our own music, made when it's first wanted */
export function compose(k: SoundKey, make: (c: AudioContext) => AudioBuffer) { const c = ac(); if (c && !BUF[k]) BUF[k] = make(c); }
/** play a tune from the start: where it is now, and how to stop it */
export function tune(make: (c: AudioContext) => AudioBuffer, vol: number) {
  const c = ac(); if (!c || !master) return null; const s = c.createBufferSource(), g = c.createGain(); s.buffer = make(c); g.gain.value = vol; s.connect(g).connect(master); const t = c.currentTime + 0.1; s.start(t);
  return { at: () => c.currentTime - t, stop: () => { g.gain.setTargetAtTime(0, c.currentTime, 0.2); s.stop(c.currentTime + 1); } };
}
/** a sung note: a buzzing throat through the shape of an open mouth, with a little vibrato. Off key when it goes wrong */
export function sing(midi: number, dur: number, good: boolean, low: boolean) {
  const c = ac(); if (!c || !master) return; const t = c.currentTime, f = 440 * 2 ** ((midi - 69 - (low ? 12 : 0) + (good ? 0 : (Math.random() < 0.5 ? -1 : 1) * (0.8 + Math.random()))) / 12), out = c.createGain(), o = c.createOscillator(), v = c.createOscillator(), vg = c.createGain();
  o.type = "sawtooth"; o.frequency.setValueAtTime(f * 0.96, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.07); v.frequency.value = 5.3; vg.gain.setValueAtTime(0, t); vg.gain.linearRampToValueAtTime(f * 0.012, t + Math.min(0.4, dur)); v.connect(vg).connect(o.frequency);
  for (const [F, q, a] of [[680, 7, 1], [1120, 9, 0.55], [2650, 11, 0.3], [3300, 11, 0.16]]) { const b = c.createBiquadFilter(), g = c.createGain(); b.type = "bandpass"; b.frequency.value = low ? F * 0.92 : F * 1.1; b.Q.value = q; g.gain.value = a; o.connect(b).connect(g).connect(out); }
  out.gain.setValueAtTime(0, t); out.gain.linearRampToValueAtTime(good ? 0.5 : 0.34, t + 0.05); out.gain.setValueAtTime(good ? 0.5 : 0.34, t + Math.max(0.06, dur - 0.09)); out.gain.linearRampToValueAtTime(0, t + dur); out.connect(master); o.start(t); v.start(t); o.stop(t + dur + 0.02); v.stop(t + dur + 0.02);
}
/** play a sample once; false if it isn't loaded (so the caller can fall back) */
export function play(k: SoundKey, vol: number, x?: number, z?: number, rate = 1, maxDur = 0) {
  const c = ac(), b = BUF[k]; if (!c || !master || !b) return false;
  const v = vol * falloff(x, z); if (v < 0.01) return true;
  const src = c.createBufferSource(); src.buffer = b; src.playbackRate.value = rate * (0.94 + Math.random() * 0.12);
  const g = c.createGain(); g.gain.value = v;
  src.connect(g).connect(master);
  const t = c.currentTime;
  if (maxDur > 0) { g.gain.setValueAtTime(v, t + maxDur * 0.7); g.gain.linearRampToValueAtTime(0, t + maxDur); src.start(t, 0, maxDur); }
  else src.start(t);
  return true;
}
// ---------- voices: heard from close by, a murmur down the street, nothing beyond that ----------
interface Talk { x: number; z: number; g: GainNode; lp: BiquadFilterNode; pan: StereoPannerNode | null; end: number }
const talks: Talk[] = [], lines = new Map<string, Promise<AudioBuffer | null>>();
let phoneLine: { src: AudioBufferSourceNode; end: number } | null = null;
/** how loud somebody d metres away is: normal up to 2.5 m, then falling away fast */
export const earshot = (d: number) => (d > 34 ? 0 : (d < 2.5 ? 1 : (2.5 / d) ** 1.45) * Math.min(1, (34 - d) / 8));
function place(t: Talk, first = false) {
  const dx = t.x - L.x, dz = t.z - L.z, d = Math.hypot(dx, dz), now = ctx!.currentTime, k = first ? 0.001 : 0.09;
  t.g.gain.setTargetAtTime(earshot(d) * 0.95, now, k);
  t.lp.frequency.setTargetAtTime(Math.max(750, 15000 * Math.exp(-d / 9)), now, k); // the further off, the duller
  t.pan?.pan.setTargetAtTime(d < 0.5 ? 0 : (dx * Math.cos(L.yaw) - dz * Math.sin(L.yaw)) / d * Math.min(0.75, d / 5), now, k);
}
function hear() { if (!ctx) return; for (let i = talks.length - 1; i >= 0; i--) { if (talks[i].end < ctx.currentTime) talks.splice(i, 1); else place(talks[i]); } }
const line = (name: string) => { let p = lines.get(name); if (!p) lines.set(name, (p = fetch(`${import.meta.env.BASE_URL}sounds/voz/${name}.mp3`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject())).then((a) => ctx!.decodeAudioData(a)).catch(() => null))); return p; };
/** say a recorded line at (x,z); false if too far to hear or too many people are talking already */
export function voice(name: string, x: number, z: number, rate = 1): boolean {
  const c = ctx; if (!c || !master || c.state !== "running") return false;
  hear(); if (talks.length >= 4 || earshot(Math.hypot(x - L.x, z - L.z)) < 0.015) return false;
  const t: Talk = { x, z, g: c.createGain(), lp: c.createBiquadFilter(), pan: c.createStereoPanner ? c.createStereoPanner() : null, end: c.currentTime + 4 };
  t.g.gain.value = 0; t.lp.type = "lowpass"; talks.push(t); place(t, true);
  void line(name).then((b) => { if (!b || !master) { t.end = 0; return; } const s = c.createBufferSource(); s.buffer = b; s.playbackRate.value = rate; s.connect(t.lp).connect(t.g); if (t.pan) t.g.connect(t.pan).connect(master); else t.g.connect(master); s.start(); t.end = c.currentTime + b.duration / rate; });
  return true;
}
/** somebody on the phone: right in your ear wherever you are, one at a time */
export function phoneVoice(name: string) {
  const c = ctx; if (!c || !master) return;
  void line(name).then((b) => {
    if (!b || !master) return; try { phoneLine?.src.stop(); } catch { /* already over */ }
    const s = c.createBufferSource(), hp = c.createBiquadFilter(), lp = c.createBiquadFilter(), g = c.createGain(); s.buffer = b; hp.type = "highpass"; hp.frequency.value = 260; lp.type = "lowpass"; lp.frequency.value = 4600; g.gain.value = 1.25;
    s.connect(hp).connect(lp).connect(g).connect(master); s.start(); phoneLine = { src: s, end: c.currentTime + b.duration };
  });
}

/** a looping sample whose volume and pitch you set every frame (0 volume = silent, keeps the voice) */
export class Loop {
  private src: AudioBufferSourceNode | null = null; private g: GainNode | null = null;
  constructor(private k: SoundKey, private range = 18) {}
  set(vol: number, rate = 1, x?: number, z?: number) {
    const c = vol > 0 ? ac() : ctx; if (!c || !master) return;
    if (!this.src) {
      const b = BUF[this.k]; if (!b || vol <= 0) return;
      this.src = c.createBufferSource(); this.src.buffer = b; this.src.loop = true;
      this.g = c.createGain(); this.g.gain.value = 0;
      this.src.connect(this.g).connect(master);
      this.src.start(c.currentTime, Math.random() * b.duration);
    }
    const d = x === undefined || z === undefined ? 0 : Math.hypot(x - L.x, z - L.z);
    this.g!.gain.setTargetAtTime(vol / (1 + d / this.range), c.currentTime, 0.08);
    this.src.playbackRate.setTargetAtTime(rate, c.currentTime, 0.08);
  }
}

function burst(dur: number, freq: number, q: number, vol: number, x?: number, z?: number, type: BiquadFilterType = "lowpass") {
  const c = ac(); if (!c || !noise || !master) return;
  const v = vol * falloff(x, z); if (v < 0.01) return;
  const src = c.createBufferSource(); src.buffer = noise; src.playbackRate.value = 0.7 + Math.random() * 0.6;
  const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = c.createGain(); const t = c.currentTime;
  g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(f).connect(g).connect(master);
  src.start(t, Math.random() * 0.5, dur + 0.05);
}
function tone(f0: number, f1: number, dur: number, vol: number, type: OscillatorType = "sine", x?: number, z?: number) {
  const c = ac(); if (!c || !master) return;
  const v = vol * falloff(x, z); if (v < 0.01) return;
  const o = c.createOscillator(); o.type = type; const g = c.createGain(); const t = c.currentTime;
  o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g).connect(master); o.start(t); o.stop(t + dur + 0.02);
}

export const sfx = {
  /** 0 a job begins, 1 passed, 2 failed, 3 a step done */
  mission(k: number) { const N = [[392, 523, 659], [523, 659, 784, 1047, 1319], [330, 277, 208], [880, 1175]][k], gap = [130, 125, 210, 70][k]; N.forEach((f, i) => setTimeout(() => { tone(f, f, k === 3 ? 0.12 : 0.42, 0.16, "triangle"); if (k < 3) tone(f / 2, f / 2, 0.5, 0.1, "sine"); }, i * gap)); },
  shot(kind: "pistol" | "smg" | "shotgun" | "rifle", x?: number, z?: number) {
    if (play(kind === "smg" ? "pistol" : kind, kind === "shotgun" ? 0.9 : 0.75, x, z, kind === "smg" ? 1.25 : 1, kind === "smg" ? 0.35 : 1.6)) return;
    const big = kind === "shotgun" ? 1.4 : kind === "rifle" ? 1.15 : kind === "smg" ? 0.8 : 1;
    burst(0.09 * big + 0.05, 2600 / big, 0.7, 0.9 * big, x, z);
    burst(0.25 * big, 380, 0.5, 0.7 * big, x, z);
    tone(160 * big, 45, 0.12 * big, 0.5, "sine", x, z);
  },
  /** a missile's seeker: a slow growl while it looks, a fast high tone once it has you */
  seeker(locked: boolean) { tone(locked ? 1650 : 720, locked ? 1650 : 690, locked ? 0.1 : 0.09, 0.09, "square"); },
  /** a carriage's doors: chime, then air */
  doors(x: number, z: number, open: boolean) { if (!open) [988, 784, 988, 784].forEach((f, i) => setTimeout(() => tone(f, f, 0.14, 0.12, "sine", x, z), i * 150)); else tone(660, 660, 0.2, 0.1, "sine", x, z); setTimeout(() => burst(0.5, 2600, 0.8, 0.16, x, z), open ? 60 : 500); },
  whistle(x: number, z: number, long = false) { for (const [t, d] of long ? [[0, 0.35], [450, 0.35], [900, 0.9]] : [[0, 0.32]]) setTimeout(() => { for (const f of [2380, 2510]) tone(f, f * 1.01, d, 0.13, "sine", x, z); burst(d, 2600, 6, 0.1, x, z, "bandpass"); }, t); },
  kick(x: number, z: number, hard: number) { burst(0.05, 1400, 1, 0.25 + hard * 0.35, x, z); tone(150, 62, 0.11, 0.35 + hard * 0.4, "sine", x, z); },
  splash(x: number, z: number, big = 0.4) { burst(0.35 + big * 0.4, 1500, 0.7, big, x, z, "bandpass"); },
  reel() { tone(1300, 900, 0.018, 0.09, "square"); },
  clap(n = 14) { for (let i = 0; i < n; i++) setTimeout(() => burst(0.03, 1500 + Math.random() * 900, 1.2, 0.12, undefined, undefined, "bandpass"), Math.random() * 1900); },
  click() { tone(1800, 1200, 0.03, 0.2, "square"); },
  reload() { if (play("reload", 0.6)) return; tone(900, 700, 0.05, 0.15, "square"); setTimeout(() => tone(600, 500, 0.06, 0.18, "square"), 260); },
  punch(x?: number, z?: number) { if (play("punch", 0.7, x, z)) return; burst(0.08, 900, 1, 0.6, x, z); tone(110, 50, 0.1, 0.5, "sine", x, z); },
  swing() { burst(0.14, 1800, 2, 0.25, undefined, undefined, "bandpass"); },
  hitFlesh(x?: number, z?: number) { burst(0.06, 700, 1, 0.45, x, z); },
  ricochet(x?: number, z?: number) { tone(2400 + Math.random() * 1200, 900, 0.12, 0.12, "triangle", x, z); },
  explosion(x?: number, z?: number) { if (play("explosion", 1.2, x, z, 1, 4)) return; burst(1.3, 500, 0.4, 1.4, x, z); tone(70, 25, 1.1, 0.9, "sine", x, z); },
  pickup() { tone(880, 1320, 0.09, 0.25, "triangle"); setTimeout(() => tone(1320, 1760, 0.1, 0.2, "triangle"), 80); },
  cash() { if (play("cash", 0.5)) return; tone(1500, 2200, 0.06, 0.2, "square"); setTimeout(() => tone(2200, 2600, 0.08, 0.18, "square"), 70); },
  buy() { tone(660, 990, 0.12, 0.25, "triangle"); },
  deny() { tone(220, 160, 0.18, 0.25, "square"); },
  crash(force: number, x?: number, z?: number) { play("crash", Math.min(1, 0.25 + force / 30), x, z, 1, force > 12 ? 2.5 : 1.2) || this.punch(x, z); },
  thud(x?: number, z?: number) { play("thud", 0.8, x, z) || this.punch(x, z); },
  screech(x?: number, z?: number) { play("screech", 0.5, x, z, 1, 1.2); },
  horn(x?: number, z?: number) { play("horn", 0.55, x, z, 1, 0.9); },
  /** a driver's horn: how long they lean on it and its pitch */
  honk(x: number, z: number, dur: number, pitch = 1) { play("horn", 0.6, x, z, pitch, dur); },
  bell(x?: number, z?: number) { play("tram", 0.6, x, z); },
  bark(x: number, z: number, pitch = 1) { if (!play("ladrar", 0.8 * earshot(Math.hypot(x - L.x, z - L.z) * 0.5), undefined, undefined, pitch)) for (const t of [0, 230]) setTimeout(() => { tone(520 * pitch, 210 * pitch, 0.13, 0.3, "sawtooth", x, z); burst(0.1, 900, 1, 0.3, x, z); }, t); },
  meow(x: number, z: number, pitch = 1) { play("miar", 0.6 * earshot(Math.hypot(x - L.x, z - L.z) * 0.7), undefined, undefined, pitch) || tone(720, 430, 0.5, 0.1, "triangle", x, z); },
  gull(x: number, z: number) { play("gaivota", 0.35, x, z) || [0, 260, 520].forEach((t) => setTimeout(() => tone(1500, 1050, 0.2, 0.05, "triangle", x, z), t)); },
  wings(x: number, z: number) { play("asas", 0.55, x, z) || [0, 70, 140, 210, 290, 380].forEach((t) => setTimeout(() => burst(0.06, 1500, 0.8, 0.22, x, z), t)); },
  /** far off, thunder is late and low */
  thunder(far: number) { play("trovao", 1.1 - far * 0.6, undefined, undefined, 1 - far * 0.25) || burst(3, 160, 0.4, 0.9 - far * 0.4); },
  scream(x?: number, z?: number) { play("scream", 0.6, x, z, 1, 3); },
  star() { tone(520, 780, 0.2, 0.22, "sawtooth"); },
};

/** a police siren that wails while `on`, louder when close */
export class Siren {
  private loop = new Loop("siren", 30);
  private osc: OscillatorNode | null = null; private g: GainNode | null = null; private lfo: OscillatorNode | null = null;
  set(on: boolean, x = 0, z = 0) {
    const c = on ? ac() : ctx;
    if (!c || !master) return;
    if (BUF.siren && !this.osc) { this.loop.set(on ? 0.35 : 0, 1, x, z); return; }
    if (on && !this.osc) {
      this.osc = c.createOscillator(); this.osc.type = "sawtooth"; this.osc.frequency.value = 700;
      this.lfo = c.createOscillator(); this.lfo.frequency.value = 0.45;
      const depth = c.createGain(); depth.gain.value = 260; this.lfo.connect(depth).connect(this.osc.frequency);
      const f = c.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 1600;
      this.g = c.createGain(); this.g.gain.value = 0;
      this.osc.connect(f).connect(this.g).connect(master);
      this.osc.start(); this.lfo.start();
    }
    if (this.g) this.g.gain.setTargetAtTime(on ? 0.12 * falloff(x, z) : 0, c.currentTime, 0.1);
  }
}
