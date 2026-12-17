import { DEFAULT_LOOK, Look } from '../render/gorilla';
import { cosmetic, FREE } from './cosmetics';

export const AWARD = { burst: 1, wave: 5, infect: 3 };
export interface Wallet { coins: number; owned: string[]; look: Look; guestCoins: number; v: 1 }

export function newWallet(): Wallet { return { coins: 0, owned: [], look: { ...DEFAULT_LOOK }, guestCoins: 0, v: 1 }; }

export function award(w: Wallet, k: keyof typeof AWARD, signedIn: boolean) {
  w.coins += AWARD[k];
  if (!signedIn) w.guestCoins += AWARD[k];
}

export function buy(w: Wallet, id: string): boolean {
  const c = cosmetic(id);
  if (!c || w.owned.includes(id) || FREE.includes(id) || w.coins < c.price) return false;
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
    look: account.look ? { ...DEFAULT_LOOK, ...account.look } : device.look,
  };
}

export function parseWallet(s: string | null): Wallet | null {
  if (!s) return null;
  try {
    const w = JSON.parse(s);
    if (typeof w?.coins !== 'number' || !Array.isArray(w.owned)) return null;
    return { v: 1, coins: Math.max(0, w.coins | 0), owned: w.owned.filter((x: any) => typeof x === 'string'), look: { ...DEFAULT_LOOK, ...(w.look || {}) }, guestCoins: Math.max(0, w.guestCoins | 0) };
  } catch { return null; }
}
