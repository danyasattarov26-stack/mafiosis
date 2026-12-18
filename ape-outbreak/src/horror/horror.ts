import * as THREE from 'three';
import type { Game } from '../game';
import type { Match } from '../match';
import type { Online } from '../net/online';
import type { Voice } from '../net/voice';
import { ComputerView } from '../ui/computerView';
import type { TermAction } from '../ui/terminal';
import { buildLevel, LevelDef, outOfArea } from './levels';
import { HorrorState, HSnap, HEvent, unlocked, randomCode } from './state';
import { Monsters, Monster, MEvent, Seen } from './monsters';
import { encodeMonsters, decodeMonsters } from './proto';
import { HorrorView } from './view';
import { MonsterView, faceTexture } from './monsterView';

type Req = { op: 'press' | 'hold' | 'pickup' | 'deliver' | 'revive' | 'exit' | 'start' | 'noise' | 'hit'; i?: number; dt?: number; at?: number[]; loud?: number; n?: number; cleared?: number[] };
const REACH_VR = 0.3, REACH_FLAT = 1.4, HOLD_R = 1.6, FUSE_R = 1.2, EXIT_R = 2.2;

const bufOf = (d: any): ArrayBuffer => d instanceof ArrayBuffer ? d : d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength);

/** Lights Out: the horror lobby and levels, run by the room's host like the zombie waves */
export class HorrorMatch {
  hv: HorrorView;
  mv = new MonsterView();
  cv: ComputerView;
  hs = new HorrorState();
  mons: Monsters | null = null;
  /** what is drawn: the host's own monsters, or the last 'hm' a client got */
  shown: Monster[] = [];
  meter = 0;
  blackout = 0;
  inHorror = false;
  cleared: number[] = [];
  less = false;
  /** seconds left on the jumpscare face */
  scareT = 0;
  /** local scripted scares: lights out for a moment, the leviathan's eye held open */
  darkT = 0;
  eyeT = 0;
  private myCaught = false;
  private seenPhase = 'lobby';
  private seenLevel = 0;
  private hsT = 0; private hmT = 0; private noiseT = 0;
  private holdAcc = 0;
  private cool = new Map<string, number>();
  private face: THREE.Mesh;
  private faces = new Map<string, THREE.CanvasTexture>();
  private hud: HTMLDivElement;
  private banner = ''; private bannerT = 0;

  constructor(public game: Game, public match: Match, public online: Online, private voice: Voice) {
    this.hv = new HorrorView(game);
    game.scene.add(this.mv.group);
    this.cv = new ComputerView(game, online, voice, 'hub', this.hv.hub.computer);
    try { this.cleared = JSON.parse(localStorage.getItem('ape:horror') || '[]').filter((n: any) => [1, 2, 3, 4].includes(n)); } catch { /* private mode */ }
    try { this.less = localStorage.getItem('ape:less') === '1'; } catch { /* */ }
    this.cv.term.cleared = this.cleared;
    this.cv.term.less = this.less;
    this.cv.onAction = a => this.hubAction(a);
    // the jumpscare: a face right in front of your eyes
    this.face = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5), new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false, toneMapped: false, fog: false }));
    this.face.position.set(0, 0, -0.32);
    this.face.renderOrder = 999;
    this.face.visible = false;
    game.camera.add(this.face);
    this.hud = document.createElement('div');
    this.hud.style.cssText = 'position:absolute;top:10px;left:50%;transform:translateX(-50%);font:800 18px system-ui;color:#ffd6c4;text-shadow:0 2px 4px #000;pointer-events:none;text-align:center;white-space:pre;display:none';
    document.body.appendChild(this.hud);
    this.wire();
    game.onFrame(dt => this.frame(dt));
    (window as any).__horror = this;
  }

  get level(): LevelDef | null { return this.hs.level ? buildLevel(this.hs.level as 1 | 2 | 3 | 4) : null; }
  private get myId() { return this.match.myId; }

  private wire() {
    const r = this.online.room, g = this.game;
    g.on('term', (a: TermAction) => { if (a.k === 'horror') this.goHorror(); });
    this.online.onEnter.push(kind => { if (kind === 'horror') this.enterHub(); else if (this.inHorror) this.leave(); });
    this.online.onFull.push(() => { this.cv.term.note = 'THAT ROOM IS FULL (4 APES)'; this.online.joinHorror(randomCode()); });
    r.on<HSnap>('hs', (s, from) => { if (!this.inHorror || this.match.host || from !== r.hostId() || !s) return; this.hs = HorrorState.from(s); });
    r.on<ArrayBuffer>('hm', (d, from) => {
      if (!this.inHorror || this.match.host || from !== r.hostId()) return;
      const m = decodeMonsters(bufOf(d));
      this.shown = m.list; this.meter = m.meter; this.blackout = m.blackout;
    });
    r.on<Req>('hq', (q, from) => { if (this.inHorror && this.match.host && q) this.apply(q, from); });
    r.on<HEvent | MEvent>('he', (e, from) => { if (this.inHorror && !this.match.host && from === r.hostId() && e) this.event(e); });
    r.on<{ code: string }>('hgo', (d, from) => {
      // a friend in my private room went to Lights Out: follow them
      if (this.online.kind === 'private' && d?.code && from) this.online.joinHorror(d.code).catch(() => {});
    });
    g.on('slap', (s: { speed: number }) => { if (this.playing() && s.speed > 1.2) this.noise(g.head, Math.min(1, s.speed / 5) * 0.6); });
    this.match.monsterTargets = () => this.inHorror ? this.shown.filter(m => m.kind !== 'leviathan' && m.kind !== 'colossus').map(m => ({ id: 'm' + m.id, pos: m.pos.clone().add(new THREE.Vector3(0, 1.3, 0)), r: 0.7 })) : [];
    this.match.onMonsterShot = id => this.req({ op: 'hit', i: id });
  }

  // ——— going in and out ———

  /** from the city computer: a fresh Lights Out room; friends in my private room follow */
  goHorror() {
    const code = randomCode();
    if (this.online.kind === 'private') this.online.room.send('hgo', { code });
    this.online.joinHorror(code).catch(() => { this.cv.term.note = 'COULD NOT CONNECT'; });
  }

  /** levels cleared on another device or the account count here too */
  addCleared(ns: number[]) {
    this.cleared = [...new Set([...this.cleared, ...ns.filter(n => [1, 2, 3, 4].includes(n))])].sort();
    this.cv.term.cleared = this.cleared;
  }

  /** dev and tests: straight into the lobby, or a level, with nothing locked */
  devStart(n: number) {
    this.enterHub();
    if (n > 0) { this.cleared = [1, 2, 3, 4]; this.cv.term.cleared = this.cleared; this.req({ op: 'start', n, cleared: this.cleared }); }
  }

  private enterHub() {
    this.inHorror = true;
    this.match.active = false;
    this.hs = new HorrorState();
    this.mons = null; this.shown = [];
    this.myCaught = false; this.seenPhase = 'lobby'; this.seenLevel = 0;
    const mh = (this.match as any).hud as HTMLElement | null;
    if (mh) mh.style.display = 'none';
    this.hud.style.display = '';
    this.game.goArea('hub', this.hv.hub.area.spawn);
    this.say('LIGHTS OUT — pick a level on the computer, then START');
  }

  private leave() {
    this.inHorror = false;
    this.match.active = true;
    this.mons = null; this.shown = [];
    this.mv.sync([], 0);
    const mh = (this.match as any).hud as HTMLElement | null;
    if (mh) mh.style.display = '';
    this.hud.style.display = 'none';
    this.game.goArea('city');
  }

  private hubAction(a: TermAction) {
    switch (a.k) {
      case 'join': this.online.joinHorror(a.code).catch(() => { this.cv.term.note = 'COULD NOT JOIN'; }); break;
      case 'mic': this.voice.setMic(a.mode); try { localStorage.setItem('ape:mic', a.mode); } catch { /* */ } break;
      case 'scary': this.less = a.less; try { localStorage.setItem('ape:less', a.less ? '1' : '0'); } catch { /* */ } break;
      case 'start': this.req({ op: 'start', n: this.cv.term.level, cleared: this.cleared }); this.cv.term.note = 'STARTING…'; break;
      case 'city': this.online.joinPublic().catch(() => {}); break;
    }
  }

  // ——— requests: the host applies them, clients ask the host ———

  private req(q: Req) {
    if (this.match.host) this.apply(q, this.myId);
    else this.online.room.send('hq', q, this.online.room.hostId());
  }

  private noise(at: THREE.Vector3, loud: number) { this.req({ op: 'noise', at: at.toArray(), loud }); }

  /** host: apply one player's request to the level */
  private apply(q: Req, by: string) {
    const h = this.hs, i = q.i ?? -1, V = (a?: number[]) => new THREE.Vector3().fromArray(a || [0, 0, 0]);
    let ev: HEvent[] = [];
    switch (q.op) {
      case 'press': ev = h.press(i, by); break;
      case 'hold': ev = h.hold(i, by, Math.min(0.5, q.dt || 0)); if (this.mons) this.mons.noise(h.objs[i]?.pos || V(), 0.15); break;
      case 'pickup': ev = h.pickup(i, by); break;
      case 'deliver': ev = h.deliver(by, V(q.at)); break;
      case 'revive': ev = h.revive(by); break;
      case 'exit': ev = h.reachExit(by); break;
      case 'noise': if (this.mons && h.phase === 'playing') this.mons.noise(V(q.at), Math.min(3, Math.max(0, q.loud || 0))); break;
      case 'hit': if (this.mons && this.mons.hit(i) === 'stun') this.game.emit('horror', { k: 'stun', i }); break;
      case 'start': {
        const n = q.n || 1;
        const can = unlocked([...new Set([...(q.cleared || []), ...h.cleared])]);
        if (h.phase !== 'lobby' || !can.includes(n)) return;
        this.syncPlayers();
        const l = buildLevel(n as 1 | 2 | 3 | 4);
        ev = h.start(n, l.objectives);
        this.mons = new Monsters(this.game.world, l);
        break;
      }
    }
    for (const e of ev) this.broadcast(e);
    if (ev.length) this.sendState();
  }

  private broadcast(e: HEvent | MEvent, local = true) {
    this.online.room.send('he', e);
    if (local) this.event(e);
  }

  private sendState() { this.hsT = 0.2; this.online.room.send('hs', this.hs.snapshot()); }

  /** host: who is in the level, as the monsters see them */
  private seen(): Seen[] {
    const g = this.game, l = this.level, out: Seen[] = [];
    const fwd = (q: THREE.Quaternion) => new THREE.Vector3(0, 0, -1).applyQuaternion(q);
    out.push({ id: this.myId, pos: g.head.clone(), look: fwd(g.headQ), free: !this.hs.caught.has(this.myId) });
    for (const rem of this.online.remotes.values()) {
      if (!rem.seen || (l && outOfArea(l.area, rem.head))) continue;
      out.push({ id: rem.id, pos: rem.head.clone(), look: fwd(rem.headQ), free: !this.hs.caught.has(rem.id) });
    }
    return out;
  }

  private syncPlayers() {
    const ids = new Set([this.myId, ...this.online.room.peers.keys()]);
    for (const id of [...this.hs.players]) if (!ids.has(id)) this.hs.removePlayer(id, this.online.remotes.get(id)?.head);
    for (const id of ids) this.hs.addPlayer(id);
  }

  // ——— every frame ———

  playing() { return this.inHorror && this.hs.phase === 'playing' && this.game.area === this.level?.area.id; }

  private frame(dt: number) {
    if (!this.inHorror) return;
    const g = this.game, host = this.match.host;
    if (host) {
      this.syncPlayers();
      const l = this.level;
      if (this.hs.phase === 'playing' && l) {
        if (!this.mons) this.mons = this.rebuildMonsters(l);
        for (const e of this.mons.step(dt, this.seen())) this.monsterEvent(e);
        this.shown = this.mons.list; this.meter = this.mons.meter; this.blackout = this.mons.blackout;
      } else if (this.hs.phase === 'lobby') { this.mons = null; this.shown = []; }
      for (const e of this.hs.step(dt)) {
        if (e.k === 'restart' && l) this.mons = new Monsters(g.world, l);
        this.broadcast(e);
        this.sendState();
      }
      this.hsT -= dt; this.hmT -= dt;
      if (this.hsT <= 0) this.sendState();
      if (this.hmT <= 0 && this.mons) { this.hmT = 0.1; this.online.room.send('hm', encodeMonsters(this.mons.list, this.mons.meter, this.mons.blackout)); }
    }
    this.follow();
    if (this.playing() && !this.hs.caught.has(this.myId)) this.interact(dt);
    // talking is noise too, about 3 times a second while it's loud
    this.noiseT -= dt;
    if (this.playing() && this.noiseT <= 0) {
      this.noiseT = 0.33;
      const lv = this.voice.micLevel();
      if (lv > 0.25) this.noise(g.head, lv);
    }
    this.draw(dt);
  }

  private rebuildMonsters(l: LevelDef): Monsters {
    // a new host carries on from the last monsters it was sent
    const m = new Monsters(this.game.world, l);
    for (const s of this.shown) { const x = m.list[s.id]; if (x) { x.pos.copy(s.pos); x.yaw = s.yaw; x.state = s.state === 'stunned' ? 'patrol' : s.state; } }
    m.meter = this.meter;
    return m;
  }

  private monsterEvent(e: MEvent) {
    const catchOne = (id: string) => {
      const pos = id === this.myId ? this.game.head : this.online.remotes.get(id)?.head;
      for (const x of this.hs.catch(id, pos?.clone())) this.broadcast(x);
    };
    if (e.k === 'catch') catchOne(e.id);
    else if (e.k === 'surge' || e.k === 'sweep') e.victims.forEach(catchOne);
    this.broadcast(e);
    this.sendState();
  }

  /** everyone: follow the level state — go to the level, the cage, back out, the hub */
  private follow() {
    const h = this.hs, g = this.game, l = this.level;
    const key = h.phase + ':' + h.level;
    if (h.phase === 'playing' && l && (this.seenPhase !== 'playing' || this.seenLevel !== h.level)) {
      this.myCaught = false;
      g.goArea(l.area.id, l.start);
      this.mv.ceilingY = l.ceilingY;
      this.say(`LEVEL ${l.n}: ${l.name}`);
    }
    if (h.phase === 'lobby' && this.seenPhase !== 'lobby' && g.area !== 'hub') g.goArea('hub', this.hv.hub.area.spawn);
    if (h.phase === 'cleared' && this.seenPhase === 'playing') this.win(h.level);
    if (h.phase === 'failed' && this.seenPhase === 'playing') this.say('EVERYONE WAS CAUGHT… trying again');
    this.seenPhase = h.phase; this.seenLevel = h.level;
    void key;
    const caught = h.caught.has(this.myId);
    if (caught && !this.myCaught && l) {
      this.myCaught = true;
      this.jumpscare(this.nearestKind());
      g.respawn(l.cage.at);
      this.say('CAUGHT! Wait for a friend to press the revive button');
    } else if (!caught && this.myCaught && h.phase === 'playing' && l) {
      this.myCaught = false;
      g.respawn(l.revive.clone().add(new THREE.Vector3(0, 0, 1)));
      this.say('REVIVED!');
    }
  }

  private win(n: number) {
    if (!this.cleared.includes(n)) { this.cleared.push(n); this.cleared.sort(); }
    try { localStorage.setItem('ape:horror', JSON.stringify(this.cleared)); } catch { /* */ }
    this.cv.term.cleared = this.cleared;
    const t = Math.round(this.hs.timer);
    this.say(`LEVEL ${n} CLEARED!`);
    this.game.emit('horrorCleared', { n, time: t });
  }

  private nearestKind(): string {
    let best = 'stretcher', bd = Infinity;
    for (const m of this.shown) { const d = m.pos.distanceTo(this.game.head); if (d < bd) { bd = d; best = m.kind; } }
    return best;
  }

  /** my hands (VR) or my body (flat) reaching objectives, the revive button and the exit */
  private interact(dt: number) {
    const g = this.game, l = this.level!, h = this.hs;
    for (const [k, v] of this.cool) this.cool.set(k, v - dt);
    const once = (k: string, q: Req) => { if ((this.cool.get(k) || 0) > 0) return; this.cool.set(k, 0.6); this.req(q); };
    const touches = (p: THREE.Vector3) => g.vr ? g.hands.some(x => x.distanceTo(p) < REACH_VR) : g.head.distanceTo(p) < REACH_FLAT;
    const flatNear = (p: THREE.Vector3, r: number) => Math.hypot(g.head.x - p.x, g.head.z - p.z) < r && Math.abs(g.head.y - p.y) < 2.5;
    const carrying = h.objs.findIndex(o => o.carrier === this.myId);
    let holding = -1;
    l.objectives.forEach((d, i) => {
      const o = h.objs[i];
      if (!o || o.done) return;
      if (d.kind === 'button' && touches(d.at)) once('b' + i, { op: 'press', i });
      if (d.kind === 'hold' && flatNear(d.at, HOLD_R)) holding = i;
      if (d.kind === 'fuse' && carrying < 0 && !o.carrier && flatNear(o.pos, FUSE_R)) once('f' + i, { op: 'pickup', i });
    });
    if (carrying >= 0) {
      for (const d of l.objectives) if (d.kind === 'fuse' && flatNear(d.socket, FUSE_R)) { once('d', { op: 'deliver', at: g.head.toArray() }); break; }
    }
    if (holding >= 0) {
      this.holdAcc += dt;
      if (this.holdAcc >= 0.25) { this.req({ op: 'hold', i: holding, dt: this.holdAcc }); this.holdAcc = 0; }
    } else this.holdAcc = 0;
    if (h.caught.size && touches(l.revive)) once('rv', { op: 'revive' });
    if (h.exitOpen() && flatNear(l.exit, EXIT_R)) once('x', { op: 'exit' });
  }

  /** events from the host: warnings, blackouts, the level's ends (sounds and scares hook in here) */
  private event(e: HEvent | MEvent) {
    this.game.emit('horror', e);
    if (e.k === 'warn') this.say(e.kind === 'surge' ? 'IT NOTICED YOU — HIDE!' : 'THE GIANT IS REACHING IN!');
    if (e.k === 'open') this.say('THE EXIT IS OPEN — GO!');
    if (e.k === 'obj') this.say('OBJECTIVE ' + (e.i + 1) + ' DONE');
    if (e.k === 'revived') this.say('REVIVED: ' + e.ids.map(id => this.match.nameOf(id)).join(', '));
  }

  jumpscare(kind: string) {
    if (!this.faces.has(kind)) this.faces.set(kind, faceTexture(kind as any));
    const mat = this.face.material as THREE.MeshBasicMaterial;
    if (this.less) { mat.map = null; mat.color.set('#300000'); mat.opacity = 0.75; }
    else { mat.map = this.faces.get(kind)!; mat.color.set('#ffffff'); mat.opacity = 1; }
    mat.needsUpdate = true;
    this.scareT = this.less ? 0.5 : 1.2;
    this.game.vr?.buzz(0, 1, 300); this.game.vr?.buzz(1, 1, 300);
    this.game.emit('jumpscare', { kind, less: this.less });
  }

  private say(s: string) { this.banner = s; this.bannerT = 4; }

  private draw(dt: number) {
    const g = this.game, l = this.level, h = this.hs;
    // monsters
    const poses = this.shown.map(m => ({ id: m.id, kind: m.kind, pos: m.pos, yaw: m.yaw, state: m.state }));
    this.mv.sync(this.playing() ? poses as any : [], g.t);
    if (this.mv.leviathan) this.mv.leviathan.open = THREE.MathUtils.lerp(this.mv.leviathan.open, this.eyeT > 0 || this.shown.some(m => m.kind === 'leviathan' && m.state === 'investigate') ? 1 : 0.15, Math.min(1, dt * 2));
    // objectives and the exit
    if (l && h.phase !== 'lobby') {
      const handOf = (id: string) => id === this.myId ? g.hands[1] : this.online.remotes.get(id)?.hands[1] || null;
      this.hv.setObjectives(l.n, h.objs, h.exitOpen(), handOf);
    }
    this.darkT -= dt; this.eyeT -= dt;
    this.hv.blackout = THREE.MathUtils.lerp(this.hv.blackout, this.blackout > 0 || this.darkT > 0 ? 1 : 0, Math.min(1, dt * 20));
    // jumpscare
    this.scareT -= dt;
    this.face.visible = this.scareT > 0;
    if (this.face.visible) { const s = 1 + (1.2 - this.scareT) * 0.5; this.face.scale.setScalar(s); this.face.position.x = Math.sin(g.t * 70) * 0.01; }
    // the HUD
    this.bannerT -= dt;
    const lines: string[] = [];
    if (h.phase === 'lobby' || !l) lines.push(`LIGHTS OUT  ·  CODE ${this.online.code}  ·  ${this.online.playerCount()}/4 apes`);
    else {
      const done = h.objs.filter(o => o.done).length;
      lines.push(`${l.name}  ·  ${done}/${h.objs.length} ${l.objectives[0].kind === 'button' ? 'switches' : l.objectives[0].kind === 'hold' ? 'lanterns' : 'fuses'}${h.exitOpen() ? '  ·  EXIT OPEN' : ''}  ·  caught ${h.caught.size}/${h.players.size}`);
      if (l.n === 3) lines.push('NOTICE ' + '▮'.repeat(Math.round(this.meter / 10)) + '▯'.repeat(10 - Math.round(this.meter / 10)));
    }
    if (this.bannerT > 0) lines.push(this.banner);
    const txt = lines.join('\n');
    if (this.hud.textContent !== txt) this.hud.textContent = txt;
  }
}

export function setupHorror(game: Game, match: Match, online: Online, voice: Voice): HorrorMatch {
  return new HorrorMatch(game, match, online, voice);
}
