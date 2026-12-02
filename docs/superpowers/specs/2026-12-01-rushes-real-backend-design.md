# RUSHES: from shell to real app (2026-12-01)

Supersedes the fake-data parts of `2026-11-30-rushes-app-design.md` (its sections 1, 4 wording, 6, 7, 9). The look stays.

## 1. What changes

The shell becomes real: accounts, a database, the camera roll, real reels made by the engine on the Dell, a friends graph, and the things Apple requires of an app with user content. The film-premiere wording goes; the app is pitched as fixing a problem: your phone is full of your life and nobody sees it, including you.

Konrad's decisions (2026-12-01):
- 9 pm nudge, then open and tap once to make the reel. No strict lock, no post-to-see.
- Sign in (Apple or Google) and username come BEFORE a real first reel made from the user's own last 7 days.
- The camera roll is gathered automatically each day; the user reviews it before anything uploads.
- Family Guy and Quandale are in the app.
- Tight spend limits (section 7).

## 2. Pieces

```
iPhone app (mobile/)  ->  Supabase: Auth, Postgres + RLS, Edge Functions
        |                        ^
        | presigned PUT/GET      | claim_job / finish_job (service role)
        v                        |
   S3 bucket (Cloudflare R2)  <- Dell worker (engine/worker/) -> node rushes.mjs make
```

- **Supabase**: logins, all rows, access rules. Free plan for the test week, Pro before any public invite.
- **Media bucket**: Cloudflare R2 through its S3 API. Everything S3 is configured by env (`S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`), so the same code also runs against Supabase Storage's S3 endpoint. The database stores object keys, never URLs.
- **Dell worker**: pulls jobs outbound. Nothing on the Dell listens. It never touches SharedCut or its tunnel.
- **Engine**: unchanged. The worker only shells out to `node rushes.mjs make` and imports `lib/styles.mjs` (pure data). Konrad edits the engine in another chat: nobody else edits files under `engine/` outside `engine/worker/`.

Object keys: `raw/{user_id}/{job_id}/{nn}.{ext}`, `reels/{user_id}/{reel_id}.mp4`, `reels/{user_id}/{reel_id}.jpg`.

## 3. Database (`supabase/migrations/`)

All tables in `public` with RLS on. Helper functions that bypass RLS live in schema `private` (not exposed by the API).

| Table | Columns | Who can read / write |
|---|---|---|
| `profiles` | `id uuid pk -> auth.users on delete cascade`, `username citext unique` (3 to 20 of `a-z 0-9 . _`, stored lowercase), `color text`, `created_at` | read: any signed-in user unless blocked either way. write: own row |
| `profile_private` | `id pk -> profiles`, `birthday date`, `style text default 'surprise'`, `liked_styles text[]`, `tz text`, `terms_at`, `ai_consent_at`, `apple_refresh_token text` | own row only |
| `friendships` | `user_a uuid`, `user_b uuid` (`user_a < user_b`, pk both), `requested_by uuid`, `status 'pending'|'accepted'`, `created_at` | read: the two people. write: only through the RPCs |
| `blocks` | `blocker`, `blocked`, pk both | own rows |
| `genres` | `id text pk`, `name`, `line`, `color`, `voiced bool`, `sort int`, `public bool default true`, `updated_at` | read: everyone signed in. write: service role |
| `days` | `user_id`, `day date`, `clip_count int`, pk both | read: self and friends. write: own |
| `jobs` | `id uuid pk`, `user_id`, `day date`, `kind 'daily'|'first'|'remake'`, `genre text` (`'auto'` allowed), `status 'uploading'|'queued'|'running'|'done'|'failed'|'canceled'`, `items jsonb` (`[{n, ext, kind, taken_at, bytes}]`), `stage text`, `error text`, `attempts int`, `worker text`, `claimed_at`, `created_at`, `finished_at`, `reel_id uuid`, `usd numeric`, `report jsonb` | read: own. write: RPCs and service role |
| `reels` | `id uuid pk`, `user_id`, `day date`, `kind 'daily'|'first'`, `genre`, `variant`, `title`, `seconds numeric`, `video_key`, `poster_key`, `music_credit`, `posted_at timestamptz` (null = only the author sees it), `hidden_at` (moderation), `created_at`; unique `(user_id, day, kind)` | read: author; friends when posted, not hidden and not blocked either way. update `posted_at`: author |
| `likes` | `reel_id`, `user_id`, pk both | read: whoever can read the reel. write: own |
| `comments` | `id`, `reel_id`, `user_id`, `text` (1 to 300 chars), `created_at`, `hidden_at` | read: whoever can read the reel, minus blocked authors. insert/delete: own |
| `reports` | `id`, `reporter`, `target_user`, `reel_id`, `comment_id`, `reason`, `created_at`, `handled_at` | insert: own. read: service role |
| `settings` | `key text pk`, `value jsonb` | service role. Seeds: `max_items 12`, `reels_per_day 1`, `remakes_per_day 2`, `daily_usd_cap 10`, `est_usd_per_item 0.035`, `est_usd_story 0.06` |

Views (security invoker): `profile_cards(id, username, color, streak, clips_today)` and `reel_cards(reel columns + like_count, liked_by_me, comment_count)`.

RPCs (all `security definer`, `search_path = ''`, called with the user's token unless noted):

| RPC | Does |
|---|---|
| `username_available(name) -> bool` | also callable before a profile exists |
| `create_profile(username, birthday, tz) -> profiles` | refuses under 13; writes both profile tables; random colour from a fixed list |
| `request_friend(target uuid)` | pending row; if the other side already asked, accepts |
| `respond_friend(other uuid, accept bool)` | accept or delete |
| `remove_friend(other uuid)` | |
| `suggest_friends(max int default 20) -> (id, username, color, mutuals int)` | friends of friends by mutual count, then filled with other recent users; never self, friends, pending, or blocked either way |
| `search_users(q text) -> (id, username, color, relation text)` | prefix match on username, 20 rows; relation is `'none'|'friend'|'requested'|'incoming'` |
| `incoming_requests() -> profile_cards` | |
| `create_job(day date, kind text, genre text, items jsonb) -> jobs` | enforces the limits in section 7; raises `too_many_items`, `user_limit`, `daily_cap`, `no_consent` |
| `queue_job(job uuid)` | `uploading -> queued`, by the owner, once uploads are done |
| `claim_job(worker text) -> jobs` | service role only. Oldest `queued` (or `running` and claimed over 10 minutes ago) with `for update skip locked`; sets `running`, bumps `attempts` |
| `finish_job(job uuid, ok bool, reel jsonb, error text, usd numeric, report jsonb)` | service role only. On ok: upserts the reel on `(user_id, day, kind)` (a remake replaces the day's reel and keeps `posted_at`), sets `done`. On failure: `queued` again if `attempts < 2`, else `failed` |
| `my_streak()` / `private.streak(uid)` | consecutive days, ending today or yesterday, with a daily reel |
| `report(target_user, reel_id, comment_id, reason)` | |

A comment insert trigger rejects text containing a slur from a short list in `private.blocked_words` (Apple 1.2 filter).

## 4. Edge Functions (`supabase/functions/`)

| Function | Routes |
|---|---|
| `media` | `POST /upload-urls {job_id}` -> one presigned PUT per item of that job (owner only, job `uploading`, 10 minute expiry, `Content-Length` signed from `items[n].bytes`, at most 150 MB each). `POST /urls {reel_ids}` -> `{[reel_id]: {video, poster}}` presigned GETs (1 hour) for reels the caller can read; the lookup runs with the caller's token so RLS decides |
| `account` | `POST /apple-code {code}` -> exchanges with Apple and stores the refresh token (no-op when the Apple key secrets are absent). `POST /delete` -> revokes the Apple token when present, deletes the user's bucket objects under `raw/{uid}/` and `reels/{uid}/`, then deletes the auth user (rows cascade) |

Signing uses `aws4fetch`. Secrets: the five `S3_*` values, plus optional `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_P8`, `APPLE_CLIENT_ID`.

## 5. Dell worker (`engine/worker/`)

`node worker/worker.mjs`, plain ESM, its own `package.json`. Config from `engine/.env`: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, the `S3_*` values, optional `RUSHES_VENC`, `WORKER_NAME`.

Loop, one job at a time (`// ponytail: one job at a time; add a semaphore when the queue backs up`):
1. On start: read `lib/styles.mjs` and upsert `genres (id, name, voiced)`; never overwrite `line`, `color`, `public`, `sort` of an existing row. A new engine genre appears in the app with a default colour and no line.
2. Every 5 s call `claim_job`. That poll also keeps a free Supabase project from pausing.
3. Download the job's raw objects to `worker/jobs/{job_id}/media/` as `{nn}.{ext}` and set each file's mtime to its `taken_at` (the engine falls back to mtime when a file has no embedded date).
4. Genre: the job's own, or for `'auto'` one of the user's `liked_styles` (else any public genre), picked by a hash of user and day.
5. Run `node rushes.mjs make <media> --style <genre> --name <job_id> --clean` plus `--avoid`/`--used` built from the user's last 10 reels (`variant`, `title`). 5 minute timeout. Update `jobs.stage` as stdout names stages.
6. Read `out/{job_id}-*.json`, grab a poster frame with ffmpeg (1 s in), upload mp4 and jpg, call `finish_job`, delete the local job folder, the `out/` files and the job's `raw/` objects.
7. Any failure: `finish_job(ok false)` with a short user-safe message; the raw objects stay until the job is `failed` for good.

`worker/start-worker.ps1` restarts it in a loop on the Dell. `worker/test.mjs` is an offline self-check (genre pick, arg building, report parsing).

## 6. App (`mobile/`)

### Data layer
- `src/lib/supabase.ts`: the client; session in AsyncStorage. Config from `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`, `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` in `mobile/.env` (gitignored; `mobile/.env.example` committed). `app.json` becomes `app.config.js` so the Google URL scheme comes from env; with no Google ids the Google button is hidden and the plugin is left out.
- `src/lib/roll.ts`: today's (or the last N days') photos and videos from expo-media-library, minus ids the user removed (kept per day in AsyncStorage). Clips shot in the app are saved to Photos, so the roll is the one source. Handles limited access.
- `src/lib/make.ts`: picks up to `max_items` (spread across the day, videos first), `create_job`, upload each item to its presigned URL, `queue_job`, then poll the job every 2 s until `done` or `failed`.
- `src/data/types.ts`: `Style = string`; `Genre` gains optional bundled `video`/`poster` (a genre with no bundled preview shows a colour card); `Reel` has `videoUrl`, `posterUrl`, `day`, `title`, `postedAt`, `musicCredit` and loses `premiere`; `Demo` is deleted.
- `src/data/store.tsx` keeps `useStore()`/`useReels()` and their current members, now backed by Supabase with optimistic updates, and adds: `session`, `signInWithApple()`, `signInWithGoogle()`, `signOut()`, `deleteAccount()`, `genres`, `suggestions`, `searchUsers(q)`, `sendRequest(id)`, `removeFriend(id)`, `report(...)`, `roll` (today's items and `removeFromRoll`), `job` (the running make, with `stage`), `makeReel(kind, genre?)`, `postReel(id)`, `refresh()`. `mock.ts` is deleted; the six bundled previews move to `src/data/previews.ts`.
- Dev builds only (`__DEV__`): an email and password sign-in for a seeded test account, so the simulator can be tested without Apple or Google.

### Onboarding (problem first, 8 pages, the dot and big words stay)
1. "it's all in your phone." / "hundreds of photos a week. nobody sees them. not even you." The four photos land; at the cut: "rushes." / "every night, your day as a 20 second reel."
2. "how old are you." Plain 13+ card. An under-13 answer locks the app across relaunches and stores no birthday.
3. "make it yours." Sign in with Apple, Continue with Google, links to Terms and Privacy.
4. "pick a username." Live availability check.
5. "your last 7 days." Photos permission, then "{N} photos and videos this week. let's use them."
6. "pick a style." The genre picker, from the `genres` table.
7. "one thing first." Consent: your photos go to our server and to the AI services that write and voice the reel (Anthropic, ElevenLabs, Fish Audio); raw clips are deleted after the reel is made. Then the real first reel is made (kind `first`) while the page shows progress and asks for notifications.
8. The reel plays. "Keep it", then Find friends (suggestions), then Home.

### Screens
- **Home**: page 0 is your day: today's roll as the fanned stack, "{N} clips so far", a countdown labelled "your reel in" until 9 pm, and "Make my reel" (enabled any time there is at least one item; before 9 it says "make it early"). Then the review sheet (remove items), then progress, then your reel with Post and Remake. After that, friends' posted reels, newest day first. `Leader.tsx` (the full-screen film leader) is deleted.
- **Camera**: unchanged, except captures are saved to Photos and "Add from library" goes (the roll is automatic).
- **Friends**: search any username; incoming requests; suggestions ("{n} mutual friends" or "new here"); friends split into "filming today" and "not yet today"; Invite shares a link.
- **Profile**: your reels, this week, settings (style, notifications, privacy, terms), blocked users, sign out, delete account (confirm twice). Demo and Sound check are deleted.
- **Report and block** hit the server; a reported reel or comment disappears for the reporter at once.
- **Legal**: `privacy.tsx` and a new `terms.tsx` render the texts in `docs/legal/`, which name the AI services, retention and the contact address.

### Notifications
Local only for this build (`// ponytail: local notifications; remote push when the Apple push key exists`): a daily 9 pm "your day is ready" and one daytime "film what you're doing right now" at a clock time derived from the date, scheduled a week ahead on each app open.

### Words
| Was | Now |
|---|---|
| premiere, world premiere 9 pm | tonight's reel, ready at 9 |
| a NAME production starring N clips of nothing | N clips so far |
| filmography | your reels |
| this week's trailer, 2026: the trailer | this week, 2026 so far |
| the critics, review | comments, comment |
| in tonight's premiere, no-shows, Knock | filming today, not yet today, Nudge |
| Take N | clip N |
| genre, channel | style |
| you did nothing, dumb stuff, clips of nothing | gone; the days are worth keeping |

Keep: palette, both typefaces, poster cards, the fanned stack, the reels wall, grain and glow, the streak (a plain number, counted in days). Drop: laurels around the streak, projector and clap sounds, sprocket holes.

## 7. Limits (enforced in `create_job`)
- At most `max_items` (12) items per job.
- Per user per day: 1 `daily` and 1 `first` job that reached `done`, plus `remakes_per_day` (2).
- Everyone together: today's `sum(usd)` of finished jobs plus the estimate for running ones stays under `daily_usd_cap` ($10); past it `create_job` raises `daily_cap` and the app says the reel will be ready tomorrow.

## 8. Before real users
Done in this build: report, block, word filter, terms accepted at sign-in, in-app account deletion, AI consent, 13+ gate, friends-only RLS on every table, privacy manifest, Sign in with Apple beside Google.
Not in this build: remote push; Apple's Declared Age Range API (needs an entitlement from the team admin); a moderation screen (reports are read in the Supabase dashboard, `hidden_at` hides a reel or comment); phone-side trimming of clips; cloud render workers.

## 9. Checks
- `supabase/tests/rls.test.mjs`: runs the migrations in an in-process Postgres and proves a stranger cannot read a friend-only reel, a blocked user sees nothing, the limits raise, and `claim_job` never hands one job to two workers.
- `engine/worker/test.mjs` and `mobile` `npm test` + `npm run typecheck`.
- End to end on the simulator: sign in as the test account, make a reel from simulator photos through the real queue, see it on Home, post it, see it from a second test account that is a friend and not from one that is not.
