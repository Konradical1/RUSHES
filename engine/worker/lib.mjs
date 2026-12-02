// Everything the worker loop uses except the clients and the loop itself.
// The pure helpers are exported for test.mjs. handleJob takes its clients as one argument so the test can pass fakes.
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rm, stat, utimes } from 'node:fs/promises';
import { styles } from '../lib/styles.mjs';

export const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg'; // the same lookup as lib/ff.mjs
const MAX_BYTES = 1.5e9; // all of a job's declared items together

export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const backoff = fails => Math.min(60_000, 5000 * 2 ** fails); // 10 s, 20 s, 40 s, then 60 s

// Calls fn until it works, waiting longer each time. Used when Supabase is unreachable.
export async function retry(fn, tries = Infinity) {
  for (let i = 1; ; i++) {
    try { return await fn(); } catch (e) {
      if (i >= tries) throw e;
      console.error(JSON.stringify({ error: String(e?.message ?? e).slice(0, 200), retry_in_s: backoff(i) / 1000 }));
      await sleep(backoff(i));
    }
  }
}

export async function rpc(db, name, args) {
  const { data, error } = await db.rpc(name, args);
  if (error) throw new Error(error.message);
  return data;
}

// The same roll hash as the engine's music pick: stable across runs and machines.
const hash = s => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);

// The job's own genre, or for 'auto' one of the user's liked styles that is still public (else any public one),
// picked by user and day so a retry of the same day gets the same style.
export function pickGenre({ job, likedStyles, publicGenres }) {
  if (job.genre && job.genre !== 'auto') return job.genre;
  const pub = [...(publicGenres ?? [])].sort();
  const liked = (likedStyles ?? []).filter(g => pub.includes(g)).sort();
  const pool = liked.length ? liked : pub;
  if (!pool.length) throw new Error('unknown style');
  return pool[hash(`${job.user_id}:${job.day}`) % pool.length];
}

// Titles of earlier reels go to the engine inside one flag value: no pipes (its separator), no control
// characters, and no leading dashes, so a title can never read as another flag.
const clean = s => String(s ?? '').replace(/[|\p{Cc}]/gu, ' ').replace(/\s+/g, ' ').trim().replace(/^-+\s*/, '').slice(0, 80);

export function buildArgs({ mediaDir, genre, jobId, recentReels = [] }) {
  const avoid = [...new Set(recentReels.map(r => r.variant).filter(v => /^\w[\w-]{0,39}$/.test(v ?? '')))];
  const used = [...new Set(recentReels.map(r => clean(r.title)).filter(Boolean))];
  return ['rushes.mjs', 'make', mediaDir, '--style', genre, '--name', jobId, '--clean',
    ...(avoid.length ? ['--avoid', avoid.join(',')] : []), ...(used.length ? ['--used', used.join('|')] : [])];
}

// The engine's .json report, cut down to what the reel row and the job keep. It has the server's paths in it,
// so the whole report never leaves the worker.
export function parseReport(json) {
  const r = typeof json === 'string' ? JSON.parse(json) : json;
  const out = {
    variant: r?.sub, title: typeof r?.title === 'string' ? r.title.trim().slice(0, 120) : r?.title,
    seconds: r?.seconds, music_credit: r?.music_credit ?? null, usd: r?.usd ?? 0,
    left_out: [r?.skipped, r?.undescribed, r?.left_out_as_sensitive].reduce((n, a) => n + (Array.isArray(a) ? a.length : 0), 0),
  };
  if (typeof out.variant !== 'string' || typeof out.title !== 'string' || !(Number.isFinite(out.seconds) && out.seconds > 0)
    || !(Number.isFinite(out.usd) && out.usd >= 0) || (out.music_credit !== null && typeof out.music_credit !== 'string')) {
    throw new Error('could not make this reel: bad report');
  }
  return out;
}

// What the app shows when a reel fails. Raw errors can hold paths, keys or stack traces, so they never pass through.
const SAFE = [
  [/timed out/i, 'that took too long. try again in a bit.'],
  [/no usable photos|nothing usable|no items/i, 'none of these photos or videos could be used.'],
  [/too big/i, 'these clips are too big together. try fewer.'],
  [/unknown style/i, 'that style is not available right now.'],
  [/could not make this reel/i, 'this reel could not be made. try again.'],
];
export const userSafeError = err => SAFE.find(([re]) => re.test(String(err?.message ?? err)))?.[1] ?? 'something went wrong. try again later.';

// The engine prints one row per stage ("story   30327  server, AI") when it is done; the job's stage follows them.
export const stageFromLine = line => /^(ingest|describe|story|voice|cut|render)\s+\d+\s/.exec(String(line))?.[1] ?? null;

// Runs a program without a shell. Resolves when it exits 0, otherwise rejects with its last stderr line.
export function run(cmd, args, { cwd, signal, timeout = 300_000, onLine } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, signal, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let err = '', late = false;
    const timer = setTimeout(() => { late = true; child.kill(); }, timeout);
    createInterface({ input: child.stdout }).on('line', l => onLine?.(l));
    child.stderr.on('data', d => { err = (err + d).slice(-4000); });
    child.on('error', e => { clearTimeout(timer); reject(e); });
    child.on('close', code => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(late ? 'timed out' : err.trim().split('\n').pop() || `exited with ${code}`));
    });
  });
}

const nn = it => String(it.n).padStart(2, '0');
const rawKey = (job, it) => `raw/${job.user_id}/${job.id}/${nn(it)}.${it.ext}`;
// Items come from the phone: a bad ext could walk out of the media folder or the job's raw/ prefix.
const validItem = it => Number.isInteger(it?.n) && it.n >= 0 && it.n < 100 && /^[a-z0-9]{1,5}$/i.test(it.ext ?? '') && Number.isFinite(it.bytes) && it.bytes > 0;

// One job, start to end. deps: { db (service-role supabase client), s3 { get, put, del }, run, engine (folder), signal }.
// Returns the job's log line. Throws only when Supabase cannot be told the outcome; the 10-minute reclaim covers that.
export async function handleJob(job, { db, s3, run, engine, signal }) {
  const t0 = Date.now();
  const dir = path.join(engine, 'worker', 'jobs', job.id), media = path.join(dir, 'media'), outDir = path.join(engine, 'out');
  const items = Array.isArray(job.items) ? job.items : [];
  let genre = job.genre, report = null, ran = false;
  const setStage = stage => db.from('jobs').update({ stage }).eq('id', job.id).then(() => {}, () => {}); // progress only: never fails a job
  // A retry whose earlier call went through but lost its reply finds the job no longer running: that is finished.
  const finish = args => retry(() => rpc(db, 'finish_job', { job: job.id, ...args }).catch(e => { if (!/not_running/.test(e.message)) throw e; }), 5);
  // ponytail: a failed delete leaves the object behind; a bucket lifecycle rule on raw/ is the backstop
  const dropRaw = () => Promise.all(items.filter(validItem).map(it => s3.del(rawKey(job, it)).catch(() => {})));
  try {
    signal?.throwIfAborted();
    if (!items.length) throw new Error('no items');
    if (!items.every(validItem)) throw new Error('bad items');
    if (items.reduce((a, it) => a + it.bytes, 0) > MAX_BYTES) throw new Error('too big');

    const [priv, recent, pub] = await Promise.all([
      db.from('profile_private').select('liked_styles').eq('id', job.user_id).maybeSingle(),
      db.from('reels').select('variant, title').eq('user_id', job.user_id).order('created_at', { ascending: false }).limit(10),
      db.from('genres').select('id').eq('public', true),
    ]);
    for (const r of [priv, recent, pub]) if (r.error) throw new Error(r.error.message);
    genre = pickGenre({ job, likedStyles: priv.data?.liked_styles, publicGenres: (pub.data ?? []).map(g => g.id) });
    if (!Object.hasOwn(styles, genre)) throw new Error('unknown style');

    await setStage('download');
    await mkdir(media, { recursive: true });
    for (const it of items) {
      signal?.throwIfAborted();
      const file = path.join(media, `${nn(it)}.${it.ext}`);
      await s3.get(rawKey(job, it), file);
      const taken = new Date(it.taken_at);
      if (it.taken_at && !isNaN(taken)) await utimes(file, taken, taken); // the engine dates a file by its mtime when it has no date inside
    }

    await setStage('ingest');
    let stage = 'ingest';
    ran = true; // from here the engine may be paying for AI calls
    await run(process.execPath, buildArgs({ mediaDir: media, genre, jobId: job.id, recentReels: recent.data ?? [] }), {
      cwd: engine, signal, timeout: 300_000,
      onLine: l => { const s = stageFromLine(l); if (s && s !== stage) setStage(stage = s); },
    });

    // From here the reel is made and paid for: a stop no longer interrupts, the job is finished.
    const name = (await readdir(outDir)).find(f => f.startsWith(`${job.id}-`) && f.endsWith('.json'));
    if (!name) throw new Error('could not make this reel: no report');
    report = parseReport(await readFile(path.join(outDir, name), 'utf8'));
    const mp4 = path.join(outDir, name.replace(/\.json$/, '.mp4')), jpg = path.join(dir, 'poster.jpg');
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-ss', '1', '-i', mp4, '-frames:v', '1', '-q:v', '3', jpg], { timeout: 60_000 });

    await setStage('upload');
    const id = randomUUID();
    const reel = {
      id, genre, variant: report.variant, title: report.title, seconds: report.seconds,
      video_key: `reels/${job.user_id}/${id}.mp4`, poster_key: `reels/${job.user_id}/${id}.jpg`, music_credit: report.music_credit,
    };
    await s3.put(reel.video_key, mp4, 'video/mp4');
    await s3.put(reel.poster_key, jpg, 'image/jpeg');
    await finish({ ok: true, reel, error: null, usd: report.usd, report });
    await dropRaw();
    return { job: job.id, ok: true, genre, seconds: report.seconds, usd: report.usd, ms: Date.now() - t0 };
  } catch (e) {
    if (signal?.aborted) {
      // Stopping: put the job back as it was, so a restart does not cost the user one of their two tries.
      const { error } = await db.from('jobs').update({ status: 'queued', stage: null, attempts: Math.max(0, (job.attempts ?? 1) - 1) }).eq('id', job.id).eq('status', 'running');
      if (error) throw new Error(error.message);
      return { job: job.id, ok: false, genre, requeued: true, ms: Date.now() - t0 };
    }
    const error = userSafeError(e);
    // A failed engine run has still paid for what it got through, and the daily cap only sees jobs.usd.
    // ponytail: 0.035 per item + 0.06 mirror settings est_usd_per_item and est_usd_story; this overcounts an early
    // failure, the safe side for the cap. Read the real settings if they change.
    const usd = report?.usd ?? (ran ? items.length * 0.035 + 0.06 : null);
    await finish({ ok: false, reel: null, error, usd, report });
    // The raw clips stay for the second try and go once the job has failed for good.
    const { data } = await db.from('jobs').select('status').eq('id', job.id).maybeSingle();
    if (data?.status === 'failed') await dropRaw();
    return { job: job.id, ok: false, genre, error, usd, ms: Date.now() - t0 };
  } finally {
    // Nothing of the roll stays on this machine. genre is only part of a path once it is a known style.
    // allSettled: one delete failing (no out/ yet, a file still held open on Windows) must not skip or outrun the others.
    await Promise.allSettled([
      rm(dir, { recursive: true, force: true }),
      Object.hasOwn(styles, genre) && rm(path.join(engine, 'work', `${job.id}-${genre}`), { recursive: true, force: true }),
      readdir(outDir).then(fs => Promise.all(fs.filter(f => f.startsWith(`${job.id}-`)).map(f => rm(path.join(outDir, f), { force: true })))),
      // The engine's notes on each photo and video (cache/desc: what it shows, overheard speech, on-screen text) and
      // its spoken lines (cache/tts) would outlive the user's account. One job runs at a time, so every file written
      // since t0 is this attempt's; older ones stay (the owner's own notes, the Dell's demo roll). A second try pays for describe again.
      ...['desc', 'tts'].map(async d => {
        const c = path.join(engine, 'cache', d);
        for (const f of await readdir(c).catch(() => [])) {
          const p = path.join(c, f);
          if ((await stat(p).catch(() => null))?.mtimeMs >= t0) await rm(p, { force: true }).catch(() => {});
        }
      }),
    ]);
  }
}
