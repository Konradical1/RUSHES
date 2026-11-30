// The premiere is 21:00 local time, every day. Everything here is worked out from the clock
// passed in, never from a stored timer, so a time zone change or days away still come out right.

const PREMIERE_HOUR = 21;

/** Today's 21:00 if it is still ahead, otherwise tomorrow's. Exactly 21:00 counts as passed. */
export function nextPremiere(now: Date = new Date()): Date {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), PREMIERE_HOUR);
  return now < today ? today : new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, PREMIERE_HOUR);
}

/** The most recent 21:00 at or before now. */
export function lastPremiere(now: Date = new Date()): Date {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), PREMIERE_HOUR);
  return now >= today ? today : new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, PREMIERE_HOUR);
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
