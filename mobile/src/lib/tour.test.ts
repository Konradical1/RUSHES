import assert from 'node:assert/strict';
import { test } from 'node:test';

import { cardAt, hole, STEPS, tabHole, tabRects } from './tour.ts';

const W = 390, H = 844; // an iPhone 17e

test('the steps: one count, a way on from each, and the last one ends on Home', () => {
  assert.equal(new Set(STEPS.map((s) => s.id)).size, STEPS.length);
  for (const s of STEPS) {
    assert.ok(s.title && s.line && s.button, s.id);
    assert.ok(!(s.spot && s.tab != null), `${s.id} lights one thing`);
    if (s.goal) assert.ok(s.spot || s.tab != null, `${s.id} has something to tap`);
  }
  assert.equal(STEPS[0].route, '/');
  assert.equal(STEPS.at(-1)!.route, '/');
});

test('the tab bar worked out: Board is where the simulator shows it', () => {
  const board = tabRects(W, H, 34, true)[2];
  assert.ok(Math.abs(board.x + board.w / 2 - 235.6) < 1); // measured: Board's middle
  const lit = tabHole(board);
  assert.ok(lit.y >= 760 && lit.y + lit.h <= 822); // inside the capsule
  const old = tabRects(W, H, 34, false);
  assert.deepEqual(old.map((r) => r.w), [97.5, 97.5, 97.5, 97.5]);
  assert.equal(old[0].y + old[0].h, H - 34);
});

test('the hole: padded, capped, on the screen, corners that fit', () => {
  assert.deepEqual(hole({ x: 20, y: 700, w: 220, h: 56 }, { pad: 6 }, W, H), { x: 14, y: 694, w: 232, h: 68, r: 34 });
  const deck = hole({ x: 0, y: 110, w: 390, h: 400 }, { radius: 24 }, W, H);
  assert.deepEqual([deck.x, deck.w, deck.r], [8, 374, 24]); // the deck runs off both sides: the hole does not
  assert.equal(hole({ x: 0, y: 150, w: 390, h: 2000 }, { maxH: 0.4 }, W, H).h, 0.4 * H);
  assert.equal(hole({ x: 100, y: 100, w: 20, h: 20 }, { radius: 24 }, W, H).r, 10);
});

test('the card: across the hole from the middle, never off the screen', () => {
  const top = 47, bottom = H - 34, card = 200;
  assert.deepEqual(cardAt(null, card, top, bottom), { y: (top + bottom - card) / 2, side: 'middle' });
  assert.deepEqual(cardAt({ x: 14, y: 694, w: 232, h: 68 }, card, top, bottom), { y: 694 - 16 - card, side: 'above' });
  assert.deepEqual(cardAt({ x: 8, y: 110, w: 374, h: 300 }, card, top, bottom), { y: 426, side: 'below' });
  // A hole that fills the upper half and more: the card stays above the bottom edge.
  assert.equal(cardAt({ x: 8, y: 60, w: 374, h: 330 }, 420, top, bottom).y, bottom - 8 - 420);
});
