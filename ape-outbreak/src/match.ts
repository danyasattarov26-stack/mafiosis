import * as THREE from 'three';
import type { Game } from './game';
import { Horde, ZType, ZTYPES, waveMix, waveSize } from './sim/zombies';
import { Round, RoundEvent, INFECTED_SPEED } from './sim/round';
import { Billboard } from './render/billboard';
import { rng } from './world/city';
import { Blaster, shoot, BLAST, ShotTarget } from './sim/blaster';
import { ZombieView } from './render/zombieView';
import { BlasterFx } from './render/blasterFx';
import { BLASTER_COLORS } from './render/gorilla';

/** zombies, blasters and (later) rounds and other players, on top of the Game */
export class Match {
  horde: Horde;
  zview = new ZombieView();
  fx = new BlasterFx();
  blasters: [Blaster, Blaster] = [new Blaster(), new Blaster()];
  /** true when this device runs the zombies */
  host = true;
  /** false in Lights Out: no waves, no zombies, no infection */
  active = true;
  /** extra things to shoot (horror monsters), ids start with 'm' */
  monsterTargets: () => ShotTarget[] = () => [];
  onMonsterShot: ((id: number, dir: THREE.Vector3) => void) | null = null;
  round = new Round();
  billboard: Billboard;
  myId = 'me';
  names = new Map<string, string>();
  lastOver: { wave: number; last: string } | null = null;
  private wasInfected = false;
  private waveRnd = rng(Date.now() & 0xffff);
  private hud: HTMLDivElement | null = null;
  /** round events, for coins, sounds and the network */
  onRound: ((e: RoundEvent) => void)[] = [];
  private flatHand = 0;
  /** extra shot targets (infected players), filled by the online layer */
  playerTargets: () => (ShotTarget & { pos: THREE.Vector3 })[] = () => [];
  /** called when a shot lands: zombie id or player id */
  onShot: ((hit: { kind: 'zombie' | 'player'; id: string; dir: THREE.Vector3; point: THREE.Vector3 }) => void) | null = null;

  constructor(public game: Game) {
    this.horde = new Horde(game.world);
    game.scene.add(this.zview.mesh, this.fx.group);
    this.billboard = new Billboard(game.city.billboard, game.city.spawn);
    game.scene.add(this.billboard.group);
    this.round.addPlayer(this.myId);
    if (game.mode === 'flat') {
      this.hud = document.createElement('div');
      this.hud.style.cssText = 'position:absolute;top:10px;left:50%;transform:translateX(-50%);font:800 18px system-ui;color:#ffe7c4;text-shadow:0 2px 4px #000;pointer-events:none;text-align:center;white-space:pre';
      document.getElementById('ui')!.appendChild(this.hud);
    }
    game.onFrame(dt => this.frame(dt));
    (window as any).__match = this;
    (game as any).spawn = (type: ZType, x: number, z: number) => this.spawn(type, x, z);
  }

  /** dev hook: put a zombie on whatever surface is at x, z */
  spawn(type: ZType, x: number, z: number) {
    const hit = this.game.world.raycast(new THREE.Vector3(x, 120, z), new THREE.Vector3(0, -1, 0), 200);
    const y = 120 - (hit ? hit.dist : 120) + ZTYPES[type].r + 0.01;
    this.horde.list.push({ id: 100000 + this.horde.list.length + Math.floor(Math.random() * 1e5), type, pos: new THREE.Vector3(x, y, z), vel: new THREE.Vector3(), yaw: 0, hp: ZTYPES[type].hp });
  }

  /** targets the zombies chase: survivors' heads */
  targets(): { id: string; pos: THREE.Vector3 }[] {
    const out = this.game.me.infected ? [] : [{ id: this.myId, pos: this.game.head }];
    return out.concat(this.remoteSurvivors());
  }
  /** survivors on other devices (filled by the online layer) */
  remoteSurvivors: () => { id: string; pos: THREE.Vector3 }[] = () => [];

  nameOf(id: string) { return id === this.myId ? this.game.me.name || 'You' : this.names.get(id) || 'Ape'; }

  /** host: run the round */
  handle(e: RoundEvent) {
    if (e.k === 'waveStart' && this.host) {
      const n = waveSize(e.wave, Math.max(1, this.round.survivors().length));
      this.horde.queue(waveMix(e.wave, n, this.waveRnd));
    }
    if (e.k === 'over') this.lastOver = { wave: e.wave, last: e.last };
    if (e.k === 'reset') { this.horde.list.length = 0; this.horde.pending.length = 0; this.lastOver = null; this.game.respawn(); }
    for (const f of this.onRound) f(e);
    this.game.emit('round', e);
  }

  /** the local player was touched: infect them (host decides; clients ask) */
  infectMe() {
    if (this.game.safeT > 0) return;
    if (this.host) { const e = this.round.infect(this.myId); if (e) this.handle(e); }
    this.game.emit('touched', { id: this.myId });
  }

  private syncInfection() {
    const g = this.game;
    const inf = !!this.round.players.get(this.myId)?.infected;
    if (inf !== this.wasInfected) {
      this.wasInfected = inf;
      g.me.infected = inf;
      g.body.setInfected(inf);
      g.setSpeedMul(inf ? INFECTED_SPEED : 1);
      // infected on (or joining onto) the spawn roof: start from a street gate instead
      if (inf && g.head.distanceTo(g.city.spawn) < 7) {
        const gate = g.city.zombieGates[Math.floor(Math.random() * g.city.zombieGates.length)];
        g.respawn(gate.clone().multiplyScalar(0.9));
      }
      g.emit(inf ? 'infectedMe' : 'curedMe');
    }
  }

  private board() {
    const r = this.round, surv = r.survivors().length, all = r.players.size;
    let lines: string[];
    if (r.phase === 'over' && this.lastOver) lines = ['ROUND OVER', `Wave ${this.lastOver.wave}`, `Last ape: ${this.nameOf(this.lastOver.last)}`, `New round in ${Math.ceil(r.timer)}…`];
    else if (r.phase === 'break') lines = [`WAVE ${r.wave}`, `GET READY ${Math.ceil(r.timer)}…`, `Survivors ${surv}/${all}`];
    else lines = [`WAVE ${r.wave}`, `Zombies ${this.horde.list.length + this.horde.pending.length}`, `Survivors ${surv}/${all}`];
    this.billboard.set(lines);
    if (this.hud) this.hud.textContent = (this.game.me.infected ? '🧟 INFECTED — tag the survivors!\n' : '') + lines.join('  ·  ');
  }

  private frame(dt: number) {
    const g = this.game;
    if (!this.active) {
      this.horde.list.length = 0; this.horde.pending.length = 0;
      this.syncInfection();
      this.fire(dt);
      this.zview.update(this.horde.list, g.t, dt, !this.host);
      this.fx.update(dt);
      g.body.setHeat(0, this.blasters[0].heat);
      g.body.setHeat(1, this.blasters[1].heat);
      return;
    }
    if (this.host) {
      for (const e of this.round.step(dt, this.horde.list.length, this.horde.pending.length)) this.handle(e);
    }
    // a zombie touching my head or hands infects me
    if (!g.me.infected && this.round.phase !== 'over') {
      if (this.horde.touching(g.head, 0.25) || this.horde.touching(g.hands[0], 0.08) || this.horde.touching(g.hands[1], 0.08)) this.infectMe();
    }
    this.syncInfection();
    this.board();
    if (this.host) this.horde.step(dt, this.targets(), g.city.zombieGates);
    this.fire(dt);
    this.zview.update(this.horde.list, g.t, dt, !this.host);
    this.fx.update(dt);
    g.body.setHeat(0, this.blasters[0].heat);
    g.body.setHeat(1, this.blasters[1].heat);
  }

  private fire(dt: number) {
    const g = this.game;
    const armed = !g.me.infected;
    let held: [boolean, boolean] = [false, false];
    if (g.vr) held = [g.vr.trigger[0], g.vr.trigger[1]];
    else if (g.controls) { const f = g.controls.fire; held = this.flatHand === 0 ? [f, false] : [false, f]; }
    for (let i = 0; i < 2; i++) {
      if (!this.blasters[i].update(dt, armed && held[i])) continue;
      if (!g.vr) this.flatHand = 1 - this.flatHand;
      const from = g.vr ? g.body.blasters[i].getWorldPosition(new THREE.Vector3()).addScaledVector(g.aimDir[i], 0.22) : g.hands[i].clone();
      const aimFrom = g.vr ? from : g.head.clone();
      const dir = g.aimDir[i].clone();
      this.shotFrom(aimFrom, from, dir);
      g.vr?.buzz(i, 0.3, 15);
      g.emit('zap', { at: from });
    }
  }

  private shotFrom(aimFrom: THREE.Vector3, muzzle: THREE.Vector3, dir: THREE.Vector3) {
    const g = this.game;
    const targets: ShotTarget[] = this.horde.list.map(z => ({ id: 'z' + z.id, pos: z.pos, r: ZTYPES[z.type].r * 1.15 }));
    targets.push(...this.playerTargets(), ...this.monsterTargets());
    const hit = shoot(aimFrom, dir, targets, g.world);
    const wall = g.world.raycast(aimFrom, dir, BLAST.range);
    const end = hit ? hit.point : aimFrom.clone().addScaledVector(dir, wall ? wall.dist : BLAST.range);
    this.fx.bolt(muzzle, end, BLASTER_COLORS[g.me.look.blaster]?.glow || '#5fe8ff');
    if (!hit) { if (wall) this.fx.hit(end); return; }
    this.fx.hit(hit.point);
    if (hit.id.startsWith('z')) {
      const zid = Number(hit.id.slice(1));
      this.zview.hitFlash(zid);
      if (this.host) this.applyZombieHit(zid, dir);
      this.onShot?.({ kind: 'zombie', id: hit.id, dir, point: hit.point });
      g.emit('hit', { at: hit.point });
    } else if (hit.id.startsWith('m')) {
      this.onMonsterShot?.(Number(hit.id.slice(1)), dir);
      g.emit('hit', { at: hit.point });
    } else {
      this.onShot?.({ kind: 'player', id: hit.id, dir, point: hit.point });
      g.emit('hit', { at: hit.point });
    }
  }

  /** host only: damage a zombie; returns the outcome */
  applyZombieHit(zid: number, dir: THREE.Vector3, by = 'me'): 'hit' | 'burst' | 'gone' {
    const z = this.horde.list.find(x => x.id === zid);
    const at = z ? z.pos.clone() : null;
    const big = z?.type === 'brute';
    const r = this.horde.hit(zid, BLAST.dmg, dir.clone().setY(0).normalize().multiplyScalar(BLAST.zombiePush).setY(1));
    if (r === 'burst' && at) { this.fx.burst(at, big); this.game.emit('burst', { at, by, big }); }
    return r;
  }
}
