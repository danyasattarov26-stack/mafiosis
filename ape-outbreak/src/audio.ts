import * as THREE from 'three';

export type Sfx = 'slap' | 'slapMetal' | 'zap' | 'hit' | 'goo' | 'infect' | 'horn' | 'groan' | 'screech' | 'key' | 'coin' | 'buy'
  | 'sting' | 'creak' | 'scrape' | 'heartbeat' | 'drip' | 'deepcall' | 'rumble' | 'jumpscare';
export const SFX: Sfx[] = ['slap', 'slapMetal', 'zap', 'hit', 'goo', 'infect', 'horn', 'groan', 'screech', 'key', 'coin', 'buy',
  'sting', 'creak', 'scrape', 'heartbeat', 'drip', 'deepcall', 'rumble', 'jumpscare'];

type Recipe = (c: AudioContext, out: AudioNode, t: number) => void;

let noiseBuf: AudioBuffer | null = null;
function noise(c: AudioContext): AudioBufferSourceNode {
  if (!noiseBuf || noiseBuf.sampleRate !== c.sampleRate) {
    noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const s = c.createBufferSource(); s.buffer = noiseBuf; return s;
}
function env(c: AudioContext, out: AudioNode, t: number, peak: number, attack: number, decay: number): GainNode {
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  g.connect(out);
  return g;
}
function osc(c: AudioContext, type: OscillatorType, f0: number, f1: number, t: number, dur: number, to: AudioNode) {
  const o = c.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  o.connect(to); o.start(t); o.stop(t + dur + 0.05);
}
function burst(c: AudioContext, t: number, dur: number, type: BiquadFilterType, f: number, q: number, to: AudioNode) {
  const n = noise(c), bq = c.createBiquadFilter();
  bq.type = type; bq.frequency.value = f; bq.Q.value = q;
  n.connect(bq); bq.connect(to); n.start(t); n.stop(t + dur);
}

/** synthesized sounds: short, original, made in WebAudio */
export const RECIPES: Record<string, Recipe> = {
  slap: (c, out, t) => { burst(c, t, 0.12, 'bandpass', 1400, 0.9, env(c, out, t, 0.9, 0.002, 0.09)); osc(c, 'sine', 160, 70, t, 0.08, env(c, out, t, 0.5, 0.002, 0.07)); },
  slapMetal: (c, out, t) => {
    burst(c, t, 0.1, 'highpass', 2500, 0.7, env(c, out, t, 0.6, 0.002, 0.06));
    for (const f of [523, 1187, 1873]) osc(c, 'sine', f, f * 0.98, t, 0.45, env(c, out, t, 0.18, 0.002, 0.4));
  },
  zap: (c, out, t) => { osc(c, 'square', 1900, 260, t, 0.13, env(c, out, t, 0.25, 0.003, 0.12)); osc(c, 'sawtooth', 950, 180, t, 0.1, env(c, out, t, 0.12, 0.003, 0.09)); },
  hit: (c, out, t) => { burst(c, t, 0.08, 'lowpass', 900, 1, env(c, out, t, 0.8, 0.002, 0.07)); },
  goo: (c, out, t) => {
    burst(c, t, 0.35, 'lowpass', 600, 4, env(c, out, t, 0.9, 0.01, 0.3));
    osc(c, 'sine', 320, 60, t, 0.3, env(c, out, t, 0.7, 0.005, 0.28));
    osc(c, 'triangle', 90, 220, t + 0.12, 0.15, env(c, out, t + 0.12, 0.3, 0.005, 0.14));
  },
  infect: (c, out, t) => {
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(2400, t); lp.frequency.exponentialRampToValueAtTime(300, t + 1.1);
    lp.connect(env(c, out, t, 0.35, 0.02, 1.1));
    for (const f of [220, 233, 311]) osc(c, 'sawtooth', f, f / 2, t, 1.1, lp);
  },
  horn: (c, out, t) => {
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1100;
    lp.connect(env(c, out, t, 0.4, 0.08, 1.4));
    osc(c, 'sawtooth', 196, 190, t, 1.5, lp); osc(c, 'sawtooth', 247, 240, t, 1.5, lp); osc(c, 'square', 98, 96, t, 1.5, lp);
  },
  key: (c, out, t) => { burst(c, t, 0.025, 'highpass', 3000, 0.7, env(c, out, t, 0.5, 0.001, 0.02)); osc(c, 'square', 1800, 1700, t, 0.02, env(c, out, t, 0.08, 0.001, 0.02)); },
  coin: (c, out, t) => { osc(c, 'sine', 988, 988, t, 0.08, env(c, out, t, 0.3, 0.002, 0.08)); osc(c, 'sine', 1319, 1319, t + 0.07, 0.25, env(c, out, t + 0.07, 0.3, 0.002, 0.22)); },
  // ——— Lights Out ———
  /** a dissonant stab: a cluster a semitone apart, and a hiss */
  sting: (c, out, t) => {
    for (const f of [311, 330, 349, 622]) osc(c, 'sawtooth', f, f * 0.97, t, 1.3, env(c, out, t, 0.13, 0.005, 1.25));
    burst(c, t, 0.4, 'highpass', 2500, 0.7, env(c, out, t, 0.35, 0.003, 0.38));
  },
  /** the catch: a boom under a rising shriek */
  jumpscare: (c, out, t) => {
    osc(c, 'sine', 140, 38, t, 0.9, env(c, out, t, 1, 0.003, 0.85));
    for (const f of [880, 932, 1245]) osc(c, 'sawtooth', f, f * 1.6, t, 1.2, env(c, out, t, 0.16, 0.004, 1.15));
    burst(c, t, 0.6, 'bandpass', 1800, 0.6, env(c, out, t, 0.7, 0.002, 0.55));
  },
  /** old wood or metal bending under something heavy */
  creak: (c, out, t) => {
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 850; bp.Q.value = 9; bp.connect(env(c, out, t, 0.45, 0.06, 0.65));
    osc(c, 'sawtooth', 70, 118, t, 0.7, bp); osc(c, 'square', 73, 109, t + 0.05, 0.6, bp);
  },
  /** something hard dragged across tiles */
  scrape: (c, out, t) => {
    burst(c, t, 0.55, 'bandpass', 2300, 3, env(c, out, t, 0.6, 0.04, 0.5));
    osc(c, 'sawtooth', 190, 160, t, 0.5, env(c, out, t, 0.08, 0.04, 0.45));
  },
  heartbeat: (c, out, t) => {
    osc(c, 'sine', 62, 38, t, 0.16, env(c, out, t, 0.9, 0.005, 0.15));
    osc(c, 'sine', 58, 36, t + 0.27, 0.16, env(c, out, t + 0.27, 0.6, 0.005, 0.15));
  },
  drip: (c, out, t) => {
    osc(c, 'sine', 1900, 650, t, 0.06, env(c, out, t, 0.35, 0.001, 0.06));
    osc(c, 'sine', 1200, 900, t + 0.05, 0.1, env(c, out, t + 0.05, 0.08, 0.002, 0.12));
  },
  /** a vast animal far below: a slow falling groan */
  deepcall: (c, out, t) => {
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 320; lp.Q.value = 4; lp.connect(env(c, out, t, 0.9, 0.8, 2.6));
    osc(c, 'sawtooth', 48, 30, t, 3.2, lp); osc(c, 'sawtooth', 48.6, 31, t, 3.2, lp);
    osc(c, 'sine', 96, 61, t + 0.4, 2.6, env(c, out, t + 0.4, 0.25, 0.6, 2));
  },
  rumble: (c, out, t) => {
    burst(c, t, 2.6, 'lowpass', 140, 1, env(c, out, t, 0.9, 0.4, 2.2));
    osc(c, 'sine', 38, 30, t, 2.5, env(c, out, t, 0.5, 0.5, 2));
  },
  buy: (c, out, t) => { [523, 659, 784, 1047].forEach((f, i) => osc(c, 'triangle', f, f, t + i * 0.08, 0.18, env(c, out, t + i * 0.08, 0.3, 0.003, 0.16))); },
};

export const SOURCES: Record<Sfx, { files: string[] } | { synth: string }> = {
  slap: { synth: 'slap' }, slapMetal: { synth: 'slapMetal' }, zap: { synth: 'zap' }, hit: { synth: 'hit' }, goo: { synth: 'goo' },
  infect: { synth: 'infect' }, horn: { synth: 'horn' }, key: { synth: 'key' }, coin: { synth: 'coin' }, buy: { synth: 'buy' },
  sting: { synth: 'sting' }, creak: { synth: 'creak' }, scrape: { synth: 'scrape' }, heartbeat: { synth: 'heartbeat' }, drip: { synth: 'drip' },
  deepcall: { synth: 'deepcall' }, rumble: { synth: 'rumble' }, jumpscare: { synth: 'jumpscare' },
  groan: { files: ['groan1.mp3', 'groan2.mp3'] },
  screech: { files: ['screech.mp3'] },
};

/** sound for the game: positional effects through the camera's listener, and a tense drone */
class Sound {
  private listener: THREE.AudioListener | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private drone: { gain: GainNode; lp: BiquadFilterNode; pulse: GainNode; oscs: OscillatorNode[]; am: OscillatorNode } | null = null;
  private amb = 'city';
  private recent = new Map<Sfx, number>();

  init(listener: THREE.AudioListener) {
    this.listener = listener;
    const c = listener.context;
    for (const s of SFX) {
      const src = SOURCES[s];
      if ('files' in src) for (const f of src.files) {
        fetch('sfx/' + f).then(r => r.arrayBuffer()).then(b => c.decodeAudioData(b)).then(buf => this.buffers.set(f, buf)).catch(() => {});
      }
    }
  }

  unlock() {
    const c = this.listener?.context;
    if (!c) return;
    if (c.state !== 'running') c.resume().catch(() => {});
    if (!this.drone) this.startDrone(c);
  }

  play(s: Sfx, at?: THREE.Vector3, vol = 1) {
    const l = this.listener;
    if (!l || l.context.state !== 'running') return;
    const c = l.context, now = c.currentTime;
    // the same sound at most every 40 ms
    if (now - (this.recent.get(s) ?? -1) < 0.04) return;
    this.recent.set(s, now);
    const g = c.createGain(); g.gain.value = vol;
    if (at) {
      const p = c.createPanner();
      p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = 2; p.maxDistance = 60; p.rolloffFactor = 1.2;
      p.positionX.value = at.x; p.positionY.value = at.y; p.positionZ.value = at.z;
      g.connect(p); p.connect(l.getInput());
    } else g.connect(l.getInput());
    const src = SOURCES[s];
    if ('synth' in src) RECIPES[src.synth](c, g, now);
    else {
      const f = src.files[Math.floor(Math.random() * src.files.length)];
      const buf = this.buffers.get(f);
      if (!buf) return;
      const b = c.createBufferSource(); b.buffer = buf; b.playbackRate.value = 0.85 + Math.random() * 0.3;
      b.connect(g); b.start(now);
    }
  }

  private startDrone(c: AudioContext) {
    const gain = c.createGain(); gain.gain.value = 0.0001;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 220; lp.Q.value = 6;
    const oscs = [55, 55.4, 82.4].map(f => { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.connect(lp); o.start(); return o; });
    const lfo = c.createOscillator(); lfo.frequency.value = 0.08; const lg = c.createGain(); lg.gain.value = 90; lfo.connect(lg); lg.connect(lp.frequency); lfo.start();
    // a heartbeat pulse that rises with danger
    const pulse = c.createGain(); pulse.gain.value = 0;
    const beat = c.createOscillator(); beat.type = 'sine'; beat.frequency.value = 46; beat.connect(pulse); beat.start();
    const am = c.createOscillator(); am.frequency.value = 1.6; const amg = c.createGain(); amg.gain.value = 0.5; am.connect(amg); amg.connect(pulse.gain); am.start();
    lp.connect(gain); pulse.connect(gain);
    gain.connect(this.listener!.getInput());
    this.drone = { gain, lp, pulse, oscs, am };
    this.ambience(this.amb);
  }

  /** each place hums its own way: the city's dusk, the lobby's lift, the subway, the hospital lights, the trench, the pit */
  ambience(area: string) {
    this.amb = area;
    const d = this.drone, c = this.listener?.context;
    if (!d || !c) return;
    const F: Record<string, number[]> = { city: [55, 55.4, 82.4], hub: [50, 50.3, 100], l1: [41.2, 41.5, 61.7], l2: [60, 60.15, 120], l3: [27.5, 27.7, 41.2], l4: [36.7, 37.1, 55] };
    (F[area] || F.city).forEach((f, i) => d.oscs[i].frequency.setTargetAtTime(f, c.currentTime, 1.5));
  }

  /** the heartbeat in the drone: 0 calm … 1 something is right behind you */
  heart(k: number) {
    const d = this.drone, c = this.listener?.context;
    if (!d || !c) return;
    k = Math.max(0, Math.min(1, k));
    d.am.frequency.setTargetAtTime(1 + 1.9 * k, c.currentTime, 0.4);
    d.pulse.gain.setTargetAtTime(k > 0.15 ? 0.25 + k : 0, c.currentTime, 0.3);
  }

  /** 0 calm … 1 swarmed */
  music(intensity: number) {
    const d = this.drone, c = this.listener?.context;
    if (!d || !c) return;
    const k = Math.max(0, Math.min(1, intensity)), t = c.currentTime;
    d.gain.gain.setTargetAtTime(0.05 + 0.08 * k, t, 0.8);
    d.lp.frequency.setTargetAtTime(200 + 900 * k, t, 0.8);
    d.pulse.gain.setTargetAtTime(k > 0.4 ? (k - 0.4) * 1.2 : 0, t, 0.5);
  }
}

export const sound = new Sound();
