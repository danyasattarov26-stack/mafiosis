# Rarefied

A rare-answer trivia climb. Each prompt asks you to name one thing ("Name a fruit"). You get 25 seconds and one
try. A correct answer earns one of 14 rarity tiers (Common → 1 in a Billion → 1 in a Trillion → Unique) based on how
few people would think of it, and every answer lifts you higher (rarer answers further), through 15 sky layers from the
meadow past the galaxy core and the edge of the universe to the Multiverse.

**English and Russian.** Settings → Language (defaults to the browser's). Russian has its own menus, 146 answer lists
(`build/banks_ru/*.txt`), 2,000+ prompts and a 30,000-word dictionary. On Russian prompts, answers that aren't on the
Russian list are also tried against the English one, as typed or transliterated (олингито = olinguito). Online games
need everyone on the same language.

- **Worlds** (picker on the home screen, or `?w=mine|obby|heist|abyss|time`): themed versions with their own
  prompts, 15 layers, units, backdrop, bests, seen prompts and leaderboards:
  - *Sky* (the original): climb from the meadow to the Multiverse.
  - *Minecraft*: dig through a blocky world, past ores, the Deep Dark, bedrock and the Nether, down to the End.
  - *Roblox*: climb a giant obby tower, stage by stage, to the winner's room.
  - *GTA*: go from broke to owning the galaxy, in dollars, over a neon city.
  - *Football*: from the local park to the World Cup final and the Ballon d'Or, counted in fans.
  - *Abyss*: dive through the ocean zones to Challenger Deep, then through the Earth's core.
  - *Time Machine*: travel back through history, past the dinosaurs, to the Big Bang.
  The themed lists are in `build/worlds/*.txt` (fan trivia, not affiliated with Mojang, Roblox or Rockstar).
- **Side menu** (☰ on the home screen): worlds (with your best layer in each), skins, achievements, leaderboard,
  settings and how to play.
- **Boss rounds**: every 5th prompt in 10 Questions and Endless is a hard letter-rule prompt with 45 seconds,
  worth double. A Rare-or-better answer beats the boss and earns a power-up.
- **Power-ups** (earned every 3 in a row, up to 3 of each): ❄️ Freeze stops the timer, ×2 doubles one answer,
  🔁 Second chance gives a wrong answer another try.
- **Challenge a friend**: after 10 Questions, share a link with your prompts, answers and altitude; your friend
  plays the same prompts and sees who went further.
- **Daily streak** (🔥 on the home screen) and **skins** for each world's character (miner, obby runner, car,
  footballer, submarine, balloon/rocket, time machine), unlocked by reaching layers 3, 6, 9 and 12, plus a golden
  one for a 7-day streak.
- **Sounds**: 27 public-domain (CC0) recordings from [Freesound](https://freesound.org) in `sounds/` (credits in
  `sounds/CREDITS.md`): answer chimes by tier, a buzzer, boss gong, power-ups, achievements, a whoosh for each new
  layer, a sound for each world (pickaxe, boing, cash register, whistle, bubbles, bells), and a background loop per
  world (birds and wind turning into a space drone in Sky, cave drips, 8-bit music, city, crowd, underwater, a ticking
  clock). Settings has separate switches for effects and background sounds. They load after the first tap.
- **Levels**: every finished game gives XP (points + 50, +150 for the daily). Levels 5, 10, 20, 30 and 50 unlock
  skins in every world.
- **Weekly events** (a new one every Monday, UTC): Double XP, Jackpot Week (Ultimate-or-rarer answers climb ×3),
  Boss Rush (a boss every 3rd prompt), Power Week (start with every power-up), Combo Week (combos twice as strong),
  Speed Week (25 s timer, +25% climb). Each has a goal worth 1,500 XP and a trophy.
- **Voice answers**: the mic button in the answer box uses the browser's speech recognition (English or Russian)
  and picks whichever of its guesses the judge accepts.
- **Install as an app** (free): `manifest.webmanifest`, `sw.js` (works offline after the first visit) and the icons in
  `icons/` (made with Canva). Menu → Install app explains how on iPhone and Android.
- **10 Questions**: exactly ten prompts, then a summary.
- **Endless**: three hearts. Every miss costs one, and ten valid answers in a row win one back.
- **Play with friends**: *Party* (everyone gets the same 10 prompts, the rarest answer wins each round,
  highest altitude wins) or *Co-op* (everyone's answers lift one team, the same answer twice only counts
  once). 2–4 players on one phone (take turns), or up to 8 online with a 4-letter room code. Online play
  sends the few game messages through public Nostr relays (8 relays from Trystero's tested list; client
  bundled in `vendor/nostr.js`), so there's no server and no direct phone-to-phone connection. Each device
  judges every answer itself and resends its latest state every few seconds. Add `?net=local` to try it in
  tabs of one browser; `tests/online-relay.cjs` plays a real match through the relays.
- **Daily challenge**: 5 plain prompts picked from the date, the same for everyone, one try per day.
- **Difficulty**: Easy (plain prompts only), Normal (plus easy letter and rhyme twists), Hard (everything).
- **Helpers**: 35-second timer, 3 hints per run (first letter + length, that round climbs half as much),
  2 skips per run, and every reveal shows the usual answers plus rare ones you could have said.
- **Combos**: correct answers in a row multiply your climb (3 → ×1.1, 5 → ×1.2, 7 → ×1.35, 10+ → ×1.5), and each sky layer costs more than the one below.
- **Achievements**: 30 badges (first jackpot, 10 in a row, reaching the Multiverse, winning a party…).
- **Collection** of every Legendary-or-better answer and jackpot you've found, and a **title** for the
  highest sky layer you've reached.
- **Leaderboard** (`api/scores.js`): best altitudes for 10 Questions, Endless and each day's challenge in every world, stored
  in a private Vercel Blob store (`BLOB_READ_WRITE_TOKEN`). This is the only server code; everything else,
  judging included, runs in the page with no AI and no keys.

## How judging works

- **Topic prompts** ("Name an animal", "Name a dog breed that starts with B") come from 126 hand-written answer
  lists in `build/banks/*.txt`, 15,700+ answers ordered from most to least common. Your answer's position among
  the answers that fit the prompt sets its rarity: the top answer is Common, the deep end reaches Godly.
- **Jackpots** (`build/banks/jackpots.txt`): about 1,200 real but extremely obscure answers (olinguito, pacarana,
  ilama, chess boxing, yubi lakrosse…) with a fixed tier from Ultimate up to 1 in a Billion.
- **Word prompts** ("Name a word that starts with 'bl'", "...rhymes with cat") use a 45,000-word dictionary with
  real-world word frequencies, so rare words score higher. Rhymes come from the CMU pronouncing dictionary.
- Typos (1–2 letters), plurals, aliases ("hippo" = "hippopotamus"), another word order ("Los Santos Radio" =
  "Radio Los Santos"), a "the", missing words ("Los Santos Rock" = "Los Santos Rock Radio") and a single word of a longer answer
  ("Cristiano" = "Cristiano Ronaldo") count, as long as they point to one answer on the list. Letter and length rules are
  checked exactly. An answer that isn't on the list is a miss, and the reveal suggests one that would have counted.
- Every prompt has at least 20 valid answers. There are 5,296 prompts in all.

## Files

| File | What it is |
|---|---|
| `index.html` | The whole game: vanilla JS + CSS + the generated answer data. No build step needed to run it. |
| `sounds/` | The sound files and their credits. |
| `api/scores.js` | Vercel Function for the leaderboard (Vercel Blob storage). |
| `build/banks/*.txt` | The answer lists. Edit these to add answers or topics. |
| `build/worlds/*.txt` | The themed worlds' lists (same format, plus Russian prompt text and `!` jackpot lines). |
| `build/banks_ru/*.txt` | Russian lists (`@id \| noun \| prompt`, then answers most common first). |
| `build/build.py` | Rebuilds the answer data inside `index.html` (instructions at the top of the file). |
| `tools/make-standalone.cjs` | Builds a one-file version of the game (sounds and online play inlined, leaderboard on the live site). |
| `tests/check.cjs` | Playwright smoke test: `NODE_PATH=$(npm root -g) node tests/check.cjs`. |

Open `index.html?selftest` (with the language set to EN) to run the built-in checks: tier mapping, prompt count, 1,000 picks with no repeats
and no back-to-back topics, judging of spelling variants, typos, rules and nonsense, and 20+ answers per prompt.

## Adding prompts

Add a block to a file in `build/banks/` (format at the top of `nature.txt`), with answers most common first, then
run `build.py`. Mark a list `derive` to also get letter and length prompts ("…that starts with B"); the build
keeps only the ones with at least 20 answers. Seen prompts are saved in localStorage under `Rarefied:seen`.
