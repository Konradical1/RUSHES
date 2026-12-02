// The age, username and reel-picking rules, kept free of React Native so `node --test` can check them.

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
