# Genre previews

Six 8-second loops (540x960, 30 fps, H.264 + AAC stereo, -16 LUFS) and one poster each, shown in the genre picker and as reel thumbnails.
Made by `engine/tools/preview.mjs` from hand-written plans: `node tools/preview.mjs` in `engine/` remakes all six, `node tools/preview.mjs roast` one.

Nobody has listened to these files yet. Levels, timing and pronunciation were checked by measurement only.

## Footage

Every picture is an AI-generated still (six 2x2 contact sheets, cropped into four stills each, with a slow zoom). No real people, places or brands. The posters (`<id>.jpg`) are the first still of each preview without its caption.

## Music

Each track was cut to 8 seconds, levelled, faded and, where there is a voice, turned down under it.

| File | Track | Source | Licence |
|---|---|---|---|
| nature.mp4 | Edvard Grieg, Peer Gynt Suite No. 1, Op. 46, I. "Morning Mood", played by the Musopen Symphony | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Grieg_-_Peer_Gynt_Suite_No._1,_Op._46_-_I._Morning_Mood_(Musopen_Symphony).flac) | Public domain (composition and recording). No credit required |
| roast.mp4 | "Vicious" by Kevin MacLeod | https://incompetech.com | CC BY 4.0 |
| tiktokvoice.mp4 | "Sneaky Snitch" by Kevin MacLeod | https://incompetech.com | CC BY 4.0 |
| recap.mp4 | "Scheming Weasel (faster version)" by Kevin MacLeod | https://incompetech.com | CC BY 4.0 |
| story.mp4 | "Fluffing a Duck" by Kevin MacLeod | https://incompetech.com | CC BY 4.0 |
| oneline.mp4 | "Sneaky Snitch" by Kevin MacLeod | https://incompetech.com | CC BY 4.0 |

Credit lines the CC BY 4.0 licence requires wherever these files are shown (the app's credits screen and this repository):

```
"Vicious" Kevin MacLeod (incompetech.com)
Licensed under Creative Commons: By Attribution 4.0 License
http://creativecommons.org/licenses/by/4.0/

"Sneaky Snitch" Kevin MacLeod (incompetech.com)
Licensed under Creative Commons: By Attribution 4.0 License
http://creativecommons.org/licenses/by/4.0/

"Scheming Weasel (faster version)" Kevin MacLeod (incompetech.com)
Licensed under Creative Commons: By Attribution 4.0 License
http://creativecommons.org/licenses/by/4.0/

"Fluffing a Duck" Kevin MacLeod (incompetech.com)
Licensed under Creative Commons: By Attribution 4.0 License
http://creativecommons.org/licenses/by/4.0/
```

## Voices

All speech is synthetic, made on this machine with Kokoro-82M (hexgrad, [Apache 2.0](https://huggingface.co/hexgrad/Kokoro-82M)) through `kokoro-js`. No cloud voice, no cloned voice, no recording of a person.

| File | Kokoro voice | Note |
|---|---|---|
| nature.mp4 | `bm_george`, speed 0.87, lowered and slowed to 0.93 | the engine's own free fallback for this style |
| story.mp4 | `am_michael`, speed 1.1 | the engine's own free fallback for this style |
| roast.mp4 | `am_eric`, speed 1.3 | **stand-in**: a real roast reel uses a different voice, which is not published here |
| tiktokvoice.mp4 | `af_heart`, speed 1.0 | **stand-in**: a real reel in this style uses a different voice, which is not published here |
| recap.mp4, oneline.mp4 | none | music only |

No sound effects are used in any preview.

## Captions

TikTok Sans Bold (SIL OFL 1.1, `engine/assets/fonts/OFL.txt`); the nature preview's captions are Georgia Italic.
