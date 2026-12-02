#!/bin/sh
# Re-creates assets/music/local/: beds whose sites allow them inside videos but forbid re-posting the bare audio file
# (Scott Buckley, Silverman Sound, Audionautix), so they are never committed. The bed picker skips a file that is missing.
#   sh tools/get-music.sh                                       download and cut every local track
#   sh tools/get-music.sh <file or url> <out.m4a> <start> [filter]   cut one bed into assets/music (how the committed ones were made)
set -eu
music=$(cd "$(dirname "$0")/.." && pwd)/assets/music

# 75 s from <start>; a master louder than -16 LUFS is turned down to it (quieter ones are left alone), then peaks are limited
# at 4x the sample rate to -1.5 dBFS. The AAC encoder can overshoot that by several dB on a clipped master, so the file's
# true peak is measured and, when above -1 dBTP, it is encoded again that much quieter. [filter] runs first (clean-up for 78s).
bed() {
  src=$1 out=$music/$2 start=$3 pre=${4:+$4,} tmp=''
  case $src in http*) tmp=$(mktemp -d); curl -sfL -o "$tmp/src" "$src"; src=$tmp/src ;; esac
  enc() { ffmpeg -hide_banner -loglevel error -y -ss "$start" -t 75 -i "$src" -vn -af "${pre}volume=${gain}dB,aresample=192000,alimiter=limit=0.84:level=false,aresample=48000$1" -c:a aac -b:a 160k "$out"; }
  peak() { ffmpeg -hide_banner -nostats -i "$out" -af ebur128=peak=true -f null - 2>&1 | awk '$1 == "Peak:" { v = $2 } END { print v }'; }
  lufs=$(ffmpeg -hide_banner -nostats -ss "$start" -t 75 -i "$src" -vn -af "${pre}ebur128" -f null - 2>&1 | awk '$1 == "I:" { v = $2 } END { print v }')
  gain=$(awk -v i="$lufs" 'BEGIN { g = -16 - i; print (g < 0 ? g : 0) }')
  mkdir -p "$(dirname "$out")"
  trim=0
  for try in 1 2 3 4; do # the overshoot is not proportional to the level, so turn down and measure again
    enc ",volume=${trim}dB"
    tp=$(peak)
    trim=$(awk -v p="$tp" -v t="$trim" 'BEGIN { print (p > -1 ? t - 1.3 - p : "ok") }')
    [ "$trim" != ok ] || break
  done
  [ "$trim" = ok ] || { echo "$2: true peak still ${tp} dBTP after 4 tries" >&2; exit 1; }
  [ -z "$tmp" ] || rm -rf "$tmp"
  echo "$2: from ${start} s, source ${lufs} LUFS, gain ${gain} dB, true peak ${tp} dBTP"
}

if [ $# -ge 3 ]; then bed "$@"; exit; fi

# Scott Buckley (scottbuckley.com.au, CC BY 4.0): his music "must be synchronised with other media"
bed https://www.scottbuckley.com.au/library/wp-content/uploads/2019/01/sb_intervention_nomelody.mp3 local/intervention-no-melody.m4a 2.09
bed https://www.scottbuckley.com.au/library/wp-content/uploads/2026/09/Anabasis_I.mp3 local/anabasis-i.m4a 10
bed https://www.scottbuckley.com.au/wp-content/audio/sb_thewaster.mp3 local/the-waster.m4a 0.57
bed https://www.scottbuckley.com.au/library/wp-content/uploads/2022/07/Juggernaut.mp3 local/juggernaut.m4a 164.5
bed https://www.scottbuckley.com.au/library/wp-content/uploads/2026/07/HomeWasYou.mp3 local/home-was-you.m4a 41.42
# Silverman Sound (silvermansound.com, CC BY 4.0): "You can't redistribute the music as standalone audio"
bed https://www.silvermansound.com/wp-content/uploads/big-boi-pants.mp3 local/big-boi-pants.m4a 12.4
bed https://www.silvermansound.com/wp-content/uploads/beat-symphony.mp3 local/beat-symphony.m4a 0
bed https://www.silvermansound.com/wp-content/uploads/seismic.mp3 local/seismic.m4a 44
# Audionautix (audionautix.com, Jason Shaw, CC BY 4.0): it "MUST be used as part of some other creation"
bed https://audionautix.com/Music/GreenDaze.mp3 local/green-daze.m4a 8.8
bed https://audionautix.com/Music/YeahYeah.mp3 local/yeah-yeah-yeah.m4a 0
bed https://audionautix.com/Music/RockEnergy2.mp3 local/rock-energy-v2.m4a 4.14
bed https://audionautix.com/Music/BigSwingBand.mp3 local/big-swing-band.m4a 0.49
