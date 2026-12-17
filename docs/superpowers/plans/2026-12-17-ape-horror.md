# Ape Outbreak: Lights Out (horror mode) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** a 4-level co-op horror mode inside Ape Outbreak. Each level has a monster, a 3-objective puzzle, an exit, caught/revive and jumpscares. The mode is reachable from the city computer without leaving VR. The game also ships as a sideloadable Quest app.

**Architecture:**
- **One world:** a single collision world holds the city (origin) and the horror areas, placed far out along +x. `Game` gains named areas (current area, per-area respawn and bounds, atmosphere).
- **New code:** in `src/horror/`.
  - **Pure simulation:** `levels.ts`, `state.ts`, `monsters.ts` and `scares.ts`, tested with Vitest.
  - **Network encoding:** `proto.ts`.
  - **Rendering:** `view.ts` and `monsterView.ts`.
  - **Glue:** `horror.ts`. `HorrorMatch` is host-run like zombie waves and synced over the same Trystero `Room`.

**Tech Stack:** as Ape Outbreak: Vite 7.1.12, TS 5.8.3, three 0.187.0, trystero 0.27.0, vitest 3.2.7, Playwright with IWER.

**Spec:** `docs/superpowers/specs/2026-12-17-ape-horror-design.md`

## Global Constraints

- **Location:** all code in `ape-outbreak/`. The mode's name in the game is "LIGHTS OUT". Never Big Scary's names, levels, monster designs or sounds.
- **Areas:** hub at x = 1000, L1 at 1400, L2 at 1800, L3 at 2400, L4 at 3200. City unchanged at the origin. BoxWorld bounds 4000.
- **Rooms:** horror rooms are `ape-horror-<CODE>`, max 4 players. Codes are `A–Z0–9`, 1–8 characters.
- **Monster numbers (from the spec):**
  - **Stretcher:** patrol 2.2, chase 5.5 m/s.
  - **Still One:** 7 m/s when unwatched. Watched means within a 35° cone with line of sight. Blackouts last 0.3–0.8 s, every 8–20 s.
  - **Gulper:** chase 4.5 m/s.
  - **Leviathan:** meter drains 4/s, surges at 100, resets to 40. Noise within 20 m of its head counts double. Surge radius 15 m, with a 2 s warning.
  - **Colossus:** sweeps every 12–18 s, with a 2 s warning.
  - **All monsters:** catch radius 0.45 m. Stun is 3 hits within 4 s, lasts 4 s, then 10 s of immunity. Hearing range is loudness × 25 m.
- **Rules:**
  - **Hold objectives:** 3 s.
  - **Failing:** "EVERYONE WAS CAUGHT" for 6 s, then the level restarts.
  - **Clearing:** returns everyone to the hub after 6 s. Coins are L1 60, L2 80, L3 100, L4 150. Hats are `hat:miner`, `hat:surgeon`, `hat:diver` and `hat:skullcrown`. Best times go to DB10 boards `horror1`–`horror4`.
- **Comfort:** the VR camera never moves on its own. Jumpscares are a face shown in front of the eyes. "Less scary" mode removes the face and the shake.
- **Performance:**
  - **Budget:** ≤ 120 draw calls in a level view.
  - **Lights:** at most 4 extra real lights per level, plus one SpotLight flashlight for the local player.
- **Assets:** primitives and canvas textures, plus the existing CC0 sounds. Credits are as before.
- **Commits:** end with the session's two attribution lines. Push to `claude/modest-johnson-ibg2gt` only.

## Review Focus

1. **Joining mid-level:** the newcomer spawns caged and gets the current state. Pinned in Task 2 (`addPlayer` mid-level).
2. **The host leaves mid-chase:** the new host resumes from the last state and monster snapshot, with no double catch. Pinned in Task 2 (`from(snapshot)`) and Task 3 (`Monsters.from`).
3. **A fuse carrier is caught or leaves:** the fuse drops where they were. Pinned in Task 2.
4. **A Leviathan surge catches the whole party at once:** the level fails and restarts; it doesn't get stuck. Pinned in Task 2 (catching the last free player in the same step).
5. **Leaving horror mid-level with CITY:** city waves resume, horror monsters stop, and voice still works after the room switch. Pinned in the Task 5 e2e.

---

### Task 1: Areas and level geometry

**Files:**
- Create: `src/horror/levels.ts`, `src/horror/levels.test.ts`
- Modify: `src/game.ts`, `src/world/city.ts`

**Interfaces:**
- Produces, in `levels.ts`:
  - `type AreaId = 'city'|'hub'|'l1'|'l2'|'l3'|'l4'`
  - `AREA_X: Record<Exclude<AreaId,'city'>, number>`
  - `interface Area { id: AreaId; min: V3; max: V3; spawn: V3; floorY: number; dark: boolean; fog: [string, number, number] }`
  - `type ObjDef = { kind: 'button' | 'hold'; at: V3 } | { kind: 'fuse'; at: V3; socket: V3 }`
  - `interface LevelDef { n: 1|2|3|4; area: Area; boxes: Box[]; start: V3; cage: { min: V3; max: V3; at: V3 }; revive: V3; exit: V3; objectives: ObjDef[]; monsters: { kind: MonsterKind; at: V3; path: V3[] }[]; scares: ScareDef[]; lights: V3[]; ceilingY: number }`
  - `interface HubDef { area: Area; boxes: Box[]; computer: V3; exitToCity: V3 }`
  - `buildHub(): HubDef`, `buildLevel(n): LevelDef`, `allAreas(): Area[]`
  - `MonsterKind`, re-exported for Task 3: `'stretcher'|'still'|'gulper'|'leviathan'|'colossus'`
  - `ScareDef = { at: V3; r: number; kind: 'lights'|'silhouette'|'slam'|'face'|'eye' }`
- Produces, in `Game`:
  - `areas: Map<AreaId, Area>` and `area: AreaId`
  - `goArea(id: AreaId, at?: V3)`: teleports, swaps the atmosphere, and emits `'area'`
  - `respawn()`: uses the current area's spawn, or `checkpoint` when it's set
  - `checkpoint: V3 | null`
  - `outOfArea(p: V3): boolean`: outside the area box by more than 5 m, or below `floorY - 10`

- [ ] **Test:** `levels.test.ts`. For the hub and each of the 4 levels, check:
  - each level has exactly 3 objectives, plus a cage, a revive button and an exit;
  - every point (start, revive, exit, objective positions and fuse sockets) is not inside a box and has a surface within 3 m below it;
  - every point is within its area's box;
  - the area boxes don't overlap each other or the city (|x| ≤ 101);
  - L3's area spans at least 300 m in x, which pins the megalophobia scale;
  - every monster path has at least 2 points, all inside the area.
- [ ] **Implement:** the levels, with box layouts per the spec's level descriptions. Run `npx vitest run src/horror`, expecting PASS.
- [ ] **Game areas:**
  - The world is built from the city boxes, the hub boxes and every level's boxes, with bounds 4000.
  - `needsRespawn` uses `outOfArea`.
  - Add a test in `levels.test.ts`: `outOfArea` is true 6 m outside L1's box and false at L1's start.
- [ ] **Commit.**

### Task 2: Level state (host rules)

**Files:**
- Create: `src/horror/state.ts`, `src/horror/state.test.ts`

**Interfaces:**
- `type HPhase = 'lobby'|'playing'|'cleared'|'failed'`
- `interface ObjState { done: boolean; progress: number; carrier: string; pos: V3 }`
- `type HEvent = {k:'start',level} | {k:'obj',i} | {k:'open'} | {k:'caught',id} | {k:'revived',ids:string[]} | {k:'cleared',level,time} | {k:'failed'} | {k:'restart',level} | {k:'lobby'}`
- `class HorrorState`:
  - fields: `level`, `phase`, `timer`, `objs`, `caught: Set<string>`, `players: Set<string>`, `cleared: number[]`
  - methods:
    - `addPlayer(id)` and `removePlayer(id)`
    - `start(level, defs: ObjDef[]): HEvent[]`
    - `press(i, by)`, `hold(i, by, dt)`, `pickup(i, by)`, `deliver(by, at: V3)`, `catch(id, at?: V3)`, `revive(by)`, `reachExit(by)`
    - `step(dt): HEvent[]`
    - `exitOpen(): boolean`
    - `snapshot(): HSnap` and `static from(s: HSnap)`
- Free functions, in `state.ts`:
  - `unlocked(cleared: number[]): number[]`
  - `horrorRoom(code): string`
  - `randomCode(rnd): string` (5 characters)

- [ ] **Tests:**
  - **Objectives:**
    - a button press marks it done;
    - a hold needs 3 s in total (2.9 s isn't enough);
    - a fuse is done only when delivered within 1 m of its socket;
    - the exit opens only when all 3 are done.
  - **Caught and revive:**
    - catching a carrier drops the fuse at the catch position;
    - `revive` frees every caught player;
    - a caught player can't press, pick up or revive.
  - **Fail and restart:**
    - catching the last free player gives `failed`;
    - 6 s later comes `restart` with the objectives reset;
    - two players caught in the same step still give a single `failed`.
  - **Clearing:**
    - `reachExit` while the exit is open gives `cleared`, with the time;
    - 6 s later comes `lobby`;
    - the level is added to `cleared`.
  - **Joining and leaving:**
    - `addPlayer` mid-level puts the player in `caught`;
    - a carrier leaving drops their fuse.
  - **Snapshots:** a `snapshot`/`from` round trip keeps every field.
  - **Unlocks:** `unlocked([])` is `[1]`, and `unlocked([1,2])` is `[1,2,3]`.
  - **Room names:** `horrorRoom('ab1')` is `'ape-horror-AB1'` and rejects bad codes; `randomCode` gives 5 characters from `A–Z0–9`.
- [ ] **Implement, run, commit.**

### Task 3: Monsters (host simulation)

**Files:**
- Create: `src/horror/monsters.ts`, `src/horror/monsters.test.ts`

**Interfaces:**
- `MON`: the spec's numbers.
- `interface Monster { id; kind; pos: V3; vel: V3; yaw; state: 'patrol'|'investigate'|'chase'|'stunned'; wp: number; stunT; hits: number[]; immuneT; target: string; heard: V3|null }`
- `interface Seen { id: string; pos: V3; look: V3; free: boolean }`
- `class Monsters`:
  - `constructor(world: Collider & { raycast }, level: LevelDef)` and `list: Monster[]`
  - `meter: number`: the Leviathan's notice meter
  - `blackout: number`: seconds of darkness left in L2
  - `noise(at: V3, loud: number)`
  - `hit(id, now): 'stun'|'hit'|'immune'`
  - `step(dt, seen: Seen[]): MEvent[]`
  - `snapshot()` and `static from(world, level, snap)`
- `type MEvent = {k:'catch', id: string, by: number} | {k:'warn', at: V3, kind: 'surge'|'sweep'} | {k:'surge', at: V3, victims: string[]} | {k:'sweep', lane: number, victims: string[]} | {k:'blackout', dur: number}`
- `watched(m: Monster, seen: Seen[], world): boolean`

- [ ] **Tests:**
  - **Stretcher:**
    - it patrols its path at ≤ 2.2 m/s;
    - it sees a free player 10 m away in line of sight and chases at 5.5 m/s;
    - it doesn't see through a box;
    - a noise of loudness 1 at 20 m makes it investigate, but at 30 m it doesn't;
    - reaching 0.45 m gives `catch`.
  - **Stun:**
    - 3 hits within 4 s stun it for 4 s, during which it doesn't move;
    - hits in the next 10 s return `immune`.
  - **Still One:**
    - it doesn't move while watched;
    - it moves when nobody looks;
    - it moves during a blackout even while watched;
    - looking 40° away counts as not watched.
  - **Leviathan:**
    - noise fills the meter and the meter drains at 4/s;
    - at 100 there's a `warn`, then `surge` 2 s later, catching free players within 15 m of the loudest noise;
    - the meter then resets to 40.
  - **Colossus:**
    - a `warn` comes 2 s before each `sweep`;
    - sweeps are 12–18 s apart;
    - the victims are the free players in the swept lane.
  - **Snapshots:** a `snapshot`/`from` round trip keeps positions and states.
- [ ] **Implement, run, commit.**

### Task 4: Seeing it: levels, monsters, flashlight, atmosphere, screenshots

**Files:**
- Create: `src/horror/view.ts` and `src/horror/monsterView.ts`
- Modify: `src/game.ts` (atmosphere per area)

**Interfaces:**
- `class HorrorView`:
  - `constructor(game, levels: LevelDef[], hub: HubDef)` builds a group per area and only shows the current one;
  - `setObjectives(n, objs: ObjState[], exitOpen)`;
  - `update(dt)`.
- `class MonsterView`: `sync(list: Monster[], t, dt)`, `face(kind): THREE.Texture` (the jumpscare face).
- `Flashlight`: a SpotLight on the local player's right wrist, plus fake light-cone meshes for remote players.
- **Dev hook:** `?horror=<n>` (dev or `local`) starts solo in level n, for screenshots and e2e.

- [ ] **Screenshots:** Playwright shots of the hub, L1, L2 and L3 (including the Leviathan's eye in view) and L4. Look at each and fix what's wrong.
- [ ] **Perf check:** draw calls in each level view are ≤ 120, recorded via `renderer.info`.
- [ ] **Commit.**

### Task 5: Playing it: HorrorMatch, network, computers

**Files:**
- Create: `src/horror/horror.ts`, `src/horror/proto.ts`, `src/horror/proto.test.ts`, `e2e/horror.cjs`
- Modify:
  - `src/ui/terminal.ts`: `Terminal(variant: 'city'|'hub')`. The city keys gain `HORROR`. The hub keys are `ROOM`, `MIC`, `SCARY`, `CITY`, `START` and `L1`–`L4`. New actions: `{k:'horror'}`, `{k:'level',n}`, `{k:'start'}`, `{k:'city'}` and `{k:'scary',less}`.
  - `src/ui/computerView.ts`: a hub computer instance.
  - `src/match.ts`: an `active` flag, so waves pause outside the city.
  - `src/net/online.ts`: `joinHorror(code)`, horror rooms with max 4, and the infection touch guarded to the city.
  - `src/main.ts`
- **Messages:**
  - `'hs'` is the state snapshot (host, 5 Hz).
  - `'hm'` is the binary monsters (host, 10 Hz).
  - `'hq'` is a client request `{op, i?, at?}`, with ops `press|hold|pickup|deliver|revive|caught|exit|start|noise`.
  - `'hgo'` is "follow me into horror", with `{code}`.

- [ ] **Tests:**
  - `proto.test.ts`: a monsters encode/decode round trip within 1 cm.
  - `terminal.test.ts`, new cases:
    - HORROR returns `{k:'horror'}`;
    - on the hub, L2 is refused when it isn't unlocked;
    - START gives `{k:'start'}`.
- [ ] **e2e (`horror.cjs`, flat, solo):**
  - press HORROR on the city computer and arrive in the hub;
  - START L1 and arrive at the start;
  - press the 3 buttons (debug teleport plus a tap), and the exit opens;
  - get caught (place the Stretcher at the head): the jumpscare overlay shows and you're in the cage;
  - get revived by debug, reach the exit, see `cleared`, and return to the hub;
  - press CITY: back in a public city room, zombies resume and there are no errors.
- [ ] **Commit.**

### Task 6: Scares, sound, "less scary"

**Files:**
- Create: `src/horror/scares.ts`, `src/horror/scares.test.ts`
- Modify: `src/audio.ts` (horror recipes), `src/soundWire.ts`

**Interfaces:**
- `class ScareZones`:
  - `constructor(defs: ScareDef[])`
  - `check(pos): ScareDef[]`: each zone fires once per attempt
  - `reset()`
- `Jumpscare.play(kind, less: boolean)`
- New sounds: `sting`, `creak`, `scrape`, `heartbeat`, `drip`, `deepcall`, `rumble` and `jumpscare`; ambient drone per level.

- [ ] **Tests:**
  - a zone fires once when entered, not again until `reset`;
  - every horror recipe renders through `OfflineAudioContext` with no errors (extending `audio.test.ts`).
- [ ] **Commit.**

### Task 7: Rewards

**Files:**
- Modify: `src/meta/cosmetics.ts`, `src/meta/wallet.ts` (with tests), `src/render/gorilla.ts` (4 hat meshes), `src/ui/stallView.ts`, `src/meta/meta.ts`, `src/meta/db10.ts` (`postHorror(n, seconds)`), and the DB10 catalog boards.

- [ ] **Tests:**
  - `wallet.horror` defaults to `[]`, and `merge` takes the union;
  - `clearLevel(w, n, signedIn)` adds coins once per clear event and grants that level's hat;
  - `buy('hat:miner')` is false.
- [ ] **Commit.**

### Task 8: Online and VR checks, performance

- [ ] **e2e:**
  - two pages in the same horror room: the host starts L1 and both arrive; a button press on the client shows as done on the host.
  - VR (IWER): press START on the hub computer with a fingertip.
- [ ] **Perf:** all five areas' draw calls are ≤ 120.
- [ ] **Commit.**

### Task 9: Installable and sideloadable

**Files:**
- Create: `public/manifest.webmanifest`, `public/sw.js`, icons, `quest/README.md`, `quest/build-apk.sh`

- [ ] Manifest and service worker (cache the built files). The page registers the worker in production only.
- [ ] Quest APK: `ovr-platform-util create-pwa` (needs `dl.google.com` and `securecdn.oculus.com` allowed, asked through the environment card). Output in `quest/` or a GitHub release asset.
- [ ] Deploy to Vercel, bump the DB10 catalog version and zip, and send the launcher-session message.
