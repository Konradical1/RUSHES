# RUSHES

**Your day, cut into a 20-second reel. Every night.**

RUSHES is an iPhone app that nudges you to film small moments during the day. Each night it turns your camera roll into a short highlight reel, cut to music in one of four styles:

- **You recap**: plain captions that say what you did ("you got donuts at 7 am"), cut to the beat.
- **Nature documentary**: an old British narrator says what you and your friends are doing, with total seriousness.
- **Storytime**: a friend's voice tells you your week back.
- **One line**: clips cut to music, with a single caption on the strangest one.

Built solo for The Academy SF's Discord challenge.

## How it works

The AI never edits video. It writes notes on each photo and clip, then fills in an edit plan from a style formula. Code does all the cutting and rendering.

```
camera roll → describe (Claude Haiku) → story (Claude Sonnet) → narrator (ElevenLabs) → trim → one ffmpeg render
```

- **About 35–45 s** from camera roll to finished reel on a full day; under 20 s on a thin day.
- **About 2–6 cents** of AI per reel.
- **Private by design**: only small frames leave the phone, GPS becomes a vague label like "place B", and anything sensitive is left out.

The engine lives in [`engine/`](engine/). Its [README](engine/README.md) has the commands, the formulas and every measurement.

## Status

| | |
|---|---|
| Reel engine (one command, runs on a home server) | ✅ done |
| Backend: Supabase logins, database, access rules, presigned media ([`supabase/`](supabase/)) | ✅ built, not deployed yet |
| Dell worker: takes jobs, runs the engine, uploads the reel ([`engine/worker/`](engine/worker/)) | ✅ built, not deployed yet |
| iPhone app on real data: sign in, camera roll, friends, real reels ([`mobile/`](mobile/)) | ✅ builds for the simulator |
| TestFlight / App Store | goal: Dec 20, 2026 |

## Running it

```
iPhone app (mobile/) -> Supabase (auth, rows, Edge Functions) -> bucket (Cloudflare R2)
                                    ^                                  ^
                                    +---- Dell worker (engine/worker/) +
```

1. One-time setup, in order: [`docs/setup.md`](docs/setup.md) (Supabase project, bucket, Google and Apple sign-in,
   `mobile/.env`, `engine/.env`, test accounts).
2. Worker: `cd engine && node worker/worker.mjs` on the Mac, or `worker\start-worker.ps1` on the Dell
   ([its README](engine/worker/README.md)).
3. App: [`mobile/README.md`](mobile/README.md).

Goals for Dec 20: 300 users, 2,000 highlight reels, 30% of users making 3 or more a week, a friends feed, and "2026: The Trailer".

Progress updates every Sunday.
