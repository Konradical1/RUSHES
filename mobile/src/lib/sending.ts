// What make.ts decides about each item, kept free of React Native so `node --test` can check it: which export
// presets suit a clip, what became of an item, and the phone's report of a make (jobs.phone, sent through
// job_phone_report). The report holds sizes, lengths and timings only: no names, no asset ids.
import type { Described, Fetched } from '../../modules/photos';

/** The extensions create_job accepts (and the media function has a content type for). Keep the three lists equal. */
export const EXTS = new Set(['jpg', 'jpeg', 'png', 'heic', 'heif', 'webp', 'mov', 'mp4', 'm4v']);

/** What became of an item: sent, or left out because it is in iCloud and did not download (offline or too slow),
 * there was no room left in the job, its format is not one the server takes, or Photos failed to hand it over. */
export type Outcome = 'sent' | 'cloud' | 'big' | 'format' | 'failed';

/** One item the phone considered. `why` is a short code: 'cut' for a clip the byte limit ended early, else the
 * Photos module's code for an item left out ('slow', 'export:-11847', ...). */
export type ReportItem = {
  kind: 'photo' | 'video';
  ext: string; // the original's
  seconds: number | null;
  w: number | null;
  h: number | null;
  bytes_in: number | null;
  outcome: Outcome;
  why: string | null;
  // preset null: a photo, sent as it is. fallback: why the module's own encode (rules.ts LONG_CLIP_KBPS) gave way to the preset.
  export: { preset: string | null; bytes_out: number; ms: number; fallback?: string } | null;
  upload_ms: number | null;
  cloud: boolean | null; // Photos had to download it from iCloud; null when the module did not say (or never handed it over)
};

/**
 * What the make did beside its items, numbers and codes only. piped: its items went one by one as they were ready
 * (PIPELINE_UPLOADS); fallback: why a make that set out to do so sent them all at once after all; early: how many
 * items it took as the style screen had got them ready (PREPARE_EARLY); created_ms and first_upload_ms: when the job
 * was created and when the first upload started, in ms from the tap; away: how many times and how long the app was in
 * the background meanwhile. inbox (PREPARE_DAY): of the items the day inbox had, how many the make asked use_inbox for,
 * how many came from it in the end (0 when the make went the old way after all), and use_inbox's no, if it said one.
 */
export type MakeFacts = {
  piped?: boolean;
  fallback?: string | null;
  early?: number;
  inbox?: { asked: number; took: number; why: string | null };
  created_ms?: number | null;
  first_upload_ms?: number | null;
  away?: { count: number; ms: number };
};

export type PhoneReport = { v: 1; app: string; total_ms: number; error: string | null; items: ReportItem[] } & MakeFacts;

// ponytail: a first reel can consider a whole week of iCloud-only items; 100 entries keep the report far under
// job_phone_report's 32 kB. Count the rest if the first rounds show weeks that size.
const REPORT_ITEMS = 100;

const HEVC_1080 = 'AVAssetExportPresetHEVC1920x1080';
const H264_1080 = 'AVAssetExportPreset1920x1080';
const H264_720 = 'AVAssetExportPreset1280x720';
const H264_540 = 'AVAssetExportPreset960x540';

/**
 * AVFoundation presets for a clip of `seconds`, best first; the module takes the first the clip can use. A reel is
 * 1080x1920, so 1080p HEVC (about 1 MB a second) is all an ordinary clip needs, and H.264 stands in on a source HEVC
 * cannot take. A clip over `long` seconds (rules.ts LONG_CLIP_S) goes at 720p, and longer ones step down further so
 * they stay under an item's 150 MB; the module's byte limit still ends a file that would go over. With `kbps` (rules.ts
 * LONG_CLIP_KBPS) a long clip first asks for the module's own HEVC encode at that rate and `size`, the presets after it
 * as the fallback. ponytail: guessed bitrates; the reports' bytes_out per second say where the steps belong. Android's
 * module reads the first name's size, rate and HEVC from these same strings (RushesPhotosModule.kt Want): keep the
 * sizes in them.
 */
export function presetsFor(seconds: number, long: number, kbps = 0, size = '1280x720'): string[] {
  if (seconds <= long) return [HEVC_1080, H264_1080, H264_720];
  const own = kbps > 0 ? [`RushesHEVC${size}@${kbps}`] : [];
  if (seconds <= 240) return [...own, H264_720, H264_540];
  if (seconds <= 480) return [...own, H264_540, 'AVAssetExportPresetMediumQuality'];
  return [...own, 'AVAssetExportPresetMediumQuality', 'AVAssetExportPresetLowQuality'];
}

/**
 * The order to get items ready in (rules.ts QUICK_FIRST): photos, then clips shortest first, each kind in the order
 * given among equals. Photos makes an export asked for during a long transcode wait for it, so the long ones go last.
 */
export function quickFirst<T extends { kind: 'photo' | 'video'; duration: number | null }>(items: T[]): T[] {
  const cost = (i: T) => (i.kind === 'video' ? (i.duration ?? 0) : -1);
  return [...items].sort((a, b) => cost(a) - cost(b));
}

/**
 * open_job's items for a make of `items` (rules.ts PIPELINE_UPLOADS), declared before any is exported: n in the order
 * they were taken, as create_job numbers them when every item goes, each at the `ceiling` it may come to and with the
 * extension it most likely comes back with (sign_item records the real one). `n` finds an item's number by its id.
 */
export function planned<T extends { id: string; kind: 'photo' | 'video'; at: number }>(items: T[], ceiling: number) {
  const sorted = [...items].sort((a, b) => a.at - b.at);
  return {
    items: sorted.map((it, i) => ({ n: i + 1, ext: it.kind === 'video' ? 'mov' : 'jpg', kind: it.kind, taken_at: new Date(it.at).toISOString(), bytes: ceiling })),
    n: new Map(sorted.map((it, i) => [it.id, i + 1])),
  };
}

/**
 * The server said no, in its own words (an RPC's or a function's code such as not_found or too_big, or PostgREST's own,
 * such as PGRST202 for a function it does not have), as opposed to a call that did not get through. A make that sends
 * item by item goes back to sending them all at once on a no; a call that did not get through is tried again.
 */
export const refused = (e: unknown) => {
  const { message, code } = (e ?? {}) as { message?: unknown; code?: unknown };
  return (typeof message === 'string' && /^[a-z_]+$/.test(message)) || (typeof code === 'string' && code.startsWith('PGRST'));
};

// What open_job refuses for every way this make could go (create_job and create_words_job ask the same): failed at the
// tap, not after every clip has been got ready.
export const REFUSED = ['user_limit', 'daily_cap', 'no_consent', 'bad_genre', 'bad_day', 'nothing_to_remake', 'too_many_items'];
// Of those, what trying again today can't change: the screens offer no Try again.
export const FOR_TODAY = ['user_limit', 'daily_cap', 'nothing_to_remake', 'bad_day'];

/** A short code for why a make stopped sending item by item, for the phone's report: the server's own, else 'error'. */
export const why = (e: unknown) => {
  const { message, code } = (e ?? {}) as { message?: unknown; code?: unknown };
  return (typeof message === 'string' && /^[a-z_]+$/.test(message) ? message : typeof code === 'string' && code ? code : 'error').slice(0, 40);
};

/**
 * The style screen's pick changed (rules.ts PREPARE_EARLY): of the ids already being got ready, those no longer picked,
 * and the picked items not started yet, in the order given.
 */
export function repick<T extends { id: string }>(started: Iterable<string>, items: T[]) {
  const picked = new Set(items.map((i) => i.id));
  const have = new Set(started);
  return { gone: [...have].filter((id) => !picked.has(id)), todo: items.filter((i) => !have.has(i.id)) };
}

/**
 * The day inbox (rules.ts PREPARE_DAY): what this phone sent before the tap, by roll id, for user `uid`. key: the
 * item's clientKey when it went; id: its inbox row; state: signed (a link was handed out, the upload not known to be
 * done), sent (up, or the server had it already), no (refused: it goes at the tap as before). bytes: the size it went
 * at, which use_inbox and sign_item count toward the job's 1.5 GB.
 */
export type Ledger = { uid: string; items: Record<string, { key: string; id: string | null; state: 'signed' | 'sent' | 'no'; bytes?: number }> };

/**
 * The inbox's client_key for one version of an asset: 32 lowercase hex from its roll id and when Photos last changed
 * it, so an edited item is a new one, and the id itself never leaves the phone. ponytail: four seeded 32-bit FNV-1a
 * hashes, not a cryptographic one; keys only need to differ among one person's few dozen items a day.
 */
export function clientKey(i: { id: string; mod?: number | null }): string {
  const s = `${i.id}|${i.mod ?? 0}`;
  return [0x811c9dc5, 0x050c5d1f, 0x9e3779b9, 0x85ebca6b]
    .map((seed) => {
      let h = seed;
      for (let k = 0; k < s.length; k++) h = Math.imul(h ^ s.charCodeAt(k), 0x01000193);
      return (h >>> 0).toString(16).padStart(8, '0');
    })
    .join('');
}

type DayItem = { id: string; kind: 'photo' | 'video'; at: number; duration: number | null; mod?: number | null; screen?: boolean };

/**
 * One pass of the day inbox. drop: roll ids in the ledger that are no longer in `roll` (taken out, deleted from Photos)
 * or have changed since they went (edited: another key). send: the `picked` items taken since `since` (today's start)
 * that may go early, photos and clips up to `long` seconds that are not screenshots or screen recordings, unless they
 * went already or were refused (a link handed out but not known to be used is tried again). One that only fell out
 * of the pick stays: it is still in `roll`.
 */
export function dayPlan<T extends DayItem>(ledger: Ledger['items'], roll: T[], picked: T[], since: number, long: number) {
  const now = new Map(roll.map((i) => [i.id, clientKey(i)]));
  const drop = Object.keys(ledger).filter((id) => now.get(id) !== ledger[id].key);
  const send = picked.filter((i) => {
    const e = ledger[i.id];
    const may = i.at >= since && !i.screen && (i.kind === 'photo' || (i.duration != null && i.duration <= long * 1000));
    return may && !(e && e.key === now.get(i.id) && e.state !== 'signed');
  });
  return { drop, send };
}

/** The inbox row a make can point item `i` at instead of sending it: one that went, of the asset as it is now. */
export function fromInbox(ledger: Ledger['items'] | undefined, i: { id: string; mod?: number | null }): string | null {
  const e = ledger?.[i.id];
  return e?.state === 'sent' && e.id && e.key === clientKey(i) ? e.id : null;
}

/** A first report entry for an item, from what Photos says of the original; null (gone from Photos) is 'failed'. */
export function entry(kind: ReportItem['kind'], d: Described | null): ReportItem {
  return {
    kind,
    ext: d?.ext.toLowerCase() ?? '',
    seconds: d && kind === 'video' ? Math.round(d.seconds * 10) / 10 : null,
    w: d?.w ?? null,
    h: d?.h ?? null,
    bytes_in: d?.bytes ?? null,
    outcome: 'failed',
    why: d ? null : 'gone',
    export: null,
    upload_ms: null,
    cloud: null,
  };
}

/** The entry once the module handed a file over: 'format' or 'big' (over `limit` bytes) when it cannot go. */
export function handed(e: ReportItem, f: Fetched, limit: number): ReportItem {
  const outcome = !EXTS.has(f.ext.toLowerCase()) ? 'format' : f.bytes > limit ? 'big' : 'sent';
  // The module stops writing a clip at `limit`, so one that ends right at it was cut short.
  const why = outcome === 'sent' && e.kind === 'video' && f.bytes > limit * 0.97 ? 'cut' : null;
  const fallback = f.fallback ? { fallback: f.fallback.slice(0, 40) } : {};
  return { ...e, outcome, why, export: { preset: f.preset, bytes_out: f.bytes, ms: Math.round(f.ms), ...fallback }, cloud: f.cloud ?? null };
}

/** The entry when the module rejected: not getting an item off iCloud (offline, too slow) is 'cloud', the rest 'failed'. */
export function rejected(e: ReportItem, code: unknown): ReportItem {
  const why = typeof code === 'string' && code ? code.slice(0, 40) : 'error';
  return { ...e, outcome: /^(cloud|slow|download)\b/.test(why) ? 'cloud' : 'failed', why };
}

/** jobs.phone for a make: preset names without AVFoundation's prefix, at most REPORT_ITEMS items. */
export function phoneReport(app: string, totalMs: number, error: string | null, items: ReportItem[], facts: MakeFacts = {}): PhoneReport {
  return {
    v: 1,
    app,
    total_ms: Math.round(totalMs),
    error: error ? error.slice(0, 300) : null,
    ...facts,
    items: items.slice(0, REPORT_ITEMS).map((i) => (i.export ? { ...i, export: { ...i.export, preset: i.export.preset?.replace('AVAssetExportPreset', '') ?? null } } : i)),
  };
}
