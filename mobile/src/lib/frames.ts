// The pure parts of entering a photo for one of today's three (components/home: still.ts, Scrubber.tsx, Shots.tsx):
// the size it goes at, which moment of a video the frame picker stands on, which shots you have in, what a card shows,
// and the score counting up. Checked by frames.test.ts.

/** An entry goes this big on its long side (the design: about 1280 px). */
export const PX = 1280;

/** The size that brings a w x h picture down to `px` on its long side; null when it is no bigger already. */
export function fitLong(w: number, h: number, px = PX): { width: number; height: number } | null {
  const k = px / Math.max(w, h);
  return k >= 1 ? null : { width: Math.round(w * k), height: Math.round(h * k) };
}

/** The moment (s) of a clip `seconds` long that the frame picker's handle stands on, at `p` (0 to 1) along the strip. */
export const timeAt = (p: number, seconds: number) => Math.min(1, Math.max(0, p)) * Math.max(0, seconds);

/** The shots you have in, as days.shots counts them (1 thing, 2 place, 4 moment): a refused photo is not in. */
export const entryBits = (mine: readonly ({ status: string } | null)[]) =>
  mine.reduce((bits, e, i) => (e && e.status !== 'refused' ? bits | (1 << i) : bits), 0);

/**
 * What a shot's card shows. A photo on its way (sending, or failed to) stands over whatever was in before: a swap shows
 * the new one at once. Then the server's entry: hidden after reports, being judged (or stuck there: the phone gave up
 * on the judge, `stalled`), refused, or scored.
 */
export type Phase = 'empty' | 'sending' | 'failed' | 'judging' | 'stuck' | 'scored' | 'refused' | 'hidden';
export function phase(entry: { status: string; hidden: boolean; stalled?: boolean } | null, pending: { state: 'sending' | 'failed' } | null): Phase {
  if (pending) return pending.state;
  if (!entry) return 'empty';
  if (entry.hidden) return 'hidden';
  if (entry.status === 'scoring') return entry.stalled ? 'stuck' : 'judging';
  return entry.status === 'refused' ? 'refused' : 'scored';
}

/** The score as it counts up from `from` to `to`, at `k` (0 to 1) of the way: fast at first, easing in to the number. */
export const countAt = (from: number, to: number, k: number) => Math.round(from + (to - from) * (1 - (1 - Math.min(1, Math.max(0, k))) ** 3));
