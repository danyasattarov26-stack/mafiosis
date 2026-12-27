/** sizes players can be, in game units: 8 is real life, so these are 0.01x and 0.5x */
export const SMALL = 0.08, BIG = 4;
export const clampSize = (s: number) => Math.min(BIG, Math.max(SMALL, s));
/** how a size reads to people: 1 (toy size) is an eighth of real life */
export const sizeName = (s: number) => { const v = s / 8; return v.toFixed(v >= 0.2 ? 2 : 3).replace(/0+$/, '').replace(/\.$/, '') + 'x'; };

/** how movement changes with size: smaller players are slower, but less than their size says, so a room is still crossable */
export function sized(s: number) { return { s, speed: Math.pow(s, 0.65), gravity: Math.pow(s, 0.4), rope: Math.pow(s, 0.4) }; }
