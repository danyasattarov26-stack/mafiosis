// Animation check: every pose from front and side, and a test that no knee or elbow ever folds the wrong way.
import * as THREE from "three";
import { Person, loadFolk, PoseIn } from "../src/game/folk";
import { Ragdoll } from "../src/game/ragdoll";
import { loadWeapons, weaponModel } from "../src/game/weapons";
const r = new THREE.WebGLRenderer({ canvas: document.getElementById("c") as HTMLCanvasElement, antialias: true, preserveDrawingBuffer: true }); r.setSize(1500, 900); r.shadowMap.enabled = true;
const sc = new THREE.Scene(); sc.background = new THREE.Color(0x8fa3b5); sc.add(new THREE.HemisphereLight(0xffffff, 0x887766, 2.2)); const sun = new THREE.DirectionalLight(0xffffff, 2.5); sun.position.set(3, 6, 5); sc.add(sun);
const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
const W = window as any; W.keys = (new URLSearchParams(location.search).get("k") ?? "m13,f01").split(",");
/** degrees each hinge is folded; negative = backwards */
function folds(p: Person) {
  const rig = p.rig!; p.root.updateMatrixWorld(true); const out: Record<string, number> = {};
  for (const s of ["Left", "Right"]) for (const [a, b, e] of [["UpLeg", "Leg", "Foot"], ["Arm", "ForeArm", "Hand"]]) {
    const P = [a, b, e].map((n) => (rig.b as any)[s + n].getWorldPosition(new THREE.Vector3())), d1 = P[1].clone().sub(P[0]).normalize(), d2 = P[2].clone().sub(P[1]).normalize();
    const h = new THREE.Vector3(0, 0, -1).applyQuaternion((rig.b as any)[s + b].getWorldQuaternion(new THREE.Quaternion()));
    out[s + b] = Math.round((Math.asin(Math.max(-1, Math.min(1, d1.clone().cross(d2).dot(h)))) * 180) / Math.PI);
  } return out;
}
const poses: [string, Partial<PoseIn>, number, string?][] = [
  ["idle", {}, 0], ["walk", {}, 1.35], ["run", {}, 3.2], ["sprint", {}, 6.5], ["back", { moveYaw: Math.PI, hold: "pistol", aiming: true }, 1.3, "pistol"], ["strafe", { moveYaw: 1.57, hold: "pistol", aiming: true }, 1.4, "pistol"],
  ["pistol", { hold: "pistol", aiming: true }, 0, "pistol"], ["pistol up", { hold: "pistol", aiming: true, aimPitch: 0.7 }, 0, "pistol"], ["rifle", { hold: "rifle", aiming: true }, 0, "rifle"], ["carry", { hold: "rifle" }, 1.3, "rifle"], ["punch", { strike: 0.4 }, 0], ["guard", { aiming: true }, 0], ["bat", { hold: "melee", strike: 0.33 }, 0, "bat"],
  ["sit", { sit: 1 }, 0], ["hands up", { handsUp: 1 }, 0], ["jump", { air: 1 }, 0], ["swim", { swim: 1 }, 0], ["limp", { limp: 1 }, 0], ["phone", { act: "phone" }, 0], ["talk", { act: "talk" }, 0]];
await loadWeapons(); await Promise.all(W.keys.map(loadFolk));
W.sheet = (key: string, from = 0, n = 10) => {
  r.setScissorTest(true); const cw = 1500 / n, ch = 450; const rep: any = {};
  poses.slice(from, from + n).forEach(([name, o, v, w], i) => {
    const p = new Person(key); Object.assign(p.pose, o); if (w) p.hold(weaponModel(w as any)); sc.add(p.root);
    let min: any = {};
    for (let t = 0; t < 90; t++) { p.animate(1 / 30, v); if (t > 20) { const f = folds(p); for (const k in f) min[k] = Math.min(min[k] ?? 999, f[k]); } }
    rep[name] = Object.entries(min).filter(([, x]) => (x as number) < -4);
    p.root.updateMatrixWorld(true);
    [0, 1].forEach((row) => { cam.aspect = cw / ch; cam.position.set(row ? 6.2 : 1.6, 1.2, row ? 0 : 6); cam.lookAt(0, 0.98, 0); cam.fov = 21; cam.updateProjectionMatrix(); r.setViewport(i * cw, row ? 0 : ch, cw, ch); r.setScissor(i * cw, row ? 0 : ch, cw, ch); r.render(sc, cam); });
    sc.remove(p.root);
  });
  return rep;
};
W.rag = (key: string) => { // ten falls
  const bad: any = {};
  r.setScissorTest(true);
  for (let i = 0; i < 10; i++) {
    const p = new Person(key); sc.add(p.root); p.animate(0.03, 1.3); const g = new Ragdoll(p, 0, 0, 0, 0); const a = i * 0.63; g.push(Math.cos(a) * 5, 3, Math.sin(a) * 5, Math.cos(a) * 2, 2, Math.sin(a) * 2);
    for (let t = 0; t < (i % 2 ? 100 : 25); t++) { g.step(1 / 60); p.rig!.rag(g.points()); const f = folds(p); for (const k in f) bad[k] = Math.min(bad[k] ?? 999, f[k]); }
    const h = p.rig!.b.Hips.getWorldPosition(new THREE.Vector3()); cam.aspect = 300 / 450; cam.fov = 28; cam.position.set(h.x + 3, h.y + 2.2, h.z + 4); cam.lookAt(h.x, h.y, h.z); cam.updateProjectionMatrix();
    r.setViewport((i % 5) * 300, i < 5 ? 450 : 0, 300, 450); r.setScissor((i % 5) * 300, i < 5 ? 450 : 0, 300, 450); r.render(sc, cam); sc.remove(p.root);
  } return bad;
};
W.ready = true;
