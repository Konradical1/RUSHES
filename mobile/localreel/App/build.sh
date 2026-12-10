#!/bin/bash
# RUSHES Lab builds. Usage: ./build.sh gen | sim | stub | device
#   gen     fill the dev assets, write Secrets.xcconfig, regenerate RushesLab.xcodeproj from project.yml
#   sim     gen + Debug build for the iOS Simulator; prints the .app path (installs nothing, boots nothing)
#   stub    the same app with no package (LAB_STUB), for when a module does not compile; prints the .app path
#   device  gen + Debug build for an iPhone, signed (automatic, team QH96BJ4G7W, -allowProvisioningUpdates); prints the .app path
#           LAB_MEMORY_ENTITLEMENT=1 adds MemoryLimit.entitlements (increased memory limit + extended virtual addressing) via memory.yml
# Env: LAB_ROLL_SRC (default ~/Desktop/camera), RUSHES_ENV (default ~/Desktop/RUSHES/engine/.env), LAB_DERIVED (default ../.build-xcode-app)
# Simulator (iPhone 17e only): the app's sandbox sees Mac paths but cannot open them, so media and the model go INTO its container:
#   DATA=$(xcrun simctl get_app_container <udid> com.konradfischer.rushes.lab data)
#   mkdir -p "$DATA/Documents/roll" "$DATA/Documents/models"; cp <media> "$DATA/Documents/roll/"
#   cp -c ../models-local/gemma-4-E2B-it-Q4_0.gguf "$DATA/Documents/models/"   # an APFS clone: no extra disk
#   xcrun simctl launch --terminate-running-process --stdout=<log> <udid> com.konradfischer.rushes.lab -autorun 1 -roll roll -genre recap -writer bank
#   (also: -notes auto|labels|apple|llama|gemma -writer auto|bank|apple|llama -voice auto|fish|offline -name <make name> -owner <Name>
#    -probe 1 -tab result -scroll <card title>; "auto", the default, is the package's default set-up for the device: LocalReel SetUp.swift)
#   gemma notes: also cp -c ../models-local/mmproj-gemma-4-E2B-it-Q8_0.gguf "$DATA/Documents/models/" (found next to the model)
#   scripts/sim-make.sh <out> <name> <launch args> runs one make from a cold launch and pulls the reel, report and tile sheet
#   It prints "[lab] RUSHES_LAB_DONE ok=<bool> <folder>"; Documents/autorun/latest.json says done/ok/path.
set -euo pipefail
# The Lab links llama.cpp (Package.swift reads this when Xcode resolves the package); an app that embeds the package gets none.
export LOCALREEL_LLAMA=1
here="$(cd "$(dirname "$0")" && pwd)"
pkg="$(cd "$here/.." && pwd)"
derived="${LAB_DERIVED:-$pkg/.build-xcode-app}"
roll_src="${LAB_ROLL_SRC:-$HOME/Desktop/camera}"
env_file="${RUSHES_ENV:-$HOME/Desktop/RUSHES/engine/.env}"

prepare() {
  # The owner's test roll -> gitignored assets-local/test-roll (bundled in Debug builds only by the "Copy dev assets" phase).
  if [ -d "$roll_src" ]; then
    mkdir -p "$pkg/assets-local/test-roll"
    rsync -a --delete --exclude '.*' "$roll_src/" "$pkg/assets-local/test-roll/"
    echo "test roll: $(ls "$pkg/assets-local/test-roll" | wc -l | tr -d ' ') files"
  else
    echo "test roll: $roll_src not found (the app runs without it)"
  fi
  [ -d "$pkg/assets-local/engine-root" ] || echo "engine root: missing, run ../scripts/pack-engine-root.sh (the app says so)"
  [ -f "$pkg/Sources/ReelEngineJS/Resources/engine.bundle.js" ] || echo "engine bundle: missing, run ../scripts/build-bundle.sh (the app says so)"
  # The Fish key, never printed: Secrets.xcconfig (gitignored, mode 600) -> Info.plist FishAPIKey.
  local key=""
  [ -f "$env_file" ] && key="$(sed -n 's/^FISH_API_KEY=//p' "$env_file" | tail -1 | tr -d "\"'\r ")"
  (umask 077; printf 'FISH_API_KEY = %s\n' "$key" > "$here/Secrets.xcconfig")
  if [ -n "$key" ]; then echo "fish key: written to Secrets.xcconfig"; else echo "fish key: none (Fish voice unavailable)"; fi
  (cd "$here" && xcodegen generate --quiet --spec project.yml)
  echo "project: $here/RushesLab.xcodeproj"
}

build() { # scheme, destination, products folder, extra args...
  local scheme="$1" dest="$2" products="$3"; shift 3
  local log="$derived/$scheme-build.log"
  mkdir -p "$derived"
  # Debug (dev assets, get-task-allow) but optimized like `swift build -c release`: at -Onone a recap's render takes 284 s on the Mac
  # instead of 2.6 s (mix 11.7 s instead of 0.5 s). The command line reaches the package's targets too; project.yml settings would not.
  if xcodebuild -project "$here/RushesLab.xcodeproj" -scheme "$scheme" -configuration Debug -destination "$dest" \
      -derivedDataPath "$derived" SWIFT_OPTIMIZATION_LEVEL=-O SWIFT_COMPILATION_MODE=wholemodule "$@" build > "$log" 2>&1; then
    grep -E "warning:" "$log" | sort -u || true
    echo "$derived/Build/Products/$products/$scheme.app"
  else
    grep -E "error:" "$log" | sort -u >&2 || true
    echo "build failed, full log: $log" >&2
    exit 1
  fi
}

case "${1:-}" in
  gen) prepare ;;
  sim) prepare; build RushesLab 'generic/platform=iOS Simulator' Debug-iphonesimulator ;;
  stub) prepare; build RushesLabStub 'generic/platform=iOS Simulator' Debug-iphonesimulator ;;
  device)
    prepare
    extra=(-allowProvisioningUpdates)
    build RushesLab 'generic/platform=iOS' Debug-iphoneos "${extra[@]}" ;;
  *) sed -n 2,9p "$0"; exit 2 ;;
esac
