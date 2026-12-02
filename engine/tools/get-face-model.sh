#!/bin/sh
# The face recogniser for the cast list (lib/cast.mjs): SFace from OpenCV Zoo, Apache-2.0,
# https://github.com/opencv/opencv_zoo/tree/main/models/face_recognition_sface
# Downloads the ONNX file (about 37 MB, checked by its hash), converts it once to Core ML in a throwaway Python venv
# (tools/sface-coreml.py) and compiles it to assets/models/sface.mlmodelc. Nothing in assets/models is committed.
# Needs a Mac with Xcode and Python 3.12 or older (coremltools).  usage: sh tools/get-face-model.sh
set -eu
cd "$(dirname "$0")/.."
out=assets/models onnx=assets/models/face_recognition_sface_2021dec.onnx
mkdir -p "$out"
[ -s "$onnx" ] || curl -fL -o "$onnx" https://github.com/opencv/opencv_zoo/raw/main/models/face_recognition_sface/face_recognition_sface_2021dec.onnx
# the real file, not a git LFS pointer or anything else
echo "0ba9fbfa01b5270c96627c4ef784da859931e02f04419c829e83484087c34e79  $onnx" | shasum -a 256 -c - >/dev/null || { echo "get-face-model: $onnx is not the SFace model" >&2; rm -f "$onnx"; exit 1; }
tmp=$(mktemp -d)
py=$(command -v python3.12 || command -v python3.11 || command -v python3)
"$py" -m venv "$tmp/venv"
"$tmp/venv/bin/pip" install -q --disable-pip-version-check coremltools onnx numpy
"$tmp/venv/bin/python" -I tools/sface-coreml.py "$onnx" "$tmp/sface.mlpackage"
xcrun coremlcompiler compile "$tmp/sface.mlpackage" "$out" >/dev/null
echo "get-face-model: $out/sface.mlmodelc (the throwaway venv is in $tmp)"
