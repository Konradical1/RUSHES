// Making a reel on the phone: words only and on phone (data/types.ts Way). The picks are got ready as files as for best
// (make.ts gather; nothing is sent), the phone's maker (localreel.ts) makes the reel from them, and the reel is kept in
// Documents/reels/<account> and saved as a row (save_phone_reel), so posting, likes, comments, notes and the streak work as they
// do for best. Nothing here sends a photo, video, frame or preview: words only sends the words the phone wrote about the
// picks (create_words_job) and gets the story back, the voice goes through our computer (the native module calls
// supabase/functions/voice), and a reel goes up only when it is posted, or remade while posted (sendReel).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { AppState } from 'react-native';

import type { Job, RollItem } from '@/data/types';
import LocalReel from './localreel';
import { dayShots, gather } from './make';
import { FOR_TODAY, REFUSED, why } from './sending';
import { call, supabase, voiceRelay } from './supabase';

const POLL_MS = 2000; // as make.ts polls a job
const STORY_WAIT_MS = 90_000; // words only: our computer has this long to write the story, then the phone writes it
// How long making takes once the picks are ready, for the making screen's pace (it is never counted as server time).
// On an iPhone 15 Pro Max a reel on the phone took 26 to 33 s; words only waits for the story too.
const EXPECT_MS = { words: 60_000, phone: 30_000 };
const PENDING = 'rushes.pending.v1'; // finished reels not saved or not uploaded yet
const WORDS = 'rushes.words.v1'; // the last words job, to use again for the same picks
// What save_phone_reel says no to for good: no later load changes it, so the reel and its record go. Not PGRST* (a server
// without save_phone_reel yet, a token that ran out) or not_signed_in: a later load saves those.
const FOR_GOOD = ['bad_day', 'bad_seconds', 'bad_genre', 'bad_kind', 'bad_way', 'too_long', 'blocked_word'];
const DAY_MS = 86_400_000;

// The maker's stages (LocalReel's ReelMaker, in its order) as the server reports its own (pace.ts STAGE_FLOOR).
const STAGES: Record<string, string> = {
  sense: 'describe', notes: 'describe', finishNotes: 'describe', story: 'story', voice: 'voice',
  prepare: 'cut', timeline: 'cut', renderPlan: 'cut', mix: 'cut', render: 'render',
};

export type LocalMake = {
  way: 'words' | 'phone';
  kind: Job['kind'];
  genre: string; // rules.ts LOCAL_STYLES
  items: RollItem[]; // exactly what goes in
  day: string;
  owner: string; // your username, for the styles that say it
  uid: string;
};

/** A finished reel waiting on the server: not saved yet (offline), or saved and still to go up (`upload`: a remake of a
 * posted one). Kept in AsyncStorage until done; its files are in Documents/reels, named for `make` until `reel` is known. */
type Pending = {
  uid: string; make: string; day: string; kind: Job['kind']; genre: string; way: 'words' | 'phone';
  title: string | null; seconds: number | null; musicCredit: string | null; engine: string | null; writer: string | null;
  job: string | null; reel?: string; upload?: boolean;
};

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const text = (v: unknown) => (typeof v === 'string' && v ? v : null);

// ---------- the files ----------

// In a folder for the account, so deleting it deletes its reels and no one else's. A saved reel's files are
// <reel id>.<make>.mp4 and .jpg: a remake keeps the reel id, and a new name is what makes the players and expo-image's
// cache (keyed by the URI) show the new one. Not saved yet: <make>.mp4 and .jpg.
const shelf = (uid: string) => new Directory(Paths.document, 'reels', uid);
const SAVED = /^([0-9a-f-]{36})\.([0-9a-z]+)\.mp4$/;

/** The reels this phone keeps for `uid`, by reel id, as file:// URIs (the newest make of each). Read on every load. */
export function onPhone(uid: string): Map<string, { video: string; poster: string | null }> {
  const found = new Map<string, { video: string; poster: string | null }>();
  const dir = shelf(uid);
  if (!dir.exists) return found;
  // Sorted, so the later make wins if a crash left two: make ids start with the time.
  for (const f of dir.list().sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const m = SAVED.exec(f.name);
    if (!m) continue;
    const poster = new File(dir, `${m[1]}.${m[2]}.jpg`);
    found.set(m[1], { video: f.uri, poster: poster.exists ? poster.uri : null });
  }
  return found;
}

/** Deletes the files this phone keeps for `uid`'s `reel` (deleted, or remade on our computer), but those of make `but`. */
export function dropFiles(uid: string, reel: string, but?: string) {
  const dir = shelf(uid);
  if (!dir.exists) return;
  for (const f of dir.list()) {
    if (f.name.startsWith(`${reel}.`) && !(but && f.name.startsWith(`${reel}.${but}.`))) f.delete();
  }
}

/**
 * Deletes the files of `uid`'s reels that this load did not bring (`rows`: deleted elsewhere, or older than the reels
 * shown), once their make is a day old: a reel saved while the load was on its way is not in it yet.
 */
export function dropGone(uid: string, rows: Set<string>, now = Date.now()) {
  const dir = shelf(uid);
  if (!dir.exists) return;
  for (const f of dir.list()) {
    const m = /^([0-9a-f-]{36})\.([0-9a-z]+)\./.exec(f.name);
    // ponytail: a make id starts with Date.now() in base 36, 8 characters until 2059.
    if (m && !rows.has(m[1]) && now - parseInt(m[2].slice(0, 8), 36) > DAY_MS) f.delete();
  }
}

/** The account `uid` is gone: every reel this phone kept for it, and what was waiting to be saved. Others' stay. */
export async function dropAll(uid: string) {
  const dir = shelf(uid);
  if (dir.exists) dir.delete();
  await writePending((list) => list.filter((p) => p.uid !== uid));
  await AsyncStorage.removeItem(WORDS).catch(() => {});
}

// ---------- uploading a reel (posting) ----------

type Signed = { url: string; headers: Record<string, string> };
const sending = new Map<string, number>(); // reel id: the share of its files sent, while it goes up
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());
/** For useSyncExternalStore (Post.tsx): told whenever an upload moves. */
export const watchUploads = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
/** How much of a reel has gone up (0 to 1) while it goes; null otherwise. */
export const uploadOf = (reel: string) => sending.get(reel) ?? null;

/**
 * Sends a reel this phone made to our storage (POST /media/reel-upload with the files' sizes, then a PUT for the video
 * and one for the poster, each with exactly the headers it was given), then has it marked stored (POST
 * /media/reel-stored, which first checks the video is there): before it is posted, and at once for a remake of a posted
 * one. A reel whose poster went missing goes up without one. Throws, in plain words or the server's code, unless every
 * part went.
 */
export async function sendReel(reel: string, files: { video: string; poster: string | null }) {
  const poster = files.poster ? new File(files.poster) : null;
  const parts = [
    { file: new File(files.video), key: 'video' as const },
    ...(poster?.size ? [{ file: poster, key: 'poster' as const }] : []),
  ];
  const total = parts.reduce((n, p) => n + p.file.size, 0) || 1;
  let before = 0;
  sending.set(reel, 0);
  tell();
  try {
    const signed = await call<{ video: Signed; poster?: Signed }>('media/reel-upload', {
      reel_id: reel, video_bytes: parts[0].file.size, poster_bytes: parts[1]?.file.size ?? 0, // 0: no poster
    });
    for (const { file, key } of parts) {
      const to = signed[key];
      const res = to && await file
        .upload(to.url, {
          httpMethod: 'PUT',
          headers: to.headers,
          onProgress: ({ bytesSent }) => {
            sending.set(reel, Math.min(1, (before + bytesSent) / total));
            tell();
          },
        })
        .catch(() => null);
      if (!res || res.status < 200 || res.status >= 300) throw new Error("Your reel didn't upload. Check your connection and try again.");
      before += file.size;
    }
    await call('media/reel-stored', { reel_id: reel });
  } finally {
    sending.delete(reel);
    tell();
  }
}

// ---------- saving ----------

// Saving and its retries go one at a time: a load that comes while a make saves must not save the same reel twice.
let line: Promise<unknown> = Promise.resolve();
const inLine = <T>(job: () => Promise<T>): Promise<T> => {
  const next = line.then(job);
  line = next.catch(() => {});
  return next;
};

async function readPending(): Promise<Pending[]> {
  try {
    const list: unknown = JSON.parse((await AsyncStorage.getItem(PENDING)) ?? '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return []; // a torn write: the files stay in Documents/reels
  }
}
const writePending = async (change: (list: Pending[]) => Pending[]) =>
  AsyncStorage.setItem(PENDING, JSON.stringify(change(await readPending()))).catch(() => {});
const remember = (p: Pending) => writePending((list) => [...list.filter((x) => x.make !== p.make), p]);
const forget =(make: string) => writePending((list) => list.filter((x) => x.make !== make));

/**
 * Saves a finished reel (save_phone_reel) and names its files for its id. Resolves with the reel's id, null when it did
 * not get through (no connection, a server without save_phone_reel yet: a later load tries again). A no for good
 * (FOR_GOOD) deletes the reel's files and record and throws the server's code, for the store to put in plain words. A
 * remake of a posted reel keeps its record (`upload`) until it went up.
 */
async function save(p: Pending): Promise<string | null> {
  if (p.reel) return p.reel;
  const ask = () =>
    Promise.resolve(
      supabase.rpc('save_phone_reel', {
        day: p.day, kind: p.kind, genre: p.genre, title: p.title, seconds: p.seconds, music_credit: p.musicCredit,
        way: p.way, engine: p.engine, writer: p.writer, job: p.job,
      }),
    ).catch((e: unknown) => ({ data: null, error: e }));
  let { data: row, error } = await ask();
  // A words job the server says no to (used by another make, say) must not keep the reel from being saved.
  if (error && p.job && why(error) !== 'error') {
    p.job = null;
    ({ data: row, error } = await ask());
  }
  const dir = shelf(p.uid);
  if (error || !row?.id) {
    if (!FOR_GOOD.includes(why(error))) return null;
    for (const ext of ['mp4', 'jpg']) {
      const f = new File(dir, `${p.make}.${ext}`);
      if (f.exists) f.delete();
    }
    await forget(p.make);
    throw error;
  }
  for (const ext of ['mp4', 'jpg']) {
    const from = new File(dir, `${p.make}.${ext}`);
    if (from.exists) from.moveSync(new File(dir, `${row.id}.${p.make}.${ext}`), { overwrite: true });
  }
  dropFiles(p.uid, row.id, p.make); // what an earlier make of this reel left
  Object.assign(p, { reel: row.id, upload: !row.local });
  await (p.upload ? remember(p) : forget(p.make));
  if (p.job) await dropWords(p.job);
  return p.reel!;
}

/** Sends a saved remake of a posted reel up, then forgets its record. A failure leaves the record for the next load
 * (friends see the last upload until then); a reel gone on the server, or its files gone here, ends it. */
async function upload(p: Pending) {
  if (uploadOf(p.reel!) !== null) return; // already going up
  const files = onPhone(p.uid).get(p.reel!);
  try {
    if (files) await sendReel(p.reel!, files);
  } catch (e) {
    if (why(e) !== 'not_found') return;
  }
  await inLine(() => forget(p.make));
}

type Saved = string | null | { no: unknown };
const isNo = (r: Saved | undefined): r is { no: unknown } => !!r && typeof r === 'object';

/**
 * Saves `uid`'s finished reels still waiting (with `add`, a make just kept, last), in the order they were made: a newer
 * make of the same reel is saved after an older one, so it wins. Then sends up the remakes of posted ones, not waited
 * for: a load or a make must not wait on an upload. Resolves with each save's outcome by make.
 */
function saveAll(uid: string, add?: Pending): Promise<Map<string, Saved>> {
  return inLine(async () => {
    if (add) await remember(add);
    const list = (await readPending()).filter((p) => p.uid === uid);
    if (add && !list.some((p) => p.make === add.make)) list.push(add); // storage that would not write
    const got = new Map<string, Saved>();
    for (const p of list) got.set(p.make, await save(p).catch((no: unknown) => ({ no })));
    for (const p of list) if (p.reel && p.upload) void upload(p);
    return got;
  });
}

/** What a make left unsaved (offline) or not sent up, for this account: tried again, on every load. Resolves with a no
 * for good one of them got (that reel is gone), for the store to say; else null. Never throws. */
export const savePending = (uid: string): Promise<unknown> =>
  saveAll(uid).then((got) => [...got.values()].find(isNo)?.no ?? null, () => null);

/** Puts a finished reel's files in Documents/reels (out of the caches, which iOS may empty) and saves it: its id, null
 * when it did not get through yet. Throws a no for good. */
async function keep(o: LocalMake, make: string, got: { reel: string; poster: string }, report: Record<string, unknown>, job: string | null) {
  const dir = shelf(o.uid);
  dir.create({ intermediates: true, idempotent: true });
  new File(got.reel).moveSync(new File(dir, `${make}.mp4`), { overwrite: true });
  try {
    new File(got.poster).moveSync(new File(dir, `${make}.jpg`), { overwrite: true });
  } catch {
    // a reel without its poster still plays
  }
  const p: Pending = {
    uid: o.uid, make, day: o.day, kind: o.kind, genre: o.genre, way: o.way,
    title: text(report.title), seconds: typeof report.seconds === 'number' ? report.seconds : null,
    musicCredit: text(report.musicCredit), engine: text(report.engine), writer: text(report.writer),
    // The words job, when the reel was made from its story: save_phone_reel marks it used. The phone writing it after
    // all (the plan did not take) leaves the job's story for another try.
    job: report.writer === 'bank' ? null : job,
  };
  const saved = (await saveAll(o.uid, p)).get(make);
  if (isNo(saved)) throw saved.no;
  return saved ?? null;
}

// ---------- words only: the story ----------

type WordsJob = { uid: string; job: string; day: string; kind: string; genre: string; picks: string };

async function dropWords(job: string) {
  try {
    const saved: WordsJob | null = JSON.parse((await AsyncStorage.getItem(WORDS)) ?? 'null');
    if (saved?.job === job) await AsyncStorage.removeItem(WORDS);
  } catch {
    await AsyncStorage.removeItem(WORDS).catch(() => {});
  }
}

/** The phone stopped waiting for the story of words job `job` (time out, the make stopped or failed): the server drops
 * its words and writes no story (cancel_words_job; a job already over is left as it is). */
async function giveUp(job: string) {
  await Promise.resolve(supabase.rpc('cancel_words_job', { job })).catch(() => {});
  await dropWords(job);
}

/** Before signing out: the story this phone is still waiting for is given up while the session can still say so. */
export async function stopWords() {
  try {
    const saved: WordsJob | null = JSON.parse((await AsyncStorage.getItem(WORDS)) ?? 'null');
    if (saved?.job) await giveUp(saved.job);
  } catch {
    // nothing waiting
  }
}

/** Polls a words job until it ends or `until`: its row, or 'gone' when there is none to read; null at the time. */
async function wait(job: string, until: number, stopped: () => boolean) {
  while (Date.now() < until && !stopped()) {
    const { data, error } = await Promise.resolve(supabase.from('jobs').select('status, story, reel_id').eq('id', job).maybeSingle())
      .catch((e: unknown) => ({ data: null, error: e }));
    if (!error && !data) return 'gone' as const;
    if (data && ['done', 'failed', 'canceled'].includes(data.status)) return data as { status: string; story: unknown; reel_id: string | null };
    await sleep(POLL_MS);
  }
  return null;
}

/**
 * Words only: the story for the phone's words `request`, from our computer, as the JSON to hand the phone, with its
 * job; json null has the phone write it (no story in STORY_WAIT_MS, no connection, the server's own failure). A job
 * the phone stops waiting for is canceled (giveUp). A job for the same picks whose story came but whose reel was never
 * saved is used again, not made again. Throws only a no that is the user's to know (a daily limit, the cap, no
 * consent): the make stops with it.
 */
export async function writeStory(o: LocalMake, picks: string[], request: string, stopped: () => boolean): Promise<{ json: string | null; job: string | null }> {
  const until = Date.now() + STORY_WAIT_MS;
  const none = { json: null, job: null };
  const key = picks.join();
  let saved: WordsJob | null = null;
  try {
    saved = JSON.parse((await AsyncStorage.getItem(WORDS)) ?? 'null');
  } catch {
    // none
  }
  if (saved && saved.uid === o.uid && saved.day === o.day && saved.kind === o.kind && saved.genre === o.genre && saved.picks === key) {
    const end = await wait(saved.job, until, stopped);
    if (!end) {
      await giveUp(saved.job); // still on its way: the phone writes this one
      return none;
    }
    if (end !== 'gone' && end.status === 'done' && end.story && !end.reel_id) return { json: JSON.stringify(end.story), job: saved.job };
  }
  let notes: unknown;
  try {
    notes = JSON.parse(request);
  } catch {
    return none;
  }
  // Which pick is which of the day's three, as the server way sends them (n: the pick's place, from 1), with the job.
  const shots = o.kind === 'daily' ? dayShots(o.day, (clip) => (picks.includes(clip) ? picks.indexOf(clip) + 1 : undefined)) : null;
  const { data: row, error } = await Promise.resolve(supabase.rpc('create_words_job', { day: o.day, kind: o.kind, genre: o.genre, notes, shots }))
    .catch((e: unknown) => ({ data: null, error: e }));
  if (error || !row?.id) {
    // No connection, a server without words only yet, or its own failure: the phone writes it.
    if (!REFUSED.includes(why(error))) return none;
    // The day's reel was paid for by a words job whose reel never got saved, for other picks or another style: the
    // phone writes this one rather than say the day is used up.
    if (why(error) === 'user_limit') {
      const { data: spent } = await Promise.resolve(
        supabase.from('jobs').select('id').eq('way', 'words').eq('day', o.day).eq('status', 'done').is('reel_id', null).limit(1),
      ).catch(() => ({ data: null }));
      if (spent?.length) return none;
    }
    throw error;
  }
  const job: string = row.id;
  const mine: WordsJob = { uid: o.uid, job, day: o.day, kind: o.kind, genre: o.genre, picks: key };
  await AsyncStorage.setItem(WORDS, JSON.stringify(mine)).catch(() => {});
  const end = await wait(job, until, stopped);
  if (end && end !== 'gone' && end.status === 'done' && end.story) return { json: JSON.stringify(end.story), job };
  if (!end) await giveUp(job);
  return none;
}

// ---------- the make ----------

/**
 * Makes a reel on the phone: the picks got ready (job 'uploading', with `ready` counts as for best), then the phone
 * makes it (`running`, with its stages as the server's), then it is kept and saved (stage 'upload'). Reports every
 * change through `onUpdate` and resolves with the job done; throws when it could not be made, in words for the screen
 * (a no from the server as it came, for the store to put in plain words). `stopped()` (signed out) cancels it, and
 * from then on nothing more is reported (the store cleared the job). The native module keeps the screen awake while it
 * makes: iOS stops the make soon after the app leaves the screen.
 */
export async function makeLocal(o: LocalMake, onUpdate: (job: Job) => void, stopped: () => boolean): Promise<Job> {
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  let job: Job = {
    id, kind: o.kind, status: 'uploading', stage: null, sent: 0, total: 0, skipped: { cloud: 0, big: 0, failed: 0 }, error: null,
    reelId: null, expectMs: EXPECT_MS[o.way], local: true,
  };
  const set = (patch: Partial<Job>) => {
    job = { ...job, ...patch };
    if (!stopped()) onUpdate(job);
  };
  set({});
  const { files, release } = gather(o.items, set); // first, before anything is awaited: it takes what the style screen got ready
  let away = false; // the app left the screen while it was being made
  let made = false; // the phone made it: what fails after is the saving
  let refusal: unknown = null; // a no from create_words_job: the make stops with it
  let used: string | null = null; // the words job whose story the phone was given
  let over = false; // the make ended: a story still being waited for is no longer wanted
  const subs = [AppState.addEventListener('change', (s) => void (s === 'background' && (away = true)))];
  const watch = setInterval(() => stopped() && LocalReel?.cancel(id), 1000);
  try {
    if (!LocalReel) throw new Error("This version can't make reels on your phone. Pick where it's made in Profile.");
    const maker = LocalReel;
    const picks = await files;
    if (stopped()) throw new Error('canceled');
    if (!picks.length) {
      throw new Error(
        job.skipped.cloud ? "Those clips are in iCloud and didn't download. Check your connection, then try again."
        : job.skipped.failed ? "Photos couldn't hand those clips over. Try again."
        : 'Nothing to make a reel from yet.',
      );
    }
    set({ status: 'running', stage: 'describe' });
    subs.push(maker.addListener('stage', (e) => {
      const stage = e.id === id ? STAGES[e.stage] : undefined;
      if (stage && stage !== job.stage) set({ stage });
    }));
    subs.push(maker.addListener('words', (e) => {
      if (e.id !== id) return;
      writeStory(o, picks.map((p) => p.id), e.request, () => over || stopped()).then(
        (answer) => {
          used = answer.json ? answer.job : null;
          maker.story(id, answer.json);
        },
        (no: unknown) => {
          refusal = no;
          maker.cancel(id);
        },
      );
    }));
    const relay = await voiceRelay();
    const got = await maker.make(id, picks.map(({ uri, taken }) => ({ uri, taken })), o.genre, o.way, { owner: o.owner, ...relay })
      .catch((e: unknown) => {
        // An Expo module's no reads "Calling the 'make' function has failed\n→ Caused by: <its words>": its words alone,
        // which the module writes for the screen (the voice's).
        throw new Error(String(e instanceof Error ? e.message : e).split('→ Caused by: ').at(-1));
      });
    made = true;
    if (refusal) throw refusal; // made all the same (the cancel came late): a reel the server said no to is not kept
    set({ stage: 'upload' });
    let report: Record<string, unknown> = {};
    try {
      report = JSON.parse(got.report) ?? {};
    } catch {
      // saved without a title and the rest
    }
    const reel = await keep(o, id, got, report, used);
    if (!reel) {
      set({ kept: true });
      throw new Error("Your reel is made, but it couldn't be saved yet. It's kept on this phone and shows here once you're online.");
    }
    set({ status: 'done', reelId: reel });
    return job;
  } catch (e) {
    if (stopped()) return { ...job, status: 'canceled' };
    const end = refusal ?? (away && !made ? new Error('Your reel stopped when RUSHES left the screen. Try again and keep it open.') : e);
    // The day's voice is used up (the native module's own words): trying again today meets the same cap.
    if (job.kept || FOR_TODAY.includes(why(end)) || String((end as Error)?.message).startsWith("Today's voice is used up")) set({ noRetry: true });
    throw end;
  } finally {
    over = true;
    clearInterval(watch);
    subs.forEach((s) => s.remove());
    release();
  }
}
