// The photo contest's rules (20261210000200_contest.sql), checked against the real migrations in PGlite, as
// rls.test.mjs does. The clock is the test's: private.contest_now() reads rushes.now. The tests run in order and share
// one contest day, 2026-12-10, closed near the end, then the next.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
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

const db = new PGlite({ extensions: { citext, pg_trgm } });
const U = Object.fromEntries(['a', 'b', 'c', 'd', 'e', 'dev', 'h1', 'h2'].map((k) => [k, crypto.randomUUID()]));
const S = {}; // entry ids the tests pass along

/** As the owner (setup and peeking). */
const sql = async (text, params = []) => (await db.query(text, params)).rows;
/** As a signed-in user (a uuid; '' for none) or as 'service', in a transaction that rolls back if it throws. */
const q = (who, text, params = []) =>
  db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [who === 'service' ? '' : who]);
    await tx.exec(`set local role ${who === 'service' ? 'service_role' : 'authenticated'}`);
    return (await tx.query(text, params)).rows;
  });
const at = (iso) => sql(`select set_config('rushes.now', $1, false)`, [iso]);
/** The clock on by `ms`: a vote is looked at no longer than the time since the voter's last one (private.look). */
const tick = (ms = 1000) =>
  sql(`select set_config('rushes.now', (current_setting('rushes.now')::timestamptz + $1 * interval '1 millisecond')::text, false)`, [ms]);

const D1 = '2026-12-10'; // shot list row 13
const MORNING = '2026-12-10T15:00:00Z'; // 10 am in New York
const TAKEN = '2026-12-10T14:00:00Z'; // 9 am there
const CLOSED = '2026-12-11T02:30:00Z'; // 21:30 there, D1 still

const enter = (who, slot, taken = TAKEN) => q(U[who], 'select * from enter($1, $2)', [slot, taken]).then((r) => r[0]);
const score = (id, parts = [7, 6, 5, 8], line = 'a fine one.', refused = null, key = null) =>
  q('service', 'select score_entry($1, $2, $3, $4, $5, $6, $7, $8) as s', [id, ...parts, line, refused, key]).then((r) => r[0].s);
const ready = async (who, slot, parts) => {
  const { entry_id } = await enter(who, slot);
  assert.equal(await score(entry_id, parts), 'scored');
  return entry_id;
};
const stars = async (who, id, n, look = 1000) => (await tick(), q(U[who], 'select vote_stars($1, $2, $3)', [id, n, look]));
const duel = async (who, w, l, look = 1000) => (await tick(), q(U[who], 'select vote_duel($1, $2, $3)', [w, l, look]));
const board = (who, slot = null) => q(U[who], 'select * from board($1)', [slot]);
const myDay = (who) => q(U[who], 'select * from my_day()');
const keys = async (who, ids) => (await q(U[who], 'select * from entry_keys($1)', [ids])).map((r) => r.id).sort();
const queue = (who, mode = 'stars', lim = 30) => q(U[who], 'select * from next_votes($1, $2)', [mode, lim]);
const row = async (id) => (await sql('select to_jsonb(e) as j from entries e where id = $1', [id]))[0]?.j; // dates as text
const bits = async (who) => (await sql('select shots from days where user_id = $1 and day = private.today($1)', [U[who]]))[0]?.shots;
const bonusOf = async (who, day) => (await sql('select private.bonus($1, $2) as n', [who, day]))[0].n;
const points = async () => Object.fromEntries((await sql('select id, points from profiles')).map((r) => [r.id, r.points]));
/** Lifetime points as they should stand: every closed day's scores, added up. */
const owed = async () => Object.fromEntries((await sql(`select p.id, coalesce(sum(e.score), 0)::int as n from profiles p
  left join (entries e join contest_days c on c.day = e.day and c.closed_at is not null) on e.user_id = p.id group by p.id`))
  .map((r) => [r.id, r.n]));

before(async () => {
  await db.exec(PRELUDE);
  const dir = new URL('../migrations/', import.meta.url);
  for (const f of readdirSync(dir).sort()) await db.exec(readFileSync(new URL(f, dir), 'utf8'));
  // The two launch switches (20261210001000_late_entries.sql, 20261210002000_board_open.sql) ship on; these tests check
  // the rules with both off, as the switches' own comments say to turn them off.
  await sql(`update settings set value = 'false' where key in ('contest_late', 'board_open')`);
  await at(MORNING);
  for (const [k, id] of Object.entries(U)) {
    await sql('insert into auth.users (id) values ($1)', [id]);
    await q(id, `select create_profile($1, '2000-01-01', 'America/Los_Angeles')`, [`user.${k}`]);
  }
  await sql('update profile_private set ai_consent_at = now() where id <> $1', [U.e]); // e never said yes
  await sql('update profile_private set dev = true where id = $1', [U.dev]);
  await sql('update profiles set house = true where id = any($1)', [[U.h1, U.h2]]);
  // House pictures for D1's row: h1 has all three, h2 only the thing.
  await sql(`insert into house_photos (user_id, n, slot, photo_key, fits, creative, funny, craft, line)
             select $1::uuid, 13, s, format('house/%s/13-%s.jpg', $1::uuid, s), 7, 6, 5, 8, 'a house one.' from generate_series(0, 2) s`, [U.h1]);
  await sql(`insert into house_photos (user_id, n, slot, photo_key, fits, creative, funny, craft, line)
             values ($1, 13, 0, 'house/h2/13-0.jpg', 10, 10, 10, 10, 'perfect.')`, [U.h2]);
  for (const [x, y] of [['a', 'b'], ['c', 'b']]) {
    await q(U[x], 'select request_friend($1)', [U[y]]);
    await q(U[y], 'select respond_friend($1, true)', [U[x]]);
  }
});

test('the four tables are closed to the app, the functions open to whom the contract says, points not writable', async () => {
  for (const t of ['entries', 'votes', 'contest_days', 'house_photos']) {
    await assert.rejects(q(U.a, `select * from ${t}`), /permission denied/, t);
    await assert.rejects(q(U.a, `delete from ${t}`), /permission denied/, t);
    await q('service', `select * from ${t}`);
  }
  const app = ['public.enter(integer,timestamp with time zone)', 'public.vote_stars(uuid,integer,integer)',
    'public.vote_duel(uuid,uuid,integer)', 'public.next_votes(text,integer)', 'public.board(integer)', 'public.my_day()',
    'public.entry_keys(uuid[])', 'public.report(uuid,uuid,uuid,text,uuid)', 'public.reupload(uuid)', 'public.best_shots(uuid)'];
  const worker = ['public.score_entry(uuid,integer,integer,integer,integer,text,text,text,boolean)', 'public.claim_judge(uuid)',
    'public.shot_words(date,integer)'];
  const nobody = ['private.contest_now()', 'private.contest_day()', 'private.contest_closes(date)', 'private.contest_open()',
    'private.shot_n(date)', 'private.unlocked(uuid,date)', 'private.bonus(uuid,date)', 'private.open_day(date)',
    'private.close_day(date)', 'private.settle()', 'private.voting(uuid)', 'private.votable(uuid,date,uuid)',
    'private.recount(uuid[])', 'private.shut(uuid,date)', 'private.look(uuid,integer)', 'private.unhide_entry(uuid)',
    'private.ai_points(integer,integer,integer,integer)'];
  for (const fn of [...app, ...worker, ...nobody]) {
    const [g] = await sql(`select has_function_privilege('anon', $1, 'execute') as anon,
                                  has_function_privilege('authenticated', $1, 'execute') as app,
                                  has_function_privilege('service_role', $1, 'execute') as worker`, [fn]);
    assert.deepEqual(g, { anon: false, app: app.includes(fn), worker: worker.includes(fn) }, fn);
  }
  await assert.rejects(q(U.a, 'update profiles set points = 9999, house = true where id = $1', [U.a]), /permission denied/);
});

test('the clock: New York\'s day, closed from 21:00 there, and the shot list row as the phone counts it', async () => {
  const one = async (text, params) => Object.values((await sql(text, params))[0])[0];
  await at('2026-12-10T01:59:00Z');
  assert.equal(await one('select private.contest_day()::text'), '2026-12-09');
  assert.equal(await one('select private.contest_open()'), true);
  await at('2026-12-10T02:00:00Z');
  assert.equal(await one('select private.contest_open()'), false);
  assert.equal((await one(`select private.contest_closes('2026-12-09')`)).toISOString(), '2026-12-10T02:00:00.000Z');
  assert.equal((await one(`select private.contest_closes('2027-07-01')`)).toISOString(), '2027-07-02T01:00:00.000Z');
  assert.equal(await one(`select private.shot_n('2026-12-10')`), 13);
  assert.equal(await one(`select private.shot_n('2025-12-31')`), 29);
  await at(MORNING);
  assert.equal(await one('select private.contest_day()::text'), D1);
});

test('enter refuses in order: not_signed_in, no_profile, bad_slot, no_consent, closed, not_today; a refusal leaves nothing', async () => {
  await assert.rejects(q('', 'select * from enter(0, $1)', [TAKEN]), /not_signed_in/);
  const ghost = crypto.randomUUID();
  await sql('insert into auth.users (id) values ($1)', [ghost]);
  await assert.rejects(q(ghost, 'select * from enter(0, $1)', [TAKEN]), /no_profile/);
  await assert.rejects(enter('h1', 0), /no_profile/); // a house player enters only from its pool
  await assert.rejects(enter('a', 3), /bad_slot/);
  await assert.rejects(enter('a', null), /bad_slot/);
  await assert.rejects(enter('e', 0), /no_consent/);
  await assert.rejects(enter('a', 0, '2026-12-10T04:59:00Z'), /not_today/); // 23:59 the night before in New York
  await assert.rejects(enter('a', 0, '2026-12-10T15:06:00Z'), /not_today/); // over 5 minutes ahead of the server
  await at('2026-12-11T02:00:00Z'); // 21:00 there
  await assert.rejects(enter('a', 0, '2026-12-11T01:00:00Z'), /closed/);
  await assert.rejects(enter('dev', 0, '2026-12-10T01:59:00Z'), /not_today/); // a dev account too: over 24 hours ago
  await at(MORNING);
  // Each of those ran settle() before refusing, and took it back with it.
  assert.deepEqual(await sql('select * from contest_days'), []);
  assert.deepEqual(await sql('select * from entries'), []);
});

test('enter: a new entry, its days bit; the house players come in with the day\'s first call, once', async () => {
  const first = await enter('a', 0, '2026-12-10T15:04:00Z'); // up to 5 minutes ahead is fine
  S.a0 = first.entry_id;
  S.a0key = first.photo_key;
  assert.deepEqual(first, { entry_id: S.a0, photo_key: `entries/${U.a}/${S.a0}.jpg`, old_key: null, swaps_left: 3 });
  const r = await row(S.a0);
  assert.deepEqual([r.day, r.slot, r.status, r.swaps, r.score, r.votes], [D1, 0, 'scoring', 0, 0, 250]);
  assert.equal(await bits('a'), 1);

  const house = async () => sql(`select user_id, slot, photo_key, status, ai, head_start, line, score from entries
                                 where user_id = any($1) order by user_id = $2 desc, slot`, [[U.h1, U.h2], U.h1]);
  const got = await house();
  // The house players' points are scaled by settings.house_ai_factor, 0.65: aiScore(7, 6, 5, 8) = 223 x 0.65 = 145, and
  // aiScore(10, 10, 10, 10) = 400 x 0.65 = 260. Their head start is the same number.
  assert.deepEqual(got.map((h) => [h.user_id, h.slot, h.photo_key, h.status, h.ai, h.head_start]), [
    [U.h1, 0, `house/${U.h1}/13-0.jpg`, 'scored', 145, 145],
    [U.h1, 1, `house/${U.h1}/13-1.jpg`, 'scored', 145, 145],
    [U.h1, 2, `house/${U.h1}/13-2.jpg`, 'scored', 145, 145],
    [U.h2, 0, 'house/h2/13-0.jpg', 'scored', 260, 260],
  ]);
  assert.equal(got[3].score, 585); // 260 + no bonus + 325 with no votes (five phantom votes at the judge's 260: 1.25 x 260)
  [S.h1_0, S.h1_1, S.h1_2, S.h2_0] = (await sql(`select id from entries where user_id = any($1) order by user_id = $2 desc, slot`,
    [[U.h1, U.h2], U.h1])).map((x) => x.id);
  await board('a');
  await myDay('b');
  assert.equal((await house()).length, 4);
  assert.deepEqual(await sql('select day::text, closed_at from contest_days'), [{ day: D1, closed_at: null }]);
  // A picture seeded after the day opened still comes in that day, once; one for another row does not. With the factor's
  // row gone it comes in unscaled: aiScore(5, 5, 5, 5) = 137.
  await sql(`insert into house_photos (user_id, n, slot, photo_key, fits, creative, funny, craft, line)
             values ($1, 13, 1, 'house/h2/13-1.jpg', 5, 5, 5, 5, 'late.'), ($1, 14, 2, 'house/h2/14-2.jpg', 5, 5, 5, 5, 'tomorrow.')`, [U.h2]);
  await sql(`delete from settings where key = 'house_ai_factor'`);
  await board('a');
  await board('b');
  assert.equal((await house()).length, 5);
  assert.deepEqual(await sql(`select ai, head_start from entries where photo_key = 'house/h2/13-1.jpg'`), [{ ai: 137, head_start: 137 }]);
  // Taken out again, so the tests below see the day as it was.
  await sql(`insert into settings (key, value) values ('house_ai_factor', '0.65')`);
  await sql(`delete from house_photos where photo_key in ('house/h2/13-1.jpg', 'house/h2/14-2.jpg')`);
  await sql(`delete from entries where photo_key = 'house/h2/13-1.jpg'`);
});

test('score_entry: the service role only; parts clamped, the line cut to 90, judged once', async () => {
  // The judge's points: the same vectors as aiScore in functions/contest/verdict.test.ts.
  for (const [parts, want] of [[[7, 6, 5, 8], 223], [[10, 10, 10, 10], 400], [[0, 0, 0, 0], 0], [[0, 10, 10, 10], 0],
    [[10, 0, 0, 0], 133], [[10, 0, 0, 4], 176], [[10, 10, 0, 10], 373], [[4, 6, 5, 6], 119]]) {
    assert.equal((await sql('select private.ai_points($1, $2, $3, $4) as n', parts))[0].n, want, `aiScore(${parts})`);
  }
  await assert.rejects(q(U.a, `select score_entry($1, 7, 6, 5, 8, 'x', null)`, [S.a0]), /permission denied/);
  await assert.rejects(score(S.a0, [7, 6, 5, 8], 'x', 'blurry'), /bad_refused/);
  assert.equal(await score(S.a0, [7, 6, 5, 8], `  ${'ha'.repeat(60)}  `), 'scored');
  let r = await row(S.a0);
  // aiScore(7, 6, 5, 8) = 223, plus 279 with no votes: five phantom votes at the judge's 223 (1.25 x 223).
  assert.deepEqual([r.ai, r.head_start, r.line, r.votes, r.score], [223, 223, 'ha'.repeat(45), 279, 502]);
  assert.equal(await score(S.a0, [0, 0, 0, 0], 'again'), 'scored'); // a second answer changes nothing
  assert.equal((await row(S.a0)).ai, 223);

  S.a2 = (await enter('a', 2)).entry_id;
  assert.equal(await bits('a'), 5);
  // No funny or craft, so a0 stays a's best photo (the board below shows its line; this one has none).
  assert.equal(await score(S.a2, [12, -3, 0, 0], null), 'scored');
  r = await row(S.a2);
  assert.deepEqual([r.fits, r.creative, r.ai, r.line], [10, 0, 133, null]); // aiScore(10, 0, 0, 0) = 133
  assert.equal(await score(crypto.randomUUID()), null); // swapped out while it was being judged
});

test('claim_judge: one look at a time, three at most, only with consent; reupload only before the judge; the judged key kept', async () => {
  const { entry_id: id, photo_key: key } = await enter('d', 1);
  const claim = (x = id) => q('service', 'select claim_judge($1) as c', [x]).then((r) => r[0].c);
  const reupload = (who) => q(U[who], 'select * from reupload($1)', [id]).then((r) => r[0].photo_key);
  await assert.rejects(q(U.d, 'select claim_judge($1)', [id]), /permission denied/);
  assert.equal(await reupload('d'), key); // the upload failed: the same key again, no swap used
  assert.equal((await q(U.d, 'select * from reupload($1)', [id]))[0].swaps_left, 3);
  await assert.rejects(reupload('a'), /not_found/); // not a's
  assert.equal((await row(id)).swaps, 0);

  assert.equal(await claim(), 'go');
  await assert.rejects(reupload('d'), /not_found/); // the judge has the photo now
  assert.equal(await claim(), 'busy'); // a second call meanwhile pays for nothing
  for (const want of ['go', 'go', 'spent']) {
    await tick(121_000);
    assert.equal(await claim(), want);
  }
  await sql('update entries set judge_calls = 0, judging_at = null where id = $1', [id]);
  await sql('update profile_private set ai_consent_at = null where id = $1', [U.d]); // Photos to AI turned off
  assert.equal(await claim(), 'no_consent');
  await sql('update profile_private set ai_consent_at = now() where id = $1', [U.d]);

  // What voters see from now on is what the judge saw; a line with a blocked word is not shown to anyone.
  await sql(`insert into private.blocked_words (word) values ('zorblax')`);
  const ok = `entries/${U.d}/${id}.ok.jpg`;
  assert.equal(await score(id, [5, 5, 5, 5], 'such a zorblax.', null, ok), 'scored');
  const r = await row(id);
  assert.deepEqual([r.photo_key, r.line, r.status], [ok, null, 'scored']);
  assert.equal(await claim(), 'done');
  assert.equal(await claim(crypto.randomUUID()), 'done');
  await assert.rejects(reupload('d'), /not_found/);
  // A refusal keeps the upload key (its photo leaves the bucket).
  const { entry_id: bad } = await enter('d', 2);
  assert.equal(await score(bad, [5, 5, 5, 5], 'x', 'face', 'entries/x.ok.jpg'), 'refused');
  assert.equal((await row(bad)).photo_key, `entries/${U.d}/${bad}.jpg`);
  // Taken out again, so the tests below see the day as it was.
  await sql('delete from entries where id = any($1)', [[id, bad]]);
  await sql(`delete from private.blocked_words where word = 'zorblax'`);
});

test('enter one to unlock: till then no photo on the board, no keys and no voting', async () => {
  const rows = await board('c');
  assert.deepEqual(rows.map((x) => x.user_id).sort(), [U.a, U.h1, U.h2].sort());
  assert.ok(rows.every((x) => x.entry_id === null && x.line), 'locked rows: names, scores and lines, no photo');
  assert.deepEqual(await keys('c', [S.a0, S.h1_0]), []);
  await assert.rejects(queue('c'), /locked/);
  await assert.rejects(stars('c', S.a0, 5), /locked/);

  S.c1 = (await enter('c', 1)).entry_id;
  assert.deepEqual(await keys('c', [S.c1, S.a0]), [S.c1]); // my own always; still being judged, so nothing else
  await assert.rejects(stars('c', S.a0, 5), /locked/);
  await score(S.c1, [5, 5, 5, 5]);
  assert.deepEqual(await keys('c', [S.c1, S.a0]), [S.c1, S.a0].sort());
  assert.ok((await board('c')).every((x) => x.entry_id !== null));
  await assert.rejects(q(U.c, 'select * from entry_keys($1)', [Array.from({ length: 101 }, () => crypto.randomUUID())]), /too_many/);
});

test('votes refuse in order; a vote adds its stars and resets the voter\'s bonus on all their entries', async () => {
  S.b0 = await ready('b', 0);
  S.b1 = await ready('b', 1);
  await assert.rejects(stars('b', S.a0, 0), /bad_vote/);
  await assert.rejects(stars('b', S.a0, 6), /bad_vote/);
  await assert.rejects(duel('b', S.a0, S.a0), /bad_vote/);
  await assert.rejects(duel('b', S.a0, S.c1), /bad_vote/); // a thing against a place
  await assert.rejects(stars('b', crypto.randomUUID(), 3), /not_found/);
  S.d0 = (await enter('d', 0)).entry_id; // not judged yet
  await assert.rejects(stars('b', S.d0, 3), /not_found/);
  const [{ id: old }] = await sql(`insert into entries (user_id, day, slot, photo_key, taken_at, status)
                                   values ($1, '2026-12-09', 0, 'k', now(), 'scored') returning id`, [U.d]);
  await assert.rejects(stars('b', old, 3), /not_found/); // yesterday's
  for (const [x, y] of [['b', 'h2'], ['h2', 'b']]) { // a block either way
    await q(U[x], 'insert into blocks (blocker, blocked) values ($1, $2)', [U[x], U[y]]);
    await assert.rejects(stars('b', S.h2_0, 3), /not_found/);
    await q(U[x], 'delete from blocks where blocked = $1', [U[y]]);
  }
  await assert.rejects(stars('b', S.b0, 3), /own/);
  await assert.rejects(duel('b', S.a0, S.b0), /own/);

  await stars('b', S.a0, 5, 9_999_999);
  await assert.rejects(stars('b', S.a0, 4), /voted/);
  await assert.rejects(duel('b', S.h1_0, S.a0), /voted/);
  const r = await row(S.a0);
  assert.deepEqual([r.stars_sum, r.stars_n, r.votes], [5, 1, 316]); // 125 x (223 / 20 + 5 - 1) / 6: five phantom votes at the judge's 223, one 5
  assert.equal((await sql('select look_ms from votes where voter = $1', [U.b]))[0].look_ms, 600000); // clamped
  // One 5 on a photo now at 3.33: count 1/20, spread 0.3, agree 0.69 -> 1, on both of b's entries.
  assert.equal(await bonusOf(U.b, D1), 1);
  assert.deepEqual([(await row(S.b0)).bonus, (await row(S.b1)).bonus], [1, 1]);
});

test('a duel: the winner gets a 5, the loser a 1, as two rows against each other', async () => {
  await duel('b', S.h1_0, S.h2_0, 900);
  assert.deepEqual([(await row(S.h1_0)).stars_sum, (await row(S.h1_0)).stars_n], [5, 1]);
  assert.deepEqual([(await row(S.h2_0)).stars_sum, (await row(S.h2_0)).stars_n], [1, 1]);
  assert.deepEqual(await sql('select entry_id, against, stars from votes where voter = $1 and duel order by stars desc', [U.b]),
    [{ entry_id: S.h1_0, against: S.h2_0, stars: 5 }, { entry_id: S.h2_0, against: S.h1_0, stars: 1 }]);
  await assert.rejects(duel('b', S.h2_0, S.h1_0), /voted/);
});

test('a swap: a new row whose votes start from zero, the old votes count no more, 3 swaps a shot; replacing a refused photo is free', async () => {
  const s1 = await enter('a', 0);
  assert.deepEqual([s1.old_key, s1.swaps_left], [S.a0key, 2]);
  assert.notEqual(s1.entry_id, S.a0);
  assert.equal(await row(S.a0), undefined);
  const r = await row(s1.entry_id);
  assert.deepEqual([r.stars_sum, r.stars_n, r.status, r.swaps, r.bonus], [0, 0, 'scoring', 1, 0]);
  assert.deepEqual(await sql('select entry_id from votes where voter = $1 and not duel', [U.b]), [{ entry_id: null }]);
  assert.equal(await bonusOf(U.b, D1), 5); // the duel alone now: count 1/20, spread 1, agreed
  await score(s1.entry_id);
  await stars('b', s1.entry_id, 4); // a new photo to b

  const s2 = await enter('a', 0);
  assert.equal(s2.swaps_left, 1);
  assert.equal(await score(s2.entry_id, [7, 6, 5, 8], 'a face.', 'face'), 'refused');
  assert.deepEqual([(await row(s2.entry_id)).ai, (await row(s2.entry_id)).score], [0, 0]);
  assert.equal(await bits('a'), 4); // a refused photo is no shot in: the thing's part of a's ring goes dark
  const s3 = await enter('a', 0);
  assert.equal(s3.swaps_left, 1); // a refused photo is no photo: its replacement keeps the count (20261210000600_free_refusals.sql)
  await score(s3.entry_id);
  const s4 = await enter('a', 0);
  assert.equal(s4.swaps_left, 0);
  await assert.rejects(enter('a', 0), /no_swaps/);
  await score(s4.entry_id);
  S.a0 = s4.entry_id;
  assert.equal(await bits('a'), 5);
  assert.equal((await sql('select count(*)::int as n from entries where user_id = $1 and slot = 0', [U.a]))[0].n, 1);
});

test('the queue: friends first, then the fewest votes; never your own, voted, blocked, unjudged or hidden', async () => {
  // c is b's friend. d's photo is still being judged, c1 is c's own.
  const first = await queue('c');
  assert.ok(first.every((x) => x.b === null));
  const ids = first.map((x) => x.a);
  assert.deepEqual([...ids].sort(), [S.a0, S.a2, S.b0, S.b1, S.h1_0, S.h1_1, S.h1_2, S.h2_0].sort());
  assert.deepEqual(ids.slice(0, 2).sort(), [S.b0, S.b1].sort());
  const n = await Promise.all(ids.slice(2).map(async (id) => (await row(id)).stars_n));
  assert.deepEqual(n, [...n].sort((x, y) => x - y));
  const [w] = await sql('select thing, coalesce(place, person) as place, moment from shots where n = 13');
  const words = [w.thing, w.place, w.moment];
  for (const x of first) assert.equal(x.words, words[(await row(x.a)).slot]);
  assert.equal((await queue('c', 'stars', 1)).length, 1);
  assert.equal((await queue('c', 'stars', 0)).length, 1);
  assert.equal((await q(U.c, 'select * from next_votes()')).length, 8); // 10 by default, 8 there
  await assert.rejects(queue('c', 'best'), /bad_vote/);

  await stars('c', ids[0], 3);
  assert.ok(!(await queue('c')).some((x) => x.a === ids[0]));
  await q(U.c, 'insert into blocks (blocker, blocked) values ($1, $2)', [U.c, U.h1]);
  assert.ok(!(await queue('c')).some((x) => [S.h1_0, S.h1_1, S.h1_2].includes(x.a)));
  await q(U.c, 'delete from blocks where blocked = $1', [U.h1]);

  const pairs = await queue('c', 'duel');
  assert.ok(pairs.length >= 2);
  const seen = pairs.flatMap((x) => [x.a, x.b]);
  assert.equal(new Set(seen).size, seen.length, 'no photo twice');
  for (const x of pairs) {
    assert.ok(x.a && x.b);
    assert.equal((await row(x.a)).slot, x.slot);
    assert.equal((await row(x.b)).slot, x.slot);
    assert.equal(x.words, words[x.slot]);
  }
});

test('a vote counts as looked at no longer than the time since the voter\'s last one reached the server', async () => {
  const [x, y] = (await queue('c')).map((r) => r.a);
  await stars('c', x, 4, 5000); // a second after c's last vote
  await q(U.c, 'select vote_stars($1, $2, $3)', [y, 2, 5000]); // the same instant: a script, whatever it says
  const looks = await sql('select entry_id, look_ms from votes where voter = $1 and entry_id = any($2)', [U.c, [x, y]]);
  assert.deepEqual(Object.fromEntries(looks.map((r) => [r.entry_id, r.look_ms])), { [x]: 1000, [y]: 0 });
});

test('the bonus: the contract\'s vectors, from vote rows as they stand; the votes points too', async () => {
  // Rows put straight in on days of their own, owned by d, voted by e. Averages of exactly 1 or 5 cannot happen with
  // the phantom votes, so stars_sum is set past them: -10 with no votes is an average of 1, +10 is 5.
  let k = 0;
  const fake = async (sum, n) => (await sql(`insert into entries (user_id, day, slot, photo_key, taken_at, status, stars_sum, stars_n)
    values ($1, date '2025-01-01' + $2::int, 0, 'k', now(), 'scored', $3, $4) returning id`, [U.d, k++, sum, n]))[0].id;
  const vote = (day, entry, s, look = 1000, against = null, isDuel = false) =>
    sql('insert into votes (voter, day, entry_id, against, stars, look_ms, duel) values ($1, $2, $3, $4, $5, $6, $7)',
      [U.e, day, entry, against, s, look, isDuel]);
  const pair = async (day, w, l, look = 1000) => {
    await vote(day, w, 5, look, l, true);
    await vote(day, l, 1, look, w, true);
  };

  // These rows keep the head start 200 that rows judged before 20261214000100_judge_spread.sql have: five phantom votes
  // at 3 stars, so no votes is still 250.
  for (const [sum, n, want] of [[0, 0, 250], [5, 1, 292], [4, 4, 139], [20, 4, 361]]) {
    const r = await row(await fake(sum, n));
    assert.deepEqual([r.head_start, r.votes], [200, want], `voteScore(${sum}, ${n})`);
  }
  for (let i = 0; i < 20; i++) await vote('2026-01-01', await fake(i % 2 ? 10 : -10, 0), i % 2 ? 5 : 1);
  assert.equal(await bonusOf(U.e, '2026-01-01'), 100); // 20 alternating 1 and 5, each right on its photo's average
  for (let i = 0; i < 10; i++) await vote('2026-01-02', await fake(0, 0), 3);
  assert.equal(await bonusOf(U.e, '2026-01-02'), 15); // ten 3s at 3: count 0.5, spread 0.3
  for (let i = 0; i < 10; i++) {
    const [hi, lo] = [await fake(10, 0), await fake(0, 0)];
    await (i < 7 ? pair('2026-01-03', hi, lo) : pair('2026-01-03', lo, hi));
  }
  assert.equal(await bonusOf(U.e, '2026-01-03'), 35); // ten duels, seven with the majority
  for (let i = 0; i < 5; i++) await vote('2026-01-04', await fake(0, 0), 3, 400);
  assert.equal(await bonusOf(U.e, '2026-01-04'), 0); // looked at for 400 ms: none count
  for (let i = 0; i < 20; i++) await vote('2026-01-05', await fake(i % 2 ? 11 : 7, 3), i % 2 ? 5 : 1);
  assert.equal(await bonusOf(U.e, '2026-01-05'), 65); // 1s at 2.75 and 5s at 3.25: off 1.75, agree 0.65
  for (let i = 0; i < 24; i++) {
    const [hi, lo] = [await fake(10, 0), await fake(0, 0)];
    await (i < 3 ? pair('2026-01-07', hi, lo) : pair('2026-01-07', lo, hi));
  }
  assert.equal(await bonusOf(U.e, '2026-01-07'), 13); // exactly 12.5: a half goes up, as Math.round does it

  // A photo swapped out takes its votes out of the bonus, and a duel whose other photo went counts no more either.
  const [x, w, l] = [await fake(0, 0), await fake(0, 0), await fake(0, 0)];
  await vote('2026-01-06', x, 3);
  await pair('2026-01-06', w, l);
  assert.equal(await bonusOf(U.e, '2026-01-06'), 3); // count 2/20, spread 0.3 (one star value), agree 1
  await sql('delete from entries where id = $1', [x]);
  assert.equal(await bonusOf(U.e, '2026-01-06'), 5); // the duel alone
  await sql('delete from entries where id = $1', [l]);
  assert.equal(await bonusOf(U.e, '2026-01-06'), 0);
});

test('the board ranks by score, overall the sum of the day with the best photo; my_day ranks within the shot', async () => {
  const day = await sql(`select user_id, sum(score)::int as total from entries where day = $1 group by user_id
                         having bool_or(status = 'scored' and hidden_at is null)`, [D1]);
  const total = Object.fromEntries(day.map((x) => [x.user_id, x.total]));
  const rows = await board('a');
  assert.deepEqual(rows.map((x) => x.user_id).sort(), Object.keys(total).sort());
  for (const x of rows) {
    assert.equal(x.score, total[x.user_id]);
    assert.equal(x.rank, 1 + rows.filter((y) => y.score > x.score).length);
    assert.equal(x.is_me, x.user_id === U.a);
    assert.equal(x.house, [U.h1, U.h2].includes(x.user_id));
    const [best] = await sql(`select id from entries where user_id = $1 and day = $2 and status = 'scored' and hidden_at is null
                              order by score desc, created_at limit 1`, [x.user_id, D1]);
    assert.equal(x.entry_id, best.id);
  }
  assert.deepEqual(rows.map((x) => x.score), rows.map((x) => x.score).sort((x, y) => y - x));
  assert.ok(!rows.some((x) => x.user_id === U.d)); // only an entry still being judged

  const things = await board('a', 0);
  for (const x of things) {
    const [e] = await sql('select id, score from entries where user_id = $1 and day = $2 and slot = 0', [x.user_id, D1]);
    assert.deepEqual([x.entry_id, x.score], [e.id, e.score]);
  }
  await assert.rejects(board('a', 3), /bad_slot/);

  const mine = await myDay('a');
  assert.deepEqual(mine.map((x) => [x.day.toISOString().slice(0, 10), x.slot, x.entry_id, x.swaps_left, x.hidden]),
    [[D1, 0, S.a0, 0, false], [D1, 2, S.a2, 3, false]]);
  for (const x of mine) {
    const r = await row(x.entry_id);
    assert.deepEqual([x.ai, x.votes, x.bonus, x.score], [r.ai, r.votes, r.bonus, r.score]);
    const higher = (await sql(`select count(*)::int as n from entries where day = $1 and slot = $2 and status = 'scored'
                               and hidden_at is null and score > $3`, [D1, x.slot, r.score]))[0].n;
    assert.equal(x.rank, higher + 1);
  }
  assert.deepEqual(await myDay('e'), []);
});

test('report: a photo is a target with its owner filled in, three people hide it; build 7\'s call still works', async () => {
  await q(U.c, 'select report(target_user => $1, reel_id => $2, comment_id => $3, reason => $4)', [U.d, null, null, 'spam']);
  await assert.rejects(q(U.c, 'select report()'), /bad_report/);
  await assert.rejects(q(U.c, 'select report(entry_id => $1)', [crypto.randomUUID()]), /not_found/);
  const rep = (who) => q(U[who], 'select report(entry_id => $1, reason => $2)', [S.a2, 'not a photo']);
  await rep('b');
  await rep('b');
  await rep('c');
  assert.equal((await row(S.a2)).hidden_at, null); // two people so far
  assert.deepEqual((await sql('select distinct target_user from reports where entry_id = $1', [S.a2])), [{ target_user: U.a }]);
  await rep('d');
  const r = await row(S.a2);
  assert.ok(r.hidden_at);
  assert.equal(r.score, 0);
  const [two] = (await myDay('a')).filter((x) => x.slot === 2);
  assert.deepEqual([two.hidden, two.score, two.rank], [true, 0, null]);
  assert.ok(!(await board('b', 2)).some((x) => x.user_id === U.a));
  await assert.rejects(stars('b', S.a2, 3), /not_found/);
  assert.ok(!(await queue('c')).some((x) => x.a === S.a2));
  assert.deepEqual(await keys('b', [S.a2]), []);
  assert.deepEqual(await keys('a', [S.a2]), [S.a2]); // still the owner's
});

test('the board: the top 100, then my row; people I blocked left out after ranking; locked rows show no photo', async () => {
  // 101 players above everyone, each with three photos and a score of their own.
  await sql(`with p as (insert into auth.users (id) select gen_random_uuid() from generate_series(1, 101) returning id),
                  f as (insert into profiles (id, username, color)
                        select id, 'fan.' || row_number() over (), '#9DB8FF' from p returning id, username)
             insert into entries (user_id, day, slot, photo_key, taken_at, status, ai, stars_sum, stars_n, line)
             select f.id, $1, s, 'k', now(), 'scored', 299 + substr(f.username::text, 5)::int, 500, 100, 'up there.'
             from f, generate_series(0, 2) s`, [D1]);
  assert.equal(await score(S.d0, [0, 0, 0, 0]), 'scored');
  const z = await row(S.d0); // the judge gave it nothing: no head start either, so its score is its bonus alone
  assert.deepEqual([z.ai, z.head_start, z.votes, z.score], [0, 0, 0, z.bonus]);
  let rows = await board('d');
  assert.equal(rows.length, 101);
  assert.deepEqual(rows.slice(0, 100).map((x) => x.rank), Array.from({ length: 100 }, (_, i) => i + 1));
  assert.ok(rows.slice(0, 100).every((x) => x.username.startsWith('fan.') && !x.is_me));
  assert.deepEqual([rows[100].user_id, rows[100].is_me], [U.d, true]);
  assert.ok(rows[100].rank > 101);

  const top = rows[0].user_id;
  await q(U.d, 'insert into blocks (blocker, blocked) values ($1, $2)', [U.d, top]);
  rows = await board('d');
  assert.equal(rows[0].rank, 2); // ranked with everyone, then left out
  assert.ok(!rows.some((x) => x.user_id === top));
  assert.equal(rows.length, 101);

  const locked = await board('e'); // e has no entry
  assert.equal(locked.length, 100);
  assert.ok(locked.every((x) => x.entry_id === null && !x.is_me));
});

test('close: the first read after 21:00 fixes every bonus and adds the day to points, once', async () => {
  const before = await points();
  await sql('select private.close_day($1)', [D1]); // before 21:00: nothing
  await at('2026-12-11T01:59:00Z');
  await board('a');
  assert.deepEqual(await sql('select closed_at from contest_days'), [{ closed_at: null }]);
  assert.deepEqual(await points(), before);
  await at('2026-12-11T01:59:50Z'); // 20:59:50: b's last shot goes in, and the judge answers after the close
  const late = (await enter('b', 2, '2026-12-11T01:59:00Z')).entry_id;

  await at(CLOSED);
  await assert.rejects(enter('a', 1, '2026-12-11T02:00:00Z'), /closed/); // refused, and its close went back with it
  assert.equal((await sql('select closed_at from contest_days'))[0].closed_at, null);
  await board('a');
  assert.ok((await sql('select closed_at from contest_days'))[0].closed_at);

  const totals = await sql('select user_id, sum(score)::int as total from entries where day = $1 group by user_id', [D1]);
  assert.ok(totals.length > 100);
  const after = await points();
  for (const t of totals) assert.equal(after[t.user_id], before[t.user_id] + t.total);
  assert.deepEqual(await sql(`select id from entries e where day = $1 and bonus <> private.bonus(user_id, day)`, [D1]), []);
  assert.ok(after[U.b] > 0 && after[U.h1] > 0);

  await board('b');
  await myDay('c');
  await sql('select private.close_day($1)', [D1]);
  await sql('select private.settle()');
  assert.deepEqual(await points(), after);
  assert.deepEqual(await q(U.a, 'select points, house from profile_cards where id = $1', [U.h1]), [{ points: after[U.h1], house: true }]);

  // Whatever moves a closed day's score moves points with it: a late verdict, a photo put back after reports.
  assert.equal(await score(late), 'scored');
  assert.equal((await points())[U.b], after[U.b] + (await row(late)).score);
  await sql('select private.unhide_entry($1)', [S.a2]);
  assert.equal((await row(S.a2)).hidden_at, null);
  assert.deepEqual(await sql('select count(*)::int as n from reports where entry_id = $1 and handled_at is null', [S.a2]), [{ n: 0 }]);
  assert.equal((await points())[U.a], after[U.a] + (await row(S.a2)).score);
  assert.deepEqual(await points(), await owed());
});

test('after 21:00 entering and voting are closed, but for a dev account, which enters anything from the last 24 hours', async () => {
  await assert.rejects(queue('c'), /closed/);
  await assert.rejects(stars('c', S.a0, 3), /closed/);
  await assert.rejects(enter('dev', 0, '2026-12-10T02:00:00Z'), /not_today/); // 24.5 hours ago
  const dv = await enter('dev', 0, '2026-12-10T03:00:00Z'); // 23.5 hours ago, the day before in New York
  assert.equal((await row(dv.entry_id)).day, D1);
  await score(dv.entry_id);
  assert.ok((await queue('dev')).length > 0);
  const was = await points();
  await stars('dev', S.a0, 5);
  // The day is closed, so what the dev account moves goes straight onto points: theirs, and a's for the vote.
  assert.ok((await points())[U.dev] > 0);
  assert.notEqual((await points())[U.a], was[U.a]);
  assert.deepEqual(await points(), await owed());
  const swap = await enter('dev', 0, '2026-12-10T03:00:00Z'); // a swap takes the old photo's points away
  assert.equal(swap.swaps_left, 2);
  assert.deepEqual(await points(), await owed());
});

test('the next day starts empty, and what build 7 reads is as it was', async () => {
  await at('2026-12-11T15:00:00Z');
  assert.deepEqual(await myDay('a'), []);
  assert.deepEqual(await board('a'), []); // no house pictures for row 14, and nobody has entered
  assert.deepEqual(await sql('select day::text, closed_at is null as open from contest_days order by day'),
    [{ day: D1, open: false }, { day: '2026-12-11', open: true }]);
  assert.equal((await enter('a', 0, '2026-12-11T14:00:00Z')).swaps_left, 3); // a new day, new swaps
  // badges: added at the end by 20261213000000_invites.sql; the columns build 7 reads keep their order.
  const cols = await sql(`select column_name from information_schema.columns where table_name = 'profile_cards' order by ordinal_position`);
  assert.deepEqual(cols.map((x) => x.column_name), ['id', 'username', 'color', 'streak', 'clips_today', 'shots_today', 'points', 'house', 'badges']);
  await q(U.a, 'select * from incoming_requests()');
  assert.deepEqual((await q(U.b, 'select id, username, points from profile_cards where id = $1', [U.a]))[0].id, U.a);
});

test('best shots: six best judged photos, best first; wins are closed-day shots topped; a closed day is on show', async () => {
  const want = await sql(`select id, score from entries where user_id = $1 and status = 'scored' and hidden_at is null
    order by score desc, day desc limit 6`, [U.a]);
  const got = await q(U.c, 'select * from best_shots($1)', [U.a]);
  assert.deepEqual(got.map((r) => r.entry_id), want.map((r) => r.id));
  const [{ n }] = await sql(`select count(*)::int as n from entries m where user_id = $1 and day = $2 and status = 'scored'
    and hidden_at is null and not exists (select 1 from entries o where o.day = m.day and o.slot = m.slot
    and o.status = 'scored' and o.hidden_at is null and o.score > m.score)`, [U.a, D1]);
  assert.ok(got.every((r) => r.wins === n));
  assert.deepEqual(await keys('c', [got[0].entry_id]), [got[0].entry_id]); // c never entered D1, but D1 is closed
  await q(U.a, 'select block_user($1)', [U.c]).catch(() => sql('insert into blocks (blocker, blocked) values ($1, $2)', [U.a, U.c]));
  assert.deepEqual(await q(U.c, 'select * from best_shots($1)', [U.a]), []);
  assert.deepEqual(await keys('c', [got[0].entry_id]), []);
  await assert.rejects(q('', 'select * from best_shots($1)', [U.a]), /not_signed_in/);
});

test('faces: a face photo goes to friends only and still ranks; "I\'m in this photo" from someone who sees it takes it down', async () => {
  await at('2026-12-11T15:00:00Z');
  const T = '2026-12-11T14:00:00Z';
  await sql('delete from friendships where $1 in (user_a, user_b)', [U.d]);
  const [lo, hi] = [U.d, U.e].sort();
  await sql(`insert into friendships (user_a, user_b, requested_by, status) values ($1, $2, $1, 'accepted')`, [lo, hi]);
  await sql('update profile_private set ai_consent_at = now() where id = any($1)', [[U.d, U.e, U.b]]);
  const face = (await enter('d', 1, T)).entry_id;
  assert.equal((await q('service', 'select score_entry($1, 9, 9, 9, 9, $2, null, null, true) as s', [face, 'good light.']))[0].s, 'scored');
  const plain = {};
  for (const who of ['e', 'b']) { // a friend and a stranger, each with a photo in so today is unlocked
    plain[who] = (await enter(who, 1, T)).entry_id;
    await score(plain[who], [1, 1, 1, 1]);
  }
  assert.equal((await myDay('d')).find((x) => x.slot === 1).face, true);
  assert.deepEqual(await keys('d', [face]), [face]);
  assert.deepEqual(await keys('e', [face]), [face]);
  assert.deepEqual(await keys('b', [face]), []);
  const on = async (who) => (await board(who, 1)).find((x) => x.user_id === U.d);
  const friend = await on('e');
  const stranger = await on('b');
  assert.deepEqual([friend.entry_id, friend.friends_only], [face, false]);
  assert.deepEqual([stranger.entry_id, stranger.friends_only, stranger.line], [null, true, 'good light.']);
  assert.deepEqual([stranger.rank, stranger.score], [friend.rank, friend.score]); // it ranks the same for everyone
  assert.ok((await queue('e')).some((c) => c.a === face));
  assert.ok(!(await queue('b')).some((c) => c.a === face));
  await assert.rejects(stars('b', face, 5), /not_found/);
  const best = async (who) => (await q(U[who], 'select * from best_shots($1)', [U.d])).some((r) => r.entry_id === face);
  assert.deepEqual([await best('e'), await best('b')], [true, false]);

  const said = "I'm in this photo";
  const report = (who, id) => q(U[who], 'select report(entry_id => $1, reason => $2)', [id, said]);
  await report('b', face); // a stranger cannot see it, so cannot take it down
  assert.equal((await row(face)).hidden_at, null);
  await report('d', plain.b); // no face in that one: an ordinary report
  assert.equal((await row(plain.b)).hidden_at, null);
  await report('e', face);
  assert.notEqual((await row(face)).hidden_at, null);
  assert.equal((await row(face)).score, 0);
});

test('Daily Replay: only my finished entries, tied ranks, history across midnight and no early results', async () => {
  const replay = async (who, day = null) => (await q(U[who] ?? '', 'select daily_replay($1) as r', [day]))[0].r;
  await assert.rejects(replay('signed-out'), /not_signed_in/);
  const day = '2026-12-11';
  assert.deepEqual(await replay('e', day), { day, pending: true });
  const before = await replay('b');
  assert.equal(before.day, D1);
  const note = { title: 'Soft light.', body: 'The reflection doubles the light.', x: 32, y: 44 };
  await sql('update entries set replay_note=$1 where user_id=$2 and day=$3', [note, U.b, day]);
  await at('2026-12-12T02:00:00Z');
  const r = await replay('b');
  const them = await replay('e');
  assert.equal(r.day, day);
  assert.equal(r.older, D1);
  assert.equal(r.newer, null);
  assert.equal(r.players, 2);
  assert.equal(r.shots.length, 1);
  assert.equal(r.shots[0].entrants, 2);
  assert.equal(r.shots[0].rank, 1);
  assert.equal(r.rank, them.rank);
  assert.equal(r.total, r.shots[0].score);
  assert.equal(r.total, (await board('b')).find(x => x.is_me).score);
  assert.deepEqual(r.shots[0].note, note);
  assert.equal(them.shots[0].note, null);
  assert.ok(r.shots[0].prompt);
  assert.deepEqual((await replay('d', day)).shots, []); // hidden
  assert.deepEqual((await replay('a', day)).shots, []); // unjudged
  assert.equal((await replay('b', D1)).newer, day);
  await at('2026-12-12T15:00:00Z');
  assert.deepEqual(await replay('b', day), r);
  assert.deepEqual(await replay('b'), r);
});

test('board pages continue through ties beyond 100, without leaking blocked or friends-only shots', async () => {
  await at('2026-12-12T15:00:00Z');
  const ids = Array.from({ length: 127 }, () => crypto.randomUUID()).sort();
  await sql('insert into auth.users(id) select unnest($1::uuid[])', [ids]);
  await sql(`insert into profiles(id, color, username) select id, '#123456', 'test.' || row_number() over () from unnest($1::uuid[]) id`, [ids]);
  await myDay('b');
  await sql(`insert into entries(user_id, day, slot, photo_key, taken_at, status, face)
    select id, '2026-12-12', 0, id::text, now(), 'scored', true from unnest($1::uuid[]) id`, [ids]);
  const me = ids.at(-1);
  await sql('insert into blocks(blocker, blocked) values ($1, $2)', [me, ids[0]]);
  const page = (slot, start) => q(me, 'select * from board_page($1, $2)', [slot, start]);
  for (const slot of [null, 0]) {
    const rows = (await Promise.all([0, 50, 100, 150].map(start => page(slot, start)))).flat();
    assert.deepEqual(rows.map(r => r.user_id), ids.slice(1));
    assert.ok(rows.every((r,i) => Number(r.position_no) === i+1 && Number(r.my_position) === 126 &&
      Number(r.visible_count) === 126 && r.rank === 1 && (r.is_me ? !!r.entry_id : r.friends_only && !r.entry_id)));
  }
  const profile = id => q(me, 'select * from board_page(0, only_user => $1)', [id]);
  assert.deepEqual(await profile(ids[0]), []);
  const [deep] = await profile(ids[111]);
  assert.equal(deep.user_id, ids[111]);
  assert.equal(deep.entry_id, null);
  assert.equal(Number(deep.position_no), 111);
  assert.deepEqual(await page(1, 0), []);
  await assert.rejects(page(3, 0), /bad_slot/);
  await assert.rejects(page(null, -1), /bad_offset/);
});

test('the streak counts a day with a shot or a daily reel; a refused or hidden photo is no shot', async () => {
  // The test's clock is behind the real one, so "today" here is the contest's day (20261217000000_streak_shots.sql).
  await at('2026-12-16T15:00:00Z');
  await sql('delete from entries where user_id = $1', [U.c]);
  const shot = (day, slot, status = 'scored') =>
    sql(`insert into entries (user_id, day, slot, photo_key, taken_at, status) values ($1, $2, $3, 'k', now(), $4) returning id`, [U.c, day, slot, status]);
  const streak = async () => (await q(U.c, 'select my_streak() as n'))[0].n;
  const [{ id: today }] = await shot('2026-12-16', 0, 'scoring'); // counts before the judge has seen it
  await shot('2026-12-15', 0);
  await shot('2026-12-15', 1); // two on one day are one day
  await shot('2026-12-14', 0, 'refused');
  await shot('2026-12-13', 0);
  assert.equal(await streak(), 2);
  await sql(`insert into reels (user_id, day, kind, genre, video_key, poster_key) values ($1, '2026-12-14', 'daily', 'recap', 'v', 'p')`, [U.c]);
  assert.equal(await streak(), 4); // the reel fills the 14th
  await sql('update entries set hidden_at = now() where id = $1', [today]);
  assert.equal(await streak(), 3); // yesterday still holds it
  await at('2026-12-17T15:00:00Z');
  assert.equal(await streak(), 0);
});
