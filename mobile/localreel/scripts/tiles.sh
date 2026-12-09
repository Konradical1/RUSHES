#!/bin/sh
# A tile sheet of ~24 evenly spaced frames of a reel (6 x 4, 270 x 480 each): ffmpeg as a test instrument, Mac only.
# usage: scripts/tiles.sh reel.mp4 [tiles.jpg]   (tile i is frame i x step, row by row)
set -eu
in=$1; out=${2:-$(dirname "$1")/tiles.jpg}
n=$(/opt/homebrew/bin/ffprobe -v error -select_streams v:0 -count_frames -show_entries stream=nb_read_frames -of csv=p=0 "$in")
step=$(( (n + 23) / 24 ))
/opt/homebrew/bin/ffmpeg -hide_banner -loglevel error -y -i "$in" -vf "select='not(mod(n\,$step))',scale=270:480,tile=6x4" -frames:v 1 -update 1 "$out"
echo "$out ($n frames, every $step)"
