// node --test src/components/board/  (the stars gesture's sums, the time left and the rank words)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { CANCEL, MAX_STEP, MIN_STEP, ordinal, starsFor, stepFor, timeLeft } from './maths.ts';

test('the hold is one star, each step up one more, five at most', () => {
  const step = 50;
  assert.equal(starsFor(0, step), 1);
  assert.equal(starsFor(24, step), 1);
  assert.equal(starsFor(25, step), 2); // halfway to the next star lights it
  assert.equal(starsFor(100, step), 3);
  assert.equal(starsFor(200, step), 5);
  assert.equal(starsFor(900, step), 5);
});

test('a little below the hold is still one star; past CANCEL it is none', () => {
  assert.equal(starsFor(-10, 50), 1);
  assert.equal(starsFor(-CANCEL, 50), 1);
  assert.equal(starsFor(-CANCEL - 1, 50), 0);
});

test('the step splits the room in four, within a thumb', () => {
  assert.equal(stepFor(200), 50);
  assert.equal(stepFor(40), MIN_STEP);
  assert.equal(stepFor(2000), MAX_STEP);
  // Five stars always fit the room when it is big enough for the smallest step.
  for (const room of [4 * MIN_STEP, 180, 4 * MAX_STEP]) assert.ok(4 * stepFor(room) <= room);
});

test('time left reads short in the pill, in words to VoiceOver, never 0 while time is left', () => {
  assert.equal(timeLeft(102 * 60_000 - 30_000), '1h 42m');
  assert.equal(timeLeft(60 * 60_000), '1h');
  assert.equal(timeLeft(42 * 60_000), '42m');
  assert.equal(timeLeft(59_500), '1m');
  assert.equal(timeLeft(38_200), '39s');
  assert.equal(timeLeft(-5), '0s');
  assert.equal(timeLeft(61 * 60_000, true), '1 hour 1 minute');
  assert.equal(timeLeft(2_000, true), '2 seconds');
});

test('ranks as people say them', () => {
  const said = [1, 2, 3, 4, 10, 11, 12, 13, 21, 22, 23, 101, 111, 112].map(ordinal);
  assert.deepEqual(said, ['1st', '2nd', '3rd', '4th', '10th', '11th', '12th', '13th', '21st', '22nd', '23rd', '101st', '111th', '112th']);
});
