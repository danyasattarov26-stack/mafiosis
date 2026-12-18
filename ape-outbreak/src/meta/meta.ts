import * as THREE from 'three';
import type { Game } from '../game';
import type { Match } from '../match';
import type { ComputerView } from '../ui/computerView';
import { StallView } from '../ui/stallView';
import { DB10 } from './db10';
import { Wallet, newWallet, parseWallet, award, merge, AWARD, clearLevel, HORROR_COINS } from './wallet';

const KEY = 'ape:wallet';

/** coins, cosmetics and the DB10 account, wired into the game */
export function setupMeta(game: Game, match: Match, computer: ComputerView) {
  const device = game.mode === 'vr' ? 'quest' : matchMedia('(pointer: coarse)').matches ? 'phone' : 'pc';
  const db = new DB10(device);
  let wallet: Wallet = (() => { try { return parseWallet(localStorage.getItem(KEY)); } catch { return null; } })() || newWallet();
  let stall: StallView;

  // coin counter: a corner chip (flat) or a little screen over the left wrist (VR)
  let chip: HTMLDivElement | null = null;
  let wrist: { ctx: CanvasRenderingContext2D; tex: THREE.CanvasTexture; mesh: THREE.Mesh } | null = null;
  if (game.mode === 'flat') {
    chip = document.createElement('div');
    chip.style.cssText = 'position:absolute;top:10px;left:12px;font:800 18px system-ui;color:#ffd84a;text-shadow:0 2px 4px #000;pointer-events:none';
    document.getElementById('ui')!.appendChild(chip);
  } else {
    const c = document.createElement('canvas'); c.width = 256; c.height = 96;
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.045), new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false, depthTest: false }));
    mesh.renderOrder = 10;
    game.scene.add(mesh);
    wrist = { ctx: c.getContext('2d')!, tex, mesh };
  }
  const showCoins = () => {
    if (chip) chip.textContent = '🪙 ' + wallet.coins + (db.signedIn ? '  · ' + db.signedIn : '');
    if (wrist) {
      const g = wrist.ctx;
      g.clearRect(0, 0, 256, 96);
      g.fillStyle = '#000a'; g.beginPath(); g.roundRect(4, 4, 248, 88, 20); g.fill();
      g.fillStyle = '#ffd84a'; g.font = 'bold 56px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('🪙 ' + wallet.coins, 128, 50);
      wrist.tex.needsUpdate = true;
    }
  };

  const wear = () => {
    game.me.look = { ...wallet.look };
    game.body.setLook(game.me.look);
    if (game.me.infected) game.body.setInfected(true);
  };
  const persist = () => {
    try { localStorage.setItem(KEY, JSON.stringify(wallet)); } catch { /* private mode */ }
    db.save(wallet);
    showCoins();
  };
  const earn = (k: keyof typeof AWARD) => { award(wallet, k, !!db.signedIn); persist(); stall?.refresh(); game.emit('coins', AWARD[k]); };
  const syncAccount = async () => {
    const acc = await db.load();
    if (!acc && !db.signedIn) return;
    wallet = merge(wallet, acc);
    wear(); persist(); stall?.refresh();
  };

  stall = new StallView(game, () => wallet, () => !!db.signedIn);
  stall.onChange = () => { wear(); persist(); };
  computer.signedIn = () => db.signedIn;
  wear(); showCoins();
  if (db.signedIn) syncAccount();

  game.on('signin', async (a: { name: string; password: string }) => {
    const r = await db.login(a.name, a.password);
    computer.term.note = r.ok ? 'SIGNED IN AS ' + r.name.toUpperCase() : 'SIGN IN FAILED';
    if (r.ok) await syncAccount();
  });

  // Lights Out: coins and the level's hat for everyone present, and the clear time on DB10
  game.on('horrorCleared', (e: { n: number; time: number }) => {
    clearLevel(wallet, e.n, !!db.signedIn);
    persist(); stall?.refresh(); showCoins();
    game.emit('coins', HORROR_COINS[e.n]);
    db.postHorror(e.n, e.time);
  });

  // coins: bursts, surviving a wave, infecting a survivor
  game.on('burst', (b: { by: string }) => { if (b.by === 'me') earn('burst'); });
  game.on('someoneInfected', (d: { by?: string }) => { if (d?.by && d.by === match.myId && game.me.infected) earn('infect'); });
  let phase = match.round.phase, posted = false;
  game.onFrame(() => {
    const r = match.round;
    if (phase === 'wave' && r.phase === 'break' && !game.me.infected) earn('wave');
    if (r.phase === 'over' && !posted) { posted = true; db.postBest(r.wave); }
    if (r.phase !== 'over') posted = false;
    phase = r.phase;
    if (wrist) {
      wrist.mesh.position.copy(game.hands[0]).add(new THREE.Vector3(0, 0.09, 0));
      wrist.mesh.lookAt(game.head);
    }
  });

  const api = { get wallet() { return wallet; }, db, stall, earn, persist };
  (window as any).__meta = api;
  return api;
}
