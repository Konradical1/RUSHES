# RUSHES app: design for the first build

Date: 2026-11-30. Decisions are Konrad's unless marked (default).

## 1. What this build is

The first runnable iPhone app for RUSHES, in `mobile/`, next to `engine/`. It is the whole
app surface working on fake data: onboarding, the home feed, the camera, friends and profile.
It has no server, no accounts and makes no reels. Those come after Konrad has held it.

RUSHES in one line: you film dumb stuff all day, the app cuts it into a 20 second reel, and
everybody's reel premieres at the same time every night. It is a social app for teenagers,
built to post from, with friends inside it.

In this build:

- Onboarding, eight pages, about a minute, animated (section 6).
- Home: a full-screen vertical feed whose first page is your own day (section 5).
- Camera: real capture with `expo-camera` into today's clip list (kept on the phone only).
- Friends, a friend's page, your profile: fake data.
- Reactions, comments, share sheet, report and block: working locally.

Not in this build (do not stub, scaffold or leave hooks for these):

- Sign in with Apple, any backend call, push delivery, reel generation, contacts lookup.
- Android polish. iOS is the target. Do not break Android on purpose, do not spend time on it.

## 2. Stack

- Expo SDK 58 (`expo@58.1.0`), React Native New Architecture, TypeScript strict.
- Expo Router with **native tabs** (the real system tab bar, which carries the iOS 27 glass look).
- Styling: plain `StyleSheet` plus the theme in section 4. No NativeWind, Unistyles, Tamagui or
  component kit.
- `react-native-reanimated` and `react-native-gesture-handler` for motion.
- `expo-video` (reels), `expo-image`, `expo-camera`, `expo-media-library`, `expo-haptics`,
  `expo-audio` (UI sounds), `expo-symbols` (SF Symbols), `expo-glass-effect`, `expo-blur`,
  `expo-font`, `expo-notifications` (permission prompt only), `expo-sharing`,
  `expo-image-picker` (the system photo picker), `expo-linear-gradient` (scrim under text on
  video), `@expo/ui` (native date picker and menus), `expo-splash-screen`,
  `@react-native-async-storage/async-storage`.
- State: one React context (`src/data/store.tsx`). No state library.

SDK 58 and iOS 27 are newer than most model training data. **Check every Expo API against the
v58 docs (https://docs.expo.dev/versions/v58.0.0/ and https://docs.expo.dev/router/) before
using it.** If the docs and this spec disagree on an API name, the docs win; if they disagree
on behaviour the user sees, this spec wins.

Known environment facts (measured on this Mac, 2026-11-30): Node 26.11, npm 11.20, Xcode 27.2,
CocoaPods installed, iPhone 17 simulator on iOS 27.0 booted (UDID
`20F4E36F-9D1F-4F9C-AA71-725D33B8B5B9`). No watchman, bun or EAS CLI. Expo Go may lag SDK 58, so
use a development build. On an earlier Expo 54 project `expo run:ios` failed on Xcode 27 because
the Simulator app was renamed; if it fails here, build with `xcodebuild -sdk iphonesimulator`
and install with `xcrun simctl install`.

## 3. Rules for everyone writing code here

- The repo is **public**. Never commit keys, `.env`, real photos or videos of people, or
  anything from `engine/out`, `engine/work`, `engine/cache`.
- No API keys in the app, ever. The app will talk to our own server later; the server holds keys.
- Build the least that does the job. No abstraction with one user, no config for a value that
  never changes, no file "for later". Fewest files that stay readable.
- Fonts are bundled, never fetched from a font CDN.
- A GateGuard hook refuses the first Bash command and the first Write of each new file. State
  the facts it asks for and retry the same call; the retry passes. Edits are not blocked.
- Do not commit. The orchestrator commits and pushes.
- Do not add a dependency that is not in section 2. If you believe one is needed, say so in
  your report instead.

### Must hold on every screen (from the reference videos, `docs/video-notes.md`)

- **Text size**: works at the largest Dynamic Type setting. Body text scales; big display text
  is capped with `maxFontSizeMultiplier` so it never pushes the main button off screen. Nothing
  is clipped.
- **Light and dark**: both look deliberate. Video surfaces are dark in both.
- **Every permission can be denied**: camera, microphone, photos, notifications. Each denied
  state says what is off and offers "Open Settings". No dead ends, no crash.
- **Double taps**: a main button cannot fire twice.
- **Leaving and coming back**: video pauses when the app goes to the background and when the
  screen loses focus. Countdowns are computed from the clock on every tick, never from a stored
  timer, so a time zone change or three days away still shows the right time.
- **Quitting onboarding halfway** resumes on the same page.
- **Hostile input**: usernames reject emoji, spaces-only and anything over 20 characters;
  comments are trimmed and capped at 300 characters; a paste of 5,000 words cannot break layout.
- **Things that fail to load** (a video, an image) show a quiet placeholder, not a blank.
- **Portrait only.** The app is not resizable-aware yet; lock orientation the way the v58 docs
  say works on iOS 27.
- **Accessibility**: every control has a label, tap targets are at least 44 pt, text contrast
  is at least 4.5:1, and Reduce Motion swaps morphs for cross-fades.

## 4. Look

Konrad picked the "film stock orange" set from `rushes-colors.html`: orange, warm ink, cream,
with TikTok Sans Bold as the wordmark face (the same face the reels use for captions).

### Colour

| Token | Dark | Light | Use |
|---|---|---|---|
| `bg` | `#14110F` | `#F6EFE4` | screen background |
| `surface` | `#211C19` | `#FFFBF4` | cards, fields, sheets |
| `text` | `#F6EFE4` | `#14110F` | main text |
| `textMuted` | `#A69E94` | `#6B635A` | supporting text |
| `line` | `rgba(246,239,228,0.14)` | `rgba(20,17,15,0.12)` | hairlines |
| `accent` | `#FF6A13` | `#FF6A13` | fills, the dot, the countdown on dark and on video |
| `onAccent` | `#14110F` | `#14110F` | text on an orange fill |
| `accentText` | `#FF6A13` | `#B8430A` | orange text on the plain background, including the countdown (4.8:1 on cream) |
| `yellow` | `#FFD23F` | `#B87A00` | streak flame (amber on cream so it stays visible; bright yellow on video) |
| `red` | `#FF3B30` | `#FF3B30` | recording, destructive |

Video chrome (anything drawn over a playing reel or the viewfinder) always uses the dark set.
Orange is spent on three things only: the dot, the one main button on a screen, and the
countdown. Everything else is ink, cream and system materials.

### Type

- **Display**: TikTok Sans Bold (copy `engine/assets/fonts/TikTokSans-Bold.ttf` and its
  `OFL.txt` into `mobile/assets/fonts/`). Used for big words, the countdown, the wordmark and
  screen titles. Big words are lowercase and end in a full stop.
- **Everything else**: the system font (SF Pro), so native bars and sheets match.
- Scale (pt): display 64 / 48 / 34, title 22, body 17, subhead 15, caption 13. Display
  line-height 0.95 to 1.0, letter-spacing -1 at 48 and above.
- Countdown digits sit in fixed-width boxes so the time does not jitter as digits change.

### Shape and motion

- Spacing on a 4 pt grid: 4, 8, 12, 16, 24, 32. Screen side padding 20.
- Radius: 14 for cards and fields, full pill for buttons and chips.
- One main button per screen: full-width orange pill, ink text, 56 pt tall, bottom of the
  screen above the safe area.
- Morphs use springs (roughly damping 16, stiffness 180); fades are 220 ms.
- Use system components wherever one exists: native tab bar, native headers, native form
  sheets, context menus, the share sheet, the date picker. Do not redraw them.
- Liquid glass (`expo-glass-effect`) only for controls that float over video: the countdown
  pill and the camera's round buttons. Fall back to a blur when glass is unavailable.

### Voice

Screens are quiet; the words are not. Big words and notifications are lowercase, short and
teasing. Buttons and settings are plain sentence case and say exactly what they do. No emoji
in the interface. Never joke in an error or a permission explanation's factual part.

## 5. Screens

Three tabs: **Home**, **Camera**, **Friends**. SF Symbols `house.fill`, `camera.fill`,
`person.2.fill`.

### Home (`(tabs)/index`)

A vertical pager; each page is exactly the screen height.

- **Page 1, your day.**
  - Before tonight's premiere: small "tonight's premiere in", the countdown in display type,
    "4 clips so far", a row of today's clip thumbnails ending in a plus tile that jumps to
    Camera, and a hint at the bottom that friends are below. Wordmark top left, streak (flame,
    yellow, number) and your avatar top right; the avatar opens Profile.
  - With no clips yet: big words "nothing yet." and "film something. anything." and the plus.
  - After the premiere (you have a reel): your reel plays full screen, with "Remake" and the
    main button "Post".
- **Pages 2 onward, friends.** One reel per page, full bleed, looping, muted until tapped.
  Bottom left: avatar, username, style and "last night" or "tonight". Right side, stacked:
  heart with count, comment with count, share. Top centre: a glass pill with the countdown and
  your streak; tapping it scrolls back to page 1.
- **Post-to-see lock.** If you have no reel for the latest premiere, friend pages are blurred
  and paused, with big words "post to see." and the line "your friends' reels unlock when yours
  exists." and a button "Open camera".
- Only the page on screen plays. Leaving the tab or the app pauses it.
- Heart: tap toggles, with a light haptic. Double-tap on the video also likes.
- Comment opens a native form sheet (`comments/[reelId]`) with the thread, a text field, and a
  long-press menu on each comment with Report and Block.
- Share opens the system share sheet for the reel file.
- A "more" menu on each friend reel: Report reel, Block user. Blocking hides that user's reels
  and comments for this session.

### Camera (`(tabs)/camera`)

- Full-screen vertical viewfinder. Tap the shutter for a photo, hold for a clip (max 15 s, a
  ring fills around the shutter while recording). Flip button. No filters, no editing.
- A strip of today's clips above the shutter; tap one to preview it with a Delete button.
- A photo-library button adds items already shot today (system picker).
- When "the moment" is active (the everyone-at-once buzz), a pill at the top shows
  "film now" and the time left out of two minutes.
- Denied camera or microphone: big words "no camera." plus what to turn on and "Open Settings".
- An incoming call, alarm or lock while recording ends the clip cleanly and keeps what was shot.

### Friends (`(tabs)/friends`)

- Native large title "Friends" with a search field.
- "Invite friends": the main button; opens the share sheet with an invite line (no real link
  yet, so the text says the link is coming, in voice).
- Requests section (Accept / ignore).
- "In tonight's premiere": friends with clips today, each with avatar, name, "6 clips today"
  and streak.
- "Nothing yet today": friends with no clips, each with a Nudge button (haptic, changes to
  "Nudged").
- A row opens that friend's page (`user/[id]`): avatar, name, streak, and a three-column grid
  of their past reels (9:16 tiles); a tile opens the reel full screen.

### Profile (`profile`, pushed from the Home avatar)

- Your avatar, username, streak, and a grid of your reels.
- "This week's trailer" and "2026: the trailer": two progress rows (days collected).
- Settings list: Style ("Surprise me" by default, or pick one of the eight styles),
  Notifications, Privacy (opens a short plain-language screen: in this build nothing leaves
  the phone), Blocked users.
- "Demo" section, clearly labelled, for testing this fake-data build: "I have a reel tonight"
  switch (drives the lock), "It's after the premiere" switch, "Start the moment" button,
  "Replay onboarding".

## 6. Onboarding (`onboarding`)

One screen holding eight pages, because elements live across pages. Shown until finished; the
current page is saved so quitting resumes there.

**The idea: big words and one dot.** Each page is two or three huge lowercase words. The
orange dot is the full stop at the end of them. On every page the dot leaves the sentence to
do one job, then on the next page it comes back as the full stop. It is one element that never
unmounts. Words change with a per-word stagger (old words slide up and out, new ones rise in).
Every morph gets a light haptic and a small pop sound; the photo page adds a shutter click and
the premiere a riser. Sounds follow the silent switch.

Progress: eight thin segments along the top, like stories. Filled ones are orange (ink on the
orange premiere page).

Sign-up comes **last**, after the reel, because asking for an account before showing value
costs sign-ups (reference video 5). The age question comes before anything is read from the
phone, because of the under-13 rule (reference video 4).

| # | Big words | Small line | The dot's job | Control |
|---|---|---|---|---|
| 1 | rushes. | your day, cut into a trailer. you did nothing. | pulses like a record light | "ok go" |
| 2 | film. cut. premiere. | dumb stuff, all day / we do that part / 9 pm. everyone's at once. | splits into three bullets, one per word | "Got it" |
| 3 | how old are you. | we have to ask. it's the law, not us. | drops to underline the picker | native date picker, "That's me" |
| 4 | brace yourself. | we're about to go through your camera roll. last 7 days only. | opens into a lens ring; allowed photos fly in around it | "Allow photos" |
| 5 | pick your poison. | tap the ones you'd actually post. | stamps onto each reel you tap | four sample reels, "These ones" |
| 6 | one buzz a day. | everyone gets it at the same moment. you get two minutes to film whatever you're doing. | sits on a corner like a badge and shakes | "Allow notifications", "Not now" |
| 7 | 3. 2. 1. | (none) | floods the whole screen orange, digits in ink, then the reel plays | "Keep it" after the reel |
| 8 | name yourself. | this is how friends find you. | becomes the text cursor | username field, "Start my streak" |

Exit: the dot shrinks toward the top of the screen as Home appears (it lands where the
countdown pill lives).

Details:

- Page 3: under 13 shows "come back at 13." and "rushes is for 13 and up. nothing was saved."
  with no way forward, and nothing is stored. The date picker opens around 2010, never today.
- Page 4: the reel "starts cutting" when photos are allowed (in this build, a 6 second timer
  and a sample reel). If denied: "fine. be mysterious." and "film clips in the app instead.
  you can turn photos on later in Settings." with "Keep going". Only read photos from the last
  seven days, at most eight, and only to show them on this page.
- Page 5: zero taps is allowed; the button then reads "Surprise me".
- Page 7: if the reel is not ready, the count holds on 1 with "still cutting. your week was a
  lot." instead of a spinner.
- Page 8: username rules from section 3. A line under the button: "By continuing you agree to
  the Terms and Privacy Policy." (plain text for now).
- A back swipe or back button goes to the previous page, except from page 7 onward.

## 7. Data (fake, in `src/data/`)

```ts
type Style = 'recap' | 'oneline' | 'nature' | 'story' | 'quandale' | 'familyguy' | 'tiktokvoice' | 'roast';
type User = { id: string; username: string; color: string; streak: number; clipsToday: number };
type Comment = { id: string; userId: string; text: string; at: number };
type Reel = { id: string; userId: string; style: Style; video: number /* require() */;
              premiere: 'tonight' | 'lastNight' | string /* ISO date for older */;
              likes: number; likedByMe: boolean; comments: Comment[] };
type Clip = { id: string; uri: string; kind: 'photo' | 'video'; at: number };
```

- About eight invented friends with plain lowercase usernames; avatars are a coloured circle
  with the first letter. No stock photos of people.
- Sample reels: five small synthetic 9:16 clips made with ffmpeg in the brand colours
  (`mobile/assets/reels/`, 540x960, about 4 s, under 400 KB each). Never real footage.
- The premiere is 21:00 local time. `src/lib/premiere.ts` has `nextPremiere(now)`,
  `lastPremiere(now)` and `formatCountdown(ms)`; `premiere.test.ts` checks them (run with
  `node --test`), including just before, at and just after 21:00 and a day rollover.
- Persist with AsyncStorage: onboarding page and done flag, username, birthday, liked styles,
  chosen style. Today's clips, likes and comments live in memory.

## 8. Files and who owns them

```
mobile/
  app.json  package.json  tsconfig.json
  assets/fonts/  assets/reels/  assets/sounds/
  src/app/_layout.tsx              foundation
  src/app/(tabs)/_layout.tsx       foundation
  src/app/(tabs)/index.tsx         home
  src/app/comments/[reelId].tsx    home
  src/app/reel/[id].tsx            home   (full-screen single reel, used by grids)
  src/components/home/*            home
  src/app/(tabs)/camera.tsx        camera
  src/components/camera/*          camera
  src/app/(tabs)/friends.tsx       friends
  src/app/user/[id].tsx            friends
  src/app/profile.tsx              friends
  src/app/privacy.tsx              friends
  src/components/friends/*         friends
  src/app/onboarding.tsx           onboarding
  src/components/onboarding/*      onboarding
  src/theme.ts                     foundation  (tokens, useTheme)
  src/components/ui.tsx            foundation  (Text, Button, Avatar, BigWords, Countdown, Screen)
  src/components/ReelVideo.tsx     foundation  (one looping, pausable reel player)
  src/data/types.ts mock.ts store.tsx   foundation
  src/lib/premiere.ts premiere.test.ts feedback.ts   foundation (feedback = haptics + sounds)
```

Screen builders may read everything and write only their own files. If a shared file needs a
change, make the smallest additive edit and list it in the report.

## 9. Before TestFlight (not this build)

Privacy policy and terms pages; Sign in with Apple; server with row-level security and no keys
in the app; report and block that reach a human; account deletion; rate limits; spending caps
on the server and AI keys; no face recognition of people in clips; the under-13 stop must
survive a relaunch (store a non-identifying flag) so the age cannot simply be re-entered.
