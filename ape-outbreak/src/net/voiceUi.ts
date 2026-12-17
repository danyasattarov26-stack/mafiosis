import * as THREE from 'three';
import type { Game } from '../game';
import type { Online } from './online';
import { Voice } from './voice';

/** voice wiring: hears remote apes from their heads, sends the mic to the nearest, mute by touching a name tag */
export function setupVoice(game: Game, online: Online): Voice {
  const voice = new Voice(online.room);
  const listener = new THREE.AudioListener();
  game.camera.add(listener);
  voice.listener = listener;
  voice.attach = id => online.remotes.get(id)?.view.head || null;
  online.hideName = (_id, name) => voice.isBlocked(name);
  const touchCool = new Map<string, number>();
  const toggle = (id: string) => {
    const rem = online.remotes.get(id);
    if (!rem) return;
    const on = !voice.muted.has(id);
    voice.mute(id, on);
    rem.view.showName(rem.name, on);
    game.emit('key');
  };
  game.onFrame(dt => {
    const others = [...online.remotes.values()].filter(r => r.seen).map(r => ({ id: r.id, pos: r.head, name: r.name }));
    voice.update(game.head, others, !!(game.vr?.ptt || game.controls?.ptt), dt);
    // flat: click or tap a name tag
    const c = game.controls;
    if (c && c.taps.length) {
      const ray = new THREE.Raycaster();
      for (const tap of c.taps.splice(0)) {
        ray.setFromCamera(tap, game.camera);
        const tags = [...online.remotes.values()].filter(r => r.view.nameTag).map(r => r.view.nameTag!);
        const hit = ray.intersectObjects(tags, false)[0];
        if (hit) { const rem = [...online.remotes.values()].find(r => r.view.nameTag === hit.object); if (rem) toggle(rem.id); }
        else game.emit('tap', tap);
      }
    }
    // VR: touch a name tag with either hand
    if (game.vr) for (const r of online.remotes.values()) {
      const tag = r.view.nameTag;
      if (!tag) continue;
      const t = (touchCool.get(r.id) || 0) - dt;
      touchCool.set(r.id, t);
      if (t > 0) continue;
      if (game.hands.some(h => h.distanceTo(tag.position) < 0.18)) { touchCool.set(r.id, 1); toggle(r.id); }
    }
  });
  return voice;
}
