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
