import RAPIER from "@dimforge/rapier3d-compat";

export let R: typeof RAPIER;
export let world: RAPIER.World;

// collision groups: membership << 16 | filter
export const G_STATIC = 0x0001, G_PLAYER = 0x0002, G_VEHICLE = 0x0004, G_PED = 0x0008, G_DEBRIS = 0x0010;
export const groups = (member: number, filter: number) => (member << 16) | filter;

export async function initPhysics() {
  await RAPIER.init();
  R = RAPIER;
  world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.integrationParameters.numSolverIterations = 4;
  return world;
}

let events: RAPIER.EventQueue;
/** Owners notified of strong contacts: collider handle -> callback(force magnitude, other collider handle, direction). */
export const impactHandlers = new Map<number, (force: number, other: number, dir: { x: number; y: number; z: number }) => void>();

export function step(dt: number) {
  world.timestep = dt;
  if (!events) events = new R.EventQueue(true);
  world.step(events);
  events.drainContactForceEvents((e) => {
    const f = e.totalForceMagnitude();
    const d = e.maxForceDirection();
    const h1 = e.collider1(), h2 = e.collider2();
    impactHandlers.get(h1)?.(f, h2, d);
    impactHandlers.get(h2)?.(f, h1, { x: -d.x, y: -d.y, z: -d.z });
  });
  events.clear();
}

/** Cast a ray against static geometry; returns hit distance or -1. */
export function rayStatic(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number, exclude?: RAPIER.RigidBody) {
  const ray = new R.Ray({ x: ox, y: oy, z: oz }, { x: dx, y: dy, z: dz });
  const hit = world.castRay(ray, max, true, undefined, undefined, undefined, exclude);
  return hit ? hit.timeOfImpact : -1;
}

/** Take a body out of the world and leave a stand-in where it was, so late questions ("where is that car?") get its last answer instead of crashing the engine. */
export function retire<T extends RAPIER.RigidBody>(b: T): T {
  const t = { ...b.translation() }, r = { ...b.rotation() }, still = { x: 0, y: 0, z: 0 }; world.removeRigidBody(b);
  return new Proxy({}, { get: (_, k) => (k === "translation" ? () => t : k === "rotation" ? () => r : k === "linvel" || k === "angvel" ? () => still : k === "handle" ? -1 : k === "then" ? undefined : () => (k === "isEnabled" ? false : k === "mass" ? 1 : undefined)) }) as T;
}
