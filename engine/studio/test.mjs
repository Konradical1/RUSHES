// The Studio's own logic: which out/ files are a run's, the knobs diff the handoff shows, the cost estimate, the knobs check, run discovery.
//   node studio/test.mjs
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { mkdtemp, mkdir, writeFile, rm, readFile, readdir, stat } from 'node:fs/promises';
import { matchOutputs, diffKnobs, estimate, sameShape, findRuns, answersTo, fellBack } from './server.mjs';
import { clients, load, summary, keepRoll, rollFor, testersSection, purgeKept } from './testers.mjs';

// A run's files only: not the run whose id starts the same, not another genre, and the report is never the plan or the timeline.
const files = ['studio-r1-abc-roast-chain.plan.json', 'studio-r1-abc-roast-chain.json', 'studio-r1-abc-roast-chain.mp4', 'studio-r1-abc-roast-chain.timeline.json',
  'studio-r1-abcd-roast-chain.mp4', 'studio-r1-abc-nature-plain.mp4', 'other.json'];
assert.deepEqual(matchOutputs(files, 'studio-r1-abc-roast-'), { mp4: 'studio-r1-abc-roast-chain.mp4', report: 'studio-r1-abc-roast-chain.json', plan: 'studio-r1-abc-roast-chain.plan.json', timeline: 'studio-r1-abc-roast-chain.timeline.json' });
assert.deepEqual(matchOutputs(['studio-r1-abc-roast-chain.plan.json'], 'studio-r1-abc-roast-'), { mp4: null, report: null, plan: 'studio-r1-abc-roast-chain.plan.json', timeline: null });

// Nested keys by path, arrays whole, a genre added or removed shows every key.
const before = { roast: { outline: 'a', voice: { fish: { id: 'x', speed: 1.2 } }, beats: { thin: [3, 4] } }, gone: { bed: 'b' } };
const after = { roast: { outline: 'a', voice: { fish: { id: 'y', speed: 1.2 } }, beats: { thin: [3, 5] } }, added: { bed: 'c' } };
assert.deepEqual(diffKnobs(before, after), [
  { genre: 'roast', key: 'voice.fish.id', before: 'x', after: 'y' },
  { genre: 'roast', key: 'beats.thin', before: [3, 4], after: [3, 5] },
  { genre: 'gone', key: 'bed', before: 'b', after: undefined },
  { genre: 'added', key: 'bed', before: undefined, after: 'c' },
]);
assert.deepEqual(diffKnobs(after, structuredClone(after)), []);

// The average of past makes, else 12 cents a make.
assert.deepEqual(estimate([], 3), { each: 0.12, total: 0.36, from: 0 });
assert.deepEqual(estimate([0.05, 0.07], 2), { each: 0.06, total: 0.12, from: 2 });

// The page may change values, never keys or kinds.
const k = { outline: 'x', voice: { speed: 1, fish: { id: 'a' } }, beats: { thin: [3, 4] }, look: { gap: 0.1 } };
assert.ok(sameShape(k, { outline: 'y', voice: { speed: 1.1, fish: { id: 'b' } }, beats: { thin: [2, 9] }, look: { gap: 0 } }));
for (const bad of [{ ...k, voice: { speed: '1', fish: { id: 'a' } } }, { ...k, extra: 1 }, { ...k, beats: { thin: [3] } }, { outline: 'x' }, null])
  assert.ok(!sameShape(k, bad), JSON.stringify(bad));

// Every whole run.json under runs/<genre>/<roll>/<run>/, and nothing else.
const root = await mkdtemp(path.join(os.tmpdir(), 'studio-test-'));
await mkdir(path.join(root, 'roast', 'r1', 'a1'), { recursive: true });
await mkdir(path.join(root, 'roast', 'r1', 'broken'), { recursive: true });
await writeFile(path.join(root, 'roast', 'r1', 'a1', 'run.json'), JSON.stringify({ id: 'a1', status: 'done' }));
await writeFile(path.join(root, 'roast', 'r1', 'broken', 'run.json'), '{"id": ');
assert.deepEqual(await findRuns(root), [{ id: 'a1', status: 'done' }]);
assert.deepEqual(await findRuns(path.join(root, 'missing')), []);
await rm(root, { recursive: true });

// What a new make answers: the newest done reel's feedback (a failed or unfinished make after it skipped), else what Claude marked handled
// on it, else the note that reel answers while he has not watched it; a reel with none, or older feedback under a newer reel, answers nothing.
{
  const fb = (text, rating = null, updated = '2026-12-08T23:00:00.000Z') => ({ text, rating, updated });
  const A = { id: 'a', created: '2026-12-08T10:00:00.000Z', status: 'done', feedback: fb('too corny  ', 2) };
  const failed = { id: 'f', created: '2026-12-08T11:00:00.000Z', status: 'failed', feedback: fb('', null, null) };
  assert.deepEqual(answersTo([failed, A]), { run: 'a', text: 'too corny', rating: 2, at: '2026-12-08T23:00:00.000Z' });
  assert.deepEqual(answersTo([{ ...A, feedback: fb(' ', 4) }]), { run: 'a', text: '', rating: 4, at: '2026-12-08T23:00:00.000Z' });
  const H = { ...A, feedback: fb('', null, null), handled: { text: 'too corny', rating: 2, updated: '2026-12-08T23:00:00.000Z', at: '2026-12-09T01:00:00.000Z' } };
  assert.deepEqual(answersTo([H]), { run: 'a', text: 'too corny', rating: 2, at: '2026-12-08T23:00:00.000Z' });
  const B = { id: 'b', created: '2026-12-09T02:00:00.000Z', status: 'queued', feedback: fb('', null, null), after: answersTo([H]) };
  assert.equal(answersTo([H, B])?.run, 'a'); // B still making: a second remake answers the same note
  assert.equal(answersTo([H, { ...B, status: 'failed' }])?.run, 'a'); // B failed: the next make answers it
  assert.equal(answersTo([A, { ...B, status: 'done' }])?.run, 'a'); // B done, not watched, no words of its own: Claude's next round answers A too
  assert.deepEqual(answersTo([A, { ...B, status: 'done', watched: '2026-12-09T03:00:00.000Z' }]), { run: 'b', text: '', rating: null, at: null }); // he watched B and said nothing: the remake is marked, with no note
  assert.deepEqual(answersTo([{ ...H, feedback: fb('still corny') }, B]).text, 'still corny'); // new words on A: always answered
  assert.equal(answersTo([A, { ...B, status: 'done', after: null }])?.run, 'b'); // the newest reel has no feedback: marked as a remake of it
  assert.deepEqual(answersTo([{ ...A, feedback: fb('', null, null) }]), { run: 'a', text: '', rating: null, at: null });
  assert.equal(answersTo([failed]), null);
  assert.equal(answersTo([]), null);
}

// The stand-in voice is flagged only when the knobs name a Fish voice; runs from before the Studio kept the narrator flag nothing.
assert.equal(fellBack({ voice: { fish: { id: 'ba3f' } } }, 'kokoro am_eric'), true);
assert.equal(fellBack({ voice: { fish: { id: 'ba3f' } } }, 'fish audio (ba3f)'), false);
assert.equal(fellBack({ voice: { voice: 'bm_george' } }, 'kokoro bm_george'), false);
assert.equal(fellBack(null, undefined), false);

// ---- testers (testers.mjs), against a fake PostgREST and a fake bucket ----
const U = n => `${String(n).repeat(8)}-0000-4000-8000-000000000000`; // U(1) is 11111111-...
const KEY = 'service-role-secret';
const env = { SUPABASE_URL: 'https://db.test/', SUPABASE_SERVICE_ROLE_KEY: KEY };
const tables = {
  feedback: [
    { id: 'f1', reel_id: U(1), at_s: null, rating: 2, chips: ['too_fast', 'cringe_words'], text: 'the end drags', created_at: '2026-12-07T10:00:00+00:00', updated_at: '2026-12-07T12:00:00.123456+00:00' },
    { id: 'f2', reel_id: U(1), at_s: '12.5', rating: null, chips: [], text: 'this clip is\nblurry', created_at: '2026-12-07T09:00:00+00:00', updated_at: '2026-12-07T09:00:00+00:00' },
    { id: 'f3', reel_id: U(1), at_s: '3', rating: null, chips: [], text: 'best bit', created_at: '2026-12-07T11:00:00+00:00', updated_at: '2026-12-07T11:00:00+00:00' },
  ],
  jobs: [
    { id: U(5), user_id: U(9), day: '2026-12-06', genre: 'roast', reel_id: U(2), keep: true, kept_at: '2026-12-06T20:00:00+00:00', created_at: '2026-12-06T19:00:00+00:00',
      report: { title: 'x', seconds: 30, usd: 0.1, items: [{ n: 1, used: true, why: null }, { n: 2, used: false, why: 'duplicate' }, { n: 3, used: false, why: 'too_short' }, { n: 4, used: false, why: 'duplicate' }, { n: 5, used: false, why: null }] } },
    { id: U(6), user_id: U(8), day: '2026-12-07', genre: 'nature', reel_id: U(1), keep: false, kept_at: null, created_at: '2026-12-07T08:00:00+00:00', report: null },
  ],
  reels: [
    { id: U(1), user_id: U(8), day: '2026-12-07', genre: 'nature', title: 'a walk', seconds: 31, video_key: `reels/${U(8)}/${U(1)}.mp4`, created_at: '2026-12-07T08:30:00+00:00' },
    { id: U(2), user_id: U(9), day: '2026-12-06', genre: 'roast', title: 'x', seconds: 30, video_key: `reels/${U(9)}/${U(2)}.mp4`, created_at: '2026-12-06T20:00:00+00:00' },
  ],
  profiles: [{ id: U(8), username: 'ana' }, { id: U(9), username: 'ben' }],
};
const asked = [];
const fakeDb = (missing = []) => async (url, init) => {
  asked.push(url);
  assert.equal(init.headers.apikey, KEY); assert.equal(init.headers.Authorization, `Bearer ${KEY}`);
  const table = /\/rest\/v1\/(\w+)\?/.exec(url)[1];
  if (missing.includes(table)) return new Response(JSON.stringify({ code: '42P01', message: `relation "public.${table}" does not exist` }), { status: 404 });
  return Response.json(tables[table]);
};
{
  const { reels, errors } = await load(clients(env, { fetch: fakeDb() }));
  assert.deepEqual(errors, []);
  assert.ok(asked[0].startsWith('https://db.test/rest/v1/feedback?'), asked[0]);
  assert.ok(asked[1].includes(`or=(kept_at.not.is.null,reel_id.in.(${U(1)}))`), asked[1]);
  assert.deepEqual(reels.map(r => [r.id, r.username]), [[U(1), 'ana'], [U(2), 'ben']]); // newest first; one with kept clips and no feedback is in
  const [a, b] = reels;
  assert.deepEqual(a.card.chips, ['too fast', 'words were cringe']); // the words, not the ids
  assert.deepEqual(a.notes.map(x => [x.at_s, x.id]), [[3, 'f3'], [12.5, 'f2']]); // in time order, numbers
  assert.equal(a.job.id, U(6)); assert.equal(a.job.report.line, 'no skip log');
  assert.equal(b.card, null); assert.equal(b.job.kept_at, '2026-12-06T20:00:00+00:00');
  assert.equal(b.job.report.line, 'used 1 of 5; skipped 2 duplicate, 1 too short; 1 usable left out by the story');
  assert.deepEqual(rollFor(b, '/k/x'), { id: '55555555', label: 'ben 2026-12-06', folder: '/k/x', owner: 'ben' });

  // The handoff: only what changed after the last one; ISO with Z and Postgres' +00:00 compare as times, not strings.
  const all = testersSection(reels, '', { names: { nature: 'Nature' }, rolls: [] });
  assert.equal(all.n, 1); // ben left no card or note
  assert.ok(all.md.includes(`## Nature (nature) on ana 2026-12-07, reel ${U(1)}`));
  assert.ok(all.md.includes("Tester's card: 2/5, too fast, words were cringe") && all.md.includes('> the end drags'));
  assert.ok(all.md.includes('- at 3.0 s: best bit') && all.md.includes('- at 12.5 s: this clip is blurry'));
  const later = testersSection(reels, '2026-12-07T10:30:00.000Z').md;
  assert.ok(later.includes('- at 3.0 s: best bit') && !later.some(l => l.includes('blurry')) && later.some(l => l.startsWith("Tester's card")));
  assert.equal(testersSection(reels, '2026-12-07T12:00:01.000Z').n, 0);
}
{
  // Before the migration: no feedback table, no kept_at column. The tab says why, nothing throws, the key is in no error.
  const { reels, errors } = await load(clients(env, { fetch: fakeDb(['feedback', 'jobs']) }));
  assert.deepEqual(reels, []);
  assert.deepEqual(errors, ['feedback: 404 relation "public.feedback" does not exist', 'jobs: 404 relation "public.jobs" does not exist']);
  const off = await load(clients({}, { fetch: () => assert.fail('no call without a url') }));
  assert.equal(off.errors[0], 'SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY not set in engine/.env');
  const down = await load(clients(env, { fetch: async () => { throw new Error('fetch failed'); } }));
  assert.ok(down.errors.every(e => !e.includes(KEY)) && down.errors[0] === 'fetch failed');
}
{
  // make it a roll: the kept clips into kept/<job>/, items.json beside it, dated by taken_at; again fetches nothing; odd keys never land.
  const dir = await mkdtemp(path.join(os.tmpdir(), 'studio-kept-')), job = { id: U(5), user_id: U(9) }, pre = `keep/${U(9)}/${U(5)}/`;
  const store = { [`${pre}01.mov`]: 'mov', [`${pre}02.jpg`]: 'jpg', [`${pre}items.json`]: JSON.stringify({ day: '2026-12-06', items: [{ n: 1, ext: 'mov', taken_at: '2026-12-06T15:00:00Z' }] }),
    [`${pre}../escape.jpg`]: 'x', [`keep/${U(9)}/other/03.jpg`]: 'x' };
  const got = [];
  const s3 = { list: async p => Object.keys(store).filter(k => k.startsWith(p.slice(0, -37))), get: async (k, f) => { got.push(k); await writeFile(f, store[k]); } };
  const folder = await keepRoll({ s3, dir, job });
  assert.equal(folder, path.join(dir, U(5)));
  assert.deepEqual((await readdir(folder)).sort(), ['01.mov', '02.jpg']);
  assert.equal(JSON.parse(await readFile(path.join(dir, `${U(5)}.items.json`), 'utf8')).day, '2026-12-06');
  assert.equal((await stat(path.join(folder, '01.mov'))).mtime.toISOString(), '2026-12-06T15:00:00.000Z');
  assert.equal(got.length, 3);
  await keepRoll({ s3, dir, job });
  assert.equal(got.length, 3);
  await assert.rejects(keepRoll({ s3: { list: async () => [], get: assert.fail }, dir, job: { id: U(7), user_id: U(9) } }), /no kept clips/);
  await rm(dir, { recursive: true });
}
{
  // The bucket's list answer is XML; a failed call names the status only.
  const s3env = { S3_ENDPOINT: 'https://r2.test/', S3_REGION: 'auto', S3_BUCKET: 'b', S3_ACCESS_KEY_ID: 'id', S3_SECRET_ACCESS_KEY: 'secret' };
  const { s3 } = clients(s3env, { s3fetch: async url => url.includes('list-type=2&prefix=keep%2Fu%2Fj%2F') ? new Response('<ListBucketResult><Contents><Key>keep/u/j/01.mov</Key></Contents><Contents><Key>keep/u/j/a&amp;b.jpg</Key></Contents></ListBucketResult>') : new Response('', { status: 403 }) });
  assert.deepEqual(await s3.list('keep/u/j/'), ['keep/u/j/01.mov', 'keep/u/j/a&b.jpg']);
  await assert.rejects(s3.get('reels/x.mp4', path.join(os.tmpdir(), 'never.mp4')), { message: 'storage get: 403' });
  assert.equal(summary(null).line, 'no skip log');
}

{
  // Stopped sharing: keep false, kept_at null, or the job gone. Only those folders and their items.json go; nothing goes when the jobs
  // cannot be read; a folder that is not a job's is never touched.
  const dir = await mkdtemp(path.join(os.tmpdir(), 'studio-purge-')), ids = [U(1), U(2), U(3), U(4)];
  for (const id of ids) { await mkdir(path.join(dir, id)); await writeFile(path.join(dir, id, '01.jpg'), 'x'); await writeFile(path.join(dir, `${id}.items.json`), '[]'); }
  await mkdir(path.join(dir, 'not-a-job'));
  const rows = [{ id: U(1), keep: true, kept_at: '2026-12-07T00:00:00Z' }, { id: U(2), keep: false, kept_at: '2026-12-07T00:00:00Z' }, { id: U(3), keep: true, kept_at: null }];
  const db = async (table, query) => { assert.equal(table, 'jobs'); assert.ok(ids.every(id => query.includes(id))); return rows; };
  assert.deepEqual(await purgeKept({ db: async () => { throw new Error('jobs: 503'); }, dir }), []);
  assert.equal((await readdir(dir)).length, 9);
  assert.deepEqual((await purgeKept({ db, dir })).sort(), [U(2), U(3), U(4)]);
  assert.deepEqual((await readdir(dir)).sort(), [U(1), `${U(1)}.items.json`, 'not-a-job']);
  assert.deepEqual(await purgeKept({ db: assert.fail, dir: path.join(dir, 'missing') }), []);
  await rm(dir, { recursive: true });
}

console.log('studio ok');

// Speed tab: a make's phases add up to its whole time, the queue is the seal to the worker's claim, the upload rate is bytes over upload time.
{
  const { rowOf, pct } = await import('./speed.mjs');
  const r = rowOf({ id: 'j', status: 'done', genre: 'auto', created_at: '2026-12-08T10:00:00.200Z', finished_at: '2026-12-08T10:01:30.200Z', wclaimed: '2026-12-08T10:00:20Z',
    phone: { total_ms: 10000, created_ms: 200, items: [{ outcome: 'sent', upload_ms: 1000, export: { bytes_out: 1e6, ms: 50 }, cloud: true }, { outcome: 'skipped' }] },
    stages: { worker_ms: 60000, download_ms: 3000, ingest_ms: 10000, describe_ms: 9000, story_ms: 5000, voice_ms: 20000 } });
  assert.deepEqual(r.parts, { phone: 10000, queue: 10000, download: 3000, ingest: 10000, describe: 9000, story: 5000, voice: 20000, rest: 13000 });
  assert.equal(r.total, 80000);
  assert.equal(r.wall, 90200);
  assert.equal(r.phone.mbps, 8);
  assert.equal(r.phone.icloud, 1);
  assert.equal(rowOf({ id: 'k', stages: null, phone: null }).total, 0); // a job the phone never reported and no worker finished
  assert.equal(pct([5, 1, 3, 2, 4], 0.5), 3);
  assert.equal(pct([5, 1, 3, 2, 4], 0.9), 5);
  assert.equal(pct([], 0.5), null);
}

// Growth: test accounts left out, active = anything that day, the 30-day total ends at the user count.
{
  const { growthOf } = await import('./growth.mjs');
  const now = new Date(2026, 11, 9, 15).getTime(), t = (d, h = 12) => new Date(2026, 11, d, h).toISOString();
  const g = growthOf({ now,
    auth: [{ id: 'a', email: 'a@x.com', created_at: t(1), last_sign_in_at: t(1), app_metadata: { provider: 'apple' } },
      { id: 'b', email: 'b@x.com', created_at: t(9, 9) }, { id: 'z', email: 'rushes-test-a@example.com', created_at: t(9), last_sign_in_at: t(9) }],
    profiles: [{ id: 'a', username: 'anna' }],
    jobs: [{ user_id: 'a', genre: 'roast', status: 'done', usd: 0.2, created_at: t(9) }, { user_id: 'z', genre: 'roast', status: 'done', usd: 1, created_at: t(9) },
      { user_id: 'a', genre: 'auto', status: 'failed', usd: 0.1, created_at: t(3) }],
    tokens: [{ user_id: 'b', updated_at: t(9, 10) }],
  });
  assert.deepEqual(g.users, { total: 2, onboarded: 1, today: 1, week: 1, tests: 1 });
  assert.deepEqual(g.active, { today: 2, week: 2, month: 2 });
  assert.equal(g.makes.today, 1); assert.equal(g.makes.usdTotal, 0.3); assert.equal(g.makes.successRate, 50);
  assert.equal(g.series.at(-1).total, 2); assert.equal(g.series.at(-1).active, 2); assert.equal(g.series.find(s => s.day === '2026-12-03').makes, 1);
  assert.deepEqual(g.people.map(p => p.name), ['anna', null]); // b seen 10:00 today, anna's last act at 12:00 today too → anna first
}

// The shots page locks the day that is live: the contest's, New York's date, the same row the phone shows (mobile/src/lib/shots.ts
// dayIndex). The first day out is row 13. Instants, not this machine's midnight: the Dell may not be in New York.
{
  const { shotToday, contestDay } = await import('./server.mjs');
  assert.equal(shotToday(30, new Date('2026-12-10T17:00:00Z')), 13);
  assert.equal(shotToday(30, new Date('2026-12-10T04:59:00Z')), 12); // 23:59 in New York: still the 9th
  assert.equal(shotToday(30, new Date('2026-12-10T05:00:00Z')), 13); // midnight there, 21:00 in San Francisco
  assert.equal(contestDay(new Date('2027-07-02T03:59:00Z')), '2027-07-01'); // summer time
  assert.equal(shotToday(30, new Date('2026-01-01T12:00:00Z')), 0);
  assert.equal(shotToday(30, new Date('2025-12-31T12:00:00Z')), 29);
}
