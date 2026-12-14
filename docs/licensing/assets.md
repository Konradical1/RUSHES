# assets and their licences

Audit of 2026-12-07. Status: **ok** (cleared), **paid** (cleared once the plan is paid), **blocked** (never ship), **unknown** (ask Konrad before shipping). Update a row whenever an asset is added, swapped or removed.

## Look at another day

Konrad's call, 2026-12-10, for the App Store launch: the blocked and unknown sound effects (WWE bell, RDR2 low honor, Hell's Kitchen, Counter-Strike flashbang, Among Us, Taco Bell, Travis Scott, Don Pollo, and the meme sounds god-damn, mentality, fah, get-out, 999-credit-score, brain-fart, metal-pipe, vine-boom) and the fight, timecards and quandale voices stay live on the server for now. They are not in the app binary (the phone packs only engine-root-store). Risk accepted: a takedown or an Apple 5.2 complaint. Swaps already named in each row (Splice sound-alikes, the replacement voices). Revisit before growth, ads, in-app purchases, or on any complaint.

## music

| asset | where | licence | status |
|---|---|---|---|
| 16 Splice Stacks (stems) | `engine/assets/music-local/` (gitignored) | Splice terms 2.3.1.3, Konrad's plan | ok, never commit or hand out raw |
| bed tracks | `engine/assets/music/` | CC0 / CC BY / public domain, rows in `CREDITS.md`, none NC | ok |
| local tracks | `engine/assets/music-local/` | same, credits in `beds.json` | ok |
| promo video "your 3 shots a day" (2026-12-13), music: "Typography Opener" by 2BStudio, taken at Konrad's ask from the YouTube upload by "Music for Video Library" (youtube.com/watch?v=v8LjRz26Eq8) | `~/Desktop/RUSHES-launch/promo-3shots/public/music-local.m4a` (outside the repo, never commit) | "royalty free" here means a licence must be bought: AudioJungle / Envato (1.envato.market/NkQkYN) or the uploader's Patreon, which also lifts the Content ID claim. No licence bought yet | **unknown / not cleared**: buy the AudioJungle licence (or join the Patreon and ask for the whitelist) before posting, or the post can be muted or claimed. Not in the app |
| the same promo video, everything else | `~/Desktop/RUSHES-launch/promo-3shots/` | fonts Nunito, League Gothic, Plus Jakarta Sans (OFL); the house players' AI pictures and the style previews (rows below, muted, so no music credit is owed); the app's own shutter sound (CC0, `mobile/assets/sounds/CREDITS.md`); the end card's button is our own orange pill with the words "Download on the App Store", not Apple's badge | ok; the end card says "sample photos made by AI." |

## sound effects

| asset | where | licence | status |
|---|---|---|---|
| message sent / received | `engine/assets/sfx-local/message-*.wav` | Splice (replaced Apple's iMessage sounds, 2026-12-07) | ok |
| fight, truecrime, timecards sounds | `engine/assets/sfx/<genre>/` | CC0 / CC BY / PD, rows in each `CREDITS.md` | ok |
| riser-1, riser-2 | `engine/assets/sfx-local/` (gitignored) | YouTube uploads "SFX - Riser Metallic (Transition)" (Sound FX Center, youtube.com/watch?v=IZGT_cQLVLY) and "Riser - Sound Effect (Free)" (Sound Central, youtube.com/watch?v=Am4wYTiHHx8); no licence stated | **unknown**: Konrad's call 2026-12-08 ("those riser sfx are everywhere, you're good"). Splice risers are the cleared swap if the App Store review or a takedown asks |
| ring-1, ring-2 (one phone ring each, mission) | `engine/assets/sfx-local/` (gitignored), cut 2026-12-08 from `FF_HF_foley_housephone_black.wav` and `TelephoneRingDigital_SFXB.4.wav` in Konrad's Downloads | Splice packs on Konrad's plan (he confirmed 2026-12-09) | **cleared** inside a reel (Splice licence: royalty-free in a finished work). The raw files stay out of the public repo, since Splice does not allow passing samples on by themselves; the synth ring in `lib/genres/mission.mjs` is the fallback and is ours |
| bleep, synth stings | made by ffmpeg in `lib/` | ours | ok |
| undertaker-bell, low-honor, hells-kitchen, flashbang, among-us, taco-bell, travis-scott, don-pollo | `engine/assets/sfx-local/` | lifted from WWE, Red Dead Redemption 2, a TV show, Counter-Strike, Among Us, Taco Bell's trademark, an artist's ad-lib and a real person's meme | **blocked**: replace with Splice sounds of the same feel; **kept live by Konrad 2026-12-10** ("lets keep them for now, we will come across problems later"): revisit before growth, ads or in-app purchases; see "Look at another day". |
| god-damn, mentality, fah, get-out, 999-credit-score, brain-fart, metal-pipe, vine-boom | `engine/assets/sfx-local/` | meme sounds, origin unknown | **unknown**: treat as blocked until a source and licence are found; Splice has stand-ins for most; **kept live by Konrad 2026-12-10** ("lets keep them for now, we will come across problems later"): revisit before growth, ads or in-app purchases; see "Look at another day". |

## voices

| genre | voice | source | status |
|---|---|---|---|
| mission | a086315d "Lamar Gta 5" (Konrad's pick 2026-12-08, uploader "Sparkle Bubu") | Fish community clone of a game character's actor | **kept by Konrad's decision 2026-12-09** ("it's not actually Lamar"), against rule 4: it ships wherever safe voices are off, which today includes the Dell. Open risk he accepted: the clone is titled after the character and was most likely trained on the actor's game recordings, so a complaint or App Review could still force a swap; 732ea755 Beau (Fish Official, paid) stays wired as `safeFish` for that day. The lines are written fresh: no game, character or catchphrase |
| any (local) | Kokoro am_michael, bm_george | Apache-2.0 | ok |
| ElevenLabs voices | premade and Voice Library | ElevenLabs terms | paid: needs RUSHES's own paid plan, not the Jarvis key |
| fight | 88872b3d "Mortal Kombat Announcer" | Fish community clone | **blocked**: use 4c6a6762 ATOMIC (community, check below); **kept live by Konrad 2026-12-10** ("lets keep them for now, we will come across problems later"): revisit before growth, ads or in-app purchases; see "Look at another day". |
| timecards | 860d047f "French Narrator" (SpongeBob's) | Fish community clone | **blocked**: use f94dea27 (community, French accent); **kept live by Konrad 2026-12-10** ("lets keep them for now, we will come across problems later"): revisit before growth, ads or in-app purchases; see "Look at another day". |
| quandale | 6b5d8dab "Quandale Dingle" | Fish community, named after a meme and a real person | **unknown**: swap for an original goofy voice; the genre's name has the same problem; **kept live by Konrad 2026-12-10** ("lets keep them for now, we will come across problems later"): revisit before growth, ads or in-app purchases; see "Look at another day". |
| roast | ba3f0356 "Funny nanny" | Fish community | unknown: check its owner shared it for commercial use |
| tiktokvoice | b3a3709c "funny 1" | Fish community, may imitate TikTok's own TTS | unknown; never say "TikTok" in what users see |
| reality | 802e3bc2 "Energetic Male" | Fish community | unknown |
| truecrime | 55fbd228 "documentary" (safe: bf4a01ba Marcus) | Fish community | unknown |
| familyguy | character clones | Fish community | **removed** 2026-12-07 with the genre |

Fish community voices: Fish's terms put the rights on whoever uploaded the voice. Only Fish Official voices (and our own clones of people who agreed) are clearly cleared.

## pictures and video

| asset | where | licence | status |
|---|---|---|---|
| fight card graphics (match-up tags, VS plate, UNDERCARD label, round and result bands), 2026-12-08 rework | drawn by `engine/lib/genres/fight.mjs` with the engine's own fonts | ours; a fight announcer is an archetype, no league, show or person is named or copied; no new sound, voice, font or picture | ok |
| "where it's made" page (onboarding page 7, Profile), 2026-12-09 | drawn by `mobile/src/components/onboarding/Way.tsx` from plain shapes, Apple's SF Symbols (desktopcomputer, trash, lock, play) and the demo clips already in `mobile/assets/clips/` | ours; SF Symbols are Apple's, for use in apps on Apple platforms; no new sound, voice, font, picture or name | ok |
| the tutorial after onboarding (and Profile > Replay tutorial), 2026-12-13 | `mobile/src/components/Tutorial.tsx`, `mobile/src/lib/tour.ts` | ours: the app's own screens dimmed, a card in the app's fonts (Plus Jakarta Sans, OFL, above), rings drawn in code; no new sound, voice, font, picture, character or name | ok |
| Family Guy character PNGs | `engine/assets/characters-local/` | Fox / Disney | **blocked**, genre removed; delete the folder |
| light leaks (45) | `engine/assets/leaks-local/`, from SharedCut's transitions | cut from "supplied compilation reels" | **unknown**: who made the reels and under what licence? |
| fonts | `engine/assets/fonts/` | SIL OFL 1.1, licence files beside them (TikTok Sans is OFL too) | ok |
| Plus Jakarta Sans (SemiBold, Bold, ExtraBold), the app's titles, cards, buttons and labels, 2026-12-09 | `mobile/assets/fonts/PlusJakartaSans_*.ttf`, from the `@expo-google-fonts/plus-jakarta-sans` package | SIL OFL 1.1 (Tokotype), licence in `PlusJakartaSans-OFL.txt` beside them; commercial use and embedding in an app allowed, no credit line needed, fine in the public repo | ok |
| house players' pictures, photo contest, 2026-12-09 | `supabase/house/photos/` (gitignored for size), posted by `supabase/seed-house.mjs` to R2 `house/` | made with OpenAI's image tool through Codex on Konrad's ChatGPT plan; the [OpenAI Terms of Use](https://openai.com/policies/terms-of-use/) assign the output to the user, commercial use allowed, no credit. The prompt is kept in `supabase/house/make-pictures.mjs`: it names no person, artist, brand or franchise and asks for no people, no text and no logos; each picture made by hand is looked at by eye and the contest judge refuses faces. Since 2026-12-11 `supabase/house/keep-fresh.mjs` remakes them on Konrad's Mac when a shot's words change, with the same prompt and tool; those go straight to the judge with nobody looking first | ok, as long as the app labels them: "House player" on the profile and a mark on the board row, and the pictures are said to be AI-made, never passed off as someone's photo |
| App Store screenshots (6, 1320 x 2868), 2026-12-10 | `docs/app-store/screenshots/` (`screenshots.html` + `screens/` simulator captures) | real app screens from the iPhone 17e simulator, with local-only mock data. The pictures are the house players' AI pictures (above), the AI demo clips in `mobile/assets/clips/` and the AI reel previews in `mobile/assets/previews/` (their music and voices are credited in `CREDITS.md`). The fonts are Plus Jakarta Sans (OFL). The usernames are generic made-up ones (lazy.otter, paper.boat, night.owl...), and no real person, friend or brand appears | **unknown** until Konrad looks: the AI pictures are shown as if they were users' photos (house pictures under generic player names), and Apple wants screenshots to show the app in use |
| house players' names and personalities (since 2026-12-13 twelve: notaperson, pear, sigma8, gurllll, the.greastest.cookie, tree.farm.2, chicken.nugget, potato.queen, ilikefood, ieatchikken, yup, papa) | `supabase/house/players.json` | the names are everyday words and jokes Konrad picked from a list of player nicknames on a game's public leaderboard (2026-12-13), lowercased to fit our name rule; none has a real person's name in it, and none is a character, mascot or name from a show, game, book or brand (the list's Pikaham and skibidi names were left out for that reason). The personalities are our own | ok; a nickname made of common words is nobody's to own. They stay labelled as house players (row above) |
| rushes.day landing site, 2026-12-10 | `site/` (static, Vercel) | Nunito Black and Plus Jakarta Sans 600/700/800 subset to woff2 (OFL 1.1, licence files served beside them); the six style previews copied as they are, `tiktokvoice` served as `robot` (music CC BY 4.0 with the four credit lines on /credits and a footer line, Grieg public domain, Kokoro Apache-2.0 voices); four AI stills cut from the previews (recap 148 and 106, roast 72, tiktokvoice 216); the app icon and brand SVGs (ours); three raw app screens (home, board, profile; reel only in structured data), the same AI house pictures and made-up names as the App Store screenshots, labelled on the page as samples made by AI; a QR code and UI icons drawn for the site; Apple's names as words only; the word "TikTok" nowhere | ok for fonts, previews, stills, brand, QR and icons; screens follow the App Store screenshots row (Konrad's look); Apple's badge gets its own row on launch day |

## models and tools

| asset | licence | status |
|---|---|---|
| whisper.cpp / whisper models | MIT | ok |
| SFace face model | Apache-2.0 | ok |
| Apple Vision (`sense.swift`) | Apple SDK, on-device | ok |
| Claude (Anthropic API) | commercial API terms | ok |
| Apple Vision on the phone (scene labels, aesthetics, faces: `mobile/modules/photos`) | Apple SDK, on-device | ok |
| Claude Haiku looking at week previews (`supabase/functions/judge`), 2026-12-08 | commercial API terms; users agree to it in the consent words | ok |
| Apple Push Notification service (`supabase/functions/push`: nudges, reel ready), 2026-12-08; iOS default sound, our own words | Apple Developer Program terms | ok |
| The day's three shots, 2026-12-09 (`supabase/migrations/20261210000000_shots.sql`, `mobile/src/lib/shots.ts`): the shot list is our own words; clips are recognised on the phone by Apple Vision's scene labels and faces and our own colour count; no third-party asset, character or voice | our own; Apple SDK, on-device | ok |
| Claude Haiku judging photo contest entries (`supabase/functions/contest`), 2026-12-09: scores each entry and the house players' pictures, refuses faces, unsafe pictures and screenshots, writes the one-line verdict | commercial API terms (already used); entries are public to all users and sent to Anthropic, which the new consent, privacy and terms words say | ok |
| ffmpeg (Homebrew build) | LGPL/GPL, run as a separate program, not shipped in the app | ok |
| On-device reel maker (`mobile/localreel`), 2026-12-09: Apple AVFoundation, Core Image, Core Text, Vision, SoundAnalysis, Speech, JavaScriptCore (runs the engine's own JS) | Apple SDK, on-device, no third-party code | ok |
| Apple Foundation Models (on-device writer and notes in `mobile/localreel`), 2026-12-09 | Apple SDK; Apple's acceptable-use rules apply (no bullying or abusive output, no getting around its guardrails) | ok for recap; **roast lines: check against the acceptable-use rules before shipping** |
| llama.cpp v1.1.1 (b12977) as `llama.xcframework`, built from source arm64-only, in the app (`mobile/localreel`; build output in `mobile/localreel/vendor-local/`, gitignored), 2026-12-09 | MIT, https://github.com/ggml-org/llama.cpp/blob/master/LICENSE (ggml MIT; vendored stb/miniaudio/nlohmann permissive); copyright notice in the app's acknowledgements | ok |
| Gemma 4 E2B-it, `gemma-4-E2B-it-Q4_0.gguf` from https://huggingface.co/ggml-org/gemma-4-E2B-it-GGUF (Google's weights, converted by ggml-org), bundled on-device writer (`mobile/localreel/models-local/`, gitignored), 2026-12-09 | Apache-2.0 per the model card; gemma.ai also has a "Prohibited use" page, not confirmed whether it binds Gemma 4; ship the licence text | ok for the dev build; **confirm the prohibited-use page before shipping** |
| Gemma 4 E2B picture projector, `mmproj-gemma-4-E2B-it-Q8_0.gguf` (557 MB) from the same repository, https://huggingface.co/ggml-org/gemma-4-E2B-it-GGUF, lets the bundled model look at frames for the "gemma" notes (`mobile/localreel/models-local/`, gitignored), 2026-12-09 | Apache-2.0, same terms and the same open question as the model row above | ok for the dev build; not the default (no better than label notes in the test) |
| Granite 4.0 1B, `granite-4.0-1b-Q4_K_M.gguf` from https://huggingface.co/ibm-granite/granite-4.0-1b-GGUF, writer for 6 GB phones (`mobile/localreel/models-local/`, gitignored) | Apache-2.0 | ok, not in use yet |
| esbuild (bundles the engine JS for the phone, build time only, never shipped), `mobile/localreel/js` | MIT | ok |
| fonts (app copy) | `mobile/localreel/Sources/ReelSprites/Resources/fonts/` (copied from `engine/assets/fonts/`, bundled in the iOS app): SIL OFL 1.1, licence files copied beside them | ok |
| Dev-only shortcuts in the on-device test app (Konrad, 2026-12-09: "Sure"): Splice stems and sounds, the current roast voice and the Fish key inside builds installed from Xcode | Splice terms forbid handing out raw stems, so **never in TestFlight or the App Store**; all in gitignored `assets-local/` | dev builds only |
| XcodeGen 2.49 (writes the test app's Xcode project from `mobile/localreel/App/project.yml`, build time only, never shipped), 2026-12-09 | MIT | ok |
| Line bank for the on-device writers (`mobile/localreel/Sources/ReelWriters/BankLines.swift`), 2026-12-09: caption and roast templates written by us for this app, filled only with facts from the user's own clips | our own text | ok |
| Offline stand-in voice (`AVSpeechSynthesizer`, Apple's built-in system voice, used when Fish cannot be reached), 2026-12-09 | Apple SDK; Apple's terms for putting system-voice audio into a video people share are not confirmed | ok for the dev build; **check Apple's terms before a shipped reel uses it** |
| Packed engine root for device builds (`mobile/localreel/assets-local/engine-root`, gitignored, built by `scripts/pack-engine-root.sh`), 2026-12-09: copies of the music, sound effects, risers and light leaks already listed above | same as each row above (the risers and light leaks are still **unknown**) | dev builds only until those rows clear |
| Words-only reels (way `words`), 2026-12-09: the phone reads each pick itself (Apple Vision, on-device speech) and sends only text about it (what it shows, words in it, what is said, when and roughly where) to our server; Claude writes the story from the words alone (`node rushes.mjs script`, no picture is ever sent); the phone cuts and renders with the store asset set below | Apple SDK, on-device; Anthropic commercial API terms; no new sound, voice, font, picture, character or name | ok for recap; roast uses the roast voice row above (same open question as on the Dell) |
| On-phone reels (way `phone`), 2026-12-09: `mobile/localreel` inside the app, our own line bank writes; only the text of each spoken line leaves the phone, through our relay (`supabase/functions/voice`) to Fish Audio, the same flow and the same voice the Dell uses; no Fish key in the app | ours + Apple SDK; Fish as in the voices table | ok for recap (no voice); roast as the roast voice row above |
| Store asset set (`mobile/localreel/assets-local/engine-root-store`, built by `scripts/pack-engine-root.sh` with `STORE=1`, bundled in the app), 2026-12-09: only the recap and roast bed tracks from `engine/assets/music/` (CC0 and CC BY, credits in `CREDITS.md`), the in-git sound effects, the genre files, our ffmpeg bleep and the OFL fonts. No Splice stem or sound, no riser, no light leak, no meme effect, no key | CC0 1.0 / CC BY 3.0 / CC BY 4.0 (redistribution inside the app allowed with the credit); OFL; ours | ok; the CC BY credit line is saved with each phone-made reel (`reels.music_credit`) and shown where a server reel's is |
| Offline stand-in voice in the shipped app | see the stand-in row above: Apple's terms for system-voice audio in a shared video are not confirmed | **not used in the shipped app**: when the voice relay cannot be reached a roast make fails and says so; recap has no voice |
| Picture behind an empty shot card on Home, 2026-12-10 (`mobile/src/components/home/Shots.tsx`, `Ghost`): a friend's photo for that shot today, else one of your own from another day, else a demo clip already in `mobile/assets/clips/`, blurred and faint | users' own photos, shown only where the contest already shows them (the server's lock is unchanged); demo clips as their row above; nothing third-party | ok |
| the four badges (dev, beta, first invite, crew of 3) | `mobile/src/components/badges.tsx` | our own: plain shapes drawn in code; the ideas were sketched with Codex's image tool, no third-party art, font, character or brand | ok |

## not allowed, whatever the tool says

- Characters, logos, theme tunes or stings from shows, films, games or brands.
- Voices cloned from real people or characters (actors, streamers, announcers, meme people), on any service.
- Sounds ripped from TikTok, YouTube or games, even when "everyone uses them".
- Licences marked NC (non-commercial) or ND (no derivatives).
