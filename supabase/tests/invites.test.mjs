// Invites and badges (20261213000000_invites.sql), checked against the real migrations in PGlite, as contest.test.mjs.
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
// old: joined in the test weeks. dev: Konrad. n1..n4: just joined. late: joined a month ago.
const U = Object.fromEntries(['old', 'dev', 'n1', 'n2', 'n3', 'n4', 'late', 'house'].map((k) => [k, crypto.randomUUID()]));

const sql = async (text, params = []) => (await db.query(text, params)).rows;
const q = (who, text, params = []) =>
  db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [who]);
    await tx.exec('set local role authenticated');
    return (await tx.query(text, params)).rows;
  });
const invite = async (who) => (await q(U[who], 'select * from my_invite()'))[0];
const redeem = (who, code) => q(U[who], 'select redeem_invite($1) as name', [code]).then((r) => r[0].name);
const badges = async (who, as = 'old') => (await q(U[as], 'select badges from profile_cards where id = $1', [U[who]]))[0]?.badges;
const friends = async (a, b) =>
  (await sql(`select status from friendships where user_a = least($1::uuid, $2::uuid) and user_b = greatest($1::uuid, $2::uuid)`, [U[a], U[b]]))[0]?.status;

before(async () => {
  await db.exec(PRELUDE);
  const dir = new URL('../migrations/', import.meta.url);
  for (const f of readdirSync(dir).sort()) await db.exec(readFileSync(new URL(f, dir), 'utf8'));
  for (const [k, id] of Object.entries(U)) {
    await sql('insert into auth.users (id) values ($1)', [id]);
    await q(id, `select create_profile($1, '2000-01-01', 'America/New_York')`, [`user.${k}`]);
  }
  await sql(`update profiles set created_at = '2026-12-05T12:00:00Z' where id = any($1)`, [[U.old, U.dev, U.house]]);
  await sql(`update profiles set created_at = now() - interval '30 days' where id = $1`, [U.late]);
  await sql('update profile_private set dev = true where id = $1', [U.dev]);
  await sql('update profiles set house = true where id = $1', [U.house]);
});

test('badges: beta for the test weeks, dev for the dev account, none for a house player or someone new', async () => {
  assert.deepEqual(await badges('old'), ['beta']);
  assert.deepEqual(await badges('dev'), ['dev', 'beta']);
  assert.deepEqual(await badges('house'), []);
  assert.deepEqual(await badges('n1'), []);
  // The cutoff is midnight New York on 2026-12-12.
  await sql(`update profiles set created_at = '2026-12-12T04:59:00Z' where id = $1`, [U.old]);
  assert.deepEqual(await badges('old'), ['beta']);
  await sql(`update profiles set created_at = '2026-12-12T05:00:00Z' where id = $1`, [U.old]);
  assert.deepEqual(await badges('old'), []);
  await sql(`update profiles set created_at = '2026-12-05T12:00:00Z' where id = $1`, [U.old]);
});

test('a code is six plain characters, the same every time, and nobody can write the count or the code', async () => {
  const mine = await invite('old');
  assert.match(mine.code, /^[A-HJKMNP-Z2-9]{6}$/);
  assert.equal((await invite('old')).code, mine.code);
  assert.deepEqual([mine.invites, mine.invited_by, mine.can_redeem], [0, null, false]); // joined in the test weeks: no code to enter
  assert.equal((await invite('late')).can_redeem, false); // joined too long ago
  assert.equal((await invite('n1')).can_redeem, true);
  await assert.rejects(q(U.old, 'update profiles set invites = 9 where id = $1', [U.old]), /permission denied/);
  await assert.rejects(q(U.old, `update profile_private set invite_code = 'AAAAAA' where id = $1`, [U.old]), /permission denied/);
  await assert.rejects(q(U.old, 'update profile_private set invited_by = $1 where id = $1', [U.old]), /permission denied/);
  await assert.rejects(q(U.house, 'select * from my_invite()'), /no_profile/);
});

test('entering a code: friends at once, the count goes up, once only, and the badges follow', async () => {
  const { code } = await invite('old');
  assert.equal(await redeem('n1', ` ${code.toLowerCase().slice(0, 3)}-${code.toLowerCase().slice(3)} `), 'user.old'); // as typed
  assert.equal(await friends('old', 'n1'), 'accepted');
  assert.deepEqual(await badges('old'), ['beta', 'invite']);
  const after = await invite('n1');
  assert.deepEqual([after.invited_by, after.can_redeem], ['user.old', false]);
  await assert.rejects(redeem('n1', code), /already_invited/);
  await assert.rejects(redeem('n1', (await invite('n2')).code), /already_invited/);
  await redeem('n2', code);
  assert.deepEqual(await badges('old'), ['beta', 'invite']);
  await redeem('n3', code);
  assert.deepEqual(await badges('old'), ['beta', 'crew']);
  assert.equal((await invite('old')).invites, 3);
});

test('refused: a wrong code, your own, the code of someone you invited, and too long after joining', async () => {
  await assert.rejects(redeem('n4', 'ZZZZZZ'), /bad_code/);
  await assert.rejects(redeem('n4', ''), /bad_code/);
  await assert.rejects(redeem('n4', (await invite('n4')).code), /own_code/);
  await assert.rejects(redeem('late', (await invite('old')).code), /too_late/);
  await assert.rejects(redeem('old', (await invite('n4')).code), /too_late/); // here since the test weeks
  // Two new people cannot invite each other: late (now new) joins with n4's code, so n4 cannot use late's.
  await sql(`update profiles set created_at = now() where id = $1`, [U.late]);
  await redeem('late', (await invite('n4')).code);
  await assert.rejects(redeem('n4', (await invite('late')).code), /own_code/);
  assert.equal((await invite('n4')).invites, 1);
});

test('a username works as a code, with or without the @ and in any case; a house player\'s does not', async () => {
  const [a, b, c] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
  for (const [id, name] of [[a, 'name.a'], [b, 'name.b'], [c, 'name.c']]) {
    await sql('insert into auth.users (id) values ($1)', [id]);
    await q(id, `select create_profile($1, '2000-01-01', 'UTC')`, [name]);
  }
  await assert.rejects(q(a, 'select redeem_invite($1)', ['@user.house']), /bad_code/);
  await assert.rejects(q(a, 'select redeem_invite($1)', ['@name.a']), /own_code/);
  assert.equal((await q(a, 'select redeem_invite($1) as name', [' @Name.C ']))[0].name, 'name.c');
  assert.equal((await q(b, 'select redeem_invite($1) as name', ['name.c']))[0].name, 'name.c');
  assert.equal((await q(c, 'select invites from my_invite()'))[0].invites, 2);
  assert.equal((await sql('select count(*)::int as n from friendships where $1 in (user_a, user_b) and status = $2', [c, 'accepted']))[0].n, 2);
});

test('a blocked pair\'s code is refused, either way round, and counts for nobody; a pending request turns into friends', async () => {
  const [x, y, z] = [crypto.randomUUID(), crypto.randomUUID(), crypto.randomUUID()];
  for (const [id, name] of [[x, 'new.x'], [y, 'new.y'], [z, 'new.z']]) {
    await sql('insert into auth.users (id) values ($1)', [id]);
    await q(id, `select create_profile($1, '2000-01-01', 'UTC')`, [name]);
  }
  const code = (await q(x, 'select code from my_invite()'))[0].code;
  await sql('insert into blocks (blocker, blocked) values ($1, $2)', [x, y]);
  await assert.rejects(q(y, 'select redeem_invite($1)', [code]), /bad_code/);
  await assert.rejects(q(y, 'select redeem_invite($1)', ['@new.x']), /bad_code/);
  await assert.rejects(q(x, 'select redeem_invite($1)', ['new.y']), /bad_code/);
  assert.equal((await q(x, 'select invites from my_invite()'))[0].invites, 0);
  assert.equal((await sql('select count(*)::int as n from friendships where $1 in (user_a, user_b)', [y]))[0].n, 0);
  assert.equal((await q(y, 'select redeem_invite($1) as name', ['new.z']))[0].name, 'new.z'); // their one code is not used up
  await q(z, 'select request_friend($1)', [x]);
  await q(z, 'select redeem_invite($1)', [code]);
  assert.equal((await sql('select status from friendships where $1 in (user_a, user_b) and $2 in (user_a, user_b)', [z, x]))[0].status, 'accepted');
  assert.equal((await q(x, 'select invites from my_invite()'))[0].invites, 1);
});

test('badges_of: a list of people at once, for the board', async () => {
  const rows = await q(U.n1, 'select * from badges_of($1)', [[U.old, U.dev, U.n1]]);
  const by = Object.fromEntries(rows.map((r) => [r.id, r.badges]));
  assert.deepEqual(by[U.old], ['beta', 'crew']);
  assert.deepEqual(by[U.dev], ['dev', 'beta']);
  assert.deepEqual(by[U.n1], []);
  await assert.rejects(db.transaction(async (tx) => {
    await tx.exec('set local role anon');
    await tx.query('select * from badges_of($1)', [[U.old]]);
  }), /permission denied/);
});
