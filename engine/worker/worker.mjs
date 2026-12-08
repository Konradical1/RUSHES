#!/usr/bin/env node
// RUSHES worker: takes reel jobs from Supabase and makes them with the engine. See README.md next to this file.
//
//   node worker/worker.mjs        (from engine/)
//
// Nothing listens here: it asks claim_job every second (RUSHES_POLL_MS), which also keeps a free Supabase project from pausing.
// WORKER_JOBS (default 2) jobs are made side by side; the README says how to choose it.
import path from 'node:path';
import os from 'node:os';
import { createReadStream, createWriteStream } from 'node:fs';
import { readFile, readdir, rm, stat } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { createClient } from '@supabase/supabase-js';
import { AwsClient } from 'aws4fetch';
import { styles } from '../lib/styles.mjs';
import { serve, run, retry, ownSwitches } from './lib.mjs';

const engine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Config from engine/.env, kept out of process.env so ffmpeg does not inherit the keys (the engine reads .env itself).
// The real environment wins. Values are never printed.
let file = {};
try { file = parseEnv(await readFile(path.join(engine, '.env'), 'utf8')); } catch { /* everything may come from the environment */ }
const env = { ...file, ...process.env };
// The worker's speed switches (README) are read from process.env where they are used, so the ones set in .env go there too. Only those:
// the engine reads its own from .env on every run, so a change there still reaches the next job without a restart.
for (const [k, v] of Object.entries(ownSwitches(file))) process.env[k] ??= v;
const missing = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'S3_ENDPOINT', 'S3_REGION', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'].filter(k => !env[k]);
if (missing.length) {
  console.error(`worker: missing in engine/.env: ${missing.join(', ')}`);
  process.exit(1);
}
const jobs = Number(env.WORKER_JOBS || 2);
if (!(Number.isInteger(jobs) && jobs >= 1)) {
  console.error('worker: WORKER_JOBS must be a whole number, 1 or more');
  process.exit(1);
}

const db = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

// The bucket through its S3 API (Cloudflare R2, or Supabase Storage's S3 endpoint), path-style. Files stream to and from disk.
const aws = new AwsClient({ accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY, service: 's3', region: env.S3_REGION });
const url = key => `${env.S3_ENDPOINT.replace(/\/+$/, '')}/${env.S3_BUCKET}/${key.split('/').map(encodeURIComponent).join('/')}`;
const ok = res => { if (!res.ok) throw new Error(`storage answered ${res.status}`); return res; };
const s3 = {
  // bytes: false, before a byte is read, for an object of any other size (an inbox slot's blind link can change it after check-in).
  // False too for an object stored with a Content-Encoding: fetch would unpack it on the way to disk, past any size the uploader signed for
  // (a small gzip file can unpack to gigabytes), and the phone never sends one.
  get: async (key, file, bytes) => {
    const res = ok(await aws.fetch(url(key)));
    if (res.headers.get('content-encoding') || (bytes != null && res.headers.get('content-length') !== String(bytes))) { await res.body?.cancel(); return false; }
    await pipeline(res.body, createWriteStream(file));
    return true;
  },
  put: async (key, file, type) => ok(await aws.fetch(url(key), {
    method: 'PUT', duplex: 'half', body: createReadStream(file), // duplex is needed for a stream body
    headers: { 'content-type': type, 'content-length': String((await stat(file)).size) },
  })),
  del: async key => { const res = await aws.fetch(url(key), { method: 'DELETE' }); if (!res.ok && res.status !== 404) ok(res); },
  head: async key => { const res = await aws.fetch(url(key), { method: 'HEAD' }); if (res.status === 404) return null; return Number(ok(res).headers.get('content-length')); }, // the size, or null when it is not there
  // The keys under a prefix (ListObjectsV2). Our keys are uuids, digits, dots and slashes, so there is nothing to unescape.
  // ponytail: one page, up to 1,000 keys; keepSweep lists one job's keep/ folder, at most 100 clips and items.json. Follow
  // NextContinuationToken (as supabase/functions/_shared/s3.ts does) if it ever lists more.
  list: async prefix => {
    const res = ok(await aws.fetch(`${env.S3_ENDPOINT.replace(/\/+$/, '')}/${env.S3_BUCKET}?list-type=2&prefix=${encodeURIComponent(prefix)}`));
    return [...(await res.text()).matchAll(/<Key>([^<]+)<\/Key>/g)].map(m => m[1]);
  },
};

// Leftovers of a crash: job folders older than a day hold someone's clips and are never needed again.
const jobsDir = path.join(engine, 'worker', 'jobs');
for (const d of await readdir(jobsDir).catch(() => [])) {
  const p = path.join(jobsDir, d);
  if (Date.now() - (await stat(p)).mtimeMs > 864e5) await rm(p, { recursive: true, force: true });
}

// Every engine style is a genre in the app. Only id, name and voiced are written, so line, color, public and sort
// of an existing row stay as set in the dashboard, and a new style gets the table's defaults.
const genres = Object.entries(styles).map(([id, s]) => ({ id, name: s.name, voiced: !!s.voice }));
await retry(async () => { const { error } = await db.from('genres').upsert(genres, { onConflict: 'id' }); if (error) throw new Error(error.message); });

// Ctrl+C or a stop: every job being made is put back in the queue (or finished, once its reel is made), then the worker exits.
// A second one exits at once and leaves the jobs to claim_job's 10-minute reclaim.
const ac = new AbortController();
const stop = () => { if (ac.signal.aborted) process.exit(1); ac.abort(); };
process.on('SIGINT', stop).on('SIGTERM', stop);

const worker = env.WORKER_NAME || os.hostname();
console.log(JSON.stringify({ worker, jobs, genres: genres.length, started: new Date().toISOString() }));
await serve({ db, s3, run, engine, worker, jobs, venc: env.RUSHES_VENC, signal: ac.signal });
process.exit(0);
