// Tonight's reel is ready at 21:00 local time, every day. Everything here is worked out from the clock
// passed in, never from a stored timer, so a time zone change or days away still come out right.

export const REEL_HOUR = 21;

/**
 * The daytime "film what you're doing right now" nudge: a clock time between 10:00 and 17:59 worked out from the
 * date alone, so everyone gets it at the same moment and it moves from day to day.
 */
export function nudgeTime(day: Date): Date {
  let h = 0;
  for (const ch of `${day.getFullYear()}-${day.getMonth()}-${day.getDate()}`) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), 10, h % (8 * 60));
}

/** Today's 21:00 if it is still ahead, otherwise tomorrow's. Exactly 21:00 counts as passed. */
export function nextReelTime(now: Date = new Date()): Date {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), REEL_HOUR);
  return now < today ? today : new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, REEL_HOUR);
}

/** "04:12:09" with hours, "01:42" under an hour. Rounds up so it reads 00:00 only at zero. */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${two(h)}:${two(m)}:${two(s)}` : `${two(m)}:${two(s)}`;
}
