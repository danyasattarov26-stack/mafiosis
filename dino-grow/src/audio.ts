/*
  Sounds, music and the voice.
  - Dinosaur calls are short recordings (public/sfx); bugs, frogs, birds, bites and sparkles are made here with WebAudio.
  - The voice plays a recorded line from public/voice when there is one, and otherwise the device's own Russian voice reads it.
*/
import { voiceLines } from './data/tree';

/** voice lines with a recording in public/voice */
const RECORDED_VOICE = new Set([
  'hello', 'pick', 'yum', 'almost', 'grow', 'wow', 'top', 'roar', 'change', 'big', 'hungry', 'secret', 'book', 'friend', 'bye', 'vine-fly',
  'as-archaeopteryx', 'fact-archaeopteryx', 'name-dimorphodon', 'as-dimorphodon', 'fact-dimorphodon', 'name-pterodactylus', 'as-pterodactylus', 'fact-pterodactylus',
  'name-rhamphorhynchus', 'as-rhamphorhynchus', 'fact-rhamphorhynchus', 'name-pteranodon', 'as-pteranodon', 'fact-pteranodon', 'name-tapejara', 'as-tapejara',
  'fact-tapejara', 'name-tupandactylus', 'as-tupandactylus', 'fact-tupandactylus', 'name-quetzalcoatlus', 'as-quetzalcoatlus', 'fact-quetzalcoatlus',
  'name-skyking', 'as-skyking', 'fact-skyking', 'name-snail', 'as-snail', 'fact-snail', 'name-turtle', 'as-turtle', 'fact-turtle', 'name-protoceratops',
]);
export const hasRecording = (key: string) => RECORDED_VOICE.has(key);

/** each animal's call: recordings by name, or a made-up sound */
const CALLS: Record<string, string[]> = {
  rex: ['rex', 'rex2'], giant: ['giant', 'giant2'], raptor: ['raptor', 'raptor2', 'raptor3'], small: ['small', 'baby'],
  herb: ['herb', 'herb2'], ptero: ['ptero'], croc: ['croc'],
};
const FILES = ['rex', 'rex2', 'giant', 'giant2', 'raptor', 'raptor2', 'raptor3', 'small', 'baby', 'herb', 'herb2', 'ptero', 'croc', 'stomp'];

const LS = 'dino-grow:volume';
class Sound {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfx!: GainNode;
  private musicGain!: GainNode;
  private buffers = new Map<string, AudioBuffer>();
  private music: HTMLAudioElement | null = null;
  private musicNode: MediaElementAudioSourceNode | null = null;
  private voiceEl: HTMLAudioElement | null = null;
  private lines = voiceLines();
  private queue: string[] = [];
  private speaking = false;
  volume = 0.8;
  musicOn = true;

  constructor() {
    try { const v = JSON.parse(localStorage.getItem(LS) || 'null'); if (v) { this.volume = v.volume ?? 0.8; this.musicOn = v.music ?? true; } } catch { /* private mode */ }
  }

  /** call from the first tap: browsers only allow sound after one */
  unlock() {
    if (this.ctx) { if (this.ctx.state !== 'running') this.ctx.resume(); return; }
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    this.ctx = new AC();
    this.master = this.ctx.createGain(); this.master.gain.value = this.volume; this.master.connect(this.ctx.destination);
    this.sfx = this.ctx.createGain(); this.sfx.connect(this.master);
    this.musicGain = this.ctx.createGain(); this.musicGain.gain.value = 0.22; this.musicGain.connect(this.master);
    for (const f of FILES) fetch(`./sfx/${f}.mp3`).then(r => r.arrayBuffer()).then(b => this.ctx!.decodeAudioData(b)).then(buf => this.buffers.set(f, buf)).catch(() => {});
    this.startMusic();
    // iOS sometimes needs the speech engine woken from a tap, too
    try { if ('speechSynthesis' in window) { const u = new SpeechSynthesisUtterance(''); u.volume = 0; speechSynthesis.speak(u); } } catch { /* none */ }
  }

  setVolume(v: number) { this.volume = v; if (this.ctx) this.master.gain.value = v; if (this.voiceEl) this.voiceEl.volume = v; this.save(); }
  setMusic(on: boolean) { this.musicOn = on; if (this.music) { if (on) this.music.play().catch(() => {}); else this.music.pause(); } this.save(); }
  private save() { try { localStorage.setItem(LS, JSON.stringify({ volume: this.volume, music: this.musicOn })); } catch { /* private mode */ } }

  private startMusic() {
    if (this.music || !this.ctx) return;
    const a = new Audio('./assets/music/happyAlley.mp3'); a.loop = true; a.crossOrigin = 'anonymous';
    this.music = a;
    try { this.musicNode = this.ctx.createMediaElementSource(a); this.musicNode.connect(this.musicGain); } catch { a.volume = 0.2; }
    if (this.musicOn) a.play().catch(() => {});
  }
  /** quieter music while the voice talks */
  private duck(on: boolean) { if (this.ctx) this.musicGain.gain.setTargetAtTime(on ? 0.08 : 0.22, this.ctx.currentTime, 0.15); }
  pause(p: boolean) { if (!this.ctx) return; if (p) this.ctx.suspend(); else this.ctx.resume(); if (this.music && this.musicOn) { if (p) this.music.pause(); else this.music.play().catch(() => {}); } }

  // ---------- recordings ----------
  private play(name: string, vol = 1, rate = 1) {
    const b = this.buffers.get(name); if (!b || !this.ctx) return;
    const s = this.ctx.createBufferSource(); s.buffer = b; s.playbackRate.value = rate;
    const g = this.ctx.createGain(); g.gain.value = vol; s.connect(g).connect(this.sfx); s.start();
  }

  /** an animal's call. size (body length) makes it deeper and louder */
  call(kind: string, size = 1, vol = 1) {
    if (!this.ctx) return;
    const files = CALLS[kind];
    const rate = Math.max(0.6, Math.min(1.5, 1.25 - Math.log2(Math.max(0.2, size)) * 0.08));
    if (files) { this.play(files[Math.floor(Math.random() * files.length)], vol, rate); return; }
    switch (kind) {
      case 'bug': this.buzz(vol); break;
      case 'flutter': this.chirp(vol, 1800, 3); break;
      case 'parrot': this.chirp(vol, 1300, 4); break;
      case 'owl': this.hoot(vol); break;
      case 'frog': this.croak(vol, size); break;
      case 'snail': this.slurp(vol); break;
      case 'turtle': this.play('baby', vol * 0.7, 1.2); break;
      case 'bubble': this.bubble(vol); break;
      case 'sea': this.play('croc', vol, rate * 1.15); this.bubble(vol * 0.6); break;
      default: this.play('small', vol, rate);
    }
  }
  stomp(size: number) { if (size > 4) this.play('stomp', Math.min(1, size / 30), 0.9); }

  // ---------- made-up sounds ----------
  private env(t0: number, a: number, d: number, peak: number) {
    const g = this.ctx!.createGain(); g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(peak, t0 + a); g.gain.exponentialRampToValueAtTime(0.001, t0 + a + d); g.connect(this.sfx); return g;
  }
  private osc(type: OscillatorType, f: number, t0: number, dur: number, out: AudioNode) { const o = this.ctx!.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t0); o.connect(out); o.start(t0); o.stop(t0 + dur + 0.05); return o; }

  /** a happy munch */
  bite(size = 1) {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    const base = 520 - Math.min(300, Math.log2(Math.max(0.2, size) + 1) * 60);
    for (let i = 0; i < 2; i++) { const g = this.env(t + i * 0.09, 0.005, 0.08, 0.35); const o = this.osc('triangle', base * (i ? 1.25 : 1), t + i * 0.09, 0.1, g); o.frequency.exponentialRampToValueAtTime(base * 0.5, t + i * 0.09 + 0.09); }
  }
  /** rising chimes: you grew */
  sparkle(n = 5) {
    if (!this.ctx) return; const t = this.ctx.currentTime, notes = [523, 659, 784, 1047, 1319, 1568];
    for (let i = 0; i < n; i++) { const g = this.env(t + i * 0.07, 0.005, 0.4, 0.18); this.osc('sine', notes[i % notes.length], t + i * 0.07, 0.45, g); }
  }
  /** a soft whoosh and pop: you changed */
  poof() {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    const len = 0.6, buf = this.ctx.createBuffer(1, this.ctx.sampleRate * len, this.ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
    const s = this.ctx.createBufferSource(); s.buffer = buf; const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.setValueAtTime(400, t); f.frequency.exponentialRampToValueAtTime(3000, t + 0.5);
    const g = this.env(t, 0.05, 0.5, 0.5); s.connect(f).connect(g); s.start(t);
    this.sparkle(6);
  }
  /** a little star: you caught a small animal */
  star() { if (!this.ctx) return; const t = this.ctx.currentTime; [880, 1175, 1760].forEach((f, i) => { const g = this.env(t + i * 0.05, 0.005, 0.25, 0.15); this.osc('square', f, t + i * 0.05, 0.3, g); }); }
  /** a soft boing: a big animal bumped you */
  boing() { if (!this.ctx) return; const t = this.ctx.currentTime; const g = this.env(t, 0.01, 0.35, 0.3); const o = this.osc('sine', 300, t, 0.4, g); o.frequency.exponentialRampToValueAtTime(120, t + 0.15); o.frequency.exponentialRampToValueAtTime(260, t + 0.35); }
  /** a tap on a button */
  tap() { if (!this.ctx) return; const t = this.ctx.currentTime; const g = this.env(t, 0.003, 0.06, 0.2); this.osc('sine', 900, t, 0.08, g); }
  private buzz(vol: number) { const t = this.ctx!.currentTime; const g = this.env(t, 0.02, 0.4, 0.12 * vol); const o = this.osc('sawtooth', 190, t, 0.45, g); const l = this.osc('sine', 30, t, 0.45, this.ctx!.createGain()); const lg = this.ctx!.createGain(); lg.gain.value = 40; l.disconnect(); l.connect(lg).connect(o.frequency); }
  /** a few rising bubbles */
  private bubble(vol: number) { const t = this.ctx!.currentTime; for (let i = 0; i < 5; i++) { const d = i * 0.07 + Math.random() * 0.03, f = 380 + Math.random() * 500; const g = this.env(t + d, 0.004, 0.08, 0.16 * vol); const o = this.osc('sine', f, t + d, 0.09, g); o.frequency.exponentialRampToValueAtTime(f * 2.2, t + d + 0.08); } }
  private chirp(vol: number, f: number, n: number) { const t = this.ctx!.currentTime; for (let i = 0; i < n; i++) { const g = this.env(t + i * 0.09, 0.005, 0.07, 0.15 * vol); const o = this.osc('sine', f, t + i * 0.09, 0.08, g); o.frequency.exponentialRampToValueAtTime(f * 1.6, t + i * 0.09 + 0.06); } }
  private hoot(vol: number) { const t = this.ctx!.currentTime; [0, 0.5].forEach((d, i) => { const g = this.env(t + d, 0.05, 0.35, 0.25 * vol); const o = this.osc('sine', i ? 330 : 370, t + d, 0.4, g); o.frequency.exponentialRampToValueAtTime(i ? 300 : 340, t + d + 0.35); }); }
  private croak(vol: number, size: number) { const t = this.ctx!.currentTime; const f = 130 / Math.max(0.6, Math.min(2, size)); for (let i = 0; i < 2; i++) { const g = this.env(t + i * 0.22, 0.01, 0.16, 0.3 * vol); const o = this.osc('square', f, t + i * 0.22, 0.18, g); o.frequency.exponentialRampToValueAtTime(f * 0.7, t + i * 0.22 + 0.15); } }
  private slurp(vol: number) { const t = this.ctx!.currentTime; const g = this.env(t, 0.05, 0.3, 0.2 * vol); const o = this.osc('sine', 200, t, 0.35, g); o.frequency.exponentialRampToValueAtTime(500, t + 0.3); }

  // ---------- the voice ----------
  /** say a line by its key (see voiceLines); lines wait their turn. now=true drops what's waiting */
  say(key: string, now = false) {
    if (!this.lines[key]) return;
    if (now) { this.queue = []; this.stopVoice(); }
    if (this.queue.length > 2) return;
    this.queue.push(key); if (!this.speaking) this.nextLine();
  }
  get busy() { return this.speaking; }
  private stopVoice() {
    if (this.voiceEl) { this.voiceEl.pause(); this.voiceEl = null; }
    try { speechSynthesis.cancel(); } catch { /* none */ }
    this.speaking = false;
  }
  private nextLine() {
    const key = this.queue.shift();
    if (!key) { this.speaking = false; this.duck(false); return; }
    this.speaking = true; this.duck(true);
    const done = () => { if (this.speaking) setTimeout(() => this.nextLine(), 150); };
    if (RECORDED_VOICE.has(key)) {
      const a = new Audio(`./voice/${key}.mp3`); a.volume = this.volume; this.voiceEl = a;
      a.onended = done; a.onerror = () => this.tts(key, done);
      a.play().catch(() => this.tts(key, done));
    } else this.tts(key, done);
  }
  private tts(key: string, done: () => void) {
    try {
      if (!('speechSynthesis' in window)) { setTimeout(done, 300); return; }
      const u = new SpeechSynthesisUtterance(this.lines[key]); u.lang = 'ru-RU'; u.rate = 0.92; u.pitch = 1.15; u.volume = this.volume;
      const ru = speechSynthesis.getVoices().filter(v => v.lang.toLowerCase().startsWith('ru'));
      const pick = ru.find(v => /milena|katya|alena|female|жен/i.test(v.name)) ?? ru[0]; if (pick) u.voice = pick;
      let ended = false; const end = () => { if (!ended) { ended = true; done(); } };
      u.onend = end; u.onerror = end; setTimeout(end, 9000);
      speechSynthesis.speak(u);
    } catch { setTimeout(done, 300); }
  }
}
export const sound = new Sound();
