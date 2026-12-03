// node --test src/components/style/  (the wheel's dot on a fake 60 fps clock, with the wheel's measures at 40 pt names)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { rest, step, type Dot, type Geo } from './dot.ts';

const DT = 1 / 60;
const g: Geo = { C: 300, P: 62, push: 40, up: 4, nudge: 3.2, lift: 20.8 };
const COUNT = 400;

/** Runs the wheel along `pos` (lines at a time in seconds) and hands every frame after `from` seconds to `see`. */
function run(pos: (t: number) => number, seconds: number, from: number, see: (now: Dot, was: Dot) => void) {
  let s = rest(pos(0), g, COUNT);
  for (let k = 1; k <= seconds * 60; k++) {
    const n = step(s, pos(k * DT), DT, g, COUNT, false);
    if (k * DT > from) see(n, s);
    s = n;
  }
  return s;
}

test('one line on: it hops about its height, squashes on landing, and is at rest on the new line in 0.7 s', () => {
  let apex = 0;
  let squash = 1;
  const end = run((t) => 1 - (1 - Math.min(1, t / 0.3)) ** 3, 0.7, 0, (n) => {
    apex = Math.max(apex, n.h);
    squash = Math.min(squash, n.sy);
  });
  assert.ok(apex > 0.8 * g.lift && apex < 1.25 * g.lift, `apex ${apex}`);
  assert.ok(squash < 0.8 && squash > 0.55, `squash ${squash}`);
  assert.ok(Math.abs(end.y - (g.C + g.nudge)) < 0.5, `ends at ${end.y}`);
  assert.equal(step(end, 1, DT, g, COUNT, false), end); // still: the same object, so nothing is redrawn
});

test('a fling: it stops hopping and holds the centre, never moving more than a point a frame', () => {
  for (const speed of [20.3, 30.4, 40.5]) {
    run((t) => speed * t, 2, 0.6, (n, was) => {
      assert.ok(Math.abs(n.y - was.y) < 1, `${speed} lines a second: moved ${n.y - was.y}`);
      assert.ok(n.h < 0.4 * g.lift, `${speed} lines a second: hopped ${n.h}`);
    });
  }
});

test('lines changing every few frames: hops run into each other without a jump', () => {
  // A hop moves about 7 pt a frame at its fastest; one kicked again mid-air must not move more.
  run((t) => 9.1 * t, 2, 0.3, (n, was) => assert.ok(Math.abs(n.y - was.y) < 9, `moved ${n.y - was.y}`));
});

test('reduce motion: on its line, no hop', () => {
  const s = step(rest(0, g, COUNT), 0.7, DT, g, COUNT, true);
  assert.equal(s.h, 0);
  assert.equal(s.y, g.C + 0.3 * g.P + 0.3 * g.push + g.nudge);
});
