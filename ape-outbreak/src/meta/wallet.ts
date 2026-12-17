import { DEFAULT_LOOK, Look } from '../render/gorilla';
import { cosmetic, FREE } from './cosmetics';

export const AWARD = { burst: 1, wave: 5, infect: 3 };
/** horror: the Lights Out levels cleared */
export interface Wallet { coins: number; owned: string[]; look: Look; guestCoins: number; horror: number[]; v: 1 }

export function newWallet(): Wallet { return { coins: 0, owned: [], look: { ...DEFAULT_LOOK }, guestCoins: 0, horror: [], v: 1 }; }

/** coins for clearing each Lights Out level, paid every clear */
export const HORROR_COINS: Record<number, number> = { 1: 60, 2: 80, 3: 100, 4: 150 };
export const LEVEL_HATS: Record<number, string> = { 1: 'hat:miner', 2: 'hat:surgeon', 3: 'hat:diver', 4: 'hat:skullcrown' };

export function clearLevel(w: Wallet, n: number, signedIn: boolean) {
  const c = HORROR_COINS[n];
  if (!c) return;
  w.coins += c;
  if (!signedIn) w.guestCoins += c;
  if (!w.owned.includes(LEVEL_HATS[n])) w.owned.push(LEVEL_HATS[n]);
  if (!w.horror.includes(n)) { w.horror.push(n); w.horror.sort(); }
}

export function award(w: Wallet, k: keyof typeof AWARD, signedIn: boolean) {
  w.coins += AWARD[k];
  if (!signedIn) w.guestCoins += AWARD[k];
}

export function buy(w: Wallet, id: string): boolean {
  const c = cosmetic(id);
  if (!c || c.level || w.owned.includes(id) || FREE.includes(id) || w.coins < c.price) return false;
  w.coins -= c.price;
  w.owned.push(id);
  w.guestCoins = Math.min(w.guestCoins, w.coins);
  return true;
}

export function equip(w: Wallet, id: string): boolean {
  if (!FREE.includes(id) && !w.owned.includes(id)) return false;
  const [kind, v] = id.split(':');
  if (kind !== 'hat' && kind !== 'fur' && kind !== 'blaster') return false;
  w.look = { ...w.look, [kind]: v };
  return true;
}

/** a device's guest earnings join the account; owned items are the union */
export function merge(device: Wallet, account: Wallet | null): Wallet {
  if (!account) return device;
  return {
    v: 1,
    coins: account.coins + device.guestCoins,
    guestCoins: 0,
    owned: [...new Set([...account.owned, ...device.owned])],
    horror: [...new Set([...(account.horror || []), ...(device.horror || [])])].sort(),
    look: account.look ? { ...DEFAULT_LOOK, ...account.look } : device.look,
  };
}

export function parseWallet(s: string | null): Wallet | null {
  if (!s) return null;
  try {
    const w = JSON.parse(s);
    if (typeof w?.coins !== 'number' || !Array.isArray(w.owned)) return null;
    const horror = Array.isArray(w.horror) ? w.horror.filter((n: any) => [1, 2, 3, 4].includes(n)) : [];
    return { v: 1, coins: Math.max(0, w.coins | 0), owned: w.owned.filter((x: any) => typeof x === 'string'), look: { ...DEFAULT_LOOK, ...(w.look || {}) }, guestCoins: Math.max(0, w.guestCoins | 0), horror };
  } catch { return null; }
}
