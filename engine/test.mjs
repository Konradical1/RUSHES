// node test.mjs  — fails loudly if the edit maths or the plan safety net breaks. No network, no ffmpeg.
import assert from 'node:assert/strict';
import { repair, brief, fallbackPlan, lint, hourOf } from './lib/ai.mjs';
import os from 'node:os';
import path from 'node:path';
import { timeline, share, frameCount } from './lib/render.mjs';
import { pool } from './lib/ff.mjs';
import { textPng } from './lib/text.mjs';
import { styles } from './lib/styles.mjs';
import { labelPlaces } from './lib/ingest.mjs';

const desc = (over = {}) => ({ kind: 'photo', summary: 's', details: ['d'], people: 'none', setting: 'x', action: 'still', mood: 'm', visible_text: '', comedy: '', interest: 3, best_start: 0, sensitive: false, sensitive_why: '', ...over });
const items = [
  { id: 'c01', kind: 'photo', dur: 0, file: 'a.jpg', taken: '2026-11-25T09:10', epoch: 1, origin: 'camera', desc: desc() },
  { id: 'c02', kind: 'video', dur: 2.0, file: 'b.mov', taken: '2026-11-25T12:00', epoch: 2, origin: 'camera', hasAudio: true, desc: desc({ kind: 'video', best_start: 1 }) },
  { id: 'c03', kind: 'video', dur: 20, file: 'c.mov', taken: '2026-11-25T19:40', epoch: 3, origin: 'camera', hasAudio: true, desc: desc({ kind: 'video', interest: 5 }) },
  { id: 'c04', kind: 'photo', dur: 0, file: 'd.png', taken: null, epoch: 4, origin: 'screenshot', desc: desc({ sensitive: true }) },
];
const usable = items.filter(i => !i.desc.sensitive);

// repair: sensitive and unknown items never reach the renderer; numbers are clamped; emoji stripped
const raw = {
  premise: 'p', sub: 'nope', title: 'The  Title \u{1F600}', end_card: '',
  beats: [
    { say: 'One two three.', text: '', hold: 0, shots: [{ item: 'c01', start: 5 }, { item: 'c04', start: 0 }, { item: 'zzz', start: 0 }] },
    { say: 'Four five.', text: '', hold: 99, shots: [{ item: 'c03', start: 500 }] },
    { say: 'gone', text: '', hold: 2, shots: [{ item: 'c04', start: 0 }] },
  ],
};
const fixed = repair(raw, usable, { subs: ['specimen', 'pack'] });
assert.equal(fixed.beats.length, 2, 'beat with only a sensitive item is dropped');
assert.deepEqual(fixed.beats[0].shots, [{ item: 'c01', start: 0 }]);
assert.equal(fixed.beats[1].shots[0].start, 19, 'video start clamped inside the clip');
assert.equal(fixed.title, 'The Title');
assert.equal(fixed.sub, 'specimen', 'unknown variant falls back to the first');
assert.equal(fixed.beats[0].hold, 2, 'a missing hold becomes 2 s');
assert.equal(fixed.beats[1].hold, 6);

// repair: word budget drops a middle beat, keeps opening, turn and close
const wordy = { premise: '', sub: 'pack', title: '', end_card: '', beats: ['open', 'mid one', 'mid two', 'turn', 'close'].map(say => ({ say: `${say} ${'w '.repeat(10)}`, text: '', hold: 2, shots: [{ item: 'c01', start: 0 }] })) };
const cutDown = repair(wordy, usable, { maxWords: 45 });
assert.deepEqual(cutDown.beats.map(b => b.say.split(' ')[0]), ['open', 'mid', 'turn', 'close']);

// timeline, narrated: shots are back to back, narration starts inside its beat, short clips never start below 0
const look = styles.nature.look;
const vo = [{ file: 'v0.wav', dur: 4, rate: 24000, age: 0.93 }, { file: 'v1.wav', dur: 3, rate: 24000, age: 0.93 }];
const planN = { title: 'T', end_card: '', beats: [{ say: 'a', text: 'lab', hold: 2, shots: [{ item: 'c01', start: 0 }, { item: 'c02', start: 1.5 }] }, { say: 'b', text: '', hold: 2, shots: [{ item: 'c03', start: 4 }] }] };
const tn = timeline(planN, items, vo, look, null);
tn.shots.reduce((end, s) => { assert.ok(Math.abs(s.t0 - end) < 1e-6, 'no gaps between shots'); return s.t0 + s.dur; }, 0);
assert.ok(Math.abs(tn.shots.at(-1).t0 + tn.shots.at(-1).dur - tn.total) < 1e-3);
assert.ok(tn.vos[0].t0 >= look.lead && tn.vos[0].t0 + tn.vos[0].dur <= tn.shots[1].t0 + tn.shots[1].dur);
assert.ok(tn.shots[1].start >= 0, 'a 2 s clip asked for more than 2 s still starts at or after 0');
assert.ok(tn.texts.some(x => x.role === 'hook'), 'the first beat is the hook and its text is drawn as one');

// timeline, music-driven: every cut lands on a beat (0.5 s at 120 bpm) and no shot is shorter than 1.2 s
const planF = { title: 't', end_card: 'done', beats: [1.4, 2.6, 0.2].map(hold => ({ say: '', text: 'c', hold, shots: [{ item: 'c03', start: 0 }] })) };
const tf = timeline(planF, items, [], styles.recap.look, { bpm: 120 });
assert.deepEqual(tf.shots.map(s => +s.dur.toFixed(2)), [1.5, 2.5, 1.5 + 1.6]);
assert.ok(tf.texts.find(x => x.role === 'end').t1 <= tf.total + 1e-6);

// timeline: a clip too short for an equal share of its beat gives the rest to the other shot, instead of being stretched
assert.deepEqual(share(6, [2, Infinity]), [2, 4]);
assert.deepEqual(share(6, [1.5, 1.5]), [3, 3], 'when every clip is short they all stretch equally');
assert.deepEqual(tn.shots.slice(0, 2).map(s => +s.dur.toFixed(3)), [+(tn.shots[2].t0 - 2).toFixed(3), 2], 'the 2 s clip gets 2 s, the photo takes the rest');
// timeline: the last shot is held for the end card, so it must start early enough to have footage for the hold
const endOn = timeline({ title: '', end_card: 'done', beats: [{ say: '', text: '', hold: 2, shots: [{ item: 'c03', start: 19 }] }] }, items, [], styles.recap.look, null).shots[0];
assert.ok(endOn.start + endOn.dur <= 20 + 1e-6, 'the end-card hold does not run past the end of a 20 s clip');

// render: ten 1.75 s shots are exactly 17.5 s of frames (each shot used to be rounded up, so cuts drifted late)
assert.equal(Array.from({ length: 10 }, (_, k) => frameCount(k * 1.75, 1.75)).reduce((a, b) => a + b), 525);

// text: one word wider than the frame is shrunk until it fits, never cut off at the edges
const wide = await textPng(path.join(os.tmpdir(), 'rushes-test-text.png'), 'w'.repeat(40), styles.recap.look.caption);
assert.ok(wide.w <= 1080, 'a very long word still fits inside the frame');

// brief: thin rolls get a shorter target; only safe fields are sent; variants the roll cannot support are not offered
const thin = brief(usable.slice(0, 2), styles.nature);
assert.match(thin.text, new RegExp(`about ${styles.nature.target.thin} seconds`));
assert.doesNotMatch(thin.text, /a\.jpg|"file"|gps/);
assert.doesNotMatch(thin.text, /"The Pack"|"The Ritual"/, 'no group shots and no three items from one day');
assert.doesNotMatch(brief(usable, styles.nature, { sub: 'traces' }).text, /"The Specimen"/, 'a forced variant is the only one offered');

// repair: a clip start that misses every listed moment moves to the nearest real one
const clip = { id: 'v1', kind: 'video', dur: 20, file: 'e.mov', taken: '2026-11-25T19:40', epoch: 5, origin: 'camera', desc: desc({ kind: 'video', interest: 5, moments: [{ t0: 2, t1: 5, what: 'a' }, { t0: 12, t1: 14, what: 'b' }] }) };
const snapTo = start => repair({ premise: '', sub: 'x', title: '', end_card: '', beats: [{ say: 'x', text: '', hold: 2, shots: [{ item: 'v1', start }] }] }, [clip]).beats[0].shots[0].start;
assert.deepEqual([snapTo(9), snapTo(3)], [11.5, 3]);

// repair, caption styles: lowercase, one shot, time to read, and the best clip plays for up to 4 s
const quick = repair({ premise: '', sub: 'x', title: '', end_card: '', beats: [
  { say: 'ignored', text: 'Four Words Right Here', hold: 1, shots: [{ item: 'c01', start: 0 }, { item: 'c02', start: 0 }] },
  { say: '', text: 'go', hold: 1, shots: [{ item: 'v1', start: 12 }] },
] }, [...usable, clip], { silent: true, target: 20, tail: 2 });
assert.deepEqual(quick.beats.map(b => [b.say, b.text, b.hold, b.shots.length]), [['', 'four words right here', 2, 1], ['', 'go', 4, 1]]);

// lint: a day or time must be the real one of the picture it plays over; dead lines, looks and long captions are caught
assert.deepEqual(lint({ title: 'the table', end_card: 'table held', beats: [{ say: '', text: 'at 8 pm you sat down', hold: 2, shots: [{ item: 'c03', start: 0 }] }] }, usable, { silent: true }), []);
const found = lint({ title: '', end_card: 'no regrets', beats: [
  { say: '', text: 'monday was just coffee and nothing else at all', hold: 2, shots: [{ item: 'c01', start: 0 }] },
  { say: '', text: 'at 8 am curly hair day', hold: 2, shots: [{ item: 'c03', start: 0 }] },
] }, usable, { silent: true, captionMax: 6 }).join('\n');
for (const want of [/the hook: says "monday"/, /caption is 9 words/, /the payoff: says "8 am"/, /how someone looks/, /dead line/]) assert.match(found, want);
assert.match(lint({ title: '', end_card: '', beats: [{ say: 'w '.repeat(30).trim(), text: '', hold: 2, shots: [{ item: 'c01', start: 0 }] }] }, usable, { words: 20 }).join('\n'), /^the hook: the line is 30 words.*\n.*budget is 20/);

// repair: nothing with a link or a handle is shown or spoken, and no line can be longer than its cap
const wild = repair({ premise: '', sub: 'x', title: 'follow @someone', end_card: 'see https://x.y', beats: [{ say: 'w '.repeat(500), text: '', hold: 2, shots: [{ item: 'c01', start: 0 }] }] }, usable);
assert.deepEqual([wild.title, wild.end_card, wild.beats[0].say.split(' ').length], ['', '', 17]);

// repair, caption styles: a reel a little too long gives time back from generous holds before it loses a beat
const five = repair({ premise: '', sub: 'x', title: '', end_card: '', beats: [2.5, 2, 2, 3, 4].map((hold, i) => ({ say: '', text: 'ok', hold, shots: [{ item: i === 4 ? 'v1' : 'c01', start: 0 }] })) }, [...usable, clip], { silent: true, target: 13, tail: 2 });
assert.equal(five.beats.length, 5);
assert.ok(five.beats.reduce((s, b) => s + b.hold, 2) <= 13 * 1.15 + 1e-9);

// lint: short day names with a time are stamps, a wrong one is caught, dead lines match whole phrases only, casting rules are checked
const cap1 = text => ({ title: '', end_card: '', beats: [{ say: '', text, hold: 2, shots: [{ item: 'c03', start: 0 }] }] });
assert.deepEqual(lint(cap1('wednesday at 8 pm you did this'), usable, { silent: true }), []);
assert.match(lint(cap1('friday you did this'), usable, { silent: true }).join(), /says "friday"/);
assert.match(lint(cap1('19:40 you did this'), usable, { silent: true }).join(), /never with a colon/);
const caps3 = texts => ({ title: '', end_card: '', beats: texts.map(text => ({ who: '', sfx: [], say: '', text, hold: 2, shots: [{ item: 'c03', start: 0 }] })) });
assert.match(lint(caps3(['you ran', 'you sat', '', '']), usable, { silent: true, captions: 'some' }).join(), /more than one caption starts with "you"/);
assert.match(lint(caps3(['a', 'b', 'c', '']), usable, { silent: true, captions: 'some' }).join(), /3 of 4 beats have a caption/);
assert.match(lint(caps3(['wait for it', '']), usable, { silent: true, captions: 'some' }).join(), /stock bait/);
assert.match(lint(caps3(['', 'x']), usable, { silent: true, captions: 'some' }).join(), /the hook has no text/);
assert.deepEqual(['2026-11-25T01:15', '2026-11-25T07:50', '2026-11-25T12:10', '2026-11-25T23:50'].map(hourOf), ['1 am', '8 am', 'noon', 'midnight']);
assert.equal(repair({ premise: '', sub: 'x', title: '', end_card: 'x', beats: [{ say: 'a', text: 'label', hold: 2, shots: [{ item: 'c01', start: 0 }] }] }, usable, { captions: 'none' }).beats[0].text, '', 'a spoken style carries no captions of its own');
assert.match(lint(cap1('7pm chair secured'), usable, { silent: true }).join(), /^$/);
assert.match(lint(cap1('9pm chair secured'), usable, { silent: true }).join(), /says "9pm"/);
assert.deepEqual(lint(cap1('that last slice'), usable, { silent: true }), []);
assert.match(lint({ title: 'The Pack', end_card: '', beats: [{ say: 'a', text: '', hold: 2, shots: [{ item: 'c01', start: 0 }] }] }, usable, { minBeats: 3, names: ['the pack'] }).join('\n'), /asks for at least 3/);

// timeline: a shot pointed at the start of a moment longer than the shot shows the middle of the moment
assert.equal(timeline({ title: '', end_card: '', beats: [{ say: '', text: 'h', hold: 2, shots: [{ item: 'c01', start: 0 }] }, { say: '', text: 'x', hold: 2, shots: [{ item: 'v1', start: 2 }] }, { say: '', text: 'y', hold: 2, shots: [{ item: 'c01', start: 0 }] }] }, [...items, clip], [], styles.recap.look, null).shots[1].start, 2.5);

// pool: after one failure no new work is started (a refused narrator line must not buy the rest of the reel)
let started = 0;
await assert.rejects(pool([1, 2, 3, 4, 5, 6], 2, async n => { started++; if (n === 2) throw new Error('no'); await new Promise(r => setTimeout(r, 5)); }));
assert.ok(started <= 3, 'work stops after the failure');

// fallback plan uses only usable items and always renders something
assert.ok(fallbackPlan(usable, styles.recap).beats.every(b => b.shots[0].item !== 'c04'));

// places: coordinates are replaced by vague labels and removed
const geo = [{ gps: { lat: 39.1, lon: -84.5 } }, { gps: { lat: 39.1001, lon: -84.5001 } }, { gps: { lat: 39.3, lon: -84.5 } }, {}];
labelPlaces(geo);
assert.equal(geo[0].place, 'place A');
assert.equal(geo[1].place, 'place A');
assert.match(geo[2].place, /^place B, about 22 km from place A$/);
assert.ok(geo.every(g => !('gps' in g)));

// repair: the hook may tease the payoff clip, and then starts before the payoff does; the payoff carries no caption in a style that says so
const tease = repair({ premise: '', sub: 'x', title: '', end_card: '', beats: [
  { who: '', sfx: ['boom', 'nope'], say: '', text: 'Hook', hold: 5, shots: [{ item: 'v1', start: 12 }] },
  { who: '', sfx: [], say: '', text: '', hold: 0.5, shots: [{ item: 'c01', start: 0 }] },
  { who: '', sfx: [], say: '', text: 'set up', hold: 2, shots: [{ item: 'c02', start: 0 }] },
  { who: '', sfx: [], say: '', text: 'punchline', hold: 2, shots: [{ item: 'v1', start: 12 }] },
] }, [...usable, clip], { silent: true, target: 20, tail: 0, captions: 'some', payoffSilent: true, sfxNames: ['boom'] });
assert.deepEqual(tease.beats.map(b => [b.text, b.hold, b.shots[0].start]), [['hook', 2, 10.6], ['', 0.5, 0], ['set up', 2, 0], ['', 4, 12]]);
assert.deepEqual(tease.beats[0].sfx, ['boom'], 'only effects the style owns survive');
// timeline: the music ducks under the hook, stops for the payoff, a riser ends on the cut into it, and an uncaptioned photo may be shorter than 1.2 s
const staged = timeline(tease, [...items, { ...clip, hasAudio: true }], [], styles.recap.look, { bpm: 120 }, { sfx: { boom: { file: 'boom.mp3' } } });
assert.equal(staged.shots[1].dur, 0.5);
assert.deepEqual(staged.music.map(m => m.gain), [0.3, 0]);
assert.equal(staged.riser.t1, staged.shots[3].t0);
assert.deepEqual(staged.fx.map(e => [e.name, e.t]), [['boom', 0]]);
// timeline: a spoken line is shown a few words at a time, in its speaker's colour
const spoken = timeline({ title: '', end_card: '', beats: [{ who: 'a', sfx: [], say: 'one two three four five six seven', text: '', hold: 2, shots: [{ item: 'c01', start: 0 }] }] }, items, [{ file: 'v.mp3', dur: 2.8, rate: 44100, age: 1 }], styles.roast.look, null, { cast: { a: { color: '#ff0' } } });
assert.deepEqual(spoken.texts.map(x => [x.text, x.color]), [['one two three', '#ff0'], ['four five six seven', '#ff0']]);

console.log('ok');
process.exit(0);
