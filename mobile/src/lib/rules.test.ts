// node --test src/lib/
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isoDate, isUnder13, pickItems, pickReel, reelFrom, reelGenre, shiftDay, usernameProblem } from './rules.ts';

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
