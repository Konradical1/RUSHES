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

## Setup

Copy `.env.example` to `.env` and fill in the Supabase URL and anon key and the two Google client ids. The full
one-time setup (project, bucket, Google and Apple) is in `../docs/setup.md`. A build with no `.env` still opens and
says "not connected" on the sign-in page.

## Assets

- `assets/previews/`: an eight-second reel and poster per style, made by `engine/tools/preview.mjs` from AI-generated
  stills (`src/data/previews.ts`). Styles without one (Quandale, Family Guy, new engine styles) show a colour card.
  Sources and licences: `assets/previews/CREDITS.md`.
- `assets/clips/`: four stills for the onboarding pictures.
- `assets/sounds/`: three recorded CC0 samples (shutter, pop, stamp), played only through `src/lib/feedback.ts`.
  Sources: `assets/sounds/CREDITS.md`. Nobody has listened to them yet.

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

## Check it

```sh
npm run typecheck   # tsc --noEmit
npm test            # node --test src/lib/ (reel times, age, username and pick rules)
```
