// node --test verdict.test.ts (supabase/tests' npm test runs it too).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { aiScore, ask, look, LOOK, LOOK_SCHEMA, refusal, SCHEMA, settle, shorten, SYSTEM, verdict } from './verdict.ts';

const ok = { face: false, unsafe: false, not_a_photo: false, fits: 7, creative: 6, funny: 5, craft: 8, line: 'a chair with opinions.' };

test('aiScore: the contract vector, and the ends', () => {
  assert.equal(aiScore(ok), 223); // 400 x 0.7 x (1/3 + 2/3 x 0.695)
  assert.equal(aiScore({ fits: 10, creative: 10, funny: 10, craft: 10 }), 400);
  assert.equal(aiScore({ fits: 0, creative: 0, funny: 0, craft: 0 }), 0);
  // Fit multiplies the rest: a lovely photo of the wrong thing gets nothing, a plain one of the right thing a third.
  assert.equal(aiScore({ fits: 0, creative: 10, funny: 10, craft: 10 }), 0);
  assert.equal(aiScore({ fits: 10, creative: 0, funny: 0, craft: 0 }), 133);
  assert.equal(aiScore({ fits: 10, creative: 0, funny: 0, craft: 4 }), 176); // on the shot, sharp and lit, no idea
  assert.equal(aiScore({ fits: 10, creative: 10, funny: 0, craft: 10 }), 373); // funny is a bonus on top
  assert.equal(aiScore({ fits: 4, creative: 6, funny: 5, craft: 6 }), 119);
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

test('refusal: unsafe first, then not a photo; a face refuses nothing', () => {
  assert.equal(refusal(ok), null);
  assert.equal(refusal({ ...ok, face: true }), null);
  assert.equal(refusal({ ...ok, face: true, unsafe: true, not_a_photo: true }), 'unsafe');
  assert.equal(refusal({ ...ok, unsafe: true, not_a_photo: true }), 'unsafe');
  assert.equal(refusal({ ...ok, not_a_photo: true }), 'not_a_photo');
});

test('the schema asks for every field; the ask names the kind and the words', () => {
  assert.deepEqual([...SCHEMA.required].sort(), Object.keys(SCHEMA.properties).sort());
  assert.deepEqual([...SCHEMA.required].sort(), [...Object.keys(ok), 'title', 'note', 'focus_x', 'focus_y'].sort());
  assert.equal(ask('where you wait', 1), 'The shot: a place, "where you wait".');
});

test('SYSTEM: unsafe still names what a 13+ app must keep off the board', () => {
  for (const w of ['nudity', 'gore', 'self-harm', 'suicide', 'drug', 'alcohol', 'tobacco', 'vaping', 'weapon', 'hate symbols']) {
    assert.ok(SYSTEM.includes(w), w);
  }
});

const seen = {
  can_see: true, fit: 'fair', chosen_subject: true, chosen_view: false, moment: false, surprising: false, feeling: true,
  sharp: true, lit: true, whole: true, tidy: false, composed: false, smile: true, laugh: false,
};

test('look: two points a yes, 5 for a smile and 10 for a laugh, the fit as 0, 4, 8 or 10', () => {
  assert.deepEqual(look(JSON.stringify(seen)), { fits: 8, creative: 4, funny: 5, craft: 6 });
  assert.equal(look(JSON.stringify({ ...seen, fit: 'exact', laugh: true }))?.funny, 10);
  assert.deepEqual(['none', 'stretch', 'fair', 'exact'].map((fit) => look(JSON.stringify({ ...seen, fit }))?.fits), [0, 4, 8, 10]);
});

test('look: nothing to see is nothing at all, whatever else was answered', () => {
  assert.deepEqual(look(JSON.stringify({ ...seen, can_see: false, fit: 'exact' })), { fits: 0, creative: 0, funny: 0, craft: 0 });
});

test('look: null for anything missing or of the wrong kind', () => {
  assert.equal(look('not json'), null);
  assert.equal(look('null'), null);
  assert.equal(look(JSON.stringify({ ...seen, fit: 'perfect' })), null);
  assert.equal(look(JSON.stringify({ ...seen, fit: 'toString' })), null);
  assert.equal(look(JSON.stringify({ ...seen, sharp: 'yes' })), null);
  const { tidy: _, ...noTidy } = seen;
  assert.equal(look(JSON.stringify(noTidy)), null);
});

test('settle: each part the average of the looks, rounded', () => {
  const a = { fits: 8, creative: 4, funny: 5, craft: 6 };
  assert.deepEqual(settle([a]), a);
  assert.deepEqual(settle([a, { fits: 4, creative: 2, funny: 0, craft: 6 }, { fits: 8, creative: 2, funny: 0, craft: 4 }]),
    { fits: 7, creative: 3, funny: 2, craft: 5 });
});

test('the checklist: every question in the words is in the schema, and nothing else', () => {
  const asked = [...LOOK.matchAll(/^- (\w+):/gm)].map((m) => m[1]);
  assert.deepEqual(asked.sort(), [...LOOK_SCHEMA.required].sort());
  assert.deepEqual(Object.keys(LOOK_SCHEMA.properties).sort(), [...LOOK_SCHEMA.required].sort());
});

test('replay notes are optional, bounded, and never mark a face or survive refusal', () => {
  const v = { ...ok, title: 'Air time', note: 'The gap shows the height.', focus_x: 75, focus_y: 60 };
  const check = (patch = {}) => verdict(JSON.stringify({ ...v, ...patch }))?.replay;
  assert.deepEqual(check(), { title: v.title, body: v.note, x: 75, y: 60 });
  for (const patch of [{ face: true }, { focus_y: -1 }, { focus_x: 150 }]) {
    assert.deepEqual(check(patch), { title: v.title, body: v.note });
  }
  for (const patch of [{ unsafe: true }, { not_a_photo: true }, { note: '' }]) assert.equal(check(patch), undefined);
});
