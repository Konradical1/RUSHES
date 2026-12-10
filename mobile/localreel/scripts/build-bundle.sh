#!/bin/sh
# Builds the engine's JS bundle (js/build.mjs: esbuild of engine/lib + the shims) and copies it into ReelEngineJS's resources.
# Needs node 20+. Output: Sources/ReelEngineJS/Resources/engine.bundle.js (gitignored). Run from anywhere.
# The copy's first line is `// rushes engine <sha>`: the engine commit it was built from ("-dirty" when engine/lib had changes not committed),
# so a phone's reel report (and its words request) says which engine made it (EngineJS.engineVersion).
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
repo=$(cd "$here/../.." && pwd)
cd "$here/js"
[ -d node_modules ] || npm ci --no-audit --no-fund
node build.mjs
sha=$(git -C "$repo" rev-parse --short=12 HEAD 2>/dev/null || echo unknown)
[ -n "$(git -C "$repo" status --porcelain -- engine/lib 2>/dev/null)" ] && sha="$sha-dirty"
{ printf '// rushes engine %s\n' "$sha"; cat dist/engine.bundle.js; } > "$here/Sources/ReelEngineJS/Resources/engine.bundle.js"
ls -l "$here/Sources/ReelEngineJS/Resources/engine.bundle.js" | awk -v sha="$sha" '{print "copied " $5 " bytes to Sources/ReelEngineJS/Resources/engine.bundle.js (engine " sha ")"}'
