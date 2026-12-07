# RUSHES worker

Takes reel jobs from Supabase, `WORKER_JOBS` at a time (default 2), and makes them with the engine. Nothing listens on the machine: each free slot asks `claim_job` every second (`RUSHES_POLL_MS`).

For each job it downloads the raw clips to `worker/jobs/{job_id}/media/` (each file dated by when it was taken), runs `node rushes.mjs make ... --clean`, grabs a poster frame 1 s in, uploads `reels/{user_id}/{reel_id}.mp4` and `.jpg`, calls `finish_job`, then deletes the job folder, the `out/` files and the job's `raw/` objects. The `cache/desc` and `cache/tts` files written while jobs run go when the last running job finishes (jobs side by side share these folders, and one job's render may read a line another just spoke); older ones stay. The notes on a job's items are not in `cache/desc`: each person has a notes folder, `cache/notes/{user_id}` (`RUSHES_NOTES` for the engine, where a clip is filed by when it was taken and how long it is, since the phone exports it anew each time), so a second try or a remake of the day's roll pays for the story only. Notes older than a day are deleted after every job and once an hour; they hold what the items show and what was said in them, never the files. The engine's ingest cache (`RUSHES_INGEST_CACHE`, engine README) sits in the same folder, one folder per item, so a remake does not decode the day's clips again: **the frames ingest took of a person's photos and clips now stay on the worker for up to a day too** (no GPS), and are deleted with the notes. A failed job gets a short message for the app and counts its spend (the engine's report, or the `settings` estimate once the engine has started); its raw clips stay for the second try and go once it has failed for good. On start it adds every engine style to `genres` (new ones get the table's default colour and no line; nothing set in the dashboard is overwritten) and deletes job folders older than a day.

## Settings

In `engine/.env` (never committed), next to the engine's own keys:

| Name | |
|---|---|
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | the project and its service role key |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | the media bucket through its S3 API (Cloudflare R2: region `auto`) |
| `WORKER_NAME` | optional, shown in `jobs.worker`. Default: the machine's name |
| `WORKER_JOBS` | optional, how many jobs are made side by side. Default 2 (see below) |
| `RUSHES_VENC` | optional, for the engine. `start-worker.ps1` sets `h264_nvenc` when it is unset |

`FFMPEG_PATH` works as in the engine (otherwise `ffmpeg` from the path). The worker stops at once and names any setting that is missing.

### Speed switches

Each is on by default but `RUSHES_INBOX`, and its off value runs the code that was there before. Set one in `engine/.env` or the environment; 0 is off. These seven are read from `engine/.env` when the worker starts, so a change there needs a restart; the engine's own switches (`engine/README.md`) are left to the engine, which reads `.env` again for every job.

| Name | Default | Off restores |
|---|---|---|
| `RUSHES_DOWNLOAD_POOL` | 4 files at once, biggest first | 1 or 0: one file at a time, in item order |
| `RUSHES_POLL_MS` | 1000: an idle slot asks `claim_job` every second (never under 250) | 0 or 5000: every 5 s, so a queued job waited 2.5 s on average |
| `RUSHES_LIVE_STAGE` | 1: `jobs.stage` follows the engine's `@stage` lines as each stage starts | 0: only the engine's stage table at its end moves it, so the app shows `ingest` for most of the run |
| `RUSHES_PUT_POOL` | 2: the reel and its poster upload at the same time; one that fails is sent again alone | 1 or 0: the reel, then the poster, and a failed one fails the job |
| `RUSHES_STAGE_ASYNC` | 1: the `download`, `ingest` and `upload` stage writes go in order beside the work and nothing waits for them, and a stage write moves only a running job (one landing after `finish_job` or a requeue changes nothing) | 0: the job waits for each of those three writes, a Supabase round trip (about 90-120 ms from the Mac), before it goes on |
| `RUSHES_INGEST_CACHE` | **0 (off) on the worker**: the engine decodes every item on every make and keeps no frames | 1: the engine's ingest cache (`engine/README.md`) keeps each item's still frames in the person's notes folder for up to a day, so a remake or a job from the day inbox skips the decode. Off here, though the engine's own default is on, because the privacy text says this computer deletes its copies; change that text first |
| `RUSHES_INBOX` | **0 (off)**: no inbox call is made at all | 1: the day inbox loop runs beside the job slots (below). Off by default because the server's inbox ships closed (`settings.inbox_per_day` 0) and none of it has run against the real server yet |

## The day inbox

With the person's yes (`profile_private.prepare_at`) the phone sends the day's picked items before the tap (`supabase/migrations/20261205000001_inbox.sql`). With `RUSHES_INBOX=1` a loop beside the job slots, every 2 s:

1. asks `inbox_todo`, sends a HEAD (about 80 ms) for each item still `signed` (again once a tenth of its wait has gone by, at most every 30 s: a bound slot whose upload never comes keeps its 7-day link until `inbox_trash` drops it) and marks the ones found `stored` with their size (`inbox_mark`; the server fails a wrong size);
2. copies each stored item to `cache/inbox/{user_id}/{inbox_id}.{ext}`, dated when it was taken as a job's file is (a clip's notes and ingest are filed by that and its length), under a dot name until it is whole;
3. runs a notes round for one person when 4 of their items wait, the oldest has waited 10 minutes, or the app said the tap is near (`inbox_note_now`, newer than their last round): `node rushes.mjs notes` over a folder of just those items (hard links), with their notes folder. One note alone would pay again for the ~7,600-token prompt the notes share, which Anthropic keeps for five minutes, hence rounds. The round's cost is split over its items (`inbox_mark` adds it to the day's spend). Items it noted become `noted`; items it left out (outranked, a repeat, unreadable) stay `stored`, still usable at the tap, and are not tried again until a restart; when it breaks, times out (2 minutes) or has fewer notes than items it kept (it does not say which item lost its notes), all its items become `failed` with their copies deleted, and the phone uploads them at the tap as before;
4. every minute deletes what `inbox_trash` lists (taken out, or 3 h past the end of their day) from R2 and from `cache/inbox`, then calls `inbox_gone`. A copy two days past when it was taken goes with the hourly notes sweep anyway, on or off (a deleted account's rows go with it, so `inbox_trash` never lists them).

One round at a time. While any job is being made here no round starts and nothing is copied (the HEADs and `stored` marks go on): a job never waits on another person's inbox. A job whose person's round is running waits for it before the engine starts (in `prep_ms`), since the round is writing the very notes and ingest that run would otherwise pay for and decode again.

Set `RUSHES_INBOX=1` on one worker only. `inbox_todo` lists items, it does not hand each out once as `claim_job` does a job, so two workers with it on would copy, round and pay for the same items, and `inbox_trash` hands each delete to one of them, so the other's copy stays until the two-day sweep. A second worker with it off still makes jobs, but a job it claims finds neither the copies nor the notes (they are on the inbox worker) and pays for the notes again.

At the tap, a job item with `inbox` (set by `use_inbox`) is read from this worker's copy when it is there whole, else from `raw/{user_id}/inbox/{inbox_id}` (only at the size it was checked in at: a blind slot's link can still change the object, so a GET of any other size is refused before a byte is read, and the job fails; the copy step fails such an item instead); it is saved as `NN.ext` and dated as any item, so the engine finds its notes and ingest in the person's notes folder, and the job never deletes it (`inbox_trash` does). This part does not depend on the switch: the server only points items at the inbox once `inbox_per_day` is raised, and a worker that cannot read them fails the job.

Each round prints one line: `{"inbox_round", "noted", "left_out", "failed", "usd", "ms"}` (and `"error"`, the app's short message, when it broke). Counts only.

A round takes at most 60 of a person's waiting items, the first sent (the engine thins a bigger roll without saying which, and the round would then fail every item); the rest go in the next round. Items of the day before wait beside today's until 3 h past its end, and no round runs while jobs are being made, so a backlog can pass 60.

### Choosing WORKER_JOBS

Most of a job is waiting: the download, the describe and story calls, the voice. The busy parts are ingest (it decodes every clip whole) and the cut and render. Two jobs side by side let one render while the other waits on the AI, so 2 is the default. Each job is a separate `node rushes.mjs` with its own memory (the local narrator loads in each one).

- Watch Task Manager while two run. CPU well under 60 % and memory to spare: try 3.
- A job that hits the engine's 5-minute limit (`timed out` in `jobs.error`, `engine_ms` near 300000 in `jobs.report.stages`) means the machine is too busy: go back to 1 or 2.
- `h264_nvenc`: a GeForce card opens only a few encoder sessions at once and one engine run already opens up to four, so one job at a time encodes on the GPU and the others with `libx264` on the CPU. More jobs do not make the GPU busier.
- Another machine running a worker adds to this: `claim_job` hands each job out once.
- `claim_job` hands out again a running job whose `claimed_at` is over 10 minutes old, so while a job is being made the worker sets its `claimed_at` to now every minute. A job longer than 10 minutes is not made twice; one whose worker died is still taken back. The Dell's clock writes it, so keep Windows time sync on.

## On the Mac

```bash
cd ~/Desktop/RUSHES/engine/worker && npm ci
cd .. && node worker/worker.mjs
```

## On the Dell

`./deploy/deploy-dell.sh` already copies this folder and `.env` with the engine, but not `worker/node_modules`. Once, and again whenever `worker/package-lock.json` changes:

```powershell
cd C:\Users\konra\rushes-engine\worker; npm.cmd ci --no-audit --no-fund
```

Then keep it running:

```powershell
cd C:\Users\konra\rushes-engine
powershell -ExecutionPolicy Bypass -File worker\start-worker.ps1
```

Ctrl+C puts every job being made back in the queue before it exits; a second Ctrl+C stops at once and `claim_job` hands the jobs out again after 10 minutes. Deploy with no worker running on the Mac, or a leftover `worker/jobs/` folder rides along.

## What it prints

One JSON line per job: `{"job", "ok", "genre", "seconds", "usd", "ms", "finish_ms"}` (`finish_ms`: the `finish_job` call, the one step `jobs.report` cannot hold since it is that report's write; `ms` also holds it and the `raw/` deletes after it), or `"error"` (the message the app shows) or `"requeued"`. No file names and nothing from anyone's roll. While Supabase cannot be reached each slot prints the error and waits 10, 20, 40, then 60 s between tries.

`jobs.stage` goes `download`, `ingest`, then the engine's stages (`describe` to `render`), then `upload`. An engine that prints `@stage <name>` as each stage starts moves it as the run goes (`RUSHES_LIVE_STAGE`); the writes are not waited for (nor are the worker's own three, `RUSHES_STAGE_ASYNC`), and one that fails fails nothing. An older engine prints its stages only when it finishes, so the app sees `ingest` for most of the run.

## The skip log

`jobs.report`, also for a failed job (those are the ones worth reading), holds what the reel row needs (`variant`, `title`, `seconds`, `music_credit`, `usd`, `left_out`) once the engine got that far, and:

- `items`: one row per uploaded item, `{ n, kind, ext, codec, w, h, fps, seconds, bytes, hdr, audio, used, why }`. The facts come from ffprobe on the downloaded file (null when it was never downloaded or cannot be read; `bytes` is then what the phone declared). `used`: the reel shows it. `why`: the engine's reason as a short code, `not_media`, `missing`, `empty`, `too_small`, `unreadable`, `no_video_track`, `too_short`, `undecodable`, `duplicate`, `outranked` (a big roll's weaker items, never studied), `undescribed`, `sensitive` or `other`; null for a usable item the story left out. A run that found nothing usable writes no report, so its error line gives the reasons: of up to five items when ingest could use none, of every item when describe left them all out.
- From an engine that gives them, its call timings: `describe_calls` `{ n, warm_ms, wall_ms, slowest_ms, cache_reads, cache_writes, out_tokens }`, `story_calls` `[{ kind, ms, first_token_ms, out_tokens, thinking_tokens, hedged }]`, `rule_breaks_first_n` and `rule_breaks_left_n` (how many rule breaks the story's first draft had and its last one left). Numbers only: `kind` is kept only as a short code, `hedged` only as true or false, and any other field (a rule break's text, a file name) stays behind.
- `claimed_at`: when the worker took the job, by the worker's clock (`jobs.claimed_at` is not that: the heartbeat moves it every minute).
- `inbox`, for a job with items from the day inbox: `{ items, local, wait_ms, ingested_from_cache, described_from_cache }`: how many items pointed at the inbox, how many of those were this worker's copies (the rest came from R2), how long the job waited for that person's notes round (only when it did), and the engine's cache hits that followed (ingest and notes, when it finished).
- `stages`: milliseconds. The worker's steps are laps, each from where the one before ended, so `claim_ms` (the claim to the download: the job's lookups and the first stage write), `download_ms`, `prep_ms` (the download's end to the engine's spawn: the `ingest` stage write when it is waited for, and the wait for the last jobs' cache clean-up), `engine_ms` (the whole engine run), `report_ms` (finding and reading the engine's report) and `upload_ms` (poster and both uploads) add up to `worker_ms` (the claim to this report) less the wait for ffprobe's facts, normally nothing. Also `download_mb` and `download_sum_ms` (each file's GET added up, above `download_ms` when files come in side by side), `startup_ms` (the engine's spawn to its first `@stage` line: node and its imports, from an engine that prints them), `stage_write_max_ms` (the slowest `jobs.stage` write done by then, waited for or not), and the engine's own `ingest_ms` to `render_ms` when it finished. The time after the report (the `finish_job` call) is `finish_ms` in the log line.

The engine's report has server paths and file names in it; only the item number `n` (the worker names each file `NN.ext`) and the codes above leave the worker.

## Check

`npm test` runs `test.mjs`: the genre pick, the engine flags, the report and its skip log (no names leak), the error messages, one whole job with fake Supabase, bucket and engine, two jobs side by side (each keeps to its own files, the GPU is taken in turn, the cache stays until both are done), Ctrl+C putting both back, and the day inbox with a fake server (an item looked for until it arrives, copied, noted in a round of four, used at the tap, deleted; no round while a job runs; a job arriving mid-round; a broken round; no inbox call with the switch off). No network, no keys. It needs the engine's own `npm ci` (the worker loads the engine's styles).
