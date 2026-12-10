import assert from 'node:assert/strict';
import { test } from 'node:test';

import { countAt, entryBits, fitLong, phase, PX, timeAt } from './frames.ts';

test('an entry goes 1280 px on its long side, never bigger than it was', () => {
  assert.deepEqual(fitLong(4032, 3024), { width: PX, height: 960 });
  assert.deepEqual(fitLong(1080, 1920), { width: 720, height: PX });
  assert.equal(fitLong(1280, 720), null);
  assert.equal(fitLong(640, 480), null);
});

test('the frame picker stands on a moment inside the clip', () => {
  assert.equal(timeAt(0.5, 10), 5);
  assert.equal(timeAt(-0.2, 10), 0);
  assert.equal(timeAt(1.4, 10), 10);
  assert.equal(timeAt(0.5, 0), 0); // a clip of unknown length: its first frame
});

test('the shots you have in: a refused photo is not one', () => {
  assert.equal(entryBits([null, null, null]), 0);
  assert.equal(entryBits([{ status: 'scored' }, null, { status: 'scoring' }]), 5);
  assert.equal(entryBits([{ status: 'refused' }, { status: 'scored' }, null]), 2);
});

test('a card shows the photo on its way first, then the server entry', () => {
  const scored = { status: 'scored', hidden: false };
  assert.equal(phase(null, null), 'empty');
  assert.equal(phase(scored, null), 'scored');
  assert.equal(phase(scored, { state: 'sending' }), 'sending'); // a swap shows the new one at once
  assert.equal(phase(null, { state: 'failed' }), 'failed');
  assert.equal(phase({ status: 'scoring', hidden: false }, null), 'judging');
  assert.equal(phase({ status: 'scoring', hidden: false, stalled: true }, null), 'stuck'); // the phone gave up on the judge
  assert.equal(phase({ status: 'refused', hidden: false }, null), 'refused');
  assert.equal(phase({ status: 'scored', hidden: true }, null), 'hidden');
});

test('the score counts up to the number and stops there', () => {
  assert.equal(countAt(0, 264, 0), 0);
  assert.equal(countAt(0, 264, 1), 264);
  assert.equal(countAt(0, 264, 2), 264);
  assert.ok(countAt(0, 264, 0.5) > 132); // fast at first
  assert.equal(countAt(300, 280, 1), 280); // votes can take it down too
});
