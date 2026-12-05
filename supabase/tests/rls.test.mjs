// The access rules and the job queue, checked against the real migration in an in-process Postgres (PGlite).
// No Supabase project needed: cd supabase/tests && npm install && npm test
// (The package lives here, not in supabase/: a package.json above functions/ makes Deno look for node_modules.)
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { before, test } from 'node:test';

import { PGlite } from '@electric-sql/pglite';
import { citext } from '@electric-sql/pglite/contrib/citext';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';

// Test-only stand-ins for what a Supabase project already has: the API roles, auth.users, auth.uid() read from the
// session. New projects give the API roles no table rights by default, so the migrations must grant them.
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

const db = new PGlite({ extensions: { citext, pg_trgm } });
const U = Object.fromEntries(['a', 'b', 'c', 'd', 'e', 'f'].map((k) => [k, crypto.randomUUID()]));

/** As the owner (setup and peeking). */
const sql = async (text, params = []) => (await db.query(text, params)).rows;
/** As a signed-in user (a uuid) or as 'service', in a transaction that rolls back if it throws. */
const q = (who, text, params = []) =>
  db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [who === 'service' ? '' : who]);
    await tx.exec(`set local role ${who === 'service' ? 'service_role' : 'authenticated'}`);
    return (await tx.query(text, params)).rows;
  });

const befriend = async (x, y) => {
  await q(U[x], 'select request_friend($1)', [U[y]]);
  await q(U[y], 'select respond_friend($1, true)', [U[x]]);
};
/** A finished reel, put straight in by the owner. `ago` days back, so one user can have several. */
const reel = async (who, posted, ago = 0) =>
  (await sql(
    `insert into reels (user_id, day, kind, genre, video_key, poster_key, posted_at)
     values ($1, private.today($1) - $2::int, 'daily', 'recap', 'v', 'p', $3) returning id`,
    [U[who], ago, posted ? new Date() : null],
  ))[0].id;
const items = (n) => Array.from({ length: n }, (_, i) => ({ n: i + 1, ext: 'jpg', kind: 'photo', taken_at: '2026-12-01T10:00:00Z', bytes: 1000 }));
const job = (who, kind = 'daily', list = items(3)) =>
  q(U[who], `select * from create_job(private.today(auth.uid()), $1, 'auto', $2::jsonb)`, [kind, JSON.stringify(list)]);
const consent = (who) => sql('update profile_private set ai_consent_at = now() where id = $1', [U[who]]);
const count = async (who, text, params) => (await q(U[who], text, params)).length;

let bPosted; // b's posted reel, which a, d and e can all read and comment on

before(async () => {
  await db.exec(PRELUDE);
  const dir = new URL('../migrations/', import.meta.url);
  for (const f of readdirSync(dir).sort()) await db.exec(readFileSync(new URL(f, dir), 'utf8'));
  for (const [k, id] of Object.entries(U)) {
    await sql('insert into auth.users (id) values ($1)', [id]);
    await q(id, `select create_profile($1, '2000-01-01', 'America/Los_Angeles')`, [`user.${k}`]);
  }
  // a-b, b-d, b-e and a-e are friends (d is a friend of a friend of a), f has asked a, c knows nobody.
  await befriend('a', 'b');
  await befriend('b', 'd');
  await befriend('b', 'e');
  await befriend('a', 'e');
  await q(U.f, 'select request_friend($1)', [U.a]);
  bPosted = await reel('b', true, 3);
});

test('the daily cap is $7 and an item is estimated at 2 cents (the later tests change them and put them back)', async () => {
  assert.equal((await sql(`select value from settings where key = 'daily_usd_cap'`))[0].value, 7);
  assert.equal((await sql(`select value from settings where key = 'est_usd_per_item'`))[0].value, 0.02);
});

test('a posted reel: a friend can read it, a stranger cannot', async () => {
  assert.equal(await count('a', 'select 1 from reels where id = $1', [bPosted]), 1);
  assert.equal(await count('c', 'select 1 from reels where id = $1', [bPosted]), 0);
  assert.equal(await count('c', 'select 1 from reel_cards where id = $1', [bPosted]), 0); // the view runs as the reader
});

test('an unposted reel: only the author', async () => {
  const id = await reel('b', false, 4);
  assert.equal(await count('b', 'select 1 from reels where id = $1', [id]), 1);
  assert.equal(await count('a', 'select 1 from reels where id = $1', [id]), 0);
});

test('a block hides profiles, reels and comments both ways', async () => {
  const aReel = await reel('a', true);
  const eReel = await reel('e', true);
  await q(U.a, 'insert into comments (reel_id, user_id, text) values ($1, $2, $3)', [bPosted, U.a, 'the ending got me']);
  await q(U.e, 'insert into comments (reel_id, user_id, text) values ($1, $2, $3)', [bPosted, U.e, 'i was there']);
  assert.equal(await count('a', 'select 1 from reels where id = $1', [eReel]), 1); // friends, before the block

  await q(U.a, 'insert into blocks (blocker, blocked) values ($1, $2)', [U.a, U.e]);
  for (const [me, them, theirReel] of [['a', 'e', eReel], ['e', 'a', aReel]]) {
    assert.equal(await count(me, 'select 1 from profiles where id = $1', [U[them]]), 0, `${me} sees ${them}'s profile`);
    assert.equal(await count(me, 'select 1 from profile_cards where id = $1', [U[them]]), 0);
    assert.equal(await count(me, 'select 1 from reels where id = $1', [theirReel]), 0, `${me} sees ${them}'s reel`);
    assert.equal(await count(me, 'select 1 from comments where user_id = $1', [U[them]]), 0, `${me} sees ${them}'s comment`);
  }
  assert.equal(await count('b', 'select 1 from comments where reel_id = $1', [bPosted]), 2); // b still sees both
});

test('friendships cannot be written directly', async () => {
  const [lo, hi] = [U.c, U.d].sort();
  await assert.rejects(
    q(U.c, `insert into friendships (user_a, user_b, requested_by, status) values ($1, $2, $3, 'accepted')`, [lo, hi, U.c]),
    /row-level security/,
  );
  await q(U.f, `update friendships set status = 'accepted' where requested_by = $1`, [U.f]); // matches no row it may write
  assert.equal((await sql('select status from friendships where requested_by = $1', [U.f]))[0].status, 'pending');
});

test('create_job: no_consent, too_many_items, bad_items, user_limit, daily_cap', async () => {
  await assert.rejects(job('c'), /no_consent/);
  await q(U.c, 'update profile_private set ai_consent_at = now() where id = $1', [U.c]); // own row, by the user
  await assert.rejects(job('c', 'daily', items(25)), /too_many_items/); // 24: a day's 12 and the missed days' 12
  await assert.rejects(job('c', 'daily', items(2).map((it) => ({ ...it, ext: 'exe' }))), /bad_items/);
  await assert.rejects(job('c', 'daily', items(2).map((it) => ({ ...it, n: 1 }))), /bad_items/);
  await assert.rejects(job('c', 'daily', items(2).map((it) => ({ ...it, taken_at: 'soon' }))), /bad_items/);
  await assert.rejects(job('c', 'daily', items(1).map((it) => ({ ...it, bytes: 200 * 1024 * 1024 }))), /bad_items/);

  const [j] = await job('c');
  assert.equal(j.status, 'uploading');
  await sql(`update jobs set status = 'done' where id = $1`, [j.id]);
  await assert.rejects(job('c'), /user_limit/);

  await sql(`update settings set value = '0.01' where key = 'daily_usd_cap'`);
  await assert.rejects(job('c', 'first'), /daily_cap/);
  await sql(`update settings set value = '7' where key = 'daily_usd_cap'`);
});

test('create_job: a dev account goes six days back and has no per-day limit, and nobody makes themselves one', async () => {
  const on = (back) => q(U.c, `select * from create_job(private.today(auth.uid()) - $1::int, 'daily', 'auto', $2::jsonb)`, [back, JSON.stringify(items(24))]);
  await assert.rejects(on(2), /bad_day/);
  await assert.rejects(q(U.c, 'update profile_private set dev = true where id = $1', [U.c]), /permission denied/);
  await sql('update profile_private set dev = true where id = $1', [U.c]);
  assert.equal((await on(6))[0].status, 'uploading');
  // No per-day limit for a dev account: a day that already has its reel is made again, as often as wanted.
  await sql(`update jobs set status = 'done' where user_id = $1 and status = 'uploading'`, [U.c]);
  assert.equal((await on(6))[0].status, 'uploading');
  assert.equal((await on(0))[0].status, 'uploading'); // today's is 'done' from the test above: user_limit for anyone else
  await assert.rejects(on(7), /bad_day/);
  await assert.rejects(on(-1), /bad_day/);
  await sql('update profile_private set dev = false where id = $1', [U.c]);
  await sql(`delete from jobs where user_id = $1 and status = 'uploading'`, [U.c]);
});

test('claim_job hands a job out once and takes back a stale one; finish_job keeps posted_at', async () => {
  await consent('a');
  const [j] = await job('a');
  await q(U.a, 'select queue_job($1)', [j.id]);
  await assert.rejects(q(U.a, `select claim_job('me')`), /permission denied/);

  const [first] = await q('service', `select * from claim_job('w1')`);
  assert.equal(first.id, j.id);
  const [second] = await q('service', `select * from claim_job('w2')`);
  assert.equal(second.id, null);

  await sql(`update jobs set claimed_at = now() - interval '11 minutes' where id = $1`, [j.id]);
  const [again] = await q('service', `select * from claim_job('w2')`);
  assert.equal(again.id, j.id);
  assert.equal(again.attempts, 2);
  assert.equal(again.worker, 'w2');

  // a already has a posted reel today, so this lands on it like a remake would: new video, still posted.
  const reel = { genre: 'nature', title: 'a test', seconds: 20, video_key: `reels/${U.a}/x.mp4`, poster_key: `reels/${U.a}/x.jpg` };
  await q('service', `select finish_job($1, true, $2::jsonb, null, 0.12, null)`, [j.id, JSON.stringify(reel)]);
  const [done] = await sql('select status, reel_id, usd from jobs where id = $1', [j.id]);
  assert.equal(done.status, 'done');
  const [r] = await sql('select video_key, posted_at from reels where id = $1', [done.reel_id]);
  assert.equal(r.video_key, reel.video_key);
  assert.ok(r.posted_at);
});

test('finish_job: a failure is queued again once, then failed', async () => {
  await consent('d');
  const [j] = await job('d');
  await q(U.d, 'select queue_job($1)', [j.id]);
  for (const expected of ['queued', 'failed']) {
    const [claimed] = await q('service', `select * from claim_job('w1')`);
    assert.equal(claimed.id, j.id);
    await q('service', `select finish_job($1, false, null, 'render failed', 0.05, null)`, [j.id]);
    assert.equal((await sql('select status from jobs where id = $1', [j.id]))[0].status, expected);
  }
  assert.equal((await q('service', `select * from claim_job('w1')`))[0].id, null);
});

test('suggest_friends: friend of a friend first, never blocked or pending', async () => {
  const ids = (await q(U.a, 'select * from suggest_friends()')).map((r) => r.id);
  assert.equal(ids[0], U.d); // via b
  assert.ok(ids.includes(U.c)); // a stranger fills in after
  for (const k of ['a', 'b', 'e', 'f']) assert.ok(!ids.includes(U[k]), `${k} suggested`);
});

test('search_users: matches anywhere or with a typo, and people you likely know come first', async () => {
  const found = async (who, text) => (await q(U[who], 'select username, relation, mutuals from search_users($1)', [text]));
  // Same fit for all: the friend, then the one asking, then a friend of a friend, then a stranger. e is blocked.
  assert.deepEqual(
    (await found('a', 'user.')).map((r) => [r.username, r.mutuals]),
    [['user.b', 0], ['user.f', 0], ['user.d', 1], ['user.c', 0]],
  );
  assert.equal((await found('a', '@User.C'))[0].username, 'user.c'); // "@" and capitals are ignored; the exact name beats a friend's near one
  assert.deepEqual((await found('a', 'er.c')).map((r) => r.username), ['user.c']); // in the middle
  assert.ok((await found('a', 'usr.d')).some((r) => r.username === 'user.d')); // a typo
  assert.deepEqual(await found('a', 'zzzz'), []);
  assert.deepEqual(await found('a', '  '), []);
});

test('the word filter refuses a listed word, whole words only', async () => {
  const [{ word }] = await sql('select word from private.blocked_words order by word limit 1');
  const say = (text) => q(U.a, 'insert into comments (reel_id, user_id, text) values ($1, $2, $3)', [bPosted, U.a, text]);
  await assert.rejects(say(`ok ${word.toUpperCase()}`), /blocked_word/);
  await say('spicy noodles at 1 am'); // "spic" is listed; "spicy" is not
});

test('the other RPCs and views run, and an author can post but not repoint a reel', async () => {
  assert.equal((await q(U.c, `select username_available('User.A') as ok`))[0].ok, false);
  assert.equal((await q(U.c, `select username_available('free.name') as ok`))[0].ok, true);
  const rel = Object.fromEntries((await q(U.a, `select username, relation from search_users('user.')`)).map((r) => [r.username, r.relation]));
  assert.deepEqual(rel, { 'user.b': 'friend', 'user.c': 'none', 'user.d': 'none', 'user.f': 'incoming' });
  assert.equal((await q(U.f, `select relation from search_users('user.a')`))[0].relation, 'requested');
  assert.deepEqual((await q(U.a, 'select id from incoming_requests()')).map((r) => r.id), [U.f]);
  assert.equal((await q(U.a, 'select my_streak() as n'))[0].n, 1); // the reel finish_job made today
  await q(U.d, 'insert into likes (reel_id, user_id) values ($1, $2)', [bPosted, U.d]);
  const [card] = await q(U.d, 'select like_count, liked_by_me, comment_count from reel_cards where id = $1', [bPosted]);
  assert.deepEqual(card, { like_count: 1, liked_by_me: true, comment_count: 3 });
  await q(U.d, 'select report(reel_id => $1, reason => $2)', [bPosted, 'spam']);
  await assert.rejects(q(U.d, 'select report()'), /bad_report/);

  const mine = await reel('d', false, 1);
  await q(U.d, 'update reels set posted_at = now() where id = $1', [mine]);
  assert.ok((await sql('select posted_at from reels where id = $1', [mine]))[0].posted_at);
  await assert.rejects(q(U.d, `update reels set video_key = 'reels/someone-else/x.mp4' where id = $1`, [mine]), /permission denied/);
});

test('create_profile refuses under 13 and stores nothing', async () => {
  const kid = crypto.randomUUID();
  await sql('insert into auth.users (id) values ($1)', [kid]);
  await assert.rejects(q(kid, `select create_profile('kid.one', (current_date - interval '12 years')::date, 'UTC')`), /under_13/);
  assert.equal((await sql('select 1 from profiles where id = $1', [kid])).length, 0);
  assert.equal((await sql('select 1 from profile_private where id = $1', [kid])).length, 0);
});

test('create_job: an upload in progress counts toward the daily cap; retrying an abandoned upload still fits', async () => {
  // create or replace in the later migration kept the first one's execute grants.
  for (const fn of ['public.create_job(date,text,text,jsonb)', 'public.create_profile(text,date,text)']) {
    const [g] = await sql(`select has_function_privilege('anon', $1, 'execute') as anon,
                                  has_function_privilege('authenticated', $1, 'execute') as signed_in`, [fn]);
    assert.deepEqual(g, { anon: false, signed_in: true }, fn);
  }
  await consent('e');
  await consent('f');
  const limits = (perItem, story, cap) => db.exec(`
    update settings set value = '${perItem}' where key = 'est_usd_per_item';
    update settings set value = '${story}' where key = 'est_usd_story';
    update settings set value = '${cap}' where key = 'daily_usd_cap';`);
  await limits(100, 0, 350); // room for one 3-item job (300) on top of the cents earlier tests spent
  const [first] = await job('e');
  await assert.rejects(job('f'), /daily_cap/); // e's upload is not queued yet but holds its 300
  const [retry] = await job('e'); // the app quit mid-upload: e's own unfinished one is canceled before the sum
  assert.equal(retry.status, 'uploading');
  assert.equal((await sql('select status from jobs where id = $1', [first.id]))[0].status, 'canceled');
  await limits(0.02, 0.06, 7);
});

test('create_profile refuses a listed word anywhere inside a username', async () => {
  const id = crypto.randomUUID();
  await sql('insert into auth.users (id) values ($1)', [id]);
  const [{ word }] = await sql('select word from private.blocked_words order by word limit 1');
  await assert.rejects(q(id, `select create_profile($1, '2000-01-01', 'UTC')`, [`X${word.toUpperCase()}99`]), /blocked_word/);
});

test('a user writes only the profile_private columns the app writes, and never their profiles row', async () => {
  await assert.rejects(q(U.c, `update profiles set username = 'admin' where id = $1`, [U.c]), /permission denied/);
  for (const set of [`birthday = '2020-01-01'`, `tz = 'UTC'`, `apple_refresh_token = 'x'`]) {
    await assert.rejects(q(U.c, `update profile_private set ${set} where id = $1`, [U.c]), /permission denied/, set);
  }
  // Every column setMe in mobile/src/data/store.tsx sends.
  await q(U.c, `update profile_private set style = 'recap', liked_styles = '{recap}', terms_at = now(), ai_consent_at = now()
                where id = $1`, [U.c]);
  assert.equal((await sql('select style from profile_private where id = $1', [U.c]))[0].style, 'recap');
});

test('job_phone_report: the owner writes it in any status, up to 32 kB; nobody else reads or writes it', async () => {
  for (const fn of ['public.job_phone_report(uuid,jsonb)', 'public.job_position(uuid)']) {
    const [g] = await sql(`select has_function_privilege('anon', $1, 'execute') as anon,
                                  has_function_privilege('authenticated', $1, 'execute') as signed_in`, [fn]);
    assert.deepEqual(g, { anon: false, signed_in: true }, fn);
  }
  const [{ id }] = await sql(`select id from jobs where user_id = $1 and status = 'done'`, [U.a]); // the claim test's job
  const send = (who, report) => q(U[who], 'select job_phone_report($1, $2::jsonb)', [id, JSON.stringify(report)]);
  const report = {
    v: 1, app: '1.0 (7)', total_ms: 4200, error: null,
    items: [{ kind: 'video', ext: 'mov', seconds: 61.5, w: 3840, h: 2160, bytes_in: 400e6, outcome: 'big', why: 'over_150mb', export: null, upload_ms: null }],
  };
  await send('a', report);
  assert.deepEqual((await q(U.a, 'select phone from jobs where id = $1', [id]))[0].phone, report);

  await assert.rejects(send('c', report), /not_found/);
  assert.equal(await count('c', 'select phone from jobs where id = $1', [id]), 0);
  // {"pad": "..."} prints as 11 characters around the pad: 32757 x's is exactly 32 kB.
  for (const bad of [[report], 'text', null, { pad: 'x'.repeat(32758) }]) await assert.rejects(send('a', bad), /bad_report/);
  await assert.rejects(q(U.a, 'select job_phone_report($1, null)', [id]), /bad_report/);
  await send('a', { pad: 'x'.repeat(32757) });

  // jobs has no write policy: a direct update matches no row the app may write.
  await q(U.a, `update jobs set phone = '{"v": 0}' where id = $1`, [id]);
  assert.equal((await sql('select phone from jobs where id = $1', [id]))[0].phone.pad.length, 32757);
});

test('job_position follows claim_job; two claims never take the same job; finish_job keeps the report as sent', async () => {
  // The earlier tests leave nothing queued.
  const queued = [];
  for (const [who, kind] of [['f', 'daily'], ['d', 'daily'], ['f', 'first']]) {
    const [j] = await job(who, kind);
    await q(U[who], 'select queue_job($1)', [j.id]);
    queued.push([who, j.id]);
  }
  // PGlite's clock ticks in whole milliseconds, so quick jobs can share a created_at anyway. Give all three the same
  // one: the id tie-break then decides, and job_position must count it the way claim_job hands out. Uuids sort as text.
  await sql('update jobs set created_at = now() where id = any($1::uuid[])', [queued.map(([, id]) => id)]);
  queued.sort((x, y) => (x[1] < y[1] ? -1 : 1));
  const pos = async ([who, id]) => (await q(U[who], 'select job_position($1) as n', [id]))[0].n;
  assert.deepEqual([await pos(queued[0]), await pos(queued[1]), await pos(queued[2])], [0, 1, 2]);
  await assert.rejects(pos(['c', queued[0][1]]), /not_found/);
  const [{ id: uploading }] = await sql(`select id from jobs where user_id = $1 and status = 'uploading'`, [U.e]);
  assert.equal(await pos(['e', uploading]), 0);

  // ponytail: PGlite has one connection, so these two run one after the other; the skip locked in claim_job is what
  // keeps real simultaneous claims apart.
  const claim = async (w) => (await q('service', `select * from claim_job($1)`, [w]))[0].id;
  assert.deepEqual(await Promise.all([claim('w1'), claim('w2')]), [queued[0][1], queued[1][1]]);
  assert.deepEqual([await pos(queued[0]), await pos(queued[2])], [0, 0]); // running, and next

  // A stale second try is failed, not handed out again; the next queued job goes instead.
  await sql(`update jobs set attempts = 2, claimed_at = now() - interval '11 minutes' where id = $1`, [queued[0][1]]);
  assert.equal(await claim('w1'), queued[2][1]);
  assert.deepEqual(await sql('select status, error from jobs where id = $1', [queued[0][1]]), [{ status: 'failed', error: 'timed out' }]);

  const report = {
    items: [{ n: 1, kind: 'video', ext: 'mov', codec: 'hevc', w: 3840, h: 2160, fps: 60, seconds: 61.5, bytes: 140e6, hdr: true, audio: true, used: false, why: 'too long' }],
    stages: { download_ms: 900, render_ms: 30000, upload_ms: 400 },
    something_new: [1],
  };
  await q('service', `select finish_job($1, false, null, 'render failed', 0.05, $2::jsonb)`, [queued[1][1], JSON.stringify(report)]);
  assert.deepEqual((await sql('select report from jobs where id = $1', [queued[1][1]]))[0].report, report);
});

test('open_job, sign_item, seal_job: one item at a time, held to its kind, its ceiling, the job and its owner', async () => {
  for (const fn of ['public.open_job(date,text,text,jsonb)', 'public.sign_item(uuid,integer,text,bigint)', 'public.seal_job(uuid)']) {
    const [g] = await sql(`select has_function_privilege('anon', $1, 'execute') as anon,
                                  has_function_privilege('authenticated', $1, 'execute') as signed_in`, [fn]);
    assert.deepEqual(g, { anon: false, signed_in: true }, fn);
  }
  const me = crypto.randomUUID();
  await sql('insert into auth.users (id) values ($1)', [me]);
  await q(me, `select create_profile('pipe.one', '2000-01-01', 'UTC')`);
  const CEIL = 150 * 1024 * 1024;
  // Eleven declared items at the 150 MB ceiling: 1 and 11 photos, the rest clips.
  const plan = Array.from({ length: 11 }, (_, i) => {
    const photo = i === 0 || i === 10;
    return { n: i + 1, ext: photo ? 'jpg' : 'mov', kind: photo ? 'photo' : 'video', taken_at: '2026-12-05T10:00:00Z', bytes: CEIL };
  });
  const open = (list = plan, kind = 'daily') => q(me, `select * from open_job(private.today(auth.uid()), $1, 'auto', $2::jsonb)`, [kind, JSON.stringify(list)]);
  await assert.rejects(open(), /no_consent/); // create_job's own checks hold
  await sql('update profile_private set ai_consent_at = now() where id = $1', [me]);
  await assert.rejects(open(plan.map((it) => ({ ...it, bytes: CEIL + 1 }))), /bad_items/); // a ceiling over 150 MB

  // A job create_job made is never signed item by item; open_job then replaces it like any unfinished upload.
  const [plain] = await q(me, `select * from create_job(private.today(auth.uid()), 'daily', 'auto', $1::jsonb)`, [JSON.stringify(items(2))]);
  await assert.rejects(q(me, 'select sign_item($1, 1, $2, 10)', [plain.id, 'jpg']), /not_open/);
  await assert.rejects(q(me, 'select seal_job($1)', [plain.id]), /not_open/);
  const [j] = await open();
  assert.equal((await sql('select status from jobs where id = $1', [plain.id]))[0].status, 'canceled');
  assert.equal(j.status, 'uploading');
  assert.deepEqual(j.signed, []);

  const sign = (n, ext, bytes, who = me) => q(who, 'select sign_item($1, $2, $3, $4)', [j.id, n, ext, bytes]);
  await assert.rejects(sign(2, 'mov', 1000, U.b), /not_uploading/); // someone else's job
  await assert.rejects(sign(12, 'mov', 1000), /bad_item/); // not declared
  await assert.rejects(sign(2, 'jpg', 1000), /bad_item/); // a photo's extension for a clip
  await assert.rejects(sign(1, 'mov', 1000), /bad_item/);
  await assert.rejects(sign(2, 'exe', 1000), /bad_item/);
  await assert.rejects(sign(2, 'mov', 0), /bad_item/);
  await assert.rejects(sign(2, 'mov', CEIL + 1), /too_big/); // over its declared ceiling

  await sign(1, 'heic', 2_000_000); // a photo comes back in its own format: the guessed ext is replaced
  await sign(1, 'heic', 2_000_000); // its link ran out: the same file is signed again
  await assert.rejects(sign(1, 'heic', 2_000_001), /signed/); // never bigger
  await assert.rejects(sign(1, 'jpg', 2_000_000), /signed/);
  // The job's 1.5 GB: nine clips at the ceiling bring it to about 1.42 GB, so the last photo fits only smaller.
  for (let n = 2; n <= 10; n++) await sign(n, 'mov', CEIL);
  await assert.rejects(sign(11, 'jpg', CEIL), /job_too_big/);
  await sign(11, 'jpg', 1_500_000_000 - 2_000_000 - 9 * CEIL);
  const [row] = await sql('select items, signed from jobs where id = $1', [j.id]);
  assert.deepEqual(row.signed, plan.map((it) => it.n));
  assert.deepEqual([row.items[0].n, row.items[0].ext, row.items[0].kind, row.items[0].bytes], [1, 'heic', 'photo', 2_000_000]);

  // Sealed with what was signed: an ordinary queued job whose items are the files as uploaded.
  const [again] = await open(plan.slice(0, 3)); // cancels the one above, the same day's unfinished upload
  assert.equal((await sql('select status from jobs where id = $1', [j.id]))[0].status, 'canceled');
  await assert.rejects(sign(1, 'heic', 1000), /not_uploading/);
  await q(me, 'select sign_item($1, 3, $2, 5000)', [again.id, 'mp4']);
  await q(me, 'select sign_item($1, 1, $2, 700)', [again.id, 'jpg']);
  await assert.rejects(q(U.b, 'select seal_job($1)', [again.id]), /not_uploading/);
  assert.equal((await q(me, 'select seal_job($1) as s', [again.id]))[0].s, 'queued');
  const [sealed] = await sql('select status, items from jobs where id = $1', [again.id]);
  assert.equal(sealed.status, 'queued');
  assert.deepEqual(sealed.items.map((it) => [it.n, it.ext, it.bytes]), [[1, 'jpg', 700], [3, 'mp4', 5000]]);
  await assert.rejects(q(me, 'select seal_job($1)', [again.id]), /not_uploading/);
  await assert.rejects(q(me, 'select sign_item($1, 2, $2, 10)', [again.id, 'mov']), /not_uploading/);
  await sql(`update jobs set status = 'done' where id = $1`, [again.id]); // out of the queue's way

  // Nothing got ready: sealing cancels it, so it holds no estimate against the daily cap.
  await sql(`insert into reels (user_id, day, kind, genre, video_key, poster_key) values ($1, private.today($1), 'daily', 'recap', 'v', 'p')`, [me]);
  const [empty] = await open(plan.slice(0, 2), 'remake');
  assert.equal((await q(me, 'select seal_job($1) as s', [empty.id]))[0].s, 'canceled');
  assert.equal((await sql('select status from jobs where id = $1', [empty.id]))[0].status, 'canceled');
});
