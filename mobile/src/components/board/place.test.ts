import assert from 'node:assert/strict';
import { test } from 'node:test';

import { placeIn } from './place.ts';

const at = (ratio: number) => placeIn(ratio, 400, 900, 100, 660);

test('placeIn: the whole photo is always on screen', () => {
  assert.deepEqual(at(2), { top: 280, height: 200 }); // wide: in the middle, between the bar and the words
  assert.deepEqual(at(0.7), { top: 660 - 400 / 0.7, height: 400 / 0.7 }); // too tall for that: it ends where the words start
  assert.deepEqual(at(0.5), { top: 0, height: 800 }); // taller still: from the top
  assert.deepEqual(at(0.4), { top: 0, height: 900 }); // longer than the screen: its height fits instead
});
