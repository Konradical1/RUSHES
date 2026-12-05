# RUSHES backend (Supabase)

Logins, every row, the access rules, and two Edge Functions. The contract is [the spec](../docs/superpowers/specs/2026-12-01-rushes-real-backend-design.md), sections 3, 4 and 7.

| Path | What |
|---|---|
| `migrations/20261201000000_init.sql` | Tables, RLS, views, RPCs, the comment word filter, and seeds: the limits in `settings` and the eight styles in `genres` |
| `migrations/20261204000000_testflight.sql` | `jobs.phone` and `job_phone_report`, `job_position`, a `claim_job` several workers can call at once, the daily cap at $25 |
| `migrations/20261204000003_cheaper.sql` | The daily cap at $7 and a queued job's estimate at 2 cents an item |
| `migrations/20261205000000_send_as_ready.sql` | `open_job`, `sign_item` and `seal_job`: a job opened at the tap whose items are signed one by one as the phone has them ready |
| `functions/media` | Presigned upload URLs for a job, presigned download URLs for reels |
| `functions/account` | Keeps the Sign in with Apple token; deletes an account and its media |
| `functions/_shared/s3.ts` | Presign, list and delete on the media bucket |
| `tests/rls.test.mjs` | The access rules, the limits and the job queue, run against the real migration in an in-process Postgres |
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
   ```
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
- **Hide a reel or comment**: set its `hidden_at`, in the Table Editor or the SQL editor: `update reels set hidden_at = now() where id = '...';` (or `comments`). A hidden reel is left visible to its author only; a hidden comment disappears for everyone. Clear `hidden_at` to undo. To remove an account entirely, delete the user under Authentication > Users (its bucket objects stay; the app's own Delete account removes those too).
- **Word filter**: `insert into private.blocked_words values ('word');` in the SQL editor. Comments containing a listed word, as a whole word in any case or with an s on the end, are refused.
  Usernames are stricter: `create_profile` refuses a listed word anywhere inside one, since a name has no word breaks.
- **Limits**: the `settings` table (`max_items`, `reels_per_day`, `remakes_per_day`, `daily_usd_cap` ($25 a day, everyone together), `est_usd_per_item`, `est_usd_story`). What each job cost is in `jobs.usd`; why one failed is in `jobs.error` and `jobs.report` (the worker's account, item by item) and `jobs.phone` (the phone's: what it skipped or could not export or send, and why).

## For the app and the worker

- RPC errors arrive as the error message: `not_signed_in`, `under_13`, `bad_username`, `username_taken`, `profile_exists`, `not_found`, `no_consent`, `bad_kind`, `bad_genre`, `bad_day`, `nothing_to_remake`, `bad_items`, `too_many_items`, `user_limit`, `daily_cap`, `not_uploading`, `not_running`, `bad_report`, `blocked_word`, and from `sign_item` and `seal_job` `not_open`, `bad_item`, `signed`, `too_big`, `job_too_big`.
- `create_job` takes `day` as the user's own date (today, or yesterday after midnight) and items `[{n, ext, kind: 'photo' | 'video', taken_at, bytes}]`, `ext` lowercase. A remake uploads its items again. A new job cancels the same day's unfinished upload of the same kind.
- `POST /media/upload-urls` answers `{urls: [{n, url, headers}]}`, one per item in `n` order. PUT each file with exactly `headers` (`Content-Type` for its `ext` and `Content-Length` equal to the item's `bytes`, which must be the file's real size): both are part of the signature.
- Sending each item as it is ready (newer app builds; the three calls above stay for older ones): `open_job(day, kind, genre, items)` is `create_job` called at the tap, with each item's `bytes` the most it may be (at most 150 MB) and its `ext` a guess, so every limit and the spend estimate apply to the declared items. `POST /media/upload-url {job_id, n, ext, bytes}` answers `{url, headers}` for one item once `sign_item` has checked it (the caller's open job, still uploading; an `n` it declared; an `ext` of that item's kind; `bytes` within its ceiling and the job's signed items within 1.5 GB; signing again only the same file) and written its real `ext` and `bytes` into `items`. `seal_job(job)` keeps the signed items and queues the job (`'queued'`), or cancels it when none was signed (`'canceled'`); the worker then sees an ordinary queued job.
- `POST /media/urls` answers `{[reel_id]: {video, poster}}` for the reels the caller can read (at most 100 ids per call); the URLs last an hour.
- `POST /account/apple-code` belongs after `create_profile` (the token is kept in `profile_private`); before that it answers 409 `no_profile` without spending the code.
- `job_phone_report(job, report)` stores the phone's account of a make in `jobs.phone`, in any status, replacing the last one: `{v: 1, app, total_ms, error, items: [{kind, ext, seconds, w, h, bytes_in, outcome, why, export, upload_ms, cloud}]}`, one item per photo or video it considered, skipped ones too, never a name or an asset id. Newer builds add `piped`, `fallback`, `early`, `created_ms`, `first_upload_ms` (ms from the tap) and `away: {count, ms}` (time in the background), and `cloud` per item (Photos downloaded it from iCloud). `bad_report` when it is not an object or its text is over 32 kB (Postgres prints a space after each `:` and `,`, so keep `JSON.stringify` well under).
- `job_position(job)` is how many queued jobs go before this one, in `claim_job`'s order; 0 when it is next and for a job that is not queued.
- `claim_job` answers a row of nulls when there is nothing to do. Several workers, or one worker running `WORKER_JOBS` at once, can call it together: each gets a different job and none waits on another. A running job whose `claimed_at` is over 10 minutes old is handed out again (once), so a worker that may run longer must keep setting `claimed_at = now()` while it works, or a second slot makes the same job too (`engine/worker` does, every minute). `finish_job`'s `reel` is `{id?, genre, variant, title, seconds, video_key, poster_key, music_credit}`; pass `id` to make it the new reel's id (the key names can then use it). A remake keeps the day's reel id, `posted_at`, likes and comments. `report` is stored as given; besides the engine's fields it carries `items: [{n, kind, ext, codec, w, h, fps, seconds, bytes, hdr, audio, used, why}]` and `stages: {<stage>_ms}`, no file names.
- The app may update its own `profile_private` row (`style`, `liked_styles`, `terms_at`, `ai_consent_at`; not `birthday`, `tz` or the Apple token) and `days` rows, post a reel by setting `reels.posted_at` (the only reels column it can write), and insert or delete its own `blocks`, `likes` and `comments`. It reads its own `jobs` rows but writes them only through the RPCs.
