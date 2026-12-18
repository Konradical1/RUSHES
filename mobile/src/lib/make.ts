// Making a reel: read the reel's items from the roll through the app's Photos module (iCloud included), create the job,
// upload every item to its presigned URL, queue it, then poll every 2 s until the Dell worker has finished it (with
// PIPELINE_UPLOADS the job is opened at the tap and each item goes as soon as it is read; with PREPARE_DAY what the day
// inbox already holds is not sent again). The
// server enforces every limit; this only stays inside them. Once the job exists, the phone's report of what became of
// each item it considered goes to jobs.phone, whether the make worked or not.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import * as Notifications from 'expo-notifications';
import { AppState, Platform } from 'react-native';

import Photos, { type Score } from '../../modules/photos';
import type { Job, RollItem } from '@/data/types';
import { keepOpen } from './pace';
import { DAY_ITEMS, LONG_CLIP_KBPS, LONG_CLIP_S, LONG_CLIP_SIZE, pickBest, pickItems, PIPELINE_UPLOADS, PREPARE_DAY, PREPARE_EARLY, QUICK_FIRST, withoutJunk, type Judged } from './rules';
import {
  clientKey, dayPlan, entry, FOR_TODAY, fromInbox, handed, phoneReport, planned, presetsFor, quickFirst, REFUSED, refused, rejected, repick, why, type Ledger,
  type ReportItem,
} from './sending';
import { call, supabase } from './supabase';

const MAX_BYTES = 150 * 1024 * 1024; // the media function signs nothing bigger
// All of a job's items together. Mirrors the worker's MAX_BYTES in engine/worker/lib.mjs, which only refuses a bigger
// job after the whole upload, so the phone keeps to it while picking.
const MAX_JOB_BYTES = 1.5e9;
const MIN_CLIP_BYTES = 5e6; // less room than this left in the job would cut a clip to nothing: it is 'big' instead
const STALL_MS = 60_000; // Photos making no progress on one item (a download or an export) for this long: 'cloud'
const POLL_MS = 2000;
// A poll gives up after this, so another make can start; the store follows the job again on the next open. Just past
// job_position's 30 minutes (20261209000300_stuck_jobs.sql), which fails a job that has waited that long.
const POLL_MAX_MS = 32 * 60_000;
// The waits between delivery rounds that sent nothing (no connection for a moment), and before each new try at queueing
// the job: the make gives up when they run out, about half a minute after the first one.
const RETRY_MS = [2000, 5000, 10_000, 20_000];
/** How long to wait before try `n` + 1 after `n` that came to nothing (1 is the first); null: give up. */
export const retryWait = (n: number): number | null => RETRY_MS[n - 1] ?? null;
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
  if (passing) return; // the day inbox's file is in it: the next wipe then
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
  if (PREPARE_DAY) items = items.filter((i) => !fromInbox(ledger?.items, i)); // the make points those at the day inbox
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

/**
 * A make on the phone (local.ts): gets `items` ready in the cache as make() does, taking over what the style screen got
 * ready, and sends nothing. Call it before anything is awaited, so the style screen closing behind the make finds
 * nothing to throw away. `files` are the ready ones, oldest first; what was left out is counted into the job through
 * `set` as make() counts it. Until `release()` nothing else empties the folder (no early start, no day-inbox pass), so
 * the phone can read them; release() deletes them.
 */
export function gather(items: RollItem[], set: (patch: Partial<Job>) => void) {
  const pre = early?.got ?? null;
  early = null;
  making = true;
  if (!pre) wipe();
  const ready: Ready[] = [];
  const skipped = { cloud: 0, big: 0, failed: 0 };
  let away = 0; // as in make(): an export iOS stopped in the background is tried once more when the user is back
  const leaving = AppState.addEventListener('change', (s) => {
    if (s !== 'active') away++;
  });
  const files = (async () => {
    let network = true; // as in make(): one item stuck in iCloud keeps the rest off the network
    const line = QUICK_FIRST ? quickFirst(items) : [...items];
    set({ ready: { done: 0, of: items.length } });
    await Promise.all(Array.from({ length: PREPARING }, async () => {
      for (let item = line.shift(); item; item = line.shift()) {
        let got = (await pre?.get(item.id)?.catch(() => null)) ?? null;
        pre?.delete(item.id);
        if (got?.entry.outcome === 'failed' || got?.entry.outcome === 'cloud') got = null;
        const before = away;
        got ??= await prepare(item, MAX_JOB_BYTES, network);
        if (!got.ready && away !== before && (got.entry.outcome === 'failed' || got.entry.outcome === 'cloud')) {
          await active();
          got = await prepare(item, MAX_JOB_BYTES, network);
        }
        const { outcome } = got.entry;
        if (outcome === 'cloud') network = false;
        if (outcome === 'cloud' || outcome === 'big' || outcome === 'failed') {
          skipped[outcome]++;
          set({ skipped: { ...skipped } });
        }
        if (got.ready) {
          ready.push(got.ready);
          set({ ready: { done: ready.length, of: items.length } });
        }
      }
    }));
    return ready.sort((a, b) => a.item.at - b.item.at).map((r) => ({ id: r.item.id, uri: r.file.uri, taken: r.item.at }));
  })();
  const release = () => {
    leaving.remove();
    for (const r of ready) discard({ entry: r.entry, ready: r }); // only our cache copies; the originals stay in Photos
    for (const p of pre?.values() ?? []) p.then(discard, () => {}); // got ready early but no longer picked
    making = false;
  };
  return { files, release };
}

// PREPARE_DAY: the day inbox. What this phone sent before the tap (sending.ts Ledger), kept in AsyncStorage; null until
// the first pass of this launch has read it, and then a make sends everything as before.
const LEDGER = 'rushes.inbox.v1';
let ledger: Ledger | null = null;
let passing = false; // a pass is running: its file may be in the cache folder
let halt = new AbortController(); // stopDay cancels the pass's upload under way
let again: Parameters<typeof pass> | null = null;
let passes = Promise.resolve();

/**
 * With the yes to send as you go: sends today's picked photos and short clips to the day inbox ahead of the tap, one at
 * a time on the background upload session, so the worker has them, and their notes, before the make; and drops on the
 * server what was taken out of the roll or edited since it went. `roll` and `picked` are the store's; `since` is the
 * start of today. Called when the roll changes and when the app comes to the front; a call during a pass runs once
 * after it, with the latest roll. It yields to the style screen and to a make (the same exports, the same folder),
 * leaves what is only in iCloud for the tap, and stops at any no (the inbox is off, a yes is missing) or lost
 * connection. Nothing here fails a make or shows an error. Resolves when the passes are over.
 */
export function sendDay(uid: string, roll: RollItem[], picked: RollItem[], since: number): Promise<void> {
  if (!PREPARE_DAY) return passes;
  again = [uid, roll, picked, since];
  if (passing) return passes;
  passing = true;
  return (passes = (async () => {
    for (let a: Parameters<typeof pass> | null = again; a; a = again) {
      again = null;
      await pass(...a).catch(() => {});
    }
    passing = false;
  })());
}

async function pass(uid: string, roll: RollItem[], picked: RollItem[], since: number) {
  if (!roll.length) return; // not read yet, or no access: not a reason to drop everything
  if (ledger?.uid !== uid) {
    let saved: Ledger | null = null;
    try {
      saved = JSON.parse((await AsyncStorage.getItem(LEDGER).catch(() => null)) ?? 'null');
    } catch {
      // a torn write: started again
    }
    ledger = saved?.uid === uid && typeof saved.items === 'object' && saved.items ? saved : { uid, items: {} };
  }
  const l = ledger;
  const stop = halt.signal;
  const save = () => (ledger === l ? AsyncStorage.setItem(LEDGER, JSON.stringify(l)).catch(() => {}) : undefined); // not once stopDay
  const { drop, send } = dayPlan(l.items, roll, picked, since, LONG_CLIP_S);
  if (drop.length) {
    const ids = drop.flatMap((id) => l.items[id].id ?? []);
    const { error } = ids.length ? await supabase.rpc('inbox_drop', { ids }) : { error: null };
    if (!error) {
      for (const id of drop) delete l.items[id];
      await save();
    }
  }
  if (!send.length || making || early || AppState.currentState !== 'active') return;
  // Every inbox call checks the switch and both yeses before its item, so a key that cannot be one answers bad_item only
  // when the inbox is open to this person: one call, instead of an export, to hear that it is not.
  const probe = await supabase.rpc('inbox_sign', { client_key: '', kind: 'photo', ext: 'jpg', bytes: 1, taken_at: new Date().toISOString() });
  if (probe.error?.message !== 'bad_item') return;
  for (const item of quickFirst(send)) {
    if (making || early || ledger !== l || AppState.currentState !== 'active') break;
    const got = await prepare(item, MAX_BYTES, false);
    if (!got.ready) continue; // only in iCloud, or Photos could not hand it over: the tap gets it as before
    const key = clientKey(item);
    try {
      const r = await call<{ id: string; status: string; url?: string; headers?: Record<string, string> }>('media/inbox-url', {
        client_key: key, kind: item.kind, ext: got.ready.ext, bytes: got.ready.file.size, taken_at: new Date(item.at).toISOString(),
      });
      if (ledger !== l) { // stopDay meanwhile, whose drop may have come before this row
        supabase.rpc('inbox_drop', { ids: [r.id] }).then(() => {}, () => {});
        break;
      }
      l.items[item.id] = { key, id: r.id, state: r.url ? 'signed' : 'sent', bytes: got.ready.file.size }; // no url: the server has it already
      await save();
      if (r.url) {
        const res = await got.ready.file.upload(r.url, { httpMethod: 'PUT', headers: r.headers, sessionType: 'background', signal: stop });
        if (res.status >= 200 && res.status < 300) {
          l.items[item.id].state = 'sent';
          await save();
        }
      }
    } catch (e) {
      // No connection or the server's own error: the next pass tries again. A no to this person (the switch, a yes): the
      // next pass's probe hears it before any export.
      const no = refused(e) ? why(e) : 'offline';
      if (['offline', 'server', 'inbox_off', 'no_consent', 'no_prepare'].includes(no)) break;
      l.items[item.id] = { key, id: null, state: 'no' }; // refused (inbox_full, daily_cap, ...): it goes at the tap
      await save();
      if (no === 'inbox_full' || no === 'daily_cap') break; // and the rest would hear it too
    } finally {
      discard(got);
    }
  }
}

/** The yes to send as you go was taken back: what went is dropped on the server, and this phone forgets it. */
export function stopDay() {
  forget();
  halt.abort();
  halt = new AbortController();
  AsyncStorage.removeItem(LEDGER).catch(() => {});
  supabase.rpc('inbox_drop', { ids: null }).then(() => {}, () => {});
}

/** Another account, or none: what this phone sent is not theirs to point a make at. It stays saved for its own account.
 * A pass queued meanwhile goes too: it would read that ledger back in (or, after stopDay, send again). */
export function forget() {
  ledger = null;
  again = null;
}

/** The style screen opened, with the yes to send as you go: the worker writes this person's notes first. */
export function noteNow() {
  if (PREPARE_DAY) supabase.rpc('inbox_note_now').then(() => {}, () => {});
}

// The first reel's judges, by id: what the Photos module made of each roll item (`score`, on the phone, nothing sent),
// and once you said yes to AI consent what the server's look added (`understand`: interest, junk). Kept for as long as
// the app runs; a new item is judged when it is first seen.
const scores = new Map<string, Score & Judged>();
let judging: Promise<void> = Promise.resolve();
// A first reel waits this long at most for judging still under way, then picks with what it has. The look starts at
// the consent tap, right before the make: a week of 150 is a few seconds of previews and 8 Haiku calls side by side.
const JUDGE_WAIT_MS = 20_000;

/** Judges the items not judged yet, one call after another. The store calls it as soon as the week is read in onboarding. */
export function judge(items: RollItem[]): Promise<void> {
  judging = judging.then(async () => {
    const ids = items.map((i) => i.id).filter((id) => !scores.has(id));
    if (!ids.length || !Photos.score) return; // an older build: the first reel picks as before
    for (const s of await Photos.score(ids)) scores.set(s.id, s);
  }).catch(() => {});
  return judging;
}

// The server's look (supabase/functions/judge): Claude Haiku rates a small preview of each item for how much it would
// make the reel worth watching. ponytail: a week of more than LOOK_MAX sends an even spread of it (pickItems); the rest
// is picked by the phone's judge alone. Rank by that first if heavy weeks show dull picks.
const LOOK_MAX = 150;
const LOOK_BATCH = 20; // previews per call (the function takes 25)
const LOOK_PX = 384; // about 150 tokens a preview
const looked = new Set<string>(); // rated, or being rated

/**
 * Has the server look at the items not looked at yet, after the phone's judge (so its junk is never sent). Only for
 * someone who said yes to AI consent: the store calls it then, and a first reel waits for it as for `judge`. A call
 * that fails leaves its items to the phone's judge, and to the next look.
 */
export function understand(items: RollItem[]): Promise<void> {
  judging = judging.then(async () => {
    if (!Photos.previews) return;
    const todo = pickItems(withoutJunk(items, scores).filter((i) => !looked.has(i.id)), LOOK_MAX);
    todo.forEach((i) => looked.add(i.id));
    const batches = Array.from({ length: Math.ceil(todo.length / LOOK_BATCH) }, (_, n) => todo.slice(n * LOOK_BATCH, (n + 1) * LOOK_BATCH));
    await Promise.all(batches.map(async (batch) => {
      try {
        const jpeg = new Map((await Photos.previews!(batch.map((i) => i.id), LOOK_PX)).map((p) => [p.id, p.jpeg]));
        const sent = batch.filter((i) => jpeg.has(i.id));
        if (!sent.length) return;
        const got = await call<{ items: ({ interest: number; junk: boolean } | null)[] }>('judge', {
          items: sent.map((i) => ({ jpeg: jpeg.get(i.id), kind: i.kind, seconds: (i.duration ?? 0) / 1000 })),
        });
        sent.forEach((i, n) => {
          const r = got.items[n];
          if (r) scores.set(i.id, { ...scores.get(i.id)!, ...r });
        });
      } catch (e) {
        batch.forEach((i) => looked.delete(i.id));
        if (__DEV__) console.warn('judge', e);
      }
    }));
  }).catch(() => {});
  return judging;
}

/** Judges the week and has the server look at it (understand), waiting JUDGE_WAIT_MS at most. */
export function lookAt(items: RollItem[]): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  judge(items);
  return Promise.race([understand(items), new Promise<void>((go) => (timer = setTimeout(go, JUDGE_WAIT_MS)))]).finally(() => clearTimeout(timer));
}

/** Which clip is which of the day's three (data/shots.ts jobShots sets it: this file is also run outside the app, by tests). */
let shotsFor: (day: string, n: (clip: string) => number | undefined) => { words: string; n: number | null }[] | null = () => null;
export const setShotsFor = (fn: typeof shotsFor) => void (shotsFor = fn);
/** The day's three for a job whose items `n` numbers (by roll id), as set_job_shots takes them; null without them. */
export const dayShots = (day: string, n: (clip: string) => number | undefined) => shotsFor(day, n);

/** The `max` best of `items` by what the judges have said so far (rules.ts pickBest), oldest first. */
export const bestOf = (items: RollItem[], max: number) => pickBest(items, scores, max);

type Update = (job: Job) => void;

/**
 * Makes the reel of `day` (YYYY-MM-DD), of `kind` and in `genre` ('auto' lets the worker choose), from `items` (oldest
 * first): the week for a first reel, which takes the 12 best of it (pickBest); for a daily or a remake exactly what goes in. Reports every change
 * through `onUpdate` and resolves with the job once it is done, failed or canceled. Throws when a step fails before
 * the job is queued; the unqueued job is then left behind in 'uploading', which the worker never picks up.
 * `keep`: the style screen's "share these clips" switch was on; the job is marked to keep them (set_keep) as soon as it
 * has an id, opened or created. A no from set_keep never stops the make.
 * `exact`: a first reel whose picks you reviewed in onboarding (store roll.first): `items` are those picks, and they go
 * in as they are, like a daily's (no best-of, no stand-ins from the rest of the week).
 * `week`: `items` is the week to take the best of (a first reel; a remake of the weekly first reel too), unless `exact`.
 */
export async function make(kind: Job['kind'], genre: string, items: RollItem[], day: string, onUpdate: Update, stopped: () => boolean, keep = false, exact = false, week = kind === 'first'): Promise<Job> {
  const kept = (id: string) => {
    if (keep) Promise.resolve(supabase.rpc('set_keep', { job: id, on: true })).then(() => {}, () => {});
    return id;
  };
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
  // Left while the clips need the app (pace.ts keepOpen: getting them ready, and on Android the uploads too): a
  // reminder 20 s later, taken back if the app is in front again by then or once the job is queued.
  let reminder: Promise<string | void> | null = null;
  const remind = (on: boolean) => {
    const was = reminder;
    reminder = on
      ? Notifications.scheduleNotificationAsync({
          content: { title: "your reel isn't sent yet.", body: 'open RUSHES to finish it.' },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 20 },
        }).catch(() => {})
      : null;
    was?.then((id) => id && Notifications.cancelScheduledNotificationAsync(id)).catch(() => {});
  };
  const leaving = AppState.addEventListener('change', (s) => {
    if (s !== 'active') away++;
    if (s === 'background' && !gone.since) {
      gone.count++;
      gone.since = Date.now();
      if (keepOpen(job, Platform.OS === 'android')) remind(true);
    } else if (s === 'active' && gone.since) {
      gone.ms += Date.now() - gone.since;
      gone.since = 0;
      remind(false);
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
  let refusal: unknown = null; // a REFUSED no from open_job: the exports stop and the make fails with it
  const plan = PIPELINE_UPLOADS && !week ? planned(items, MAX_BYTES) : null;
  const noOpen = (e: unknown) => {
    if (REFUSED.includes(why(e))) refusal = e;
    else fallback = `open:${why(e)}`;
    return null;
  };
  const opening: Promise<string | null> = plan
    ? Promise.resolve(supabase.rpc('open_job', { day, kind, genre, items: plan.items })).then(({ data, error }) => {
        if (error) return noOpen(error);
        createdMs = Date.now() - started;
        return kept((data as { id: string }).id);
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
  // PREPARE_DAY: items the day inbox holds (sent before the tap, unchanged since), by roll id. Once the job is open,
  // use_inbox points the ones the server has at its copy; those are not got ready or sent here. Each waits for that
  // answer and goes as before if it is not among them; a no from use_inbox, and they all do.
  const refs = new Map(PREPARE_DAY && plan ? items.flatMap((i) => {
    const inbox = fromInbox(ledger?.items, i);
    return inbox ? [[i.id, { n: plan.n.get(i.id)!, inbox }] as const] : [];
  }) : []);
  let inboxWhy: string | null = null;
  const inboxed: Promise<number[]> = refs.size
    ? opening.then(async (id) => {
        if (!id) return [];
        const { data, error } = await supabase.rpc('use_inbox', { job: id, refs: [...refs.values()] });
        if (error) throw error;
        return data as number[];
      }).catch((e) => {
        inboxWhy = why(e);
        return [];
      })
    : Promise.resolve([]);
  const taken: RollItem[] = []; // what came from the inbox
  // What those take of the job's 1.5 GB if use_inbox takes them all (it and sign_item count them): kept out of the room
  // from the start, and given back for each one it does not take, which is then got ready here.
  const held = new Map([...refs.keys()].map((id) => [id, ledger?.items[id]?.bytes ?? 0]));

  try {
    // Pick, read, and pick again from what is left to stand in for anything skipped, until there are enough. Only a
    // first reel whose picks were not reviewed (`exact`) refills, from the week: a daily or a remake sends at most what the review sheet showed (the store's
    // roll.picked, which `items` then is), because the sheet promises nothing else leaves the phone.
    // A first reel takes the best of the week by the phone's judge (pickBest), and what stands in for a skipped item is
    // the next best; screenshots and the like never stand in (withoutJunk), unless the week has nothing else.
    const best = week && !exact;
    const max = best ? DAY_ITEMS : items.length;
    if (best) await lookAt(items);
    let pool = best ? withoutJunk(items, scores) : items;
    let left = MAX_JOB_BYTES - [...held.values()].reduce((a, b) => a + b, 0);
    // ponytail: once one item could not come off iCloud (offline or too slow), the rest of this make stays off the
    // network, so a bad connection costs one stall and not one per item.
    let network = true;
    const one = async (item: RollItem) => {
      if (refusal) return; // the make fails once the exports under way are done
      const ref = refs.get(item.id);
      if (ref && (await inboxed).includes(ref.n) && !fallback) {
        taken.push(item);
        set({ sent: job.sent + 1, ready: { done: ready.length + taken.length, of: max } });
        return;
      }
      left += held.get(item.id) ?? 0; // not from the inbox after all
      held.delete(item.id);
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
        set({ ready: { done: ready.length + taken.length, of: max } });
        if (plan) sending.push(sendNow(got.ready)); // not waited for: the next export starts at once
      }
    };
    while (!refusal && ready.length < max && pool.length) {
      const batch = best ? pickBest(pool, scores, max - ready.length) : pickItems(pool, max - ready.length);
      pool = pool.filter((i) => !batch.includes(i));
      set({ ready: { done: ready.length + taken.length, of: max } });
      const line = QUICK_FIRST ? quickFirst(batch) : [...batch];
      await Promise.all(Array.from({ length: PREPARING }, async () => {
        for (let item = line.shift(); item; item = line.shift()) await one(item);
      }));
    }
    if (refusal) throw refusal;
    if (!ready.length && !taken.length) {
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
      // What the day inbox gave the opened job has no file here: got ready now, as with no inbox (`fallback` is set).
      if (taken.length) {
        for (const item of taken.splice(0)) await one(item);
        ready.sort((a, b) => a.item.at - b.item.at);
      }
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
      return kept(row.id as string);
    };

    // Every item not up yet goes on the background session. A round signs every link still needed (each good for 10
    // minutes); what failed, such as a link that expired while waiting its turn, goes again in the next round, once the
    // app is in front (iOS holds back a transfer started in the background). An item already up is never sent twice.
    // A round that sends nothing (the connection dropped for a moment) is tried again after a wait (retryWait); when
    // the waits run out, the make ends. Then the job is queued.
    // ponytail: the function signs every item on each call (24 at most); ask for one n if that ever shows up
    const deliver = async (opened: string | null) => {
      if (opened) for (const r of ready) r.n = plan!.n.get(r.item.id);
      const id = opened ?? (await create());
      set({ id, total: ready.length + taken.length });
      let problem = '';
      for (let idle = 0; job.sent < ready.length + taken.length; ) {
        if (idle) {
          const wait = retryWait(idle);
          if (wait === null) throw new Error(`${problem} Try again.`);
          await sleep(wait);
        }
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
      // when the user is back. Every clip is up by now, so a call that did not get through (no connection) is tried
      // again with the rounds' waits. not_uploading on a later try means an earlier one got through.
      // Which clip is which of the day's three, so the script can say so. A server without it, or no network: the reel
      // is made without (the queue call below is the one that must get through).
      const shots = kind === 'daily' ? shotsFor(day, (clip) => ready.find((r) => r.item.id === clip)?.n) : null;
      if (shots) await Promise.resolve(supabase.rpc('set_job_shots', { job: id, shots })).then(() => {}, () => {});
      const queue = () => supabase.rpc(opened ? 'seal_job' : 'queue_job', { job: id });
      let { error: queueError } = await queue();
      for (let n = 1; queueError && (n === 1 || !refused(queueError)); n++) {
        const wait = retryWait(n);
        if (wait === null) break;
        await sleep(wait);
        await active();
        ({ error: queueError } = await queue());
        if (queueError?.message === 'not_uploading') queueError = null;
      }
      if (queueError) throw queueError;
      set({ status: 'queued' });
    };

    await Promise.all(sending);
    const opened = fallback ? null : await opening;
    if (refusal) throw refusal; // heard only after the last export
    try {
      await deliver(opened);
    } catch (e) {
      if (!opened || !refused(e)) throw e;
      fallback = `send:${why(e)}`;
      await deliver(null);
    }
  } catch (e) {
    failure = message(e);
    if (FOR_TODAY.includes(why(e))) set({ noRetry: true });
    throw e;
  } finally {
    leaving.remove();
    remind(false);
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
      const inbox = refs.size ? { inbox: { asked: refs.size, took: taken.length, why: inboxWhy } } : {};
      const facts = { piped: !!plan && !fallback, fallback, early: reused, created_ms: createdMs, first_upload_ms: firstUploadMs, away, ...inbox };
      const report = phoneReport(Photos.app, Date.now() - started, failure, considered, facts);
      supabase.rpc('job_phone_report', { job: job.id, report }).then(() => {}, () => {});
    }
  }
  return poll(job, onUpdate, stopped);
}

/**
 * Polls a queued or running job every 2 s until it is done, failed or canceled, or until `stopped()` (signed out), or
 * POLL_MAX_MS have gone by and a read since worked: then it resolves with the job as it is, still on its way.
 * While it is queued, `position` says how many jobs the worker takes before it.
 */
export async function poll(job: Job, onUpdate: Update, stopped: () => boolean): Promise<Job> {
  const until = Date.now() + POLL_MAX_MS;
  while (job.id && !finished(job.status) && !stopped()) {
    await sleep(POLL_MS);
    // First, so a job it fails for waiting too long (20261209000300_stuck_jobs.sql) or for a worker that stopped
    // (20261210003000_launch_hardening.sql) reads as failed just below.
    const ahead = job.status === 'queued' || job.status === 'running' ? (await supabase.rpc('job_position', { job: job.id })).data : null;
    const { data } = await supabase.from('jobs').select('status, stage, error, reel_id').eq('id', job.id).maybeSingle();
    // No row or no network: ask again on the next tick.
    if (!data || stopped()) continue;
    const position = data.status === 'queued' && typeof ahead === 'number' ? ahead : null;
    onUpdate((job = { ...job, status: data.status, stage: data.stage, error: data.error, reelId: data.reel_id, position }));
    if (Date.now() >= until) break; // only after a read that worked, so it never stops on an old status
  }
  return job;
}
