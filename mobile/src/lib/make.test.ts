// node --test src/lib/: make() itself, run against fakes of what it imports (Photos, the file system, AppState and the
// backend), so the make's flow with PREPARE_EARLY and PIPELINE_UPLOADS on is checked offline.
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

const FAKES: Record<string, string> = {
  'react-native': 'export const AppState = globalThis.fake.AppState;',
  'expo-file-system': 'export const { File, Directory, Paths } = globalThis.fake;',
  '../../modules/photos': 'export default globalThis.fake.Photos;',
  './supabase': 'export const { call, supabase } = globalThis.fake;',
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
const puts: { url: string; state: string }[] = [];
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
  async upload(url: string) {
    puts.push({ url, state: AppState.currentState });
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
const supabase = {
  rpc: async (name: string, args: { items?: unknown[] }) => {
    rpcs.push(name);
    if (name === 'open_job') return { data: { id: 'opened' }, error: null };
    if (name === 'create_job') return (created = args.items!), { data: { id: 'created' }, error: null };
    return { data: null, error: null };
  },
};
let sign: () => void; // throws to answer POST /media/upload-url with an error
const call = async (route: string, body: { job_id: string; n: number }) =>
  route === 'media/upload-url' ? (sign(), { url: `${body.job_id}/${body.n}`, headers: {} }) : { urls: created.map((_, i) => ({ n: i + 1, url: `created/${i + 1}`, headers: {} })) };
Object.assign(globalThis, { __DEV__: false, fake: { AppState, File, Directory: class { delete() {} }, Paths: { cache: '/cache' }, Photos, supabase, call } });

const { make, prepareEarly } = await import('./make.ts');

const clips = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `c${i + 1}`, uri: '', kind: 'video' as const, at: 1000 * (i + 1), duration: 1000 * (i + 1) }));
const run = (items: ReturnType<typeof clips>) => make('daily', 'auto', items, '2026-12-05', () => {}, () => true);
const reset = () => {
  files.clear();
  exports.length = puts.length = rpcs.length = 0;
  created = [];
  exported = (_, max) => Math.min(30e6, max);
  sign = () => {};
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
  AppState.go('active');
  const job = await making;
  assert.equal(job.sent, 3);
  assert.deepEqual(puts.map((p) => p.state), ['active', 'active', 'active']);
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
