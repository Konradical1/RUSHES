// Makes the house players (supabase/house/players.json): labelled characters that enter every day so the board is
// never empty. Each gets an auth user nobody can sign in as (no password), a profile with house = true, and its
// pictures posted to /contest/house, which scores each one with the same judge as anyone's entry and files it in
// house_photos. The server turns that pool into the day's entries the first time a day is read (private.open_day);
// a player with no picture for a day's shot simply sits that shot out. Safe to run again: pictures already in
// house_photos are skipped (each new one is four Haiku calls, about a seventh of a cent).
//
// Pictures: supabase/house/photos/{username}/{n}-{slot}.jpg, n the shot list's row, slot 0 thing, 1 place, 2 moment;
// a JPEG of at most 2 MB, made by supabase/house/make-pictures.mjs: AI-made with no people in them, gitignored
// (docs/licensing/assets.md).
// Run it after both contest migrations and the contest function are deployed (the judge reads the shot's words
// from the live shots table). Any time is fine: every contest call runs open_day, which adds a house picture still
// missing from today's entries, so one seeded mid-day comes in at the next call.
//
//   node supabase/seed-house.mjs --check     checks players.json and the pictures, touches nothing
//   SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=... node supabase/seed-house.mjs [--redo]
//   --redo scores every picture again, the ones already in house_photos included.
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';

const here = join(import.meta.dirname, 'house');
const MAX_BYTES = 2_097_152; // base64 of this is just under the function's 2.8 M characters
const NAME = /^[a-z0-9._]{3,20}$/; // the profiles rule

const problems = [];
const players = JSON.parse(readFileSync(join(here, 'players.json'), 'utf8'));
const names = new Set();
for (const p of players) {
  if (!NAME.test(p.username ?? '')) problems.push(`${p.username}: username must match ${NAME}`);
  if (names.has(p.username)) problems.push(`${p.username}: listed twice`);
  names.add(p.username);
  if (!/^#[0-9A-F]{6}$/.test(p.color ?? '')) problems.push(`${p.username}: color must be #RRGGBB`);
  if (!p.about || !p.look) problems.push(`${p.username}: needs about and look`);
}

// Every picture on disk, as {username, n, slot, file}.
const pictures = [];
const photos = join(here, 'photos');
for (const dir of existsSync(photos) ? readdirSync(photos) : []) {
  if (dir.startsWith('.') || !statSync(join(photos, dir)).isDirectory()) continue;
  if (!names.has(dir)) { problems.push(`photos/${dir}: no such player in players.json`); continue; }
  for (const f of readdirSync(join(photos, dir))) {
    if (f.startsWith('.')) continue;
    const m = /^(\d{1,3})-([012])\.jpg$/.exec(f);
    const file = join(photos, dir, f);
    if (!m) { problems.push(`photos/${dir}/${f}: name it {n}-{slot}.jpg`); continue; }
    const head = readFileSync(file).subarray(0, 3);
    if (head[0] !== 0xff || head[1] !== 0xd8 || head[2] !== 0xff) problems.push(`photos/${dir}/${f}: not a JPEG`);
    else if (statSync(file).size > MAX_BYTES) problems.push(`photos/${dir}/${f}: over 2 MB`);
    else pictures.push({ username: dir, n: Number(m[1]), slot: Number(m[2]), file });
  }
}

// How full each day's boards will be: per row n, how many house players enter each slot.
const days = new Map();
for (const { n, slot } of pictures) {
  const d = days.get(n) ?? [0, 0, 0];
  d[slot] += 1;
  days.set(n, d);
}
console.log(`${players.length} players, ${pictures.length} pictures.`);
for (const [n, [a, b, c]] of [...days].sort((x, y) => x[0] - y[0])) console.log(`  row ${n}: thing ${a}, place ${b}, moment ${c}`);
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
if (process.argv.includes('--check')) process.exit(0);

const { SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key } = process.env;
if (!url || !key) {
  console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (or pass --check).');
  process.exit(1);
}

async function call(method, path, body) {
  const res = await fetch(`${url}${path}`, {
    method,
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates' },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  return { ok: res.ok, status: res.status, text, json: () => (text ? JSON.parse(text) : null) };
}
async function must(method, path, body) {
  const r = await call(method, path, body);
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${r.text}`);
  return r.json();
}

const { users } = await must('GET', '/auth/v1/admin/users?per_page=1000');
const ids = {};
for (const p of players) {
  // was: the name a player was made under, which its sign-in row still carries, so a rename keeps the same player.
  const email = `rushes-house-${(p.was ?? p.username).replaceAll('.', '-')}@example.com`;
  // No password and no Apple or Google identity: nobody signs in as a house player.
  ids[p.username] = (users.find((u) => u.email === email) ?? (await must('POST', '/auth/v1/admin/users', { email, email_confirm: true }))).id;
}
// A real person may already have one of these names: then the insert fails here and the name changes in players.json.
await must('POST', '/rest/v1/profiles', players.map((p) => ({ id: ids[p.username], username: p.username, color: p.color, house: true })));

const done = new Set(
  (await must('GET', `/rest/v1/house_photos?select=user_id,n,slot&user_id=in.(${Object.values(ids).join(',')})`))
    .map((r) => `${r.user_id}/${r.n}/${r.slot}`),
);
const todo = pictures.filter((p) => process.argv.includes('--redo') || !done.has(`${ids[p.username]}/${p.n}/${p.slot}`));
console.log(`${todo.length} to score, about $${(todo.length * 0.002).toFixed(2)} of Haiku.`);

// One at a time: each is a judge call, and a refusal (a face, say) should not stop the rest.
let failed = 0;
for (const p of todo) {
  const where = `${p.username} ${p.n}-${p.slot}`;
  const r = await call('POST', '/functions/v1/contest/house', {
    user_id: ids[p.username], n: p.n, slot: p.slot, jpeg: readFileSync(p.file).toString('base64'),
  });
  if (r.ok) console.log(`${where}: ${r.json().ai}, "${r.json().line}"`);
  else {
    failed += 1;
    console.error(`${where}: ${r.status} ${r.text}`);
  }
}
console.log(`house players ready: ${todo.length - failed} scored, ${failed} not.`, ids);
if (failed) process.exit(1);
