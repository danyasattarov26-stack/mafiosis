# Rarefied

A rare-answer trivia climb. Each prompt asks you to name one thing ("Name a fruit"). You get 25 seconds and one
try. Claude judges whether the answer fits and estimates how many people out of N would say the same thing.
The rarer the answer, the higher the tier (Common → 1 in a Billion) and the higher you climb: from the meadow, through
the clouds and the Kármán line, toward the galaxy core.

- **10 Questions**: exactly ten prompts, then a summary.
- **Endless**: three hearts. Every miss costs one, and ten valid answers in a row win one back.

## Files

| File | What it is |
|---|---|
| `index.html` | The whole game: vanilla JS + CSS, no build step, no images (sky is CSS gradients + inline SVG). |
| `api/ai.js` | Vercel Function. Forwards the game's two prompts (the judge and the prompt writer) to Claude. |
| `tests/check.cjs` | Playwright smoke test with a fake judge: `NODE_PATH=$(npm root -g) node tests/check.cjs`. |

Open `index.html?selftest` to run the built-in checks: tier mapping, pool uniqueness, 1,000 picks with no repeats
and no back-to-back topics, the cache key, and the injection guard.

## AI backend

Every AI call goes through `askAI(messages)` in `index.html`, which returns parsed JSON. It tries, in order:
1. `window.claude.use("sample")`, when the page runs as a Claude artifact;
2. `POST api/ai` (or `window.RAREFIED_AI_ENDPOINT`), the function in `api/ai.js`.

`api/ai.js` uses `ANTHROPIC_API_KEY` if it's set. Otherwise it goes through Vercel AI Gateway, using the project's
OIDC token, so no key is needed on Vercel. It only accepts the game's two system prompts, and it caps message sizes.

If the judge can't be reached, the game shows "Judge offline: answers accepted as Common" and keeps those answers
out of best scores.

## Adding prompts

- Hand-written prompts: the `HAND` object (topic → `"prompt|prompt|…"`).
- Templates: the lists after `HAND` (`LETTER_CATS`, `PLACES`, `COLOUR_THINGS`, `RHYMES`, …) and `buildPool()`.
  Letter sets are chosen per category so every combination has at least 20 plausible answers.
- When fewer than 50 unseen prompts remain, the game asks Claude for 30 more and saves them in localStorage.

Prompt ids are a hash of the normalized text, so duplicates collapse. Seen ids are saved in `Rarefied:seen`.
