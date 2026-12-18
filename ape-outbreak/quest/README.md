# Ape Outbreak on Meta Quest (sideload)

`ApeOutbreak-1.0.0.apk` installs Ape Outbreak as its own app in your Quest library.
It opens https://ape-outbreak.vercel.app/?app=quest fullscreen in the Quest browser
engine, so WebXR, voice chat and online rooms work exactly like the web version, and
updates to the site show up in the app with no reinstall.

## Install

1. **Turn on developer mode** (once): make a free developer organization at
   developers.meta.com, then in the Meta Horizon phone app go to
   Devices → your headset → Headset settings → Developer mode → On. Restart the headset.
2. **Plug the headset into a computer** with a USB-C cable and accept
   "Allow USB debugging" inside the headset.
3. Install it one of these ways:
   - **SideQuest** (easiest): open SideQuest, then drag `ApeOutbreak-1.0.0.apk` onto it.
   - **adb**: `adb install -r ApeOutbreak-1.0.0.apk`
4. In the headset: Library → filter **Unknown Sources** → **Ape Outbreak**.

Press **Enter VR** on the title screen. "Lights Out — horror" is the horror mode.

## Rebuild

`./build-apk.sh` (see the header of the script for what it needs). It wraps the site
with Bubblewrap's Meta Quest template and signs with the Android debug key, whose
fingerprint is in `../public/.well-known/assetlinks.json`.
