// Our own tunes, written for this game and played by the computer: a street march for the Santo António party and the
// songs you can sing in the fado house. Strings are plucked (Karplus–Strong), the accordion is a few detuned reeds.
export interface Note { t: number; d: number; m: number; s: string }
export interface Song { name: string; beat: number; bar: number; chords: number[][]; notes: Note[]; lines: { t: number; end: number; from: number; to: number }[]; len: number; pay: number }
const SR = 22050, hz = (m: number) => 440 * 2 ** ((m - 69) / 12);
const D_m = [50, 57, 62, 65, 69], A_7 = [45, 57, 61, 64, 67], G_m = [43, 58, 62, 67, 70], F_ = [41, 57, 60, 65, 69], C_ = [48, 55, 60, 64, 67], B_b = [46, 58, 62, 65, 70], G_ = [43, 59, 62, 67, 71], A_m = [45, 57, 60, 64, 69], E_7 = [40, 56, 59, 62, 64], D_7 = [50, 57, 60, 62, 66];
/** a verse: syllables (a dash joins a word), each with its note and its length in beats; the lines start on a bar */
function song(name: string, beat: number, bar: number, pay: number, intro: number, chords: number[][], verse: [string, string][]): Song {
  const notes: Note[] = [], lines: Song["lines"] = []; let b = intro * bar;
  for (const [words, tune] of verse) { const syl = words.split(/(?<=-)|\s+/).filter(Boolean), nt = tune.split(" "), from = notes.length, t0 = b; let used = 0; nt.forEach((q, i) => { const [m, l] = q.split(":").map(Number); if (m) notes.push({ t: b * beat, d: l * beat * 0.92, m, s: syl[used++] ?? "la" }); b += l; void i; }); if (used !== syl.length) console.warn("song: syllables and notes differ", words, used, syl.length); lines.push({ t: t0 * beat, end: b * beat, from, to: notes.length }); }
  return { name, beat, bar, chords, notes, lines, len: (b + bar) * beat, pay };
}
export const SONGS: Song[] = [
  song("Seven Hills at Night", 0.46, 3, 60, 4, [D_m, D_m, A_7, A_7, D_m, G_m, A_7, D_m, F_, C_, D_m, A_7, B_b, G_m, A_7, D_m], [
    ["Sev-en hills are sleep-ing now", "69:1 69:1 70:1 69:2 67:1 65:3 64:3 0:0.001"], ["and the riv-er holds the moon", "64:1 64:1 65:1 67:2 65:1 64:3 62:3"], ["there's a win-dow with a light", "69:1 69:1 70:1 74:2 72:1 70:3 69:3"], ["and a gui-tar out of tune", "67:1 65:1 64:1 67:2 64:1 61:3 62:3"],
    ["Oh Lis-boa don't let me go", "72:2 69:1 72:3 72:1 70:1 69:1 67:3 0:0.001"], ["all your stair-ways know my name", "65:1 65:1 67:1 69:2 67:1 65:3 64:3"], ["and the last tram climb-ing slow", "70:1 70:1 69:1 70:2 74:1 72:3 70:3"], ["sings it back to me a-gain", "69:1 67:1 65:1 64:2 61:1 64:3 62:3"],
  ]),
  song("Sardines and Paper Moons", 0.4, 4, 90, 2, [G_, G_, C_, G_, A_m, D_7, G_, D_7, C_, G_, A_m, E_7, A_m, D_7, G_, G_], [
    ["Pa-per moons a-bove the street", "71:1 71:1 72:1 74:2 71:1 69:1 67:1"], ["smoke and mu-sic bas-il sweet", "67:1 69:1 71:1 72:2 71:1 69:1 67:1"], ["grand-ma danc-es with the mayor", "72:1 72:1 71:1 69:2 71:1 72:1 69:1"], ["no-one's go-ing home I swear", "66:1 67:1 69:1 72:2 71:1 69:1 67:1"],
    ["Hey hey turn a-round once more", "76:2 76:2 74:1 72:1 71:1 72:1 74:0.001"], ["there's a bro-ken san-dal on the floor", "71:1 71:1 72:1 74:1 71:1 69:1 68:0.5 69:0.5 71:1"], ["Kiss me fast be-fore the song", "72:1 72:1 76:1 74:2 72:1 71:1 69:1"], ["tells the sun to come a-long", "69:1 71:1 72:1 74:1 72:1 69:1 67:2"],
  ]),
  song("Goodbye at Platform Two", 0.62, 4, 160, 2, [A_m, F_, C_, E_7, A_m, D_m, E_7, A_m, F_, C_, D_m, E_7, A_m, D_m, E_7, A_m], [
    ["You packed the sum-mer in a case", "64:0.5 69:1 69:0.5 71:1 72:1 71:0.5 69:0.5 65:3"], ["and left the win-ter in its place", "64:0.5 67:1 67:0.5 69:1 71:1 69:0.5 67:0.5 64:3"], ["The clock was wait-ing so was I", "64:0.5 69:1 71:0.5 72:1 74:1 72:0.5 69:0.5 74:3"], ["two old fools who can't say good-bye", "71:0.5 71:0.5 72:1 74:1 72:1 71:0.5 68:0.5 69:3"],
    ["So blow your whis-tle blow your smoke", "72:0.5 77:1 77:0.5 76:1 74:1 72:0.5 74:0.5 76:3"], ["I've loved you since the day we spoke", "72:0.5 74:1 74:0.5 72:1 71:1 69:0.5 71:0.5 68:3"], ["and if the rails should bring you home", "69:0.5 72:1 72:0.5 71:1 69:1 71:0.5 72:0.5 74:3"], ["I'll be the last one on the plat-form", "76:0.5 74:0.5 72:0.5 71:0.5 72:1 71:1 68:0.5 71:0.5 69:3"],
  ]),
];
function pluck(d: Float32Array, at: number, midi: number, v: number, damp: number, long = 1.6) {
  const n = Math.round(SR / hz(midi)), q = new Float32Array(n), s0 = Math.floor(at * SR), m = Math.min(Math.floor(SR * long), d.length - s0); let l = 0; for (let i = 0; i < n; i++) { l = l * 0.5 + (Math.random() * 2 - 1) * 0.5; q[i] = l; }
  for (let i = 0; i < m; i++) { const k = i % n, x = q[k]; q[k] = (x + q[(k + 1) % n]) * 0.5 * damp; d[s0 + i] += x * v * Math.min(1, (m - i) / 1500); }
}
/** what the guitars play under a song */
export const backing = (s: Song) => (c: AudioContext) => {
  const b = c.createBuffer(1, Math.ceil((s.len + 2) * SR), SR), d = b.getChannelData(0), bars = Math.ceil(s.len / s.beat / s.bar);
  for (let i = 0; i < bars; i++) { const ch = s.chords[i % s.chords.length], t = i * s.bar * s.beat, last = i === bars - 1; pluck(d, t, ch[0], 0.55, 0.997, 2.4); if (last) { ch.forEach((m, j) => pluck(d, t + j * 0.05, m, 0.3, 0.997, 2)); break; } for (let k = 1; k < s.bar; k++) { ch.slice(1).forEach((m, j) => pluck(d, t + (k * s.beat) + j * 0.014, m, 0.17, 0.988, 0.9)); if (k === 2 && s.bar === 4) pluck(d, t + k * s.beat, ch[1] - 12, 0.4, 0.996); } for (let k = 0; k < s.bar * 2; k++) if ((k * 5 + i) % 3 !== 0) pluck(d, t + (k * s.beat) / 2, ch[1 + ((k + i) % 4)] + 12, 0.11, 0.992, 0.9); }
  return b;
};
export const MARCH = { beat: 0.27, notes: [] as Note[] };
{ // eight bars of A, eight of B, round and round
  const A = [67, 0, 71, 74, 79, 0, 78, 76, 74, 0, 76, 74, 71, 0, 67, 0, 69, 0, 72, 76, 81, 0, 79, 78, 76, 0, 74, 72, 74, 0, 0, 0], B = [79, 79, 78, 79, 83, 0, 79, 0, 78, 78, 76, 78, 81, 0, 78, 0, 76, 78, 79, 76, 74, 0, 71, 0, 72, 74, 72, 69, 67, 0, 0, 0]; let t = 0; for (const m of [...A, ...A, ...B, ...B]) { if (m) MARCH.notes.push({ t, d: MARCH.beat * 0.85, m, s: "" }); t += MARCH.beat; }
}
export function march(c: AudioContext) {
  const len = 128 * MARCH.beat, n = Math.floor(len * SR), b = c.createBuffer(1, n, SR), d = b.getChannelData(0), bass = [43, 43, 43, 43, 45, 45, 50, 43, 43, 43, 43, 43, 45, 45, 50, 43, 43, 43, 50, 50, 48, 43, 50, 43, 43, 43, 50, 50, 48, 43, 50, 43];
  const reed = (t: number, dur: number, m: number, v: number) => { const s0 = Math.floor(t * SR), k = Math.floor(dur * SR); for (const det of [0.996, 1.004]) { const f = hz(m) * det / SR; for (let i = 0; i < k && s0 + i < n; i++) { const p = ((s0 + i) * f) % 1, e = Math.min(1, i / 300, (k - i) / 700); d[s0 + i] += ((p < 0.42 ? 1 : -0.72) * 0.4 + Math.sin(p * 6.283) * 0.6) * v * e; } } };
  for (const q of MARCH.notes) { reed(q.t, MARCH.beat * 0.95, q.m, 0.075); reed(q.t, MARCH.beat * 0.95, q.m - 12, 0.035); }
  for (let i = 0; i < 64; i++) { const t = i * MARCH.beat * 2, m = bass[Math.floor(i / 2) % 32]; const s0 = Math.floor(t * SR); if (i % 2 === 0) { pluck(d, t, m, 0.5, 0.99, 0.5); for (let j = 0; j < SR * 0.16 && s0 + j < n; j++) d[s0 + j] += Math.sin(j / SR * 6.283 * (52 + 60 * Math.exp(-j / 500))) * Math.exp(-j / 1100) * 0.5; } else { for (const k of [16, 19, 24]) reed(t, 0.13, m + k, 0.03); } for (const o of i % 4 === 3 ? [0, 0.5, 0.75] : [0.5]) { const s1 = Math.floor((t + o * MARCH.beat * 2) * SR); let l = 0; for (let j = 0; j < SR * 0.05 && s1 + j < n; j++) { const w = Math.random() * 2 - 1; d[s1 + j] += (w - l) * 0.12 * Math.exp(-j / 260); l = w; } } }
  let p = 0; for (let i = 0; i < n; i++) p = Math.max(p, Math.abs(d[i])); for (let i = 0; i < n; i++) d[i] *= 0.8 / p; return b;
}
