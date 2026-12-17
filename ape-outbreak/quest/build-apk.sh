#!/usr/bin/env bash
# Rebuilds quest/ApeOutbreak-<version>.apk, a Meta Quest wrapper (Bubblewrap TWA) for
# https://ape-outbreak.vercel.app. Needs: Node 18+, JDK 17+, an Android SDK with
# build-tools 35 (ANDROID_HOME), and `npm run build && npx vite preview --port 5211`
# running in ape-outbreak/ so the icons and web manifest can be read locally.
# Signs with the standard Android debug key (android/android). If you change the key,
# update public/.well-known/assetlinks.json with its SHA-256 or the URL bar shows.
set -euo pipefail
cd "$(dirname "$0")"; Q=$(pwd)
: "${ANDROID_HOME:?set ANDROID_HOME to your Android SDK}"
KEYSTORE="${KEYSTORE:-$HOME/.android/debug.keystore}"
[ -f "$KEYSTORE" ] || keytool -genkeypair -keystore "$KEYSTORE" -storepass android -keypass android \
  -alias androiddebugkey -dname "CN=Android Debug,O=Android,C=US" -keyalg RSA -validity 10000
W=$(mktemp -d); cp gen-twa.mjs "$W/"; cd "$W"
npm i --silent @bubblewrap/core@1.24.1
KEYSTORE="$KEYSTORE" node gen-twa.mjs
cd proj && echo "sdk.dir=$ANDROID_HOME" > local.properties && chmod +x gradlew && ./gradlew -q assembleRelease
BT="$ANDROID_HOME/build-tools/35.0.0"
"$BT/zipalign" -f -p 4 app/build/outputs/apk/release/app-release-unsigned.apk "$W/aligned.apk"
"$BT/apksigner" sign --ks "$KEYSTORE" --ks-pass pass:android --key-pass pass:android \
  --ks-key-alias androiddebugkey --out "$Q/ApeOutbreak-1.0.0.apk" "$W/aligned.apk"
echo "built $Q/ApeOutbreak-1.0.0.apk"
