// The wanted level (0–5 stars) and the PSP who come for you: crimes raise heat when someone sees them,
// officers on foot run you down and draw pistols, patrol cars chase with sirens from two stars, and the
// heat fades once no officer has seen you for a while (the stars flash while they search).
import * as THREE from "three";
import type RAPIER from "@dimforge/rapier3d-compat";
import { R, world, groups, G_PED, G_STATIC, G_VEHICLE } from "../core/physics";
import { COPS, Person, folkLoaded } from "./folk";
import { weaponModel, Shootable } from "./weapons";
import type { Combat } from "./weapons";
import type { Player } from "../player/player";
import { Car } from "../vehicles/car";
import { Craft } from "../vehicles/craft";
import { nearestRoad, edges } from "../world/roads";
import { groundAt as heightAt } from "../world/passeio";
import { landDistance } from "../world/layout";
import { damp } from "../core/math";
import { sfx, Siren, Loop } from "./audio";

export type Crime = "shot" | "aim" | "assault" | "kill" | "copHurt" | "copKill" | "carjack" | "copCar";

interface Cop {
  id: number;
  person: Person; collider: RAPIER.Collider;
  x: number; y: number; z: number; yaw: number;
  health: number; dead: boolean; deadT: number; down: number;
  fireT: number; stuckT: number; lastX: number; lastZ: number;
  s: Shootable;
}
interface Unit { id: number; car: Car; stuckT: number; reverseT: number; out: boolean; siren: Siren }

/** a fake controller for the AI drivers (the subset of Input that Car reads) */
class Drive { throttle = 0; brake = 0; steer = 0; handbrake = false; }

/** a clear line between two points (only buildings and the like block it) */
function clearLine(ax: number, ay: number, az: number, bx: number, by: number, bz: number) {
  const dx = bx - ax, dy = by - ay, dz = bz - az, d = Math.hypot(dx, dy, dz);
  if (d < 0.5) return true;
  const ray = new R.Ray({ x: ax, y: ay, z: az }, { x: dx / d, y: dy / d, z: dz / d });
  return !world.castRay(ray, d - 0.4, true, undefined, groups(0x8000, G_STATIC));
}

const MAX_COPS = 9;
/** Car turns towards +heading for this sign of Input.steer */
const STEER_SIGN = -1;
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3();

export class Police {
  /** 0..5.99: stars are its floor */
  heat = 0;
  unseenT = 0;
  cops: Cop[] = [];
  units: Unit[] = [];
  bustT = 0;
  /** called when the player is arrested */
  onBusted: (() => void) | null = null;
  /** a patrol car the officers left behind becomes an ordinary car in the world */
  onAdopt: ((c: Car) => void) | null = null;
  /** make sure the physics colliders around (x,z) exist */
  ensure: (x: number, z: number) => void = () => {};
  private ctrl: RAPIER.KinematicCharacterController;
  private spawnT = 0;
  private lastSeen = new THREE.Vector3();
  /** the PSP helicopter, up at four stars and above */
  heli: Craft | null = null;
  private heliT = 0;
  private rotor = new Loop("heli", 60);
  private aimedCopT = 0;

  constructor(private scene: THREE.Scene, private player: Player, private combat: Combat) {
    this.ctrl = world.createCharacterController(0.05);
    this.ctrl.setUp({ x: 0, y: 1, z: 0 });
    this.ctrl.enableAutostep(0.5, 0.2, true);
  }

  /** how many of you the police are after, close together: they share out the officers */
  share = 1;
  /** riding in a friend's car: their police are after you both, so none of your own */
  idle = false;
  /** what a friend's game needs to draw the officers after you */
  tell() { return { c: this.cops.map((c) => [c.id, Math.round(c.x * 10) / 10, Math.round(c.z * 10) / 10, Math.round(c.person.root.rotation.y * 100) / 100, c.dead ? 2 : c.person.pose.aiming ? 1 : 0]), u: this.units.map((u) => { const p = u.car.root.position, q = u.car.root.quaternion; return [u.id, ...[p.x, p.y, p.z, q.x, q.y, q.z, q.w].map((v) => Math.round(v * 100) / 100)]; }) }; }
  /** a friend shot one of yours */
  wound(id: number, dmg: number, x: number, z: number) { const c = this.cops.find((q) => q.id === id); if (c) this.hurtCop(c, dmg, _d.set(x, 0, z), false); }
  private ids = 0;
  /** the player is somewhere the police can't see (inside a shop) */
  hidden = false;

  get stars() { return Math.min(5, Math.floor(this.heat)); }
  /** stars flash while the police have lost sight of you */
  get searching() { return this.stars > 0 && this.unseenT > 1.5; }

  /** a crime at (x,z): it counts when a witness saw it (officers always count) */
  crime(kind: Crime, x: number, z: number, witnesses = true) {
    const copNear = this.copsNear(x, z, kind === "shot" ? 90 : 45);
    if (!witnesses && !copNear) return;
    const before = this.stars;
    const atLeast = (n: number) => { this.heat = Math.max(this.heat, n + 0.05); };
    switch (kind) {
      case "shot": atLeast(1); this.heat += 0.02; break;
      case "aim": if (copNear) atLeast(1); break;
      case "assault": atLeast(1); this.heat += 0.15; break;
      case "kill": atLeast(1); this.heat += 0.45; break;
      case "copHurt": atLeast(2); this.heat += 0.15; break;
      case "copKill": atLeast(3); this.heat += 0.7; break;
      case "carjack": if (copNear) atLeast(1); break;
      case "copCar": atLeast(1); this.heat += 0.25; break;
    }
    this.heat = Math.min(5.99, this.heat);
    this.unseenT = 0; this.lastSeen.set(x, 0, z);
    if (this.stars > before) sfx.star();
  }
  clear() {
    this.heat = 0; this.unseenT = 0; this.bustT = 0;
    for (const c of [...this.cops]) this.removeCop(c);
    for (const u of [...this.units]) this.removeUnit(u, true);
    if (this.heli) { this.heli.dispose(this.scene); this.heli = null; this.rotor.set(0); }
  }

  private copsNear(x: number, z: number, r: number) {
    return this.cops.some((c) => !c.dead && Math.hypot(c.x - x, c.z - z) < r) || this.units.some((u) => u.car.position.distanceTo(_a.set(x, u.car.position.y, z)) < r * 1.3);
  }

  /** shootable officers for the player's weapons */
  people(x: number, z: number, r: number) {
    const out: Shootable[] = [];
    for (const c of this.cops) if (!c.dead && Math.hypot(c.x - x, c.z - z) < r) out.push(c.s);
    return out;
  }

  /** the player is aiming a gun along dir: an officer in the way makes it a crime */
  aimedAt(x: number, z: number, dx: number, dz: number, dt: number) {
    for (const c of this.cops) {
      if (c.dead) continue;
      const vx = c.x - x, vz = c.z - z, along = vx * dx + vz * dz;
      if (along > 0 && along < 40 && Math.abs(vx * dz - vz * dx) < 1.5) { this.aimedCopT += dt; if (this.aimedCopT > 0.6) this.crime("aim", c.x, c.z); return; }
    }
    this.aimedCopT = Math.max(0, this.aimedCopT - dt);
  }

  // ---- officers on foot
  private addCop(x: number, z: number, yaw = 0) {
    const keys = COPS.filter((k) => folkLoaded(k));
    if (!keys.length || this.cops.length >= MAX_COPS) return null;
    const person = new Person(keys[Math.floor(Math.random() * keys.length)], 0.98 + Math.random() * 0.06);
    person.pose.hold = "pistol";
    person.hold(weaponModel("pistol"));
    this.scene.add(person.root);
    const y = heightAt(x, z);
    const collider = world.createCollider(R.ColliderDesc.capsule(0.45, 0.32).setTranslation(x, y + 0.95, z).setCollisionGroups(groups(G_PED, G_STATIC | G_VEHICLE)));
    const cop: Cop = { id: ++this.ids, person, collider, x, y, z, yaw, health: 100, dead: false, deadT: 0, down: 0, fireT: 1 + Math.random(), stuckT: 0, lastX: x, lastZ: z, s: null! };
    cop.s = {
      get x() { return cop.x; }, get y() { return cop.y; }, get z() { return cop.z; }, h: 1.78,
      hurt: (dmg, dir, _at, _head, melee) => this.hurtCop(cop, dmg, dir, melee),
    };
    this.cops.push(cop);
    return cop;
  }
  private hurtCop(c: Cop, dmg: number, dir: THREE.Vector3, melee: boolean) {
    if (c.dead) return;
    c.health -= dmg;
    if (melee) c.down = Math.max(c.down, dmg > 25 ? 1.6 : 0.6);
    if (c.health <= 0) {
      c.dead = true; c.deadT = 25; c.collider.setEnabled(false);
      c.person.hold(null);
      this.combat.drop("weapon", c.x + dir.x * 0.6, c.z + dir.z * 0.6, 12, "pistol");
      this.crime("copKill", c.x, c.z);
    } else this.crime(melee ? "assault" : "copHurt", c.x, c.z);
  }
  private removeCop(c: Cop) {
    this.scene.remove(c.person.root);
    world.removeCollider(c.collider, false);
    this.cops.splice(this.cops.indexOf(c), 1);
  }
  /** a spot on a road 45–70 m away, preferably behind the camera */
  private spawnPoint(px: number, pz: number, camYaw: number, near = 45, far = 70) {
    for (let k = 0; k < 8; k++) {
      // the camera looks along (-sin, -cos): spawn behind it, round to the sides
      const a = camYaw + (Math.random() - 0.5) * Math.PI * 1.4;
      const r = near + Math.random() * (far - near);
      const x = px + Math.sin(a) * r, z = pz + Math.cos(a) * r;
      const road = nearestRoad(x, z, 40);
      if (road.e < 0) continue;
      const e = edges[road.e];
      if (e.bridge || e.kind === "motorway") continue;
      if (landDistance(road.x, road.z) < 3) continue;
      return { x: road.x, z: road.z, e: road.e };
    }
    return null;
  }

  // ---- patrol cars
  private addUnit(px: number, pz: number, camYaw: number) {
    const sp = this.spawnPoint(px, pz, camYaw, 110, 160);
    if (!sp) return;
    const yaw = Math.atan2(px - sp.x, pz - sp.z);
    this.ensure(sp.x, sp.z);
    const car = new Car(this.scene, "police", sp.x, heightAt(sp.x, sp.z) + 0.8, sp.z, yaw);
    car.driven = true; car.sirenOn = true;
    this.units.push({ id: ++this.ids, car, stuckT: 0, reverseT: 0, out: false, siren: new Siren() });
  }
  private removeUnit(u: Unit, dispose: boolean) {
    u.siren.set(false);
    if (dispose) u.car.dispose();
    this.units.splice(this.units.indexOf(u), 1);
  }
  /** steer a patrol car towards the player */
  private driveUnit(u: Unit, dt: number, target: THREE.Vector3, onFoot: boolean) {
    const car = u.car, p = car.position;
    const dist = Math.hypot(target.x - p.x, target.z - p.z);
    const want = Math.atan2(target.x - p.x, target.z - p.z);
    let da = want - car.heading; da = Math.atan2(Math.sin(da), Math.cos(da));
    const d = new Drive();
    if (u.reverseT > 0) {
      u.reverseT -= dt; d.brake = 1; d.steer = da > 0 ? 1 : -1;
    } else {
      d.steer = THREE.MathUtils.clamp(da * 2.2, -1, 1) * STEER_SIGN;
      const slowFor = onFoot ? 16 : 0;
      d.throttle = dist > slowFor ? (Math.abs(da) > 1.2 && car.speed > 12 ? 0.3 : 1) : 0;
      if (onFoot && dist < slowFor + 6 && car.speed > 6) d.brake = 1;
      if (onFoot && dist < slowFor) d.handbrake = true;
      // stuck against something: back up
      u.stuckT = d.throttle > 0 && car.speed < 1.2 ? u.stuckT + dt : 0;
      if (u.stuckT > 1.6) { u.reverseT = 1.3; u.stuckT = 0; }
    }
    car.update(dt, d as never);
    u.siren.set(true, p.x, p.z);
    return dist;
  }

  update(dt: number, camYaw: number, focus: THREE.Vector3, inCar: Car | null) {
    const pl = this.player, pp = inCar ? inCar.position : pl.pos;
    if (this.idle) { this.unseenT = 0; for (const c of [...this.cops]) this.removeCop(c); for (const u of [...this.units]) this.removeUnit(u, true); if (this.heli) { this.heli.dispose(this.scene); this.heli = null; this.rotor.set(0); } return; }
    const stars = this.stars;
    // ---- sight: any officer close enough with a clear line
    let seen = false;
    if (!this.hidden) for (const c of this.cops) {
      if (c.dead) continue;
      const dx = pp.x - c.x, dz = pp.z - c.z, d = Math.hypot(dx, dz);
      if (d < 12 || (d < 55 && clearLine(c.x, c.y + 1.6, c.z, pp.x, pp.y + 1.2, pp.z))) { seen = true; break; }
    }
    if (!this.hidden) for (const u of this.units) if (u.car.position.distanceTo(pp) < 70) seen = true;
    // ---- the helicopter: circles overhead at 4+ stars, leaves when the heat drops
    if (stars >= 4 && !this.heli && !this.hidden) {
      const a0 = Math.random() * 6.28;
      this.heli = new Craft(this.scene, "heliPolice", pp.x + Math.sin(a0) * 300, pp.z + Math.cos(a0) * 300, a0 + Math.PI);
      this.heli.pos.y = heightAt(pp.x, pp.z) + 80;
    }
    if (this.heli) {
      const h = this.heli;
      this.heliT += dt;
      this.rotor.set(0.9, 1, h.pos.x, h.pos.z);
      if (stars >= 4) {
        const ang = this.heliT * 0.25, gy = Math.max(heightAt(pp.x, pp.z), pp.y);
        h.autopilot(dt, this.lastSeen.x + Math.sin(ang) * 40, gy + 45, this.lastSeen.z + Math.cos(ang) * 40, this.lastSeen.x, this.lastSeen.z);
        if (!this.hidden && h.pos.distanceTo(pp) < 160) seen = true;
      } else {
        const fx = h.pos.x - pp.x, fz = h.pos.z - pp.z, fd = Math.hypot(fx, fz) || 1;
        h.autopilot(dt, h.pos.x + fx / fd * 80, h.pos.y + 10, h.pos.z + fz / fd * 80, h.pos.x + fx, h.pos.z + fz);
        if (fd > 500) { h.dispose(this.scene); this.heli = null; this.rotor.set(0); }
      }
    }
    if (stars > 0) {
      if (seen) { this.unseenT = 0; this.lastSeen.copy(pp); } else this.unseenT += dt;
      // lose them: out of sight long enough (longer the more stars)
      if (this.unseenT > 8 + stars * 4) {
        this.heat = 0; this.unseenT = 0;
      }
    }
    // ---- reinforcements
    this.spawnT -= dt;
    if (stars > 0 && this.spawnT <= 0 && !pl.underground && !this.hidden) {
      this.spawnT = 3.5 - stars * 0.4;
      const wantCops = Math.ceil(Math.min(MAX_COPS, 1 + stars * 2) / this.share);
      const live = this.cops.filter((c) => !c.dead).length;
      if (live < wantCops && !inCar) {
        const sp = this.spawnPoint(pp.x, pp.z, camYaw);
        if (sp) { this.addCop(sp.x, sp.z); if (stars >= 2 && Math.random() < 0.6) this.addCop(sp.x + 1.2, sp.z + 0.8); }
      }
      const wantUnits = stars >= 2 ? Math.ceil(Math.min(3, stars - 1) / this.share) : 0;
      if (this.units.filter((u) => !u.out).length < wantUnits) this.addUnit(pp.x, pp.z, camYaw);
    }
    // ---- patrol cars
    for (const u of [...this.units]) {
      const p = u.car.position;
      if (u.out) { u.car.update(dt, null); u.siren.set(u.car.sirenOn, p.x, p.z); if (p.distanceTo(focus) > 300) this.removeUnit(u, true); continue; }
      if (u.car.wrecked || stars < 2 || p.distanceTo(pp) > 320) {
        // give up the chase: wrecks and cars far away vanish, the rest are left parked
        if (!u.car.wrecked && p.distanceTo(pp) > 320) this.removeUnit(u, true);
        else { u.car.driven = false; if (u.car.wrecked) u.car.sirenOn = false; this.removeUnit(u, false); this.onAdopt?.(u.car); }
        continue;
      }
      const dist = this.driveUnit(u, dt, pp, !inCar);
      // close enough to the player on foot: two officers get out
      if (!inCar && dist < 18 && u.car.speed < 2.5) {
        const e1 = u.car.exitPoint();
        this.addCop(e1.x, e1.z);
        const e2 = new THREE.Vector3(-u.car.size.x / 2 - 0.9, 0, 0.3).applyQuaternion(u.car.quat).add(u.car.position);
        this.addCop(e2.x, e2.z);
        u.out = true; u.car.driven = false;
        u.siren.set(false);
        this.units.splice(this.units.indexOf(u), 1);
        this.onAdopt?.(u.car);
      }
    }
    // ---- officers on foot
    let closest = Infinity;
    for (const c of [...this.cops]) {
      const P = c.person.pose;
      const far = Math.hypot(c.x - focus.x, c.z - focus.z);
      if (c.dead) {
        c.deadT -= dt;
        c.person.pivot.rotation.x = damp(c.person.pivot.rotation.x, -Math.PI / 2, 9, dt);
        c.person.pivot.position.y = damp(c.person.pivot.position.y, 0.18, 9, dt);
        c.person.animate(dt, 0);
        if (c.deadT <= 0 || far > 160) this.removeCop(c);
        continue;
      }
      if (far > 160 || (stars === 0 && far > 70)) { this.removeCop(c); continue; }
      const dx = pp.x - c.x, dz = pp.z - c.z, dist = Math.hypot(dx, dz);
      let speed = 0;
      if (c.down > 0) {
        c.down -= dt;
        c.person.pivot.rotation.x = damp(c.person.pivot.rotation.x, -Math.PI / 2, 10, dt);
        c.person.pivot.position.y = damp(c.person.pivot.position.y, 0.2, 10, dt);
      } else {
        c.person.pivot.rotation.x = damp(c.person.pivot.rotation.x, 0, 6, dt);
        c.person.pivot.position.y = damp(c.person.pivot.position.y, 0, 6, dt);
        const armed = this.combat.def.melee === false;
        const shoots = !this.hidden && (stars >= 2 || (stars >= 1 && armed));
        const los = dist < 60 && clearLine(c.x, c.y + 1.5, c.z, pp.x, pp.y + 1.2, pp.z);
        if (stars === 0) {
          // stand down: walk off
          speed = 1.3; c.yaw = Math.atan2(-dx, -dz); P.aiming = false;
        } else if (shoots && los && dist < 26 && dist > 3) {
          // stop, aim, fire
          speed = 0; P.aiming = true; c.yaw = Math.atan2(dx, dz);
          P.aimPitch = Math.atan2(pp.y + 1.1 - (c.y + 1.4), dist);
          c.fireT -= dt;
          if (c.fireT <= 0) { c.fireT = 0.9 + Math.random() * 0.8 - stars * 0.08; this.copShoot(c, pp, dist, inCar); }
        } else {
          // run at the player (walk when close, for the arrest)
          P.aiming = false;
          speed = dist > 6 ? 5.6 : dist > 1.4 ? 2.6 : 0;
          c.yaw = Math.atan2(dx, dz);
        }
      }
      // move
      if (speed > 0) {
        const vx = Math.sin(c.yaw) * speed * dt, vz = Math.cos(c.yaw) * speed * dt;
        this.ctrl.computeColliderMovement(c.collider, { x: vx, y: 0, z: vz }, undefined, groups(G_PED, G_STATIC | G_VEHICLE));
        const mv = this.ctrl.computedMovement();
        c.x += mv.x; c.z += mv.z;
        // blocked: sidestep round it
        if (Math.hypot(mv.x, mv.z) < Math.hypot(vx, vz) * 0.3) {
          c.stuckT += dt;
          const side = c.stuckT % 2 < 1 ? 1 : -1;
          this.ctrl.computeColliderMovement(c.collider, { x: Math.cos(c.yaw) * speed * dt * side, y: 0, z: -Math.sin(c.yaw) * speed * dt * side }, undefined, groups(G_PED, G_STATIC | G_VEHICLE));
          const m2 = this.ctrl.computedMovement(); c.x += m2.x; c.z += m2.z;
          if (c.stuckT > 6 && dist > 25) { this.removeCop(c); continue; }
        } else c.stuckT = Math.max(0, c.stuckT - dt);
      }
      c.y = heightAt(c.x, c.z);
      c.collider.setTranslation({ x: c.x, y: c.y + 0.95, z: c.z });
      c.person.root.position.set(c.x, c.y, c.z);
      let dy = c.yaw - c.person.root.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      c.person.root.rotation.y += dy * Math.min(1, dt * 10);
      c.person.animate(dt, c.down > 0 ? 0 : speed);
      if (c.down <= 0) closest = Math.min(closest, dist);
    }
    // ---- arrest: an officer within reach of a slow player
    const slow = inCar ? inCar.speed < 1.5 && stars <= 2 : pl.speed < 2.6 || pl.state === "down";
    if (stars > 0 && !this.hidden && closest < (inCar ? 3.2 : 1.7) && slow) {
      this.bustT += dt;
      if (this.bustT > 1.2) { this.bustT = 0; this.onBusted?.(); }
    } else this.bustT = Math.max(0, this.bustT - dt * 2);
  }

  private copShoot(c: Cop, pp: THREE.Vector3, dist: number, inCar: Car | null) {
    const pl = this.player;
    c.person.pose.recoil = 1;
    c.person.root.updateMatrixWorld(true);
    const muzzle = c.person.tip(_a, 0.2).clone();
    _d.set(pp.x - muzzle.x, pp.y + 1.1 - muzzle.y, pp.z - muzzle.z).normalize();
    this.combat.fx.muzzle(muzzle, _d, 1);
    sfx.shot("pistol", c.x, c.z);
    // accuracy falls off with distance and with a fast-moving target
    const moving = inCar ? inCar.speed : pl.speed;
    const chance = THREE.MathUtils.clamp(0.6 - dist * 0.018 - moving * 0.04, 0.1, 0.55);
    const hit = Math.random() < chance;
    const end = _b.set(pp.x, pp.y + 1.1, pp.z);
    if (hit) {
      if (inCar) { inCar.impactExternal(2.5); if (Math.random() < 0.3) pl.hurt(3); this.combat.fx.impact(end, _d.clone().negate(), "metal"); }
      else { pl.hurt(5 + Math.random() * 4); this.combat.fx.impact(end, _d.clone().negate(), "blood"); }
    } else {
      end.x += (Math.random() - 0.5) * 3; end.y += Math.random() * 1.5 - 0.5; end.z += (Math.random() - 0.5) * 3;
      this.combat.fx.impact(end, null, "dust");
    }
    this.combat.fx.tracer(muzzle, end);
  }

  /** minimap blips */
  blips() {
    const out: { x: number; z: number }[] = [];
    for (const c of this.cops) if (!c.dead) out.push({ x: c.x, z: c.z });
    for (const u of this.units) { const p = u.car.position; out.push({ x: p.x, z: p.z }); }
    if (this.heli) out.push({ x: this.heli.pos.x, z: this.heli.pos.z });
    return out;
  }
  /** the radius the police are searching around where they last saw you */
  get lastSeenAt() { return this.lastSeen; }
  get vehicles() { return this.units.map((u) => u.car); }
}
