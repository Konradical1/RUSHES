# RUSHES: design research and direction

Written 2026-12-01, before the redesign. Part 1 is what the current app gets wrong, part 2 is the
research, part 3 is the direction every screen now follows. Where this disagrees with section 4
("Look") of `superpowers/specs/2026-11-30-rushes-app-design.md`, this document wins; the rest of
that spec (screens, rules, data) still holds.

## 1. What the walkthrough showed

Run on the iPhone 17 simulator, development build, 2026-12-01.

- Every screen is big words on an empty near-black ground with one orange accent. That is one of
  the most common looks a model produces when nobody chooses, which is why it reads as generic.
- Onboarding page 1 is the word "rushes." and a button under 70% empty screen. Nothing shows what
  the app makes. Pages 2, 3 and 6 are text on a void.
- The genre picker is four muted tiles that differ only by label. The same stock footage sits
  behind "Nature doc" and "Roast"; there is no audio, so there is nothing to choose between.
- Home: the countdown is a row of digits with half the screen empty beneath it. Clips are a plain
  strip with a dashed placeholder.
- Friends and Profile are default list rows with letter avatars.
- Sounds are four synthesized blips (`pop`, `tick`, `shutter`, `riser`), 40 ms to 1.6 s.
- Taps are locked out for 650 ms after each onboarding page change, the main button for 600 ms
  after every press, and most motion is driven from JavaScript timers.

The audit also found the cause of the clipped countdown. It is not the safe area. Display text
is set with a line height at or below its font size, while TikTok Sans Bold's own line is 1.3 em
tall, and React Native on iOS then clips whatever stands above the text frame. Round digits
(0, 2, 3, 8, 9) lose their tops: about 1 pt by day, and 2.3 pt from 8 pm to 9 pm, when the hours
group disappears and the digits jump from 79 pt to 124 pt. Reproduced on an iPhone 17e in both
the development build and Expo Go. The same fault shaves the ascenders of the big words. The
rule from now on: TikTok Sans gets a line height of at least 1.3 times its size, tightened with
negative margins on a wrapper.

## 2. Research

Ten agents, 2026-12-01. Every library claim below was checked against the packages installed in
`mobile/node_modules` (Expo 58.1.0, React Native 0.88.1, Reanimated 4.7.1, Worklets 0.13.0,
Gesture Handler 3.3.0, expo-audio 58.0.12, expo-video 58.0.14, expo-haptics 58.0.8).

### 2.1 Repos, skills and prompt collections for design taste

| Resource | What it is | Verdict |
|---|---|---|
| [emilkowalski/skills](https://github.com/emilkowalski/skills) | 19 skills. `animate-expo` and its `RECIPES.md` are a build sequence for Reanimated 4, Gesture Handler and expo-haptics with exact curves and springs; `review-animations/STANDARDS.md` is a review bar | **Used**: press feedback, easing `(0.23, 1, 0.32, 1)`, transform and opacity only, haptic on the visual's frame, never scale from 0 |
| [expo/skills](https://github.com/expo/skills) | Expo's own: `expo-animation`, `expo-design-system` with `native-slop.md` (20 named tells with grep checks), `expo-native-ui` | **Used**: the tell list as the audit after the build |
| [software-mansion-labs/skills](https://github.com/software-mansion-labs/skills) | Reanimated and Gesture Handler from their authors, including the v2 to v3 gesture migration | **Used in part**: animations and gestures. Its audio and haptics libraries need a development build |
| [callstackincubator/agent-skills](https://github.com/callstackincubator/agent-skills) | React Native performance: measuring fps, lists, memory | Used for the frame-rate check |
| [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills) (react-native-skills) | About 35 rule files: GPU-only properties, expo-image, native menus | Review checklist; overlaps Expo's |
| [draftbit/mobile-taste-skill](https://github.com/draftbit/mobile-taste-skill) | A React Native take on taste-skill: 40+ tells with greps | Used in part: second tell list. Its version facts are a release behind |
| [RubenGlez/mobile-design](https://github.com/RubenGlez/mobile-design) | Small mobile designer skill: craft floor, "signature object", motion and haptics tables | Used in part: one signature object per screen |
| [raphaelsalaja/userinterface-wiki](https://github.com/raphaelsalaja/userinterface-wiki) | 152 web rules, some on audio feedback | Used in part: no sound on frequent actions, always paired with a visual. Its sound synthesis is the opposite of what we want |
| impeccable (installed) | 23 commands with native references | Used in part: `critique`, `bolder`, `delight`. Its iOS reference pulls toward system defaults |
| frontend-design, Anthropic (installed) | Short skill: ground the design in the subject, a list of current AI-default looks, spend boldness in one place | **Used**: its list is how we saw that the old look was a default |
| make-interfaces-feel-better (installed) | Jakub Krehel's details: press scale 0.96, optical alignment, tabular numerals, shorter exits | Used: the principles; the code is CSS |
| ecc motion-foundations, motion-patterns, motion-ui, liquid-glass-design, taste (installed) | Web motion for Next.js, SwiftUI glass, music-video editing | Skipped: nothing for React Native |
| Leonxlnx/taste-skill, ui-ux-pro-max, web-interface-guidelines, raunofreiberg/interfaces | Web sites and palettes | Skipped |

No skill anywhere covers recorded UI sound for React Native. One conflict to settle: Emil's and
Expo's skills are restraint-first (tabs never slide, no entrance animation on repeat visits),
and the brief wants more motion. Their own frequency gate resolves it: things done a hundred
times a day answer instantly and quietly, and the motion budget goes to rare moments: the 9 pm
premiere, posting, picking a genre, a streak.

### 2.2 Getting better design judgment from a model

- Generic output is a default, not a ceiling. Anthropic's writing calls it distributional
  convergence, and the fix is to name the default and commit to a concrete alternative. Telling
  a model only what to avoid moves it to the next default.
- A separate skeptical reviewer who looks at the running app beats self-critique. Anthropic's
  harness write-up found the model praises its own mediocre work, and that written criteria
  help even before the first review.
- Concrete choices beat adjectives. In Justin Wetch's blind test a rewritten skill won 21 of 28
  comparisons mostly by replacing adjectives with decisions.
- What we do with it here: (1) one written direction (part 3) with a refuse list, (2) one bold
  idea per screen with everything else native and quiet, (3) real content on every screen,
  (4) each builder screenshots its screen on a small and a large phone, (5) a different agent
  reviews those screenshots against part 3 and returns at most five findings, (6) remove one
  thing before calling a screen done.
- Questions every screen has to answer: could another app ship this with a logo swap? What is
  the one idea, and is it the biggest thing on screen? Is each empty area doing a job? Does every
  touch answer on touch-down, and can it be interrupted? Is the content real?

### 2.3 Motion, gestures, audio and haptics in Expo 58

Motion and gestures:

- Reanimated 4's `withSpring` now defaults to a heavy spring (`damping 120, mass 4, stiffness
  900`). Springs are set either by `stiffness`/`damping` or by `duration`/`dampingRatio`, never
  both. `runOnJS` is deprecated in favour of `scheduleOnRN` from `react-native-worklets`.
- The React Compiler is on, so shared values are read and written with `.get()` and `.set()`,
  never `.value`, and never during render.
- Three tools, by job: CSS transitions and keyframes for state changes and loops; shared values
  with `useAnimatedStyle` for anything a gesture, a scroll or an interruption drives;
  `entering`/`exiting`/`layout` for mounting and reflow. CSS motion ignores Reduce Motion in
  4.7.1, so it is gated by hand.
- Press feedback needs no JavaScript: Reanimated's `':active'` pseudo-selector scales a view on
  the UI thread.
- Gesture Handler 3 callbacks run on the UI thread unless `runOnJS: true` is set. Inline
  callbacks are worklets; props and `useCallback` results are not.
- Zoom transitions in expo-router are alpha with a known one-second delay, and Reanimated's
  shared element transitions are off in 4.7.1 and unsupported in Expo Go. Neither is used.
- Grain is a static noise image; gradients use `expo-linear-gradient`. Skia ships in Expo Go but
  is not needed.
- Frame rate is read with Reanimated's `PerformanceMonitor`, and judged on a release build on a
  phone. The simulator proves layout, not feel.

Audio and haptics:

- expo-audio and expo-video share one audio session. expo-video switches it to playback on every
  play, pause and mute change, which is why the old code re-set the mode before every sound and
  felt late. UI sounds now come from a pool created at launch (`keepAudioSessionActive`,
  `downloadFirst`, two voices per sound), and playing one is a single synchronous call.
- Neither library has a fade. A crossfade is a volume ramp on two `VideoPlayer`s on an
  equal-power curve, about 200 ms, driven once per frame; `muted` is never toggled mid-fade.
- Video audio does not respect the silent switch and pauses the user's music. While a video with
  sound is playing, UI samples stay quiet and only haptics fire.
- expo-haptics has presets only: five impact styles, three notification types, selection.
  Custom patterns need a development build. Haptics do nothing while the camera is active, in
  Low Power Mode, or when switched off in Settings.
- Not verified on a device: sound latency, whether the session flips are audible at loop seams,
  and how many preloaded players a phone tolerates.

### 2.4 Three apps worth learning from

- **Duolingo.** A real lesson happens inside onboarding and sign-up comes after it; moving
  sign-up back was worth about a fifth more daily users by their own account. Every animation
  has a beat even with sound off. Sound, haptics and motion each have their own switch.
  *Taken:* product before sign-up (ours plays a reel on the first screen). *Not taken:* the
  24-screen funnel and guilt notifications.
- **BeReal.** One push for everyone, a two-minute window, and friends' posts locked until you
  post. A 2024 study of teenagers found the lock reads as a fair exchange, while the public
  retake counter drew mockery. *Taken:* the lock framed as an exchange. *Not taken:* asking for
  contacts before showing anything, or any public count of failure.
- **(Not Boring) apps, Andy Works.** "Every action needs a windup": the habit checkbox is pressed
  and held, builds, and plays in reverse if released early, so it is interruptible. Sounds are
  recorded, live in one coherent world, and nearly every one is paired with a haptic because
  most phones are silenced. *Taken:* one sound world (a cinema), haptic with every sound.
  *Not taken:* sound that ignores the mute switch.

Also noted: HQ Trivia and YouTube Premieres both make the last two minutes before a shared event
feel different from the wait before it; Snapchat's lens carousel applies each option live as you
swipe, which is the model for the genre picker.

### 2.5 Sounds

Forty-eight CC0 recordings were downloaded and measured; nobody in this pipeline can hear, so
they were chosen on provenance, ratings and waveform, and need a listen. Six are used. Every
file, its source and licence are listed in `mobile/assets/sounds/CREDITS.md`.

| Sound | Recording | Where |
|---|---|---|
| shutter | a Contarex film SLR | a photo is taken |
| projector | a 35 mm Kinoton projector starting up | under the 3-2-1 leader |
| clap | a clapperboard on a shoot | the premiere starts |
| pop | a mouth pop | a genre is picked |
| stamp | a rubber stamp | your reel is posted |
| knock | three knocks on a door | you knock on a friend who has not filmed |

Left silent on purpose: changing channel in the genre picker (no verified recording of a channel
change exists as CC0, and the genre's own audio crossfading is the better sound), countdown
ticks, ordinary taps, page changes. Not found as CC0: a ticket punch, a film can closing, a
footage counter.

### 2.6 Genre previews

Each preview is an eight-second reel cut from AI-generated stills with no real people, with the
genre's own music, voice and captions. Four genres are faithful and safe in a public repo:
recap, one line, nature doc, story. Roast and TikTok voice use stand-in voices, because the
engine's real voices for them are community voice clones that cannot be published. Family Guy
and Quandale are left out of the picker until Konrad decides: their voices, characters and sound
effects are other people's property.

## 3. Direction: every day gets a premiere

![Direction comp: Home, genre picker, Friends](design-comp.png)

"Rushes" are film dailies, and the product's joke is that a day of pancakes and laundry gets cut
into a trailer and premiered at 9 pm. The interface plays that joke with a straight face: it
gives a nothing day the full studio treatment. Today's clips are a film poster with a billing
block. Genres are channels. Friends are tonight's cast. Comments are critics' quotes. The streak
sits in festival laurels. The funnier the gap between the pomp and the content, the better it
works, and the content is always the user's own dumb footage, so the interface never has to tell
a joke itself.

This fits the three things the app is. Funny: the humour is the mismatch, not a quirky UI.
Social: a premiere is something people attend together at a set time. End of day: the app is a
dark, warm room with a lit screen, opened in the evening.

### Palette

| Name | Value | Where it comes from | Use |
|---|---|---|---|
| Ink | `#14110F` | the dark of the room | ground in dark mode, text in light mode |
| Cream | `#F6EFE4` | poster paper | text in dark mode, ground in light mode |
| Cue orange | `#FF6A13` | the cue mark burned into a reel | the dot, the one main button, the countdown |
| Bulb | `#FFD23F` | marquee bulbs | billing lines, laurels, the streak (amber `#B87A00` on cream) |
| Velvet | `#5A0F1C` | the curtain | only inside glows and gradients behind posters, never a flat fill or text |
| Channel colours | one per genre | a channel ident | genre tag, the picker's room tint, the full stop of the genre name |

Channel colours: nature doc `#7FC46B`, roast `#FF5A4D`, TikTok voice `#5CB8FF`, Family Guy
`#FFC83D`, story `#B79CFF`, recap `#FF8A3D`, one line `#F6EFE4`, Quandale `#A45CFF`.

What changed and why: the old rule spent colour on orange alone, which left every screen ink and
grey. Now footage carries most of the colour (posters are full-bleed photos), each genre owns one
hue, and a warm glow (orange falling off into velvet) sits behind the hero of a screen so the dark
ground has depth. There is still exactly one orange button per screen. Light mode is the lobby by
day: cream ground, ink text, the same posters, and soft shadows where dark mode has glows.

### Type

- **TikTok Sans Bold**: big lowercase words ending in the dot, the countdown, titles on posters.
  It is the face the reels use for captions, so the app and its output look like one thing.
- **League Gothic** (SIL OFL), capitals, tracked about +4%: the billing-block face. It is used
  only for words printed on a poster: the credits, the line across its top, the words inside
  laurels. Never on a control, a section heading or a sentence, and never below 15 pt. (The comp
  above still shows it on Friends' section headings; those are TikTok Sans in the build.)
- **SF Pro**: everything that is read or pressed.

No monospace anywhere; timecode-style labels are the default this direction refuses.

### Shape

- **The poster** is the unit of content: 9:16, radius 8, a hairline cream inner edge, a deep soft
  shadow, tilted up to 2 degrees in front and up to 7 at the back of a stack. Clips, reels,
  friends and genres all appear as posters. Nothing lives in a rounded grey card.
- **Stacks and fans** give depth. Today's clips are a fanned stack with the newest on top; a
  friend row is a shelf of posters.
- **The dot** is still the only orange circle and still the full stop of the big words.
- **Pills** for controls: the 56 pt orange main button, quiet chips at 36 to 44 pt.
- **Grain and glow**: one tiled noise texture at 6 to 8% over dark grounds, and one radial glow
  behind the hero. Both are static images, so they cost nothing per frame.
- No dashed placeholder frames and no empty surfaces. An empty state shows a poster waiting for
  its picture and says what to do.

### Motion

Content cuts; objects spring. A film edit is instant, and a poster or a ticket has weight.

| Kind | Setting |
|---|---|
| Press in | scale to 0.96 in 80 ms, with the haptic in the same frame |
| Press out, snaps, page settles | spring, stiffness 420, damping 34, mass 1 (no overshoot, settles in about 200 ms); a flick passes its velocity in |
| Objects landing (a clip joining the stack, a stamp, a poster coming forward) | spring, stiffness 260, damping 20, mass 1 (one small overshoot) |
| Content swaps (words, labels, counts) | 120 to 160 ms, ease-out `cubic-bezier(0.22, 1, 0.36, 1)` |
| Screen-level changes | 220 to 280 ms, same curve |
| Ceiling for anything a tap starts | 300 ms |

- Everything runs on the UI thread: gestures are worklets, transforms and opacity only.
- Nothing locks input. A second tap or a drag retargets the animation that is running.
- Drags are followed 1:1 and released with their own velocity.
- The countdown moves one thing: the seconds digit rolls (120 ms). In the last hour the glow
  behind it breathes; the last ten seconds become the full-screen leader. The 3-2-1 leader is the
  only long animation in the app, and a tap skips it.
- Reduce Motion: cross-fades instead of travel, no tilt, no breathing glow.

### Sound

- Recorded foley from a cinema and a camera, nothing synthesized, six sounds at most.
- An ordinary tap gets a haptic and no sound. A sound marks an event: a photo taken, a channel
  changed, a reel posted, the premiere starting.
- The sound, the haptic and the visual landing fire on the same frame.
- UI sounds use the ambient audio session: silent with the ringer switch off, mixed under the
  user's own music, and quieter than reel audio.
- In the genre picker the genre's own audio is the sound design. Changing channel crossfades it
  over about 200 ms.
- A slot with no good recording stays silent.

### On each screen

| Screen | The one bold thing | Everything else |
|---|---|---|
| Onboarding 1 | a boring camera roll is cut into a playing reel before any words are read | the wordmark and one button |
| Onboarding 2 to 8 | each page's words get a live picture of what they describe | same dot, same progress bar |
| Genre picker | a channel flipper: one poster in focus playing with sound, neighbours peeking, the room tinted in the channel's colour | name, one line in the genre's voice, pick stamp |
| Home, before 9 pm | tonight's poster made from today's clips, with the countdown glowing above it | cast line, add button |
| Home, last 10 s | the leader takes over the screen | nothing |
| Friend reels | the reel | genre tag in its colour, one critic quote, actions |
| Camera | the viewfinder | take counter, clip stack, shutter |
| Friends | tonight's cast as a shelf of posters | no-shows as plain rows with Knock |
| Profile | your filmography as posters, streak in laurels | settings stay native |
