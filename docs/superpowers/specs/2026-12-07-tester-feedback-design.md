# Tester feedback and kept clips (build 4)

Konrad's ask, 2026-12-07: build 4 is about making the reels good. Beta testers need to tell us what is wrong with a reel, inside the app, in a form the Studio can act on; and a tester who wants to can let us keep a day's clips so the Studio can re-make that day again and again.

## What the tester sees

1. **"how was it?" card** after the first full watch of their own reel (once per reel, remembered on the phone; skippable, and reachable later from the reel). A 1 to 5 rating (one tap is enough to send), quick chips, an optional text box, and one line under them: "bug or crash? take a screenshot and tap Share Beta Feedback." (TestFlight's own tool; we build nothing for it).
   Chips (ids are stored, words are shown): `too_fast` "too fast", `too_slow` "too slow", `wrong_clips` "wrong clips", `missed_best` "missed the best part", `cringe_words` "words were cringe", `music_off` "music off", `voice_off` "voice off", `loved_it` "loved it".
2. **Notes pinned to a moment.** On the player of the tester's own reel, a flag button. Tap: the reel pauses and a text box opens; the note is saved with the second it was made at. Any number of notes, any time, on any of their reels. A **notes** list on the reel screen shows the card answer and every note (tap a note to seek there), with delete. Private: only the author and Konrad (service role) can read them; never shown to friends; separate from comments.
3. **Share this day's clips** switch on the style screen, right above the make button: "share these clips to help make RUSHES better". Off by default, off again for every make. While a reel made with it on exists, the notes list says "you shared this day's clips" with "stop sharing", which deletes them. The switch must be chosen before the make because the worker deletes the uploads as soon as the reel is made (privacy policy), so they cannot be kept after.

## Shared contract (all three parts build against exactly this)

Migration `supabase/migrations/20261208000000_feedback.sql` (renumber at deploy if the remote has a later one):

```sql
create table public.feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  reel_id uuid not null references public.reels on delete cascade,
  at_s numeric check (at_s >= 0),              -- null: the "how was it?" answer for the whole reel; set: a note at that second
  rating int check (rating between 1 and 5),   -- only on the whole-reel row
  chips text[] not null default '{}',          -- only on the whole-reel row; ids above
  text text check (char_length(text) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (at_s is null or (text is not null and char_length(btrim(text)) > 0 and rating is null and chips = '{}'))
);
create unique index feedback_one_card on public.feedback (reel_id, user_id) where at_s is null;
```

RLS: a signed-in user selects, inserts, updates and deletes only rows with `user_id = auth.uid()`, and inserts/updates only for a reel whose `reels.user_id = auth.uid()`. Explicit grants to `authenticated` (new tables get none by default). The app writes the card with an upsert on the partial unique index through an RPC `save_card(reel uuid, rating int, chips text[], text text)` (security invoker is fine; it does the `on conflict (reel_id, user_id) where at_s is null do update` and sets `updated_at`), and notes with plain `insert`/`delete` on the table.

Jobs:

```sql
alter table public.jobs add column keep boolean not null default false;  -- the tester said share these clips
alter table public.jobs add column kept_at timestamptz;                  -- set by the worker once the copies are in keep/
```

RPC `set_keep(job uuid, on boolean)` (security definer, only the job's owner, any status): sets `keep`. The app calls it right after it has the job id (open_job or create_job) when the switch is on, and with `false` from "stop sharing" (the app finds the job by `jobs.reel_id`, which the owner can already read).

Storage: kept clips live at `keep/{user_id}/{job_id}/{nn}.{ext}` in the `rushes-media` bucket, plus `keep/{user_id}/{job_id}/items.json` (the job's `items` with `taken_at`, kind, ext, and the job's day and genre).

## Server (worker, account function, policy)

- Worker `handleJob`: just before it drops the raw uploads, it re-reads `jobs.keep` for the job (it may have been set after the claim). If true, it uploads its local copies of every item it used or was given (they are already on disk for the engine) to `keep/...` plus `items.json`, then sets `kept_at = now()`. A failed copy is logged and the job still finishes; nothing is retried forever.
- Worker sweep (in the same loop that already sweeps the day inbox): jobs with `keep = false and kept_at is not null` get their `keep/{user}/{job}/` objects deleted and `kept_at` set back to null.
- Account function `/account/delete` also deletes `keep/{uid}/`.
- Privacy policy (`docs/legal/privacy.md` and the same text in `mobile/src/app/privacy.tsx`): "what we collect" gains the feedback you send about your reels; "how long we keep it" gains: if you turn on sharing for a reel, that day's photos and videos are kept to improve RUSHES until you stop sharing or delete your account; feedback is kept until you delete it or your account. Last updated date changes.

## Studio

- A **testers** tab: every reel that has feedback or kept clips, newest first: username, day, genre, the reel video (fetched from R2 with the engine's S3 credentials and cached in `studio-local/testers/`), the rating, chips, text, and the notes in time order (click a note to seek the video), and the job's report (what was used and skipped). Data is read with the service role key from `engine/.env` (never printed, never sent to the page).
- On a reel with `kept_at` set: **make it a roll** downloads `keep/...` into `studio-local/kept/<job_id>/` and adds a roll (`id` from the job id's first 8 hex, label "<username> <day>", owner = username) to `rolls.json`, so every genre can be made on it like Seb's or Landen's.
- **Hand to Claude** adds a "Testers" section with every tester card and note changed since the last handoff, under the same reel heading style.

## Not in build 4

Remake from a note, picking the clip it missed, feedback push reminders.
