import assert from 'node:assert/strict';
import { test } from 'node:test';

import { aiScore, bonus, closesAt, contestDay, finalDay, isOpen, photoAvg, replayDay, resultsReminder, takenToday, timeToClose, voteScore, type CastVote } from './contest.ts';

// The vectors of the contract (§1e); supabase/tests/contest.test.mjs asserts the same ones against the SQL.

test('the judge: fit multiplies the rest, out of 400', () => {
  assert.equal(aiScore({ fits: 7, creative: 6, funny: 5, craft: 8 }), 223);
  assert.equal(aiScore({ fits: 10, creative: 10, funny: 10, craft: 10 }), 400);
  assert.equal(aiScore({ fits: 0, creative: 0, funny: 0, craft: 0 }), 0);
  // Fit multiplies the rest: the same vectors as functions/contest/verdict.test.ts and the SQL tests.
  assert.equal(aiScore({ fits: 0, creative: 10, funny: 10, craft: 10 }), 0);
  assert.equal(aiScore({ fits: 10, creative: 0, funny: 0, craft: 0 }), 133);
  assert.equal(aiScore({ fits: 10, creative: 0, funny: 0, craft: 4 }), 176);
  assert.equal(aiScore({ fits: 10, creative: 10, funny: 0, craft: 10 }), 373);
  assert.equal(aiScore({ fits: 4, creative: 6, funny: 5, craft: 6 }), 119);
  assert.equal(aiScore({ fits: 14, creative: -2, funny: 10, craft: 10 }), 280); // clamped as the SQL does: 10, 0, 10, 10
});

test('votes: five phantom 3s, so one early 5 does not win', () => {
  assert.equal(voteScore(0, 0), 250);
  assert.equal(voteScore(5, 1), 292);
  assert.equal(voteScore(4, 4), 139);
  assert.equal(voteScore(20, 4), 361);
  assert.equal(voteScore(500, 100), 488); // all fives climb toward 500
  // The head start follows the judge: nothing for a photo it gave nothing, 1.25 x its points with no votes.
  assert.equal(voteScore(0, 0, 0), 0);
  assert.equal(voteScore(0, 0, 223), 279);
  assert.equal(voteScore(0, 0, 400), 500);
  assert.equal(voteScore(5, 1, 0), 83); // one 5 on a photo the judge gave nothing
  assert.equal(voteScore(20, 4, 223), 377);
  assert.equal(voteScore(0, 0, 200), voteScore(0, 0)); // judged before the change: as it was
  assert.equal(voteScore(0, 0, 126), 158); // 157.5 exactly: up, as Postgres rounds it
  assert.equal(photoAvg(0, 0), 3);
  assert.equal(photoAvg(5, 1), 20 / 6);
});

const stars = (list: [number, number][], lookMs = 1000): CastVote[] => list.map(([s, avg]) => ({ stars: s, lookMs, avg }));

test('voting bonus: the vectors', () => {
  // 20 stars alternating 1 and 5, each exactly where the photo's average is: full marks.
  assert.equal(bonus(stars(Array.from({ length: 20 }, (_, i) => [i % 2 ? 5 : 1, i % 2 ? 5 : 1]))), 100);
  // 10 threes at an average of 3: half the count, no spread.
  assert.equal(bonus(stars(Array.from({ length: 10 }, () => [3, 3]))), 15);
  // 10 duels, 7 with the majority.
  assert.equal(bonus(Array.from({ length: 10 }, (_, i) => ({ duel: true as const, lookMs: 900, agreed: i < 7 }))), 35);
  // 5 votes glanced at: nothing.
  assert.equal(bonus(stars(Array.from({ length: 5 }, () => [5, 3]), 400)), 0);
  assert.equal(bonus([]), 0);
  // 1.75 off on average: agree 0.65 (20 votes, spread full).
  assert.equal(bonus(stars(Array.from({ length: 20 }, (_, i) => (i % 2 ? [5, 3.25] : [1, 2.75])))), 65);
});

test('voting bonus: the edges of agree, and a mix of stars and duels', () => {
  const at = (off: number) => bonus(stars(Array.from({ length: 20 }, (_, i) => (i % 2 ? [5, 5 - off] : [1, 1 + off]))));
  assert.equal(at(1), 100);
  assert.equal(at(2.5), 30);
  assert.equal(at(3), 30);
  // 10 stars spread wide and right (agree 1), 10 duels all against the majority (agree 0): agree 0.5.
  const mix: CastVote[] = [
    ...stars(Array.from({ length: 10 }, (_, i) => [i % 2 ? 5 : 1, i % 2 ? 5 : 1])),
    ...Array.from({ length: 10 }, () => ({ duel: true as const, lookMs: 800, agreed: false })),
  ];
  assert.equal(bonus(mix), 50);
  // Only 20 votes count toward the count, and glanced-at ones never.
  assert.equal(bonus([...mix, ...mix]), 50);
  assert.equal(bonus([...mix, ...stars([[3, 3]], 799)]), 50);
});

test('the contest day is New York’s, and closes at 21:00 there', () => {
  assert.equal(contestDay(Date.parse('2026-12-10T01:59:00Z')), '2026-12-09');
  assert.equal(contestDay(Date.parse('2026-12-10T05:00:00Z')), '2026-12-10');
  assert.equal(closesAt('2026-12-09'), Date.parse('2026-12-10T02:00:00Z'));
  assert.equal(closesAt('2027-07-01'), Date.parse('2027-07-02T01:00:00Z'));
  // The days clocks change: 2 am, so 21:00 keeps that day's offset.
  assert.equal(closesAt('2026-03-08'), Date.parse('2026-03-09T01:00:00Z'));
  assert.equal(closesAt('2026-11-01'), Date.parse('2026-11-02T02:00:00Z'));
});

test('open until 21:00 New York, then final until midnight there', () => {
  const close = Date.parse('2026-12-10T02:00:00Z');
  assert.equal(isOpen(close - 1), true);
  assert.equal(isOpen(close), false);
  assert.equal(isOpen(Date.parse('2026-12-10T05:00:00Z')), true); // midnight New York: a new day
  assert.equal(timeToClose(close - 60_000), 60_000);
  assert.equal(timeToClose(close + 1), 0);
});

test('the latest final board: today’s from 21:00 New York, yesterday’s before', () => {
  assert.equal(finalDay(Date.parse('2026-12-18T01:59:59Z')), '2026-12-16'); // 20:59 on the 17th
  assert.equal(finalDay(Date.parse('2026-12-18T02:00:00Z')), '2026-12-17'); // 21:00 on the 17th
  assert.equal(finalDay(Date.parse('2026-12-18T05:00:00Z')), '2026-12-17'); // midnight: the 18th is open
  assert.equal(finalDay(Date.parse('2027-01-01T10:00:00Z')), '2026-12-31'); // across the year
  assert.equal(finalDay(Date.parse('2027-03-01T12:00:00Z')), '2027-02-28');
  assert.equal(finalDay(Date.parse('2027-07-02T01:00:00Z')), '2027-07-01'); // summer: 21:00 is 01:00 UTC
});

test('taken today means today in New York', () => {
  const now = Date.parse('2026-12-10T01:00:00Z'); // 20:00 on the 9th in New York, 17:00 in San Francisco
  assert.equal(takenToday(Date.parse('2026-12-09T05:00:00Z'), now), true); // midnight New York
  assert.equal(takenToday(Date.parse('2026-12-09T04:59:00Z'), now), false); // 23:59 the night before
});

test('results reminder pairs each final board with its contest date, across midnight and DST', () => {
  const at = Date.parse('2026-12-10T21:00:00Z'); // 9 pm London, not final yet
  const close = new Date('2026-12-11T02:00:00Z');
  const first = resultsReminder(at, 0);
  assert.deepEqual(first, { date: close, data: { type: 'results', day: '2026-12-10' } });
  assert.equal(resultsReminder(+close, 0).data.day, '2026-12-11');
  assert.equal(resultsReminder(+close, 6).data.day, '2026-12-17');
  assert.equal(resultsReminder(Date.parse('2026-03-07T22:00:00Z'), 1).date.toISOString(), '2026-03-09T01:00:00.000Z');
  assert.equal(resultsReminder(Date.parse('2026-10-31T22:00:00Z'), 1).date.toISOString(), '2026-11-02T02:00:00.000Z');
  assert.equal(replayDay(first.data.day), '2026-12-10');
  for (const bad of ['2026-02-29', 'yesterday', '2026-11-31', '2026-14-01', undefined, ['2026-11-12']])
    assert.equal(replayDay(bad), undefined);
});
