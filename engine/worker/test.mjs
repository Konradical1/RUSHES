// Offline self-check for the worker: node --test test.mjs
// No network, no keys, no engine run: handleJob gets fakes for Supabase, the bucket and the engine process.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { access, mkdir, mkdtemp, readdir, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { pickGenre, buildArgs, parseReport, userSafeError, stageFromLine, run, handleJob } from './lib.mjs';

const REPORT = {
  out: '/Users/someone/engine/out/x-quandale-arrest.mp4', style: 'quandale', sub: 'arrest', title: ' Quandale Arrest ', seconds: 14.48, usd: 0.45307,
  music_credit: '"Spazzmatica Polka" by Kevin MacLeod (incompetech.com), CC BY 4.0', skipped: [{ name: '03.heic', why: 'not a photo or video' }],
  undescribed: [], left_out_as_sensitive: ['05.jpg'], script: ['line one'],
};

test('pickGenre keeps a chosen genre and picks auto from liked public styles by user and day', () => {
  assert.equal(pickGenre({ job: { genre: 'nature' }, likedStyles: ['recap'], publicGenres: ['recap'] }), 'nature');
  const job = { genre: 'auto', user_id: 'u1', day: '2026-12-01' };
  const g = pickGenre({ job, likedStyles: ['quandale', 'familyguy', 'gone'], publicGenres: ['recap', 'quandale', 'familyguy'] });
  assert.ok(['quandale', 'familyguy'].includes(g));
  assert.equal(pickGenre({ job, likedStyles: ['familyguy', 'quandale'], publicGenres: ['familyguy', 'recap', 'quandale'] }), g); // order does not matter
  const days = Array.from({ length: 20 }, (_, d) => pickGenre({ job: { ...job, day: `2026-12-${String(d + 1).padStart(2, '0')}` }, likedStyles: ['quandale', 'familyguy'], publicGenres: ['quandale', 'familyguy'] }));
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
});

test('run reads stdout lines, fails with the last stderr line, and times out', async () => {
  const lines = [];
  await assert.rejects(run(process.execPath, ['-e', 'console.log("story  12  x"); console.error("one\\nlast line"); process.exit(2)'], { onLine: l => lines.push(l) }), /^Error: last line$/);
  assert.deepEqual(lines, ['story  12  x']);
  await assert.rejects(run(process.execPath, ['-e', 'setTimeout(() => {}, 10000)'], { timeout: 200 }), /timed out/);
  await run(process.execPath, ['-e', '0']);
});

// The fakes. Every query on the fake client is recorded and answered from `tables`; jobs rows answer with `status`.
function fakeDb(tables = {}, status = 'queued') {
  const calls = [];
  const from = table => {
    const q = { table, ops: [] };
    const chain = new Proxy({}, {
      get: (_, k) => k === 'then'
        ? (res, rej) => {
          calls.push(q);
          const data = table === 'jobs' ? [{ status }] : tables[table] ?? [];
          return Promise.resolve({ data: q.ops.some(([op]) => op === 'maybeSingle') ? data[0] ?? null : data, error: null }).then(res, rej);
        }
        : (...a) => { q.ops.push([k, ...a]); return chain; },
    });
    return chain;
  };
  return { calls, from, rpc: async (name, args) => { calls.push({ rpc: name, args }); return { data: null, error: null }; } };
}

function fakeS3() {
  const log = { get: [], put: [], del: [] };
  const s3 = {
    get: async (key, file) => { log.get.push(key); await writeFile(file, 'raw'); },
    put: async (key, file, type) => { await stat(file); log.put.push([key, type]); },
    del: async key => { log.del.push(key); },
  };
  return { s3, log };
}

// Stands in for `node rushes.mjs make` (writes a report and an mp4 to out/) and for ffmpeg (writes the poster).
function fakeRun(engine, { fail } = {}) {
  const ran = [];
  const run = async (cmd, args, opts) => {
    ran.push({ cmd, args, opts });
    if (cmd !== process.execPath) return writeFile(args.at(-1), 'jpg');
    if (fail) throw new Error(fail);
    const media = args[2], name = args[args.indexOf('--name') + 1];
    ran.media = await Promise.all((await readdir(media)).sort().map(async f => [f, (await stat(path.join(media, f))).mtime.toISOString()]));
    for (const l of ['ingest     120  phone', 'describe   300  server, AI', 'render      50  server']) opts.onLine(l);
    await writeFile(path.join(engine, 'out', `${name}-recap-cut.json`), JSON.stringify({ ...REPORT, out: path.join(engine, 'out', 'x.mp4'), style: 'recap', sub: 'cut' }));
    await writeFile(path.join(engine, 'out', `${name}-recap-cut.mp4`), 'mp4');
  };
  return { run, ran };
}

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

  assert.deepEqual({ ...res, ms: 0 }, { job: JOB.id, ok: true, genre: 'recap', seconds: 14.48, usd: 0.45307, ms: 0 });
  assert.deepEqual(log.get, [`raw/u1/${JOB.id}/00.jpg`, `raw/u1/${JOB.id}/01.mov`]);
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
    video_key: `reels/u1/${id}.mp4`, poster_key: `reels/u1/${id}.jpg`, music_credit: REPORT.music_credit,
  });
  assert.ok(!JSON.stringify(fin).includes(engine), 'no server paths reach the database');
  assert.deepEqual(log.put, [[fin.reel.video_key, 'video/mp4'], [fin.reel.poster_key, 'image/jpeg']]);

  const stages = db.calls.flatMap(c => (c.ops ?? []).filter(([op]) => op === 'update').map(([, v]) => v.stage));
  assert.deepEqual(stages, ['download', 'ingest', 'describe', 'render', 'upload']);
  assert.deepEqual(log.del, log.get);
  assert.deepEqual(await readdir(path.join(engine, 'out')), []);
  await gone(path.join(engine, 'worker', 'jobs', JOB.id));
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
    assert.equal(fin.usd.toFixed(2), '0.13'); // the engine ran and failed: 2 items x 0.035 + 0.06 still counts against the daily cap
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

test('handleJob takes not_running from finish_job (a lost reply, then a retry) as finished', async t => {
  const engine = await tmpEngine(t);
  const db = fakeDb({ genres: [{ id: 'recap' }] });
  db.rpc = async () => ({ data: null, error: { message: 'not_running' } });
  const { s3, log } = fakeS3(), { run } = fakeRun(engine);
  const res = await handleJob({ ...JOB, genre: 'recap' }, { db, s3, run, engine });
  assert.equal(res.ok, true);
  assert.deepEqual(log.del, log.get);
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
