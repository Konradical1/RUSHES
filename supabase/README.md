# RUSHES backend (Supabase)

Logins, every row, the access rules, and two Edge Functions. The contract is [the spec](../docs/superpowers/specs/2026-12-01-rushes-real-backend-design.md), sections 3, 4 and 7.

| Path | What |
|---|---|
| `migrations/20261201000000_init.sql` | Tables, RLS, views, RPCs, the comment word filter, and seeds: the limits in `settings` and the eight styles in `genres` |
| `migrations/20261204000000_testflight.sql` | `jobs.phone` and `job_phone_report`, `job_position`, a `claim_job` several workers can call at once, the daily cap at $25 |
| `migrations/20261204000003_cheaper.sql` | The daily cap at $7 and a queued job's estimate at 2 cents an item |
| `migrations/20261205000000_send_as_ready.sql` | `open_job`, `sign_item` and `seal_job`: a job opened at the tap whose items are signed one by one as the phone has them ready |
| `migrations/20261205000001_inbox.sql` | The day inbox: with `profile_private.prepare_at`, the phone sends the day's picked items before the tap and the worker checks them in and notes them early. Off (`inbox_per_day` 0) |
| `migrations/20261210000100_three_ways.sql` | The three ways a reel is made (`server`, `words`, `phone`): words jobs (`create_words_job`, `claim_next`, `finish_words`; `claim_job` now hands out `server` jobs only), reels made on the phone (`save_phone_reel`, `reel_stored`, `reels.local`), and the voice relay's byte caps (`voice_use`, `voice_spend`) |
| `functions/media` | Presigned upload URLs for a job and the inbox, presigned download URLs for reels, PUTs for a reel made on the phone |
| `functions/voice` | A reel made on the phone speaks its lines through here: the genre's Fish voice, with the key on the server |
| `functions/account` | Keeps the Sign in with Apple token; deletes an account and its media |
| `functions/_shared/s3.ts` | Presign, list and delete on the media bucket |
| `tests/rls.test.mjs` | The access rules, the limits and the job queue, run against the real migration in an in-process Postgres |
| `tests/inbox-contract.test.mjs` | The day inbox's three sides together: the phone's `make.ts`, `functions/media` and the worker's inbox loop and job, against the same Postgres (only the Supabase client, the bucket, Photos and the engine are stand-ins) |
| `tests/three-ways.test.mjs` | Words jobs, phone reels and the voice caps on two sets of migrations (the live one, which has not got the inbox, and every file), then `functions/media`, `functions/account` and `functions/voice` themselves (the Supabase client, the bucket's HTTP and Fish are stand-ins) |
| `seed-test-users.mjs` | Three test accounts: a and b are friends, c is a stranger |

## Check

```sh
cd supabase/tests && npm install && npm test
```

No Supabase project and no network needed. The test package lives in `tests/` on purpose: a `package.json` anywhere above `functions/` makes Deno look for a `node_modules` folder and the functions stop building.

## Deploy

Run these from the repo root, the folder that holds `supabase/`.

1. Make a project at [supabase.com](https://supabase.com) (Free for the test week, Pro before any public invite). Its ref is the id in the dashboard URL.
2. Push the database:
   ```sh
   npx supabase login
   npx supabase link --project-ref <ref>
   npx supabase db push
   ```
3. Make the media bucket. For Cloudflare R2: a bucket, then an R2 API token with Object Read & Write on that bucket only. The endpoint is `https://<account id>.r2.cloudflarestorage.com` and the region is `auto`. (Supabase Storage works too: Storage > S3 Connection gives the endpoint, region and keys.) Add a lifecycle rule that deletes objects with the prefix `raw/` after 3 days: the backstop for raw clips of jobs that timed out. Then set the secrets, by name:
   ```sh
   npx supabase secrets set S3_ENDPOINT=... S3_REGION=... S3_BUCKET=... S3_ACCESS_KEY_ID=... S3_SECRET_ACCESS_KEY=...
   ```
   Optional, so deleting an account also revokes its Sign in with Apple token (Apple asks for this). The key is a Sign in with Apple key from developer.apple.com > Keys; the client id is the app's bundle id:
   ```sh
   npx supabase secrets set APPLE_TEAM_ID=... APPLE_KEY_ID=... APPLE_CLIENT_ID=... APPLE_P8="$(cat AuthKey_<key id>.p8)"
   ```
   Or put them all in a gitignored file and run `npx supabase secrets set --env-file <file>`. `SUPABASE_URL` and the project keys are already there; names starting with `SUPABASE_` are reserved.
4. Deploy the functions:
   ```sh
   npx supabase functions deploy media
   npx supabase functions deploy account
   npx supabase functions deploy voice
   ```
   `voice` needs the Fish Audio key as a secret: `npx supabase secrets set FISH_API_KEY=...` (the app never holds it).
   Push `20261210000100_three_ways.sql` before deploying `media` (it reads `reels.local`) or `voice` (it calls `voice_spend`).
5. Dashboard > Authentication > Sign In / Providers: turn on Apple (client id: the bundle id) and Google (both the web and the iOS client ids, comma separated, and turn on "Skip nonce check": the iOS Google SDK adds a nonce the app cannot see). Leave Email on for the dev-only test sign-in.
6. Make the test accounts (the service-role key is under Project Settings > API Keys; keep it off the phone and out of git):
   ```sh
   SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=... TEST_PASSWORD=... node supabase/seed-test-users.mjs
   ```
   They sign in as `rushes-test-a@example.com`, `-b` and `-c` with `TEST_PASSWORD`.
   On this Mac the password lives in `supabase/.env.test` (gitignored), so the same thing is:
   `node --env-file=engine/.env --env-file=supabase/.env.test supabase/seed-test-users.mjs`

Never add the `private` schema to the API's exposed schemas: its functions read past the access rules.

## Reports, hiding things, limits

- **Reports**: Dashboard > Table Editor > `reports`, newest first. Each row names the reporter and the user, reel or comment reported. Set `handled_at` when it is dealt with.
- **Hide a reel or comment**: set its `hidden_at`, in the Table Editor or the SQL editor: `update reels set hidden_at = now() where id = '...';` (or `comments`). A hidden reel is left visible to its author only; a hidden comment disappears for everyone. Clear `hidden_at` to undo, and set `handled_at` on its reports: three open reports hide it again at the next one. To remove an account entirely, delete the user under Authentication > Users (its bucket objects stay; the app's own Delete account removes those too).
- **Word filter**: `insert into private.blocked_words values ('word');` in the SQL editor. Comments containing a listed word, as a whole word in any case or with an s on the end, are refused.
  Usernames are stricter: `create_profile` refuses a listed word anywhere inside one, since a name has no word breaks.
- **Limits**: the `settings` table (`max_items`, `reels_per_day`, `remakes_per_day`, `daily_usd_cap` ($7 a day, everyone together, inbox notes included), `est_usd_per_item`, `est_usd_story`, `inbox_per_day`, `inbox_slots`, `voice_bytes_per_user` and `voice_bytes_per_day` (bytes of text the voice relay sends Fish per UTC day, per person (8000, about 15 roasts) and for everyone (400 000, $6 at $15 a million)); what each person used is in `voice_use`).
- **The day inbox switch**: `inbox_per_day` is how many items a person may send before the tap per day of theirs. It ships at 0, which turns the inbox off: every app call but `inbox_drop` refuses (`inbox_off`), no job can point at the inbox, and the worker's `inbox_todo` is empty, so nothing is spent on it. Raise it (24 matches `max_items`) only once the worker that reads `jobs.items[].inbox` runs on the Dell with `RUSHES_INBOX=1` (`engine/worker/README.md`): an older worker fails such a job, and with that switch off nothing checks the items in, notes or deletes them, so each one sent counts `est_usd_per_item` toward the cap till the UTC day ends and stays in the bucket till the lifecycle rule. Set it back to 0 to stop it again, leaving `RUSHES_INBOX=1` so `inbox_trash` still clears what was sent; jobs already queued with inbox items still need that worker. `inbox_slots` (40) is how many blind 7-day links a person may hold for the background upload spike. What each job cost is in `jobs.usd`; why one failed is in `jobs.error` and `jobs.report` (the worker's account, item by item) and `jobs.phone` (the phone's: what it skipped or could not export or send, and why).

## For the app and the worker

- RPC errors arrive as the error message: `not_signed_in`, `under_13`, `bad_username`, `username_taken`, `profile_exists`, `not_found`, `no_consent`, `bad_kind`, `bad_genre`, `bad_day`, `nothing_to_remake`, `bad_items`, `too_many_items`, `user_limit`, `daily_cap`, `not_uploading`, `not_running`, `bad_report`, `blocked_word`, and from `sign_item` and `seal_job` `not_open`, `bad_item`, `signed`, `too_big`, `job_too_big`, and from the three ways' calls `bad_notes`, `bad_way`, `bad_seconds`, `too_long`, `bad_story`.
- The three ways (`20261210000100_three_ways.sql`). `jobs.way` and `reels.way` are `server`, `words` or `phone`; in `words` and `phone` no photo or video leaves the phone while a reel is made, and only `recap` and `roast` can be made.
  - Words only: `create_words_job(day, kind, genre, notes)` is `create_job` (consent, day rule, per-day limits, daily cap) for a job with no files: `notes` is the phone's words request (an object of at most 256 kB as Postgres prints it, `items` 1 to `max_items` objects; stored as sent) and the job is `queued` at once with `items` empty, so the cap counts it at `est_usd_story` (`bad_genre` unless `recap` or `roast`, `bad_notes`, `too_many_items`, then `create_job`'s codes). The phone polls its own job as for any job; once `done`, `jobs.story` is `{plan, usd, engine, writer}` and `reel_id` stays null. A failed job has `error` as usual. `story` stays until the phone saves the reel with the job, or a day after the job finished; `notes` goes when the story is written, or a day after a failure.
  - A reel made on the phone (either way): `save_phone_reel(day, kind, genre, title, seconds, music_credit, way, engine, writer, job default null)` returns the `reels` row. `create_job`'s day rule; `kind` `remake` lands on the day's reel as a server remake does (same id, likes, comments and `posted_at`). A new reel is `local` (its files are only on the phone) with `video_key`/`poster_key` `reels/{uid}/{id}.mp4|.jpg`; a remake keeps the day's keys, stays posted if it was, and is then not local, so upload it at once. `job`: the caller's `done` words job of that day (`not_found` otherwise); its `story` is cleared. Errors `bad_way`, `bad_kind`, `bad_genre`, `bad_day`, `bad_seconds` (not over 0 and at most 300), `too_long` (title over 100 characters, music credit over 300, engine or writer over 64), `blocked_word` (title or music credit), `not_found`.
  - Posting a local reel: `POST /media/reel-upload {reel_id, video_bytes, poster_bytes}` answers `{video: {url, headers}, poster: {url, headers}}` for the caller's own `words`/`phone` reel (404 `not_found` otherwise; 400 `bad_size`, or `too_big` over 100 MB of video or 1 MB of poster). PUT each file with exactly its `headers` (the size and type are signed), then `reel_stored(reel)`, then set `posted_at`. A local reel cannot be posted (the `posted_is_stored` check refuses it), friends never read one, and `POST /media/urls` leaves it out (the author plays it from the phone). `reel_cards` has `way` and `local`.
  - The voice: `POST /voice {text, genre}` with the user's token answers the line as `audio/mpeg`, spoken by the Fish voice, model and speed the Dell uses for `genre` (only `roast` has one). 400 `bad_text` (not 1 to 300 characters) or `bad_genre`; 429 `voice_cap` when `voice_spend` refuses (the caller's or everyone's bytes for the UTC day; every call counts, also one Fish refuses); Fish's own status and `Retry-After` otherwise (a 402 has already been asked again with the free model).
  - The worker: `claim_job(worker)` now hands out `server` jobs only, so a worker that cannot make a words job never sees one. `claim_next(worker, ways)` is the same claim for the ways it can make (`'{server,words}'`), and also clears `notes` and `story` a day after a job finished. A words job ends with `finish_words(job, ok, story, error, usd, report)`: ok sets `done`, keeps `story` (an object) and drops `notes`; not ok is `finish_job`'s one retry, then `failed`. `finish_job`'s `reel` takes `engine` and `writer` too, and the reel gets the job's `way`.
- `create_job` takes `day` as the user's own date (today, or yesterday after midnight) and items `[{n, ext, kind: 'photo' | 'video', taken_at, bytes}]`, `ext` lowercase. A remake uploads its items again. A new job cancels the same day's unfinished upload of the same kind.
- `POST /media/upload-urls` answers `{urls: [{n, url, headers}]}`, one per item in `n` order. PUT each file with exactly `headers` (`Content-Type` for its `ext` and `Content-Length` equal to the item's `bytes`, which must be the file's real size): both are part of the signature.
- Sending each item as it is ready (newer app builds; the three calls above stay for older ones): `open_job(day, kind, genre, items)` is `create_job` called at the tap, with each item's `bytes` the most it may be (at most 150 MB) and its `ext` a guess, so every limit and the spend estimate apply to the declared items. `POST /media/upload-url {job_id, n, ext, bytes}` answers `{url, headers}` for one item once `sign_item` has checked it (the caller's open job, still uploading; an `n` it declared; an `ext` of that item's kind; `bytes` within its ceiling and the job's signed items within 1.5 GB; signing again only the same file) and written its real `ext` and `bytes` into `items`. `seal_job(job)` keeps the signed items and queues the job (`'queued'`), or cancels it when none was signed (`'canceled'`); the worker then sees an ordinary queued job.
- The day inbox (off while `inbox_per_day` is 0; every app call below but `inbox_drop` then refuses `inbox_off`, and the worker's `inbox_todo` lists nothing while its other calls work as ever). Each call that adds an item checks, in order, `inbox_off`, `no_consent` (`ai_consent_at`), `no_prepare` (`prepare_at`, which the app sets on its own `profile_private` row like `ai_consent_at`), then its own codes. An inbox object is `raw/{user_id}/inbox/{inbox id}`, no extension. The app reads its own `inbox` rows (`id, client_key, day, kind, ext, taken_at, bytes, status, usd, until, ...`); `status` is `signed` (link handed out), `stored` (the worker found the object), `noted` (its notes are written), `failed` (never came, wrong size or notes failed: upload it at the tap as usual) or `dropped`.
  - `POST /media/inbox-url {client_key, kind, ext, bytes, taken_at}`: `client_key` is the phone's own 32 lowercase hex for the asset (the same asset, the same key). Answers `{id, status, url, headers}` (a PUT for an hour; send exactly `headers`) while `status` is `signed`, or `{id, status}` when the server has it already. 409 `bad_item`, `too_big` (over 150 MB), `bad_day` (not taken today or yesterday in the person's zone), `inbox_full` (`inbox_per_day` items that day, dropped ones too: a drop gives no count back), `daily_cap`, `signed` (the key was signed as another kind or time), `failed`, `dropped`. Signing a `signed` key again gives the same row with the new `ext` and `bytes`.
  - `POST /media/inbox-slots`: `{slots: [{id, url, until}]}`, new blind PUTs valid 7 days, topping the person's unbound, unexpired ones (dropped ones too, whose links still work) up to `inbox_slots` (none when full). Then `inbox_bind(id, client_key, kind, ext, taken_at)` makes a used slot that item, held to the same checks: errors `bad_item`, `bad_day`, `inbox_full`, `daily_cap`, `not_found` (not the caller's, or dropped), `signed` (bound to another key, or the key is in the inbox already); binding it again to the same key returns the row.
  - `inbox_drop(ids uuid[])` takes items out (null: all the caller's, for when `prepare_at` is cleared); returns how many. `inbox_note_now()` when the style screen opens: the worker takes the caller's items first; returns how many still wait.
  - At the tap, after `open_job`: `use_inbox(job, refs [{n, inbox}])` points items at inbox rows that are `stored` or `noted`, of the same kind, within the job's 1.5 GB, and returns the `n` it took (those from an earlier call included). Each takes the row's `ext`, `bytes` and `taken_at` and gets `inbox: <id>`; the phone uploads the others with `sign_item` as before, then `seal_job`. Errors `not_uploading`, `not_open`, `bad_items`.
  - The worker (service role): `inbox_todo(max)` lists `{id, user_id, key, status, kind, ext, taken_at, bytes, wanted_at}`, wanted first: HEAD `key` for a `signed` one and call `inbox_mark(id, 'stored', bytes)` when it is there (a size over 150 MB or not the one signed comes back `failed`); write the notes of a `stored` one and call `inbox_mark(id, 'noted', null, usd)` or `inbox_mark(id, 'failed', null, usd)`. `inbox_trash(max)` lists `{id, key}` to delete (dropped, past the end of their day plus 3 hours, or blank slots run out; never one a live job points at); delete each object, then `inbox_gone(ids)`. A job item with `inbox` is read from `raw/{job.user_id}/inbox/{inbox}`, not the job's own key, and is not deleted with the job.
- `POST /media/urls` answers `{[reel_id]: {video, poster}}` for the reels the caller can read (at most 100 ids per call); the URLs last an hour.
- `POST /account/apple-code` belongs after `create_profile` (the token is kept in `profile_private`); before that it answers 409 `no_profile` without spending the code.
- `job_phone_report(job, report)` stores the phone's account of a make in `jobs.phone`, in any status, replacing the last one: `{v: 1, app, total_ms, error, items: [{kind, ext, seconds, w, h, bytes_in, outcome, why, export, upload_ms, cloud}]}`, one item per photo or video it considered, skipped ones too, never a name or an asset id. Newer builds add `piped`, `fallback`, `early`, `created_ms`, `first_upload_ms` (ms from the tap) and `away: {count, ms}` (time in the background), and `cloud` per item (Photos downloaded it from iCloud). `bad_report` when it is not an object or its text is over 32 kB (Postgres prints a space after each `:` and `,`, so keep `JSON.stringify` well under).
- `job_position(job)` is how many queued jobs go before this one, in `claim_job`'s order; 0 when it is next and for a job that is not queued.
- `claim_job` answers a row of nulls when there is nothing to do. Several workers, or one worker running `WORKER_JOBS` at once, can call it together: each gets a different job and none waits on another. A running job whose `claimed_at` is over 10 minutes old is handed out again (once), so a worker that may run longer must keep setting `claimed_at = now()` while it works, or a second slot makes the same job too (`engine/worker` does, every minute). `finish_job`'s `reel` is `{id?, genre, variant, title, seconds, video_key, poster_key, music_credit, engine?, writer?}`; pass `id` to make it the new reel's id (the key names can then use it). A remake keeps the day's reel id, `posted_at`, likes and comments. `report` is stored as given; besides the engine's fields it carries `items: [{n, kind, ext, codec, w, h, fps, seconds, bytes, hdr, audio, used, why}]` and `stages: {<stage>_ms}`, no file names.
- The app may update its own `profile_private` row (`style`, `liked_styles`, `terms_at`, `ai_consent_at`, `prepare_at`; not `birthday`, `tz` or the Apple token) and `days` rows, post a reel by setting `reels.posted_at` (with `title`, the only reels columns it can write; a local reel only after `reel_stored`), and insert or delete its own `blocks`, `likes` and `comments`. It reads its own `jobs` rows but writes them only through the RPCs.
