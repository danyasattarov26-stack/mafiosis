import type { MicMode } from '../net/voice';

export type TermMode = 'room' | 'name' | 'mic' | 'comfort' | 'signin';
export type TermAction = { k: 'join'; code: string } | { k: 'leave' } | { k: 'name'; name: string } | { k: 'mic'; mode: MicMode }
  | { k: 'comfort'; on: boolean } | { k: 'signin'; name: string; password: string }
  | { k: 'horror' } | { k: 'level'; n: number } | { k: 'start' } | { k: 'city' } | { k: 'scary'; less: boolean };
export type TermVariant = 'city' | 'hub';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
const DIGITS = '0123456789'.split('');
export const MODE_KEYS = ['ROOM', 'NAME', 'MIC', 'COMFORT', 'LEAVE', 'SIGN IN', 'HORROR'];
export const HUB_KEYS = ['ROOM', 'MIC', 'SCARY', 'CITY', 'START'];
export const LEVEL_KEYS = ['L1', 'L2', 'L3', 'L4'];
export const KEYS: string[] = [...LETTERS, ...DIGITS, 'DEL', 'ENTER', ...MODE_KEYS];
export function keysFor(v: TermVariant): string[] { return v === 'city' ? KEYS : [...LETTERS, ...DIGITS, 'DEL', 'ENTER', ...HUB_KEYS, ...LEVEL_KEYS]; }
const LEVEL_NAMES = ['LINE 9', 'ST. HOLLOW', 'THE DEEP', 'THE PIT'];
const MICS: MicMode[] = ['on', 'off', 'ptt'];
const MAX = { room: 8, name: 12, user: 16, pass: 24 };

/** the rooftop computer: a little keyboard state machine, no rendering */
export class Terminal {
  mode: TermMode = 'room';
  text = '';
  mic: MicMode = 'on';
  comfort = true;
  note = '';
  private step: 'user' | 'pass' = 'user';
  private user = '';
  /** hub: the chosen level, the levels this player has cleared, the scary setting */
  level = 1;
  cleared: number[] = [];
  less = false;

  constructor(public variant: TermVariant = 'city') {}

  private limit() { return this.mode === 'room' ? MAX.room : this.mode === 'name' ? MAX.name : this.step === 'user' ? MAX.user : MAX.pass; }

  press(key: string): TermAction | null {
    this.note = '';
    if (!keysFor(this.variant).includes(key)) return null;
    if (/^L[1-4]$/.test(key)) {
      const n = Number(key[1]);
      if (n > 1 && !this.cleared.includes(n - 1)) { this.note = `LOCKED — CLEAR LEVEL ${n - 1} FIRST`; return null; }
      this.level = n;
      return { k: 'level', n };
    }
    switch (key) {
      case 'HORROR': return { k: 'horror' };
      case 'START': return { k: 'start' };
      case 'CITY': return { k: 'city' };
      case 'SCARY': this.less = !this.less; this.note = this.less ? 'LESS SCARY: NO FACES, SOFTER STINGS' : 'FULL SCARY'; return { k: 'scary', less: this.less };
      case 'ROOM': case 'NAME': this.mode = key === 'ROOM' ? 'room' : 'name'; this.text = ''; return null;
      case 'SIGN IN': this.mode = 'signin'; this.step = 'user'; this.user = ''; this.text = ''; return null;
      case 'LEAVE': this.text = ''; return { k: 'leave' };
      case 'MIC': this.mode = 'mic'; this.mic = MICS[(MICS.indexOf(this.mic) + 1) % MICS.length]; return { k: 'mic', mode: this.mic };
      case 'COMFORT': this.mode = 'comfort'; this.comfort = !this.comfort; return { k: 'comfort', on: this.comfort };
      case 'DEL': this.text = this.text.slice(0, -1); return null;
      case 'ENTER': {
        if (!this.text) return null;
        const t = this.text;
        if (this.mode === 'room') { this.text = ''; return { k: 'join', code: t }; }
        if (this.mode === 'name') { this.text = ''; return { k: 'name', name: t }; }
        if (this.mode === 'signin') {
          if (this.step === 'user') { this.user = t; this.step = 'pass'; this.text = ''; return null; }
          this.step = 'user'; this.text = '';
          return { k: 'signin', name: this.user, password: t };
        }
        return null;
      }
    }
    if (key.length === 1 && /[A-Z0-9]/.test(key) && (this.mode === 'room' || this.mode === 'name' || this.mode === 'signin')) {
      if (this.text.length < this.limit()) this.text += key;
    }
    return null;
  }

  /** up to 12 lines for the screen */
  screen(st: { room: string; players: string[]; muted: Set<string>; signedIn: string | null }): string[] {
    const lines: string[] = [];
    if (this.variant === 'hub') {
      lines.push('LIGHTS OUT  ·  ' + st.room);
      lines.push(`LEVEL ${this.level}: ${LEVEL_NAMES[this.level - 1]}  ·  ${this.less ? 'LESS SCARY' : 'FULL SCARY'}`);
      lines.push(this.mode === 'room' ? 'CODE FOR FRIENDS > ' + this.text + '_' : 'MIC: ' + this.mic.toUpperCase());
      lines.push(this.note || 'PICK A LEVEL, THEN START');
      lines.push('CLEARED: ' + ([1, 2, 3, 4].map(n => (this.cleared.includes(n) ? 'L' + n : '··')).join(' ')));
      lines.push('APES (' + st.players.length + '/4)');
      for (const p of st.players.slice(0, 4)) lines.push((st.muted.has(p) ? '  ' + p + '  [MUTED]' : '  ' + p));
      return lines.slice(0, 12);
    }
    lines.push('ROOM: ' + st.room);
    lines.push('ACCOUNT: ' + (st.signedIn || 'guest'));
    lines.push('');
    if (this.mode === 'room') lines.push('TYPE A CODE > ' + this.text + '_');
    else if (this.mode === 'name') lines.push('NEW NAME > ' + this.text + '_');
    else if (this.mode === 'mic') lines.push('MIC: ' + this.mic.toUpperCase());
    else if (this.mode === 'comfort') lines.push('COMFORT VIGNETTE: ' + (this.comfort ? 'ON' : 'OFF'));
    else lines.push(this.step === 'user' ? 'DB10 NAME > ' + this.text + '_' : 'PASSWORD > ' + '•'.repeat(this.text.length) + '_');
    lines.push(this.note);
    lines.push('PLAYERS (' + st.players.length + '/10)');
    const room = 12 - lines.length;
    const ps = st.players.slice(0, room);
    for (const p of ps) lines.push((st.muted.has(p) ? '  ' + p + '  [MUTED]' : '  ' + p));
    return lines.slice(0, 12);
  }
}
