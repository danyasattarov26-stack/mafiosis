import { describe, it, expect } from 'vitest';
import { existsSync } from 'fs';
import { join } from 'path';
import { SFX, SOURCES, RECIPES } from './audio';

/** a stand-in AudioContext that records every call and rejects what WebAudio would throw on */
function fakeContext() {
  const problems: string[] = [];
  let made = 0;
  const param = (name: string) => ({
    value: 0,
    setValueAtTime: (v: number, t: number) => { if (!isFinite(v) || !isFinite(t) || t < 0) problems.push(`${name}.setValueAtTime(${v}, ${t})`); },
    linearRampToValueAtTime: (v: number, t: number) => { if (!isFinite(v) || !isFinite(t)) problems.push(`${name}.linearRamp(${v}, ${t})`); },
    exponentialRampToValueAtTime: (v: number, t: number) => { if (!(v > 0) && !(v < 0) || !isFinite(t)) problems.push(`${name}.expRamp(${v}, ${t})`); },
    setTargetAtTime: (v: number, t: number, k: number) => { if (!isFinite(v) || !isFinite(t) || !(k > 0)) problems.push(`${name}.setTarget(${v}, ${t}, ${k})`); },
  });
  const node = (kind: string): any => {
    made++;
    return {
      kind, connect: (to: any) => to, disconnect() {},
      gain: param(kind + '.gain'), frequency: param(kind + '.frequency'), Q: param(kind + '.Q'), detune: param(kind + '.detune'), playbackRate: param(kind + '.playbackRate'),
      type: '', buffer: null as any,
      start: (t = 0) => { if (!isFinite(t) || t < 0) problems.push(`${kind}.start(${t})`); },
      stop: (t = 0) => { if (!isFinite(t) || t < 0) problems.push(`${kind}.stop(${t})`); },
    };
  };
  const c: any = {
    sampleRate: 48000, currentTime: 1,
    createGain: () => node('gain'), createOscillator: () => node('osc'), createBiquadFilter: () => node('filter'),
    createBufferSource: () => node('source'), createDelay: () => node('delay'), createWaveShaper: () => ({ ...node('shaper'), curve: null }),
    createBuffer: (_ch: number, len: number, sr: number) => ({ sampleRate: sr, length: len, getChannelData: () => new Float32Array(len) }),
  };
  return { c, out: node('out'), problems, made: () => made };
}

describe('audio', () => {
  it('every sound has a file or a synth recipe', () => {
    expect(SFX.length).toBe(20);
    for (const s of SFX) {
      const src = SOURCES[s];
      expect(src, s).toBeTruthy();
      if ('files' in src) for (const f of src.files) expect(existsSync(join(__dirname, '../public/sfx', f)), f).toBe(true);
      else expect(typeof RECIPES[src.synth], s).toBe('function');
    }
  });

  it('every synth recipe, horror ones included, builds a valid graph', () => {
    for (const s of ['sting', 'creak', 'scrape', 'heartbeat', 'drip', 'deepcall', 'rumble', 'jumpscare']) expect(SFX).toContain(s);
    for (const [name, r] of Object.entries(RECIPES)) {
      const f = fakeContext();
      r(f.c, f.out, 1);
      expect(f.problems, name).toEqual([]);
      expect(f.made(), name).toBeGreaterThan(1);
    }
  });
});
