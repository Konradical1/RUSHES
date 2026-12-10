// node --test src/components/board/  (the stars gesture's sums and the rank words)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { around, CANCEL, MAX_STEP, MIN_STEP, ordinal, starsFor, stepFor } from './maths.ts';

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

test('the bulbs sit on the edge, evenly, starting top left', () => {
  const [w, h, n] = [120, 150, 18];
  const pts = around(w, h, n);
  assert.equal(pts.length, n);
  assert.deepEqual(pts[0], { x: 0, y: 0 });
  for (const p of pts) {
    const onEdge = p.x === 0 || p.y === 0 || Math.abs(p.x - w) < 1e-9 || Math.abs(p.y - h) < 1e-9;
    assert.ok(onEdge && p.x >= 0 && p.x <= w && p.y >= 0 && p.y <= h, JSON.stringify(p));
  }
  // A quarter of the way round a square is its top right corner.
  assert.deepEqual(around(10, 10, 4), [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }]);
});

test('ranks as people say them', () => {
  const said = [1, 2, 3, 4, 10, 11, 12, 13, 21, 22, 23, 101, 111, 112].map(ordinal);
  assert.deepEqual(said, ['1st', '2nd', '3rd', '4th', '10th', '11th', '12th', '13th', '21st', '22nd', '23rd', '101st', '111th', '112th']);
});
