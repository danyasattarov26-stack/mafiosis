import type { MicMode } from '../net/voice';

export type TermMode = 'room' | 'name' | 'mic' | 'comfort' | 'signin';
export type TermAction = { k: 'join'; code: string } | { k: 'leave' } | { k: 'name'; name: string } | { k: 'mic'; mode: MicMode }
  | { k: 'comfort'; on: boolean } | { k: 'signin'; name: string; password: string };

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
const DIGITS = '0123456789'.split('');
export const MODE_KEYS = ['ROOM', 'NAME', 'MIC', 'COMFORT', 'LEAVE', 'SIGN IN'];
export const KEYS: string[] = [...LETTERS, ...DIGITS, 'DEL', 'ENTER', ...MODE_KEYS];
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

  private limit() { return this.mode === 'room' ? MAX.room : this.mode === 'name' ? MAX.name : this.step === 'user' ? MAX.user : MAX.pass; }

  press(key: string): TermAction | null {
    this.note = '';
    switch (key) {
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
