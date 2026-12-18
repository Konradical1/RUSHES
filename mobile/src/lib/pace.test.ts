// node --test src/lib/  (a fake clock in 250 ms ticks, the making screen's own tick)
import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Job } from '../data/types.ts';
import {
  advance, ALMOST_MS, CATCH_UP, DWELL, EXPECT_MAX, EXPECT_MIN, EXPECT_MS, expect, FINISH_MS, FLASH_MIN, HANDOFF_MS, keepOpen, leftOut, note, SERVER,
  slow, SLOW_QUEUE_MS, start, stepOf, STEPS, target, words, type Pace, type Scene,
} from './pace.ts';

const TICK = 250;
const ORDER: Scene[] = [...STEPS, 'ready'];
/** Each server scene's share of a run that takes as long as expected. */
const share = (expectMs: number) => (expectMs - ALMOST_MS) / SERVER.length;
const fresh: Job = { id: 'j', kind: 'daily', status: 'uploading', stage: null, sent: 0, total: 5, skipped: { cloud: 0, big: 0 }, error: null, reelId: null };
type Script = [at: number, patch: Partial<Job>][];

/** Five uploads 1.2 s apart, queued 2 s, then running from 8 s. */
const SENDING: Script = [
  ...[1, 2, 3, 4, 5].map((sent): Script[number] => [sent * 1200, { sent }]),
  [6000, { status: 'queued' }],
  [8000, { status: 'running', stage: 'ingest' }],
];
/** The server's part as it reports today: ingest throughout, the other stages in a burst at the end, then upload. */
const server = (doneAt: number): Script => [
  ...['describe', 'story', 'voice', 'cut', 'render'].map((stage, i): Script[number] => [doneAt - 5000 + i * 400, { stage }]),
  [doneAt - 3000, { stage: 'upload' }],
  [doneAt, { status: 'done' }],
];

/** Plays a script against the pacing, tick by tick, with REAL_STAGE as `real`. Every change of scene is kept, with when it happened. */
function play(script: Script, until: number, expectMs: number, job = fresh, real = false) {
  let pace: Pace = start(job, 0, expectMs, real).pace;
  const shown = [{ scene: pace.scene, at: 0 }];
  const ticks: { t: number; pace: Pace; job: Job }[] = [];
  for (let t = 0; t <= until; t += TICK) {
    for (const [at, patch] of script) if (at <= t && at > t - TICK) job = { ...job, ...patch };
    pace = advance(pace, job, t, expectMs, real);
    if (pace.scene !== shown.at(-1)!.scene) shown.push({ scene: pace.scene, at: t });
    ticks.push({ t, pace, job });
  }
  // Never backward, never a step skipped (failed may come from anywhere).
  for (let i = 1; i < shown.length; i++) {
    if (shown[i].scene !== 'failed') assert.equal(ORDER.indexOf(shown[i].scene), ORDER.indexOf(shown[i - 1].scene) + 1, `${shown[i - 1].scene} -> ${shown[i].scene}`);
  }
  const from = (s: Scene) => shown.find((x) => x.scene === s)?.at;
  const lasted = (s: Scene) => {
    const i = shown.findIndex((x) => x.scene === s);
    return i < 0 || i === shown.length - 1 ? undefined : shown[i + 1].at - shown[i].at;
  };
  const sceneAt = (t: number) => ticks.find((x) => x.t === t)!.pace.scene;
  return { shown, ticks, from, lasted, sceneAt };
}

test('a run as long as the estimate: every scene in order, the five server scenes for about equal time', () => {
  const expectMs = 40_000;
  const done = 8000 + expectMs;
  const run = play([...SENDING, ...server(done)], done + 5000, expectMs);
  assert.deepEqual(run.shown.map((x) => x.scene), ORDER);
  // Listening is counted from when the server started (before that it was waiting its turn).
  const times = SERVER.map((s) => (s === 'listening' ? run.from('looking')! - 8000 : run.lasted(s)!));
  assert.ok(Math.max(...times) - Math.min(...times) <= TICK, `server scenes: ${times}`); // even, to the tick
  assert.equal(run.from('almost'), done - 3000); // the upload stage
  assert.equal(run.from('ready'), done);
});

test('done while still on sending: every scene left flashes by, then ready within about five seconds', () => {
  const doneAt = 2000;
  const run = play([[500, { sent: 5 }], [1000, { status: 'queued' }], [1500, { status: 'running' }], [doneAt, { status: 'done' }]], 12_000, 40_000);
  assert.equal(run.sceneAt(doneAt - TICK), 'sending');
  assert.deepEqual(run.shown.map((x) => x.scene), ORDER);
  for (const s of STEPS.slice(1)) assert.ok(run.lasted(s)! >= FLASH_MIN, `${s} ${run.lasted(s)}`);
  assert.ok(run.from('ready')! - doneAt <= 6000 + DWELL, `ready ${run.from('ready')! - doneAt} ms after done`);
});

test('done while on listening (an instant reel): every scene still shows, ready within about five seconds', () => {
  const doneAt = 10_000;
  const run = play([...SENDING, [doneAt, { status: 'done' }]], 20_000, 40_000);
  assert.equal(run.sceneAt(doneAt - TICK), 'listening');
  assert.deepEqual(run.shown.map((x) => x.scene), ORDER);
  for (const s of STEPS.slice(2)) assert.ok(run.lasted(s)! >= FLASH_MIN, `${s} ${run.lasted(s)}`);
  assert.ok(run.from('ready')! - doneAt <= 6000 + DWELL, `ready ${run.from('ready')! - doneAt} ms after done`);
});

test('a slow run (2.5 times the estimate) holds on cutting: no almost before upload, no ready before done', () => {
  const expectMs = 40_000;
  const done = 8000 + expectMs * 2.5;
  const run = play([...SENDING, ...server(done)], done + 5000, expectMs);
  assert.ok(Math.abs(run.from('cutting')! - (8000 + 4 * share(expectMs))) <= TICK, `cutting at ${run.from('cutting')}`);
  for (const { t, pace } of run.ticks) {
    if (t < done - 3000) assert.notEqual(pace.scene, 'almost', `almost at ${t}`);
    if (t < done) assert.notEqual(pace.scene, 'ready', `ready at ${t}`);
  }
  assert.equal(run.sceneAt(done - 3000 - TICK), 'cutting');
  assert.equal(run.from('ready'), done);
});

test('a long wait in the queue holds on listening, waiting its turn, and does not start the estimate', () => {
  const expectMs = 40_000;
  const runAt = 6000 + 5 * 60_000;
  const run = play([...SENDING.slice(0, 6), [runAt, { status: 'running', stage: 'ingest' }]], runAt + 10_000, expectMs);
  for (const { t, pace, job } of run.ticks.filter((x) => x.t >= 6000 && x.t < runAt)) {
    assert.equal(pace.scene, 'listening', `at ${t}`);
    assert.equal(pace.runAt, null);
    assert.equal(words(pace.scene, job), 'waiting its turn.');
  }
  // The clock starts with the run: listening still has its full share.
  const looking = run.from('looking')! - runAt;
  assert.ok(looking >= share(expectMs) && looking < share(expectMs) + TICK, `looking ${looking} ms into the run`);
  assert.equal(words('listening', { ...fresh, status: 'running' }), 'listening to what was said.');
});

test('the hand-off: a fast upload still shows sending for its full dwell once the hand-off is over', () => {
  assert.equal(start(fresh, 0, 40_000).pace.since, HANDOFF_MS);
  const done = 1200 + 40_000;
  const run = play([[500, { sent: 5 }], [800, { status: 'queued' }], [1200, { status: 'running', stage: 'ingest' }], ...server(done)], done + 5000, 40_000);
  assert.equal(run.from('listening'), Math.ceil((HANDOFF_MS + DWELL) / TICK) * TICK); // the first tick after it
  // The run began while sending was still up: listening is not the one cut short. The five share what was left.
  const times = SERVER.map((s) => run.lasted(s)!);
  assert.ok(Math.max(...times) - Math.min(...times) <= 2 * TICK, `server scenes: ${times}`);
  assert.ok(run.from('ready')! - done < TICK, 'ready on the first tick after done');
  // Opened part-way, nothing waits for a hand-off that is not played.
  assert.equal(start({ ...fresh, sent: 2 }, 0, 40_000).pace.since, 0);
});

test('done at any moment: every step shows, none before the truth, ready within about five seconds', () => {
  const expectMs = 40_000;
  for (let doneAt = 13_000; doneAt <= 70_000; doneAt += 1000) {
    const run = play([...SENDING, ...server(doneAt)], doneAt + 10_000, expectMs);
    assert.deepEqual(run.shown.map((x) => x.scene), ORDER, `done at ${doneAt}`);
    assert.ok(run.from('almost')! >= doneAt - 3000, `almost before the upload stage, done at ${doneAt}`);
    assert.ok(run.from('ready')! >= doneAt, `ready before done at ${doneAt}`);
    // Each flash waits for the next tick, so a step can run up to a tick long.
    assert.ok(run.from('ready')! - doneAt <= FINISH_MS + 4 * TICK, `ready ${run.from('ready')! - doneAt} ms after done at ${doneAt}`);
    for (const s of STEPS) assert.ok(run.lasted(s)! >= FLASH_MIN, `${s} for ${run.lasted(s)} ms, done at ${doneAt}`);
  }
});

test('a reported stage further on pulls the display forward one scene at a time, faster than the dwell', () => {
  const run = play([...SENDING, [9000, { stage: 'voice' }]], 20_000, 120_000);
  assert.deepEqual(run.shown.map((x) => x.scene), ['sending', 'listening', 'looking', 'writing', 'recording']);
  assert.equal(run.lasted('looking'), CATCH_UP); // two ahead: the short dwell
  assert.equal(run.lasted('writing'), DWELL); // one ahead: the normal one
  assert.ok(run.from('recording')! < 8000 + (120_000 / 5) * 3, 'ahead of time alone');
});

/** A worker that sets each stage as it starts, with a slow script: story takes 60 s of a 113 s run. */
const LIVE: Script = [
  [20_000, { stage: 'describe' }], [30_000, { stage: 'story' }], [90_000, { stage: 'voice' }], [100_000, { stage: 'cut' }],
  [110_000, { stage: 'render' }], [118_000, { stage: 'upload' }], [121_000, { status: 'done' }],
];

test('REAL_STAGE: a live stage is what shows, so a slow script holds on writing; false walks on to cutting', () => {
  const real = play([...SENDING, ...LIVE], 130_000, 40_000, fresh, true);
  const timed = play([...SENDING, ...LIVE], 130_000, 40_000);
  for (const run of [real, timed]) assert.deepEqual(run.shown.map((x) => x.scene), ORDER);
  assert.equal(real.sceneAt(89_000), 'writing');
  assert.equal(timed.sceneAt(89_000), 'cutting');
  assert.ok(real.from('recording')! >= 90_000 && real.from('cutting')! >= 100_000, 'no step before the server is on it');
  assert.ok(real.from('almost')! >= 118_000 && real.from('ready')! >= 121_000);
  // The target itself: a live stage says it alone; ingest (all an older worker says) leaves it to the estimate.
  const running = (stage: string) => ({ ...fresh, status: 'running', stage, sent: 5 }) as const;
  assert.equal(target(running('story'), 0, 0, 100_000, 40_000, true), 'writing');
  assert.equal(target(running('story'), 0, 0, 100_000, 40_000), 'cutting');
  for (const stage of ['ingest', 'upload', 'download', 'later']) {
    assert.equal(target(running(stage), 0, 0, 20_000, 40_000, true), target(running(stage), 0, 0, 20_000, 40_000), stage);
  }
});

test('REAL_STAGE: an older worker (ingest throughout, the rest in a burst at the end) shows the same steps, ready at most half a second later', () => {
  // Its burst cannot be told from a live describe, so a fast run can wait a tick or two longer for each of the last steps.
  for (const ms of [5000, 16_000, 20_000, 40_000, 100_000, 250_000]) {
    for (const expectMs of [30_000, 40_000, 120_000]) {
      const script = [...SENDING, ...server(8000 + ms)];
      const real = play(script, 8000 + ms + 8000, expectMs, fresh, true).shown;
      const timed = play(script, 8000 + ms + 8000, expectMs).shown;
      const at = `${ms} ms run, ${expectMs} expected`;
      assert.deepEqual(real.map((x) => x.scene), timed.map((x) => x.scene), at);
      real.forEach((x, i) => assert.ok(x.at >= timed[i].at && x.at - timed[i].at <= 500, `${at}: ${x.scene}`));
    }
  }
});

test('a screen opening part-way begins at the target, not fresh; only a make that has sent nothing is fresh', () => {
  const running = { ...fresh, status: 'running', stage: 'story', sent: 5 } as const;
  assert.deepEqual(start(running, 1000, 40_000), { pace: { scene: 'writing', since: 1000, runAt: 1000, from: 1000, flash: null }, fresh: false });
  assert.equal(start({ ...running, stage: 'ingest' }, 0, 40_000).pace.scene, 'listening');
  assert.deepEqual(start({ ...fresh, sent: 2 }, 0, 40_000).pace.scene, 'sending');
  assert.equal(start({ ...fresh, sent: 2 }, 0, 40_000).fresh, false);
  assert.equal(start(fresh, 0, 40_000).fresh, true);
  assert.equal(start({ ...fresh, status: 'queued', sent: 5 }, 0, 40_000).pace.scene, 'listening');
  assert.equal(start({ ...fresh, status: 'done', sent: 5 }, 0, 40_000).pace.scene, 'ready');
});

test('failed and canceled go straight to failed, from anywhere, and stay there', () => {
  for (const status of ['failed', 'canceled'] as const) {
    const run = play([...SENDING, [20_000, { status, error: status === 'failed' ? 'this reel could not be made. try again.' : null }]], 30_000, 40_000);
    assert.equal(run.sceneAt(20_000 - TICK), 'looking');
    assert.equal(run.sceneAt(20_000), 'failed');
    assert.equal(run.shown.at(-1)!.scene, 'failed');
    assert.equal(stepOf('failed'), 7);
  }
  assert.equal(words('failed', { ...fresh, status: 'failed', error: 'Too many clips for one reel.' }), 'Too many clips for one reel.');
  assert.equal(words('failed', { ...fresh, status: 'canceled' }), "this reel couldn't be made.");
});

test("a reel waiting longer than it should stops being called quick: 3 min queued, or running past the longest estimate", () => {
  const queued = { ...fresh, status: 'queued' as const, position: 0 };
  assert.equal(slow(queued, 0, null, SLOW_QUEUE_MS - 1), false);
  assert.equal(slow(queued, 0, null, SLOW_QUEUE_MS), true);
  assert.equal(slow(queued, null, null, 1e9), false); // not seen queued yet
  assert.equal(slow({ ...fresh, status: 'running' }, null, 0, EXPECT_MAX - 1), false);
  assert.equal(slow({ ...fresh, status: 'running' }, null, 0, EXPECT_MAX), true);
  assert.equal(slow({ ...fresh, status: 'uploading' }, 0, 0, 1e9), false); // the phone's part says its own
  assert.equal(note('listening', queued, true), 'taking longer than usual.');
  assert.equal(note('sending', { ...fresh, total: 0 }, true), 'long videos take a while. keep RUSHES open.');
});

test('the scene never goes backward when the truth seems to', () => {
  const p: Pace = { scene: 'writing', since: 0, runAt: 0, from: 0, flash: null };
  assert.equal(advance(p, { ...fresh, status: 'running', stage: 'ingest' }, 1000, 40_000), p); // the same object: nothing changed
  assert.equal(advance(p, { ...fresh, status: 'queued' }, 60_000, 40_000).scene, 'writing');
});

test('words and notes', () => {
  assert.equal(words('sending', { ...fresh, sent: 3, total: 5 }), 'sending 3 of 5.');
  // Before create_job there are no items yet: the phone is still getting them ready, and an export stops with the app.
  assert.equal(words('sending', { ...fresh, total: 0 }), 'getting your clips ready.');
  assert.equal(words('sending', { ...fresh, total: 0, ready: { done: 3, of: 20 } }), '3 of 20 clips ready.'); // so a long export never looks stuck
  assert.equal(note('sending', { ...fresh, total: 0 }), 'long videos take a while. keep RUSHES open.');
  assert.equal(words('cutting', fresh), 'putting it together.');
  assert.equal(words('ready', fresh), 'your reel is ready.');
  assert.equal(note('sending', fresh), 'you can leave. your clips keep sending.');
  // Android sends in the app's own process: keep it open until the reel is queued.
  assert.equal(note('sending', fresh, false, true), 'keep RUSHES open. your clips are sending.');
  assert.equal(note('sending', { ...fresh, status: 'queued' }, false, true), 'won\'t take long. you can leave the app.');
  assert.equal(keepOpen(fresh), false);
  assert.equal(keepOpen({ ...fresh, total: 0 }), true);
  assert.equal(keepOpen(fresh, true), true);
  assert.equal(keepOpen({ ...fresh, status: 'queued' }, true), false);
  assert.equal(note('sending', { ...fresh, status: 'queued' }), 'won\'t take long. you can leave the app.');
  // The line only counts reels ahead; next (0) or not known yet (null) says nothing extra.
  assert.equal(note('listening', { ...fresh, status: 'queued', position: 0 }), 'won\'t take long. you can leave the app.');
  assert.equal(note('listening', { ...fresh, status: 'queued', position: null }), 'won\'t take long. you can leave the app.');
  assert.equal(note('listening', { ...fresh, status: 'queued', position: 1 }), '1 reel ahead of yours. you can leave the app.');
  assert.equal(note('listening', { ...fresh, status: 'queued', position: 2 }), '2 reels ahead of yours. you can leave the app.');
  assert.equal(leftOut(fresh), '');
  assert.equal(leftOut(null), '');
  assert.equal(leftOut({ ...fresh, skipped: { cloud: 0, big: 1 } }), '1 left out: 1 didn\'t fit.');
  assert.equal(leftOut({ ...fresh, skipped: { cloud: 2, big: 1, failed: 1 } }), "4 left out: 2 didn't download from iCloud, 1 didn't fit, 1 couldn't be read.");
  assert.equal(note('ready', { ...fresh, status: 'done' }), '');
  assert.deepEqual(ORDER.map(stepOf), [1, 2, 3, 4, 5, 6, 7, 7]);
});

test('expect: the median of the last five runs, within bounds; a dev job says its own', () => {
  assert.equal(expect([]), EXPECT_MS);
  assert.equal(expect([60_000]), 60_000);
  assert.equal(expect([1, 2, 3, 90_000, 100_000, 80_000]), 80_000); // only the last five: 2, 3, 80k, 90k, 100k
  assert.equal(expect([50_000, 70_000]), 60_000);
  assert.equal(expect([1000]), EXPECT_MIN);
  assert.equal(expect([3_600_000]), EXPECT_MAX);
  assert.equal(expect([60_000], { ...fresh, expectMs: 40_000 }), 40_000);
});

test('note: a reel made on the phone says to keep RUSHES open all the way through, never that you can leave', () => {
  const local: Job = { ...fresh, total: 0, local: true };
  for (const job of [local, { ...local, status: 'running', stage: 'story' } as Job]) {
    const line = note('writing', job);
    assert.match(line, /Keep RUSHES open/);
    assert.doesNotMatch(line, /leave\./);
  }
  assert.equal(note('ready', { ...local, status: 'done' }), '');
});
