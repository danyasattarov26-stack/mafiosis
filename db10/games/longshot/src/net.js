// Online duels through Patch's rooms: two players per room, a direct link for movement when it opens
// (the room passes messages until then). Off Patch, window.patch is missing and only practice works.
export class Net {
  constructor() { this.room = null; this.link = null; this.handlers = {}; this.lastSent = 0; }
  get available() { return !!(window.patch && window.patch.rooms); }
  on(ev, fn) { this.handlers[ev] = fn; }
  emit(ev, ...a) { const f = this.handlers[ev]; if (f) f(...a); }
  async launchRoom() { try { return this.available ? (await window.patch.getLaunch()).room || null : null; } catch { return null; } }
  async create() { return this.attach(await window.patch.rooms.create({ max: 2, keep: 5 })); }
  async join(code) { return this.attach(await window.patch.rooms.join(code)); }
  async quick() { return this.attach(await window.patch.rooms.quickMatch({ max: 2, keep: 2 })); }
  attach(room) {
    this.room = room; this.link = null;
    room.on('message', (m, from) => this.emit('message', m, from));
    room.on('join', p => { this.emit('join', p); if (room.isHost) this.makeLink(p.id); });
    room.on('leave', p => { this.link = null; this.emit('leave', p); });
    room.on('host', id => this.emit('host', id));
    room.on('close', e => { this.emit('close', e); });
    room.on('error', e => this.emit('error', e));
    room.on('link', l => this.useLink(l));
    if (room.isHost) for (const p of room.players) if (p.id !== room.me.id) this.makeLink(p.id);
    tellLauncher(room);
    return room;
  }
  async makeLink(id) { try { this.useLink(await this.room.link(id)); } catch { /* the room carries everything instead */ } }
  useLink(l) { this.link = l; l.on('message', m => this.emit('message', m, l.id)); l.on('close', () => { if (this.link === l) this.link = null; }); }
  get other() { return this.room && this.room.players.find(p => p.id !== this.room.me.id); }
  // events: certain and in order
  send(m) { if (!this.room) return; try { if (this.link) this.link.send(m); else this.room.send(m); } catch (e) { this.emit('error', e); } }
  // movement: now or never, at most ~20 a second over a link and 10 through the room
  sendState(m) {
    if (!this.room) return; const now = performance.now();
    if (this.link) { if (now - this.lastSent < 45) return; this.lastSent = now; try { this.link.send(m, { reliable: false }); } catch { /* dropped */ } return; }
    if (now - this.lastSent < 100) return; this.lastSent = now; try { this.room.send(m); } catch { /* too fast: skip */ }
  }
  now() { return this.room ? this.room.now() : Date.now(); }
  async invite() { try { return await this.room.invite(); } catch { return null; } }
  leave() { try { this.room && this.room.leave(); } catch { /* gone */ } this.room = null; this.link = null; tellLauncher(null); }
}

// The DB10 launcher listens for this, so friends see "Join duel" in its activity feed.
function tellLauncher(room) {
  try { window.top.postMessage({ db10: 'room', game: 'longshot', code: room ? room.code : null }, '*'); } catch { /* not in the launcher */ }
}
export function tellLauncherScore(board, score, unlock = []) {
  try { window.top.postMessage({ db10: 'score', game: 'longshot', board, score, unlock }, '*'); } catch { /* not in the launcher */ }
  try { if (window.DB10) { window.DB10.submitScore(board, score); if (unlock.length) window.DB10.unlock(unlock); } } catch { /* fine */ }
}
