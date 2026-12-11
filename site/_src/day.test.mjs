import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toNine, hms } from '../js/day.mjs';
test('New York 9 PM', () => {
  assert.equal(toNine(new Date('2026-12-10T14:00:00Z')), 43200);  // 09:00 EST
  assert.equal(toNine(new Date('2026-12-11T02:30:00Z')), null);   // 21:30 EST
  assert.equal(toNine(new Date('2026-12-11T05:00:00Z')), 75600);  // 00:00 EST
  assert.equal(toNine(new Date('2026-07-01T00:59:59Z')), 1);      // 20:59:59 EDT
  assert.equal(hms(25768), '07:09:28');
});
