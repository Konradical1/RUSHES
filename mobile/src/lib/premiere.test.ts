// Run with: node --test src/lib/  (Node 26 strips the types itself)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { formatCountdown, lastPremiere, nextPremiere } from './premiere.ts';

const at = (d: number, h: number, m = 0, s = 0, ms = 0) => new Date(2026, 10, d, h, m, s, ms); // November 2026, local time
const nine = (d: number) => at(d, 21);

test('just before 21:00 the premiere is tonight', () => {
  const now = at(30, 20, 59, 59, 999);
  assert.deepEqual(nextPremiere(now), nine(30));
  assert.deepEqual(lastPremiere(now), nine(29));
  assert.equal(formatCountdown(nextPremiere(now).getTime() - now.getTime()), '00:01');
});

test('at exactly 21:00 tonight has started', () => {
  const now = at(30, 21);
  assert.deepEqual(lastPremiere(now), nine(30));
  assert.deepEqual(nextPremiere(now), new Date(2026, 11, 1, 21)); // rolls into December
});

test('just after 21:00 the next one is tomorrow', () => {
  const now = at(29, 21, 0, 1);
  assert.deepEqual(nextPremiere(now), nine(30));
  assert.deepEqual(lastPremiere(now), nine(29));
  assert.equal(formatCountdown(nextPremiere(now).getTime() - now.getTime()), '23:59:59');
});

test('day rollover: after midnight the last premiere was yesterday', () => {
  const now = at(30, 0, 30);
  assert.deepEqual(lastPremiere(now), nine(29));
  assert.deepEqual(nextPremiere(now), nine(30));
  assert.equal(formatCountdown(nextPremiere(now).getTime() - now.getTime()), '20:30:00');
});

test('formatCountdown', () => {
  assert.equal(formatCountdown(0), '00:00');
  assert.equal(formatCountdown(-5000), '00:00');
  assert.equal(formatCountdown(1), '00:01');
  assert.equal(formatCountdown(102_000), '01:42');
  assert.equal(formatCountdown(3_600_000), '01:00:00');
  assert.equal(formatCountdown((4 * 3600 + 12 * 60 + 9) * 1000), '04:12:09');
});
