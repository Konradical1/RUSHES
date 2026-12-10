// Offline self-check for the worker: node --test test.mjs
// No network, no keys, no engine run: handleJob gets fakes for Supabase, the bucket and the engine process.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { access, mkdir, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { pickGenre, buildArgs, parseReport, userSafeError, stageFromLine, stageAt, run, handleJob, serve, factsOf, skippedFrom, sleep, ownSwitches, inboxPass, keepSweep, wordsProblem } from './lib.mjs';
import { story, scriptOf, textOnly, MODELS } from '../lib/ai.mjs';
import { styles, WRITER, WRITER_WORDS } from '../lib/styles.mjs';

const REPORT = {
  out: '/Users/someone/engine/out/x-quandale-arrest.mp4', style: 'quandale', sub: 'arrest', title: ' Quandale Arrest ', seconds: 14.48, usd: 0.45307,
  music_credit: '"Spazzmatica Polka" by Kevin MacLeod (incompetech.com), CC BY 4.0', skipped: [{ name: '03.heic', why: 'not a photo or video' }],
  undescribed: [], left_out_as_sensitive: ['05.jpg'], script: ['line one'], model: 'claude-sonnet-5-5', engine: '6eaff47',
};

test('pickGenre keeps a chosen genre and picks auto from liked public styles by user and day', () => {
  assert.equal(pickGenre({ job: { genre: 'nature' }, likedStyles: ['recap'], publicGenres: ['recap'] }), 'nature');
  const job = { genre: 'auto', user_id: 'u1', day: '2026-12-01' };
  const g = pickGenre({ job, likedStyles: ['quandale', 'roast', 'gone'], publicGenres: ['recap', 'quandale', 'roast'] });
  assert.ok(['quandale', 'roast'].includes(g));
  assert.equal(pickGenre({ job, likedStyles: ['roast', 'quandale'], publicGenres: ['roast', 'recap', 'quandale'] }), g); // order does not matter
  const days = Array.from({ length: 20 }, (_, d) => pickGenre({ job: { ...job, day: `2026-12-${String(d + 1).padStart(2, '0')}` }, likedStyles: ['quandale', 'roast'], publicGenres: ['quandale', 'roast'] }));
  assert.equal(new Set(days).size, 2);
  assert.equal(pickGenre({ job, likedStyles: ['gone'], publicGenres: ['recap'] }), 'recap');
  assert.equal(pickGenre({ job, likedStyles: null, publicGenres: ['story'] }), 'story');
  assert.throws(() => pickGenre({ job, likedStyles: [], publicGenres: [] }), /unknown style/);
});

test('buildArgs passes recent variants and titles as safe flag values', () => {
  const base = ['rushes.mjs', 'make', '/m', '--style', 'recap', '--name', 'j1', '--clean'];
  const args = buildArgs({ mediaDir: '/m', genre: 'recap', jobId: 'j1', recentReels: [
    { variant: 'arrest', title: 'Quandale Arrest' }, { variant: 'arrest', title: 'a|b\nc' },
    { variant: '--fresh', title: '--clean' }, { variant: 'rush', title: '' }, { variant: null, title: null },
  ] });
  assert.deepEqual(args, [...base, '--avoid', 'arrest,rush', '--used', 'Quandale Arrest|a b c|clean']);
  assert.deepEqual(buildArgs({ mediaDir: '/m', genre: 'recap', jobId: 'j1' }), base);
  assert.deepEqual(buildArgs({ mediaDir: '/m', genre: 'recap', jobId: 'j1', shots: [{ words: 'something\nred | now', n: 3, extra: 1 }, { words: '', n: 1 }, { words: 'a door', n: 'x' }] }).slice(-2),
    ['--shots', JSON.stringify([{ words: 'something red now', n: 3 }, { words: 'a door', n: null }])]);
});

test('parseReport keeps only what the reel and the job need', () => {
  assert.deepEqual(parseReport(JSON.stringify(REPORT)), {
    variant: 'arrest', title: 'Quandale Arrest', seconds: 14.48, music_credit: REPORT.music_credit, usd: 0.45307, left_out: 2,
  });
  assert.equal(parseReport({ ...REPORT, music_credit: undefined }).music_credit, null);
  for (const bad of [{ ...REPORT, sub: undefined }, { ...REPORT, seconds: '14' }, { ...REPORT, usd: -1 }, { ...REPORT, title: 3 }, null]) {
    assert.throws(() => parseReport(bad), /bad report/);
  }
  assert.throws(() => parseReport('{oops'));
});

test('userSafeError gives short plain messages and never leaks', () => {
  assert.match(userSafeError(new Error('timed out')), /too long/);
  assert.match(userSafeError(new Error('no usable photos or videos in /Users/konra/x (00.jpg: not a photo or video)')), /could be used/);
  assert.match(userSafeError(new Error('rushes: could not make this reel: nothing usable in this roll: 3 left out as sensitive')), /could be used/);
  assert.match(userSafeError(new Error('no items')), /could be used/);
  assert.match(userSafeError(new Error('too big')), /too big/);
  assert.match(userSafeError(new Error('unknown style')), /not available/);
  assert.equal(userSafeError(new Error('rushes: could not make this reel: ENOENT C:\\Users\\konra\\rushes-engine\\.env')), 'this reel could not be made. try again.');
  const leak = Object.assign(new Error('fetch failed sk-ant-api03-xyz /Users/x/.env'), { stack: 'at /Users/x/lib.mjs:1' });
  assert.equal(userSafeError(leak), 'something went wrong. try again later.');
  assert.equal(userSafeError(undefined), 'something went wrong. try again later.');
});

test('stageFromLine reads only the engine stage rows', () => {
  assert.equal(stageFromLine('ingest    23191  phone'), 'ingest');
  assert.equal(stageFromLine('describe  9964  server, AI'), 'describe');
  assert.equal(stageFromLine('render   58617  server'), 'render');
  for (const l of ['stage       ms  where', 'story drafts: 2, rule check clean', 'total   129712', '  1.5s peter: hi', '', undefined]) assert.equal(stageFromLine(l), null);
  assert.equal(stageAt('@stage describe'), 'describe');
  for (const l of ['@stage', '@stage upload', 'say @stage story', '@stage story now', 'story   300  server, AI', undefined]) assert.equal(stageAt(l), null);
  assert.equal(stageFromLine('@stage ingest'), null);
});

test('run reads stdout lines, fails with the last stderr line, and times out', async () => {
  const lines = [];
  await assert.rejects(run(process.execPath, ['-e', 'console.log("story  12  x"); console.error("one\\nlast line"); process.exit(2)'], { onLine: l => lines.push(l) }), /^Error: last line$/);
  assert.deepEqual(lines, ['story  12  x']);
  await assert.rejects(run(process.execPath, ['-e', 'setTimeout(() => {}, 10000)'], { timeout: 200 }), /timed out/);
  await run(process.execPath, ['-e', '0']);
});

// The fakes. Every query on the fake client is recorded and answered from `tables`; jobs rows answer with `status`.
// A write of the stage `failStage` to jobs fails; one of `slowStage` ([stage, ms]) answers that much later.
function fakeDb(tables = {}, status = 'queued', { failStage, slowStage = [] } = {}) {
  const calls = [];
  const from = table => {
    const q = { table, ops: [] };
    const chain = new Proxy({}, {
      get: (_, k) => k === 'then'
        ? (res, rej) => {
          calls.push(q);
          if (table === 'jobs' && failStage && q.ops.some(([op, v]) => op === 'update' && v?.stage === failStage)) return Promise.reject(new Error('down')).then(res, rej);
          if (table === 'jobs' && q.ops.some(([op, v]) => op === 'update' && v?.stage === slowStage[0])) return sleep(slowStage[1]).then(() => ({ data: null, error: null })).then(res, rej);
          const data = table === 'jobs' ? tables.jobs ?? [{ status }] : tables[table] ?? []; // tables.jobs: rows with keep or kept_at
          return Promise.resolve({ data: q.ops.some(([op]) => op === 'maybeSingle') ? data[0] ?? null : data, error: null }).then(res, rej);
        }
        : (...a) => { q.ops.push([k, ...a]); return chain; },
    });
    return chain;
  };
  return { calls, from, rpc: async (name, args) => { calls.push({ rpc: name, args }); return { data: null, error: null }; } };
}

// bucket: objects by key, for the inbox tests (head answers their size, or null); any other key reads as 'raw'.
function fakeS3(bucket = new Map()) {
  const log = { get: [], put: [], del: [], head: [], list: [] };
  const s3 = {
    get: async (key, file, bytes) => { // as worker.mjs: false for an object of another size than asked
      log.get.push(key);
      if (bytes != null && bucket.has(key) && bucket.get(key).length !== bytes) return false;
      await writeFile(file, bucket.get(key) ?? 'raw');
    },
    put: async (key, file, type) => { log.put.push([key, type]); await stat(file); }, // recorded as it starts: the reel and the poster go up together
    del: async key => { log.del.push(key); bucket.delete(key); },
    head: async key => { log.head.push(key); return bucket.get(key)?.length ?? null; },
    list: async prefix => { log.list.push(prefix); return [...bucket.keys()].filter(k => k.startsWith(prefix)); },
  };
  return { s3, log };
}

// Stands in for `node rushes.mjs make` (prints `lines`, writes a report, its plan and an mp4 to out/) and for ffmpeg (writes the poster).
const TABLE = ['ingest     120  phone', 'describe   300  server, AI', 'render      50  server']; // the stage rows an engine prints at its end
function fakeRun(engine, { fail, report, lines = TABLE } = {}) {
  const ran = [];
  const run = async (cmd, args, opts) => {
    ran.push({ cmd, args, opts });
    if (cmd !== process.execPath) return writeFile(args.at(-1), 'jpg');
    if (fail) throw new Error(fail);
    const media = args[2], name = args[args.indexOf('--name') + 1];
    ran.media = await Promise.all((await readdir(media)).sort().map(async f => [f, (await stat(path.join(media, f))).mtime.toISOString()]));
    for (const l of lines) opts.onLine(l);
    await writeFile(path.join(engine, 'out', `${name}-recap-cut.json`), JSON.stringify({ ...REPORT, out: path.join(engine, 'out', 'x.mp4'), style: 'recap', sub: 'cut', ...report }));
    await writeFile(path.join(engine, 'out', `${name}-recap-cut.plan.json`), JSON.stringify({ sub: 'cut', beats: [] })); // not the report
    await writeFile(path.join(engine, 'out', `${name}-recap-cut.mp4`), 'mp4');
  };
  return { run, ran };
}

const JOB2 = '22222222-2222-4222-8222-222222222222';
const JOB = {
  id: '11111111-1111-4111-8111-111111111111', user_id: 'u1', day: '2026-12-01', kind: 'daily', genre: 'auto', attempts: 1,
  items: [
    { n: 0, ext: 'jpg', kind: 'photo', taken_at: '2026-12-01T09:30:00.000Z', bytes: 1000 },
    { n: 1, ext: 'mov', kind: 'video', taken_at: '2026-12-01T13:05:00.000Z', bytes: 2000 },
  ],
};
async function tmpEngine(t) {
  const engine = await mkdtemp(path.join(os.tmpdir(), 'rushes-worker-'));
  t.after(() => rm(engine, { recursive: true, force: true }));
  await mkdir(path.join(engine, 'out'));
  return engine;
}
const gone = p => assert.rejects(access(p));

test('handleJob makes a reel end to end', async t => {
  const engine = await tmpEngine(t);
  const db = fakeDb({ profile_private: [{ liked_styles: ['recap'] }], genres: [{ id: 'recap' }, { id: 'nature' }], reels: [{ variant: 'cut', title: 'Last Night' }] });
  const { s3, log } = fakeS3(), { run, ran } = fakeRun(engine);
  const res = await handleJob(JOB, { db, s3, run, engine });

  assert.deepEqual({ ...res, ms: 0, finish_ms: 0 }, { job: JOB.id, ok: true, genre: 'recap', seconds: 14.48, usd: 0.45307, ms: 0, finish_ms: 0 });
  assert.ok(Number.isInteger(res.finish_ms));
  assert.deepEqual(log.get, [`raw/u1/${JOB.id}/01.mov`, `raw/u1/${JOB.id}/00.jpg`]); // biggest first
  assert.deepEqual(ran.media, [['00.jpg', '2026-12-01T09:30:00.000Z'], ['01.mov', '2026-12-01T13:05:00.000Z']]);
  assert.deepEqual(ran[0].args.slice(0, 2), ['rushes.mjs', 'make']);
  assert.deepEqual(ran[0].args.slice(3), ['--style', 'recap', '--name', JOB.id, '--clean', '--avoid', 'cut', '--used', 'Last Night']);
  assert.equal(ran[0].opts.cwd, engine);

  const fin = db.calls.find(c => c.rpc === 'finish_job').args;
  assert.deepEqual(Object.keys(fin), ['job', 'ok', 'reel', 'error', 'usd', 'report']);
  assert.equal(fin.job, JOB.id); assert.equal(fin.ok, true); assert.equal(fin.error, null); assert.equal(fin.usd, 0.45307);
  const { id } = fin.reel;
  assert.deepEqual(fin.reel, {
    id, genre: 'recap', variant: 'cut', title: 'Quandale Arrest', seconds: 14.48,
    video_key: `reels/u1/${id}.mp4`, poster_key: `reels/u1/${id}.jpg`, music_credit: REPORT.music_credit, engine: '6eaff47', writer: 'claude-sonnet-5-5',
  });
  assert.ok(!JSON.stringify(fin).includes(engine), 'no server paths reach the database');
  // The report keeps today's fields and adds the skip log (one row per item) and the stage times.
  assert.deepEqual(Object.keys(fin.report), ['variant', 'title', 'seconds', 'music_credit', 'usd', 'left_out', 'claimed_at', 'items', 'stages']);
  assert.ok(Math.abs(Date.parse(fin.report.claimed_at) - Date.now()) < 60_000);
  assert.deepEqual(fin.report.items.map(i => Object.keys(i).join()), Array(2).fill('n,kind,ext,codec,w,h,fps,seconds,bytes,hdr,audio,used,why'));
  assert.deepEqual(Object.keys(fin.report.stages).sort(), ['claim_ms', 'download_mb', 'download_ms', 'download_sum_ms', 'engine_ms', 'prep_ms', 'report_ms', 'stage_write_max_ms', 'upload_ms', 'worker_ms']); // this fake report has no ms of its own, nor this engine a "@stage" line
  assert.deepEqual(log.put, [[fin.reel.video_key, 'video/mp4'], [fin.reel.poster_key, 'image/jpeg']]);

  const stages = db.calls.flatMap(c => (c.ops ?? []).filter(([op]) => op === 'update').map(([, v]) => v.stage));
  assert.deepEqual(stages, ['download', 'ingest', 'describe', 'render', 'upload']);
  assert.deepEqual(log.del, log.get.toSorted());
  assert.deepEqual(await readdir(path.join(engine, 'out')), []);
  await gone(path.join(engine, 'worker', 'jobs', JOB.id));
});

test('the stage times are laps that add up to worker_ms; a slow stage write holds up nothing (RUSHES_STAGE_ASYNC), and with 0 it shows in prep_ms', async t => {
  withEnv(t, { RUSHES_STAGE_ASYNC: '1' });
  for (const quiet of ['1', '0']) {
    process.env.RUSHES_STAGE_ASYNC = quiet;
    const engine = await tmpEngine(t), db = fakeDb({ genres: [{ id: 'recap' }] }, 'queued', { slowStage: ['ingest', 150] });
    assert.equal((await handleJob({ ...JOB, genre: 'recap' }, { db, s3: fakeS3().s3, run: fakeRun(engine).run, engine })).ok, true);
    const s = db.calls.find(c => c.rpc === 'finish_job').args.report.stages;
    const laps = ['claim_ms', 'download_ms', 'prep_ms', 'engine_ms', 'report_ms', 'upload_ms'].reduce((a, k) => a + s[k], 0);
    assert.ok(laps <= s.worker_ms && s.worker_ms - laps < 1000, JSON.stringify(s)); // what is left is the wait for ffprobe's facts
    assert.ok(quiet === '1' ? s.prep_ms < 150 : s.prep_ms >= 150 && s.stage_write_max_ms >= 150, `${quiet} ${JSON.stringify(s)}`);
    await sleep(200); // the writes nothing waited for
    const writes = db.calls.filter(c => c.ops?.some(([op, v]) => op === 'update' && 'stage' in v));
    assert.deepEqual(writes.map(c => c.ops[0][1].stage), ['download', 'ingest', 'describe', 'render', 'upload']);
    // Only a running job's stage moves, so a write that lands after finish_job or a requeue changes nothing; 0 writes as before.
    assert.ok(writes.every(c => c.ops.some(([op, k, v]) => op === 'eq' && k === 'status' && v === 'running') === (quiet === '1')), quiet);
  }
});

test('handleJob fails with a safe message and keeps the raw clips until the job fails for good', async t => {
  for (const status of ['queued', 'failed']) {
    const engine = await tmpEngine(t);
    const db = fakeDb({ genres: [{ id: 'recap' }] }, status);
    const { s3, log } = fakeS3(), { run } = fakeRun(engine, { fail: `rushes: could not make this reel: ENOENT ${engine}/x` });
    const res = await handleJob({ ...JOB, genre: 'recap' }, { db, s3, run, engine });
    const fin = db.calls.find(c => c.rpc === 'finish_job').args;
    assert.deepEqual({ ok: fin.ok, reel: fin.reel, error: fin.error }, { ok: false, reel: null, error: 'this reel could not be made. try again.' });
    assert.equal(res.error, fin.error);
    assert.equal(fin.usd.toFixed(2), '0.10'); // the engine ran and failed: 2 items x 0.02 + 0.06 still counts against the daily cap
    assert.equal(log.del.length, status === 'failed' ? 2 : 0);
    await gone(path.join(engine, 'worker', 'jobs', JOB.id));
  }
});

test('handleJob refuses oversized jobs, bad items and unknown styles before downloading', async t => {
  const engine = await tmpEngine(t);
  const keep = path.join(engine, 'keep');
  await mkdir(keep);
  for (const [job, error] of [
    [{ ...JOB, items: [{ ...JOB.items[0], bytes: 1.6e9 }] }, /too big/],
    [{ ...JOB, items: [{ ...JOB.items[0], ext: '../../x' }] }, /something went wrong/],
    [{ ...JOB, items: [] }, /could be used/],
    [{ ...JOB, genre: '../../../keep' }, /not available/],
  ]) {
    const db = fakeDb({ genres: [{ id: 'recap' }] }, 'failed');
    const { s3, log } = fakeS3(), { run, ran } = fakeRun(engine);
    const res = await handleJob(job, { db, s3, run, engine });
    assert.match(res.error, error);
    assert.equal(db.calls.find(c => c.rpc === 'finish_job').args.usd, null); // nothing was spent
    assert.equal(log.get.length + ran.length, 0);
    assert.ok(log.del.every(k => !k.includes('..')));
  }
  await access(keep); // a genre never becomes part of a deleted path
});

test('handleJob reports null spend when the download fails before the engine starts', async t => {
  const engine = await tmpEngine(t);
  const db = fakeDb({ genres: [{ id: 'recap' }] });
  const { s3 } = fakeS3(), { run, ran } = fakeRun(engine);
  s3.get = async () => { throw new Error('storage answered 500'); };
  await handleJob({ ...JOB, genre: 'recap' }, { db, s3, run, engine });
  assert.equal(ran.length, 0);
  assert.equal(db.calls.find(c => c.rpc === 'finish_job').args.usd, null);
});

test('handleJob deletes the cache files written during the job and keeps older ones', async t => {
  const engine = await tmpEngine(t);
  const desc = path.join(engine, 'cache', 'desc'), tts = path.join(engine, 'cache', 'tts');
  await mkdir(desc, { recursive: true }); await mkdir(tts);
  const old = path.join(desc, 'owner-v6.json'), day = new Date(Date.now() - 864e5);
  await writeFile(old, '{}'); await utimes(old, day, day);
  const db = fakeDb({ genres: [{ id: 'recap' }] });
  const { s3 } = fakeS3(), fake = fakeRun(engine);
  const run = async (cmd, args, opts) => {
    if (cmd === process.execPath) await Promise.all([writeFile(path.join(desc, 'roll-v6.json'), '{}'), writeFile(path.join(tts, 'line.mp3'), 'mp3')]);
    return fake.run(cmd, args, opts);
  };
  await handleJob({ ...JOB, genre: 'recap' }, { db, s3, run, engine });
  assert.deepEqual(await readdir(desc), ['owner-v6.json']);
  assert.deepEqual(await readdir(tts), []);
});

test('handleJob gives the engine the person\'s own notes folder, keeps the day\'s notes for a remake and deletes older ones', async t => {
  const engine = await tmpEngine(t), user = '33333333-3333-4333-8333-333333333333';
  const mine = path.join(engine, 'cache', 'notes', user), other = path.join(engine, 'cache', 'notes', JOB2);
  await mkdir(mine, { recursive: true }); await mkdir(other);
  const old = new Date(Date.now() - 25 * 3600_000);
  for (const f of [path.join(mine, 'old.json'), path.join(other, 'old.json')]) { await writeFile(f, '{}'); await utimes(f, old, old); }
  const oldEntry = path.join(mine, 'old-ingest'); // the engine's ingest cache: a folder of frames per item, dropped with the notes
  await mkdir(oldEntry); await writeFile(path.join(oldEntry, 'x-0.jpg'), 'jpg'); await utimes(oldEntry, old, old);
  const fake = fakeRun(engine);
  const run = async (cmd, args, opts) => {
    if (cmd === process.execPath) {
      assert.equal(opts.env.RUSHES_INGEST_CACHE, '0'); // no frames kept on the worker unless RUSHES_INGEST_CACHE=1 is set there
      await writeFile(path.join(opts.env.RUSHES_NOTES, 'today.json'), '{}');
      await mkdir(path.join(opts.env.RUSHES_NOTES, 'today-ingest')); await writeFile(path.join(opts.env.RUSHES_NOTES, 'today-ingest', 'x-0.jpg'), 'jpg');
    }
    return fake.run(cmd, args, opts);
  };
  await handleJob({ ...JOB, user_id: user, genre: 'recap' }, { db: fakeDb({ genres: [{ id: 'recap' }] }), s3: fakeS3().s3, run, engine });
  assert.deepEqual(await readdir(path.join(engine, 'cache', 'notes')), [user]); // someone else's day-old notes go too, and their empty folder
  assert.deepEqual((await readdir(mine)).sort(), ['today-ingest', 'today.json']);
});

test('handleJob takes not_running from finish_job (a lost reply, then a retry) as finished', async t => {
  const engine = await tmpEngine(t);
  const db = fakeDb({ genres: [{ id: 'recap' }] });
  db.rpc = async () => ({ data: null, error: { message: 'not_running' } });
  const { s3, log } = fakeS3(), { run } = fakeRun(engine);
  const res = await handleJob({ ...JOB, genre: 'recap' }, { db, s3, run, engine });
  assert.equal(res.ok, true);
  assert.deepEqual(log.del, log.get.toSorted());
});

// Sets speed switches for one test and puts them back after it.
const withEnv = (t, vars) => {
  const was = Object.fromEntries(Object.keys(vars).map(k => [k, process.env[k]]));
  Object.assign(process.env, vars);
  t.after(() => { for (const [k, v] of Object.entries(was)) if (v === undefined) delete process.env[k]; else process.env[k] = v; });
};

test('the job\'s stage follows the engine\'s "@stage" lines as they come, and a failed stage write fails nothing', async t => {
  const live = ['ingest', 'describe', 'story', 'voice', 'cut', 'render'].map(s => `@stage ${s}`);
  const written = db => db.calls.flatMap(c => (c.ops ?? []).filter(([op, v]) => op === 'update' && 'stage' in v).map(([, v]) => v.stage));
  withEnv(t, { RUSHES_LIVE_STAGE: '1' });
  for (const [on, expect] of [['1', ['download', 'ingest', 'describe', 'story', 'voice', 'cut', 'render', 'upload']], ['0', ['download', 'ingest', 'describe', 'render', 'upload']]]) {
    process.env.RUSHES_LIVE_STAGE = on;
    const engine = await tmpEngine(t), db = fakeDb({ genres: [{ id: 'recap' }] }, 'queued', { failStage: 'story' });
    const { run } = fakeRun(engine, { lines: [...live, 'some other line', ...TABLE] }); // the table rows still come at the end
    assert.equal((await handleJob({ ...JOB, genre: 'recap' }, { db, s3: fakeS3().s3, run, engine })).ok, true);
    await sleep(5); // the last writes are not waited for
    assert.deepEqual(written(db), expect, `RUSHES_LIVE_STAGE=${on}`);
    assert.ok(Number.isInteger(db.calls.find(c => c.rpc === 'finish_job').args.report.stages.startup_ms)); // spawn to the first "@stage" line
  }
});

test('the reel and its poster go up at the same time (RUSHES_PUT_POOL), one that fails goes up again alone, and 1 is one at a time', async t => {
  withEnv(t, { RUSHES_PUT_POOL: '2' });
  for (const [pool, most, fails, ok] of [['2', 2, 0, true], ['2', 2, 1, true], ['2', 2, 9, false], ['1', 1, 0, true]]) {
    process.env.RUSHES_PUT_POOL = pool;
    const engine = await tmpEngine(t), db = fakeDb({ genres: [{ id: 'recap' }] }, 'failed'), { s3, log } = fakeS3(), { run } = fakeRun(engine);
    let now = 0, peak = 0, left = fails;
    s3.put = async (key, file, type) => {
      log.put.push(type); peak = Math.max(peak, ++now); await sleep(20); await stat(file); now--;
      if (type === 'image/jpeg' && left-- > 0) throw new Error('storage answered 500');
    };
    assert.equal((await handleJob({ ...JOB, genre: 'recap' }, { db, s3, run, engine })).ok, ok, `${pool} ${fails}`);
    assert.equal(peak, most);
    assert.deepEqual(log.put, ['video/mp4', 'image/jpeg', ...(fails ? ['image/jpeg'] : [])]);
    await gone(path.join(engine, 'worker', 'jobs', JOB.id));
  }
});

test('handleJob downloads RUSHES_DOWNLOAD_POOL files at once, biggest first, each whole and dated; 1 is one at a time', async t => {
  const three = { ...JOB, genre: 'recap', items: [...JOB.items, { n: 2, ext: 'mp4', kind: 'video', taken_at: '2026-12-01T18:00:00.000Z', bytes: 1500 }] };
  for (const [lanes, most, order] of [[undefined, 3, ['01.mov', '02.mp4', '00.jpg']], ['1', 1, ['00.jpg', '01.mov', '02.mp4']]]) {
    if (lanes) withEnv(t, { RUSHES_DOWNLOAD_POOL: lanes });
    const engine = await tmpEngine(t), { s3, log } = fakeS3(), { run, ran } = fakeRun(engine);
    let now = 0, peak = 0;
    s3.get = async (key, file) => { log.get.push(key); peak = Math.max(peak, ++now); await sleep(20); await writeFile(file, Buffer.alloc(400_000)); now--; };
    const db = fakeDb({ genres: [{ id: 'recap' }] });
    assert.equal((await handleJob(three, { db, s3, run, engine })).ok, true);
    const { download_mb, download_ms, download_sum_ms } = db.calls.find(c => c.rpc === 'finish_job').args.report.stages;
    assert.equal(download_mb, 1.2);
    assert.ok(download_sum_ms >= 45 && (most > 1 ? download_sum_ms > download_ms : download_sum_ms <= download_ms), `${download_sum_ms} ${download_ms}`);
    assert.equal(peak, most);
    assert.deepEqual(log.get.map(k => k.slice(-6)), order);
    assert.deepEqual(ran.media, [['00.jpg', '2026-12-01T09:30:00.000Z'], ['01.mov', '2026-12-01T13:05:00.000Z'], ['02.mp4', '2026-12-01T18:00:00.000Z']]);
  }
});

test('a failed download fails the job as before, once the files still coming in are written', async t => {
  const engine = await tmpEngine(t), db = fakeDb({ genres: [{ id: 'recap' }] }), { s3 } = fakeS3(), { run, ran } = fakeRun(engine);
  let whole = false, wholeAtFinish;
  s3.get = async (key, file) => {
    if (key.endsWith('00.jpg')) throw new Error('storage answered 500');
    await sleep(50); await writeFile(file, 'raw'); whole = true;
  };
  const rpc = db.rpc;
  db.rpc = async (name, args) => { if (name === 'finish_job') wholeAtFinish = whole; return rpc(name, args); };
  const res = await handleJob({ ...JOB, genre: 'recap' }, { db, s3, run, engine });
  assert.equal(wholeAtFinish, true, 'the other file was written before the job ended');
  assert.equal(res.ok, false);
  assert.equal(ran.length, 0);
  assert.equal(db.calls.find(c => c.rpc === 'finish_job').args.usd, null);
  await gone(path.join(engine, 'worker', 'jobs', JOB.id));
});

test('handleJob puts the job back when the worker is stopping', async t => {
  const engine = await tmpEngine(t);
  const db = fakeDb({ genres: [{ id: 'recap' }] });
  const { s3, log } = fakeS3(), { run, ran } = fakeRun(engine);
  const res = await handleJob(JOB, { db, s3, run, engine, signal: AbortSignal.abort() });
  assert.equal(res.requeued, true);
  assert.equal(db.calls.some(c => c.rpc), false);
  assert.deepEqual(db.calls.map(c => c.ops), [[['update', { status: 'queued', stage: null, attempts: 0 }], ['eq', 'id', JOB.id], ['eq', 'status', 'running']]]);
  assert.equal(log.get.length + log.del.length + ran.length, 0);
});

test('handleJob renews its claim every minute while it runs, and stops when it is made, fails or is stopped', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] }); // only the heartbeat's clock is fake
  const beats = db => db.calls.filter(c => c.ops?.some(([op, v]) => op === 'update' && 'claimed_at' in v));
  for (const end of ['made', 'failed', 'stopped']) {
    const engine = await tmpEngine(t);
    const db = fakeDb({ genres: [{ id: 'recap' }] }), fake = fakeRun(engine), ac = new AbortController();
    let open, inEngine = false;
    const gate = new Promise(r => { open = r; });
    const run = async (cmd, args, opts) => {
      if (cmd !== process.execPath) return fake.run(cmd, args, opts);
      inEngine = true;
      await gate;
      if (end === 'failed') throw new Error('rushes: could not make this reel: boom');
      if (end === 'stopped') { ac.abort(); throw new Error('killed'); } // Ctrl+C kills the engine
      return fake.run(cmd, args, opts);
    };
    const res = handleJob({ ...JOB, genre: 'recap' }, { db, s3: fakeS3().s3, run, engine, signal: ac.signal });
    while (!inEngine) await sleep(5);
    t.mock.timers.tick(60_000); t.mock.timers.tick(60_000); // two minutes in the engine
    assert.equal(beats(db).length, 2, end);
    const [[, set], ...where] = beats(db)[0].ops;
    assert.deepEqual(Object.keys(set), ['claimed_at']);
    assert.deepEqual(where, [['eq', 'id', JOB.id], ['eq', 'status', 'running']]); // never revives a job put back or finished
    open();
    const r = await res;
    assert.deepEqual([r.ok, !!r.requeued], { made: [true, false], failed: [false, false], stopped: [false, true] }[end]);
    t.mock.timers.tick(20 * 60_000);
    assert.equal(beats(db).length, 2, `${end}: no beat once the job has left`);
  }
});

test('factsOf reads codec, size, frame rate, length, HDR and sound from ffprobe', () => {
  const clip = {
    streams: [{ codec_type: 'video', codec_name: 'hevc', width: 3840, height: 2160, avg_frame_rate: '30000/1001', duration: '62.500000', color_transfer: 'arib-std-b67' }, { codec_type: 'audio', codec_name: 'aac' }],
    format: { duration: '62.533000', size: '412345678' },
  };
  assert.deepEqual(factsOf(clip, 'video'), { codec: 'hevc', w: 3840, h: 2160, fps: 29.97, seconds: 62.5, bytes: 412345678, hdr: true, audio: true });
  const photo = { streams: [{ codec_type: 'video', codec_name: 'mjpeg', width: 4032, height: 3024, avg_frame_rate: '0/0' }], format: { duration: '0.040000', size: '2345678' } };
  assert.deepEqual(factsOf(photo, 'photo'), { codec: 'mjpeg', w: 4032, h: 3024, fps: null, seconds: null, bytes: 2345678, hdr: false, audio: false });
  assert.deepEqual(factsOf(null, 'video'), { codec: null, w: null, h: null, fps: null, seconds: null, bytes: null, hdr: null, audio: null });
});

test('handleJob keeps a skip log with the engine\'s reasons, by item number only, for a made reel and a failed one', async t => {
  const four = { ...JOB, genre: 'recap', items: [...JOB.items, { n: 2, ext: 'HEIC', kind: 'photo', bytes: 3000 }, { n: 3, ext: 'jpg', kind: 'photo', bytes: 4000 }] };
  const leaks = engine => new RegExp(`${engine}|\\d\\d\\.(jpg|mov|heic)|Invalid data|someone`, 'i');

  let engine = await tmpEngine(t), db = fakeDb({ genres: [{ id: 'recap' }] });
  let { run } = fakeRun(engine, { report: {
    skipped: [{ name: '02.HEIC', why: `could not be decoded (ffmpeg failed: /Users/someone/engine/worker/jobs/${JOB.id}/media/02.HEIC: Invalid data)` }],
    undescribed: [], left_out_as_sensitive: ['03.jpg'], shown: ['00.jpg'],
    ms: { ingest: 120, describe: 300, story: 200, voice: 50, cut: 40, render: 90, total: 800 },
  } });
  await handleJob(four, { db, s3: fakeS3().s3, run, engine });
  let { report } = db.calls.find(c => c.rpc === 'finish_job').args;
  // (what ffprobe makes of the fake files depends on the ffprobe installed: factsOf has its own check)
  assert.deepEqual(report.items.map(({ n, kind, ext, used, why }) => ({ n, kind, ext, used, why })), [
    { n: 0, kind: 'photo', ext: 'jpg', used: true, why: null },
    { n: 1, kind: 'video', ext: 'mov', used: false, why: null }, // usable, the story left it out
    { n: 2, kind: 'photo', ext: 'heic', used: false, why: 'undecodable' },
    { n: 3, kind: 'photo', ext: 'jpg', used: false, why: 'sensitive' },
  ]);
  assert.deepEqual(Object.keys(report.stages).sort(), ['claim_ms', 'cut_ms', 'describe_ms', 'download_mb', 'download_ms', 'download_sum_ms', 'engine_ms', 'ingest_ms', 'prep_ms', 'render_ms', 'report_ms', 'stage_write_max_ms', 'story_ms', 'upload_ms', 'voice_ms', 'worker_ms']);
  assert.equal(report.stages.describe_ms, 300);
  assert.doesNotMatch(JSON.stringify(report), leaks(engine));

  // A run that found nothing usable writes no report: its error line gives the reasons, and the row is still kept.
  engine = await tmpEngine(t); db = fakeDb({ genres: [{ id: 'recap' }] });
  ({ run } = fakeRun(engine, { fail: `no usable photos or videos in ${engine}/worker/jobs/${JOB.id}/media (00.jpg: too small to show (50x50); 01.mov: video is too short; 02.HEIC: not a readable image; 03.jpg: something new)` }));
  await handleJob(four, { db, s3: fakeS3().s3, run, engine });
  ({ report } = db.calls.find(c => c.rpc === 'finish_job').args);
  assert.deepEqual(report.items.map(i => [i.n, i.used, i.why]), [[0, false, 'too_small'], [1, false, 'too_short'], [2, false, 'unreadable'], [3, false, 'other']]);
  assert.deepEqual(Object.keys(report.stages).sort(), ['claim_ms', 'download_mb', 'download_ms', 'download_sum_ms', 'engine_ms', 'prep_ms', 'stage_write_max_ms', 'worker_ms']);
  assert.doesNotMatch(JSON.stringify(report), leaks(engine));

  // Describe left every item out (the engine's line from rushes.mjs): each still says why, not "usable, left out by the story".
  engine = await tmpEngine(t); db = fakeDb({ genres: [{ id: 'recap' }] });
  ({ run } = fakeRun(engine, { fail: 'rushes: could not make this reel: nothing usable in this roll: 1 left out as sensitive, 3 could not be described (429 retry in 12.5s: slow down) (00.jpg: undescribed; 01.mov: sensitive; 02.HEIC: undescribed; 03.jpg: undescribed)' }));
  await handleJob(four, { db, s3: fakeS3().s3, run, engine });
  ({ report } = db.calls.find(c => c.rpc === 'finish_job').args);
  assert.deepEqual(report.items.map(i => [i.n, i.why]), [[0, 'undescribed'], [1, 'sensitive'], [2, 'undescribed'], [3, 'undescribed']]);

  // Refused before anything was downloaded: the rows still say what the phone sent.
  engine = await tmpEngine(t); db = fakeDb({ genres: [{ id: 'recap' }] }, 'failed');
  await handleJob({ ...four, items: four.items.map(it => ({ ...it, bytes: 5e8 })) }, { db, s3: fakeS3().s3, run, engine });
  ({ report } = db.calls.find(c => c.rpc === 'finish_job').args);
  assert.deepEqual(report.items.map(i => [i.n, i.bytes, i.why]), [[0, 5e8, null], [1, 5e8, null], [2, 5e8, null], [3, 5e8, null]]);
  assert.deepEqual(Object.keys(report.stages), ['worker_ms']);
});

test('handleJob keeps the engine\'s call timings in the report, numbers only', async t => {
  const engine = await tmpEngine(t), db = fakeDb({ genres: [{ id: 'recap' }] });
  const { run } = fakeRun(engine, { report: {
    describe_calls: { n: 6, warm_ms: 2100, wall_ms: 9800, slowest_ms: 4100, cache_reads: 5, cache_writes: 1, out_tokens: 2400, first: 'Marisol at 03.jpg' },
    story_calls: [
      { kind: 'draft', ms: 30100, first_token_ms: 900, out_tokens: 4100, thinking_tokens: 2600, hedged: false, text: 'Marisol says hi' },
      { kind: 'Marisol says hi', ms: '12', first_token_ms: null, out_tokens: 800, hedged: 'yes' },
    ],
    rule_breaks_first_n: 2, rule_breaks_left_n: 0, rule_breaks_left: ['Marisol spoke twice'], rule_breaks_first: ['Marisol spoke twice'],
  } });
  await handleJob({ ...JOB, genre: 'recap' }, { db, s3: fakeS3().s3, run, engine });
  const { report } = db.calls.find(c => c.rpc === 'finish_job').args;
  assert.deepEqual(report.describe_calls, { n: 6, warm_ms: 2100, wall_ms: 9800, slowest_ms: 4100, cache_reads: 5, cache_writes: 1, out_tokens: 2400 });
  assert.deepEqual(report.story_calls, [
    { kind: 'draft', ms: 30100, first_token_ms: 900, out_tokens: 4100, thinking_tokens: 2600, hedged: false },
    { kind: null, out_tokens: 800 },
  ]);
  assert.deepEqual([report.rule_breaks_first_n, report.rule_breaks_left_n], [2, 0]);
  assert.doesNotMatch(JSON.stringify(report), /Marisol|03\.jpg|rule_breaks_left"|rule_breaks_first"/);
});

test('skippedFrom reads only the NN.ext: why pairs of a failed run', () => {
  assert.deepEqual(skippedFrom('no usable photos or videos in C:\\Users\\x\\jobs\\a1\\media (00.jpg: empty file; 01.mov: no video track; and 3 more)'),
    [{ name: '00.jpg', why: 'empty file' }, { name: '01.mov', why: 'no video track' }]);
  assert.deepEqual(skippedFrom('timed out'), []);
  assert.deepEqual(skippedFrom(undefined), []);
});

test('two jobs at once keep to their own files, take turns on the GPU and leave the shared cache until both are done', async t => {
  const engine = await tmpEngine(t);
  const desc = path.join(engine, 'cache', 'desc');
  await mkdir(desc, { recursive: true });
  const db = fakeDb({ genres: [{ id: 'recap' }] });
  const fake = fakeRun(engine), A = { ...JOB, genre: 'recap' }, B = { ...JOB, genre: 'recap', id: JOB2 };
  let open;
  const gate = new Promise(r => { open = r; }), engines = [];
  const run = async (cmd, args, opts) => {
    if (cmd !== process.execPath) return fake.run(cmd, args, opts);
    const id = args[args.indexOf('--name') + 1];
    engines.push([id, opts.env?.RUSHES_VENC ?? 'as set']);
    await writeFile(path.join(desc, `${id}.json`), '{}'); // a note each engine writes; the other job's render may read it
    await fake.run(cmd, args, opts);
    if (id === B.id) await gate; // B is still running when A is done
  };
  const deps = { db, s3: fakeS3().s3, run, engine, venc: 'h264_nvenc' };
  const b = handleJob(B, deps);
  while (!engines.length) await sleep(5);
  assert.equal((await handleJob(A, deps)).ok, true);

  // A is done and B still runs: A's files are gone, B's and every cache file are untouched.
  await gone(path.join(engine, 'worker', 'jobs', A.id));
  assert.deepEqual((await readdir(path.join(engine, 'worker', 'jobs', B.id, 'media'))).sort(), ['00.jpg', '01.mov']);
  assert.deepEqual((await readdir(path.join(engine, 'out'))).sort(), [`${B.id}-recap-cut.json`, `${B.id}-recap-cut.mp4`, `${B.id}-recap-cut.plan.json`]);
  assert.deepEqual((await readdir(desc)).sort(), [`${A.id}.json`, `${B.id}.json`]);

  open();
  assert.equal((await b).ok, true);
  assert.deepEqual(await readdir(desc), []); // the last job out takes the stretch's cache files
  assert.deepEqual(await readdir(path.join(engine, 'out')), []);
  assert.deepEqual(engines, [[B.id, 'as set'], [A.id, 'libx264']]); // B holds the GPU encoder, so A encodes on the CPU
  assert.deepEqual(db.calls.filter(c => c.rpc === 'finish_job').map(c => [c.args.job, c.args.ok]), [[A.id, true], [B.id, true]]);
});

test('serve makes WORKER_JOBS jobs side by side, and Ctrl+C puts every running one back', async t => {
  const engine = await tmpEngine(t);
  const db = fakeDb({ genres: [{ id: 'recap' }] });
  const queue = [{ ...JOB, genre: 'recap' }, { ...JOB, genre: 'recap', id: JOB2 }];
  db.rpc = async (name, args) => { db.calls.push({ rpc: name, args }); return { data: name === 'claim_next' ? queue.shift() ?? null : null, error: null }; };
  const ac = new AbortController();
  let inEngine = 0;
  const run = (cmd, args, { signal }) => new Promise((_, reject) => { // an engine that runs until it is killed
    signal.addEventListener('abort', () => reject(new Error('killed')), { once: true });
    if (++inEngine === 2) ac.abort(); // Ctrl+C once both are running
  });
  const lines = [];
  // What a worker that died mid-round leaves (its links and the engine's work folder for it) goes at the start; the owner's own runs stay.
  const round = path.join(engine, 'cache', 'inbox-round'), frames = path.join(engine, 'work', 'inbox-33333333-3333-4333-8333-333333333333-notes', 'frames');
  for (const d of [round, frames, path.join(engine, 'work', 'demo-recap')]) await mkdir(d, { recursive: true });
  await serve({ db, s3: fakeS3().s3, run, engine, worker: 'w', jobs: 2, signal: ac.signal, log: l => lines.push(JSON.parse(l)) });
  await gone(round);
  assert.deepEqual(await readdir(path.join(engine, 'work')), ['demo-recap']);
  assert.deepEqual(lines.map(l => [l.job, l.requeued]).sort(), [[JOB.id, true], [JOB2, true]]);
  const back = db.calls.filter(c => c.ops?.some(([op, v]) => op === 'update' && v.status === 'queued')).map(c => c.ops.find(([op]) => op === 'eq')[2]);
  assert.deepEqual(back.sort(), [JOB.id, JOB2]);
  assert.equal(db.calls.some(c => c.rpc === 'finish_job'), false);
  assert.deepEqual(await readdir(path.join(engine, 'worker', 'jobs')), []);

  // Nothing queued: a stop ends the wait at once.
  const idle = new AbortController(), t1 = Date.now();
  setTimeout(() => idle.abort(), 50);
  await serve({ db, s3: fakeS3().s3, run, engine, worker: 'w', jobs: 2, signal: idle.signal, log: () => {} });
  assert.ok(Date.now() - t1 < 1000);
});

test('an idle slot asks claim_next every RUSHES_POLL_MS (1 s; 0 is the old 5 s)', async t => {
  for (const [poll, asks] of [[undefined, 2], ['0', 1]]) { // in 1.5 s: at 0 and 1 s, or only at 0
    if (poll) withEnv(t, { RUSHES_POLL_MS: poll });
    const db = fakeDb(), ac = new AbortController();
    const done = serve({ db, engine: path.join(os.tmpdir(), 'rushes-no-engine'), worker: 'w', jobs: 1, signal: ac.signal, log: () => {} });
    await sleep(1500);
    ac.abort();
    await done;
    assert.equal(db.calls.filter(c => c.rpc === 'claim_next').length, asks, `RUSHES_POLL_MS=${poll}`);
  }
});

// THE DAY INBOX. The server's worker calls as the migration has them (inbox_todo lists signed and stored rows; inbox_mark: signed ->
// stored when the size is the signed one, else failed; stored -> noted; -> failed; anything else stays; usd adds), on the rows given.
// trash: what inbox_trash hands out next.
const U = '33333333-3333-4333-8333-333333333333', JOB3 = '44444444-4444-4444-8444-444444444444';
const ID = k => `0000000${k}-0000-4000-8000-000000000000`;
function fakeInbox(db, rows) {
  const trash = [];
  db.rpc = async (name, args) => {
    db.calls.push({ rpc: name, args });
    const r = rows.find(x => x.id === args?.id);
    if (name === 'inbox_todo') return { data: rows.filter(x => ['signed', 'stored'].includes(x.status)).map(x => ({ ...x, key: `raw/${x.user_id}/inbox/${x.id}` })), error: null };
    if (name === 'inbox_trash') return { data: trash.splice(0), error: null };
    if (name === 'inbox_mark') {
      r.usd = +((r.usd ?? 0) + (args.usd ?? 0)).toFixed(6);
      if (args.status !== 'stored' || r.status === 'signed') r.status = args.status === 'stored' && args.bytes !== r.bytes ? 'failed' : args.status;
      return { data: r.status, error: null };
    }
    return { data: null, error: null };
  };
  return { trash };
}
const inboxRows = (statuses, bucket) => [['1', 'jpg', 'photo', '09'], ['2', 'mov', 'video', '12'], ['3', 'mov', 'video', '15'], ['4', 'heic', 'photo', '18']].map(([k, ext, kind, h], i) => {
  const r = { id: ID(k), user_id: U, status: statuses[i], kind, ext, taken_at: `2026-12-06T${h}:00:00+00:00`, bytes: 100 * (i + 1), wanted_at: null };
  if (r.status === 'stored') bucket.set(`raw/${U}/inbox/${r.id}`, Buffer.alloc(r.bytes));
  return r;
});
const newState = () => ({ since: new Map(), tried: new Set(), last: new Map(), trashed: 0, heads: new Map() });
// `rushes.mjs notes` prints `line(roundFiles)` (after recording the round: its args, notes folder and files with their dates); a make goes to fakeRun.
function notesRun(engine, line, make = fakeRun(engine)) {
  const rounds = [];
  const run = async (cmd, args, opts) => {
    if (args[1] !== 'notes') return make.run(cmd, args, opts);
    const files = await Promise.all((await readdir(args[2])).sort().map(async f => [f, (await stat(path.join(args[2], f))).mtime.toISOString()]));
    rounds.push({ args, notes: opts.env.RUSHES_NOTES, files });
    opts.onLine('@stage ingest');
    const out = await line(files);
    if (out) opts.onLine(JSON.stringify(out));
  };
  return { run, rounds, make };
}

test('the day inbox: looked for until it arrives, copied, noted in a round of four, used by the job at the tap, then deleted (RUSHES_INBOX)', async t => {
  const engine = await tmpEngine(t), bucket = new Map(), { s3, log } = fakeS3(bucket), db = fakeDb({ genres: [{ id: 'recap' }] });
  const rows = inboxRows(['signed', 'signed', 'signed', 'signed'], bucket), server = fakeInbox(db, rows), st = newState();
  const { run, rounds, make } = notesRun(engine, () => ({ notes: 3, cached: 0, usd: 0.08, skipped: [{ name: `${ID(4)}.heic`, why: 'outranked: the roll has better items' }] }),
    fakeRun(engine, { report: { ingested_from_cache: 3, described_from_cache: 3 } }));
  const deps = { db, s3, run, engine, log: () => {} }, mine = path.join(engine, 'cache', 'inbox', U);
  const marks = () => db.calls.filter(c => c.rpc === 'inbox_mark').map(c => c.args);

  await inboxPass(deps, st); // nothing has arrived: each is looked for, none marked
  assert.deepEqual(log.head, rows.map(r => `raw/${U}/inbox/${r.id}`));
  assert.deepEqual(marks(), []);
  for (const r of rows.slice(0, 3)) bucket.set(`raw/${U}/inbox/${r.id}`, Buffer.alloc(r.bytes));
  await inboxPass(deps, st); // three arrive: stored with the size found, copied and dated when taken; three are no round yet
  assert.deepEqual(marks(), rows.slice(0, 3).map(r => ({ id: r.id, status: 'stored', bytes: r.bytes })));
  const dated = rs => rs.map(r => [`${r.id}.${r.ext}`, new Date(r.taken_at).toISOString()]);
  assert.deepEqual(await Promise.all((await readdir(mine)).sort().map(async f => [f, (await stat(path.join(mine, f))).mtime.toISOString()])), dated(rows.slice(0, 3)));
  assert.equal(rounds.length, 0);

  bucket.set(`raw/${U}/inbox/${ID(4)}`, Buffer.alloc(400));
  await inboxPass(deps, st); // the fourth: four wait, one round over just them, with the person's notes folder
  assert.equal(rounds.length, 1);
  assert.deepEqual(rounds[0].args, ['rushes.mjs', 'notes', path.join(engine, 'cache', 'inbox-round'), '--name', `inbox-${U}`, '--clean']);
  assert.equal(rounds[0].notes, path.join(engine, 'cache', 'notes', U));
  assert.deepEqual(rounds[0].files, dated(rows));
  // Noted, each with its share of what the round cost; the one it left out stays stored (usable at the tap) and is not tried again.
  assert.deepEqual(rows.map(r => [r.status, r.usd]), [['noted', 0.02], ['noted', 0.02], ['noted', 0.02], ['stored', 0.02]]);
  await gone(path.join(engine, 'cache', 'inbox-round'));
  st.since.set(ID(4), 0); // long past its 10 minutes
  await inboxPass(deps, st);
  assert.equal(rounds.length, 1);

  // The tap: two items point at copies here, one at an inbox object this worker never copied, and one was uploaded as before.
  const at = r => ({ ext: r.ext, kind: r.kind, bytes: r.bytes, taken_at: r.taken_at, inbox: r.id });
  const job = { ...JOB, user_id: U, genre: 'recap', items: [{ n: 1, ...at(rows[0]) }, { n: 2, ...at(rows[1]) }, { n: 3, ...at({ ...rows[0], id: ID(5) }) }, { n: 4, ext: 'jpg', kind: 'photo', bytes: 50, taken_at: '2026-12-06T20:00:00.000Z' }] };
  log.get.length = log.del.length = 0;
  assert.equal((await handleJob(job, { db, s3, run, engine })).ok, true);
  assert.deepEqual(log.get.toSorted(), [`raw/${U}/${JOB.id}/04.jpg`, `raw/${U}/inbox/${ID(5)}`]);
  assert.deepEqual(make.ran.media, [['01.jpg', '2026-12-06T09:00:00.000Z'], ['02.mov', '2026-12-06T12:00:00.000Z'], ['03.jpg', '2026-12-06T09:00:00.000Z'], ['04.jpg', '2026-12-06T20:00:00.000Z']]);
  const fin = db.calls.find(c => c.rpc === 'finish_job').args;
  assert.deepEqual(fin.report.inbox, { items: 3, local: 2, ingested_from_cache: 3, described_from_cache: 3 });
  assert.deepEqual(log.del, [`raw/${U}/${JOB.id}/04.jpg`]); // the inbox's objects stay for inbox_trash
  assert.equal((await readdir(mine)).length, 4); // the job folder went with its links only

  // What inbox_trash lists goes from R2 and from here, then inbox_gone.
  server.trash.push(...rows.map(r => ({ id: r.id, key: `raw/${U}/inbox/${r.id}` })));
  st.trashed = 0;
  await inboxPass(deps, st);
  assert.deepEqual(log.del.slice(1).sort(), rows.map(r => `raw/${U}/inbox/${r.id}`));
  assert.deepEqual(await readdir(mine), []);
  assert.deepEqual(db.calls.filter(c => c.rpc === 'inbox_gone').map(c => c.args.ids.toSorted()), [rows.map(r => r.id)]);
});

test('the day inbox: an object PUT again at another size after check-in (a blind slot\'s link still works) is neither copied nor used by a job', async t => {
  const engine = await tmpEngine(t), bucket = new Map(), { s3 } = fakeS3(bucket), db = fakeDb({ genres: [{ id: 'recap' }] });
  const rows = inboxRows(['stored', 'stored', 'stored', 'stored'], bucket), st = newState();
  fakeInbox(db, rows);
  const { run } = notesRun(engine, () => ({ notes: 3, cached: 0, usd: 0.03, skipped: [] }));
  const deps = { db, s3, run, engine, log: () => {} };
  bucket.set(`raw/${U}/inbox/${ID(1)}`, Buffer.alloc(5000)); // checked in at 100 bytes
  await inboxPass(deps, st);
  assert.equal(rows[0].status, 'failed');
  assert.ok(!(await readdir(path.join(engine, 'cache', 'inbox', U))).some(f => f.includes(ID(1))));
  const job = { ...JOB, user_id: U, genre: 'recap', items: [{ n: 1, ext: 'jpg', kind: 'photo', bytes: 100, taken_at: rows[0].taken_at, inbox: ID(1) }] };
  assert.equal((await handleJob(job, deps)).ok, false);
});

test('the inbox starts no round and copies nothing while a job is made; a job arriving mid-round does not wait, unless it is that person\'s', async t => {
  const engine = await tmpEngine(t), bucket = new Map(), { s3 } = fakeS3(bucket), db = fakeDb({ genres: [{ id: 'recap' }] });
  const rows = inboxRows(['stored', 'stored', 'stored', 'stored'], bucket), st = newState();
  fakeInbox(db, rows);
  let open, hold, inRound = false, blocking = false;
  const gate = new Promise(r => { open = r; }), held = new Promise(r => { hold = r; }), spawned = [];
  const { run: notes } = notesRun(engine, async () => { inRound = true; if (blocking) await gate; return { notes: 4, cached: 0, usd: 0.04, skipped: [] }; });
  const run = async (cmd, args, opts) => {
    if (cmd === process.execPath) spawned.push(args[1] === 'notes' ? 'round' : args[args.indexOf('--name') + 1]);
    if (args[args.indexOf('--name') + 1] === JOB.id) await held;
    return notes(cmd, args, opts);
  };
  const deps = { db, s3, run, engine, log: () => {} };

  const a = handleJob({ ...JOB, genre: 'recap' }, deps); // someone else's job is being made
  while (!spawned.length) await sleep(5);
  await inboxPass(deps, st);
  const during = [...spawned], copied = await readdir(path.join(engine, 'cache', 'inbox')).catch(() => []);
  hold();
  assert.equal((await a).ok, true);
  assert.deepEqual([during, copied], [[JOB.id], []]);

  blocking = true;
  const pass = inboxPass(deps, st); // free again: the round starts
  while (!inRound) await sleep(5);
  assert.equal((await handleJob({ ...JOB, id: JOB2, genre: 'recap' }, deps)).ok, true); // someone else's job is made meanwhile
  const c = handleJob({ ...JOB, id: JOB3, user_id: U, genre: 'recap', items: [{ n: 1, ext: 'jpg', kind: 'photo', bytes: 100, taken_at: rows[0].taken_at, inbox: rows[0].id }] }, deps);
  await sleep(60);
  assert.deepEqual(spawned, [JOB.id, 'round', JOB2]); // this person's job waits for the notes the round is writing
  open();
  await pass;
  assert.equal((await c).ok, true);
  assert.deepEqual(spawned, [JOB.id, 'round', JOB2, JOB3]);
  assert.deepEqual(rows.map(r => r.status), ['noted', 'noted', 'noted', 'noted']);
  const { inbox } = db.calls.find(x => x.rpc === 'finish_job' && x.args.job === JOB3).args.report;
  assert.ok(inbox.local === 1 && inbox.wait_ms >= 30, JSON.stringify(inbox));
});

test('a job or a stop that comes while the inbox is copying stops new copies (the ones under way finish) and the round', async t => {
  for (const how of ['job', 'stop']) {
    const engine = await tmpEngine(t), bucket = new Map(), { s3 } = fakeS3(bucket), db = fakeDb({ genres: [{ id: 'recap' }] }), ac = new AbortController();
    const rows = Array.from({ length: 8 }, (_, i) => ({ id: ID(i + 1), user_id: U, status: 'stored', kind: 'photo', ext: 'jpg', taken_at: '2026-12-06T09:00:00+00:00', bytes: 100, wanted_at: null }));
    for (const r of rows) bucket.set(`raw/${U}/inbox/${r.id}`, Buffer.alloc(100));
    fakeInbox(db, rows);
    const get = s3.get, started = [];
    s3.get = async (...a) => { started.push(a[0]); await sleep(30); return get(...a); };
    let release;
    const held = new Promise(r => { release = r; });
    const { run: notes, rounds } = notesRun(engine, files => ({ notes: files.length, cached: 0, usd: 0.08, skipped: [] }));
    const run = async (...a) => { if (a[1]?.[1] === 'make') await held; return notes(...a); };
    const pass = inboxPass({ db, s3, run, engine, signal: ac.signal, log: () => {} }, newState());
    while (!started.length) await sleep(1);
    const job = how === 'job' ? handleJob({ ...JOB, genre: 'recap' }, { db, s3, run, engine }) : ac.abort(); // a job is counted in at once
    await pass;
    const copies = started.filter(k => k.includes('/inbox/')).length;
    release();
    if (job) assert.equal((await job).ok, true);
    assert.deepEqual([copies, rounds.length], [4, 0], how); // the first four were under way; the other four wait for the next pass
  }
});

test('an item still signed is looked for every pass at first, then less often as it waits (at most every 30 s)', async t => {
  const engine = await tmpEngine(t), bucket = new Map(), { s3, log } = fakeS3(bucket), db = fakeDb();
  const rows = inboxRows(['signed', 'signed', 'signed', 'signed'], bucket), st = newState();
  fakeInbox(db, rows);
  const deps = { db, s3, run: notesRun(engine, () => null).run, engine, log: () => {} }, looked = () => log.head.map(k => k.split('/').at(-1));
  await inboxPass(deps, st); // all four are new: each is looked for
  st.heads.get(ID(1)).first -= 3600_000; // the first has waited an hour: not again for 30 s; the others still every pass
  await inboxPass(deps, st);
  assert.deepEqual(looked(), [ID(1), ID(2), ID(3), ID(4), ID(2), ID(3), ID(4)]);
  st.heads.get(ID(1)).last -= 30_000;
  await inboxPass(deps, st);
  assert.equal(looked().filter(id => id === ID(1)).length, 2);
});

test('a round takes at most 60 items, the first sent (the engine would thin more without saying which); the rest go in the next', async t => {
  const engine = await tmpEngine(t), bucket = new Map(), { s3 } = fakeS3(bucket), db = fakeDb();
  const rows = Array.from({ length: 61 }, (_, i) => ({ id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`, user_id: U, status: 'stored', kind: 'photo', ext: 'jpg', taken_at: '2026-12-06T09:00:00+00:00', bytes: 10, wanted_at: null }));
  for (const r of rows) bucket.set(`raw/${U}/inbox/${r.id}`, Buffer.alloc(10));
  fakeInbox(db, rows);
  const { run, rounds } = notesRun(engine, files => ({ notes: files.length, cached: 0, usd: 0.6, skipped: [] }));
  const st = newState();
  await inboxPass({ db, s3, run, engine, log: () => {} }, st);
  assert.deepEqual(rounds[0].files.map(([f]) => f), rows.slice(0, 60).map(r => `${r.id}.jpg`));
  assert.deepEqual(rows.map(r => r.status), [...Array(60).fill('noted'), 'stored']);
});

test('a round that breaks, or cannot say which item lost its notes, fails its items (the phone uploads them at the tap) and drops their copies; one a stop breaks keeps them stored, its cost counted', async t => {
  for (const [line, usd] of [[() => { throw new Error('rushes: could not make this reel: boom'); }, 0.02], [() => ({ notes: 3, cached: 0, usd: 0.06, skipped: [] }), 0.015]]) {
    const engine = await tmpEngine(t), bucket = new Map(), { s3 } = fakeS3(bucket), db = fakeDb();
    const rows = inboxRows(['stored', 'stored', 'stored', 'stored'], bucket);
    fakeInbox(db, rows);
    const work = path.join(engine, 'work', `inbox-${U}-notes`);
    await mkdir(path.join(work, 'frames'), { recursive: true }); // what a round stopped before its --clean leaves
    await inboxPass({ db, s3, run: notesRun(engine, line).run, engine, log: () => {} }, newState());
    assert.deepEqual(rows.map(r => [r.status, r.usd]), Array(4).fill(['failed', usd])); // what it cost still counts (an estimate when it said nothing)
    assert.deepEqual(await readdir(path.join(engine, 'cache', 'inbox', U)), []);
    await gone(work);
  }
  // A stop breaks the round: its items stay stored with their copies for the next start, and what it may have spent still counts.
  const engine = await tmpEngine(t), bucket = new Map(), { s3 } = fakeS3(bucket), db = fakeDb(), ac = new AbortController();
  const rows = inboxRows(['stored', 'stored', 'stored', 'stored'], bucket);
  fakeInbox(db, rows);
  const killed = () => new Promise((_, reject) => { ac.signal.addEventListener('abort', () => reject(new Error('killed')), { once: true }); ac.abort(); });
  await inboxPass({ db, s3, run: notesRun(engine, killed).run, engine, signal: ac.signal, log: () => {} }, newState());
  assert.deepEqual(rows.map(r => [r.status, r.usd]), Array(4).fill(['stored', 0.02]));
  assert.equal((await readdir(path.join(engine, 'cache', 'inbox', U))).length, 4);
});

test('RUSHES_INBOX off (the default) makes no inbox call at all; 1 runs the inbox loop beside the job slots', async t => {
  withEnv(t, { RUSHES_INBOX: '0' });
  for (const on of [undefined, '0', '1']) {
    if (on === undefined) delete process.env.RUSHES_INBOX; else process.env.RUSHES_INBOX = on;
    const db = fakeDb(), { s3, log } = fakeS3(), ac = new AbortController();
    setTimeout(() => ac.abort(), 100);
    await serve({ db, s3, engine: path.join(os.tmpdir(), 'rushes-no-engine'), worker: 'w', jobs: 1, signal: ac.signal, log: () => {} });
    assert.deepEqual(db.calls.filter(c => /^inbox/.test(c.rpc ?? '')).map(c => c.rpc), on === '1' ? ['inbox_todo', 'inbox_trash'] : [], `RUSHES_INBOX=${on}`);
    assert.equal(log.head.length + log.get.length + log.del.length, 0);
  }
});

test('worker.mjs copies only the worker\'s own switches from .env, so an engine switch changed there reaches the next job', async () => {
  const file = { RUSHES_CHUNKS: '3', RUSHES_WHISPER_MODEL: 'x', RUSHES_VENC: 'h264_nvenc', RUSHES_POLL_MS: '500', SUPABASE_SERVICE_ROLE_KEY: 'k' };
  assert.deepEqual(ownSwitches(file), { RUSHES_POLL_MS: '500' });
  const read = [...(await readFile(new URL('./lib.mjs', import.meta.url), 'utf8')).matchAll(/speed\('(RUSHES_\w+)'/g)].map(m => m[1]);
  assert.ok(read.length >= 4);
  for (const k of read) assert.deepEqual(ownSwitches({ [k]: '1' }), { [k]: '1' }, `${k} is a worker switch`);
});

// SHARED CLIPS (jobs.keep). An inbox item rides along: its copy was placed in media/ like the others.
const KEEP_JOB = { ...JOB, genre: 'recap', items: [...JOB.items, { n: 2, ext: 'heic', kind: 'photo', taken_at: '2026-12-01T15:00:00.000Z', bytes: 3, inbox: ID('5') }] };
const keepWrites = db => db.calls.filter(c => c.table === 'jobs' && c.ops.some(([op, v]) => op === 'update' && 'kept_at' in v));

test('a job whose tester shares its clips (keep, read again once the reel is made) puts every item, then items.json, in keep/, then kept_at; off, nothing', async t => {
  for (const keep of [true, false]) {
    const engine = await tmpEngine(t), db = fakeDb({ genres: [{ id: 'recap' }], jobs: [{ status: 'queued', keep }] });
    const { s3, log } = fakeS3(), sent = {};
    const put = s3.put;
    s3.put = async (key, file, type) => { sent[key] = await readFile(file, 'utf8'); return put(key, file, type); };
    const res = await handleJob(KEEP_JOB, { db, s3, run: fakeRun(engine).run, engine });
    assert.equal(res.ok, true);
    const pre = `keep/u1/${JOB.id}/`, keptPuts = log.put.filter(([k]) => k.startsWith('keep/'));
    if (!keep) {
      assert.deepEqual([keptPuts, keepWrites(db), res.kept], [[], [], undefined]);
      continue;
    }
    assert.equal(res.kept, true);
    assert.deepEqual(keptPuts.slice(0, 3).map(([k]) => k).sort(), [`${pre}00.jpg`, `${pre}01.mov`, `${pre}02.heic`]);
    assert.deepEqual(keptPuts[3], [`${pre}items.json`, 'application/json']); // last: there means whole
    assert.equal(sent[`${pre}01.mov`], 'raw'); // the worker's own copy, not a second download
    assert.deepEqual(JSON.parse(sent[`${pre}items.json`]), {
      job: JOB.id, day: '2026-12-01', kind: 'daily', genre: 'recap',
      items: KEEP_JOB.items.map(it => ({ n: it.n, name: `0${it.n}.${it.ext}`, kind: it.kind, ext: it.ext, taken_at: it.taken_at, bytes: it.bytes })),
    });
    // keep is read after finish_job, so a switch the app set after the claim counts; kept_at once everything is up.
    const at = c => db.calls.indexOf(c);
    const read = db.calls.find(c => c.table === 'jobs' && c.ops.some(([op, v]) => op === 'select' && v === 'keep'));
    assert.ok(at(db.calls.find(c => c.rpc === 'finish_job')) < at(read));
    assert.equal(keepWrites(db).length, 1);
    assert.ok(Math.abs(Date.parse(keepWrites(db)[0].ops[0][1].kept_at) - Date.now()) < 60_000);
    assert.deepEqual(log.del.toSorted(), [`raw/u1/${JOB.id}/00.jpg`, `raw/u1/${JOB.id}/01.mov`]); // the raw uploads go as before; inbox_trash takes the inbox's
    await gone(path.join(engine, 'worker', 'jobs', JOB.id));
  }
});

test('a keep that fails is logged and deletes what went up; the reel is still made and no kept_at is written', async t => {
  const engine = await tmpEngine(t), db = fakeDb({ genres: [{ id: 'recap' }], jobs: [{ status: 'queued', keep: true }] });
  const { s3, log } = fakeS3();
  const put = s3.put;
  s3.put = async (key, file, type) => { if (key.endsWith('01.mov') && key.startsWith('keep/')) { await sleep(20); throw new Error('storage answered 500'); } return put(key, file, type); };
  const res = await handleJob(KEEP_JOB, { db, s3, run: fakeRun(engine).run, engine });
  assert.deepEqual([res.ok, res.kept], [true, undefined]);
  assert.equal(db.calls.find(c => c.rpc === 'finish_job').args.ok, true);
  assert.deepEqual(keepWrites(db), []);
  const pre = `keep/u1/${JOB.id}/`;
  assert.deepEqual(log.del.filter(k => k.startsWith('keep/')).sort(), [`${pre}00.jpg`, `${pre}01.mov`, `${pre}02.heic`]); // each one started, failed or not
  assert.equal(log.put.some(([k]) => k === `${pre}items.json`), false);
  assert.equal(log.del.filter(k => k.startsWith('raw/')).length, 2);
});

test('keepSweep deletes the keep/ objects of a job no longer shared, then its kept_at, and nothing of any other job', async () => {
  const bucket = new Map([`keep/${U}/${JOB.id}/00.jpg`, `keep/${U}/${JOB.id}/items.json`, `keep/${U}/${JOB2}/00.jpg`, `keep/${U}/${JOB.id}-x/00.jpg`].map(k => [k, 'x']));
  const db = fakeDb({ jobs: [{ id: JOB.id, user_id: U }, { id: 'not-a-uuid', user_id: U }, { id: JOB2, user_id: '' }] });
  const { s3, log } = fakeS3(bucket);
  await keepSweep({ db, s3 });
  const ask = db.calls.find(c => c.ops.some(([op]) => op === 'select'));
  assert.deepEqual(ask.ops.slice(0, 3), [['select', 'id, user_id'], ['eq', 'keep', false], ['not', 'kept_at', 'is', null]]);
  assert.deepEqual(log.list, [`keep/${U}/${JOB.id}/`]); // the rows that do not name one job are left alone
  assert.deepEqual([...bucket.keys()], [`keep/${U}/${JOB2}/00.jpg`, `keep/${U}/${JOB.id}-x/00.jpg`]);
  assert.deepEqual(keepWrites(db).map(c => c.ops), [[['update', { kept_at: null }], ['eq', 'id', JOB.id]]]);
});

test('serve sweeps shared clips at the start and every minute, on or off with the inbox', async t => {
  withEnv(t, { RUSHES_INBOX: '0' });
  const db = fakeDb({ jobs: [{ id: JOB.id, user_id: U }] }), bucket = new Map([[`keep/${U}/${JOB.id}/00.jpg`, 'x']]), ac = new AbortController();
  db.rpc = async (name, args) => { db.calls.push({ rpc: name, args }); return { data: null, error: null }; };
  setTimeout(() => ac.abort(), 100);
  await serve({ db, s3: fakeS3(bucket).s3, engine: path.join(os.tmpdir(), 'rushes-no-engine'), worker: 'w', jobs: 1, signal: ac.signal, log: () => {} });
  assert.equal(bucket.size, 0);
  assert.equal(keepWrites(db).length, 1);
});

// THE WORDS WAY. The engine's side first: no request of a words story carries a picture, whatever the items came in with.
const WORDS_ITEMS = [
  { id: 'c01', kind: 'photo', dur: 0, epoch: 1, taken: '2026-12-01T09:30', origin: 'camera', desc: { kind: 'photo', main_subject: 'a dog on a sofa', summary: 'A dog lies on a sofa.', details: ['a red cushion'], people: 'nobody', people_count: 0, setting: 'a living room', funny_score: 4, interest: 3 } },
  { id: 'c02', kind: 'video', dur: 20, epoch: 2, taken: '2026-12-01T13:05', origin: 'camera', desc: { kind: 'video', main_subject: 'someone tries a jump at a pool', summary: 'Someone runs at the pool edge and slips.', details: ['wet tiles'], people: 'one person', people_count: 1, setting: 'a pool', moments: [{ t0: 10, t1: 12, what: 'slips on the edge' }], funny_score: 9, interest: 8, heard: [{ t0: 11, t1: 12, text: 'oh no' }] } },
  { id: 'c03', kind: 'video', dur: 15, epoch: 3, taken: '2026-12-01T13:20', origin: 'camera', desc: { kind: 'video', main_subject: 'someone jumps into a pool', summary: 'Someone jumps and lands in the pool.', details: ['a splash'], people: 'one person', people_count: 1, setting: 'a pool', moments: [{ t0: 11, t1: 13, what: 'lands in the water' }], funny_score: 10, interest: 9 } },
];
const wbeat = (role, item, say, start = 0, sfx = []) => ({ role, link: role === 'hook' ? '' : 'but', who: '', sfx, say, text: '', hold: 2, shots: [{ item, start }] });
const WORDS_DRAFT = { premise: 'Someone tries the jump all day, but it ends in the pool.', spine: ['c02', 'c03'], sub: 'chain', title: 'The jump', end_card: '',
  beats: [wbeat('hook', 'c03', 'This is the last try of the day.', 0, ['airhorn']), wbeat('turn', 'c02', 'One slip on the wet edge.', 10, ['vine-boom']), wbeat('payoff', 'c03', 'Straight into the pool.', 12)] };
// A stand-in writer: every request must pass textOnly and carry no image block; it answers the draft (or a patch that changes nothing).
const fakeWriter = sent => async body => {
  sent.push(body);
  assert.equal(textOnly(body), null);
  assert.ok(!JSON.stringify(body).includes('"image"'));
  const last = body.messages[0].content.at(-1).text, data = last.startsWith('YOUR DRAFT') ? { beats: [], title: '', end_card: '' } : WORDS_DRAFT;
  return { model: 'claude-sonnet-5-5', stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'text', text: JSON.stringify(data) }] };
};

test('textOnly passes text and refuses an image block or a long run of base64; WRITER_WORDS promises no picture', () => {
  const ok = { model: 'm', max_tokens: 1, system: [{ type: 'text', text: 'rules' }], messages: [{ role: 'user', content: [{ type: 'text', text: 'notes' }] }] };
  assert.equal(textOnly(ok), null);
  assert.match(textOnly({ ...ok, messages: [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: '/9j/4AAQ' } }, { type: 'text', text: 'x' }] }] }), /non-text content \(image\)/);
  assert.match(textOnly({ ...ok, messages: [{ role: 'user', content: [{ type: 'text', text: 'A'.repeat(500) }] }] }), /pattern/);
  assert.notEqual(WRITER_WORDS, WRITER);
  assert.doesNotMatch(WRITER_WORDS, /small picture|one small picture/);
  assert.equal(WRITER_WORDS.match(/You get no pictures/g)?.length, 2);
});

test('a words story sends text only, frames or not, never takes the skeleton, and throws instead of the plain cut', async t => {
  withEnv(t, { RUSHES_STORY_SKELETON: '1', RUSHES_STORY_GUARD: '0' }); // the Dell's .env names the skeleton: words ignores it
  const shapes = [
    WORDS_ITEMS.map(it => ({ ...it, frames: it.kind === 'video' ? [{ t: 10, file: '/nowhere/f1.jpg' }, { t: 12, file: '/nowhere/f2.jpg' }] : [{ t: 0, file: '/nowhere/p.jpg' }] })),
    WORDS_ITEMS.map(it => ({ ...it, frames: [] })), // a video with no frame made the server's picture pick throw into the plain cut
    WORDS_ITEMS,
  ];
  for (const items of shapes) {
    const sent = [];
    const plan = await story(items, styles.roast, { words: true, send: fakeWriter(sent), writer: WRITER_WORDS });
    assert.ok(!plan.fallback && !plan.path && sent.length >= 1);
    assert.ok(plan.calls.every(c => ['draft', 'patch', 'rewrite'].includes(c.kind)), plan.calls.map(c => c.kind).join());
    assert.ok(sent.every(b => textOnly(b) === null && b.system.some(s => /You get no pictures/.test(s.text)))); // the patch and the rewrite too
  }
  // A request that would carry base64 (here inside a note) is refused before it is sent, and the story throws: no silent plain cut.
  const sent = [], hidden = WORDS_ITEMS.map(it => (it.id === 'c01' ? { ...it, desc: { ...it.desc, summary: `${'Q'.repeat(450)}.` } } : it));
  await assert.rejects(story(hidden, styles.roast, { words: true, send: fakeWriter(sent) }), /nothing was sent/);
  assert.equal(sent.length, 0);
  await assert.rejects(story(WORDS_ITEMS, styles.roast, { words: true, model: MODELS.haiku, send: fakeWriter([]) }), /Haiku/);
  await assert.rejects(story(WORDS_ITEMS, styles.roast, { words: true, send: async () => { throw new Error('529 overloaded'); } }), /529/);
});

test('scriptOf keeps only the notes the writer reads, finds the day\'s shots by n, and offers only the request\'s known sound effects', async t => {
  withEnv(t, { RUSHES_STORY_SKELETON: '1', RUSHES_STORY_GUARD: '0' });
  const req = {
    v: 1, engine: 'abc1234', seed: 7, owner: 'Konrad', sfx: ['vine-boom', 'not-on-server'],
    items: WORDS_ITEMS.map((it, k) => ({ ...it, n: k + 1, frames: [{ t: 0, file: '/Users/someone/IMG_7087.MOV' }], file: '/Users/someone/IMG_7087.MOV', hash: 'deadbeefcafe', gps: [37.7, -122.4], labels: ['dog'], words: [{ t: 1, w: 'x' }],
      desc: { ...it.desc, comedy: 'SECRET-JOKE', incidental: ['SECRET-BACKGROUND'], frames: ['/Users/someone/f.jpg'], people: 'He waves at the camera. A person sits.', heard: [...(it.desc.heard ?? []), { t0: 'x', text: 'bad timing' }] } })),
  };
  const sent = [];
  const { plan, usd } = await scriptOf(req, styles.roast, { when: { 'vine-boom': 'a reveal', 'bass-drop': 'the payoff' }, shots: [{ words: 'something wet', n: 2 }], send: fakeWriter(sent) });
  const all = JSON.stringify(sent);
  for (const gone of ['/Users/someone', 'deadbeefcafe', '37.7', 'SECRET-JOKE', 'SECRET-BACKGROUND', 'bad timing', '"labels"', 'He waves']) assert.ok(!all.includes(gone), gone);
  const brief = sent[0].messages[0].content.at(-1).text;
  assert.match(brief, /"something wet": c02/);
  assert.match(brief, /- vine-boom: a reveal/);
  assert.doesNotMatch(brief, /not-on-server|bass-drop/);
  assert.ok(plan.beats.every(b => b.sfx.every(n => n === 'vine-boom')), JSON.stringify(plan.beats.map(b => b.sfx)));
  assert.ok(plan.beats.length >= 3 && Number.isFinite(usd));
  assert.deepEqual(JSON.parse(JSON.stringify(plan)), plan); // plain data, as the phone's writeStory returns it
});

test('names the phone marked (a chat sender in redact, a name in heard_names) never reach the writer, and a slip with them leaves no name in the plan', async t => {
  withEnv(t, { RUSHES_STORY_SKELETON: '1', RUSHES_STORY_GUARD: '0' });
  const chat = { id: 'c04', n: 4, kind: 'photo', origin: 'screenshot', taken: '2026-12-01T14:00', epoch: 4, dur: 0, desc: { kind: 'screenshot', main_subject: 'a group chat',
    summary: 'Jake asks where everyone is.', visible_text: '"Jake" bro where are you', said_in_chat: ['Jake: bro where are you'], redact: ['Jake'], people: 'nobody', people_count: 0, funny_score: 6, interest: 5 } };
  const items = [...WORDS_ITEMS.map((it, k) => ({ ...it, n: k + 1 })), chat].map(it => (it.id === 'c02' ? { ...it, desc: { ...it.desc, heard: [{ t0: 11, t1: 12, text: 'Riley, oh no' }], heard_names: ['Riley'] } } : it));
  // the writer slips: both names in lines, the title and the end card
  const slip = { ...WORDS_DRAFT, title: 'Jake and Riley', end_card: 'Riley out', beats: [wbeat('hook', 'c03', 'This is the last try of the day.'), wbeat('turn', 'c04', '"bro where are you," asks Jake.'), wbeat('turn', 'c02', 'Riley slips on the wet edge.', 10), wbeat('payoff', 'c03', 'Straight into the pool.', 12)] };
  const sent = [];
  const writer = async body => {
    sent.push(body);
    const last = body.messages[0].content.at(-1).text, data = last.startsWith('YOUR DRAFT') ? { beats: [], title: '', end_card: '' } : slip;
    return { model: 'claude-sonnet-5-5', stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'text', text: JSON.stringify(data) }] };
  };
  const { plan } = await scriptOf({ v: 1, items }, styles.roast, { send: writer });
  const asked = JSON.stringify(sent[0]); // the first request: what the writer read before it wrote anything
  for (const n of ['Jake', 'Riley']) {
    assert.ok(!asked.includes(n), `${n} reached the writer`);
    const shown = JSON.stringify([plan.title, plan.end_card, plan.beats.map(b => [b.say, b.text, b.label, b.card?.text])]);
    assert.ok(!shown.includes(n), `${n} is still in the plan: ${shown}`);
  }
  assert.match(asked, /a friend: bro where are you/);
  assert.match(asked, /a friend, oh no/);
});

test('a words request\'s seed: a positive integer is kept, anything else is the day number (as rushes.mjs make)', async t => {
  withEnv(t, { RUSHES_STORY_SKELETON: '1', RUSHES_STORY_GUARD: '0' });
  const req = { v: 1, items: WORDS_ITEMS.map((it, k) => ({ ...it, n: k + 1 })) }, day = Math.floor(Date.now() / 864e5);
  const asked = async seed => { const sent = []; await scriptOf({ ...req, seed }, styles.roast, { send: fakeWriter(sent) }); return JSON.stringify([sent[0].system, sent[0].messages]); };
  const today = await asked(day);
  for (const s of [undefined, 0, -3, 1.5, '7']) assert.equal(await asked(s), today, String(s));
  assert.ok((await Promise.all([1, 2, 3, 4].map(s => asked(day + s)))).some(x => x !== today), 'some other seed asks differently');
});

// The worker's side: a words job runs `rushes.mjs script` on the request and ends with finish_words. No storage, no push, no media.
const WORDS_NOTES = { v: 1, engine: 'abc1234', seed: 5, owner: 'Konrad', sfx: ['vine-boom'],
  items: WORDS_ITEMS.map((it, k) => ({ id: it.id, n: k + 1, kind: it.kind, origin: it.origin, taken: it.taken, epoch: it.epoch, place: null, dur: it.dur, hasAudio: it.kind === 'video', lens: 'back', desc: it.desc })) };
const WORDS_JOB = { id: JOB3, user_id: 'u1', day: '2026-12-01', kind: 'daily', genre: 'roast', way: 'words', attempts: 1, items: [], shots: [{ words: 'something wet', n: 2 }], notes: WORDS_NOTES };
const STORY = { plan: { ...WORDS_DRAFT, issues: ['x'], firstIssues: ['a', 'b'] }, usd: 0.04, engine: '6eaff47', writer: 'claude-sonnet-5-5',
  calls: [{ kind: 'draft', ms: 15000, first_token_ms: 900, out_tokens: 2000, thinking_tokens: 1700, hedged: false, say: 'never kept' }] };
// spent: a failed run's out file, as `rushes.mjs script` leaves it when the story throws
function wordsRun({ fail, story = STORY, spent } = {}) {
  const ran = [];
  const run = async (cmd, args, opts) => {
    ran.push({ cmd, args, opts, request: JSON.parse(await readFile(args[2], 'utf8')) });
    if (spent !== undefined) await writeFile(args[args.indexOf('--out') + 1], spent);
    if (fail) throw new Error(fail);
    await writeFile(args[args.indexOf('--out') + 1], JSON.stringify(story));
  };
  return { run, ran };
}
const wordsDeps = async (t, run, tables = { genres: [{ id: 'roast' }, { id: 'recap' }], reels: [{ variant: 'cut', title: 'Last Night' }] }, status = 'queued') => {
  const engine = await tmpEngine(t), db = fakeDb(tables, status), pushes = [], { s3, log } = fakeS3();
  db.functions = { invoke: (...a) => { pushes.push(a); return Promise.resolve(); } };
  return { engine, db, pushes, log, deps: { db, s3, run, engine } };
};

test('a words job runs the script on the request, hands finish_words the plan and its stamps, and touches no storage', async t => {
  const { run, ran } = wordsRun(), { engine, db, pushes, log, deps } = await wordsDeps(t, run);
  const res = await handleJob(WORDS_JOB, deps);
  assert.deepEqual({ ...res, ms: 0 }, { job: JOB3, ok: true, way: 'words', genre: 'roast', usd: 0.04, ms: 0 });
  const dir = path.join(engine, 'worker', 'jobs', JOB3);
  assert.deepEqual(ran[0].args, ['rushes.mjs', 'script', path.join(dir, 'words.json'), '--style', 'roast', '--name', JOB3, '--out', path.join(dir, 'story.json'),
    '--avoid', 'cut', '--used', 'Last Night', '--shots', JSON.stringify([{ words: 'something wet', n: 2 }])]);
  assert.deepEqual(ran[0].request, WORDS_NOTES);
  assert.deepEqual([ran[0].cmd, ran[0].opts.cwd, ran[0].opts.timeout, ran[0].opts.env], [process.execPath, engine, 240_000, undefined]);
  const fin = db.calls.find(c => c.rpc === 'finish_words').args;
  assert.deepEqual(Object.keys(fin), ['job', 'ok', 'story', 'error', 'usd', 'report']);
  assert.deepEqual([fin.job, fin.ok, fin.error, fin.usd], [JOB3, true, null, 0.04]);
  assert.deepEqual(fin.story, { plan: STORY.plan, usd: 0.04, engine: '6eaff47', writer: 'claude-sonnet-5-5' });
  assert.deepEqual(fin.report.story_calls, [{ kind: 'draft', ms: 15000, first_token_ms: 900, out_tokens: 2000, thinking_tokens: 1700, hedged: false }]);
  assert.deepEqual([fin.report.rule_breaks_first_n, fin.report.rule_breaks_left_n], [2, 1]);
  assert.deepEqual(Object.keys(fin.report.stages).sort(), ['claim_ms', 'engine_ms', 'worker_ms']);
  assert.equal(db.calls.some(c => c.rpc === 'finish_job'), false);
  assert.deepEqual([log.get, log.put, log.del, log.head, log.list, pushes], [[], [], [], [], [], []]);
  await gone(dir);
});

test('a words job is recap or roast only, and a request that is not the contract\'s shape is refused before the engine starts', async t => {
  const auto = wordsRun(), a = await wordsDeps(t, auto.run, { genres: [{ id: 'nature' }, { id: 'quandale' }, { id: 'roast' }], profile_private: [{ liked_styles: ['nature'] }] });
  assert.equal((await handleJob({ ...WORDS_JOB, genre: 'auto' }, a.deps)).genre, 'roast');
  const big = { ...WORDS_NOTES, items: [{ ...WORDS_NOTES.items[0], desc: { summary: 'x'.repeat(300_000) } }] };
  for (const [job, error] of [
    [{ ...WORDS_JOB, genre: 'nature' }, /not available/],
    [{ ...WORDS_JOB, notes: { ...WORDS_NOTES, items: WORDS_NOTES.items.map(it => ({ ...it, frames: [] })) } }, /could not be made/],
    [{ ...WORDS_JOB, notes: big }, /could not be made/],
    [{ ...WORDS_JOB, notes: { ...WORDS_NOTES, files: ['IMG_7087.MOV'] } }, /could not be made/],
    [{ ...WORDS_JOB, notes: null }, /could not be made/],
  ]) {
    const { run, ran } = wordsRun(), { db, deps } = await wordsDeps(t, run, undefined, 'failed');
    const res = await handleJob(job, deps);
    assert.match(res.error, error);
    assert.equal(ran.length, 0);
    const fin = db.calls.find(c => c.rpc === 'finish_words').args;
    assert.deepEqual([fin.ok, fin.story, fin.usd], [false, null, null]); // nothing was spent
  }
  assert.equal(wordsProblem(WORDS_NOTES), null);
  for (const [notes, why] of [
    [{ ...WORDS_NOTES, v: 2 }, /version/], [{ ...WORDS_NOTES, items: [] }, /1 to 60/], [{ ...WORDS_NOTES, items: Array(61).fill(WORDS_NOTES.items[0]) }, /1 to 60/],
    [{ ...WORDS_NOTES, sfx: ['vine boom'] }, /sound effect/], [{ ...WORDS_NOTES, items: [{ ...WORDS_NOTES.items[0], id: 'c1' }] }, /item id/],
    [{ ...WORDS_NOTES, items: [WORDS_NOTES.items[0], WORDS_NOTES.items[0]] }, /repeated/], [{ ...WORDS_NOTES, items: [{ ...WORDS_NOTES.items[0], n: 0 }] }, /item number/],
    [{ ...WORDS_NOTES, items: [{ ...WORDS_NOTES.items[0], kind: 'audio' }] }, /photo or a video/], [{ ...WORDS_NOTES, items: [{ ...WORDS_NOTES.items[0], hash: 'x' }] }, /item field "hash"/],
    [{ ...WORDS_NOTES, items: [{ ...WORDS_NOTES.items[0], desc: [] }] }, /notes/], [{ ...WORDS_NOTES, owner: 3 }, /owner/],
  ]) assert.match(wordsProblem(notes) ?? '', why);
});

test('a words job that fails ends in finish_words(ok=false) with a short error and what it spent (else the story\'s estimate); a stop puts it back', async t => {
  const broke = 'this reel could not be made. try again.';
  for (const [opts, error, usd] of [
    [{ fail: 'rushes: could not make this reel: 529 overloaded /Users/x' }, broke, 0.06], // no out file: the estimate
    [{ fail: 'rushes: could not make this reel: 529 overloaded', spent: JSON.stringify({ usd: 0.031 }) }, broke, 0.031], // the run said what it spent
    [{ fail: 'rushes: could not make this reel: x', spent: '{"usd": -1}' }, broke, 0.06], [{ fail: 'rushes: could not make this reel: x', spent: 'not json' }, broke, 0.06],
    [{ story: { plan: {}, usd: 0.01 } }, broke, 0.01], [{ fail: 'timed out' }, 'that took too long. try again in a bit.', 0.06],
  ]) {
    const { run } = wordsRun(opts), { engine, db, pushes, deps } = await wordsDeps(t, run);
    const res = await handleJob(WORDS_JOB, deps);
    const fin = db.calls.find(c => c.rpc === 'finish_words').args;
    assert.deepEqual([fin.ok, fin.story, fin.error, fin.usd, res.error], [false, null, error, usd, error]);
    assert.deepEqual(pushes, []);
    await gone(path.join(engine, 'worker', 'jobs', JOB3));
  }
  const ac = new AbortController();
  const run = (cmd, args, { signal }) => new Promise((_, reject) => { signal.addEventListener('abort', () => reject(new Error('killed')), { once: true }); ac.abort(); });
  const { db, deps } = await wordsDeps(t, run);
  assert.equal((await handleJob(WORDS_JOB, { ...deps, signal: ac.signal })).requeued, true);
  assert.equal(db.calls.some(c => c.rpc === 'finish_words'), false);
});

test('a words job claimed more than 90 s after it was made ends "too late" with no engine run and nothing spent', async t => {
  const at = (s, queued = s) => ({ ...WORDS_JOB, created_at: '2026-12-01T10:00:00.000+00:00', queued_at: new Date(Date.parse('2026-12-01T10:00:00Z') + queued * 1000).toISOString(), claimed_at: new Date(Date.parse('2026-12-01T10:00:00Z') + s * 1000).toISOString() });
  for (const [job, late] of [[at(91), true], [at(95, 94), true], [at(89), false], [at(60), false]]) { // at(95, 94): a second try, queued again just now
    const { run, ran } = wordsRun(), { db, deps } = await wordsDeps(t, run);
    const res = await handleJob(job, deps), fin = db.calls.find(c => c.rpc === 'finish_words').args;
    assert.equal(ran.length, late ? 0 : 1);
    if (late) assert.deepEqual([fin.ok, fin.story, fin.error, fin.usd, res.error, res.usd], [false, null, 'too late', null, 'too late', null]);
    else assert.equal(fin.ok, true);
  }
});

test('serve claims with claim_next for both ways, and with claim_job while the database has no claim_next yet (asked again a minute later)', async t => {
  withEnv(t, { RUSHES_INBOX: '0', RUSHES_POLL_MS: '1000' });
  const db = fakeDb(), ac = new AbortController();
  db.rpc = async (name, args) => {
    db.calls.push({ rpc: name, args });
    return name === 'claim_next' ? { data: null, error: { message: 'Could not find the function public.claim_next(ways, worker) in the schema cache', code: 'PGRST202' } } : { data: null, error: null };
  };
  const done = serve({ db, engine: path.join(os.tmpdir(), 'rushes-no-engine'), worker: 'w', jobs: 1, signal: ac.signal, log: () => {} });
  await sleep(1500);
  ac.abort();
  await done;
  assert.deepEqual(db.calls.filter(c => /^claim/.test(c.rpc ?? '')).map(c => [c.rpc, c.args]), [['claim_next', { worker: 'w', ways: ['server', 'words'] }], ['claim_job', { worker: 'w' }], ['claim_job', { worker: 'w' }]]);
});
