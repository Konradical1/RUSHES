// node --test src/lib/: a make on the phone (local.ts), run against fakes of what it imports (the phone's maker, the file
// system, keep-awake, AppState, storage and the backend), so on phone and words only, saving offline and the upload of a
// posted remake are checked with no network.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { mock, test } from 'node:test';

const FAKES: Record<string, string> = {
  'react-native': 'export const AppState = globalThis.fake.AppState;',
  'expo-file-system': 'export const { File, Directory, Paths } = globalThis.fake;',
  'expo-keep-awake': 'export const { activateKeepAwakeAsync, deactivateKeepAwake } = globalThis.fake.awake;',
  '@react-native-async-storage/async-storage': 'export default globalThis.fake.AsyncStorage;',
  './localreel': 'export default globalThis.fake.LocalReel;',
  './make': 'export const { dayShots, gather } = globalThis.fake;',
  './supabase': 'export const { call, supabase, voiceRelay } = globalThis.fake;',
};
registerHooks({
  resolve: (spec, ctx, next) =>
    spec in FAKES ? { url: `fake:${spec}`, shortCircuit: true }
    : ctx.parentURL?.endsWith('/local.ts') && /^\.\/\w+$/.test(spec) ? next(`${spec}.ts`, ctx) // local.ts leaves off .ts
    : next(spec, ctx),
  load: (url, ctx, next) => (url.startsWith('fake:') ? { format: 'module', source: FAKES[url.slice(5)], shortCircuit: true } : next(url, ctx)),
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const flush = () => new Promise((resolve) => setImmediate(resolve));

// ---------- the file system: paths and their sizes ----------
const disk = new Map<string, number>();
const path = (base: { uri: string } | string, name?: string) => {
  const at = typeof base === 'string' ? base : base.uri;
  return name ? `${at}/${name}` : at;
};
class Directory {
  uri: string;
  constructor(base: { uri: string } | string, ...names: string[]) {
    this.uri = names.reduce<string>((at, name) => path(at, name), path(base));
  }
  get exists() {
    return [...disk.keys()].some((k) => k.startsWith(`${this.uri}/`));
  }
  create() {}
  delete() {
    for (const k of [...disk.keys()]) if (k.startsWith(`${this.uri}/`)) disk.delete(k);
  }
  list() {
    return [...disk.keys()].filter((k) => k.startsWith(`${this.uri}/`) && !k.slice(this.uri.length + 1).includes('/')).map((k) => new File(k));
  }
}
type Put = { url: string; method?: string; headers?: Record<string, string> };
const puts: Put[] = [];
let putStatus = 200;
class File {
  uri: string;
  constructor(base: { uri: string } | string, name?: string) {
    this.uri = path(base, name);
  }
  get name() {
    return this.uri.slice(this.uri.lastIndexOf('/') + 1);
  }
  get exists() {
    return disk.has(this.uri);
  }
  get size() {
    return disk.get(this.uri) ?? 0;
  }
  moveSync(to: File) {
    if (!disk.has(this.uri)) throw new Error('gone');
    disk.set(to.uri, disk.get(this.uri)!);
    disk.delete(this.uri);
    this.uri = to.uri;
  }
  delete() {
    if (!disk.delete(this.uri)) throw new Error('gone');
  }
  async upload(url: string, o: { httpMethod?: string; headers?: Record<string, string>; onProgress?: (p: { bytesSent: number }) => void }) {
    puts.push({ url, method: o.httpMethod, headers: o.headers });
    o.onProgress?.({ bytesSent: this.size / 2 });
    return { status: putStatus };
  }
}
const Paths = { document: new Directory('/doc'), cache: new Directory('/cache') };
const shelf = (uid = 'u1') => [...disk.keys()].filter((k) => k.startsWith(`/doc/reels/${uid}/`)).map((k) => k.slice(12 + uid.length)).sort();

// ---------- the phone ----------
const listeners = new Set<(s: string) => void>();
const AppState = {
  addEventListener: (_: string, fn: (s: string) => void) => (listeners.add(fn), { remove: () => listeners.delete(fn) }),
  go: (s: string) => [...listeners].forEach((fn) => fn(s)),
};
const awake = new Set<string>();
const keepAwake = { activateKeepAwakeAsync: async (tag: string) => void awake.add(tag), deactivateKeepAwake: async (tag: string) => void awake.delete(tag) };
const stored = new Map<string, string>();
const AsyncStorage = {
  getItem: async (k: string) => stored.get(k) ?? null,
  setItem: async (k: string, v: string) => void stored.set(k, v),
  removeItem: async (k: string) => void stored.delete(k),
};
let released = 0;
const gather = (items: { id: string; at: number }[], set: (patch: object) => void) => {
  set({ ready: { done: items.length, of: items.length } });
  const files = [...items].sort((a, b) => a.at - b.at).map((i) => ({ id: i.id, uri: `/cache/send/${i.id}`, taken: i.at })); // oldest first, as make.ts gives them
  return { files: Promise.resolve(files), release: () => void released++ };
};
// The day's three as set_job_shots takes them: which pick (n, from 1) is the second shot, and one not picked.
const dayShots = (_day: string, n: (clip: string) => number | undefined) => [{ words: 'a coffee', n: n('c2') ?? null }, { words: 'a walk', n: n('zz') ?? null }];

// The maker: stages, then for words only the words request and a wait for the app's answer. `hold` keeps it making
// until let go, or until cancel() or iOS (`interrupt`) stops it.
type Made = { id: string; files: { uri: string; taken: number }[]; genre: string; way: string; opts: Record<string, string>; awake: boolean };
const made: Made[] = [];
const answers: (string | null)[] = [];
const cancels: string[] = [];
const events = new Map<string, Set<(e: never) => void>>();
const emit = (event: string, e: object) => events.get(event)?.forEach((fn) => fn(e as never));
let hold: Promise<void> | null = null;
let interrupt: (e: Error) => void = () => {};
let onStory: ((json: string | null) => void) | null = null;
const LocalReel = {
  supported: () => null,
  addListener: (event: string, fn: (e: never) => void) => {
    if (!events.has(event)) events.set(event, new Set());
    events.get(event)!.add(fn);
    return { remove: () => events.get(event)!.delete(fn) };
  },
  make: async (id: string, files: Made['files'], genre: string, way: string, opts: Made['opts']) => {
    made.push({ id, files, genre, way, opts, awake: awake.has(id) });
    const stopped = new Promise<never>((_, reject) => (interrupt = reject));
    for (const stage of ['sense', 'notes', 'finishNotes']) emit('stage', { id, stage });
    let writer = 'bank';
    if (way === 'words') {
      const json = await Promise.race([new Promise<string | null>((resolve) => {
        onStory = resolve;
        emit('words', { id, request: JSON.stringify({ v: 1, items: files.map((_, i) => ({ id: `c${i}`, n: i + 1, desc: { summary: 'a day' } })) }) });
      }), stopped]);
      if (json) writer = 'claude';
    }
    for (const stage of ['story', 'voice', 'prepare', 'mix', 'mystery', 'render']) emit('stage', { id, stage });
    if (hold) await Promise.race([hold, stopped]);
    disk.set(`/cache/out/${id}.mp4`, 4000);
    disk.set(`/cache/out/${id}.jpg`, 1000);
    const report = { title: 'tuesday, roasted', seconds: 21.5, musicCredit: 'Song by Someone', engine: 'abc123', writer, voice: 'fish', way };
    return { reel: `/cache/out/${id}.mp4`, poster: `/cache/out/${id}.jpg`, report: JSON.stringify(report) };
  },
  story: (_id: string, json: string | null) => {
    answers.push(json);
    onStory?.(json);
  },
  cancel: (id: string) => {
    cancels.push(id);
    interrupt(new Error('canceled'));
  },
};

// ---------- the backend ----------
const rpcs: { name: string; args: Record<string, unknown> }[] = [];
let reply: Record<string, (args: Record<string, unknown>) => { data?: unknown; error?: unknown }> = {};
let jobRow: (id: string) => { data: unknown; error: unknown } = () => ({ data: null, error: null });
let spent: unknown[] = []; // done words jobs of the day with no reel
const supabase = {
  rpc: async (name: string, args: Record<string, unknown>) => {
    rpcs.push({ name, args });
    return { data: null, error: null, ...reply[name]?.(args) };
  },
  from: () => {
    let id = '';
    let cols = '';
    const q = {
      select: (c: string) => ((cols = c), q),
      eq: (k: string, v: string) => (k === 'id' && (id = v), q),
      is: () => q,
      limit: () => q,
      maybeSingle: async () => jobRow(id),
      then: (ok: (r: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve(cols === 'id' ? { data: spent, error: null } : jobRow(id)).then(ok, no),
    };
    return q;
  },
};
const calls: { route: string; body: unknown }[] = [];
const call = async (route: string, body: unknown) => {
  calls.push({ route, body });
  if (route === 'media/reel-upload') return { video: { url: 'put/video', headers: { 'x-sig': '1' } }, poster: { url: 'put/poster' } };
  throw new Error(`no ${route}`);
};
const voiceRelay = async () => ({ voiceUrl: 'https://example.test/functions/v1/voice', token: 'jwt', apikey: 'anon' });

Object.assign(globalThis, { fake: { AppState, File, Directory, Paths, awake: keepAwake, AsyncStorage, LocalReel, gather, dayShots, supabase, call, voiceRelay } });

const { makeLocal, onPhone, savePending, uploadOf, watchUploads, writeStory } = await import('./local.ts');

const REEL = '0f8fad5b-d9cb-469f-a165-70867728950e';
const STORY = { plan: { title: 'tuesday' }, usd: 0.04, engine: 'abc123', writer: 'claude' };
const items = [3, 1, 2].map((i) => ({ id: `c${i}`, uri: '', kind: 'photo' as const, at: 1000 * i, duration: null }));
const o = (way: 'words' | 'phone', more: object = {}) => ({ way, kind: 'daily' as const, genre: 'roast', items, day: '2026-12-09', owner: 'kon', uid: 'u1', ...more });
const names = () => rpcs.map((r) => r.name);
const rpc = (name: string) => rpcs.find((r) => r.name === name)?.args;
const reset = () => {
  disk.clear();
  stored.clear();
  awake.clear();
  events.clear();
  listeners.clear();
  puts.length = rpcs.length = calls.length = made.length = answers.length = cancels.length = 0;
  putStatus = 200;
  released = 0;
  hold = null;
  onStory = null;
  spent = [];
  jobRow = () => ({ data: null, error: null });
  reply = { save_phone_reel: () => ({ data: { id: REEL, local: true } }) };
};
const run = async (way: 'words' | 'phone', stopped = () => false, more: object = {}) => {
  const jobs: { status: string; stage: string | null; noRetry?: boolean; kept?: boolean; reelId: string | null; local?: boolean }[] = [];
  const end = makeLocal(o(way, more), (j) => jobs.push(j), stopped);
  return { jobs, end };
};

test('on phone: the picks go in as gathered, the stages show as the server reports its own, and the reel is kept and saved', async () => {
  reset();
  const { jobs, end } = await run('phone');
  const job = await end;
  assert.equal(job.status, 'done');
  assert.equal(job.reelId, REEL);
  const m = made[0];
  assert.deepEqual(m.files.map((f) => f.uri), ['/cache/send/c1', '/cache/send/c2', '/cache/send/c3']);
  assert.deepEqual([m.genre, m.way, m.opts.owner, m.opts.voiceUrl], ['roast', 'phone', 'kon', 'https://example.test/functions/v1/voice']);
  assert.ok(m.awake, 'the screen is kept awake while it makes');
  assert.equal(awake.size, 0, 'and let go after');
  assert.equal(released, 1, 'the ready copies are given back');
  const stages = jobs.map((j) => j.stage).filter((s, i, all) => s && s !== all[i - 1]);
  assert.deepEqual(stages, ['describe', 'story', 'voice', 'cut', 'render', 'upload']);
  assert.ok(jobs.every((j) => j.local));
  assert.deepEqual(rpc('save_phone_reel'), {
    day: '2026-12-09', kind: 'daily', genre: 'roast', title: 'tuesday, roasted', seconds: 21.5, music_credit: 'Song by Someone',
    way: 'phone', engine: 'abc123', writer: 'bank', job: null,
  });
  assert.ok(!names().includes('create_words_job'), 'on phone sends no words');
  assert.deepEqual(calls, [], 'and uploads nothing: the reel is not posted');
  const id = m.id;
  assert.deepEqual(shelf(), [`${REEL}.${id}.jpg`, `${REEL}.${id}.mp4`]);
  assert.equal(onPhone('u1').get(REEL)?.video, `/doc/reels/u1/${REEL}.${id}.mp4`);
  assert.equal(onPhone('u2').size, 0, "another account's reels are its own");
  assert.equal(stored.get('rushes.pending.v1'), '[]');
});

test('words only: the words go up as the job\'s notes, with the day\'s three, and the story comes back to the phone', async () => {
  reset();
  reply.create_words_job = () => ({ data: { id: 'w1', status: 'queued' } });
  jobRow = (id) => ({ data: id === 'w1' ? { status: 'done', story: STORY, reel_id: null } : null, error: null });
  const { end } = await run('words');
  const job = await end;
  assert.equal(job.status, 'done');
  const words = rpc('create_words_job')!;
  assert.deepEqual([words.day, words.kind, words.genre], ['2026-12-09', 'daily', 'roast']);
  assert.equal((words.notes as { items: unknown[] }).items.length, 3);
  assert.deepEqual(rpc('set_job_shots'), { job: 'w1', shots: [{ words: 'a coffee', n: 2 }, { words: 'a walk', n: null }] });
  assert.deepEqual(answers, [JSON.stringify(STORY)]);
  assert.equal(rpc('save_phone_reel')!.job, 'w1', 'the reel made from its story marks the job used');
  assert.equal(rpc('save_phone_reel')!.writer, 'claude');
  assert.equal(stored.get('rushes.words.v1'), undefined, 'and the job is not kept for another try');
});

test('words only: a daily limit stops the make and is said, with no Try again; nothing is answered or saved', async () => {
  reset();
  reply.create_words_job = () => ({ error: { message: 'user_limit' } });
  const { jobs, end } = await run('words');
  await assert.rejects(end, { message: 'user_limit' });
  assert.deepEqual(answers, []);
  assert.equal(cancels.length, 1);
  assert.ok(!names().includes('save_phone_reel'));
  assert.equal(jobs.at(-1)?.noRetry, true);
  assert.equal(awake.size, 0);
  assert.deepEqual(shelf(), []);
});

test('words only: the day already paid for by a words job whose reel never got saved: the phone writes this one', async () => {
  reset();
  reply.create_words_job = () => ({ error: { message: 'user_limit' } });
  spent = [{ id: 'w0' }];
  const job = await (await run('words')).end;
  assert.equal(job.status, 'done');
  assert.deepEqual(answers, [null]);
  assert.equal(rpc('save_phone_reel')!.job, null);
});

test('words only: no connection, or a server without words only, has the phone write the story', async () => {
  reset();
  reply.create_words_job = () => ({ error: { message: 'TypeError: Network request failed' } });
  const job = await (await run('words')).end;
  assert.equal(job.status, 'done');
  assert.deepEqual(answers, [null]);
  assert.equal(rpc('save_phone_reel')!.writer, 'bank');
});

test('words only: a story that has not come in 90 s is answered with nothing, and the phone writes it', async () => {
  reset();
  reply.create_words_job = () => ({ data: { id: 'w2' } });
  jobRow = () => ({ data: { status: 'queued', story: null, reel_id: null }, error: null });
  mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 });
  try {
    let answer: unknown = 'none yet';
    const asking = writeStory(o('words'), ['c1', 'c2', 'c3'], '{"v":1,"items":[]}', () => false).then((a) => (answer = a));
    for (let s = 0; s < 88 && answer === 'none yet'; s += 2) {
      await flush();
      mock.timers.tick(2000);
    }
    await flush();
    assert.equal(answer, 'none yet', 'still waiting at 88 s');
    for (let s = 0; s < 10; s++) {
      await flush();
      mock.timers.tick(2000);
    }
    await asking;
    assert.deepEqual(answer, { json: null, job: null });
  } finally {
    mock.timers.reset();
  }
});

test('words only: a story written for these picks whose reel was never saved is used again, not paid for again', async () => {
  reset();
  stored.set('rushes.words.v1', JSON.stringify({ uid: 'u1', job: 'w9', day: '2026-12-09', kind: 'daily', genre: 'roast', picks: 'c1,c2,c3' }));
  jobRow = (id) => ({ data: id === 'w9' ? { status: 'done', story: STORY, reel_id: null } : null, error: null });
  const job = await (await run('words')).end;
  assert.equal(job.status, 'done');
  assert.ok(!names().includes('create_words_job'));
  assert.deepEqual(answers, [JSON.stringify(STORY)]);
  assert.equal(rpc('save_phone_reel')!.job, 'w9');
});

test('words only: a story job the server no longer takes does not keep the reel from being saved', async () => {
  reset();
  reply.create_words_job = () => ({ data: { id: 'w3' } });
  jobRow = () => ({ data: { status: 'done', story: STORY, reel_id: null }, error: null });
  reply.save_phone_reel = (args) => (args.job ? { error: { message: 'bad_job' } } : { data: { id: REEL, local: true } });
  const job = await (await run('words')).end;
  assert.equal(job.reelId, REEL);
  assert.deepEqual(rpcs.filter((r) => r.name === 'save_phone_reel').map((r) => r.args.job), ['w3', null]);
});

test('a reel that could not be saved (offline) is kept with its record, and saved on the next load', async () => {
  reset();
  reply.save_phone_reel = () => ({ error: { message: 'TypeError: Network request failed' } });
  const { jobs, end } = await run('phone');
  await assert.rejects(end, /couldn't be saved yet/);
  const last = jobs.at(-1)!;
  assert.deepEqual([last.kept, last.noRetry], [true, true]);
  const id = made[0].id;
  assert.deepEqual(shelf(), [`${id}.jpg`, `${id}.mp4`], 'the finished reel is kept');
  assert.equal(JSON.parse(stored.get('rushes.pending.v1')!).length, 1);

  await savePending('someone else');
  assert.equal(JSON.parse(stored.get('rushes.pending.v1')!).length, 1, "another account's load leaves it");

  reply.save_phone_reel = () => ({ data: { id: REEL, local: true } });
  await savePending('u1');
  assert.deepEqual(shelf(), [`${REEL}.${id}.jpg`, `${REEL}.${id}.mp4`]);
  assert.equal(stored.get('rushes.pending.v1'), '[]');
});

test('a remake of a posted reel goes up at once, in place of the last make; a failed upload is tried again on the next load', async () => {
  reset();
  disk.set(`/doc/reels/u1/${REEL}.old.mp4`, 9).set(`/doc/reels/u1/${REEL}.old.jpg`, 9); // the reel's last make
  reply.save_phone_reel = () => ({ data: { id: REEL, local: false } });
  putStatus = 500;
  const job = await (await run('phone', () => false, { kind: 'remake' })).end;
  assert.equal(job.status, 'done', 'saved: friends see the last upload until this one goes');
  const id = made[0].id;
  assert.deepEqual(shelf(), [`${REEL}.${id}.jpg`, `${REEL}.${id}.mp4`]);
  assert.ok(!names().includes('reel_stored'));
  assert.equal(JSON.parse(stored.get('rushes.pending.v1')!)[0].upload, true);

  puts.length = calls.length = 0;
  putStatus = 200;
  const seen: (number | null)[] = [];
  const stop = watchUploads(() => seen.push(uploadOf(REEL)));
  await savePending('u1');
  stop();
  assert.deepEqual(calls, [{ route: 'media/reel-upload', body: { reel_id: REEL } }]);
  assert.deepEqual(puts, [
    { url: 'put/video', method: 'PUT', headers: { 'Content-Type': 'video/mp4', 'x-sig': '1' } },
    { url: 'put/poster', method: 'PUT', headers: { 'Content-Type': 'image/jpeg' } },
  ]);
  assert.deepEqual(rpc('reel_stored'), { reel: REEL });
  assert.ok(seen.some((s) => s !== null && s > 0 && s < 1), 'the upload is counted as it goes');
  assert.equal(seen.at(-1), null);
  assert.equal(stored.get('rushes.pending.v1'), '[]');
});

test('signed out mid-make: the maker is told to stop, and nothing is kept', async () => {
  reset();
  let out = false;
  hold = new Promise(() => {}); // never finishes on its own
  const { end } = await run('phone', () => out);
  await sleep(10);
  out = true;
  const job = await end;
  assert.equal(job.status, 'canceled');
  assert.equal(cancels.length, 1);
  assert.ok(!names().includes('save_phone_reel'));
  assert.equal(awake.size, 0);
  assert.equal(released, 1);
});

test('stopped by iOS after the app left the screen: said so, with Try again', async () => {
  reset();
  hold = new Promise(() => {});
  const { jobs, end } = await run('phone');
  await sleep(10);
  AppState.go('background');
  interrupt(new Error('interrupted'));
  await assert.rejects(end, /stopped when RUSHES left the screen/);
  assert.equal(jobs.at(-1)?.noRetry, undefined);
});
