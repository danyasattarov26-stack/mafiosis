// Sound: recorded effects (Freesound CC0 and Kenney) played through WebAudio, placed in 3D for far-away sounds.
import * as THREE from 'three';
const NAMES = ['shot', 'shot_far', 'bolt', 'reload', 'whiz', 'ricochet', 'beep', 'beep_go', 'shell', 'lose', 'win', 'impact', 'impactMetal', 'headshot', 'bodyhit', 'hitmarker', 'scope', 'dryfire', 'land', 'step1', 'step2', 'wind', 'click'];
export class Audio {
  constructor() { this.buf = {}; this.ctx = null; this.vol = 0.8; this.listener = { pos: new THREE.Vector3(), fwd: new THREE.Vector3() }; }
  async init() {
    if (this.ctx) return; const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    this.ctx = new C(); this.master = this.ctx.createGain(); this.master.gain.value = this.vol; this.master.connect(this.ctx.destination);
    await Promise.all(NAMES.map(async n => { try { const r = await fetch(`assets/sfx/${n}.mp3`); this.buf[n] = await this.ctx.decodeAudioData(await r.arrayBuffer()); } catch { /* missing sound is fine */ } }));
  }
  resume() { if (this.ctx && this.ctx.state !== 'running') this.ctx.resume(); }
  setVolume(v) { this.vol = v; if (this.master) this.master.gain.value = v; }
  setListener(pos, fwd) {
    this.listener.pos.copy(pos); this.listener.fwd.copy(fwd);
    const L = this.ctx && this.ctx.listener; if (!L) return;
    if (L.positionX) { L.positionX.value = pos.x; L.positionY.value = pos.y; L.positionZ.value = pos.z; L.forwardX.value = fwd.x; L.forwardY.value = fwd.y; L.forwardZ.value = fwd.z; L.upX.value = 0; L.upY.value = 1; L.upZ.value = 0; }
    else { L.setPosition(pos.x, pos.y, pos.z); L.setOrientation(fwd.x, fwd.y, fwd.z, 0, 1, 0); }
  }
  play(name, { vol = 1, rate = 1, at = null, loop = false, delay = 0, far = 120 } = {}) {
    const b = this.buf[name]; if (!this.ctx || !b) return null;
    const s = this.ctx.createBufferSource(); s.buffer = b; s.playbackRate.value = rate; s.loop = loop;
    const g = this.ctx.createGain(); g.gain.value = vol; s.connect(g);
    if (at) { const p = this.ctx.createPanner(); p.panningModel = 'HRTF'; p.distanceModel = 'inverse'; p.refDistance = 4; p.maxDistance = far; p.rolloffFactor = 0.9; p.positionX ? (p.positionX.value = at.x, p.positionY.value = at.y, p.positionZ.value = at.z) : p.setPosition(at.x, at.y, at.z); g.connect(p); p.connect(this.master); }
    else g.connect(this.master);
    s.start(this.ctx.currentTime + delay); return { src: s, gain: g };
  }
}
