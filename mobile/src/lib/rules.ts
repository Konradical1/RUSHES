// The age, username and reel-picking rules, kept free of React Native so `node --test` can check them.

// ---------- speed switches: each is on; the other value brings back how a make worked before it ----------

/**
 * Clips longer than this many seconds are exported at 720p (H.264) instead of 1080p HEVC. Every second still goes, so
 * no moment is lost; a long clip only costs fewer bytes. One 112 s clip was 48% of a roll's bytes and the upload's long
 * pole, and none of the three reels made from that roll used it; no clip a reel used was over 21 s. 120 restores the
 * old threshold.
 */
export const LONG_CLIP_S = 45;

/**
 * A clip over LONG_CLIP_S is encoded on the phone (RushesPhotosModule `encode`) as HEVC at LONG_CLIP_SIZE, 30 fps, SDR,
 * at this many kbit/s, instead of the 720p preset, which takes no bit rate and saved no bytes (a 112 s clip: 149.0 MB
 * before, 149.2 MB after). On a Mac a 116 s 1080p clip came out 37.9 MB instead of 107-160 MB, in 0.55x the preset's
 * time for HDR 60 fps and 1.06x for SDR 30 fps, one just-noticeable step softer. A clip it cannot do (Cinematic, a
 * filter, too long for 150 MB at this rate, a failed encode) goes through the presets, and the phone's report says why
 * (export.fallback). 0: the presets as before.
 */
export const LONG_CLIP_KBPS = 2500;
/** For 1080p at 4 Mbit/s instead (59.5 MB for the 116 s clip, no visible loss, about twice the encode time), '1920x1080' and 4000. */
export const LONG_CLIP_SIZE = '1280x720';

/**
 * Items are got ready photos first, then clips shortest first, so the longest transcodes start last. Photos holds back
 * an export asked for while a long one transcodes until that one is done (a 3 s clip and a 21 s copy each took 34 s
 * behind a 112 s slow-motion clip), so asking for the quick ones first gets them, and their uploads, going sooner.
 * false: they are got ready in the order they were taken, as before.
 */
export const QUICK_FIRST = true;

/**
 * A daily reel or a remake opens its job at the tap (open_job) and signs and uploads each item the moment it is ready
 * (POST /media/upload-url), so the uploads run alongside the exports; the job is queued (seal_job) after the last upload
 * as before. A backend without those, or any refusal from them, and that make carries on the old way. false: every
 * item is got ready first, then the job is created and they all go at once (create_job, upload-urls, queue_job).
 */
export const PIPELINE_UPLOADS = true;

/**
 * The style screen starts getting the picked items ready (exported into the phone's cache) as soon as it opens, and the
 * make started there takes over what is done or under way. Nothing leaves the phone before the tap. A changed pick
 * drops what is no longer in it; leaving the screen without a make throws it all away. false: nothing starts before
 * the tap.
 */
export const PREPARE_EARLY = true;

/**
 * The day inbox, for people who said yes to "send as you go" (Profile; profile_private.prepare_at): while the app is in
 * front, today's picked photos and clips up to LONG_CLIP_S (no screenshots or screen recordings, nothing only in iCloud)
 * go to the server one by one, so the worker has them and their notes before the tap (make.ts sendDay). At the tap a
 * daily reel or a remake points those items at what the server holds (use_inbox, after open_job, so it needs
 * PIPELINE_UPLOADS) and sends only the rest; anything refused, unsure or changed since goes as before. Taken out of the
 * roll or edited, an item is dropped on the server; one only fallen out of the pick stays till the server deletes it
 * after its day, so it is there again if it comes back. The server ships with the inbox off (settings.inbox_per_day 0)
 * and every no from it is silent. false: no toggle, nothing sent before the tap, the make as before.
 */
export const PREPARE_DAY = false;

/**
 * The making screen shows the stage the server is on once it reports one past ingest (describe, story, voice, cut,
 * render: the worker now sets each as it starts), so a slow script holds it on writing instead of the estimate walking
 * on to cutting. While the stage says ingest (an older worker says so for its whole run) the time estimate paces it as
 * before, and the screen still never goes back or skips a step. false: the estimate, floored by the stage, throughout.
 */
export const REAL_STAGE = true;

/** True until the 13th birthday (local calendar date). */
export function isUnder13(birthday: Date, now: Date): boolean {
  return new Date(birthday.getFullYear() + 13, birthday.getMonth(), birthday.getDate()) > now;
}

/** YYYY-MM-DD in local time, the format `Me.birthday` stores. */
export function isoDate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Why a username can't be used yet, in a few plain words; null when it is fine or still empty. */
export function usernameProblem(name: string): string | null {
  if (!name) return null;
  if (/[^a-z0-9._]/i.test(name)) return 'Only a to z, 0 to 9, dots and underscores.';
  if (name.length < 3) return 'At least 3 characters.';
  if (name.length > 20) return '20 characters at most.';
  return null;
}

/**
 * The genre to ask create_job for when none was picked: 'auto' for 'surprise', and for a saved style that is no longer
 * among the public `ids` (create_job raises bad_genre for it). Kept while the styles are still loading (`ids` empty).
 */
export function reelGenre(style: string, ids: string[]): string {
  return style === 'surprise' || (ids.length > 0 && !ids.includes(style)) ? 'auto' : style;
}

/** The styles a reel made on the phone (words only, on phone) can take: the phone renders only these. */
export const LOCAL_STYLES = ['recap', 'roast'];

/** The genre for a make on the phone: the one asked for when the phone makes it, else one of LOCAL_STYLES by chance
 * (surprise me, 'auto', or a saved style only best makes). */
export function localGenre(genre: string, rnd = Math.random): string {
  return LOCAL_STYLES.includes(genre) ? genre : LOCAL_STYLES[Math.floor(rnd() * LOCAL_STYLES.length)];
}

/**
 * Up to `max` items for a reel: videos first, then photos, each spread evenly across the day rather than bunched at
 * one end. Takes items oldest first and keeps that order.
 */
export function pickItems<T extends { kind: 'photo' | 'video'; at: number }>(items: T[], max: number): T[] {
  const spread = (list: T[], k: number) =>
    list.length <= k ? list : Array.from({ length: k }, (_, i) => list[Math.floor(((i + 0.5) * list.length) / k)]);
  const videos = spread(items.filter((i) => i.kind === 'video'), max);
  const photos = spread(items.filter((i) => i.kind === 'photo'), max - videos.length);
  return [...videos, ...photos].sort((a, b) => a.at - b.at);
}

/**
 * What the judges say of an item, as far as pickBest reads it: the phone's (modules/photos `score`: aesthetic, utility,
 * faces, favorite, screen, labels) and, once you said yes to AI consent, the server's look (supabase/functions/judge,
 * make.ts understand: interest 0-10, junk).
 */
export type Judged = {
  aesthetic?: number | null; utility?: boolean | null; faces?: number | null; favorite?: boolean; screen?: boolean;
  labels?: string[]; interest?: number | null; junk?: boolean | null;
};

// pickBest's weights, on the scale of Vision's aesthetic score (-1 to 1).
const UNSCORED = -0.25; // no thumbnail on the phone: likely only in iCloud, so slow to get and may not come at all
const FAVORITE = 0.5; // you hearted it: beats a better-scored one that you did not
const FACES = 0.2; // someone in it
const CLIP = 0.3; // a clip of 3 to 60 s moves, which a reel wants; a shorter or longer one gets...
const OTHER_CLIP = 0.1; // ...this (a blip, or a long one that is a big upload)
const NEAR_MS = 3 * 60_000; // taken this close to one already picked: a burst or a near copy...
const NEAR = 0.5; // ...costs this, for each one so close
const OVER_DAY = 0.4; // each item past a day's even share costs this more, so one busy day can't take the whole reel
const INTEREST = 0.8; // the server's interest, 10 adds this and 0 takes it away: what happens in a picture beats how sharp it is
const LABEL = 0.15; // with no interest, a lively scene label adds this and a dull one takes it away (Vision's identifiers)
const LIVELY = new Set([
  'people', 'crowd', 'concert', 'dancing', 'celebration', 'wedding', 'sport', 'games', 'animal', 'dog', 'cat', 'baby', 'child',
  'fireworks', 'amusement_park', 'beach', 'sunset_sunrise', 'mountain', 'snow', 'ocean', 'lake', 'hiking', 'camping',
  'skateboard', 'surfboard', 'bicycle', 'musical_instrument', 'cake', 'night_sky',
]);
const DULL = new Set(['document', 'receipt', 'screenshot', 'whiteboard', 'computer', 'furniture', 'table']);

/** What the judges' words add to an item's worth: the server's interest when it has one, else its scene labels. */
export function understood(s: Judged | undefined): number {
  if (s?.interest != null) return (INTEREST * (s.interest - 5)) / 5;
  const labels = s?.labels ?? [];
  return labels.some((l) => LIVELY.has(l)) ? LABEL : labels.some((l) => DULL.has(l)) ? -LABEL : 0;
}

/**
 * `items` without screenshots, screen recordings, utility shots (receipts, documents) and what the server called junk
 * (memes, notes...), unless that leaves nothing.
 */
export function withoutJunk<T extends { id: string; screen?: boolean }>(items: T[], scores: ReadonlyMap<string, Judged>): T[] {
  const kept = items.filter((i) => !(i.screen || scores.get(i.id)?.screen || scores.get(i.id)?.utility || scores.get(i.id)?.junk));
  return kept.length ? kept : items;
}

/**
 * The first reel's pick: the `max` best of the week by the judges, kept oldest first, withoutJunk. Each item is worth
 * its aesthetic score plus FAVORITE, FACES, CLIP and what it is `understood` to show; picked greedily, an item loses NEAR for each picked one
 * within NEAR_MS of it and OVER_DAY for each one its day already has past an even share. With no scores at all: pickItems.
 */
export function pickBest<T extends { id: string; kind: 'photo' | 'video'; at: number; duration: number | null; screen?: boolean }>(
  items: T[], scores: ReadonlyMap<string, Judged>, max: number,
): T[] {
  if (!items.some((i) => scores.has(i.id))) return pickItems(items, max);
  const pool = withoutJunk(items, scores);
  const worth = new Map(pool.map((i) => {
    const s = scores.get(i.id);
    const seconds = (i.duration ?? 0) / 1000;
    const clip = i.kind !== 'video' ? 0 : seconds >= 3 && seconds <= 60 ? CLIP : OTHER_CLIP;
    return [i, (s?.aesthetic ?? UNSCORED) + (s?.favorite ? FAVORITE : 0) + ((s?.faces ?? 0) > 0 ? FACES : 0) + clip + understood(s)];
  }));
  const day = new Map(pool.map((i) => [i, isoDate(new Date(i.at))]));
  const share = Math.ceil(max / new Set(day.values()).size);
  const perDay = new Map<string, number>();
  const picked: T[] = [];
  // ponytail: O(max^2 x items), a few hundred thousand steps for a week of a few hundred; fine up to thousands.
  while (picked.length < Math.min(max, pool.length)) {
    let best = pool[0];
    let top = -Infinity;
    for (const i of pool) {
      if (picked.includes(i)) continue;
      const near = picked.filter((p) => Math.abs(p.at - i.at) < NEAR_MS).length;
      const over = Math.max(0, (perDay.get(day.get(i)!) ?? 0) + 1 - share);
      const v = worth.get(i)! - NEAR * near - OVER_DAY * over;
      if (v > top) [best, top] = [i, v];
    }
    picked.push(best);
    perDay.set(day.get(best)!, (perDay.get(day.get(best)!) ?? 0) + 1);
  }
  return picked.sort((a, b) => a.at - b.at);
}

const dayOf =(day: string, plus: number) => {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d + plus);
};
/** The day `plus` days after `day` (before it when negative), both YYYY-MM-DD. */
export const shiftDay = (day: string, plus: number) => isoDate(dayOf(day, plus));
/** Local midnight at the start of `day` (or of the day `plus` days after it), in epoch ms. */
export const dayStart = (day: string, plus = 0) => dayOf(day, plus).getTime();

/**
 * The first day whose items go into the reel of `today`: the day after your last reel, six days back at most, so a
 * missed day's items join the next reel. A first reel made today has used the days before it: only today is left.
 * `reels`: your own.
 */
export function reelFrom(today: string, reels: { day: string; kind: string }[]): string {
  if (reels.some((r) => r.day === today && r.kind === 'first')) return today;
  const last = reels.map((r) => r.day).filter((d) => d < today).sort().at(-1);
  const floor = shiftDay(today, -6);
  return last && last >= floor ? shiftDay(last, 1) : floor;
}

export const DAY_ITEMS = 12; // a reel of one day; also the first reel's
const MISSED_ITEMS = 4; // what each missed day adds
/** The most a reel takes: a copy of settings.max_items (create_job raises too_many_items past it). */
export const MAX_ITEMS = 24;

/**
 * The items of the reel of `day` (YYYY-MM-DD), from that day's items and those of the missed days before it (oldest
 * first, kept in that order): 12 for the day, and 4 more for each missed day up to 24 in all. With more than three
 * missed days they share the 12 extra. A day with fewer items than its share passes the rest on, newest day first.
 */
export function pickReel<T extends { kind: 'photo' | 'video'; at: number }>(items: T[], day: string): T[] {
  const days = new Map<string, T[]>();
  for (const i of items) {
    const d = isoDate(new Date(i.at));
    days.set(d, [...(days.get(d) ?? []), i]);
  }
  const order = [...days.keys()].sort().reverse(); // newest first
  const missed = order.filter((d) => d !== day).length;
  let left = Math.min(MAX_ITEMS, DAY_ITEMS + MISSED_ITEMS * missed, items.length);
  const share = (d: string) => (d === day ? DAY_ITEMS : Math.min(MISSED_ITEMS, Math.floor((MAX_ITEMS - DAY_ITEMS) / missed)));
  const take = new Map(order.map((d) => [d, Math.min(share(d), days.get(d)!.length)]));
  for (const n of take.values()) left -= n;
  while (left > 0) {
    for (const d of order) {
      if (left > 0 && take.get(d)! < days.get(d)!.length) {
        take.set(d, take.get(d)! + 1);
        left--;
      }
    }
  }
  return order.flatMap((d) => pickItems(days.get(d)!, take.get(d)!)).sort((a, b) => a.at - b.at);
}
