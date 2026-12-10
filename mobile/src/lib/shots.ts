// The day's three shots: which three today is, whether a photo or video is one of them, and which goes in which slot.
// Kept free of React Native so `node --test` can check it. The list itself is the server's (the `shots` table), the
// same for everyone; what the phone's judge saw in each item comes from the photos module's `score`.

/** How a shot is recognised. Every part given must hold; null means it can't be (you say which clip it is). */
export type Rule = {
  color?: string; // one of the judge's colour names fills a fair share of the picture
  labels?: string[]; // any one of these Vision scene labels
  faces?: number; // at least this many faces: only the old person shots (`shots.person_rule`); the contest refuses faces
  from?: number; // taken at or after this hour of the day (0 to 23)...
  to?: number; // ...and before this one
};
export type Shot = { words: string; rule: Rule | null };
/** One day's three: a thing, a place, a moment. */
export type ShotDay = { n: number; shots: [Shot, Shot, Shot] };
/** What the phone's judge saw in one item. */
export type Seen = { labels?: string[]; faces?: number | null; colors?: string[] };
/** An item as far as a rule cares. */
export type Taken = { id: string; at: number };

/** For each of the three: the id of the clip that is it, or null. */
export type Slots = [string | null, string | null, string | null];
/**
 * A day's shots on this phone. `yours`: you put that clip there, so the phone leaves the slot alone. `refused`: clips
 * you took out of a slot, never put back in it.
 */
export type Mine = { day: string; slots: Slots; yours: [boolean, boolean, boolean]; refused: [string[], string[], string[]] };

export const fresh = (day: string): Mine => ({ day, slots: [null, null, null], yours: [false, false, false], refused: [[], [], []] });

const EPOCH = Date.UTC(2026, 0, 1);
/** Which of `count` days a date (YYYY-MM-DD) is: the list goes round, so it never runs out. */
export function dayIndex(day: string, count: number): number {
  const [y, m, d] = day.split('-').map(Number);
  const days = Math.round((Date.UTC(y, m - 1, d) - EPOCH) / 86_400_000);
  return ((days % count) + count) % count;
}

/** Whether an item is this shot, as far as the phone can tell. Never true for a shot without a rule, or for an item not judged yet when the rule needs the judge. */
export function fits(rule: Rule | null, item: Taken, seen: Seen | undefined): boolean {
  if (!rule) return false;
  if (rule.from != null || rule.to != null) {
    const h = new Date(item.at).getHours();
    if (h < (rule.from ?? 0) || h >= (rule.to ?? 24)) return false;
  }
  if (rule.color && !seen?.colors?.includes(rule.color)) return false;
  if (rule.labels && !rule.labels.some((l) => seen?.labels?.includes(l))) return false;
  if (rule.faces != null && (seen?.faces ?? 0) < rule.faces) return false;
  return true;
}

/**
 * The slots after the phone has had its look. A clip no longer in the day leaves its slot. Then every empty slot that
 * is not yours takes the newest fitting clip that no other slot holds and that you have not taken out of it.
 * ponytail: greedy in slot order, so one clip that fits two shots goes to the first; you can drag it to the other.
 */
export function assign(shots: Shot[], items: Taken[], seen: Record<string, Seen>, mine: Mine): Mine {
  const here = new Set(items.map((i) => i.id));
  const slots = mine.slots.map((id) => (id && here.has(id) ? id : null)) as Slots;
  const yours = mine.yours.map((y, i) => y && slots[i] !== null) as Mine['yours'];
  for (let i = 0; i < 3; i++) {
    if (slots[i]) continue;
    const hit = [...items].reverse().find((it) => !slots.includes(it.id) && !mine.refused[i].includes(it.id) && fits(shots[i]?.rule ?? null, it, seen[it.id]));
    if (hit) slots[i] = hit.id;
  }
  return same(slots, mine.slots) && same(yours, mine.yours) ? mine : { ...mine, slots, yours };
}

const same = (a: unknown[], b: unknown[]) => a.every((x, i) => x === b[i]);

/** You say this clip is that shot. It leaves any other slot it was in. */
export function put(mine: Mine, slot: number, id: string): Mine {
  const slots = mine.slots.map((x, i) => (i === slot ? id : x === id ? null : x)) as Slots;
  const yours = mine.yours.map((y, i) => (i === slot ? true : y && slots[i] !== null)) as Mine['yours'];
  const refused = mine.refused.map((r, i) => (i === slot ? r.filter((x) => x !== id) : r)) as Mine['refused'];
  return { ...mine, slots, yours, refused };
}

/** You say the clip in this slot is not that shot. The phone may offer another, never this one again. */
export function take(mine: Mine, slot: number): Mine {
  const id = mine.slots[slot];
  if (!id) return mine;
  const slots = mine.slots.map((x, i) => (i === slot ? null : x)) as Slots;
  const yours = mine.yours.map((y, i) => (i === slot ? false : y)) as Mine['yours'];
  const refused = mine.refused.map((r, i) => (i === slot ? [...r, id] : r)) as Mine['refused'];
  return { ...mine, slots, yours, refused };
}

/** The slots as one number for the server (bit 0 the first shot), and back. */
export const toBits = (slots: Slots) => slots.reduce((n, id, i) => n | (id ? 1 << i : 0), 0);
export const hasBit = (bits: number, i: number) => (bits & (1 << i)) !== 0;
export const countBits = (bits: number) => [0, 1, 2].filter((i) => hasBit(bits, i)).length;

/** The morning notification: "something red, a window, your 3 pm." */
export const listed = (day: ShotDay) => `${day.shots.map((s) => s.words).join(', ')}.`;
