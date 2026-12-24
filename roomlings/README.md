# Roomlings

Scan your real room in a Meta Quest headset, shrink to toy size (about 20 cm), and crawl, grapple and zip-line around it with up to 9 friends. No scan? There is a ready-made bedroom. Friends on a PC or phone can join on screen.

- `npm run dev`, then open http://localhost:5310. Add `?emulate=quest` to try the headset flow with a fake scanned room (`&noscan` for no scan) and `?local` to connect tabs without the internet.
- `npm test` for the unit tests, and with the dev server running, `node e2e/flat.cjs`, `e2e/vr.cjs` and `e2e/friends.cjs`.
- `quest/README.md` for the headset app.

## How it fits together

- `src/room/scan.ts` reads the headset's room scan (`mesh-detection` and `plane-detection`) and turns it into a clean, closed room. `build.ts` gives it materials, light and collision. The scan holds shapes and labels, not colours.
- `src/game.ts` runs the stages: `scan` and `big` in passthrough, `shrinking`, then `tiny`. It is one passthrough session throughout; an opaque dome hides the real room while tiny.
- `src/sim/` is movement, grapple and zip-line physics (one tiny unit is 1/8 of a metre in the real room).
- `src/net/online.ts` shares the room's shape, only after you press Invite friends, straight to the people who have the code.

Models and textures: see `CREDITS.md`.
