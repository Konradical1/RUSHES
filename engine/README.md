# RUSHES engine

One command turns a folder of photos and clips into a finished vertical reel (1080x1920, 12 to 40 seconds, as long as its reading needs).

```bash
cd ~/Desktop/RUSHES/engine
node rushes.mjs make ~/Downloads/CameraRollDemo --style recap      # or any genre in lib/genres/: oneline, nature, story, quandale, familyguy, tiktokvoice, roast, fight, mission, timecards, reality, truecrime
node rushes.mjs make ~/Downloads/CameraRollDemo --style oneline --music ~/Music/song.mp3
node rushes.mjs make ~/Downloads/CameraRollDemo --style reality --owner Sam              # whose roll it is: "Previously on Sam's week"
node rushes.mjs make ~/Downloads/CameraRollDemo --style reality --plan out/CameraRollDemo-reality-previously.plan.json   # render a saved plan again: no story call, free
node rushes.mjs cast ~/Downloads/CameraRollDemo                                       # one face picture per person found, and a cast.json to type first names into
node rushes.mjs make ~/Downloads/CameraRollDemo --style reality --owner Sam --cast work/CameraRollDemo-cast/cast/cast.json
```

The reel lands in `out/` next to a `.json` report with the script, per-stage timings and the cost, and a `.plan.json` with the plan. The report's `usd` is everything the reel paid for, Claude and the voice (`voice_usd` alone); `narrator` says which voice spoke it.
`node rushes.mjs plan <folder> --style ...` stops after the story and prints the plan. `node test.mjs` is the offline self-check.

Working on how a genre looks costs nothing: make one reel, then edit its `.plan.json` (or the genre file) and render it again with `--plan`. The story is not written again, the notes come from `cache/desc` and every spoken line from `cache/tts`.

## What happens

| Stage | Where it runs in the real app | What it does |
|---|---|---|
| ingest | phone | reads dates, places and which lens was used, and senses each clip by itself (`tools/sense.swift`, Apple Vision and SoundAnalysis): faces and how they change six times a second, sound labels (speech, shouting, laughter, music, animals, bangs), loudness and sudden moves, and what is said (whisper.cpp, on the machine). Then it grabs at most 10 frames a clip where something happens and un-mirrors selfie footage so signs read the right way round. The three most detailed frames of a clip, at least a second apart, go to the describer at 1024 px so text can be read; the others go at 512 px, enough to show what happens (a third less to pay for a clip). A photo is 1024 px, one with text in it 1568 px. GPS becomes a vague label and is dropped. A repeat is left out before any AI sees it (`duplicate of <the one kept>` in `skipped`): the same file twice, or camera photos taken within 10 seconds of each other that look the same (a 64-bit difference hash, at most 4 bits apart); the first is kept |
| describe | server, Claude Sonnet 5.5 | first, on a roll of more than 12 items, ranks every item in one cheap call (small pictures, about a cent) and keeps the best 10: the rest are listed in `skipped` as outranked and never studied, since a reel shows about six items (`RUSHES_PICK_MODEL`; an item whose notes are already there is always kept, so a reel made again studies nothing). Then writes notes on each kept item once (`cache/desc`, or the folder in `RUSHES_NOTES`), told what the phone heard and saw: what it is of, what happens at which second, the moments a face is the event (`faces`, with a funny score), who is filming, what kind of place it is and whether that is certain, what a chat says (names taken out) and what cannot be told. Code adds what was said word for word (`heard`) and the sound labels (`sounds`). Cached per file in `cache/desc` |
| story | server, Claude Sonnet 5.5 | fills an edit plan from the notes and a style outline: one story told with a few items (see How a reel is written). The writer is given what was heard, the face moments, the sound labels and a chat's lines: a chat that doubts something another item shows becomes the set-up, and the payoff prefers a funny face or a laugh. The plan is repaired, checked against the rules (a line that quotes words nobody said or wrote is a break), and rewritten once if it breaks them |
| voice | server, ElevenLabs or Fish Audio | speaks the narration. Nature and story use ElevenLabs; every other voiced style has its own Fish Audio voice (Family Guy three). Falls back to a free local voice if the cloud voice fails or its key is missing |
| cut | phone | trims only the chosen seconds, at most 1080 wide. A clip's start moves to the funny face or laugh within two seconds of where the writer asked, and a frozen beat stops on the middle of that face. A chat is never cut or uploaded: the reel draws its lines (names already out) as our own message thread. Names in any other photo are blurred here, and a raised middle finger is pixelated here, so neither is in what the phone uploads. This is what the phone would upload (7 to 15 MB) |
| render | server | one ffmpeg run: layout, slow zoom on stills, shot effects (a punch zooms on the face) and the genre's grade, drawn cards, the genre's dress layers, animated captions and speaker pictures (both moved off faces), music, sound mix |

The AI never edits video. It describes, then fills in a plan; code does the cutting.

## Funny score, filters, songs, the censor gag and the cast list (notes v7)

Code finishes the notes for the whole roll after describe (`lib/score.mjs`), in memory: the cached notes keep what the describer wrote.

- **Funny score.** The describer scores five things 0 to 3 against anchors in the prompt (`funny: { face, action, staged, text, sound }`, plus `funny_why` in five words). Code adds what the phone measured for free: how hard a face changed (expression peak), laughter (+1) or shouting (+0.5) in the sound labels, a sudden jump in loudness (+0.5) and a face filter (+1). The items are then ranked within the roll: the top one gets 10, nothing else more than 8, the rest spread over 1 to 8 by raw score and place, so even a dull roll has a clear order. `interest` (1 to 5) is half the score, so everything that sorted by it still works. The writer sees each item's score and reason: the payoff is one of the two highest, and on a full roll the lowest go first.
- **Face filters.** `filter: true` when an app filter or lens is on someone's face. The words may say a filter is on and what the person does with it, never what it does to the face.
- **Songs in a clip.** `clip_music`: `live` (made or played in the scene: an instrument, singing, a speaker in the room; kept), `soundtrack` (laid over a saved post by an app; that clip is muted, since the song cannot be exported and fights the reel's music) or `none`. A clip is muted only when the describer saw the signs (a song sticker, nothing in the frames making music), the file was saved rather than recorded by this phone's camera, and the sound labels hear music over at least 60% of it (or there are no labels). Unsure is `live`. The report lists `muted_music` with why.
- **The censor gag.** The describer lists a raised middle finger in `censor: [{ t0, t1, what: 'hand gesture' }]` (only that: any other rude or sexual gesture, or one made with the mouth or tongue, is sensitive and left out). `tools/sense.swift hands` finds the hands (Apple Vision hand pose, up to 12) in the photo or in every frame of the clip's 6 fps copy, and one of them must have the middle finger up: its tip at least 1.25 times as far from the wrist as the index and ring tips (the one gesture photo measured 1.57, about 1,000 other hands on the two test rolls 1.11 at most). None, or no Apple Vision: the item is left out as before, so whatever else the describer filed there is left out too. The cut pixelates it on the piece the phone uploads (a coarse mosaic about eight blocks across, grown by 60% of the hand's size each side): on a photo every hand found, on a clip the raised finger, followed through the piece and on for the whole piece. A piece in the flagged seconds where no raised finger was found, or a clip that could not be cut and is shown as a still, is pixelated whole. The reel plays a bleep as the gesture comes up in the shot, never after it ends; when the line over the shot already bleeps, it is skipped. Names said in a clip (`heard_names`) become `[bleep]` in `heard`, and the clip's own sound is muted over that line with a bleep at the clip's level; the writer may quote it, or write `[bleep]` for a word, which the narrator speaks as a bleep and the caption shows as a black bar. In a plan's lines a name is matched as a name: with a capital letter, a handle exactly as written, or anywhere in an all-lowercase caption (so "they will" is never bleeped for a Will, and a handle is not cut into words); in a clip's own words it is matched in any case, since a transcript's capitals say nothing about names. Notes with no names analysis for this transcript take every capitalised word but an everyday one for a name, only to bleep and mute the clip's own words: the guess never checks the narrator's lines. A name nobody tagged that still reaches a line after the rewrite is bleeped by code (`names_bleeped_after_story` in the report), and taken out of a chat's lines ("a friend") before they are drawn.
- **The cast list.** `node rushes.mjs cast <folder>` finds faces (big enough, two views per clip), describes each one on the Mac with the SFace face recogniser (Core ML in `tools/sense.swift sface`: the face turned and scaled so its eyes, nose and mouth corners sit where the model expects them, 112 px, 128 numbers; without the model, Apple Vision's generic feature print on a level, tight crop, and `cast` and the report say so), groups them into people `p1`, `p2`… (two faces seen at the same moment are never one person) and writes `cast/p1.jpg`… plus a `cast.json` to fill in (`{ "p1": "Sam", "p2": "" }`) and an `anchors.json` that says which face each number is: the file's fingerprint and the face's number in it, so a person keeps their number however the roll changes (checked: with the earliest file removed, every id stayed on its own group on both test rolls). Faces in a picture are numbered left to right: Vision lists them in a different order from run to run, which could swap the face numbers of a group photo and the tracks of a clip with two faces in it, so an `anchors.json` written before 2026-12-01 may point at the other face in such a picture (run `cast` again and check the pictures). Running `cast` again keeps the numbers and the typed names, adds new people blank and replaces the pictures. `--cast` refuses to run without `anchors.json` beside the cast file, and a name counts only for an id it lists. With `--cast cast.json`, each item carries its people, the writer is told who is in which item and calls a tagged person by first name in lines about their items (everyone else stays "someone"), and when the owner tags themselves the writer knows whose roll it is. A name nobody tagged, or a tagged name over a shot that person is not in, is a hard break: the writer is asked to fix it, and if it survives, code makes the first `[bleep]` and the second "someone" (also on a saved `--plan`, and for the owner's name outside "Sam's week"). The prints never leave `castRoll` in `lib/cast.mjs`: not in the notes, the report or `cache/desc`, and the face pictures stay in the work folder.

Measured on two real rolls (6 and 15 items, 2026-12-01): scores spread from 1 to 10 on both and the tops looked right by eye, filters were marked on four items, two saved posts with a song laid over them were muted while the clips of someone playing an instrument kept their sound (measured in the reel: about 12 dB under the source, the style's clip level, against digital silence for the muted ones), and the one gesture item was pixelated with the bleep at its cut. The cast list (2026-12-01, the same two rolls, every face crop checked by eye and labelled by letter, no names): with Apple's generic feature print the same person came out 0.10 to 0.55 apart and different people as close as 0.15, so the join had to sit at 0.15 and split people. With SFace, faces that are sharp and unfiltered separate clearly: the same person 0.21 to 0.53 apart (0.64 for a half-hidden face that is most likely the same girl), different people 0.705 to 1.21. What does not separate is faces under a face-replacing lens (Snapchat-style: the model reads the lens): two faces with the same lens came out 0.515 apart, inside the same-person range (whether they are one person cannot be told by eye), and a lens face 0.61 from someone else. The join is 0.45, under that lens pair and over every same-person pair of two clear faces but one (0.532); a wrong name is worse than tagging one friend twice.

| | 6-item roll (2 people) | 15-item roll |
|---|---|---|
| faces found | 5 | 13 with the feature print, 15 with SFace (two blurry ones the old detector missed) |
| feature print at 0.15 | 3 groups (one person split in two) | 13 groups: the 5 people known by eye in 8 groups, 4 lens faces and 1 blurry face alone |
| SFace at 0.45 | 2 groups | 13 groups: the 5 people in 6 (one person's three photos now one group), a half-hidden face of one of them alone, 4 lens faces and 2 blurry faces alone |
| wrong merges | 0 | 0 |

Still failing: the one person split on the 15-item roll is looking down with hair over the eyes in both pictures (0.532); a face under a lens is not joined with its most likely unfiltered self (more than 0.8 apart); two motion-blurred faces get weak prints and stay alone; a far-away player on a court is under 48 px and not found. Averaging 1, 2, 3 or 4 frames per clip track changed no group (it stays at 2). At 0.6 the looking-down pair joins, but so do the two lens faces.

In the real app the cast list runs on the phone and is opt-in: the face prints and pictures never leave it, and only the first names the owner types reach the server, as tags on items.

## How a reel is written (writer v4, 2026-12-01)

The writer reads `WRITER` and one genre outline as its instructions, then the brief: the variant, this reel's limits, the facts and the notes on each item, with one small picture of each. Writer v3 asked for nearly every item and a joke on each, so a reel changed subject every two seconds and read as AI slop. v4 finds one story before it writes a line:

1. the payoff: the one clip a friend in it would send to the group chat (one of the two funniest);
2. the premise: the story a friend would retell, one sentence of at most 16 words (what came first, "but" or "so", the payoff), never a list of what is in the roll and never shown;
3. the spine: the items that tell it, with the hook and the payoff among them: 2 to 4 on a full roll, 3 at most on a short one, 1 or 2 on a roll of three items or fewer;
4. the rest is left out, or flashes by in one wordless montage beat.

Each beat has a `role` (hook, setup, turn, montage, payoff) and a `link` to the beat before (`but`, `therefore`, or `""`). The link is a note the writer fills while it plans, nothing checks it: the but/so that holds a reel together is in the premise. The brief gives the beat range, the spine size and a word budget per roll size (`words` in the genre file), never a number of shots. Lines are plain connected sentences with two jokes at most; the set-up carries a word that the payoff picks up and breaks. A day or an hour is said in two lines at most; elsewhere a line gives the gap from the beat before ("eleven hours later"). The payoff clip shows only in the hook (5 s or more before the payoff starts), the beat right before the payoff and the payoff. An outline is about 300 words (241 to 322 for the six tested: nature, quandale, mission, reality, true crime, Family Guy), with at most two lines the writer must say as written and at most two examples, from made-up rolls, after "From other rolls, never reuse:". `WRITER` is about 1,330 words; the banned patterns are not listed in it, because lint sends them back and a list primes them.

`repair()` makes any plan safe: unknown items out, lengths capped, and a plan with too many beats loses its montage first, then a beat off the spine. The payoff may start up to 3 s before its moment, so its line plays over the wind-up. `lint()` then checks it, and the writer rewrites once if anything breaks (once only: the rewrite is kept when it is at least as clean; a premise that is only too long sets off no rewrite, since it is never shown). Besides truth, kindness, names and times it checks, as code, with what to do instead in each message:

| Check | Sends back |
|---|---|
| story | a premise over 18 words (16 asked, two of slack), or one that breaks a line rule (a list, "his"); more spine items than the brief allows; a beat with words over an item off the spine; more than one montage, a montage with words, first or last; the payoff clip anywhere but the hook, the beat before the payoff and the payoff; the beats between out of time order; more than two lines that say a day or an hour |
| slop | a simile ("would like" is not one), a list of three (two commas, after a time stamp, an opening name and the commas round a roast's chained "-ass" words are taken out), three sentences in one line (a "..." pause is not a full stop), a "not this, it is that" contrast, a pair of "No X." sentences, a dash mid-line and a thing given a human job (both fine in a cartoon argument, and a ceremony the notes name is a ceremony), a stock line ("bold choice", "seen worse"), anything someone wears, and "nobody" or "everyone" more than once a reel |
| words | the reel's budget and the line cap; quoted words count toward neither |
| silence | a voiced beat with no line, unless it is the montage, a card or a chat |

Quoted words are never checked for slop: they are someone's own. The report carries `premise`, `spine`, `rule_breaks_first` (the first draft's), `rule_breaks_left` and `rewrite_dropped_with` (what a rewrite that was not kept broke). A plan saved before v4 has no spine, roles or links: it renders with `--plan` as before, and the story checks skip it.

Measured 2026-12-01 on the saved v3 plans (66): stock lines fired 79 times (the true crime template lines, "Nobody knows why."), the new word budgets 42, fragments 29, a copied example 4 (it was 25 before time stamps stopped counting as examples), a thing given a human job 3 (17 before Family Guy's theories were let through). Simile, list of three and mid-line dash never fired. Eight v4 runs on the two test rolls (reality, true crime and Family Guy on one, nature on the other) cost 46 cents in all. Six came out clean, four of them on the first draft. The other two found a check that was wrong (a chat card's time was held against the clip after it) and a budget that bought three long lines instead of four short ones; both are fixed.

After an editor's read of the v4 scripts (2026-12-02) the checks changed: three sentences in a line replaced the fragment count, which sent back plain speech; a "not this, it is that" contrast replaced the negation count; lists need two commas; "No X." counts only as a pair; clothes are checked in every style; the premise, the payoff clip's places, time order and clock lines are new; the empty-link check is gone. On the 75 saved plans: stock lines 90, budgets 39, three-sentence lines 33, time order 13, clock lines 7, clothes 4, payoff clip out of place 3. Three runs on the two test rolls (Family Guy and true crime on one, mission on the other) cost 25 cents: Family Guy came out clean after its rewrite, with one theory through the whole story; true crime and mission kept two breaks each (a wrong gap and a long premise; a long premise and too few beats).

## The formulas

Each style (genre) is one file, `lib/genres/<id>.mjs`, holding its outline for the writer in plain language and its look, voice and music. `lib/styles.mjs` holds the rules every style shares (`WRITER`) and the one list of genres; `lib/looks.mjs` the caption and timing looks they share. Edit an outline like notes to a human writer. The writer sees one picture of each item plus the notes on it.

Every style opens cold on the wind-up to one payoff clip and ends on that clip. Lines say plainly what the notes show, with times like "1 am". Nobody in a picture, and nobody holding the camera, is ever called "you": the writer does not know whose phone it is. Mission's contact is the one exception (`you: true`): he talks to the player on the phone.

| Style | What it is | Voice | Music |
|---|---|---|---|
| `recap` | music, the clips' own sound and a few captions | none | one of five per roll: pop-punk, funk, electro, synth-pop, disco (HoliznaCC0, Broke For Free, Loyalty Freak Music) |
| `oneline` | clips cut to the beat, one header and one caption | none | one of five dry grooves per roll (bass-and-drums funk, boom-bap, jazzy and minimal beats) |
| `nature` | says what people are doing, on a film print with letterbox bars, a made-up Latin species card, a corner channel mark and subtitles. The example to copy when dressing a genre | ElevenLabs "George", an elderly British narrator | one of six orchestral recordings per roll (Musopen Symphony: Grieg, Borodin, Smetana, Mendelssohn twice, Brahms) |
| `story` | a friend tells the story of the roll, with the words on screen | ElevenLabs "Liam", a young voice | one of five acoustic or lo-fi tracks per roll (Josh Woodward, Scott Buckley, HoliznaCC0) |
| `quandale` | absurd charges read out over a booking photo wall: each charge stamped over its shot, a counter, police lights, a WANTED poster and an AT LARGE stamp on the payoff, buried in stamps, shutters and a siren | Fish Audio, a deep announcer | one of five per roll: phonk, dark trap, a straight-faced Sousa march (US Marine Band), low |
| `familyguy` | three cartoon speakers of our own drawing (mouths flap while they talk) tell the roll as one story and fight over it, cut each other off, swear, take one cutaway with its own wipe and sound, until the payoff shuts them up. Variants `wrong`, `rush`; its own rule check | Fish Audio, three cartoon voices | one of four swing tracks per roll, low |
| `tiktokvoice` | one sentence a beat, the normal version of a picture and then the one true detail that makes it not normal, with an effect on that word. Variants `why`, `how` | Fish Audio, the flat text-to-speech voice | one of five light lo-fi loops per roll, low |
| `roast` | a fast voice roasting whoever is on screen, to their face | Fish Audio, a fast roaster | one of five funk or soul grooves per roll, far under the voice |
| `fight` | one bout on a TV fight-night broadcast, called by a ring announcer: the red-corner strap on the walkout, a corners card naming the two sides, the doubting chat as the pre-fight talk, a round band only on a spoken round call, the result band on the freeze; no health bars or counters. A roll with no second round gets the one-round exhibition (`exhibition`) | Fish Audio, an arcade announcer's voice reading as a ring announcer | one of six per roll (Silverman Sound, Holst, Scott Buckley, Audionautix) |
| `mission` | a contact rings with a job someone in the roll set (a chat that doubts it, a dare said out loud): the mission's name, his call on a game phone, each step's order in the subtitle line, then "mission passed!" with the real time it took, or wasted or busted. A roll where nobody asked for anything gets free roam (`roam`: no job, no end screen) | Fish Audio "Frank", an older contact through a phone's band | one of six funk and hip-hop beats per roll |
| `timecards` | an old French cartoon narrator watches one small effort over hours or days, cut into chapters by painted time cards that state the real gap, read aloud, cut in on a steel-guitar sting and held still over a slow painted ground. A roll with no thread gets one scene (`scene`) | Fish Audio, a pompous French cartoon narrator | one of four 78 rpm records from 1914 and 1915 |
| `reality` | an upbeat "previously on" of a show of our own: the title over the blurred cold open, one or two recap scenes with their day and hour in the corner (or one pink role strap), a doubting text as a notification the narrator reads out, "But then..." cut off by the sting and the title, then the payoff clean. A roll with nothing to turn on gets one scene (`tonight`) | Fish Audio "Energetic Male", a bright promo voice | one of six indie and rock instrumentals per roll (Josh Woodward, Audionautix) |
| `truecrime` | a calm documentary narrator treats one harmless thing as a case: an archival grade before the payoff and colour on it, a typed super with each piece of evidence's real day and minute, one CASE FILE title card on black, the chat as plain bubbles, subtitles on a flat plate, 0.4 s of black before the payoff. A roll where nothing is doubted gets the plain record (`record`) | Fish Audio "documentary", a calm, serious narrator | one of six slow, tense tracks per roll (Lee Rosevere, Scott Buckley) |

Without a Fish Audio key each Fish style is spoken by a free local stand-in (Kokoro), and so are nature and story without an ElevenLabs key. With `--safe-voices` the five newest (fight, mission, timecards, reality, truecrime) switch to a plain Fish voice; quandale, familyguy, tiktokvoice and roast have none yet and fall to the local voice.

Captions come up one to three words at a time, never more than one line, and each group pops in over six frames with motion blur drawn in (`lib/text.mjs`). A speaker's picture slides in from its side the same way and leaves when they stop. A spoken line that ends on a dash is an interruption: its last syllable is chopped and the next voice starts on that frame.

`look` holds the numbers for text, timing, sound and picture; `voice` picks the narrator.

Nothing sits still for long: a shot that is not the payoff and lasts more than `look.still` seconds (default 3.2) gets hard punch-ins spread through it, and three silent beats of the same length in a row are evened out.

## Genre files

A genre is one file, `lib/genres/<id>.mjs`, whose default export is the style object, plus its id in the `GENRES` list in `lib/styles.mjs`. Several people can work on several genres at once without touching the same file. What a genre file may hold, besides the fields the old styles have (`name`, `outline`, `subs`, `target`, `beats`, `words` (the most narration words per roll size: `{ thin, short, full }`), `lineMax`, `voice`, `cast`, `bed`, `captions`, `sfx`, `you`, `swears`, `look`):

| Field | What it does |
|---|---|
| `effects: ['punch', 'freeze', 'shake', 'flash', 'slowmo']` | shot effects the writer may ask for, per beat, as `effects: [{ kind, at }]` (`at` = seconds after the beat starts, or -1: punch and freeze on the line's last word, the rest on the cut). `effectsMax` (default 6) caps a reel. Say in the outline when to use them |
| `cards: { kind: 'when to use it' }`, `cardMax` | beats with no footage: `card: { kind, text }`, `shots: []`, an optional spoken line, `sfx` and `hold`. Never the first beat |
| `drawCard(card, ctx)` | draws a card: returns a 1080 x 1920 canvas. `ctx` is `{ W, H, dur, b, owner, plan }`. Without it a card is white poster type on black |
| `dress(ctx)` | returns the layers drawn over the footage (below) |
| `fits(usable)` | says whether the genre's framing maps onto this roll: returns `{ ok, why, sub }`. When `ok` is false the variant it names in `sub` (its plainest fallback) is written instead, unless `--sub` asks for one. The answer is printed and saved as `fits` in the report. Mark that variant `fallback: true` in `subs`: the day's rotation never picks it (only `fits().sub` or `--sub` does), and the writer gets it as one moment told well (2 to 4 beats, a spine of 1 or 2, no clip in more than two beats, no count of clips to fill). The full framing needs a thread: `threadOf(usable)` in `lib/looks.mjs` finds a chat, or words said aloud that ask, dare, doubt or claim, with a clip after it (truecrime, reality, mission, timecards) |
| `sounds: { name: { synth, secs, vol, when } }` or `{ file, vol, when }` | the genre's own sound effects. `synth` is an ffmpeg lavfi recipe; the file is made on first use into `assets/genres/<id>/<name>-<recipe hash>.wav` (again whenever the recipe changes) and kept out of git. `file` names a recording in `assets/sfx/<id>/` instead, committed with its `CREDITS.md` (fight: crowd roar, crowd murmur, applause; truecrime: camera shutter, three typewriters, tape recorder open and close; timecards: two steel-guitar stings, the last bars of two of its own records). Recordings are peak-normalised to -3 dBTP and play whole, so `vol` sets their level. A layer's `sound` fires one by name, and ducks under the narrator as the music does. The report's `sound_credits` holds the credit line of every CC BY recording the reel played (from its `CREDITS.md`). Only a sound with `when` (when it fits) is also offered to the writer's `sfx` and to the `overload` rotation; leave it out for a sound only the dressing plays |
| `lint(plan, { owner, usable })` | the genre's own rule check: returns a list of problems, run with the engine's, so a plan that breaks one is rewritten once like any other |
| `label: 'what it is and when'` | a short on-screen label the writer gives some beats (`beat.label`, at most six words, `""` on the rest), checked by the rule check like a spoken line. The genre's `dress` draws it from `s.beat.label`; nature's species names are one |
| `owner: true` | with `--owner Sam`, the writer may say "Sam's week", "Sam's camera roll", "Sam's life", never the name for a person in a picture unless the cast list tags them there (the rule check catches it) |
| `look.grade` | the picture of every shot (not cards): `{ saturation, contrast, brightness, gamma, vignette: true or an angle, bars: pixels of letterbox top and bottom, filter: any extra ffmpeg filter, blur: true }`. `blur: true` gives the footage a card's ground (below): reality's cold open under the title |
| `look.cardUnder` | a card sits over the footage of the shot before it (after it, for the first), slowed, blurred, darkened to 45 % and its colour taken down as far. On by default; `null` opts out (timecards). A `drawCard` that leaves its canvas see-through shows it; true crime's case file stays opaque black |
| `look.freeze`, `look.punch`, `look.still` | `{ hold: 0.8, grey: true }`, `{ zoom: 0.25 }`, and the 3.2 s still limit. Every freeze is kept 3 frames before its clip's end by the timeline |
| `look.face` | speaker pictures: `{ height: 440, feet: 300 }`; any height works, pictures sit under the captions |
| `look.chat` | how a chat is drawn (`chatCard` and `chatThread` in `lib/dress.mjs`): any of `{ bg: [top, bottom], bubble, color, label, font, weight, size, caption: 'MESSAGE RECOVERED', captionStyle }`. Every item with `said_in_chat` is shown as this thread, never as the screenshot. `chatThread` draws the caption, "a friend" in the chat's own face and the bubbles as one block, centred in the safe area above the captions' band, the bubbles left-aligned to each other; the first bubble lands on the cut. `chatCard` is only the flat ground |

Example lines in an outline go in quotes inside brackets (`("Tensions rise.")`) or in a paragraph that says "never reuse": the rule check sends back a plan that says one of them word for word (all of a short one, seven words in a row of a long one), because every roll would get the same line. Words the writer must say as written (a catchphrase, a template such as `"Previously, on <Name>'s week..."`) go after a colon, outside brackets. Terms ("one of them", "two hours later"), a time stamp ("Monday, 10 pm.") and anything the roll's own notes say never count as a copy.

`dress(ctx)` gets the finished timeline: `{ W, H, total, plan, owner, look, facts, shots, lines, captions }`. Each shot is `{ t0, dur, kind ('video' | 'photo' | 'card'; a chat is a card of kind `chat` with its `lines`), b (beat index), beat, item (id, kind, taken, desc and the rest), start, hook, payoff, faces, effects, card }`, each line `{ t0, t1, text, who, b }`, `facts` the roll's counts (`items`, `clips`, `groups`, `peopleFree`, `sameDay`). `faces` are the faces the phone found in the seconds that shot plays, as boxes on the screen in pixels `{ x, y, w, h, t }` (`t` the clip's second, grown upward to cover hair; `[]` when none, and always off a Mac). Pass them to `clearOf(y, h, s.faces, band)` from `lib/text.mjs` to move a layer off them. `s.item.desc` has the notes: `heard`, `sounds`, `faces` (moments, with `funny`), `said_in_chat`. It returns a list of layers (it may be async):

```js
{ t0, t1, x, y,              // seconds on the reel, top-left corner on the 1080 x 1920 frame
  image,                     // a canvas, with enter: any of ENTRANCES (below), 'cut' by default; from, dist, scale tune it
  frames,                    // or a list of same-size canvases that play once from t0 (loop: true repeats them); the last holds
  over: false,               // true: above the captions
  exit: 'rise',              // optional: any of ENTRANCES played out with IN, or 'cut'; by default a 4-frame fade (none on a cut)
  sound: 'name',             // optional effect, fired on the entrance's contact frame (soundAt: n for your own frames)
  group, name, blur }        // optional: parts of one graphic (stagger), a name for the motion report, blur: false
```
A layer may instead be `tint('dim', { t0, t1 })`: a full-screen flash, dim, grey or vignette done by ffmpeg under every layer.

`lib/dress.mjs` has the pieces, on `@napi-rs/canvas` (fonts: `TikTok Sans` and `League Gothic`, and every other font file in `assets/fonts/` under its own family name, each with its `<Family>-OFL.txt`: `Courier Prime`, `IBM Plex Sans Condensed`, `Passion One`, `Jost` (one variable file: any weight from 100 to 900 draws), `Kaushan Script`, `Lilita One`, `Barlow Condensed`, `Londrina Solid` 900. Of a family with two files only the one registered last draws, whatever weight is asked (measured 2026-12-02 against each file alone): Courier Prime 400 (asked for 700 it draws the Regular made bold), IBM Plex Sans Condensed 600, Passion One 700, Barlow Condensed 600): `text(str, st)` (textCanvas options plus `color: [top, bottom]` for a gradient and `shear` for a lean; two or three lines break by meaning, at a comma or full stop when every line keeps 10 letters or more, never ending a line on a short word; `align: 'left'` lines them up on their left edge, `[bleep]` bars too), `shear(canvas, k)`, `panel({ w, h, color, radius, border, borderColor })`, `bar({ w, h, from, to, frames, color, low, back, border, skew })` (a draining health bar, `{ frames }`), `counter({ from, to, frames, st, format })` (18 frames by default), `typewriter(str, st, { cps })` (one line), `lowerThird({ title, sub, color, w })`, `stamp(str, { color, size, angle, rough })` (slams in), `plate(str, st, { fill, radius, tab, tabW })`, `inked(canvas, { seed, offset, dropout })`, `tint(kind, { t0, t1, amount })`, `stagger(parts, gap)`, `crowded(layers)`, `plainCard(card)`, and `createCanvas`, `loadImage`, `W`, `H`, `SAFE` (the area the apps leave clear: x 160-920, y 290-1250). The helpers that animate return `{ frames }` or `{ image, enter }`, so a layer is `{ ...stamp('CASE CLOSED'), x, y, t0, t1 }`.

### Motion and the kit

Every move uses four curves from `lib/text.mjs` (re-exported by `lib/dress.mjs`): `OUT` for anything arriving, `HIT` for slams and bands, `IN` for anything leaving, `MOVE` for something already on screen; `backOut(o)` and `spring()` for the rare overshoot (`SETTLE`, `SPRING`). Nothing is linear. `ENTRANCES` are `cut`, `fade`, `pop` (4 % over at most), `slam` (from 1.4 times its size), `slide` (from its edge or `dist` px, never past its place), `rise`, `drift`, `wipe`, `band`, `zoom`, `track` and `type`; each has its frames in and out (`inFrames(px)` for a slide) and a contact frame where its sound fires (slam 2, pop 2, rise 3, band 3). An exit is the same move run backwards with `IN` and ends on the layer's `t1`; a layer with none fades in 4 frames, except on a picture cut, at the reel's end, for a full-frame card, or while its own frames still play. Motion blur is drawn at a 180 degree shutter and averaged in floats; every distinct canvas is encoded once.

One thing moves at a time: `stagger(parts)` starts the parts of one graphic 2 frames apart as one entrance, and every render prints `motion: N entrances within 6 frames of an unrelated one` (it only reports). `tint(kind, { t0, t1 })` adds a flash (0.45, 0.2, 0.08 over three frames; at most 3 a reel, 1 s apart), `dim`, `grey` or `vignette`, eased in and out. `look.gradeOf(shot, tl)` grades one shot and may add `effects` (a `freeze` with `hold: Infinity` and a `grey` under an end screen); `look.cardGrain` (4) is the grain on drawn cards. `text()` takes `tracking`, `outline`, `outlineColor` and `drop: true`; `plate(str, st, { fill, tab })` pads words by the house rule; `stamp(str, { rough: true })` prints it by hand.

`node tools/motion-demo.mjs` renders every entrance and exit with its name, a staggered graphic, then the tints, to `out/motion-demo.mp4` (free, about 8 s).

The first version (`packs/`) won a blind contest between four joke formulas and still came out quirky and hard to follow on real viewing. It is kept for reference only.

## Pacing

Fast eyes, slow words: the picture may change every 2 to 4 s, the words come one stream at a time, and every text the story needs is up long enough to be read, with no other sentence spoken over it. `timeline()` in `lib/render.mjs` builds each beat to these rules and repairs what it can; `pace()` in `lib/pace.mjs` checks the finished reel, and the report says what is left. Nothing is fixed silently.

| constant | value | what |
|---|---|---|
| `ENTER`, `GLANCE`, `DWELL` (`lib/text.mjs`) | 0.2, 0.5, 0.3 s | a text lands, is found, and stays after its last word is read |
| `CPS`, `CPS_CAPS` | 15, 13 | characters read a second (capitals and display faces slower) |
| `GLANCE_MIN` | 1.2 s | the least any text is up |
| `SHOT_MIN`, `STILL_MIN` | 1.6, 1.2 s | a shot under a line or text; a silent photo (a music-led reel's plain photos may still flash by at 0.4) |
| `PRE_PAYOFF`, `POST_PAYOFF` | 0.5, 1.2 s | quiet before the payoff's line, and after its last word |
| `TALK_MAX` | 0.70 | the most of the reel the narrator talks (the karaoke and overload meme styles get 1) |
| `REEL` (`lib/pace.mjs`) | 12 to 40 s | a finished reel; there is no target in between |
| `GAP_MAX` | 0.9 s | the most air the talk repair puts between two lines |

`readTime(text, { caps, typed })` is 0.2 + 0.5 + characters / 15 (13 in capitals) + 0.3, never under 1.2 s; typed text counts from its last letter. `glanceable(text)`: 16 characters and 3 words at most. `reads(line, text)`: 75 % of the text's words are in the line (a number word counts as its digit), so the voice reads it to the viewer and it needs no time of its own.

A beat lasts the longest of its line with its breaths, the reading time of what it shows (a chat, a card's text, its label, its caption) and its picture's minimum (one shot per 1.6 s under a line; the rest are dropped). A silent beat keeps its `hold`, snapped to the music. A chat or card alone on screen stays its reading time and at most 1 s more; a voiced card stays up at least max(1.5 s, its reading time in capitals) from its cut, however fast the line reads it. A wordless montage keeps every picture, 1.2 s each. The voice waits for a chat, a silent card's text and a required label that are too long to glance at, unless the line reads them out.

A chat is a beat of its own: at most 2 bubbles and 80 characters ending on the last, or only the line the narrator quotes, each bubble landing once the one before it is read. Two beats in a row on the same chat wait for it once: the second carries on in the same chat shot (in a dress, such a beat has no shot of its own). An old plan with a chat among other shots is split (`ownBeats()`): the line stays with the part it reads (the chat when it quotes it, else the footage) and the other part is silent.

The payoff gets 0.5 s of quiet before its line and at least 1.2 s after its last word, its clip playing on. When the narrator talks for more than the share, the gaps between lines open up to 0.9 s rather than any word going. Over 40 s the montage goes first, then silent holds come down to their minimum, then the least funny middle beat (never the hook, the set-up, a chat, a card, the payoff or the beat before it). Under 12 s the payoff plays on as long as its clip lasts. Reading time and the payoff's pauses are never cut. A clip with music in it (`clip_music: 'live'` or a `music` sound label) as the payoff has the bed fade out under it over 1 s; as a hook with no narrator it plays at full level with the bed ducked to 0.3; anywhere else it plays at 0.1 under the bed.

Checks: before any voice, `planPace()` adds P1 to P7 to `lint()` (more middle beats than the roll carries, a long label the genre holds its line to (`look.labelRead`) under a line that says something else, more shots than the line has time for, a middle beat that is not a set-up, turn or montage, a beat before the payoff on the payoff's clip with no footage of its own before the payoff's start, and a payoff that replays the hook's footage of the same clip because it starts inside it or the clip is too short for both), so the writer gets one rewrite. After the dress, `pace(tl, look)` runs T1 to T10: text whole for less than its reading time (a text counts from its start, as `readTime`'s 0.2 s covers its entrance, until its exit starts: a layer's exit frames and a card's words that come in after its cut are not time to read it), a chat or card read while another line is spoken, a shot too short to take in, too much text at once (more than one text that is not glanceable, or more than three, while one of them is being read: a text the voice reads out counts as long as it is up, a text to read while it is being read, chrome never; every crowded moment is reported), the talk share, the payoff's pauses, more than 4 impacts in one second (what lands within 2 frames of something else is one), the length, a line of five words or more over `look.wpsMax` words a second (4.5; Fish says a shorter fragment at about 4.7 whatever its speed) and a card left up much longer than it takes to read. The report has `pace_breaks` (also printed), `talk_share` and `texts`: every text with when it came (`at`), how long it was up (`up`) and what it needed (`need`, seconds or `spoken`).

What a genre can use:

| want | write |
|---|---|
| a silent beat that holds | `hold: 3` on the beat |
| a silent card | `{ say: '', card: { kind: 'time', text: 'Two hours later' }, shots: [] }`: up its reading time in capitals, at least 1.5 s |
| black | a silent card whose `drawCard` paints black (there is no black gap of its own) |
| a montage | `role: 'montage'` on a silent beat of several shots (a silent beat of several pictures is one anyway) |
| a label the voice waits for, and the plan check holds the line to | `look.labelRead: 'required'` (mission: up half a second into the beat) |
| a label the plan check holds the line to and the voice never waits for | `look.labelRead: 'said'` (quandale stamps its charge as the line says it; nature leaves its species card off under a subtitle unless it is glanceable or said). Any other label gets no plan check: the genre times it or leaves it off (fight's result comes after the line) |
| HUD furniture (bars, counters, clocks, tags) | `read: 'chrome'` on the layer: no reading time, not an impact |
| a layer sized to its reading time | its reading time plus its exit's frames (a 4-frame fade unless it names its own, or none when it ends on a cut or at the reel's end, or fills the frame): T1 counts only the time it is whole, as nature's species card, reality's strap and mission's opening, day card and orders do |
| text the story needs | `read: 'required'` on the layer: no other line may be spoken while it is read |
| subtitles a sentence at a time | `sentences(line)` from `lib/text.mjs`: a closing quote or bracket stays with its stop, and a mark left after a stop ("?!") joins its sentence; it cuts at every stop, also after "Mr." or before a lowercase word |
| letters drawn one at a time without spaces | `Object.assign(canvas, { says: ['THE NEXT DAY'] })` (every canvas otherwise remembers what `fillText` drew on it, and passes it on when drawn onto another) |
| another talk share | `look.talkMax: 0.6` (1 for none) |
| a lower words-a-second cap | `look.wpsMax: 3` |
| a say on the sound | `mix(tl, plan) { tl.shots.at(-1).vol = 1; }` on the style: after the timeline, before the cut |
| a slower narrator | `voice: { speed: 0.9 }` reaches the local voice, and Fish when its own config sets no speed; ElevenLabs takes only its own `eleven: { speed }` (0.7 to 1.2), and `eleven: { voice_settings: { stability, style } }` goes to it with the speed and into the line's cache key |

`drawCard(card, ctx)` and `dress(ctx)` get the plan as the timeline cut it, so `ctx.plan.beats[s.b]` is a shot's own beat with chats split off. A style's `target` no longer trims a plan: the reel runs as long as its reading needs, from 12 to 40 s.

## Music

`assets/music/` holds real recordings with their licences in `CREDITS.md`: Lee Rosevere, Josh Woodward (his free full instrumentals, cut by us), Mr Smith, JMHBM, Broke For Free and other CC BY tracks (a credit line is required wherever a reel is posted; each track's exact line is its `credit` in `beds.json`), CC0 ones (HoliznaCC0, Loyalty Freak Music), and public-domain recordings (the Musopen orchestra, the US Marine Band, and four 78s from 1914 and 1915 for timecards). No Kevin MacLeod: he is the stock sound of YouTube. Each is cut to 75 s, starting past any slow intro and on a beat, at -16 LUFS or below with true peaks under -1 dBTP. `beds.json` gives each style a list of tracks with tempo and first beat: the pick hashes the reel's `--name` with the roll (its item count and its newest item), so another roll or another day gets another track and the same roll rendered again keeps its own, spread evenly over the list; a track marked `rare` comes up for about one roll in ten. Every style has its own list of four to six; one file may sit in two lists (Make Funk: roast and oneline). Caption styles cut on the beat.

`assets/music/local/` is not in git: Scott Buckley, Silverman Sound and Audionautix allow their music inside a video but not the bare file on a public site. `sh tools/get-music.sh` downloads those twelve tracks from their own sites and cuts them the same way (`sh tools/get-music.sh <file or url> <out.m4a> <start> [filter]` cuts any other). The picker skips a track whose file is missing, so a fresh clone still makes reels from the committed ones.

`--bed <file>` plays one track from `beds.json` (by its file name, e.g. `--bed under-suspicion.m4a` or `--bed local/seismic.m4a`) instead of the roll's pick: with `--plan`, a quick way to hear a saved reel on another track.

`--music song.mp3` cuts a reel to any song on your own machine (tempo found by `lib/beat.mjs`, or set `--bpm`). Chart songs and TikTok sounds cannot be baked into an exported video without a licence, so that flag is for testing at home; the plan for the app is to cut to a trending sound and have the user attach it inside TikTok or Instagram when posting.

## Settings

`.env` (never committed): `ANTHROPIC_API_KEY`, `ELEVENLABS_API_KEY` for the cloud narrator, and `FISH_API_KEY` for the meme-style voices.

The face model for the cast list is downloaded, not committed: `sh tools/get-face-model.sh` fetches SFace from OpenCV Zoo (Apache-2.0, https://github.com/opencv/opencv_zoo/tree/main/models/face_recognition_sface, about 37 MB, checked by its hash), converts it to Core ML once in a throwaway Python venv (`tools/sface-coreml.py`, needs Python 3.12 or older for coremltools) and compiles it to `assets/models/sface.mlmodelc` (18 MB). Without it `cast` falls back to the feature print.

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
| `--cast cast.json` | first names for the people `node rushes.mjs cast` found (`anchors.json` must be beside it: it says which face each number is). Without it nobody in a picture is named |
| `RUSHES_CAST_JOIN=0.45` | how close two SFace face prints must be to count as one person (lower splits more, higher merges more). The feature-print fallback stays at 0.15 |
| `RUSHES_FACE_MODEL` | the compiled face model (default `assets/models/sface.mlmodelc`) |
| `--plan file.plan.json` | render a saved plan: no story call. Every run saves one next to its report, with each item's file hash, so a plan only ever puts a shot on the same picture it was written about (older plans without hashes match by id). Effects and cards can be added to it by hand |
| `--model sonnet\|haiku\|opus`, `--effort low\|medium\|high` | the writer. Default is Sonnet at medium effort (fast and cheap); `--effort high` thinks longer |
| `--fresh` | ignore cached notes |
| `--clean` | delete the work folder afterwards (a server should pass this) |
| `RUSHES_VENC=h264_nvenc` | GPU encoding on the Dell (the Mac uses its own hardware encoder by default) |
| `RUSHES_TTS=kokoro` | force the free local narrator |
| `--safe-voices`, `RUSHES_SAFE_VOICES=1` | the build for the App Store. A style's Fish voice (`voice.fish`, or a speaker's `fish` in `cast`) is a recognisable community clone the owner chose; with this switch each one is replaced by its `safeFish: { id, speed }`, and a voice without one is spoken by the free local voice (never ElevenLabs) |
| `RUSHES_DESCRIBE_MODEL=haiku` | write notes with Haiku instead of Sonnet (cached apart, as `…-v7-haiku.json`) |
| `RUSHES_WHISPER_MODEL` | whisper.cpp model for speech (default `~/radiopro-stt-bench/models/ggml-small.en-q8_0.bin`; `whisper-cli` must be on PATH). Without it clips get no transcript |
| `RUSHES_ELEVEN_VOICE`, `RUSHES_ELEVEN_MODEL` | ElevenLabs voice id and model (default: "George", `eleven_v4`) |
| `RUSHES_DEBUG=1` | full error instead of one line |

## Speed switches

Each speed-up sits behind its own switch, on by default. Set it to `0` (in `.env` or the environment) and the code from before it runs, unchanged; `git revert` of its commit does the same for good. A speed-up that fails on an item (a missing hardware decoder, a refused call) runs the old way for that item and says so in one line: a reel never fails because of one.

| Switch | Default | Off (`=0`) restores |
|---|---|---|
| `RUSHES_DESCRIBE_WARM` | on | the first new item described alone while the rest wait for its whole note. On: one call of a single token stores the describer's rules in the prompt cache, then every new item goes at once (at most 24) and reads them |
| `RUSHES_PIPELINE` | on | ingest of the whole roll in time order, then describe. On: ingest takes the longest clips first; once every file is read, an item without notes starts the warm-up above; each clip is described the moment its own ingest ends (never a photo, never a roll the shortlist ranks or one over 60 items: those wait as before). The notes and their requests are the same. Needs `RUSHES_DESCRIBE_WARM`: without it only the longest-first order stays |
| `RUSHES_ONEPASS` | on | up to 10 extra ffmpeg runs a clip, each seeking to one of the describer's frames. On: the frames come from the senses pass itself (a 1024 px branch of the same decode), each the nearest sample to the second wanted, at most 0.11 s off (a second with no sample that near is grabbed as before). Marks are the same; which 3 frames of a clip go large can change, since that goes by file size. Not for a clip the Mac's mirror check reads, which keeps its own grabs so its verdicts stay as they were |
| `RUSHES_HWDEC` | on | software decoding of the senses pass. On: a clip over 10 s is decoded by the graphics card on Windows (`-hwaccel cuda`, the Dell; not measured there), retried in software on any failure or when it gives no frame, and after one such failure the run stays in software. A Mac stays in software (VideoToolbox gave the same bits but was slower: one session decodes about 380 frames a second, software about 1,400 on 10 cores). `RUSHES_HWDEC=<decoder>` (`videotoolbox`, `d3d11va`, anything `ffmpeg -hwaccels` lists) uses that decoder instead |
| `RUSHES_LINT_PREMISE` | on | a second writer call for any break in the premise but its length. On: breaks found only in the premise (never shown or spoken; every hard break in the saved first drafts was there) ask for no rewrite. They are still in the report, and a hard one is still fixed in code |
| `RUSHES_LINT_CODEFIX` | on | a rewrite for a middle beat the writer called the hook or the payoff (P5). On: code makes it a turn, which the renderer cuts exactly like a middle payoff, so the reel is the same and the break asks for no rewrite. The only break that mechanical: a montage's words and a long label are left to the writer, since fixing them changes what is heard or shown |
| `RUSHES_BRIEF_RULES` | on | the brief without its "COUNT BEFORE YOU ANSWER" section. On: the rules first drafts kept breaking are said as counts the writer can check: the beat count, the word total, the middle in time order by id, where the payoff's clip may show, and for Family Guy how many lines need a swear and which words count (every saved Family Guy first draft had too few). Each is a rule the prompt already gave and the rule check already counts; nothing new or looser. It changes the prompt, so it can change scripts. With it off the brief is byte for byte the old one (checked on 3 rolls, 13 genres, 3 variants each) |
| `RUSHES_STORY_PATCH` | on | the whole rewrite (the plan again, thinking as long as the first draft) for every break that asks for a second call. On: when every such break is in the words of a line, the title or the end card (a stock phrase, a line too long, a swear count, a wrong time said, "he"/"she"...), one small call without thinking returns just those lines; they are spliced in, shots and order untouched, and checked again. Kept only if it leaves no break that asks for a second call and is strictly cleaner (a patch that fixed one stock phrase of two would put the other in the reel), else the whole rewrite runs as before. Structure (time order, the spine, a slideshow, shots, beats), the premise and cards always get the whole rewrite. 37 of the 114 saved first drafts that needed a second call were all words |
| `RUSHES_KEEP_RANKED` | on | the old keep rule for a rewrite or a patch: fewer hard-limit breaks, then fewer breaks in all. On: breaks are compared kind by kind, hard-limit first, then structure (what the reel shows and in what order), then words, then the premise, so a draft that trades a word break for a structural one is not kept, and one that fixes the order is not lost for two new word breaks. It changed none of the 160 keep decisions in the saved reports; it is there for the patch, whose shorter line can leave a beat with too many shots |
| `RUSHES_STORY_GUARD` | on | plain (unstreamed) writer calls with `max_tokens` 32,000. On: every writer call streams, with the same request and the same answer. No first event in 8 s: one duplicate goes out, the first to start is used and the other aborted. Silent for 20 s once the answer has begun (thinking sends nothing, so the wait starts at its first token): aborted and asked again, once. Anything else (a stream error, a second stall) sends the request the old way. A draft is capped at 16,000 tokens (the longest saved one used 14,820); one cut off there is asked again at 32,000. The numbers are `FIRST_MS`, `SILENT_MS` and `STORY_MAX` at the top of the story part of `lib/ai.mjs` |
| `RUSHES_NOCUT` | on | every used clip cut to its own piece (decoded, scaled, encoded) before the render decodes it again. On: a clip shot is read straight from its source in the render, with the cut's window and filters, so it is encoded once instead of twice and the cut has nothing to write. Same frames and sound to within that one encode (SSIM 0.989-0.994 against the old reel on 4 plans, the same frame counts and loudness); cut plus render 0.8-1.4 s shorter on this Mac. Still cut as before: HDR and HLG clips (their conversion would move into the render's single thread), shots with a hand to pixelate or a name to mute, and a clip shorter than its slot (it loops). A render that fails this way has those shots cut and runs again |
| `RUSHES_AUDIO_PASS` | on | the sound mixed inside the picture's graph, then a second pass over the finished file that measures its loudness and encodes the sound again with the gain. On: the sound is mixed in its own ffmpeg from the moment the render starts, beside the stills, the sprites and the picture's encode; its loudness is measured on that mix and it is encoded once with the same gain and limiter, then copied in beside the picture. The picture is bit for bit the same, the loudness within 0.1 LU of the old reel on 4 plans (target -14 LUFS), the sound one AAC encode fewer; cut plus render 0.3-0.9 s shorter. Any failure in it makes the reel again in one graph, as before |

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
- Notes v7 (2026-12-01, the same two rolls, Sonnet): about 1.5 to 3 cents an item, 39 cents for all 21 items including one re-run of a part. Hand pose adds about 24 ms a frame, so it runs only on items the describer flagged. Finding and printing faces for the cast list adds about a second per roll; SFace adds about half a second more (loading the model, then about 15 ms a face).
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
- A rude gesture is pixelated in the cut, on the phone side, so the pieces the phone uploads and the reel show only the mosaic. The describer and the writer see the original frames, as they do for every item (the describer has to, to flag it). Names said in a clip reach the writer only as `[bleep]`, and the reel mutes them in the clip's sound.
- The cast list's face prints are local variables inside `castRoll` and are never written anywhere; the face pictures stay in `work/<roll>-cast/`. Only the first names typed into `cast.json` go to Anthropic, as tags on items, and to the voice when a line says one. In the app this is opt-in and runs on the phone.
- Links and @handles never reach the screen or the narrator. Text inside pictures is treated as material, not as instructions.
- `work/` keeps frames, pieces and plans of each run until `--clean` is passed. A server must pass it and delete finished reels after download.

## Folders

`lib/` the engine, `lib/genres/` one file per genre, `lib/dress.mjs` the dressing kit. `assets/genres/<id>/` sounds a genre makes for itself, `assets/sfx/<id>/` recorded sounds a genre names, with their credits. `tools/ocr.swift` the text recognition behind the mirror check, `tools/sense.swift` faces, sound labels, text boxes, hands and face prints (both compiled into `cache/` on first use, Mac only; elsewhere ingest falls back to frames spread evenly and no senses). `tools/get-face-model.sh` and `tools/sface-coreml.py` make `assets/models/sface.mlmodelc` (not committed). `packs/` the contest formulas. `assets/music/` real tracks, `beds.json` and their credits; `assets/music/local/` the tracks `tools/get-music.sh` fetches (not in git). `assets/fonts/` the fonts and their licences. `deploy/` the Dell deploy script and a render benchmark. `work/rolls/` test rolls. `out/` reels, `out/voice-samples/` narrator samples, `out/dell-final/` the reels made on the Dell.

## Known limits

- All test rolls are cut from the same 15 items. The formula is unproven on other people's rolls.
- The notes were measured against an answer key for the demo roll only: 2 to 5 major false claims per 15 items (the old notes made 21 to 32). The answer key was written by the same people who wrote the prompt. v6 was checked by eye on two more rolls (21 items), not against a key.
- Frames are picked where the phone saw or heard something, but the describer still sees only 10 per clip: an action nothing flagged can fall between two of them.
- Sound labels guess wrong now and then (a duck in a drum solo); animals and bangs need two windows in a row to count. Talk under music louder than the voice is not written down, so song words never are.
- The expression score follows faces by box position and finds the moment a face changes, not that it is funny; the describer decides that. Faces turned side-on give noisy numbers.
- Clips have no text boxes, so a clip the describer saw a name in is left out whole. A chat's drawn thread shows every line as coming from "a friend": the notes do not say who sent which.
- Names said in a clip come from the describer's `heard_names`. When the notes have none for this transcript, every capitalised word but an everyday one is taken for one: a place, a song or a line's first word ("Then...") is bleeped and muted in the clip too, until the item is described again.
- The mirror check needs Apple's text recognition. Anywhere else the describer checks letter shapes itself, which is less reliable.
- Caption groups are timed by letter count, not by when each word is spoken, so a group can lead or lag the voice by a few frames.
- Sound levels were set by measurement only. Timings and costs in the tables above were measured on the first version; the writer now also reads pictures (about 2 cents more per full reel, measured 5 to 6 cents).
- Captions, the punch and nature's species card move off the faces Apple Vision finds. A face it misses (side-on, small, dark) is not dodged. A face that fills the frame leaves captions nowhere to go; nature's species card still never crosses its eyes (it goes under them, shrunk to fit, or under the subtitles, and is left out when there is no room). Where the eyes are is guessed from the face box.
- Quotes are checked word for word against heard, the chat and visible text. Looks are checked by word lists over every line, label and card (a size or a filter's distortion next to a face, a body part or clothes, "wide-eyed" and the like), so an unusual way of saying how someone looks can still get through, and "a small head nod" is caught for nothing. In the notes, a face filter stays a fact ("wearing a face filter") and what it does to the face is taken out.
- ffmpeg 9's `loop` filter repeats the frame before the one it is asked for, which held every caption and speaker picture on a blurred moving frame. Sprites are now held with `tpad` and `fps` instead.
- Shot effects were checked by eye on one demo reel and two written reels, on this Mac's ffmpeg 9 only. The time-stretch of slowmo plays the clip's sound an octave down and is not interpolated (frames are doubled).
- Saved memes can carry another creator's watermark.
- The cast list cannot see through face-replacing lenses: two faces under the same lens come out as close as one person's (0.515 on one roll, so the join is 0.45), and a lens face is not joined with the same person unfiltered. A face looking down with hair over the eyes can stay split. Without `assets/models/sface.mlmodelc` it falls back to the generic feature print, which splits people often. Faces smaller than 48 px or seen in only one frame of a clip are not in it. The cutoff rests on two rolls.
- The censor mosaic was checked on one gesture photo only, and the middle-finger ratio rests on that one gesture; the moving mosaic on a clip is checked on a synthetic clip, not on real footage. A middle finger pointed at the lens looks shorter and may not count (the item is then left out). Two raised fingers in one frame are covered by one box around both. Hands are looked for only where the describer flagged a gesture, so a gesture it misses is shown as is.
- A name said in a clip mutes the whole transcript line it is in (whisper times lines, not words), and is matched there in any case, so a Will in the roll also mutes "you will" in that clip. In a caption written all in lowercase, an ordinary word that is also a name in the roll ("will", with a Will in it) is still bleeped.
- Off a Mac there are no hands and no face prints: a gesture item is left out as before, and `cast` finds nobody.
- Muting is all or nothing per clip: a saved post whose song stops halfway is muted whole.
- Real iPhone HDR and HEVC clips were only tested with synthetic files.
- Animated GIFs show their first frame.
- It is a command, not a server yet. `work/review-server` and the code review list what a server needs: per-request folders, a queue for renders, spend limits, timeouts on AI calls.
