# The engine's decision logic in JavaScriptCore

`dist/engine.bundle.js` is `engine/lib` itself (no copy, no port), bundled with esbuild into one classic script that defines the global
`RushesEngine`. The app loads it into a `JSContext`, gives it `globalThis.RushesHost` (below), and gets a reel's whole timeline
back as JSON. The timeline matches the Mac's on every golden reel, value for value (see Proof).

## Build

```sh
cd engine && npm ci                      # the engine's packages (zod, @napi-rs/canvas for the width tables)
cd ../mobile/localreel/js && npm ci && node build.mjs   # dist/engine.bundle.js (~1.3 MB), dist/files.json
```

Set `globalThis.RUSHES_ROOT` (default `/engine`) before loading. It is the folder that stands for `engine/`, and every path the logic
builds starts there (`assets/sfx-local/...`, `cache/sfx-levels.json`).

## Proof

```sh
node parity.mjs              # Node vm, no Node globals, Skia widths: every golden in engine/work/golden
node parity.mjs --story      # the skeleton story offline (stand-in model) on a recap's and a roast's golden notes
node parity.mjs --corpus     # Skia's widths for every bundled face (feeds jsc-check measure)
swiftc -O jsc-check/main.swift -o out/jsc-check
codesign -f -s - --entitlements jsc-check/jit.entitlements -o runtime out/jsc-check   # unsigned, macOS gives it no JIT (as iOS)
JSC_useJIT=false out/jsc-check all   # features, Core Text vs Skia, every golden, the story; writes <golden>/parity-jsc.json
```

`check/run.js` and `check/story.js` hold the checks; Node and JSC run the same files. The goldens, `facts.json` (recorded ffprobe
answers) and everything parity writes stay in `engine/work/golden` (gitignored: they hold the roll's captions and paths).

## RushesEngine (JSON in, JSON out; async ones return a Promise)

| call | in | out |
|---|---|---|
| `setEnv(vars)` | `{RUSHES_*: string\|null}` | the env (the engine's switches, e.g. `RUSHES_STORY_SKELETON`) |
| `genres()` | | `[{id, name, bed, voice, sfx, owner, cast, subs:[{id,name}], look, functions, look_functions}]` |
| `notes(items)` | items with `desc` | `{items, muted:[{item, why}]}` (lib/score.mjs finishNotes) |
| `enforce(desc)` | one note | the note made consistent |
| `writeStory(o)` async | `{items, genre, sub?, seed?, owner?, tags?, used?, avoid?, sfx?:[{name,when}], model?, effort?}` | `{plan, usd}`: plan after bleepNames, with `path`, `calls`, `issues` |
| `checkPlan(o)` | `{plan, items, genre, owner?, tags?, limits?}` | `[issue]` (lint + the genre's own; limits from the brief) |
| `repairPlan`, `fixPlan`, `planWithoutWriter`, `bleepPlan` | `{plan, items, limits?}`, `plan`, `{items, genre}`, `{plan, items, genre, tags?, owner?}` | plan |
| `chooseBed(o)` | `{beds (beds.json entry), roll, have?:[index]}` | bed or null |
| `soundsFor(o)` | `{genre, catalog (sfx-local/sfx.json), dir?}` | `{sfx, own, cast, riser}` for `timeline` |
| `timeline(o)` async | `{genre, plan, items, vo:[{file,rate,age,dur}], bed, roll, muted:[{item}], work, owner, sfx, own, cast, riser, arrange?, stages?}` | `{tl, plan (beats as cut), bed (with arrange), arrange, knob, pace, drawings, stages?}`; `tl` = `tl.json` (docs/tl-schema.md) |
| `renderPlan(o)` async | `{genre, tl, bed, lift?:[gain per voice line], frames?}` | `{tl, grades, captions:[{role,text,t0,t1,style,pop,box,at,fadeOut,sprite:{w,h,padX,padY,cw,ch,intro,exit,frames,drawn?}}], placed, breaks, mix:{total, sources, limiter, ffmpeg}}` |
| `textLayout(text, style)` | | `{w, h, size, margin, lines, drawn}` |
| `captionFrames(text, style, pop?, frames?)` async | | sprite, `drawn[k]` = frame k's draw list |
| `groupWords(text, style?)`, `shareTime(groups, t0, dur, min?)`, `readTime(text, o?)` | | as lib/text.mjs |
| `ease(curve, n?)` | `'OUT'\|'HIT'\|'IN'\|'MOVE'\|'SETTLE'\|'SPRING'` or `[x1,y1,x2,y2]` | n+1 samples 0..1 |
| `measure(o)`, `constants()`, `random(seed, n)`, `faceBoxesOf(faces)`, `useMetrics(on)` | | |

A draw list is `{root, canvases:{id:{w, h, says?, ops:[{op, args, m:[a,b,c,d,e,f], globalAlpha?, font?, fillStyle?, ...}]}}}`.
`args` name other canvases as `{canvas: id}`. A motion-blurred frame is one op `{op:'blurred', copies:[ops...]}`: average the copies.
Swift draws these with Core Graphics. Grades, transitions (`tl.shots[].edges`, `tl.transitions`) and the bed's arrangement are plain
data in `tl` and `renderPlan`; `mix.ffmpeg` is the engine's own graph, for reference.

## RushesHost (Swift provides)

| function | |
|---|---|
| `measureText(family, sizePx, letterSpacingPx, text, weight, italic, file)` | `{width, ascent, descent, left, right}`, Core Text. `file`: a face a genre registered under its own name (mission's 'Passion One Black'), else null |
| `readFile(path, asText)` | string, Uint8Array, or null |
| `exists(path)`, `list(dir)` | bool; names or null |
| `exec(cmd, args)` | `{stdout, stderr}` or `{error}`, or a Promise of it: `ffprobe` (JSON, as `-print_format json -show_format -show_streams`) and `ffmpeg` (pieces, stills, mosaics, muting a name, the bleep tone). On the phone: AVFoundation, or answer from what the app already knows |
| `send(request, {id})` | Promise of `{model, stop_reason, usage:{input_tokens, output_tokens}, content:[{type:'text', text}]}`. `cancel(id)` optional |
| `setTimeout(fn, ms)`, `clearTimeout(id)`, `now()` | timers (the story's deadlines) and a clock |
| `imageSize(path)` | `{width, height}` (speaker pictures) |

`send` gets the Messages API body the engine builds:
`{model, max_tokens, system:[{type:'text', text, cache_control}], messages:[{role:'user', content:[...pictures, {type:'text', text: brief, cache_control}, {type:'text', text: step}]}], output_config:{effort, format?}, thinking?, betas, fallbacks}`.
The skeleton's steps start `THIS STEP: THE STORY` (answer `{payoff:{item,start}, premise, angle, spine, montage, cutaway}`),
`THIS STEP: THE LINES` / `THE CAPTIONS` (`{title, beats:[{n, say, text, label?}]}`), and `YOUR DRAFT` (the patch). Plain JSON in the
text; anything around the outer braces is ignored.

What the logic read in the goldens: `cache/sfx-levels.json`, each effect's bytes (sfx-local, risers: hashed for their level),
`assets/leaks-local/manifest.json`, whether leak, message-sound, riser and `cache/bleep-3.wav` files exist. The genres' JSON knobs and
the fonts' names are inside the bundle.

## Bundled

28 engine files, unchanged (`dist/files.json`): ai, cast, censor, dress, dump (its `plain`), ff, ingest, looks, pace, render, score,
skeleton, sounds, styles, text, transitions, and all 12 genres. Packages: zod, and the Anthropic SDK's `helpers/zod` only.
Three rewrites as the files are read (build.mjs): `import.meta.url` becomes a file URL under `RUSHES_ROOT`; styles.mjs's genre folder
scan and its top-level `await import()` become static imports; ingest.mjs's top-level-await cache tag becomes `''`.
`shims/`: path, url, fs (embedded + host), crypto (sha1/sha256 in JS, byte-identical), child_process (`execFile` → `exec`),
worker_threads and the Anthropic client (throw), os, util, process, and `@napi-rs/canvas` (measure from the host, drawing recorded).
`globals.js` adds what a bare JSContext lacks: URL, setTimeout, AbortController/AbortSignal, TextEncoder, performance,
queueMicrotask, structuredClone (JSON-only). JSC has `\p{}`, `findLast`, Intl and `toLocaleDateString` itself.

## Known differences

- Fonts: the host must pick faces as Skia did on the Mac: a family's face registered last, whatever weight is asked (the engine
  already knows: "only the one registered last draws", mission.mjs), a variable face at the asked weight, and no `liga`/`clig`/`calt`
  when letters are spaced. jsc-check does this; then Core Text equals Skia to 0.002 px on every face but two. Londrina Solid (kerning,
  up to 1.5 %) and Jost 600 (up to 0.7 px) are measured from Skia's own tables in the bundle (to 0.005 px; `useMetrics(false)` turns
  them off). Jost at weights no genre uses (800) stays up to 0.7 px off. Ink ascent/descent differ by 1 to 4.5 px; only the
  `[bleep]` bar's drawing reads them, and the shim measures with an alphabetic baseline where the engine's canvas had `middle`.
- No pixels: `getImageData` returns one transparent pixel, so dress.mjs's ink bounds (genres with dress layers: nature, quandale,
  fight, mission, timecards, reality, truecrime) centre on the box, not the ink. The goldens (recap, roast) have no dress layers.
- `structuredClone` is JSON-only; top-level await is unsupported in a script (the bundle has none).
- ffmpeg-made files (pieces, stills, mosaics) are the host's job. In parity they are recorded probes, so the cut's sizes and
  lengths are the Mac's.
