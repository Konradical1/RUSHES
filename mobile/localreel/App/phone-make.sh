#!/bin/bash
# Unattended make(s) on the cable-connected iPhone from a cold launch of RUSHES Lab, pulled into work/phone/<name>/ (with -repeat N:
# work/phone/<name>/1..N/) with ffprobe facts and a tile sheet. The app must be installed and the roll copied (App/phone-session.sh does both).
# usage: App/phone-make.sh <name> <launch args...>   e.g. App/phone-make.sh dec1-recap -roll roll -genre recap -name recap-dec1 -owner Konrad
# Env: LAB_DEVICE (required: the iPhone id), LAB_TIMEOUT seconds per make (default 1200), LAB_AFTER_LAUNCH: a command run
# once the first make has started (e.g. sending the app to the background).
set -uo pipefail
DEV=${LAB_DEVICE:?set LAB_DEVICE to the iPhone id from: xcrun devicectl list devices}
B=com.konradfischer.rushes.lab
here="$(cd "$(dirname "$0")" && pwd)"
pkg="$(cd "$here/.." && pwd)"
name=$1; shift
n=1; prev=""; for a in "$@"; do [ "$prev" = "-repeat" ] && n=$a; prev=$a; done
base="$pkg/work/phone/$name"
rm -rf "$base"; mkdir -p "$base"
tmp=$(mktemp -d)
pull() { xcrun devicectl device copy from --device "$DEV" --domain-type appDataContainer --domain-identifier $B --source "$1" --destination "$2" >/dev/null 2>&1; }
latest() { rm -f "$tmp/latest.json"; pull Documents/autorun/latest.json "$tmp/latest.json" && python3 -c "import json;l=json.load(open('$tmp/latest.json'));print(l.get('folder',''), l.get('done'))"; }
running() { xcrun devicectl device info processes --device "$DEV" 2>/dev/null | grep -q "RushesLab.app/RushesLab"; }

old=$(latest | cut -d' ' -f1)
if ! xcrun devicectl device process launch --device "$DEV" --terminate-existing $B -- -autorun 1 -probe ${LAB_PROBE:-0} "$@" > "$base/launch.log" 2>&1; then
  echo "launch failed:"; tail -5 "$base/launch.log"; exit 1
fi
[ -n "${LAB_AFTER_LAUNCH:-}" ] && bash -c "$LAB_AFTER_LAUNCH"
fails=0
for i in $(seq 1 "$n"); do
  out=$base; [ "$n" -gt 1 ] && { out=$base/$i; mkdir -p "$out"; }
  t0=$(date +%s); state=""; folder=""
  while :; do
    sleep 5
    read -r folder done <<< "$(latest)"
    if [ -n "$folder" ] && [ "$folder" != "$old" ] && [ "$done" = True ]; then state=done; break; fi
    # a quiet exit (jetsam, crash) leaves latest.json at done=false: check the process every poll
    if ! running; then sleep 3; read -r folder done <<< "$(latest)"
      [ "$done" = True ] && [ "$folder" != "$old" ] && { state=done; break; }
      state="app exited before done (folder ${folder:-none})"; break; fi
    [ $(( $(date +%s) - t0 )) -gt "${LAB_TIMEOUT:-1200}" ] && { state=timeout; break; }
  done
  echo "$name${n:+ $i/$n}: wall $(( $(date +%s) - t0 )) s: $state"
  if [ -n "$folder" ] && [ "$folder" != "$old" ]; then
    pull "Documents/$folder" "$out" || echo "pull of Documents/$folder failed"
    cp "$tmp/latest.json" "$out/latest.json" 2>/dev/null
    old=$folder
  fi
  if [ -f "$out/reel.mp4" ]; then
    /opt/homebrew/bin/ffprobe -v error -show_entries stream=codec_name,width,height,r_frame_rate,nb_frames:format=duration -of compact "$out/reel.mp4"
    "$pkg/scripts/tiles.sh" "$out/reel.mp4" "$out/tiles.jpg"
  fi
  [ "$state" = done ] || { fails=$((fails + 1)); break; }
done
rm -rf "$tmp"
[ "$fails" = 0 ]
