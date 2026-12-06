// node --test src/lib/
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { clientKey, dayPlan, entry, fromInbox, handed, phoneReport, planned, presetsFor, quickFirst, refused, rejected, repick, why } from './sending.ts';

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

test('presetsFor: with LONG_CLIP_KBPS a long clip asks for the module\'s own HEVC encode first, the presets after it', () => {
  assert.deepEqual(presetsFor(45, 45, 2500), presetsFor(45, 45)); // a short clip: the presets, as before
  assert.deepEqual(presetsFor(112, 45, 2500), ['RushesHEVC1280x720@2500', ...presetsFor(112, 45)]);
  assert.deepEqual(presetsFor(3600, 45, 4000, '1920x1080'), ['RushesHEVC1920x1080@4000', ...presetsFor(3600, 45)]);
  assert.deepEqual(presetsFor(112, 45, 0), presetsFor(112, 45)); // 0: the presets as before
});

test('quickFirst: photos, then clips shortest first, the long transcode last; equals keep their order', () => {
  const at = (kind: 'photo' | 'video', duration: number | null, name: string) => ({ kind, duration, name });
  const roll = [at('video', 112, 'long'), at('photo', null, 'p1'), at('video', 3, 'short'), at('video', 21, 'mid'), at('photo', null, 'p2'), at('video', null, 'unknown')];
  assert.deepEqual(quickFirst(roll).map((i) => i.name), ['p1', 'p2', 'unknown', 'short', 'mid', 'long']);
  assert.equal(roll[0].name, 'long'); // a copy: the roll itself keeps its order
});

test('planned: open_job declares every item at its ceiling, numbered in the order taken as create_job numbers them', () => {
  const t = Date.UTC(2026, 11, 5, 10);
  const roll = [
    { id: 'b', kind: 'photo' as const, at: t + 2000 },
    { id: 'a', kind: 'video' as const, at: t },
    { id: 'c', kind: 'video' as const, at: t + 1000 },
  ];
  const p = planned(roll, 150 * MB);
  assert.deepEqual(p.items, [
    { n: 1, ext: 'mov', kind: 'video', taken_at: '2026-12-05T10:00:00.000Z', bytes: 150 * MB },
    { n: 2, ext: 'mov', kind: 'video', taken_at: '2026-12-05T10:00:01.000Z', bytes: 150 * MB },
    { n: 3, ext: 'jpg', kind: 'photo', taken_at: '2026-12-05T10:00:02.000Z', bytes: 150 * MB },
  ]);
  assert.deepEqual([p.n.get('a'), p.n.get('c'), p.n.get('b')], [1, 2, 3]);
  assert.equal(roll[0].id, 'b'); // the roll itself is left as it was
});

test('refused: a no from the server sends the make the old way; a call that did not get through is tried again', () => {
  for (const e of [new Error('not_found'), new Error('too_big'), { message: 'Could not find the function public.open_job', code: 'PGRST202' }, { message: 'user_limit', code: 'P0001' }]) {
    assert.ok(refused(e), JSON.stringify(e));
  }
  for (const e of [new Error('Failed to send a request to the Edge Function'), { message: 'TypeError: Network request failed', code: '' }, null, 'x']) {
    assert.ok(!refused(e), JSON.stringify(e));
  }
  assert.equal(why(new Error('not_found')), 'not_found');
  assert.equal(why({ message: 'Could not find the function', code: 'PGRST202' }), 'PGRST202');
  assert.equal(why(new Error('Network request failed')), 'error');
});

test('repick: a changed pick drops what left it and starts only what is new; the same pick changes nothing', () => {
  const item = (id: string) => ({ id });
  assert.deepEqual(repick(['a', 'b', 'c'], [item('a'), item('c'), item('d')]), { gone: ['b'], todo: [item('d')] });
  assert.deepEqual(repick(new Map([['a', 1]]).keys(), [item('a')]), { gone: [], todo: [] });
  assert.deepEqual(repick([], [item('x'), item('y')]), { gone: [], todo: [item('x'), item('y')] });
  assert.deepEqual(repick(['a'], []), { gone: ['a'], todo: [] }); // nothing picked: all of it goes
});

test('clientKey: 32 lowercase hex the inbox takes, the same for the same asset, another once Photos changed it', () => {
  const a = { id: 'A1B2C3D4-0000-4000-8000-000000000001/L0/001', mod: 1_700_000_000_000 };
  assert.match(clientKey(a), /^[0-9a-f]{32}$/);
  assert.equal(clientKey(a), clientKey({ ...a }));
  assert.notEqual(clientKey({ ...a, mod: a.mod + 1 }), clientKey(a));
  assert.notEqual(clientKey({ ...a, id: a.id.replace('001/', '002/') }), clientKey(a));
  assert.ok(!clientKey(a).includes('a1b2c3d4')); // the roll id itself does not go
  assert.equal(new Set(Array.from({ length: 500 }, (_, i) => clientKey({ id: `x${i}`, mod: null }))).size, 500);
});

test('dayPlan: sends today\'s picked photos and short clips once; drops what left the roll or changed; keeps what only left the pick', () => {
  const since = Date.UTC(2026, 11, 5, 8);
  const it = (id: string, kind: 'photo' | 'video', at: number, more: { duration?: number | null; mod?: number; screen?: boolean } = {}) =>
    ({ id, kind, at: since + at, duration: kind === 'video' ? 10_000 : null, mod: 1, ...more });
  const photo = it('p', 'photo', 1000);
  const short = it('s', 'video', 2000, { duration: 45_000 });
  const long = it('l', 'video', 3000, { duration: 45_001 });
  const shot = it('x', 'photo', 4000, { screen: true });
  const unknown = it('u', 'video', 5000, { duration: null });
  const yesterday = it('y', 'photo', -1000);
  const roll = [yesterday, photo, short, long, shot, unknown];
  assert.deepEqual(dayPlan({}, roll, roll, since, 45).send.map((i) => i.id), ['p', 's']);

  const row = (i: typeof photo, state: 'signed' | 'sent' | 'no', id: string | null = `row-${i.id}`) => ({ key: clientKey(i), id, state });
  // Sent or refused: not again. A link handed out but not known to be used: again (the server gives the same row).
  assert.deepEqual(dayPlan({ p: row(photo, 'sent'), s: row(short, 'no', null) }, roll, roll, since, 45).send, []);
  assert.deepEqual(dayPlan({ p: row(photo, 'signed') }, roll, roll, since, 45).send.map((i) => i.id), ['p', 's']);

  // Taken out of the roll (× in the review sheet, or deleted from Photos): dropped. Edited: dropped and sent anew.
  const edited = { ...photo, mod: 2 };
  const plan = dayPlan({ p: row(photo, 'sent'), s: row(short, 'sent'), gone: { key: 'k', id: 'row-gone', state: 'sent' } }, [edited, short], [edited, short], since, 45);
  assert.deepEqual(plan.drop.sort(), ['gone', 'p']);
  assert.deepEqual(plan.send.map((i) => i.id), ['p']);
  // Only out of the pick (a busier day spread it out): stays, so it is there if it comes back.
  assert.deepEqual(dayPlan({ s: row(short, 'sent') }, roll, [photo], since, 45), { drop: [], send: [photo] });
});

test('fromInbox: a make takes an item from the inbox only once it went, and only as it is now', () => {
  const i = { id: 'c1', mod: 5 };
  const sent = { c1: { key: clientKey(i), id: 'row-1', state: 'sent' as const } };
  assert.equal(fromInbox(sent, i), 'row-1');
  assert.equal(fromInbox(sent, { ...i, mod: 6 }), null); // edited since
  assert.equal(fromInbox({ c1: { ...sent.c1, state: 'signed' } }, i), null); // not known to be up
  assert.equal(fromInbox({ c1: { ...sent.c1, state: 'no', id: null } }, i), null);
  assert.equal(fromInbox(undefined, i), null); // no ledger read yet: the tap sends it as before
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
  // Whether Photos downloaded it from iCloud: as the module says, null from a build that does not say.
  assert.equal(ok.cloud, null);
  assert.equal(handed(e, { ...fetched(40 * MB), cloud: true }, 150 * MB).cloud, true);
  assert.equal(handed(e, { ...fetched(40 * MB), cloud: false }, 150 * MB).cloud, false);
  assert.equal(entry('video', clip).cloud, null);
  assert.equal(handed(e, fetched(149.9 * MB), 150 * MB).why, 'cut');
  // The module's own encode gave way to a preset: the report says why; a build that does not say, or null, adds nothing.
  assert.deepEqual(handed(e, { ...fetched(40 * MB, 'mov', 'AVAssetExportPreset1280x720'), fallback: 'encode:composition' }, 150 * MB).export,
    { preset: 'AVAssetExportPreset1280x720', bytes_out: 40 * MB, ms: 3457, fallback: 'encode:composition' });
  assert.deepEqual(handed(e, { ...fetched(40 * MB), fallback: null }, 150 * MB).export, ok.export);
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
  assert.deepEqual(Object.keys(r.items[0]).sort(), ['bytes_in', 'cloud', 'export', 'ext', 'h', 'kind', 'outcome', 'seconds', 'upload_ms', 'w', 'why']);
  assert.equal(phoneReport('a', 1, 'x'.repeat(999), []).error!.length, 300);
  assert.deepEqual(Object.keys(phoneReport('a', 1, null, [])).sort(), ['app', 'error', 'items', 'total_ms', 'v']);
  const fell = phoneReport('a', 1, null, [], { piped: false, fallback: 'open:PGRST202' });
  assert.deepEqual([fell.piped, fell.fallback], [false, 'open:PGRST202']);
  const timed = phoneReport('a', 90_000, null, [], { created_ms: 412, first_upload_ms: 1730, away: { count: 2, ms: 15_000 } });
  assert.deepEqual([timed.created_ms, timed.first_upload_ms, timed.away], [412, 1730, { count: 2, ms: 15_000 }]);
  // A week of iCloud-only items still fits in 32 kB.
  const week = Array.from({ length: 400 }, () => ({ ...handed(entry('video', clip), fetched(149.9 * MB), 150 * MB), upload_ms: 123456 }));
  assert.ok(JSON.stringify(phoneReport('1.0.0 (7)', 1e6, 'x'.repeat(999), week)).length < 32_000);
});
