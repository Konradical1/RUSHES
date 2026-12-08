#!/usr/bin/env bash
# Ship the reel engine to the live worker on the Dell. No app build, no TestFlight: the phone sends clips, the Dell makes
# the reel with whatever engine it has, and the worker writes the genres into the database at start, so new or renamed
# styles show in the app by themselves.
#
#   engine/deploy/ship-dell.sh            # ships origin/main
#   engine/deploy/ship-dell.sh <ref>      # ships a commit or branch that is pushed
#
# Steps: committed code only (git archive, so nobody's half-done edits go) -> the licensed assets that never go in git
# (music-local, leaks-local, sfx-local, characters-local; only files missing or a different size) -> npm ci in worker/
# when its lock changed -> the worker's tests on the Dell -> restart the worker once no job is running (a job is never
# cut off) -> show the new start line.
# Never prints or copies .env (the Dell keeps its own). Never touches SharedCut.
set -euo pipefail

HOST=${RUSHES_HOST:-dell}
REF=${1:-origin/main}
REPO=$(cd "$(dirname "$0")/../.." && pwd)
ASSETS=${RUSHES_ASSETS:-$HOME/Desktop/RUSHES/engine/assets}   # the licensed files live in the main checkout only
R=rushes-engine                                              # relative to the ssh home, C:\Users\konra
# A PowerShell script on stdin, sent whole as -EncodedCommand: "-Command -" would run it line by line and break any
# block that spans lines (if/else, while).
remote() { ssh -o BatchMode=yes -o ConnectTimeout=15 "$HOST" "powershell -NoProfile -NonInteractive -EncodedCommand $({ echo '$ProgressPreference = "SilentlyContinue"'; cat; } | iconv -f UTF-8 -t UTF-16LE | base64 | tr -d '\n')"; }
step() { printf '\n== %s\n' "$1"; }

step "code ($REF)"
git -C "$REPO" fetch -q origin
SHA=$(git -C "$REPO" rev-parse --short "$REF")
git -C "$REPO" merge-base --is-ancestor "$SHA" origin/main || git -C "$REPO" branch -r --contains "$SHA" | grep -q . \
  || { echo "$SHA is not pushed. Push it first, so the Dell runs code the repo has." >&2; exit 1; }
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
git -C "$REPO" archive --format=tar.gz -o "$TMP/engine.tgz" "$SHA:engine"
scp -q "$TMP/engine.tgz" "$HOST:$R/_engine.tgz"
remote <<EOF
Set-Location $R
tar.exe -xzf _engine.tgz; if (\$LASTEXITCODE) { exit 1 }
Remove-Item _engine.tgz
Set-Content shipped.txt "$SHA \$(Get-Date -Format o)"
EOF

step 'licensed assets'
for d in music-local leaks-local sfx-local characters-local; do
  [ -d "$ASSETS/$d" ] || { echo "$d: not on this Mac, skipped"; continue; }
  have=$(printf 'Set-Location %s/assets; if (Test-Path %s) { Get-ChildItem -Recurse -File %s | ForEach-Object { "$($_.Length) $((Resolve-Path -Relative $_.FullName).Substring(2).Replace([char]92, [char]47))" } }\n' "$R" "$d" "$d" | remote | tr -d '\r')
  list="$TMP/$d.txt"; : > "$list"
  (cd "$ASSETS" && find "$d" -type f ! -name .DS_Store | while read -r f; do
    grep -qxF "$(stat -f%z "$f") $f" <<<"$have" || echo "$f" >> "$list"
  done)
  n=$(wc -l < "$list" | tr -d ' ')
  if [ "$n" = 0 ]; then echo "$d: up to date"; continue; fi
  echo "$d: sending $n files"
  COPYFILE_DISABLE=1 tar -C "$ASSETS" --no-xattrs -czf "$TMP/$d.tgz" -T "$list"
  scp -q "$TMP/$d.tgz" "$HOST:$R/assets/_$d.tgz"
  printf 'Set-Location %s/assets; tar.exe -xzf _%s.tgz; if ($LASTEXITCODE) { exit 1 }; Remove-Item _%s.tgz\n' "$R" "$d" "$d" | remote
done

step 'worker packages'
remote <<EOF
Set-Location $R/worker
if ((Test-Path node_modules/.deployed-lock) -and (Get-FileHash package-lock.json).Hash -eq (Get-FileHash node_modules/.deployed-lock).Hash) { 'unchanged, skipped' }
else { npm.cmd ci --no-audit --no-fund; if (\$LASTEXITCODE) { exit 1 }; Copy-Item package-lock.json node_modules/.deployed-lock }
EOF

step "worker tests on the Dell"
remote <<EOF || { echo 'Worker tests failed on the Dell. The new files are there but the running worker was NOT restarted.' >&2; exit 1; }
Set-Location $R/worker
npm.cmd test 2>&1 | Select-String -Pattern '(tests|pass|fail) \d+\s*$'
if (\$LASTEXITCODE) { exit 1 }
EOF

step 'restart the worker (waits for running jobs, up to 15 min)'
remote <<'EOF'
Set-Location C:\Users\konra\rushes-engine\worker
$until = (Get-Date).AddMinutes(15)
while ((Get-ChildItem jobs -ErrorAction SilentlyContinue | Measure-Object).Count -gt 0) {
  if ((Get-Date) -gt $until) { 'a job is still running after 15 min: not restarted. The new engine is used from the next job anyway; the worker code waits.'; exit 0 }
  Start-Sleep 10
}
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -like '*worker.mjs*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Start-Sleep 20   # start-worker.ps1 starts it again after 10 s
Get-Content worker.log -Tail 2
EOF
echo "shipped $SHA to $HOST."
