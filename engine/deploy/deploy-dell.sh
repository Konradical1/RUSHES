#!/usr/bin/env bash
# Put the RUSHES engine and the demo roll on the Dell. Safe to run again at any time.
#
#   ./deploy/deploy-dell.sh
#   RUSHES_HOST=dell RUSHES_ROLL=~/Downloads/CameraRollDemo ./deploy/deploy-dell.sh
#
# Then, on the Dell (PowerShell), one reel is:
#   cd C:\Users\konra\rushes-engine
#   $env:RUSHES_VENC = 'h264_nvenc'      # or leave unset for libx264
#   $env:RUSHES_TTS = 'kokoro'           # local narrator; leave unset to use ElevenLabs when its key is in .env
#   node rushes.mjs make C:\Users\konra\rushes-demo\CameraRollDemo --style nature
#
# What it does:  code -> npm ci (only when package-lock.json changed) -> API key -> description cache
#                -> demo roll (only files that are missing or a different size) -> offline self-check.
# What it never does:
#   - print the API key. scp copies .env as a file; nothing here reads or echoes it.
#   - touch SharedCut. It only asks SharedCut's health URL before and after and stops if it is not ok.
#   - write outside C:\Users\konra\rushes-engine and C:\Users\konra\rushes-demo.
#   - delete anything on the Dell except its own upload archive and shipped.txt. Reels, work folders and the
#     downloaded narrator model (inside node_modules) are kept.
set -euo pipefail

HOST=${RUSHES_HOST:-dell}
ENGINE=$(cd "$(dirname "$0")/.." && pwd)
ROLL=${RUSHES_ROLL:-$HOME/Downloads/CameraRollDemo}
R=rushes-engine                 # both are relative to the ssh home, C:\Users\konra
D=rushes-demo/CameraRollDemo

remote() { ssh -o BatchMode=yes -o ConnectTimeout=15 "$HOST" "$1"; }   # the remote shell is PowerShell
healthy() { remote 'curl.exe -s -m 5 http://127.0.0.1:4310/api/health' | grep -q '"ok":true'; }
step() { printf '\n== %s\n' "$1"; }

[ -f "$ENGINE/.env" ] || { echo "no .env in $ENGINE" >&2; exit 1; }
[ -d "$ROLL" ] || { echo "no demo roll at $ROLL" >&2; exit 1; }
healthy || { echo 'SharedCut is not answering ok on the Dell. Nothing was changed.' >&2; exit 1; }

step 'code'
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
COPYFILE_DISABLE=1 tar -C "$ENGINE" --no-xattrs \
  --exclude ./node_modules --exclude ./work --exclude ./out --exclude ./cache --exclude ./studio-local --exclude ./.env --exclude .DS_Store \
  -czf "$TMP/engine.tgz" .
remote "New-Item -ItemType Directory -Force $R, $R/cache/desc, $D | Out-Null"
scp -q "$TMP/engine.tgz" "$HOST:$R/_engine.tgz"
# shipped.txt names the commit ship-dell.sh sent (rushes.mjs engineSha stamps every reel with it): this working copy is not that commit, so
# it goes, and reels made by this code are stamped with no commit rather than the wrong one.
remote "cd $R; tar.exe -xzf _engine.tgz; if (\$LASTEXITCODE) { exit 1 }; Remove-Item _engine.tgz; Remove-Item -ErrorAction SilentlyContinue shipped.txt"

step 'packages'
# npm ci wipes node_modules, and the 326 MB narrator model is cached inside it, so only run it when needed.
remote "cd $R; if ((Test-Path node_modules/.deployed-lock) -and (Get-FileHash package-lock.json).Hash -eq (Get-FileHash node_modules/.deployed-lock).Hash) { 'unchanged, skipped' } else { npm.cmd ci --no-audit --no-fund; if (\$LASTEXITCODE) { exit 1 }; Copy-Item package-lock.json node_modules/.deployed-lock }"

step 'key and description cache'
scp -q "$ENGINE/.env" "$HOST:$R/.env"
[ -d "$ENGINE/cache/desc" ] && scp -q -r "$ENGINE/cache/desc" "$HOST:$R/cache/"

step 'demo roll'
have=$(remote "Get-ChildItem -File $D | ForEach-Object { \"\$(\$_.Length) \$(\$_.Name)\" }" | tr -d '\r')
for f in "$ROLL"/*; do
  [ -f "$f" ] || continue
  if grep -qxF "$(stat -f%z "$f") $(basename "$f")" <<<"$have"; then continue; fi
  echo "copying $(basename "$f")"
  scp -q "$f" "$HOST:$D/"
done

step 'self-check on the Dell'
remote "cd $R; node --check rushes.mjs; if (\$LASTEXITCODE) { exit 1 }; node test.mjs"
healthy || { echo 'SharedCut stopped answering ok during the deploy. Check the Dell now.' >&2; exit 1; }
echo 'deployed. SharedCut still ok.'
