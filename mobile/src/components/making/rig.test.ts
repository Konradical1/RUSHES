// node --test src/components/making/  (the making stage's choreography: no NaN, no seams, no jumps)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HANDOFF_MS } from '../../lib/pace.ts';
import * as R from './rig.ts';

const flat = (p: any) => [...Object.values(p.dot), ...Object.values(p.wink)] as number[];
const ANGLES = new Set([5, 11]); // dot.r, wink.r: the same angle mod 360
const diff = (v: number, w: number, i: number) => ANGLES.has(i) ? Math.abs(((v - w) % 360 + 540) % 360 - 180) : Math.abs(v - w);
const near = (a: any, b: any, eps: number, what: string) => {
  const x = flat(a), y = flat(b);
  x.forEach((v, i) => assert.ok(diff(v, y[i], i) < eps, `${what}: field ${i} ${v} vs ${y[i]}`));
};
// A fake measured script: words 8 units per letter.
const script = () => {
  const L = [['ok','so','it','starts','with','pancakes'],['then','a','bus','train'],['nobody','knows','why']];
  return R.buildWriting(L.map((ws, l) => { let x = 22; const words = ws.map((w) => { const b: [number, number] = [x, x + 8 * w.length]; x = b[1] + 3.5; return b; }); return { base: 92 + [19,69,119][l] + 17, words, stop: words[words.length-1][1] + 6 }; }), [1, 3]);
};
const pages = () => [script(), script()];

test('every pose is finite, for 1 to 5 clips, through every variation', () => {
  const wr = pages();
  for (const clips of [1, 2, 3, 4, 5]) for (const act of ['handoff','sending','listening','looking','writing','recording','cutting','almost','ready','failed'] as const)
    for (let t = 0; t < 3 * R.VAR + 2; t += 0.013) {
      const x = { T: t, last: t > 3 ? 2.5 : R.LONG_AGO, idle: 0, wr, clips };
      flat(R.poseOf(act, t, x)).forEach((v) => assert.ok(Number.isFinite(v), `${act} ${clips} at ${t}`));
      assert.ok(Number.isFinite(R.keyOf(act, x)));
    }
});

test('each loop is seamless at its wrap', () => {
  const wr = pages();
  const loops: [string, number, number][] = [['listening', 4, 5], ['recording', 4, 5], ['almost', 2.8, 5], ['ready', 4, 5], ['writing', 2 * wr[0].loop, 5]];
  for (const clips of [1, 2, 3, 4, 5]) loops.push(['looking', 6, clips], ['cutting', Math.max(0.25 + (clips - 1) * 0.95 + 1.1 + 0.85, 2.6), clips]);
  for (const [act, loop, clips] of loops) {
    const x = { T: 0, last: R.LONG_AGO, idle: 0, wr, clips };
    near(R.poseOf(act as R.Act, loop - 1e-4, x), R.poseOf(act as R.Act, 0, x), 0.6, `${act}/${clips}`);
  }
});

test('a change of variation hops from the last one without a jump', () => {
  const x = { T: 0, last: R.LONG_AGO, idle: 0, wr: pages(), clips: 5 };
  for (const act of ['listening', 'looking', 'recording', 'cutting', 'almost'] as const)
    for (let b = R.VAR; b <= 3 * R.VAR; b += R.VAR) near(R.poseOf(act, b - 1e-4, x), R.poseOf(act, b + 1e-4, x), 0.6, `${act} at ${b}`);
  // and between two script pages
  const w = pages();
  near(R.poseOf('writing', w[0].loop - 1e-4, x), R.poseOf('writing', w[0].loop + 1e-4, x), 0.6, 'page to page');
  assert.deepEqual(R.pageAt(w[0].loop + 0.5, w), { i: 1, t: 0.5 });
});

test('a hop starts on the old pose and lands on the new one', () => {
  const x = { T: 1, last: R.LONG_AGO, idle: 0, wr: pages(), clips: 5 };
  const F = R.poseOf('listening', 1.3, x), G = R.poseOf('recording', 0, x);
  const a = R.blend(F, G, 0), b = R.blend(F, G, 1);
  near(a, F, 1e-6, 'start'); near({ dot: { ...b.dot, play: 0 }, wink: b.wink }, { dot: { ...G.dot, play: 0 }, wink: G.wink }, 1e-6, 'end');
  for (let p = 0; p <= 1; p += 0.01) flat(R.blend(F, G, p)).forEach((v) => assert.ok(Number.isFinite(v)));
});

test('sending: a beat ends where the idle starts, the idle never jumps', () => {
  const before = R.poseOf('sending', 0, { T: 5 + R.SP - 1e-4, last: 5, idle: 0, wr: null, clips: 5 });
  const after = R.poseOf('sending', 0, { T: 5 + R.SP + 1e-4, last: 5, idle: 0, wr: null, clips: 5 });
  near(before, after, 0.05, 'beat to idle');
  // a card leaving takes the dot out of whatever breath it was in, without a jump (first card, and one after a beat)
  for (const prev of [R.LONG_AGO, 5]) for (const p of [0.3, 0.9, 1.2, 1.7, 2.9]) {
    const T0 = prev === R.LONG_AGO ? p : 5 + R.SP + p;
    const idling = R.poseOf('sending', 0, { T: T0, last: prev, idle: 0, wr: null, clips: 5 });
    const off = R.poseOf('sending', 0, { T: T0 + 1e-4, last: T0, idle: R.idleAt(T0, prev), wr: null, clips: 5 });
    near(idling, off, 0.05, `idle ${p} to beat`);
  }
  // a card on its way out: gone off the top; back under the stack after, fading in; a resting top card fully there; below the window hidden
  assert.equal(R.sendCard(0, 5.9, 5, 4).o, 0);
  assert.equal(R.sendCard(0, 9, 5, 0).o, 1);
  assert.ok(R.sendCard(0, 6.2, 5, 0).o < 1);
  assert.equal(R.sendCard(1, 9, R.NOT_YET, 3).o, 1);
  assert.equal(R.sendCard(7, 9, R.NOT_YET, -2).o, 0);
  assert.ok(Math.abs(R.sentShift(100, 50, 3) - 3) < 1e-9);
  // round and round: after the top card goes it is the bottom one (on a stack of five or fewer), the rest move up one
  assert.equal(R.stackLevel(0, 0, 5), 4);
  assert.equal(R.stackLevel(0, 1, 5), 0);
  assert.equal(R.stackLevel(1, 1, 5), 4);
  assert.equal(R.stackLevel(0, 1, 8), -3);
  assert.ok(R.SEND_EVERY > R.SP);
});

test('the script: words in time order, the strike between bus and train, three stops, loop after the slide', () => {
  const w = script();
  assert.equal(w.words.length, 13);
  w.words.forEach((t, i) => i && assert.ok(t > w.words[i - 1]));
  assert.ok(w.strikeAt > w.words[8] && w.strikeAt < w.words[9]);
  assert.equal(w.stops.length, 3);
  assert.ok(w.loop > w.slide[1] && w.loop < 8);
  w.K.forEach((k, i) => i && assert.ok(k.t >= w.K[i - 1].t, `key ${i} not after ${i - 1}`));
});

test('the hand-off lasts as long as the pacing holds sending back for it', () => {
  assert.equal(R.HANDOFF_PLAY * 1000, HANDOFF_MS);
});
