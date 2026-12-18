// Three ways to make a reel (20261210000300_three_ways.sql): words jobs, reels made on the phone, the voice relay's caps;
// and the launch hardening (20261210003000_launch_hardening.sql): the judge's caps, job_position on a stopped worker,
// create_job's 15-minute uploads.
// The database cases run twice in PGlite: on the migrations as the live database has them (every file but
// 20261205000001_inbox.sql, held back on purpose) and on every file, as the other tests do. Then the media, account,
// voice, judge, push and contest functions' own index.ts on the live set, with stand-ins only at their edges: the
// Supabase client (rpc and the few table calls they make, run as the caller's role), the bucket's HTTP under the real
// _shared/s3.ts, Fish Audio, Apple's revoke, Anthropic, and Google's token endpoint, FCM and APNs for pushes.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { before, test } from 'node:test';

import { PGlite } from '@electric-sql/pglite';
import { citext } from '@electric-sql/pglite/contrib/citext';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';

// As rls.test.mjs: what a Supabase project already has.
const PRELUDE = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create schema extensions;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable
  as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth, public, extensions to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
set search_path = public, extensions;
`;
const INBOX = '20261205000001_inbox.sql';

/** A database from the migrations (all but `skip`), with six users: a-b friends, c a stranger, d, e, f on their own. */
async function world(skip) {
  const db = new PGlite({ extensions: { citext, pg_trgm } });
  await db.exec(PRELUDE);
  const dir = new URL('../migrations/', import.meta.url);
  for (const f of readdirSync(dir).sort()) if (f !== skip) await db.exec(readFileSync(new URL(f, dir), 'utf8'));
  const sql = async (text, params = []) => (await db.query(text, params)).rows;
  // As a signed-in user (a uuid) or as 'service', in a transaction that rolls back if it throws.
  const q = (who, text, params = []) =>
    db.transaction(async (tx) => {
      await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [who === 'service' ? '' : who]);
      await tx.exec(`set local role ${who === 'service' ? 'service_role' : 'authenticated'}`);
      return (await tx.query(text, params)).rows;
    });
  const U = Object.fromEntries(['a', 'b', 'c', 'd', 'e', 'f'].map((k) => [k, crypto.randomUUID()]));
  for (const [k, id] of Object.entries(U)) {
    await sql('insert into auth.users (id) values ($1)', [id]);
    await q(id, `select create_profile($1, '2000-01-01', 'America/Los_Angeles')`, [`way.${k}`]);
  }
  await q(U.a, 'select request_friend($1)', [U.b]);
  await q(U.b, 'select respond_friend($1, true)', [U.a]);
  return { db, sql, q, U, ids: new Set(Object.values(U)) };
}

const notes = (n = 3, extra = {}) => ({
  v: 1, engine: 'abc1234', seed: 7, owner: '', sfx: ['vine-boom'],
  items: Array.from({ length: n }, (_, i) => ({ id: `c${i + 1}`, n: i + 1, kind: 'photo', taken: '10:0' + i, desc: { summary: 'a dog on a sofa' } })),
  ...extra,
});
const story = { plan: { title: 'The sofa', beats: [] }, usd: 0.04, engine: 'abc1234', writer: 'claude-opus' };
const words = (w, who, { n = 3, kind = 'daily', genre = 'roast', back = 0, body = notes(n), shots = null } = {}) =>
  w.q(w.U[who], `select * from create_words_job(private.today(auth.uid()) - $1::int, $2, $3, $4::jsonb, $5::jsonb)`,
    [back, kind, genre, JSON.stringify(body), shots && JSON.stringify(shots)]);
/** save_phone_reel as `who`; `o` overrides any argument. */
const save = async (w, who, o = {}) => {
  const a = { back: 0, kind: 'daily', genre: 'roast', title: 'the sofa wins', seconds: 24.5, music_credit: 'make-funk (CC0)',
    way: 'phone', engine: 'abc1234', writer: 'bank', job: null, ...o };
  return (await w.q(w.U[who], `select * from save_phone_reel(private.today(auth.uid()) - $1::int, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [a.back, a.kind, a.genre, a.title, a.seconds, a.music_credit, a.way, a.engine, a.writer, a.job]))[0];
};
const sees = async (w, who, reel) => (await w.q(w.U[who], 'select 1 from reels where id = $1', [reel])).length === 1;

const worlds = {};
before(async () => {
  worlds.live = await world(INBOX);
  worlds.all = await world(null);
});

for (const [name, label] of [['live', 'live set (no inbox)'], ['all', 'every migration']]) {
  const jobs = {}; // the jobs these tests make, by who

  test(`${label}: create_words_job holds the genre, the notes and the shots to words, then queues a words job through create_job; the cap counts its story only`, async () => {
    const w = worlds[name];
    await assert.rejects(words(w, 'a'), /no_consent/); // neither yes
    for (const k of ['a', 'b', 'd']) await w.sql('update profile_private set ai_consent_at = now() where id = $1', [w.U[k]]);
    await assert.rejects(words(w, 'a', { genre: 'nature' }), /bad_genre/);
    await assert.rejects(words(w, 'a', { genre: 'auto' }), /bad_genre/);
    const item = notes(1).items[0];
    for (const body of [[], 'words', { items: [] }, { items: 'c01' }, { items: [1, 2] },
      notes(1, { owner: 'x'.repeat(65_600) }), // over 64 kB, every field one the worker takes
      notes(1, { path: '/Users/me/IMG_0001.HEIC' }), { ...notes(1), items: [{ ...item, frames: ['...'] }] }, // a field it does not
    ]) {
      await assert.rejects(words(w, 'a', { body }), /bad_notes/, JSON.stringify(body).slice(0, 60));
    }
    await assert.rejects(words(w, 'a', { body: notes(1, { owner: 'x'.repeat(60_000) }), back: 2 }), /bad_day/); // 60 kB passes the notes checks
    await assert.rejects(words(w, 'a', { n: 25 }), /too_many_items/);
    for (const shots of ['red', [1, 2, 3, 4], [{ words: 'x'.repeat(600), n: 1 }]]) {
      await assert.rejects(words(w, 'a', { shots }), /bad_shots/, JSON.stringify(shots).slice(0, 40));
    }
    await assert.rejects(words(w, 'a', { back: 2 }), /bad_day/);

    // Ten items fit under a cap of 8 cents: one stand-in item's 2 cents and the story's 6 at the tap, not 10 x 2 + 6.
    await w.sql(`update settings set value = '0.09' where key = 'daily_usd_cap'`);
    const shots = [{ words: 'something red', n: 3 }, { words: 'someone laughing', n: null }];
    const [j] = await words(w, 'a', { n: 10, shots });
    assert.deepEqual([j.way, j.status, j.items, j.story, j.kind, j.genre], ['words', 'queued', [], null, 'daily', 'roast']);
    assert.deepEqual(j.notes, notes(10)); // stored exactly as sent
    assert.deepEqual(j.shots, shots); // with the job, before any worker can claim it
    assert.ok(j.queued_at);
    // Queued, it counts its story only: 6 + 8 cents passes 14 and not 13 (counting its items it would be 26 + 8).
    await w.sql(`update settings set value = '0.13' where key = 'daily_usd_cap'`);
    await assert.rejects(words(w, 'b', { genre: 'recap' }), /daily_cap/);
    await w.sql(`update settings set value = '0.14' where key = 'daily_usd_cap'`);
    const [jb] = await words(w, 'b', { genre: 'recap' });
    await w.sql(`update settings set value = '7' where key = 'daily_usd_cap'`);
    await assert.rejects(words(w, 'a'), /user_limit/); // one reel a day, as for any job
    // Nobody but its owner reads it, and nobody writes it directly.
    assert.equal((await w.q(w.U.c, 'select 1 from jobs where id = $1', [j.id])).length, 0);
    await w.q(w.U.a, `update jobs set notes = '{}' where id = $1`, [j.id]).catch(() => {});
    assert.deepEqual((await w.sql('select notes from jobs where id = $1', [j.id]))[0].notes, notes(10));
    Object.assign(jobs, { a: j.id, b: jb.id });
  });

  test(`${label}: claim_job never hands out a words job; claim_next does, words first, then oldest; job_position counts the same order; only the worker claims`, async () => {
    const w = worlds[name];
    const [server] = await w.q(w.U.d, `select * from create_job(private.today(auth.uid()), 'daily', 'auto', $1::jsonb)`,
      [JSON.stringify([{ n: 1, ext: 'jpg', kind: 'photo', taken_at: '2026-12-01T10:00:00Z', bytes: 1000 }])]);
    await w.q(w.U.d, 'select queue_job($1)', [server.id]);
    jobs.d = server.id;
    await w.sql(`update jobs set created_at = now() - interval '1 hour' where id = $1`, [server.id]); // older than both words jobs
    const claim = (fn, ...args) => w.q('service', `select * from ${fn}(${args.map((_, i) => `$${i + 1}`).join(', ')})`, args);
    const pos = async (who, job) => (await w.q(w.U[who], 'select job_position($1) as n', [job]))[0].n;
    assert.deepEqual([await pos('d', server.id), await pos('a', jobs.a), await pos('b', jobs.b)], [2, 0, 1]);

    const first = (await claim('claim_next', 'new', '{server,words}'))[0];
    assert.deepEqual([first.id, first.way, first.attempts, first.worker], [jobs.a, 'words', 1, 'new']); // though the server job is older
    assert.equal(await pos('d', server.id), 1);
    assert.equal((await claim('claim_job', 'dell'))[0].id, server.id); // b's words job is ahead of it, and skipped
    assert.equal((await claim('claim_job', 'dell'))[0].id, null);
    await assert.rejects(w.q(w.U.a, `select claim_next('me', '{words}')`), /permission denied/);
    await assert.rejects(w.q(w.U.a, `select finish_words($1, true, '{}')`, [jobs.a]), /permission denied/);
    await assert.rejects(w.q(w.U.a, 'select voice_spend($1, 10)', [w.U.a]), /permission denied/);
    assert.equal((await claim('claim_next', 'new', '{server}'))[0].id, null);
    assert.equal((await claim('claim_next', 'new', '{words}'))[0].id, jobs.b);
    assert.equal((await claim('claim_next', 'new', '{server,words}'))[0].id, null);
  });

  test(`${label}: finish_words keeps the story for its owner and drops the notes; a failure is tried once more, then failed`, async () => {
    const w = worlds[name];
    const fin = (job, ok, s, error = null) =>
      w.q('service', 'select finish_words($1, $2, $3::jsonb, $4, 0.01, $5::jsonb)', [job, ok, s && JSON.stringify(s), error, JSON.stringify({ calls: 1 })]);
    await assert.rejects(fin(jobs.d, true, story), /not_running/); // a server job, even running
    await assert.rejects(fin(jobs.a, true, 'a plan'), /bad_story/);
    await fin(jobs.a, true, story);
    const [a] = await w.sql('select status, story, notes, usd::float8, reel_id, finished_at, report from jobs where id = $1', [jobs.a]);
    assert.deepEqual([a.status, a.story, a.notes, a.usd, a.reel_id, a.report], ['done', story, null, 0.01, null, { calls: 1 }]);
    assert.ok(a.finished_at);
    await assert.rejects(fin(jobs.a, true, story), /not_running/);
    assert.deepEqual((await w.q(w.U.a, 'select story from jobs where id = $1', [jobs.a]))[0].story, story); // "read own"
    assert.equal((await w.q(w.U.b, 'select 1 from jobs where id = $1', [jobs.a])).length, 0);

    // The retry keeps the queued_at of the ask: the phone has been waiting since then.
    const [{ queued_at }] = await w.sql('select queued_at from jobs where id = $1', [jobs.b]);
    for (const expected of ['queued', 'failed']) {
      if (expected === 'failed') assert.equal((await w.q('service', `select * from claim_next('new', '{words}')`))[0].id, jobs.b);
      await fin(jobs.b, false, null, 'writer failed');
      const [b] = await w.sql('select status, error, notes is not null as has_notes, usd::float8, queued_at from jobs where id = $1', [jobs.b]);
      assert.deepEqual([b.status, b.error, b.has_notes, +b.queued_at], [expected, 'writer failed', true, +queued_at]);
    }
  });

  test(`${label}: a yes to words only lets words jobs through and nothing else; the phone cancels a job it stopped waiting for; a job queued 120 s goes; 8 words jobs a day`, async () => {
    const w = worlds[name];
    const c = w.U.c;
    const consent = async () => (await w.sql('select ai_consent_at, words_consent_at from profile_private where id = $1', [c]))[0];
    await w.q(c, 'update profile_private set words_consent_at = now() where id = auth.uid()'); // the app writes its own row
    const [j] = await words(w, 'c');
    assert.deepEqual([j.way, j.status], ['words', 'queued']);
    assert.equal((await consent()).ai_consent_at, null); // the stand-in for create_job is gone again
    assert.ok((await consent()).words_consent_at);
    const one = JSON.stringify([{ n: 1, ext: 'jpg', kind: 'photo', taken_at: '2026-12-01T10:00:00Z', bytes: 1000 }]);
    await assert.rejects(w.q(c, `select create_job(private.today(auth.uid()), 'first', 'auto', $1::jsonb)`, [one]), /no_consent/);
    await assert.rejects(w.q(c, `select open_job(private.today(auth.uid()), 'first', 'auto', $1::jsonb)`, [one]), /no_consent/);
    await assert.rejects(w.q(c, 'select * from enter(0, now())'), /no_consent/); // the contest
    // A words job that create_job refuses after the stand-in was set leaves no yes behind either.
    await assert.rejects(words(w, 'c', { kind: 'remake' }), /nothing_to_remake/);
    assert.equal((await consent()).ai_consent_at, null);

    // Claimed, then the phone gives up: canceled, its words gone; only its owner can, and only once.
    assert.equal((await w.q('service', `select * from claim_next('new', '{server,words}')`))[0].id, j.id);
    const cancel = (who) => w.q(w.U[who], 'select cancel_words_job($1)', [j.id]);
    await cancel('b');
    assert.equal((await w.sql('select status from jobs where id = $1', [j.id]))[0].status, 'running');
    await cancel('c');
    const row = async () => (await w.sql('select status, error, notes, story, finished_at, usd::float8 from jobs where id = $1', [j.id]))[0];
    const gone = await row();
    assert.deepEqual([gone.status, gone.notes, gone.story], ['canceled', null, null]);
    assert.ok(gone.finished_at);
    await cancel('c'); // already over: nothing, no error
    await w.q(w.U.d, 'select cancel_words_job($1)', [jobs.d]); // not a words job: nothing
    assert.equal((await w.sql('select status from jobs where id = $1', [jobs.d]))[0].status, 'running');
    // The worker finishes anyway: no story, but what it spent counts toward the cap (as failed), once.
    await w.q('service', `select finish_words($1, true, $2::jsonb, null, 0.03, null)`, [j.id, JSON.stringify(story)]);
    assert.deepEqual(await row(), { ...gone, status: 'failed', error: 'canceled', usd: 0.03 });
    await assert.rejects(w.q('service', `select finish_words($1, false, null, 'x', 0.03, null)`, [j.id]), /not_running/);

    // Nobody claimed it for 120 s: the phone has made its reel without it.
    const [late] = await words(w, 'c');
    for (const [secs, status] of [[119, 'queued'], [121, 'failed']]) {
      await w.sql(`update jobs set queued_at = now() - make_interval(secs => $2) where id = $1`, [late.id, secs]);
      await w.q('service', `select * from claim_job('dell')`); // the Dell's older worker sweeps too
      const [l] = await w.sql('select status, error, notes is null as no_notes, finished_at is not null as over from jobs where id = $1', [late.id]);
      assert.deepEqual([l.status, l.error, l.no_notes, l.over], status === 'queued' ? ['queued', null, false, false] : ['failed', 'too late', true, true]);
    }

    // 8 words jobs a day, failed and canceled ones too (create_job's own limit counts neither); a dev account has none.
    for (let k = 2; k < 8; k++) await w.q(c, 'select cancel_words_job($1)', [(await words(w, 'c'))[0].id]);
    await assert.rejects(words(w, 'c'), /words_limit/);
    await w.sql('update profile_private set dev = true where id = $1', [c]);
    await w.q(c, 'select cancel_words_job($1)', [(await words(w, 'c'))[0].id]);
    await w.sql('update profile_private set dev = false where id = $1', [c]);
    assert.equal((await w.sql(`select count(*)::int as n from jobs where user_id = $1 and way = 'words'`, [c]))[0].n, 9);
  });

  test(`${label}: save_phone_reel keeps a local reel the way finish_job keeps the Dell's; with a words job its story goes`, async () => {
    const w = worlds[name];
    for (const [o, code] of [
      [{ way: 'server' }, 'bad_way'], [{ genre: 'nature' }, 'bad_genre'], [{ kind: 'weekly' }, 'bad_kind'], [{ back: 2 }, 'bad_day'],
      [{ seconds: 0 }, 'bad_seconds'], [{ seconds: null }, 'bad_seconds'],
      [{ job: jobs.b }, 'not_found'], // b's
      [{ job: jobs.d }, 'not_found'], // not a words job, not a's
      [{ job: jobs.a, back: 1 }, 'not_found'], // a's, of another day
    ]) await assert.rejects(save(w, 'a', o), new RegExp(code), JSON.stringify(o).slice(0, 40));

    const r = await save(w, 'a', { way: 'words', writer: 'claude-opus', job: jobs.a });
    assert.deepEqual([r.local, r.way, r.kind, r.genre, r.engine, r.writer, r.posted_at, Number(r.seconds)],
      [true, 'words', 'daily', 'roast', 'abc1234', 'claude-opus', null, 24.5]);
    assert.deepEqual([r.video_key, r.poster_key], [`reels/${w.U.a}/${r.id}.mp4`, `reels/${w.U.a}/${r.id}.jpg`]);
    const [j] = await w.sql('select reel_id, story from jobs where id = $1', [jobs.a]);
    assert.deepEqual([j.reel_id, j.story], [r.id, null]);
    assert.equal((await save(w, 'a', { way: 'words', job: jobs.a })).id, r.id); // saved again (a lost answer): the same reel
    // A title or credit friends should not read is left out, and the reel is still kept.
    for (const [o, title, credit] of [
      [{ title: 'you slut', music_credit: 'kys' }, null, null], [{ title: 'x'.repeat(101), music_credit: 'x'.repeat(301) }, null, null],
      [{ title: 'x'.repeat(100), music_credit: 'x'.repeat(300) }, 'x'.repeat(100), 'x'.repeat(300)], [{}, 'the sofa wins', 'make-funk (CC0)'],
    ]) {
      const k = await save(w, 'a', { way: 'words', writer: 'claude-opus', job: jobs.a, ...o });
      assert.deepEqual([k.id, k.title, k.music_credit], [r.id, title, credit], JSON.stringify(o).slice(0, 40));
    }
    assert.equal((await w.q(w.U.a, 'select my_streak() as s'))[0].s, 1);
    const [card] = await w.q(w.U.a, 'select way, local, like_count from reel_cards where id = $1', [r.id]);
    assert.deepEqual(card, { way: 'words', local: true, like_count: 0 });
  });

  test(`${label}: a local reel: its friend and a stranger never see it, and it cannot be posted until reel_stored, which only the service role calls`, async () => {
    const w = worlds[name];
    const [{ id }] = await w.sql(`select id from reels where user_id = $1 and way = 'words'`, [w.U.a]);
    assert.ok(await sees(w, 'a', id));
    assert.ok(!(await sees(w, 'b', id)));
    assert.ok(!(await sees(w, 'c', id)));
    await assert.rejects(w.q(w.U.a, 'update reels set posted_at = now() where id = $1', [id]), /posted_is_stored/);
    await assert.rejects(w.q(w.U.a, 'update reels set local = false where id = $1', [id]), /permission denied/);
    await assert.rejects(w.q(w.U.a, 'select reel_stored($1, $2)', [w.U.a, id]), /permission denied/); // the app: /media/reel-stored
    await assert.rejects(w.q('service', 'select reel_stored($1, $2)', [w.U.b, id]), /not_found/); // not b's
    await assert.rejects(w.q(w.U.b, 'insert into likes (reel_id, user_id) values ($1, $2)', [id, w.U.b]), /row-level security/);

    await w.q('service', 'select reel_stored($1, $2)', [w.U.a, id]);
    assert.ok(!(await sees(w, 'b', id))); // stored, not yet posted
    await w.q(w.U.a, 'update reels set posted_at = now() where id = $1', [id]);
    assert.ok(await sees(w, 'b', id));
    assert.ok(!(await sees(w, 'c', id)));
    assert.deepEqual((await w.q(w.U.b, 'select way, local from reel_cards where id = $1', [id]))[0], { way: 'words', local: false });
    await w.q(w.U.b, 'insert into likes (reel_id, user_id) values ($1, $2)', [id, w.U.b]);
  });

  test(`${label}: a remake lands on the day's reel: a posted one stays posted and goes up again at once, an unposted one stays local`, async () => {
    const w = worlds[name];
    const [posted] = await w.sql(`select * from reels where user_id = $1 and way = 'words'`, [w.U.a]);
    const r = await save(w, 'a', { kind: 'remake', genre: 'recap', title: 'take two', seconds: 30, way: 'phone' });
    assert.deepEqual([r.id, r.kind, r.genre, r.title, r.way, r.local, r.video_key], [posted.id, 'daily', 'recap', 'take two', 'phone', false, posted.video_key]);
    assert.equal(+r.posted_at, +posted.posted_at);
    assert.ok(await sees(w, 'b', r.id));
    assert.equal((await w.sql('select count(*)::int as n from likes where reel_id = $1', [r.id]))[0].n, 1);

    const y = await save(w, 'a', { back: 1 });
    assert.equal(y.local, true);
    const again = await save(w, 'a', { back: 1, kind: 'remake', title: 'yesterday, again' });
    assert.deepEqual([again.id, again.local, again.posted_at], [y.id, true, null]);
    assert.equal((await save(w, 'a', { back: 1, kind: 'remake', title: 'x'.repeat(101) })).title, null); // the caption rules on a remake too
  });

  test(`${label}: finish_job stamps the way, engine and writer; a server remake of a local reel is local no longer`, async () => {
    const w = worlds[name];
    const [y] = await w.sql(`select id from reels where user_id = $1 and day = private.today($1) - 1`, [w.U.a]);
    const [j] = await w.q(w.U.a, `select * from create_job(private.today(auth.uid()) - 1, 'remake', 'auto', $1::jsonb)`,
      [JSON.stringify([{ n: 1, ext: 'mov', kind: 'video', taken_at: '2026-12-01T10:00:00Z', bytes: 1000 }])]);
    await w.q(w.U.a, 'select queue_job($1)', [j.id]);
    assert.equal((await w.q('service', `select * from claim_job('dell')`))[0].id, j.id);
    const reel = { genre: 'recap', title: 'from the Dell', seconds: 20, video_key: `reels/${w.U.a}/new.mp4`, poster_key: `reels/${w.U.a}/new.jpg`,
      engine: 'def5678', writer: 'claude-opus' };
    await w.q('service', 'select finish_job($1, true, $2::jsonb, null, 0.1, null)', [j.id, JSON.stringify(reel)]);
    const [r] = await w.sql('select id, way, engine, writer, local, video_key from reels where id = $1', [y.id]);
    assert.deepEqual(r, { id: y.id, way: 'server', engine: 'def5678', writer: 'claude-opus', local: false, video_key: reel.video_key });
  });

  test(`${label}: a day after a words job finished its notes and story go, at the next claim`, async () => {
    const w = worlds[name];
    // b's failed job still has its notes; give a's a story again, as if the phone never saved its reel.
    await w.sql(`update jobs set story = $2::jsonb where id = $1`, [jobs.a, JSON.stringify(story)]);
    await w.sql(`update jobs set finished_at = now() - interval '23 hours' where id in ($1, $2)`, [jobs.a, jobs.b]);
    await w.q('service', `select * from claim_job('dell')`);
    assert.equal((await w.sql('select count(*)::int as n from jobs where id in ($1, $2) and (notes is not null or story is not null)', [jobs.a, jobs.b]))[0].n, 2);
    await w.sql(`update jobs set finished_at = now() - interval '25 hours' where id in ($1, $2)`, [jobs.a, jobs.b]);
    await w.q('service', `select * from claim_job('dell')`); // the worker on the Dell today sweeps too
    assert.equal((await w.sql('select count(*)::int as n from jobs where id in ($1, $2) and (notes is not null or story is not null)', [jobs.a, jobs.b]))[0].n, 0);
  });

  test(`${label}: voice_spend counts bytes per person and for everyone, per UTC day, and counts nothing it refuses`, async () => {
    const w = worlds[name];
    const spend = async (who, bytes) => (await w.q('service', 'select voice_spend($1, $2) as ok', [who, bytes]))[0].ok;
    assert.deepEqual((await w.sql(`select key, value from settings where key like 'voice_bytes_%' order by key`)).map((s) => [s.key, s.value]),
      [['voice_bytes_per_day', 400000], ['voice_bytes_per_user', 8000]]);
    await w.sql(`update settings set value = '100' where key = 'voice_bytes_per_user'`);
    await w.sql(`update settings set value = '150' where key = 'voice_bytes_per_day'`);
    assert.deepEqual([await spend(w.U.a, 60), await spend(w.U.a, 41), await spend(w.U.a, 40)], [true, false, true]);
    assert.deepEqual([await spend(w.U.b, 51), await spend(w.U.b, 50), await spend(w.U.b, 1)], [false, true, false]); // everyone's 150
    assert.deepEqual([await spend(crypto.randomUUID(), 1), await spend(w.U.c, 0)], [false, false]);
    assert.deepEqual((await w.sql('select user_id, bytes::int from voice_use order by bytes desc')).map((v) => [v.user_id, v.bytes]), [[w.U.a, 100], [w.U.b, 50]]);
    await assert.rejects(w.q(w.U.a, 'select * from voice_use'), /permission denied/);
    await w.sql('update voice_use set day = day - 1');
    assert.equal(await spend(w.U.a, 100), true); // a new UTC day
    await w.sql(`update settings set value = '8000' where key = 'voice_bytes_per_user'`);
    await w.sql(`update settings set value = '400000' where key = 'voice_bytes_per_day'`);
    await w.sql('delete from voice_use');
  });

  // 20261210003000_launch_hardening.sql from here on.
  test(`${label}: judge_spend counts calls per person and for everyone, per UTC day, and counts nothing it refuses`, async () => {
    const w = worlds[name];
    const spend = async (who) => (await w.q('service', 'select judge_spend($1) as ok', [who]))[0].ok;
    assert.deepEqual((await w.sql(`select key, value from settings where key like 'judge_calls_%' order by key`)).map((s) => [s.key, s.value]),
      [['judge_calls_per_day', 3000], ['judge_calls_per_user', 40]]);
    await assert.rejects(w.q(w.U.a, 'select judge_spend($1)', [w.U.a]), /permission denied/);
    await w.sql(`update settings set value = '2' where key = 'judge_calls_per_user'`);
    await w.sql(`update settings set value = '3' where key = 'judge_calls_per_day'`);
    assert.deepEqual([await spend(w.U.a), await spend(w.U.a), await spend(w.U.a)], [true, true, false]);
    assert.deepEqual([await spend(w.U.b), await spend(w.U.b)], [true, false]); // everyone's 3
    assert.equal(await spend(crypto.randomUUID()), false);
    assert.deepEqual((await w.sql('select user_id, calls from judge_use order by calls desc')).map((u) => [u.user_id, u.calls]), [[w.U.a, 2], [w.U.b, 1]]);
    await assert.rejects(w.q(w.U.a, 'select * from judge_use'), /permission denied/);
    await w.sql('update judge_use set day = day - 1');
    assert.equal(await spend(w.U.a), true); // a new UTC day
    await w.sql(`update settings set value = '40' where key = 'judge_calls_per_user'`);
    await w.sql(`update settings set value = '3000' where key = 'judge_calls_per_day'`);
    await w.sql('delete from judge_use');
  });

  test(`${label}: job_position fails the caller's own job queued 30 minutes, or running with a heartbeat 10 minutes old, in the same words`, async () => {
    const w = worlds[name];
    const late = 'That took too long. Try again later.';
    const pos = (who, id) => w.q(w.U[who], 'select job_position($1) as n', [id]);
    const row = async (id) => (await w.sql('select status, error, finished_at is not null as over from jobs where id = $1', [id]))[0];
    // d's server job: the Dell claimed it in the claim test and never finished it. The worker beats every minute.
    for (const [mins, status] of [[9, 'running'], [11, 'failed']]) {
      await w.sql('update jobs set claimed_at = now() - make_interval(mins => $2) where id = $1', [jobs.d, mins]);
      await assert.rejects(pos('a', jobs.d), /not_found/); // only its owner's call fails it
      assert.equal((await row(jobs.d)).status, 'running');
      assert.equal((await pos('d', jobs.d))[0].n, 0);
      assert.deepEqual(await row(jobs.d), status === 'running' ? { status, error: null, over: false } : { status, error: late, over: true });
    }
    const [j] = await w.q(w.U.b, `select * from create_job(private.today(auth.uid()), 'first', 'auto', $1::jsonb)`,
      [JSON.stringify([{ n: 1, ext: 'jpg', kind: 'photo', taken_at: '2026-12-01T10:00:00Z', bytes: 1000 }])]);
    await w.q(w.U.b, 'select queue_job($1)', [j.id]);
    for (const [mins, status] of [[29, 'queued'], [31, 'failed']]) {
      await w.sql('update jobs set queued_at = now() - make_interval(mins => $2) where id = $1', [j.id, mins]);
      await pos('b', j.id);
      assert.deepEqual(await row(j.id), status === 'queued' ? { status, error: null, over: false } : { status, error: late, over: true });
    }
  });

  test(`${label}: create_job's shared sum holds an upload's estimate for its first 15 minutes only`, async () => {
    const w = worlds[name];
    for (const k of ['e', 'f']) await w.sql('update profile_private set ai_consent_at = now() where id = $1', [w.U[k]]);
    const make = (who) => w.q(w.U[who], `select * from create_job(private.today(auth.uid()), 'daily', 'auto', $1::jsonb)`,
      [JSON.stringify([{ n: 1, ext: 'jpg', kind: 'photo', taken_at: '2026-12-01T10:00:00Z', bytes: 1000 }])]);
    // Room for one more one-item job: 2 cents for the item and 6 for the story.
    await w.sql(`update settings set value = to_jsonb(private.spent_today() + 0.08) where key = 'daily_usd_cap'`);
    const [held] = await make('e');
    assert.equal(held.status, 'uploading');
    // 14 minutes old, or as old as today in UTC is when that is less (a job of yesterday counts toward no cap of today).
    await w.sql(`update jobs set created_at = greatest(now() - interval '14 minutes', date_trunc('day', now(), 'UTC')) where id = $1`, [held.id]);
    await assert.rejects(make('f'), /daily_cap/);
    await w.sql(`update jobs set created_at = now() - interval '16 minutes' where id = $1`, [held.id]);
    assert.equal((await make('f'))[0].status, 'uploading');
    await w.sql(`delete from jobs where user_id = any($1::uuid[])`, [[w.U.e, w.U.f]]);
    await w.sql(`update settings set value = '7' where key = 'daily_usd_cap'`);
  });
}

// The functions. Stand-ins: modules a Deno function imports, the Supabase client acting as the caller its token names (or
// as the service role for the service key), the bucket's HTTP behind the real _shared/s3.ts (a DELETE of a missing key
// answers 404 here, which remove() must take as done), and fetch to Fish.
const FAKES = {
  'npm:@supabase/supabase-js@2.119.0': 'export const createClient = (...a) => globalThis.fake.createClient(...a);',
  'npm:jose@6.2.17': `export const importPKCS8 = async () => null;
    export class SignJWT {
      setProtectedHeader() { return this; } setIssuer() { return this; } setIssuedAt() { return this; }
      setExpirationTime() { return this; } setAudience() { return this; } setSubject() { return this; } async sign() { return 'jwt'; }
    }`,
  'npm:@anthropic-ai/sdk@1.14.0': `export default class Anthropic {
    static APIError = class APIError extends Error {};
    messages = { create: (...a) => globalThis.fake.anthropic(...a) };
  }`,
  'npm:aws4fetch@1.0.20': `export class AwsClient {
    async sign(url, init) { return { url: url + '&signed=' + encodeURIComponent(JSON.stringify(init.headers)) }; }
    fetch(url, init) { return globalThis.fake.bucket(String(url), init); }
  }`,
};
registerHooks({
  resolve: (spec, ctx, next) => (spec in FAKES ? { url: `fake:${spec}`, shortCircuit: true } : next(spec, ctx)),
  load: (url, ctx, next) => (url.startsWith('fake:') ? { format: 'module', source: FAKES[url.slice(5)], shortCircuit: true } : next(url, ctx)),
});

const ENV = {
  SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service', FISH_API_KEY: 'fish-test',
  S3_ENDPOINT: 'https://r2.test', S3_BUCKET: 'media', S3_REGION: 'auto', S3_ACCESS_KEY_ID: 'k', S3_SECRET_ACCESS_KEY: 's',
  // The service key's other form (a named secret key), and Sign in with Apple on, for account/delete's revoke.
  SUPABASE_SECRET_KEYS: JSON.stringify({ default: 'sb_secret_test' }), ANTHROPIC_API_KEY: 'sk-test',
  APPLE_TEAM_ID: 'TEAM', APPLE_KEY_ID: 'KEY', APPLE_P8: 'p8', APPLE_CLIENT_ID: 'com.test.rushes',
};
const objects = new Map(); // bucket key -> bytes
const deletes = []; // [key, status]
/** supabase-js's from(table) for the calls the functions make: select/eq/in/maybeSingle and delete/eq/select. */
const from = (w, who, table) => {
  let cols = '*', ret = '*', del = false; // a delete with no select after it (push_tokens has no id) returns whole rows
  const where = [], params = [];
  const run = async () => {
    const cond = where.length ? ` where ${where.join(' and ')}` : '';
    try {
      return { data: await w.q(who, del ? `delete from public.${table}${cond} returning ${ret}` : `select ${cols} from public.${table}${cond}`, params), error: null };
    } catch (e) { return { data: null, error: { message: e.message } }; }
  };
  const b = {
    select: (c) => { if (del) ret = c; else cols = c; return b; },
    eq: (c, v) => { params.push(v); where.push(`${c}::text = $${params.length}`); return b; },
    in: (c, vs) => { params.push(JSON.stringify(vs)); where.push(`${c}::text in (select json_array_elements_text($${params.length}::json))`); return b; },
    delete: () => { del = true; return b; },
    maybeSingle: async () => { const r = await run(); return { data: r.data?.[0] ?? null, error: r.error }; },
    then: (res, rej) => run().then(res, rej),
  };
  return b;
};
const fish = { calls: [], answers: [] }; // answers: [status, body, headers] in turn
const apple = { calls: [], answers: [] }; // answers: [status, body], or an Error to throw, in turn
const claude = { calls: [] }; // what the judge sent Anthropic
// Google's token endpoint (refuse: it says no), FCM (UNREGISTERED for a dead token, INVALID_ARGUMENT for junk, a dropped
// line when offline) and APNs.
const pushes = { calls: [], dead: new Set(), junk: new Set(), refuse: false, offline: false };
const realFetch = globalThis.fetch;
let served;
Object.assign(globalThis, {
  Deno: { env: { get: (k) => ENV[k] }, serve: (h) => { served = h; } },
  fetch: async (url, init) => {
    if (String(url).startsWith('https://appleid.apple.com/')) {
      apple.calls.push({ url: String(url), form: Object.fromEntries(new URLSearchParams(String(init.body))) });
      const a = apple.answers.shift() ?? [200, ''];
      if (a instanceof Error) throw a;
      return new Response(a[1], { status: a[0] });
    }
    if (String(url) === 'https://oauth2.googleapis.com/token') {
      pushes.calls.push({ url: String(url), form: Object.fromEntries(new URLSearchParams(String(init.body))) });
      if (pushes.refuse) return Response.json({ error: 'invalid_grant' }, { status: 400 });
      return Response.json({ access_token: 'ya29.test', expires_in: 3599, token_type: 'Bearer' });
    }
    if (String(url).startsWith('https://fcm.googleapis.com/') || String(url).includes('push.apple.com/')) {
      const body = JSON.parse(init.body);
      pushes.calls.push({ url: String(url), headers: init.headers, body });
      if (pushes.offline && String(url).startsWith('https://fcm')) throw new TypeError('network down');
      if (pushes.junk.has(body.message?.token)) {
        return Response.json({ error: { code: 400, message: 'The registration token is not a valid FCM registration token', status: 'INVALID_ARGUMENT', details: [{ '@type': 'type.googleapis.com/google.firebase.fcm.v1.FcmError', errorCode: 'INVALID_ARGUMENT' }] } }, { status: 400 });
      }
      if (!pushes.dead.has(body.message?.token)) return Response.json({ name: 'projects/rushes-516500/messages/1' });
      return Response.json({ error: { code: 404, status: 'NOT_FOUND', details: [{ '@type': 'type.googleapis.com/google.firebase.fcm.v1.FcmError', errorCode: 'UNREGISTERED' }] } }, { status: 404 });
    }
    if (String(url) !== 'https://api.fish.audio/v1/tts') return realFetch(url, init);
    fish.calls.push({ headers: init.headers, body: JSON.parse(init.body) });
    const [status, body, headers] = fish.answers.shift() ?? [200, new Uint8Array([0xff, 0xfb, 1, 2]), {}];
    return new Response(body, { status, headers });
  },
  fake: {
    // Each picture rated 12 (the function holds it to 10), none junk.
    anthropic: async (params) => {
      claude.calls.push(params);
      const n = params.messages[0].content.filter((b) => b.type === 'image').length;
      const items = Array.from({ length: n }, (_, i) => ({ n: i + 1, what: 'a dog on a sofa', interest: 12, junk: false }));
      return { stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ items }) }], usage: { input_tokens: 10, output_tokens: 5 } };
    },
    createClient: (_url, key, o) => {
      const w = worlds.live;
      const who = key === 'service' ? 'service' : o?.global?.headers?.Authorization?.replace(/^Bearer /, '');
      return {
        auth: {
          getUser: async (t) => ({ data: { user: w.ids.has(t) ? { id: t } : null } }),
          admin: { deleteUser: async (id) => { await w.sql('delete from auth.users where id = $1', [id]); return { error: null }; } },
        },
        rpc: async (name, args) => {
          const keys = Object.keys(args);
          try {
            const [row] = await w.q(who, `select to_json(public.${name}(${keys.map((k, i) => `${k} := $${i + 1}`).join(', ')})) as v`, keys.map((k) => args[k]));
            return { data: row.v, error: null };
          } catch (e) { return { data: null, error: { message: e.message } }; }
        },
        from: (table) => from(w, who, table),
      };
    },
    bucket: async (url, init = {}) => {
      const u = new URL(url), key = decodeURIComponent(u.pathname.replace(/^\/media\/?/, ''));
      if (init.method === 'DELETE') {
        const status = objects.delete(key) ? 204 : 404;
        deletes.push([key, status]);
        return new Response(null, { status });
      }
      if (init.method === 'HEAD') {
        return new Response(null, objects.has(key) ? { headers: { 'content-length': String(objects.get(key)) } } : { status: 404 });
      }
      const prefix = u.searchParams.get('prefix');
      return new Response(`<ListBucketResult>${[...objects.keys()].filter((k) => k.startsWith(prefix)).map((k) => `<Key>${k}</Key>`).join('')}</ListBucketResult>`);
    },
  },
});
const serve = async (path) => { await import(path); return served; };
const media = await serve('../functions/media/index.ts');
const account = await serve('../functions/account/index.ts');
const voice = await serve('../functions/voice/index.ts');
const judge = await serve('../functions/judge/index.ts');
const push = await serve('../functions/push/index.ts');
const contest = await serve('../functions/contest/index.ts');
const post = async (fn, route, token, body) => {
  const res = await fn(new Request(`https://edge.test/functions/v1/${route}`, {
    method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {}, body: JSON.stringify(body ?? {}),
  }));
  return { status: res.status, type: res.headers.get('content-type'), headers: res.headers, body: res.headers.get('content-type')?.includes('json') ? await res.json() : new Uint8Array(await res.arrayBuffer()) };
};
/** What a signed URL lets through: its key and the headers it was signed with. */
const signed = (url) => {
  const u = new URL(url);
  return { key: u.pathname.replace(/^\/media\//, ''), headers: JSON.parse(u.searchParams.get('signed')) };
};

test('media: reel-upload signs PUTs of the caller\'s own phone reel at its keys, sizes held, poster optional; reel-stored only once the video is in the bucket; urls skips local reels; reel-delete and account delete clean up keys with no object', async () => {
  const w = worlds.live;
  const e = w.U.e;
  const r = await save(w, 'e');
  assert.deepEqual((await post(media, 'media/urls', e, { reel_ids: [r.id] })).body, {}); // local: on the phone only

  const up = await post(media, 'media/reel-upload', e, { reel_id: r.id, video_bytes: 5_000_000, poster_bytes: 90_000 });
  assert.equal(up.status, 200);
  assert.deepEqual(signed(up.body.video.url), { key: r.video_key, headers: { 'content-length': '5000000', 'content-type': 'video/mp4' } });
  assert.deepEqual(signed(up.body.poster.url), { key: r.poster_key, headers: { 'content-length': '90000', 'content-type': 'image/jpeg' } });
  assert.deepEqual(up.body.video.headers, { 'content-length': '5000000', 'content-type': 'video/mp4' });
  // No poster: the video alone.
  for (const body of [{ reel_id: r.id, video_bytes: 7 }, { reel_id: r.id, video_bytes: 7, poster_bytes: 0 }]) {
    const res = await post(media, 'media/reel-upload', e, body);
    assert.deepEqual([res.status, Object.keys(res.body), signed(res.body.video.url).headers['content-length']], [200, ['video'], '7']);
  }
  for (const [body, status, error] of [
    [{ reel_id: r.id }, 400, 'bad_size'],
    [{ reel_id: r.id, poster_bytes: 1 }, 400, 'bad_size'],
    [{ reel_id: r.id, video_bytes: 1, poster_bytes: -1 }, 400, 'bad_size'],
    [{ reel_id: r.id, video_bytes: 1.5 }, 400, 'bad_size'],
    [{ reel_id: r.id, video_bytes: 104_857_601, poster_bytes: 1 }, 400, 'too_big'],
    [{ reel_id: r.id, video_bytes: 1, poster_bytes: 1_048_577 }, 400, 'too_big'],
    [{ reel_id: 'nope', video_bytes: 1, poster_bytes: 1 }, 404, 'not_found'],
  ]) {
    const res = await post(media, 'media/reel-upload', e, body);
    assert.deepEqual([res.status, res.body.error], [status, error]);
  }
  assert.equal((await post(media, 'media/reel-upload', w.U.a, { reel_id: r.id, video_bytes: 1, poster_bytes: 1 })).status, 404); // not theirs
  const [dell] = await w.sql(`select id from reels where user_id = $1 and way = 'server'`, [w.U.a]);
  assert.equal((await post(media, 'media/reel-upload', w.U.a, { reel_id: dell.id, video_bytes: 1, poster_bytes: 1 })).status, 404); // the Dell's

  // Stored only once the video is really there (the poster may be missing), only the author's, only one the phone made.
  const stored = async (token, reel_id) => { const res = await post(media, 'media/reel-stored', token, { reel_id }); return [res.status, res.body]; };
  objects.set(r.poster_key, 90_000);
  assert.deepEqual(await stored(e, r.id), [409, { error: 'not_uploaded' }]);
  assert.equal((await w.sql('select local from reels where id = $1', [r.id]))[0].local, true);
  objects.set(r.video_key, 5_000_000);
  assert.deepEqual(await stored(w.U.a, r.id), [404, { error: 'not_found' }]); // not theirs
  assert.deepEqual(await stored(w.U.a, dell.id), [404, { error: 'not_found' }]); // the Dell's
  assert.deepEqual(await stored(e, 'nope'), [404, { error: 'not_found' }]);
  assert.equal((await post(media, 'media/reel-stored', null, { reel_id: r.id })).status, 401);
  assert.deepEqual(await stored(e, r.id), [200, { stored: true }]);
  assert.equal((await w.sql('select local from reels where id = $1', [r.id]))[0].local, false);
  const urls = (await post(media, 'media/urls', e, { reel_ids: [r.id] })).body;
  assert.deepEqual([signed(urls[r.id].video).key, signed(urls[r.id].poster).key], [r.video_key, r.poster_key]);

  // Yesterday's, never uploaded: deleting it deletes keys that hold nothing (404), then the row.
  const y = await save(w, 'e', { back: 1 });
  assert.deepEqual((await post(media, 'media/reel-delete', e, { reel_id: y.id })).body, { deleted: true });
  assert.deepEqual(deletes.splice(0).sort(), [[y.poster_key, 404], [y.video_key, 404]]);
  assert.equal((await w.sql('select 1 from reels where id = $1', [y.id])).length, 0);

  // The account, with one uploaded reel and one local one: its objects go, the local keys are nothing to list, then the user.
  await save(w, 'e', { back: 1 });
  assert.deepEqual((await post(account, 'account/delete', e)).body, { deleted: true });
  assert.ok(![...objects.keys()].some((k) => k.includes(e)));
  assert.deepEqual(deletes.splice(0).sort(), [[`photos/${e}.jpg`, 404], [r.poster_key, 204], [r.video_key, 204]].sort());
  assert.equal((await w.sql('select count(*)::int as n from reels where user_id = $1', [e]))[0].n, 0);
  w.ids.delete(e);
});

test('voice: the Dell\'s voice, model and speed for roast, 402 asks the free model, Fish\'s 429 is a 503 with its wait and its other refusals a 502, only the caps answer 429, the text is never logged', async () => {
  const w = worlds.live;
  const f = w.U.f;
  const said = [];
  const log = console.error;
  console.error = (...a) => said.push(a.map(String).join(' '));
  try {
    const text = 'Our little café champion, everybody.';
    assert.equal((await post(voice, 'voice', null, { text, genre: 'roast' })).status, 401);
    assert.equal((await post(voice, 'voice', crypto.randomUUID(), { text, genre: 'roast' })).status, 401);
    for (const [body, error] of [
      [{ text, genre: 'recap' }, 'bad_genre'], [{ text, genre: 'fight' }, 'bad_genre'], [{ text }, 'bad_genre'],
      [{ text: ' ', genre: 'roast' }, 'bad_text'], [{ text: 'x'.repeat(301), genre: 'roast' }, 'bad_text'], [{ text: 5, genre: 'roast' }, 'bad_text'],
    ]) {
      const res = await post(voice, 'voice', f, body);
      assert.deepEqual([res.status, res.body.error], [400, error]);
    }
    assert.equal(fish.calls.length, 0);

    const mp3 = new Uint8Array([0xff, 0xfb, 0x90, 0x64, 7, 7]);
    fish.answers.push([200, mp3, { 'content-type': 'audio/mpeg' }]);
    const ok = await post(voice, 'voice', f, { text, genre: 'roast' });
    assert.deepEqual([ok.status, ok.type, [...ok.body]], [200, 'audio/mpeg', [...mp3]]);
    const roast = JSON.parse(readFileSync(new URL('../../engine/lib/genres/roast.json', import.meta.url), 'utf8')).voice.fish;
    assert.deepEqual(fish.calls.shift(), {
      headers: { authorization: 'Bearer fish-test', 'content-type': 'application/json', model: 's2.1-pro' },
      body: { text, reference_id: roast.id, format: 'mp3', normalize: true, latency: 'normal', prosody: { speed: roast.speed, volume: 0 } },
    });
    const bytes = Buffer.byteLength(text); // the é is two
    assert.equal((await w.sql('select bytes::int from voice_use where user_id = $1', [f]))[0].bytes, bytes);

    fish.answers.push([402, 'no credit', {}], [200, mp3, {}]);
    assert.equal((await post(voice, 'voice', f, { text, genre: 'roast' })).status, 200);
    assert.deepEqual(fish.calls.splice(0).map((c) => c.headers.model), ['s2.1-pro', 's2.1-pro-free']);

    fish.answers.push([429, `slow down: ${text}`, { 'retry-after': '2' }]);
    const busy = await post(voice, 'voice', f, { text, genre: 'roast' });
    assert.deepEqual([busy.status, busy.headers.get('retry-after'), busy.body], [503, '2', { error: 'fish', status: 429 }]); // the phone asks again
    fish.answers.push([401, 'bad key', {}]);
    const key = await post(voice, 'voice', f, { text, genre: 'roast' });
    assert.deepEqual([key.status, key.body], [502, { error: 'fish', status: 401 }]); // our key, not the person's sign-in
    assert.equal((await w.sql('select bytes::int from voice_use where user_id = $1', [f]))[0].bytes, 4 * bytes); // every call is counted

    await w.sql(`update settings set value = $1 where key = 'voice_bytes_per_user'`, [String(5 * bytes - 1)]);
    fish.calls.length = 0;
    const capped = await post(voice, 'voice', f, { text, genre: 'roast' });
    assert.deepEqual([capped.status, capped.body.error, fish.calls.length], [429, 'voice_cap', 0]);
    await w.sql(`update settings set value = '8000' where key = 'voice_bytes_per_user'`);
    assert.ok(said.length >= 2 && said.every((s) => !s.includes('champion')), said.join('\n'));
  } finally {
    console.error = log;
  }
});

test('judge: consent, then the items, then judge_spend: a person\'s calls and everyone\'s per UTC day; a capped call never reaches Anthropic', async () => {
  const w = worlds.live;
  const items = (n = 2, jpeg = 'x'.repeat(100)) => ({ items: Array.from({ length: n }, () => ({ jpeg, kind: 'photo' })) });
  const call = async (token, body = items()) => { const res = await post(judge, 'judge', token, body); return [res.status, res.body.error ?? res.body.items]; };
  assert.equal((await call(null))[0], 401);
  assert.deepEqual(await call(w.U.c), [403, 'no_consent']); // a yes to words only
  for (const body of [{ items: [] }, items(26), items(1, 'x'.repeat(100_001)), { items: [{ jpeg: 'x', kind: 'gif' }] }]) {
    assert.deepEqual(await call(w.U.d, body), [400, 'bad_items']);
  }
  assert.equal((await call(w.U.d, items(1, 'x'.repeat(100_000))))[0], 200); // MAX_JPEG itself passes
  assert.equal((await w.sql('select calls from judge_use where user_id = $1', [w.U.d]))[0].calls, 1); // bad items counted nothing
  await w.sql(`update settings set value = '2' where key = 'judge_calls_per_user'`);
  claude.calls.length = 0;
  assert.deepEqual(await call(w.U.d), [200, [{ interest: 10, junk: false }, { interest: 10, junk: false }]]);
  assert.deepEqual(await call(w.U.d), [429, 'judge_cap']); // d's 2
  assert.equal(claude.calls.length, 1);
  await w.sql(`update settings set value = '3' where key = 'judge_calls_per_day'`);
  assert.equal((await call(w.U.a))[0], 200);
  assert.deepEqual(await call(w.U.b), [429, 'judge_cap']); // everyone's 3
  assert.equal(claude.calls.length, 2);
  await w.sql(`update settings set value = '40' where key = 'judge_calls_per_user'`);
  await w.sql(`update settings set value = '3000' where key = 'judge_calls_per_day'`);
  await w.sql('delete from judge_use');
});

test('account: a failed Apple revoke is logged, never with the token, and the account still goes', async () => {
  const w = worlds.live;
  const said = [];
  const log = console.error;
  console.error = (...a) => said.push(a.map(String).join(' '));
  try {
    for (const [k, answer] of [['g', [500, 'apple is down']], ['h', new Error('network down')]]) {
      const id = crypto.randomUUID();
      await w.sql('insert into auth.users (id) values ($1)', [id]);
      await w.q(id, `select create_profile($1, '2000-01-01', 'America/Los_Angeles')`, [`way.${k}`]);
      await w.sql(`update profile_private set apple_refresh_token = 'rt-secret-token' where id = $1`, [id]);
      w.ids.add(id);
      apple.calls.length = 0;
      apple.answers.push(answer);
      assert.deepEqual((await post(account, 'account/delete', id)).body, { deleted: true }, k);
      assert.deepEqual(apple.calls.map((c) => [c.url, c.form.token, c.form.token_type_hint]),
        [['https://appleid.apple.com/auth/revoke', 'rt-secret-token', 'refresh_token']]);
      assert.equal((await w.sql('select count(*)::int as n from profiles where id = $1', [id]))[0].n, 0);
      w.ids.delete(id);
    }
    assert.ok(said.some((s) => s.includes('500')) && said.some((s) => s.includes('network down')), said.join('\n'));
    assert.ok(said.every((s) => !s.includes('rt-secret-token')), said.join('\n'));
  } finally {
    console.error = log;
  }
});

test('push: a nudge reaches an iPhone through APNs and an Android phone through FCM; a token FCM no longer knows is dropped; one FCM calls junk is dropped too; a key Google refuses, an FCM out of reach, or no FCM secrets, still reaches the iPhone', async () => {
  const w = worlds.live;
  const { a, b } = w.U;
  const ios = 'cd'.repeat(32), android = `fcm-b:${'x'.repeat(140)}`, gone = `fcm-gone:${'y'.repeat(140)}`;
  await w.q(b, 'select save_push_token(token => $1, sandbox => false)', [ios]); // as the released iPhone builds call it
  for (const t of [android, gone]) await w.q(b, `select save_push_token(token => $1, sandbox => false, platform => 'android')`, [t]);
  pushes.dead.add(gone);
  Object.assign(ENV, { APNS_KEY_ID: 'KEY', APNS_P8: 'p8', FCM_CLIENT_EMAIL: 'push@rushes-516500.iam.gserviceaccount.com', FCM_PRIVATE_KEY: 'pk' });
  const said = [];
  const log = console.error;
  console.error = (...x) => said.push(x.map(String).join(' '));
  const nudge = async () => {
    await w.sql('delete from nudges'); // past the gap between nudges
    pushes.calls.length = 0;
    return (await post(push, 'push/nudge', a, { friend: b })).body;
  };
  const to = (start) => pushes.calls.filter((c) => c.url.startsWith(start));
  try {
    // Google refuses the key: logged, the Android phones skipped, the iPhone still reached.
    pushes.refuse = true;
    assert.deepEqual(await nudge(), { sent: 1 });
    assert.deepEqual([to('https://oauth2').length, to('https://fcm').length, to('https://api.push.apple.com').length], [1, 0, 1]);
    assert.ok(said.some((s) => s.includes('no FCM token') && s.includes('400')), said.join('\n'));
    pushes.refuse = false;

    assert.deepEqual(await nudge(), { sent: 2 }); // the iPhone and the live Android token
    assert.deepEqual(to('https://oauth2').map((c) => c.form), [{ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: 'jwt' }]);
    assert.deepEqual(to('https://api.push.apple.com').map((c) => c.url), [`https://api.push.apple.com/3/device/${ios}`]);
    const fcm = to('https://fcm');
    assert.deepEqual(fcm.map((c) => [c.url, c.headers.authorization]), [android, gone].map(() => ['https://fcm.googleapis.com/v1/projects/rushes-516500/messages:send', 'Bearer ya29.test']));
    const name = (await w.sql('select username from profiles where id = $1', [a]))[0].username;
    const { message } = fcm.find((c) => c.body.message.token === android).body;
    assert.deepEqual(message.notification, { title: `${name} nudged you.`, body: 'film a bit of your day. it goes in your reel tonight.' });
    assert.equal(message.android.notification.channel_id, 'default'); // the channel src/lib/notify.ts makes
    assert.deepEqual(JSON.parse(message.data.body), { type: 'nudge' }); // what a tap is routed by (_layout.tsx)
    assert.deepEqual(await w.sql('select token, platform, sandbox from push_tokens where user_id = $1 order by platform', [b]),
      [{ token: android, platform: 'android', sandbox: false }, { token: ios, platform: 'ios', sandbox: false }]);

    // Google's token is kept for the hour: the next push asks for none.
    assert.deepEqual(await nudge(), { sent: 2 });
    assert.equal(to('https://oauth2').length, 0);

    // A string FCM says is no token at all is dropped too; an FCM out of reach still lets the iPhone's push through.
    const junk = `junk:${'z'.repeat(140)}`;
    await w.q(b, `select save_push_token(token => $1, sandbox => false, platform => 'android')`, [junk]);
    pushes.junk.add(junk);
    assert.deepEqual(await nudge(), { sent: 2 });
    assert.equal((await w.sql('select count(*)::int as n from push_tokens where token = $1', [junk]))[0].n, 0);
    pushes.offline = true;
    assert.deepEqual(await nudge(), { sent: 1 });
    assert.ok(said.some((s) => s.includes('push: FCM') && s.includes('network down')), said.join('\n'));
    pushes.offline = false;

    // No FCM secrets: nothing goes to Android phones, the iPhone still gets its push.
    delete ENV.FCM_CLIENT_EMAIL;
    assert.deepEqual(await nudge(), { sent: 1 });
    assert.equal(to('https://fcm').length, 0);
  } finally {
    console.error = log;
    pushes.refuse = false;
    pushes.offline = false;
    pushes.dead.clear();
    pushes.junk.clear();
    for (const k of ['APNS_KEY_ID', 'APNS_P8', 'FCM_CLIENT_EMAIL', 'FCM_PRIVATE_KEY']) delete ENV[k];
    await w.sql('delete from push_tokens where user_id = $1', [b]);
    await w.sql('delete from nudges');
  }
});
