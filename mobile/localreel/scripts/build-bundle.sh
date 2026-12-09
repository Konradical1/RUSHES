#!/bin/sh
# Builds the engine's JS bundle (js/build.mjs: esbuild of engine/lib + the shims) and copies it into ReelEngineJS's resources.
# Needs node 20+. Output: Sources/ReelEngineJS/Resources/engine.bundle.js (gitignored). Run from anywhere.
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
cd "$here/js"
[ -d node_modules ] || npm ci --no-audit --no-fund
node build.mjs
cp dist/engine.bundle.js "$here/Sources/ReelEngineJS/Resources/engine.bundle.js"
ls -l "$here/Sources/ReelEngineJS/Resources/engine.bundle.js" | awk '{print "copied " $5 " bytes to Sources/ReelEngineJS/Resources/engine.bundle.js"}'
