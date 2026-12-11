#!/bin/sh
# Every asset command of docs/site/spec.md section 11, in order. Run from the repo root:
#   sh site/_src/assets.sh
# Needs avifenc, cwebp, ffmpeg, sips, qrencode (brew install qrencode), python3, node and Chrome.
set -eu
[ -d site/_src ] || { echo "run from the repo root" >&2; exit 1; }
TMPDIR=${TMPDIR:-/tmp}

# 11.1 Fonts
[ -x "$TMPDIR/ft/bin/pyftsubset" ] || { python3 -m venv "$TMPDIR/ft" && "$TMPDIR/ft/bin/pip" -q install fonttools brotli; }
U='U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'
F=mobile/assets/fonts; O=site/fonts; mkdir -p $O
sub() { "$TMPDIR/ft/bin/pyftsubset" "$F/$1" --flavor=woff2 --unicodes="$U" --layout-features='kern,liga,calt,tnum' --output-file="$O/$2"; }
sub Nunito-Black.ttf nunito-black.woff2
sub PlusJakartaSans_800ExtraBold.ttf jakarta-800.woff2
sub PlusJakartaSans_700Bold.ttf jakarta-700.woff2
sub PlusJakartaSans_600SemiBold.ttf jakarta-600.woff2
cp $F/Nunito-OFL.txt $O/Nunito-OFL.txt
cp $F/PlusJakartaSans-OFL.txt $O/PlusJakartaSans-OFL.txt

# 11.2 Screens (style.png and friends.png are never used)
S=docs/app-store/screenshots/screens; I=site/img; T=$(mktemp -d); mkdir -p $I
for pair in home:rushes-home-daily-three board:rushes-board-photo-contest profile:rushes-profile-your-reels; do
  s=${pair%%:*}; n=${pair#*:}
  for w in 400 800; do
    sips --resampleWidth $w "$S/$s.png" --out "$T/$s-$w.png" >/dev/null
    avifenc -q 60 -s 6 "$T/$s-$w.png" "$I/$n-$w.avif" >/dev/null; cwebp -quiet -q 78 "$T/$s-$w.png" -o "$I/$n-$w.webp"
  done
done
for pair in home:rushes-home-daily-three board:rushes-board-photo-contest reel:rushes-reel-of-your-day; do
  sips --resampleWidth 800 "$S/${pair%%:*}.png" --out "$T/${pair#*:}-800.png" >/dev/null
  # JSON-LD only: 256 colours (5.5 MB of PNG down to 1.8 MB, no visible change at 800 wide)
  ffmpeg -loglevel error -y -i "$T/${pair#*:}-800.png" -vf "split[a][b];[a]palettegen=max_colors=256:stats_mode=full[p];[b][p]paletteuse=dither=sierra2_4a" "$I/${pair#*:}-800.png"
done

# 11.3 Stills (checked by eye: no captions in these frames)
P=mobile/assets/previews; T=$(mktemp -d)
RV=$(cd $P && ls *voice.mp4)   # the robot voice preview, under the engine's style id (that name never reaches the site)
cut() { ffmpeg -loglevel error -y -i "$1" -vf "select=eq(n\,$2)" -fps_mode passthrough -frames:v 1 "$T/$3.png"; }
cut $P/recap.mp4 148 judge-something-red     # slushie (recap frames 148-151 are clean; 104 has a caption)
cut $P/roast.mp4 72 vote-something-red       # hot dog
cut $P/$RV 216 vote-a-window     # rain on a bus window
cut $P/recap.mp4 106 vote-your-3-pm          # sneakers on a skateboard (105-106 clean)
crop() { ffmpeg -loglevel error -y -i "$T/$1.png" -vf "crop=540:675:0:$2" "$T/$1-c.png"; }
crop judge-something-red 150; crop vote-something-red 140; crop vote-a-window 140; crop vote-your-3-pm 180
for n in judge-something-red vote-something-red vote-a-window vote-your-3-pm; do
  avifenc -q 60 -s 6 "$T/$n-c.png" "$I/$n-540.avif" >/dev/null; cwebp -quiet -q 78 "$T/$n-c.png" -o "$I/$n-540.webp"
  sips --resampleWidth 400 "$T/$n-c.png" --out "$T/$n-400.png" >/dev/null
  avifenc -q 60 -s 6 "$T/$n-400.png" "$I/$n-400.avif" >/dev/null; cwebp -quiet -q 78 "$T/$n-400.png" -o "$I/$n-400.webp"
done
# the #three thumbnails (56 x 70, 80 x 100 at >= 1024): 168 wide covers 3x phones and 2x desktops
for n in judge-something-red vote-a-window vote-your-3-pm; do
  sips --resampleWidth 168 "$T/$n-c.png" --out "$T/$n-168.png" >/dev/null
  avifenc -q 60 -s 6 "$T/$n-168.png" "$I/$n-168.avif" >/dev/null; cwebp -quiet -q 78 "$T/$n-168.png" -o "$I/$n-168.webp"
done

# 11.4 Video and posters (no re-encode: already faststart H.264)
V=site/video; mkdir -p $V
for s in nature roast recap story oneline; do cp $P/$s.mp4 $V/$s.mp4; cwebp -quiet -q 75 $P/$s.jpg -o $V/$s.webp; done
cp $P/$RV $V/robot.mp4; cwebp -quiet -q 75 $P/${RV%.mp4}.jpg -o $V/robot.webp
cwebp -quiet -size 38000 $P/nature.jpg -o $V/nature.webp   # loads with the page: held to ~38 KB (spec 12)

# 11.5 Icons (site/icon.svg is written by hand, spec 9.4)
A=mobile/assets/images/icon.png; T=$(mktemp -d)
sips -Z 32 $A --out $T/i32.png >/dev/null && ffmpeg -loglevel error -y -i $T/i32.png site/favicon.ico
sips -Z 180 $A --out site/apple-touch-icon.png >/dev/null
sips -Z 192 $A --out site/icon-192.png >/dev/null
sips -Z 512 $A --out site/icon-512.png >/dev/null

# 11.6 QR: ink modules, no background (the tile is cream), an orange dot on a cream disc in the middle.
qrencode -l H -t SVG -m 0 --svg-path --inline --foreground=14110F --background=FFFFFF00 -o "$T/qr.svg" 'https://rushes.day/get'
node -e '
const fs = require("fs"); let s = fs.readFileSync(process.argv[1], "utf8");
const n = +s.match(/viewBox="0 0 (\d+)/)[1], c = n / 2;
s = s.replace(/<!--.*?-->\s*/gs, "").replace(/<rect[^>]*fill-opacity="0"[^>]*\/>\s*/g, "").replace(/<rect[^>]*fill="#ffffff"[^>]*\/>\s*/gi, "")
  .replace(/ width="[^"]*" height="[^"]*"/, "").replace(/ preserveAspectRatio="none"/, "").replace(/style="stroke:#[0-9a-f]+"/i, `stroke="#14110F"`)
  .replace(/<\/svg>\s*$/, `<circle cx="${c}" cy="${c}" r="${(n * .12).toFixed(2)}" fill="#F6EFE4"/><circle cx="${c}" cy="${c}" r="${(n * .09).toFixed(2)}" fill="#FF6A13"/></svg>\n`);
fs.writeFileSync(process.argv[2], s);
' "$T/qr.svg" site/img/get-qr.svg

# 11.7 Share image, shot from _src/og.html at 1200 x 630 over HTTP (on file:// the fonts don't load)
PORT=$(python3 -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])')
python3 -m http.server -b 127.0.0.1 -d site "$PORT" >/dev/null 2>&1 & SRV=$!
sleep 1
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --hide-scrollbars --virtual-time-budget=3000 \
  --window-size=1200,630 --screenshot=site/og.png "http://127.0.0.1:$PORT/_src/og.html" 2>/dev/null
kill $SRV; wait $SRV 2>/dev/null || true
ls -l site/og.png
