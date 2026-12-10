import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { SHOTS } from './shots-list.ts';
import { assign, countBits, dayIndex, fits, fresh, hasBit, put, take, toBits, type Shot, type ShotDay } from './shots.ts';

const at = (h: number) => new Date(2026, 11, 9, h, 30).getTime();
const shots: Shot[] = [
  { words: 'something red', rule: { color: 'red' } },
  { words: 'someone eating', rule: { labels: ['food'], faces: 1 } },
  { words: 'something older than you', rule: null },
];

test('the list goes round, and a day is the same day for everyone', () => {
  assert.equal(dayIndex('2026-01-01', 30), 0);
  assert.equal(dayIndex('2026-01-31', 30), 0);
  assert.equal(dayIndex('2025-12-31', 30), 29);
});

test('a rule holds only when every part of it does', () => {
  const item = { id: 'a', at: at(15) };
  assert.equal(fits({ color: 'red' }, item, { colors: ['blue', 'red'] }), true);
  assert.equal(fits({ color: 'red' }, item, undefined), false);
  assert.equal(fits({ labels: ['food'], faces: 1 }, item, { labels: ['food'], faces: 0 }), false);
  assert.equal(fits({ from: 15, to: 16 }, item, undefined), true);
  assert.equal(fits({ from: 15, to: 16 }, { id: 'b', at: at(16) }, undefined), false);
  assert.equal(fits(null, item, { colors: ['red'] }), false);
});

test('the phone fills what it can, newest first, one clip per slot', () => {
  const items = [{ id: 'a', at: at(9) }, { id: 'b', at: at(10) }, { id: 'c', at: at(11) }];
  const seen = { a: { colors: ['red'] }, b: { colors: ['red'], labels: ['food'], faces: 2 }, c: {} };
  const mine = assign(shots, items, seen, fresh('2026-12-09'));
  assert.deepEqual(mine.slots, ['b', null, null]);
  assert.equal(assign(shots, items, seen, mine), mine); // nothing new: the same object, so nothing re-renders
});

test('a clip you took out is never offered for that slot again; one you put in stays', () => {
  const items = [{ id: 'a', at: at(9) }, { id: 'b', at: at(10) }];
  const seen = { a: { colors: ['red'] }, b: { colors: ['red'] } };
  let mine = assign(shots, items, seen, fresh('2026-12-09'));
  mine = assign(shots, items, seen, take(mine, 0));
  assert.deepEqual(mine.slots, ['a', null, null]);
  mine = assign(shots, items, seen, put(mine, 2, 'b'));
  assert.deepEqual(mine.slots, ['a', null, 'b']);
  assert.deepEqual(put(mine, 1, 'a').slots, [null, 'a', 'b']); // moved, not copied
  assert.deepEqual(assign(shots, [items[0]], seen, mine).slots, ['a', null, null]); // deleted from Photos
});

test('bits', () => {
  const b = toBits(['a', null, 'c']);
  assert.equal(b, 5);
  assert.equal(countBits(b), 2);
  assert.equal(hasBit(b, 1), false);
});

// Konrad's wording rules (two to four words) and the contest's (no faces, so no shot asks for a person). Studio takes 40 characters.
test('the list: thirty days, short words, no person, no shot twice', () => {
  assert.deepEqual(SHOTS.map((d) => d.n), [...Array(30).keys()]);
  const all = SHOTS.flatMap((d) => d.shots);
  for (const s of all) {
    assert.ok(s.words.split(' ').length >= 2 && s.words.split(' ').length <= 4 && s.words.length <= 40, s.words);
    assert.doesNotMatch(s.words, /\b(some(one|body)|person|people|friends?|yourself|whoever|faces?|selfie)\b/i);
    assert.equal(s.rule?.faces, undefined, s.words);
  }
  assert.equal(new Set(all.map((s) => s.words)).size, all.length);
});

// The server's list is set by this migration from the same words; they drifted once. Its rows: (n, thing, rule, place, rule, moment, rule).
test('the migration sets exactly this list', () => {
  const sql = readFileSync(new URL('../../../supabase/migrations/20261210000100_shots_place.sql', import.meta.url), 'utf8');
  const days = [...sql.matchAll(/^\((\d+), (.*)\),?$/gm)].map(([, n, rest]): ShotDay => {
    const v = [...rest.matchAll(/'((?:[^']|'')*)'|null/g)].map((m) => (m[1] == null ? null : m[1].replace(/''/g, "'")));
    const shot = (i: number): Shot => ({ words: v[i]!, rule: v[i + 1] == null ? null : JSON.parse(v[i + 1]!) });
    return { n: Number(n), shots: [shot(0), shot(2), shot(4)] };
  });
  assert.deepEqual(days, SHOTS);
});
