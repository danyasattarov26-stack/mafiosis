import { test, expect } from 'vitest';
import { waveMix, waveSize, ZTYPES } from './zombies';
import { rng } from '../world/city';

test('wave 1 is all shamblers', () => {
  expect(waveMix(1, 20, rng(1)).every(t => t === 'shambler')).toBe(true);
});

test('types unlock on their waves', () => {
  for (let w = 1; w <= 12; w++) {
    const mix = waveMix(w, 200, rng(w));
    for (const t of mix) expect(ZTYPES[t].from).toBeLessThanOrEqual(w);
    if (w < 3) expect(mix.includes('runner')).toBe(false);
    if (w < 6) expect(mix.includes('leaper')).toBe(false);
    if (w < 8) expect(mix.includes('brute')).toBe(false);
  }
  const late = waveMix(10, 200, rng(3));
  for (const t of ['runner', 'climber', 'leaper', 'brute'] as const) expect(late.includes(t)).toBe(true);
});

test('waveSize rises with the wave and with survivors, capped at 120', () => {
  expect(waveSize(2, 1)).toBeGreaterThan(waveSize(1, 1));
  expect(waveSize(3, 5)).toBeGreaterThan(waveSize(3, 2));
  expect(waveSize(50, 10)).toBe(120);
  expect(waveSize(1, 1)).toBe(7);
});
