// Drivable car on Rapier's raycast vehicle: engine and brakes per wheel, speed-sensitive steering,
// handbrake drift (rear grip drops), suspension pitch/roll for weight transfer, impact damage and wrecks.
import { sfx } from "../game/audio";
import { rdObject, type RdName } from "../world/rdCars";
import * as THREE from "three";
import type RAPIER from "@dimforge/rapier3d-compat";
import { R, world, groups, G_VEHICLE, G_STATIC, G_PLAYER, G_PED, impactHandlers } from "../core/physics";
import { instance, fitObject, ModelKey } from "../core/assets";
import type { Input } from "../core/input";
import { clamp, damp } from "../core/math";
import { CAR_SCALE } from "../world/kits";

export interface CarSpec {
  name: string; model: ModelKey; mass: number; power: number; maxV: number; grip: number; steer: number;
  stiffness: number; damping: number; rearDrive: number; paint?: [number, number]; siren?: boolean; scale?: number;
  /** a Road Dodger 3D body instead of a model file, with its paint */
  rd?: RdName; rdPaint?: number;
  /** models without wheel nodes: turn by yaw, scale to this length (m); wheels at ±track/2, front z, rear z, radius */
  fit?: { len: number; yaw: number; track: number; front: number; rear: number; r: number };
}
export const CAR_SPECS: Record<string, CarSpec> = {
  compact: { name: "Compact", model: "sedan", mass: 1150, power: 7560, maxV: 44, grip: 2.2, steer: 0.6, stiffness: 28, damping: 3.2, rearDrive: 0 },
  sports: { name: "Sports", model: "sports", mass: 1200, power: 14760, maxV: 68, grip: 3.0, steer: 0.5, stiffness: 42, damping: 4.4, rearDrive: 1 },
  taxi: { name: "Táxi", model: "taxi", mass: 1300, power: 8640, maxV: 48, grip: 2.3, steer: 0.58, stiffness: 30, damping: 3.4, rearDrive: 0.5, paint: [0x15171a, 0x2f8f4e] },
  police: { name: "Polícia", model: "police", mass: 1400, power: 12600, maxV: 62, grip: 2.7, steer: 0.55, stiffness: 36, damping: 4, rearDrive: 1, siren: true },
  van: { name: "Van", model: "van", mass: 2100, power: 9360, maxV: 36, grip: 1.9, steer: 0.55, stiffness: 24, damping: 3, rearDrive: 1 },
  coupe: { name: "Faísca GT", model: "coupe", mass: 1150, power: 13000, maxV: 78, grip: 3.3, steer: 0.5, stiffness: 46, damping: 4.6, rearDrive: 1,
    fit: { len: 4.3, yaw: Math.PI / 2, track: 1.5, front: 1.33, rear: -1.16, r: 0.33 } },
  truck: { name: "Camião", model: "truck", mass: 5200, power: 16000, maxV: 30, grip: 1.8, steer: 0.45, stiffness: 22, damping: 3, rearDrive: 1, scale: 1.45 },
  delivery: { name: "Carrinha de entregas", model: "delivery", mass: 3800, power: 12500, maxV: 33, grip: 1.9, steer: 0.5, stiffness: 22, damping: 3, rearDrive: 1, scale: 1.3 },
  garbage: { name: "Camião do lixo", model: "garbage", mass: 7000, power: 18000, maxV: 26, grip: 1.8, steer: 0.42, stiffness: 22, damping: 3, rearDrive: 1, scale: 1.5 },
  ambulance: { name: "Ambulância", model: "ambulance", mass: 3200, power: 13000, maxV: 45, grip: 2.1, steer: 0.52, stiffness: 26, damping: 3.2, rearDrive: 1, scale: 1.2, siren: true },
  apex: { name: "Apex GT", model: "sedan", rd: "super", rdPaint: 0xd63a34, mass: 1250, power: 15500, maxV: 74, grip: 3.2, steer: 0.5, stiffness: 44, damping: 4.4, rearDrive: 1 },
  wedge: { name: "Wedge V12", model: "sedan", rd: "wedge", rdPaint: 0xf0be28, mass: 1350, power: 16500, maxV: 76, grip: 3.1, steer: 0.48, stiffness: 44, damping: 4.4, rearDrive: 1 },
  brute: { name: "Brute 70", model: "sedan", rd: "muscle", rdPaint: 0x2f8a5e, mass: 1500, power: 15000, maxV: 66, grip: 2.6, steer: 0.5, stiffness: 36, damping: 3.8, rearDrive: 1 },
  kestrel: { name: "Kestrel R", model: "sedan", rd: "hatch", rdPaint: 0xe8e8ec, mass: 1050, power: 10500, maxV: 58, grip: 3.0, steer: 0.62, stiffness: 40, damping: 4.2, rearDrive: 0.5 },
  volt: { name: "Volt EV", model: "sedan", rd: "volt", rdPaint: 0x965cde, mass: 1700, power: 15000, maxV: 64, grip: 2.9, steer: 0.55, stiffness: 38, damping: 4, rearDrive: 0.5 },
  ranger: { name: "Ranger 4x4", model: "sedan", rd: "pickup", rdPaint: 0x3a5a8a, mass: 2100, power: 12000, maxV: 50, grip: 2.4, steer: 0.55, stiffness: 26, damping: 3.2, rearDrive: 0.5 },
  race: { name: "Bólide", model: "race", mass: 950, power: 19000, maxV: 88, grip: 3.9, steer: 0.46, stiffness: 56, damping: 5, rearDrive: 1, scale: 1.15 },
  raceFuture: { name: "Protótipo LMP", model: "raceFuture", mass: 900, power: 21000, maxV: 96, grip: 4.1, steer: 0.44, stiffness: 58, damping: 5.2, rearDrive: 1, scale: 1.15 },
  sedan70: { name: "Clássico 70", model: "sedan70", mass: 1250, power: 8200, maxV: 46, grip: 2.0, steer: 0.56, stiffness: 24, damping: 2.8, rearDrive: 1, scale: 0.8 },
  bus: { name: "Autocarro articulado", model: "bus", mass: 16000, power: 42000, maxV: 24, grip: 1.7, steer: 0.36, stiffness: 20, damping: 3, rearDrive: 1, scale: 0.8 },
  boxvan: { name: "Furgão", model: "boxvan", mass: 3000, power: 11000, maxV: 34, grip: 1.9, steer: 0.5, stiffness: 22, damping: 3, rearDrive: 1, scale: 0.8 },
  suv: { name: "SUV", model: "suv", mass: 1900, power: 11160, maxV: 46, grip: 2.4, steer: 0.55, stiffness: 26, damping: 3.2, rearDrive: 0.5 },
};
/** traffic model key → spec */
export const SPEC_FOR_TRAFFIC: Record<string, string> = { car_sedan: "compact", "car_hatchback-sports": "sports", car_taxi: "taxi", car_police: "police", car_van: "van", car_suv: "suv", car_truck: "truck", car_delivery: "delivery", "car_garbage-truck": "garbage", car_ambulance: "ambulance", rd_super: "apex", rd_wedge: "wedge", rd_muscle: "brute", rd_hatch: "kestrel", rd_volt: "volt", rd_pickup: "ranger", coupe: "coupe", car_race: "race", "car_race-future": "raceFuture", sedan70: "sedan70", boxvan: "boxvan", race: "race", raceFuture: "raceFuture", bus: "bus" };

const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _qs = new THREE.Quaternion(), _qr = new THREE.Quaternion(), _ax = new THREE.Vector3();
const REST = 0.32;
const WHEELS = ["wheel-front-left", "wheel-front-right", "wheel-back-left", "wheel-back-right"];

/** Lisbon taxi: the Kenney yellow becomes black, with the green roof light left as is. */
/** the car's visual model, scaled to size (shared by drivable cars and traffic) */
export function buildCarModel(spec: CarSpec): THREE.Object3D {
  const m = (spec.rd ? rdObject(spec.rd, spec.rdPaint ?? 0xd63a34) : instance(spec.model)) ?? new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.4, 4.2).translate(0, 0.9, 0), new THREE.MeshStandardMaterial({ color: 0x888888 }));
  const fit = spec.fit;
  if (fit) {
    m.rotation.y = fit.yaw;
    fitObject(m, fit.len);
    // the file has no normals: smooth them once (the geometry is shared between copies)
    m.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || mesh.geometry.attributes.normal) return;
      mesh.geometry.computeVertexNormals();
      const mat = mesh.material as THREE.MeshStandardMaterial;
      mat.flatShading = false; mat.roughness = 0.35; mat.metalness = 0.25; mat.needsUpdate = true;
    });
  } else if (!spec.rd) m.scale.multiplyScalar(CAR_SCALE * (spec.scale ?? 1));
  return m;
}

function repaint(o: THREE.Object3D, spec: CarSpec) {
  if (!spec.paint) return;
  const body = new THREE.Color(spec.paint[0]);
  o.traverse((m) => {
    const mesh = m as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mat = (mesh.material as THREE.MeshStandardMaterial).clone();
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uBody = { value: body };
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nuniform vec3 uBody;")
        .replace("#include <map_fragment>", `#include <map_fragment>
          { vec3 c = diffuseColor.rgb; float yel = smoothstep(0.12, 0.3, min(c.r, c.g) - c.b);
            diffuseColor.rgb = mix(c, uBody * (0.7 + 0.6 * c.r), yel); }`);
    };
    mat.customProgramCacheKey = () => "car-paint";
    mesh.material = mat;
  });
}

export class Car {
  root = new THREE.Group();
  body!: RAPIER.RigidBody;
  ctrl!: RAPIER.DynamicRayCastVehicleController;
  collider!: RAPIER.Collider;
  spec: CarSpec;
  wheels: (THREE.Object3D | null)[] = [];
  wheelBase: THREE.Vector3[] = [];
  radius = 0.36;
  size = new THREE.Vector3(1.9, 1.5, 4.3);
  health = 100;
  wrecked = false;
  driven = false;
  speed = 0;
  private steerAng = 0;
  private smoke: THREE.Mesh;
  private siren: THREE.PointLight | null = null;
  sirenOn = false;
  onCrash: ((force: number) => void) | null = null;
  private lastHit = 0;

  constructor(private scene: THREE.Scene, specKey: string, x: number, y: number, z: number, yaw: number) {
    this.spec = CAR_SPECS[specKey] ?? CAR_SPECS.compact;
    const m = buildCarModel(this.spec);
    const fit = this.spec.fit;
    m.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(m);
    box.getSize(this.size);
    repaint(m, this.spec);
    m.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.root.add(m);
    for (const n of WHEELS) {
      const w = m.getObjectByName(n) ?? null;
      // Kenney wheel meshes sit off their node's origin: re-centre so they spin about the hub
      const wm = w as THREE.Mesh | null;
      if (wm?.isMesh) {
        wm.geometry.computeBoundingBox();
        const c = wm.geometry.boundingBox!.getCenter(new THREE.Vector3());
        wm.geometry = wm.geometry.clone().translate(-c.x, -c.y, -c.z);
        wm.position.add(c.multiply(wm.scale).applyQuaternion(wm.quaternion));
        wm.updateMatrixWorld(true);
      }
      this.wheels.push(w);
      const p = new THREE.Vector3();
      if (w) w.getWorldPosition(p);
      else if (fit) p.set(n.includes("left") ? fit.track / 2 : -fit.track / 2, fit.r, n.includes("front") ? fit.front : fit.rear);
      else p.set(n.includes("left") ? this.size.x * 0.4 : -this.size.x * 0.4, 0.36, n.includes("front") ? this.size.z * 0.32 : -this.size.z * 0.32);
      this.wheelBase.push(p);
    }
    this.radius = Math.max(0.25, this.wheelBase[0].y);
    this.smoke = new THREE.Mesh(new THREE.SphereGeometry(0.6, 8, 6), new THREE.MeshBasicMaterial({ color: 0x333333, transparent: true, opacity: 0, depthWrite: false }));
    this.smoke.position.set(0, this.size.y * 0.8, this.size.z * 0.35);
    this.root.add(this.smoke);
    if (this.spec.siren) { this.siren = new THREE.PointLight(0x3060ff, 0, 18); this.siren.position.set(0, this.size.y + 0.3, 0); this.root.add(this.siren); }
    scene.add(this.root);
    this.makeBody(x, y, z, yaw);
  }

  private makeBody(x: number, y: number, z: number, yaw: number) {
    const { mass } = this.spec, w = this.size.x, h = this.size.y, l = this.size.z;
    const comY = this.radius * 0.9;
    this.body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(x, y, z).setRotation(_q.setFromAxisAngle(_v.set(0, 1, 0), yaw))
      .setAdditionalMassProperties(mass, { x: 0, y: comY, z: 0.05 }, { x: mass * (h * h + l * l) / 12, y: mass * (w * w + l * l) / 12, z: mass * (w * w + h * h) / 12 }, { x: 0, y: 0, z: 0, w: 1 })
      .setLinearDamping(0.05).setAngularDamping(0.6).setCanSleep(true).setCcdEnabled(true));
    const bottom = this.radius * 0.8, top = h * 0.92;
    this.collider = world.createCollider(R.ColliderDesc.cuboid(w * 0.46, (top - bottom) / 2, l * 0.48).setTranslation(0, (top + bottom) / 2, 0)
      .setDensity(0).setFriction(0.4).setRestitution(0.1)
      .setCollisionGroups(groups(G_VEHICLE, G_STATIC | G_VEHICLE | G_PLAYER | G_PED))
      .setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold(mass * 25), this.body);
    impactHandlers.set(this.collider.handle, (f) => this.impact(f));
    this.ctrl = world.createVehicleController(this.body);
    this.ctrl.indexUpAxis = 1;
    (this.ctrl as unknown as { setIndexForwardAxis: number }).setIndexForwardAxis = 2;
    const rest = REST;
    this.wheelBase.forEach((p, i) => {
      this.ctrl.addWheel({ x: p.x, y: p.y + rest * 0.6, z: p.z }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, rest, this.radius);
      this.ctrl.setWheelSuspensionStiffness(i, this.spec.stiffness);
      this.ctrl.setWheelSuspensionCompression(i, this.spec.damping * 0.8);
      this.ctrl.setWheelSuspensionRelaxation(i, this.spec.damping);
      this.ctrl.setWheelMaxSuspensionTravel(i, 0.3);
      this.ctrl.setWheelMaxSuspensionForce(i, mass * 60);
      this.ctrl.setWheelFrictionSlip(i, this.spec.grip);
      this.ctrl.setWheelSideFrictionStiffness(i, 1);
    });
  }

  private impact(force: number) {
    const now = performance.now();
    if (now - this.lastHit < 150) return;
    this.lastHit = now;
    // tougher than real cars: a big hit costs a chunk, scrapes and bumps cost almost nothing
    const dmg = (force / (this.spec.mass * 40) - 1) * 2.2;
    if (dmg > 0.5) { this.health = Math.max(0, this.health - Math.min(14, dmg)); this.onCrash?.(dmg); const p = this.body.translation(); sfx.crash(dmg, p.x, p.z); }
    if (this.health <= 0 && !this.wrecked) this.wreck();
  }

  /** damage from something the physics engine doesn't report (traffic rammed out of the pool) */
  impactExternal(dmg: number) { this.health = Math.max(0, this.health - Math.min(12, dmg * 0.4)); if (this.health <= 0 && !this.wrecked) this.wreck(); }

  wreck() {
    this.wrecked = true;
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m !== this.smoke) { const mat = (m.material as THREE.MeshStandardMaterial).clone(); mat.color = new THREE.Color(0x2a2a2a); m.material = mat; }
    });
  }

  get pos() { const t = this.body.translation(); return _v.set(t.x, t.y, t.z); }
  get position() { const t = this.body.translation(); return new THREE.Vector3(t.x, t.y, t.z); }
  get quat() { const r = this.body.rotation(); return new THREE.Quaternion(r.x, r.y, r.z, r.w); }
  get heading() { const f = new THREE.Vector3(0, 0, 1).applyQuaternion(this.quat); return Math.atan2(f.x, f.z); }
  get roll() { const r = new THREE.Vector3(-1, 0, 0).applyQuaternion(this.quat); return Math.asin(clamp(r.y, -1, 1)); }
  get upsideDown() { return new THREE.Vector3(0, 1, 0).applyQuaternion(this.quat).y < 0.2; }
  /** where the driver gets out (left side) */
  exitPoint() { return new THREE.Vector3(this.size.x / 2 + 0.9, 0, 0.3).applyQuaternion(this.quat).add(this.position); }

  update(dt: number, input: Input | null) {
    const c = this.driven && !this.wrecked ? input : null;
    const v = this.ctrl.currentVehicleSpeed();
    this.speed = Math.abs(v);
    let throttle = c ? c.throttle : 0, brake = c ? c.brake : 0;
    const hb = c ? c.handbrake : !this.driven;
    // S brakes while rolling forward, then reverses
    let reverse = 0;
    if (brake > 0 && v < 1.5) { reverse = brake; brake = 0; }
    if (throttle > 0 && v < -1.5) { brake = throttle; throttle = 0; }
    const over = this.speed > this.spec.maxV ? 0 : 1;
    const force = (throttle - reverse * 0.5) * this.spec.power * over;
    const steerIn = c ? -c.steer : 0;
    const maxSteer = this.spec.steer / (1 + this.speed / 16);
    this.steerAng = damp(this.steerAng, steerIn * maxSteer, 8, dt);
    const rd = this.spec.rearDrive;
    for (let i = 0; i < 4; i++) {
      const front = i < 2;
      this.ctrl.setWheelSteering(i, front ? this.steerAng : 0);
      this.ctrl.setWheelEngineForce(i, (force * (front ? 1 - rd : rd)) / 2);
      const b = brake * this.spec.mass * 9 + (hb && !front ? this.spec.mass * 7 : 0) + (!c && this.speed < 3 ? this.spec.mass * 3 : 0);
      this.ctrl.setWheelBrake(i, b / 400);
      // handbrake: the rear lets go and the car slides
      this.ctrl.setWheelFrictionSlip(i, !front && hb && c ? this.spec.grip * 0.5 : this.spec.grip);
    }
    this.ctrl.updateVehicle(dt, undefined, groups(0x8000, G_STATIC | G_VEHICLE), (col) => col.handle !== this.collider.handle);
    // keep it from flipping too easily (arcade): a little roll stabiliser
    const av = this.body.angvel();
    if (this.ctrl.wheelIsInContact(0) || this.ctrl.wheelIsInContact(2)) this.body.setAngvel({ x: av.x * 0.985, y: av.y, z: av.z * 0.985 }, true);
    // visuals
    const t = this.body.translation(), r = this.body.rotation();
    this.root.position.set(t.x, t.y, t.z);
    this.root.quaternion.set(r.x, r.y, r.z, r.w);
    this.wheels.forEach((w, i) => {
      if (!w) return;
      const u = w.userData as { y0?: number; q0?: THREE.Quaternion; sy?: number };
      if (u.q0 === undefined) { u.y0 = w.position.y; u.q0 = w.quaternion.clone(); u.sy = w.parent!.getWorldScale(new THREE.Vector3()).y; }
      const susp = this.ctrl.wheelSuspensionLength(i) ?? REST * 0.6;
      w.position.y = u.y0! + (REST * 0.6 - susp) / Math.max(1e-3, u.sy!);
      _qs.setFromAxisAngle(_ax.set(0, 1, 0), i < 2 ? this.steerAng : 0);
      _qr.setFromAxisAngle(_ax.set(1, 0, 0), this.ctrl.wheelRotation(i) ?? 0);
      w.quaternion.copy(_qs).multiply(_qr).multiply(u.q0!);
    });
    const sm = this.smoke.material as THREE.MeshBasicMaterial;
    sm.opacity = this.health < 40 ? (1 - this.health / 40) * 0.6 * (0.6 + 0.4 * Math.sin(performance.now() * 0.01)) : 0;
    this.smoke.scale.setScalar(1 + (performance.now() % 600) / 400);
    if (this.siren) this.siren.intensity = this.sirenOn ? (Math.sin(performance.now() * 0.02) > 0 ? 30 : 0) : 0;
    if (this.siren && this.sirenOn) this.siren.color.setHex(Math.sin(performance.now() * 0.01) > 0 ? 0x3060ff : 0xff2020);
  }

  stats() { return { name: this.spec.name + (this.wrecked ? " · wrecked" : ""), kmh: this.speed * 3.6, max: this.spec.maxV * 3.6, health: this.health }; }

  hud() {
    return `${this.spec.name} · <b>${Math.round(this.speed * 3.6)}</b> km/h · <span style="color:${this.health > 50 ? "#9be37a" : this.health > 20 ? "#f5c04a" : "#ff6b5b"}">${Math.round(this.health)}%</span>${this.wrecked ? " · WRECKED" : ""}`;
  }

  /** flip back onto the wheels */
  rightUp() {
    const t = this.body.translation();
    this.body.setTranslation({ x: t.x, y: t.y + 1.5, z: t.z }, true);
    this.body.setRotation(_q.setFromAxisAngle(_v.set(0, 1, 0), this.heading), true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
  }

  dispose() {
    impactHandlers.delete(this.collider.handle);
    world.removeVehicleController(this.ctrl);
    world.removeRigidBody(this.body);
    this.scene.remove(this.root);
  }
}

/** a parked/AI copy of a drivable car's look: model, scale and paint, in a group (nose → +z) */
export function carVisual(specKey: string): THREE.Object3D {
  const spec = CAR_SPECS[specKey] ?? CAR_SPECS.compact;
  const m = buildCarModel(spec);
  repaint(m, spec);
  const g = new THREE.Group(); g.add(m);
  g.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}
