// The board's small sums, apart from React so `node --test` can run them: how far a held finger has climbed, in stars,
// and a rank as people say it.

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

/** `n` points evenly round the edge of a `w` by `h` box, clockwise from its top left: the winner's marquee bulbs. */
export function around(w: number, h: number, n: number): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i < n; i++) {
    let d = (i / n) * 2 * (w + h);
    if (d < w) out.push({ x: d, y: 0 });
    else if ((d -= w) < h) out.push({ x: w, y: d });
    else if ((d -= h) < w) out.push({ x: w - d, y: h });
    else out.push({ x: 0, y: h - (d - w) });
  }
  return out;
}

/** 1st, 2nd, 3rd, 4th, 11th, 12th, 13th, 21st, 112th. */
export function ordinal(n: number): string {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  const end = teen ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th';
  return `${n}${end}`;
}
