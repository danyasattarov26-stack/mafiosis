import { describe, it, expect } from 'vitest';
import { newWallet, award, buy, equip, merge, AWARD } from './wallet';
import { COSMETICS } from './cosmetics';

describe('cosmetics', () => {
  it('has 12 hats, 8 furs and 4 blasters at the listed prices', () => {
    const hats = COSMETICS.filter(c => c.kind === 'hat'), furs = COSMETICS.filter(c => c.kind === 'fur'), bl = COSMETICS.filter(c => c.kind === 'blaster');
    expect(hats.length).toBe(12);
    expect(furs.length).toBe(8);
    expect(bl.length).toBe(4);
    for (const h of hats) expect(h.price).toBeGreaterThanOrEqual(50), expect(h.price).toBeLessThanOrEqual(300);
    for (const f of furs) expect(f.price).toBe(f.id === 'fur:charcoal' ? 0 : 40);
    for (const b of bl) expect(b.id === 'blaster:standard' ? b.price === 0 : b.price >= 150 && b.price <= 400).toBe(true);
  });
});

describe('wallet', () => {
  it('awards coins, and guest earnings also count as guestCoins', () => {
    const w = newWallet();
    award(w, 'burst', false); award(w, 'wave', false); award(w, 'infect', true);
    expect(AWARD).toEqual({ burst: 1, wave: 5, infect: 3 });
    expect(w.coins).toBe(9);
    expect(w.guestCoins).toBe(6);
  });
  it('buys only with enough coins', () => {
    const w = newWallet();
    expect(buy(w, 'hat:cap')).toBe(false);
    w.coins = 60;
    expect(buy(w, 'hat:cap')).toBe(true);
    expect(w.coins).toBe(10);
    expect(w.owned).toContain('hat:cap');
    expect(buy(w, 'hat:cap')).toBe(false);
  });
  it('equips owned or free items only', () => {
    const w = newWallet();
    expect(equip(w, 'hat:crown')).toBe(false);
    expect(equip(w, 'fur:charcoal')).toBe(true);
    expect(equip(w, 'hat:none')).toBe(true);
    w.owned.push('hat:crown');
    expect(equip(w, 'hat:crown')).toBe(true);
    expect(w.look.hat).toBe('crown');
  });
  it('merges a device into an account', () => {
    const d = newWallet(); d.guestCoins = 30; d.coins = 30; d.owned = ['hat:cap'];
    const a = newWallet(); a.coins = 100; a.owned = ['hat:crown']; a.look = { fur: 'ginger', hat: 'crown', blaster: 'standard' };
    const m = merge(d, a);
    expect(m.coins).toBe(130);
    expect(m.guestCoins).toBe(0);
    expect(m.owned.sort()).toEqual(['hat:cap', 'hat:crown']);
    expect(m.look.hat).toBe('crown');
    expect(merge(d, null)).toEqual(d);
  });
});
