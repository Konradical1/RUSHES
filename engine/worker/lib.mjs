// Everything the worker uses except the clients: the loop (serve), one job (handleJob) and their helpers.
// The pure helpers are exported for test.mjs. serve and handleJob take their clients as one argument so the test can pass fakes.
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { randomUUID } from 'node:crypto';
import { copyFile, link, mkdir, readdir, readFile, rename, rm, rmdir, stat, utimes, writeFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { styles } from '../lib/styles.mjs';
import { probe, pool } from '../lib/ff.mjs';

export const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg'; // the same lookup as lib/ff.mjs
const MAX_BYTES = 1.5e9; // all of a job's declared items together

export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const backoff = fails => Math.min(60_000, 5000 * 2 ** fails); // 10 s, 20 s, 40 s, then 60 s

// A speed switch (README, Speed switches), read when it is used so a test can set it: unset or not a number gives its default, 0 turns it off.
export const speed = (name, on) => { const v = Number(process.env[name] || on); return Number.isFinite(v) && v >= 0 ? v : on; };
// The worker's own switches from engine/.env, the only settings worker.mjs puts in process.env. An engine switch is left to the engine, which
// reads .env again on every run and never over a variable already set, so one copied here would stay as it was when the worker started.
// The engine's ingest cache keeps still frames of a person's items beside their notes for a day. The privacy text says this machine
// deletes its copies, so on the worker it is off unless RUSHES_INGEST_CACHE=1 is set here (the engine's own default is on).
export const keepFrames = () => (speed('RUSHES_INGEST_CACHE', 0) > 0 ? '1' : '0');
export const ownSwitches = file => Object.fromEntries(Object.entries(file).filter(([k]) => /^RUSHES_(DOWNLOAD_POOL|POLL_MS|LIVE_STAGE|PUT_POOL|STAGE_ASYNC|INBOX|INGEST_CACHE)$/.test(k)));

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
  if (error) throw Object.assign(new Error(error.message), { code: error.code }); // code: serve tells a missing claim_next by it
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

// out: a words job's story file, for `rushes.mjs script` with the request's file in mediaDir's place (no media, nothing to clean up).
export function buildArgs({ mediaDir, genre, jobId, recentReels = [], shots = null, out = null }) {
  const avoid = [...new Set(recentReels.map(r => r.variant).filter(v => /^\w[\w-]{0,39}$/.test(v ?? '')))];
  const used = [...new Set(recentReels.map(r => clean(r.title)).filter(Boolean))];
  // jobs.shots is written by the phone: only its words (cleaned) and item numbers go on.
  const day3 = (Array.isArray(shots) ? shots : []).slice(0, 3).map(x => ({ words: clean(x?.words), n: Number.isInteger(x?.n) ? x.n : null })).filter(x => x.words);
  return ['rushes.mjs', out ? 'script' : 'make', mediaDir, '--style', genre, '--name', jobId, ...(out ? ['--out', out] : ['--clean']),
    ...(avoid.length ? ['--avoid', avoid.join(',')] : []), ...(used.length ? ['--used', used.join('|')] : []),
    ...(day3.length ? ['--shots', JSON.stringify(day3)] : [])];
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

// THE SKIP LOG (jobs.report.items): one row per uploaded item, so a tester's clip that was dropped says why. The engine's report names
// files by the worker's NN.ext and its reasons can hold server paths (an ffmpeg error), so only the item number n and a short code leave.
const WHY = [
  [/not a photo or video/, 'not_media'], [/missing|not a file/, 'missing'], [/empty file/, 'empty'], [/too small/, 'too_small'],
  [/not a readable/, 'unreadable'], [/no video track/, 'no_video_track'], [/too short/, 'too_short'], [/could not be decoded/, 'undecodable'], [/duplicate of/, 'duplicate'], [/outranked/, 'outranked'],
  [/undescribed/, 'undescribed'], [/sensitive/, 'sensitive'], // a run where describe left everything out names each item in its error line
];
export const whyCode = s => WHY.find(([re]) => re.test(String(s)))?.[1] ?? 'other';
const numOf = name => (/^\d{2}\.[a-z0-9]{1,5}$/i.test(name ?? '') ? Number(name.slice(0, 2)) : -1);

// A run that found nothing usable writes no report; its last line names the files and why ("... (03.mov: video is too short; ...)"):
// up to five when ingest could use none, every one when describe left them all out.
export const skippedFrom = msg => [...String(msg ?? '').matchAll(/\b(\d{2}\.[a-z0-9]{1,5}): ([^;)]+)/gi)].map(m => ({ name: m[1], why: m[2] }));

// What a file is, from ffprobe's json. Frame rate and length only for a video (ffprobe gives a still 25 fps and 0.04 s).
export function factsOf(p, kind) {
  const v = p?.streams?.find(s => s.codec_type === 'video'), video = kind === 'video';
  const [a, b] = String(v?.avg_frame_rate ?? '').split('/').map(Number);
  const secs = Math.min(Number(p?.format?.duration) || Infinity, Number(v?.duration) || Infinity); // as ingest: the shorter of file and picture
  return {
    codec: /^[\w-]{1,24}$/.test(v?.codec_name ?? '') ? v.codec_name : null,
    w: Number.isInteger(v?.width) ? v.width : null, h: Number.isInteger(v?.height) ? v.height : null,
    fps: video && a > 0 && b > 0 ? +(a / b).toFixed(2) : null,
    seconds: video && Number.isFinite(secs) ? +secs.toFixed(2) : null,
    bytes: Number(p?.format?.size) || null,
    hdr: v ? ['arib-std-b67', 'smpte2084'].includes(v.color_transfer) : null, // HLG or PQ, the same test as ingest
    audio: p?.streams ? p.streams.some(s => s.codec_type === 'audio') : null,
  };
}

// items: the job's (valid) items; facts: factsOf per item, or null when the file was never downloaded or cannot be read;
// eng: the engine's report, or { skipped } read from its error. used: the reel shows it. why: null for a usable file the story left out.
export function skipLog(items, facts, eng) {
  const arr = a => (Array.isArray(a) ? a : []); // this runs on the failure path too: an odd report must not stop the job from being finished
  const why = new Map([
    ...arr(eng?.skipped).map(s => [numOf(s?.name), whyCode(s?.why)]),
    ...arr(eng?.undescribed).map(x => [numOf(x), 'undescribed']),
    ...arr(eng?.left_out_as_sensitive).map(x => [numOf(x), 'sensitive']),
  ]);
  const shown = new Set(arr(eng?.shown).map(numOf));
  return items.map((it, k) => {
    const f = facts?.[k] ?? factsOf(null);
    return {
      n: it.n, kind: ['photo', 'video'].includes(it.kind) ? it.kind : null, ext: it.ext.toLowerCase(), codec: f.codec, w: f.w, h: f.h, fps: f.fps,
      seconds: f.seconds, bytes: f.bytes ?? it.bytes, hdr: f.hdr, audio: f.audio, used: shown.has(it.n), why: why.get(it.n) ?? null,
    };
  });
}

// The engine's own stage times (its report's ms), as <stage>_ms next to the worker's download, engine and upload.
const engineStages = ms => Object.fromEntries(Object.entries(ms ?? {}).filter(([k, v]) => /^[a-z]{1,12}$/.test(k) && k !== 'total' && Number.isFinite(v)).map(([k, v]) => [`${k}_ms`, Math.round(v)]));

// A newer engine's call timings, kept in jobs.report when it gives them: what the describe calls and each story call took, and how many
// rule breaks the first draft had and the last one left. Numbers only, so no name or line of the roll rides along: a call's kind is
// kept only as a short code and hedged only as true or false; any other field is dropped.
const nums = (o, keys) => Object.fromEntries(keys.filter(k => Number.isFinite(o?.[k])).map(k => [k, o[k]]));
export function callsOf(eng) {
  const out = {};
  if (eng?.describe_calls && typeof eng.describe_calls === 'object') out.describe_calls = nums(eng.describe_calls, ['n', 'warm_ms', 'wall_ms', 'slowest_ms', 'cache_reads', 'cache_writes', 'out_tokens']);
  if (Array.isArray(eng?.story_calls)) {
    out.story_calls = eng.story_calls.slice(0, 20).map(c => ({
      kind: /^[a-z][a-z_-]{0,15}$/.test(c?.kind ?? '') ? c.kind : null, ...nums(c, ['ms', 'first_token_ms', 'out_tokens', 'thinking_tokens']),
      ...(typeof c?.hedged === 'boolean' ? { hedged: c.hedged } : {}),
    }));
  }
  return { ...out, ...nums(eng, ['rule_breaks_first_n', 'rule_breaks_left_n']) };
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
// A newer engine also prints "@stage <name>" as each stage starts, so the app can follow the run instead of reading "ingest" throughout.
export const stageAt = line => /^@stage (ingest|describe|story|voice|cut|render)\s*$/.exec(String(line))?.[1] ?? null;

// Runs a program without a shell. Resolves when it exits 0, otherwise rejects with its last stderr line.
export function run(cmd, args, { cwd, signal, timeout = 300_000, onLine, env } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, signal, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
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
// An item the phone sent early (the day inbox, below) points at its inbox object instead (use_inbox), which stays when the job ends.
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const inboxKey = (user, id) => `raw/${user}/inbox/${id}`;
const rawKey = (job, it) => (it.inbox ? inboxKey(job.user_id, it.inbox) : `raw/${job.user_id}/${job.id}/${nn(it)}.${it.ext}`);
// Items come from the phone: a bad ext could walk out of the media folder or the job's raw/ prefix.
const validItem = it => Number.isInteger(it?.n) && it.n >= 0 && it.n < 100 && /^[a-z0-9]{1,5}$/i.test(it.ext ?? '') && Number.isFinite(it.bytes) && it.bytes > 0
  && (it.inbox == null || UUID.test(it.inbox));

// Jobs running at once on this worker (WORKER_JOBS) share one engine folder. A job's own files carry its id (worker/jobs/<id>,
// work/<id>-<style>, out/<id>-*), so only two things are shared: the cache folders (dropCache) and the GPU encoder.
// round: the inbox's notes round while one runs ({ user, done }), which a job of that person waits for (handleJob).
const shared = { jobs: 0, since: 0, cleaning: null, gpu: false, round: null };

// The engine's notes on each photo and video (cache/desc: what it shows, overheard speech, on-screen text) and its spoken lines (cache/tts)
// would outlive the user's account, so the files written while jobs run are deleted. Jobs running together share these folders, and one
// job's render may read a line another job just spoke (cache/tts is keyed by voice and text), so nothing goes while any job runs: the
// last job to finish deletes every file written since the first job of that stretch started. Older ones stay (the owner's own notes,
// the Dell's demo roll). A job's notes are not in cache/desc any more: they are in the person's own folder (dropNotes, below).
// ponytail: a queue that never empties keeps these files until it does; give the engine a cache folder per job if that ever happens.
const dropCache = (engine, since) => Promise.allSettled(['desc', 'tts'].map(async d => {
  const c = path.join(engine, 'cache', d);
  for (const f of await readdir(c).catch(() => [])) {
    const p = path.join(c, f);
    if ((await stat(p).catch(() => null))?.mtimeMs >= since) await rm(p, { force: true }).catch(() => {});
  }
}));

// A REMAKE DOES NOT PAY FOR THE NOTES AGAIN. The notes on a roll are most of what a reel costs, and a remake sends the same day's roll.
// So each person's notes go in a folder of their own (cache/notes/<user id>, RUSHES_NOTES for the engine) and stay NOTES_KEEP_MS, long
// enough for the day's remakes; dropNotes deletes older ones after every job and once an hour. They hold what the photos and videos
// show and what was said in them, never the files themselves, and never leave this machine. The engine's ingest cache sits there too
// (RUSHES_INGEST_CACHE: one folder per item, with the frames it took of it) and goes the same way.
// ponytail: deleting the account does not reach this folder, so a deleted account's notes last up to a day; delete the folder from
// the account deletion if that day is too long.
const NOTES_KEEP_MS = 24 * 3600_000;
const notesDir = (engine, userId) => path.join(engine, 'cache', 'notes', /^[0-9a-f-]{36}$/i.test(userId ?? '') ? userId : 'none');
// root: the inbox's copies (cache/inbox, below) go the same way.
export async function dropNotes(engine, before = Date.now() - NOTES_KEEP_MS, root = path.join(engine, 'cache', 'notes')) {
  for (const u of await readdir(root).catch(() => [])) {
    const d = path.join(root, u);
    for (const f of await readdir(d).catch(() => [])) {
      if ((await stat(path.join(d, f)).catch(() => null))?.mtimeMs < before) await rm(path.join(d, f), { recursive: true, force: true }).catch(() => {});
    }
    await rmdir(d).catch(() => {}); // goes only when empty
  }
}

// The worker's copy of each inbox object: cache/inbox/<user id>/<inbox id>.<ext>, dated when it was taken. inboxCopy: its path when it is
// there whole (bytes long), else null. place: a hard link costs nothing and the job folder going takes only the link; a copy where it cannot.
const inboxDir = (engine, user) => path.join(engine, 'cache', 'inbox', UUID.test(user ?? '') ? user : 'none');
const inboxCopy = async (engine, user, id, ext, bytes) => {
  const f = path.join(inboxDir(engine, user), `${id}.${ext}`);
  return (await stat(f).catch(() => null))?.size === bytes ? f : null;
};
const place = (from, to) => link(from, to).catch(() => copyFile(from, to));

// The job's genre (pickGenre among the public ones `allowed` takes) and the person's last reels, for --avoid and --used.
async function genreOf(db, job, allowed = id => Object.hasOwn(styles, id)) {
  const [priv, recent, pub] = await Promise.all([
    db.from('profile_private').select('liked_styles').eq('id', job.user_id).maybeSingle(),
    db.from('reels').select('variant, title').eq('user_id', job.user_id).order('created_at', { ascending: false }).limit(10),
    db.from('genres').select('id').eq('public', true),
  ]);
  for (const r of [priv, recent, pub]) if (r.error) throw new Error(r.error.message);
  const genre = pickGenre({ job, likedStyles: priv.data?.liked_styles, publicGenres: (pub.data ?? []).map(g => g.id).filter(allowed) });
  if (!allowed(genre)) throw new Error('unknown style');
  return { genre, recent: recent.data ?? [] };
}

// The reel's stamps (reels.engine, reels.writer): the engine's commit and the writer model's id as the engine reported them, or null.
export const shaOf = s => (/^[0-9a-f]{7,40}$/.test(s ?? '') ? s : null);
export const modelOf = s => (/^[\w.:-]{1,80}$/.test(s ?? '') ? s : null);

// One job, start to end. deps: { db (service-role supabase client), s3 { get, put, del }, run, engine (folder), signal, venc (RUSHES_VENC) }.
// Returns the job's log line. Throws only when Supabase cannot be told the outcome; the 10-minute reclaim covers that.
export async function handleJob(job, { db, s3, run, engine, signal, venc }) {
  if (job.way === 'words') return handleWords(job, { db, run, engine, signal });
  const t0 = Date.now();
  const dir = path.join(engine, 'worker', 'jobs', job.id), media = path.join(dir, 'media'), outDir = path.join(engine, 'out');
  const items = Array.isArray(job.items) ? job.items : [], valid = items.filter(validItem);
  let genre = job.genre, report = null, ran = false, eng = null, probing = null, ts = t0;
  // ms: each worker step is a lap from where the last one ended, so they add up to worker_ms (the claim to the report) and no time falls
  // between them: claim_ms (the job's lookups and the first stage write), download_ms, prep_ms (the download's end to the engine's spawn:
  // the ingest stage write unless RUSHES_STAGE_ASYNC, and the last jobs' cache clean-up), engine_ms (the whole run), report_ms (finding and reading its report) and
  // upload_ms. Also the engine's own stages once it has written its report, download_mb, download_sum_ms (each file's GET added up: above
  // download_ms when files come in side by side), startup_ms (the engine's spawn to its first "@stage" line: node and the imports) and
  // stage_write_max_ms (the slowest jobs.stage write done by then, waited for or not).
  const stages = {};
  const lap = k => { const now = Date.now(); stages[k] = now - ts; ts = now; };
  // RUSHES_STAGE_ASYNC: the download, ingest and upload stage writes join the ordered chain the "@stage" writes use, and nothing waits for
  // them (each is a round trip to Supabase); every write then applies only while the job is running, so one that lands after finish_job or
  // a requeue changes nothing. 0: those three are waited for, as before.
  const quiet = speed('RUSHES_STAGE_ASYNC', 1) > 0;
  let writes = Promise.resolve();
  const setStage = stage => { // progress only: never fails a job
    const t = Date.now(), took = () => { stages.stage_write_max_ms = Math.max(stages.stage_write_max_ms ?? 0, Date.now() - t); };
    const q = db.from('jobs').update({ stage }).eq('id', job.id);
    return (quiet ? q.eq('status', 'running') : q).then(took, took);
  };
  const stageTo = stage => { if (!quiet) return setStage(stage); writes = writes.then(() => setStage(stage)); };
  // A retry whose earlier call went through but lost its reply finds the job no longer running: that is finished.
  const finish = args => retry(() => rpc(db, 'finish_job', { job: job.id, ...args }).catch(e => { if (!/not_running/.test(e.message)) throw e; }), 5);
  // The phone hears the job ended even when the app is closed (supabase/functions/push: done or failed for good). Never fails the job.
  const push = () => Promise.resolve().then(() => db.functions.invoke('push/job', { body: { job: job.id } })).then(() => {}, () => {});
  // The report finish_job keeps, also for a failed job (those are the ones worth reading): the reel's fields once there are any, the
  // engine's call timings (callsOf), when the job was claimed (this machine's clock: jobs.claimed_at is the heartbeat's), the skip log and
  // the stage times. A run that failed wrote no report, so its error line gives what it can.
  // inbox: the items the phone sent early, how many of those this worker had already (the rest came from R2), how long the job waited for
  // that person's notes round, and the cache hits that followed in the engine.
  const inbox = { items: valid.filter(it => it.inbox).length, local: 0 };
  const reportOf = async e => {
    const items = skipLog(valid, await probing, eng ?? { skipped: skippedFrom(e?.message) });
    return {
      ...report, ...callsOf(eng), claimed_at: new Date(t0).toISOString(), items, stages: { ...stages, worker_ms: Date.now() - t0, ...engineStages(eng?.ms) },
      ...(inbox.items && { inbox: { ...inbox, ...nums(eng, ['ingested_from_cache', 'described_from_cache']) } }),
    };
  };
  // ponytail: a failed delete leaves the object behind; a bucket lifecycle rule on raw/ is the backstop
  const dropRaw = () => Promise.all(valid.filter(it => !it.inbox).map(it => s3.del(rawKey(job, it)).catch(() => {}))); // inbox_trash deletes the inbox's
  // SHARED CLIPS (jobs.keep, set by the app's set_keep: "share these clips to help make RUSHES better"). Read again once the reel is made,
  // since the app may set it after the claim. This worker's copies of every item (the inbox's too: they were placed in media/ like the rest)
  // go to keep/{user}/{job}/NN.ext, then items.json, then kept_at; keepSweep deletes them once keep goes off. A failure is logged and
  // deletes what went up, and the job stays finished. True when they were kept.
  const keepClips = async () => {
    const pre = `keep/${job.user_id}/${job.id}/`, sent = [];
    try {
      const { data, error } = await db.from('jobs').select('keep').eq('id', job.id).maybeSingle();
      if (error) throw new Error(error.message);
      if (data?.keep !== true) return false;
      const put = (name, file, type) => { const p = s3.put(pre + name, file, type); sent.push(p.then(() => pre + name, () => pre + name)); return p; };
      await pool(valid, 4, it => put(`${nn(it)}.${it.ext}`, path.join(media, `${nn(it)}.${it.ext}`), 'application/octet-stream'));
      const list = path.join(dir, 'items.json');
      await writeFile(list, JSON.stringify({ job: job.id, day: job.day, kind: job.kind, genre,
        items: valid.map(it => ({ n: it.n, name: `${nn(it)}.${it.ext}`, kind: it.kind, ext: it.ext, taken_at: it.taken_at, bytes: it.bytes })) }));
      await put('items.json', list, 'application/json');
      const r = await db.from('jobs').update({ kept_at: new Date().toISOString() }).eq('id', job.id);
      if (r.error) throw new Error(r.error.message);
      return true;
    } catch (e) {
      console.error(JSON.stringify({ job: job.id, keep: 'the shared clips could not be kept', error: String(e?.message ?? e).slice(0, 200) }));
      await Promise.allSettled((await Promise.all(sent)).map(k => s3.del(k))); // each once its upload is over (a file being read cannot go on Windows)
      return false;
    }
  };
  if (!shared.jobs++) shared.since = t0; // counted out in finally
  // claim_job hands a running job out again once its claimed_at is 10 minutes old, and long clips can take longer than that:
  // without this, another slot would make the same job too (paid twice, two runs in one folder). Renewed every minute while
  // the job is here, stopped in finally on every way out. Like setStage, a lost beat never fails the job.
  // ponytail: the Dell's clock, not the database's; a clock minutes behind needs a heartbeat RPC that writes now().
  const beat = setInterval(() => db.from('jobs').update({ claimed_at: new Date().toISOString() }).eq('id', job.id).eq('status', 'running')
    .then(() => {}, () => {}), 60_000);
  try {
    signal?.throwIfAborted();
    if (!items.length) throw new Error('no items');
    if (valid.length < items.length) throw new Error('bad items');
    if (items.reduce((a, it) => a + it.bytes, 0) > MAX_BYTES) throw new Error('too big');

    let recent;
    ({ genre, recent } = await genreOf(db, job));

    await stageTo('download');
    lap('claim_ms');
    await mkdir(media, { recursive: true });
    let bytes = 0, each = 0;
    const fetchItem = async it => {
      signal?.throwIfAborted();
      const file = path.join(media, `${nn(it)}.${it.ext}`), t = Date.now();
      // An inbox item this worker already holds whole is not downloaded again; else, or if it cannot be placed, it comes from R2 as any item.
      const copy = it.inbox && await inboxCopy(engine, job.user_id, it.inbox, it.ext, it.bytes);
      if (copy && await place(copy, file).then(() => true, () => false)) inbox.local++;
      else if (await s3.get(rawKey(job, it), file, it.inbox ? Number(it.bytes) : undefined) === false) throw new Error('an item in storage is not the file that was sent');
      each += Date.now() - t;
      const { size } = await stat(file); // not `bytes += await ...`, which reads bytes before the wait and loses the files landing meanwhile
      bytes += size;
      const taken = new Date(it.taken_at);
      if (it.taken_at && !isNaN(taken)) await utimes(file, taken, taken); // the engine dates a file by its mtime when it has no date inside
    };
    // RUSHES_DOWNLOAD_POOL files at once, biggest first so the longest one starts at once (each GET waits ~140 ms for its first byte,
    // and 4 at once took R2 from 15.9 to 25.1 MB/s on the Mac). 1 is the old serial loop. A failed file fails the job as before, but only once the files already
    // coming in are written: one still open cannot be deleted on Windows, and the job folder would keep part of someone's roll.
    const lanes = Math.max(1, Math.floor(speed('RUSHES_DOWNLOAD_POOL', 4)));
    if (lanes === 1) for (const it of items) await fetchItem(it);
    else {
      const started = [];
      await pool([...items].sort((a, b) => b.bytes - a.bytes), lanes, it => { const p = fetchItem(it); started.push(p); return p; })
        .catch(async e => { await Promise.allSettled(started); throw e; });
    }
    lap('download_ms');
    Object.assign(stages, { download_mb: +(bytes / 1e6).toFixed(1), download_sum_ms: each });
    // What each file is, read while the engine runs. Never rejects: a file ffprobe cannot read gets nulls.
    probing = pool(items, 4, it => probe(path.join(media, `${nn(it)}.${it.ext}`)).then(p => factsOf(p, it.kind), () => null));

    await stageTo('ingest');
    let stage = 'ingest', live = false;
    // RUSHES_LIVE_STAGE: each "@stage" line is written as it comes, one write after another so two stages a moment apart land in order,
    // and nothing waits for them (setStage never rejects). Once one came, the table rows at the end are not written: they would take
    // the stage back to ingest. An engine that prints no "@stage" line, or 0 here, keeps the table rows as before.
    const liveStage = speed('RUSHES_LIVE_STAGE', 1) > 0;
    await shared.cleaning; // the last stretch's cache files are gone before this engine run can reuse one of them
    // A notes round for this person is writing the very notes and ingest this run would otherwise pay for and decode again: wait for it
    // (at most its ROUND_MS). Nobody else's round is waited for.
    if (shared.round?.user === job.user_id) { const w = Date.now(); await shared.round.done; inbox.wait_ms = Date.now() - w; }
    // h264_nvenc: a GeForce card opens only a few encoder sessions at once, the engine's cut alone opens up to four, and its render has
    // no software fallback. So one job at a time encodes on the GPU and the others on the CPU (the engine reads RUSHES_VENC; the
    // environment wins over its .env).
    const gpu = venc === 'h264_nvenc' && !shared.gpu;
    if (gpu) shared.gpu = true;
    ran = true; // from here the engine may be paying for AI calls
    lap('prep_ms');
    try {
      await run(process.execPath, buildArgs({ mediaDir: media, genre, jobId: job.id, recentReels: recent, shots: job.shots }), {
        cwd: engine, signal, timeout: 300_000, env: { ...process.env, RUSHES_NOTES: notesDir(engine, job.user_id), RUSHES_INGEST_CACHE: keepFrames(), ...(venc === 'h264_nvenc' && !gpu ? { RUSHES_VENC: 'libx264' } : {}) },
        onLine: l => {
          if (stages.startup_ms === undefined && stageAt(l)) stages.startup_ms = Date.now() - ts;
          const at = liveStage && stageAt(l);
          if (at) { live = true; if (at !== stage) { stage = at; writes = writes.then(() => setStage(at)); } return; }
          const s = stageFromLine(l); if (!live && s && s !== stage) setStage(stage = s);
        },
      });
    } finally {
      if (gpu) shared.gpu = false;
      lap('engine_ms');
    }

    // From here the reel is made and paid for: a stop no longer interrupts, the job is finished.
    // The engine also saves its plan next to the report (<name>.plan.json), to render again: that is not the report.
    const name = (await readdir(outDir)).find(f => f.startsWith(`${job.id}-`) && f.endsWith('.json') && !f.endsWith('.plan.json'));
    if (!name) throw new Error('could not make this reel: no report');
    eng = JSON.parse(await readFile(path.join(outDir, name), 'utf8'));
    report = parseReport(eng);
    const mp4 = path.join(outDir, name.replace(/\.json$/, '.mp4')), jpg = path.join(dir, 'poster.jpg');
    lap('report_ms');
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', '-ss', '1', '-i', mp4, '-frames:v', '1', '-q:v', '3', jpg], { timeout: 60_000 });

    await stageTo('upload');
    const id = randomUUID();
    const reel = {
      id, genre, variant: report.variant, title: report.title, seconds: report.seconds,
      video_key: `reels/${job.user_id}/${id}.mp4`, poster_key: `reels/${job.user_id}/${id}.jpg`, music_credit: report.music_credit,
      engine: shaOf(eng.engine), writer: eng.fallback ? null : modelOf(eng.model), // a plain cut had no writer
    };
    if (speed('RUSHES_PUT_POOL', 2) <= 1) {
      await s3.put(reel.video_key, mp4, 'video/mp4');
      await s3.put(reel.poster_key, jpg, 'image/jpeg');
    } else {
      // RUSHES_PUT_POOL: the reel and its poster go up at the same time. One that fails goes up again on its own, as before, once the
      // other is done (a file still being read cannot be deleted on Windows); failing again fails the job as before.
      const puts = [[reel.video_key, mp4, 'video/mp4'], [reel.poster_key, jpg, 'image/jpeg']];
      const got = await Promise.allSettled(puts.map(p => s3.put(...p)));
      for (const [k, g] of got.entries()) {
        if (g.status === 'fulfilled') continue;
        console.error(JSON.stringify({ job: job.id, fallback: 'an upload failed alongside the other, sending it alone' }));
        await s3.put(...puts[k]);
      }
    }
    lap('upload_ms'); // the poster frame and both uploads
    const done = await reportOf(), tf = Date.now();
    await finish({ ok: true, reel, error: null, usd: report.usd, report: done });
    const finishMs = Date.now() - tf; // the one step the report cannot hold (it is the report's write), so it goes in the log line
    push(); // not waited for: the shared clips and the clean-up go on meanwhile
    const kept = await keepClips();
    await dropRaw();
    return { job: job.id, ok: true, genre, seconds: report.seconds, usd: report.usd, ms: Date.now() - t0, finish_ms: finishMs, ...(kept && { kept }) };
  } catch (e) {
    if (signal?.aborted) {
      // Stopping: put the job back as it was, so a restart does not cost the user one of their two tries.
      const { error } = await db.from('jobs').update({ status: 'queued', stage: null, attempts: Math.max(0, (job.attempts ?? 1) - 1) }).eq('id', job.id).eq('status', 'running');
      if (error) throw new Error(error.message);
      return { job: job.id, ok: false, genre, requeued: true, ms: Date.now() - t0 };
    }
    const error = userSafeError(e);
    // A failed engine run has still paid for what it got through, and the daily cap only sees jobs.usd.
    // ponytail: 0.02 per item + 0.06 mirror settings est_usd_per_item and est_usd_story; this overcounts an early
    // failure, the safe side for the cap. Read the real settings if they change.
    const usd = report?.usd ?? (ran ? items.length * 0.02 + 0.06 : null);
    await finish({ ok: false, reel: null, error, usd, report: await reportOf(e) });
    // The raw clips stay for the second try and go once the job has failed for good.
    const { data } = await db.from('jobs').select('status').eq('id', job.id).maybeSingle();
    if (data?.status === 'failed') await Promise.all([dropRaw(), push()]);
    return { job: job.id, ok: false, genre, error, usd, ms: Date.now() - t0 };
  } finally {
    clearInterval(beat);
    // Nothing of the roll stays on this machine. genre is only part of a path once it is a known style.
    // The last job out takes the cache files with it (dropCache), decided here at once so a job starting meanwhile waits for it.
    const cleaning = !--shared.jobs && (shared.cleaning = dropCache(engine, shared.since));
    await probing; // a file ffprobe still holds open cannot be deleted on Windows
    // allSettled: one delete failing (no out/ yet, a file still held open on Windows) must not skip or outrun the others.
    await Promise.allSettled([
      rm(dir, { recursive: true, force: true }),
      Object.hasOwn(styles, genre) && rm(path.join(engine, 'work', `${job.id}-${genre}`), { recursive: true, force: true }),
      readdir(outDir).then(fs => Promise.all(fs.filter(f => f.startsWith(`${job.id}-`)).map(f => rm(path.join(outDir, f), { force: true })))),
      cleaning, dropNotes(engine),
    ]);
  }
}

// THE WORDS WAY (contract section 2; supabase/migrations/20261210000300_three_ways.sql). The job carries the phone's notes on each pick
// (jobs.notes) and no file. The engine writes the plan from them (`rushes.mjs script`, text only) and finish_words hands it to the phone,
// which cuts and renders the reel itself. Nothing is downloaded, rendered, uploaded or pushed; the request and the plan written here go in
// finally. Only the genres the phone renders.
export const WORDS_GENRES = ['recap', 'roast'];
const WORDS_TOP = new Set(['v', 'engine', 'seed', 'owner', 'sfx', 'items']);
const WORDS_ITEM = new Set(['id', 'n', 'kind', 'origin', 'taken', 'epoch', 'place', 'dur', 'hasAudio', 'lens', 'desc']);
const EST_USD_STORY = 0.06; // ponytail: mirrors settings.est_usd_story, as handleJob's failure estimate does; only when the run left no { usd }
// The phone waits 90 s for its story, then makes the reel from its own line bank and cancels the job (mobile/src/lib/local.ts STORY_WAIT_MS):
// a story begun later is paid for and never used.
const WORDS_LATE_MS = 90_000;
// The request checked before anything runs: what is wrong with it, or null. Its shape only: the engine keeps just the notes it reads
// (lib/ai.mjs wordsItem), but a request with a field the contract does not have (a path, frames, a hash) is refused, so a phone that sends
// more than it promised is found out instead of quietly trimmed.
export function wordsProblem(notes) {
  if (!notes || typeof notes !== 'object' || Array.isArray(notes)) return 'is not an object';
  if (Buffer.byteLength(JSON.stringify(notes)) > 256_000) return 'is over 256 kB';
  const extra = Object.keys(notes).find(k => !WORDS_TOP.has(k));
  if (extra) return `has a field "${extra.slice(0, 40)}"`;
  if (notes.v !== 1) return 'is not version 1';
  if (!Array.isArray(notes.items) || !notes.items.length || notes.items.length > 60) return 'needs 1 to 60 items';
  if (notes.sfx != null && !(Array.isArray(notes.sfx) && notes.sfx.length <= 100 && notes.sfx.every(s => /^[\w-]{1,40}$/.test(s ?? '')))) return 'has a bad sound effect name';
  if (notes.owner != null && typeof notes.owner !== 'string') return 'has a bad owner';
  const ids = new Set();
  for (const it of notes.items) {
    if (!it || typeof it !== 'object' || Array.isArray(it)) return 'has an item that is not an object';
    const bad = Object.keys(it).find(k => !WORDS_ITEM.has(k));
    if (bad) return `has an item field "${bad.slice(0, 40)}"`;
    if (!/^c\d{2,3}$/.test(it.id ?? '') || ids.has(it.id)) return 'has a bad or repeated item id';
    ids.add(it.id);
    if (!Number.isInteger(it.n) || it.n < 1 || it.n > 999) return 'has a bad item number';
    if (!['photo', 'video'].includes(it.kind)) return 'has an item that is not a photo or a video';
    if (it.desc != null && (typeof it.desc !== 'object' || Array.isArray(it.desc))) return 'has notes that are not an object';
  }
  return null;
}

async function handleWords(job, { db, run, engine, signal }) {
  const t0 = Date.now(), dir = path.join(engine, 'worker', 'jobs', job.id), out = path.join(dir, 'story.json'), stages = {};
  let genre = job.genre, ran = false, why = null; // why: what was wrong with the request, for this machine's log only
  const finish = args => retry(() => rpc(db, 'finish_words', { job: job.id, ...args }).catch(e => { if (!/not_running/.test(e.message)) throw e; }), 5); // as handleJob's finish
  const reportOf = (story = null) => ({
    ...callsOf(story && { story_calls: story.calls, rule_breaks_first_n: story.plan.firstIssues?.length, rule_breaks_left_n: story.plan.issues?.length }),
    claimed_at: new Date(t0).toISOString(), stages: { ...stages, worker_ms: Date.now() - t0 },
  });
  // Too late (WORDS_LATE_MS): ended with nothing run or spent. Both times are the database's (claim_next stamps claimed_at), so this machine's
  // clock does not count. created_at, not queued_at: a first try that failed goes back to the queue with a new queued_at, and the phone stopped
  // waiting all the same (it comes back here once more and fails for good).
  if (Date.parse(job.claimed_at) - Date.parse(job.created_at) > WORDS_LATE_MS) {
    await finish({ ok: false, story: null, error: 'too late', usd: null, report: reportOf() });
    return { job: job.id, ok: false, way: 'words', genre, error: 'too late', usd: null, ms: Date.now() - t0 };
  }
  try {
    signal?.throwIfAborted();
    why = wordsProblem(job.notes);
    if (why) throw new Error(`could not make this reel: the words request ${why}`);
    let recent;
    ({ genre, recent } = await genreOf(db, job, id => WORDS_GENRES.includes(id) && Object.hasOwn(styles, id)));
    stages.claim_ms = Date.now() - t0;
    await mkdir(dir, { recursive: true });
    const input = path.join(dir, 'words.json'), t = Date.now();
    await writeFile(input, JSON.stringify(job.notes));
    ran = true; // from here the engine may be paying for the writer
    try {
      await run(process.execPath, buildArgs({ mediaDir: input, genre, jobId: job.id, recentReels: recent, shots: job.shots, out }), { cwd: engine, signal, timeout: 240_000 });
    } finally { stages.engine_ms = Date.now() - t; }
    const got = JSON.parse(await readFile(out, 'utf8'));
    if (!Array.isArray(got?.plan?.beats) || !(Number.isFinite(got.usd) && got.usd >= 0)) throw new Error('could not make this reel: bad story');
    // jobs.story, what the phone gets: the plan as the phone's own writeStory returns it, and the stamps its reel row keeps
    const story = { plan: got.plan, usd: got.usd, engine: shaOf(got.engine), writer: modelOf(got.writer) };
    await finish({ ok: true, story, error: null, usd: got.usd, report: reportOf(got) });
    return { job: job.id, ok: true, way: 'words', genre, usd: got.usd, ms: Date.now() - t0 };
  } catch (e) {
    if (signal?.aborted) { // as handleJob: back in the queue, the try not counted
      const { error } = await db.from('jobs').update({ status: 'queued', stage: null, attempts: Math.max(0, (job.attempts ?? 1) - 1) }).eq('id', job.id).eq('status', 'running');
      if (error) throw new Error(error.message);
      return { job: job.id, ok: false, way: 'words', genre, requeued: true, ms: Date.now() - t0 };
    }
    // What the run says it spent (its story file: the plan's, or a failed story's { usd }), else the estimate.
    const spent = ran ? await readFile(out, 'utf8').then(s => JSON.parse(s)?.usd).catch(() => null) : null;
    const error = userSafeError(e), usd = ran ? (Number.isFinite(spent) && spent >= 0 ? spent : EST_USD_STORY) : null;
    await finish({ ok: false, story: null, error, usd, report: reportOf() });
    return { job: job.id, ok: false, way: 'words', genre, error, usd, ms: Date.now() - t0, ...(why && { why }) };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {}); // the person's notes and the plan
  }
}

// THE DAY INBOX (RUSHES_INBOX, off unless 1; the server's side is supabase/migrations/20261205000001_inbox.sql). With the person's yes the
// phone sends the day's picked items before the tap; this loop, beside the job slots, finds each one in R2 (inbox_todo, a HEAD of ~80 ms,
// inbox_mark 'stored'), keeps a copy (cache/inbox) and writes its notes and its ingest cache in rounds with `rushes.mjs notes`, so at the tap
// the job takes the copy and the engine finds both in the person's notes folder. A round goes when ROUND_ITEMS wait, the oldest has waited
// ROUND_WAIT_MS, or the app said the tap is near (inbox_note_now): one note alone pays again for the ~7,600-token prompt the notes share,
// which Anthropic keeps for five minutes. One round at a time, never started while a job is being made here, and no download meanwhile
// either (a job takes what it needs from R2 itself). Every minute it deletes what inbox_trash lists, in R2 and here.
const ROUND_ITEMS = 4, ROUND_WAIT_MS = 10 * 60_000, ROUND_MS = 120_000, TRASH_MS = 60_000, INBOX_POLL_MS = 2000;
const EST_USD_PER_ITEM = 0.02; // ponytail: mirrors settings.est_usd_per_item, as handleJob's failure estimate does

// One look at the inbox. st (kept between passes): since (inbox id -> when its copy came), tried (ids a round left out: stay stored, not
// tried again), last (user -> their wanted_at when their last round started: the database's clock, as wanted_at), trashed (when
// inbox_trash was last asked), heads (inbox id -> when it was first and last looked for).
export async function inboxPass({ db, s3, run, engine, signal, log = console.log }, st) {
  const rows = ((await rpc(db, 'inbox_todo', { max: 500 })) ?? []).filter(r => UUID.test(r?.id ?? '') && UUID.test(r?.user_id ?? '') && /^[a-z0-9]{1,5}$/i.test(r?.ext ?? ''));
  // A signed item is looked for again once a tenth of its wait has gone by, at most every 30 s: a bound slot keeps its 7-day link, so one
  // whose upload never comes would be HEADed (an R2 Class B operation) every 2 s until inbox_trash drops it, up to two days.
  const now0 = Date.now(), look = rows.filter(r => {
    if (r.status !== 'signed') return false;
    const h = st.heads.get(r.id) ?? st.heads.set(r.id, { first: now0, last: 0 }).get(r.id);
    if (now0 - h.last < Math.min(30_000, (now0 - h.first) / 10)) return false;
    h.last = now0;
    return true;
  });
  await pool(look, 4, async r => {
    if (signal?.aborted) return; // stopping: no new look
    const size = await s3.head(inboxKey(r.user_id, r.id)); // null: not there yet. The server fails it an hour after its link ran out
    if (size != null && await rpc(db, 'inbox_mark', { id: r.id, status: 'stored', bytes: size }) === 'stored') Object.assign(r, { status: 'stored', bytes: size });
  });
  if (!shared.jobs) {
    // A copy is dated when it was taken, as handleJob dates a job's file (a clip's notes and ingest are filed by that and its length),
    // and written under a dot name (which the engine skips) until it is whole.
    const want = [];
    for (const r of rows) if (r.status === 'stored' && !await inboxCopy(engine, r.user_id, r.id, r.ext, Number(r.bytes))) want.push(r);
    await pool(want, 4, async r => {
      if (shared.jobs || signal?.aborted) return; // a job started meanwhile, or a stop: the copies under way finish, no new one starts
      const dir = inboxDir(engine, r.user_id), part = path.join(dir, `.${r.id}.part`), file = path.join(dir, `${r.id}.${r.ext}`);
      try {
        await mkdir(dir, { recursive: true });
        if (await s3.get(inboxKey(r.user_id, r.id), part, Number(r.bytes)) === false || (await stat(part)).size !== Number(r.bytes)) { await rm(part, { force: true }); await rpc(db, 'inbox_mark', { id: r.id, status: 'failed' }); return; }
        const taken = new Date(r.taken_at);
        if (!isNaN(taken)) await utimes(part, taken, taken);
        await rename(part, file);
        st.since.set(r.id, Date.now());
      } catch (e) { console.error(JSON.stringify({ inbox: 'a copy failed, tried again next time', error: String(e?.message ?? e).slice(0, 200) })); }
    });
    const waiting = new Map(); // user -> their items with a copy and no round yet, in inbox_todo's order (whoever asked last first)
    for (const r of rows) {
      if (r.status === 'stored' && !st.tried.has(r.id) && await inboxCopy(engine, r.user_id, r.id, r.ext, Number(r.bytes))) waiting.set(r.user_id, [...(waiting.get(r.user_id) ?? []), r]);
    }
    const now = Date.now();
    const due = [...waiting].find(([u, rs]) => rs.length >= ROUND_ITEMS || rs.some(r => now - (st.since.get(r.id) ?? 0) >= ROUND_WAIT_MS) || Date.parse(rs[0].wanted_at) > (st.last.get(u) ?? 0));
    // A job may have started during the copies. At most 60 items, the first sent: the engine thins a bigger roll without saying which, and the
    // round would then fail every item; the rest go in the next round.
    if (due && !shared.jobs && !signal?.aborted) await noteRound({ db, run, engine, signal, log }, st, due[0], due[1].slice(0, 60));
  }
  if (Date.now() - st.trashed >= TRASH_MS) {
    st.trashed = Date.now();
    const gone = [];
    await pool((await rpc(db, 'inbox_trash', { max: 100 })) ?? [], 4, async ({ id, key }) => {
      const user = String(key).split('/')[1];
      if (!UUID.test(id ?? '') || !UUID.test(user ?? '') || key !== inboxKey(user, id)) return;
      try {
        await s3.del(key); // a 404 is done too
        const dir = inboxDir(engine, user);
        for (const f of await readdir(dir).catch(() => [])) if (f.startsWith(`${id}.`) || f === `.${id}.part`) await rm(path.join(dir, f), { force: true });
        gone.push(id);
      } catch (e) { console.error(JSON.stringify({ inbox: 'a delete failed, listed again next time', error: String(e?.message ?? e).slice(0, 200) })); }
    });
    if (gone.length) await rpc(db, 'inbox_gone', { ids: gone });
  }
}

// One notes round: the person's waiting items (hard links in a folder of their own) through `rushes.mjs notes` with their notes folder.
// The line it prints says how many items have notes and which it left out (outranked, a repeat, unreadable). Those stay stored and usable at
// the tap; the rest are noted, or all failed when it broke or an item could not be described (the line does not say which), and the phone
// then uploads them at the tap as before. What it cost is split over its items (inbox_mark adds it to the day's spend).
async function noteRound({ db, run, engine, signal, log }, st, user, rows) {
  const t0 = Date.now(), dir = path.join(engine, 'cache', 'inbox-round'), names = rows.map(r => `${r.id}.${r.ext}`);
  st.last.set(user, Date.parse(rows[0].wanted_at) || 0);
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  for (const n of names) await place(path.join(inboxDir(engine, user), n), path.join(dir, n));
  let out = null;
  const done = run(process.execPath, ['rushes.mjs', 'notes', dir, '--name', `inbox-${user}`, '--clean'], {
    cwd: engine, signal, timeout: ROUND_MS, env: { ...process.env, RUSHES_NOTES: notesDir(engine, user), RUSHES_INGEST_CACHE: keepFrames() },
    onLine: l => { try { const j = JSON.parse(l); if (Number.isFinite(j?.notes)) out = j; } catch { /* the engine's other lines */ } },
  }).then(() => null, e => e);
  shared.round = { user, done };
  const err = await done;
  shared.round = null;
  // and the engine's work folder (frames, each clip's sound), which its --clean only deletes when the round ends well
  await Promise.allSettled([rm(dir, { recursive: true, force: true }), rm(path.join(engine, 'work', `inbox-${user}-notes`), { recursive: true, force: true, maxRetries: 3 })]);
  const skipped = new Set((Array.isArray(out?.skipped) ? out.skipped : []).map(s => s?.name));
  const whole = !err && out?.notes === names.filter(n => !skipped.has(n)).length;
  const usd = +((Number.isFinite(out?.usd) && out.usd >= 0 ? out.usd : EST_USD_PER_ITEM * rows.length) / rows.length).toFixed(6);
  const got = await Promise.all(rows.map(async (r, k) => {
    // stored again: its status stays, its usd is added. A round a stop broke leaves its items stored for the next start, its cost counted.
    const status = !whole ? (signal?.aborted ? 'stored' : 'failed') : skipped.has(names[k]) ? 'stored' : 'noted';
    await retry(() => rpc(db, 'inbox_mark', { id: r.id, status, usd }), 5); // as finish: a lost mark loses what the round cost
    if (status === 'stored') st.tried.add(r.id);
    if (status === 'failed') await rm(path.join(inboxDir(engine, user), names[k]), { force: true }).catch(() => {}); // or the next round pays for it again
    return status;
  }));
  log(JSON.stringify({ inbox_round: rows.length, noted: got.filter(s => s === 'noted').length, left_out: got.filter(s => s === 'stored').length,
    failed: got.filter(s => s === 'failed').length, usd: +(usd * rows.length).toFixed(5), ms: Date.now() - t0, ...(err && { error: userSafeError(err) }) }));
}

async function inboxLoop(deps) {
  const st = { since: new Map(), tried: new Set(), last: new Map(), trashed: 0, heads: new Map() }; // ponytail: grows by a few ids a day until a restart
  let fails = 0;
  while (!deps.signal?.aborted) {
    try { await inboxPass(deps, st); fails = 0; } catch (e) {
      fails++;
      console.error(JSON.stringify({ inbox: String(e?.message ?? e).slice(0, 200), retry_in_s: backoff(fails) / 1000 }));
    }
    await delay(fails ? backoff(fails) : INBOX_POLL_MS, null, { signal: deps.signal }).catch(() => {});
  }
}

// Shared clips a tester stopped sharing (set_keep false after handleJob's keepClips): their keep/{user}/{job}/ objects go, then kept_at.
// serve runs it every minute, on or off with the inbox. A failure leaves kept_at set, so the next sweep tries again.
const KEEP_SWEEP_MS = 60_000;
export async function keepSweep({ db, s3 }) {
  const { data, error } = await db.from('jobs').select('id, user_id').eq('keep', false).not('kept_at', 'is', null).limit(50);
  if (error) throw new Error(error.message);
  for (const j of data ?? []) {
    if (!UUID.test(j?.id ?? '') || !UUID.test(j?.user_id ?? '')) continue; // the prefix must name one job, never all of keep/
    const pre = `keep/${j.user_id}/${j.id}/`;
    await Promise.all((await s3.list(pre)).filter(k => k.startsWith(pre)).map(k => s3.del(k))); // a 404 is done too
    const r = await db.from('jobs').update({ kept_at: null }).eq('id', j.id);
    if (r.error) throw new Error(r.error.message);
  }
}

// The worker loop: `jobs` slots side by side, each asking claim_next (or claim_job, below) for a job, making it and asking again at once. With nothing queued a
// slot asks again in RUSHES_POLL_MS (1 s; 0 is the old 5 s, which left a queued job waiting 2.5 s on average); while Supabase cannot be
// reached it waits 10, 20, 40, then 60 s. Once signal aborts (Ctrl+C) every running job goes back in the queue (handleJob), waiting slots
// stop waiting, and serve returns when all of them are done.
// ponytail: two slots polling every second is ~170,000 claim_job calls a day; Realtime on jobs would push instead if that ever counts.
const pollMs = () => Math.max(250, speed('RUSHES_POLL_MS', 1000) || 5000); // never under 250 ms, so a typo cannot flood Supabase
export async function serve({ jobs = 1, worker, signal, log = console.log, ...deps }) {
  // A worker that died mid-round left that round's links and the engine's work folder for it (frames and sound of someone's clips):
  // noteRound deletes both only once its round ends, so they go here, on or off.
  const work = path.join(deps.engine, 'work');
  await Promise.allSettled([rm(path.join(deps.engine, 'cache', 'inbox-round'), { recursive: true, force: true }),
    ...(await readdir(work).catch(() => [])).filter(d => /^inbox-[0-9a-f-]{36}-notes$/i.test(d)).map(d => rm(path.join(work, d), { recursive: true, force: true }))]);
  const mine = new Set(); // claim_job hands a job out again after 10 minutes: one still being made here is not made twice side by side
  // claim_next (the three ways migration) hands out words jobs too; claim_job then only server ones. A database without claim_next yet says
  // the function is missing (PostgREST's PGRST202): claim_job instead, and claim_next is asked again a minute later, so a worker shipped
  // before the migration takes words jobs within a minute of it.
  let noNext = -Infinity;
  const claim = async () => {
    if (Date.now() - noNext >= 60_000) {
      try { return await rpc(deps.db, 'claim_next', { worker, ways: ['server', 'words'] }); } catch (e) {
        if (e.code !== 'PGRST202' && !/could not find the function/i.test(e.message)) throw e;
        noNext = Date.now();
      }
    }
    return rpc(deps.db, 'claim_job', { worker });
  };
  const slot = async () => {
    let fails = 0;
    while (!signal?.aborted) {
      try {
        const got = await claim();
        fails = 0;
        const job = Array.isArray(got) ? got[0] : got; // nothing queued comes back as null or as a row of nulls
        if (job?.id && !mine.has(job.id)) {
          mine.add(job.id);
          try { log(JSON.stringify(await handleJob(job, { ...deps, signal }))); } finally { mine.delete(job.id); }
          continue; // straight on to the next job
        }
      } catch (e) {
        fails++;
        console.error(JSON.stringify({ error: String(e?.message ?? e).slice(0, 200), retry_in_s: backoff(fails) / 1000 }));
      }
      await delay(fails ? backoff(fails) : pollMs(), null, { signal }).catch(() => {});
    }
  };
  // The inbox's copies go by the same sweep, on or off, two days after they were taken: inbox_trash normally takes them within 27 hours,
  // but not those of a deleted account (its rows go with it).
  const drop = () => { dropNotes(deps.engine); dropNotes(deps.engine, Date.now() - 2 * NOTES_KEEP_MS, path.join(deps.engine, 'cache', 'inbox')); };
  drop();
  const sweep = setInterval(drop, 3600_000); // a quiet queue still lets the day's notes go
  let unkeeping = null; // one keepSweep at a time
  const unkeep = () => { unkeeping ??= keepSweep(deps).catch(e => console.error(JSON.stringify({ keep: String(e?.message ?? e).slice(0, 200) }))).finally(() => { unkeeping = null; }); };
  unkeep();
  const unkeepEvery = setInterval(unkeep, KEEP_SWEEP_MS);
  const inbox = speed('RUSHES_INBOX', 0) > 0 && inboxLoop({ ...deps, signal, log });
  try { await Promise.all([...Array.from({ length: jobs }, slot), inbox]); } finally { clearInterval(sweep); clearInterval(unkeepEvery); await unkeeping; }
}
