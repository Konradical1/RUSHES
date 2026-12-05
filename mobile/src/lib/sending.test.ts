// node --test src/lib/
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { entry, handed, phoneReport, presetsFor, quickFirst, rejected } from './sending.ts';

const MB = 1024 * 1024;
const clip = { ext: 'MOV', seconds: 42.04, w: 3840, h: 2160, bytes: 310 * MB };
const fetched = (bytes: number, ext = 'mov', preset: string | null = 'AVAssetExportPresetHEVC1920x1080') =>
  ({ uri: 'file:///cache/x.mov', ext, bytes, w: 1080, h: 1920, seconds: 42, ms: 3456.7, preset });

test('presetsFor: 1080p HEVC for ordinary clips, smaller steps for long ones, always a fallback', () => {
  assert.equal(presetsFor(8, 120)[0], 'AVAssetExportPresetHEVC1920x1080');
  assert.equal(presetsFor(120, 120)[0], 'AVAssetExportPresetHEVC1920x1080');
  assert.equal(presetsFor(121, 120)[0], 'AVAssetExportPreset1280x720');
  assert.equal(presetsFor(400, 120)[0], 'AVAssetExportPreset960x540');
  assert.equal(presetsFor(3600, 120)[0], 'AVAssetExportPresetMediumQuality');
  for (const s of [0, 30, 200, 300, 1000]) assert.ok(presetsFor(s, 45).length >= 2, `${s} s has a fallback`);
});

test('presetsFor: LONG_CLIP_S sends a clip over 45 s at 720p; 120 is the old threshold', () => {
  assert.equal(presetsFor(45, 45)[0], 'AVAssetExportPresetHEVC1920x1080');
  assert.equal(presetsFor(46, 45)[0], 'AVAssetExportPreset1280x720');
  assert.equal(presetsFor(112, 45)[0], 'AVAssetExportPreset1280x720');
  assert.equal(presetsFor(112, 120)[0], 'AVAssetExportPresetHEVC1920x1080');
  assert.deepEqual(presetsFor(200, 45), presetsFor(200, 120)); // past 120 s nothing changes
});

test('quickFirst: photos, then clips shortest first, the long transcode last; equals keep their order', () => {
  const at = (kind: 'photo' | 'video', duration: number | null, name: string) => ({ kind, duration, name });
  const roll = [at('video', 112, 'long'), at('photo', null, 'p1'), at('video', 3, 'short'), at('video', 21, 'mid'), at('photo', null, 'p2'), at('video', null, 'unknown')];
  assert.deepEqual(quickFirst(roll).map((i) => i.name), ['p1', 'p2', 'unknown', 'short', 'mid', 'long']);
  assert.equal(roll[0].name, 'long'); // a copy: the roll itself keeps its order
});

test('entry: what Photos says of the original; a gone item is failed', () => {
  const e = entry('video', clip);
  assert.deepEqual(
    { ext: e.ext, seconds: e.seconds, w: e.w, h: e.h, bytes_in: e.bytes_in, export: e.export, upload_ms: e.upload_ms },
    { ext: 'mov', seconds: 42, w: 3840, h: 2160, bytes_in: 310 * MB, export: null, upload_ms: null },
  );
  assert.equal(entry('photo', { ...clip, ext: 'heic', seconds: 0 }).seconds, null);
  const gone = entry('photo', null);
  assert.equal(gone.outcome, 'failed');
  assert.equal(gone.why, 'gone');
});

test('handed: a 310 MB 4K clip exported small is sent; one ended at the limit is cut; formats and size are held to', () => {
  const e = entry('video', clip);
  const ok = handed(e, fetched(40 * MB), 150 * MB);
  assert.equal(ok.outcome, 'sent');
  assert.equal(ok.why, null);
  assert.deepEqual(ok.export, { preset: 'AVAssetExportPresetHEVC1920x1080', bytes_out: 40 * MB, ms: 3457 });
  assert.equal(handed(e, fetched(149.9 * MB), 150 * MB).why, 'cut');
  const photo = entry('photo', { ...clip, ext: 'dng', seconds: 0 });
  assert.equal(handed(photo, fetched(70 * MB, 'dng', null), 150 * MB).outcome, 'format');
  assert.equal(handed(photo, fetched(9 * MB, 'HEIC', null), 150 * MB).outcome, 'sent');
  assert.equal(handed(photo, fetched(9 * MB, 'jpeg', null), 8 * MB).outcome, 'big');
});

test('rejected: offline and too slow are cloud, everything else failed, with the code kept short', () => {
  const e = entry('video', clip);
  for (const code of ['cloud', 'slow', 'download:-1009']) assert.equal(rejected(e, code).outcome, 'cloud', code);
  for (const code of ['export:-11847:-12915', 'preset', 'photos:3164', 'canceled']) assert.equal(rejected(e, code).outcome, 'failed', code);
  assert.equal(rejected(e, 'export:-11847').why, 'export:-11847');
  assert.equal(rejected(e, undefined).why, 'error');
  assert.equal(rejected(e, 'x'.repeat(99)).why!.length, 40);
});

test('phoneReport: the contract shape, short preset names, small enough for job_phone_report', () => {
  const sent = { ...handed(entry('video', clip), fetched(40 * MB), 150 * MB), upload_ms: 812 };
  const r = phoneReport('1.0.0 (7)', 12345.6, null, [sent, rejected(entry('video', clip), 'slow'), entry('photo', null)]);
  assert.equal(r.v, 1);
  assert.equal(r.app, '1.0.0 (7)');
  assert.equal(r.total_ms, 12346);
  assert.equal(r.error, null);
  assert.deepEqual(r.items.map((i) => i.outcome), ['sent', 'cloud', 'failed']);
  assert.equal(r.items[0].export!.preset, 'HEVC1920x1080');
  assert.equal(r.items[0].upload_ms, 812);
  assert.deepEqual(Object.keys(r.items[0]).sort(), ['bytes_in', 'export', 'ext', 'h', 'kind', 'outcome', 'seconds', 'upload_ms', 'w', 'why']);
  assert.equal(phoneReport('a', 1, 'x'.repeat(999), []).error!.length, 300);
  // A week of iCloud-only items still fits in 32 kB.
  const week = Array.from({ length: 400 }, () => ({ ...handed(entry('video', clip), fetched(149.9 * MB), 150 * MB), upload_ms: 123456 }));
  assert.ok(JSON.stringify(phoneReport('1.0.0 (7)', 1e6, 'x'.repeat(999), week)).length < 32_000);
});
