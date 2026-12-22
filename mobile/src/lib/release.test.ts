import { test } from 'node:test';
import assert from 'node:assert/strict';
import { updateFor } from './release.ts';
test('minimum is inclusive, newer betas stay open, suggestions do not lock', () => {
  for (const [n, expected] of [[23,'required'],[24,'optional'],[25,null],[100,null]] as const)
    assert.equal(updateFor(`1.2.0 (${n})`, { minimum: 24, latest: 25 }), expected);
});
test('unknown builds, offline and malformed or contradictory policies fail open', () => {
  for (const policy of [undefined, {}, { minimum: 90, latest: 30 }, { minimum: '30', latest: 30 }, { minimum: -1, latest: 90 }])
    assert.equal(updateFor('1.2.0 (24)', policy), null);
  assert.equal(updateFor('? (?)', { minimum: 4, latest: 10 }), null);
});
