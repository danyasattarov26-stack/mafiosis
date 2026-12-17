import { describe, it, expect } from 'vitest';
import { existsSync } from 'fs';
import { join } from 'path';
import { SFX, SOURCES, RECIPES } from './audio';

describe('audio', () => {
  it('every sound has a file or a synth recipe', () => {
    expect(SFX.length).toBe(12);
    for (const s of SFX) {
      const src = SOURCES[s];
      expect(src, s).toBeTruthy();
      if ('files' in src) for (const f of src.files) expect(existsSync(join(__dirname, '../public/sfx', f)), f).toBe(true);
      else expect(typeof RECIPES[src.synth], s).toBe('function');
    }
  });
});
