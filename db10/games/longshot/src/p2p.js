// Online duels without a game server: players find each other through public Nostr relays (short-lived
// signed messages), then talk over a direct WebRTC link. Works the same as Patch's rooms, so net.js
// doesn't care which one it uses. Until the direct link opens, messages go through the relays.
import { SimplePool } from 'nostr-tools/pool';
import { finalizeEvent, generateSecretKey } from 'nostr-tools/pure';

const RELAYS = ['wss://relay.nostr.net', 'wss://relay.primal.net', 'wss://nostr.data.haus', 'wss://relay.ditto.pub', 'wss://yabu.me', 'wss://nostr-pub.wellorder.net'];
const KIND = 25419, TAG = 'db10ls1-';
const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
const CH = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 6 }, () => CH[Math.floor(Math.random() * CH.length)]).join('');
const rid = () => Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const err = code => Object.assign(new Error(code), { code });

class Emitter {
  constructor() { this.h = {}; }
  on(e, f) { (this.h[e] = this.h[e] || []).push(f); }
  emit(e, ...a) { for (const f of this.h[e] || []) { try { f(...a); } catch (x) { console.error(x); } } }
}

let pool = null, sk = null;
const relays = () => { if (!pool) { pool = new SimplePool(); sk = generateSecretKey(); } return pool; };
function publish(tag, obj) {
  const ev = finalizeEvent({ kind: KIND, created_at: Math.floor(Date.now() / 1000), tags: [['t', tag]], content: JSON.stringify(obj) }, (relays(), sk));
  return Promise.any(relays().publish(RELAYS, ev)).catch(() => {});
}
function listen(tag, fn) {
  const seen = new Set();
  const s = relays().subscribeMany(RELAYS, [{ kinds: [KIND], '#t': [tag], since: Math.floor(Date.now() / 1000) - 10 }], {
    onevent(ev) { if (seen.has(ev.id)) return; seen.add(ev.id); let m; try { m = JSON.parse(ev.content); } catch { return; } if (m && typeof m === 'object') fn(m); },
  });
  return () => { try { s.close(); } catch { /* gone */ } };
}
function trickle(room, pc, to) { // candidates found after the offer/answer went out follow on their own
  let sent = false; pc.addEventListener('icecandidate', e => { if (e.candidate && sent) room.sig({ ty: 'ice', to, c: e.candidate.toJSON() }); });
  return () => { sent = true; };
}
async function addIce(room, c) { try { if (room.pc && room.pc.remoteDescription) await room.pc.addIceCandidate(c); else (room.iceQ = room.iceQ || []).push(c); } catch { /* stale */ } }
async function flushIce(room) { const q = room.iceQ || []; room.iceQ = []; for (const c of q) { try { await room.pc.addIceCandidate(c); } catch { /* stale */ } } }
function gathered(pc) { // wait for ICE candidates (at most 0.8 s; later ones trickle), so one offer/answer carries them all
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise(ok => { const t = setTimeout(ok, 800); pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); ok(); } }); });
}

// the direct link to the other player: a reliable channel for events and a fast one for movement
class Link extends Emitter {
  constructor(id, pc, r, u, room) {
    super(); Object.assign(this, { id, pc, r, u, room, closed: false });
    const recv = e => { let m; try { m = JSON.parse(e.data); } catch { return; } room.lastSeen = Date.now(); if (m.s) room.sys(m.s, this); else this.emit('message', m.m); };
    r.onmessage = recv; u.onmessage = recv; r.onclose = () => this.close();
    pc.addEventListener('connectionstatechange', () => { if (['failed', 'closed'].includes(pc.connectionState)) this.close(); });
  }
  send(m, o = {}) { const ch = o.reliable === false && this.u.readyState === 'open' ? this.u : this.r; if (ch.readyState !== 'open') throw err('closed'); ch.send(JSON.stringify({ m })); }
  sys(s) { try { if (this.r.readyState === 'open') this.r.send(JSON.stringify({ s })); } catch { /* closing */ } }
  close() { if (this.closed) return; this.closed = true; if (this.room.direct === this) this.room.direct = null; this.emit('close'); try { this.pc.close(); } catch { /* gone */ } }
}

class Room extends Emitter {
  constructor(code, me, isHost) {
    super(); Object.assign(this, { code, me, isHost, players: [me], offset: 0, direct: null, pc: null, closed: false, lastSeen: Date.now(), t0: Date.now() });
    this.unsub = listen(TAG + code, m => this.signal(m));
    this.timer = setInterval(() => this.tick(), 2000);
  }
  get other() { return this.players.find(p => p.id !== this.me.id); }
  now() { return Date.now() + this.offset; }
  sig(m) { return publish(TAG + this.code, { ...m, from: this.me.id, at: Date.now() }); }
  send(m) { if (this.closed) throw err('closed'); this.sig({ ty: 'msg', m }); }
  signal(m) {
    if (window.__p2pdebug && m.ty !== 'msg' && m.ty !== 'beat') console.log('p2p', this.isHost ? 'host' : 'guest', 'got', m.ty, Date.now() - m.at);
    if (this.closed || m.from === this.me.id || m.at < this.t0 - 8000 || (m.to && m.to !== this.me.id)) return;
    const o = this.other; if (o && m.from === o.id) this.lastSeen = Date.now();
    if (m.ty === 'join' && this.isHost) {
      if (o && o.id !== m.from) { this.sig({ ty: 'full', to: m.from }); return; }
      if (!o) { const p = { id: m.from, name: String(m.name || 'Rival').slice(0, 16) }; this.players.push(p); this.lastSeen = Date.now(); this.emit('join', p); }
      this.sig({ ty: 'welcome', to: m.from, players: this.players, h: Date.now() });
    } else if (m.ty === 'welcome' && !this.isHost && this.joining) {
      this.players = m.players; this.offset = m.h - Date.now(); this.lastSeen = Date.now(); this.joining(true);
    } else if (m.ty === 'full' && this.joining) this.joining(false, 'room_full');
    else if (m.ty === 'offer' && !this.isHost) this.answer(m.sdp, m.from);
    else if (m.ty === 'answer' && this.isHost && this.pc && !this.pc.currentRemoteDescription) this.pc.setRemoteDescription(m.sdp).then(() => flushIce(this)).catch(() => {});
    else if (m.ty === 'ice') addIce(this, m.c);
    else if (m.ty === 'msg') this.emit('message', m.m, m.from);
    else if (m.ty === 'bye') this.lost('left');
  }
  sys(s, link) { // link housekeeping: heartbeat, clock sync, goodbye
    if (s.ty === 'ping') link.sys({ ty: 'pong', t: s.t, h: Date.now() });
    else if (s.ty === 'pong') { const rtt = Date.now() - s.t; if (rtt < (this.bestRtt ?? 1e9)) { this.bestRtt = rtt; this.offset = s.h + rtt / 2 - Date.now(); } }
    else if (s.ty === 'bye') this.lost('left');
  }
  tick() {
    if (this.closed || !this.other) return;
    if (this.direct) this.direct.sys({ ty: 'beat' }); else this.sig({ ty: 'beat' });
    if (Date.now() - this.lastSeen > 15000) this.lost('lost');
  }
  lost(code) {
    const o = this.other; if (!o) return;
    if (this.direct) this.direct.close(); this.closePc();
    if (this.isHost) { this.players = [this.me]; this.emit('leave', o); }
    else { this.emit('leave', o); this.emit('close', { code: code === 'left' ? 'host_left' : 'lost' }); this.shut(); }
  }
  closePc() { try { if (this.pc) this.pc.close(); } catch { /* gone */ } this.pc = null; this.iceQ = []; }
  // host: offer a direct link to the player who joined
  async link(id) {
    this.closePc(); const pc = this.pc = new RTCPeerConnection({ iceServers: ICE });
    const r = pc.createDataChannel('r', { ordered: true }), u = pc.createDataChannel('u', { ordered: false, maxRetransmits: 0 }), go = trickle(this, pc, id);
    await pc.setLocalDescription(await pc.createOffer()); await gathered(pc); go();
    if (window.__p2pdebug) { console.log('p2p offer', pc.localDescription.sdp.split('\n').filter(l => l.startsWith('a=candidate')).length, 'candidates'); pc.addEventListener('connectionstatechange', () => console.log('p2p host pc', pc.connectionState)); }
    this.sig({ ty: 'offer', to: id, sdp: pc.localDescription });
    await new Promise(ok => { r.onopen = ok; }); // however long the relays take; until then the room carries messages
    if (this.pc !== pc) throw err('closed');
    return (this.direct = new Link(id, pc, r, u, this));
  }
  // guest: answer the host's offer; the link arrives as a 'link' event
  async answer(sdp, from) {
    if (this.pc) return; this.iceQ = this.iceQ || []; const pc = this.pc = new RTCPeerConnection({ iceServers: ICE }), ch = {};
    pc.ondatachannel = e => {
      ch[e.channel.label] = e.channel;
      e.channel.onopen = () => { if (ch.r && ch.r.readyState === 'open' && ch.u && !this.direct) { this.direct = new Link(from, pc, ch.r, ch.u, this); this.emit('link', this.direct); for (let i = 0; i < 5; i++) setTimeout(() => this.direct && this.direct.sys({ ty: 'ping', t: Date.now() }), i * 300); } };
    };
    const go = trickle(this, pc, from);
    await pc.setRemoteDescription(sdp); await flushIce(this); await pc.setLocalDescription(await pc.createAnswer()); await gathered(pc); go();
    if (window.__p2pdebug) { console.log('p2p answer', pc.localDescription.sdp.split('\n').filter(l => l.startsWith('a=candidate')).length, 'candidates'); pc.addEventListener('connectionstatechange', () => console.log('p2p guest pc', pc.connectionState)); }
    this.sig({ ty: 'answer', to: from, sdp: pc.localDescription });
  }
  async invite() {
    const text = `Join my Longshot duel in DB10: code ${this.code}`;
    let copied = false; try { await navigator.clipboard.writeText(text); copied = true; } catch { /* no clipboard */ }
    return { link: text, copied };
  }
  leave() { if (this.closed) return; this.sig({ ty: 'bye' }); if (this.direct) { this.direct.sys({ ty: 'bye' }); this.direct.close(); } this.shut(); }
  shut() { this.closed = true; this.closePc(); clearInterval(this.timer); clearInterval(this.advert); setTimeout(() => this.unsub(), 1500); }
}

export const p2p = {
  name: 'Player',
  me() { return { id: rid(), name: this.name }; },
  create() { return new Room(newCode(), this.me(), true); },
  async join(code, me = this.me()) {
    code = String(code || '').toUpperCase().trim(); if (!/^[A-Z0-9]{4,8}$/.test(code)) throw err('bad_code');
    const room = new Room(code, me, false);
    const ok = await new Promise(res => {
      room.joining = (yes, why) => { room.joining = null; res(yes || why); };
      const ask = async () => { for (let i = 0; i < 7 && room.joining; i++) { room.sig({ ty: 'join', name: me.name }); await sleep(1300); } if (room.joining) { room.joining = null; res('room_not_found'); } };
      ask();
    });
    if (ok !== true) { room.shut(); throw err(ok); }
    return room;
  },
  // quick match: pair with someone else looking right now, or wait in an open room others can find
  async quickMatch() {
    const me = this.me(), seen = new Map(), end = Date.now() + 10000; let got = null;
    const un = listen(TAG + 'quick', m => {
      if (m.from === me.id || Date.now() - m.at > 8000) return;
      if (m.ty === 'open') seen.set('o' + m.code, m); else if (m.ty === 'seek') seen.set('s' + m.from, m); else if (m.ty === 'match' && m.to === me.id) got = m.code;
    });
    try {
      while (Date.now() < end) {
        if (got) { const c = got; got = null; try { return await this.join(c, me); } catch { /* taken: keep looking */ } }
        const open = [...seen.values()].find(m => m.ty === 'open' && Date.now() - m.at < 5000);
        if (open) { seen.delete('o' + open.code); try { return await this.join(open.code, me); } catch { /* full */ } continue; }
        const peer = [...seen.values()].find(m => m.ty === 'seek' && Date.now() - m.at < 3000 && me.id < m.from);
        if (peer) {
          const room = new Room(newCode(), me, true);
          for (let i = 0; i < 5 && !room.other; i++) { publish(TAG + 'quick', { ty: 'match', to: peer.from, code: room.code, from: me.id, at: Date.now() }); await sleep(1000); }
          if (room.other) return room; room.shut(); seen.delete('s' + peer.from); continue;
        }
        publish(TAG + 'quick', { ty: 'seek', from: me.id, at: Date.now() }); await sleep(1000);
      }
      const room = new Room(newCode(), me, true), ad = () => { if (!room.other && !room.closed) publish(TAG + 'quick', { ty: 'open', code: room.code, from: me.id, at: Date.now() }); };
      ad(); room.advert = setInterval(ad, 2000);
      return room;
    } finally { un(); }
  },
};
