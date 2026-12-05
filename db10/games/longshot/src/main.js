// Longshot: a 1v1 sniper duel, first to 5 rounds. Practice against a bot, or duel a friend through Patch rooms.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Soldier } from './soldier.js';
import { buildWorld, SPAWNS, ARENA, blocked, rayWorld } from './world.js';
import { Audio } from './audio.js';
import { Net, tellLauncherScore } from './net.js';

const $ = id => document.getElementById(id);
const V3 = THREE.Vector3;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
const rnd = (a, b) => a + Math.random() * (b - a);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const angDiff = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
const dirOf = (yaw, pitch, out = new V3()) => out.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
};

const WIN = 5, ROUND_MS = 100000, COUNT_MS = 3000, END_MS = 3500;
const DMG = { head: 100, body: 70, limb: 45 };
const CYCLE = 1.15, MAG = 5, RELOAD = 2.4;
const R = 0.32, STAND_H = 1.75, CROUCH_H = 1.25, GRAV = 22, JUMP = 7.6;
const EYE_HIP = new V3(0.06, 1.64, -0.06), EYE_ADS = new V3(-0.075, 1.585, 0.3), PIVOT_Y = 1.36;

let quality = window.patch?.quality ?? 'high';
const settings = Object.assign({ sens: 1, zsens: 0.75, fov: 90, vol: 0.8, inv: false, diff: 'normal' }, store.get('longshot.settings', {}));
const stats = Object.assign({ wins: 0, losses: 0, botWins: 0, botLosses: 0, heads: 0, kills: 0 }, store.get('longshot.stats', {}));

// renderer: the world, then the arms and rifle drawn over it so they never sink into a wall
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = quality !== 'low'; renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
renderer.localClippingEnabled = true; renderer.autoClear = false;
const canvas = renderer.domElement; document.body.prepend(canvas);
const scene = new THREE.Scene(), vmScene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.05, 700); camera.rotation.order = 'YXZ';
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
window.patch?.addEventListener?.('qualitychange', () => { quality = window.patch.quality; if (quality === 'low' && world) { renderer.shadowMap.enabled = false; world.sun.castShadow = false; } });

const audio = new Audio(), net = new Net();
let world = null, me = null, foe = null, bot = null;
const clipPlane = new THREE.Plane(), tune = { clip: 0.3 };

// ---------------------------------------------------------------- effects
function canvasTex(size, draw) { const c = document.createElement('canvas'); c.width = c.height = size; draw(c.getContext('2d'), size); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }
const flashTex = canvasTex(128, (g, s) => {
  const h = s / 2, gr = g.createRadialGradient(h, h, 0, h, h, h); gr.addColorStop(0, 'rgba(255,250,220,1)'); gr.addColorStop(0.25, 'rgba(255,190,90,.9)'); gr.addColorStop(1, 'rgba(255,120,30,0)');
  g.fillStyle = gr; g.translate(h, h); for (let i = 0; i < 7; i++) { g.rotate(Math.PI * 2 / 7); g.beginPath(); g.moveTo(-6, 0); g.lineTo(0, -h * rnd(0.6, 1)); g.lineTo(6, 0); g.fill(); } g.beginPath(); g.arc(0, 0, h * 0.4, 0, 7); g.fill();
});
const glintTex = canvasTex(128, (g, s) => {
  const h = s / 2, gr = g.createRadialGradient(h, h, 0, h, h, h); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.12, 'rgba(255,250,235,.9)'); gr.addColorStop(0.4, 'rgba(255,230,190,.2)'); gr.addColorStop(1, 'rgba(255,220,170,0)');
  g.fillStyle = gr; g.fillRect(0, 0, s, s); g.fillStyle = 'rgba(255,255,255,.85)'; g.fillRect(0, h - 1.5, s, 3); g.fillRect(h - 1, 0, 2, s);
});
const FX = [];
const tracerGeo = new THREE.CylinderGeometry(1, 1, 1, 6, 1, true); tracerGeo.rotateX(Math.PI / 2); tracerGeo.translate(0, 0, 0.5);
function tracer(a, b, width = 0.01) {
  const m = new THREE.Mesh(tracerGeo, new THREE.MeshBasicMaterial({ color: 0xffd7a0, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  m.position.copy(a); m.lookAt(b); m.scale.set(width, width, a.distanceTo(b)); scene.add(m);
  FX.push({ o: m, t: 0, life: 0.16, fade: 0.7 });
}
const muzzleLight = new THREE.PointLight(0xffb060, 0, 9, 2); scene.add(muzzleLight);
function flash(pos, inView) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: flashTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, rotation: Math.random() * 6, fog: false }));
  s.position.copy(pos); s.scale.setScalar(inView ? 0.32 : 0.9); (inView ? vmScene : scene).add(s);
  FX.push({ o: s, t: 0, life: 0.06, fade: 1 });
  muzzleLight.position.copy(pos); muzzleLight.intensity = 40;
}
const puffMats = {
  dirt: new THREE.PointsMaterial({ size: 0.09, color: 0xc9b08a, transparent: true, depthWrite: false }),
  metal: new THREE.PointsMaterial({ size: 0.05, color: 0xffc070, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
  body: new THREE.PointsMaterial({ size: 0.07, color: 0x7a1510, transparent: true, depthWrite: false }),
};
function puff(p, n, kind) {
  const N = kind === 'metal' ? 14 : 18, pos = new Float32Array(N * 3), vel = [];
  for (let i = 0; i < N; i++) {
    pos.set([p.x, p.y, p.z], i * 3);
    const v = new V3(rnd(-1, 1), rnd(-0.2, 1), rnd(-1, 1)).normalize().multiplyScalar(rnd(0.6, kind === 'metal' ? 5 : 2.2)); if (n) v.addScaledVector(n, rnd(0.8, 2.4)); vel.push(v);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = puffMats[kind].clone(); const o = new THREE.Points(g, mat); scene.add(o);
  FX.push({ o, t: 0, life: kind === 'metal' ? 0.35 : 0.8, fade: 1, up(dt) {
    const a = g.attributes.position; for (let i = 0; i < N; i++) { vel[i].y -= (kind === 'dirt' ? 3 : 9) * dt; vel[i].multiplyScalar(1 - dt * 2); a.setXYZ(i, a.getX(i) + vel[i].x * dt, a.getY(i) + vel[i].y * dt, a.getZ(i) + vel[i].z * dt); } a.needsUpdate = true;
  } });
}
function updateFX(dt) {
  muzzleLight.intensity = Math.max(0, muzzleLight.intensity - dt * 600);
  for (let i = FX.length - 1; i >= 0; i--) {
    const f = FX[i]; f.t += dt; if (f.up) f.up(dt);
    if (f.o.material) f.o.material.opacity = (f.fade ?? 1) * (1 - f.t / f.life);
    if (f.t >= f.life) { f.o.parent?.remove(f.o); f.o.material?.dispose(); if (f.o.isPoints) f.o.geometry.dispose(); FX.splice(i, 1); }
  }
}
const glint = new THREE.Sprite(new THREE.SpriteMaterial({ map: glintTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
glint.visible = false; scene.add(glint);

// what a bullet hit decides the sound and the dust
function surfaceOf(obj) {
  for (let o = obj; o; o = o.parent) { const m = o.material; if (m && m.metalnessMap && m.metalness > 0.5) return 'metal'; if (/barrel/i.test(o.name)) return 'metal'; }
  return 'dirt';
}
function impactAt(point, normal, kind) {
  puff(point, normal, kind);
  if (kind === 'metal') audio.play(Math.random() < 0.35 ? 'ricochet' : 'impactMetal', { at: point, vol: 0.8, rate: rnd(0.9, 1.1) });
  else if (kind === 'dirt') audio.play('impact', { at: point, vol: 0.9, rate: rnd(0.85, 1.1) });
}
// a gunshot far away: the crack arrives late, low and thin
function shotSound(at, mine) {
  if (mine) { audio.play('shot', { vol: 0.95, rate: rnd(0.96, 1.04) }); return; }
  const d = at.distanceTo(camera.position);
  if (d > 30) audio.play('shot_far', { at, vol: 1.6, delay: d / 343, far: 300, rate: rnd(0.95, 1.05) });
  else audio.play('shot', { at, vol: 1.2, far: 300 });
}

// ---------------------------------------------------------------- state
const keys = {};
const P = { pos: new V3(), vel: new V3(), yaw: 0, pitch: 0, ground: true, crouch: 0, crouchOn: false, ads: 0, adsHeld: false, hp: 100, alive: true, mag: MAG, cyc: 0, reload: 0, breath: 1, tired: false, kick: 0, stepD: 0, speed: 0, deadT: 0, hurtT: 9, swayT: 0, killer: null };
const M = { active: false, mode: null, phase: 'idle', n: 0, score: [0, 0], me: 0, liveAt: 0, endAt: 0, beep: 0, heads: 0, shots: 0, hits: 0, kills: 0, rematch: { me: false, op: false }, id: 0, paused: false, opName: 'RIVAL' };
const clock = () => (M.mode === 'online' ? net.now() : Date.now());
const isAuthority = () => M.mode === 'bot' || !!(net.room && net.room.isHost);
const myName = () => (net.room && net.room.me && net.room.me.name) || 'YOU';

function entHeight(e) { return lerp(STAND_H, CROUCH_H, e.crouch); }
function overlaps(b, p, h) { return p.x + R > b.min.x && p.x - R < b.max.x && p.z + R > b.min.z && p.z - R < b.max.z && p.y + h > b.min.y + 0.001 && p.y < b.max.y - 0.001; }
function freeAt(p, h) { for (const b of world.colliders) if (overlaps(b, p, h)) return false; return true; }
// move a body through the map: slide along boxes, step onto low ones, land on tops
function moveEnt(e, dt) {
  const h = entHeight(e);
  for (const ax of ['x', 'z']) {
    const d = e.vel[ax] * dt; if (!d) continue;
    e.pos[ax] += d;
    for (const b of world.colliders) {
      if (!overlaps(b, e.pos, h)) continue;
      const step = b.max.y - e.pos.y;
      if (step > 0 && step <= 0.45 && e.ground && freeAt(new V3(e.pos.x, b.max.y, e.pos.z), h)) { e.pos.y = b.max.y; continue; }
      e.pos[ax] = d > 0 ? b.min[ax] - R - 1e-3 : b.max[ax] + R + 1e-3; e.vel[ax] = 0;
    }
  }
  e.pos.x = clamp(e.pos.x, -ARENA.x + R, ARENA.x - R); e.pos.z = clamp(e.pos.z, -ARENA.z + R, ARENA.z - R);
  e.vel.y -= GRAV * dt; const dy = e.vel.y * dt; e.pos.y += dy; const was = e.ground; e.ground = false;
  for (const b of world.colliders) {
    if (!(e.pos.x + R > b.min.x && e.pos.x - R < b.max.x && e.pos.z + R > b.min.z && e.pos.z - R < b.max.z)) continue;
    if (e.vel.y <= 0 && e.pos.y <= b.max.y && e.pos.y >= b.max.y + dy - 0.06) { e.pos.y = b.max.y; e.vel.y = 0; e.ground = true; }
    else if (e.vel.y > 0 && e.pos.y + h > b.min.y && e.pos.y + h - dy <= b.min.y + 0.01) { e.pos.y = b.min.y - h; e.vel.y = 0; }
  }
  return !was && e.ground;
}

// ---------------------------------------------------------------- the rival (bot or another player)
function makeFoe() {
  return { s: null, pos: new V3(), vel: new V3(), target: new V3(), yaw: 0, pitch: 0, yawT: 0, pitchT: 0, speed: 0, crouch: 0, ads: 0, air: 0, hp: 100, alive: true, ground: true, cycT: 9, stepD: 0, recoil: 0 };
}
function poseFoe(dt) {
  const f = foe, s = f.s; f.cycT += dt; f.recoil = Math.max(0, f.recoil - dt * 6);
  s.root.position.copy(f.pos); s.root.rotation.y = f.yaw + Math.PI;
  s.boltT = f.cycT < 0.3 ? 1 : clamp((f.cycT - 0.3) / 0.6, 0, 1);
  Object.assign(s.state, { pitch: f.pitch, speed: f.speed, crouch: f.crouch, ads: f.ads, air: f.air, recoil: f.recoil });
  s.update(dt); s.root.updateMatrixWorld(true);
  // footsteps give away a running rival; walking is silent
  if (M.active && f.alive && f.speed > 3.2 && f.ground) { f.stepD += f.speed * dt; if (f.stepD > 2.3) { f.stepD = 0; audio.play(Math.random() < 0.5 ? 'step1' : 'step2', { at: f.pos, vol: 0.9, far: 40 }); } }
  // scope glint: a flash when a scoped rival looks your way
  let g = 0;
  if (M.active && f.alive && f.ads > 0.6) {
    const sp = s.scopePos(new V3()), to = camera.position.clone().sub(sp), d = to.length();
    const facing = dirOf(f.yaw, f.pitch).dot(to.normalize());
    g = smooth(0.9, 0.995, facing) * smooth(10, 20, d);
    if (g > 0.01) { glint.position.copy(sp).addScaledVector(to, 0.15); glint.scale.setScalar(d * 0.035 * g * (0.85 + Math.sin(performance.now() * 0.02) * 0.15)); }
  }
  glint.visible = g > 0.01;
}
function hitFoe(origin, dir, far) {
  if (!foe.alive) return null;
  foe.s.root.updateMatrixWorld(true);
  return foe.s.raycast(new THREE.Ray(origin, dir), far);
}
// the local player's hitbox, for the bot's bullets
function hitMe(o, d, far) {
  if (!P.alive) return null;
  const ray = new THREE.Ray(o, d), h = entHeight(P), out = [];
  const head = new V3(P.pos.x, P.pos.y + h - 0.14, P.pos.z), hp = ray.intersectSphere(new THREE.Sphere(head, 0.14), new V3());
  if (hp) out.push({ point: hp, zone: 'head' });
  const bp = ray.intersectBox(new THREE.Box3(new V3(P.pos.x - 0.24, P.pos.y, P.pos.z - 0.24), new V3(P.pos.x + 0.24, P.pos.y + h - 0.28, P.pos.z + 0.24)), new V3());
  if (bp) out.push({ point: bp, zone: bp.y > P.pos.y + h * 0.5 ? 'body' : 'limb' });
  for (const x of out) x.distance = x.point.distanceTo(o);
  out.sort((a, b) => a.distance - b.distance);
  return out[0] && out[0].distance < far ? out[0] : null;
}

// ---------------------------------------------------------------- bot
const DIFF = {
  easy: { react: 1.0, err: 0.05, settle: 1.7, head: 0.12, speed: 3.9, turn: 2.2, gap: [0.6, 1.2], name: 'RECRUIT' },
  normal: { react: 0.6, err: 0.03, settle: 1.1, head: 0.3, speed: 4.6, turn: 3.2, gap: [0.3, 0.7], name: 'MARKSMAN' },
  hard: { react: 0.36, err: 0.018, settle: 0.65, head: 0.5, speed: 5.3, turn: 4.6, gap: [0.12, 0.35], name: 'GHOST' },
};
class Bot {
  constructor() {
    this.points = [];
    for (let x = -ARENA.x + 2; x <= ARENA.x - 2; x += 2.5) for (let z = -ARENA.z + 2; z <= ARENA.z - 2; z += 2.5) {
      const p = new V3(x, 0, z); let ok = true;
      for (const b of world.colliders) if (b.max.y > 0.45 && p.x + R + 0.3 > b.min.x && p.x - R - 0.3 < b.max.x && p.z + R + 0.3 > b.min.z && p.z - R - 0.3 < b.max.z) { ok = false; break; }
      if (ok) this.points.push(p);
    }
  }
  reset(spawn, diff) {
    this.d = DIFF[diff]; const f = foe;
    f.pos.set(spawn.x, 0, spawn.z); f.vel.set(0, 0, 0); f.yaw = spawn.yaw; f.pitch = 0; f.hp = 100; f.alive = true; f.crouch = 0; f.ads = 0; f.speed = 0;
    this.mag = MAG; this.cyc = 0; this.reload = 0; this.side = Math.sign(spawn.x); this.goal = null; this.mode = 'advance'; this.hold = 0;
    this.seen = 0; this.know = null; this.err = new THREE.Vector2(); this.losT = 0; this.vis = null; this.stuckT = 0; this.lastPos = f.pos.clone(); this.gap = rnd(0.5, 1.2); this.unseen = 0; this.wantCrouch = false;
  }
  eye(out = new V3()) { return out.set(foe.pos.x, foe.pos.y + entHeight(foe) - 0.15, foe.pos.z); }
  reachable(a, b) {
    const o = new V3(a.x, 0.5, a.z), dir = new V3(b.x - a.x, 0, b.z - a.z), len = dir.length(); if (len < 0.01) return true; dir.normalize();
    const ray = new THREE.Ray(o, dir), box = new THREE.Box3(), hit = new V3();
    for (const c of world.colliders) {
      if (c.max.y <= 0.45 || c.min.y > 1.2) continue;
      box.copy(c).expandByScalar(R + 0.05); if (ray.intersectBox(box, hit) && hit.distanceTo(o) < len) return false;
    }
    return true;
  }
  sees(from, to) { return !blocked(world, from, to); }
  pick(peek) {
    const f = foe, eye = new V3(), aim = this.know ? new V3(this.know.x, this.know.y + 1.4, this.know.z) : new V3(-this.side * 30, 1.4, 0);
    let best = null, bestS = -1e9;
    for (let i = 0; i < 26; i++) {
      const p = this.points[(Math.random() * this.points.length) | 0], d = p.distanceTo(f.pos);
      if (d < 2 || d > 20 || p.x * this.side < -6 || !this.reachable(f.pos, p)) continue;
      const los = this.sees(eye.set(p.x, 1.55, p.z), aim);
      let s = (peek ? (los ? 10 : 0) : (los ? 0 : 10)) - Math.abs(d - 8) * 0.4 + Math.random() * 3;
      if (peek) s += Math.min(6, (aim.distanceTo(p) < 50 ? 3 : 0));
      if (s > bestS) { bestS = s; best = p; }
    }
    this.goal = best ? best.clone() : null; this.stuckT = 0;
  }
  update(dt) {
    const f = foe, d = this.d; if (!f.alive) { f.speed = 0; f.ads = damp(f.ads, 0, 6, dt); return; }
    const live = M.phase === 'live';
    this.cyc = Math.max(0, this.cyc - dt); this.gap -= dt;
    if (this.reload > 0) { this.reload -= dt; if (this.reload <= 0) this.mag = MAG; }
    // can it see you? check the head and the chest a few times a second
    this.losT -= dt;
    if (this.losT <= 0) {
      this.losT = 0.12; const e = this.eye(), h = entHeight(P);
      const head = new V3(P.pos.x, P.pos.y + h - 0.14, P.pos.z), chest = new V3(P.pos.x, P.pos.y + h * 0.7, P.pos.z);
      this.vis = !P.alive ? null : this.sees(e, head) ? (this.sees(e, chest) ? 'both' : 'head') : this.sees(e, chest) ? 'chest' : null;
    }
    if (this.vis && live) {
      if (this.seen === 0) { const a = Math.random() * 6.28, k = d.err * (1 + P.pos.distanceTo(f.pos) / 50) * (1 + P.speed / 6); this.err.set(Math.cos(a) * k, Math.sin(a) * k); this.gap = Math.max(this.gap, rnd(...d.gap)); this.aimHead = Math.random() < d.head; }
      this.seen += dt; this.unseen = 0; this.know = P.pos.clone();
    } else { this.seen = Math.max(0, this.seen - dt * 2); this.unseen += dt; }
    this.err.multiplyScalar(Math.exp(-dt * 2.3 / d.settle));
    if (P.speed > 3) this.err.addScalar(rnd(-1, 1) * d.err * 0.04);

    // aim where it last saw you
    if (this.know) {
      const h = entHeight(P), tgt = this.vis ? new V3(P.pos.x, P.pos.y + ((this.aimHead && this.vis !== 'chest') || this.vis === 'head' ? h - 0.14 : h * 0.68), P.pos.z) : new V3(this.know.x, this.know.y + 1.45, this.know.z);
      const e = this.eye(), dx = tgt.x - e.x, dy = tgt.y - e.y, dz = tgt.z - e.z;
      const wantYaw = Math.atan2(-dx, -dz), wantPitch = Math.atan2(dy, Math.hypot(dx, dz));
      const dyaw = angDiff(f.yaw, wantYaw), dp = wantPitch - f.pitch, turn = d.turn * dt;
      f.yaw += clamp(dyaw, -turn, turn); f.pitch += clamp(dp, -turn, turn);
      this.aimed = Math.abs(dyaw) < 0.012 && Math.abs(dp) < 0.012;
    } else {
      const look = this.goal ? Math.atan2(-(this.goal.x - f.pos.x), -(this.goal.z - f.pos.z)) : f.yaw;
      f.yaw += clamp(angDiff(f.yaw, look), -3 * dt, 3 * dt); f.pitch = damp(f.pitch, 0, 4, dt); this.aimed = false;
    }

    // shoot once it has settled on you
    if (live && this.vis && this.aimed && this.seen > d.react && this.gap <= 0 && this.cyc <= 0 && this.reload <= 0 && f.ads > 0.9) {
      this.fire(); this.gap = rnd(...d.gap);
      if (Math.random() < 0.45) { this.mode = 'relocate'; this.goal = null; }
    }
    if (this.mag <= 0 && this.cyc <= 0 && this.reload <= 0) { this.reload = RELOAD; audio.play('reload', { at: f.pos, vol: 0.7, far: 30 }); }

    // move between cover and firing spots
    if (!live) { f.vel.x = f.vel.z = 0; }
    else if (this.mode === 'hold') {
      this.hold -= dt; f.vel.x = damp(f.vel.x, 0, 10, dt); f.vel.z = damp(f.vel.z, 0, 10, dt);
      if (this.hold <= 0 || this.unseen > 3.5) { this.mode = this.unseen > 3.5 ? 'advance' : 'relocate'; this.goal = null; }
    } else {
      if (!this.goal) this.pick(this.mode === 'advance');
      if (this.vis && this.mode === 'advance' && this.seen > 0.15) { this.mode = 'hold'; this.hold = rnd(3, 6); this.wantCrouch = Math.random() < 0.35; }
      else if (this.goal) {
        const to = new V3(this.goal.x - f.pos.x, 0, this.goal.z - f.pos.z), dist = to.length();
        if (dist < 0.6) { if (this.mode === 'relocate') { this.mode = 'hold'; this.hold = rnd(1, 2.2); this.wantCrouch = Math.random() < 0.5; } else { this.mode = 'hold'; this.hold = rnd(2.5, 5); this.wantCrouch = Math.random() < 0.3; } }
        else {
          const sp = d.speed * (f.ads > 0.5 ? 0.6 : 1); to.normalize();
          f.vel.x = damp(f.vel.x, to.x * sp, 10, dt); f.vel.z = damp(f.vel.z, to.z * sp, 10, dt); this.wantCrouch = false;
          this.stuckT += dt; if (this.stuckT > 1) { if (f.pos.distanceTo(this.lastPos) < 0.4) this.goal = null; this.lastPos.copy(f.pos); this.stuckT = 0; }
        }
      } else { this.mode = 'hold'; this.hold = 1; }
    }
    f.crouch = damp(f.crouch, this.mode === 'hold' && this.wantCrouch && !(this.vis && this.vis === 'head') ? 1 : 0, 8, dt);
    moveEnt(f, dt);
    f.speed = Math.hypot(f.vel.x, f.vel.z); f.air = f.ground ? 0 : 1;
    f.ads = damp(f.ads, (this.know && f.speed < 3 && this.reload <= 0) ? 1 : 0, 7, dt);
  }
  fire() {
    const f = foe; this.mag--; this.cyc = CYCLE; f.cycT = 0; f.recoil = 1;
    const o = this.eye(), dir = dirOf(f.yaw + this.err.x, f.pitch + this.err.y);
    const muzzle = f.s.muzzlePos(new V3());
    shotSound(muzzle, false); flash(muzzle, false);
    setTimeout(() => audio.play('bolt', { at: f.pos, vol: 0.6, far: 25 }), 300);
    resolveShot(o, dir, muzzle, 'foe');
    this.err.multiplyScalar(0.6);
  }
}

// ---------------------------------------------------------------- shooting
// a shot from `who` ('me' or 'foe'): what it hits first, the map or a body
function resolveShot(origin, dir, muzzle, who) {
  const far = 400, w = rayWorld(world, origin, dir, far);
  const body = who === 'me' ? hitFoe(origin, dir, far) : hitMe(origin, dir, far);
  const wd = w ? w.distance : far;
  let end, kind = null;
  if (body && body.distance < wd) {
    end = body.point; kind = 'body';
    if (who === 'me') {
      M.hits++; showHit(body.zone);
      const dmg = DMG[body.zone];
      puff(end, null, 'body');
      if (M.mode === 'online') net.send({ t: 'hit', n: M.n, dmg, zone: body.zone });
      foe.hp = Math.max(0, foe.hp - dmg);
      if (foe.hp <= 0) foeDown(body.zone, true);
    } else {
      hurt(DMG[body.zone], body.zone);
    }
  } else {
    end = w ? w.point : origin.clone().addScaledVector(dir, far);
    if (w) { kind = surfaceOf(w.object); const n = w.face ? w.face.normal.clone().transformDirection(w.object.matrixWorld) : null; impactAt(end, n, kind); }
    if (who === 'foe' && P.alive) whizCheck(origin, end);
  }
  tracer(muzzle, end, who === 'me' ? 0.006 : 0.016);
  return { end, kind };
}
function whizCheck(o, e) {
  const head = camera.position, seg = new THREE.Line3(o, e), c = seg.closestPointToPoint(head, true, new V3());
  if (c.distanceTo(head) < 2.5 && c.distanceTo(o) > 6) audio.play('whiz', { at: c, vol: 1.2, rate: rnd(0.9, 1.15) });
}
function fire() {
  if (!M.active || M.phase !== 'live' || !P.alive || M.paused) return;
  if (P.cyc > 0 || P.reload > 0) return;
  if (P.mag <= 0) { audio.play('dryfire', { vol: 0.7 }); startReload(); return; }
  P.mag--; P.cyc = CYCLE; M.shots++;
  const dir = camera.getWorldDirection(new V3());
  // unscoped shots wander: a quick scope is almost true, a hip shot is a gamble
  const spread = P.ads >= 0.95 ? 0 : 0.055 * (1 - P.ads * 0.85) + 0.03 * Math.min(1, P.speed / 5) + (P.ground ? 0 : 0.06);
  if (spread) { const a = Math.random() * 6.28, r = Math.sqrt(Math.random()) * spread; const up = new V3(0, 1, 0), rt = new V3().crossVectors(dir, up).normalize(), u2 = new V3().crossVectors(rt, dir); dir.addScaledVector(rt, Math.cos(a) * r).addScaledVector(u2, Math.sin(a) * r).normalize(); }
  const origin = camera.position.clone();
  const muzzle = P.ads > 0.85 ? origin.clone().addScaledVector(dir, 1.1).add(new V3(0, -0.08, 0)) : me.muzzlePos(new V3());
  audio.play('shot', { vol: 0.95, rate: rnd(0.97, 1.03) });
  flash(me.muzzlePos(new V3()), true);
  const r = resolveShot(origin, dir, muzzle, 'me');
  if (M.mode === 'online') net.send({ t: 'shot', o: muzzle.toArray().map(v => +v.toFixed(2)), e: r.end.toArray().map(v => +v.toFixed(2)), k: r.kind });
  P.kick = 0.07; me.state.recoil = 1;
  setTimeout(() => audio.play('bolt', { vol: 0.75 }), 300);
  setTimeout(() => audio.play('shell', { vol: 0.35, rate: rnd(0.9, 1.1) }), 720);
}
function startReload() {
  if (P.reload > 0 || P.mag >= MAG || !P.alive) return;
  P.reload = RELOAD; audio.play('reload', { vol: 0.8 });
}
function hurt(dmg, zone) {
  if (!P.alive || M.phase !== 'live') return;
  P.hp = Math.max(0, P.hp - dmg); P.hurtT = 0;
  audio.play(zone === 'head' ? 'headshot' : 'bodyhit', { vol: 0.9 });
  if (P.hp <= 0) meDown(zone);
}
function meDown(zone) {
  P.alive = false; P.deadT = 0; P.ads = 0; P.adsHeld = false;
  feed(`${M.opName} got you${zone === 'head' ? ' · HEADSHOT' : ''}`, '#ff8a6a');
  center('ELIMINATED', zone === 'head' ? 'Headshot' : '', 2500);
  audio.play('lose', { vol: 0.5 });
  if (M.mode === 'online') net.send({ t: 'dead', n: M.n, zone });
  if (isAuthority()) roundEnd(1 - M.me, zone);
}
function foeDown(zone, byMe) {
  if (!foe.alive) return;
  foe.alive = false; foe.hp = 0;
  const away = new V3(foe.pos.x - P.pos.x, 0, foe.pos.z - P.pos.z).normalize(), fwd = dirOf(foe.yaw, 0);
  foe.s.die(fwd.dot(away) > 0 ? -1 : 1);
  if (byMe) {
    M.kills++; stats.kills++; if (zone === 'head') { M.heads++; stats.heads++; }
    feed(`You got ${M.opName}${zone === 'head' ? ' · HEADSHOT' : ''}`, '#8fd3ff');
    if (M.mode === 'bot') roundEnd(M.me, zone);
  }
}
function showHit(zone) {
  const h = $('hit'); h.classList.toggle('kill', zone === 'head' || foe.hp <= DMG[zone]); h.style.transition = 'none'; h.style.opacity = 1;
  requestAnimationFrame(() => { h.style.transition = 'opacity .35s'; h.style.opacity = 0; });
  audio.play(zone === 'head' ? 'headshot' : 'hitmarker', { vol: zone === 'head' ? 1 : 0.8 });
}

// ---------------------------------------------------------------- rounds
// The host (or this page, against the bot) runs rounds; the other page follows its messages.
function spawnIndex(n) { return M.me ^ ((n - 1) & 1); }
function startRound(m) {
  M.n = m.n; M.score = m.s.slice(); M.liveAt = m.at; M.endAt = m.at + ROUND_MS; M.phase = 'countdown'; M.beep = 9;
  const mine = SPAWNS[spawnIndex(M.n)], theirs = SPAWNS[1 - spawnIndex(M.n)];
  Object.assign(P, { hp: 100, alive: true, mag: MAG, cyc: 0, reload: 0, breath: 1, tired: false, ads: 0, crouch: 0, crouchOn: false, deadT: 0, hurtT: 9, kick: 0 });
  P.pos.set(mine.x, 0, mine.z); P.vel.set(0, 0, 0); P.yaw = mine.yaw; P.pitch = 0;
  foe.s.revive(); Object.assign(foe, { hp: 100, alive: true, ads: 0, crouch: 0, speed: 0, cycT: 9 });
  foe.pos.set(theirs.x, 0, theirs.z); foe.target.copy(foe.pos); foe.yaw = foe.yawT = theirs.yaw; foe.pitch = foe.pitchT = 0;
  if (M.mode === 'bot') bot.reset(theirs, settings.diff);
  center(`ROUND ${M.n}`, M.score[M.me] === WIN - 1 && M.score[1 - M.me] === WIN - 1 ? 'Match point for both' : M.score[M.me] === WIN - 1 ? 'Match point' : '', 1600);
  showScreen(null); $('hud').hidden = false; M.active = true;
  if (!document.pointerLockElement && !M.paused) lockPointer();
}
function sendRound(n, at) { const m = { t: 'round', n, s: M.score.slice(), at }; if (M.mode === 'online') net.send(m); startRound(m); }
function roundEnd(winner, zone) {
  if (M.phase !== 'live') return;
  if (winner != null) M.score[winner]++;
  const m = { t: 'end', w: winner, s: M.score.slice(), zone, n: M.n, id: M.id };
  if (M.mode === 'online') net.send(m);
  onEnd(m);
  const id = M.id;
  setTimeout(() => {
    if (id !== M.id || !M.active) return;
    if (Math.max(...M.score) >= WIN) { const o = { t: 'over', s: M.score.slice() }; if (M.mode === 'online') net.send(o); onOver(o); }
    else sendRound(M.n + 1, clock() + COUNT_MS);
  }, END_MS);
}
function onEnd(m) {
  M.phase = 'end'; M.score = m.s.slice();
  if (m.w == null) { center('DRAW', 'Time ran out', 2500); return; }
  const won = m.w === M.me;
  if (won && foe.alive) foeDown(m.zone, false);
  if (!won && P.alive) { P.alive = false; P.deadT = 0; }
  center(won ? 'ROUND WON' : 'ROUND LOST', `${M.score[M.me]} – ${M.score[1 - M.me]}`, 2600);
  if (won) audio.play('win', { vol: 0.45 });
}
function onOver(m) {
  M.phase = 'over'; M.score = m.s.slice(); M.rematch = { me: false, op: false };
  const won = M.score[M.me] > M.score[1 - M.me];
  if (M.mode === 'bot') { if (won) stats.botWins++; else stats.botLosses++; } else { if (won) stats.wins++; else stats.losses++; }
  store.set('longshot.stats', stats);
  const unlock = [];
  if (won) unlock.push('first-win');
  if (M.heads >= 3) unlock.push('headhunter');
  if (won && M.score[1 - M.me] === 0) unlock.push('flawless');
  if (won && M.mode === 'bot' && settings.diff === 'hard') unlock.push('ghost');
  tellLauncherScore('wins', stats.wins + stats.botWins, unlock);
  $('over-title').textContent = won ? 'VICTORY' : 'DEFEAT';
  $('over-title').style.color = won ? 'var(--a)' : '#ff8a6a';
  const acc = M.shots ? Math.round(M.hits / M.shots * 100) : 0;
  $('over-stats').textContent = `${M.score[M.me]} – ${M.score[1 - M.me]} against ${M.opName} · ${M.kills} kills · ${M.heads} headshots · ${acc}% accuracy`;
  $('over-wait').hidden = true; $('rematch').disabled = false;
  audio.play(won ? 'win' : 'lose', { vol: 0.7 });
  setTimeout(() => { if (M.phase === 'over') { unlockPointer(); P.adsHeld = false; P.ads = 0; $('hud').hidden = true; showScreen('over'); } }, 1800);
}
function resetMatchStats() { M.heads = M.shots = M.hits = M.kills = 0; M.score = [0, 0]; M.id++; }
function startBot() {
  M.mode = 'bot'; M.me = 0; M.opName = 'BOT ' + DIFF[settings.diff].name; resetMatchStats();
  foe.s.mesh.material.color.set(0xffffff);
  $('me-name').textContent = 'YOU'; $('op-name').textContent = M.opName;
  startAmbience(); sendRound(1, clock() + COUNT_MS);
}
function hostStartMatch() {
  resetMatchStats(); try { net.room.setListed?.(false); } catch { /* fine */ }
  sendRound(1, clock() + COUNT_MS + 1000);
}
function stopMatch(toTitle = true) {
  M.active = false; M.phase = 'idle'; M.id++; M.paused = false;
  $('hud').hidden = true; glint.visible = false; unlockPointer();
  if (M.mode === 'online') net.leave();
  M.mode = null;
  if (toTitle) { showScreen('title'); placeShowcase(); }
}
function updateMatch() {
  const t = clock();
  if (M.phase === 'countdown') {
    const left = Math.ceil((M.liveAt - t) / 1000);
    if (left !== M.beep && left > 0 && left <= 3) { M.beep = left; audio.play('beep', { vol: 0.6 }); center(String(left), `Round ${M.n}`, 900); }
    if (t >= M.liveAt) { M.phase = 'live'; audio.play('beep_go', { vol: 0.6 }); center('GO', '', 700); }
  }
  if (M.phase === 'live' && isAuthority() && t >= M.endAt) {
    const mine = P.alive ? P.hp : 0, theirs = foe.alive ? foe.hp : 0;
    roundEnd(mine > theirs ? M.me : theirs > mine ? 1 - M.me : null, null);
  }
}

// ---------------------------------------------------------------- online
function onlineError(e) {
  const c = e && e.code;
  return { room_not_found: 'No duel with that code.', room_full: 'That duel is already full.', room_needs_update: 'Reload to get the newest version, then join again.', bad_code: 'That code doesn\'t look right.', no_patch: 'Online duels need Patch.' }[c] || 'Couldn\'t connect. Try again.';
}
// keep saying hi until the duel starts: a message through the relays can get lost
function sayHi() { clearInterval(sayHi.t); net.send({ t: 'hi', name: myName() }); sayHi.t = setInterval(() => { if (M.active || M.mode !== 'online' || !net.room) clearInterval(sayHi.t); else net.send({ t: 'hi', name: myName() }); }, 2500); }
async function goOnline(how, title) {
  if (!net.available) { toast('Online duels need a newer browser. Practice vs the bot works here.'); return; }
  net.setName(myName());
  audio.resume(); showScreen('lobby'); $('lobby-title').textContent = title; $('lobby-code').textContent = '······';
  $('lobby-status').textContent = how === 'quick' ? 'Looking for a rival… (up to 10 seconds)' : 'Connecting…';
  try {
    const room = how === 'create' ? await net.create() : how === 'quick' ? await net.quick() : await net.join(how);
    M.mode = 'online'; M.me = room.isHost ? 0 : 1; resetMatchStats();
    $('lobby-code').textContent = room.code;
    const other = net.other;
    if (other) { M.opName = (other.name || 'RIVAL').toUpperCase(); $('lobby-status').textContent = `${other.name || 'Rival'} is here. Starting…`; sayHi(); }
    else $('lobby-status').textContent = how === 'quick' ? 'Waiting for someone to join… Share the code to bring a friend.' : 'Waiting for your friend to join…';
    startAmbience();
  } catch (e) { showScreen('title'); toast(onlineError(e)); }
}
net.on('join', p => { if (M.mode !== 'online') return; M.opName = (p.name || 'RIVAL').toUpperCase(); $('lobby-status').textContent = `${p.name || 'Rival'} joined. Starting…`; });
net.on('leave', () => {
  if (M.mode !== 'online') return;
  if (M.active || M.phase === 'over') { toast(`${M.opName} left the duel.`); stopMatch(); }
  else $('lobby-status').textContent = 'Waiting for your friend to join…';
});
net.on('close', e => { if (M.mode === 'online' && e && e.code !== 'left') { toast(e.code === 'lost' ? 'Connection lost.' : 'The duel closed.'); stopMatch(); } });
net.on('message', m => {
  if (!m || M.mode !== 'online') return;
  switch (m.t) {
    case 'hi':
      M.opName = (m.name || 'RIVAL').toUpperCase(); $('op-name').textContent = M.opName; $('me-name').textContent = myName().toUpperCase();
      if (!m.r) net.send({ t: 'hi', name: myName(), r: 1 });
      if (net.room.isHost && !M.active) hostStartMatch();
      break;
    case 's':
      foe.target.fromArray(m.p); foe.yawT = m.y; foe.pitchT = m.pi; foe.speed = m.sp; foe.crouch = m.cr; foe.ads = m.ads; foe.air = m.air; foe.ground = !m.air;
      if (foe.alive) foe.hp = m.hp;
      break;
    case 'shot': {
      const o = new V3().fromArray(m.o), e = new V3().fromArray(m.e), muzzle = foe.s.muzzlePos(new V3());
      foe.cycT = 0; foe.recoil = 1;
      shotSound(muzzle, false); flash(muzzle, false); tracer(muzzle, e, 0.016);
      if (m.k && m.k !== 'body') impactAt(e, null, m.k);
      if (m.k !== 'body') whizCheck(o, e);
      setTimeout(() => audio.play('bolt', { at: foe.pos, vol: 0.6, far: 25 }), 300);
      break;
    }
    case 'hit': if (m.n === M.n) hurt(m.dmg, m.zone); break;
    case 'dead':
      if (m.n !== M.n) break;
      if (foe.alive) foeDown(m.zone, false);
      if (net.room.isHost) roundEnd(M.me, m.zone);
      break;
    case 'end': onEnd(m); break;
    case 'round': if (m.n === 1) resetMatchStats(); startRound(m); break;
    case 'over': onOver(m); break;
    case 'rematch':
      M.rematch.op = true;
      if (M.phase === 'over') $('over-wait').hidden = false, $('over-wait').textContent = `${M.opName} wants a rematch.`;
      if (net.room.isHost && M.rematch.me) hostStartMatch();
      break;
  }
});
function sendState() {
  if (M.mode !== 'online' || !net.room) return;
  net.sendState({ t: 's', p: [+P.pos.x.toFixed(2), +P.pos.y.toFixed(2), +P.pos.z.toFixed(2)], y: +P.yaw.toFixed(3), pi: +P.pitch.toFixed(3), sp: +P.speed.toFixed(1), cr: +P.crouch.toFixed(2), ads: +P.ads.toFixed(2), air: P.ground ? 0 : 1, hp: P.hp });
}
function updateRemote(dt) {
  const f = foe;
  if (f.pos.distanceTo(f.target) > 4) f.pos.copy(f.target); else f.pos.lerp(f.target, 1 - Math.exp(-dt * 14));
  f.yaw += angDiff(f.yaw, f.yawT) * (1 - Math.exp(-dt * 16)); f.pitch = damp(f.pitch, f.pitchT, 16, dt);
}

// ---------------------------------------------------------------- the player
function updatePlayer(dt) {
  const live = M.phase === 'live' && P.alive && !M.paused;
  P.cyc = Math.max(0, P.cyc - dt); P.kick = damp(P.kick, 0, 9, dt); P.hurtT += dt;
  if (P.reload > 0) { P.reload -= dt; if (P.reload <= 0) { P.reload = 0; P.mag = MAG; } }
  if (P.mag <= 0 && P.cyc <= 0 && P.reload <= 0 && P.alive) startReload();
  me.state.recoil = Math.max(0, me.state.recoil - dt * 5);
  if (!P.alive) { P.deadT += dt; P.vel.x = damp(P.vel.x, 0, 6, dt); P.vel.z = damp(P.vel.z, 0, 6, dt); moveEnt(P, dt); return; }

  // input → a wished-for velocity
  let mx = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0) + pad.move.x, mz = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0) - pad.move.y;
  const ml = Math.hypot(mx, mz); if (ml > 1) { mx /= ml; mz /= ml; }
  if (!live) mx = mz = 0;
  const sprintKey = keys.ShiftLeft || keys.ShiftRight || pad.sprint;
  const sprint = sprintKey && mz > 0.5 && P.ads < 0.3 && P.crouch < 0.5 && P.reload <= 0;
  const adsWant = (P.adsHeld || pad.ads) && P.reload <= 0 && !sprint && M.phase !== 'end';
  P.ads = clamp(P.ads + (adsWant ? dt / 0.2 : -dt / 0.16), 0, 1);
  P.crouch = damp(P.crouch, (P.crouchOn || keys.ControlLeft) && !sprint ? 1 : 0, 10, dt);
  const speed = sprint ? 6.9 : P.ads > 0.5 ? 2.6 : P.crouch > 0.5 ? 2.3 : 4.9;
  const fwd = new V3(-Math.sin(P.yaw), 0, -Math.cos(P.yaw)), right = new V3(Math.cos(P.yaw), 0, -Math.sin(P.yaw));
  const wish = fwd.multiplyScalar(mz).addScaledVector(right, mx).multiplyScalar(speed);
  const k = P.ground ? 12 : 2;
  P.vel.x = damp(P.vel.x, wish.x, k, dt); P.vel.z = damp(P.vel.z, wish.z, k, dt);
  if (live && (keys.Space || pad.jump) && P.ground && P.crouch < 0.4) { P.vel.y = JUMP; P.ground = false; }
  pad.jump = false;
  const air = P.vel.y;
  if (moveEnt(P, dt) && air < -6) audio.play('land', { vol: 0.6 });
  P.speed = Math.hypot(P.vel.x, P.vel.z);
  if (P.ground && P.speed > 3) { P.stepD += P.speed * dt; if (P.stepD > 2.2) { P.stepD = 0; audio.play(Math.random() < 0.5 ? 'step1' : 'step2', { vol: 0.35, rate: rnd(0.92, 1.08) }); } }

  // breath: Shift while scoped steadies the rifle for a few seconds
  const holding = sprintKey && P.ads > 0.9 && !P.tired;
  P.breath = clamp(P.breath + (holding ? -dt / 4 : dt / 5), 0, 1);
  if (P.breath <= 0) P.tired = true; if (P.tired && P.breath > 0.35) P.tired = false;
  P.holding = holding; P.swayT += dt * (P.tired ? 1.6 : 1);
}

// camera: from the eyes of the first-person body, which turns about the chest with the aim
const _e = new V3(), _q = new THREE.Quaternion(), X = new V3(1, 0, 0);
function hipFovV() { return THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(settings.fov) / 2) / camera.aspect)); }
function updateCamera(dt) {
  const ads = P.ads, zoom = smooth(0.55, 1, ads);
  camera.fov = lerp(hipFovV() * (1 - ads * 0.12), 10, zoom); camera.updateProjectionMatrix();
  me.root.position.copy(P.pos); me.root.rotation.y = P.yaw + Math.PI;
  // the body's own pose: the rifle drops when sprinting or reloading
  const sprintDip = P.speed > 5.5 && ads < 0.3 ? 0.55 : 0, reloadDip = P.reload > 0 ? Math.sin(Math.min(1, (RELOAD - P.reload) / RELOAD) * Math.PI) * 0.75 : 0;
  const bob = P.ground ? Math.sin(me.phase * 1) * 0.02 * Math.min(1, P.speed / 5) * (1 - ads) : 0;
  me.state.dip = damp(me.state.dip || 0, sprintDip + reloadDip, 8, dt);
  Object.assign(me.state, { pitch: P.pitch - me.state.dip + bob, speed: P.speed, crouch: P.crouch, ads, air: P.ground ? 0 : 1 });
  me.boltT = P.cyc > 0 ? clamp((CYCLE - P.cyc - 0.3) / 0.6, 0, 1) : 1;
  me.update(dt); me.root.updateMatrixWorld(true);
  // eye position
  _e.lerpVectors(EYE_HIP, EYE_ADS, smooth(0, 1, ads)); _e.y -= P.crouch * 0.42;
  const pivot = new V3(0, PIVOT_Y - P.crouch * 0.42, 0);
  _q.setFromAxisAngle(X, -P.pitch); _e.sub(pivot).applyQuaternion(_q).add(pivot);
  camera.position.copy(me.root.localToWorld(_e.clone()));
  camera.position.y += Math.abs(Math.sin(me.phase)) * 0.03 * Math.min(1, P.speed / 6) * (1 - ads);
  // sway while scoped: a slow figure eight; holding your breath nearly stops it
  let sx = 0, sy = 0;
  if (ads > 0.5) {
    const amp = (P.holding ? 0.0007 : P.tired ? 0.007 : 0.0035) * (P.crouch > 0.5 ? 0.6 : 1) * (1 + P.speed * 0.4);
    sx = (Math.sin(P.swayT * 0.9) + Math.sin(P.swayT * 2.3) * 0.3) * amp; sy = (Math.sin(P.swayT * 1.7) * 0.6 + Math.cos(P.swayT * 0.7) * 0.4) * amp;
  }
  camera.rotation.set(P.pitch + P.kick + sy, P.yaw + sx, 0);
  if (!P.alive) { // fall to the ground and look at who did it
    const t = smooth(0, 0.9, P.deadT);
    camera.position.y = lerp(camera.position.y, P.pos.y + 0.35, t); camera.rotation.z = t * 0.35;
  }
  const fw = camera.getWorldDirection(new V3());
  clipPlane.setFromNormalAndCoplanarPoint(fw, camera.position.clone().addScaledVector(fw, lerp(tune.clip, 0.1, ads)));
  audio.setListener(camera.position, fw);
}

// ---------------------------------------------------------------- HUD
const hud = { hp: -1, mag: -1, cyc: -1, score: '', timer: '' };
function updateHUD() {
  if (!M.active) return;
  if (P.hp !== hud.hp) { hud.hp = P.hp; $('hp-n').textContent = P.hp; $('hp-bar').style.width = P.hp + '%'; $('hp-bar').style.background = P.hp > 50 ? '' : 'linear-gradient(90deg,#ff5a3d,#ffb547)'; }
  const magKey = P.mag + '|' + (P.reload > 0) + '|' + (P.cyc > 0);
  if (magKey !== hud.mag) {
    hud.mag = magKey; $('rounds').innerHTML = Array.from({ length: MAG }, (_, i) => `<i class="${i < P.mag ? '' : 'spent'}"></i>`).join('');
    $('ammo-hint').textContent = P.reload > 0 ? 'RELOADING…' : P.cyc > 0 ? 'CHAMBERING' : P.mag === 0 ? 'R RELOAD' : 'READY';
  }
  const sc = M.score[M.me] + '|' + M.score[1 - M.me]; if (sc !== hud.score) { hud.score = sc; $('s-me').textContent = M.score[M.me]; $('s-op').textContent = M.score[1 - M.me]; $('round').textContent = 'ROUND ' + M.n; }
  const left = M.phase === 'live' ? Math.max(0, M.endAt - clock()) : M.phase === 'countdown' ? ROUND_MS : 0;
  const tt = `${Math.floor(left / 60000)}:${String(Math.floor(left / 1000) % 60).padStart(2, '0')}`; if (tt !== hud.timer) { hud.timer = tt; $('timer').textContent = tt; $('timer').style.color = left < 15000 && M.phase === 'live' ? '#ff8a6a' : ''; }
  const scoped = P.ads > 0.85 && P.alive;
  $('scope').classList.toggle('on', scoped);
  $('breath').style.visibility = scoped ? 'visible' : 'hidden'; $('breath').firstElementChild.style.width = (P.breath * 100) + '%';
  $('cross').style.display = scoped || !P.alive ? 'none' : '';
  const spread = 0.055 * (1 - P.ads * 0.85) + 0.03 * Math.min(1, P.speed / 5) + (P.ground ? 0 : 0.06);
  const px = Math.tan(spread) / Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * innerHeight / 2 * 2;
  const sp = $('spread'); sp.style.display = scoped || !P.alive || P.ads > 0.5 ? 'none' : ''; sp.style.width = sp.style.height = px.toFixed(0) + 'px';
  $('dmg').style.opacity = P.alive ? clamp(1 - P.hurtT / 0.8, 0, 1) * 0.9 + (P.hp < 50 ? 0.25 : 0) : 0.8;
}
let centerTimer = 0;
function center(big, small = '', ms = 1500) {
  $('c-big').textContent = big; $('c-small').textContent = small; $('center').style.opacity = 1;
  clearTimeout(centerTimer); centerTimer = setTimeout(() => { $('center').style.opacity = 0; }, ms);
}
$('center').style.transition = 'opacity .3s';
function feed(text, color) { const d = document.createElement('div'); d.className = 'pill'; d.textContent = text; d.style.color = color; $('feed').prepend(d); setTimeout(() => d.remove(), 5200); }
let toastTimer = 0;
function toast(t) { const el = $('toast'); el.textContent = t; el.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, 3800); }

// ---------------------------------------------------------------- screens
const SCREENS = ['title', 'lobby', 'settings', 'credits', 'pause', 'over'];
let current = 'title', backTo = 'title';
function showScreen(id) {
  for (const s of SCREENS) $(s).hidden = s !== id; current = id;
  const first = id && $(id).querySelector('.btn.main, .btn'); if (first && pad.active) first.focus();
}
function lockPointer() { try { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch { /* not allowed here */ } }
function unlockPointer() { try { if (document.pointerLockElement) document.exitPointerLock(); } catch { /* fine */ } }
function pause(on) {
  if (!M.active) return;
  M.paused = on && M.mode === 'bot'; P.adsHeld = false;
  $('pause-note').textContent = M.mode === 'online' ? 'The duel goes on while this is open.' : '';
  if (on) { showScreen('pause'); } else { showScreen(null); lockPointer(); }
}
document.addEventListener('pointerlockchange', () => {
  if (!document.pointerLockElement && M.active && M.phase !== 'over' && current === null) pause(true);
});
function startAmbience() { audio.resume(); if (!startAmbience.src) startAmbience.src = audio.play('wind', { vol: 0.22, loop: true }); }

document.addEventListener('click', e => {
  const b = e.target.closest('[data-go]'); if (!b) return;
  audio.resume(); audio.play('click', { vol: 0.5 });
  const go = b.dataset.go;
  if (go === 'bot') { $('title').hidden = true; startBot(); }
  else if (go === 'friend') goOnline('create', 'Duel a friend');
  else if (go === 'quick') goOnline('quick', 'Quick match');
  else if (go === 'join') { const c = $('code').value.trim().toUpperCase(); if (c.length < 4) { toast('Type the room code first.'); $('code').focus(); } else goOnline(c, 'Joining ' + c); }
  else if (go === 'settings') { backTo = current; showScreen('settings'); }
  else if (go === 'credits') { backTo = current; showScreen('credits'); loadCredits(); }
});
for (const b of document.querySelectorAll('#diff button')) b.onclick = () => { settings.diff = b.dataset.d; saveSettings(); syncDiff(); };
function syncDiff() { for (const b of document.querySelectorAll('#diff button')) b.classList.toggle('on', b.dataset.d === settings.diff); $('diff-label').textContent = settings.diff[0].toUpperCase() + settings.diff.slice(1); }
$('settings-back').onclick = () => showScreen(backTo);
$('credits-back').onclick = () => showScreen(backTo);
$('resume').onclick = () => pause(false);
$('quit').onclick = () => stopMatch();
$('lobby-leave').onclick = () => { net.leave(); M.mode = null; showScreen('title'); };
$('invite').onclick = async () => { const r = await net.invite(); if (r && r.copied) toast('Invite link copied. Send it to your friend.'); else if (r && r.link) $('lobby-status').textContent = r.link; else toast('Share the code: ' + (net.room ? net.room.code : '')); };
$('over-menu').onclick = () => stopMatch();
$('rematch').onclick = () => {
  if (M.mode === 'bot') { showScreen(null); startBot(); return; }
  M.rematch.me = true; $('rematch').disabled = true; $('over-wait').hidden = false; $('over-wait').textContent = `Waiting for ${M.opName}…`;
  net.send({ t: 'rematch' });
  if (net.room && net.room.isHost && M.rematch.op) hostStartMatch();
};
$('code').addEventListener('keydown', e => { if (e.key === 'Enter') document.querySelector('[data-go=join]').click(); e.stopPropagation(); });
let creditsLoaded = false;
async function loadCredits() { if (creditsLoaded) return; try { $('credits-text').textContent = await (await fetch('assets/CREDITS.md')).text(); creditsLoaded = true; } catch { $('credits-text').textContent = 'Credits are in assets/CREDITS.md.'; } }
function saveSettings() { store.set('longshot.settings', settings); }
const SETS = [['s-sens', 'sens', v => v.toFixed(2)], ['s-zsens', 'zsens', v => v.toFixed(2)], ['s-fov', 'fov', v => v + '°'], ['s-vol', 'vol', v => Math.round(v * 100) + '%']];
for (const [id, key, fmt] of SETS) {
  const el = $(id), out = el.nextElementSibling; el.value = settings[key]; out.textContent = fmt(+settings[key]);
  el.oninput = () => { settings[key] = +el.value; out.textContent = fmt(+el.value); if (key === 'vol') audio.setVolume(settings.vol); saveSettings(); };
}
$('s-inv').checked = settings.inv; $('s-inv').onchange = () => { settings.inv = $('s-inv').checked; saveSettings(); };
function showRecord() {
  const t = [];
  if (stats.wins + stats.losses) t.push(`Online: ${stats.wins}W ${stats.losses}L`);
  if (stats.botWins + stats.botLosses) t.push(`vs bots: ${stats.botWins}W ${stats.botLosses}L`);
  if (stats.heads) t.push(`${stats.heads} headshots`);
  $('record').textContent = t.join(' · ');
}

// ---------------------------------------------------------------- input
addEventListener('keydown', e => {
  if (e.target && e.target.tagName === 'INPUT') return;
  keys[e.code] = true;
  if (!M.active || M.paused) return;
  if (e.code === 'KeyC') P.crouchOn = !P.crouchOn;
  if (e.code === 'KeyR') startReload();
  if (e.code === 'KeyP' || (e.code === 'Escape' && current === null)) pause(current !== 'pause');
  if (e.code === 'Space') e.preventDefault();
});
addEventListener('keyup', e => { keys[e.code] = false; });
addEventListener('blur', () => { for (const k in keys) keys[k] = false; P.adsHeld = false; });
canvas.addEventListener('mousedown', e => {
  audio.resume();
  if (!M.active) return;
  if (!document.pointerLockElement) { lockPointer(); return; }
  if (e.button === 0) fire(); if (e.button === 2) P.adsHeld = true;
});
addEventListener('mouseup', e => { if (e.button === 2) P.adsHeld = false; });
addEventListener('contextmenu', e => e.preventDefault());
addEventListener('mousemove', e => {
  if (!M.active || !document.pointerLockElement || !P.alive || M.paused) return;
  const k = 0.0022 * settings.sens * (P.ads > 0.6 ? settings.zsens * camera.fov / hipFovV() : 1);
  P.yaw -= clamp(e.movementX, -300, 300) * k; P.pitch = clamp(P.pitch - clamp(e.movementY, -300, 300) * k * (settings.inv ? -1 : 1), -1.35, 1.35);
});

// controllers: the standard layout
const pad = { active: false, prev: [], move: new THREE.Vector2(), look: new THREE.Vector2(), ads: false, sprint: false, jump: false, navT: 0 };
function pollPad(dt) {
  let gp = null; const all = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const g of all) if (g && g.connected && g.mapping === 'standard') { gp = g; break; }
  if (!gp) { pad.move.set(0, 0); pad.look.set(0, 0); pad.ads = pad.sprint = false; return; }
  const b = i => !!(gp.buttons[i] && gp.buttons[i].pressed), v = i => (gp.buttons[i] ? gp.buttons[i].value : 0);
  const now = gp.buttons.map((x, i) => (i === 6 || i === 7 ? x.value > 0.5 : x.pressed));
  const hit = i => now[i] && !pad.prev[i];
  const dz = x => (Math.abs(x) < 0.15 ? 0 : (x - Math.sign(x) * 0.15) / 0.85);
  if (now.some(Boolean)) pad.active = true;
  pad.move.set(dz(gp.axes[0] || 0), dz(gp.axes[1] || 0)); pad.look.set(dz(gp.axes[2] || 0), dz(gp.axes[3] || 0));
  const playing = M.active && current === null;
  if (playing) {
    pad.ads = v(6) > 0.35; pad.sprint = b(10) || b(4);
    if (hit(7)) fire(); if (hit(0)) pad.jump = true; if (hit(1)) P.crouchOn = !P.crouchOn; if (hit(2)) startReload(); if (hit(9)) pause(true);
    if (P.alive && !M.paused) {
      const k = 2.8 * settings.sens * dt * (P.ads > 0.6 ? settings.zsens * camera.fov / hipFovV() : 1), lx = pad.look.x, ly = pad.look.y;
      P.yaw -= lx * Math.abs(lx) * k; P.pitch = clamp(P.pitch - ly * Math.abs(ly) * k * (settings.inv ? -1 : 1), -1.35, 1.35);
    }
  } else {
    pad.ads = pad.sprint = false;
    pad.navT -= dt; const vert = pad.move.y;
    const step = hit(12) || (vert < -0.5 && pad.navT <= 0) ? -1 : hit(13) || (vert > 0.5 && pad.navT <= 0) ? 1 : 0;
    if (step) { pad.navT = 0.22; focusStep(step); }
    if (hit(0) && document.activeElement && document.activeElement.click) document.activeElement.click();
    if (hit(1) || (hit(9) && current === 'pause')) { if (current === 'pause') pause(false); else if (current === 'settings' || current === 'credits') showScreen(backTo); }
    if (hit(14) || hit(15)) { const order = ['easy', 'normal', 'hard'], i = order.indexOf(settings.diff); settings.diff = order[clamp(i + (hit(15) ? 1 : -1), 0, 2)]; saveSettings(); syncDiff(); }
  }
  pad.prev = now;
}
function focusStep(d) {
  if (!current) return;
  const list = [...$(current).querySelectorAll('button:not([disabled]), input')].filter(el => el.offsetParent !== null);
  if (!list.length) return; const i = list.indexOf(document.activeElement);
  list[(i + d + list.length) % list.length].focus();
}

// ---------------------------------------------------------------- title backdrop
const SHOW = { pos: new V3(-36.1, 0, 1.4), yaw: -Math.PI / 2 };
function placeShowcase() {
  foe.s.revive(); Object.assign(foe, { alive: true, hp: 100, ads: 1, crouch: 1, speed: 0, pitch: 0.02, cycT: 9 });
  foe.pos.copy(SHOW.pos); foe.yaw = SHOW.yaw; glint.visible = false; showRecord();
}
let showT = 0;
function titleCamera(dt) {
  showT += dt;
  // over the shoulder of a soldier kneeling at the spawn wall, looking out over the yard
  const a = Math.PI - 0.75 + Math.sin(showT * 0.12) * 0.4, c = SHOW.pos.clone().add(new V3(0, 0.95, 0));
  camera.position.set(c.x + Math.cos(a) * 2.3, c.y + 0.55 + Math.sin(showT * 0.2) * 0.06, c.z + Math.sin(a) * 2.3);
  camera.fov = 48; camera.updateProjectionMatrix(); camera.rotation.set(0, 0, 0); camera.lookAt(c.x + 1.2, c.y + 0.15, c.z - 1.7);
  audio.setListener(camera.position, camera.getWorldDirection(new V3()));
}

// ---------------------------------------------------------------- loop
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  pollPad(dt);
  if (M.active) {
    if (!M.paused) {
      updateMatch(); updatePlayer(dt);
      if (M.mode === 'bot') bot.update(dt); else updateRemote(dt);
      sendState();
    }
    poseFoe(M.paused ? 0 : dt); updateCamera(M.paused ? 0 : dt);
  } else { poseFoe(dt); titleCamera(dt); }
  updateFX(dt); updateHUD();
  const fpOn = M.active && P.alive && P.ads < 0.85;
  me.root.visible = fpOn;
  renderer.clear(); renderer.render(scene, camera);
  if (fpOn) { renderer.clearDepth(); camera.near = 0.01; camera.updateProjectionMatrix(); renderer.render(vmScene, camera); camera.near = 0.05; camera.updateProjectionMatrix(); }
}

// ---------------------------------------------------------------- start
async function start() {
  const bar = $('load-bar'), txt = $('load-text'); const prog = f => { bar.style.width = Math.round(f * 100) + '%'; };
  const L = new GLTFLoader();
  const models = Promise.all([L.loadAsync('assets/soldier_rigged.glb'), L.loadAsync('assets/bolt_action_rifle_7_62.glb')]);
  const sounds = audio.init().catch(() => {});
  world = await buildWorld(scene, renderer, quality, prog);
  txt.textContent = 'Loading the soldiers…';
  const [sg, rg] = await models; prog(0.9);
  me = new Soldier(sg, rg.scene, { fp: true }); me.mesh.material.clippingPlanes = [clipPlane]; me.mesh.castShadow = false; vmScene.add(me.root);
  vmScene.environment = scene.environment; vmScene.environmentIntensity = scene.environmentIntensity;
  const vmSun = new THREE.DirectionalLight(0xfff1dc, world.sun.intensity * 0.9); vmSun.position.copy(world.sun.position).sub(world.sun.target.position).normalize();
  vmScene.add(vmSun, new THREE.HemisphereLight(0xdfe8ff, 0x8a6f52, 0.35));
  foe = makeFoe(); foe.s = new Soldier(sg, rg.scene); scene.add(foe.s.root);
  bot = new Bot();
  placeShowcase(); poseFoe(0);
  renderer.compile(scene, camera); await sounds; prog(1);
  audio.setVolume(settings.vol); syncDiff();
  $('loading').hidden = true;
  if (!net.available) { $('online-note').hidden = false; }
  const code = await net.launchRoom();
  if (code) goOnline(code, 'Joining ' + code); else showScreen('title');
  requestAnimationFrame(frame);
}
start().catch(e => { console.error(e); $('load-text').textContent = 'Couldn\'t load the game. Reload to try again.'; });
// for tests
window.__ls = { net, P, M, foe: () => foe, bot: () => bot, fire, camera, EYE_HIP, EYE_ADS, tune, me: () => me };
