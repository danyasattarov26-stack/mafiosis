import { gallery } from './gallery';
import { showcase } from './showcase';
import { Game, type Quality } from './game/game';
import { UI } from './ui/ui';
import { Net } from './net/room';
import { loadLocal, loadCloud, better, save } from './save';
import { sound } from './audio';
import * as P from './game/progress';
import { portrait } from './render/portraits';
import { loadNature } from './game/nature';
import { ALL, chain, BY_KEY, vineOf } from './data/tree';

const canvas = document.getElementById('c') as HTMLCanvasElement;
const q = new URLSearchParams(location.search);
if (q.has('gallery')) gallery(canvas);
else if (q.has('jungle')) showcase(canvas, q.get('jungle') || 'giants');
else start();

async function start() {
  const pt = (window as any).patch;
  const qq = pt?.quality ?? q.get('q');
  const quality: Quality = (['low', 'medium', 'high'] as const).includes(qq) ? qq : 'high';
  let p = loadLocal();
  const [cloud] = await Promise.all([Promise.race([loadCloud(), new Promise<null>(r => setTimeout(() => r(null), 2500))]), loadNature()]);
  p = better(p, cloud);
  // test hooks: ?step=N jumps ahead (for trying things out)
  const jump = Number(q.get('step'));
  if (jump > 0) { p = P.fresh(); const v = q.get('vine'); if (v === 'fly' || v === 'plant' || v === 'omni' || v === 'sea') { P.pick(p, v); } for (let i = 0; i < jump; i++) { while (P.eat(p, 99) === 'bite'); if (P.mustPick(p)) break; } }
  // ?as=trex jumps straight to an animal; ?level=hard sets how hard
  const as = q.get('as');
  if (as && BY_KEY[as]) { p = P.fresh(); const v = vineOf(as); if (v) P.pick(p, v); p.seen.push(as); P.become(p, as); p.grow = Math.min(2, Number(q.get('grow') ?? 1)); p.top = false; }
  const lv = q.get('level'); if (lv === 'easy' || lv === 'normal' || lv === 'hard') p.level = lv;
  const game = new Game(canvas, p, quality);
  const net = new Net(game);
  const ui = new UI(game, net);
  // the level cards' pictures first, so they're ready when the title's ▶ is tapped
  for (const k of ['compsognathus', 'velociraptor', 'trex']) portrait(k);
  (window as any).__game = game; (window as any).__ui = ui;
  net.autoJoin();
  // ?patch-shot=1: no buttons, straight into the world (for cover pictures)
  if (q.has('patch-shot')) { ui.root.style.display = 'none'; game.start(); return; }
  ui.title(() => {
    sound.unlock();
    game.start();
    const fresh = p.stage === 0 && p.grow === 0 && p.food === 0;
    sound.say(fresh ? 'hello' : 'name-' + game.animal.key);
    if (P.mustPick(p)) ui.picker();
    save(p);
    // draw every animal's picture in the quiet moments, so the tree and book are ready
    setTimeout(() => { for (const a of [...chain(p.vine), ...ALL]) portrait(a.key); }, 4000);
  });
}
