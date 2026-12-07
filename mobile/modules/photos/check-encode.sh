#!/bin/zsh
# Runs the module's own encode() (ios/RushesPhotosModule.swift, the long-clip HEVC path) on this Mac against an invented
# clip with two sound tracks, the second a disabled alternate as a Spatial Audio clip has, and fails if the sound came
# out louder (both mixed in) than the source; and that a stall that stopped one step (the encode) is not held against
# the next (the presets). Needs Xcode and ffmpeg; no phone, no network. zsh mobile/modules/photos/check-encode.sh
set -e
module=${0:A:h}/ios/RushesPhotosModule.swift
tmp=$(mktemp -d)
trap 'rm -rf $tmp' EXIT
{
  echo 'import AVFoundation'
  echo 'final class Exception: Error { let code: String; init(name: String, description: String, code: String) { self.code = code } }'
  grep '^private let soundBitRate' $module
  for d in 'struct Encoding ' 'private func encode(' 'private func enabled(' 'private final class Feed:' 'private func codes(' \
    'private func fail(' 'private func fileBytes(' 'final class Stall:'; do
    sed -n "/^$d/,/^}/p" $module
  done
  cat <<'EOF'
let step = Stall(ms: 100)
step.watch(cancel: {})
Thread.sleep(forTimeInterval: 1.5)
let firedThen = step.fired
step.watch(cancel: {})
guard firedThen, !step.fired else { print("FAIL: a stall in one step is still counted in the next"); exit(1) }
step.stop()
let a = CommandLine.arguments
let session = AVAssetExportSession(asset: AVURLAsset(url: URL(fileURLWithPath: a[1])), presetName: AVAssetExportPreset1280x720)!
let stall = Stall(ms: 60_000)
let done = DispatchSemaphore(value: 0)
Task {
  do { try await encode(session, Encoding("RushesHEVC1280x720@2500")!, to: URL(fileURLWithPath: a[2]), maxBytes: 150e6, stall: stall) }
  catch { print("encode failed: \((error as? Exception)?.code ?? "\(error)")"); exit(1) }
  done.signal()
}
done.wait()
EOF
} > $tmp/main.swift
swiftc -suppress-warnings $tmp/main.swift -o $tmp/encode
q=(-hide_banner -loglevel error -y)
ffmpeg $q -f lavfi -i testsrc2=size=1280x720:rate=30:duration=3 -f lavfi -i sine=frequency=440:duration=3 -map 0:v -map 1:a -map 1:a \
  -c:v hevc_videotoolbox -b:v 4M -tag:v hvc1 -c:a aac -disposition:a:0 default -disposition:a:1 0 $tmp/in.mov
$tmp/encode $tmp/in.mov $tmp/out.mov
mean() { ffmpeg -hide_banner -i $1 -map 0:a:0 -af volumedetect -f null - 2>&1 | awk '/mean_volume/{print $5}' }
src=$(mean $tmp/in.mov) out=$(mean $tmp/out.mov)
echo "sound mean: source $src dB, encoded $out dB"
(( out - src < 1.5 )) || { echo "FAIL: the encode mixed the disabled alternate in"; exit 1 }
echo "check passed"
