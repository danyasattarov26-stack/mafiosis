# Roomlings on Meta Quest (sideload)

`Roomlings-1.0.0.apk` installs Roomlings as its own app. It opens https://roomlings.vercel.app fullscreen in the headset's browser engine, so it needs the internet, and updates to the site show up with no reinstall.

## Install

1. Turn on developer mode once: make a free developer organization at developers.meta.com, then in the Meta Horizon phone app go to your headset's settings, Developer mode, On. Restart the headset.
2. Plug the headset into a computer and accept "Allow USB debugging" in the headset.
3. Drag the APK onto SideQuest, or run `adb install -r Roomlings-1.0.0.apk`.
4. In the headset: Library, Unknown Sources, Roomlings. Press Enter VR and choose Allow when it asks about your room.

## Rebuild

See the header of `build-apk.sh`. It signs with your machine's Android debug key. A different key means updating `../public/.well-known/assetlinks.json` with its SHA-256, and uninstalling the old app first.
