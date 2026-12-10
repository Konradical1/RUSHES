#!/bin/bash
# The whole phone session on Konrad's iPhone 15 Pro Max (cable, unlocked, Developer Mode on): install, model and rolls in, probe, every
# make, stress, crash logs, compare with the Mac reels, one summary. Owner's own media only (dec1 = ~/Desktop/camera, big = dec1 + his
# "new" roll without the friend's file, assembled in work/phone/rolls). Never friends' media on the phone.
# usage: App/phone-session.sh [wait|install|files|probe|makes|stress|logs|compare|summary|all]...   (build first: ./build.sh device)
# Env: LAB_DEVICE, LAB_APP (default the device build in ../.build-xcode-phone).
set -uo pipefail
DEV=${LAB_DEVICE:?set LAB_DEVICE to the iPhone id from: xcrun devicectl list devices}
B=com.konradfischer.rushes.lab
here="$(cd "$(dirname "$0")" && pwd)"
pkg="$(cd "$here/.." && pwd)"
out=$pkg/work/phone
APP=${LAB_APP:-$pkg/.build-xcode-phone/Build/Products/Debug-iphoneos/RushesLab.app}
CLI=${LAB_CLI:-$pkg/.build-fix/release/localreel}
MAC=$pkg/work/final/mac
mkdir -p "$out"
push() { xcrun devicectl device copy to --device "$DEV" --domain-type appDataContainer --domain-identifier $B --source "$1" --destination "$2" >/dev/null || echo "copy failed: $1"; }
pull() { xcrun devicectl device copy from --device "$DEV" --domain-type appDataContainer --domain-identifier $B --source "$1" --destination "$2" >/dev/null 2>&1; }
make() { "$here/phone-make.sh" "$@" 2>&1 | tee -a "$out/session.log"; }

step_wait() { # the phone must be connected and unlocked: retry every minute for 15 minutes
  for i in $(seq 1 15); do
    if xcrun devicectl device info lockState --device "$DEV" > "$out/lockstate.txt" 2>&1 && ! grep -qiE "passcodeRequired: true|isLocked: true" "$out/lockstate.txt"; then return 0; fi
    echo "$(date +%T) phone not ready ($(grep -m1 -iE "error|locked|passcode" "$out/lockstate.txt" | cut -c1-100)); retry in 60 s"; sleep 60
  done
  echo "phone not available after 15 minutes"; exit 1
}
step_install() {
  xcrun devicectl device install app --device "$DEV" "$APP" | tail -2
  xcrun devicectl device process launch --device "$DEV" --terminate-existing $B -- -autorun 0 -probe 0 >/dev/null && sleep 5 # creates Documents/models
}
step_files() {
  for f in gemma-4-E2B-it-Q4_0.gguf mmproj-gemma-4-E2B-it-Q8_0.gguf; do push "$pkg/models-local/$f" "Documents/models/$f"; done
  for f in "$out"/rolls/dec1/*; do push "$f" "Documents/roll/$(basename "$f")"; done
  for f in "$out"/rolls/big/*; do push "$f" "Documents/big/$(basename "$f")"; done
  xcrun devicectl device info files --device "$DEV" --domain-type appDataContainer --domain-identifier $B --subdirectory Documents 2>&1 | tail -40 > "$out/documents.txt"
}
step_probe() {
  local t0; t0=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  xcrun devicectl device process launch --device "$DEV" --terminate-existing $B -- -autorun 0 -probe 1 >/dev/null
  for i in $(seq 1 60); do
    sleep 5; rm -f "$out/probe.json"; pull Documents/probe.json "$out/probe.json"
    python3 -c "import json,sys;sys.exit(0 if json.load(open('$out/probe.json')).get('Probed','') >= '$t0' else 1)" 2>/dev/null && { cat "$out/probe.json"; return 0; }
  done
  echo "no fresh probe.json after 5 minutes"
}
step_makes() {
  local s="-notes auto -writer auto -voice auto"
  make dec1-recap-default -roll roll -genre recap $s -name recap-dec1 -owner Konrad
  make dec1-roast-default -roll roll -genre roast $s -name roast-dec1 -owner Konrad
  make dec1-roast-apple -roll roll -genre roast -notes auto -writer apple -voice auto -name roast-dec1 -owner Konrad
  make dec1-roast-llama -roll roll -genre roast -notes auto -writer llama -voice auto -name roast-dec1 -owner Konrad
  make dec1-roast-apple-notes -roll roll -genre roast -notes apple -writer auto -voice auto -name roast-dec1 -owner Konrad
  make dec1-roast-gemma-notes -roll roll -genre roast -notes gemma -writer auto -voice auto -name roast-dec1 -owner Konrad
  make dec1-roast-standin -roll roll -genre roast -notes auto -writer auto -voice offline -name roast-dec1 -owner Konrad
  make test-recap-default -roll test -genre recap $s -name localreel-recap
  make test-roast-default -roll test -genre roast $s -name localreel-roast
}
step_stress() {
  make stress-3x -roll roll -genre roast -notes auto -writer auto -voice auto -name roast-dec1 -owner Konrad -repeat 3
  make big-recap -roll big -genre recap -notes auto -writer auto -voice auto -name recap-big -owner Konrad
  make big-roast -roll big -genre roast -notes auto -writer auto -voice auto -name roast-big -owner Konrad
  # background: Settings comes to the front 20 s in (nothing in it is touched), RUSHES Lab back 60 s later
  LAB_AFTER_LAUNCH="sleep 20; xcrun devicectl device process launch --device $DEV com.apple.Preferences >/dev/null; sleep 60; xcrun devicectl device process launch --device $DEV $B >/dev/null" \
    make background-recap -roll roll -genre recap -notes auto -writer auto -voice auto -name recap-dec1 -owner Konrad
}
step_logs() { # crash and jetsam reports written today
  rm -rf "$out/crashlogs"; mkdir -p "$out/crashlogs"
  xcrun devicectl device copy from --device "$DEV" --domain-type systemCrashLogs --source / --destination "$out/crashlogs" >/dev/null 2>&1
  find "$out/crashlogs" -type f -newermt "$(date +%Y-%m-%d)" \( -iname "*RushesLab*" -o -iname "JetsamEvent*" \) | sort
}
step_compare() { # phone reel vs the Mac reel of the same set-up
  while read -r phone mac; do
    [ -f "$out/$phone/reel.mp4" ] && [ -f "$mac/reel.mp4" ] || continue
    "$CLI" compare "$out/$phone/reel.mp4" "$mac/reel.mp4" 2>/dev/null | sed -n '/^{/,$p' > "$out/$phone/compare.json"
  done <<EOF
dec1-recap-default $MAC/dec1-recap-default
dec1-roast-default $MAC/dec1-roast-default
dec1-roast-apple $MAC/dec1-roast-apple
dec1-roast-llama $MAC/dec1-roast-llama
dec1-roast-gemma-notes $MAC/dec1-roast-gemma-notes
test-recap-default $MAC/testroll-recap-default
test-roast-default $MAC/testroll-roast-default
big-recap $out/mac/big-recap-default
big-roast $out/mac/big-roast-standin
EOF
}
step_summary() { python3 "$here/phone-summary.py" "$out"; }

steps=${*:-all}
[ "$steps" = all ] && steps="wait install files probe makes stress logs compare summary"
for s in $steps; do echo "== $s"; "step_$s"; done
