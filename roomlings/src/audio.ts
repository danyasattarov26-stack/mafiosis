import * as THREE from 'three';

type Recipe = (c: AudioContext, out: AudioNode, t: number) => void;
let nb: AudioBuffer | null = null;
function noise(c: AudioContext) {
  if (!nb) { nb = c.createBuffer(1, c.sampleRate, c.sampleRate); const d = nb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const s = c.createBufferSource(); s.buffer = nb; s.loop = true; return s;
}
function env(c: AudioContext, out: AudioNode, t: number, peak: number, a: number, d: number) {
  const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + a + d); g.connect(out); return g;
}
function osc(c: AudioContext, type: OscillatorType, f0: number, f1: number, t: number, dur: number, to: AudioNode) {
  const o = c.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur); o.connect(to); o.start(t); o.stop(t + dur + 0.05);
}
function burst(c: AudioContext, t: number, dur: number, type: BiquadFilterType, f: number, q: number, to: AudioNode) {
  const n = noise(c), b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; n.connect(b); b.connect(to); n.start(t); n.stop(t + dur);
}
const R: Record<string, Recipe> = {
  pat: (c, o, t) => { burst(c, t, 0.09, 'lowpass', 700, 0.8, env(c, o, t, 0.55, 0.002, 0.07)); osc(c, 'sine', 150, 80, t, 0.07, env(c, o, t, 0.35, 0.002, 0.06)); },
  shoot: (c, o, t) => { burst(c, t, 0.16, 'bandpass', 1500, 1.2, env(c, o, t, 0.5, 0.002, 0.14)); osc(c, 'triangle', 700, 180, t, 0.14, env(c, o, t, 0.3, 0.002, 0.13)); },
  bite: (c, o, t) => { osc(c, 'square', 420, 300, t, 0.05, env(c, o, t, 0.2, 0.001, 0.05)); osc(c, 'sine', 1300, 1250, t, 0.12, env(c, o, t, 0.18, 0.001, 0.12)); },
  place: (c, o, t) => { osc(c, 'sine', 520, 520, t, 0.09, env(c, o, t, 0.3, 0.002, 0.1)); },
  jump: (c, o, t) => { burst(c, t, 0.12, 'bandpass', 600, 0.8, env(c, o, t, 0.35, 0.01, 0.11)); },
  zip: (c, o, t) => [523, 659, 988].forEach((f, i) => osc(c, 'triangle', f, f, t + i * 0.06, 0.16, env(c, o, t + i * 0.06, 0.28, 0.003, 0.15))),
  no: (c, o, t) => { osc(c, 'square', 170, 120, t, 0.16, env(c, o, t, 0.14, 0.003, 0.15)); },
  click: (c, o, t) => { burst(c, t, 0.02, 'highpass', 2500, 0.7, env(c, o, t, 0.35, 0.001, 0.02)); },
  shrink: (c, o, t) => { osc(c, 'sine', 900, 110, t, 1.5, env(c, o, t, 0.35, 0.05, 1.5)); osc(c, 'triangle', 1350, 165, t, 1.5, env(c, o, t, 0.15, 0.05, 1.5)); },
  grow: (c, o, t) => { osc(c, 'sine', 110, 800, t, 0.9, env(c, o, t, 0.35, 0.05, 0.9)); },
  join: (c, o, t) => [659, 880].forEach((f, i) => osc(c, 'sine', f, f, t + i * 0.1, 0.2, env(c, o, t + i * 0.1, 0.25, 0.003, 0.2))),
};

class Sound {
  listener: THREE.AudioListener | null = null;
  private last = new Map<string, number>();
  private wind: { g: GainNode; f: BiquadFilterNode } | null = null;
  unlock() {
    const c = this.listener?.context as AudioContext | undefined;
    if (!c) return;
    if (c.state !== 'running') c.resume().catch(() => {});
    if (!this.wind) { const n = noise(c), f = c.createBiquadFilter(), g = c.createGain(); f.type = 'bandpass'; f.frequency.value = 500; f.Q.value = 0.7; g.gain.value = 0; n.connect(f); f.connect(g); g.connect(this.listener!.getInput()); n.start(); this.wind = { g, f }; }
  }
  play(s: string, at?: THREE.Vector3, vol = 1) {
    const l = this.listener;
    if (!l || l.context.state !== 'running') return;
    const c = l.context as AudioContext, t = c.currentTime;
    if (t - (this.last.get(s) ?? -1) < 0.05) return;
    this.last.set(s, t);
    const g = c.createGain(); g.gain.value = vol;
    if (at) { const p = c.createPanner(); p.panningModel = 'HRTF'; p.refDistance = 2; p.maxDistance = 60; p.positionX.value = at.x; p.positionY.value = at.y; p.positionZ.value = at.z; g.connect(p); p.connect(l.getInput()); } else g.connect(l.getInput());
    R[s]?.(c, g, t);
  }
  /** air rushing past, louder and higher with speed; a zip line sings */
  rush(speed: number, riding: boolean) {
    const w = this.wind; if (!w) return;
    const k = Math.min(1, Math.max(0, (speed - 3) / 10)), t = this.listener!.context.currentTime;
    w.g.gain.setTargetAtTime(k * 0.22 + (riding ? 0.12 : 0), t, 0.1);
    w.f.frequency.setTargetAtTime((riding ? 1400 : 400) + k * 900, t, 0.1);
  }
}
export const sound = new Sound();
