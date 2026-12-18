// The photo contest's maths and clock, kept free of React Native so `node --test` can check it. The server does the
// same sums in supabase/migrations/20261210000200_contest.sql and 20261214000100_judge_spread.sql; the two must agree
// number for number, and contest.test.ts asserts the same vectors the SQL tests do. The phone only uses these to show a number before the server's arrives.

/** One contest day for everyone. ponytail: one time zone; per-region days if the app grows outside the US. */
export const CONTEST_TZ = 'America/New_York';
/** Entries and votes close at 21:00 New York; the board is final then. */
export const CLOSE_HOUR = 21;
export const MAX_SWAPS = 3;
/** A vote counts toward the voting bonus only when its photo was looked at this long. */
export const LOOK_MS = 800;

export type AiParts = { fits: number; creative: number; funny: number; craft: number };

const part = (x: number) => Math.min(10, Math.max(0, Math.round(x)));
/**
 * The judge's 0 to 400. How well the photo fits the shot multiplies the rest: 400 x fits/10 x (1/3 for answering the
 * shot at all + 2/3 x quality), quality = (5 creative + 4 craft + 1.5 funny) / 100, at most 1. Each part 0 to 10.
 */
export const aiScore = (p: AiParts): number =>
  Math.floor((2 * part(p.fits) * (200 + 2 * Math.min(200, 10 * part(p.creative) + 8 * part(p.craft) + 3 * part(p.funny))) + 15) / 30);

/**
 * Votes' 0 to 500 from the stars a photo got (a duel gives the winner 5, the loser 1). Five phantom votes come first,
 * so one early 5 does not win. They sit at the judge's own opinion: `headStart` is the photo's judge points (0 to 400),
 * so with no votes a photo has 1.25 x those. 200 is five votes at 3 stars: a photo not judged yet, and every photo
 * judged before 2026-12-14, which had 250 with none.
 */
export const voteScore = (starsSum: number, n: number, headStart = 200): number =>
  Math.round((125 * (headStart + 20 * (starsSum - n))) / (20 * (5 + n))); // whole numbers till the end, so .5 rounds as SQL's does
/** A photo's average with the five phantom 3s. Never shown to anyone; the voting bonus compares voters to it. */
export const photoAvg = (starsSum: number, n: number): number => (15 + starsSum) / (5 + n);

/** One vote someone cast today, as the voting bonus sees it. `avg`: that photo's average now; `agreed`: the duel's winner has the higher average. */
export type CastVote = { stars: number; lookMs: number; avg: number } | { duel: true; lookMs: number; agreed: boolean };

/**
 * A voter's 0 to 100 for the day, added to each of their entries, against farming: votes count only after LOOK_MS,
 * and 20 of them is the most that counts; stars all the same earn less (spread); stars far from what others gave
 * earn less, as do duels against the majority (agree).
 */
export function bonus(votes: CastVote[]): number {
  const valid = votes.filter((v) => v.lookMs >= LOOK_MS);
  if (!valid.length) return 0;
  const stars = valid.filter((v): v is Extract<CastVote, { stars: number }> => !('duel' in v));
  const duels = valid.filter((v): v is Extract<CastVote, { duel: true }> => 'duel' in v);
  const count = Math.min(valid.length, 20) / 20;
  const spread = stars.length ? 0.3 + (0.7 * Math.min(sd(stars.map((v) => v.stars)), 0.8)) / 0.8 : 1;
  const off = stars.length ? stars.reduce((t, v) => t + Math.abs(v.stars - v.avg), 0) / stars.length : 0;
  const agreeS = off <= 1 ? 1 : off >= 2.5 ? 0.3 : 1 - (0.7 * (off - 1)) / 1.5;
  const agreeD = duels.length ? duels.filter((v) => v.agreed).length / duels.length : 0;
  const agree = (agreeS * stars.length + agreeD * duels.length) / valid.length;
  return Math.round(100 * count * spread * agree);
}

/** Population standard deviation, as SQL's stddev_pop. */
function sd(xs: number[]): number {
  const mean = xs.reduce((t, x) => t + x, 0) / xs.length;
  return Math.sqrt(xs.reduce((t, x) => t + (x - mean) ** 2, 0) / xs.length);
}

// New York's wall clock for an instant. formatToParts, not a parsed string: the string's shape differs by engine.
// hour12 false can say 24 for midnight, hence the % 24.
const NY = new Intl.DateTimeFormat('en-US', {
  timeZone: CONTEST_TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
});
function wall(at: number) {
  const p = Object.fromEntries(NY.formatToParts(at).map((x) => [x.type, Number(x.value)]));
  return { y: p.year, m: p.month, d: p.day, h: p.hour % 24, min: p.minute, s: p.second };
}
const pad = (n: number) => String(n).padStart(2, '0');

/** The contest day (YYYY-MM-DD, New York) an instant (epoch ms) falls on. */
export function contestDay(at: number): string {
  const w = wall(at);
  return `${w.y}-${pad(w.m)}-${pad(w.d)}`;
}

/**
 * 21:00 New York on a contest day, in epoch ms. New York's offset is read at 21:00 UTC that day (16:00 or 17:00
 * there): clocks change at 2 am, so it is the offset at 21:00 too.
 */
export function closesAt(day: string): number {
  const [y, m, d] = day.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d, CLOSE_HOUR);
  const w = wall(guess);
  return guess - (Date.UTC(w.y, w.m - 1, w.d, w.h, w.min, w.s) - guess);
}

/** The latest final board: today's (New York) from 21:00 there, yesterday's before. The Daily Replay button opens it. */
export function finalDay(now: number): string {
  const today = contestDay(now);
  if (now >= closesAt(today)) return today;
  return new Date(Date.parse(today + 'T12:00:00Z') - 86_400_000).toISOString().slice(0, 10);
}

/** Entries and votes are taken (the server says the same, except to a dev account). */
export const isOpen = (now: number): boolean => now < closesAt(contestDay(now));
/** Until 21:00 New York, in ms; 0 once the day's board is final. */
export const timeToClose = (now: number): number => Math.max(0, closesAt(contestDay(now)) - now);
/** Shared by the evening reminder and its onboarding preview. */
export const RESULTS_NOTIFICATION = { title: 'The results are in.', body: 'See how you did.' } as const;

/** A notification belongs to a specific New York contest, even if opened days later. */
export function replayDay(value: unknown): string | undefined {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
  const date = new Date(value + 'T12:00:00Z');
  if (Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value) return value;
}

/** The next seven final boards. Advance calendar dates, not 24-hour intervals across DST. */
export function resultsReminder(now: number, index: number) {
  const today = contestDay(now);
  const noon = Date.parse(today + 'T12:00:00Z');
  const day = new Date(noon + (index + Number(now >= closesAt(today))) * 86_400_000).toISOString().slice(0, 10);
  return { date: new Date(closesAt(day)), data: { type: 'results' as const, day } };
}
/** Taken on today's contest day. ponytail: the server trusts the phone's timestamp. */
export const takenToday = (at: number, now: number): boolean => contestDay(at) === contestDay(now);
