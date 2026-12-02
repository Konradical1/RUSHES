# RUSHES worker

Takes reel jobs from Supabase one at a time and makes them with the engine. Nothing listens on the machine: it asks `claim_job` every 5 s.

For each job it downloads the raw clips to `worker/jobs/{job_id}/media/` (each file dated by when it was taken), runs `node rushes.mjs make ... --clean`, grabs a poster frame 1 s in, uploads `reels/{user_id}/{reel_id}.mp4` and `.jpg`, calls `finish_job`, then deletes the job folder, the `out/` files, the `cache/desc` and `cache/tts` files written during the job (older ones stay; a second try pays for describe again) and the job's `raw/` objects. A failed job gets a short message for the app and counts its spend (the engine's report, or the `settings` estimate once the engine has started); its raw clips stay for the second try and go once it has failed for good. On start it adds every engine style to `genres` (new ones get the table's default colour and no line; nothing set in the dashboard is overwritten) and deletes job folders older than a day.

## Settings

In `engine/.env` (never committed), next to the engine's own keys:

| Name | |
|---|---|
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | the project and its service role key |
| `S3_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | the media bucket through its S3 API (Cloudflare R2: region `auto`) |
| `WORKER_NAME` | optional, shown in `jobs.worker`. Default: the machine's name |
| `RUSHES_VENC` | optional, for the engine. `start-worker.ps1` sets `h264_nvenc` when it is unset |

`FFMPEG_PATH` works as in the engine (otherwise `ffmpeg` from the path). The worker stops at once and names any setting that is missing.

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

Ctrl+C puts the job being made back in the queue before it exits; a second Ctrl+C stops at once and `claim_job` hands the job out again after 10 minutes. Deploy with no worker running on the Mac, or a leftover `worker/jobs/` folder rides along.

## What it prints

One JSON line per job: `{"job", "ok", "genre", "seconds", "usd", "ms"}`, or `"error"` (the message the app shows) or `"requeued"`. No file names and nothing from anyone's roll. While Supabase cannot be reached it prints the error and waits 10, 20, 40, then 60 s between tries.

`jobs.stage` goes `download`, `ingest`, then the engine's stages (`describe` to `render`), then `upload`. The engine prints its stages only when it finishes, so the app sees `ingest` for most of the run.

## Check

`npm test` runs `test.mjs`: the genre pick, the engine flags, the report, the error messages, and one whole job with fake Supabase, bucket and engine. No network, no keys.
