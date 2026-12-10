// The board's small sums, apart from React so `node --test` can run them: how far a held finger has climbed, in stars,
// the time left as the pill says it, and a rank as people say it.

/** Dragged this far below where it was held, the vote is off: let go there and nothing is sent. */
export const CANCEL = 40;
/** How far apart the stars stand, at most and at least: the room above the finger split in four, within a thumb's reach. */
export const MIN_STEP = 34;
export const MAX_STEP = 64;

/**
 * Stars for a finger `travel` pt above where it was held (negative: below). The hold itself lights the first; each
 * `step` further up lights one more (from halfway there), up to five. 0: dragged down past CANCEL, no vote.
 */
export function starsFor(travel: number, step: number): number {
  'worklet';
  if (travel < -CANCEL) return 0;
  return Math.min(5, Math.max(1, 1 + Math.round(travel / step)));
}

/** The gap between stars when there are `room` pt of photo above the first one. */
export function stepFor(room: number): number {
  'worklet';
  return Math.min(MAX_STEP, Math.max(MIN_STEP, room / 4));
}

/**
 * Time left as the board's pill says it: "1h 42m", "42m", "1h", "39s"; `spoken`, "1 hour 42 minutes" for VoiceOver.
 * Rounded up, as the countdown's are, so it never says 0 while time is left.
 */
export function timeLeft(ms: number, spoken = false): string {
  const unit = (n: number, short: string, long: string) => (spoken ? `${n} ${long}${n === 1 ? '' : 's'}` : `${n}${short}`);
  const secs = Math.max(0, Math.ceil(ms / 1000));
  if (secs < 60) return unit(secs, 's', 'second');
  const mins = Math.ceil(ms / 60_000);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return [h && unit(h, 'h', 'hour'), m && unit(m, 'm', 'minute')].filter(Boolean).join(' ');
}

/** 1st, 2nd, 3rd, 4th, 11th, 12th, 13th, 21st, 112th. */
export function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  const end = teen ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th';
  return `${n}${end}`;
}
