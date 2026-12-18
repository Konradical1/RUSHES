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

test('suggest_friends: friends of friends first, then others (20261210000700_suggest_others.sql); never yourself, a friend, blocked or pending', async () => {
  const ids = (await q(U.a, 'select * from suggest_friends()')).map((r) => r.id);
  assert.equal(ids[0], U.d); // via b
  assert.ok(ids.includes(U.c), 'c, a stranger, fills the list');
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
  const [{ word }] = await sql('select word from private.blocked_words where anywhere order by word limit 1');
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
  // An upload holds its estimate for 15 minutes only (20261210003000_launch_hardening.sql): then f's fits.
  await sql(`update jobs set created_at = greatest(now() - interval '14 minutes', date_trunc('day', now(), 'UTC')) where id = $1`, [retry.id]);
  await assert.rejects(job('f'), /daily_cap/);
  await sql(`update jobs set created_at = now() - interval '16 minutes' where id = $1`, [retry.id]);
  const [late] = await job('f');
  await sql(`update jobs set created_at = now() where id = $1`, [retry.id]);
  await sql(`delete from jobs where id = $1`, [late.id]);
  await limits(0.02, 0.06, 7);
});

test('create_profile refuses an `anywhere` word inside a username, and a whole-word one between dots', async () => {
  const id = crypto.randomUUID();
  await sql('insert into auth.users (id) values ($1)', [id]);
  const [{ word }] = await sql('select word from private.blocked_words where anywhere order by word limit 1');
  await assert.rejects(q(id, `select create_profile($1, '2000-01-01', 'UTC')`, [`X${word.toUpperCase()}99`]), /blocked_word/);
  await assert.rejects(q(id, `select create_profile('a.cock.b', '2000-01-01', 'UTC')`), /blocked_word/);
  await q(id, `select create_profile('peacock99', '2000-01-01', 'UTC')`); // innocent inside another word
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

// The day inbox (20261205000001_inbox.sql). These tests run in order and share one person.
const ib = {};
const hex = (c) => c.repeat(32);
const setting = (key, value) => sql('update settings set value = $2::jsonb where key = $1', [key, JSON.stringify(value)]);
const spent = async () => Number((await sql('select private.spent_today() as s'))[0].s);
const inboxSign = (k, kind = 'video', ext = 'mov', bytes = 1000, at = new Date().toISOString(), who = ib.me) =>
  q(who, 'select * from inbox_sign($1, $2, $3, $4, $5)', [k, kind, ext, bytes, at]).then((r) => r[0]);
const bind = (id, k, kind = 'photo', ext = 'heic', at = new Date().toISOString(), who = ib.me) =>
  q(who, 'select * from inbox_bind($1, $2, $3, $4, $5)', [id, k, kind, ext, at]).then((r) => r[0]);
const mark = (id, status, bytes = null, usd = null) =>
  q('service', 'select inbox_mark($1, $2, $3, $4) as s', [id, status, bytes, usd]).then((r) => r[0].s);
const daysAgo = (d) => new Date(Date.now() - d * 864e5).toISOString();

test('inbox: off as shipped; then held to both yeses, kind, size, day, the day\'s count and the cap; nobody touches another\'s rows', async () => {
  const app = ['public.inbox_sign(text,text,text,bigint,timestamp with time zone)', 'public.inbox_slots()',
    'public.inbox_bind(uuid,text,text,text,timestamp with time zone)', 'public.inbox_drop(uuid[])', 'public.inbox_note_now()',
    'public.use_inbox(uuid,jsonb)'];
  const worker = ['public.inbox_todo(integer)', 'public.inbox_mark(uuid,text,bigint,numeric)', 'public.inbox_trash(integer)',
    'public.inbox_gone(uuid[])'];
  for (const fn of [...app, ...worker]) {
    const [g] = await sql(`select has_function_privilege('anon', $1, 'execute') as anon,
                                  has_function_privilege('authenticated', $1, 'execute') as app,
                                  has_function_privilege('service_role', $1, 'execute') as worker`, [fn]);
    assert.deepEqual(g, { anon: false, app: app.includes(fn), worker: worker.includes(fn) }, fn);
  }
  // With nothing in the inbox the cap's sum is the one create_job had inline.
  const [{ old }] = await sql(`select coalesce(sum(coalesce(usd, 0) + case when status in ('uploading', 'queued', 'running')
      then jsonb_array_length(items) * 0.02 + 0.06 else 0 end), 0) as old from jobs
      where status in ('uploading', 'queued', 'running', 'done', 'failed') and created_at >= date_trunc('day', now(), 'UTC')`);
  assert.equal(await spent(), Number(old));

  ib.me = crypto.randomUUID();
  await sql('insert into auth.users (id) values ($1)', [ib.me]);
  await q(ib.me, `select create_profile('inbox.one', '2000-01-01', 'America/Los_Angeles')`);
  await sql('update profile_private set ai_consent_at = now() where id = $1', [ib.me]);

  // Shipped with inbox_per_day 0: every app call refuses, so a job can never point at the inbox.
  assert.equal((await sql(`select value from settings where key = 'inbox_per_day'`))[0].value, 0);
  for (const call of ['select inbox_slots()', 'select inbox_note_now()', `select use_inbox(gen_random_uuid(), '[]')`]) {
    await assert.rejects(q(ib.me, call), /inbox_off/, call);
  }
  await assert.rejects(inboxSign(hex('a')), /inbox_off/);
  await assert.rejects(bind(crypto.randomUUID(), hex('a')), /inbox_off/);

  await setting('inbox_per_day', 3);
  await assert.rejects(inboxSign(hex('a')), /no_prepare/);
  await q(ib.me, 'update profile_private set prepare_at = now() where id = auth.uid()'); // the app's own column grant
  await assert.rejects(inboxSign(hex('a'), 'photo', 'mov'), /bad_item/); // a clip's extension on a photo
  await assert.rejects(inboxSign(hex('a'), 'gif', 'gif'), /bad_item/);
  await assert.rejects(inboxSign('not-a-key'), /bad_item/);
  await assert.rejects(inboxSign(hex('a'), 'video', 'mov', 0), /bad_item/);
  await assert.rejects(inboxSign(hex('a'), 'video', 'mov', 150 * 1024 * 1024 + 1), /too_big/);
  await assert.rejects(inboxSign(hex('a'), 'video', 'mov', 1000, daysAgo(2)), /bad_day/);
  await assert.rejects(inboxSign(hex('a'), 'video', 'mov', 1000, daysAgo(-2)), /bad_day/);

  const spent0 = await spent();
  const at = new Date().toISOString();
  ib.a = await inboxSign(hex('a'), 'video', 'mov', 1000, at);
  assert.equal(ib.a.status, 'signed');
  assert.equal((await inboxSign(hex('a'), 'video', 'mov', 1000, at)).id, ib.a.id); // its link ran out: the same row
  ib.a = await inboxSign(hex('a'), 'video', 'mp4', 2000, at); // exported again, another size
  assert.deepEqual([ib.a.ext, Number(ib.a.bytes)], ['mp4', 2000]);
  await assert.rejects(inboxSign(hex('a'), 'photo', 'jpg', 1000, at), /signed/); // never another item
  ib.b = await inboxSign(hex('b'), 'photo', 'heic', 500);
  ib.c = await inboxSign(hex('c'));
  await assert.rejects(inboxSign(hex('d')), /inbox_full/); // 3 a day
  await setting('inbox_per_day', 24);
  await setting('daily_usd_cap', 0.01);
  await assert.rejects(inboxSign(hex('d')), /daily_cap/);
  await setting('daily_usd_cap', 7);
  assert.equal(+(await spent() - spent0).toFixed(4), 0.06); // three items at est_usd_per_item till their notes are written

  // Others see none of it, and nobody writes the table but through the functions.
  await sql('update profile_private set ai_consent_at = now(), prepare_at = now() where id = $1', [U.b]);
  assert.equal(await count('b', 'select 1 from inbox'), 0);
  assert.equal((await q(ib.me, 'select 1 from inbox')).length, 3);
  for (const write of [`insert into inbox (user_id, until) values (auth.uid(), now())`, `update inbox set status = 'noted'`, 'delete from inbox']) {
    await assert.rejects(q(ib.me, write), /permission denied/, write);
  }
  assert.equal((await q(U.b, 'select inbox_drop($1) as n', [[ib.a.id]]))[0].n, 0);
  assert.equal((await q(U.b, 'select inbox_drop(null) as n'))[0].n, 0);
  assert.equal((await sql('select status from inbox where id = $1', [ib.a.id]))[0].status, 'signed');
});

test('inbox slots: blind 7-day rows up to inbox_slots, each bound to an item later or left to run out', async () => {
  ib.slots = await q(ib.me, 'select * from inbox_slots()');
  assert.equal(ib.slots.length, 40);
  assert.ok(ib.slots.every((s) => s.kind === null && s.status === 'signed' && Math.abs(new Date(s.until) - Date.now() - 7 * 864e5) < 60e3));
  assert.equal((await q(ib.me, 'select * from inbox_slots()')).length, 0); // full

  const [s1, s2] = ib.slots;
  await assert.rejects(bind(s1.id, hex('e'), 'photo', 'mov'), /bad_item/);
  await assert.rejects(bind(s1.id, hex('e'), 'photo', 'heic', daysAgo(2)), /bad_day/);
  await assert.rejects(bind(s1.id, hex('e'), 'photo', 'heic', undefined, U.b), /not_found/); // someone else's slot
  ib.e = await bind(s1.id, hex('e'));
  assert.deepEqual([ib.e.id, ib.e.kind, ib.e.status, ib.e.bytes], [s1.id, 'photo', 'signed', null]);
  assert.equal((await bind(s1.id, hex('e'))).id, s1.id); // again: its reply was lost
  await assert.rejects(bind(s1.id, hex('f')), /signed/); // a slot holds one item
  await assert.rejects(bind(s2.id, hex('a')), /signed/); // a came from the app and is in the inbox already
  await setting('inbox_per_day', 4); // bound, it counts toward its day: a, b, c and e
  await assert.rejects(bind(s2.id, hex('f')), /inbox_full/);
  await setting('inbox_per_day', 24);
  ib.f = await bind(s2.id, hex('f'), 'video', 'mov');
  assert.equal((await q(ib.me, 'select * from inbox_slots()')).length, 2); // the two bound ones are slots no longer
});

test('inbox: the worker checks items in and notes them; at the tap a job points at the ones the server holds; then they go', async () => {
  const { me, a, b, c, e, f } = ib;
  await assert.rejects(q(me, 'select * from inbox_todo()'), /permission denied/);
  const todo = await q('service', 'select * from inbox_todo()');
  assert.deepEqual(todo.map((t) => t.id).sort(), [a.id, b.id, c.id, e.id, f.id].sort()); // bound ones only, no blank slot
  assert.ok(todo.every((t) => t.key === `raw/${me}/inbox/${t.id}` && t.status === 'signed' && t.wanted_at === null));

  const CEIL = 150 * 1024 * 1024;
  assert.equal(await mark(a.id, 'stored', 2000), 'stored');
  assert.equal(await mark(b.id, 'stored', 499), 'failed'); // not the size signed
  assert.equal(await mark(e.id, 'stored', CEIL), 'stored'); // a slot's size is what R2 holds
  assert.equal(await mark(f.id, 'stored', CEIL + 1), 'failed'); // a blind link takes any size: over 150 MB is never used
  await assert.rejects(mark(a.id, 'gone'), /bad_status/);
  const before = await spent();
  assert.equal(await mark(a.id, 'noted', null, 0.03), 'noted');
  assert.equal(await mark(a.id, 'stored', 2000), 'noted'); // a step that does not follow moves nothing
  assert.equal(+(await spent() - before).toFixed(4), 0.01); // the 2 cent estimate gives way to the 3 cents it cost

  assert.equal((await q(me, 'select inbox_note_now() as n'))[0].n, 2); // c to come, e to note
  assert.ok((await q('service', 'select * from inbox_todo()')).every((t) => t.wanted_at !== null));
  await q(me, 'update profile_private set prepare_at = null where id = auth.uid()');
  assert.deepEqual(await q('service', 'select * from inbox_todo()'), []); // the yes taken back: nothing more is done
  await q(me, 'update profile_private set prepare_at = now() where id = auth.uid()');

  // The tap: 1 and 2 point at a and e, which the server holds. b failed, c never came, a is no photo, n 13 is not
  // declared and the last ref names nothing; those upload as before.
  const now = new Date().toISOString();
  const plan = Array.from({ length: 12 }, (_, i) => {
    const photo = [2, 3, 5].includes(i + 1);
    return { n: i + 1, ext: photo ? 'jpg' : 'mov', kind: photo ? 'photo' : 'video', taken_at: now, bytes: CEIL };
  });
  const [j] = await q(me, `select * from open_job(private.today(auth.uid()), 'daily', 'auto', $1::jsonb)`, [JSON.stringify(plan)]);
  const use = (refs, who = me, id = j.id) => q(who, 'select use_inbox($1, $2::jsonb) as d', [id, JSON.stringify(refs)]).then((r) => r[0].d);
  await assert.rejects(use([], U.b), /not_uploading/); // someone else's job
  const refs = [{ n: 1, inbox: a.id }, { n: 2, inbox: e.id }, { n: 3, inbox: b.id }, { n: 4, inbox: c.id }, { n: 5, inbox: a.id },
    { n: 13, inbox: a.id }, { n: 6, inbox: crypto.randomUUID() }];
  assert.deepEqual(await use(refs), [1, 2]);
  assert.deepEqual(await use([{ n: 1, inbox: a.id }]), [1]); // again: its reply was lost
  const [theirs] = await q(U.b, `select * from open_job(private.today(auth.uid()), 'daily', 'auto', $1::jsonb)`, [JSON.stringify(plan.slice(0, 1))]);
  assert.deepEqual(await use([{ n: 1, inbox: a.id }], U.b, theirs.id), []); // not theirs
  await sql(`update jobs set status = 'canceled' where id = $1`, [theirs.id]);
  const [row] = await sql('select items, signed from jobs where id = $1', [j.id]);
  assert.deepEqual(row.signed, [1, 2]);
  assert.deepEqual(row.items[0], { n: 1, kind: 'video', ext: 'mp4', bytes: 2000, taken_at: row.items[0].taken_at, inbox: a.id });
  assert.equal(new Date(row.items[0].taken_at).getTime(), new Date(a.taken_at).getTime()); // the inbox row's time, which its notes are filed by
  assert.deepEqual([row.items[1].inbox, row.items[1].ext, row.items[1].bytes], [e.id, 'heic', CEIL]);
  assert.equal(row.items[2].inbox, undefined);

  // sign_item's 1.5 GB counts the inbox items: 2000 bytes and 150 MB in, eight clips at the ceiling fit, a ninth does not.
  for (const n of [4, 6, 7, 8, 9, 10, 11, 12]) await q(me, 'select sign_item($1, $2, $3, $4)', [j.id, n, 'mov', CEIL]);
  await assert.rejects(q(me, 'select sign_item($1, 3, $2, $3)', [j.id, 'jpg', CEIL]), /job_too_big/);
  assert.equal((await q(me, 'select seal_job($1) as s', [j.id]))[0].s, 'queued');
  const [sealed] = await sql('select items from jobs where id = $1', [j.id]);
  assert.deepEqual(sealed.items.map((it) => [it.n, it.inbox ?? null]),
    [[1, a.id], [2, e.id], [4, null], [6, null], [7, null], [8, null], [9, null], [10, null], [11, null], [12, null]]);

  // The kill switch: back at 0, the worker's list is empty too, so nothing more is spent.
  await setting('inbox_per_day', 0);
  assert.deepEqual(await q('service', 'select * from inbox_todo()'), []);
  await setting('inbox_per_day', 24);

  // A signed item whose link ran out over an hour ago never came: failed, and uploaded at the tap as usual.
  const g = await inboxSign(hex('9'));
  await sql(`update inbox set until = now() - interval '61 minutes' where id = $1`, [g.id]);
  assert.ok(!(await q('service', 'select id from inbox_todo()')).some((t) => t.id === g.id));
  assert.equal((await sql('select status from inbox where id = $1', [g.id]))[0].status, 'failed');

  // What goes: dropped items, items past the end of their day plus 3 hours, slots never bound whose link ran out. e is
  // dropped but the queued job still reads it, so it stays.
  assert.equal((await q(me, 'select inbox_drop($1) as n', [[e.id, b.id]]))[0].n, 2);
  await sql('update inbox set day = day - 2 where id = $1', [c.id]);
  await sql(`update inbox set until = now() - interval '1 minute' where id = $1`, [ib.slots[5].id]);
  const trash = await q('service', 'select * from inbox_trash()');
  assert.deepEqual(trash.map((t) => t.id).sort(), [b.id, c.id, ib.slots[5].id].sort());
  assert.ok(trash.every((t) => t.key === `raw/${me}/inbox/${t.id}`));
  assert.equal((await sql('select status from inbox where id = $1', [c.id]))[0].status, 'dropped'); // use_inbox takes it no more
  await assert.rejects(inboxSign(hex('c')), /dropped/); // nor is it sent again; the tap uploads it
  await assert.rejects(inboxSign(hex('9')), /failed/);
  assert.equal((await q('service', 'select inbox_gone($1) as n', [trash.map((t) => t.id)]))[0].n, 3);
  assert.deepEqual(await q('service', 'select * from inbox_trash()'), []);
  // The rows stay till 3 days after their link ran out, so what their notes cost still counts and a drop frees no count; then they go.
  assert.equal((await sql('select count(*)::int as n from inbox where gone_at is not null'))[0].n, 3);
  await sql(`update inbox set until = until - interval '4 days' where gone_at is not null`);
  await q('service', 'select inbox_gone($1)', [[]]);
  assert.equal((await sql('select count(*)::int as n from inbox where gone_at is not null'))[0].n, 0);
  // A job queued a day ago still waits for a worker (the Dell was off): it keeps e. One still uploading a day on was
  // abandoned by the app: it holds e no longer.
  await sql(`update jobs set created_at = now() - interval '25 hours' where id = $1`, [j.id]);
  await sql(`update inbox set used_at = used_at - interval '61 minutes' where id = $1`, [e.id]); // only the job holds e here
  assert.deepEqual(await q('service', 'select id from inbox_trash()'), []);
  await sql(`update jobs set status = 'uploading' where id = $1`, [j.id]);
  // use_inbox took e within the hour, so it stays even where the job is not seen (as by a trash statement whose snapshot
  // came before the job's commit); an hour on it goes.
  await sql(`update inbox set used_at = used_at + interval '61 minutes' where id = $1`, [e.id]); // use_inbox's own time again
  assert.deepEqual(await q('service', 'select id from inbox_trash()'), []);
  await sql(`update inbox set used_at = used_at - interval '61 minutes' where id = $1`, [e.id]);
  assert.deepEqual((await q('service', 'select id from inbox_trash()')).map((t) => t.id), [e.id]);
});

test('inbox: a drop gives back neither the day\'s count nor slots, till the rows go 3 days after their links ran out', async () => {
  const me = crypto.randomUUID();
  await sql('insert into auth.users (id) values ($1)', [me]);
  await q(me, `select create_profile('inbox.two', '2000-01-01', 'America/Los_Angeles')`);
  await sql('update profile_private set ai_consent_at = now(), prepare_at = now() where id = $1', [me]);
  const mine = async () => (await sql('select count(*)::int as n from inbox where user_id = $1', [me]))[0].n;
  await setting('inbox_per_day', 2);
  await inboxSign(hex('1'), 'video', 'mov', 1000, undefined, me);
  await inboxSign(hex('2'), 'video', 'mov', 1000, undefined, me);
  assert.equal((await q(me, 'select * from inbox_slots()')).length, 40);
  assert.equal((await q(me, 'select inbox_drop(null) as n'))[0].n, 42);
  await assert.rejects(inboxSign(hex('3'), 'video', 'mov', 1000, undefined, me), /inbox_full/);
  assert.equal((await q(me, 'select * from inbox_slots()')).length, 0); // the dropped slots' links still work
  // Deleted from R2, the rows stay past the end of their UTC day.
  const trash = await q('service', 'select id from inbox_trash(1000)');
  await q('service', 'select inbox_gone($1)', [trash.map((t) => t.id)]);
  await sql(`update inbox set bound_at = bound_at - interval '1 day', created_at = created_at - interval '1 day' where user_id = $1`, [me]);
  await q('service', 'select inbox_gone($1)', [[]]);
  assert.equal(await mine(), 42);
  await assert.rejects(inboxSign(hex('3'), 'video', 'mov', 1000, undefined, me), /inbox_full/);
  assert.equal((await q(me, 'select * from inbox_slots()')).length, 0);
  // 3 days after their links ran out they go.
  await sql(`update inbox set until = now() - interval '3 days 1 minute' where user_id = $1`, [me]);
  await q('service', 'select inbox_gone($1)', [[]]);
  assert.equal(await mine(), 0);
  await setting('inbox_per_day', 24);
});

test('inbox: what notes cost counts toward the UTC day it was spent, not the day the item came', async () => {
  const it = await inboxSign(hex('8'));
  await sql(`update inbox set bound_at = date_trunc('day', now(), 'UTC') - interval '1 minute' where id = $1`, [it.id]); // came 23:59 UTC
  const before = await spent(); // its estimate went to yesterday
  assert.equal(await mark(it.id, 'stored', 1000), 'stored');
  assert.equal(await mark(it.id, 'noted', null, 0.5), 'noted'); // the round ran after midnight
  assert.equal(+(await spent() - before).toFixed(4), 0.5);
});

test('feedback: the author writes one card per reel and any notes, on their own reels only; nobody else reads or writes them', async () => {
  for (const fn of ['public.save_card(uuid,int,text[],text)', 'public.set_keep(uuid,boolean)']) {
    const [g] = await sql(`select has_function_privilege('anon', $1, 'execute') as anon,
                                  has_function_privilege('authenticated', $1, 'execute') as signed_in`, [fn]);
    assert.deepEqual(g, { anon: false, signed_in: true }, fn);
  }
  const mine = await reel('a', true, 20); // posted, so b (a friend) can read the reel itself
  const card = (who, rating, chips, text, r = mine) => q(U[who], 'select * from save_card($1, $2, $3::text[], $4)', [r, rating, chips, text]);
  const note = (who, at, text, user = U[who], r = mine) =>
    q(U[who], 'insert into feedback (user_id, reel_id, at_s, text) values ($1, $2, $3, $4) returning id', [user, r, at, text]);

  const [first] = await card('a', 2, ['too_fast'], null);
  const [again] = await card('a', 4, ['loved_it', 'music_off'], 'the ending was great');
  assert.equal(again.id, first.id); // the same row, written again
  assert.deepEqual([again.rating, again.chips, again.text, again.at_s], [4, ['loved_it', 'music_off'], 'the ending was great', null]);
  assert.ok(again.updated_at >= first.updated_at);
  await note('a', 3.5, 'this clip is the wrong one');
  const [{ id: n2 }] = await note('a', 12, 'too long here');
  assert.equal(await count('a', 'select 1 from feedback where reel_id = $1', [mine]), 3);
  // A second card row cannot be written past save_card either.
  await assert.rejects(q(U.a, 'insert into feedback (reel_id, rating) values ($1, 5)', [mine]), /feedback_one_card/);

  // b can read the reel, but not its feedback, and cannot write any on it, as b or as a.
  assert.equal(await count('b', 'select 1 from reels where id = $1', [mine]), 1);
  assert.equal(await count('b', 'select 1 from feedback where reel_id = $1', [mine]), 0);
  await assert.rejects(card('b', 1, [], null), /row-level security/);
  await assert.rejects(note('b', 1, 'mine now'), /row-level security/);
  await assert.rejects(note('b', 1, 'as a', U.a), /row-level security/);
  await q(U.b, 'update feedback set text = $1 where reel_id = $2', ['changed', mine]); // matches no row b may write
  await q(U.b, 'delete from feedback where id = $1', [n2]);
  assert.equal((await sql('select count(*)::int as n from feedback where reel_id = $1', [mine]))[0].n, 3);
  // Nor can a move a row onto someone else's reel.
  await assert.rejects(q(U.a, 'update feedback set reel_id = $1 where id = $2', [bPosted, n2]), /row-level security/);

  // The author deletes a note; the service role (the Studio) reads every row.
  await q(U.a, 'delete from feedback where id = $1', [n2]);
  assert.equal((await q('service', 'select 1 from feedback where reel_id = $1', [mine])).length, 2);
});

test('feedback: a note has words, and no rating or chips; no text is over 2000 characters', async () => {
  const mine = await reel('a', false, 21);
  const insert = (cols, vals) => q(U.a, `insert into feedback (reel_id, ${cols}) values ($1, ${vals.map((_, i) => `$${i + 2}`)})`, [mine, ...vals]);
  for (const [cols, vals] of [
    ['at_s', [2]], ['at_s, text', [2, '   ']], ['at_s, text, rating', [2, 'hi', 3]], ['at_s, text, chips', [2, 'hi', ['too_fast']]],
  ]) await assert.rejects(insert(cols, vals), /feedback_check/, cols);
  await assert.rejects(insert('at_s, text', [-1, 'hi']), /feedback_at_s_check/);
  await assert.rejects(insert('at_s, text', [2, 'x'.repeat(2001)]), /feedback_text_check/);
  await assert.rejects(insert('rating', [6]), /feedback_rating_check/);
  await insert('at_s, text', [2, 'x'.repeat(2000)]);
  await insert('at_s, text', [0, 'right at the start']);
});

test('set_keep: only the job\'s owner, in any status; a direct write changes nothing', async () => {
  const [{ id }] = await sql(`select id from jobs where user_id = $1 and status = 'done'`, [U.a]); // the claim test's job
  const keep = async () => (await sql('select keep, kept_at from jobs where id = $1', [id]))[0];
  assert.deepEqual(await keep(), { keep: false, kept_at: null });
  await q(U.a, 'select set_keep($1, true)', [id]);
  assert.equal((await keep()).keep, true);
  await assert.rejects(q(U.b, 'select set_keep($1, false)', [id]), /not_found/);
  await q(U.b, 'update jobs set keep = false where id = $1', [id]);
  await q(U.a, 'update jobs set kept_at = now() where id = $1', [id]); // jobs has no write policy
  assert.deepEqual(await keep(), { keep: true, kept_at: null });
  await q(U.a, `select set_keep(job => $1, "on" => false)`, [id]); // named, as PostgREST calls it
  assert.equal((await keep()).keep, false);
});

test('nudge: friends only, once per friend every few hours, a few a day; push tokens only through their functions', async () => {
  await assert.rejects(q(U.a, 'select nudge($1)', [U.c]), /not_friends/); // a and c are strangers
  assert.equal((await q(U.a, 'select nudge($1) as name', [U.b]))[0].name, (await sql('select username from profiles where id = $1', [U.a]))[0].username);
  await assert.rejects(q(U.a, 'select nudge($1)', [U.b]), /too_soon/);
  await sql(`update nudges set at = now() - interval '5 hours'`); // past the 4 hour gap
  await q(U.a, 'select nudge($1)', [U.b]);
  await sql(`insert into nudges (from_user, to_user) select $1, $2 from generate_series(1, 8)`, [U.a, U.e]); // 10 today now
  await sql(`update nudges set at = now() - interval '5 hours' where to_user = $1`, [U.b]);
  await assert.rejects(q(U.a, 'select nudge($1)', [U.b]), /too_many/);

  const tok = 'ab'.repeat(32);
  await q(U.a, 'select save_push_token($1, true)', [tok]);
  await q(U.b, 'select save_push_token($1, false)', [tok]); // the phone signed in to b: b's now
  assert.deepEqual(await sql('select user_id, sandbox from push_tokens'), [{ user_id: U.b, sandbox: false }]);
  for (const t of ['push_tokens', 'nudges']) {
    for (const role of ['anon', 'authenticated']) {
      const [g] = await sql(`select has_table_privilege($1, $2, 'select') or has_table_privilege($1, $2, 'insert')
                                    or has_table_privilege($1, $2, 'update') or has_table_privilege($1, $2, 'delete') as granted`, [role, `public.${t}`]);
      assert.equal(g.granted, false, `${role} on ${t}`);
    }
  }
  await assert.rejects(q(U.b, 'select * from push_tokens'), /permission denied/);
  await q(U.a, 'select drop_push_token($1)', [tok]); // not a's to drop
  await q(U.b, 'select drop_push_token($1)', [tok]);
  assert.equal((await sql('select count(*)::int as n from push_tokens'))[0].n, 0);
});

test('push tokens: an Android phone saves its FCM token; the released iPhone builds\' (token, sandbox) call still lands as an iPhone', async () => {
  const apns = 'ef'.repeat(32), fcm = `cK9x_-Ab:APA91b${'Q'.repeat(140)}`;
  // As PostgREST calls it: by name, the old builds without platform.
  await q(U.a, 'select save_push_token(token => $1, sandbox => true)', [apns]);
  await q(U.a, `select save_push_token(token => $1, sandbox => true, platform => 'android')`, [fcm]);
  assert.deepEqual(await sql('select token, platform, sandbox from push_tokens order by platform'),
    [{ token: fcm, platform: 'android', sandbox: false }, { token: apns, platform: 'ios', sandbox: true }]); // no sandbox off an iPhone
  await q(U.b, `select save_push_token(token => $1, sandbox => false, platform => 'android')`, [fcm]); // the phone signed in to b
  assert.equal((await sql('select user_id from push_tokens where token = $1', [fcm]))[0].user_id, U.b);
  // Each service's own shape of token, and only the two services.
  await assert.rejects(q(U.a, 'select save_push_token($1, false)', [fcm]), /push_tokens_token_check/);
  await assert.rejects(q(U.a, `select save_push_token($1, false, 'android')`, ['not a token']), /push_tokens_token_check/);
  await assert.rejects(q(U.a, `select save_push_token($1, false, 'web')`, [fcm]), /check/);
  // One function of the name, so PostgREST can choose; for signed-in users only.
  assert.equal((await sql(`select to_regprocedure('public.save_push_token(text,boolean)') as f`))[0].f, null);
  const [g] = await sql(`select has_function_privilege('anon', 'public.save_push_token(text,boolean,text)', 'execute') as anon,
                                has_function_privilege('authenticated', 'public.save_push_token(text,boolean,text)', 'execute') as signed_in`);
  assert.deepEqual(g, { anon: false, signed_in: true });
  for (const t of [apns, fcm]) await q(t === fcm ? U.b : U.a, 'select drop_push_token($1)', [t]);
  assert.equal((await sql('select count(*)::int as n from push_tokens'))[0].n, 0);
});
