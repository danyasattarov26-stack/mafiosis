// The kids' roller coaster in Parque Marechal Carmona (Cascais Wonderland): a low orange-red steel track
// with a chain lift, a few bunny hills and two turns, a five-car train run on energy (gravity, rolling drag,
// chain, brakes), a station with a queue, riders who throw their hands up on the drops, and a red fence
// hung with Cascais banners.
import * as THREE from "three";
import { heightAt } from "./heightmap";
import { Loop, sfx } from "../game/audio";
import { reserve } from "./cityGen";
import { addStaticBox } from "./chunks";
import { CIVILIANS, Person, folkLoaded } from "../game/folk";

const std = (color: number, o: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.55, ...o });
const RAIL = 0xe2492c, CARS = [0x2f7fe0, 0xf2c21b, 0x2bb06a, 0xe23d8a, 0x8a4ad7];
const N_CARS = 5, CAR_GAP = 1.55, STATION_S = 3, DWELL = 8, LIFT_V = 1.8, BRAKE_V = 1.4;

function bannerTexture() {
  const c = document.createElement("canvas"); c.width = 256; c.height = 512;
  const g = c.getContext("2d")!;
  g.fillStyle = "#f6f3ea"; g.fillRect(0, 0, 256, 512);
  g.fillStyle = "#1d4fa0"; g.fillRect(0, 0, 256, 70); g.fillRect(0, 442, 256, 70);
  g.save(); g.translate(128, 256); g.rotate(-Math.PI / 2);
  g.fillStyle = "#1d4fa0"; g.font = "900 78px Georgia, serif"; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText("CASCAIS", 0, -20);
  g.fillStyle = "#c22b2b"; g.font = "700 34px Georgia, serif"; g.fillText("✦ WONDERLAND ✦", 0, 46);
  g.restore();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export interface Coaster {
  group: THREE.Group;
  /** where you board, and the way in */
  station: { x: number; z: number };
  /** train at the platform with its doors open */
  boarding: () => boolean;
  /** the front car, for riding along */
  seat: (out: THREE.Vector3) => { heading: number; speed: number; pitch: number };
  riding: boolean;
  /** spots people head for: the queue */
  queue: { x: number; z: number };
  update: (dt: number, near: boolean) => void;
}

export function buildCoaster(cx: number, cz: number, yaw: number): Coaster {
  const g = new THREE.Group();
  const y0 = heightAt(cx, cz);
  g.position.set(cx, y0, cz); g.rotation.y = yaw;
  reserve(cx, cz, 38, 22, yaw);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const W = (lx: number, lz: number) => ({ x: cx + lx * c + lz * s, z: cz - lx * s + lz * c });
  const groundL = (lx: number, lz: number) => { const w = W(lx, lz); return heightAt(w.x, w.z) - y0; };

  // ---- the track: station straight, chain lift, a turn at the top, three bunny hills, the far turn home
  const pts = [
    [-9, 1.1, 6], [-3, 1.1, 6], [3, 1.1, 6], // station
    [8, 2.0, 6], [12, 4.6, 5.4], [14.6, 6.0, 3.6], [15.6, 6.0, 0], [14.4, 5.4, -3.6], // lift and top turn
    [10, 1.2, -6], [5.5, 3.4, -6.2], [1, 1.1, -6], [-3.5, 2.8, -6.2], [-8, 1.2, -5.8], // drop and hills
    [-12.6, 2.2, -4], [-14.6, 2.6, 0], [-13, 1.6, 4.2], // far turn
  ].map(([x, y, z]) => new THREE.Vector3(x, y, z));
  const curve = new THREE.CatmullRomCurve3(pts, true, "centripetal", 0.5);
  const L = curve.getLength();
  const N = 360;
  const P: THREE.Vector3[] = [], T: THREE.Vector3[] = [], S: THREE.Vector3[] = [];
  const UP = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < N; i++) {
    const u = i / N, p = curve.getPointAt(u), t = curve.getTangentAt(u);
    P.push(p); T.push(t); S.push(new THREE.Vector3().crossVectors(t, UP).normalize());
  }
  const railMat = std(RAIL, { metalness: 0.4, roughness: 0.4 });
  for (const off of [-0.42, 0.42]) {
    const rc = new THREE.CatmullRomCurve3(P.map((p, i) => p.clone().addScaledVector(S[i], off)), true);
    const m = new THREE.Mesh(new THREE.TubeGeometry(rc, 600, 0.07, 6, true), railMat); m.castShadow = true; g.add(m);
  }
  const spine = new THREE.CatmullRomCurve3(P.map((p) => p.clone().setY(p.y - 0.28)), true);
  const sp = new THREE.Mesh(new THREE.TubeGeometry(spine, 600, 0.13, 6, true), railMat); sp.castShadow = true; g.add(sp);
  // cross ties every ~0.9 m and supports every ~2.6 m (instanced)
  const ties = new THREE.InstancedMesh(new THREE.BoxGeometry(1.05, 0.08, 0.12), std(0x9a2a1c, { metalness: 0.3 }), N);
  const posts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.11, 0.13, 1, 6).translate(0, 0.5, 0), railMat, 120);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), SC = new THREE.Vector3(1, 1, 1), BX = new THREE.Matrix4();
  ties.count = 0; posts.count = 0;
  let nextTie = 0, nextPost = 0;
  for (let i = 0; i < N; i++) {
    const d = (i / N) * L;
    if (d >= nextTie) {
      nextTie += 0.9;
      BX.makeBasis(S[i], new THREE.Vector3().crossVectors(T[i], S[i]).normalize(), T[i]);
      Q.setFromRotationMatrix(BX);
      ties.setMatrixAt(ties.count++, M.compose(V.copy(P[i]).addScaledVector(UP, -0.1), Q, SC));
    }
    if (d >= nextPost && posts.count < 120) {
      nextPost += 2.6;
      const gy = groundL(P[i].x, P[i].z), h = P[i].y - 0.3 - gy;
      if (h > 0.15) posts.setMatrixAt(posts.count++, M.compose(V.set(P[i].x, gy, P[i].z), Q.identity(), new THREE.Vector3(1, h, 1)));
    }
  }
  for (const m of [ties, posts]) { m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere(); m.castShadow = true; g.add(m); }

  // ---- station: a deck along the straight, a striped canopy, a ticket booth
  const deck = new THREE.Mesh(new THREE.BoxGeometry(14, 0.6, 2.6), std(0x8a6a48)); deck.position.set(-3, 0.3, 8.3); g.add(deck);
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(14.4, 0.25, 5.2), std(0xf4f0e6)); canopy.position.set(-3, 3.9, 7.2); canopy.castShadow = true; g.add(canopy);
  for (let i = 0; i < 6; i++) { const st = new THREE.Mesh(new THREE.BoxGeometry(14.45, 0.27, 0.42), std(0xc22b2b)); st.position.set(-3, 3.9, 5.0 + i * 0.86); g.add(st); }
  for (const x of [-9.8, -3, 3.8]) for (const z of [4.8, 9.4]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 3.8, 6), std(0xe8e2d4)); p.position.set(x, 1.9, z); g.add(p); }
  const booth = new THREE.Mesh(new THREE.BoxGeometry(1.8, 2.4, 1.6), std(0x2f7fe0)); booth.position.set(6, 1.2, 9.6); g.add(booth);
  const sign = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.5, 1.7), new THREE.MeshStandardMaterial({ color: 0xffd84a, emissive: 0xffb020, emissiveIntensity: 0.8 })); sign.position.set(6, 2.65, 9.6); g.add(sign);
  const add = (lx: number, lz: number, hx: number, hy: number, hz: number) => { const w = W(lx, lz); addStaticBox({ x: w.x, y: y0 + hy, z: w.z, hx, hy, hz, rot: yaw }); };
  add(-3, 8.3, 7, 0.3, 1.3); add(6, 9.6, 0.9, 1.2, 0.8);

  // ---- red fence round the ride, with banners; open at the queue
  const fenceMat = std(0xc8261e);
  const rails = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.08, 0.06), fenceMat, 260);
  const fposts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.09, 1.15, 0.09).translate(0, 0.575, 0), fenceMat, 140);
  rails.count = 0; fposts.count = 0;
  const bannerMat = new THREE.MeshStandardMaterial({ map: bannerTexture(), roughness: 0.8, side: THREE.DoubleSide });
  const bannerGeo = new THREE.PlaneGeometry(0.75, 1.5);
  const FX = 18.5, FZ = 10.6;
  const corners = [[-FX, -FZ], [FX, -FZ], [FX, FZ], [-FX, FZ]];
  let nb = 0;
  for (let k = 0; k < 4; k++) {
    const [ax, az] = corners[k], [bx, bz] = corners[(k + 1) % 4];
    const len = Math.hypot(bx - ax, bz - az), n = Math.round(len / 2.2), ang = Math.atan2(bx - ax, bz - az);
    for (let i = 0; i < n; i++) {
      const f0 = i / n, f1 = (i + 1) / n, x0 = ax + (bx - ax) * f0, z0 = az + (bz - az) * f0, x1 = ax + (bx - ax) * f1, z1 = az + (bz - az) * f1;
      const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
      if (k === 2 && mx > 7.5 && mx < 11) continue; // gap: the way in, by the booth
      const gy = groundL(x0, z0);
      fposts.setMatrixAt(fposts.count++, M.compose(V.set(x0, gy, z0), Q.identity(), SC));
      Q.setFromAxisAngle(UP, ang + Math.PI / 2);
      for (const h of [0.45, 1.05]) rails.setMatrixAt(rails.count++, M.compose(V.set(mx, groundL(mx, mz) + h, mz), Q, new THREE.Vector3(len / n, 1, 1)));
      if (i % 2 === 0 && nb < 24) {
        nb++;
        const b = new THREE.Mesh(bannerGeo, bannerMat);
        b.position.set(mx, groundL(mx, mz) + 0.85, mz); b.rotation.y = ang + Math.PI / 2; g.add(b);
      }
      const w = W(mx, mz); addStaticBox({ x: w.x, y: y0 + gy + 0.6, z: w.z, hx: len / n / 2, hy: 0.6, hz: 0.05, rot: yaw + ang + Math.PI / 2 });
    }
  }
  for (const m of [rails, fposts]) { m.instanceMatrix.needsUpdate = true; m.computeBoundingSphere(); g.add(m); }

  // ---- the train
  const train: THREE.Group[] = [];
  const _snd = new THREE.Vector3();
  for (let i = 0; i < N_CARS; i++) {
    const car = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.55, 1.35), std(CARS[i], { roughness: 0.35, metalness: 0.2 })); body.position.y = 0.42; body.castShadow = true; car.add(body);
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.12, 0.9), std(0x222428)); seat.position.y = 0.62; car.add(seat);
    const back = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.5, 0.12), std(CARS[i])); back.position.set(0, 0.85, -0.62); car.add(back);
    const bar = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.04, 5, 10, Math.PI), std(0xdddddd, { metalness: 0.7 })); bar.position.set(0, 0.72, 0.38); bar.rotation.y = Math.PI / 2; bar.rotation.z = Math.PI / 2; car.add(bar);
    for (const sx of [-0.5, 0.5]) for (const sz of [-0.45, 0.45]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.12, 8), std(0x333333)); w.rotation.z = Math.PI / 2; w.position.set(sx, 0.08, sz); car.add(w); }
    if (i === 0) { // the front car's nose: a smiling face
      const nose = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 8, 0, Math.PI * 2, 0, Math.PI / 2), std(CARS[0])); nose.rotation.x = Math.PI / 2; nose.position.set(0, 0.42, 0.68); car.add(nose);
      for (const sx of [-0.2, 0.2]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 4), std(0x111111)); e.position.set(sx, 0.6, 0.98); car.add(e); }
    }
    g.add(car); train.push(car);
  }

  // ---- riders and the queue (folk characters, added once they've loaded)
  const riders: { p: Person; car: number }[] = [];
  const queue: Person[] = [];
  let people = false;
  const keys = () => CIVILIANS.filter((k) => folkLoaded(k));
  const addPeople = () => {
    const ks = keys();
    if (!ks.length) return;
    people = true;
    for (let i = 0; i < N_CARS; i++) {
      if (i === 2) continue; // an empty car now and then
      const p = new Person(ks[(i * 3) % ks.length], i % 2 ? 0.72 : 0.8); // kids and their parents
      const sc = i % 2 ? 0.72 : 0.8;
      p.pose.sit = 1; p.root.position.set(0, 0.68 - 0.93 * sc, -0.12);
      train[i].add(p.root); riders.push({ p, car: i });
    }
    for (let i = 0; i < 7; i++) {
      const p = new Person(ks[(i * 5 + 1) % ks.length], i % 3 === 0 ? 1 : 0.74);
      p.root.position.set(8.6 + (i % 2) * 0.5, groundL(9, 11.4 + i * 0.9), 11.6 + i * 0.95); p.root.rotation.y = Math.PI;
      p.pose.phase = i * 1.7;
      g.add(p.root); queue.push(p);
    }
  };

  // ---- running the train: s = arc length of the front car; the station is at STATION_S
  let sFront = STATION_S, v = 0, dwell = DWELL * 0.5, t = 0, lap = 0;
  const chain = new Loop("chain", 25); let screamed = false;
  const liftEnd = (() => { let best = 0, bi = 0; for (let i = 0; i < N; i++) if (P[i].y > best) { best = P[i].y; bi = i; } return (bi / N) * L; })();
  const wrap = (x: number) => ((x % L) + L) % L;
  const place = () => {
    for (let i = 0; i < N_CARS; i++) {
      const u = wrap(sFront - i * CAR_GAP) / L, p = curve.getPointAt(u), tg = curve.getTangentAt(u);
      const side = V.crossVectors(tg, UP).normalize(), up = new THREE.Vector3().crossVectors(side, tg).normalize();
      BX.makeBasis(side.clone().negate(), up, tg);
      train[i].position.copy(p); train[i].quaternion.setFromRotationMatrix(BX);
    }
  };
  place();
  const slopeAt = (s: number) => curve.getTangentAt(wrap(s) / L).y;
  const api: Coaster = {
    group: g,
    station: W(-3, 10.4),
    queue: W(9, 13),
    riding: false,
    boarding: () => dwell > 0.5,
    seat(out) {
      train[0].getWorldPosition(out);
      const tg = curve.getTangentAt(wrap(sFront) / L).applyQuaternion(g.quaternion);
      return { heading: Math.atan2(tg.x, tg.z), speed: v, pitch: Math.asin(Math.max(-1, Math.min(1, tg.y))) };
    },
    update(dt, near) {
      t += dt;
      if (near && !people) addPeople();
      // the train: lap = distance run since leaving the platform
      if (dwell > 0) { dwell -= dt; v = 0; if (dwell <= 0) { v = 1.2; lap = 0; } }
      else {
        let sl = 0; for (let i = 0; i < N_CARS; i++) sl += slopeAt(sFront - i * CAR_GAP); sl /= N_CARS; // the cars pull each other along
        if (lap < liftEnd - STATION_S) v = Math.max(v, LIFT_V); // chain lift
        else {
          v += (-9.8 * sl - 0.02 * v * v - 0.12) * dt; // gravity, air, rolling
          if (lap > L - 8) v += (BRAKE_V - v) * Math.min(1, dt * 2.5); // trim brakes into the station
          v = Math.max(v, 0.9);
        }
        lap += v * dt; sFront += v * dt;
        if (lap >= L) { sFront = STATION_S; v = 0; dwell = DWELL; }
      }
      // the lift chain clanks on the way up; riders scream over the top of the first drop
      const onLift = dwell <= 0 && lap < liftEnd - STATION_S;
      const sp = train[0] ? (train[0].updateMatrixWorld(), train[0].getWorldPosition(_snd)) : null;
      chain.set(near && onLift ? 0.5 : 0, 1, sp?.x, sp?.z);
      if (onLift) screamed = false;
      else if (!screamed && dwell <= 0 && near && sp) { screamed = true; sfx.scream(sp.x, sp.z); }
      if (near) {
        place();
        // riders: hands up going down the drops, holding on otherwise
        const down = slopeAt(sFront - CAR_GAP * 2) < -0.12 && v > 3;
        for (const r of riders) {
          const P0 = r.p.pose;
          P0.handsUp += ((down ? 1 : 0) - P0.handsUp) * Math.min(1, dt * 6);
          r.p.animate(dt, 0);
        }
        for (const q of queue) { q.animate(dt, 0); }
      }
    },
  };
  return api;
}
