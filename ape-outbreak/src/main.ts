import { Game } from './game';
import { Match } from './match';
import { Online } from './net/online';
import { setupVoice } from './net/voiceUi';
import { setupComputer } from './ui/computerView';
import { setupMeta } from './meta/meta';
import { setupSound } from './soundWire';
import { sound } from './audio';

const canvas = document.getElementById('c') as HTMLCanvasElement;
const ui = document.getElementById('ui') as HTMLElement;

async function emulate() {
  // dev only: ?emulate=quest installs a WebXR emulator so VR can be tested without a headset
  if (!import.meta.env.DEV || new URLSearchParams(location.search).get('emulate') !== 'quest') return;
  const { XRDevice, metaQuest3 } = await import('iwer');
  const dev = new XRDevice(metaQuest3);
  dev.installRuntime({ forceInstall: true });
  (window as any).__xr = dev;
}

function title(): HTMLDivElement {
  const d = document.createElement('div');
  d.id = 'start';
  d.style.cssText = 'position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:18px;background:radial-gradient(circle at 50% 35%,#4a2a3a,#140f1a 70%);text-align:center;padding:16px';
  d.innerHTML = `
    <div style="font:900 clamp(40px,9vw,88px)/0.95 system-ui;letter-spacing:2px;color:#ffe7c4;text-shadow:0 4px 0 #7a2f1f,0 0 30px #ff7a3a88">APE<br>OUTBREAK</div>
    <div style="max-width:520px;color:#e9d9e6;font:500 16px/1.4 system-ui;opacity:.9">Swing through the ruined city with your arms. Blast the zombie apes. Don't get touched.</div>
    <div id="btns" style="display:flex;gap:14px;flex-wrap:wrap;justify-content:center"></div>
    <div id="hint" style="color:#bba;font:13px system-ui;opacity:.75;max-width:520px"></div>`;
  ui.appendChild(d);
  return d;
}

function button(parent: HTMLElement, label: string, primary: boolean, fn: () => void) {
  const b = document.createElement('button');
  b.textContent = label;
  b.style.cssText = `font:800 20px system-ui;padding:16px 30px;border-radius:14px;border:0;cursor:pointer;min-width:180px;${primary ? 'background:#ff7a3a;color:#1b0f0a' : 'background:#ffffff22;color:#fff;border:2px solid #ffffff55'}`;
  b.onclick = fn;
  parent.appendChild(b);
  return b;
}

async function boot() {
  await emulate();
  const vrOk = !!navigator.xr && await navigator.xr.isSessionSupported('immersive-vr').catch(() => false);
  const t = title();
  const btns = t.querySelector('#btns') as HTMLElement;
  const hint = t.querySelector('#hint') as HTMLElement;
  const touch = matchMedia('(pointer: coarse)').matches;
  hint.textContent = vrOk
    ? 'In VR: put your hands on the ground and push to move. Triggers fire your wrist blasters.'
    : touch ? 'Left thumb moves, swipe to look, buttons to jump and fire.' : 'WASD to move, mouse to look, Space to jump (hold W against a wall to climb), click to fire.';
  const go = async (mode: 'vr' | 'flat') => {
    t.remove();
    const game = new Game(canvas, mode, ui);
    const match = new Match(game);
    const online = new Online(game, match);
    const voice = setupVoice(game, online);
    (window as any).__voice = voice;
    const computer = setupComputer(game, online, voice);
    setupMeta(game, match, computer);
    setupSound(game, match, voice.listener!);
    sound.unlock();
    addEventListener('pointerdown', () => sound.unlock());
    if (mode === 'vr') {
      const session = await navigator.xr!.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'] });
      await game.renderer.xr.setSession(session);
      session.addEventListener('end', () => location.reload());
      session.addEventListener('selectstart', () => sound.unlock());
    }
    game.start();
    if (import.meta.env.DEV && new URLSearchParams(location.search).get('horror')) await devHorror(game, Number(new URLSearchParams(location.search).get('horror')));
    else online.start();
    voice.start().then(r => { if (r === 'listen-only') console.info('voice: listen only'); });
  };
  if (vrOk) button(btns, 'Enter VR', true, () => go('vr'));
  button(btns, vrOk ? 'Play on screen' : 'Play', !vrOk, () => go('flat'));
}

/** dev only: drop straight into a horror level to look around (?horror=0 is the lobby) */
async function devHorror(game: Game, n: number) {
  const { HorrorView } = await import('./horror/view');
  const { MonsterView } = await import('./horror/monsterView');
  const hv = new HorrorView(game), mv = new MonsterView();
  game.scene.add(mv.group);
  (window as any).__horror = { hv, mv };
  if (n === 0) { game.goArea('hub', hv.hub.area.spawn); return; }
  const l = hv.levels[n - 1];
  mv.ceilingY = l.ceilingY;
  game.goArea(l.area.id, l.start);
  hv.setObjectives(n, l.objectives.map(o => ({ done: false, progress: 0, carrier: '', pos: o.at.clone() })), false, () => null);
  const poses = l.monsters.map((m, id) => ({ id, kind: m.kind, pos: m.at.clone(), yaw: 0, state: 'patrol', next: 1 }));
  const speed = { leviathan: 7, colossus: 3, stretcher: 2, still: 0, gulper: 1 };
  const tick = (dt: number) => {
    poses.forEach((p, i) => {
      const path = l.monsters[i].path, to = path[p.next % path.length], d = to.clone().sub(p.pos);
      const step = speed[p.kind] * dt;
      if (d.length() <= step) p.next++; else { p.pos.addScaledVector(d.normalize(), step); p.yaw = Math.atan2(d.x, d.z); }
    });
    mv.sync(poses as any, game.t);
  };
  for (let k = 0; k < 140; k++) tick(0.05); // let the long ones uncoil before you look
  game.onFrame(tick);
}

boot();
