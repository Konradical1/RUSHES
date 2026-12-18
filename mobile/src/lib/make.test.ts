// node --test src/lib/: make() itself, run against fakes of what it imports (Photos, the file system, AppState, storage
// and the backend), so the make's flow with PREPARE_EARLY, PIPELINE_UPLOADS and PREPARE_DAY on is checked offline.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

const FAKES: Record<string, string> = {
  'react-native': 'export const { AppState, Platform } = globalThis.fake;',
  'expo-file-system': 'export const { File, Directory, Paths } = globalThis.fake;',
  'expo-notifications': 'export const { scheduleNotificationAsync, cancelScheduledNotificationAsync, SchedulableTriggerInputTypes } = globalThis.fake.Notifications;',
  '../../modules/photos': 'export default globalThis.fake.Photos;',
  './supabase': 'export const { call, supabase } = globalThis.fake;',
  '@react-native-async-storage/async-storage': 'export default globalThis.fake.AsyncStorage;',
  // The rules as they are, but with the day inbox on (it ships off): with no ledger the make must be what it was.
  './rules': `export * from '${new URL('./rules.ts', import.meta.url).href}'; export const PREPARE_DAY = true;`,
};
registerHooks({
  resolve: (spec, ctx, next) =>
    spec in FAKES ? { url: `fake:${spec}`, shortCircuit: true }
    : ctx.parentURL?.endsWith('/make.ts') && /^\.\/\w+$/.test(spec) ? next(`${spec}.ts`, ctx) // make.ts leaves off .ts
    : next(spec, ctx),
  load: (url, ctx, next) => (url.startsWith('fake:') ? { format: 'module', source: FAKES[url.slice(5)], shortCircuit: true } : next(url, ctx)),
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const files = new Map<string, number>(); // the cache copies by uri: their size
const exports: { id: string; network: boolean }[] = [];
const puts: { url: string; state: string; signal?: AbortSignal }[] = [];
let signing: Promise<void> | null = null; // holds POST /media/inbox-url's answer while set
let uploading: Promise<void> | null = null; // holds every PUT while set
const rpcs: string[] = [];
let created: unknown[] = [];
let exported: (id: string, maxBytes: number, network: boolean) => number; // the size a clip comes out at; throws a code
let made = 0;

const listeners = new Set<(s: string) => void>();
const AppState = {
  currentState: 'active',
  addEventListener: (_: string, fn: (s: string) => void) => (listeners.add(fn), { remove: () => listeners.delete(fn) }),
  go: (s: string) => {
    AppState.currentState = s;
    for (const fn of [...listeners]) fn(s);
  },
};
class File {
  uri: string;
  constructor(uri: string) {
    this.uri = uri;
  }
  get size() {
    return files.get(this.uri) ?? 0;
  }
  delete() {
    if (!files.delete(this.uri)) throw new Error('gone');
  }
  async upload(url: string, o?: { signal?: AbortSignal }) {
    puts.push({ url, state: AppState.currentState, signal: o?.signal });
    await uploading;
    if (o?.signal?.aborted) throw new Error('The operation was aborted.');
    return { status: 200 };
  }
}
const Photos = {
  app: 'test',
  describe: () => ({ ext: 'MOV', seconds: 10, w: 3840, h: 2160, bytes: 2e8 }),
  exportVideo: async (id: string, _presets: string[], maxBytes: number, network: boolean) => {
    exports.push({ id, network });
    await sleep(1);
    const bytes = exported(id, maxBytes, network);
    const uri = `/cache/${id}.${++made}`;
    files.set(uri, bytes);
    return { uri, ext: 'mov', bytes, w: 1080, h: 1920, seconds: 10, ms: 1, preset: 'p' };
  },
};
// The day inbox: whether it is open to this person, what use_inbox answers, and what was dropped and reported.
type Ref = { n: number; inbox: string };
let inbox: { open: boolean; take: (refs: Ref[]) => { data?: number[] | null; error?: { message: string } } };
const dropped: unknown[] = [];
const reports: { inbox?: unknown; fallback?: string | null }[] = [];
let openRefused: string | null = null; // open_job's no
const supabase = {
  rpc: async (name: string, args: { items?: unknown[]; refs?: Ref[]; ids?: unknown; report?: never }) => {
    rpcs.push(name);
    if (name === 'open_job') return openRefused ? { data: null, error: { message: openRefused } } : { data: { id: 'opened' }, error: null };
    if (name === 'create_job') return (created = args.items!), { data: { id: 'created' }, error: null };
    // The probe: the switch and both yeses are checked before the (impossible) key.
    if (name === 'inbox_sign') return { data: null, error: { message: inbox.open ? 'bad_item' : 'inbox_off' } };
    if (name === 'use_inbox') return { data: null, error: null, ...inbox.take(args.refs!) };
    if (name === 'inbox_drop') dropped.push(args.ids);
    if (name === 'job_phone_report') reports.push(args.report!);
    return { data: null, error: null };
  },
};
let sign: (body: { bytes: number }) => void; // throws to answer POST /media/upload-url with an error
const call = async (route: string, body: { job_id: string; n: number; client_key: string; bytes: number }) =>
  route === 'media/inbox-url' ? (await signing, { id: `row-${body.client_key}`, status: 'signed', url: `inbox/${body.client_key}`, headers: {} })
  : route === 'media/upload-url' ? (sign(body), { url: `${body.job_id}/${body.n}`, headers: {} })
  : { urls: created.map((_, i) => ({ n: i + 1, url: `created/${i + 1}`, headers: {} })) };
const stored = new Map<string, string>();
const AsyncStorage = {
  getItem: async (k: string) => stored.get(k) ?? null,
  setItem: async (k: string, v: string) => void stored.set(k, v),
  removeItem: async (k: string) => void stored.delete(k),
};
// The reminder when the app is left mid-export: what is scheduled now, by id.
const reminders = new Set<string>();
let reminded = 0;
const Notifications = {
  scheduleNotificationAsync: async () => {
    const id = `n${++reminded}`;
    reminders.add(id);
    return id;
  },
  cancelScheduledNotificationAsync: async (id: string) => void reminders.delete(id),
  SchedulableTriggerInputTypes: { TIME_INTERVAL: 'timeInterval' },
};
const Platform = { OS: 'ios' };
Object.assign(globalThis, { __DEV__: false, fake: { AppState, Platform, File, Directory: class { delete() {} }, Paths: { cache: '/cache' }, Photos, supabase, call, AsyncStorage, Notifications } });

const { forget, make, prepareEarly, retryWait, sendDay, stopDay } = await import('./make.ts');

const clips = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `c${i + 1}`, uri: '', kind: 'video' as const, at: 1000 * (i + 1), duration: 1000 * (i + 1) }));
const run = (items: ReturnType<typeof clips>) => make('daily', 'auto', items, '2026-12-05', () => {}, () => true);
const reset = () => {
  stopDay(); // this phone has sent nothing early
  files.clear();
  exports.length = puts.length = rpcs.length = dropped.length = reports.length = 0;
  created = [];
  exported = (_, max) => Math.min(30e6, max);
  sign = () => {};
  signing = uploading = null;
  openRefused = null;
  inbox = { open: true, take: (refs) => ({ data: refs.map((r) => r.n) }) };
  AppState.currentState = 'active';
};
const offline = () => Object.assign(new Error('offline'), { code: 'download:-1009' });

test('an item that did not come off iCloud on the style screen is asked for again at the tap, with the network on', async () => {
  reset();
  const failsOnce = new Set(['c1']); // the style screen opened offline: c1's early download failed
  exported = (id, max, network) => {
    if (!network || failsOnce.delete(id)) throw offline(); // every clip is in iCloud only
    return Math.min(30e6, max);
  };
  const items = clips(5);
  prepareEarly(items.slice(0, 1));
  await sleep(20);
  const job = await run(items);
  assert.deepEqual([job.sent, job.skipped.cloud], [5, 0]);
  assert.ok(exports.every((e) => e.network), 'no item was asked for with the network off');
  assert.equal(files.size, 0); // every cache copy deleted
});

test('an item got ready before the tap is not put while the app is in the background, where iOS can hold it', async () => {
  reset();
  const items = clips(3);
  prepareEarly(items);
  await sleep(20);
  const making = run(items);
  AppState.go('background'); // the phone locked right after the tap
  await sleep(20);
  assert.equal(reminders.size, 1, 'left mid-export: a reminder to come back');
  AppState.go('active');
  const job = await making;
  assert.equal(job.sent, 3);
  assert.deepEqual(puts.map((p) => p.state), ['active', 'active', 'active']);
  assert.equal(reminders.size, 0, 'back in time: no reminder');
});

test('left with every clip ready and sending: iOS sends on without the app, Android needs it, so only Android reminds', async () => {
  for (const OS of ['ios', 'android']) {
    reset();
    Platform.OS = OS;
    let done!: () => void;
    uploading = new Promise((r) => (done = r));
    const making = make('first', 'auto', clips(3), '2026-12-05', () => {}, () => true); // the old way: all ready, then sent
    await sleep(50); // all ready (total set), the PUTs held
    AppState.go('background');
    await sleep(20);
    assert.equal(reminders.size, OS === 'android' ? 1 : 0, OS);
    done();
    AppState.go('active');
    assert.equal((await making).sent, 3);
    assert.equal(reminders.size, 0, `${OS}: taken back once queued`);
  }
  Platform.OS = 'ios';
});

test('a daily limit from open_job fails the make at the tap, after only the exports already under way, with no Try again', async () => {
  reset();
  openRefused = 'user_limit';
  let last: { noRetry?: boolean } = {};
  await assert.rejects(make('daily', 'auto', clips(9), '2026-12-05', (j) => (last = j), () => true), { message: 'user_limit' });
  assert.ok(exports.length <= 3, `${exports.length} exported`);
  assert.ok(!rpcs.includes('create_job'));
  assert.equal(last.noRetry, true);
  assert.equal(files.size, 0);

  reset();
  openRefused = 'bad_genre'; // refused too, but another style can be picked: Try again stays
  await assert.rejects(make('daily', 'auto', clips(3), '2026-12-05', (j) => (last = j), () => true), { message: 'bad_genre' });
  assert.equal(last.noRetry, undefined);
});

test('rounds that send nothing are tried again after 2, 5, 10 and 20 s, then the make gives up', () => {
  assert.deepEqual([1, 2, 3, 4, 5].map(retryWait), [2000, 5000, 10_000, 20_000, null]);
});

test('a clip got ready for an empty job that no longer fits the room left is exported again to fit, not left out', async () => {
  reset();
  exported = (_, max) => max; // long clips: each comes out at the most it may be
  const items = clips(12);
  prepareEarly(items);
  await sleep(50);
  const job = await run(items);
  assert.deepEqual([job.sent, job.skipped.big], [10, 2]); // 9 whole and the 10th cut to the room left, as with no early start
  assert.equal(files.size, 0);
});

test("one 'server' from the media function is asked again, not a reason to send every item again; two in a row go the old way", async () => {
  reset();
  let signs = 0;
  sign = () => {
    if (++signs === 3) throw new Error('server'); // its answer to any error it did not expect, such as a database blip
  };
  const items = clips(5);
  prepareEarly(items);
  await sleep(20);
  let job = await run(items);
  assert.deepEqual([job.sent, puts.length, rpcs.includes('create_job')], [5, 5, false]);

  reset(); // the route is broken: the make still sends every item, the old way
  sign = () => {
    throw new Error('server');
  };
  job = await run(items);
  assert.deepEqual([job.sent, puts.length, rpcs.includes('create_job')], [5, 5, true]);
  assert.ok(puts.every((p) => p.url.startsWith('created/')));
});

// The day inbox: clips sent while the app is open during the day, then the tap.
const day = (items: ReturnType<typeof clips>, roll = items) => sendDay('u1', roll, items, 0);

test('send as you go: the day\'s clips go to the inbox off the network; at the tap they are pointed at it, not got ready or sent again', async () => {
  reset();
  const items = clips(3);
  await day(items);
  assert.equal(puts.length, 3);
  assert.ok(puts.every((p) => p.url.startsWith('inbox/')));
  assert.ok(exports.every((e) => !e.network), 'nothing pulled from iCloud before the tap');
  assert.equal(files.size, 0);

  exports.length = puts.length = 0;
  prepareEarly(items); // the style screen leaves what the inbox has to it
  await sleep(20);
  assert.equal(exports.length, 0);
  const job = await run(items);
  assert.deepEqual([job.sent, job.total, exports.length, puts.length], [3, 3, 0, 0]);
  assert.ok(rpcs.includes('seal_job') && !rpcs.includes('create_job'));
  assert.deepEqual(reports[0].inbox, { asked: 3, took: 3, why: null });
});

test('the inbox off (as shipped): one call each time the app opens, nothing got ready, nothing sent, the make as before', async () => {
  reset();
  inbox.open = false;
  const items = clips(3);
  await day(items);
  assert.deepEqual([exports.length, puts.length, rpcs.filter((r) => r === 'inbox_sign').length], [0, 0, 1]);
  const job = await run(items);
  assert.deepEqual([job.sent, puts.length, rpcs.includes('use_inbox')], [3, 3, false]);
  assert.equal(reports[0].inbox, undefined);
});

test('what use_inbox does not take goes as before; a no from it sends them all', async () => {
  reset();
  const items = clips(3);
  await day(items);
  puts.length = 0;
  inbox.take = (refs) => ({ data: refs.slice(0, 2).map((r) => r.n) }); // the worker has not found the third yet
  let job = await run(items);
  assert.deepEqual([job.sent, job.total, puts.map((p) => p.url)], [3, 3, ['opened/3']]);
  assert.deepEqual(reports[0].inbox, { asked: 3, took: 2, why: null });

  puts.length = reports.length = 0;
  inbox.take = () => ({ error: { message: 'inbox_off' } });
  job = await run(items);
  assert.deepEqual([job.sent, puts.length], [3, 3]);
  assert.deepEqual(reports[0].inbox, { asked: 3, took: 0, why: 'inbox_off' });
});

test('the opened job drawing a no after the inbox gave it items: those are got ready and the whole make goes the old way', async () => {
  reset();
  const items = clips(3);
  await day(items);
  puts.length = 0;
  inbox.take = (refs) => ({ data: refs.slice(0, 2).map((r) => r.n) });
  sign = () => {
    throw new Error('job_too_big');
  };
  const job = await run(items);
  assert.equal(created.length, 3);
  assert.deepEqual([job.sent, job.total, puts.map((p) => p.url).sort()], [3, 3, ['created/1', 'created/2', 'created/3']]);
  assert.deepEqual([reports[0].fallback, reports[0].inbox], ['sign:job_too_big', { asked: 3, took: 0, why: null }]);
  assert.equal(files.size, 0);
});

test("at the tap, what the inbox gives the job counts toward its 1.5 GB as use_inbox and sign_item count it: no job_too_big", async () => {
  reset();
  let held = 0; // the job's bytes as the server counts them: the inbox's items, then each one signed
  exported = (_, max) => ((held += max), max); // every clip comes out at the most it may be
  const items = clips(12);
  await day(items.slice(0, 3), items); // three go ahead, the rest wait for the tap
  exported = (_, max) => max;
  sign = ({ bytes }) => {
    if ((held += bytes) > 1.5e9) throw new Error('job_too_big');
  };
  const job = await run(items);
  assert.deepEqual([reports[0].fallback, rpcs.includes('create_job'), reports[0].inbox], [null, false, { asked: 3, took: 3, why: null }]);
  assert.ok(job.skipped.big > 0, 'the clips that do not fit beside the inbox are left out, as with no inbox');
});

test('send as you go turned off mid-pass: an item being signed is not sent and its row is dropped; a PUT under way is stopped', async () => {
  reset();
  let answer!: () => void;
  signing = new Promise((r) => (answer = r));
  let pass = day(clips(1));
  await sleep(20);
  stopDay();
  answer();
  await pass;
  assert.equal(puts.length, 0);
  assert.deepEqual([dropped.length, dropped[0], (dropped[1] as string[]).length], [2, null, 1]); // all, then the row signed meanwhile

  reset();
  let done!: () => void;
  uploading = new Promise((r) => (done = r));
  pass = day(clips(1));
  await sleep(20);
  stopDay();
  done();
  await pass;
  assert.deepEqual([puts.length, puts[0].signal?.aborted], [1, true]);
  assert.equal(files.size, 0);
});

test("the next account on this phone does not point its make at the last one's day inbox", async () => {
  reset();
  const items = clips(2);
  await day(items);
  forget(); // signed out; someone else signs in, without send as you go
  exports.length = 0;
  prepareEarly(items);
  await sleep(20);
  assert.equal(exports.length, 2, 'the style screen gets them ready');
  const job = await run(items);
  assert.deepEqual([job.sent, rpcs.includes('use_inbox')], [2, false]);
});

test('a pass queued before send as you go went off, or before a sign out, does not run after it', async () => {
  for (const off of [stopDay, forget]) {
    reset();
    const items = clips(3);
    await day(items.slice(0, 2), items); // c1 and c2 went
    let answer!: () => void;
    signing = new Promise((r) => (answer = r));
    const pass = day(items); // c3 held at signing
    await sleep(20);
    day(items); // the app came back meanwhile: a pass queued
    off();
    answer();
    await pass;
    assert.equal(puts.length, 2, off.name);
    exports.length = 0;
    prepareEarly(items); // nothing is pointed at the inbox now: the style screen gets all three ready
    await sleep(20);
    assert.equal(exports.length, 3, off.name);
    await run(items);
  }
});

test('a saved ledger that does not read is started again, not a reason to stop sending', async () => {
  reset();
  for (const torn of ['{"uid":"u1","items":', '{"uid":"u1"}']) {
    forget();
    stored.set('rushes.inbox.v1', torn);
    puts.length = 0;
    await day(clips(1));
    assert.equal(puts.length, 1, torn);
  }
});

test("a 'server' from POST /media/inbox-url is asked again on the next pass; the daily cap ends the pass", async () => {
  const refuse = (code: string) => ((signing = Promise.reject(new Error(code))), signing.catch(() => {}));
  reset();
  refuse('server');
  await day(clips(1));
  signing = null;
  await day(clips(1));
  assert.equal(puts.length, 1);

  reset();
  refuse('daily_cap');
  await day(clips(3));
  assert.deepEqual([exports.length, puts.length], [1, 0], 'one export to hear it, not one for each item');
});

test('an item taken out of the roll is dropped on the server; one that only left the pick stays', async () => {
  reset();
  const items = clips(3);
  await day(items);
  await day([items[0]], items.slice(0, 2)); // c3 taken out; c2 still in the roll but no longer picked
  assert.equal(dropped.length, 1);
  assert.deepEqual((dropped[0] as string[]).length, 1);
  const job = await run(items.slice(0, 2));
  assert.deepEqual(reports[0].inbox, { asked: 2, took: 2, why: null });
  assert.equal(job.sent, 2);
});

test('"share these clips" marks the job to keep them as soon as it has an id; off, nothing is asked', async () => {
  reset();
  await run(clips(2));
  assert.ok(!rpcs.includes('set_keep'));
  reset();
  await make('daily', 'auto', clips(2), '2026-12-05', () => {}, () => true, true);
  assert.equal(rpcs.indexOf('set_keep'), rpcs.indexOf('open_job') + 1);
});

test("a first reel takes the 12 best of the week by the phone's judge; a skipped one is stood in for by the next best, never a screenshot", async () => {
  reset();
  // c20 scores best but is a screen recording; then c19 down to c1. c19 cannot be got.
  Object.assign(Photos, { score: async (ids: string[]) => ids.map((id) => ({ id, aesthetic: Number(id.slice(1)) / 20, screen: id === 'c20' })) });
  exported = (id, max) => {
    if (id === 'c19') throw Object.assign(new Error('photos'), { code: 'photos' });
    return Math.min(30e6, max);
  };
  const job = await make('first', 'auto', clips(20), '2026-12-05', () => {}, () => true);
  const tried = exports.map((e) => Number(e.id.slice(1))).sort((a, b) => a - b);
  assert.deepEqual(tried, [7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
  assert.equal(created.length, 12);
  assert.equal(job.skipped.failed, 1);
});
