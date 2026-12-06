// Making a reel: read the reel's items from the roll through the app's Photos module (iCloud included), create the job,
// upload every item to its presigned URL, queue it, then poll every 2 s until the Dell worker has finished it (with
// PIPELINE_UPLOADS the job is opened at the tap and each item goes as soon as it is read). The
// server enforces every limit; this only stays inside them. Once the job exists, the phone's report of what became of
// each item it considered goes to jobs.phone, whether the make worked or not.
import { Directory, File, Paths } from 'expo-file-system';
import { AppState } from 'react-native';

import Photos from '../../modules/photos';
import type { Job, RollItem } from '@/data/types';
import { DAY_ITEMS, LONG_CLIP_KBPS, LONG_CLIP_S, LONG_CLIP_SIZE, pickItems, PIPELINE_UPLOADS, PREPARE_EARLY, QUICK_FIRST } from './rules';
import { entry, handed, phoneReport, planned, presetsFor, quickFirst, refused, rejected, repick, why, type ReportItem } from './sending';
import { call, supabase } from './supabase';

const MAX_BYTES = 150 * 1024 * 1024; // the media function signs nothing bigger
// All of a job's items together. Mirrors the worker's MAX_BYTES in engine/worker/lib.mjs, which only refuses a bigger
// job after the whole upload, so the phone keeps to it while picking.
const MAX_JOB_BYTES = 1.5e9;
const MIN_CLIP_BYTES = 5e6; // less room than this left in the job would cut a clip to nothing: it is 'big' instead
const STALL_MS = 60_000; // Photos making no progress on one item (a download or an export) for this long: 'cloud'
const POLL_MS = 2000;
// Items got ready at once. ponytail: three, a guess that keeps the phone's video encoder and an iCloud download busy
// without starving either; the phone's report has each export's ms to tune it by.
const PREPARING = 3;

// n: the item's number in its job, once it has one.
type Ready = { item: RollItem; file: File; ext: string; entry: ReportItem; n?: number };
type Signed = { n: number; url: string; headers: Record<string, string> };

const finished = (s: Job['status']) => s === 'done' || s === 'failed' || s === 'canceled';
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const message = (e: unknown) => (typeof (e as Error)?.message === 'string' ? (e as Error).message : String(e));

/** Resolves once the app is in front. */
function active(): Promise<void> {
  if (AppState.currentState === 'active') return Promise.resolve();
  return new Promise((resolve) => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') return;
      sub.remove();
      resolve();
    });
  });
}

/**
 * Gets one item into the cache through the Photos module: a clip exported to suit the reel (edits, slow motion and
 * Cinematic focus rendered in) and never over `left` bytes, a photo as it is. `network` lets Photos download it from
 * iCloud. The entry says what became of it; `ready` is there when it can go.
 */
async function prepare(item: RollItem, left: number, network: boolean): Promise<{ entry: ReportItem; ready?: Ready }> {
  const d = Photos.describe(item.id);
  const first = entry(item.kind, d);
  const limit = Math.min(MAX_BYTES, left);
  if (!d) return { entry: first };
  if (item.kind === 'video' && limit < MIN_CLIP_BYTES) return { entry: { ...first, outcome: 'big' } };
  let got;
  try {
    // The clip is asked for 2% under the limit: AVFoundation may end a file slightly past its fileLengthLimit (its own
    // header says so), and a clip over `limit` is left out whole.
    got = item.kind === 'video'
      ? await Photos.exportVideo(item.id, presetsFor(d.seconds, LONG_CLIP_S, LONG_CLIP_KBPS, LONG_CLIP_SIZE), Math.floor(limit * 0.98), network, STALL_MS)
      : await Photos.fetchPhoto(item.id, network, STALL_MS);
  } catch (e) {
    return { entry: rejected(first, (e as { code?: unknown })?.code) };
  }
  const file = new File(got.uri);
  const done = handed(first, got, limit);
  if (done.outcome === 'sent') return { entry: done, ready: { item, file, ext: got.ext.toLowerCase(), entry: done } };
  file.delete();
  return { entry: done };
}

type Got = Awaited<ReturnType<typeof prepare>>;

/** Empties the cache folder the items are got ready in: what a make the app was killed in left behind. */
function wipe() {
  try {
    new Directory(Paths.cache, 'rushes-send').delete();
  } catch {
    // nothing there
  }
}

const discard = (got: Got | null) => {
  try {
    got?.ready?.file.delete(); // only our cache copy; the original stays in Photos
  } catch {
    // already gone
  }
};

// PREPARE_EARLY: the style screen gets its picked items ready (exported into the cache, nothing sent) while the user
// picks a style, and the make that starts there takes them over. What preparing each item gave, by roll id.
type Early = { got: Map<string, Promise<Got>>; line: RollItem[]; lanes: number };
let early: Early | null = null;
let making = false; // a make is running: its files are in the folder, which an early start must not empty

async function lane(e: Early) {
  for (let item = e.line.shift(); item && early === e; item = e.line.shift()) {
    const p = prepare(item, MAX_JOB_BYTES, true);
    e.got.set(item.id, p);
    await p.catch(() => {});
  }
  e.lanes--;
}

/**
 * Gets `items` ready before the tap, as a make would, with the room of an empty job. Called again when the pick changes:
 * what is no longer picked is thrown away and what is new joins in. Nothing leaves the phone: the review sheet's promise.
 */
export function prepareEarly(items: RollItem[]) {
  if (!PREPARE_EARLY || making) return;
  if (!early) {
    wipe();
    early = { got: new Map(), line: [], lanes: 0 };
  }
  const e = early;
  const { gone, todo } = repick(e.got.keys(), items);
  for (const id of gone) {
    e.got.get(id)!.then(discard, () => {});
    e.got.delete(id);
  }
  e.line = QUICK_FIRST ? quickFirst(todo) : todo;
  while (e.lanes < PREPARING && e.line.length) {
    e.lanes++;
    lane(e);
  }
}

/** The style screen was left without a make: what it got ready is thrown away, an export still running once it ends. */
export function dropEarly() {
  if (!early) return;
  for (const p of early.got.values()) p.then(discard, () => {});
  early = null;
}

type Update = (job: Job) => void;

/**
 * Makes the reel of `day` (YYYY-MM-DD), of `kind` and in `genre` ('auto' lets the worker choose), from `items` (oldest
 * first): the week for a first reel, which takes 12 of it; for a daily or a remake exactly what goes in. Reports every change
 * through `onUpdate` and resolves with the job once it is done, failed or canceled. Throws when a step fails before
 * the job is queued; the unqueued job is then left behind in 'uploading', which the worker never picks up.
 */
export async function make(kind: Job['kind'], genre: string, items: RollItem[], day: string, onUpdate: Update, stopped: () => boolean): Promise<Job> {
  let job: Job = { id: null, kind, status: 'uploading', stage: null, sent: 0, total: 0, skipped: { cloud: 0, big: 0, failed: 0 }, position: null, error: null, reelId: null };
  const set = (patch: Partial<Job>) => onUpdate((job = { ...job, ...patch }));
  set({});

  const started = Date.now();
  const considered: ReportItem[] = [];
  const ready: Ready[] = [];
  let failure: string | null = null;
  // Counts the times the app went to the background: iOS stops an export there, so an item that failed meanwhile is
  // tried once more when the user is back.
  let away = 0;
  // For the report: the times the app was in the background, and for how long; when the job was created and when the
  // first upload started, in ms from the tap.
  const gone = { count: 0, ms: 0, since: 0 };
  let createdMs: number | null = null;
  let firstUploadMs: number | null = null;
  const leaving = AppState.addEventListener('change', (s) => {
    if (s !== 'active') away++;
    if (s === 'background' && !gone.since) {
      gone.count++;
      gone.since = Date.now();
    } else if (s === 'active' && gone.since) {
      gone.ms += Date.now() - gone.since;
      gone.since = 0;
    }
  });
  // What the style screen got ready (PREPARE_EARLY) is this make's now; that began by emptying the folder. Taken before
  // anything is awaited, so the screen closing behind this make finds nothing to throw away.
  const pre = early?.got ?? null;
  early = null;
  making = true;
  let reused = 0;
  if (!pre) wipe();

  // One PUT on the background session, which iOS keeps sending while the app is left, with exactly the headers the URL
  // was signed with (type and length): null once it is up (its upload_ms then set), else the problem in words.
  const put = async (r: Ready, signed: Signed): Promise<string | null> => {
    const t = Date.now();
    if (firstUploadMs === null) firstUploadMs = t - started;
    try {
      const res = await r.file.upload(signed.url, { httpMethod: 'PUT', headers: signed.headers, sessionType: 'background' });
      if (res.status < 200 || res.status >= 300) return `An upload failed (${res.status}).`;
    } catch {
      return 'An upload stopped.';
    }
    r.entry.upload_ms = Date.now() - t;
    set({ sent: job.sent + 1 });
    return null;
  };
  // PIPELINE_UPLOADS: a daily reel or a remake opens its job now, declaring what it may send, and each item goes the
  // moment it is ready (a first reel refills from the week, so it cannot say up front). Whatever does not go then goes
  // in the rounds after the last export. Any no from the server (a backend without open_job or upload-url included)
  // and this make carries on the old way: a job created from what is ready, every item sent to it.
  let fallback: string | null = null;
  const plan = PIPELINE_UPLOADS && kind !== 'first' ? planned(items, MAX_BYTES) : null;
  const noOpen = (e: unknown) => {
    fallback = `open:${why(e)}`;
    return null;
  };
  const opening: Promise<string | null> = plan
    ? Promise.resolve(supabase.rpc('open_job', { day, kind, genre, items: plan.items })).then(({ data, error }) => {
        if (error) return noOpen(error);
        createdMs = Date.now() - started;
        return (data as { id: string }).id;
      }, noOpen)
    : Promise.resolve(null);
  // sign_item checks the item against the opened job and records its real ext and size before the link is signed.
  const signOne = (id: string, r: Ready) =>
    call<{ url: string; headers: Record<string, string> }>('media/upload-url', { job_id: id, n: r.n, ext: r.ext, bytes: r.file.size }).then((s): Signed => ({ ...s, n: r.n! }));
  const sending: Promise<void>[] = [];
  const sendNow = async (r: Ready) => {
    const id = await opening;
    if (!id || fallback) return;
    r.n = plan!.n.get(r.item.id);
    const signed = await signOne(id, r).catch((e) => {
      // 'server' is the media function's answer to any error it did not expect (a database or bucket call that failed
      // for a moment): the item is left to the rounds, which ask again and go the old way only if they get it too.
      if (refused(e) && why(e) !== 'server' && !fallback) fallback = `sign:${why(e)}`;
      return null;
    });
    if (!signed) return;
    // As in the rounds below: iOS holds back a transfer started in the background, and the make waits on this one. A
    // link that ran out meanwhile fails its PUT, and the rounds sign it again.
    await active();
    if (!fallback) await put(r, signed);
  };

  try {
    // Pick, read, and pick again from what is left to stand in for anything skipped, until there are enough. Only the
    // first reel refills, from the week: a daily or a remake sends at most what the review sheet showed (the store's
    // roll.picked, which `items` then is), because the sheet promises nothing else leaves the phone.
    const max = kind === 'first' ? DAY_ITEMS : items.length;
    let pool = items;
    let left = MAX_JOB_BYTES;
    // ponytail: once one item could not come off iCloud (offline or too slow), the rest of this make stays off the
    // network, so a bad connection costs one stall and not one per item.
    let network = true;
    while (ready.length < max && pool.length) {
      const batch = pickItems(pool, max - ready.length);
      pool = pool.filter((i) => !batch.includes(i));
      set({ ready: { done: ready.length, of: max } });
      const one = async (item: RollItem) => {
        const before = away;
        // Got ready on the style screen: taken as it came out, unless it failed (the app was left mid-export, say) or did
        // not come off iCloud (offline then): asked for again here, with this make's network and retry, as with no early start.
        // One got ready for an empty job that is bigger than the room left now is exported again to fit, as it would have been.
        let got = (await pre?.get(item.id)?.catch(() => null)) ?? null;
        pre?.delete(item.id);
        if (got?.entry.outcome === 'failed' || got?.entry.outcome === 'cloud') got = null;
        if (got?.ready && got.ready.file.size > left) {
          discard(got);
          got = null;
        }
        if (got) reused++;
        else got = await prepare(item, left, network);
        if (!got.ready && away !== before && (got.entry.outcome === 'failed' || got.entry.outcome === 'cloud')) {
          await active();
          got = await prepare(item, left, network);
        }
        // Several are got ready at once, each told the room there was when it began: one that no longer fits is left out.
        if (got.ready && got.ready.file.size > left) {
          got.ready.file.delete();
          got = { entry: { ...got.entry, outcome: 'big' } };
        }
        considered.push(got.entry);
        const { outcome } = got.entry;
        if (outcome === 'cloud') network = false;
        if (outcome === 'cloud' || outcome === 'big' || outcome === 'failed') {
          set({ skipped: { ...job.skipped, [outcome]: (job.skipped[outcome] ?? 0) + 1 } });
        }
        if (got.ready) {
          ready.push(got.ready);
          left -= got.ready.file.size;
          set({ ready: { done: ready.length, of: max } });
          if (plan) sending.push(sendNow(got.ready)); // not waited for: the next export starts at once
        }
      };
      const line = QUICK_FIRST ? quickFirst(batch) : [...batch];
      await Promise.all(Array.from({ length: PREPARING }, async () => {
        for (let item = line.shift(); item; item = line.shift()) await one(item);
      }));
    }
    if (!ready.length) {
      // A job opened for nothing is sealed empty, which cancels it: it holds no estimate against the daily cap.
      opening.then((id) => {
        if (id) supabase.rpc('seal_job', { job: id }).then(() => {}, () => {});
      });
      throw new Error(
        job.skipped.cloud ? "Those clips are in iCloud and didn't download. Check your connection, then try again."
        : job.skipped.failed ? "Photos couldn't hand those clips over. Try again."
        : 'Nothing to make a reel from yet.',
      );
    }
    ready.sort((a, b) => a.item.at - b.item.at);

    // The job opened at the tap, or one created now from what is ready (the old way, also whenever the opened one
    // drew a no). Its items numbered in the order they were taken.
    const create = async () => {
      if (plan) { // what went to the opened job goes again: create_job cancels that one
        for (const r of ready) r.entry.upload_ms = null;
        set({ sent: 0 });
      }
      const { data: row, error } = await supabase.rpc('create_job', {
        day,
        kind,
        genre,
        items: ready.map((r, i) => ({ n: i + 1, ext: r.ext, kind: r.item.kind, taken_at: new Date(r.item.at).toISOString(), bytes: r.file.size })),
      });
      if (error) throw error;
      createdMs = Date.now() - started;
      ready.forEach((r, i) => (r.n = i + 1));
      return row.id as string;
    };

    // Every item not up yet goes on the background session. A round signs every link still needed (each good for 10
    // minutes); what failed, such as a link that expired while waiting its turn, goes again in the next round, once the
    // app is in front (iOS holds back a transfer started in the background). An item already up is never sent twice.
    // Two rounds in a row that send nothing end the make. Then the job is queued.
    // ponytail: the function signs every item on each call (24 at most); ask for one n if that ever shows up
    const deliver = async (opened: string | null) => {
      if (opened) for (const r of ready) r.n = plan!.n.get(r.item.id);
      const id = opened ?? (await create());
      set({ id, total: ready.length });
      let problem = '';
      for (let idle = 0; job.sent < ready.length; ) {
        if (idle === 2) throw new Error(`${problem} Try again.`);
        await active();
        const before = job.sent;
        // A call cut off (the app was left just as it went out, or no network) is a round that sent nothing, not the end.
        const urls = await (opened
          ? Promise.all(ready.filter((r) => r.entry.upload_ms == null).map((r) => signOne(id, r)))
          : call<{ urls: Signed[] }>('media/upload-urls', { job_id: id }).then((r) => r?.urls ?? []))
          .then((u) => u, (e) => {
            if (opened && refused(e)) throw e; // the opened job drew a no: the old way from here
            problem = message(e).replace(/\.?$/, '.');
            return null;
          });
        if (urls) await Promise.all(ready.map(async (r) => {
          if (r.entry.upload_ms != null) return;
          const signed = urls.find((u) => u.n === r.n);
          if (!signed) {
            problem = 'The server sent no upload link for a clip.';
            return;
          }
          problem = (await put(r, signed)) ?? problem;
        }));
        idle = job.sent === before ? idle + 1 : 0;
      }

      // The last upload may finish while the app is away, and iOS can suspend it again mid-call: then try once more
      // when the user is back. not_uploading on that try means the first one got through.
      const queue = () => supabase.rpc(opened ? 'seal_job' : 'queue_job', { job: id });
      let { error: queueError } = await queue();
      if (queueError) {
        await active();
        ({ error: queueError } = await queue());
        if (queueError?.message === 'not_uploading') queueError = null;
      }
      if (queueError) throw queueError;
      set({ status: 'queued' });
    };

    await Promise.all(sending);
    const opened = fallback ? null : await opening;
    try {
      await deliver(opened);
    } catch (e) {
      if (!opened || !refused(e)) throw e;
      fallback = `send:${why(e)}`;
      await deliver(null);
    }
  } catch (e) {
    failure = message(e);
    throw e;
  } finally {
    leaving.remove();
    for (const r of ready) {
      try {
        r.file.delete(); // only our cache copy; the original stays in Photos
      } catch {
        // already gone
      }
    }
    for (const p of pre?.values() ?? []) p.then(discard, () => {}); // got ready early but not taken (a first reel's pick)
    making = false;
    if (fallback && __DEV__) console.warn(`make: sent the old way (${fallback})`);
    // Best effort: a report that does not arrive never fails the make.
    if (job.id) {
      const away = { count: gone.count, ms: gone.ms + (gone.since ? Date.now() - gone.since : 0) };
      const facts = { piped: !!plan && !fallback, fallback, early: reused, created_ms: createdMs, first_upload_ms: firstUploadMs, away };
      const report = phoneReport(Photos.app, Date.now() - started, failure, considered, facts);
      supabase.rpc('job_phone_report', { job: job.id, report }).then(() => {}, () => {});
    }
  }
  return poll(job, onUpdate, stopped);
}

/**
 * Polls a queued or running job every 2 s until it is done, failed or canceled, or until `stopped()` (signed out).
 * While it is queued, `position` says how many jobs the worker takes before it.
 */
export async function poll(job: Job, onUpdate: Update, stopped: () => boolean): Promise<Job> {
  while (job.id && !finished(job.status) && !stopped()) {
    await sleep(POLL_MS);
    const { data } = await supabase.from('jobs').select('status, stage, error, reel_id').eq('id', job.id).maybeSingle();
    // No row or no network: ask again on the next tick.
    if (!data || stopped()) continue;
    const ahead = data.status === 'queued' ? (await supabase.rpc('job_position', { job: job.id })).data : null;
    onUpdate((job = { ...job, status: data.status, stage: data.stage, error: data.error, reelId: data.reel_id, position: typeof ahead === 'number' ? ahead : null }));
  }
  return job;
}
