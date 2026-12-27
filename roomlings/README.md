# Roomlings

Scan your real room in a Meta Quest headset, shrink to toy size (about 20 cm), and crawl, grapple and zip-line around it with up to 9 friends. No scan? There is a ready-made bedroom. Friends on a PC or phone can join on screen.

- `npm run dev`, then open http://localhost:5310. Add `?emulate=quest` to try the headset flow with a fake scanned room (`&noscan` for no scan) and `?local` to connect tabs without the internet.
- `npm test` for the unit tests, and with the dev server running, `node e2e/flat.cjs`, `e2e/vr.cjs` and `e2e/friends.cjs`.
- `quest/README.md` for the headset app.

## How it fits together

- `src/room/scan.ts` reads the headset's room scan (`mesh-detection` and `plane-detection`) and turns it into a clean, closed room. `build.ts` gives it materials, light and collision. The scan holds shapes and labels, not colours.
- `src/game.ts` runs the stages: `scan` and `big` in passthrough, `shrinking`, then `tiny`. It is one passthrough session throughout; an opaque dome hides the real room while tiny.
- `src/room/scan.ts` turns a headset scan into flat walls plus a list of things; `fit.ts` picks the furniture model, turn and size that match each scanned thing best, and `furnish.ts` puts them in the room. `node e2e/room.cjs` takes pictures of the result.
- `src/sim/` is movement, grapple and zip-line physics (one tiny unit is 1/8 of a metre in the real room).
- `src/sim/scale.ts` holds the sizes a player can be (0.01x to 0.5x of real life) and how speed, gravity and ropes follow. Lengths scale with the size, speeds a little less.
- `src/toys/toys.ts` is the toy box: Rapier physics (loaded with the first toy), driving, grabbing, and who is in charge of which toy online. `node e2e/toys.cjs` and `node e2e/vrtoys.cjs` try it (add `size`/`drive` or `grab`/`drive` for half).
- `src/room/light.ts` works out how daylight and lamps bounce around the room, in three workers; `lit.ts` puts it on the walls and furniture.
- `src/net/online.ts` shares the room's shape, only after you press Invite friends, straight to the people who have the code.

Models and textures: see `CREDITS.md`.

## On phones

- Phones get their own start screen (`src/phone/`), also Android ones that report VR support.
- `scanner.ts` scans a room without AR, so it works in Safari: you turn on the spot, and the motion sensors plus your
  height give the floor corners, the ceiling and the big furniture. The camera pictures are blended into one panorama
  (`paint.ts`) and projected back onto the room (`room/photo.ts`). `FocalFinder` works out the camera's zoom.
- The room is saved on the phone (IndexedDB). It only leaves the phone when you invite a friend, straight to them.
- The camera and motion sensors don't work in a cross-site frame on iPhone, so db10.fun/roomlings/ serves this site
  directly (a rewrite in `db10/site/vercel.json`, made by `db10/tools/pages.mjs`), not in DB10's game frame.
- Tests: `node e2e/phone.cjs` (scans the toy bedroom with a pretend phone, about 90 s) and `node e2e/touch.cjs`.
