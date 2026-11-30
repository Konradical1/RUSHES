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
| ingest | phone | reads dates and places, grabs small frames (up to 12 per clip). GPS becomes a vague label and is dropped |
| describe | server, Claude Haiku 5.5 | writes notes on each item once, including what happens at which second of a clip. Cached per file in `cache/desc` |
| story | server, Claude Sonnet 5.5 | fills an edit plan from the notes and a style outline. The plan is repaired, checked against the rules, and rewritten once if it breaks them |
| voice | server, ElevenLabs or Fish Audio | speaks the narration. Nature and story use ElevenLabs; the four meme styles (quandale, familyguy, tiktokvoice, roast) use Fish Audio voices. Falls back to a free local voice if the cloud voice fails or its key is missing |
| cut | phone | trims only the chosen seconds, at most 1080 wide. This is what the phone would upload (7 to 15 MB) |
| render | server | one ffmpeg run: layout, slow zoom on stills, text, music, sound mix |

The AI never edits video. It describes, then fills in a plan; code does the cutting.

## The formulas

`lib/styles.mjs` holds everything the writer is told, in plain language: shared rules (`WRITER`) and one outline per style. Edit it like notes to a human writer. The writer sees one picture of each item plus the notes on it.

The rule of the second version: say plainly what happened, to "you", with times like "1 am". No wordplay, no callbacks, no formats. The footage and the music are the funny part.

| Style | What it is | Music |
|---|---|---|
| `recap` | captions only: "you had coffee", "at 1 am you did this" | Monkeys Spinning Monkeys |
| `nature` | elderly British narrator says what people are doing | Grieg, Morning Mood (real orchestra) |
| `story` | a young voice tells you your week back, with the words on screen | Fluffing a Duck |
| `oneline` | clips cut to the beat, one caption on the last clip | Sneaky Snitch |

`look` holds the numbers for text, timing and sound; `voice` picks the narrator.

The first version (`packs/`) won a blind contest between four joke formulas and still came out quirky and hard to follow on real viewing. It is kept for reference only.

## Music

`assets/music/` holds real recordings with their licences in `CREDITS.md`: three Kevin MacLeod tracks (CC BY 4.0, a credit line is required wherever a reel is posted) and a public-domain orchestra recording. `beds.json` gives each style its track, tempo and first beat. Caption styles cut on the beat.

`--music song.mp3` cuts a reel to any song on your own machine (tempo found by `lib/beat.mjs`, or set `--bpm`). Chart songs and TikTok sounds cannot be baked into an exported video without a licence, so that flag is for testing at home; the plan for the app is to cut to a trending sound and have the user attach it inside TikTok or Instagram when posting.

## Settings

`.env` (never committed): `ANTHROPIC_API_KEY`, `ELEVENLABS_API_KEY` for the cloud narrator, and `FISH_API_KEY` for the meme-style voices.

Two local folders are never committed: `assets/sfx-local/` (sound effects and `sfx.json`, which says when each may be used) and `assets/characters-local/` (one transparent PNG per speaker, e.g. `peter.png`, shown while that speaker talks).

Every spoken line is brought to the same level before mixing, and every finished reel leaves at -14 LUFS.

| Setting | Meaning |
|---|---|
| `--style recap\|oneline\|nature\|story\|quandale\|familyguy\|tiktokvoice\|roast` | which style (default `recap`) |
| `--caps pill`, `--no-riser` | dark text on a white plate instead of outlined captions; leave out the rising sound before the payoff |
| `--music file`, `--bpm n` | cut to your own song instead of the style's track |
| `--sub <id>` | force a variant instead of letting the writer choose |
| `--avoid id,id` | variants this person had recently |
| `--used "title\|word\|line"` | titles, planted words and closing lines of this person's earlier reels, so they are not repeated |
| `--model sonnet\|haiku\|opus`, `--effort low\|medium\|high` | the writer. Default is Sonnet at high effort |
| `--fresh` | ignore cached notes |
| `--clean` | delete the work folder afterwards (a server should pass this) |
| `RUSHES_VENC=h264_nvenc` | GPU encoding on the Dell (the Mac uses its own hardware encoder by default) |
| `RUSHES_TTS=kokoro` | force the free local narrator |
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
- Describing 15 new items takes 4 to 6 s and costs under a cent.

Cost per reel in Claude credits (story; describing is under a cent per 15 items, once):

| Writer | Full roll | Thin roll |
|---|---|---|
| Sonnet, high effort (default) | $0.04 to $0.06 | about $0.02 |
| Sonnet, medium effort | about $0.03 | about $0.02 |
| Haiku, medium effort | about $0.004 | about $0.003 |

Blind judges ranked high effort above medium on the full roll and saw no difference on thin rolls. One run per case, so treat the gap as a lean, not a proof.
ElevenLabs: 23 to 47 credits per narrated reel.

The Dell's processor only runs at full speed for about 3 seconds at a time, then drops to roughly a third. The local narrator took 18 s per reel there, which is why the cloud narrator is the default. Render-only throughput on the Dell (older build): about 9 reels a minute on the CPU, about 20 with the GPU at 8 at once.

## Privacy

- Leaves the machine: small frames and the notes go to Anthropic; narration text goes to ElevenLabs. GPS coordinates, file names and full videos do not.
- Every sensitivity flag from the fast model gets a second opinion from the stronger one. Flagged items are left out, and no notes about them are kept.
- Links and @handles never reach the screen or the narrator. Text inside pictures is treated as material, not as instructions.
- `work/` keeps frames, pieces and plans of each run until `--clean` is passed. A server must pass it and delete finished reels after download.

## Folders

`lib/` the engine. `packs/` the contest formulas. `assets/music/` four real tracks and their credits. `deploy/` the Dell deploy script and a render benchmark. `work/rolls/` test rolls. `out/` reels, `out/voice-samples/` narrator samples, `out/dell-final/` the reels made on the Dell.

## Known limits

- All test rolls are cut from the same 15 items. The formula is unproven on other people's rolls.
- Sound levels were set by measurement only. Timings and costs in the tables above were measured on the first version; the writer now also reads pictures (about 2 cents more per full reel, measured 5 to 6 cents).
- Captions can still land on a face: the renderer does not know where faces are.
- Saved memes can carry another creator's watermark.
- Real iPhone HDR and HEVC clips were only tested with synthetic files.
- Animated GIFs show their first frame.
- It is a command, not a server yet. `work/review-server` and the code review list what a server needs: per-request folders, a queue for renders, spend limits, timeouts on AI calls.
