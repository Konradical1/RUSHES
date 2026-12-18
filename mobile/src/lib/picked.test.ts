// node --test src/lib/
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { keep, KEEP_DAYS, keyOf, screenName, takenAt, takenFromName, type Kept } from './picked.ts';

const NOW = new Date(2026, 11, 17, 15, 0, 0).getTime();
const DAY = 86_400_000;

test('takenFromName: the dates Android cameras, Pixels, messengers and screenshots put in names', () => {
  assert.equal(takenFromName('IMG_20261217_101112.jpg', NOW), new Date(2026, 11, 17, 10, 11, 12).getTime());
  assert.equal(takenFromName('VID_20261216_235959.mp4', NOW), new Date(2026, 11, 16, 23, 59, 59).getTime());
  assert.equal(takenFromName('20261217_101112.jpg', NOW), new Date(2026, 11, 17, 10, 11, 12).getTime()); // Samsung
  assert.equal(takenFromName('PXL_20261217_101112345.MP.jpg', NOW), Date.UTC(2026, 11, 17, 10, 11, 12)); // Pixel: UTC
  assert.equal(takenFromName('Screenshot_2026-12-17-10-11-12-123_com.app.jpg', NOW), new Date(2026, 11, 17, 10, 11, 12).getTime());
  assert.equal(takenFromName('Screenshot_20261217-101112.png', NOW), new Date(2026, 11, 17, 10, 11, 12).getTime());
  assert.equal(takenFromName('IMG-20261217-WA0001.jpg', NOW), new Date(2026, 11, 17, 12, 0, 0).getTime()); // a date alone: noon
});

test('takenFromName: no date, a date that is not one, or one in the future', () => {
  assert.equal(takenFromName('photo.jpg', NOW), null);
  assert.equal(takenFromName(null, NOW), null);
  assert.equal(takenFromName('IMG_20260231_101112.jpg', NOW), null); // 31 February
  assert.equal(takenFromName('IMG_20271217_101112.jpg', NOW), null);
  assert.equal(takenFromName('1734202612170.jpg', NOW), null); // inside a longer number
});

test('takenAt: the file\'s own date first, then its name\'s, then the pick', () => {
  const own = new Date(2026, 11, 10, 9, 0, 0).getTime();
  assert.equal(takenAt(own, 'IMG_20261217_101112.jpg', NOW), own);
  assert.equal(takenAt(null, 'IMG_20261217_101112.jpg', NOW), new Date(2026, 11, 17, 10, 11, 12).getTime());
  assert.equal(takenAt(NOW + 3 * DAY, 'photo.jpg', NOW), NOW); // a camera clock set wrong
  assert.equal(takenAt(undefined, 'download.jpeg', NOW), NOW);
});

test('screenName: screenshots and screen recordings by their names', () => {
  for (const n of ['Screenshot_20261217-101112.png', 'Screenshot 2026-12-17 at 10.11.12.png', 'Screen_Recording_20261217-101112_Chrome.mp4', 'screen-20261217-101112.mp4', 'Screenrecorder-2026-12-17.mp4']) {
    assert.ok(screenName(n), n);
  }
  for (const n of ['IMG_20261217_101112.jpg', 'PXL_20261217.jpg', 'screenplay.jpg', null]) assert.ok(!screenName(n), String(n));
});

const kept = (id: string, key: string | null, at: number, roll = true): Kept => ({
  item: { id, uri: id, kind: 'photo', at, duration: null }, key, kept: at, roll,
});

test('keep: a second pick of the same photo is the first one, and its new copy is spare', () => {
  const first = kept('file:///picks/a.jpg', keyOf('IMG_1.jpg', 2048), NOW - DAY, false);
  const again = kept('file:///picks/b.jpg', keyOf('IMG_1.jpg', 2048), NOW);
  const other = kept('file:///picks/c.jpg', keyOf('IMG_2.jpg', 2048), NOW);
  const got = keep([first], [again, other], NOW);
  assert.deepEqual(got.items.map((i) => i.id), ['file:///picks/a.jpg', 'file:///picks/c.jpg']);
  assert.deepEqual(got.spare.map((k) => k.item.id), ['file:///picks/b.jpg']);
  assert.deepEqual(got.mine.map((k) => [k.item.id, k.kept, k.roll]), [['file:///picks/a.jpg', NOW, true], ['file:///picks/c.jpg', NOW, true]]);
});

test('keep: the same id again deletes nothing; no key matches only by id', () => {
  const a = kept('content://media/1', null, NOW - DAY);
  const got = keep([a], [kept('content://media/1', null, NOW), kept('file:///picks/d.jpg', null, NOW)], NOW);
  assert.equal(got.spare.length, 0);
  assert.equal(got.mine.length, 2);
});

test('keep: what was kept more than KEEP_DAYS ago goes, to be deleted', () => {
  const old = kept('file:///picks/old.jpg', 'x|1', NOW - (KEEP_DAYS + 1) * DAY);
  const recent = kept('file:///picks/new.jpg', 'y|1', NOW - DAY);
  const got = keep([old, recent], [], NOW);
  assert.deepEqual(got.mine.map((k) => k.item.id), ['file:///picks/new.jpg']);
  assert.deepEqual(got.spare.map((k) => k.item.id), ['file:///picks/old.jpg']);
});
