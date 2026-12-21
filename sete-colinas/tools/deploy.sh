#!/usr/bin/env bash
# Build the game for db10.fun/gta7/ and push it to the DB10 site (Vercel project `db10`, deploys on push).
set -euo pipefail
GAME="$(cd "$(dirname "$0")/.." && pwd)"
SITE_REPO="${SITE_REPO:-/home/user/mafiosis}"
BRANCH="${DEPLOY_BRANCH:-claude/brave-noether-qrn81u}"
DEST="$SITE_REPO/db10/site/gta7"
cd "$GAME"
npx vite build --base /gta7/ --outDir dist-gta7 --emptyOutDir >/dev/null
cd "$SITE_REPO"
git fetch -q --depth 1 origin "$BRANCH"
git checkout -q -B "$BRANCH" FETCH_HEAD
git config "branch.$BRANCH.remote" origin && git config "branch.$BRANCH.merge" "refs/heads/$BRANCH"
git config --get-all remote.origin.fetch | grep -q "refs/heads/$BRANCH:" || git config --add remote.origin.fetch "+refs/heads/$BRANCH:refs/remotes/origin/$BRANCH"
rm -rf "$DEST" && mkdir -p "$DEST" && cp -r "$GAME/dist-gta7/." "$DEST/"
git add -A db10/site/gta7
if git diff --cached --quiet; then echo "deploy: nothing changed"; exit 0; fi
MSG="GTA: Lisbon → db10.fun/gta7: $(git -C "$GAME" log -1 --pretty=%s)"
git commit -q -m "$MSG

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01LDVF8FXTxffZXGeN7kELn7"
for i in 1 2 3 4; do
  if git -c push.negotiate=true push -q origin "$BRANCH" 2>&1; then echo "deploy: pushed $(git rev-parse --short HEAD) → db10.fun/gta7/"; exit 0; fi
  sleep $((i * 4))
done
echo "deploy: push failed" >&2; exit 1
