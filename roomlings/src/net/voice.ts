import * as THREE from 'three';
import type { Room } from './room';

export const VOICE = { max: 4, range: 25, recheckS: 1 };
export type MicMode = 'on' | 'off' | 'ptt';
const BLOCK_KEY = 'roomlings:blocked';

/** who to send my voice to: the nearest few within range, never muted or blocked */
export function nearestVoices(me: THREE.Vector3, others: { id: string; pos: THREE.Vector3 }[], skip: Set<string>): string[] {
  return others
    .filter(o => !skip.has(o.id))
    .map(o => ({ id: o.id, d: o.pos.distanceTo(me) }))
    .filter(o => o.d <= VOICE.range)
    .sort((a, b) => a.d - b.d)
    .slice(0, VOICE.max)
    .map(o => o.id);
}

export function volumeAt(d: number): number { return Math.max(0, Math.min(1, 1 - d / VOICE.range)); }

function loadBlocked(): string[] {
  try { const v = JSON.parse(localStorage.getItem(BLOCK_KEY) || '[]'); return Array.isArray(v) ? v.filter(x => typeof x === 'string') : []; } catch { return []; }
}

interface Incoming { stream: MediaStream; el: HTMLAudioElement | null; audio: THREE.PositionalAudio | null }

/** proximity voice: the mic goes to the 4 nearest apes; everyone is heard from where they stand */
export class Voice {
  muted = new Set<string>();
  mode: MicMode = 'on';
  status: 'off' | 'ok' | 'listen-only' = 'off';
  /** peers my mic is currently sent to */
  sending = new Set<string>();
  incoming = new Map<string, Incoming>();
  listener: THREE.AudioListener | null = null;
  /** where a peer's head is, to hang their voice on */
  attach: (id: string) => THREE.Object3D | null = () => null;
  private stream: MediaStream | null = null;
  private blocked: string[];
  private recheck = 0;
  private hooked: any = null;

  constructor(private room: Room) {
    this.blocked = loadBlocked();
  }

  isBlocked(name: string) { return this.blocked.includes(name); }

  private analyser: AnalyserNode | null = null;
  private lvlBuf: Float32Array<ArrayBuffer> | null = null;
  /** how loud my own mic is right now, 0..1 (0 when muted or off) */
  micLevel(): number {
    if (!this.stream || this.mode === 'off') return 0;
    try {
      if (!this.analyser) {
        const ctx = (this.listener?.context as AudioContext) || new AudioContext();
        this.analyser = ctx.createAnalyser();
        this.analyser.fftSize = 512;
        ctx.createMediaStreamSource(this.stream).connect(this.analyser);
        this.lvlBuf = new Float32Array(512);
      }
      this.analyser.getFloatTimeDomainData(this.lvlBuf!);
      let s = 0;
      for (const v of this.lvlBuf!) s += v * v;
      return Math.min(1, Math.sqrt(s / this.lvlBuf!.length) * 6);
    } catch { return 0; }
  }

  async start(): Promise<'ok' | 'listen-only'> {
    this.hook();
    try {
      const md = (globalThis as any).navigator?.mediaDevices;
      if (!md?.getUserMedia) throw new Error('no microphone');
      this.stream = await md.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      this.status = 'ok';
      this.applyMode(false);
      return 'ok';
    } catch {
      this.stream = null;
      this.status = 'listen-only';
      return 'listen-only';
    }
  }

  /** listen for voices on the current room (call again after changing rooms) */
  hook() {
    const tr = this.room.trysteroRoom;
    if (!tr || tr === this.hooked) return;
    this.hooked = tr;
    this.sending.clear();
    for (const id of [...this.incoming.keys()]) this.drop(id);
    tr.onPeerStream((stream: MediaStream, ctx: any) => this.receive(typeof ctx === 'string' ? ctx : ctx.peerId, stream));
    tr.onPeerLeave?.((ctx: any) => this.drop(typeof ctx === 'string' ? ctx : ctx.peerId));
  }

  private receive(id: string, stream: MediaStream) {
    this.drop(id);
    const inc: Incoming = { stream, el: null, audio: null };
    try {
      // Chrome only feeds remote WebRTC audio into WebAudio while an element is playing it
      const el = document.createElement('audio');
      el.srcObject = stream; el.muted = true; el.play().catch(() => {});
      inc.el = el;
      if (this.listener) {
        const a = new THREE.PositionalAudio(this.listener);
        a.setMediaStreamSource(stream);
        a.setDistanceModel('linear');
        a.setRefDistance(1);
        a.setMaxDistance(VOICE.range);
        a.setRolloffFactor(1);
        a.setVolume(this.muted.has(id) ? 0 : 1);
        inc.audio = a;
        this.attach(id)?.add(a);
      }
    } catch { /* no audio here */ }
    this.incoming.set(id, inc);
  }

  private drop(id: string) {
    const inc = this.incoming.get(id);
    if (!inc) return;
    try { inc.audio?.disconnect(); inc.audio?.removeFromParent(); } catch { /* gone */ }
    if (inc.el) inc.el.srcObject = null;
    this.incoming.delete(id);
  }

  setMic(m: MicMode) { this.mode = m; this.applyMode(false); }

  private applyMode(pttHeld: boolean) {
    const on = this.mode === 'on' || (this.mode === 'ptt' && pttHeld);
    for (const t of this.stream?.getAudioTracks() || []) t.enabled = on;
  }

  mute(id: string, on: boolean) {
    if (on) this.muted.add(id); else this.muted.delete(id);
    this.incoming.get(id)?.audio?.setVolume(on ? 0 : 1);
  }

  block(id: string, name: string) {
    if (!this.blocked.includes(name)) this.blocked.push(name);
    try { localStorage.setItem(BLOCK_KEY, JSON.stringify(this.blocked)); } catch { /* private mode */ }
    this.mute(id, true);
  }

  /** each frame: who hears me (rechecked each second), push-to-talk, re-attach voices to heads */
  update(me: THREE.Vector3, others: { id: string; pos: THREE.Vector3; name?: string }[], pttHeld: boolean, dt = 1 / 60) {
    this.applyMode(pttHeld);
    for (const o of others) if (o.name && this.isBlocked(o.name) && !this.muted.has(o.id)) this.mute(o.id, true);
    this.recheck -= dt;
    if (this.recheck > 0) return;
    this.recheck = VOICE.recheckS;
    this.hook();
    for (const [id, inc] of this.incoming) if (inc.audio && !inc.audio.parent) this.attach(id)?.add(inc.audio);
    const tr = this.room.trysteroRoom;
    if (!tr || !this.stream || this.mode === 'off') {
      if (tr && this.stream) for (const id of this.sending) try { tr.removeStream(this.stream, { target: id }); } catch { /* gone */ }
      this.sending.clear();
      return;
    }
    const want = new Set(nearestVoices(me, others, this.muted));
    for (const id of this.sending) if (!want.has(id)) { try { tr.removeStream(this.stream, { target: id }); } catch { /* gone */ } this.sending.delete(id); }
    for (const id of want) if (!this.sending.has(id)) { this.sending.add(id); Promise.resolve(tr.addStream(this.stream, { target: id })).catch(() => this.sending.delete(id)); }
  }
}
