# Rarefied

A rare-answer trivia climb. Each prompt asks you to name one thing ("Name a fruit"). You get 25 seconds and one
try. A correct answer earns a rarity tier (Common → 1 in a Billion) based on how few people would think of it, and
every answer lifts you higher (rarer answers further), from the meadow through the clouds and the Kármán line toward the galaxy core. Ten Common answers reach orbit; the galaxy core takes a run of rare ones.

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
- **Combos**: correct answers in a row multiply your climb (3 → ×1.25, 5 → ×1.5, 7 → ×2, 10+ → ×3).
- **Achievements**: 30 badges (first jackpot, 10 in a row, reaching the Multiverse, winning a party…).
- **Collection** of every Legendary-or-better answer and jackpot you've found, and a **title** for the
  highest sky layer you've reached.
- **Leaderboard** (`api/scores.js`): best altitudes for 10 Questions, Endless and each day's challenge, stored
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
- Typos (1–2 letters), plurals and aliases ("hippo" = "hippopotamus") count. Letter and length rules are
  checked exactly. An answer that isn't on the list is a miss, and the reveal suggests one that would have counted.
- Every prompt has at least 20 valid answers. There are 5,296 prompts in all.

## Files

| File | What it is |
|---|---|
| `index.html` | The whole game: vanilla JS + CSS + the generated answer data. No build step needed to run it. |
| `api/scores.js` | Vercel Function for the leaderboard (Vercel Blob storage). |
| `build/banks/*.txt` | The answer lists. Edit these to add answers or topics. |
| `build/build.py` | Rebuilds the answer data inside `index.html` (instructions at the top of the file). |
| `tests/check.cjs` | Playwright smoke test: `NODE_PATH=$(npm root -g) node tests/check.cjs`. |

Open `index.html?selftest` to run the built-in checks: tier mapping, prompt count, 1,000 picks with no repeats
and no back-to-back topics, judging of spelling variants, typos, rules and nonsense, and 20+ answers per prompt.

## Adding prompts

Add a block to a file in `build/banks/` (format at the top of `nature.txt`), with answers most common first, then
run `build.py`. Mark a list `derive` to also get letter and length prompts ("…that starts with B"); the build
keeps only the ones with at least 20 answers. Seen prompts are saved in localStorage under `Rarefied:seen`.
