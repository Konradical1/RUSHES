# RUSHES app

The iPhone app for RUSHES: your phone is full of your day and nobody sees it, so every night it becomes a 20 second
reel. The app gathers today's photos and videos from the camera roll, you check them, and the Dell worker makes the
reel with the engine. The contract is `../docs/superpowers/specs/2026-12-01-rushes-real-backend-design.md`; the look
(palette, type, posters, motion, sound) is part 3 of `../docs/design-research.md`.

Expo SDK 58, Expo Router with native tabs, TypeScript. Routes live in `src/app`.

## What is real

Everything: Sign in with Apple and Google (plus a password sign-in in dev builds for the seeded test accounts),
profiles, friends, reels, likes, comments, reports and blocks are Supabase rows (`src/data/store.tsx`). The roll is
the camera roll (`src/lib/roll.ts`). Making a reel creates a job, uploads up to 24 items (12 of the day, 4 more for each missed day since your last reel) to the bucket and waits for
the worker (`src/lib/make.ts`). The 9 pm and daytime reminders are local notifications (`src/lib/notify.ts`).

## Daily Replay and Board

The reminder fires at 21:00 New York time. It opens `rushes://replay?day=YYYY-MM-DD` for that contest.
Board → Daily Replay opens the latest completed day with a ranked entry. The date arrows skip missed days.
A replay reads the current standings for the date, including late judging and moderation changes.
Photo notes come from the existing judge call. Older entries use the original reaction.

Apply `20261218000000_daily_replay.sql` and `20261218000100_board_pages.sql` before rolling out the
`contest` function and the new app. The previous app still calls `board`. The new `board_page` serves
50 visible positions per page, including the total and the user's position for direct jumps. Keep the
page size in sync with `src/lib/boardPages.ts`. Run `npm test` here and in `../supabase/tests` for
notification dates, replay visibility, page boundaries, ties and blocks.

## Setup

Copy `.env.example` to `.env` and fill in the Supabase URL and anon key and the two Google client ids. The full
one-time setup (project, bucket, Google and Apple) is in `../docs/setup.md`. A debug build with no `.env` still opens
and says "not connected" on the sign-in page; a release build without the Supabase values (on Android, and the Google
web client id) stops (`app.config.js`).

## Assets

- `assets/previews/`: an eight-second reel and poster per style, made by `engine/tools/preview.mjs` from AI-generated
  stills (`src/data/previews.ts`). Styles without one (Quandale, new engine styles) show a colour card.
  Sources and licences: `assets/previews/CREDITS.md`.
- `assets/clips/`: four stills for the onboarding pictures.
- `assets/sounds/`: three recorded CC0 samples (shutter, pop, stamp) and the synthesized replay chime, played through `src/lib/feedback.ts`.
  Sources: `assets/sounds/CREDITS.md`.

## Run it

Sign in with Apple, Google sign-in and background uploads need a development build (not Expo Go), so Xcode and
CocoaPods.

```sh
npm install
LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 npx expo prebuild -p ios --clean
xcodebuild -workspace ios/RUSHES.xcworkspace -scheme RUSHES -configuration Debug \
  -sdk iphonesimulator -derivedDataPath ios/build CODE_SIGNING_ALLOWED=NO build
xcrun simctl install booted ios/build/Build/Products/Debug-iphonesimulator/RUSHES.app
npx expo start --dev-client   # Metro
xcrun simctl launch booted com.konradfischer.rushes
```

`npx expo run:ios` does the same in one step when it can find the Simulator. On the simulator, use the dev sign-in
on the sign-in page with a test account from `../supabase/seed-test-users.mjs`. `ios/` is generated and not
committed. Change `.env` and the native project needs a new prebuild (the Google URL scheme comes from it).

Android (JDK 17 and the Android SDK; `google-services.json` from Firebase next to this file for push):

```sh
LANG=en_US.UTF-8 LC_ALL=en_US.UTF-8 RUSHES_BUILD=<build number> npx expo prebuild -p android --clean
cd android && ./gradlew :app:assembleDebug -PreactNativeArchitectures=arm64-v8a
adb install -r app/build/outputs/apk/debug/app-debug.apk
./gradlew :app:bundleRelease   # the Play upload, app/build/outputs/bundle/release/app-release.aab: every ABI, Play splits them
./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a,armeabi-v7a   # an APK to hand out
```

RUSHES_BUILD is the versionCode: Google Play refuses one it has seen. The APK to hand out is
`app/build/outputs/apk/release/app-release.apk`, with the 32- and 64-bit ARM code only (nearly every phone; x86 is for
emulators): 82 MB for build 23, where the bundle with all four is 106 MB. Release is signed with the upload key from
`~/.rushes-android/keystore.properties` (or the file `RUSHES_ANDROID_SIGNING` names), with `storeFile`,
`storePassword`, `keyAlias` and `keyPassword`; a release build without them stops (`plugins/with-android-signing.js`),
and debug builds need none. An emulator looks for Metro at 10.0.2.2: `adb reverse tcp:8081 tcp:8081` and set the dev
server to `localhost:8081` in the dev menu. `android/` is generated and not committed.

## The reel maker on the phone (words only, on phone)

**On unless turned off:** every prebuild links the maker in. A prebuild run with `RUSHES_LOCALREEL=0` leaves it out: the app then has no `LocalReel` module and only "our server" can be chosen (`app.config.js`).

The LocalReel Swift package (`localreel/`, its own README) is linked straight to the app target, as RUSHES Lab links
it, and `native/LocalReelModule.swift` is the Expo module over it (`LocalReel`, used by `src/lib/localreel.ts`). It
is an inline module: `experiments.inlineModules.watchedDirectories: ['native']` in app.config.js compiles `native/`
into the app target, so there is no pod for it. `plugins/with-local-reel.js` does the rest at prebuild:

- runs `localreel/scripts/build-bundle.sh` (the engine's JS bundle, needs node) and `STORE=1
  localreel/scripts/pack-engine-root.sh` (the App Store engine root, needs node and ffmpeg), and stops the prebuild
  when either output is missing;
- adds `localreel` as a local Swift package and its `LocalReel` library to the app target (Xcode embeds the package's
  resource bundles: the engine bundle and the fonts);
- copies `localreel/assets-local/engine-root-store` into the app as a folder (about 16 MB: the CC0 / CC BY recap
  and roast tracks and the bleep). Never `engine-root` (Splice stems, risers, leaks: dev builds only);
- adds `BGTaskSchedulerPermittedIdentifiers` (`<bundle id>.make.*`, the make's continued-processing task) and
  `NSSpeechRecognitionUsageDescription` to Info.plist.

No key is in the app: the voice goes through `supabase/functions/voice` with the user's token. llama is never linked
(Package.swift adds it only when the build's environment has `LOCALREEL_LLAMA=1`: do not export it in a shell that
builds the app). The minimum stays iOS 16.4; a phone below iOS 26 gets `supported()` = "needs iOS 26". Prebuild,
`--clean` or not, gives the same project, so the build steps under "Run it" are unchanged. On 2026-12-09 a clean
Debug simulator build took 160 s and a Release device build 156 s; the Release app went from 68 MB to 93 MB (the
16 MB root, 2.7 MB of package bundles, about 6 MB more code).

## Check it

```sh
npm run typecheck   # tsc --noEmit
npm test            # node --test src/lib/ (reel times, age, username and pick rules)
```
