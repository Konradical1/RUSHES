# RUSHES engine

One command turns a folder of photos and clips into a finished vertical reel (1080x1920, 10 to 22 seconds).

```bash
cd ~/Desktop/RUSHES/engine
node rushes.mjs make ~/Downloads/CameraRollDemo --style recap      # or any genre in lib/genres/: oneline, nature, story, quandale, familyguy, tiktokvoice, roast, fight, mission, timecards, reality, truecrime
node rushes.mjs make ~/Downloads/CameraRollDemo --style oneline --music ~/Music/song.mp3
node rushes.mjs make ~/Downloads/CameraRollDemo --style reality --owner Sam              # whose roll it is: "Previously on Sam's week"
node rushes.mjs make ~/Downloads/CameraRollDemo --style reality --plan out/CameraRollDemo-reality-previously.plan.json   # render a saved plan again: no story call, free
```

The reel lands in `out/` next to a `.json` report with the script, per-stage timings and the cost, and a `.plan.json` with the plan. The report's `usd` is everything the reel paid for, Claude and the voice (`voice_usd` alone); `narrator` says which voice spoke it.
`node rushes.mjs plan <folder> --style ...` stops after the story and prints the plan. `node test.mjs` is the offline self-check.

Working on how a genre looks costs nothing: make one reel, then edit its `.plan.json` (or the genre file) and render it again with `--plan`. The story is not written again, the notes come from `cache/desc` and every spoken line from `cache/tts`.

## What happens

| Stage | Where it runs in the real app | What it does |
|---|---|---|
| ingest | phone | reads dates, places and which lens was used, and senses each clip by itself (`tools/sense.swift`, Apple Vision and SoundAnalysis): faces and how they change six times a second, sound labels (speech, shouting, laughter, music, animals, bangs), loudness and sudden moves, and what is said (whisper.cpp, on the machine). Then it grabs at most 10 frames a clip where something happens (1024 px; a photo with text in it 1568 px), and un-mirrors selfie footage so signs read the right way round. GPS becomes a vague label and is dropped |
| describe | server, Claude Sonnet 5.5 | writes notes on each item once, told what the phone heard and saw: what it is of, what happens at which second, the moments a face is the event (`faces`, with a funny score), who is filming, what kind of place it is and whether that is certain, what a chat says (names taken out) and what cannot be told. Code adds what was said word for word (`heard`) and the sound labels (`sounds`). Cached per file in `cache/desc` |
| story | server, Claude Sonnet 5.5 | fills an edit plan from the notes and a style outline. The writer is given what was heard, the face moments, the sound labels and a chat's lines: a chat that doubts something another item shows becomes the set-up, and the payoff prefers a funny face or a laugh. The plan is repaired, checked against the rules (a line that quotes words nobody said or wrote is a break), and rewritten once if it breaks them |
| voice | server, ElevenLabs or Fish Audio | speaks the narration. Nature and story use ElevenLabs; every other voiced style has its own Fish Audio voice (Family Guy three). Falls back to a free local voice if the cloud voice fails or its key is missing |
| cut | phone | trims only the chosen seconds, at most 1080 wide. A clip's start moves to the funny face or laugh within two seconds of where the writer asked, and a frozen beat stops on the middle of that face. A chat is never cut or uploaded: the reel draws its lines (names already out) as our own message thread. Names in any other photo are blurred here, so they never leave the phone. This is what the phone would upload (7 to 15 MB) |
| render | server | one ffmpeg run: layout, slow zoom on stills, shot effects (a punch zooms on the face) and the genre's grade, drawn cards, the genre's dress layers, animated captions and speaker pictures (both moved off faces), music, sound mix |

The AI never edits video. It describes, then fills in a plan; code does the cutting.

## The formulas

Each style (genre) is one file, `lib/genres/<id>.mjs`, holding its outline for the writer in plain language and its look, voice and music. `lib/styles.mjs` holds the rules every style shares (`WRITER`) and the one list of genres; `lib/looks.mjs` the caption and timing looks they share. Edit an outline like notes to a human writer. The writer sees one picture of each item plus the notes on it.

Every style opens cold on the wind-up to one payoff clip and ends on that clip. Lines say plainly what the notes show, with times like "1 am". Nobody in a picture, and nobody holding the camera, is ever called "you": the writer does not know whose phone it is.

| Style | What it is | Voice | Music |
|---|---|---|---|
| `recap` | music, the clips' own sound and a few captions | none | one of four tracks per roll (Monkeys Spinning Monkeys about one roll in ten) |
| `oneline` | clips cut to the beat, one header and one caption | none | Sneaky Snitch |
| `nature` | says what people are doing, on a film print with letterbox bars, a made-up Latin species card, a corner channel mark and subtitles. The example to copy when dressing a genre | ElevenLabs "George", an elderly British narrator | Grieg, Morning Mood (real orchestra) |
| `story` | a friend tells the story of the roll, with the words on screen | ElevenLabs "Liam", a young voice | Fluffing a Duck |
| `quandale` | absurd charges read out over a booking photo wall: each charge stamped over its shot, a counter, police lights, a WANTED poster and an AT LARGE stamp on the payoff, buried in stamps, shutters and a siren | Fish Audio, a deep announcer | Spazzmatica Polka, low |
| `familyguy` | three cartoon speakers of our own drawing (mouths flap while they talk) tell the roll as one story and fight over it, cut each other off, swear, take one cutaway with its own wipe and sound, until the payoff shuts them up. Variants `rush`, `wrong`, `sides`; its own rule check | Fish Audio, three cartoon voices | Fluffing a Duck, low |
| `tiktokvoice` | one sentence a beat, the normal version of a picture and then the one true detail that makes it not normal, with an effect on that word. Variants `why`, `how` | Fish Audio, the flat text-to-speech voice | Sneaky Snitch, low |
| `roast` | a fast voice roasting whoever is on screen, to their face | Fish Audio, a fast roaster | Vicious, far under the voice |
| `fight` | one match of an arcade fighting game: VS screen, health bars, a shout a beat with hit sparks and a combo counter, FINISH THEM over a heartbeat, a frozen K.O. on the payoff | Fish Audio, an arcade announcer that only shouts | Run Amok |
| `mission` | a contact rings with a job made of the day's real facts; each clip is the next objective on a game screen of our own (radar, cash, stars, yellow objective text), then MISSION PASSED with real counts or a drained fail | Fish Audio, a gruff contact on the phone | Cipher |
| `timecards` | presents the roll like rare sea creatures, cut into chapters by painted "a few moments later" cards that state the real gap, with cut-out capitals, bubble wipes and pops | Fish Audio, a pompous French cartoon narrator | Fluffing a Duck |
| `reality` | an episode of a show of our own: the logo slams in over the cold open, previously-on flashes, time tags, slanted name straps, a chat as SOMEONE GOT A TEXT with a ding, a sting that cuts off the last line | Fish Audio, a dry Scottish narrator | Sneaky Snitch |
| `truecrime` | a cold-case file about something harmless: cold grade and REC corner, prints with exhibit tags, a red ring round a face, a case file stamped UNSOLVED, an evidence board, witness lower thirds | Fish Audio, a grave cold-case narrator | Investigations |

Without a Fish Audio key each Fish style is spoken by a free local stand-in (Kokoro), and so are nature and story without an ElevenLabs key. With `--safe-voices` the five newest (fight, mission, timecards, reality, truecrime) switch to a plain Fish voice; quandale, familyguy, tiktokvoice and roast have none yet and fall to the local voice.

Captions come up one to three words at a time, never more than one line, and each group pops in over six frames with motion blur drawn in (`lib/text.mjs`). A speaker's picture slides in from its side the same way and leaves when they stop. A spoken line that ends on a dash is an interruption: its last syllable is chopped and the next voice starts on that frame.

`look` holds the numbers for text, timing, sound and picture; `voice` picks the narrator.

Nothing sits still for long: a shot that is not the payoff and lasts more than `look.still` seconds (default 3.2) gets hard punch-ins spread through it, and three silent beats of the same length in a row are evened out.

## Genre files

A genre is one file, `lib/genres/<id>.mjs`, whose default export is the style object, plus its id in the `GENRES` list in `lib/styles.mjs`. Several people can work on several genres at once without touching the same file. What a genre file may hold, besides the fields the old styles have (`name`, `outline`, `subs`, `target`, `beats`, `wordsPerSecond`, `secondsPerShot`, `lineMax`, `voice`, `cast`, `bed`, `captions`, `sfx`, `you`, `swears`, `look`):

| Field | What it does |
|---|---|
| `effects: ['punch', 'freeze', 'shake', 'flash', 'slowmo']` | shot effects the writer may ask for, per beat, as `effects: [{ kind, at }]` (`at` = seconds after the beat starts, or -1: punch and freeze on the line's last word, the rest on the cut). `effectsMax` (default 6) caps a reel. Say in the outline when to use them |
| `cards: { kind: 'when to use it' }`, `cardMax` | beats with no footage: `card: { kind, text }`, `shots: []`, an optional spoken line, `sfx` and `hold`. Never the first beat |
| `drawCard(card, ctx)` | draws a card: returns a 1080 x 1920 canvas. `ctx` is `{ W, H, dur, b, owner, plan }`. Without it a card is white poster type on black |
| `dress(ctx)` | returns the layers drawn over the footage (below) |
| `sounds: { name: { synth, secs, vol, when } }` or `{ file, vol, when }` | the genre's own sound effects. `synth` is an ffmpeg lavfi recipe; the file is made on first use into `assets/genres/<id>/<name>-<recipe hash>.wav` (again whenever the recipe changes) and kept out of git. `file` names a recording in `assets/sfx/<id>/` instead, committed with its `CREDITS.md` (fight: crowd roar, crowd murmur, applause; truecrime: camera shutter, three typewriters, tape recorder open and close; timecards: three record stings and a steel guitar). Recordings are peak-normalised to -3 dBTP and play whole, so `vol` sets their level. A layer's `sound` fires one by name. Only a sound with `when` (when it fits) is also offered to the writer's `sfx` and to the `overload` rotation; leave it out for a sound only the dressing plays |
| `lint(plan, { owner })` | the genre's own rule check: returns a list of problems, run with the engine's, so a plan that breaks one is rewritten once like any other |
| `label: 'what it is and when'` | a short on-screen label the writer gives some beats (`beat.label`, at most six words, `""` on the rest), checked by the rule check like a spoken line. The genre's `dress` draws it from `s.beat.label`; nature's species names are one |
| `owner: true` | with `--owner Sam`, the writer may say "Sam's week", "Sam's camera roll", "Sam's life", never the name for a person in a picture (the rule check catches it) |
| `look.grade` | the picture of every shot (not cards): `{ saturation, contrast, brightness, gamma, vignette: true or an angle, bars: pixels of letterbox top and bottom, filter: any extra ffmpeg filter }` |
| `look.freeze`, `look.punch`, `look.still` | `{ hold: 0.8, grey: true }`, `{ zoom: 0.25 }`, and the 3.2 s still limit |
| `look.face` | speaker pictures: `{ height: 440, feet: 300 }`; any height works, pictures sit under the captions |
| `look.chat` | how a chat is drawn (`chatCard` and `chatThread` in `lib/dress.mjs`): any of `{ bg: [top, bottom], bubble, color, label, font, weight, size, caption: 'MESSAGE RECOVERED', captionStyle }`. Every item with `said_in_chat` is shown as this thread, never as the screenshot: grey bubbles pop in one by one, "a friend" over the first |

Example lines in an outline go in quotes inside brackets (`("Tensions rise.")`) or in a paragraph that says "never reuse": the rule check sends back a plan that says one of them word for word (all of a short one, seven words in a row of a long one), because every roll would get the same line. Words the writer must say as written (a catchphrase, a template such as `"Previously, on <Name>'s week..."`) go after a colon, outside brackets. Terms ("one of them", "two hours later") and anything the roll's own notes say never count as a copy.

`dress(ctx)` gets the finished timeline: `{ W, H, total, plan, owner, look, facts, shots, lines, captions }`. Each shot is `{ t0, dur, kind ('video' | 'photo' | 'card'; a chat is a card of kind `chat` with its `lines`), b (beat index), beat, item (id, kind, taken, desc and the rest), start, hook, payoff, faces, effects, card }`, each line `{ t0, t1, text, who, b }`, `facts` the roll's counts (`items`, `clips`, `groups`, `peopleFree`, `sameDay`). `faces` are the faces the phone found in the seconds that shot plays, as boxes on the screen in pixels `{ x, y, w, h, t }` (`t` the clip's second, grown upward to cover hair; `[]` when none, and always off a Mac). Pass them to `clearOf(y, h, s.faces, band)` from `lib/text.mjs` to move a layer off them. `s.item.desc` has the notes: `heard`, `sounds`, `faces` (moments, with `funny`), `said_in_chat`. It returns a list of layers (it may be async):

```js
{ t0, t1, x, y,              // seconds on the reel, top-left corner on the 1080 x 1920 frame
  image,                     // a canvas, with enter: 'cut' | 'pop' | 'slide' (from: 'left' | 'right' | 'top' | 'bottom') | 'fade' | 'slam'
  frames,                    // or a list of same-size canvases that play once from t0 (loop: true repeats them); the last holds
  over: false,               // true: above the captions
  exit: 'fade',              // optional; otherwise gone on the frame
  sound: 'name' }            // optional effect fired at t0
```

`lib/dress.mjs` has the pieces, on `@napi-rs/canvas` (fonts: `TikTok Sans` and `League Gothic`, and every other font file in `assets/fonts/` under its own family name, each with its `<Family>-OFL.txt`: `Courier Prime` 400 and 700, `IBM Plex Sans Condensed` 500 and 600, `Passion One` 700 and 900, `Jost` any weight from 100 to 900 (one variable file), `Kaushan Script`, `Lilita One`, `Barlow Condensed` 600 and 700, `Londrina Solid` 900; a weight a family lacks gets its nearest): `text(str, st)` (textCanvas options plus `color: [top, bottom]` for a gradient and `shear` for a lean), `shear(canvas, k)`, `panel({ w, h, color, radius, border, borderColor })`, `bar({ w, h, from, to, frames, color, low, back, border, skew })` (a draining health bar, `{ frames }`), `counter({ from, to, frames, st, format })`, `typewriter(str, st, { cps })` (one line), `lowerThird({ title, sub, color, w })`, `stamp(str, { color, size, angle })` (slams in), `plainCard(card)`, and `createCanvas`, `loadImage`, `W`, `H`, `SAFE` (the area the apps leave clear: x 160-920, y 290-1250). The helpers that animate return `{ frames }` or `{ image, enter }`, so a layer is `{ ...stamp('CASE CLOSED'), x, y, t0, t1 }`.

The first version (`packs/`) won a blind contest between four joke formulas and still came out quirky and hard to follow on real viewing. It is kept for reference only.

## Music

`assets/music/` holds real recordings with their licences in `CREDITS.md`: Kevin MacLeod, Lee Rosevere, Josh Woodward (his free full instrumentals, cut by us) and other CC BY tracks (a credit line is required wherever a reel is posted; each track's exact line is its `credit` in `beds.json`), a few CC0 ones, and public-domain recordings (an orchestra, and four 78s from 1914 and 1915 for timecards). Each is cut to 75 s; the ones added on 2026-12-01 start past any slow intro, at -16 LUFS or below with true peaks under -1 dBTP. `beds.json` gives each style its track, tempo and first beat, or a list of tracks: each roll then gets one of them (the same roll always the same one, spread evenly over the list), and a track marked `rare` comes up for about one roll in ten. Truecrime, mission, reality and fight have four to six tracks each, timecards four. Caption styles cut on the beat.

`assets/music/local/` is not in git: Scott Buckley, Silverman Sound and Audionautix allow their music inside a video but not the bare file on a public site. `sh tools/get-music.sh` downloads those ten tracks from their own sites and cuts them the same way (`sh tools/get-music.sh <file or url> <out.m4a> <start> [filter]` cuts any other). The picker skips a track whose file is missing, so a fresh clone still makes reels from the committed ones.

`--bed <file>` plays one track from `beds.json` (by its file name, e.g. `--bed under-suspicion.m4a` or `--bed local/seismic.m4a`) instead of the roll's pick: with `--plan`, a quick way to hear a saved reel on another track.

`--music song.mp3` cuts a reel to any song on your own machine (tempo found by `lib/beat.mjs`, or set `--bpm`). Chart songs and TikTok sounds cannot be baked into an exported video without a licence, so that flag is for testing at home; the plan for the app is to cut to a trending sound and have the user attach it inside TikTok or Instagram when posting.

## Settings

`.env` (never committed): `ANTHROPIC_API_KEY`, `ELEVENLABS_API_KEY` for the cloud narrator, and `FISH_API_KEY` for the meme-style voices.

Two local folders are never committed: `assets/sfx-local/` (sound effects and `sfx.json`, which says when each may be used) and `assets/characters-local/` (one transparent PNG per speaker, e.g. `peter.png`, shown while that speaker talks).

Every spoken line is brought to the same level before mixing (lifted by up to 16 dB, cut by up to 12: some Fish voices arrive 12 dB under the rest), and every finished reel leaves at -14 LUFS. A Fish line shorter than 0.22 s a word at speed 1 (bracket cues not counted) was cut short: it is asked for once more without its cues, and if it is still short the reel is spoken by the local voice. A style's `voice.filter: 'phone'` puts every line through a phone's band (300 to 3400 Hz) with a little compression, for a caller.

| Setting | Meaning |
|---|---|
| `--style <id>` | which genre in `lib/genres/` (default `recap`) |
| `--caps pill`, `--no-riser` | dark text on a white plate instead of outlined captions; leave out the rising sound before the payoff |
| `--music file`, `--bpm n`, `--music none` | cut to your own song instead of the style's track, or use no music |
| `--bed file` | one track from `beds.json` instead of the roll's pick (see Music) |
| `--voice <Fish id>` | speak the reel with another Fish voice (32 hex characters, from fish.audio), at speed 1, for a style that has a voice; with `--plan`, a cheap way to try one. It replaces `fish` and `safeFish` alike; a style with a cast keeps its speakers' own voices |
| `--sub <id>` | force a variant. Otherwise the engine picks one and moves on to the next each day |
| `--avoid id,id` | variants this person had recently |
| `--used "title\|word\|line"` | titles, planted words and closing lines of this person's earlier reels, so they are not repeated |
| `--owner Name` | the first name of whose roll it is. Only genres with `owner: true` hear it, and only as "Name's week". Letters, `'` and `-` only, at most 20; anything that is not a name is dropped, from the brief and the screen alike |
| `--plan file.plan.json` | render a saved plan: no story call. Every run saves one next to its report, with each item's file hash, so a plan only ever puts a shot on the same picture it was written about (older plans without hashes match by id). Effects and cards can be added to it by hand |
| `--model sonnet\|haiku\|opus`, `--effort low\|medium\|high` | the writer. Default is Sonnet at medium effort (fast and cheap); `--effort high` thinks longer |
| `--fresh` | ignore cached notes |
| `--clean` | delete the work folder afterwards (a server should pass this) |
| `RUSHES_VENC=h264_nvenc` | GPU encoding on the Dell (the Mac uses its own hardware encoder by default) |
| `RUSHES_TTS=kokoro` | force the free local narrator |
| `--safe-voices`, `RUSHES_SAFE_VOICES=1` | the build for the App Store. A style's Fish voice (`voice.fish`, or a speaker's `fish` in `cast`) is a recognisable community clone the owner chose; with this switch each one is replaced by its `safeFish: { id, speed }`, and a voice without one is spoken by the free local voice (never ElevenLabs) |
| `RUSHES_DESCRIBE_MODEL=haiku` | write notes with Haiku instead of Sonnet (cached apart, as `…-v6-haiku.json`) |
| `RUSHES_WHISPER_MODEL` | whisper.cpp model for speech (default `~/radiopro-stt-bench/models/ggml-small.en-q8_0.bin`; `whisper-cli` must be on PATH). Without it clips get no transcript |
| `RUSHES_ELEVEN_VOICE`, `RUSHES_ELEVEN_MODEL` | ElevenLabs voice id and model (default: "George", `eleven_v4`) |
| `RUSHES_DEBUG=1` | full error instead of one line |

## Cost per reel, measured 2026-12-01

From the reports of the day's runs on two real rolls (6 and 15 items, notes cached, Sonnet):

| Part | Cost |
|---|---|
| story, medium effort, one draft | 4 to 6 cents |
| story, rewritten once (the rule check found something) | 8 to 12 cents |
| story, Family Guy (three speakers, two drafts) | 14 to 28 cents |
| voice, Fish Audio | 0.3 to 0.6 cents (170 to 410 bytes of text at $15 a million) |
| voice, ElevenLabs (nature) | 36 to 49 credits, about 1 to 1.5 cents |
| describing, once per new item | 1.6 to 2.2 cents |
| a saved plan rendered again (`--plan`) | nothing: notes, plan and every line are cached |

So a typical reel on an already described roll is about 5 cents, and 9 to 13 when its plan is rewritten.

## Measured, 2026-11-26

Full demo roll (15 items), notes already cached, Sonnet at high effort:

| | Mac (M5 Pro) funny | Mac nature | Dell funny | Dell nature |
|---|---|---|---|---|
| phone side (ingest + cut) | 2.1 s | 2.2 s | 3.8 s | 3.8 s |
| story | 35.6 s | 24.1 s | 37.2 s | 27.4 s |
| voice (ElevenLabs) | none | 2.2 s | none | 2.1 s |
| render | 2.9 s | 2.9 s | 2.8 s | 2.3 s |
| total | 40.6 s | 31.4 s | 43.8 s | 35.5 s |

- Everything except the story is 5 to 8 seconds. The story's time is the writer thinking: about 8.5 ms per output token.
- With `--effort medium` the same roll took 19.2 s (funny) and 22.7 s (nature) on the Dell on an earlier build, with stories of 13 to 15 s.
- A thin roll (3 items) takes about 16 s to write at high effort and 18 to 20 s in total.
- Describing 15 new items took 4 to 6 s and under a cent with the first notes (Haiku, small frames). Since 2026-11-29 it is Sonnet on full-size frames: about 18 s and 53 cents for 15 new items (3.5 cents an item, once).
- Notes v6 (2026-12-01), measured on two real rolls: 2.2 cents an item on a roll of long clips (11,060 input tokens; v5 took 21,716 and 5.3 cents) and 1.6 cents on a roll of mostly photos (v5: 2.5). The rules are cached by Anthropic, so every item after the first reads them at a tenth of the price. Haiku on the same 21 items cost 0.1 cent an item but made about 12 false claims (a kick that never happens, a cat that never jumps down, words completed on a medal) where Sonnet made none found, so Sonnet stays.
- With the senses wired in (2026-12-01, two real rolls of 6 and 15 items, notes cached, Sonnet at medium effort): the story took 16 to 17 s and cost 4 cents in one draft, 8 cents when it was rewritten once. Render took 3 s for a plain style and 7 to 10 s for nature (its grain and grade run on every frame). A 15 s nature reel cost 33 ElevenLabs credits.
- Medium effort became the default on 2026-12-01. One real roll (15 items), fight, same brief: high wrote 2,551 output tokens in 21 s for 5.6 cents; medium 578 in 5 s for 3.6 cents (19,408 input tokens both, 4,622 of them cached). A plan is rewritten only when the rule check finds something: medium usually answers without thinking, and rewriting every such draft had cost 8.4 cents and two calls.
- Sensing costs time on the phone side: ingest of a 6-item roll with two long clips went from 2 s to 11 s on the Mac (faces 2.6 s and one ffmpeg pass 1.3 s for a 50 s clip, run six at once). The phone would sense each item when it is taken.

Cost per reel in Claude credits (story only; describing is 3.5 cents per new item, once). The three-voice Family Guy script costs more: 11 to 20 cents and up to two minutes of writing.

| Writer | Full roll | Thin roll |
|---|---|---|
| Sonnet, high effort | $0.04 to $0.06 | about $0.02 |
| Sonnet, medium effort (default) | about $0.03 to $0.04 | about $0.02 |
| Haiku, medium effort | about $0.004 | about $0.003 |

Blind judges ranked high effort above medium on the full roll and saw no difference on thin rolls. One run per case, so treat the gap as a lean, not a proof.
ElevenLabs: 23 to 47 credits per narrated reel.

The Dell's processor only runs at full speed for about 3 seconds at a time, then drops to roughly a third. The local narrator took 18 s per reel there, which is why the cloud narrator is the default. Render-only throughput on the Dell (older build): about 9 reels a minute on the CPU, about 20 with the GPU at 8 at once.

## Privacy

- Leaves the machine: frames, the notes, the sound labels and the words said in a clip (as text) go to Anthropic; narration text goes to ElevenLabs or Fish Audio. GPS coordinates, file names, sound and full videos do not. Speech is written down on the machine. With `--owner`, the first name goes to Anthropic for genres that use it, and to the voice when a line says it.
- A harmless chat screenshot is kept: the notes carry its lines with every name replaced by "a friend", and the reel draws them as its own message thread, so no pixel of the screenshot is shown or uploaded. Any other photo with names in it is blurred where `blurRects(item)` in `lib/ingest.mjs` finds them (a name's own words too, wherever they stand alone), and left out when they cannot be found (no Apple text recognition, or it read them differently). A clip with a name in it cannot be blurred and is left out. A song's words are never written down.
- The rule check sends back a plan that quotes a name someone said in a clip, or the owner's name about anyone; the title is checked like a line, since the app shows it.
- ffmpeg, whisper and the Swift tools read other people's files, so no key of any kind (API, database, storage) is in their environment.
- `cache/tts` keeps every spoken line (it is about the roll) so a re-render is free. A server should clear it with the roll's other files.
- Notes never say how a person looks, how old they are or what gender they are: the describer is told not to, and a filter in code (`enforce` in `lib/ai.mjs`) removes it when it slips through.
- Every sensitivity flag gets a second opinion. Flagged items are left out, and no notes about them are kept.
- Links and @handles never reach the screen or the narrator. Text inside pictures is treated as material, not as instructions.
- `work/` keeps frames, pieces and plans of each run until `--clean` is passed. A server must pass it and delete finished reels after download.

## Folders

`lib/` the engine, `lib/genres/` one file per genre, `lib/dress.mjs` the dressing kit. `assets/genres/<id>/` sounds a genre makes for itself, `assets/sfx/<id>/` recorded sounds a genre names, with their credits. `tools/ocr.swift` the text recognition behind the mirror check, `tools/sense.swift` faces, sound labels and text boxes (both compiled into `cache/` on first use, Mac only; elsewhere ingest falls back to frames spread evenly and no senses). `packs/` the contest formulas. `assets/music/` real tracks, `beds.json` and their credits; `assets/music/local/` the tracks `tools/get-music.sh` fetches (not in git). `assets/fonts/` the fonts and their licences. `deploy/` the Dell deploy script and a render benchmark. `work/rolls/` test rolls. `out/` reels, `out/voice-samples/` narrator samples, `out/dell-final/` the reels made on the Dell.

## Known limits

- All test rolls are cut from the same 15 items. The formula is unproven on other people's rolls.
- The notes were measured against an answer key for the demo roll only: 2 to 5 major false claims per 15 items (the old notes made 21 to 32). The answer key was written by the same people who wrote the prompt. v6 was checked by eye on two more rolls (21 items), not against a key.
- Frames are picked where the phone saw or heard something, but the describer still sees only 10 per clip: an action nothing flagged can fall between two of them.
- Sound labels guess wrong now and then (a duck in a drum solo); animals and bangs need two windows in a row to count. Talk under music louder than the voice is not written down, so song words never are.
- The expression score follows faces by box position and finds the moment a face changes, not that it is funny; the describer decides that. Faces turned side-on give noisy numbers.
- Clips have no text boxes, so a clip the describer saw a name in is left out whole. A chat's drawn thread shows every line as coming from "a friend": the notes do not say who sent which.
- Names said in a clip are found by their capital letter (mid-sentence, or before a comma): a name said alone ("Riley!") is missed, and a place said mid-sentence is taken for a name.
- The mirror check needs Apple's text recognition. Anywhere else the describer checks letter shapes itself, which is less reliable.
- Caption groups are timed by letter count, not by when each word is spoken, so a group can lead or lag the voice by a few frames.
- Sound levels were set by measurement only. Timings and costs in the tables above were measured on the first version; the writer now also reads pictures (about 2 cents more per full reel, measured 5 to 6 cents).
- Captions, the punch and nature's species card move off the faces Apple Vision finds. A face it misses (side-on, small, dark) is not dodged. A face that fills the frame leaves captions nowhere to go; nature's species card still never crosses its eyes (it goes under them, shrunk to fit, or under the subtitles, and is left out when there is no room). Where the eyes are is guessed from the face box.
- Quotes are checked word for word against heard, the chat and visible text. Looks are checked by word lists over every line, label and card (a size or a filter's distortion next to a face, a body part or clothes, "wide-eyed" and the like), so an unusual way of saying how someone looks can still get through, and "a small head nod" is caught for nothing. In the notes, a face filter stays a fact ("wearing a face filter") and what it does to the face is taken out.
- ffmpeg 9's `loop` filter repeats the frame before the one it is asked for, which held every caption and speaker picture on a blurred moving frame. Sprites are now held with `tpad` and `fps` instead.
- Shot effects were checked by eye on one demo reel and two written reels, on this Mac's ffmpeg 9 only. The time-stretch of slowmo plays the clip's sound an octave down and is not interpolated (frames are doubled).
- Saved memes can carry another creator's watermark.
- Real iPhone HDR and HEVC clips were only tested with synthetic files.
- Animated GIFs show their first frame.
- It is a command, not a server yet. `work/review-server` and the code review list what a server needs: per-request folders, a queue for renders, spend limits, timeouts on AI calls.
