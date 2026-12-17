import * as THREE from 'three';
import type { ScareDef } from './levels';
import type { HorrorMatch } from './horror';
import type { HEvent } from './state';
import type { MEvent } from './monsters';
import { sound } from '../audio';
import { faceTexture } from './monsterView';

/** trigger zones for scripted scares: each fires once per attempt, for whoever walks in */
export class ScareZones {
  private fired = new Set<number>();
  constructor(public defs: ScareDef[]) {}
  /** zones entered at this position that haven't fired yet (a cylinder r wide, 3 m up and down) */
  check(pos: THREE.Vector3): ScareDef[] {
    const out: ScareDef[] = [];
    this.defs.forEach((d, i) => {
      if (this.fired.has(i)) return;
      if (Math.hypot(pos.x - d.at.x, pos.z - d.at.z) <= d.r && Math.abs(pos.y - d.at.y) <= 3) { this.fired.add(i); out.push(d); }
    });
    return out;
  }
  reset() { this.fired.clear(); }
}

/** Lights Out's sounds and scripted scares, all local to this player */
export function setupHorrorFx(h: HorrorMatch) {
  const g = h.game;
  let zones = new ScareZones([]);
  let zonesFor = '';
  const timers = new Map<string, number>();
  const every = (key: string, min: number, max: number, dt: number) => {
    const t = (timers.get(key) ?? min * Math.random()) - dt;
    if (t > 0) { timers.set(key, t); return false; }
    timers.set(key, min + Math.random() * (max - min));
    return true;
  };
  const last = new Map<number, THREE.Vector3>();

  // a figure at the end of the corridor, there for a blink
  const figure = new THREE.Group();
  const black = new THREE.MeshBasicMaterial({ color: '#000000' });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 2.2, 4, 8), black); body.position.y = 1.5;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), black); head.position.y = 2.95;
  const eyeM = new THREE.MeshBasicMaterial({ color: '#ff2010', fog: false, toneMapped: false });
  for (const x of [-0.07, 0.07]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.025, 6, 4), eyeM); e.position.set(x, 2.98, 0.2); figure.add(e); }
  figure.add(body, head);
  figure.visible = false;
  g.scene.add(figure);
  let figureT = 0;
  // a face behind the glass
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), new THREE.MeshBasicMaterial({ map: faceTexture('still'), transparent: true, fog: false }));
  face.visible = false;
  g.scene.add(face);
  let faceT = 0;
  // flat screens: a red flash and a shake on the catch
  const flash = document.createElement('div');
  flash.style.cssText = 'position:fixed;inset:0;background:#b00000;opacity:0;pointer-events:none;transition:opacity .5s';
  document.body.appendChild(flash);
  let shakeT = 0;

  const ahead = (dist: number) => {
    const dir = g.aimDir[1].clone(); dir.y = 0; if (dir.lengthSq() < 1e-6) dir.set(0, 0, -1); dir.normalize();
    const hit = g.world.raycast(g.head, dir, dist);
    return g.head.clone().addScaledVector(dir, hit ? Math.max(2, hit.dist - 0.6) : dist);
  };

  function fire(d: ScareDef) {
    const less = h.less;
    switch (d.kind) {
      case 'lights': h.darkT = 1.4; sound.play('hit', g.head, 0.6); sound.play('sting', undefined, less ? 0.25 : 0.55); break;
      case 'silhouette': {
        const at = ahead(14); at.y = g.head.y - 1.6;
        figure.position.copy(at); figure.lookAt(g.head.x, at.y, g.head.z);
        figure.visible = true; figureT = 0.7;
        sound.play('sting', undefined, less ? 0.2 : 0.45);
        break;
      }
      case 'slam': sound.play('slapMetal', d.at, 1); sound.play('hit', d.at, 1); sound.play('rumble', d.at, 0.4); g.vr?.buzz(0, 0.8, 120); g.vr?.buzz(1, 0.8, 120); break;
      case 'face':
        if (!less) { const at = ahead(2.6); face.position.copy(at); face.lookAt(g.head); face.visible = true; faceT = 0.45; }
        sound.play('sting', undefined, less ? 0.3 : 0.8);
        break;
      case 'eye': h.eyeT = 3.5; sound.play('deepcall', undefined, 1); g.vr?.buzz(0, 0.5, 600); g.vr?.buzz(1, 0.5, 600); break;
    }
  }

  g.on('area', (e: { id: string }) => { sound.ambience(e.id); if (e.id === 'city') sound.heart(0); });
  g.on('jumpscare', (e: { less: boolean }) => {
    sound.play(e.less ? 'sting' : 'jumpscare', undefined, e.less ? 0.4 : 1);
    if (!g.vr && !e.less) { flash.style.transition = 'none'; flash.style.opacity = '0.55'; requestAnimationFrame(() => { flash.style.transition = 'opacity .9s'; flash.style.opacity = '0'; }); shakeT = 0.45; }
  });
  g.on('horror', (e: HEvent | MEvent | { k: 'stun'; i: number }) => {
    switch (e.k) {
      case 'warn': if (e.kind === 'surge') sound.play('sting', undefined, h.less ? 0.35 : 0.9); else { sound.play('rumble', e.at, 1); g.vr?.buzz(0, 0.6, 400); g.vr?.buzz(1, 0.6, 400); } break;
      case 'blackout': sound.play('hit', g.head, 0.3); break;
      case 'obj': sound.play('coin', undefined, 0.6); break;
      case 'open': sound.play('horn', undefined, 0.6); break;
      case 'revived': sound.play('buy', undefined, 0.6); break;
      case 'cleared': sound.play('buy'); break;
      case 'start': case 'restart': zones.reset(); break;
      case 'stun': sound.play('zap', undefined, 0.5); break;
    }
  });

  g.onFrame(dt => {
    if (figureT > 0) { figureT -= dt; if (figureT <= 0) figure.visible = false; }
    if (faceT > 0) { faceT -= dt; if (faceT <= 0) face.visible = false; }
    if (shakeT > 0 && !g.vr) { shakeT -= dt; g.camera.position.x += (Math.random() - 0.5) * 0.06 * shakeT; g.camera.position.y += (Math.random() - 0.5) * 0.06 * shakeT; }
    const l = h.level;
    if (!h.playing() || !l) { if (h.inHorror) sound.heart(0); return; }
    if (zonesFor !== l.name) { zones = new ScareZones(l.scares); zonesFor = l.name; }
    if (!h.hs.caught.has(h.match.myId)) for (const d of zones.check(g.head)) fire(d);
    // the monsters: creaks, scrapes, the deep call, footfalls; the heartbeat follows the nearest
    let danger = 0;
    for (const m of h.shown) {
      const d = m.pos.distanceTo(g.head);
      if (m.kind === 'stretcher' || m.kind === 'gulper') {
        danger = Math.max(danger, 1 - d / 25);
        if (d < 12 && every('creak' + m.id, 1.5, 3, dt)) sound.play('creak', m.pos, 0.9);
      } else if (m.kind === 'still') {
        danger = Math.max(danger, 1 - d / 18);
        const p = last.get(m.id);
        if (p && p.distanceTo(m.pos) > 0.02 && every('scrape' + m.id, 0.35, 0.5, dt)) sound.play('scrape', m.pos, 0.9);
        last.set(m.id, m.pos.clone());
      } else if (m.kind === 'leviathan') {
        danger = Math.max(danger, 1 - d / 70, h.meter / 100);
        if (d < 40 && every('call', 6, 10, dt)) { sound.play('deepcall', undefined, 0.9); g.vr?.buzz(0, 0.4, 500); g.vr?.buzz(1, 0.4, 500); }
      } else if (m.kind === 'colossus') {
        danger = Math.max(danger, 1 - d / 110);
        if (every('step', 3.5, 4.5, dt)) sound.play('rumble', m.pos, 0.35);
      }
    }
    sound.heart(danger);
    if (l.n === 1 && every('drip', 2, 5, dt)) sound.play('drip', g.head.clone().add(new THREE.Vector3((Math.random() - 0.5) * 8, 1.5, (Math.random() - 0.5) * 8)), 0.5);
  });
}
