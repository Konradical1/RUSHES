// Making a reel: read up to MAX_ITEMS from the roll, create the job, upload each item to its presigned URL, queue it,
// then poll every 2 s until the Dell worker has finished it. The server enforces every limit; this only stays inside them.
import { File, Paths } from 'expo-file-system';
import { Asset } from 'expo-media-library';

import type { Job, RollItem } from '@/data/types';
import { isoDate, pickItems } from './rules';
import { call, supabase } from './supabase';

// ponytail: a copy of settings.max_items, which only the service role reads (create_job raises too_many_items past it); read it through an RPC if it starts changing
export const MAX_ITEMS = 12;
const MAX_BYTES = 150 * 1024 * 1024; // the media function signs nothing bigger
// All of a job's items together. Mirrors the worker's MAX_BYTES in engine/worker/lib.mjs, which only refuses a bigger
// job after the whole upload, so the phone keeps to it while picking.
const MAX_JOB_BYTES = 1.5e9;
const SLOW_MS = 60_000; // Photos taking longer than this to hand over one item: treat it as not on the phone
const POLL_MS = 2000;

/** The extensions create_job accepts (and the media function has a content type for). Keep the three lists equal. */
const EXTS = new Set(['jpg', 'jpeg', 'png', 'heic', 'heif', 'webp', 'mov', 'mp4', 'm4v']);

type Ready = { item: RollItem; file: File; ext: string };

const finished = (s: Job['status']) => s === 'done' || s === 'failed' || s === 'canceled';
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const within = <T>(p: Promise<T>, ms: number) => Promise.race([p, sleep(ms).then((): never => { throw new Error('slow'); })]);

/**
 * A copy of the item in the cache to upload from: a background upload runs in another process, which cannot read
 * Photos' own files. 'cloud' when it is not on the phone (iCloud only, gone, or too slow to hand over: never waits on
 * a download), 'big' for anything over 150 MB or over the `left` bytes the job still has room for, null for a format
 * the server does not take (ProRAW .dng, GIF).
 */
async function prepare(item: RollItem, n: number, left: number): Promise<Ready | 'cloud' | 'big' | null> {
  const asset = new Asset(item.id);
  let src: File;
  try {
    if (await within(asset.getIsInCloud(), SLOW_MS)) return 'cloud';
    src = new File(await within(asset.getUri(), SLOW_MS));
  } catch {
    return 'cloud';
  }
  const ext = src.extension.replace('.', '').toLowerCase();
  if (!EXTS.has(ext)) return null;
  // Photos go up as they are. ponytail: no on-device transcode; trim on the phone when the engine's phone-side cut lands
  if (src.size > Math.min(MAX_BYTES, left)) return 'big';
  const file = new File(Paths.cache, `upload-${n}.${ext}`);
  await src.copy(file, { overwrite: true });
  return { item, file, ext };
}

type Update = (job: Job) => void;

/**
 * Makes a reel of `kind` in `genre` ('auto' lets the worker choose) from `items` (oldest first). Reports every change
 * through `onUpdate` and resolves with the job once it is done, failed or canceled. Throws when a step fails before
 * the job is queued; the unqueued job is then left behind in 'uploading', which the worker never picks up.
 */
export async function make(kind: Job['kind'], genre: string, items: RollItem[], onUpdate: Update, stopped: () => boolean): Promise<Job> {
  let job: Job = { id: null, kind, status: 'uploading', stage: null, sent: 0, total: 0, skipped: { cloud: 0, big: 0 }, error: null, reelId: null };
  const set = (patch: Partial<Job>) => onUpdate((job = { ...job, ...patch }));
  set({});

  const ready: Ready[] = [];
  try {
    // Pick, read, and pick again from what is left to stand in for anything skipped, until there are enough. Only the
    // first reel refills, from the week: a daily or a remake sends at most what the review sheet showed (the same
    // pickItems of the day), because the sheet promises nothing else leaves the phone.
    let pool = kind === 'first' ? items : pickItems(items, MAX_ITEMS);
    let n = 0;
    let left = MAX_JOB_BYTES;
    while (ready.length < MAX_ITEMS && pool.length) {
      const batch = pickItems(pool, MAX_ITEMS - ready.length);
      pool = pool.filter((i) => !batch.includes(i));
      for (const item of batch) {
        const got = await prepare(item, n++, left);
        if (got === 'cloud' || got === 'big') set({ skipped: { ...job.skipped, [got]: job.skipped[got] + 1 } });
        else if (got) {
          ready.push(got);
          left -= got.file.size;
        }
      }
    }
    if (!ready.length) {
      throw new Error(job.skipped.cloud ? 'Those photos are only in iCloud. Open them in Photos once, then try again.' : 'Nothing to make a reel from yet.');
    }
    ready.sort((a, b) => a.item.at - b.item.at);

    const { data: row, error } = await supabase.rpc('create_job', {
      day: isoDate(new Date()),
      kind,
      genre,
      items: ready.map((r, i) => ({ n: i + 1, ext: r.ext, kind: r.item.kind, taken_at: new Date(r.item.at).toISOString(), bytes: r.file.size })),
    });
    if (error) throw error;
    set({ id: row.id, total: ready.length });

    for (const [i, r] of ready.entries()) {
      // Signed just before each PUT: a link lasts 10 minutes, and the uploads before this one may have taken longer.
      // ponytail: the function signs every item on each call (12 at most); ask for one n if that ever shows up
      const { urls } = await call<{ urls: { n: number; url: string; headers: Record<string, string> }[] }>('media/upload-urls', { job_id: row.id });
      const signed = urls?.find((u) => u.n === i + 1);
      if (!signed) throw new Error('The server sent no upload link for a clip. Try again.');
      // Exactly the headers the URL was signed with (type and length).
      // ponytail: foreground session. expo-file-system 58.0.15 crashes the app when it creates its background session
      // (it reads a main-thread-only list off the main thread), so an upload stops if the app is left for long. Each
      // item is signed just before it goes, so coming back carries on from the next item; go back to 'background' once fixed.
      const res = await r.file.upload(signed.url, { httpMethod: 'PUT', headers: signed.headers, sessionType: 'foreground' });
      if (res.status < 200 || res.status >= 300) throw new Error(`An upload failed (${res.status}). Try again.`);
      set({ sent: i + 1 });
    }

    const { error: queueError } = await supabase.rpc('queue_job', { job: row.id });
    if (queueError) throw queueError;
    set({ status: 'queued' });
  } finally {
    for (const r of ready) {
      try {
        r.file.delete(); // only our cache copy; the original stays in Photos
      } catch {
        // already gone
      }
    }
  }
  return poll(job, onUpdate, stopped);
}

/** Polls a queued or running job every 2 s until it is done, failed or canceled, or until `stopped()` (signed out). */
export async function poll(job: Job, onUpdate: Update, stopped: () => boolean): Promise<Job> {
  while (job.id && !finished(job.status) && !stopped()) {
    await sleep(POLL_MS);
    const { data } = await supabase.from('jobs').select('status, stage, error, reel_id').eq('id', job.id).maybeSingle();
    // No row or no network: ask again on the next tick.
    if (data && !stopped()) onUpdate((job = { ...job, status: data.status, stage: data.stage, error: data.error, reelId: data.reel_id }));
  }
  return job;
}
