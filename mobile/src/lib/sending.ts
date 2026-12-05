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
  export: { preset: string | null; bytes_out: number; ms: number } | null; // preset null: a photo, sent as it is
  upload_ms: number | null;
};

export type PhoneReport = { v: 1; app: string; total_ms: number; error: string | null; items: ReportItem[] };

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
 * they stay under an item's 150 MB; the module's byte limit still ends a file that would go over. ponytail: guessed
 * bitrates; the reports' bytes_out per second say where the steps belong.
 */
export function presetsFor(seconds: number, long: number): string[] {
  if (seconds <= long) return [HEVC_1080, H264_1080, H264_720];
  if (seconds <= 240) return [H264_720, H264_540];
  if (seconds <= 480) return [H264_540, 'AVAssetExportPresetMediumQuality'];
  return ['AVAssetExportPresetMediumQuality', 'AVAssetExportPresetLowQuality'];
}

/**
 * The order to get items ready in (rules.ts QUICK_FIRST): photos, then clips shortest first, each kind in the order
 * given among equals. Photos makes an export asked for during a long transcode wait for it, so the long ones go last.
 */
export function quickFirst<T extends { kind: 'photo' | 'video'; duration: number | null }>(items: T[]): T[] {
  const cost = (i: T) => (i.kind === 'video' ? (i.duration ?? 0) : -1);
  return [...items].sort((a, b) => cost(a) - cost(b));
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
  };
}

/** The entry once the module handed a file over: 'format' or 'big' (over `limit` bytes) when it cannot go. */
export function handed(e: ReportItem, f: Fetched, limit: number): ReportItem {
  const outcome = !EXTS.has(f.ext.toLowerCase()) ? 'format' : f.bytes > limit ? 'big' : 'sent';
  // The module stops writing a clip at `limit`, so one that ends right at it was cut short.
  const why = outcome === 'sent' && e.kind === 'video' && f.bytes > limit * 0.97 ? 'cut' : null;
  return { ...e, outcome, why, export: { preset: f.preset, bytes_out: f.bytes, ms: Math.round(f.ms) } };
}

/** The entry when the module rejected: not getting an item off iCloud (offline, too slow) is 'cloud', the rest 'failed'. */
export function rejected(e: ReportItem, code: unknown): ReportItem {
  const why = typeof code === 'string' && code ? code.slice(0, 40) : 'error';
  return { ...e, outcome: /^(cloud|slow|download)\b/.test(why) ? 'cloud' : 'failed', why };
}

/** jobs.phone for a make: preset names without AVFoundation's prefix, at most REPORT_ITEMS items. */
export function phoneReport(app: string, totalMs: number, error: string | null, items: ReportItem[]): PhoneReport {
  return {
    v: 1,
    app,
    total_ms: Math.round(totalMs),
    error: error ? error.slice(0, 300) : null,
    items: items.slice(0, REPORT_ITEMS).map((i) => (i.export ? { ...i, export: { ...i.export, preset: i.export.preset?.replace('AVAssetExportPreset', '') ?? null } } : i)),
  };
}
