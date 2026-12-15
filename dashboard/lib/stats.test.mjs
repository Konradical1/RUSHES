// node --test lib/   (from dashboard/)
import test from 'node:test';
import assert from 'node:assert/strict';
import { statsOf, nyDay, rowOf } from './stats.mjs';
import { mint, valid } from './session.mjs';
import { change } from '../api/shots.js';

const now = Date.parse('2026-12-14T18:00:00Z'); // 1 pm in New York
const at = day => `${day}T15:00:00Z`;
const u = (id, email, created = '2026-12-01') => ({ id, email, created_at: at(created), last_sign_in_at: null, app_metadata: { provider: 'apple' } });
const e = (user_id, day, slot, x = {}) => ({ user_id, day, slot, swaps: 0, status: 'scored', refused: null, ai: 200, stars_sum: 8, stars_n: 2, created_at: at(day), ...x });
const v = (voter, x = {}) => ({ voter, day: '2026-12-14', stars: 4, duel: false, look_ms: 2000, created_at: at('2026-12-14'), ...x });

test('the contest day is New York\'s, and the list goes round from 2026-01-01', () => {
  assert.equal(nyDay('2026-12-10T04:59:00Z'), '2026-12-09'); // 23:59 in New York
  assert.equal(rowOf('2026-12-10', 30), 13);
});

test('the three shots: house and test accounts left out, a refused photo is not a shot, a duel is one vote', () => {
  const g = statsOf({ now,
    auth: [u('a', 'a@x.com'), u('b', 'b@x.com'), u('c', 'c@x.com', '2026-12-13'), u('t', 't@example.com'), u('h', 'h@house.dev')],
    profiles: [{ id: 'a', username: 'ann', invites: 2 }, { id: 'b', username: 'bo', invites: 0 }, { id: 'h', username: 'house', house: true, invites: 9 }],
    priv: [{ id: 'c', invited_by: 'a' }],
    shots: Array.from({ length: 30 }, (_, n) => ({ n, thing: `thing ${n}`, place: `place ${n}`, moment: `moment ${n}` })),
    entries: [e('a', '2026-12-14', 0), e('a', '2026-12-14', 1, { swaps: 1 }), e('a', '2026-12-14', 2), e('b', '2026-12-14', 0),
      e('b', '2026-12-14', 1, { status: 'refused', refused: 'face' }), e('a', '2026-12-13', 0, { ai: 100 }), e('h', '2026-12-14', 0), e('t', '2026-12-14', 0)],
    votes: [v('a'), v('b', { stars: 5, duel: true, look_ms: 4000 }), v('b', { stars: 1, duel: true, look_ms: 4000 }), v('h', { stars: 5 })],
    jobs: [{ user_id: 'a', status: 'done', usd: 0.2, created_at: at('2026-12-14'), finished_at: '2026-12-14T15:01:00Z' }, { user_id: 'a', status: 'failed', usd: 0.1, created_at: at('2026-12-12') }],
  });
  assert.equal(g.day, '2026-12-14');
  assert.equal(g.days.length, 14);
  assert.deepEqual(g.head.map(t => t.value), [3, 2, 2, 1, 2]); // users, active, shot, all three, votes
  assert.deepEqual(g.head[0].series.slice(-3), [2, 3, 3]);
  assert.deepEqual(g.left, { house: 1, tests: 1 });

  const [thing, place, moment] = g.slots;
  assert.equal(thing.word, 'thing 17'); // Dec 14 is day 347 of the list's year: row 17 of 30
  assert.deepEqual([thing.today, thing.yesterday, place.today, moment.today], [2, 1, 1, 1]);
  assert.deepEqual([thing.ai, thing.stars, thing.kept, place.kept], [167, 4, 100, 33]);
  assert.equal(place.retaken, 1);
  assert.deepEqual(place.refused, { face: 1, unsafe: 0, not_a_photo: 0 });

  assert.deepEqual(g.funnel, { active: 4, one: 3, two: 1, three: 1 });
  assert.equal(g.prompts.length, 2);
  assert.deepEqual(g.prompts[0], { day: '2026-12-14', words: ['thing 17', 'place 17', 'moment 17'], counts: [2, 1, 1], people: 2, active: 2 });
  assert.deepEqual([g.voting.weekVotes, g.voting.share, g.voting.look], [2, 67, 3]);
  assert.deepEqual(g.invites, { used: 1, top: [{ name: 'ann', n: 2 }] });

  const ann = g.people.find(p => p.name === 'ann');
  assert.deepEqual([ann.shots, ann.streak, ann.votes, ann.reels], [4, 2, 1, 2]);
  assert.equal(g.people.length, 3);
  assert.deepEqual([g.reels.total, g.reels.today, g.reels.finished, g.reels.usdTotal, g.reels.seconds], [2, 1, 50, 0.3, 60]);
});

test('no rows at all still gives a page of zeros', () => {
  const g = statsOf({ now });
  assert.deepEqual(g.head.map(t => t.value), [0, 0, 0, 0, 0]);
  assert.equal(g.slots[0].word, null);
  assert.deepEqual(g.prompts, []);
});

test('the session cookie: good, tampered, expired, no secret', () => {
  const s = mint('secret', now);
  assert.equal(valid(`x=1; s=${s}`, 'secret', now), true);
  assert.equal(valid(`s=${s}`, 'other', now), false);
  assert.equal(valid(`s=${s.replace(/^\d/, '9')}`, 'secret', now), false);
  assert.equal(valid(`s=${s}`, 'secret', now + 31 * 864e5), false);
  assert.equal(valid(`s=${s}`, '', now), false);
  assert.equal(valid(undefined, 'secret', now), false);
});

test('saving a day\'s shots: today is locked, words are tidied, only changed words are written (and lose their rule)', () => {
  const rows = Array.from({ length: 30 }, (_, n) => ({ n, thing: `thing ${n}`, place: `place ${n}`, moment: `moment ${n}` }));
  assert.equal(change(rows, { n: 17, thing: 'a', place: 'b', moment: 'c' }, now)[0], 409); // 2026-12-14 is row 17
  assert.deepEqual(change(rows, { n: 18, thing: '  a  red   door ', place: 'place 18', moment: 'moment 18' }, now), [200, { thing: 'a red door', thing_rule: null }]);
  assert.deepEqual(change(rows, { n: 18, thing: 'thing 18', place: 'place 18', moment: 'moment 18' }, now), [200, {}]);
  assert.equal(change(rows, { n: 18, thing: '', place: 'b', moment: 'c' }, now)[0], 400);
  assert.equal(change(rows, { n: 18, thing: 'x'.repeat(41), place: 'b', moment: 'c' }, now)[0], 400);
  assert.equal(change(rows, { n: '18', thing: 'a', place: 'b', moment: 'c' }, now)[0], 400);
  assert.equal(change(rows, { n: 99, thing: 'a', place: 'b', moment: 'c' }, now)[0], 404);
  assert.equal(change(rows, undefined, now)[0], 400);
});
