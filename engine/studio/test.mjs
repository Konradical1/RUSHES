// The Studio's own logic: which out/ files are a run's, the knobs diff the handoff shows, the cost estimate, the knobs check, run discovery.
//   node studio/test.mjs
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { matchOutputs, diffKnobs, estimate, sameShape, findRuns } from './server.mjs';

// A run's files only: not the run whose id starts the same, not another genre, and the report is never the plan or the timeline.
const files = ['studio-r1-abc-roast-chain.plan.json', 'studio-r1-abc-roast-chain.json', 'studio-r1-abc-roast-chain.mp4', 'studio-r1-abc-roast-chain.timeline.json',
  'studio-r1-abcd-roast-chain.mp4', 'studio-r1-abc-nature-plain.mp4', 'other.json'];
assert.deepEqual(matchOutputs(files, 'studio-r1-abc-roast-'), { mp4: 'studio-r1-abc-roast-chain.mp4', report: 'studio-r1-abc-roast-chain.json', plan: 'studio-r1-abc-roast-chain.plan.json', timeline: 'studio-r1-abc-roast-chain.timeline.json' });
assert.deepEqual(matchOutputs(['studio-r1-abc-roast-chain.plan.json'], 'studio-r1-abc-roast-'), { mp4: null, report: null, plan: 'studio-r1-abc-roast-chain.plan.json', timeline: null });

// Nested keys by path, arrays whole, a genre added or removed shows every key.
const before = { roast: { outline: 'a', voice: { fish: { id: 'x', speed: 1.2 } }, beats: { thin: [3, 4] } }, gone: { bed: 'b' } };
const after = { roast: { outline: 'a', voice: { fish: { id: 'y', speed: 1.2 } }, beats: { thin: [3, 5] } }, added: { bed: 'c' } };
assert.deepEqual(diffKnobs(before, after), [
  { genre: 'roast', key: 'voice.fish.id', before: 'x', after: 'y' },
  { genre: 'roast', key: 'beats.thin', before: [3, 4], after: [3, 5] },
  { genre: 'gone', key: 'bed', before: 'b', after: undefined },
  { genre: 'added', key: 'bed', before: undefined, after: 'c' },
]);
assert.deepEqual(diffKnobs(after, structuredClone(after)), []);

// The average of past makes, else 12 cents a make.
assert.deepEqual(estimate([], 3), { each: 0.12, total: 0.36, from: 0 });
assert.deepEqual(estimate([0.05, 0.07], 2), { each: 0.06, total: 0.12, from: 2 });

// The page may change values, never keys or kinds.
const k = { outline: 'x', voice: { speed: 1, fish: { id: 'a' } }, beats: { thin: [3, 4] }, look: { gap: 0.1 } };
assert.ok(sameShape(k, { outline: 'y', voice: { speed: 1.1, fish: { id: 'b' } }, beats: { thin: [2, 9] }, look: { gap: 0 } }));
for (const bad of [{ ...k, voice: { speed: '1', fish: { id: 'a' } } }, { ...k, extra: 1 }, { ...k, beats: { thin: [3] } }, { outline: 'x' }, null])
  assert.ok(!sameShape(k, bad), JSON.stringify(bad));

// Every whole run.json under runs/<genre>/<roll>/<run>/, and nothing else.
const root = await mkdtemp(path.join(os.tmpdir(), 'studio-test-'));
await mkdir(path.join(root, 'roast', 'r1', 'a1'), { recursive: true });
await mkdir(path.join(root, 'roast', 'r1', 'broken'), { recursive: true });
await writeFile(path.join(root, 'roast', 'r1', 'a1', 'run.json'), JSON.stringify({ id: 'a1', status: 'done' }));
await writeFile(path.join(root, 'roast', 'r1', 'broken', 'run.json'), '{"id": ');
assert.deepEqual(await findRuns(root), [{ id: 'a1', status: 'done' }]);
assert.deepEqual(await findRuns(path.join(root, 'missing')), []);
await rm(root, { recursive: true });

console.log('studio ok');
