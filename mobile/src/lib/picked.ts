// The Android roll's bookkeeping (src/lib/roll.ts), apart so node --test can check it: when a picked file was taken,
// whether it is a screenshot, and the list of what is kept. Android lets RUSHES read no gallery, so the roll there is
// what RUSHES shot and what was picked in the system photo picker, which hands over a new copy at every pick.
import type { RollItem } from '@/data/types';

/**
 * One item of the Android roll. `key`: its name and size, which a second pick of the same photo shares. `kept`: when it
 * was shot or picked (ms). `roll`: in the roll itself (a capture, a pick from "Pick more photos"), not only in the day's
 * added ones ("Add from camera roll"), as on the iPhone.
 */
export type Kept = { item: RollItem; key: string | null; kept: number; roll: boolean };

/** How long the list keeps an item after it was shot or picked: past the week a reel looks back over. */
export const KEEP_DAYS = 8;
const DAY_MS = 86_400_000;

export const keyOf = (name: string | null | undefined, bytes: number | null | undefined) => (name && bytes ? `${name}|${bytes}` : null);

/** A screenshot or screen recording by its name, as Android, Samsung and Xiaomi name them. */
export const screenName = (name: string | null | undefined) => /^(screenshot|screen[ _-]?record|screen-\d)/i.test(name ?? '');

// 20261217, 2026-12-17, then maybe a time: _101112, -10-11-12, _101112345 (with ms). Not part of a longer number.
const DATED = /(?:^|\D)(20\d\d)[-_.]?(0[1-9]|1[0-2])[-_.]?(0[1-9]|[12]\d|3[01])(?:[-_ T.]?([01]\d|2[0-3])[-_.]?([0-5]\d)[-_.]?([0-5]\d)\d{0,3})?(?!\d)/;

/**
 * When a file was taken by its name (IMG_20261217_101112.jpg, PXL_20261217_181112345.jpg, Screenshot_2026-12-17-10-11-12,
 * IMG-20261217-WA0001.jpg), in ms; null when the name has no date. A Pixel names its files in UTC, the rest in the
 * phone's own time; a date alone is taken as noon. Not later than a day past `now`.
 */
export function takenFromName(name: string | null | undefined, now: number): number | null {
  const m = name?.match(DATED);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]) - 1, Number(m[3])];
  const [h, mi, s] = m[4] ? [Number(m[4]), Number(m[5]), Number(m[6])] : [12, 0, 0];
  const utc = /^PXL_/i.test(name!);
  const at = utc ? Date.UTC(y, mo, d, h, mi, s) : new Date(y, mo, d, h, mi, s).getTime();
  const back = new Date(at); // 31 February comes back as March
  if ((utc ? back.getUTCDate() : back.getDate()) !== d) return null;
  return at <= now + DAY_MS ? at : null;
}

/**
 * When a picked file was taken: its own date (`own`: EXIF, a clip's), else its name's, else `now`, the pick.
 * ponytail: an undated one (a saved web image, a messenger's copy without EXIF) counts as taken when picked, so it can
 * go in today's three, as a photo saved to the iPhone's Photos today can; the server trusts taken_at either way.
 */
export function takenAt(own: number | null | undefined, name: string | null | undefined, now: number): number {
  return own != null && own <= now + DAY_MS ? own : takenFromName(name, now) ?? now;
}

/**
 * `mine` with `fresh` added, and what each of `fresh` is in the roll: one already kept (the same name and size, or id)
 * comes back as it was, kept from now and in the roll if either was. `spare`: what to delete, the fresh copies of
 * those and the items kept more than KEEP_DAYS ago.
 */
export function keep(mine: Kept[], fresh: Kept[], now: number): { mine: Kept[]; items: RollItem[]; spare: Kept[] } {
  const since = now - KEEP_DAYS * DAY_MS;
  const spare = mine.filter((k) => k.kept < since);
  const out = mine.filter((k) => k.kept >= since);
  const items: RollItem[] = [];
  for (const f of fresh) {
    const i = out.findIndex((k) => k.item.id === f.item.id || (f.key != null && k.key === f.key));
    if (i < 0) {
      out.push(f);
      items.push(f.item);
      continue;
    }
    out[i] = { ...out[i], kept: f.kept, roll: out[i].roll || f.roll };
    items.push(out[i].item);
    if (out[i].item.id !== f.item.id) spare.push(f);
  }
  return { mine: out, items, spare };
}
