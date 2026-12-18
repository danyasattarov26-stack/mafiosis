# Ape Outbreak: design

## Intent

An online VR game in the style of Gorilla Tag. You are a gorilla who moves only with your arms, slapping the
ground, walls and cars to fling yourself through an abandoned city. Waves of zombie gorillas chase you, and you
shoot them back with blasters strapped to your wrists. A zombie's touch infects you. Infected players become
zombie gorillas and hunt their friends, and the round ends when everyone is infected.

Why: the arm-swinging movement is the fun, and the zombie horde gives it stakes, with the chance to fight back.
The game sits next to the owner's other VR games (STANDSTILL, Crumple Zone) and their other online games on DB10.

It is an original game with its own name, city, characters and look. It is not a copy of Gorilla Tag's maps,
models, art or sounds, and it never uses Gorilla Tag's name.

## Goals

- Gorilla arm locomotion in VR that feels right: grippy, springy, fast when you swing well.
- Endless zombie waves, the infection rule, and survivors knocking infected players back with blasters.
- Online play for up to 10 players in public rooms, plus private rooms joined by typing a code on an in-world
  computer.
- Voice chat in every room, with a mute button for each player.
- Coins earned in play, spent on cosmetics, saved to the player's DB10 account.
- Playable in VR on Quest, and on PC and phone in a flat-screen mode.

## Non-goals

- No game server of our own. Players connect directly to each other (decided, see Approaches).
- No real-money purchases.
- No survivor-vs-survivor damage.
- No more than one map at launch.
- No ranked matchmaking or skill rating.

## Anti-goals (a failure even if it technically works)

- Feeling sick in VR. The camera never moves on its own. Only your own arms move you.
- Stutters on Quest. 72 frames a second in the Quest browser with 10 players is the bar.
- Looking or sounding like a Gorilla Tag clone instead of its own game.
- Gore. Zombies are cartoony, and a burst zombie pops into green goo and smoke.

## Constraints

- **Stack:** Vite, TypeScript and three.js, matching the owner's other games (Расти, Дино! uses three 0.187).
  VR is WebXR, as in STANDSTILL and Crumple Zone.
- **Location:** a new folder, `ape-outbreak/`, in this repo, on the branch this session develops on.
- **Hosting:** a Vercel project, `ape-outbreak`, like the owner's other games. It also goes into the DB10 store,
  with a `db10.fun/ape` short link. The db10.fun site is also redeployed by the owner's DB10 launcher session, so
  that session is told to keep the Расти, Дино! and Ape Outbreak entries when it redeploys (the owner's choice).
- **Networking:** peer-to-peer with Trystero (WebRTC, with peers finding each other through public Nostr relays),
  as Game Store Together and Make Your Earth already do.
- **Accounts:** the DB10 account API (`https://db10.fun/api/account`) allows cross-site calls. It already has:
  - sign-up and login (`op: login`, `op: signup`);
  - per-game save data (`op: save` with `game: 'ape-outbreak'`);
  - leaderboards (`op: score`).
- **Assets:**
  - **Models and textures:** free model libraries, CC0 or CC BY, with credits kept in `CREDITS.md` and on an
    in-game credits board.
  - **Sounds:** CC0 sounds. Any synthesized ones are made in code.
  - **Ripped game assets:** never.

## Approaches

The big choice was how 10 players connect.

| Approach | Gains | Costs |
|---|---|---|
| **A. Direct connections (picked)** | No server to pay for or run. Matches the owner's other games. | Each device talks to every other one. Some school or work networks block it. Peers see each other's internet addresses. |
| B. A small game server | Smoothest with 10 players, works on any network, hides addresses. | A few dollars a month and something to keep running. Voice is still direct unless a voice service is paid for. |
| C. A hosted live-data service (Supabase Realtime) | No server of our own, and Game Store Together already supports it. | 10 players sending positions many times a second soon use up the free monthly limit, then it costs money. |

The owner picked **A**: it is free, matches their other games, and proximity voice (below) keeps devices
light. If network or privacy problems show up, moving to B later is a contained change behind the same
network layer.

## The game

### Moving like a gorilla (VR)

- **No buttons for moving.** Each hand is a small sphere that follows its controller. The body is a sphere at
  the head.
- **Pushing off:** when a hand meets the world (ground, wall, car, ledge), it sticks at the contact point. Moving
  that hand then moves the body the opposite way. Slapping down and back throws you forward and up.
- **Flinging:** when a hand leaves a surface, the body keeps the velocity of the recent hand motion (averaged
  over the last few frames, inverted, multiplied a little and capped). Gravity and a little air drag do the rest.
- **Reach:** arms have a maximum length, so a hand can't pull the body through the world.
- **Comfort:** a light speed vignette at high speed, toggled on the computer.
- **Faster when infected:** infected players get a small speed boost, so the chase works.

This is the well-known arm-locomotion technique, written fresh for this game. It is a mechanic, not anyone's
code or assets.

### Moving on PC and phone (flat-screen)

- **Controls:**
  - **PC:** WASD to run, mouse to look, Space to jump, left mouse to fire.
  - **Phone:** a left thumbstick to run, swipe to look, buttons for jump and fire.
- **Climbing:** run and jump at a wall to grab it and climb, and jump again to leap off. Ledges and fire escapes
  can be climbed the same way.
- **Speed:** flat-screen players are tuned to be about as fast as an average VR player, not faster.

### Wrist blasters

- **Firing:** a blaster is strapped to each wrist, so hands stay free to swing. In VR, holding a hand's trigger
  fires that blaster. Flat-screen players fire both from the screen centre.
- **Shots:** a visible bolt that hits almost instantly, with a short range of about 40 metres.
- **Heat:** about 6 shots a second per blaster. A heat bar on each wrist slows firing if it is held too long.
- **On zombies:** a hit does damage and knocks the zombie back. A zombie bursts into goo at zero health.
- **On infected players:** a hit knocks them back and stuns them for about a second. It does no damage and never
  cures them.

### Zombies and waves

- **Who runs them:** the city's zombie gorillas are controlled by one player's game, the host (see Online).
- **Wave size:** each wave sends more zombies, scaled by wave number and by the number of survivors. A short
  break between waves shows "Wave N" on a big billboard.
- **Types**, unlocking as waves go up:
  - **Shambler:** slow, from wave 1.
  - **Runner:** fast, from wave 3.
  - **Climber:** goes up walls quickly, from wave 4.
  - **Leaper:** jumps at you from range, from wave 6.
  - **Brute:** big, needs many hits, knocks you away, from wave 8.
- **How they move:** zombies run along streets toward the nearest survivor and climb walls toward them. They
  can't follow perfectly across rooftop gaps, so swinging well keeps you safe. A cap on live zombies keeps
  Quest smooth.

### Infection and rounds

- **Getting infected:** a touch from a zombie or an infected player's hand or body infects a survivor at once.
  Their gorilla turns into a rotting green zombie gorilla. They lose their blasters and hunt the others.
  Infecting a survivor earns coins.
- **Round end:** the round ends when no survivors are left. The billboard shows the wave reached and who lasted
  longest. After about 10 seconds everyone respawns as a survivor at wave 1.
- **Joining mid-round:** a player who joins mid-round starts infected, and becomes a survivor next round.
- **Solo:** alone in a room, the game is the same. When you are infected the round ends.
- **Score:** a player's best wave is their score, posted to the DB10 leaderboard for Ape Outbreak.

### The city (one map)

- **Size and layout:** an abandoned city about 200 by 200 metres. It has:
  - streets with wrecked cars and buses;
  - 4 to 8 storey buildings with ledges, broken windows and fire escapes;
  - rooftops with gaps a good swing can cross;
  - water towers, billboards and a collapsed overpass.
- **Spawn:** the start point is a central rooftop with the computer, the cosmetics stall, mirrors and the credits
  board.
- **Edges:** fences and rubble walls you can't get past.
- **Style:** stylised low-poly, dusk light, drifting smoke and flickering street lights. The look is bright
  enough to read clearly in a headset.

### The computer

- **What it is:** a chunky old computer on the spawn rooftop, with a screen and a big physical keyboard.
- **Pressing keys:** in VR you press its keys with your fingertip. On PC and phone you click or tap them.
- **Keys:** A to Z, 0 to 9, Delete and Enter, plus buttons for **ROOM**, **NAME**, **MIC**, **COMFORT** and
  **LEAVE**.
- **ROOM:** type a code of up to 8 characters, then Enter, to join that private room. LEAVE goes back to public
  rooms.
- **NAME:** set the name shown above your gorilla.
- **MIC:** mic on, off or push-to-talk.
- **COMFORT:** the speed vignette on or off.
- **Screen:** shows the current room (public or the code), the players in it and who is muted.

### Online

- **Public rooms:**
  - Pressing nothing puts you in a public room.
  - The game looks for a public room with fewer than 10 players and joins it, or opens a new one.
  - Public room names are numbered within a small fixed pool, so players can find each other.
- **Private rooms:** rooms joined by a code are private. Only people with the code can get in.
- **Host:** the longest-connected player hosts. Their game runs the zombies and waves and sends them out. If they
  leave, the next longest-connected player takes over without a restart.
- **What gets sent:**
  - **Each player's own:** head and hand positions, a few times a second, smoothed on other screens.
  - **The host's:** zombie positions, compactly.
- **Who decides hits:** each player's game decides its own shots, and the host confirms zombie damage.
  Infection is decided by the touched player's own game, which avoids arguments over lag.
- **Voice chat:**
  - Voice works in every room, public and private, for everyone, signed in or not (the owner's choice).
  - **Proximity:** each device connects voice only to the few nearest players (about 4, within roughly 25
    metres) and fades their volume with distance. That keeps 10-player rooms light on Quest and phones.
  - **Muting:** each player has a mute button, on their name tag and on the computer screen.
  - **Blocking:** blocking a player mutes them and hides their name for good on that device.

### Coins and cosmetics

- **Earning coins:**
  - per zombie burst;
  - more per wave survived;
  - per survivor infected while you're a zombie.
- **Spending:** coins buy cosmetics at the stall on the spawn rooftop. In VR you touch an item, then the BUY
  button. Mirrors let you see yourself.
- **Launch set:** about 12 hats, 8 fur colours and 4 blaster skins. One fur colour and one blaster are free.
- **Saving:**
  - **Signed in:** saved to the player's DB10 account (`op: save`, game `ape-outbreak`), so it follows them
    between Quest, PC and phone.
  - **Not signed in:** saved on the device, and merged into the account the first time they sign in.
  - Sign-in is a DB10 name and password, typed on the computer keyboard.

## Sound

- **Effects:** zombie groans and screeches, slaps on concrete and metal, blaster zaps, goo pops, the infection
  sting, the wave horn.
- **Music:** a low, tense music bed that rises with the wave.

## Testing

- **Unit tests (Vitest):**
  - the locomotion maths (push-off, fling velocity, the reach limit);
  - wave sizing and zombie-type unlocks;
  - the infection and round rules;
  - coin awards;
  - merging a device save into an account save.
- **Flat-screen play (headless Chromium):** the game loads with no console errors. A bot runs, jumps, climbs and
  shoots, a wave spawns, and infection ends the round. Screenshots go to the owner.
- **VR in a browser:** the Immersive Web Emulation Runtime emulates a headset and controllers in Chromium, to
  script slaps and swings and check that the body moves.
- **Online:** several browser windows in one room. They check that players see each other, zombies match,
  infection spreads, the host hands over when the host leaves, and voice connects to the nearest players.
- **Real devices:** the owner tries it on a Quest and a phone. Swing feel is tuned from what they report.

## Settled by the builder (calls made in writing this up)

- **Name:** Ape Outbreak, with folder `ape-outbreak/` and Vercel project `ape-outbreak`.
- **Speeds and timings:** heat, stun length, coin amounts and wave sizes are starting values, tuned in play.
- **Joining mid-round:** players who join mid-round start infected.
- **Reports:** blocking is on-device only. The DB10 account API's report feature covers community posts, not
  players, so player reports would need a change to DB10 itself and are left for later.
- **Cosmetics stall:** cosmetics are bought at a stall next to the computer, not on the computer.
- **Waves on the billboard:** waves are announced on an in-world billboard, with no menus floating in front of
  your face.

## Left to the builder

- **Network details:** exact message formats, smoothing, and how public rooms are numbered and found.
- **City layout:** the building layout, as long as it gives street, wall, ledge and rooftop routes and gaps.
- **Models:** finding the gorilla, zombie gorilla and city models in free libraries, or building simple ones in
  code where nothing fits.
- **Zombie pathing:** steering plus wall climbing is enough. A full navigation mesh isn't required.
