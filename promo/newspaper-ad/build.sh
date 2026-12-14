#!/bin/sh
# Remakes the 3 in x 2 in newspaper ad: rushes-newspaper-3x2.pdf (vector, for the paper) and .png (600 dpi, grey).
# The screen, mark and QR beside ad.html were made once from docs/app-store/screenshots/screens/home.png,
# site/index.html and `qrencode -l M 'https://rushes.day/get'`.
set -e
cd "$(dirname "$0")"
C="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
U="file://$PWD/ad.html"
"$C" --headless --disable-gpu --no-pdf-header-footer --print-to-pdf=rushes-newspaper-3x2.pdf "$U" 2>/dev/null
"$C" --headless --disable-gpu --hide-scrollbars --window-size=400,300 --force-device-scale-factor=6.25 --screenshot=rgb.png "$U" 2>/dev/null
ffmpeg -v error -y -i rgb.png -vf crop=1800:1200:0:0,format=gray rushes-newspaper-3x2.png && rm rgb.png
