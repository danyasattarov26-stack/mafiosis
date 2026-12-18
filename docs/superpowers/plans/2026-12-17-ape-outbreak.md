# Ape Outbreak Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An online gorilla-arm-locomotion zombie survival game for VR (Quest browser), with a flat-screen mode for PC and phone.

**Architecture:**
- **Pure simulation:** a pure simulation layer (`src/sim/`) holds locomotion, collision, blasters, zombies, waves and rounds. It runs identically in the browser and in Vitest under Node, on `THREE.Vector3` maths.
- **Around it:**
  - rendering (`src/render/`);
  - input (VR, flat) (`src/player/`);
  - in-world UI (`src/ui/`);
  - networking (`src/net/`, Trystero peer-to-peer, where the longest-connected peer hosts the zombies);
  - meta (`src/meta/`, coins and cosmetics saved through the DB10 account API).
- **Glue:** `src/game.ts` ties them together.

**Tech Stack:** Vite, TypeScript, three.js with WebXR, Trystero (WebRTC over Nostr relays), Vitest, Playwright with IWER (WebXR emulation) for scripted VR checks.

**Spec:** `docs/superpowers/specs/2026-12-17-ape-outbreak-design.md`

## Global Constraints

- **Location:** all code lives in `ape-outbreak/` (repo root), as its own Vite project. The game id is `ape-outbreak` everywhere (DB10, saves, Vercel project).
- **Versions, exact:**
  - `three` 0.187.0, `@types/three` 0.187.0;
  - `trystero` 0.27.0;
  - `vite` 7.1.12, `typescript` 5.8.3, `vitest` 3.2.7;
  - `iwer` 2.9.2 (dev only).
- **tsconfig:** copy `dino-grow/tsconfig.json` (strict off, Bundler resolution).
- **Name:** the game is "Ape Outbreak". Never use Gorilla Tag's name, maps, models, art or sounds.
- **Content:** no gore. Burst zombies pop into green goo and smoke.
- **Comfort:** the camera never moves on its own in VR. Only the player's arms move them.
- **Performance:** 72 frames a second in the Quest browser with 10 players. Live zombies capped at `MAX_LIVE = 24`.
- **Rooms:** up to 10 players per room. Private room codes are 1 to 8 characters from `A–Z0–9`.
- **Assets:**
  - **Sources:** only CC0 or CC BY, credited in `ape-outbreak/CREDITS.md` and on the in-game credits board.
  - **Asset library first:** before fetching or making a model or sound, search Patch's asset library (`mcp__patch__search_assets`).
  - **What the user hears:** never mention Patch to the user. The user has asked not to hear about it, so name only "free libraries" to them.
- **Commits:** end every commit message with the two attribution lines given in this session (`Co-Authored-By: …` and `Claude-Session: …`). Push only to `claude/modest-johnson-ibg2gt`.

## Review Focus

1. **Host leaves mid-wave:** the next host continues the same zombies and wave, with no reset. Tests in Task 4 (`Horde.from` resumes a snapshot) and Task 7 (closing the host page keeps the wave going).
2. **Fast fling into a thin wall:** a fling at `maxSpeed` into a 0.3 m wall must not pass through. A frame spike (dt up to 0.1 s) mustn't tunnel either. Test in Task 1: substepped movement.
3. **Out of bounds or stuck inside geometry:** falling below y = -10, leaving the city bounds, or being stuck inside a box for over 1 s respawns at spawn. Test in Task 2.
4. **No microphone, or mic permission denied:** the game still plays and voice is listen-only, with no error dialogs. Test in Task 9.
5. **DB10 unreachable or login fails:** coins are kept on the device and synced when it's back, and play never blocks on the network. Test in Task 10.

---

### Task 1: Project scaffold and gorilla locomotion

**Files:**
- Create: `ape-outbreak/package.json`, `ape-outbreak/tsconfig.json`, `ape-outbreak/vite.config.ts`, `ape-outbreak/index.html`, `ape-outbreak/src/main.ts` (boots an empty three scene for now)
- Create: `ape-outbreak/src/sim/collider.ts` (the `Collider` interface and a `PlaneCollider` for ground-only tests)
- Create: `ape-outbreak/src/sim/locomotion.ts`
- Test: `ape-outbreak/src/sim/locomotion.test.ts`

**Interfaces:**
- Produces:
  ```ts
  // collider.ts
  export interface Hit { normal: THREE.Vector3; depth: number }
  export interface Collider {
    /** push sphere centre c (mutated) out of the world; null if not touching */
    resolveSphere(c: THREE.Vector3, r: number): Hit | null;
    raycast(from: THREE.Vector3, dir: THREE.Vector3, max: number): { dist: number; normal: THREE.Vector3 } | null;
  }
  export class PlaneCollider implements Collider { constructor(y = 0) }
  // locomotion.ts
  export interface LocoOpts { handR: number; headR: number; maxArm: number; flingMul: number; maxSpeed: number; gravity: number; airDrag: number; velFrames: number; speedMul: number }
  export const LOCO: LocoOpts = { handR: 0.08, headR: 0.25, maxArm: 1.4, flingMul: 1.1, maxSpeed: 8.5, gravity: 9.8, airDrag: 0.15, velFrames: 6, speedMul: 1 };
  export class Locomotion {
    constructor(world: Collider, start: THREE.Vector3, opts?: Partial<LocoOpts>);
    origin: THREE.Vector3;           // rig origin in the world (the XR reference space's origin)
    vel: THREE.Vector3;
    head: THREE.Vector3;             // world head position after the last step
    hands: [THREE.Vector3, THREE.Vector3];   // world hand positions after the last step (left, right)
    touching: [boolean, boolean];
    speedMul: number;                // 1, or 1.15 while infected
    /** headLocal / handLocal: tracked positions relative to the rig origin */
    step(dt: number, headLocal: THREE.Vector3, handLocal: [THREE.Vector3, THREE.Vector3]): void;
    teleport(p: THREE.Vector3): void;
  }
  ```

- [ ] **Step 1: Scaffold**

  - Create the Vite project with the exact versions above and the scripts `dev`, `build` (`tsc --noEmit && vite build`) and `test` (`vitest run`).
  - `index.html` holds a full-screen `<canvas id="c">` and `<div id="ui">`.
  - Run `npm install` in `ape-outbreak/`.

- [ ] **Step 2: Write the failing tests** in `locomotion.test.ts`. The world is a `PlaneCollider(0)`, the head is at local (0, 1.6, 0), and dt = 1/72.

  ```ts
  test('hands resting on the ground hold the body still', …)          // 72 steps, hands at local y=0 → origin moves < 1 mm
  test('pushing a touching hand down lifts the body by the same amount', …) // hand local y 0 → -0.2 over 10 steps → origin.y ≈ +0.2 (±0.01)
  test('a slap backwards then release flings forward', …)             // hand touching, local z 0 → +0.4 over 4 steps, then hand lifts to y=1 → vel.z < -2 (forward is -z), |vel| <= 8.5
  test('fling speed is capped at maxSpeed * speedMul', …)             // absurd 3 m slap in one step → |vel| <= 8.5 + 1e-6
  test('a hand never ends further than maxArm from the head', …)      // hand local at (5,1.6,0) → hands[0].distanceTo(head) <= 1.4 + 1e-6
  test('with no hand touching, the body falls and lands on the ground', …) // start origin y=3, hands up → after 3 s head.y ≈ 1.6±0.05… body sphere stays above y=0.25
  test('a fling at maxSpeed into a 0.3 m wall does not pass through', …)   // uses a box collider stub (one thin box), dt 0.1 → origin.x stays on the near side
  ```

- [ ] **Step 3: Run the tests and verify they fail**

  Run: `cd ape-outbreak && npx vitest run src/sim/locomotion.test.ts`. Expected: FAIL (module not found).

- [ ] **Step 4: Implement `Locomotion.step`.** The algorithm is the core of the game, so here it is:

  ```
  for each substep (n = ceil(dt / (1/120))), sub = dt / n:
    for each hand i:
      target = origin + handLocal[i], clamped to within maxArm of (origin + headLocal)
      if touching[i]: origin += (anchor[i] - target)   // the body moves opposite to the hand
    if no hand touching: vel += gravity * sub (down); vel *= (1 - airDrag * sub); origin += vel * sub
    head = origin + headLocal; resolveSphere(head, headR) and shift origin by the same correction;
      if the correction opposes vel, remove that component of vel
    for each hand i:
      target recomputed; sweep from hands[i] to target in steps <= handR; first resolveSphere hit →
        hands[i] = corrected point, touching[i] = true, anchor[i] = hands[i] (only set on a new touch)
      no hit → hands[i] = target, touching[i] = false
    keep a ring of the last velFrames origin deltas / sub while any hand touches
  on the frame a hand stops touching and none still touch:
    vel = average(ring) * flingMul, capped at maxSpeed * speedMul
  ```

- [ ] **Step 5: Run the tests and verify they pass**

  Run: `npx vitest run src/sim/locomotion.test.ts`. Expected: 7 passed.

- [ ] **Step 6: Commit** `ape-outbreak/` with the message "Ape Outbreak: scaffold and gorilla locomotion".

### Task 2: The city and its collisions

**Files:**
- Create: `ape-outbreak/src/sim/boxworld.ts`, `ape-outbreak/src/world/city.ts`
- Test: `ape-outbreak/src/sim/boxworld.test.ts`, `ape-outbreak/src/world/city.test.ts`

**Interfaces:**
- Consumes: `Collider`, `Hit` (Task 1)
- Produces:
  ```ts
  export interface Box { min: THREE.Vector3; max: THREE.Vector3; kind: 'building' | 'car' | 'bus' | 'wall' | 'ledge' | 'tower' | 'prop' }
  export class BoxWorld implements Collider { constructor(boxes: Box[], groundY = 0, bounds = 100); boxes: Box[];
    /** true when p is outside the city fence or below y = -10 */ outOfBounds(p: THREE.Vector3): boolean }
  export interface CityLayout { boxes: Box[]; spawn: THREE.Vector3; computer: THREE.Vector3; stall: THREE.Vector3;
    billboard: THREE.Vector3; zombieGates: THREE.Vector3[]; bounds: number }
  export function buildCity(seed = 1): CityLayout   // deterministic: every peer builds the same city
  export function needsRespawn(world: BoxWorld, p: THREE.Vector3, stuckFor: number): boolean  // out of bounds, or inside a box for over 1 s
  ```

- [ ] **Step 1: Write the failing tests.**
  - **`boxworld.test.ts`:**
    - a sphere overlapping a box face is pushed out along the shallowest axis;
    - a sphere on the ground (y = 0.1, r = 0.25) is lifted to y = 0.25;
    - raycasts hit a box's near face at the right distance and miss past `max`;
    - `outOfBounds` is true at x = 101 and at y = -11.
  - **`city.test.ts`:**
    - `buildCity(1)` is deep-equal on two calls;
    - the city has at least 30 buildings, 4 to 8 storeys (3 m a storey), inside ±100 m;
    - the spawn rooftop is at least 12 m up and clear of other boxes within 6 m;
    - at least 6 rooftop gaps are between 2 and 5 m wide;
    - there are at least 4 `zombieGates` at street level;
    - `needsRespawn` is true when stuck for 1.1 s and false for 0.5 s.

- [ ] **Step 2: Run the tests and verify they fail.** Run: `npx vitest run src/sim/boxworld.test.ts src/world/city.test.ts`.

- [ ] **Step 3: Implement.**
  - **`BoxWorld`:** keep a uniform grid (8 m cells) for box lookups.
  - **`buildCity`:**
    - **Layout:** a street grid of blocks. Each block holds 2 to 4 buildings with ledges every storey and fire-escape boxes on one face. Wrecked cars and buses go on the streets. Add 3 water towers, a collapsed overpass ramp, and a fence of `wall` boxes at ±100 m.
    - **Spawn rooftop:** the central building is the spawn rooftop, with `computer`, `stall` and `billboard` placed on it.
    - **Randomness:** seeded, using the same mulberry32 as `dino-grow/src/game/world.ts` `rng`.

- [ ] **Step 4: Run the tests and verify they pass.**

- [ ] **Step 5: Commit** with the message "Ape Outbreak: the city".

### Task 3: Seeing it: city render, gorilla bodies, VR and flat-screen play

**Files:**
- Create: `ape-outbreak/src/render/cityView.ts`, `ape-outbreak/src/render/gorilla.ts`, `ape-outbreak/src/player/vr.ts`, `ape-outbreak/src/player/flat.ts`, `ape-outbreak/src/game.ts`
- Modify: `ape-outbreak/src/main.ts`
- Test: `ape-outbreak/src/player/flat.test.ts`, `ape-outbreak/e2e/vr.cjs`, `ape-outbreak/e2e/flat.cjs`

**Interfaces:**
- Consumes: `Locomotion` (Task 1); `BoxWorld`, `buildCity`, `needsRespawn` (Task 2)
- Produces:
  ```ts
  // gorilla.ts
  export interface Look { fur: string; hat: string; blaster: string }   // cosmetic ids (Task 11)
  export class GorillaView { constructor(look: Look); group: THREE.Group;
    setPose(head: THREE.Vector3, headQ: THREE.Quaternion, left: THREE.Vector3, right: THREE.Vector3): void;  // two-bone arm IK to the hands
    setInfected(on: boolean): void; setLook(look: Look): void; showName(name: string): void; dispose(): void }
  // flat.ts
  export interface FlatInput { move: THREE.Vector2; yaw: number; pitch: number; jump: boolean }
  export class FlatMover { constructor(world: Collider, start: THREE.Vector3); pos: THREE.Vector3; vel: THREE.Vector3; climbing: boolean; speedMul: number;
    step(dt: number, inp: FlatInput): void }
  // vr.ts
  export class VRRig { constructor(renderer: THREE.WebGLRenderer, rig: THREE.Group);
    headLocal: THREE.Vector3; headQ: THREE.Quaternion; handLocal: [THREE.Vector3, THREE.Vector3]; trigger: [boolean, boolean]; ptt: boolean;
    update(): void }   // reads XR poses each frame; ptt = B or Y held
  // game.ts
  export class Game { constructor(canvas: HTMLCanvasElement); readonly mode: 'vr' | 'flat'; me: { pos: THREE.Vector3; infected: boolean } }
  ```

- [ ] **Step 1: Write the failing tests** in `flat.test.ts`, using a `BoxWorld` with the ground and one 10 m tall box:
  - running forward on the ground reaches 6 m/s (±0.3) within 0.5 s;
  - `jump` gives an upward velocity of 5 m/s;
  - holding forward against the wall while airborne climbs at 3 m/s (`climbing === true`);
  - climbing past the top lands the player on the roof;
  - jumping while climbing pushes away from the wall.

- [ ] **Step 2: Run the tests and verify they fail.** Run: `npx vitest run src/player/flat.test.ts`.

- [ ] **Step 3: Implement `FlatMover`, then the views and the loop.**
  - **Models:** search the asset library for low-poly CC0 city props (cars, bus, water tower, street lamp, rubble). Use them if they fit the box sizes from `buildCity`, else make boxes with window textures drawn on a canvas.
  - **Gorillas:** the gorilla and zombie gorilla are built in code from low-poly parts (body, head, long arms by IK to the hands, wrist blasters). The infected look is green fur, glowing eyes and torn patches.
  - **Light:** a dusk sky, fog and flickering street lights. In VR there are no real-time shadows, only a blob shadow under each gorilla.
  - **Start screen:** `main.ts` shows "Enter VR" when `navigator.xr.isSessionSupported('immersive-vr')` says so, and "Play" (flat) otherwise.
  - **Flat controls:**
    - **PC:** WASD, mouse look with pointer lock, Space to jump.
    - **Phone:** a left thumbstick, swipe to look, and a jump button. The fire button comes in Task 5.
  - **Respawn:** with `needsRespawn`.
  - **Comfort vignette:** a camera-attached quad whose alpha rises with speed above 4 m/s, on by default.
  - **Dev-only emulator:** `?emulate=quest` in dev builds dynamically imports `iwer`, installs `new XRDevice(metaQuest3)`, and exposes it as `window.__xr`.

- [ ] **Step 4: Run the unit tests and verify they pass.** Run: `npx vitest run`.

- [ ] **Step 5: Run the e2e scripts and verify they pass.**
  - **Setup:** `npx vite --port 5210 &`.
  - **`node e2e/vr.cjs`:** enters VR through IWER, puts both controllers on the ground, slaps backwards over 4 frames and lifts, then asserts the rig moved forward by more than 1 m within 1 s. It saves `e2e/out/vr.png`.
  - **`node e2e/flat.cjs`:** runs to a wall, climbs it and asserts y > 8. It saves `e2e/out/flat.png`.
  - **Both:** exit 0 with no console errors.
  - **Look at the screenshots.**

- [ ] **Step 6: Commit** with the message "Ape Outbreak: city, gorillas, VR and flat-screen play".

### Task 4: Zombies and waves (simulation)

**Files:**
- Create: `ape-outbreak/src/sim/zombies.ts`, `ape-outbreak/src/sim/waves.ts`
- Test: `ape-outbreak/src/sim/zombies.test.ts`, `ape-outbreak/src/sim/waves.test.ts`

**Interfaces:**
- Consumes: `BoxWorld`, `CityLayout.zombieGates` (Task 2)
- Produces:
  ```ts
  export type ZType = 'shambler' | 'runner' | 'climber' | 'leaper' | 'brute';
  export const ZTYPES: Record<ZType, { hp: number; speed: number; climb: number; from: number; r: number; leap?: number }> = {
    shambler: { hp: 3, speed: 2.2, climb: 0.6, from: 1, r: 0.45 }, runner: { hp: 2, speed: 5.0, climb: 0.8, from: 3, r: 0.4 },
    climber: { hp: 3, speed: 2.5, climb: 3.0, from: 4, r: 0.4 }, leaper: { hp: 3, speed: 3.0, climb: 1.0, from: 6, r: 0.45, leap: 9 },
    brute: { hp: 12, speed: 2.0, climb: 0.4, from: 8, r: 0.8 } };
  export const MAX_LIVE = 24, BREAK_S = 8;
  export function waveSize(wave: number, survivors: number): number;   // min(120, round((4 + 3*wave) * (0.6 + 0.4*min(survivors, 10))))
  export function waveMix(wave: number, n: number, rnd: () => number): ZType[];
  export interface Zombie { id: number; type: ZType; pos: THREE.Vector3; vel: THREE.Vector3; yaw: number; hp: number }
  export interface Target { id: string; pos: THREE.Vector3 }
  export class Horde { constructor(world: BoxWorld); list: Zombie[]; pending: ZType[];
    queue(types: ZType[]): void;                         // spawns from gates as live count < MAX_LIVE
    step(dt: number, targets: Target[], gates: THREE.Vector3[]): void;
    hit(id: number, dmg: number, push: THREE.Vector3): 'hit' | 'burst' | 'gone';
    touching(p: THREE.Vector3, r: number): Zombie | null;
    snapshot(): Zombie[]; static from(world: BoxWorld, snap: Zombie[], pending: ZType[]): Horde }
  ```

- [ ] **Step 1: Write the failing tests.**
  - **`waves.test.ts`:**
    - wave 1 is all shamblers;
    - no runner before wave 3, no leaper before 6 and no brute before 8;
    - `waveSize` rises with the wave and with survivors;
    - `waveSize(50, 10) === 120`.
  - **`zombies.test.ts`:**
    - a shambler closes distance to a target on open ground at about 2.2 m/s;
    - a climber reaches a target on a 12 m roof within 10 s;
    - live zombies never exceed `MAX_LIVE`;
    - `hit` to hp 0 returns `'burst'` and removes it;
    - `Horde.from(snapshot)` resumes with the same ids, hp and pending queue (Review Focus 1);
    - a leaper within 9 m and in line of sight jumps.

- [ ] **Step 2: Run the tests and verify they fail.**

- [ ] **Step 3: Implement.**
  - **Steering:** steer horizontally toward the nearest target. Separate from nearby zombies.
  - **Climbing:** when the way ahead is blocked by a box and the target is higher, climb straight up at `climb` m/s, and step onto the top once it's reached.
  - **Falling:** gravity applies otherwise.

- [ ] **Step 4: Run the tests and verify they pass.**

- [ ] **Step 5: Commit** with the message "Ape Outbreak: zombies and waves".

### Task 5: Wrist blasters

**Files:**
- Create: `ape-outbreak/src/sim/blaster.ts`, `ape-outbreak/src/render/blasterFx.ts`
- Modify: `ape-outbreak/src/game.ts`, `ape-outbreak/src/player/flat.ts` (fire button on the phone, left mouse on PC)
- Test: `ape-outbreak/src/sim/blaster.test.ts`

**Interfaces:**
- Consumes: `Horde.hit`, `Zombie` (Task 4); `Collider.raycast` (Task 1)
- Produces:
  ```ts
  export const BLAST = { rate: 6, heatPerShot: 0.08, coolPerS: 0.5, overheatRate: 2, range: 40, zombiePush: 4, playerPush: 6, stunS: 1.0, dmg: 1 };
  export class Blaster { heat: number; /** true when a shot leaves this frame */ update(dt: number, held: boolean): boolean }
  export interface ShotTarget { id: string; pos: THREE.Vector3; r: number }
  export function shoot(from: THREE.Vector3, dir: THREE.Vector3, targets: ShotTarget[], world: Collider): { id: string; point: THREE.Vector3; dist: number } | null;
  ```

- [ ] **Step 1: Write the failing tests:**
  - holding for 1 s fires 6 shots (±1);
  - heat reaches 1 when held long enough, after which the rate drops to 2 a second until heat < 0.5;
  - `shoot` returns the nearest target on the ray;
  - a wall between the shooter and the target blocks the shot;
  - nothing is hit beyond 40 m.

- [ ] **Step 2: Run the tests and verify they fail.**

- [ ] **Step 3: Implement**, then wire it into `Game`:
  - **Aiming:** in VR each hand's trigger fires its wrist blaster along the controller's forward ray. In flat mode the screen centre fires.
  - **Hits:**
    - **Zombie:** `Horde.hit(id, 1, push)`.
    - **Infected player:** the push and stun are handled in Task 7.
  - **Effects:** the bolt tracer, a hit spark, a green goo burst on `'burst'`, and the heat bar on each wrist.

- [ ] **Step 4: Run the tests and the e2e checks, and verify they pass.**
  - **Unit tests:** run them.
  - **Extend `e2e/flat.cjs`:** spawn one shambler 10 m ahead (dev hook `window.__game.spawn('shambler', x, z)`), fire for 1 s and assert it burst.

- [ ] **Step 5: Commit** with the message "Ape Outbreak: wrist blasters".

### Task 6: Infection and rounds (single device)

**Files:**
- Create: `ape-outbreak/src/sim/round.ts`, `ape-outbreak/src/render/billboard.ts`
- Modify: `ape-outbreak/src/game.ts`
- Test: `ape-outbreak/src/sim/round.test.ts`

**Interfaces:**
- Consumes: `waveSize`, `waveMix`, `BREAK_S`, `Horde` (Task 4)
- Produces:
  ```ts
  export type Phase = 'break' | 'wave' | 'over';
  export const OVER_S = 10, INFECTED_SPEED = 1.15;
  export type RoundEvent = { k: 'waveStart'; wave: number } | { k: 'waveClear'; wave: number } | { k: 'infected'; id: string } | { k: 'over'; wave: number; last: string } | { k: 'reset' };
  export class Round { wave: number; phase: Phase; timer: number; players: Map<string, { infected: boolean; since: number; infectedAt?: number }>;
    addPlayer(id: string): void;            // starts infected unless phase === 'break' && wave === 1
    removePlayer(id: string): void; infect(id: string): RoundEvent | null; survivors(): string[];
    step(dt: number, live: number, pending: number): RoundEvent[];   // break → wave (queue waveMix) → clear when live+pending = 0 → break … ; no survivors → over → reset
    state(): RoundState; static from(s: RoundState): Round }
  export interface RoundState { wave: number; phase: Phase; timer: number; infected: string[] }
  ```

- [ ] **Step 1: Write the failing tests:**
  - **Round flow:** a new round is `break` at wave 1, and after 8 s it is `wave`;
  - **Clearing:** clearing all zombies emits `waveClear`, then a `break`, then wave 2;
  - **Infection:** infecting the only survivor emits `over` with that wave and the last survivor's id;
  - **Reset:** after 10 s `reset` makes everyone a survivor at wave 1;
  - **Late join:** a player added mid-wave starts infected;
  - **Leaving:** removing the last survivor ends the round;
  - **Snapshot:** `Round.from(state())` round-trips.

- [ ] **Step 2: Run the tests and verify they fail.**

- [ ] **Step 3: Implement**, then wire it into `Game`:
  - **Infection:**
    - **Zombie touch:** a `Horde.touching` hit on the local survivor's head or hands infects them.
    - **Infected player touch:** comes with Task 7.
  - **The infected player:** gets the green look and `speedMul = INFECTED_SPEED`, and loses their blasters.
  - **The billboard:** shows "WAVE N", "GET READY 5…", "ROUND OVER: wave N, last: NAME" and the survivor count.

- [ ] **Step 4: Run the tests and verify they pass.** Extend `e2e/flat.cjs` so standing still until infected shows "ROUND OVER" on the billboard. Save `e2e/out/over.png` and look at it.

- [ ] **Step 5: Commit** with the message "Ape Outbreak: infection and rounds".

### Task 7: Online rooms

**Files:**
- Create: `ape-outbreak/src/net/proto.ts`, `ape-outbreak/src/net/transport.ts` (Trystero plus a `?local` BroadcastChannel transport for tests), `ape-outbreak/src/net/room.ts`, `ape-outbreak/src/net/lobby.ts`
- Modify: `ape-outbreak/src/game.ts`
- Test: `ape-outbreak/src/net/proto.test.ts`, `ape-outbreak/src/net/room.test.ts`, `ape-outbreak/e2e/online.cjs`

**Interfaces:**
- Consumes: `Round`, `RoundState` (Task 6); `Horde.snapshot`, `Horde.from` (Task 4); `BLAST.playerPush`, `BLAST.stunS` (Task 5); `GorillaView` (Task 3)
- Produces:
  ```ts
  // proto.ts — positions quantized to centimetres in Int16 (±327 m)
  export interface PlayerMsg { head: [number, number, number]; q: [number, number, number, number]; l: [number, number, number]; r: [number, number, number]; inf: boolean }
  export function encodePlayer(m: PlayerMsg): ArrayBuffer; export function decodePlayer(b: ArrayBuffer): PlayerMsg;
  export function encodeZombies(z: Zombie[]): ArrayBuffer; export function decodeZombies(b: ArrayBuffer): Zombie[];
  // room.ts
  export const APP_ID = 'ape-outbreak/v1', MAX_PLAYERS = 10, PUB_POOL = 8;
  export function roomName(kind: 'public', n: number): string;  // 'ape-pub-<n>'
  export function roomName(kind: 'private', code: string): string;  // 'ape-priv-<CODE>'
  export function pickHost(peers: { id: string; since: number }[]): string;   // smallest since, ties by id
  export function pickPublic(counts: Map<number, number>): number;            // lowest n with count < 10, else lowest unused n <= PUB_POOL
  export class Room { join(name: string): Promise<void>; leave(): void; readonly peers: Map<string, { name: string; since: number; look: Look }>;
    isHost(): boolean; send<T>(kind: string, data: T, to?: string): void; on<T>(kind: string, fn: (data: T, from: string) => void): void;
    onPeers(fn: () => void): void; trysteroRoom: any /* for voice, Task 9 */ }
  ```
  - **Message kinds:**

    | Kind | Sent by | Rate | Contents |
    |---|---|---|---|
    | `p` | every player | 15 Hz | `PlayerMsg` |
    | `hello` | every player | on join and on change | `{ name, look, since }` |
    | `z` | host | 10 Hz | zombies |
    | `round` | host | 2 Hz, and on change | `RoundState` |
    | `shot` | anyone | per hit | `{ zid, push }`, sent to the host |
    | `push` | survivor | per hit | `{ push }`, sent to the infected player who was hit |
    | `inf` | the touched player | once | that player is now infected |
    | `fx` | host | per burst | bursts |

- [ ] **Step 1: Write the failing tests:**
  - **Encoding:** player and zombie messages round-trip within 1 cm, with quaternions within 0.01.
  - **Host choice:** `pickHost` chooses the oldest `since`, and after removing that peer it chooses the next oldest.
  - **Public rooms:** `pickPublic` skips full rooms and opens a new one when all are full.
  - **Private rooms:** `roomName('private','ab12')` gives `'ape-priv-AB12'`, and codes over 8 characters or with other characters are rejected.

- [ ] **Step 2: Run the tests and verify they fail.**

- [ ] **Step 3: Implement.**
  - **Lobby:** `lobby.ts` joins `ape-lobby`, announces `{ n, count }` every 3 s while in public room `n`, and reads others' announcements for `pickPublic`.
  - **Host takeover:** on host change, the new host builds `Horde.from` and `Round.from` from the last received `z` and `round` messages (Review Focus 1).
  - **Smoothing:** remote gorillas are drawn smoothed (lerp toward the latest message, 100 ms behind).
  - **Infection between players:** an infected player's hands or body touching the local survivor infects the local survivor, who sends `inf`.
  - **Pushes:** a `push` received while infected applies the knockback to your velocity and a 1 s stun (no locomotion input).

- [ ] **Step 4: Run the tests and verify they pass.** Then run `node e2e/online.cjs` with `?local`, where 3 pages join one room. It checks:
  - every page sees 2 others;
  - the zombie lists match within 0.5 m;
  - infection on one page shows on the others;
  - closing the host page leaves the zombies alive on the other two, with the same wave number.

- [ ] **Step 5: Commit** with the message "Ape Outbreak: online rooms".

### Task 8: Proximity voice, mute and block

**Files:**
- Create: `ape-outbreak/src/net/voice.ts`
- Modify: `ape-outbreak/src/game.ts`, `ape-outbreak/src/render/gorilla.ts` (mute toggle on the name tag: touch in VR, click or tap in flat)
- Test: `ape-outbreak/src/net/voice.test.ts`

**Interfaces:**
- Consumes: `Room.trysteroRoom`, `Room.peers` (Task 7); `VRRig.ptt` (Task 3)
- Produces:
  ```ts
  export const VOICE = { max: 4, range: 25, recheckS: 1 };
  export function nearestVoices(me: THREE.Vector3, others: { id: string; pos: THREE.Vector3 }[], skip: Set<string>): string[];
  export function volumeAt(d: number): number;   // 1 at 0 m, linear to 0 at 25 m
  export type MicMode = 'on' | 'off' | 'ptt';
  export class Voice { constructor(room: Room); start(): Promise<'ok' | 'listen-only'>; setMic(m: MicMode): void; mute(id: string, on: boolean): void;
    block(id: string, name: string): void; readonly muted: Set<string>; update(me: THREE.Vector3, others: { id: string; pos: THREE.Vector3 }[], pttHeld: boolean): void }
  ```
  - **Blocks:** stored in `localStorage['ape:blocked']` as a list of names. Blocked players stay muted for good and their names are hidden.

- [ ] **Step 1: Write the failing tests:**
  - `nearestVoices` returns at most 4, nearest first, only within 25 m, never muted or blocked players;
  - `volumeAt(0) === 1`, `volumeAt(12.5) === 0.5` and `volumeAt(30) === 0`;
  - `start()` resolves `'listen-only'` when `getUserMedia` rejects (Review Focus 4);
  - blocks persist across new `Voice` instances.

- [ ] **Step 2: Run the tests and verify they fail.**

- [ ] **Step 3: Implement.**
  - **Sending:** with Trystero `addStream`/`removeStream`, send the mic stream only to the peers in `nearestVoices`, rechecked every second.
  - **Playback:** incoming streams play through a `PositionalAudio` attached to that player's head, with `volumeAt` falloff.
  - **Mic modes:** the default is `'on'`. `'ptt'` sends only while B or Y is held (or V on PC).

- [ ] **Step 4: Run the tests and verify they pass.** Extend `e2e/online.cjs` with fake media (Chromium `--use-fake-device-for-media-stream`): a page 10 m away receives a stream, and a page 40 m away doesn't.

- [ ] **Step 5: Commit** with the message "Ape Outbreak: proximity voice".

### Task 9: The computer

**Files:**
- Create: `ape-outbreak/src/ui/terminal.ts` (the state machine), `ape-outbreak/src/ui/computerView.ts` (mesh, keys, screen and pressing)
- Modify: `ape-outbreak/src/game.ts`
- Test: `ape-outbreak/src/ui/terminal.test.ts`

**Interfaces:**
- Consumes: `Room.join`, `Room.leave`, `roomName` (Task 7); `Voice.setMic` (Task 8)
- Produces:
  ```ts
  export type TermMode = 'room' | 'name' | 'mic' | 'comfort' | 'signin';
  export type TermAction = { k: 'join'; code: string } | { k: 'leave' } | { k: 'name'; name: string } | { k: 'mic'; mode: MicMode }
    | { k: 'comfort'; on: boolean } | { k: 'signin'; name: string; password: string };
  export const KEYS: string[];   // 'A'..'Z', '0'..'9', 'DEL', 'ENTER', 'ROOM', 'NAME', 'MIC', 'COMFORT', 'LEAVE', 'SIGN IN'
  export class Terminal { mode: TermMode; text: string; screen(status: { room: string; players: string[]; muted: Set<string>; signedIn: string | null }): string[];
    press(key: string): TermAction | null }
  ```
  - **Screen:** shows up to 12 lines of text, drawn on a `CanvasTexture`.

- [ ] **Step 1: Write the failing tests.**
  - **Joining:** ROOM, then A, B, 1, 2, then ENTER gives `{ k: 'join', code: 'AB12' }`.
  - **Code length:** a ninth character is ignored, and DEL removes the last one.
  - **ENTER with no text:** does nothing.
  - **LEAVE:** gives `{ k: 'leave' }`.
  - **NAME:** NAME, then letters, then ENTER gives a name of at most 12 characters.
  - **MIC:** cycles on, off and ptt.
  - **SIGN IN:** asks for the name, then the password, and the password shows as `•`.
  - **Screen:** lists the room and players and marks muted players.

- [ ] **Step 2: Run the tests and verify they fail.**

- [ ] **Step 3: Implement.**
  - **The computer:** a chunky computer mesh on the spawn rooftop at `CityLayout.computer`.
  - **Keys:** each key is a box that sinks when pressed.
  - **Pressing in VR:** a press is a fingertip sphere (the hand position plus 6 cm forward) entering a key's box, with 0.25 s per key before it can repeat, a click sound and controller haptics.
  - **Pressing in flat mode:** a raycast from a click or tap.

- [ ] **Step 4: Run the tests and verify they pass.** Extend `e2e/vr.cjs`: walk to the computer by IWER controller presses, type a code and ENTER, then assert the room name becomes `ape-priv-<code>`.

- [ ] **Step 5: Commit** with the message "Ape Outbreak: the computer".

### Task 10: Coins, cosmetics and DB10 saving

**Files:**
- Create: `ape-outbreak/src/meta/cosmetics.ts`, `ape-outbreak/src/meta/wallet.ts`, `ape-outbreak/src/meta/db10.ts`, `ape-outbreak/src/ui/stallView.ts`
- Modify: `ape-outbreak/src/game.ts`
- Test: `ape-outbreak/src/meta/wallet.test.ts`, `ape-outbreak/src/meta/db10.test.ts`

**Interfaces:**
- Consumes: `RoundEvent` (Task 6); `TermAction` `signin` (Task 9); `Look`, `GorillaView.setLook` (Task 3)
- Produces:
  ```ts
  export interface Cosmetic { id: string; kind: 'hat' | 'fur' | 'blaster'; name: string; price: number }
  export const COSMETICS: Cosmetic[];  // 12 hats (50–300), 8 furs (40, 'charcoal' free), 4 blasters (150–400, 'standard' free)
  export const AWARD = { burst: 1, wave: 5, infect: 3 };
  export interface Wallet { coins: number; owned: string[]; look: Look; guestCoins: number; v: 1 }
  export function newWallet(): Wallet; export function award(w: Wallet, k: keyof typeof AWARD, signedIn: boolean): void;
  export function buy(w: Wallet, id: string): boolean; export function equip(w: Wallet, id: string): boolean;
  export function merge(device: Wallet, account: Wallet | null): Wallet;   // account coins + device guestCoins; owned = union; look from account if it has one
  // db10.ts — https://db10.fun/api/account, Bearer token in localStorage['ape:token']
  export class DB10 { login(name: string, password: string): Promise<{ ok: true; name: string } | { ok: false; error: string }>;
    load(): Promise<Wallet | null>; save(w: Wallet): void /* debounced 5 s; queued while offline */; postBest(wave: number): void; signedIn: string | null }
  ```
  - **Coin rules:** bursting a zombie earns `burst`. Surviving a wave earns `wave`. While infected, infecting a survivor earns `infect`.
  - **Saving on the device:** the wallet is always written to `localStorage['ape:wallet']`, so the device copy is the truth while offline.
  - **The DB10 calls:**

    | Call | Request |
    |---|---|
    | Load | `GET ?op=save&game=ape-outbreak` returns `{ save: { data } }`, where `data` is `JSON.stringify(wallet)` |
    | Save | `POST { op: 'save', game: 'ape-outbreak', data, device: 'quest' \| 'pc' \| 'phone' }` |
    | Best wave | `POST { op: 'score', game: 'ape-outbreak', board: 'best', score: wave }` |

- [ ] **Step 1: Write the failing tests:**
  - **Wallet:**
    - `award` amounts are as listed, and guest earnings also add to `guestCoins`;
    - `buy` fails without enough coins and deducts on success;
    - `equip` only works for owned items or the free ones;
    - `merge(device with guestCoins 30, account with coins 100)` gives coins 130, guestCoins 0 and the union of owned items.
  - **`db10.test.ts`** (with a mocked `fetch`):
    - `login` stores the token;
    - `load` parses `data`;
    - `save` is debounced to one request in 5 s;
    - when `fetch` rejects, `save` keeps the wallet queued and retries on the next `save` or after 30 s, and the game keeps running (Review Focus 5);
    - a 401 clears the token and `signedIn`.

- [ ] **Step 2: Run the tests and verify they fail.**

- [ ] **Step 3: Implement**, then wire it up:
  - **Wallet and coins:** load or merge the wallet at start and after sign-in, and award coins from round events and bursts.
  - **Coins on screen:** a coin counter on the left wrist (VR) or in a corner (flat).
  - **The stall:** next to the computer. Items sit on pedestals, and touching one shows it on a stand with its price. Touching BUY buys it, and touching an owned item equips it. A `Reflector` mirror sits beside the stall.
  - **Scores:** post the best wave when a round ends.

- [ ] **Step 4: Run the tests and verify they pass.** Extend `e2e/flat.cjs`: earn coins by bursting zombies (dev hook), buy a hat at the stall, reload, and the hat is still worn.

- [ ] **Step 5: Commit** with the message "Ape Outbreak: coins, cosmetics and saving".

### Task 11: Sound, music and the credits board

**Files:**
- Create: `ape-outbreak/src/audio.ts`, `ape-outbreak/src/render/creditsBoard.ts`, `ape-outbreak/CREDITS.md`, `ape-outbreak/public/sfx/*`
- Modify: `ape-outbreak/src/game.ts`
- Test: `ape-outbreak/src/audio.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type Sfx = 'slap' | 'slapMetal' | 'zap' | 'hit' | 'goo' | 'infect' | 'horn' | 'groan' | 'screech' | 'key' | 'coin' | 'buy';
  export const SFX: Sfx[];
  export const sound: { play(s: Sfx, at?: THREE.Vector3, vol?: number): void; music(intensity: number): void; unlock(): void };
  ```

- [ ] **Step 1: Write the failing test:** every `Sfx` has a source, either a file in `public/sfx/` or a synthesized recipe. The test checks `SFX` against a `SOURCES` map exported for testing.

- [ ] **Step 2: Run the test and verify it fails.**

- [ ] **Step 3: Implement.**
  - **Sources:** search the asset library (CC0) for zombie groans, screeches, slaps and a horn. The rest (zap, goo, coin, key) are synthesized with WebAudio.
  - **Music:** a synthesized tense drone whose intensity follows the wave number and nearby zombies.
  - **Placement:** sounds play positionally in VR and flat mode.
  - **Slap sounds:** the slap sound depends on the surface `kind` (metal for cars and buses).
  - **Credits board:** list every asset used on a board by the stall and in `CREDITS.md`.

- [ ] **Step 4: Run the test and verify it passes.** Then play a round in the browser and check the sounds by ear in the e2e video or screenshots.

- [ ] **Step 5: Commit** with the message "Ape Outbreak: sound and credits".

### Task 12: Quest performance pass, deploy, DB10 store and short link

**Files:**
- Create: `ape-outbreak/vercel.json` (`{ "framework": "vite", "buildCommand": "npm run build", "outputDirectory": "dist" }`), `ape-outbreak/e2e/perf.cjs`
- Modify:
  - **DB10 folder:** first replace it with the latest `origin/claude/brave-noether-qrn81u:db10`. Keep the `rasti-dino` entries, files, rewrites and SHORT entry.
  - **`db10/site/games.json` and `db10/launcher/catalog/games.json`:** add the `ape-outbreak` entry.
  - **`db10/site/vercel.json`:** add rewrites for `/ape` and `/ape-outbreak` to `/g.html`.
  - **`db10/site/g.html`:** add `ape: 'ape-outbreak'` to `SHORT`.
  - **New files:** `db10/site/img/ape-outbreak{,-icon,-cover}.*` and `db10/site/downloads/ape-outbreak-1.0.0.zip`.

- [ ] **Step 1: Measure.** `node e2e/perf.cjs` hosts 10 players (9 local bots in `?local`) and 24 zombies in the flat view. It prints draw calls and triangles.
  - **Target:** under 150 draw calls and under 400k triangles. Merge building geometry and instance the props until it passes.

- [ ] **Step 2: Build and run every check.** Run `npm run build && npm test`, then `node e2e/vr.cjs && node e2e/flat.cjs && node e2e/online.cjs`. All pass.

- [ ] **Step 3: Deploy to Vercel.**
  - Create the Vercel project `ape-outbreak` in team `team_shYqfUXzjdgUpECnbCjLCnIZ`, with the root directory `ape-outbreak` and the vite framework.
  - Deploy production from the pushed commit, using `mcp__Vercel__create_deployment` with a GitHub `gitSource`.
  - Fetch the production URL and check for a 200 status and the game's bundle.

- [ ] **Step 4: Add the DB10 store entry.**
  - **Entry fields:** `name` "Ape Outbreak", `genre` "Action · VR · Multiplayer", `url` set to the Vercel URL, and `boards: [{ id: 'best', name: 'Best wave', unit: 'waves', order: 'desc' }]`.
  - **Pictures:** made from the game's own frames.
  - **Zip:** a zip of `dist`.
  - **Deploy:** commit, push, deploy the `db10` project (`prj_zPspYA9AwFXngyMmKAG3mQFjUcmE`) from this branch, then check that `https://db10.fun/ape` serves `g.html` and that `games.json` has both `rasti-dino` and `ape-outbreak`.

- [ ] **Step 5: Message the launcher session.**
  - **How:** `mcp__claude-code-remote__send_message` to session `session_01LDVF8DuUUbbY71z4WzjpmV`.
  - **What it asks:** before its next db10.fun deploy, bring in this branch's DB10 commits (name the commit SHAs), so that the Расти, Дино! and Ape Outbreak entries and short links stay. Say this is at the owner's request.

- [ ] **Step 6: Commit and push** with the message "Ape Outbreak: live on Vercel and db10.fun/ape".
