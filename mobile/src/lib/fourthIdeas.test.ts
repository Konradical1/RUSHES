import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prompts, shuffleIdeas } from './fourthIdeas.ts';

test('Fourth Shot prompts are distinct and meet the server length limits', () => {
  const all = Object.values(prompts).flat();
  assert.equal(new Set(all).size, all.length);
  for (const card of all) assert.ok(card.trim().length >= 3 && card.length <= 100);
});

test('each category cycles through its entire set without a repeat at the boundary', () => {
  for (const bank of Object.values(prompts)) {
    const original = [...bank];
    const first = shuffleIdeas(bank, undefined, () => .6);
    const second = shuffleIdeas(bank, first[0], () => .6);
    assert.notEqual(first[0], second[0]);
    assert.deepEqual(new Set(second), new Set(bank));
    assert.deepEqual(bank, original);
    assert.notDeepEqual(first, original);
  }
});
