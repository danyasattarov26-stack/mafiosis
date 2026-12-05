# DB10

DB10's game store and launcher.

- **`site/`** is the website (Vercel project `db10`, https://db10-games.vercel.app): a store page with every game, the
  Windows download, how to play on iPhone/Android, and what's new. `games.json` is the catalog the site and the
  launcher both read. `api/account.js` keeps DB10 accounts and friend lists in a private Vercel Blob store.
  `launcher/latest.yml` tells installed launchers about new versions.
- **`launcher/`** is the DB10 Launcher (Electron, Windows), styled like Steam: STORE, LIBRARY and FRIENDS.
  - *Install* downloads a game's zip from the site and unpacks it; *Play* runs that offline copy from
    `db10://<game>/` (its `/api/` calls go to the game's website), *Play online* opens the website in the window.
  - Play time, last played, installed versions and mods are kept in `library.json` in the app-data folder.
  - Mods: games with `mods` in the catalog get a Mods tab; enabled mods are written into the game's own storage
    key before it starts (Make Your Earth uses `mye-mods`).
  - Friends see each other online and what they're playing through public Nostr relays (no server load).
  - It updates itself (electron-updater, generic provider reading `site/launcher/latest.yml`).

## Releasing

1. Build the games (`npm run build` in each game folder) and zip each `dist/` as `site/downloads/<id>-<version>.zip`.
2. Update `site/games.json` (version, zip URL, size, news) and copy it to `launcher/catalog/`.
3. In `launcher/`: raise `version` in package.json, then `node build-win.mjs` (no Wine needed: it stamps the icon
   with resedit and compiles `installer.nsi` with makensis). It writes `dist/DB10-Launcher-Setup-<v>.exe` and
   `dist/latest.yml`.
4. Copy the installer to `site/downloads/` and `latest.yml` to `site/launcher/`, commit and deploy the site.
   (Downloads are served by the site itself; GitHub releases can't be created from Claude's sessions.)

## Domain

The site runs on db10-games.vercel.app. When you buy db10.fun (or another domain), add it to the `db10` project and
each game's project (`rarefied.db10.fun`, …), then change `STORE` in `launcher/main.js` and `ui/app.js` and the
url in `build-win.mjs` / `package.json`.

## Paid games, releases and admins (1.3)

- **Admins** are the DB10 account names in the Vercel env var `DB10_ADMINS` (comma separated). Admins see an Admin box on store pages,
  a "⚑ Reported" view in Community, and Ban / Gift buttons on player profiles. Admins own every paid game.
- **Releasing a game ("drop it in")**: open the game's store page in the launcher as an admin and press **Upload game folder…**
  (the folder with `index.html`) or **Upload .zip…**. The build is uploaded in 4 MB parts to private Blob storage, the game stops
  being "Coming soon" right away for everyone, and buyers can install it. **Take this build down** undoes it.
- **Buying** uses Stripe Checkout. Set `STRIPE_SECRET_KEY` on the Vercel project (Settings → Environment Variables) to switch it on.
  The price comes from `priceCents`/`currency` in `games.json` (Moped Garage: 300 = €3.00). No webhook is needed: the launcher
  asks the API to check the Checkout session after the player pays.
- **Gifting**: admins press 🎁 on a paid game's store page or on a player's profile.
- **Game kit**: games running in the launcher get `window.DB10` with `submitScore(board, score)`, `unlock(ids)` and `player()`.
  Boards and achievements are declared per game in `games.json` (`boards`, `achievements`). Games that don't use the kit can be
  tracked from their saved data with `track` (see Rarefied).

## 1.4

- **Weekly challenge**: one goal for everyone each week (see `CHALLENGES` in `site/api/account.js`). Finishing it gives the 🗓️ Weekly hero badge.
- **Activity**: friends' achievements, scores, posts and new friends, plus a heads-up when someone beats your score.
- **Downloads** run from a queue and can be paused and resumed (the API answers `Range` requests). **Verify files** in Manage checks an installed game against the file list saved at install, and **Repair** downloads it again.
- **Community games**: players press *Submit your game* in the store (name, pitch, cover, a .zip with `index.html` at the top, up to 150 MB). An admin sees it in the store with ✔ Approve / ✖ Reject. A new build from the creator goes back to review.
- **DB10 on the web**: `site/app/` is the launcher's screens in a browser (phones too): sign in, friends, chat, community, profiles and leaderboards. After changing `launcher/ui`, run `node tools/sync-web.mjs`.
- **Moonhop**, a new one-button space platformer (`games/moonhop`), with a leaderboard and achievements. Road Dodger now has a leaderboard and achievements too.
