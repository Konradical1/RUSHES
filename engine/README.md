# RUSHES engine

One command turns a folder of photos and clips into a finished vertical reel (1080x1920, 10 to 22 seconds).

```bash
cd ~/Desktop/RUSHES/engine
node rushes.mjs make ~/Downloads/CameraRollDemo --style recap      # or oneline, nature, story, quandale, familyguy, tiktokvoice, roast
node rushes.mjs make ~/Downloads/CameraRollDemo --style oneline --music ~/Music/song.mp3
```

The reel lands in `out/` next to a `.json` report with the script, per-stage timings and the AI cost.
`node rushes.mjs plan <folder> --style ...` stops after the story and prints the plan. `node test.mjs` is the offline self-check.

## What happens

| Stage | Where it runs in the real app | What it does |
|---|---|---|
| ingest | phone | reads dates, places and which lens was used, and senses each clip by itself (`tools/sense.swift`, Apple Vision and SoundAnalysis): faces and how they change six times a second, sound labels (speech, shouting, laughter, music, animals, bangs), loudness and sudden moves, and what is said (whisper.cpp, on the machine). Then it grabs at most 10 frames a clip where something happens (1024 px; a photo with text in it 1568 px), and un-mirrors selfie footage so signs read the right way round. GPS becomes a vague label and is dropped |
| describe | server, Claude Sonnet 5.5 | writes notes on each item once, told what the phone heard and saw: what it is of, what happens at which second, the moments a face is the event (`faces`, with a funny score), who is filming, what kind of place it is and whether that is certain, what a chat says (names taken out) and what cannot be told. Code adds what was said word for word (`heard`) and the sound labels (`sounds`). Cached per file in `cache/desc` |
| story | server, Claude Sonnet 5.5 | fills an edit plan from the notes and a style outline. The plan is repaired, checked against the rules, and rewritten once if it breaks them |
| voice | server, ElevenLabs or Fish Audio | speaks the narration. Nature and story use ElevenLabs; the four meme styles (quandale, familyguy, tiktokvoice, roast) use Fish Audio voices. Falls back to a free local voice if the cloud voice fails or its key is missing |
| cut | phone | trims only the chosen seconds, at most 1080 wide. This is what the phone would upload (7 to 15 MB) |
| render | server | one ffmpeg run: layout, slow zoom on stills, animated captions and speaker pictures, music, sound mix |

The AI never edits video. It describes, then fills in a plan; code does the cutting.

## The formulas

`lib/styles.mjs` holds everything the writer is told, in plain language: shared rules (`WRITER`) and one outline per style. Edit it like notes to a human writer. The writer sees one picture of each item plus the notes on it.

Every style opens cold on the wind-up to one payoff clip and ends on that clip. Lines say plainly what the notes show, with times like "1 am". Nobody in a picture, and nobody holding the camera, is ever called "you": the writer does not know whose phone it is.

| Style | What it is | Music |
|---|---|---|
| `recap` | music, the clips' own sound and a few captions | one of four tracks per roll (Monkeys Spinning Monkeys about one roll in ten) |
| `oneline` | clips cut to the beat, one header and one caption | Sneaky Snitch |
| `nature` | elderly British narrator says what people are doing | Grieg, Morning Mood (real orchestra) |
| `story` | a young voice tells the story of the roll, with the words on screen | Fluffing a Duck |
| `quandale` | a deep announcer reads out absurd charges, buried in sound effects | Spazzmatica Polka, low |
| `familyguy` | three cartoon voices tell the roll as one story and fight over it: they cut each other off mid-word, get angrier and swear at each other, until the payoff shuts them up. Three variants (`rush`, `wrong`, `sides`) | Fluffing a Duck, low |
| `tiktokvoice` | the flat text-to-speech voice: one sentence a beat, the normal version of a picture and then the one true detail that makes it not normal, with an effect on that word. Two variants (`why`, `how`) | Sneaky Snitch, low |
| `roast` | a fast voice roasting whoever is on screen, to their face | Vicious, far under the voice |

Captions come up one to three words at a time, never more than one line, and each group pops in over six frames with motion blur drawn in (`lib/text.mjs`). A speaker's picture slides in from its side the same way and leaves when they stop. A spoken line that ends on a dash is an interruption: its last syllable is chopped and the next voice starts on that frame.

`look` holds the numbers for text, timing and sound; `voice` picks the narrator.

The first version (`packs/`) won a blind contest between four joke formulas and still came out quirky and hard to follow on real viewing. It is kept for reference only.

## Music

`assets/music/` holds real recordings with their licences in `CREDITS.md`: nine Kevin MacLeod tracks (CC BY 4.0, a credit line is required wherever a reel is posted) and a public-domain orchestra recording. `beds.json` gives each style its track, tempo and first beat, or a list of tracks: each roll then gets one of them (the same roll always the same one), and a track marked `rare` comes up for about one roll in ten. Caption styles cut on the beat.

`--music song.mp3` cuts a reel to any song on your own machine (tempo found by `lib/beat.mjs`, or set `--bpm`). Chart songs and TikTok sounds cannot be baked into an exported video without a licence, so that flag is for testing at home; the plan for the app is to cut to a trending sound and have the user attach it inside TikTok or Instagram when posting.

## Settings

`.env` (never committed): `ANTHROPIC_API_KEY`, `ELEVENLABS_API_KEY` for the cloud narrator, and `FISH_API_KEY` for the meme-style voices.

Two local folders are never committed: `assets/sfx-local/` (sound effects and `sfx.json`, which says when each may be used) and `assets/characters-local/` (one transparent PNG per speaker, e.g. `peter.png`, shown while that speaker talks).

Every spoken line is brought to the same level before mixing, and every finished reel leaves at -14 LUFS.

| Setting | Meaning |
|---|---|
| `--style recap\|oneline\|nature\|story\|quandale\|familyguy\|tiktokvoice\|roast` | which style (default `recap`) |
| `--caps pill`, `--no-riser` | dark text on a white plate instead of outlined captions; leave out the rising sound before the payoff |
| `--music file`, `--bpm n`, `--music none` | cut to your own song instead of the style's track, or use no music |
| `--sub <id>` | force a variant. Otherwise the engine picks one and moves on to the next each day |
| `--avoid id,id` | variants this person had recently |
| `--used "title\|word\|line"` | titles, planted words and closing lines of this person's earlier reels, so they are not repeated |
| `--model sonnet\|haiku\|opus`, `--effort low\|medium\|high` | the writer. Default is Sonnet at high effort |
| `--fresh` | ignore cached notes |
| `--clean` | delete the work folder afterwards (a server should pass this) |
| `RUSHES_VENC=h264_nvenc` | GPU encoding on the Dell (the Mac uses its own hardware encoder by default) |
| `RUSHES_TTS=kokoro` | force the free local narrator |
| `RUSHES_DESCRIBE_MODEL=haiku` | write notes with Haiku instead of Sonnet (cached apart, as `…-v6-haiku.json`) |
| `RUSHES_WHISPER_MODEL` | whisper.cpp model for speech (default `~/radiopro-stt-bench/models/ggml-small.en-q8_0.bin`; `whisper-cli` must be on PATH). Without it clips get no transcript |
| `RUSHES_ELEVEN_VOICE`, `RUSHES_ELEVEN_MODEL` | ElevenLabs voice id and model (default: "George", `eleven_v4`) |
| `RUSHES_DEBUG=1` | full error instead of one line |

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
- Sensing costs time on the phone side: ingest of a 6-item roll with two long clips went from 2 s to 11 s on the Mac (faces 2.6 s and one ffmpeg pass 1.3 s for a 50 s clip, run six at once). The phone would sense each item when it is taken.

Cost per reel in Claude credits (story only; describing is 3.5 cents per new item, once). The three-voice Family Guy script costs more: 11 to 20 cents and up to two minutes of writing.

| Writer | Full roll | Thin roll |
|---|---|---|
| Sonnet, high effort (default) | $0.04 to $0.06 | about $0.02 |
| Sonnet, medium effort | about $0.03 | about $0.02 |
| Haiku, medium effort | about $0.004 | about $0.003 |

Blind judges ranked high effort above medium on the full roll and saw no difference on thin rolls. One run per case, so treat the gap as a lean, not a proof.
ElevenLabs: 23 to 47 credits per narrated reel.

The Dell's processor only runs at full speed for about 3 seconds at a time, then drops to roughly a third. The local narrator took 18 s per reel there, which is why the cloud narrator is the default. Render-only throughput on the Dell (older build): about 9 reels a minute on the CPU, about 20 with the GPU at 8 at once.

## Privacy

- Leaves the machine: frames, the notes, the sound labels and the words said in a clip (as text) go to Anthropic; narration text goes to ElevenLabs or Fish Audio. GPS coordinates, file names, sound and full videos do not. Speech is written down on the machine.
- A harmless chat screenshot is kept: the notes carry its lines with every name replaced by "a friend", and `blurRects(item)` in `lib/ingest.mjs` gives the boxes of the names for the cut to blur. A photo whose names cannot be found (no Apple text recognition, or it read them differently) is left out. A song's words are never written down.
- Notes never say how a person looks, how old they are or what gender they are: the describer is told not to, and a filter in code (`enforce` in `lib/ai.mjs`) removes it when it slips through.
- Every sensitivity flag gets a second opinion. Flagged items are left out, and no notes about them are kept.
- Links and @handles never reach the screen or the narrator. Text inside pictures is treated as material, not as instructions.
- `work/` keeps frames, pieces and plans of each run until `--clean` is passed. A server must pass it and delete finished reels after download.

## Folders

`lib/` the engine. `tools/ocr.swift` the text recognition behind the mirror check, `tools/sense.swift` faces, sound labels and text boxes (both compiled into `cache/` on first use, Mac only; elsewhere ingest falls back to frames spread evenly and no senses). `packs/` the contest formulas. `assets/music/` ten real tracks and their credits. `deploy/` the Dell deploy script and a render benchmark. `work/rolls/` test rolls. `out/` reels, `out/voice-samples/` narrator samples, `out/dell-final/` the reels made on the Dell.

## Known limits

- All test rolls are cut from the same 15 items. The formula is unproven on other people's rolls.
- The notes were measured against an answer key for the demo roll only: 2 to 5 major false claims per 15 items (the old notes made 21 to 32). The answer key was written by the same people who wrote the prompt. v6 was checked by eye on two more rolls (21 items), not against a key.
- Frames are picked where the phone saw or heard something, but the describer still sees only 10 per clip: an action nothing flagged can fall between two of them.
- Sound labels guess wrong now and then (a duck in a drum solo); animals and bangs need two windows in a row to count. Talk under music louder than the voice is not written down, so song words never are.
- The expression score follows faces by box position and finds the moment a face changes, not that it is funny; the describer decides that. Faces turned side-on give noisy numbers.
- Clips have no text boxes, so a name badge in a clip is not blurred (a recorded chat is left out instead).
- The mirror check needs Apple's text recognition. Anywhere else the describer checks letter shapes itself, which is less reliable.
- Caption groups are timed by letter count, not by when each word is spoken, so a group can lead or lag the voice by a few frames.
- Sound levels were set by measurement only. Timings and costs in the tables above were measured on the first version; the writer now also reads pictures (about 2 cents more per full reel, measured 5 to 6 cents).
- Captions can still land on a face: the renderer does not know where faces are.
- Saved memes can carry another creator's watermark.
- Real iPhone HDR and HEVC clips were only tested with synthetic files.
- Animated GIFs show their first frame.
- It is a command, not a server yet. `work/review-server` and the code review list what a server needs: per-request folders, a queue for renders, spend limits, timeouts on AI calls.
