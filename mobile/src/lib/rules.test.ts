// node --test src/lib/
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isoDate, isUnder13, localGenre, LOCAL_STYLES, pickBest, pickItems, pickReel, reelFrom, reelGenre, shiftDay, usernameProblem } from './rules.ts';

test('under 13 until the 13th birthday, then not', () => {
  const born = new Date(2013, 5, 15);
  assert.equal(isUnder13(born, new Date(2026, 5, 14, 23, 59)), true);
  assert.equal(isUnder13(born, new Date(2026, 5, 15, 0, 0)), false);
  assert.equal(isUnder13(new Date(2010, 5, 15), new Date(2026, 10, 30)), false);
});

test('a 29 February birthday turns 13 on 1 March in a non-leap year', () => {
  const born = new Date(2012, 1, 29);
  assert.equal(isUnder13(born, new Date(2025, 1, 28)), true);
  assert.equal(isUnder13(born, new Date(2025, 2, 1)), false);
});

test('isoDate is local and zero-padded', () => {
  assert.equal(isoDate(new Date(2010, 0, 5)), '2010-01-05');
});

test('usernames: letters, numbers, dot, underscore, 3 to 20', () => {
  for (const ok of ['maya', 'theo.k', 'priya_s', 'abc', 'a'.repeat(20)]) assert.equal(usernameProblem(ok), null, ok);
  assert.equal(usernameProblem(''), null);
  assert.match(usernameProblem('ab')!, /At least 3/);
  assert.match(usernameProblem('a'.repeat(21))!, /20 characters/);
  for (const bad of ['   ', 'hi there', 'emoji😀', 'ümlaut', 'semi;colon']) assert.match(usernameProblem(bad)!, /Only/, bad);
});

test('pickItems: videos first, spread across the day, oldest first', () => {
  const day = Array.from({ length: 30 }, (_, at) => ({ at, kind: at % 10 === 0 ? ('video' as const) : ('photo' as const) }));
  const got = pickItems(day, 12);
  assert.equal(got.length, 12);
  assert.deepEqual(got.filter((i) => i.kind === 'video').map((i) => i.at), [0, 10, 20]); // every video
  assert.deepEqual(got.map((i) => i.at), [...got.map((i) => i.at)].sort((a, b) => a - b));
  const photos = got.filter((i) => i.kind === 'photo').map((i) => i.at);
  assert.ok(photos[0] < 5 && photos[photos.length - 1] > 25, 'photos reach both ends of the day');
  assert.equal(new Set(got).size, 12, 'no item twice');
  assert.equal(pickItems(day.slice(0, 5), 12).length, 5); // fewer than max: all of them
  assert.deepEqual(pickItems([], 12), []);
  assert.equal(pickItems(Array.from({ length: 20 }, (_, at) => ({ at, kind: 'video' as const })), 12).length, 12);
  // make() picks again from the review sheet's pick: it must come back whole, so a daily sends exactly what was shown.
  assert.deepEqual(pickItems(got, 12), got);
});

test('pickReel: 12 for the day, 4 more per missed day, 24 at most, every day gets a share', () => {
  const on = (d: number, n: number) => Array.from({ length: n }, (_, i) => ({ at: new Date(2026, 11, d, 9, i).getTime(), kind: 'photo' as const }));
  const count = (got: { at: number }[], d: number) => got.filter((i) => new Date(i.at).getDate() === d).length;
  const day = '2026-12-10';
  assert.equal(pickReel(on(10, 30), day).length, 12); // nothing missed: a reel as before
  const two = pickReel([...on(8, 30), ...on(9, 30), ...on(10, 30)], day);
  assert.deepEqual([count(two, 8), count(two, 9), count(two, 10)], [4, 4, 12]);
  assert.deepEqual(two.map((i) => i.at), [...two.map((i) => i.at)].sort((a, b) => a - b), 'oldest first');
  const six = pickReel([4, 5, 6, 7, 8, 9, 10].flatMap((d) => on(d, 30)), day);
  assert.equal(six.length, 24);
  assert.deepEqual([4, 5, 6, 7, 8, 9].map((d) => count(six, d)), [2, 2, 2, 2, 2, 2]); // six missed days share the 12 extra
  // A thin day passes its share on, newest day first: today has 2, so yesterday takes the rest of the 16.
  const thin = pickReel([...on(9, 30), ...on(10, 2)], day);
  assert.deepEqual([count(thin, 9), count(thin, 10)], [14, 2]);
  assert.equal(pickReel(on(9, 30), day).length, 16); // nothing filmed today
  assert.equal(pickReel([...on(9, 3), ...on(10, 2)], day).length, 5); // fewer than the room: all of them
  assert.deepEqual(pickReel([], day), []);
  // The store hands make() this pick and the review sheet shows it: picking again must change nothing.
  assert.deepEqual(pickReel(six, day), six);
});

test('reelFrom: the day after your last reel, six days back at most; a first reel today leaves only today', () => {
  const today = '2026-12-10';
  const daily = (day: string) => ({ day, kind: 'daily' });
  assert.equal(shiftDay('2026-12-01', -1), '2026-11-30');
  assert.equal(reelFrom(today, [daily('2026-12-09')]), today); // nothing missed
  assert.equal(reelFrom(today, [daily('2026-12-05'), daily('2026-12-07')]), '2026-12-08'); // two days missed
  assert.equal(reelFrom(today, [daily('2026-12-07'), daily(today)]), '2026-12-08'); // a remake of today's takes the same days
  assert.equal(reelFrom(today, [daily('2026-11-20')]), '2026-12-04'); // long away: six days back
  assert.equal(reelFrom(today, []), '2026-12-04');
  assert.equal(reelFrom(today, [{ day: today, kind: 'first' }]), today);
});

test('reelGenre: surprise and a style no longer offered become auto; the saved one is kept while styles load', () => {
  assert.equal(reelGenre('surprise', ['nature']), 'auto');
  assert.equal(reelGenre('nature', ['nature', 'noir']), 'nature');
  assert.equal(reelGenre('gone', ['nature']), 'auto');
  assert.equal(reelGenre('nature', []), 'nature');
});

test('pickBest: the best of the week, no screenshots or utility shots, bursts thinned, days spread, oldest first', () => {
  type It = { id: string; kind: 'photo' | 'video'; at: number; duration: number | null; screen?: boolean };
  const it = (id: string, d: number, h: number, m: number, more: Partial<It> = {}): It =>
    ({ id, kind: 'photo', at: new Date(2026, 11, d, h, m).getTime(), duration: null, ...more });
  const judged = (list: [string, number, object?][]) => new Map(list.map(([id, aesthetic, more]) => [id, { aesthetic, ...more }]));

  // Utility shots and screenshots are left out, unless there is nothing else.
  const week = [it('receipt', 1, 9, 0), it('shot', 1, 10, 0, { screen: true }), it('a', 1, 11, 0), it('b', 1, 12, 0)];
  const scores = judged([['receipt', 0.9, { utility: true }], ['shot', 0.9], ['a', 0], ['b', -0.5]]);
  assert.deepEqual(pickBest(week, scores, 12).map((i) => i.id), ['a', 'b']);
  assert.deepEqual(pickBest(week.slice(0, 2), scores, 12).map((i) => i.id), ['receipt', 'shot']); // nothing else
  assert.deepEqual(pickBest(week, judged([['a', 0], ['b', 0], ['shot', 0, { screen: true }]]), 12).map((i) => i.id), ['receipt', 'a', 'b']);

  // A burst of ten good ones a few seconds apart gives one, then the next best moments later in the day.
  const burst = Array.from({ length: 10 }, (_, n) => it(`burst${n}`, 2, 9, 0, { at: new Date(2026, 11, 2, 9, 0, n).getTime() }));
  const later = [it('noon', 2, 12, 0), it('evening', 2, 19, 0)];
  const got = pickBest([...burst, ...later], judged([...burst.map((b): [string, number] => [b.id, 0.6]), ['noon', 0.3], ['evening', 0.2]]), 3);
  assert.deepEqual(got.map((i) => i.id), ['burst0', 'noon', 'evening']);

  // One busy day can't take the reel: four days, 12 to pick, the busy day's are a bit better and get about a share.
  const busy = Array.from({ length: 30 }, (_, n) => it(`busy${n}`, 3, 8, n * 10));
  const quiet = [4, 5, 6].flatMap((d) => Array.from({ length: 4 }, (_, n) => it(`q${d}-${n}`, d, 8, n * 10)));
  const spread = pickBest([...busy, ...quiet], judged([...busy.map((b): [string, number] => [b.id, 0.5]), ...quiet.map((q): [string, number] => [q.id, 0.3])]), 12);
  const perDay = (d: number) => spread.filter((i) => new Date(i.at).getDate() === d).length;
  assert.equal(spread.length, 12);
  assert.ok(perDay(3) <= 5, `the busy day took ${perDay(3)}`);
  assert.ok([4, 5, 6].every((d) => perDay(d) >= 2), 'every quiet day is in it');
  assert.deepEqual(spread.map((i) => i.at), [...spread.map((i) => i.at)].sort((a, b) => a - b), 'oldest first');

  // A favorite wins a tie, and a clip of a usable length beats an equal photo.
  const tie = [it('plain', 4, 9, 0), it('fav', 4, 12, 0), it('photo', 4, 15, 0), it('clip', 4, 18, 0, { kind: 'video', duration: 8000 })];
  const tieScores = judged([['plain', 0.4], ['fav', 0.4, { favorite: true }], ['photo', 0.4], ['clip', 0.4]]);
  assert.deepEqual(pickBest(tie, tieScores, 1).map((i) => i.id), ['fav']);
  assert.deepEqual(pickBest(tie.filter((i) => i.id !== 'fav'), tieScores, 1).map((i) => i.id), ['clip']);

  // max is kept to; with no scores at all it is pickItems, item for item.
  const many = Array.from({ length: 40 }, (_, n) => it(`m${n}`, 5, 8, n * 7, n % 6 ? {} : { kind: 'video', duration: 5000 }));
  assert.equal(pickBest(many, judged(many.map((m): [string, number] => [m.id, 0])), 12).length, 12);
  assert.deepEqual(pickBest(many, new Map(), 12), pickItems(many, 12));
  assert.deepEqual(pickBest([], new Map(), 12), []);
});

test('pickBest: the server\'s interest beats a sharper dull shot and leaves out its junk; scene labels stand in without it', () => {
  const it = (id: string, h: number) => ({ id, kind: 'photo' as const, at: new Date(2026, 11, 1, h, 0).getTime(), duration: null });
  const week = [it('wall', 9), it('party', 12), it('meme', 15)];
  // The wall is sharper, but the party is what happened; the meme is junk however it scores.
  const rated = new Map([['wall', { aesthetic: 0.5, interest: 1 }], ['party', { aesthetic: 0, interest: 9 }], ['meme', { aesthetic: 0.9, interest: 8, junk: true }]]);
  assert.deepEqual(pickBest(week, rated, 1).map((i) => i.id), ['party']);
  assert.deepEqual(pickBest(week, rated, 3).map((i) => i.id), ['wall', 'party']);
  // No interest (no consent, offline): a lively label edges out a dull one of the same score.
  const labelled = new Map([['wall', { aesthetic: 0.2, labels: ['furniture'] }], ['party', { aesthetic: 0.1, labels: ['people', 'celebration'] }]]);
  assert.deepEqual(pickBest(week.slice(0, 2), labelled, 1).map((i) => i.id), ['party']);
});

test('localGenre: made on the phone, recap and roast stay; any other style (auto too) becomes one of them', () => {
  assert.equal(localGenre('roast'), 'roast');
  assert.equal(localGenre('recap'), 'recap');
  assert.equal(localGenre('auto', () => 0), LOCAL_STYLES[0]);
  assert.equal(localGenre('trailer', () => 0.99), LOCAL_STYLES[1]);
});
