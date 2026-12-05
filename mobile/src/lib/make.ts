// Making a reel: read the reel's items from the roll through the app's Photos module (iCloud included), create the job,
// upload every item to its presigned URL, queue it, then poll every 2 s until the Dell worker has finished it. The
// server enforces every limit; this only stays inside them. Once the job exists, the phone's report of what became of
// each item it considered goes to jobs.phone, whether the make worked or not.
import { Directory, File, Paths } from 'expo-file-system';
import { AppState } from 'react-native';

import Photos from '../../modules/photos';
import type { Job, RollItem } from '@/data/types';
import { DAY_ITEMS, LONG_CLIP_S, pickItems, QUICK_FIRST } from './rules';
import { entry, handed, phoneReport, presetsFor, quickFirst, rejected, type ReportItem } from './sending';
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

type Ready = { item: RollItem; file: File; ext: string; entry: ReportItem };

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
      ? await Photos.exportVideo(item.id, presetsFor(d.seconds, LONG_CLIP_S), Math.floor(limit * 0.98), network, STALL_MS)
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
  const leaving = AppState.addEventListener('change', (s) => {
    if (s !== 'active') away++;
  });
  try {
    new Directory(Paths.cache, 'rushes-send').delete(); // what a make the app was killed in left behind
  } catch {
    // nothing there
  }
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
        let got = await prepare(item, left, network);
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
        }
      };
      const line = QUICK_FIRST ? quickFirst(batch) : [...batch];
      await Promise.all(Array.from({ length: PREPARING }, async () => {
        for (let item = line.shift(); item; item = line.shift()) await one(item);
      }));
    }
    if (!ready.length) {
      throw new Error(
        job.skipped.cloud ? "Those clips are in iCloud and didn't download. Check your connection, then try again."
        : job.skipped.failed ? "Photos couldn't hand those clips over. Try again."
        : 'Nothing to make a reel from yet.',
      );
    }
    ready.sort((a, b) => a.item.at - b.item.at);

    const { data: row, error } = await supabase.rpc('create_job', {
      day,
      kind,
      genre,
      items: ready.map((r, i) => ({ n: i + 1, ext: r.ext, kind: r.item.kind, taken_at: new Date(r.item.at).toISOString(), bytes: r.file.size })),
    });
    if (error) throw error;
    set({ id: row.id, total: ready.length });

    // Every item goes at once on a background session, which iOS keeps sending while the app is left. A round signs
    // every link (each good for 10 minutes); what failed, such as a link that expired while waiting its turn, goes
    // again in the next round, once the app is in front (iOS holds back a transfer started in the background). An item
    // already up is never sent twice. Two rounds in a row that send nothing end the make.
    // ponytail: the function signs every item on each call (24 at most); ask for one n if that ever shows up
    let problem = '';
    for (let idle = 0; job.sent < ready.length; ) {
      if (idle === 2) throw new Error(`${problem} Try again.`);
      await active();
      const before = job.sent;
      // A call cut off (the app was left just as it went out, or no network) is a round that sent nothing, not the end.
      const urls = await call<{ urls: { n: number; url: string; headers: Record<string, string> }[] }>('media/upload-urls', { job_id: row.id })
        .then((r) => r?.urls ?? [], (e) => {
          problem = message(e).replace(/\.?$/, '.');
          return null;
        });
      if (urls) await Promise.all(ready.map(async (r, i) => {
        if (r.entry.upload_ms != null) return;
        const signed = urls?.find((u) => u.n === i + 1);
        if (!signed) {
          problem = 'The server sent no upload link for a clip.';
          return;
        }
        const t = Date.now();
        try {
          // Exactly the headers the URL was signed with (type and length).
          const res = await r.file.upload(signed.url, { httpMethod: 'PUT', headers: signed.headers, sessionType: 'background' });
          if (res.status < 200 || res.status >= 300) {
            problem = `An upload failed (${res.status}).`;
            return;
          }
        } catch {
          problem = 'An upload stopped.';
          return;
        }
        r.entry.upload_ms = Date.now() - t;
        set({ sent: job.sent + 1 });
      }));
      idle = job.sent === before ? idle + 1 : 0;
    }

    // The last upload may finish while the app is away, and iOS can suspend it again mid-call: then try once more
    // when the user is back. not_uploading on that try means the first one got through.
    let { error: queueError } = await supabase.rpc('queue_job', { job: row.id });
    if (queueError) {
      await active();
      ({ error: queueError } = await supabase.rpc('queue_job', { job: row.id }));
      if (queueError?.message === 'not_uploading') queueError = null;
    }
    if (queueError) throw queueError;
    set({ status: 'queued' });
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
    // Best effort: a report that does not arrive never fails the make.
    if (job.id) {
      const report = phoneReport(Photos.app, Date.now() - started, failure, considered);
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
