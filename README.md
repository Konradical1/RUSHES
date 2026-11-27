# RUSHES

**Your day, cut into a 20-second reel. Every night.**

RUSHES is an iPhone app that nudges you to film small moments during the day. Each night it turns your camera roll into a short highlight reel, cut to music in one of two styles:

- **Nature documentary**: an old British narrator studies you and your friends like wildlife.
- **Funny recap**: bold captions cut to the beat.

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
| Server API | next |
| iPhone app and UI | after that |
| TestFlight / App Store | goal: Dec 20, 2026 |

Goals for Dec 20: 300 users, 2,000 highlight reels, 30% of users making 3 or more a week, a friends feed, and "2026: The Trailer".

Progress updates every Sunday.
