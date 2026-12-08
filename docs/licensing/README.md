# licensing

Konrad, 2026-12-07:

> Hey, double-check any new features or genres. Make sure the licensing is good, because I don't want to have to spend time making Family Guy cool and funny and then not be able to publish it. That sucks.

Family Guy was built, tuned and then removed because its characters (Fox/Disney) and the cloned voices of its actors can never be licensed for an App Store app. Check licensing **before** building, not after.

## the check, for every new genre, feature or asset

Before any work on it, answer these and add a row to [assets.md](assets.md):

1. **What third-party thing does it use?** Music, sound effects, voices, fonts, images, characters, video overlays, models, names.
2. **Who owns it, and what licence lets RUSHES use it?** Link the licence or terms. "It's on the internet" or "everyone on TikTok uses it" is not a licence.
3. **Does the licence allow commercial use inside an app that makes videos for other people?** CC BY-NC, CC BY-ND, "personal use only" and free-plan output fail this.
4. **Does it copy a real person or a franchise?** A cloned voice of an actor, a character's look or name, a celebrity's ad-lib, a show's theme or sting: no, whatever the licence of the tool that made it. A style or an archetype (a nature documentary narrator, a fight announcer) is fine with an original voice.
5. **Is a credit line required?** Then it goes in the asset's `CREDITS.md` and the report's `music_credit` / `sound_credits`, and the app must show it.
6. **Can it be in the public repo?** Paid or private assets (Splice, anything with unclear rights) live only in gitignored `*-local` folders and never get committed.

If any answer is "not sure", it is not cleared: ask Konrad before building on it.

## safe sources

- **Splice** (Konrad's paid plan): sounds and Stacks exported with credits may be used in "creative works ... social media videos", commercial use included, perpetual, survives cancelling ([terms](https://splice.com/terms) 2.3.1.3). Never hand out the raw loops or stems on their own, never in a sample pack, never for AI training (2.3.1.4). Keep them gitignored.
- **CC0, public domain, CC BY 4.0** music and sounds, with a credit row (`engine/assets/music/CREDITS.md`, `engine/assets/sfx/<genre>/CREDITS.md`).
- **OFL** fonts, with their licence file in `engine/assets/fonts/`.
- **Voices:** ElevenLabs premade voices and its Voice Library (shared by the voice's own owner; commercial use needs a paid plan), Fish Audio's own "Fish Official" voices on a paid plan, and Kokoro (Apache-2.0, local). A community voice on Fish named after or cloned from a real person or a character is not cleared.
- Sounds made by ffmpeg recipes in the code (bleep, riser, genre synths) are our own.

## files here

- [assets.md](assets.md): every third-party asset RUSHES uses, its licence and its status (cleared, needs a paid plan, blocked, unknown).
