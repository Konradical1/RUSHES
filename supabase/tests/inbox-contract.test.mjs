// The day inbox's three sides run together once: the phone's own make.ts (sendDay, noteNow, make), the media function's
// own index.ts and the worker's own lib.mjs (inboxPass, handleJob), against the real migrations in PGlite. Only the edges
// are stand-ins: the Supabase client (rpc runs the SQL function the way PostgREST does, as the caller's role), R2 (a Map
// that takes a PUT only with the headers it was signed with), Photos, the phone's files and the engine's runs.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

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
const sql = async (text, params = []) => (await db.query(text, params)).rows;

// supabase-js rpc(name, args) as PostgREST answers it for `who` (a user id, or 'service'): the named arguments read from
// the JSON body with the function's own types, a set's rows as an array, one row as an object, anything else as its bare
// JSON value; a raised exception as { error: { message, code } }.
const pending = new Set();
const rpc = (who) => (name, args = {}) => {
  const p = (async () => {
    const [f] = await sql(`select p.proretset as set, t.typtype, t.typname, p.proargnames[1:p.pronargs] as names,
        array(select format_type(a, null) from unnest(p.proargtypes::oid[]) with ordinality u(a, i) order by i) as types
      from pg_proc p join pg_type t on t.oid = p.prorettype where p.pronamespace = 'public'::regnamespace and p.proname = $1`, [name]);
    const keys = Object.keys(args);
    if (!f || keys.some((k) => !f.names?.includes(k))) return { data: null, error: { code: 'PGRST202', message: `no ${name}(${keys})` } };
    const from = keys.length ? `json_to_record($1::json) as a(${keys.map((k) => `"${k}" ${f.types[f.names.indexOf(k)]}`).join(', ')})` : '(select) a';
    const call = `public.${name}(${keys.map((k) => `"${k}" := a."${k}"`).join(', ')})`;
    const text = f.typname === 'void' ? `select null::json as v from ${from}, lateral (select ${call}) r`
      : f.set ? `select coalesce(json_agg(r), '[]') as v from ${from}, lateral ${call} r`
      : f.typtype === 'c' ? `select to_json(r) as v from ${from}, lateral ${call} r`
      : `select to_json(${call}) as v from ${from}`;
    try {
      const rows = await db.transaction(async (tx) => {
        await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [who === 'service' ? '' : who]);
        await tx.exec(`set local role ${who === 'service' ? 'service_role' : 'authenticated'}`);
        return (await tx.query(text, keys.length ? [JSON.stringify(args)] : [])).rows;
      });
      return { data: rows[0].v, error: null };
    } catch (e) {
      return { data: null, error: { message: e.message, code: e.code } };
    }
  })();
  pending.add(p);
  return p.finally(() => pending.delete(p));
};
const settle = async () => { while (pending.size) await Promise.all(pending); }; // what the phone fired and forgot

// R2: a PUT lands only at a key that was signed, with the signed headers sent as signed and a body of the signed length.
const bucket = new Map(); // key -> bytes
const signed = new Map(); // url -> { method, key, headers }
const r2 = {
  presign: async (method, key, seconds, headers = {}) => {
    const url = `https://r2.test/${key}?X-Amz-Expires=${seconds}&n=${signed.size}`;
    signed.set(url, { method, key, headers });
    return url;
  },
  remove: async (key) => void bucket.delete(key),
  head: async (key) => bucket.get(key) ?? null,
};

// The phone: its files, Photos, storage, AppState and its two ways to the backend.
const files = new Map(); // cache uri -> bytes
const exports = [];
let made = 0;
const AppState = { currentState: 'active', addEventListener: () => ({ remove() {} }) };
class File {
  constructor(uri) { this.uri = uri; }
  get size() { return files.get(this.uri) ?? 0; }
  delete() { if (!files.delete(this.uri)) throw new Error('gone'); }
  async upload(url, o) {
    const s = signed.get(url);
    const ok = s && s.method === o.httpMethod && Object.entries(s.headers).every(([k, v]) => o.headers?.[k] === v)
      && (s.headers['content-length'] ?? String(this.size)) === String(this.size);
    if (ok) bucket.set(s.key, this.size);
    return { status: ok ? 200 : 403 };
  }
}
const ready = (id, ext, bytes, preset) => {
  exports.push(id);
  const uri = `/cache/${id}.${++made}`;
  files.set(uri, bytes);
  return { uri, ext, bytes, preset, ms: 1, w: 1080, h: 1920, seconds: 1 };
};
const SIZE = { p1: 3000, c1: 5000, c2: 7000 };
const Photos = {
  app: 'contract',
  describe: (id) => ({ ext: id[0] === 'p' ? 'HEIC' : 'MOV', seconds: id === 'c2' ? 90 : 8, w: 1080, h: 1920, bytes: SIZE[id] }),
  fetchPhoto: async (id) => ready(id, 'heic', SIZE[id], null),
  exportVideo: async (id) => ready(id, 'mov', SIZE[id], 'p'),
};
const kept = new Map();
const AsyncStorage = { getItem: async (k) => kept.get(k) ?? null, setItem: async (k, v) => void kept.set(k, v), removeItem: async (k) => void kept.delete(k) };

// The media function, called as supabase.functions.invoke does (call() in mobile/src/lib/supabase.ts): its { error } thrown.
let media;
const call = async (route, body) => {
  const res = await media(new Request(`https://edge.test/functions/v1/${route}`, {
    method: 'POST', headers: { Authorization: `Bearer ${me}` }, body: JSON.stringify(body),
  }));
  const json = await res.json();
  if (!res.ok) throw new Error(json.error);
  return json;
};
let me; // the signed-in user: the phone's session, and the token the media function is handed
const phone = { rpc: (...a) => rpc(me)(...a) };

const FAKES = {
  'react-native': "export const AppState = globalThis.fake.AppState; export const Platform = { OS: 'ios' };",
  'expo-file-system': 'export const { File, Directory, Paths } = globalThis.fake;',
  'expo-notifications': 'export const scheduleNotificationAsync = async () => null, cancelScheduledNotificationAsync = async () => {}, SchedulableTriggerInputTypes = {};',
  '../../modules/photos': 'export default globalThis.fake.Photos;',
  './supabase': 'export const { call, supabase } = globalThis.fake;',
  '@react-native-async-storage/async-storage': 'export default globalThis.fake.AsyncStorage;',
  // The rules as they are, with the day inbox on (it ships off).
  './rules': `export * from '${new URL('../../mobile/src/lib/rules.ts', import.meta.url).href}'; export const PREPARE_DAY = true;`,
  'npm:@supabase/supabase-js@2.119.0': 'export const createClient = globalThis.fake.createClient;',
  '../_shared/s3.ts': 'export const { presign, remove, head } = globalThis.fake.r2;',
};
registerHooks({
  resolve: (spec, ctx, next) =>
    spec in FAKES ? { url: `fake:${spec}`, shortCircuit: true }
    : ctx.parentURL?.endsWith('/make.ts') && /^\.\/\w+$/.test(spec) ? next(`${spec}.ts`, ctx)
    : next(spec, ctx),
  load: (url, ctx, next) => (url.startsWith('fake:') ? { format: 'module', source: FAKES[url.slice(5)], shortCircuit: true } : next(url, ctx)),
});
Object.assign(globalThis, {
  __DEV__: false,
  Deno: { env: { get: (k) => ({ SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon' })[k] }, serve: (h) => { media = h; } },
  fake: {
    AppState, File, Directory: class { delete() {} }, Paths: { cache: '/cache' }, Photos, AsyncStorage, call, supabase: phone, r2,
    // The media function's client, acting as the caller its token names.
    createClient: (_url, _key, o) => {
      const token = o.global.headers.Authorization.replace(/^Bearer /, '');
      return { auth: { getUser: async () => ({ data: { user: { id: token } } }) }, rpc: rpc(token) };
    },
  },
});
await import('../functions/media/index.ts');
const { make, noteNow, sendDay } = await import('../../mobile/src/lib/make.ts');
const { handleJob, inboxPass } = await import('../../engine/worker/lib.mjs');

// The worker: its service-role client (rpc as above; its table reads and stage writes answered without the database, the
// genre lookup with the seeded 'recap'), R2 through its own calls, and the engine's two runs.
const engine = await mkdtemp(path.join(os.tmpdir(), 'rushes-contract-'));
after(() => rm(engine, { recursive: true, force: true }));
await mkdir(path.join(engine, 'out'));
const answer = (table) => ({ data: table === 'genres' ? [{ id: 'recap' }] : table === 'profile_private' ? { liked_styles: null } : [], error: null });
const from = (table) => { const c = new Proxy({}, { get: (_, k) => (k === 'then' ? (res) => res(answer(table)) : () => c) }); return c; };
const gets = [];
const s3 = {
  head: async (key) => bucket.get(key) ?? null,
  get: async (key, file, bytes) => {
    gets.push(key);
    if (!bucket.has(key)) throw new Error('storage answered 404');
    if (bytes != null && bucket.get(key) !== bytes) return false;
    await writeFile(file, Buffer.alloc(bucket.get(key)));
    return true;
  },
  put: async (key, file) => void bucket.set(key, (await stat(file)).size),
  del: async (key) => void bucket.delete(key),
};
const rounds = [], ran = [];
const run = async (cmd, args, opts) => {
  if (cmd !== process.execPath) return writeFile(args.at(-1), 'jpg'); // ffmpeg's poster
  const list = await Promise.all((await readdir(args[2])).sort().map(async (f) => [f, (await stat(path.join(args[2], f))).size]));
  if (args[1] === 'notes') return rounds.push(list), opts.onLine(JSON.stringify({ notes: list.length, cached: 0, usd: 0.05, skipped: [] }));
  ran.push(list);
  const name = args[args.indexOf('--name') + 1];
  await writeFile(path.join(engine, 'out', `${name}-recap-cut.json`), JSON.stringify({ sub: 'cut', title: 'A Day', seconds: 20, usd: 0.1, music_credit: null, shown: list.map(([f]) => f) }));
  await writeFile(path.join(engine, 'out', `${name}-recap-cut.mp4`), 'mp4');
};
const worker = { db: { rpc: rpc('service'), from }, s3, run, engine, log: () => {} };
const st = { since: new Map(), tried: new Set(), last: new Map(), trashed: 0, heads: new Map() };

const rows = () => sql(`select id, client_key, kind, ext, bytes::int, status, usd::float8, used_at, gone_at from inbox where user_id = $1 order by taken_at`, [me]);

test('the day inbox end to end: off as shipped; then sent before the tap, checked in, noted, used by the job, deleted', async () => {
  await db.exec(PRELUDE);
  const dir = new URL('../migrations/', import.meta.url);
  for (const f of readdirSync(dir).sort()) await db.exec(readFileSync(new URL(f, dir), 'utf8'));
  me = crypto.randomUUID();
  await sql('insert into auth.users (id) values ($1)', [me]);
  assert.equal((await phone.rpc('create_profile', { username: 'inbox.walk', birthday: '2000-01-01', tz: 'America/Los_Angeles' })).error, null);
  await sql('update profile_private set ai_consent_at = now() where id = $1', [me]);
  const t = Date.now();
  const roll = [
    { id: 'p1', kind: 'photo', at: t - 3 * 60e3, duration: null },
    { id: 'c1', kind: 'video', at: t - 2 * 60e3, duration: 8000 },
    { id: 'c2', kind: 'video', at: t - 60e3, duration: 90_000 }, // over LONG_CLIP_S: it waits for the tap
  ];

  // Off as shipped (inbox_per_day 0): the phone hears it from one call before any export; the worker has nothing to do.
  await sendDay(me, roll, roll, 0);
  await inboxPass(worker, st);
  assert.deepEqual([exports, [...bucket.keys()], await rows()], [[], [], []]);

  // The yes (the app writes prepare_at on its own row) and the switch on: the photo and the short clip go ahead.
  assert.equal((await rpc(me)('inbox_note_now')).error.message, 'inbox_off');
  await sql(`update settings set value = '24' where key = 'inbox_per_day'`);
  await db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [me]);
    await tx.exec('set local role authenticated');
    await tx.query('update profile_private set prepare_at = now() where id = auth.uid()');
  });
  await sendDay(me, roll, roll, 0);
  let [p1, c1] = await rows();
  assert.deepEqual([p1.kind, p1.ext, p1.bytes, p1.status, c1.kind, c1.ext, c1.bytes, c1.status], ['photo', 'heic', 3000, 'signed', 'video', 'mov', 5000, 'signed']);
  assert.deepEqual(Object.fromEntries(bucket), { [`raw/${me}/inbox/${p1.id}`]: 3000, [`raw/${me}/inbox/${c1.id}`]: 5000 });
  assert.deepEqual(exports, ['p1', 'c1']);

  // The style screen opens (inbox_note_now): one worker pass finds both, keeps a copy, and notes them in a round of two.
  const spent0 = Number((await sql('select private.spent_today() as s'))[0].s);
  noteNow();
  await settle();
  await inboxPass(worker, st);
  [p1, c1] = await rows();
  assert.deepEqual([p1.status, p1.usd, c1.status, c1.usd], ['noted', 0.025, 'noted', 0.025]);
  assert.deepEqual(rounds, [[[`${p1.id}.heic`, 3000], [`${c1.id}.mov`, 5000]].sort()]);
  assert.equal(+(Number((await sql('select private.spent_today() as s'))[0].s) - spent0).toFixed(4), 0.01); // 2 x 2 cent estimate -> 5 cents
  assert.deepEqual((await readdir(path.join(engine, 'cache', 'inbox', me))).sort(), [`${c1.id}.mov`, `${p1.id}.heic`].sort());

  // The tap: the job points at both inbox rows and only the long clip is got ready and sent, under the job's own key.
  exports.length = 0;
  const day = (await sql('select private.today($1)::text as d', [me]))[0].d;
  const job = await make('daily', 'auto', roll, day, () => {}, () => true);
  await settle();
  assert.deepEqual([job.status, job.sent, exports], ['queued', 3, ['c2']]);
  const [queued] = await sql('select items, phone from jobs where id = $1', [job.id]);
  assert.deepEqual(queued.items.map((it) => [it.n, it.kind, it.ext, it.bytes, it.inbox ?? null]),
    [[1, 'photo', 'heic', 3000, p1.id], [2, 'video', 'mov', 5000, c1.id], [3, 'video', 'mov', 7000, null]]);
  assert.deepEqual(queued.phone.inbox, { asked: 2, took: 2, why: null });
  assert.equal(bucket.get(`raw/${me}/${job.id}/03.mov`), 7000);

  // The worker makes it: the two inbox items from its own copies, the clip from R2; the clip's object goes, the inbox's stay.
  const claimed = (await rpc('service')('claim_job', { worker: 'contract' })).data;
  assert.equal(claimed.id, job.id);
  assert.deepEqual(gets.length, 2); // the pass's copies
  gets.length = 0;
  const res = await handleJob(claimed, worker);
  assert.equal(res.ok, true, res.error);
  assert.deepEqual(gets, [`raw/${me}/${job.id}/03.mov`]);
  assert.deepEqual(ran, [[['01.heic', 3000], ['02.mov', 5000], ['03.mov', 7000]]]);
  const [done] = await sql('select status, report from jobs where id = $1', [job.id]);
  assert.equal(done.status, 'done');
  assert.deepEqual(done.report.inbox, { items: 2, local: 2 });
  assert.deepEqual([...bucket.keys()].filter((k) => k.startsWith(`raw/${me}/`)).sort(), [`raw/${me}/inbox/${c1.id}`, `raw/${me}/inbox/${p1.id}`].sort());

  // Past 3 am after their day: inbox_trash hands both out, the worker deletes them in R2 and here, then inbox_gone.
  await sql(`update inbox set day = day - 2, used_at = used_at - interval '61 minutes' where user_id = $1`, [me]);
  st.trashed = 0;
  await inboxPass(worker, st);
  assert.ok(![...bucket.keys()].some((k) => k.includes('/inbox/')));
  assert.deepEqual(await readdir(path.join(engine, 'cache', 'inbox', me)), []);
  assert.ok((await rows()).every((r) => r.status === 'dropped' && r.gone_at));
});
