#!/bin/bash
# One unattended make in the iPhone 17e simulator from a cold launch of RUSHES Lab, pulled into <out>/<name>/ with ffprobe facts and a tile
# sheet. The app must be installed (App/build.sh sim, then xcrun simctl install) and the roll copied into its Documents (App/build.sh header).
# usage: scripts/sim-make.sh <out dir> <name> <launch args...>   e.g. scripts/sim-make.sh work/final/sim recap -roll roll -genre recap
# Only the iPhone 17e (shared with other sessions: never boot, erase or shut it down, never touch com.konradfischer.rushes).
set -uo pipefail
U=A2D1488F-5809-42CA-A6AD-41D1430AAE2B
B=com.konradfischer.rushes.lab
here="$(cd "$(dirname "$0")" && pwd)"
out="$(mkdir -p "$1" && cd "$1" && pwd)/$2"; shift 2
rm -rf "$out"; mkdir -p "$out"
DATA=$(xcrun simctl get_app_container $U $B data)
rm -f "$DATA/Documents/autorun/latest.json"
t0=$(date +%s)
# --terminate-running-process: a cold launch every time
xcrun simctl launch --terminate-running-process --stdout="$out/stdout.log" --stderr="$out/stderr.log" $U $B -autorun 1 -probe 0 "$@" >/dev/null
until python3 -c "import json,sys;sys.exit(0 if json.load(open('$DATA/Documents/autorun/latest.json'))['done'] else 1)" 2>/dev/null; do
  sleep 2
  if [[ "$(xcrun simctl spawn $U launchctl list 2>/dev/null)" != *"UIKitApplication:$B["* ]]; then echo "app exited before done"; break; fi
  [ $(( $(date +%s) - t0 )) -gt 900 ] && { echo "timeout"; break; }
done
echo "wall $(( $(date +%s) - t0 )) s"
cat "$DATA/Documents/autorun/latest.json" 2>/dev/null; echo
folder=$(python3 -c "import json;print(json.load(open('$DATA/Documents/autorun/latest.json'))['path'])" 2>/dev/null)
[ -n "$folder" ] && cp -R "$folder/." "$out/"
if [ -f "$out/reel.mp4" ]; then
  /opt/homebrew/bin/ffprobe -v error -show_entries stream=codec_name,width,height,r_frame_rate,nb_frames:format=duration -of compact "$out/reel.mp4"
  "$here/tiles.sh" "$out/reel.mp4" "$out/tiles.jpg"
fi
