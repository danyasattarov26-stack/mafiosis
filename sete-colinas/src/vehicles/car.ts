// Drivable car on Rapier's raycast vehicle: engine and brakes per wheel, speed-sensitive steering,
// handbrake drift (rear grip drops), suspension pitch/roll for weight transfer, impact damage and wrecks.
import { sfx } from "../game/audio";
import { rdObject, type RdName } from "../world/rdCars";
import * as THREE from "three";
import type RAPIER from "@dimforge/rapier3d-compat";
import { R, world, groups, G_VEHICLE, G_STATIC, G_PLAYER, G_PED, impactHandlers, retire } from "../core/physics";
import { instance, fitObject, ModelKey } from "../core/assets";
import type { Tune } from "./tuning";
import type { Input } from "../core/input";
import { heightAt } from "../world/heightmap";
import { clamp, damp } from "../core/math";
import { CAR_SCALE } from "../world/kits";
import { pesado } from "./pesados";
import { makeCarro, WHEEL_NODES, LOOSE, type CarroModel, type Livery } from "./carros";

export interface CarSpec {
  name: string; model: ModelKey; mass: number; power: number; maxV: number; grip: number; steer: number;
  stiffness: number; damping: number; rearDrive: number; paint?: [number, number]; siren?: boolean; scale?: number;
  /** a Road Dodger 3D body instead of a model file, with its paint */
  rd?: RdName; rdPaint?: number;
  /** a realistic body (vehicles/carros.ts), its livery and factory colour */
  carro?: string; livery?: Livery; colour?: number;
  /** a lorry or bus body (vehicles/pesados.ts) */
  heavy?: string;
  /** models without wheel nodes: turn by yaw, scale to this length (m); wheels at ±track/2, front z, rear z, radius */
  /** from the workshop: braking, and how much of a knock gets through */
  brakes?: number; tough?: number;
  fit?: { len: number; yaw: number; track: number; front: number; rear: number; r: number };
}
export const CAR_SPECS: Record<string, CarSpec> = {
  compact: { name: "Compact", carro: "urban", colour: 0x8d1f1f, model: "sedan", mass: 1150, power: 7560, maxV: 44, grip: 2.2, steer: 0.6, stiffness: 28, damping: 3.2, rearDrive: 0 },
  sports: { name: "Sports", carro: "trinity", colour: 0x1f4f9a, model: "sports", mass: 1200, power: 14760, maxV: 68, grip: 3.0, steer: 0.5, stiffness: 42, damping: 4.4, rearDrive: 1 },
  taxi: { name: "Táxi", carro: "kiri94", livery: "taxi", model: "taxi", mass: 1300, power: 8640, maxV: 48, grip: 2.3, steer: 0.58, stiffness: 30, damping: 3.4, rearDrive: 0.5, paint: [0x15171a, 0x2f8f4e] },
  police: { name: "Polícia", carro: "cophatch", livery: "police", model: "police", mass: 1400, power: 12600, maxV: 62, grip: 2.7, steer: 0.55, stiffness: 36, damping: 4, rearDrive: 1, siren: true },
  van: { name: "Van", carro: "shvan", colour: 0xe8e8e8, model: "van", mass: 2100, power: 9360, maxV: 36, grip: 1.9, steer: 0.55, stiffness: 24, damping: 3, rearDrive: 1 },
  coupe: { name: "Faísca GT", carro: "stinger", colour: 0xc9a227, model: "coupe", mass: 1150, power: 13000, maxV: 78, grip: 3.3, steer: 0.5, stiffness: 46, damping: 4.6, rearDrive: 1,
    fit: { len: 4.3, yaw: Math.PI / 2, track: 1.5, front: 1.33, rear: -1.16, r: 0.33 } },
  truck: { name: "Camião", heavy: "delivery", model: "truck", mass: 5200, power: 16000, maxV: 30, grip: 1.8, steer: 0.45, stiffness: 22, damping: 3, rearDrive: 1, scale: 1.45 },
  delivery: { name: "Carrinha de entregas", carro: "lct", colour: 0xe8e8ea, model: "delivery", mass: 3800, power: 12500, maxV: 33, grip: 1.9, steer: 0.5, stiffness: 22, damping: 3, rearDrive: 1, scale: 1.3 },
  garbage: { name: "Camião do lixo", heavy: "garbage", model: "garbage", mass: 7000, power: 18000, maxV: 26, grip: 1.8, steer: 0.42, stiffness: 22, damping: 3, rearDrive: 1, scale: 1.5 },
  ambulance: { name: "Ambulância", carro: "ambulance", livery: "ambulance", model: "ambulance", mass: 3200, power: 13000, maxV: 45, grip: 2.1, steer: 0.52, stiffness: 26, damping: 3.2, rearDrive: 1, scale: 1.2, siren: true },
  apex: { name: "Apex GT", carro: "cheetah", colour: 0xb01212, model: "sedan", rd: "super", rdPaint: 0xd63a34, mass: 1250, power: 15500, maxV: 74, grip: 3.2, steer: 0.5, stiffness: 44, damping: 4.4, rearDrive: 1 },
  wedge: { name: "Wedge V12", carro: "saba", colour: 0xe07b10, model: "sedan", rd: "wedge", rdPaint: 0xf0be28, mass: 1350, power: 16500, maxV: 76, grip: 3.1, steer: 0.48, stiffness: 44, damping: 4.4, rearDrive: 1 },
  brute: { name: "Brute 70", carro: "mv6", colour: 0x2f5a3e, model: "sedan", rd: "muscle", rdPaint: 0x2f8a5e, mass: 1500, power: 15000, maxV: 66, grip: 2.6, steer: 0.5, stiffness: 36, damping: 3.8, rearDrive: 1 },
  kestrel: { name: "Kestrel R", carro: "asti", colour: 0xe8e8ec, model: "sedan", rd: "hatch", rdPaint: 0xe8e8ec, mass: 1050, power: 10500, maxV: 58, grip: 3.0, steer: 0.62, stiffness: 40, damping: 4.2, rearDrive: 0.5 },
  volt: { name: "Volt EV", carro: "kiri10", colour: 0x3f5f7a, model: "sedan", rd: "volt", rdPaint: 0x965cde, mass: 1700, power: 15000, maxV: 64, grip: 2.9, steer: 0.55, stiffness: 38, damping: 4, rearDrive: 0.5 },
  ranger: { name: "Ranger 4x4", carro: "copsuv", colour: 0x3a4a5a, model: "sedan", rd: "pickup", rdPaint: 0x3a5a8a, mass: 2100, power: 12000, maxV: 50, grip: 2.4, steer: 0.55, stiffness: 26, damping: 3.2, rearDrive: 0.5 },
  race: { name: "Bólide", carro: "roadster", colour: 0x173a8a, model: "race", mass: 950, power: 19000, maxV: 88, grip: 3.9, steer: 0.46, stiffness: 56, damping: 5, rearDrive: 1, scale: 1.15 },
  raceFuture: { name: "Protótipo LMP", carro: "jdm", colour: 0x5a6a7a, model: "raceFuture", mass: 900, power: 21000, maxV: 96, grip: 4.1, steer: 0.44, stiffness: 58, damping: 5.2, rearDrive: 1, scale: 1.15 },
  sedan70: { name: "Clássico 70", carro: "sanremo", colour: 0x6b1f1f, model: "sedan70", mass: 1250, power: 8200, maxV: 46, grip: 2.0, steer: 0.56, stiffness: 24, damping: 2.8, rearDrive: 1, scale: 0.8 },
  bus: { name: "Autocarro", heavy: "bus", model: "bus", mass: 16000, power: 42000, maxV: 24, grip: 1.7, steer: 0.36, stiffness: 20, damping: 3, rearDrive: 1, scale: 0.8 },
  boxvan: { name: "Furgão", carro: "armored", colour: 0x2c3a34, model: "boxvan", mass: 3000, power: 11000, maxV: 34, grip: 1.9, steer: 0.5, stiffness: 22, damping: 3, rearDrive: 1, scale: 0.8 },
  suv: { name: "SUV", carro: "copsuv", colour: 0x22252a, model: "suv", mass: 1900, power: 11160, maxV: 46, grip: 2.4, steer: 0.55, stiffness: 26, damping: 3.2, rearDrive: 0.5 },
  milano: { name: "Milano", carro: "milano", colour: 0xe6e6e6, model: "sedan", mass: 1000, power: 7000, maxV: 45, grip: 2.2, steer: 0.62, stiffness: 28, damping: 3.2, rearDrive: 0 },
  mini: { name: "Lasley", carro: "lasley", colour: 0x24502f, model: "sedan", mass: 720, power: 5200, maxV: 40, grip: 2.3, steer: 0.66, stiffness: 30, damping: 3.4, rearDrive: 0 },
  micro: { name: "Compact 2", carro: "compact", colour: 0xd8d8d8, model: "sedan", mass: 800, power: 5200, maxV: 38, grip: 2.1, steer: 0.7, stiffness: 30, damping: 3.4, rearDrive: 1 },
  ace: { name: "Ace", carro: "ace", colour: 0x9a1f1f, model: "sedan", mass: 1150, power: 7600, maxV: 46, grip: 2.3, steer: 0.6, stiffness: 28, damping: 3.2, rearDrive: 0 },
  tozzo: { name: "Tozzo", carro: "tozzo", colour: 0x5a6068, model: "sedan", mass: 1450, power: 12000, maxV: 62, grip: 2.7, steer: 0.55, stiffness: 34, damping: 3.8, rearDrive: 1 },
  sigil: { name: "Sigil", carro: "sigil", colour: 0x17181b, model: "sedan", mass: 1500, power: 11500, maxV: 60, grip: 2.6, steer: 0.55, stiffness: 32, damping: 3.6, rearDrive: 1 },
  kiri: { name: "Kiri 94", carro: "kiri94", colour: 0xd0d0d0, model: "sedan", mass: 1200, power: 8200, maxV: 50, grip: 2.3, steer: 0.58, stiffness: 28, damping: 3.2, rearDrive: 0 },
  libeccio: { name: "Libeccio", carro: "libeccio", colour: 0x1f3d2a, model: "sedan", mass: 1150, power: 9500, maxV: 56, grip: 2.6, steer: 0.56, stiffness: 32, damping: 3.6, rearDrive: 1 },
  miner: { name: "Miner", carro: "miner", colour: 0xe0d9c4, model: "sedan", mass: 1000, power: 5600, maxV: 36, grip: 2.0, steer: 0.6, stiffness: 24, damping: 3, rearDrive: 1 },
  jipe: { name: "Polícia 4x4", carro: "copsuv", livery: "police", model: "police", mass: 2000, power: 14000, maxV: 55, grip: 2.6, steer: 0.55, stiffness: 28, damping: 3.4, rearDrive: 0.5, siren: true },
};
/** 1 on a dry road, less when it rains */
export const road = { grip: 1 };
/** traffic model key → spec */
export const SPEC_FOR_TRAFFIC: Record<string, string> = { car_sedan: "compact", "car_hatchback-sports": "sports", car_taxi: "taxi", car_police: "police", car_van: "van", car_suv: "suv", car_truck: "truck", car_delivery: "delivery", "car_garbage-truck": "garbage", car_ambulance: "ambulance", rd_super: "apex", rd_wedge: "wedge", rd_muscle: "brute", rd_hatch: "kestrel", rd_volt: "volt", rd_pickup: "ranger", coupe: "coupe", car_race: "race", "car_race-future": "raceFuture", sedan70: "sedan70", boxvan: "boxvan", race: "race", raceFuture: "raceFuture", bus: "bus" };

const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _qs = new THREE.Quaternion(), _qr = new THREE.Quaternion(), _qc = new THREE.Quaternion(), _ax = new THREE.Vector3();
const REST = 0.32;
const WHEELS = ["wheel-front-left", "wheel-front-right", "wheel-back-left", "wheel-back-right"];

/** Lisbon taxi: the Kenney yellow becomes black, with the green roof light left as is. */
/** the car's visual model, scaled to size (shared by drivable cars and traffic) */
export function buildCarModel(spec: CarSpec, colour?: number, out?: { carro: CarroModel | null }): THREE.Object3D {
  const real = spec.carro ? makeCarro(spec.carro, colour ?? spec.colour ?? 0x888888, spec.livery) : null;
  if (out) out.carro = real;
  if (real) return real.root;
  const big = spec.heavy ? pesado(spec.heavy) : null; if (big) return big;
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
  spec: CarSpec; key = "compact"; tune: Tune | null = null; private sunk = 0;
  wheels: (THREE.Object3D | null)[] = [];
  wheelBase: THREE.Vector3[] = [];
  radius = 0.36;
  size = new THREE.Vector3(1.9, 1.5, 4.3);
  health = 100;
  wrecked = false;
  driven = false;
  speed = 0;
  private steerAng = 0;
  /** the realistic body, if it has one */
  carro: CarroModel | null = null;
  /** panels knocked off, still tumbling */
  private debris: { o: THREE.Object3D; v: THREE.Vector3; w: THREE.Vector3; t: number }[] = [];
  private loose = new Set<string>(LOOSE);
  private localHit = new THREE.Vector3();
  private vPrev = new THREE.Vector3();
  private dents = 0;
  braking = false; lightsOn = false;
  private smoke: THREE.Mesh;
  private siren: THREE.PointLight | null = null;
  sirenOn = false;
  onCrash: ((force: number) => void) | null = null;

  constructor(private scene: THREE.Scene, specKey: string, x: number, y: number, z: number, yaw: number, colour?: number) {
    this.key = CAR_SPECS[specKey] ? specKey : "compact"; this.spec = CAR_SPECS[this.key];
    const made: { carro: CarroModel | null } = { carro: null };
    const m = buildCarModel(this.spec, colour, made);
    this.carro = made.carro;
    const fit = this.spec.fit;
    m.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(m);
    box.getSize(this.size);
    if (!this.carro) repaint(m, this.spec);
    m.traverse((o) => { if ((o as THREE.Mesh).isMesh && !((o as THREE.Mesh).material as THREE.Material).transparent) { o.castShadow = true; o.receiveShadow = true; } });
    this.root.add(m);
    for (const n of WHEELS) {
      const w = m.getObjectByName(this.carro ? WHEEL_NODES[WHEELS.indexOf(n)] : n) ?? null;
      // Kenney wheel meshes sit off their node's origin: re-centre so they spin about the hub
      const wm = this.carro ? null : (w as THREE.Mesh | null);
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
    const comY = this.radius * (this.spec.heavy ? 0.9 : 1.15);
    this.body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(x, y, z).setRotation(_q.setFromAxisAngle(_v.set(0, 1, 0), yaw))
      .setAdditionalMassProperties(mass, { x: 0, y: comY, z: this.spec.heavy ? (this.wheelBase[0].z + this.wheelBase[2].z) / 2 : 0.05 }, { x: mass * (h * h + l * l) / 12, y: mass * (w * w + l * l) / 12, z: mass * (w * w + h * h) / 12 }, { x: 0, y: 0, z: 0, w: 1 })
      .setLinearDamping(0.05).setAngularDamping(0.6).setCanSleep(true).setCcdEnabled(true));
    const bottom = this.radius * 0.8, top = h * 0.92;
    this.collider = world.createCollider(R.ColliderDesc.cuboid(w * 0.46, (top - bottom) / 2, l * 0.48).setTranslation(0, (top + bottom) / 2, 0)
      .setDensity(0).setFriction(0.4).setRestitution(0.1)
      .setCollisionGroups(groups(G_VEHICLE, G_STATIC | G_VEHICLE | G_PLAYER | G_PED)).setSolverGroups(groups(G_VEHICLE, G_STATIC | G_VEHICLE))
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

  /** something hit us: the next few steps show how much speed it cost, which is how hard the crash was */
  private impact(_force: number) {
    if (this.hitT > 0) return;
    this.hitT = 0.07; this.hitV.copy(this.vPrev); this.hitDv = 0;
  }
  private hitT = 0; private hitDv = 0; private hitV = new THREE.Vector3(); private hitDir = new THREE.Vector3();
  private crashStep(dt: number) {
    const v = this.body.linvel(), dx = v.x - this.hitV.x, dy = v.y - this.hitV.y, dz = v.z - this.hitV.z, dv = Math.hypot(dx, dy * 0.8, dz);
    if (dv > this.hitDv) { this.hitDv = dv; this.hitDir.set(dx, 0, dz); }
    if ((this.hitT -= dt) > 0 || this.hitDv < 1.4) return;
    const hit = this.hitDv, p = this.body.translation();
    this.hurt(Math.max(0, hit - 2.5) * 1.5);
    this.damage(hit);
    this.onCrash?.(hit); sfx.crash(hit * 0.9, p.x, p.z);
  }
  /** worn down by crashes a car stalls and smokes; it only burns if it's shot or blown up */
  private hurt(dmg: number, burns = false) {
    this.health = Math.max(0, this.health - dmg * (this.spec.tough ?? 1));
    if (this.health > 0) return;
    if (burns && !this.wrecked) this.wreck(); else this.stalled = true;
  }
  /** the engine is dead */
  stalled = false;
  /** lean of each wheel after knocks, radians, and how much the steering pulls to one side */
  private camber = [0, 0, 0, 0]; private pull = 0;

  /** crush the bodywork where it was hit; hard hits crack the glass, bend wheels and knock panels off */
  private damage(dv: number) {
    if (!this.carro || dv < 2) return;
    this.localHit.copy(this.hitDir).applyQuaternion(this.quat.invert()); this.localHit.y = 0; // which way the car was thrown tells where it was hit
    if (this.localHit.lengthSq() < 0.05) this.localHit.set(0, 0, -1);
    this.localHit.normalize().negate();
    const front = this.localHit.z, side = this.localHit.x;
    if (this.upsideDown && dv > 3) this.crush(Math.min(0.3, dv * 0.022)); // landed on its roof
    if (this.dents < 24) { this.dents++; this.dent(Math.min(0.42, 0.03 + dv * 0.02), 0.6 + Math.min(0.7, dv * 0.045)); }
    if (dv > 6.5) this.drop(front > 0.5 ? "bumperF" : front < -0.5 ? "bumperR" : "");
    if (dv > 12 && front > 0.4) this.drop("hood");
    if (dv > 13) { const g = this.carro.root.getObjectByName("glass"); if (g) g.visible = false; }
    if (dv > 7) { // the nearest wheel is knocked out of line
      const i = (front > 0 ? 0 : 2) + (side > 0 ? 0 : 1), k = Math.min(0.16, dv * 0.007);
      this.camber[i] = Math.max(-0.22, Math.min(0.22, this.camber[i] + (i % 2 ? k : -k)));
      if (i < 2) this.pull = Math.max(-0.06, Math.min(0.06, this.pull + (i % 2 ? -k : k) * 0.25));
    }
  }
  /** push the panels near the hit inwards (each damaged car gets its own copy of the shape) */
  private dent(depth: number, radius = 0.85) {
    const at = new THREE.Vector3(this.localHit.x * this.size.x * 0.5, this.radius + 0.3 + Math.random() * 0.25, this.localHit.z * this.size.z * 0.5);
    at.x += (Math.random() - 0.5) * this.size.x * 0.5 * Math.abs(this.localHit.z);
    const R2 = radius * radius, inX = -this.localHit.x, inZ = -this.localHit.z;
    for (const c of this.carro!.root.children) {
      if (/^wheel/.test(c.name)) continue;
      c.traverse((o) => {
        const m = o as THREE.Mesh; if (!m.isMesh) return;
        const u = m.userData as { own?: boolean; p0?: Float32Array }; let P = m.geometry.attributes.position as THREE.BufferAttribute, hit = false;
        for (let i = 0; i < P.count; i++) {
          const dx = P.getX(i) - at.x, dy = P.getY(i) - at.y, dz = P.getZ(i) - at.z, d = dx * dx + dy * dy + dz * dz;
          if (d > R2) continue;
          if (!u.own) { m.geometry = m.geometry.clone(); u.own = true; u.p0 = Float32Array.from({ length: P.count * 3 }, (_, j) => P.getComponent(Math.floor(j / 3), j % 3)); P = m.geometry.attributes.position as THREE.BufferAttribute; }
          const f = (1 - d / R2) ** 2 * depth * (0.75 + 0.5 * Math.abs(Math.sin(P.getX(i) * 23 + P.getY(i) * 31 + P.getZ(i) * 17)));
          let x = P.getX(i) + inX * f - u.p0![i * 3], y = P.getY(i) - f * 0.15 - u.p0![i * 3 + 1], z = P.getZ(i) + inZ * f - u.p0![i * 3 + 2];
          const l = Math.hypot(x, y, z), c = l > 0.55 ? 0.55 / l : 1; // sheet metal only folds so far
          P.setXYZ(i, u.p0![i * 3] + x * c, u.p0![i * 3 + 1] + y * c, u.p0![i * 3 + 2] + z * c); hit = true;
        }
        if (hit) { P.needsUpdate = true; m.geometry.computeVertexNormals(); }
      });
    }
  }
  /** the roof folds down over the cabin */
  private crush(by: number) {
    const y0 = this.size.y * 0.62, y1 = this.size.y; if (this.dents > 30) return; this.dents += 4;
    for (const c of this.carro!.root.children) { if (/^wheel/.test(c.name)) continue; c.traverse((o) => {
      const m = o as THREE.Mesh; if (!m.isMesh) return; const u = m.userData as { own?: boolean; p0?: Float32Array }; let P = m.geometry.attributes.position as THREE.BufferAttribute, hit = false;
      for (let i = 0; i < P.count; i++) { const y = P.getY(i); if (y < y0) continue; if (!u.own) { m.geometry = m.geometry.clone(); u.own = true; u.p0 = Float32Array.from({ length: P.count * 3 }, (_, j) => P.getComponent(Math.floor(j / 3), j % 3)); P = m.geometry.attributes.position as THREE.BufferAttribute; } const k = Math.min(1, (y - y0) / (y1 - y0)); P.setY(i, y - k * by * (0.7 + 0.6 * Math.abs(Math.sin(P.getX(i) * 5.1 + P.getZ(i) * 2.3)))); hit = true; }
      if (hit) { P.needsUpdate = true; m.geometry.computeVertexNormals(); } }); }
  }
  /** a panel comes off and tumbles down the road */
  private drop(part: string) {
    if (!this.loose.delete(part)) return;
    const o = this.carro!.root.getObjectByName(part); if (!o) return;
    const c = new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3()), v = this.body.linvel(), g = new THREE.Group();
    g.position.copy(c); this.scene.add(g); g.attach(o);
    const out = c.clone().sub(this.root.position).setY(0).normalize();
    this.debris.push({ o: g, v: new THREE.Vector3(v.x * 0.8 + out.x * 2, 2.5 + Math.random() * 2, v.z * 0.8 + out.z * 2), w: new THREE.Vector3(Math.random() * 8 - 4, Math.random() * 6 - 3, Math.random() * 8 - 4), t: 0 });
  }
  private updateDebris(dt: number) {
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i]; d.t += dt;
      if (d.t > 30) { this.scene.remove(d.o); this.debris.splice(i, 1); continue; }
      if (d.v.lengthSq() === 0) continue;
      d.v.y -= 9.8 * dt; d.o.position.addScaledVector(d.v, dt); d.o.rotateX(d.w.x * dt); d.o.rotateY(d.w.y * dt); d.o.rotateZ(d.w.z * dt);
      const g = heightAt(d.o.position.x, d.o.position.z) + 0.12;
      if (d.o.position.y < g) { d.o.position.y = g; d.v.y = Math.abs(d.v.y) > 1 ? -d.v.y * 0.3 : 0; const k = Math.exp(-dt * 7); d.v.x *= k; d.v.z *= k; d.w.multiplyScalar(k); if (Math.hypot(d.v.x, d.v.z) < 0.15 && d.v.y === 0) d.v.set(0, 0, 0); }
    }
  }

  /** damage from something the physics engine doesn't report (traffic rammed out of the pool) */
  impactExternal(dmg: number, burns = true) { if (!burns) this.damage(dmg); this.hurt(Math.min(12, dmg * 0.4), burns); }

  wreck() {
    this.wrecked = true;
    if (this.carro) { this.localHit.set(0, 0, 1); this.drop("hood"); this.dent(0.3, 1.2); }
    this.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m !== this.smoke && !(m.material as THREE.Material).transparent) { const mat = (m.material as THREE.MeshStandardMaterial).clone(); mat.color = new THREE.Color(0x2a2a2a); m.material = mat; }
    });
  }

  get pos() { const t = this.body.translation(); return _v.set(t.x, t.y, t.z); }
  get position() { const t = this.body.translation(); return new THREE.Vector3(t.x, t.y, t.z); }
  get quat() { const r = this.body.rotation(); return new THREE.Quaternion(r.x, r.y, r.z, r.w); }
  get heading() { const f = new THREE.Vector3(0, 0, 1).applyQuaternion(this.quat); return Math.atan2(f.x, f.z); }
  get roll() { const r = new THREE.Vector3(-1, 0, 0).applyQuaternion(this.quat); return Math.asin(clamp(r.y, -1, 1)); }
  get upsideDown() { return new THREE.Vector3(0, 1, 0).applyQuaternion(this.quat).y < 0.2; }
  /** where the driver gets out (left side) */
  /** sit the body this much closer to its wheels */
  lower(d: number) { this.sunk = d; this.wheelBase.forEach((p, i) => { this.ctrl.setWheelChassisConnectionPointCs(i, { x: p.x, y: p.y + REST * 0.6 + d, z: p.z }); this.ctrl.setWheelSuspensionStiffness(i, this.spec.stiffness); }); this.body.wakeUp(); }
  exitPoint() { return new THREE.Vector3(this.size.x / 2 + 0.9, 0, 0.3).applyQuaternion(this.quat).add(this.position); }

  update(dt: number, input: Input | null) {
    const c = this.driven && !this.wrecked ? input : null;
    const fit = this.stalled ? 0 : 0.6 + 0.4 * Math.min(1, this.health / 60); // a battered engine pulls less
    const v = this.ctrl.currentVehicleSpeed();
    this.speed = Math.abs(v);
    let throttle = c ? c.throttle : 0, brake = c ? c.brake : 0;
    const hb = c ? c.handbrake : !this.driven;
    // S brakes while rolling forward, then reverses
    let reverse = 0;
    if (brake > 0 && v < 1.5) { reverse = brake; brake = 0; }
    if (throttle > 0 && v < -1.5) { brake = throttle; throttle = 0; }
    const over = this.speed > this.spec.maxV ? 0 : 1;
    const force = (throttle - reverse * 0.5) * this.spec.power * over * fit;
    const steerIn = c ? -c.steer : 0;
    this.body.enableCcd(this.speed > 8);
    const maxSteer = this.spec.steer / (1 + this.speed / 16);
    this.steerAng = damp(this.steerAng, steerIn * maxSteer, 8, dt);
    const rd = this.spec.rearDrive;
    for (let i = 0; i < 4; i++) {
      const front = i < 2;
      this.ctrl.setWheelSteering(i, front ? this.steerAng + this.pull : 0);
      this.ctrl.setWheelEngineForce(i, (force * (front ? 1 - rd : rd)) / 2);
      const b = brake * this.spec.mass * 9 * (this.spec.brakes ?? 1) + (hb && !front ? this.spec.mass * 7 : 0) + ((!c && this.speed < 3) || (!throttle && !reverse && this.speed < 0.9) ? this.spec.mass * 3 : 0); // stopped with your feet off: it holds itself on a hill
      this.ctrl.setWheelBrake(i, b / 400);
      // handbrake: the rear lets go and the car slides
      this.ctrl.setWheelFrictionSlip(i, (!front && hb && c ? 0.5 : 1) * this.spec.grip * road.grip);
    }
    this.ctrl.updateVehicle(dt, undefined, groups(0x8000, G_STATIC), (col) => col.handle !== this.collider.handle);
    // keep it from flipping too easily (arcade): a little roll stabiliser
    const av = this.body.angvel();
    if ((this.ctrl.wheelIsInContact(0) || this.ctrl.wheelIsInContact(2)) && Math.abs(this.roll) < 0.35) this.body.setAngvel({ x: av.x * 0.985, y: av.y, z: av.z * 0.985 }, true);
    if (this.hitT > 0) this.crashStep(dt);
    const lv = this.body.linvel(); this.vPrev.set(lv.x, lv.y, lv.z);
    if (this.debris.length) this.updateDebris(dt);
    this.braking = brake > 0 || reverse > 0;
    if (this.carro) {
      if (this.carro.brake) this.carro.brake.emissiveIntensity = this.wrecked ? 0 : this.braking ? 4 : this.lightsOn ? 0.9 : 0;
      if (this.carro.head) this.carro.head.emissiveIntensity = this.lightsOn && !this.wrecked ? 3 : 0;
    }
    // visuals
    const t = this.body.translation(), r = this.body.rotation();
    this.root.position.set(t.x, t.y, t.z);
    this.root.quaternion.set(r.x, r.y, r.z, r.w);
    this.wheels.forEach((w, i) => {
      if (!w) return;
      const u = w.userData as { y0?: number; q0?: THREE.Quaternion; sy?: number };
      if (u.q0 === undefined) { u.y0 = w.position.y; u.q0 = w.quaternion.clone(); u.sy = w.parent!.getWorldScale(new THREE.Vector3()).y; }
      const susp = this.ctrl.wheelSuspensionLength(i) ?? REST * 0.6;
      w.position.y = u.y0! + (REST * 0.6 - susp + this.sunk) / Math.max(1e-3, u.sy!);
      _qs.setFromAxisAngle(_ax.set(0, 1, 0), i < 2 ? this.steerAng : 0);
      _qr.setFromAxisAngle(_ax.set(1, 0, 0), this.ctrl.wheelRotation(i) ?? 0);
      w.quaternion.copy(_qs); if (this.camber[i]) w.quaternion.multiply(_qc.setFromAxisAngle(_ax.set(0, 0, 1), this.camber[i])); w.quaternion.multiply(_qr).multiply(u.q0!);
    });
    const sm = this.smoke.material as THREE.MeshBasicMaterial;
    sm.opacity = this.health < 40 ? (1 - this.health / 40) * 0.6 * (0.6 + 0.4 * Math.sin(performance.now() * 0.01)) : 0;
    this.smoke.scale.setScalar(1 + (performance.now() % 600) / 400);
    if (this.siren) this.siren.intensity = this.sirenOn ? (Math.sin(performance.now() * 0.02) > 0 ? 30 : 0) : 0;
    if (this.siren && this.sirenOn) this.siren.color.setHex(Math.sin(performance.now() * 0.01) > 0 ? 0x3060ff : 0xff2020);
  }

  stats() { return { name: this.spec.name + (this.wrecked ? " · wrecked" : this.stalled ? " · engine dead" : ""), kmh: this.speed * 3.6, max: this.spec.maxV * 3.6, health: this.health }; }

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
    this.body = retire(this.body);
    this.scene.remove(this.root);
    for (const d of this.debris) this.scene.remove(d.o);
  }
}

/** a parked/AI copy of a drivable car's look: model, scale and paint, in a group (nose → +z) */
export function carVisual(specKey: string): THREE.Object3D {
  const spec = CAR_SPECS[specKey] ?? CAR_SPECS.compact;
  const m = buildCarModel(spec);
  if (!spec.carro) repaint(m, spec);
  const g = new THREE.Group(); g.add(m);
  g.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}
