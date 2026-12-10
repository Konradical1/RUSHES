// node --test verdict.test.ts (supabase/tests' npm test runs it too).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { aiScore, ask, refusal, SCHEMA, shorten, SYSTEM, verdict } from './verdict.ts';

const ok = { face: false, unsafe: false, not_a_photo: false, fits: 7, creative: 6, funny: 5, craft: 8, line: 'a chair with opinions.' };

test('aiScore: the contract vector, and the ends', () => {
  assert.equal(aiScore(ok), 264);
  assert.equal(aiScore({ fits: 10, creative: 10, funny: 10, craft: 10 }), 400);
  assert.equal(aiScore({ fits: 0, creative: 0, funny: 0, craft: 0 }), 0);
});

test('verdict: parts rounded into 0..10, the line one line', () => {
  const v = verdict(JSON.stringify({ ...ok, fits: 12, creative: -1, funny: 4.6, line: '  so\nmuch   chair.  ' }));
  assert.deepEqual(v, { ...ok, fits: 10, creative: 0, funny: 5, line: 'so much chair.' });
});

test('verdict: null for anything missing or of the wrong kind', () => {
  assert.equal(verdict('not json'), null);
  assert.equal(verdict('null'), null);
  assert.equal(verdict(JSON.stringify({ ...ok, fits: '7' })), null);
  assert.equal(verdict(JSON.stringify({ ...ok, face: 'no' })), null);
  const { line: _, ...noLine } = ok;
  assert.equal(verdict(JSON.stringify(noLine)), null);
});

test('shorten: at most 90 characters, cut at a word, an emoji kept whole', () => {
  const long = 'the light here is doing all the work and honestly it deserves a raise and a small parade too';
  const s = shorten(long);
  assert.ok([...s].length <= 90);
  assert.ok(s.endsWith('…') && !s.endsWith(' …'));
  assert.ok(long.startsWith(s.slice(0, -1)));
  const emoji = shorten('🐈'.repeat(100));
  assert.equal([...emoji].length, 90);
  assert.ok(emoji.startsWith('🐈'.repeat(89)));
});

test('refusal: face first, then unsafe, then not a photo', () => {
  assert.equal(refusal(ok), null);
  assert.equal(refusal({ ...ok, face: true, unsafe: true, not_a_photo: true }), 'face');
  assert.equal(refusal({ ...ok, unsafe: true, not_a_photo: true }), 'unsafe');
  assert.equal(refusal({ ...ok, not_a_photo: true }), 'not_a_photo');
});

test('the schema asks for every field; the ask names the kind and the words', () => {
  assert.deepEqual([...SCHEMA.required].sort(), Object.keys(SCHEMA.properties).sort());
  assert.deepEqual([...SCHEMA.required].sort(), Object.keys(ok).sort());
  assert.equal(ask('where you wait', 1), 'The shot: a place, "where you wait".');
});

test('SYSTEM: unsafe still names what a 13+ app must keep off the board', () => {
  for (const w of ['nudity', 'gore', 'self-harm', 'suicide', 'drug', 'alcohol', 'tobacco', 'vaping', 'weapon', 'hate symbols']) {
    assert.ok(SYSTEM.includes(w), w);
  }
});
