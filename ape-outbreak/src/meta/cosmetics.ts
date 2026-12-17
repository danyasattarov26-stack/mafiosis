import { HATS, FUR_COLORS, BLASTER_COLORS } from '../render/gorilla';

export interface Cosmetic { id: string; kind: 'hat' | 'fur' | 'blaster'; name: string; price: number }

const HAT_PRICE: Record<string, number> = { cap: 50, beanie: 50, party: 60, hardhat: 80, cowboy: 100, chef: 100, headphones: 120, propeller: 150, tophat: 150, viking: 200, halo: 250, crown: 300 };
const BLASTER_PRICE: Record<string, number> = { standard: 0, neon: 150, plasma: 250, gold: 400 };
const nice = (s: string) => s === 'tophat' ? 'Top hat' : s === 'hardhat' ? 'Hard hat' : s[0].toUpperCase() + s.slice(1);

export const COSMETICS: Cosmetic[] = [
  ...HATS.filter(h => h !== 'none').map(h => ({ id: 'hat:' + h, kind: 'hat' as const, name: nice(h), price: HAT_PRICE[h] ?? 100 })),
  ...Object.keys(FUR_COLORS).map(f => ({ id: 'fur:' + f, kind: 'fur' as const, name: nice(f) + ' fur', price: f === 'charcoal' ? 0 : 40 })),
  ...Object.keys(BLASTER_COLORS).map(b => ({ id: 'blaster:' + b, kind: 'blaster' as const, name: nice(b) + ' blasters', price: BLASTER_PRICE[b] ?? 200 })),
];
/** free to wear without buying */
export const FREE = ['hat:none', 'fur:charcoal', 'blaster:standard'];
export const cosmetic = (id: string) => COSMETICS.find(c => c.id === id);
