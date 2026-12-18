import * as THREE from 'three';
import type { Game } from './game';
import type { Match } from './match';
import { sound } from './audio';
import { creditsBoard } from './render/creditsBoard';

/** game events → sounds, the drone's intensity, and the credits board */
export function setupSound(game: Game, match: Match, listener: THREE.AudioListener) {
  sound.init(listener);
  const s = game.city.stall;
  game.scene.add(creditsBoard(new THREE.Vector3(s.x + 3.2, s.y, s.z + 0.4), game.city.spawn));
  const metal = new Set(['car', 'bus', 'ledge', 'tower', 'metal', 'cage']);
  game.on('slap', (e: { i: number; speed: number; kind: string }) => {
    if (e.speed < 0.5) return;
    sound.play(metal.has(e.kind) ? 'slapMetal' : 'slap', game.hands[e.i], Math.min(1, e.speed / 4));
  });
  game.on('zap', (e: { at: THREE.Vector3 }) => sound.play('zap', e.at, 0.7));
  game.on('hit', (e: { at: THREE.Vector3 }) => sound.play('hit', e.at, 0.8));
  game.on('burst', (e: { at: THREE.Vector3 }) => sound.play('goo', e.at));
  game.on('infectedMe', () => sound.play('infect'));
  game.on('someoneInfected', () => sound.play('infect', undefined, 0.4));
  game.on('key', () => sound.play('key', game.head, 0.8));
  game.on('coins', () => sound.play('coin', undefined, 0.6));
  game.on('bought', () => sound.play('buy'));
  game.on('pushed', () => sound.play('hit'));
  let phase = match.round.phase, groanT = 2;
  game.onFrame(dt => {
    const r = match.round;
    if (phase !== 'wave' && r.phase === 'wave') sound.play('horn');
    phase = r.phase;
    // zombies nearby groan now and then; leapers screech
    let near = 0, closest: any = null, cd = 1e9;
    for (const z of match.horde.list) {
      const d = z.pos.distanceTo(game.head);
      if (d < 20) near++;
      if (d < cd) { cd = d; closest = z; }
    }
    groanT -= dt;
    if (groanT <= 0 && closest && cd < 35) {
      groanT = 1.5 + Math.random() * 3;
      sound.play(closest.type === 'leaper' || closest.type === 'runner' ? 'screech' : 'groan', closest.pos, 0.8);
    }
    sound.music(Math.min(1, (r.wave - 1) / 10 * 0.5 + near / 12));
  });
}
