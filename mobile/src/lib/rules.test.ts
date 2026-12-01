// node --test src/lib/
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isoDate, isUnder13, usernameProblem } from './rules.ts';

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
