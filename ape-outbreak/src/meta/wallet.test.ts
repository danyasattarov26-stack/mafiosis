import { describe, it, expect } from 'vitest';
import { newWallet, award, buy, equip, merge, AWARD, clearLevel, HORROR_COINS, parseWallet } from './wallet';
import { COSMETICS, cosmetic } from './cosmetics';

describe('cosmetics', () => {
  it('has 12 hats, 8 furs and 4 blasters at the listed prices', () => {
    const hats = COSMETICS.filter(c => c.kind === 'hat' && !c.level), furs = COSMETICS.filter(c => c.kind === 'fur'), bl = COSMETICS.filter(c => c.kind === 'blaster');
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

describe('Lights Out rewards', () => {
  it('wallets start with no cleared levels; merging takes the union', () => {
    const w = newWallet();
    expect(w.horror).toEqual([]);
    const a = newWallet(); a.horror = [1, 3];
    const d = newWallet(); d.horror = [2, 3];
    expect(merge(d, a).horror).toEqual([1, 2, 3]);
    expect(parseWallet(JSON.stringify({ coins: 5, owned: [] }))!.horror).toEqual([]);
    expect(parseWallet(JSON.stringify({ coins: 5, owned: [], horror: [2, 'x', 9] }))!.horror).toEqual([2]);
  });

  it('clearing a level pays its coins every clear, and grants its hat once', () => {
    const w = newWallet();
    clearLevel(w, 1, false);
    expect(w.coins).toBe(HORROR_COINS[1]);
    expect(w.guestCoins).toBe(60);
    expect(w.owned).toContain('hat:miner');
    expect(w.horror).toEqual([1]);
    clearLevel(w, 1, false);
    expect(w.coins).toBe(120);
    expect(w.owned.filter(x => x === 'hat:miner').length).toBe(1);
    clearLevel(w, 4, true);
    expect(w.coins).toBe(270);
    expect(w.guestCoins).toBe(120);
    expect(w.owned).toContain('hat:skullcrown');
    expect(w.horror).toEqual([1, 4]);
    expect(equip(w, 'hat:skullcrown')).toBe(true);
    expect([HORROR_COINS[1], HORROR_COINS[2], HORROR_COINS[3], HORROR_COINS[4]]).toEqual([60, 80, 100, 150]);
  });

  it('the level hats cannot be bought', () => {
    const w = newWallet(); w.coins = 100000;
    for (const h of ['hat:miner', 'hat:surgeon', 'hat:diver', 'hat:skullcrown']) {
      expect(cosmetic(h)!.level).toBeGreaterThan(0);
      expect(buy(w, h)).toBe(false);
    }
    expect(w.coins).toBe(100000);
  });
});
