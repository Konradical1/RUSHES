#!/usr/bin/env node
// RUSHES worker: takes reel jobs from Supabase and makes them with the engine. See README.md next to this file.
//
//   node worker/worker.mjs        (from engine/)
//
// Nothing listens here: it asks claim_job every 5 s, which also keeps a free Supabase project from pausing.
// ponytail: one job at a time; add a semaphore when the queue backs up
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
import { handleJob, run, rpc, retry, sleep, backoff } from './lib.mjs';

const engine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Config from engine/.env, kept out of process.env so ffmpeg does not inherit the keys (the engine reads .env itself).
// The real environment wins. Values are never printed.
let file = {};
try { file = parseEnv(await readFile(path.join(engine, '.env'), 'utf8')); } catch { /* everything may come from the environment */ }
const env = { ...file, ...process.env };
const missing = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'S3_ENDPOINT', 'S3_REGION', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'].filter(k => !env[k]);
if (missing.length) {
  console.error(`worker: missing in engine/.env: ${missing.join(', ')}`);
  process.exit(1);
}

const db = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });

// The bucket through its S3 API (Cloudflare R2, or Supabase Storage's S3 endpoint), path-style. Files stream to and from disk.
const aws = new AwsClient({ accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY, service: 's3', region: env.S3_REGION });
const url = key => `${env.S3_ENDPOINT.replace(/\/+$/, '')}/${env.S3_BUCKET}/${key.split('/').map(encodeURIComponent).join('/')}`;
const ok = res => { if (!res.ok) throw new Error(`storage answered ${res.status}`); return res; };
const s3 = {
  get: async (key, file) => pipeline(ok(await aws.fetch(url(key))).body, createWriteStream(file)),
  put: async (key, file, type) => ok(await aws.fetch(url(key), {
    method: 'PUT', duplex: 'half', body: createReadStream(file), // duplex is needed for a stream body
    headers: { 'content-type': type, 'content-length': String((await stat(file)).size) },
  })),
  del: async key => { const res = await aws.fetch(url(key), { method: 'DELETE' }); if (!res.ok && res.status !== 404) ok(res); },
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

// Ctrl+C or a stop: the current job is put back in the queue (or finished, once its reel is made), then the worker exits.
// A second one exits at once and leaves the job to claim_job's 10-minute reclaim.
const ac = new AbortController();
let busy = false, stopping = false;
const stop = () => {
  if (stopping) process.exit(1);
  if (!busy) process.exit(0);
  stopping = true;
  ac.abort();
};
process.on('SIGINT', stop).on('SIGTERM', stop);

const worker = env.WORKER_NAME || os.hostname();
console.log(JSON.stringify({ worker, genres: genres.length, started: new Date().toISOString() }));
let fails = 0;
while (!stopping) {
  busy = true;
  try {
    const got = await rpc(db, 'claim_job', { worker });
    fails = 0;
    const job = Array.isArray(got) ? got[0] : got; // nothing queued comes back as null or as a row of nulls
    if (job?.id) {
      console.log(JSON.stringify(await handleJob(job, { db, s3, run, engine, signal: ac.signal })));
      continue; // straight on to the next job
    }
  } catch (e) {
    fails++;
    console.error(JSON.stringify({ error: String(e?.message ?? e).slice(0, 200), retry_in_s: backoff(fails) / 1000 }));
  } finally {
    busy = false;
  }
  await sleep(fails ? backoff(fails) : 5000);
}
process.exit(0);
