# Ape Outbreak: Lights Out (horror mode) — design

## Intent

A co-op horror mode for Ape Outbreak that makes a group of friends scream together in VR. It's in the same genre as VR gorilla-horror games such as Big Scary: you beat levels one after another, with scary monsters, jumpscares and a puzzle in each. Everything is original: our own name, monsters, levels, art and sounds, and nothing copied from Big Scary. One level is built for megalophobia, the fear of huge things.

Also: make the game a real download, an app you sideload onto a Quest.

## What the user decided

- **Players:** horror is played with friends in the same room (co-op, up to 4).
- **Design:** approved as proposed:
  - **Lobby:** choose HORROR on the computer, and the friends in your room go into a dark level together.
  - **Each level:**
    - **Puzzle:** find 3 glowing objectives (buttons, fuses, lanterns), then reach the exit door.
    - **Monster:** it hunts by sound. Slapping and talking draw it.
    - **Caught:** a monster that catches you plays a jumpscare, and you're out until a friend presses a revive button.
    - **Blasters:** they only stun monsters, for a few seconds. You can't kill them.
  - **Levels:**
    1. **Flooded subway:** a tall, thin stalker that crawls on the ceiling.
    2. **Hospital:** flickering lights, and something that moves only while nobody looks at it.
    3. **The Deep (megalophobia):** you climb scaffolding in a huge dark ocean trench while a creature hundreds of metres long swims past. Its eye opens next to you. Power 3 lanterns to call the elevator before it notices you.
    4. **Finale:** every monster comes back, plus a giant one.
  - **Rewards:** coins and an exclusive hat for each level you clear, and best times on DB10.
  - **"Less scary" setting:** turns off the jumpscare face and screen shake.
  - **Release:** a Quest sideload app, plus the DB10 launcher download for PC.
- **Earlier constraints still hold:**
  - **Devices:** VR, PC and phone.
  - **Voice:** proximity voice with mute.
  - **Accounts:** coins, cosmetics and saves through DB10.
  - **Networking:** peer-to-peer Trystero.

## Goals

- **Four levels:** each finishable in 5–12 minutes by 1–4 players.
- **Scares:** real tension and jumpscares, mostly from monster behaviour and level events, not random noise.
- **Puzzles:** every level has a puzzle the group can split up to solve.
- **Megalophobia:** The Deep is built around scale: a vast trench, tiny scaffolding and a creature you can't see all of at once.
- **Fair failure:**
  - **Last one caught:** if everyone is caught, the level restarts from its beginning, and nobody loses coins.
  - **Joining late:** a player who joins mid-level spawns caged, so they don't arrive inside a puzzle or a chase.
- **Comfort:**
  - **Camera:** it never moves on its own in VR. A jumpscare is shown in front of you, never by moving your view.
  - **"Less scary":** removes the jumpscare face, the screen shake and the loudest stings.

## Non-goals

- No new zombie-wave content.
- No story cutscenes.
- No voice acting.
- No gore or blood. Monsters are creepy, not gory, the same rule as the zombies.
- No public matchmaking for horror. You play with friends by room code, which is also how a solo player starts.

## Anti-goals

- **Not a copy:** recreating Big Scary's levels, monster designs, names or sounds.
- **Not random:** jumpscares that fire randomly or so often they stop being scary.
- **Not unbeatable:** a monster with no counterplay. It must be hearable or visible before it catches you, stunnable, and avoidable by being quiet.
- **Not a slideshow:** a level that drops below 72 fps on Quest. Horror has fewer players, but darkness and lights are expensive.

## Approaches considered (the how was handed to me; my pick)

1. **Horror in the same game and session (picked):**
   - **The world:** the levels are built into the same collision world, far from the city (x = 1000 m and beyond).
   - **Getting there:** pressing HORROR on the computer moves your room into a horror room and teleports everyone. There's no page reload, so VR is never exited.
   - **What it reuses:** movement, blasters, voice, the computer, the shop and saving.
2. **A separate horror page (`?mode=horror`):**
   - **How:** a reload builds only the levels.
   - **Why not:** it's simpler, but leaving the city exits VR and needs a new Enter VR press, and friends must reload too.
3. **A separate horror app:** loses the shop, coins and friends list. Rejected.

## How it works

### Areas

- **Area records:** the world gains named areas:
  - **city:** the existing city, at the origin;
  - **hub:** a dark elevator lobby at x = 1000;
  - **levels:** level 1 at x = 1400, level 2 at 1800, level 3 at 2400, level 4 at 3200.
- **What each area holds:** its boxes, a spawn, its bounds (used for respawns instead of the city fence), its fog and lights, and what it shows.
- **Moving between areas:**
  - **Visibility:** only the current area's view is visible.
  - **Respawn:** "stuck or out of bounds" uses the current area's bounds and checkpoint.
- **Bounds:** BoxWorld bounds grow to ±4000 m. Its grid already covers ±4096 m.

### Rooms and entering horror

- **The HORROR key:**
  - **Where it is:** on the city computer.
  - **In a private room CODE:** everyone in that room is asked to come along. Each player's computer joins the horror room `ape-horror-CODE` (max 4).
  - **In a public room:** it makes a fresh random 5-character code and joins `ape-horror-<code>`. The screen shows the code to share.
- **The hub:**
  - **What's there:** a computer with the usual keys, plus LEVEL 1–4 keys (locked levels are dim), START, CITY and SCARY (full or less scary).
  - **START:** sends a start request to the host. The host teleports everyone into the chosen level.
- **Unlocking:** a level is unlocked when anyone in the room has cleared the one before it. That progress is stored in the wallet (`horror: number[]`, the levels cleared) and synced.
- **CITY:** returns to public city rooms.

### Level state (host-run, like zombie waves)

- **State fields:**
  - `level` and `phase`: lobby, playing, cleared or failed;
  - `timer`;
  - `objectives[]`: each with a kind and done/progress, plus a carrier for fuses;
  - `caught[]`;
  - `exitOpen`;
  - the monsters' states.
- **Sync:** the host broadcasts the state at 5 Hz, and monster positions at 10 Hz (binary, like the zombies). Clients send requests: press, hold, pick up, deliver, revive, caught, noise and start. The host applies each request and rebroadcasts.
- **Host leaves:** the next host takes over from the last state, the same as zombie waves.
- **Objective kinds:**
  - **button:** touch it with a hand (VR) or tap or click it within 2.5 m (flat).
  - **hold:** keep a hand on it for 3 s. It's loud, which feeds noise.
  - **fuse:**
    - **Pick up:** a fuse lies at A, and picking it up attaches it to your hand.
    - **Deliver:** bringing it to a socket at B completes the objective.
    - **Dropped:** if the carrier is caught, the fuse drops where they were.
- **The exit:** it opens when every objective is done. The level is cleared when any free player touches the exit door while it's open.
- **Caught and revive:**
  - **Getting caught:**
    - **A monster touching a free player catches them:** a jumpscare plays locally, then the player is teleported into the level's cage.
    - **In the cage:** caged players can watch through the bars and talk, but can't leave.
  - **Revive:** a free player pressing the revive button (somewhere else in the level) frees everyone in the cage.
  - **Everyone caught:** the level fails. "EVERYONE WAS CAUGHT" shows for 6 s, then the level restarts.
- **Clearing a level:**
  - **Coins and hat:** every player present earns coins (L1 60, L2 80, L3 100, L4 150) and that level's exclusive hat.
  - **Best time:** the time goes to DB10 board `horror<N>` (lower is better).
  - **Afterwards:** everyone returns to the hub.

### Monsters (host-run simulation)

- **Shared rules:**
  - **Senses:** monsters hear noise events and see players in line of sight within a range.
  - **States:** patrol (a waypoint loop), investigate (the last noise), chase (sees someone), stunned and grab.
  - **Blasters:** a hit adds stun. 3 hits within 4 s stun the monster for 4 s, with a 10 s immunity afterwards.
  - **Catching:** a touch on a free player's head or hands (radius 0.45 m) catches them.
- **Noise:**
  - **Sources:** hand slaps (scaled by speed), objective holds, and each client's own voice level (only its own mic, sent as a small noise event about 3 times a second while it's loud).
  - **Hearing range:** loudness × 25 m.
- **The Stretcher (L1, subway):**
  - **Look:** a very tall, thin pale ape with long arms and no face, only two pinprick eyes.
  - **Patrol:** it moves along the tunnel ceiling (its body flips upside down) at 2.2 m/s.
  - **Chase:** it drops to the floor and chases at 5.5 m/s. Players move about 6–8 m/s, so a good mover escapes.
  - **Creak:** it creaks when within 12 m.
- **The Still One (L2, hospital):**
  - **Look:** a porcelain-faced mannequin ape.
  - **Looked at:** it can't move while any free player is looking at it (it's within 35° of their view and in line of sight).
  - **Unwatched:** it moves at 7 m/s toward the nearest player.
  - **Flicker:** the lights go out for 0.3–0.8 s every 8–20 s, and it can move in the dark even while watched.
  - **Scrape:** a scrape sound plays when it moves.
- **The Leviathan (L3, the Deep):**
  - **Look:** a vast eel-whale about 300 m long, made of segments, with glowing spots and one huge eye.
  - **Swimming:** it swims a loop through the trench and can't collide with anything.
  - **Notice meter:**
    - **Filling:** noise fills a shared meter (0–100) that drains at 4 per second. A sound within 20 m of the head adds double.
    - **Full:** the Leviathan surges. Its eye opens right next to the loudest player, a 2 s warning sting plays, then everyone free within 15 m of that player is caught.
    - **Afterwards:** the meter resets to 40.
  - **Passing close:** when it swims within 40 m of a player, that player's controllers buzz and a deep call plays.
  - **Small crawlers:** "Gulpers" patrol the scaffolding and chase like the Stretcher, at 4.5 m/s.
- **The Colossus (L4, the Pit):**
  - **Look:** a 40 m tall rotten giant ape walking around a circular arena wall.
  - **Grab:** every 12–18 s its hand sweeps a lane of the arena. A free player in that lane is caught.
  - **Warning:** a shadow and a rumble come 2 s before each sweep.
  - **The rest of the level:** a Stretcher and a Still One also roam.

### Levels (box geometry plus detail meshes)

1. **Line 9 (flooded subway):**
   - **Layout:** two parallel tunnels, a platform and a maintenance corridor.
   - **Floor:** knee-deep water, shown as a shallow plane, with dripping.
   - **Objectives:** 3 buttons that restore the power: in a ticket booth, a signal room and a stopped train car.
   - **Exit:** the stairs gate.
   - **Revive:** a button on the platform.
2. **St. Hollow Hospital:**
   - **Layout:** corridors, wards and an operating theatre.
   - **Objectives:** 3 fuses carried from wards to the generator room.
   - **Exit:** the lift.
   - **Revive:** a button at the nurses' station.
3. **The Deep:**
   - **Layout:** a 400 m long trench with dark water as fog, with scaffolding towers 60 m tall linked by gantries and cables.
   - **Objectives:** 3 lanterns to hold for 3 s each. They're loud and feed the meter.
   - **Exit:** an elevator cage at the top of the far tower.
   - **Revive:** a button at the start platform.
   - **Lighting:** the only light comes from lanterns, bioluminescence and flashlights.
4. **The Pit:**
   - **Layout:** a circular arena 120 m across with tiered ledges and pillars to hide behind.
   - **Objectives:** 2 fuses plus 1 hold, to power the escape lift.
   - **Exit:** the lift in the centre.
   - **Revive:** a button on the outer ring.

### Scares

- **Jumpscare:**
  - **What you see:** a full-view monster face sprite in front of your eyes for 1.2 s, and a loud sting.
  - **Controllers:** both buzz.
  - **Flat screen:** a red flash and a shake.
  - **Less scary:** a dark fade and a quieter sound instead.
- **Scripted scares:**
  - **What they are:** 3–5 per level, fired by trigger zones, once each per attempt.
  - **Examples:** lights burst, a monster silhouette at the end of a corridor that vanishes, a door slams, a face behind glass, and the eye opening in The Deep.
  - **Who sees them:** they play only for the player who enters the zone.
- **Ambience:**
  - **Sound:** a synthesized drone per level, dripping or hum, and a heartbeat that speeds up as the nearest monster gets closer.
- **Light:**
  - **Your flashlight:** every player has a wrist flashlight. It's a SpotLight for yourself, and a faked light cone for other players.
  - **Level lights:** at most 4 extra real lights per level. Everything else glows (emissive) without casting light.

### Rewards

- **Hats:** four exclusive hats, earned by clearing levels and not sold in the shop:
  - `hat:miner`, with a lamp (L1);
  - `hat:surgeon`, a surgeon's cap (L2);
  - `hat:diver`, a brass diving helmet (L3);
  - `hat:skullcrown` (L4).
- **Where they show:** the shop shows them with "CLEAR LEVEL N" instead of a price.

### Sideload app

- **Quest:**
  - **What gets built:** a Quest app made from the hosted game, using Meta's PWA packaging (`ovr-platform-util create-pwa`), with a manifest, icons and the start URL `https://ape-outbreak.vercel.app/?app=quest`.
  - **What the user gets:** `ApeOutbreak-<version>.apk` in the repo's releases folder, plus one-page instructions for sideloading through developer mode and SideQuest or `adb install`.
  - **Internet:** the game still needs internet, as multiplayer does anyway.
  - **Blocked downloads:** the packaging tools come from Meta's and Google's download sites, which the build environment must allow. If they stay blocked, a Bubblewrap TWA built against the same manifest is the fallback, and it needs the same Google download site.
- **PC:**
  - **Launcher:** the DB10 launcher zip already exists. It gets a version bump with horror included.
- **Web:**
  - **Install:** the site gains a web manifest and a service worker that caches the built files, so it can be installed as a PWA on PC and phone.

## Constraints

- **Performance:**
  - **Frame rate:** 72 fps in the Quest browser with 4 players and one level's monsters.
  - **Budget:** at most about 120 draw calls and about 250k triangles in view.
- **Monsters:** each is built from primitives into instanced or merged meshes. No downloaded rigged models are needed. Detail can come from the free asset libraries where it helps, credited as before.
- **Sounds:** synthesized in WebAudio, plus the existing CC0 files. Pitch-shifted groans give the deep calls.
- **Tests:** every simulation rule gets a Vitest test: monster states, noise, the look check, the notice meter, objectives, caught and revive, clear and fail, the room name and unlocks. Playwright checks:
  - **flat:** a solo player enters the hub, starts L1, presses the objectives, is caught, then clears the level with a debug hook;
  - **online:** two pages share the level state;
  - **VR:** pressing a hub key.

## Left to the builder

- Exact level layouts and box coordinates.
- Monster mesh shapes.
- Sound recipes.
- Which scare goes where.
- Tuning numbers not fixed above.
