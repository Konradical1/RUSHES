// node --test src/components/game/  (both games played on a fake 60 fps clock, on the mockup's 360 pt phone)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { cut, cutGeo, markOf, newCut, NONE, place, stepCut, type Cut, type CutGeo } from './cut.ts';
import { FALL, newRoll, pressRoll, releaseRoll, rollGeo, solid, stepRoll, type Roll, type RollGeo } from './roll.ts';

const DT = 1 / 60;

/** Runs the strip until the next unjudged mark is `ahead` pt short of the playhead. */
function upTo(s: Cut, geo: CutGeo, ahead: number) {
  const mark = () => {
    const head = s.pos + geo.head;
    for (let kk = Math.floor(head / geo.pitch) - 1; ; kk++) {
      const at = kk * geo.pitch + geo.notch[((kk % geo.slots) + geo.slots) % geo.slots];
      if (at - head >= ahead && markOf(s, kk, geo) === NONE) return at;
    }
  };
  const at = mark();
  s.pos = at - geo.head - ahead;
}

test('cut it: clean within 9 pt, close within 22, early or late past that', () => {
  const geo = cutGeo(360, 5);
  const s = newCut(geo);
  upTo(s, geo, 4);
  assert.equal(cut(s, geo, false), 'clean');
  assert.equal(s.run, 1);
  upTo(s, geo, 15);
  assert.equal(cut(s, geo, false), 'close');
  assert.equal(s.run, 1, 'close keeps the run');
  upTo(s, geo, 40);
  assert.equal(cut(s, geo, false), 'early');
  assert.equal(s.run, 0, 'a miss starts the run over');
  assert.equal(cut(s, geo, false), 'early', 'an early tap leaves the mark to be cut');
  s.pos += 40 + 30; // the same mark, now 30 pt past the playhead
  assert.equal(cut(s, geo, false), 'late');
});

test('cut it: the strip speeds up with the run and parts at a clean cut', () => {
  const geo = cutGeo(360, 3);
  assert.equal(geo.slots, 6, 'a whole number of rounds of the pictures, at least five');
  const s = newCut(geo);
  for (let i = 0; i < 5; i++) {
    upTo(s, geo, 0);
    assert.equal(cut(s, geo, false), 'clean');
  }
  for (let i = 0; i < 300; i++) stepCut(s, DT, geo, false);
  assert.ok(s.speed > geo.slow + 25, `faster with a run of 5 (${s.speed})`);
  assert.ok(s.speed <= geo.fast);
  // A fresh clean cut: the clips either side move apart, then close within 0.3 s.
  upTo(s, geo, 0);
  cut(s, geo, false);
  const before = [0, 1, 2, 3, 4, 5].map((i) => place(s, i, geo, false).x);
  stepCut(s, 0.1, geo, true); // hold: the clock runs, the strip doesn't (as under Reduce Motion before a tap)
  const parted = [0, 1, 2, 3, 4, 5].map((i) => place(s, i, geo, false));
  assert.ok(parted.some((p) => p.inner > 0), 'the cut clip parts');
  assert.ok(parted.some((p, i) => Math.abs(p.x - before[i]) > 1), 'the strip parts');
  stepCut(s, 0.25, geo, true);
  assert.ok([0, 1, 2, 3, 4, 5].every((i) => place(s, i, geo, false).inner === 0), 'and closes');
});

test('cut it: with Reduce Motion the strip waits for a first tap, which cuts nothing', () => {
  const geo = cutGeo(360, 0);
  const s = newCut(geo);
  for (let i = 0; i < 60; i++) stepCut(s, DT, geo, true);
  assert.equal(s.pos, 0);
  assert.equal(cut(s, geo, true), null);
  stepCut(s, DT, geo, true);
  assert.ok(s.pos > 0);
});

/** Plays keep rolling for `seconds`; `auto` hops each cut as a player would. Returns how many falls. */
function play(s: Roll, geo: RollGeo, seconds: number, auto: boolean) {
  let falls = 0;
  let holding = 0;
  pressRoll(s, geo);
  releaseRoll(s);
  for (let t = 0; t < seconds; t += DT) {
    const at = s.pos + geo.x;
    // On the ground with the clip under it ending within two frames: hop, and hold it 0.2 s.
    if (auto && s.ground && solid(s, geo, at) && !solid(s, geo, at + 2 * s.v * DT)) {
      pressRoll(s, geo);
      holding = 0.2;
    }
    if (holding > 0 && (holding -= DT) <= 0) releaseRoll(s);
    const was = s.state;
    stepRoll(s, geo, DT, false);
    if (s.state === FALL && was !== FALL) falls++;
  }
  return falls;
}

test('keep rolling: a player who hops every cut clears clip after clip', () => {
  const geo = rollGeo(360, 5);
  assert.equal(geo.pool, 10);
  const s = newRoll(geo);
  assert.equal(play(s, geo, 30, true), 0);
  assert.ok(s.count >= 15, `cleared ${s.count}`);
  assert.ok(s.v > geo.slow + 40 && s.v <= geo.fast, `speeds up (${s.v})`);
});

test('keep rolling: without a hop it drops through the first cut, the count resets, and it comes back', () => {
  const geo = rollGeo(390, 0);
  const s = newRoll(geo);
  assert.ok(play(s, geo, 3, false) >= 1);
  assert.equal(s.count, 0);
  // Within a second of falling it is rolling again (or falling through the next cut).
  const again = newRoll(geo);
  pressRoll(again, geo);
  releaseRoll(again);
  let fellAt = -1;
  let backAt = -1;
  for (let t = 0; t < 6 && backAt < 0; t += DT) {
    stepRoll(again, geo, DT, false);
    if (fellAt < 0 && again.state === FALL) fellAt = t;
    if (fellAt >= 0 && again.ground) backAt = t;
  }
  assert.ok(fellAt >= 0 && backAt - fellAt < 1.2, `back after ${(backAt - fellAt).toFixed(2)} s`);
});

test('keep rolling: a hop in the air just before landing is kept for the landing', () => {
  const geo = rollGeo(360, 1);
  const s = newRoll(geo);
  pressRoll(s, geo); // starts and hops
  releaseRoll(s);
  const hops = s.hops;
  while (s.vy >= 0 || s.y > 20) stepRoll(s, geo, DT, false);
  pressRoll(s, geo); // in the air, about to land
  for (let i = 0; i < 10; i++) stepRoll(s, geo, DT, false);
  assert.equal(s.hops, hops + 1);
});
