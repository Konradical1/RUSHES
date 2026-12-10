# LocalReel: the on-device reel maker

## For module builders

Several builders work in this package at once. These rules keep them from breaking each other.

1. **Edit only your own target folder and its test folder**: `Sources/<Target>/` and `Tests/<Target>Tests/`. Never touch
   `Package.swift`, `Sources/ReelCore/`, another target's folder, `js/`, `spikes/` or `models-local/`.
2. **A shared type or protocol is missing or wrong?** Do not edit ReelCore. Add a `public extension` or a type of your own inside your
   target, and say so in your report (what you needed, where you put it). The package owner moves it into ReelCore later.
3. **Build and test with your own scratch folder**, so builds never fight over one `.build`:
   ```
   swift build --package-path mobile/localreel --target <Target> --scratch-path mobile/localreel/.build-<target>
   swift test  --package-path mobile/localreel --scratch-path mobile/localreel/.build-<target> --filter <Target>Tests
   ```
   (`<target>` lower case, e.g. `.build-reelvideo`.) `swift test` compiles every test target, so another builder's half-done module can
   stop it: keep your own target compiling at every point you leave it, check yours with
   `swift build ... --target <Target>Tests --scratch-path ...`, and retry the test later. Never fix someone else's module.
4. **Stubs throw `ReelError.notImplemented("Module.thing")`.** Replace them; keep the public signatures in ReelCore's protocols.
5. **JSON with the engine goes through `ReelJSON.decoder()` / `ReelJSON.encoder()`** (non-finite numbers are the strings "Infinity" /
   "-Infinity" / "NaN", as lib/dump.mjs writes them). Engine objects are `Open<Fields>`: read and write fields straight through
   (`shot.dur`, `shot.edges = [...]`), unknown keys ride along in `.extra`, a key that was `null` stays `null`. Build one with
   `Shot(.init(kind: "video", t0: 0, dur: 2, b: 0))`. Never drop `.extra` when you hand an object back to the JS engine.
6. **Privacy and money.** No picture, frame, video or audio of the user's media leaves the device; the only network call in a make is Fish
   text-to-speech (straight with a key in the CLI and the Lab, through our server's voice relay in the app), and only through `NetGuard`.
   A 'words' make also hands the words request (below) to the app, which sends it; it is built from an allowlist. Never call Anthropic, ElevenLabs or Fish while building or testing. Private media, licensed
   files (Splice stems, sounds, leaks, the roast voice), model weights, keys and build output stay in gitignored paths: `.build*`, `work/`,
   `models-local/`, `assets-local/`, `vendor-local/` here; `engine/work`, `engine/cache`, `engine/assets/*-local` in the engine.
7. **Goldens.** `engine/work/golden/<name>/` (gitignored) holds five reels the server engine made at $0: `tl.json` (what the renderer draws),
   `inputs.json`, `stages.json`, `overlays.json` (every sprite and its PNG frames), `mix.json` (every sound and the loudness), `reel.mp4`.
   The contract is `docs/tl-schema.md`. `LOCALREEL_GOLDEN=<golden folder or engine/work/golden>` turns on tests that read them.
8. Swift language mode 5 everywhere (no strict-concurrency fights). Platforms iOS 16.4 (the RUSHES app's minimum), macOS 26: anything newer
   (SpeechTranscriber, Foundation Models, Vision's compute devices, AVAudioFile.close) behind `#available`, and the iOS build proves it
   (`xcodebuild ... 'generic/platform=iOS'`). Makes run on iOS 26 only (`reelSupport()`). No new package dependencies without the owner.

| target | folder | job | depends on |
|---|---|---|---|
| ReelCore | `Sources/ReelCore` | shared Codable types and protocols only (owner only) | - |
| ReelSenses | `Sources/ReelSenses` | picked media -> `SensedItem` (the engine's ingest) | ReelCore |
| ReelEngineJS | `Sources/ReelEngineJS` | the engine's JS in JavaScriptCore (`EngineLogic`); `Resources/engine.bundle.js` comes from `js/` | ReelCore |
| ReelWriters | `Sources/ReelWriters` | `NotesMaking` + `LineWriting`: AppleWriter, LlamaWriter (`#if canImport(llama)`), BankWriter | ReelCore |
| ReelSprites | `Sources/ReelSprites` | captions, cards, chat bubbles, speakers with Core Text / Core Graphics; the OFL fonts; `TextMeasuring` | ReelCore |
| ReelVideo | `Sources/ReelVideo` | `ReelRendering`: AVFoundation composition, compositor, effects, transitions, grades, export | ReelCore, ReelSprites |
| ReelAudio | `Sources/ReelAudio` | `ReelMixing` + `LoudnessMeasuring`: the mix, R128 loudness, mastering | ReelCore |
| ReelVoice | `Sources/ReelVoice` | `VoiceSpeaking`: FishVoice (through NetGuard), StandInVoice (offline) | ReelCore |
| LocalReel | `Sources/LocalReel` | `ReelMaker`: the pipeline, stage timings, `ReelReport` | all of the above |
| ReelCLI | `Sources/ReelCLI` | the `localreel` command (macOS) | LocalReel |

## What a make does

`ReelMaker(options).make(files:workspace:output:onStage:)` (Sources/LocalReel): sense (AppleSenses.roll: duplicates, places) -> notes ->
finishNotes (JS) -> story (JS skeleton through the chosen writer; the engine's lint, repair and plain-cut fallback; a writer that fails or
falls back to the plain cut is replaced by the bank, and the report says why) -> voice (Fish or the stand-in, cached in the workspace) ->
prepare -> timeline -> renderPlan (frames) -> sprites -> mix (`mix.m4a`) -> render. The picture projector is closed after the notes and every model unloaded after the story, so the mix and render run
without them. Every stage is timed with its peak phys_footprint and
sent to `onStage` (start, progress, end); the make is cancellable between stages. `report.json` (`ReelReport`) holds the genre, the
writer, notes maker and voice actually used, every fallback with its reason, the lines, stage seconds, peak MB, the NetGuard log and its
totals per host, and the reel's facts. Fish TTS through NetGuard is the only network call a make can make.

Beside the reel: `reel.jpg`, the poster (the frame at 1 s, as the server's worker takes it). The report also has `seconds`, `musicCredit`
(the bed's credit line: a CC BY track must show it with the reel), `engine` (the sha scripts/build-bundle.sh stamped on the bundle) and,
from the app, `way` and `storyError`.

`replay(golden:sense:...)` runs a golden's own items, notes and plan (its voice from the engine's tts cache, no key) through prepare ->
render; with `sense: true` the media are sensed again and the golden's notes and plan kept.

## Making a reel (CLI, macOS)

```
cd mobile/localreel
swift build -c release --scratch-path .build-int
B=.build-int/release/localreel
$B make ~/Desktop/camera --genre recap --out work/mac/recap        # the default set-up; reel.mp4, report.json, tl.json, inputs.json
FISH_API_KEY=... $B make ~/Desktop/camera --genre roast --writer apple --notes gemma --voice fish --fish-free --out work/mac/roast
$B make --replay ../../engine/work/golden/roast-dec1 --out work/mac/replay-roast-dec1 [--sense]
$B compare work/mac/replay-roast-dec1/reel.mp4 ../../engine/work/golden/roast-dec1/reel.mp4   # SSIM, cuts, loudness (needs ffmpeg)
scripts/tiles.sh work/mac/recap/reel.mp4          # tiles.jpg: about 24 frames (ffmpeg, a test instrument only)
$B probe                                          # what runs here (DeviceProbe) and the default set-up per genre
```

| Option | Values | Default | Needs |
|---|---|---|---|
| `--genre` | `recap`, `roast` | (required) | |
| `--writer` | `auto`, `bank` (385 templates, no model), `apple` (Apple Foundation Models; Gemma writes what Apple refuses), `llama` (llama.cpp + a GGUF) | `auto` | apple: Apple Intelligence on and the model ready; llama: `vendor-local/.../llama.xcframework` at build time and `--model` (default `$LOCALREEL_MODEL` or `models-local/gemma-4-E2B-it-Q4_0.gguf`) |
| `--notes` | `auto`, `labels` (Vision scene labels, OCR, faces, sounds; no model), `apple`, `llama` (the label notes rephrased), `gemma` (Gemma reads 3 frames a clip through llama.cpp's mtmd) | `auto` | gemma: the model and `mmproj-gemma-4-E2B-it-Q8_0.gguf` in the same folder, 6 GB of memory |
| `--voice` | `auto`, `fish`, `standin` (AVSpeechSynthesizer, a man's voice, offline), `none` | `auto` | fish: `FISH_API_KEY` in the environment; `--fish-free` asks `s2.1-pro-free` only (else the first 402 switches to it) |
| `--seed`, `--owner`, `--name` | the roll's seed, the owner's name for captions, the make name (seeds music and transitions) | 0, "", `localreel-<genre>` | |
| `--out` | the folder for `reel.mp4`, `report.json`, `tl.json`; scratch in `<out>/work` (deleted unless `--keep`) | (required) | |
| `--cache`, `--tts-cache`, `--root` | shared cache (`work/cache`), voice cache (replay: `engine/cache/tts`), engine root (packed if present, else `engine/`) | | |

| `--words-out <file>` | writes the words request a 'words' make would send up (Sources/LocalReel/Words.swift) and stops after the story stage | | |
| `--story <file>` | finishes the reel from the server's answer, `{"plan": ..., "writer", "engine", "usd"}` (`jobs.story`, or `node rushes.mjs script`'s output): the plan is used as it is; no plan, or one naming items the roll does not have, and the bank writes (`report.storyError`) | | |

The words way without the app (same roll, same options, so the item ids match):

```
$B make work/phone/rolls/dec1 --genre roast --root assets-local/engine-root-store --voice standin --words-out work/mac/words.json --out work/mac/w
node ../../engine/rushes.mjs script work/mac/words.json --style roast --name test --out work/mac/story.json    # the server's writer (Claude: costs)
$B make work/phone/rolls/dec1 --genre roast --root assets-local/engine-root-store --voice standin --story work/mac/story.json --out work/mac/w
```

A writer or notes maker that is not available falls back (writer -> bank, notes -> labels, fish -> standin) and `report.json`
`fallbacks` says why. The app (App/, `./build.sh sim`) makes the same reel through `App/Sources/Lab.swift` with the same options.
`report.json` also has the engine's own checks of the finished cut (`extra.pace_breaks`, `extra.talk_share`, as rushes.mjs reports them),
the set-up it was filled from (`extra.setUp`) and the items left out (`extra.skipped`: unreadable files, duplicates, a Live Photo's video).

### Default set-up (`Sources/LocalReel/SetUp.swift`, the one place)

`DeviceProbe.now(model:fishKey:)` says what runs here; `MakeOptions.defaultSetUp(genre, on:)` takes the first option of each list that runs,
and `fillDefaults` fills every field not asked for (`auto`). The CLI and the app both use it. Evidence of 2026-12-09:

| choice | order | why |
|---|---|---|
| notes | `labels` | Gemma reading the frames agreed with Claude's notes about as often as the labels (same top item 1 of 4 both, funny rank correlation 0.61 against 0.62), invented 7 things in 36 items, and costs 2.7 s a clip and 1.1 GB. Apple's own eyes (iOS 27) are untested. |
| writer | `bank` | Five hand-scored 30-reel rounds (work/lines): on label notes the bank scored 3.7 (roast) / 4.0 (recap) of 8 against Apple's 3.4 / 2.6 and Gemma's 3.5 / 2.8, at 0.5 s a reel against 14 s and 4 s. On Claude's notes all three were level. |
| voice (roast) | `fish`, `standin` | Fish is the genre's own voice and the only network call (text only); the stand-in when there is no key, or for every line when one Fish line fails. A recap never speaks. |

To change the default, reorder the lists in SetUp.swift (each option's needs are in `DeviceProbe.runs`).

### What code decides where the engine asks Claude

- **The label notes' best second** (`LabelNotes.liveliest`): the 2 s window loudest over the clip's own middle level, a face changing sharply
  in it counting as 8 LU more, never the first half second. It is the item's `best_start`, starts a moment of its own marked funny 2, and
  the pick's payoff start is a second before it (`Pick.windup`, the engine's own default). `marks.peak` is a score, not a time.
- **The whole plan** (`WholePlan.swift`): when the skeleton cannot lay the reel out (a roll of one clip or one photo, a payoff that replays
  the hook), story() asks the writer for the whole plan; code lays out the hook, the other items in time order, a wind-up on the payoff's
  clip and the payoff, and the chain writes its lines. Before, such a roast was the plain cut with no words.
- **Quotes once**: the bank never quotes a chat line, a heard line or the picture's words that an earlier line already quoted (two beats
  on one chat take its two lines, or the second says something else); OCR's bullets and dashes at the ends are trimmed.
- **Live Photos**: a movie whose name matches a photo's (`IMG_1234.MOV` beside `IMG_1234.JPG`) is the moving part of a Live Photo and is
  skipped; the still is used.
- **Dates** come from the file's metadata, else its modification time: copy a test roll with `cp -p` (or `touch -r`), or its day words move.

### Simulator against Mac (2026-12-09, dec1)

The iPhone 17e simulator has no Neural Engine and no hardware encoder: Vision's scene labels run on the CPU (`See.labels` falls back),
the notes differ from the Mac's (a different funniest clip, so different lines), sense takes about 65 s and the render about 105 s for
6 files and a 15 to 20 s reel. A phone should be closer to the Mac; it is untested.

## Tests and builds

```
LOCALREEL_GOLDEN=$PWD/../../engine/work/golden swift test -c release --scratch-path .build-fix   # debug is too slow for the render tests
LOCALREEL_ROLL=$PWD/work/phone/rolls/dec1 swift test -c release --scratch-path .build-fix --filter "WordsRequestTests|MakeReelTests"  # the app's entry
xcodebuild -scheme LocalReel -destination 'generic/platform=iOS Simulator' -derivedDataPath .build-xcode-fix build
xcodebuild -scheme LocalReel -destination 'generic/platform=iOS' -derivedDataPath .build-xcode-fix build
(cd App && LAB_DERIVED=$PWD/../.build-xcode-fix-app ./build.sh sim)
scripts/sim-make.sh work/sim recap -roll roll -genre recap      # one make in the iPhone 17e from a cold launch (App/build.sh header)
```

Resources use `.process` (flattened into the bundle): a bundle whose top folder is named `Resources` fails codesign on iOS.
`scripts/build-bundle.sh` builds the engine bundle into ReelEngineJS's resources, its first line `// rushes engine <sha>` (EngineJS.engineVersion);
`scripts/pack-engine-root.sh` packs `assets-local/engine-root` (297 MB on 2026-12-09), and with `STORE=1` the App Store set
`assets-local/engine-root-store` (16 MB: beds.json, CREDITS.md, the ten CC0 / CC BY tracks recap and roast pick, the bleep; no `*-local`).
`Package.swift` adds the `llama` binary target only when the build sets `LOCALREEL_LLAMA=1` and `vendor-local/b12977-arm64/llama.xcframework`
exists (then ReelWriters links it); App/build.sh sets it, so the Lab has llama and an app that embeds the package does not. On the Mac:
`LOCALREEL_LLAMA=1 swift build ...` for `--writer llama` / `--notes gemma`.

### The app's entry (`Sources/LocalReel/Entry.swift`)

`makeReel(ReelRequest, progress:) -> ReelResult {reel, poster, report}` and `reelSupport() -> String?` (nil, or why not: "needs iOS 26", no
engine bundle, no engine root; `appEngineRoot` finds `engine-root-store` or `engine-root` in the app). `way` "phone": the bank writes.
"words": after the notes, `story` gets the words request once (`{v, engine, seed, owner, sfx, items: [{id, n, kind, origin, taken, epoch,
place, dur, hasAudio, lens, desc}]}`, `n` the file's place in `files` from 1, `desc` only the notes the engine's writer reads; never a
path, file name, gps, hash, frame, box, word timing, curve or label array: Tests/LocalReelTests/WordsRequestTests) and its `{"plan"}` is
used for the rest of the make (unless it is out of bounds: over 40 beats, a hold outside 0 to 10 s or a line over 300 characters; then
the bank writes, `storyError` says why). `voice` set: each spoken line is POSTed to it as `{"text", "genre"}` with its headers and NetGuard
lets only that host through; a line it cannot get fails the make in the words the app shows ("Today's voice is used up. Try again
tomorrow.", "Sign in again, then try again.", "The voice couldn't be reached. Check your connection and try again."), never the stand-in;
nil: a roast fails ("Sign in again, then try again."). The relay's 429 is final only when it says `voice_cap`. `seed` nil: the day number;
the make's name is `localreel-<genre>-<work folder's name>` (the make id), which seeds the music and its arrangement. The notes
(LabelNotes) list private names as the server's describer does: `redact` (NLTagger's people's names in the text read, a chat line's
sender; out of `said_in_chat` and `visible_text` as "a friend") and `heard_names` (in what was heard). Speech: with no English SpeechTranscriber model installed, the system is asked once a launch,
in the background, to download one (AssetInventory); that make has no transcripts, the next one does.

## Contracts

Shared types live in ReelCore; only the package owner edits them. Swift never decides again what the JS decided.

### Golden folder (`engine/work/golden/<name>/`, gitignored)

| file | made by | what | read by |
|---|---|---|---|
| `inputs.json`, `plan.json`, `source.plan.json` | engine (lib/dump.mjs) | timeline()'s inputs, the finished and the writer's plan | ReelEngineJS, round-trip tests |
| `tl.json`, `stages.json`, `timeline.json` | engine | the timeline after levelFx; after each step; before the steps | ReelVideo, ReelAudio, tests |
| `overlays.json` + PNGs under `engine/work/<make>/render/` | engine | every sprite the engine drew, in draw order, with its PNG pattern | `GoldenOverlayProvider`, ReelSprites (compare) |
| `mix.json` | engine | every sound, master gain, measured loudness | ReelAudio |
| `reel.mp4`, `ff.log`, `make.log`, `report.json` | engine | the reel; every ffmpeg call (args); the make's log | ReelVideo (compare), HostExec tests |
| `facts.json` | js/parity.mjs | recorded ffprobe answers (parity replays them) | parity, ContractTests |
| `parity-node.json`, `parity-jsc.json`, `story-*.json`, `nonserial.json` | js/check | parity results; story() runs and the writer requests' shapes | ReelEngineJS, ReelWriters |
| `renderplan.json` | js/dump-renderplan.mjs | `RenderPlan` with every sprite frame drawn (`sprite.drawn`) and the engine's picture graph | ReelVideo, ReelSprites, ReelAudio |
| `hostcalls.json` | js/dump-renderplan.mjs | every RushesHost call of soundsFor/timeline/renderPlan in order with its answer and exec kind; `fflog`: the kind of every ff.log line | ReelEngineJS (host), tests |
| `renderplan-check.json` | js/dump-renderplan.mjs | each shot's `pictures` entry checked against the engine's graph and still commands (all 105 found) | - |

### Who makes and reads what

ReelSenses -> `SensedItem` -> ReelEngineJS (`finishNotes`, `story` with ReelWriters' `LineWriting`, `prepare`, `timeline`, `renderPlan`)
-> `RenderPlan` -> ReelAudio (`ReelMixing.mix(job, to:)`, from `plan.mix`) and ReelVideo (`ReelRendering.render(job)`, from
`plan.pictures/cards/tints/order` + `job.overlays` + `job.pieces`) -> reel.mp4. ReelSprites implements `OverlayFrameProviding` from the
draw lists and `TextMeasuring`. ReelVoice makes voice lines. `RenderJob`: `timeline, plan, look, pieces: PieceStore, root: EngineRoot,
files: [enginePath: URL], overlays, audio (mixed sound), output, workspace, options: RenderOptions(hardwareCodec, progress)`.

### Pieces (`Sources/ReelCore/Pieces.swift`)

On the phone no piece is cut. When the JS asks `exec(ffmpeg, cut/still/mute/mosaic)`, the host writes a `PieceDescriptor` (JSON,
`"piece": "rushes-piece/1"`) at the output path and answers `{stdout: "", stderr: ""}`; `RushesHost.rename(from, to)` (optional in the
fs shim) moves the `-quiet` / `-censored` copy onto the piece. ffprobe of a piece is answered from `descriptor.probeAnswer`.
`PieceStore.resolve(path)` gives `.media(URL)` or `.virtual(descriptor)`; `source(for: shot)` covers direct shots (no piece, `shot.direct`).
Fields -> ffmpeg: `start/take` `-ss/-t`; `width/height` `scale='min(1080,iw)':'min(1920,ih)':force_original_aspect_ratio=decrease:
force_divisible_by=2` of the upright source (`FFScale.fitDown`; photos min(1920)); `rotation/mirror` ffmpeg autorotate; `toneMap`
`out_color_matrix/primaries/transfer=bt709`; `range` `out_range=tv`; `fps`/`fpsFirst` `fps=30`; `frames` ceil(take x 30); `audio` AAC 48 kHz
stereo; `blur` `crop,gblur=sigma=40:steps=3,overlay`; `flatten` `format=gbrap,premultiply`; `silence` `volume=0:enable=between(t,a,b)`;
`mosaics` censor.mjs mosaicOf (crop, scale to cols x rows by area, back up by neighbour, keys interpolated linearly).

### Overlays (`Sources/ReelCore/Render.swift`, `RenderPlan.swift`)

`OverlayFrameProviding.image(id, index) -> CGImage?` (ids `layer:i | speaker:k | caption:i`, as `plan.order`); the extension
`frame(id, at: n, in: plan)` / `frames(at: n, in: plan)` gives `OverlayFrame(image, x, y, alpha)` in draw order, timed by `OverlayTiming`
(render.mjs overlay(), checked against ffmpeg 9 on 240 frames and against all 72 overlay windows of the goldens' graphs). A frame is the size
of its draw list's root canvas (= the engine's PNG; captions `cw x ch`). `GoldenOverlayProvider(overlays:plan:)` serves the engine's PNGs.

### Engine root (`EngineRoot`, `scripts/pack-engine-root.sh`)

`globalThis.RUSHES_ROOT = root.path`; `RushesHost.readFile/exists/list(p)` read `p` itself (paths are absolute under the root; the 20 paths
the goldens read are all in the packed root). Mac: `EngineRoot.checkout()` (engine/). Phone: `assets-local/engine-root` copied into the app:
assets/music (beds.json, .m4a), assets/sfx, assets/music-local, assets/sfx-local, assets/leaks-local, assets/genres/<g>/ (16 synth sounds),
cache/bleep-3.wav, cache/sfx-levels.json (53 effects), cache/stack-levels.json (16 stacks; gains equal the 5 goldens' `stackGain`).
Nothing is written under the root; pieces and leak sounds go under the make's work folder. The store root has single-file beds only: the
mixer cuts the track from its `start` and brings it to -16 LUFS with one measured gain (the engine's loudnorm, without its moving gain).

### Host exec kinds (`HostExec.Kind`, js/dump-renderplan.mjs `execKind`: the same rules, checked on all 62 recorded host exec calls and 120 ff.log lines)

| kind | args | JS reads | answered by |
|---|---|---|---|
| probe | `ffprobe -print_format json -show_format -show_streams F` | stdout JSON: streams[].codec_type/width/height/side_data_list rotation/avg_frame_rate/duration, format.duration/size | `MediaProbing` (AppleMediaProbe), piece: `PieceStore.probe` |
| cutVideo | `-ss S -t T -i SRC -vf fps=30,scale=... -c:a aac ... pNN.mp4` | nothing (then probes the piece) | `PieceDescriptor(cut:source:)` + `PieceStore.write` |
| still | `-i SRC -vf\|-filter_complex [0:g:0]scale=...,format=gbrap,premultiply=inplace=1 -frames:v 1 pNN.jpg` | nothing | `PieceDescriptor(still:...)`; a writer picture (min(640)): a real JPEG |
| muteSpans | `-i P -c:v copy -af volume=0:enable='between(t,a,b)+..' P-quiet.mp4` | nothing | descriptor + `silence` |
| censorMosaic | `-i P -vf split[cz0][cz1];..crop..scale..overlay.. P-censored.mp4` | nothing | descriptor + `mosaics` |
| leakSound | `-ss F -t L -i leak.mp4 -vn -af afade.. -ar 48000 -ac 2 out.wav` | nothing | AVFoundation (real WAV) |
| fxLevel | `-loglevel info -i F -af apad=whole_dur=0.5,ebur128=peak=true -f null -` | stderr ` M:` (max), `Peak:` | `LoudnessMeasuring` -> `HostExecAnswer.fxLevel`; packed files hit the cache first |
| stackLevel | `-i stem.. -filter_complex amix=..:normalize=0,ebur128 -f null -` | stderr `I: X LUFS` | cache/stack-levels.json -> `HostExecAnswer.loudness` |
| meanVolume | `-af volumedetect -f null -` | stderr `mean_volume: X dB` | `LoudnessMeasuring.meanDB` -> `RushesEngine.voiceLift` |
| bleepTone, synthSound | `-f lavfi -i sine=.. / RECIPE` | nothing | pre-rendered in the engine root (never asked) |
| trimSilence, bleepVoice | voice.mjs / censor.mjs speakWithBleeps | - | ReelVoice |
| loudness, master, mixAudio | render.mjs meter/master/mixAudio | - | ReelAudio |
| renderStill, renderPicture, mux | render.mjs drawAndRun/pictureGraph/concat | - | ReelVideo |

`HostExecAnswer.made` / `.failed(why)` for the rest. ReelEngineJS answers exec with `MediaProbing`, `PieceStore` and `LoudnessMeasuring`.

## Licences

Fonts in `Sources/ReelSprites/Resources/fonts/` are copies of `engine/assets/fonts/` (SIL OFL 1.1, each with its licence file;
`OFL.txt` is TikTok Sans's). Everything else here is ours or Apple's system frameworks.
