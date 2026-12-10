// node test.mjs  — fails loudly if the edit maths or the plan safety net breaks. No network; ffmpeg only to check the frames of the render's speed switches.
import './test-senses.mjs';
import './test-senses2.mjs';
import assert from 'node:assert/strict';
import { repair, brief, fallbackPlan, lint, hourOf, enforce, planSchema, ownerSlip, examplesOf, facts, shortlist, noteFile, repeats } from './lib/ai.mjs';
import { timeline, share, frameCount, screenBoxes, framed, EFFECTS, onMoment, faceBoxes, blurOf, tintFilters } from './lib/render.mjs';
import { pool, childEnv } from './lib/ff.mjs';
import { textCanvas, groupWords, sentences, shareTime, fitter, clearOf, placeOff, onFace, facesIn, LOW, readTime, glanceable, reads, saysOf, PRE_PAYOFF, POST_PAYOFF, ENTRANCES, OUT, HIT, IN, MOVE, backOut, SETTLE, SPRING, inFrames, outFrames, moveOf, exitOf, contactOf, soundTime, layerSprite } from './lib/text.mjs';
import { bar, counter, typewriter, plainCard, stamp, chatThread, chatLines, chatNeed, SAFE, createCanvas, text, plate, tint, capFlashes, stagger, crowded, deal, inkOf, offFaces } from './lib/dress.mjs';
import os from 'node:os';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { ttsKey, fishOf, truncated, noCues, elevenPace } from './lib/voice.mjs';
import { styles } from './lib/styles.mjs';
import { observed, placeCard } from './lib/genres/nature.mjs';
import { labelPlaces, mirrorVerdict, duplicates, looksApart, bigFrames } from './lib/ingest.mjs';
import { pickBed, soundFile, stemBed, arrange, ARRANGEMENTS } from './lib/sounds.mjs';
import { planPace, pace, onFaces, REEL } from './lib/pace.mjs';
import { existsSync, readFileSync, readdirSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

{ // Nothing twice: a content word in two beats is flagged unless the later line builds on it; the payoff's callback is free; one "-ass" chain a reel
  const p = says => ({ beats: says.map(say => ({ say })) });
  assert.match(repeats(p(['Hook here.', 'Someone turns the filter on.', 'The filter is on at lunch.', 'Done.']))[0], /beat 3: "filter" comes up 2 times/);
  assert.deepEqual(repeats(p(['Hook here.', 'Someone turns the filter on.', 'Sadly, another filter.', 'The filter wins.'])), []);
  assert.match(repeats(p(['Boy—', 'Look at you desk-ass stick-ass drummer', 'Out here lob-ass rim-ass hooper', 'Off that crowd-ass arms-ass']))[0], /beat 3: is "-ass" chain number 2/);
  assert.deepEqual(repeats(p(['Boy—', 'Look at you desk-ass stick-ass drummer', 'Really thought that was going in', 'Off that crowd-ass arms-ass'])), []);
  // 2026-12-08, his roast notes: a pet word in two compounds is said twice; "-hogging" is stock; the camera is the subject once at most; a worn thing wrong for the place is a clash
  assert.match(repeats(p(['Boy—', 'Out here bench-hogging.', 'Seat-hogging too.', 'Off that bench.']))[0], /beat 3: "hogg" comes up 2 times/);
  const d = { kind: 'photo', interest: 5, funny_score: 5, what: 'a man in a gym', people: [], said_in_chat: [], moments: [], objects: [], text_in_image: '' };
  const three = ['c01', 'c02', 'c03'].map((id, i) => ({ id, kind: 'photo', file: `${id}.jpg`, taken: `2026-11-2${i + 1}T10:00`, epoch: i, origin: 'camera', desc: d }));
  const L = says => lint({ title: '', end_card: '', beats: says.map((say, i) => ({ say, text: '', hold: 2, shots: [{ item: three[i % 3].id, start: 0 }] })) }, three).join('\n');
  const cam = L(['Boy—', 'Bench-hogging at the gym again.', 'Smiling at the camera all day.', 'Posing for the lens again.']);
  assert.ok(/"Bench-hogging" is a stock line/.test(cam) && /"lens" is a line about the camera/.test(cam) && !/"camera" is/.test(cam), cam);
  for (const pose of ['Still pulling faces. Fine.', 'You are posing in a bathroom now.', 'Someone makes a silly face again.']) assert.match(L(['Hook here.', pose, 'Done.']), /describes a pose/, pose);
  assert.doesNotMatch(L(['Hook here.', 'They face the hoop and miss.', 'Done.']), /describes a pose/);
  assert.ok(!/sandals/.test(L(['Boy—', 'Wearing sandals in a basketball gym.', 'Done.'])) && /names "shirt"/.test(L(['Boy—', 'Nice red shirt.', 'Done.'])));
}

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

// timeline, music-driven: every cut lands on a beat (0.5 s at 120 bpm), no clip with a caption is shorter than SHOT_MIN (1.6 s, so 2 beats),
// and a reel under 12 s lets its payoff play on (2 + 2.5 + 2 + the 1.6 s end card is 8.1 s: 3.9 s more)
const planF = { title: 't', end_card: 'done', beats: [1.4, 2.6, 0.2].map(hold => ({ say: '', text: 'c', hold, shots: [{ item: 'c03', start: 0 }] })) };
const tf = timeline(planF, items, [], styles.recap.look, { bpm: 120 });
assert.deepEqual(tf.shots.map(s => +s.dur.toFixed(2)), [2, 2.5, 2 + 1.6 + 3.9]);
assert.equal(tf.total, 12);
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
assert.ok(textCanvas('w'.repeat(40), styles.recap.look.caption).width <= 1080, 'a very long word still fits inside the frame');

// brief: a beat count, the spine's size and a word budget by roll size, never a length in seconds or a number of shots;
// only safe fields are sent (not the describer's own joke); variants the roll cannot support are not offered
const thin = brief(usable.slice(0, 2).map(i => ({ ...i, desc: { ...i.desc, comedy: 'as if it were a lamp' } })), styles.nature);
assert.match(thin.text, /- 2 to 3 beats\.[\s\S]*The spine: 1 or 2 items[\s\S]*at most 20 words/);
assert.doesNotMatch(thin.text, /seconds:|shots in total|lamp/);
assert.match(brief(usable, styles.recap).text, /The spine: 1 or 2 items\. Captions go only on spine items/);
{ // the day's three: a got shot is named by its item id, a missing one says so, and no shots means no section
  const named = usable.map((it, i) => ({ ...it, name: `0${i + 1}.jpg` }));
  const t = brief(named, styles.recap, { shots: [{ words: 'something red', n: 2 }, { words: 'someone laughing', n: null }] }).text;
  assert.match(t, new RegExp(`"something red": ${named[1].id}\\n- "someone laughing": not filmed`));
  assert.doesNotMatch(brief(usable, styles.recap).text, /THREE SHOTS/);
}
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
assert.deepEqual(lint({ title: 'the table', end_card: 'table held', beats: [{ say: '', text: 'at 8 pm they sat down', hold: 2, shots: [{ item: 'c03', start: 0 }] }] }, usable, { silent: true }), []);
const found = lint({ title: '', end_card: 'no regrets', beats: [
  { say: '', text: 'monday was just coffee and nothing else at all', hold: 2, shots: [{ item: 'c01', start: 0 }] },
  { say: '', text: 'at 8 am curly hair day', hold: 2, shots: [{ item: 'c03', start: 0 }] },
] }, usable, { silent: true, captionMax: 6 }).join('\n');
for (const want of [/the hook: says "monday"/, /caption is 9 words/, /the payoff: says "8 am"/, /how someone looks/, /stock line/]) assert.match(found, want);
assert.match(lint({ title: '', end_card: '', beats: [{ say: 'w '.repeat(30).trim(), text: '', hold: 2, shots: [{ item: 'c01', start: 0 }] }] }, usable, { words: 20 }).join('\n'), /^the hook: the line is 30 words.*\n.*budget is 20/);

// repair: nothing with a link or a handle is shown or spoken, and no line can be longer than its cap
const wild = repair({ premise: '', sub: 'x', title: 'follow @someone', end_card: 'see https://x.y', beats: [{ say: 'w '.repeat(500), text: '', hold: 2, shots: [{ item: 'c01', start: 0 }] }] }, usable);
assert.deepEqual([wild.title, wild.end_card, wild.beats[0].say.split(' ').length], ['', '', 17]);

// repair, caption styles: a reel over 40 s (8 holds of 6 s and a 2 s tail) gives time back from generous holds before it loses a beat
const five = repair({ premise: '', sub: 'x', title: '', end_card: '', beats: Array.from({ length: 8 }, (_, i) => ({ say: '', text: 'ok', hold: 6, shots: [{ item: i === 7 ? 'v1' : 'c01', start: 0 }] })) }, [...usable, clip], { silent: true, tail: 2 });
assert.equal(five.beats.length, 8);
assert.ok(five.beats.reduce((s, b) => s + b.hold, 2) <= 40 + 1e-9);

// lint: short day names with a time are stamps, a wrong one is caught, dead lines match whole phrases only, casting rules are checked
const cap1 = text => ({ title: '', end_card: '', beats: [{ say: '', text, hold: 2, shots: [{ item: 'c03', start: 0 }] }] });
assert.deepEqual(lint(cap1('wednesday at 8 pm they did this'), usable, { silent: true }), []);
assert.match(lint(cap1('friday they did this'), usable, { silent: true }).join(), /says "friday"/);
assert.match(lint(cap1('19:40 they did this'), usable, { silent: true }).join(), /never with a colon/);
assert.match(lint(cap1('7 51 they did this'), usable, { silent: true }).join(), /read to the minute/);
assert.match(lint(cap1('seven fifty one, they did this'), usable, { silent: true }).join(), /read to the minute/);
assert.doesNotMatch(lint(cap1('eleven thirty, 3 15 they did this'), usable, { silent: true }).join(), /read to the minute/, 'a quarter is how people say it');
const signed = usable.map(i => (i.id === 'c03' ? { ...i, desc: { ...i.desc, visible_text: '"TAKE US TO YOUR NEXT GATHERING" (poster)' } } : i));
assert.deepEqual(lint(cap1('the poster says "take us to your next gathering"'), signed, { silent: true }), [], 'words read off a sign are not about anyone');
// lint: a stated gap must be the real one between this picture and the one before it
const gap3 = t => ({ title: '', end_card: '', beats: ['c03', 'c01', 'c02'].map((item, k) => ({ say: '', text: k === 2 ? t : k ? '' : 'the table', hold: 2, shots: [{ item, start: 0 }] })) });
assert.deepEqual(lint(gap3('three hours later'), usable, { silent: true, captions: 'some' }), []);
assert.match(lint(gap3('next morning'), usable, { silent: true, captions: 'some' }).join(), /says "next mornin"/);
// brief: the day's variant is the same whatever is avoided, and an avoided one is skipped
assert.deepEqual([0, 1, 2, 3].map(seed => brief(usable, styles.tiktokvoice, { seed, avoid: ['why'] }).limits.subs[0]), ['how', 'how', 'how', 'how']);
// lint: nobody on screen is "you" (unless the style's voice talks to someone), and nobody is "he" or "she"
assert.match(lint(cap1('you filmed this'), usable, { silent: true }).join(), /says "you"/);
assert.deepEqual(lint(cap1('look at you'), usable, { silent: true, you: true }), []);
assert.match(lint(cap1('then he sat down'), usable, { silent: true, you: true }).join(), /says "he" about someone/);
const caps3 = texts => ({ title: '', end_card: '', beats: texts.map(text => ({ who: '', sfx: [], say: '', text, hold: 2, shots: [{ item: 'c03', start: 0 }] })) });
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
assert.match(geo[2].place, /^place B, about 14 miles from where the roll starts$/);
// place A is where the roll starts (the first place in time), not the busiest one
const trip = [{ gps: { lat: 39.3, lon: -84.5 } }, { gps: { lat: 39.1, lon: -84.5 } }, { gps: { lat: 39.1, lon: -84.5 } }];
labelPlaces(trip);
assert.deepEqual(trip.map(g => g.place), ['place A', 'place B, about 14 miles from where the roll starts', 'place B, about 14 miles from where the roll starts']);
assert.ok(geo.every(g => !('gps' in g)));

// repair: the hook may tease the payoff clip, and then starts 5 s before the payoff does; the payoff carries no caption in a style that says so
const tease = repair({ premise: '', sub: 'x', title: '', end_card: '', beats: [
  { who: '', sfx: ['boom', 'nope'], say: '', text: 'Hook', hold: 5, shots: [{ item: 'v1', start: 12 }] },
  { who: '', sfx: [], say: '', text: '', hold: 0.5, shots: [{ item: 'c01', start: 0 }] },
  { who: '', sfx: [], say: '', text: 'set up', hold: 2, shots: [{ item: 'c02', start: 0 }] },
  { who: '', sfx: [], say: '', text: 'punchline', hold: 2, shots: [{ item: 'v1', start: 12 }] },
] }, [...usable, clip], { silent: true, target: 20, tail: 0, captions: 'some', payoffSilent: true, sfxNames: ['boom'] });
assert.deepEqual(tease.beats.map(b => [b.text, b.hold, b.shots[0].start]), [['hook', 2, 7], ['', 0.75, 0], ['set up', 2, 0], ['', 4, 12]]);
assert.deepEqual(tease.beats[0].sfx, ['boom'], 'only effects the style owns survive');
// timeline: the music ducks under the hook, stops for the payoff, and an uncaptioned photo may be shorter than 1.2 s
const staged = timeline(tease, [...items, { ...clip, hasAudio: true }], [], styles.recap.look, { bpm: 120 }, { sfx: { boom: { file: 'boom.mp3' } } });
assert.equal(staged.shots[1].dur, 1, 'an uncaptioned photo flashes by for FLASH_MIN, on the beat');
assert.deepEqual(staged.music.map(m => m.gain), [0.3, 0]);
// a riser only into something big on screen (a dunk, a shout), at most one, peaking on that second; nothing big, no riser (2026-12-08)
{
  const { bigAt, riserFor } = await import('./lib/render.mjs');
  const dunk = { id: 'd', kind: 'video', dur: 6, desc: { funny: { action: 2 }, moments: [{ t0: 0, t1: 2, what: 'dribbles toward the camera' }, { t0: 3.8, t1: 4.6, what: 'they jump beside the hoop' }], sounds: [] } };
  const calm = { id: 'c', kind: 'video', dur: 6, desc: { funny: { action: 1 }, moments: [{ t0: 0, t1: 6, what: 'jumps on the spot' }], sounds: [{ label: 'shout', t0: 2.5, t1: 3 }] } };
  const asleep = { id: 'z', kind: 'video', dur: 6, desc: { funny: { action: 2 }, moments: [{ t0: 0, t1: 6, what: 'falls asleep on the couch' }], sounds: [] } };
  const byId = new Map([dunk, calm, asleep].map(x => [x.id, x]));
  const shots = [{ item: 'c', kind: 'video', t0: 0, dur: 2, start: 0, hook: true }, { item: 'c', kind: 'video', t0: 2, dur: 2, start: 2 }, { item: 'd', kind: 'video', t0: 4, dur: 3, start: 2.5 }];
  const pool = [{ file: 'a.wav', dur: 1.77 }, { file: 'b.wav', dur: 3.347 }], r = riserFor(shots, byId, pool);
  assert.equal(r.t1, 5.3, 'the riser peaks as the jump starts');
  assert.ok(r.dur > 1 && r.dur <= r.t1 - 0.2 && Math.abs(r.skip + r.dur - pool.find(p => p.file === r.file).dur) < 1e-6);
  assert.equal(bigAt(shots[1], calm), null, 'an ordinary action gets no riser, shout or not');
  assert.equal(bigAt({ ...shots[1], item: 'z' }, asleep), null, 'falling asleep is not a fall');
  assert.equal(bigAt({ ...shots[2], start: 0, dur: 2 }, dunk), null, 'the jump is not in the shot');
  assert.equal(riserFor(shots.slice(0, 2), byId, pool), null);
  assert.equal(riserFor(shots, byId, []), null);
}
assert.deepEqual(staged.fx.map(e => [e.name, e.t]), [['boom', 0]]);
// a clip shorter than its slot plays whole, not cut down to whole beats of the music; something big in it plays in slow motion (2026-12-08:
// a 1.2 s clip of two people walking onto a field kept 0.67 s, its start, on a 90 bpm bed)
{
  const curve = { step: 0.25, motion: [0.05, 0.1, 0.05, 0.03, 0.01], loud: [-30, -30, -30, -30, -30] };
  const walk = { id: 'w', kind: 'video', dur: 1.165, file: 'w.mov', curve, desc: desc({ kind: 'video', moments: [{ t0: 0, t1: 1.165, what: 'two people walk onto the field' }] }) };
  const jump = { ...walk, id: 'j', desc: desc({ kind: 'video', funny: { face: 0, action: 2, staged: 0, text: 0, sound: 0 }, moments: [{ t0: 0.2, t1: 1.1, what: 'he jumps at the rim' }] }) };
  const beat = (item, text = '') => ({ who: '', sfx: [], say: '', text, hold: 2.5, shots: [{ item, start: 0 }] });
  const shotOf = it => timeline({ title: '', end_card: '', beats: [beat('c01', 'hook'), beat(it.id), beat('c01')] }, [...items, it], [], styles.recap.look, { bpm: 90 }).shots.find(s => s.item === it.id);
  const a = shotOf(walk), b = shotOf(jump);
  assert.ok(Math.abs(a.dur - 1.165) < 0.01 && !a.effects?.some(e => e.kind === 'slowmo'), `the whole walk plays (${a.dur})`);
  assert.ok(b.dur > 1.5 && b.effects?.some(e => e.kind === 'slowmo'), `the jump fills its slot in slow motion (${b.dur})`);
}
// timeline: a spoken line is shown one to three words at a time, in its speaker's colour
const spoken = timeline({ title: '', end_card: '', beats: [{ who: 'a', sfx: [], say: 'one two three four five six seven', text: '', hold: 2, shots: [{ item: 'c01', start: 0 }] }] }, items, [{ file: 'v.mp3', dur: 2.8, rate: 44100, age: 1 }], styles.roast.look, null, { cast: { a: { color: '#ff0' } } });
assert.deepEqual(spoken.texts.map(x => [x.text, x.color]), [['one two three', '#ff0'], ['four five', '#ff0'], ['six seven', '#ff0']]);

// words: groups of one to three, never across punctuation, never wider than a line; a name joins what is said to it
const fits = fitter(styles.roast.look.caption), g = t => groupWords(t, fits);
assert.deepEqual(g('one two three four'), ['one two', 'three four'], '4 words are 2+2');
assert.deepEqual(g('[shouting] Peter, shut the fuck up. [sighs]'), ['Peter, shut the', 'fuck up.'], 'stage directions are never shown');
assert.deepEqual(g('Peter, you jackass, those are bags.'), ['Peter, you jackass,', 'those are bags.']);
assert.deepEqual(g('that out-of-pocket half-eaten bagel'), ['that out-of-pocket', 'half-eaten bagel'], 'hyphenated words stay whole');
assert.deepEqual(g('extraordinarily uncomfortable circumstances'), ['extraordinarily', 'uncomfortable', 'circumstances'], 'three long words do not fit on one line');
assert.deepEqual(g('[laughs]'), []);
// sentences: a stop may be "…", every closing quote and bracket stays with it, and marks left over join the sentence before
assert.deepEqual(sentences('He did it… (She said "done.") ?!'), ['He did it…', '(She said "done.") ?!']);
const st = shareTime(['shut the', 'fuck up.'], 2, 1.2);
assert.ok(Math.abs(st.at(-1).t1 - 3.2) < 1e-9 && st.every(x => x.t1 - x.t0 >= 0.3 - 1e-9) && st[1].t0 === st[0].t1);
assert.deepEqual(shareTime(['a', 'b', 'c'], 0, 0.6).map(x => +(x.t1 - x.t0).toFixed(3)), [0.2, 0.2, 0.2], 'a line too short for the floor is shared equally');

// timeline, an argument: a line that ends on a dash is cut off, so the next voice starts before it has finished; lines over one clip keep
// rolling; the wind-up runs into the payoff on the frame it starts; a line with one effect shows its last word alone; a speaker who carries on stays up
const { VOICED } = await import('./lib/looks.mjs'); // a look with several speakers who cut each other off (no style uses one since Family Guy went)
const fg = { ...VOICED, gap: 0.06, overlap: 0.04, outro: 2.6, caption: { ...VOICED.caption, size: 96, stroke: 9, shadow: 8, anchor: 'bottom', y: 1040 / 1920 }, face: { height: 4, feet: -4000 } }, line = (who, say, item, start, sfx = []) => ({ who, sfx, say, text: '', hold: 2, shots: [{ item, start }] });
const row = timeline({ title: '', end_card: '', beats: [
  line('p', 'Whoa this one is about to—', 'c03', 8), line('c', 'Peter, they sit in a booth.', 'c01', 0), line('p', 'Fine, a booth and—', 'c01', 0),
  line('c', 'Peter, look at the table!', 'c03', 6, ['boom']), line('p', 'It is a table of—', 'c03', 6), line('s', 'They started.', 'c03', 10),
] }, items, Array.from({ length: 6 }, () => ({ file: 'v.wav', dur: 1.5, rate: 44100, age: 1 })), fg, null, { cast: { p: { color: '#fff', image: 'p.png' }, c: { image: 'c.png' }, s: {} }, sfx: { boom: { file: 'boom.mp3' } } });
assert.ok(Math.abs(row.vos[1].t0 - (row.vos[0].t0 + 1.5 - fg.overlap)) < 1e-9, 'the reply starts on the frame the cut-off line stops');
assert.ok(row.texts.filter(x => x.t0 < row.vos[1].t0).at(-1).t1 <= row.vos[1].t0 + 1e-9, 'and the cut-off words are gone when the reply\'s come up');
assert.ok(row.fx[0].duckAt > 0, 'an effect steps down when the next line starts');
// sound effects (2026-12-08): a written effect becomes an unplayed one of its kin (never one its `when` shares nothing with while kin are left),
// a pinned one stays put; the overload deals from a seeded deck (other places and effects per roll, none twice in a row, never a pinned
// one); an effect glides down to FX_DUCK under the next line and fades with the reel's end; its gain comes from its measured loudness,
// held by its true peak
{
  const { cuePicker, fxGain, fxDuck, FX_DUCK, mixGraph } = await import('./lib/render.mjs'), { seeded, fxLevels } = await import('./lib/sounds.mjs');
  const kinds = { a: { when: 'something embarrassing' }, b: { when: 'embarrassing or sudden' }, c: { when: 'a siren on a charge' }, d: { when: 'fits anywhere' }, p: { when: 'the payoff only', pin: true } };
  const runs = ['x', 'y', 'z', 'w', 'v'].map(seed => { const p = cuePicker(kinds, seeded(seed)); return ['a', 'a', 'a', 'p', 'p'].map(p.pick); });
  for (const got of runs) assert.deepEqual([[...got.slice(0, 3)].sort(), got.slice(3)], [['a', 'b', 'd'], ['p', 'p']], got.join());
  assert.ok(new Set(runs.map(r => r.join())).size > 1, 'the seed picks among them');
  const sfx = { ...Object.fromEntries('abcdefgh'.split('').map(n => [n, { file: `${n}.mp3`, when: '' }])), pay: { file: 'p.mp3', when: 'the payoff only', pin: true } };
  const over = seed => timeline(caps3(['one', 'two', 'three', 'four']), items, [], styles.quandale.look, null, { sfx, overload: true, seed }).fx;
  const [o1, o2] = [over('roll 1'), over('roll 2')];
  assert.notDeepEqual(o1.map(e => [e.name, e.t]), o2.map(e => [e.name, e.t]), 'two rolls get other effects in other places');
  assert.deepEqual(over('roll 1'), o1, 'the same roll keeps its own');
  for (const o of [o1, o2]) {
    assert.ok(o.length >= 5 && !o.some(e => e.name === 'pay') && o.every((e, i) => !i || e.name !== o[i - 1].name), o.map(e => e.name).join());
    assert.equal(new Set(o.slice(0, 8).map(e => e.name)).size, Math.min(8, o.length), 'none again before the deck runs out');
  }
  const { graph } = mixGraph({ total: 3, fx: [{ file: 'boom.wav', t: 1, vol: 1, duckAt: 0.24 }], music: [], riser: null, layers: [], vos: [], shots: [] }, styles.roast.look, null, []);
  const chain = graph.find(g => g.endsWith('[fx0]'));
  assert.ok(FX_DUCK >= 0.3 && chain.includes(fxDuck(0.24)) && fxDuck(0.24).includes('/0.25'), 'an effect stays audible under the next line');
  assert.ok(chain.includes('afade=t=out:st=0.800:d=1.2'), 'and fades with the reel\'s end');
  assert.equal(fxGain({ lufs: -20, peak: -10 }, -14), +(10 ** (6 / 20)).toFixed(4), 'up to the target');
  assert.equal(fxGain({ lufs: -30, peak: -3 }, -14), +(10 ** (2 / 20)).toFixed(4), 'held by its peak');
  assert.equal(fxGain(null, -14), 1);
  const { ffmpeg } = await import('./lib/ff.mjs'), dir = await mkdtemp(path.join(os.tmpdir(), 'rushes-fx-')), f = n => path.join(dir, `${n}.wav`);
  for (const [n, a, d] of [['soft', 0.1, 1], ['loud', 0.4, 1], ['click', 0.4, 0.1]]) await ffmpeg(['-f', 'lavfi', '-i', `aevalsrc=${a}*sin(2*PI*1000*t):s=48000:d=${d}`, f(n)]);
  const lv = await fxLevels([f('soft'), f('loud'), f('click')], path.join(dir, 'levels.json')), [soft, loud, click] = ['soft', 'loud', 'click'].map(n => lv.get(f(n)));
  assert.ok(Math.abs(loud.lufs - soft.lufs - 12.04) < 0.3 && Math.abs(loud.peak - 20 * Math.log10(0.4)) < 0.3, JSON.stringify(lv));
  assert.ok(click.lufs < loud.lufs - 3, 'a 0.1 s click is measured, and as quieter');
  assert.equal(Object.keys(JSON.parse(readFileSync(path.join(dir, 'levels.json'), 'utf8'))).length, 3, 'kept for next time');
  // the reel's last pass: a quiet mix with hard clicks in it leaves at -14 LUFS (within 0.2) with its true peak under -1 dBTP
  const { master } = await import('./lib/render.mjs');
  await ffmpeg(['-f', 'lavfi', '-i', "aevalsrc='0.1*(2*random(0)-1)+0.9*lt(mod(t,0.5),0.002)':s=48000:d=3", '-ac', '2', '-c:a', 'pcm_f32le', f('mix')]);
  const out = await master(f('mix'), path.join(dir, 'mix.m4a'));
  assert.ok(Math.abs(out.I + 14) <= 0.21 && out.TP <= -1, JSON.stringify(out));
  await rm(dir, { recursive: true, force: true });
}
assert.ok(row.vos[2].t0 - (row.vos[1].t0 + 1.5) > 0.05, 'a finished line gets a breath after it');
assert.equal(row.shots.length, 5, 'two lines over one photo are one shot');
const [hookShot, , wind1, wind2, pay] = row.shots;
assert.ok(Math.abs(wind1.start + wind1.dur - wind2.start) < 1e-9 && Math.abs(wind2.start + wind2.dur - pay.start) < 1e-9, 'the wind-up rolls into the payoff');
assert.equal(pay.start, 10, 'the payoff starts on the second it was pointed at');
assert.ok(hookShot.start + hookShot.dur <= pay.start + 1e-9, 'the hook stops before the payoff starts');
assert.equal(row.texts.filter(x => x.t1 <= row.vos[3].t0 + 1.5 + 1e-9).at(-1).text, 'table!', 'the word the effect lands on comes up alone');
assert.deepEqual(row.faces.map(f => f.who), ['p', 'c', 'p', 'c', 'p'], 'one picture per turn');
assert.ok(pay.loudAt > 0 && row.music.at(-1).gain < 1, 'the payoff clip comes up and the music steps back once the last line is said');

// timeline: a payoff pointed at the aftermath is pulled back so the best moment's end is in the shot, and the hook stops before it
// (the photo holds 7 s so the reel is over 12 s and the payoff is not stretched)
const dive = { ...clip, id: 'v2', hasAudio: true, desc: desc({ kind: 'video', best_start: 12, moments: [{ t0: 2, t1: 5, what: 'a' }, { t0: 12, t1: 14, what: 'the jump' }, { t0: 16, t1: 18, what: 'lying there' }] }) };
const after = timeline({ title: '', end_card: '', beats: [{ say: '', text: 'h', hold: 2, shots: [{ item: 'v2', start: 12 }] }, { say: '', text: '', hold: 7, shots: [{ item: 'c01', start: 0 }] }, { say: '', text: '', hold: 3, shots: [{ item: 'v2', start: 16 }] }] }, [...items, dive], [], styles.recap.look, null).shots;
assert.deepEqual([after[2].start, after[0].start], [13, 11]);

// notes: gendered words become neutral, and anything about looks, age or "you" is cut; mirror check needs one side to read twice as well
const scrub = enforce({ summary: 'A curly-haired guy films himself. He grins at the poster reading "TAKE US TO YOUR NEXT GATHERING".', people: 'Two young men in hoodies', details: ['His shirt says "ANDERSON"', 'A blond head'], cannot_tell: ['whether the person filming is the owner'], moments: [{ t0: 0, t1: 1, what: 'spiky hair, person waves' }] });
assert.deepEqual([scrub.summary, scrub.people, scrub.details, scrub.cannot_tell, scrub.moments[0].what], ['They grins at the poster reading "TAKE US TO YOUR NEXT GATHERING".', '', ['Their shirt says "ANDERSON"'], [], 'person waves']);
assert.deepEqual([enforce({ people: "The left person's blond hair hangs over the right person's shoulder." }).people, enforce({ people: "The person's cap says 'YOUR COACH' in white." }).people], ['', "The person's cap says 'YOUR COACH' in white."]);
assert.deepEqual([mirrorVerdict(11, 38), mirrorVerdict(23, 6), mirrorVerdict(5, 0)], [true, false, null]);

// bigFrames: the most detailed frames stay large, a second apart; a frame next to a chosen one is passed over for the next biggest.
{
  const fr = [0, 0.5, 2, 2.4, 5, 8].map(t => ({ t }));
  assert.deepEqual(bigFrames(fr, [10, 90, 80, 100, 20, 70]), [3, 1, 5], '2.0 s is within a second of 2.4 s, so 8 s is taken instead');
  assert.deepEqual(bigFrames([{ t: 0 }, { t: 0.4 }, { t: 0.8 }, { t: 1.2 }], [1, 2, 3, 4]), [3, 0], 'a short clip has room for fewer');
}

// duplicates: the same file twice, and a burst of camera photos that look the same. Anything else is kept.
{
  const shot = (name, epoch, look, over = {}) => ({ name, hash: name, kind: 'photo', origin: 'camera', taken: '2026-12-04T10:00', epoch, look, ...over });
  const A = 'ffff0000ffff0000', A2 = 'ffff0000ffff0003', B = '00ff00ff00ff00ff';
  assert.equal(looksApart(A, A2), 2);
  const roll = [
    shot('a1', 0, A), shot('a2', 3000, A2), shot('a3', 9000, A),            // a burst: a2 and a3 repeat a1 (a3 is 9 s after a1, 6 s after a2)
    shot('b1', 11000, B),                                                   // right after, but another picture
    shot('a4', 60000, A),                                                   // the same look a minute later: kept
    shot('copy', 70000, B, { hash: 'b1' }),                                 // the same file again
    shot('chat1', 80000, A, { origin: 'screenshot', taken: null }), shot('chat2', 81000, A, { origin: 'screenshot', taken: null }), // flat pictures hash alike: kept
    { name: 'v1', hash: 'v', kind: 'video', origin: 'camera', epoch: 90000 }, { name: 'v2', hash: 'v', kind: 'video', origin: 'camera', epoch: 91000 }, // the same clip twice
    shot('nolook', 100000, null), shot('nolook2', 101000, null),            // a picture that could not be hashed is never a duplicate
  ];
  assert.deepEqual(duplicates(roll).map(d => `${d.item.name}=${d.of.name}`), ['a2=a1', 'a3=a1', 'copy=b1', 'v2=v1']);
  assert.deepEqual(duplicates([...roll].reverse()).map(d => d.item.name), ['a2', 'a3', 'copy', 'v2'], 'the order the files were read in does not matter');
}
// shortlist: a big roll is ranked once, by merit over all of it, and its best are studied; items with notes already are kept too; the
// ranks are kept per item, so a second make (a remake) ranks nothing; a small roll and a ranking that fails cost no call.
{
  const cacheDir = await mkdtemp(path.join(os.tmpdir(), 'rushes-notes-'));
  const roll = Array.from({ length: 14 }, (_, k) => ({ id: `c${k}`, hash: `h${k}`, epoch: k })), opt = { cacheDir, keep: 10, over: 12 };
  let asked = null;
  const rank = async its => { asked = its.map(i => i.id); return new Map(its.map(i => [i.id, Number(i.id.slice(1))])); }; // a later item scores higher
  assert.equal((await shortlist(roll.slice(0, 12), { ...opt, rank })).keep.length, 12);
  assert.equal(asked, null, 'twelve items are not worth a ranking');
  for (const k of [0, 1]) await writeFile(noteFile(cacheDir, roll[k]), '{}');
  roll[1].key = 'clip-by-date'; // a clip in the worker's notes folder is filed under its key, so these notes are not its notes
  let got = await shortlist(roll, { ...opt, rank });
  assert.deepEqual(asked, roll.map(i => i.id), 'the whole roll is ranked, notes or not');
  assert.deepEqual(got.keep.map(i => i.id), ['c0', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9', 'c10', 'c11', 'c12', 'c13'], 'the ten best, and the one with notes, in roll order');
  assert.deepEqual(got.rest.map(i => i.id), ['c3', 'c2', 'c1'], 'the others, best first');
  asked = null;
  for (const it of roll.slice(0, 10)) await writeFile(noteFile(cacheDir, it), '{}');
  got = await shortlist(roll, { ...opt, rank });
  assert.equal(asked, null, 'the ranks are kept: a remake ranks nothing');
  assert.ok(['c10', 'c11', 'c12', 'c13'].every(id => got.keep.some(i => i.id === id)), 'a cache that holds ten weaker items no longer shuts out the best');
  assert.equal((await shortlist(roll, { ...opt, fresh: true, rank: async () => { throw new Error('busy'); } })).keep.length, 14, 'no ranking: nothing is left out');
  await rm(cacheDir, { recursive: true, force: true });
}
// notes: a face filter stays a fact, what it does to the face goes; a main subject lost to the filter falls back to the summary
const filt = enforce({ main_subject: 'A person wearing a face filter that turns them into a giant-eyed alien face hops on one foot.', summary: 'Someone in an oversized red jacket sits.', details: ['The eyes look huge, likely from the filter', 'A squished-face filter is on'] });
assert.deepEqual([filt.main_subject, filt.summary, filt.details], ['A person wearing a face filter hops on one foot.', 'Someone in a red jacket sits.', ['A face filter is on']]);
assert.equal(enforce({ main_subject: '', summary: 'A person stares at the lens.', people: 'One person, a face filter applied' }).main_subject, 'Someone wearing a face filter. A person stares at the lens.');

// brief: one variant is offered, and the seed moves it on; background details never reach the writer
assert.deepEqual([0, 1, 2].map(seed => brief(usable, styles.tiktokvoice, { seed }).limits.subs[0]), ['why', 'how', 'why']);
assert.doesNotMatch(brief([{ ...items[0], desc: desc({ incidental: ['a phone on the mat'] }) }], styles.recap).text, /phone/);

// genres: every listed genre loads with what the engine needs, and asks only for effects the renderer has
for (const [id, st] of Object.entries(styles)) {
  assert.ok(st.name && st.outline && st.subs.length && st.look && st.target && st.beats, `genre ${id} is complete`);
  assert.ok((st.effects ?? []).every(k => EFFECTS.includes(k)), `genre ${id} asks only for known effects`);
}

// voice cache: the key changes with the voice, its settings or the words, and nothing else
assert.equal(ttsKey(['fish', 'm', 'id', 1.2, 'hi']), ttsKey(['fish', 'm', 'id', 1.2, 'hi']));
assert.equal(new Set([['fish', 'm', 'id', 1.2, 'hi'], ['fish', 'm', 'id', 1.1, 'hi'], ['fish', 'm', 'id2', 1.2, 'hi'], ['fish', 'm', 'id', 1.2, 'hi.']].map(ttsKey)).size, 4);
// --safe-voices: a voice's safeFish replaces its community clone, and a voice without one leaves Fish out
const was = process.env.RUSHES_SAFE_VOICES, clone = { fish: { id: 'clone' }, safeFish: { id: 'safe' } };
process.env.RUSHES_SAFE_VOICES = '1';
assert.deepEqual([fishOf(clone)?.id, fishOf({ fish: { id: 'clone' } })], ['safe', undefined]);
delete process.env.RUSHES_SAFE_VOICES;
assert.equal(fishOf(clone).id, 'clone');
// ElevenLabs keeps its own speed: style.voice.speed is the local voice's (story's 1.1 and nature's 0.95 never reach it)
assert.deepEqual([styles.story, styles.nature].map(st => elevenPace(st.voice.eleven)), [1, 1]);
assert.deepEqual([elevenPace({ speed: 0.9 }), elevenPace({ speed: 2 })], [0.9, 1.2]);
if (was !== undefined) process.env.RUSHES_SAFE_VOICES = was;

// the owner's name: only as the owner of the roll itself ("Sam's week"), never for a person, and only for a style that opts in
assert.deepEqual(["Previously on Sam's week.", 'PREVIOUSLY ON SAM’S LIFE', 'Sam is on the couch.', "Sam's friend sits down.", 'Samuel waves'].map(l => ownerSlip(l, 'Sam')), [false, false, true, true, false]);
assert.match(brief(usable, styles.reality, { owner: 'Sam' }).text, /This camera roll is Sam's/);
assert.doesNotMatch(brief(usable, styles.nature, { owner: 'Sam' }).text, /Sam/, 'a style that does not opt in never hears the name');
assert.match(lint(cap1('Sam sits at the table'), usable, { silent: true, owner: 'Sam' }).join(), /uses the name "Sam" about someone/);
// ...inside a quote too, and a name said in a clip never goes into a quote; the title is checked like a line (the app shows it)
const called = usable.map(i => (i.id === 'c03' ? { ...i, desc: { ...i.desc, heard: [{ t0: 0, t1: 2, text: 'Riley, get off the drums. Okay, stop it, Sam.' }] } } : i));
assert.deepEqual(['someone yells "Riley, get off the drums"', 'someone yells "stop it, Sam"', 'someone yells "get off the drums"', 'someone says "Okay"'].map(l => lint(cap1(l), called, { silent: true, owner: 'Sam' }).filter(x => /quotes the name|uses the name/.test(x)).length), [1, 2, 0, 0]);
assert.match(lint({ ...cap1('they sit'), title: 'He gets you' }, usable, { silent: true }).join(), /the title: says "you"[\s\S]*the title: says "He"/);

// effects and cards: only a style that has them gets the fields; repair keeps allowed kinds, one change of speed a beat, no card first,
// a card beat has no footage, and the payoff keeps its effects when the reel's allowance runs out
const fx = { ...styles.timecards, effects: ['punch', 'freeze', 'slowmo'] };
assert.ok(planSchema(fx).parse({ premise: '', spine: [], sub: '', title: '', end_card: '', beats: [{ role: 'setup', link: '', who: '', sfx: [], say: '', text: '', hold: 1, shots: [], effects: [{ kind: 'punch', at: -1 }], card: { kind: 'time', text: 'later' } }] }));
assert.equal(planSchema(styles.recap).parse({ premise: '', spine: [], sub: '', title: '', end_card: '', beats: [{ role: 'hook', link: '', who: '', sfx: [], say: '', text: '', hold: 1, shots: [], effects: [], quote: false }] }).beats[0].effects, undefined, 'styles without effects keep the old plan');
assert.deepEqual(['recap', 'oneline', 'roast'].map(id => 'quote' in planSchema(styles[id]).shape.beats.element.shape), [true, true, false], 'only the music-led styles may quote a clip');
const lim = brief(usable, fx).limits;
assert.match(brief(usable, fx).text, /SHOT EFFECTS[\s\S]*CARDS/);
const fxPlan = repair({ premise: '', sub: 'x', title: '', end_card: '', beats: [
  { who: '', sfx: [], say: 'a', text: '', hold: 2, shots: [], card: { kind: 'time', text: 'first' } },
  { who: '', sfx: [], say: 'hook line', text: '', hold: 2, shots: [{ item: 'c01', start: 0 }], effects: [{ kind: 'freeze', at: -1 }, { kind: 'slowmo', at: 1 }, { kind: 'shake', at: 0 }, { kind: 'punch', at: 0.5 }] },
  { who: '', sfx: [], say: '', text: '', hold: 1.6, shots: [{ item: 'c01', start: 0 }], card: { kind: 'time', text: 'Two hours later' } },
  { who: '', sfx: [], say: 'end', text: '', hold: 2, shots: [{ item: 'c03', start: 2 }], effects: [{ kind: 'punch', at: -1 }] },
] }, usable, { ...lim, effectsMax: 2 });
assert.deepEqual(fxPlan.beats.map(b => [b.card?.text ?? '', b.shots.length, (b.effects ?? []).map(e => e.kind).join('+')]), [['', 1, 'freeze'], ['Two hours later', 0, ''], ['', 1, 'punch']]);
const tc = text => ({ title: '', end_card: '', beats: [['c03'], ['c01'], [], ['c02']].map(([item], i) => ({ who: '', sfx: [], say: item ? 'x' : '', text: '', hold: 2, shots: item ? [{ item, start: 0 }] : [], ...(item ? {} : { card: { kind: 'time', text } }) })) });
assert.match(lint(tc('two hours later'), usable, lim).join(), /says "two hours later" but c02 was taken 3 hours after c01/, 'a time card states the real gap');
assert.doesNotMatch(lint(tc('three hours later'), usable, lim).join(), /later/);

// repair: three silent holds of one length in a row get broken up (a fast run of half-second stills does not)
const even3 = repair({ premise: '', sub: 'x', title: '', end_card: '', beats: [1.2, 2, 2, 2, 3].map((hold, i) => ({ say: '', text: i ? '' : 'hook', hold, shots: [{ item: i === 4 ? 'v1' : 'c01', start: 0 }] })) }, [...usable, clip], { silent: true, target: 20, tail: 2 }).beats.map(b => b.hold);
assert.ok(new Set(even3.slice(1, 4)).size > 1, `holds ${even3} were left even`);

// timeline: a card is a shot of its own, effects land in the shot on screen at their time, and a long shot that is not the payoff gets punch-ins
const withCard = timeline({ title: '', end_card: '', beats: [
  { say: 'a', text: '', hold: 2, shots: [{ item: 'c03', start: 0 }], effects: [{ kind: 'shake', at: 0 }, { kind: 'freeze', at: -1 }] },
  { say: '', text: '', hold: 1.6, shots: [], card: { kind: 'time', text: 'later' } },
  { say: 'c', text: '', hold: 2, shots: [{ item: 'c01', start: 0 }], effects: [{ kind: 'punch', at: 0.5 }] },
] }, items, [{ file: 'v.wav', dur: 7, rate: 24000, age: 1 }, null, { file: 'v.wav', dur: 1, rate: 24000, age: 1 }], styles.nature.look, null);
const [long, cardShot, end] = withCard.shots;
assert.deepEqual([cardShot.kind, cardShot.card.text, cardShot.item], ['card', 'later', null]);
assert.deepEqual(long.effects.filter(e => !e.hard).map(e => [e.kind, e.at]), [['shake', 0], ['freeze', +(styles.nature.look.lead + 7 - 0.35).toFixed(3)]], 'freeze lands on the last word');
assert.ok(long.effects.filter(e => e.hard).length >= 2 && !end.effects.some(e => e.hard), 'a long shot gets punch-ins, the payoff does not');
assert.deepEqual(end.effects, [{ kind: 'punch', at: 0.5 }]);

// faces: boxes on a picture map onto the reel's frame with its layout, and a caption on a face moves to the clear band
assert.deepEqual(screenBoxes([{ x: 0.25, y: 0.5, w: 0.5, h: 0.25 }], 1080, 1920)[0], { x: 270, y: 960, w: 540, h: 480 });
assert.equal(screenBoxes([{ x: 0, y: 0, w: 1, h: 1 }], 1920, 1080)[0].y, (1920 - 1080 * 1080 * 1.3 / 1920) / 2, 'a landscape picture sits in the middle');
assert.deepEqual(screenBoxes([{ x: 0, y: 0, w: 1, h: 1 }], 1290, 203)[0], { x: 0, y: (1920 - 203 * 1080 / 1290) / 2, w: 1080, h: 203 * 1080 / 1290 }, 'a chat strip keeps both its edges');
assert.equal(clearOf(1100, 100, []), 1100, 'no faces: the caption stays');
assert.equal(clearOf(1100, 100, [{ x: 300, y: 1000, w: 400, h: 400 }]), 876, 'moved above the face, the nearer clear band inside the safe area');
assert.equal(clearOf(400, 100, [{ x: 300, y: 300, w: 400, h: 300 }]), 624, 'moved below a face near the top');
assert.equal(clearOf(600, 100, [{ x: 200, y: 280, w: 600, h: 980 }]), 394, 'no clear band: over the forehead (the box\'s top 22 %), never the eyes or the mouth');
assert.equal(clearOf(1170, 100, [{ x: 300, y: 700, w: 480, h: 550 }], { ...SAFE, y1: LOW }), 1274, 'a caption on a chin goes down a little, not up over the head');
// placeOff (Konrad 2026-12-08, every genre): a line's captions in one shot hold one place off the face, even the ones it does not cover; a
// shot with no face keeps its caption where it was; a text never lands on another (fixed) that is up at the same time
{
  const shots = [{ t0: 0, dur: 3, start: 0, kind: 'video', faces: [{ x: 300, y: 700, w: 480, h: 550, t: 1.5 }] }, { t0: 3, dur: 2, start: 0, kind: 'video', faces: [] }];
  const cap = (t0, t1) => ({ x: 340, y: 1170, w: 400, h: 100, t0, t1 }), caps = [cap(0, 1), cap(1, 2), cap(2, 3), cap(3, 4)];
  assert.ok(!onFace(caps[0], facesIn(shots, 0, 1)) && onFace(caps[1], facesIn(shots, 1, 2)), 'only the middle caption is up while the face is seen');
  assert.deepEqual(placeOff(caps, shots).map(c => c.y), [1274, 1274, 1274, 1170]);
  assert.equal(placeOff([cap(1, 2)], shots, [{ x: 0, y: 1274, w: 1080, h: 80, t0: 0, t1: 3 }])[0].y, 1378, 'under the other text, still above LOW');
  // a genre's layers: the parts of one graphic move as one, furniture and what fills the frame stay, and the check finds nothing left
  const im = (w, h) => createCanvas(w, h), dressed = [{ image: im(400, 80), x: 340, y: 1100, t0: 1, t1: 2, group: 'strap' }, { image: im(300, 50), x: 390, y: 1115, t0: 1.1, t1: 2, group: 'strap' },
    { image: im(300, 84), x: 170, y: 1000, t0: 0, t1: 5, read: 'chrome' }, { image: im(1080, 1920), x: 0, y: 0, t0: 1, t1: 2 }];
  const { layers, boxes } = offFaces(dressed, shots);
  assert.deepEqual(layers.map(l => l.y), [1274, 1289, 1000, 0], 'strap moved as one under the chin; the mark and the card stay');
  assert.deepEqual([boxes.length, boxes.filter(b => b.chrome).length], [2, 1]);
  assert.deepEqual(onFaces({ placed: { shots, texts: [{ ...cap(1, 2), says: 'hi' }] } }), ['"hi" covers a face at 1.0 s'], 'T11 finds a text left on a face');
  assert.deepEqual(onFaces({ placed: { shots, texts: boxes.filter(b => !b.chrome) } }), [], 'T11: nothing left on a face');
  // a punch-in zooms the picture toward the face, so the face texts keep off is where the viewer sees it: bigger, and lower down
  const punched = framed({ kind: 'video', start: 0, faces: [{ x: 440, y: 600, w: 200, h: 270, t: 2 }], effects: [{ kind: 'punch', at: 1, hard: true }] }, {});
  assert.deepEqual(punched.map(f => [Math.round(f.y), Math.round(f.h)]), [[672, 302]]);
}

// dressing kit: animated pieces keep one frame size, entrances end exactly at rest, a card fills the frame
for (const seq of [bar({ frames: 10 }), counter({ from: 0, to: 120, frames: 12 }), typewriter('ROUND ONE', { size: 80 })]) assert.ok(seq.frames.length > 5 && seq.frames.every(c => c.width === seq.frames[0].width && c.height === seq.frames[0].height));
for (const [k, e] of Object.entries(ENTRANCES)) if (e) { const r = { x: 0, y: 0, s: 1, a: 1, ...e.pose(1, stamp('X').image, { x: 100, y: 100 }) }; assert.ok(Math.abs(r.x) < 1e-6 && Math.abs(r.y) < 1e-6 && Math.abs(r.s - 1) < 1e-6 && r.a >= 1, `${k} ends at rest`); }
assert.deepEqual([plainCard({ text: 'two hours later' }).width, plainCard({ text: '' }).height], [1080, 1920]);

// motion kit (motion.md): the curves start at 0 and end at 1, the eases never go back, back-out peaks where asked, the frame table holds
const near = (a, b, e = 0.002) => Math.abs(a - b) <= e, samples = (f, n = 400) => Array.from({ length: n + 1 }, (_, i) => f(i / n));
for (const [k, f] of Object.entries({ OUT, HIT, IN, MOVE, back: backOut(0.04), SETTLE, SPRING })) assert.ok(f(0) === 0 && f(1) === 1, `${k} runs from 0 to 1`);
for (const [k, f] of Object.entries({ OUT, HIT, IN, MOVE })) assert.ok(samples(f).every((v, i, a) => !i || v >= a[i - 1] - 1e-9), `${k} never goes back`);
assert.deepEqual(Array.from({ length: 7 }, (_, k) => +OUT(k / 6).toFixed(3)), [0, 0.523, 0.805, 0.934, 0.984, 0.998, 1], 'OUT per frame over 6 frames, as in motion.md');
assert.deepEqual(Array.from({ length: 7 }, (_, k) => +IN(k / 6).toFixed(3)), [0, 0.047, 0.163, 0.325, 0.521, 0.746, 1], 'IN per frame over 6 frames');
assert.ok(near(Math.max(...samples(backOut(0.04), 2000)), 1.04, 0.0005) && near(Math.max(...samples(backOut(0.15), 2000)), 1.15, 0.0005), 'back-out peaks at 1 + o');
assert.ok(SETTLE.frames === 12 && Math.max(...samples(SETTLE)) < 1.002 && SPRING.frames === 16 && near(Math.max(...samples(SPRING)), 1.046, 0.003), 'springs: SETTLE 12 frames and no visible overshoot, SPRING 16 frames at about 4.6 %');
assert.deepEqual([20, 60, 120, 200, 300, 500, 800, 1080, 1920].map(p => `${inFrames(p)}/${outFrames(p)}`), ['5/4', '6/4', '7/5', '7/5', '8/6', '9/6', '10/7', '10/7', '12/8'], 'entrance and exit frames by travel');
{
  const img = createCanvas(1080, 236), pose = (k, p, l = {}) => ({ x: 0, y: 0, s: 1, a: 1, ...ENTRANCES[k].pose(p, img, { x: 0, y: 760, ...l }, moveOf({ enter: k, image: img, x: 0, y: 760, ...l }, 'enter').n) });
  assert.ok(near(Math.max(...samples(p => pose('pop', p).s)), 1.03, 0.001), 'pop overshoots 3 % on scale, no more');
  assert.ok(pose('slam', 0).s === 1.4 && Math.min(...samples(p => pose('slam', p).s)) >= 0.98, 'slam lands from 1.4 times its size and dips under 2 % as it settles');
  for (const from of ['left', 'right', 'top', 'bottom']) assert.ok(samples(p => pose('slide', p, { from })).every(r => (from === 'left' ? r.x <= 0 : from === 'right' ? r.x >= 0 : from === 'top' ? r.y <= 0 : r.y >= 0)), `a full-width band sliding from the ${from} never passes its place (no edge gap)`);
  assert.deepEqual(['cut', 'fade', 'pop', 'slam', 'rise', 'band'].map(enter => contactOf({ enter, image: img, t0: 1, t1: 2 })), [0, 0, 2, 2, 3, 3], 'contact frames: slam 2, pop 2, rise 3, band 3');
  assert.ok(near(soundTime({ enter: 'slam', image: img, t0: 1 }), 1 + 2 / 30, 1e-9) && near(soundTime({ frames: [img], soundAt: 5, t0: 1 }), 1 + 5 / 30, 1e-9) && soundTime(tint('flash', { t0: 2 })) === 2, 'a sound fires on the contact frame');
  assert.equal(moveOf({ enter: { kind: 'rise', frames: 9, dist: 24 }, image: img }, 'enter').n, 9, 'an entrance can be tuned by itself');
  // exits: a 4-frame fade by default, nothing on a cut or at the end, nothing while a genre's own frames still play, nothing for a
  // full-frame card (its end is a cut), 'cut' when asked
  const L = { image: img, t0: 1, t1: 2.5 }, cuts = [0, 2.5, 4], card = createCanvas(1080, 1920);
  assert.deepEqual([exitOf(L, { cuts: [0, 4], total: 6 }), exitOf(L, { cuts, total: 6 }), exitOf({ ...L, t1: 6 }, { cuts: [0], total: 6 }), exitOf({ ...L, exit: 'cut' }), exitOf({ ...L, exit: 'rise' }, { cuts }), exitOf({ frames: [img, img, img], t0: 1, t1: 1.1 }, { total: 6 }), exitOf({ ...L, image: card }, { total: 6 }), exitOf({ ...L, image: card, exit: 'fade' })], ['fade', null, null, null, 'rise', null, null, 'fade']);
}
{
  const dir = await mkdtemp(path.join(os.tmpdir(), 'rushes-kit-')), img = text('THE BIG JOB', { size: 80, tracking: 0.05 });
  const a = await layerSprite(path.join(dir, 'a'), { image: img, enter: 'rise', x: 100, y: 800, t0: 1, t1: 2 }, { win: 30, exit: 'fade' });
  assert.deepEqual([a.intro, a.exit, (await readdir(dir)).length], [7, 4, 12], 'an image layer: 7 frames in, one at rest, 4 out');
  const b = await layerSprite(path.join(dir, 'b'), { frames: Array.from({ length: 12 }, () => createCanvas(40, 40)), loop: true, x: 0, y: 0, t0: 0, t1: 1 }, { win: 20, exit: { kind: 'rise', frames: 5 } });
  assert.deepEqual([b.intro, b.exit, b.cycle, b.padY > 0], [14, 5, 0, true], 'a loop that leaves plays out over its window, then its exit');
  const c = await layerSprite(path.join(dir, 'c'), { image: img, enter: 'slam', x: 100, y: 800, t0: 1, t1: 1.3 }, { win: 9, exit: 'fade' });
  assert.equal(c.exit, 0, 'no exit when the window has no room left after the entrance');
  await rm(dir, { recursive: true, force: true });
}
// drawing kit: tracking, one outline with room between letters, a redraw for track and type, a plate padded by the rule, a stamp printed by hand
{
  const plain = text('CASE', { size: 100 }), tracked = text('CASE', { size: 100, tracking: 0.1 }), outlined = text('CASE', { size: 100, outline: 0.07 });
  assert.ok(tracked.width - plain.width >= 35 && outlined.width > plain.width, 'tracking and an outline widen the word');
  assert.ok(tracked.redraw({ chars: 2 }).width < tracked.width && tracked.redraw({ spacing: 20 }).width > tracked.width && tracked.redraw({ spacing: 20 }).size === tracked.size, 'redrawn typed in part or wider, at the same size');
  const p = plate('A WITNESS', { size: 48, weight: '700' }, { tab: '#e8322b' });
  assert.ok(near(p.height, Math.round(48 * 1.2) + 2 * 16, 2), 'a plate is its line plus a third of the size above and below');
  const r1 = stamp('UNSOLVED', { rough: true }).image, r2 = stamp('UNSOLVED', { rough: true }).image, smooth = stamp('UNSOLVED').image, px = c => c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  assert.ok(Buffer.from(px(r1)).equals(Buffer.from(px(r2))) && !(r1.width === smooth.width && Buffer.from(px(r1)).equals(Buffer.from(px(smooth)))), 'a rough stamp differs from a clean one and is the same every time');
  // a genre's layouts: the same roll deals the same, other rolls other orders, never one layout twice in a row; ink is what shows
  const dealt = Array.from({ length: 12 }, (_, i) => deal(`roll${i}|stamp`, 3, 7).join(''));
  assert.ok(dealt[0] === deal('roll0|stamp', 3, 7).join('') && new Set(dealt).size > 1 && dealt.every(d => [...d].every((v, i) => !i || v !== d[i - 1])), dealt.join(' '));
  const caps = text('WANTED', { font: 'League Gothic', weight: '400', size: 200 }), capsInk = inkOf(caps);
  assert.ok(capsInk.cy < caps.height / 2 - 15 && capsInk.h > 130 && capsInk.h < 160, `capitals ride high in their line box: ${JSON.stringify(capsInk)}`);
}
// staging and tints: parts of one graphic 2 frames apart count once; unrelated entrances 2 frames apart are reported; a flash on the
// leader's contact frame is its accent; at most 3 flashes a reel, 1 s apart; tints become ffmpeg filters that are off outside their window
{
  const img = createCanvas(10, 10), at = (t0, more) => ({ image: img, x: 0, y: 0, t0, t1: t0 + 1, ...more });
  const parts = stagger([at(2, { enter: 'wipe' }), at(2, { enter: 'rise' }), at(2, { enter: 'rise' })]);
  assert.deepEqual(parts.map(p => Math.round(p.t0 * 30)), [60, 62, 64]);
  assert.equal(crowded(parts).length, 0, 'parts of one graphic are one entrance');
  assert.equal(crowded([at(3, { enter: 'slam' }), at(3 + 2 / 30, { enter: 'pop' })]).length, 1, 'two unrelated entrances 2 frames apart are reported');
  assert.equal(crowded([at(3, { enter: 'slam' }), tint('flash', { t0: 3 + 2 / 30 })]).length, 0, 'a flash on the slam contact frame is its accent');
  const warn = console.warn;
  console.warn = () => {};
  const kept = capFlashes([0.5, 1.2, 1.9, 3, 5, 7].map(t0 => tint('flash', { t0, amount: 0.9 })));
  console.warn = warn;
  assert.deepEqual(kept.map(k => [k.t0, k.amount]), [[0.5, 0.45], [1.9, 0.45], [3, 0.45]], 'three flashes at most, 1 s apart, 0.45 at most');
  const f = tintFilters([tint('flash', { t0: 1 }), tint('dim', { t0: 2, t1: 4 }), tint('grey', { t0: 5 }), tint('vignette', { t0: 3, t1: 2 })], 6);
  assert.ok(f.length === 5 && f.slice(0, 3).every(x => x.startsWith('drawbox')) && /^eq=contrast=.*enable='between\(t,2,4\)'/.test(f[3]) && /enable='between\(t,5,6\)'/.test(f[4]), 'tints as filters, each on only in its window');
}

// senses in the reel: a quote must be something heard, chatted or written in the roll; the writer sees heard, faces and the chat
const heardRoll = usable.map(i => (i.id === 'c03' ? { ...i, desc: { ...i.desc, heard: [{ t0: 2.3, t1: 3.8, text: 'You drum hog.' }], faces: [{ t0: 16.5, t1: 18.5, what: 'tips their head back, mouth open', funny: 4 }], sounds: [{ label: 'laughter', t0: 8, t1: 9, conf: 0.8 }] } } : i.id === 'c01' ? { ...i, desc: { ...i.desc, kind: 'screenshot', said_in_chat: ["You'll never finish that"] } } : i));
assert.deepEqual(lint(cap1('someone yells "you drum hog"'), heardRoll, { silent: true }), []);
assert.deepEqual(lint(cap1('someone said “You’ll never finish that.”'), heardRoll, { silent: true }), [], 'curly quotes and apostrophes still match the chat');
assert.match(lint(cap1('someone yells "get out of my house"'), heardRoll, { silent: true }).join(), /nobody in the roll said or wrote that/);
for (const want of [/"said_in_chat":\["You'll never finish that"\]/, /"heard":\[\{"t0":2\.3,"t1":3\.8,"text":"You drum hog\."\}\]/, /"sounds":\["8-9 s laughter"\]/, /"faces":\[\{"t0":16\.5/]) assert.match(brief(heardRoll, styles.reality).text, want);
// a per-beat label only for a style that declares one; repair caps it, lint checks it like any line
assert.equal(planSchema(styles.recap).shape.beats.element.shape.label, undefined);
const lab = repair({ premise: '', sub: 'x', title: '', end_card: '', beats: [{ say: 'a', text: '', label: 'Homo percussor nocturnus maximus magnificus rex', hold: 2, shots: [{ item: 'c01', start: 0 }] }] }, usable, { label: true });
assert.equal(lab.beats[0].label, 'Homo percussor nocturnus maximus magnificus rex'.split(' ').slice(0, 6).join(' '));
assert.match(lint({ ...lab, beats: [{ ...lab.beats[0], label: 'the bald one' }] }, usable, {}).join(), /\(label\): mentions how someone looks/);
assert.match(lint({ ...lab, beats: [{ ...lab.beats[0], label: 'Homo nasalis' }] }, usable, {}).join(), /mentions how someone looks \("nasalis"\)/, 'a Latin name built from a nose');
// looks outside quotes too: a size or a filter's distortion on a face, a body or clothes; what someone does with their face or arms is fine
const looksIn = say => lint({ title: '', end_card: '', beats: [{ say, text: '', hold: 2, shots: [{ item: 'c01', start: 0 }] }] }, usable, {}).some(x => /how someone looks/.test(x));
assert.deepEqual(['Round one. Stretched face.', 'Wide-eyed filter stare!', 'Someone in a huge hoodie.', 'The filter gives them giant eyes.', 'Their face looks stretched.', 'Homo filtratus.'].filter(s => !looksIn(s)), []);
assert.deepEqual(['They spread their arms wide.', 'They stretched their arms.', 'One of them pulls a face at the camera.', 'Someone wearing a face filter.', 'A huge cake arrives.', 'They hold a small book in their hands.'].filter(looksIn), []);
assert.deepEqual(lint({ ...lab, beats: [{ ...lab.beats[0], label: 'Homo percussor' }] }, usable, {}), []);

// a line that copies one of the style's own example lines is caught; templates, terms and what the roll's own notes say are not examples
const exOutline = `- The hook: say exactly "Previously, on <Name>'s week..." and nothing else (or "Exhibit A is" an object).\n- Middle beats, flat ("The kettle was not consulted. The kettle stayed.", "one of them", "Two hours later").\n\nModel lines from other rolls (never reuse): "A raccoon declares war on the bins at seven in the evening."`;
const exStyle = { ...styles.reality, outline: exOutline, subs: [{ id: 'x', name: 'x', shape: '' }] };
const ex = brief(usable, exStyle).limits;
assert.ok(['The kettle was not consulted. The kettle stayed.', 'A raccoon declares war on the bins at seven in the evening.'].every(e => ex.examples.includes(e)) && !ex.examples.some(e => /Previously|Exhibit A is$|one of them|Two hours/.test(e)), ex.examples.join(' / '));
const copied = say => lint({ title: '', end_card: '', beats: [{ say, text: '', hold: 2, shots: [{ item: 'c01', start: 0 }] }] }, usable, ex).some(x => /copies the style's example/.test(x));
assert.deepEqual(['The kettle was not consulted. The kettle stayed.', 'Then a raccoon declaring war on the bins at seven in the evening.'].map(copied), [true, true], 'word for word, loosely');
assert.deepEqual(['The kettle was not asked.', 'Previously, on Sam\'s week.', 'Exhibit A is a sock.', 'Two hours later, one of them sits.'].map(copied), [false, false, false, false]);

// the reel lands on the funny face: a shot pointed near it shows it; with a freeze in the shot, the face's middle is on the freeze frame
const faceClip = { ...clip, id: 'v3', hasAudio: true, desc: desc({ kind: 'video', faces: [{ t0: 16.5, t1: 18.5, what: 'tips head back', funny: 4 }, { t0: 3, t1: 4, what: 'small', funny: 1 }], sounds: [{ label: 'laughter', t0: 8, t1: 9, conf: 0.8 }] }) };
assert.equal(onMoment(faceClip, 16.5, 16.5, 2), 16.5, 'already on screen: unchanged');
assert.equal(onMoment(faceClip, 15, 15, 1.5), 17.5 - 0.5, 'brought into the shot');
assert.equal(onMoment(faceClip, 16.5, 16.5, 3, 1.2), 17.5 - 1.2, 'the face middle lands on the freeze');
assert.equal(onMoment(faceClip, 7, 6.5, 2), 7.7, 'a laugh is a moment too');
assert.equal(onMoment(faceClip, 3, 3, 0.5), 3, 'a face scored 1 is not worth moving for');
const frozen = timeline({ title: '', end_card: '', beats: [{ say: 'h', text: '', hold: 2, shots: [{ item: 'c01', start: 0 }] }, { say: 'x', text: '', hold: 2, shots: [{ item: 'v3', start: 16.5 }], effects: [{ kind: 'freeze', at: -1 }, { kind: 'punch', at: -1 }] }, { say: 'y', text: '', hold: 2, shots: [{ item: 'c01', start: 0 }] }] }, [...items, faceClip], [1, 2, 1].map(dur => ({ file: 'v.wav', dur, rate: 24000, age: 1 })), styles.reality.look, null).shots[1];
assert.ok(Math.abs(frozen.start + frozen.effects.find(e => e.kind === 'freeze').at - 17.5) < 0.01, 'the freeze frame is the middle of the face moment');
// a payoff face at the very end of its clip: the freeze's hold needs no footage, so the clip is not pulled back off the face
const endFace = { ...faceClip, id: 'v4', dur: 15.3, desc: desc({ kind: 'video', best_start: 14, moments: [{ t0: 9, t1: 11, what: 'a' }, { t0: 14, t1: 15.3, what: 'leans in' }], faces: [{ t0: 14, t1: 15.3, what: 'leans in, mouth open', funny: 4 }] }) };
const ko = timeline({ title: '', end_card: '', beats: [{ say: 'h', text: '', hold: 2, shots: [{ item: 'c01', start: 0 }] }, { say: 'x', text: '', hold: 2, shots: [{ item: 'v4', start: 14 }], effects: [{ kind: 'freeze', at: -1 }] }] }, [...items, endFace], [1, 0.5].map(dur => ({ file: 'v.wav', dur, rate: 24000, age: 1 })), styles.fight.look, null).shots.at(-1);
assert.ok(Math.abs(ko.start + ko.effects.find(e => e.kind === 'freeze').at - 14.65) < 0.01, `freeze frame at ${ko.start} + ${ko.effects[0].at}`);
// every genre's freeze stays inside its clip's footage, off its last three frames, however late the line's last word falls
const short = { ...faceClip, id: 'v5', dur: 3, desc: desc({ kind: 'video' }) };
const late = timeline({ title: '', end_card: '', beats: [{ say: 'h', text: '', hold: 2, shots: [{ item: 'c01', start: 0 }] }, { say: 'x', text: '', hold: 2, shots: [{ item: 'v5', start: 1 }], effects: [{ kind: 'freeze', at: -1 }] }] }, [...items, short], [1, 4].map(dur => ({ file: 'v.wav', dur, rate: 24000, age: 1 })), styles.fight.look, null).shots.at(-1);
assert.ok(late.start + late.effects[0].at <= 3 - 3 / 30 + 1e-6, `freeze frame at ${late.start} + ${late.effects[0].at} in a 3 s clip`);
// fight's result frame: back on the last face seen up to 0.6 s before
for (const [at, boxes, want] of [[2.5, [{ t: 4 }], 2], [2.5, [{ t: 3.5 }], 2.5]]) {
  const fl = { shots: [{ kind: 'video', t0: 0, dur: 2 }, { kind: 'video', b: 1, t0: 2, dur: 4, clip: 5, start: 2, boxes, effects: [{ kind: 'freeze', at }] }], music: [], fx: [] };
  styles.fight.mix(fl, { beats: [{ say: '' }, { say: '' }] });
  assert.ok(Math.abs(fl.shots[1].effects[0].at - want) < 0.01, `fight freeze ${at} → ${fl.shots[1].effects[0].at}`);
}
// face boxes from ingest become plain boxes, background faces are dropped, and a box keeps the second it was seen at
assert.deepEqual(faceBoxes([{ t: 1.5, boxes: [[0.1, 0.2, 0.3, 0.4], [0.8, 0.8, 0.02, 0.03]] }]), [{ x: 0.1, y: 0.08, w: 0.3, h: 0.54, t: 1.5 }], 'grown upward for the hair');
assert.equal(screenBoxes(faceBoxes([{ t: 9, boxes: [[0.1, 0.2, 0.3, 0.4]] }]), 1080, 1920, 0, 2).length, 0, 'a face seen outside the shot is left out');
// a photo with names to hide carries its blur boxes into the cut, as one filter chain per box
const chatShot = timeline({ title: '', end_card: '', beats: [{ say: 'x', text: '', hold: 2, shots: [{ item: 'n1', start: 0 }] }] }, [{ id: 'n1', kind: 'photo', dur: 0, file: 'n.png', text: [{ s: 'Avery', w: [['Avery', 0.02, 0.06, 0.1, 0.2]] }], desc: desc({ redact: ['Avery'] }) }], [{ file: 'v.wav', dur: 1, rate: 24000, age: 1 }], styles.reality.look, null).shots[0];
assert.ok(chatShot.blur.length === 1 && chatShot.blur[0].x < 0.02 && /crop=iw\*0\.\d+.*gblur.*overlay/.test(blurOf(chatShot.blur)));
assert.deepEqual(timeline({ title: '', end_card: '', beats: [{ say: 'x', text: '', hold: 2, shots: [{ item: 'n1', start: 0 }] }] }, [{ id: 'n1', kind: 'photo', dur: 0, file: 'n.png', desc: desc({ redact: ['Avery'] }) }], [{ file: 'v.wav', dur: 1, rate: 24000, age: 1 }], styles.reality.look, null).shots[0].blur, [{ x: 0, y: 0, w: 1, h: 1 }], 'a name that cannot be found blurs the whole picture');
// a chat is drawn as our own thread instead of the screenshot: a card shot carrying its lines; bubbles pop in one by one inside the safe area
const chatRoll = [{ id: 'n2', kind: 'photo', dur: 0, file: 'n.png', desc: desc({ kind: 'screenshot', said_in_chat: ['bet the kite stays on the ground', 'watch me \u{1FA81}', 'see https://x.y'] }) }];
const drawn = timeline({ title: '', end_card: '', beats: [{ say: 'x', text: '', hold: 2, shots: [{ item: 'n2', start: 0 }] }] }, chatRoll, [{ file: 'v.wav', dur: 2, rate: 24000, age: 1 }], styles.reality.look, null).shots[0];
assert.deepEqual([drawn.kind, drawn.card.kind, drawn.item, drawn.blur], ['card', 'chat', 'n2', undefined]);
const inSafe = ls => ls.every((l, k) => l.y >= SAFE.y0 && l.y + l.image.height <= SAFE.y1 && l.x >= SAFE.x0 && l.x + l.image.width <= SAFE.x1 && (!k || l.t0 >= ls[k - 1].t0));
const thread = chatThread(drawn.card.lines, { t0: drawn.t0, dur: drawn.dur });
assert.ok(thread.length === 3 && inSafe(thread) && thread[2].t0 > thread[1].t0, 'the label and two bubbles, one after the other; a link is never drawn');
assert.ok(inSafe(chatThread(Array(30).fill('a long message that wraps over two lines at least'), { dur: 3 })), 'a long thread shrinks and drops its first lines');

// nature's species card: in the lower left just above the subtitles; never across a face's eyes (under them, shrunk, or under the subtitles)
const card = createCanvas(500, 110), eyeBand = f => [f.y + f.h * 0.18, f.y + f.h * 0.5], crossesEyes = (c, f) => c.y < eyeBand(f)[1] && c.y + c.image.height > eyeBand(f)[0];
assert.equal(placeCard(card, [], 1100).y, 990, 'no faces: right above the subtitles');
for (const f of [{ x: 100, y: 400, w: 880, h: 1100 }, { x: 100, y: 700, w: 880, h: 1100 }, { x: 0, y: 650, w: 1080, h: 700 }]) { const c = placeCard(card, [f], 1100); assert.ok(!c || !crossesEyes(c, f), JSON.stringify([f, c?.y])); }
// nature's species card says the hour the way the narrator does (hourOf)
assert.deepEqual(['2026-11-30T21:51', '2026-12-01T19:01', '2026-12-01T07:44'].map(observed), ['observed Monday, 10 PM', 'observed Tuesday, 7 PM', 'observed Tuesday, 7 AM']);
assert.deepEqual(['2026-11-30T21:51', '2026-12-01T19:01', '2026-12-01T07:44'].map(t => hourOf(t).toUpperCase()), ['10 PM', '7 PM', '7 AM']);

// THE STORY (2026-12-01). A made-up roll: ladder practice on Monday night, a friend's doubt the next morning, a dog and a pizza
// in between, and the climb on Tuesday evening. Two plans written the way the writer should: both pass every check.
const roll = [
  { id: 'a1', kind: 'video', dur: 30, file: 'a.mov', taken: '2026-11-23T21:05', epoch: 1, origin: 'camera', desc: desc({ kind: 'video', moments: [{ t0: 4, t1: 12, what: 'climbs two rungs and stops' }] }) },
  { id: 'a2', kind: 'photo', dur: 0, file: 'b.png', taken: '2026-11-24T07:40', epoch: 2, origin: 'screenshot', desc: desc({ kind: 'screenshot', said_in_chat: ['That ladder is too tall'] }) },
  { id: 'a3', kind: 'photo', dur: 0, file: 'c.jpg', taken: '2026-11-24T12:10', epoch: 3, origin: 'camera', desc: desc() },
  { id: 'a4', kind: 'photo', dur: 0, file: 'd.jpg', taken: '2026-11-24T15:30', epoch: 4, origin: 'camera', desc: desc() },
  { id: 'a5', kind: 'video', dur: 40, file: 'e.mov', taken: '2026-11-24T18:55', epoch: 5, origin: 'camera', desc: desc({ kind: 'video', moments: [{ t0: 3, t1: 30, what: 'steady climbing' }, { t0: 35, t1: 39, what: 'reaches the top and waves' }] }) },
];
const beat = (role, link, say, shots, more = {}) => ({ role, link, who: '', sfx: [], say, text: '', hold: 2, shots: shots.map(([item, start]) => ({ item, start })), label: '', ...more });
const recapPlan = { premise: 'A friend says the ladder is too tall, and that evening someone climbs it.', spine: ['a1', 'a2', 'a5'], sub: 'previously', title: 'The Ladder', end_card: '', beats: [
  beat('hook', '', "Previously, on Sam's week...", [['a5', 4]]),
  beat('setup', '', 'Monday, 9 pm. Ladder practice.', [['a1', 4]], { label: 'the climber' }),
  beat('turn', 'but', 'Next morning, a friend writes: "That ladder is too tall."', [], { hold: 4.5, card: { kind: 'text', text: '"That ladder is too tall"' } }),
  beat('montage', '', '', [['a3', 0], ['a4', 0]], { hold: 1.4 }),
  beat('payoff', 'therefore', 'Coming up: the ladder—', [['a5', 32.5]]),
] };
const caseStyle = styles.truecrime, recapStyle = styles.reality;
const lr = brief(roll, recapStyle, { owner: 'Sam' }).limits;
const fixedRecap = repair(recapPlan, roll, lr);
assert.deepEqual([fixedRecap.spine, fixedRecap.beats.map(b => b.role).join(' '), fixedRecap.beats.at(-1).shots[0].start], [['a1', 'a2', 'a5'], 'hook setup turn montage payoff', 32.5], 'the payoff keeps a 2.5 s lead-in before its moment');
assert.deepEqual(lint(fixedRecap, roll, lr), [], 'a wordless montage, a "Monday, 9 pm." stamp and "next morning" across the montage are all fine');
const casePlan = { premise: 'A friend says the ladder is too tall, and that evening someone climbs it.', spine: ['a1', 'a2', 'a5'], sub: 'case', title: 'The Ladder', end_card: '', beats: [
  beat('hook', '', 'This recording begins at 7 pm on a Tuesday.', [['a5', 5]]),
  beat('setup', '', '', [], { card: { kind: 'casefile', text: 'Case file: the ladder' } }),
  beat('setup', '', 'At 9 pm the night before, someone was practising.', [['a1', 4]], { effects: [{ kind: 'punch', at: -1 }] }),
  beat('turn', 'but', 'The next morning, a friend wrote: "That ladder is too tall."', [['a2', 0]], { hold: 5 }),
  beat('payoff', 'therefore', 'Eleven hours later, this was recorded.', [['a5', 33]]),
] };
const lc = brief(roll, caseStyle, { owner: 'Sam' }).limits;
assert.deepEqual(lint(repair(casePlan, roll, lc), roll, lc), [], 'a silent case file card and a quoted chat are fine');
assert.deepEqual([roll, roll.filter(i => i.id !== 'a2')].map(r => caseStyle.fits(r)).map(f => [f.ok, f.sub]), [[true, 'case'], [false, 'record']], 'true crime takes the case only with a thread to follow (a chat before a clip), else its plain record');
// ...and each story rule catches the plan that breaks it
const broken = (edit, lim = lr) => lint(edit(structuredClone(fixedRecap)), roll, lim).join('\n');
assert.match(broken(p => { p.beats[1].shots = [{ item: 'a3', start: 0 }]; return p; }), /beat 2: shows a3, which is not on the spine/);
assert.match(broken(p => { p.spine = ['a1', 'a2', 'a5', 'a3', 'a4']; return p; }), /the spine has 5 items\. Tell the story with 3 at most/);
assert.match(broken(p => { p.beats[3].say = 'Meanwhile, lunch.'; return p; }), /the montage has words/);
assert.match(broken(p => { p.beats.splice(1, 0, structuredClone(p.beats[3])); return p; }), /2 beats are montages/);
assert.match(broken(p => { p.beats[1].role = 'setup'; p.beats[3].role = 'setup'; return p; }), /beat 4: has no spoken line/, 'a wordless beat must be the montage, a card or a chat');
assert.doesNotMatch(broken(p => { p.beats[2] = beat('turn', 'but', '', [['a2', 0]]); return p; }), /no spoken line/, 'a chat may be read in silence');
assert.doesNotMatch(broken(p => { p.beats[2].say = 'At 7 am, a friend writes: "That ladder is too tall."'; return p; }), /picture was taken/, "a chat card's time is the chat's own");
// repair: an over-long plan loses its montage first, then a beat off the spine; the payoff's start may lead its moment by 3 s, no more
const tooLong = repair({ ...recapPlan, beats: [...recapPlan.beats.slice(0, 2), beat('setup', 'but', 'Then lunch.', [['a3', 0]]), ...recapPlan.beats.slice(2)] }, roll, { ...lr, maxBeats: 4 });
assert.deepEqual(tooLong.beats.map(b => b.role), ['hook', 'setup', 'setup', 'turn', 'payoff'].filter((_, i) => i !== 2), 'the montage and the off-spine beat went, the story stayed');
assert.equal(repair({ ...recapPlan, beats: [...recapPlan.beats.slice(0, 4), beat('payoff', 'therefore', 'x', [['a5', 31]])] }, roll, lr).beats.at(-1).shots[0].start, 34.5);
// examples: a time stamp in an outline is not a line anyone can copy
assert.deepEqual(examplesOf('Say the time first ("Monday, 10 pm.") or ("7pm, Friday."), then a line ("A bold third coffee.").'), ['A bold third coffee.']);
// the slop patterns, as code: each catches its line and lets the plain line beside it through; quoted words are never checked;
// "nobody" is fine once a reel, and an honest negation always
const slopIn = (roll, ...says) => lint({ title: '', end_card: '', beats: says.map(say => ({ say, text: '', hold: 2, shots: [{ item: 'c01', start: 0 }] })) }, roll, {}).filter(x => / is a | sentences\. |names "/.test(x)).length;
const said = (...says) => slopIn(usable, ...says);
for (const [bad, good] of [
  ['They play it like a machine.', 'I would like a ladder.'],
  ['No dog on this one. No pizza either.', 'No way! They paddle for an hour.'],
  ["It wasn't a nap. It was a plan.", 'The paddling did not stop.'],
  ['They brought a ladder, a dog, and a pizza.', "Yeah, it's me, and I need a ladder."],
  ['Pizza, dogs, ladders.', 'Monday, 10 pm, and the ladder comes out.'],
  ['They start — then they stop.', 'Coming up: the ladder—'],
  ['The cat audits the desk.', 'The cat walks across the desk at the audition.'],
  ['A bold choice at 9 am.', 'A third coffee at 9 am.'],
  ['I have seen worse.', 'They finished at last.'],
  ['A new dog. Big plans. Long night.', 'Peter, stop. Just stop.'],
  ['Wednesday, 9 am. A ladder on a wall. Get it.', 'Wednesday, 9 am. Practice.'],
  ['Got a job. The ladder. Bring rope.', 'Okay, read it. Then call me.'],
  ['Stretch out the sleeves.', 'Stretch out the arms.'],
]) assert.deepEqual([said(bad), said(good)], [1, 0], `${bad} / ${good}`);
assert.deepEqual([said('Nobody moved.', 'Everyone stayed.'), said('Nobody moved.', 'They stayed.'), said('The kettle did not boil.', 'The cat never left.')], [1, 0, 0]);
assert.equal(said('And zen... no. I cannot.'), 0, 'a pause is not a full stop');
assert.equal(slopIn([{ ...items[0], desc: desc({ summary: 'A graduation ceremony on a stage.' }) }], 'Then the graduation ceremony.'), 0, 'a ceremony the notes name is a ceremony');
const argued = lint({ title: '', end_card: '', beats: [{ who: 'ann', say: 'Bo, the cat audits the desk!', text: '', hold: 2, shots: [{ item: 'c01', start: 0 }] }, { who: 'bo', say: 'Wait—Ann, nobody asked you!', text: '', hold: 2, shots: [{ item: 'c01', start: 0 }] }] }, usable, { cast: ['ann', 'bo'] });
assert.deepEqual(argued.filter(x => / is a /.test(x)), [], "a cartoon's wrong theory may give a cat a human job, and an argument interrupts and retorts");
// the premise is checked like a line and kept to 16 words; the payoff clip only opens, leads into and is the payoff; the middle keeps
// time order; a day or an hour in two lines at most
assert.match(broken(p => { p.premise = 'A friend says the ladder is too tall, a dog sleeps, a pizza arrives, and that evening someone climbs it.'; return p; }), /the premise: .*a list of three[\s\S]*the premise is 20 words/);
assert.match(broken(p => { p.premise = 'A friend doubts his ladder, so that evening someone climbs it.'; return p; }), /the premise: says "his"/);
assert.match(broken(p => { p.beats[1].shots = [{ item: 'a5', start: 4 }]; return p; }), /beat 2: shows a5, the payoff's clip/);
assert.match(broken(p => { p.beats = [0, 3, 1, 2, 4].map(i => p.beats[i]); return p; }), /beat 3: shows a1, taken before the item of the beat before it/);
assert.match(broken(p => { p.beats[2].say = 'At 7 am Tuesday, a friend writes: "That ladder is too tall."'; p.beats[4].say = 'Coming up: Tuesday at 7 pm—'; return p; }), /3 lines say a day or an hour/);

// music: a list gives each roll one track (the same every time) spread evenly over it, a rare one about one roll in ten; a missing file is skipped
const list = ['a', 'b', 'c', 'd'].map(f => ({ file: `${f}.m4a` })).concat({ file: 'r.m4a', rare: true });
const tally = has => Array.from({ length: 1000 }, (_, i) => pickBed(list, `roll-${i}`, has)?.file).reduce((n, f) => ({ ...n, [f]: (n[f] ?? 0) + 1 }), {});
const all = tally(), noB = tally(b => b.file !== 'b.m4a');
assert.ok(['a', 'b', 'c', 'd'].every(f => all[`${f}.m4a`] > 180 && all[`${f}.m4a`] < 270) && all['r.m4a'] > 60 && all['r.m4a'] < 140, JSON.stringify(all));
assert.ok(!noB['b.m4a'] && !noB.undefined && ['a', 'c', 'd'].every(f => noB[`${f}.m4a`] > 240), JSON.stringify(noB));
assert.equal(pickBed(list, 'roll-7').file, pickBed(list, 'roll-7').file);
assert.equal(pickBed([{ file: 'x.m4a', rare: true }], 'any').file, 'x.m4a', 'a list of rare tracks only still plays');
assert.equal(pickBed({ file: 'one.m4a' }, 'any').file, 'one.m4a', 'one track is a list of one');
assert.equal(pickBed([{ file: 'gone.m4a' }], 'any', () => false), undefined);
// every bed is committed or fetched by tools/get-music.sh into local/, and a fresh clone (no local/) still has a track for every style
const engine = fileURLToPath(new URL('.', import.meta.url)), beds = JSON.parse(readFileSync(path.join(engine, 'assets', 'music', 'beds.json'), 'utf8'));
for (const [k, b] of Object.entries(beds)) {
  for (const x of [b].flat().filter(x => !x.stems)) assert.ok(x.file.startsWith('local/') ? readFileSync(path.join(engine, 'tools', 'get-music.sh'), 'utf8').includes(` ${x.file} `) : existsSync(path.join(engine, 'assets', 'music', x.file)), `${k}: ${x.file}`);
  assert.ok(pickBed(b, 'fresh', x => x.file && !x.file.startsWith('local/'))?.file, `${k} has a committed track`);
}
// stem beds: a stack whose folder is missing is skipped, and then the genre's fallback tracks play; with a stack there they never do
{
  const list = [{ stems: 'A', bpm: 90 }, { stems: 'B', bpm: 100 }, { file: 'old.m4a', fallback: true }];
  const picks = has => new Set(Array.from({ length: 200 }, (_, i) => { const b = pickBed(list, `roll-${i}`, has); return b?.stems ?? b?.file; }));
  assert.deepEqual([...picks(() => true)].sort(), ['A', 'B']);
  assert.deepEqual([...picks(x => x.stems !== 'B')], ['A']);
  assert.deepEqual([...picks(x => !x.stems)], ['old.m4a'], 'no stems on the server: the old track');
}
// the arrangement: the same roll keeps its own, plain is most rolls, every other comes up; the drums wait for the first cut after the
// hook (on the music's nearest beat), the build's bass for bar 2; no hook: bar 2
{
  const bed = { stack: 'T', bpm: 120, stems: ['bass', 'drums', 'others', 'percussion'].map(role => ({ role })) };
  const tl = { shots: [{ hook: true, b: 0, t0: 0 }, { hook: true, b: 0, t0: 0.8 }, { b: 1, t0: 3.1 }, { b: 2, t0: 5 }] };
  const n = Array.from({ length: 1000 }, (_, i) => arrange(bed, tl, `roll-${i}`).arrangement).reduce((m, a) => ({ ...m, [a]: (m[a] ?? 0) + 1 }), {});
  assert.ok(n.plain > 520 && n.plain < 680 && Object.keys(ARRANGEMENTS).every(a => n[a] > 50), JSON.stringify(n));
  assert.deepEqual(arrange(bed, tl, 'roll-3'), arrange(bed, tl, 'roll-3'));
  assert.deepEqual(arrange(bed, tl, 'x', 'drums-late').entries, { bass: 0, drums: 3, others: 0, percussion: 3 });
  assert.deepEqual(arrange(bed, tl, 'x', 'build').entries, { bass: 2, drums: 3, others: 0, percussion: 3 });
  assert.deepEqual(arrange(bed, tl, 'x', 'drop-in').entries, { bass: 0, drums: 0, others: 3, percussion: 0 });
  assert.deepEqual(arrange(bed, { shots: [{ b: 0, t0: 0 }] }, 'x', 'drums-late').entries.drums, 2);
  assert.throws(() => arrange(bed, tl, 'x', 'nope'), /no arrangement/);
}
// the stem mix: three sine stems looped to the reel's length, the drums silent until their entry and there after it
{
  const { mixGraph } = await import('./lib/render.mjs'), { ffmpeg, probe } = await import('./lib/ff.mjs');
  const dir = await mkdtemp(path.join(os.tmpdir(), 'rushes-stems-'));
  for (const [role, hz] of [['bass', 110], ['drums', 4000], ['others', 440]]) await ffmpeg(['-f', 'lavfi', '-i', `sine=f=${hz}:d=2:r=44100`, '-ac', '2', path.join(dir, `${role}.wav`)]);
  const bed = await stemBed({ stems: 'T', bpm: 120 }, dir), tl = { total: 5, fx: [], music: [], talk: [], riser: null, layers: [], vos: [], shots: [{ hook: true, b: 0, t0: 0 }, { b: 1, t0: 2.1 }] };
  bed.arrange = arrange(bed, tl, 'x', 'drums-late');
  assert.ok(bed.gain > 0 && bed.arrange.entries.drums === 2, JSON.stringify(bed));
  const { inputs, graph } = mixGraph(tl, { ...styles.recap.look, bedFade: 0.005 }, bed, []), out = path.join(dir, 'mix.wav');
  await ffmpeg([...inputs, '-filter_complex', graph.join(';'), '-map', '[aout]', out]);
  const rms = async (a, b) => Number((await ffmpeg(['-loglevel', 'info', '-i', out, '-af', `atrim=${a}:${b},highpass=f=3000,highpass=f=3000,highpass=f=3000,astats=measure_overall=RMS_level:measure_perchannel=none`, '-f', 'null', '-'])).stderr.match(/RMS level dB: (\S+)/)[1].replace('inf', 'Infinity'));
  const [before, after] = [await rms(0.2, 1.9), await rms(2.1, 3.5)];
  assert.ok(before < -60 && after > -30, `drums ${before} dB before, ${after} dB after`);
  assert.ok(Math.abs((await probe(out)).format.duration - 5) < 0.05);
  await rm(dir, { recursive: true, force: true });
}
// every style's bed is a key there; every committed track is in a list (an unused one only bloats the public repo);
// no Free Music Archive file URL is in the repo (FMA forbids deep links to its files: we cite track pages)
for (const [id, s] of Object.entries(styles)) assert.ok(!s.bed || s.bed in beds, `${id}: no bed "${s.bed}" in beds.json`);
// fits(): a genre that has one answers { ok, why } for any roll, an empty one too, and a fallback it names is one of its variants.
for (const [id, s] of Object.entries(styles)) if (s.fits) for (const roll of [[], [{ id: 'p01', kind: 'photo', dur: 0, desc: desc() }]]) {
  const f = s.fits(roll);
  assert.ok(typeof f.ok === 'boolean' && typeof f.why === 'string', `${id}: fits() gives { ok, why }`);
  assert.ok(f.ok || !f.sub || s.subs.some(v => v.id === f.sub), `${id}: fits() names a variant that does not exist`);
}
// reality: someone doing things over hours is a recap; one scene (all within two hours) gets the tonight episode
{
  const re = styles.reality, at = (id, h) => ({ id, kind: 'video', dur: 5, taken: new Date(Date.UTC(2026, 0, 1, h)).toISOString(), desc: desc({ kind: 'video', people_count: 1 }) });
  const chat = { ...at('b', 12), kind: 'photo', desc: desc({ kind: 'screenshot', said_in_chat: ['no way you lift that canoe'] }) };
  assert.deepEqual(re.fits([at('a', 9), chat, at('c', 20)]).sub, 'previously');
  const one = re.fits([at('a', 9), at('b', 9), at('c', 10)]);
  assert.ok(!one.ok && one.sub === 'tonight', one.why);
  // a recap with nothing to turn on (no doubt, dare or claim before a later clip) is the tonight episode: "But then..." needs a set-up
  assert.deepEqual([re.fits([at('a', 9), at('b', 12), at('c', 20)]).sub, re.fits([at('a', 9), at('c', 20), chat]).sub], ['tonight', 'tonight']);
}
// time cards: a chat with a clip hours after it is a thread to time; a roll shot within the hour, or with nothing that comes back, gets the
// plain scene. A card's words say what they spell (drawn a letter at a time), and the bubble reveal starts only when the card is gone.
{
  const tc = styles.timecards, at = (id, kind, h, over = {}) => ({ id, kind, dur: kind === 'video' ? 5 : 0, taken: new Date(Date.UTC(2026, 0, 1, h)).toISOString(), desc: desc(over) });
  assert.equal(tc.fits([at('a', 'video', 9), at('b', 'photo', 10, { said_in_chat: ['no way you finish it'] }), at('c', 'video', 20)]).sub, 'chapters');
  for (const roll of [[at('a', 'video', 9), at('b', 'photo', 9, { said_in_chat: ['no way'] }), at('c', 'video', 9)], [at('a', 'video', 9), at('b', 'photo', 12), at('c', 'video', 20)]]) {
    const f = tc.fits(roll);
    assert.ok(!f.ok && f.sub === 'scene', f.why);
  }
  const [words, wipe] = tc.dress({ total: 6, lines: [], plan: { title: 'Canoe' }, shots: [{ b: 1, t0: 1, dur: 2, kind: 'card', card: { kind: 'time', text: 'Two hours later' } }, { b: 2, t0: 3, dur: 3, kind: 'video' }] });
  assert.deepEqual(words.image.says, ['TWO HOURS LATER']);
  assert.ok(words.t1 === 3 && wipe.t0 === 3 && wipe.name === 'bubble reveal', 'the reveal takes none of the card\'s reading time');
  // a long line's subtitle plate stays inside the safe area, and one that would end just before its cut holds to the cut
  const [sub] = tc.dress({ total: 3, plan: { title: 'Canoe' }, shots: [{ b: 0, t0: 0, dur: 3, kind: 'video', faces: [] }], lines: [{ t0: 0.08, t1: 2.5, b: 0, text: 'Ahh. Our little friend carries ze canoe all ze way to ze lake.' }] });
  assert.ok(sub.x >= SAFE.x0 && sub.x + sub.image.width <= SAFE.x1 && sub.t1 === 3, JSON.stringify([sub.x, sub.image.width, sub.t1]));
}
const used = new Set(Object.values(beds).flat().map(x => x.file));
assert.deepEqual(readdirSync(path.join(engine, 'assets', 'music')).filter(f => f.endsWith('.m4a') && !used.has(f)), [], 'tracks no list uses');
for (const f of ['assets/music/beds.json', 'assets/music/CREDITS.md', 'tools/get-music.sh']) assert.ok(!readFileSync(path.join(engine, f), 'utf8').includes('files.freemusicarchive.org'), f);
// a genre's sound is a recording in assets/sfx/<genre>/ or a recipe made into assets/genres/<genre>/
assert.ok(existsSync(soundFile(engine, 'fight', 'roar', { file: 'crowd-roar.m4a' })));
assert.equal(soundFile(engine, 'fight', 'roar', { file: 'crowd-roar.m4a' }), path.join(engine, 'assets', 'sfx', 'fight', 'crowd-roar.m4a'));
assert.match(soundFile(engine, 'fight', 'bell', { synth: 'sine=f=900', secs: 1 }), /assets[\\/]genres[\\/]fight[\\/]bell-[0-9a-f]{8}\.wav$/);
{
  // sound, voice and privacy (2026-12-08): names said in a clip play as said; a strong swear is bleeped out of heard and the clip is quiet
  // over that word with a bleep as long as it; "damn" plays.
  const { finishNotes } = await import('./lib/score.mjs'), { namedSpans } = await import('./lib/censor.mjs');
  for (const heard_names of [null, ['Sam']]) {
    const it = { id: 'v9', kind: 'video', dur: 6, hasAudio: true, desc: { ...desc({ kind: 'video', heard: [{ t0: 2.3, t1: 3.8, text: 'Sam B., you took my canoe.' }] }), heard_names } };
    finishNotes([it]);
    assert.ok(/Sam/.test(it.desc.heard[0].text) && !it.desc.heard[0].bleeped, it.desc.heard[0].text);
    assert.deepEqual(namedSpans({ start: 0, dur: 6 }, it), []);
  }
  const { bleepHeard } = await import('./lib/score.mjs'), lower = { heard: [{ t0: 1, t1: 2.5, text: 'Yo shit, give it back' }, { t0: 3, t1: 4, text: 'damn, f**k that' }] };
  assert.deepEqual(bleepHeard(lower).map(h => h.text), ['Yo [bleep], give it back', 'damn, [bleep] that']);
  assert.deepEqual(namedSpans({ start: 0, dur: 6 }, { desc: { heard: bleepHeard(lower).slice(0, 1) } }), [[0.9, 2.6]]);
  // with word times only the swear goes quiet, 0.06 s either side (at least 0.15 s), and the bleep is that long; the rest of the line plays
  const worded = { desc: { heard: bleepHeard(lower).slice(0, 1) }, words: [[1, 1.2, 'Yo', 0], [1.25, 1.5, 'shit,', 0], [1.6, 1.8, 'give', 0], [1.8, 1.95, 'it', 0], [1.95, 2.4, 'back', 0]] };
  assert.deepEqual(namedSpans({ start: 0, dur: 6 }, worded), [[1.19, 1.56]]);
  assert.deepEqual(namedSpans({ start: 1.3, dur: 2 }, worded), [[0, 0.26]], 'timed from the piece');
  const { heardWords } = await import('./lib/render.mjs');
  assert.deepEqual(heardWords({ desc: { heard: [{ t0: 0, t1: 2, text: 'so [bleep] and [bleep].', bleeped: true }] }, words: [[0, 0.2, 'so', 0], [0.3, 0.5, 'Sam', 0], [0.5, 0.7, 'Quinn', 0], [0.8, 1, 'and', 0], [1.1, 1.4, 'Avery.', 0]] }).map(w => w.w).join(' '), 'so [bleep] [bleep] and [bleep].', 'a name of two words is two bleeped words');
  const { muteNames } = await import('./lib/censor.mjs');
  assert.equal(typeof muteNames, 'function');
  // the narrator's own words stay, and a doubt said aloud still reads as one
  const { bleepNames } = await import('./lib/cast.mjs'), { threadOf } = await import('./lib/looks.mjs');
  const stale = { id: 'v8', kind: 'video', dur: 6, desc: { ...desc({ kind: 'video', heard: [{ t0: 1, t1: 2, text: 'Ahh! In here, come on.' }, { t0: 3, t1: 4, text: 'Never gonna lift that canoe.' }] }), heard_names: null } };
  finishNotes([stale]);
  const ring = { title: '', end_card: '', beats: [{ say: 'In the red corner.', text: '', label: '', shots: [{ item: 'v8', start: 0 }] }] };
  assert.ok(!bleepNames(ring, [stale]) && threadOf([stale, { id: 'v7', kind: 'video' }]) === stale, ring.beats[0].say);
  // a chat's bubbles are drawn from its lines: a name heard in a clip that nobody tagged is taken out of them too
  const chatItem = { id: 'p8', kind: 'photo', desc: desc({ kind: 'screenshot', said_in_chat: ['Sam you will never lift it'] }) };
  bleepNames(ring, [{ ...stale, desc: { ...stale.desc, heard_names: ['Sam'] } }, chatItem]);
  assert.ok(!chatLines(chatItem.desc.said_in_chat).some(l => /Sam/.test(l)), chatItem.desc.said_in_chat[0]);
  // a CC BY recording the reel plays carries its credit line into the report; a CC0 or public-domain one has none; every bed names its licence
  const { soundCredit } = await import('./lib/sounds.mjs');
  assert.deepEqual(['fight/crowd-roar.m4a', 'fight/crowd-murmur.m4a', 'fight/applause.m4a', 'truecrime/typewriter1.m4a', 'timecards/steel-guitar.m4a'].map(f => /CC BY 4\.0/.test(soundCredit(path.join(engine, 'assets', 'sfx', f)) ?? '')), [true, true, false, false, false]);
  for (const x of Object.values(beds).flat()) assert.match(x.credit ?? '', x.stems ? /^Music: Splice samples \(licensed\)$/ : /CC0|CC[ -]BY|public domain/i, `${x.file ?? x.stems} has no credit naming its licence`); // the owner's Splice stems: never claimed as CC
  // a style's eleven.voice_settings reach ElevenLabs with the speed; with neither nothing is sent (cached lines keep their keys)
  const { elevenSettings } = await import('./lib/voice.mjs');
  assert.deepEqual([elevenSettings({ voice_settings: { stability: 0.3, style: 0.4 }, speed: 0.9 }), elevenSettings({ speed: 1 }), elevenSettings(styles.nature.voice.eleven)], [{ stability: 0.3, style: 0.4, speed: 0.9 }, null, null]);
  // a variable font draws every weight: no warning that it does not
  const warned = [], warn = console.warn;
  console.warn = m => warned.push(m);
  text('Sam', { font: 'Jost', weight: '350', size: 48 });
  console.warn = warn;
  assert.deepEqual(warned, []);
  // two lines break by meaning: at the comma when both halves fit, never after a short word; align left lines up their left edges
  const says = (s, st = {}) => textCanvas(s, { font: 'TikTok Sans', size: 48, maxWidth: 730, ...st }).says;
  assert.deepEqual(says('Five days later, the filter was back on the canoe.'), ['Five days later,', 'the filter was back on the canoe.']);
  for (const l of says('Sam carried the heavy canoe all the way down to the lake and back').slice(0, -1)) assert.doesNotMatch(l, /\b(a|the|to|of|in|on|at|with|and|or|but|for|was|is)$/i);
  assert.ok(says('We said we would be back by six, but the canoe had other plans.')[0].includes(' '), 'no lone first word for a comma');
  const left = textCanvas('Sam carried the canoe, then the paddles.', { font: 'TikTok Sans', size: 48, maxWidth: 600, align: 'left' }), px = left.getContext('2d').getImageData(0, 0, left.width, left.height).data;
  const edge = (y0, y1) => { for (let x = 0; x < left.width; x++) for (let y = y0; y < y1; y++) if (px[(y * left.width + x) * 4 + 3] > 128) return x; };
  assert.ok(left.lines === 2 && Math.abs(edge(0, left.height >> 1) - edge(left.height >> 1, left.height)) <= 3, `${left.lines} lines`);
}

// a Fish line under 0.22 s a word at speed 1 was cut short (cues are not words): it is asked for again without its cues
const cold = '[soft tone] Tuesday. [break] The camera was the last thing to see the cat. [worried] Nobody asked why.';
assert.equal(noCues(cold), 'Tuesday. The camera was the last thing to see the cat. Nobody asked why.');
assert.ok(truncated(0.57, cold), 'the whole line came back as "Tuesday."');
assert.ok(!truncated(3.6, cold), '13 words in 3.6 s is whole');
assert.ok(!truncated(1.18, "It's a bit with a booklet.", 1.15) && truncated(1.18, "It's a bit with a booklet."), 'a sped-up voice is allowed its speed');
assert.ok(!truncated(0.3, '[laughs] Yes!'));

// every genre face is registered under its own name (text.mjs): a word in it measures other than the fallback, and Jost's weight axis works
const fw = font => { const c = createCanvas(8, 8).getContext('2d'); c.font = font; return c.measureText('Mission objective').width; };
for (const fam of ['Courier Prime', 'IBM Plex Sans Condensed', 'Passion One', 'Jost', 'Kaushan Script', 'Lilita One', 'Barlow Condensed', 'Londrina Solid'])
  assert.notEqual(fw(`100px "${fam}", "Helvetica Neue", Arial, sans-serif`), fw('100px "Helvetica Neue", Arial, sans-serif'), fam);
assert.ok(fw('300 100px "Jost"') < fw('800 100px "Jost"'), 'Jost is one variable file: a heavier weight is wider');

// PACING (research: pacing.md). Reading time is law: 0.2 s to land, 0.5 to find it, its characters at 15 a second (13 in capitals),
// 0.3 before it goes, never under 1.2 s. Text the line reads out (75 % of its words) needs no time of its own.
assert.equal(+readTime("You'll never learn that").toFixed(2), 2.53);
assert.equal(+readTime('MISSION PASSED').toFixed(3), +(0.2 + 0.5 + 14 / 13 + 0.3).toFixed(3));
assert.equal(readTime('ok'), 1.2);
assert.ok(readTime('THE DRUMS', { typed: true }) > readTime('THE DRUMS'), 'typed text counts from its last letter');
assert.deepEqual([glanceable('MISSION PASSED'), glanceable('Stare down the camera.')], [true, false]);
assert.deepEqual([reads('Someone wrote: that ladder is too tall.', 'That ladder is too tall'), reads('They climb.', 'That ladder is too tall')], [true, false]);
assert.equal('image' in tint('dim', { t0: 1, t1: 2 }), false, 'a tint is a filter, not a picture');
// a chat shows the line the narrator quotes alone, else at most 2 bubbles and 80 characters ending on the last; each bubble lands once
// the one before is read
const said4 = ['first one here', 'that ladder is too tall', 'no way', 'you will fall'];
assert.deepEqual(chatLines(said4), ['no way', 'you will fall']);
assert.deepEqual(chatLines(said4, 'They wrote that the ladder is too tall.'), ['that ladder is too tall']);
assert.deepEqual(chatLines(['a'.repeat(50), 'b'.repeat(40)]), ['b'.repeat(40)], '80 characters at most');
assert.deepEqual(chatLines(['that ladder is too tall', 'you will fall', 'no'], 'No one listened. They climbed it.'), ['you will fall', 'no'], 'a one-word bubble is not quoted by a line that holds the word');
assert.equal(+chatNeed(['that ladder is too tall']).toFixed(2), +readTime('that ladder is too tall').toFixed(2), 'the first bubble lands on the cut');
assert.equal(+chatNeed(['no way', 'you will fall']).toFixed(3), +(0.25 + 6 / 15 + readTime('you will fall')).toFixed(3));
{
  const P = (id, more = {}) => ({ id, kind: 'photo', dur: 0, file: `${id}.jpg`, desc: desc(more) });
  const pRoll = [P('p1'), P('p2'), P('p3'), P('p4'), P('ch', { kind: 'screenshot', said_in_chat: ['that ladder is too tall'] }), P('ch2', { kind: 'screenshot', said_in_chat: ['you are not climbing that ladder', 'no'] }),
    { id: 'v9', kind: 'video', dur: 20, file: 'v9.mov', hasAudio: true, desc: desc({ kind: 'video', clip_music: 'live' }) }];
  const V = dur => ({ file: 'v.wav', dur, rate: 24000, age: 1 }), B = (say, item, more = {}) => ({ say, text: '', hold: 2, shots: [{ item, start: 0 }], ...more });
  const nat = styles.nature.look, need = chatNeed(['that ladder is too tall']), plan = beats => ({ title: '', end_card: '', beats });
  // an old plan with a chat in a beat under a line about something else: the chat becomes a silent beat of its own, up as long as it
  // takes to read (and not a second more), and nobody talks over it
  const split = timeline(plan([B('They gather.', 'p1'), { ...B('One of them brings a ladder.', 'ch'), shots: [{ item: 'ch', start: 0 }, { item: 'p2', start: 0 }] }, B('It holds.', 'p3')]), pRoll, [V(1.5), V(2), V(1)], nat, null);
  const chatAt = split.shots.find(s => s.card?.kind === 'chat');
  assert.deepEqual(split.beats.map(b => b.say), ['They gather.', '', 'One of them brings a ladder.', 'It holds.']);
  assert.ok(Math.abs(chatAt.dur - need) < 1e-9 && !split.vos.some(v => v.t0 < chatAt.t0 + need && v.t0 + v.dur > chatAt.t0));
  // a line that reads the chat out keeps it; the footage goes silent
  const quoted = timeline(plan([B('They gather.', 'p1'), { ...B('Someone wrote: that ladder is too tall.', 'ch'), shots: [{ item: 'ch', start: 0 }, { item: 'p2', start: 0 }] }, B('It holds.', 'p3')]), pRoll, [V(1.5), V(2.5), V(1)], nat, null);
  assert.deepEqual(quoted.beats.map(b => b.say !== ''), [true, true, false, true]);
  // a chat alone in its beat under a different line: the line waits until it is read
  const waits = timeline(plan([B('They gather.', 'p1'), B('One of them brings a ladder.', 'ch'), B('It holds.', 'p3')]), pRoll, [V(1.5), V(2), V(1)], nat, null);
  assert.ok(waits.vos[1].t0 >= waits.shots[1].t0 + need - 1e-9);
  // "No one listened." does not read out the bubble "no": the doubt stays in the chat, the line waits for it and the check times it
  const doubt = timeline(plan([B('They gather.', 'p1'), B('No one listened.', 'ch2'), B('It holds.', 'p3')]), pRoll, [V(1.5), V(1), V(1)], nat, null), dc = doubt.shots[1];
  assert.deepEqual(dc.card.lines, ['you are not climbing that ladder', 'no']);
  assert.ok(doubt.vos[1].t0 >= dc.t0 + chatNeed(dc.card.lines) - 1e-9 && pace(doubt, nat).texts.find(x => x.kind === 'chat').need !== 'spoken');
  // the payoff's line gets 0.5 s of quiet before it and 1.2 s after its last word, even in a look with almost no gap; a reel under 12 s plays on
  const tight = timeline(plan([B('They gather.', 'p1'), B('One of them brings a ladder.', 'p2'), B('It holds.', 'p3')]), pRoll, [V(1.5), V(2), V(1)], { ...nat, gap: 0.2, outro: 0.3 }, null);
  const [, wind, pay] = tight.vos;
  assert.ok(pay.t0 - (wind.t0 + wind.dur) >= PRE_PAYOFF - 1e-9 && tight.total - (pay.t0 + pay.dur) >= POST_PAYOFF - 1e-9 && tight.total === REEL.min);
  // a card stays up for its reading time in capitals, at least 1.5 s, at most 1 s more; a line over three photos keeps one shot per 1.6 s
  const card = timeline(plan([B('They gather.', 'p1'), { say: '', text: '', hold: 6, shots: [], card: { kind: 'time', text: 'Two hours later' } }, { ...B('One of them brings a ladder, then another, then a third.', 'p2'), shots: ['p2', 'p3', 'p4'].map(item => ({ item, start: 0 })) }, B('It holds.', 'p3')]), pRoll, [V(1.5), null, V(3.5), V(1)], nat, null);
  const cardShot = card.shots.find(s => s.kind === 'card'), r = readTime('Two hours later', { caps: true });
  assert.ok(cardShot.dur >= r - 1e-9 && cardShot.dur <= r + 1 + 1e-9);
  assert.deepEqual(card.shots.filter(s => s.b === 2).map(s => +s.dur.toFixed(2)), [2.2, 2.2], '0.45 + 3.5 + 0.45 s is room for two shots');
  // a card the line reads out fast still stays up its own reading time from the cut; a chat over two beats in a row is waited for once
  const quick = timeline(plan([B('They gather.', 'p1'), { say: 'Two hours later.', text: '', shots: [], card: { kind: 'time', text: 'Two hours later' } }, B('It holds.', 'p3')]), pRoll, [V(1.5), V(0.6), V(1)], { ...nat, gap: 0.1 }, null);
  assert.ok(quick.shots.find(s => s.kind === 'card').dur >= r - 1e-9, `card up ${quick.shots.find(s => s.kind === 'card').dur} of ${r}`);
  const twice = timeline(plan([B('They gather.', 'p1'), B('One of them brings a ladder.', 'ch'), B('Then another one.', 'ch'), B('It holds.', 'p3')]), pRoll, [V(1.5), V(2), V(1.2), V(1)], nat, null);
  assert.ok(twice.vos[2].t0 - (twice.vos[1].t0 + twice.vos[1].dur) < 1 && twice.shots.filter(s => s.card?.kind === 'chat').length === 1, 'one chat shot, read once');
  // the chat's caption, label and bubbles are one block centred both ways in the safe area, landing on the cut
  const block = chatThread(['you are not climbing that ladder', 'no'], { t0: 5, dur: 4, caption: 'PRE-FIGHT' }), lo = Math.min(...block.map(l => l.y)), hi = Math.max(...block.map(l => l.y + l.image.height));
  const wide = block.filter(l => l.name === 'chat bubble').sort((p, q) => q.image.width - p.image.width)[0];
  assert.ok(Math.abs((lo + hi) / 2 - (SAFE.y0 + SAFE.y1) / 2) < 2 && Math.abs(wide.x + wide.image.width / 2 - 540) < 2 && block[0].t0 === 5, JSON.stringify([lo, hi]));
  assert.ok(chatThread(chatLines(['https://example.com/canoe', '😂']), { t0: 1, dur: 2 }).every(l => Number.isFinite(l.x)), 'a chat with no lines left still has a place');
  // a wordless montage keeps every picture, each up at least 1.2 s
  const mont = timeline(plan([B('They gather.', 'p1'), { say: '', text: '', hold: 1, shots: ['p2', 'p3', 'p4'].map(item => ({ item, start: 0 })) }, B('It holds.', 'p3')]), pRoll, [V(1.5), null, V(1)], nat, null);
  assert.deepEqual(mont.shots.filter(s => s.b === 1).map(s => +s.dur.toFixed(2)), [1.2, 1.2, 1.2]);
  // too much talk: the gaps open rather than any word going, up to 0.9 s, and what is left over is reported
  const talky = { ...nat, gap: 0.1, lead: 0.1, outro: 0.5 }, lines4 = plan(['p1', 'p2', 'p4', 'p3'].map((item, i) => B(`line ${i}`, item)));
  const eased = timeline(lines4, pRoll, [1.5, 1.5, 1.5, 1.5].map(V), talky, null);
  assert.ok(eased.vos.reduce((a, v) => a + v.dur, 0) / eased.total <= 0.705 && eased.vos[2].t0 - (eased.vos[1].t0 + eased.vos[1].dur) > 0.2);
  const full = timeline(lines4, pRoll, [4, 4, 4, 4].map(V), talky, null);
  assert.ok(Math.abs(full.vos[2].t0 - (full.vos[1].t0 + full.vos[1].dur) - 0.9) < 1e-9);
  assert.match(pace(full, talky).breaks.join('\n'), /talks for 80 % of the reel, more than 70 %/);
  // over 40 s: the montage goes first, then the least funny middle beat; the hook and the payoff stay
  // (5.95 s hook, six 5.9 s lines, a 3.6 s montage, a 5.9 s payoff and its 1.6 s outro: 52.45 s; without the montage and two lines 37.05 s)
  const lines = ['line 1', 'line 2', 'line 3', 'line 4', 'line 5', 'line 6'].map((say, i) => B(say, ['p2', 'p4'][i % 2]));
  const montage = { say: '', text: '', hold: 1, shots: ['p2', 'p3', 'p4'].map(item => ({ item, start: 0 })) };
  const cut40 = timeline(plan([B('line 0', 'p1'), ...lines.slice(0, 2), montage, ...lines.slice(2), B('It holds.', 'p3')]), pRoll, [V(5), V(5), V(5), null, V(5), V(5), V(5), V(5), V(5)], nat, null);
  assert.deepEqual([+cut40.total.toFixed(2), cut40.beats.map(b => b.say).join('|')], [37.05, 'line 0|line 3|line 4|line 5|line 6|It holds.']);
  // a clip with its own music: as the payoff the bed fades out under it and it plays; anywhere else it is turned down to 0.1
  const tuned = timeline(plan([B('They gather.', 'p1'), B('One of them plays.', 'v9'), B('It holds.', 'p3'), { say: '', text: '', hold: 3, shots: [{ item: 'v9', start: 10 }] }]), pRoll, [V(1.5), V(1.5), V(1), null], nat, null);
  assert.deepEqual([tuned.music.at(-1), tuned.shots[1].vol, tuned.shots.at(-1).vol], [{ t0: tuned.shots.at(-1).t0, t1: tuned.total, gain: 0, fade: 1 }, 0.1, 1]);
  // a silent hook with its own music stays up and the bed ducks under it (the editor never mutes music that is the point of the clip)
  const tunedHook = timeline(plan([{ say: '', text: '', hold: 2, shots: [{ item: 'v9', start: 0 }] }, B('One of them plays.', 'p1'), B('It holds.', 'p3')]), pRoll, [null, V(1.5), V(1)], nat, null);
  assert.deepEqual([tunedHook.shots[0].vol, tunedHook.music[0]], [1, { t0: 0, t1: tunedHook.shots[0].dur, gain: 0.3 }]);
  // every text in the report: when it was up, for how long, and what it needed ('spoken' when the line reads it)
  const shown = pace(split, nat).texts.find(x => x.kind === 'chat');
  assert.deepEqual([shown.at, shown.up, shown.need], [+chatAt.t0.toFixed(2), +chatAt.dur.toFixed(2), +need.toFixed(2)]);
}
// the plan checks lint() adds before any voice: too many middle beats, a long label under another line, more shots than the line has
// time for, a middle beat that is not a set-up, turn or montage
{
  const b = (role, say, more = {}) => ({ role, say, text: '', label: '', hold: 2, shots: [{ item: 'c01', start: 0 }], ...more });
  const drums = { beats: [b('hook', 'They gather.'), b('setup', 'They drum.', { label: 'Homo percussor nocturnus' }), b('turn', 'One.', { shots: [0, 1, 2].map(() => ({ item: 'c01', start: 0 })) }), b('hook', 'Two.'), b('setup', 'Three.'), b('payoff', 'It holds.')] };
  const found = planPace(drums, usable, { maxBeats: 6, spineMax: 2, labelRead: 'required' }).join('\n');
  for (const want of [/4 beats between the hook and the payoff\. Keep 3/, /beat 2: the label "Homo percussor nocturnus" is 24 characters/, /beat 3: 3 shots under a line spoken in about 1\.0 s\. Each shot needs 1\.6 s: list 1/, /beat 4: is a hook in the middle/]) assert.match(found, want);
  // a label drawn where nothing else is read (fight's result, after the line) needs no rewrite; one the genre holds its line to (mission's
  // order, quandale's charge, nature's species card, left off under a subtitle) sends the plan back, through the limits brief() hands lint()
  assert.doesNotMatch(planPace(drums, usable, { maxBeats: 6, spineMax: 2 }).join('\n'), /the label/);
  assert.deepEqual(['mission', 'quandale', 'fight', 'nature'].map(id => /the label "Homo percussor nocturnus"/.test(lint(drums, usable, brief(usable, styles[id]).limits).join('\n'))), [true, true, false, true]);
  // ...so nature asks for a name the card can show under a subtitle, not one P2 sends back
  assert.match(styles.nature.label, /two words of obviously fake Latin, 16 characters at most/);
  assert.deepEqual(planPace({ beats: [b('hook', 'x')] }, usable, { silent: true }), [], 'a caption style is music-led');
}
// the finished reel's checks: text up shorter than its reading time, talk share, length
{
  const fake = { total: 10, musicLed: false, talkMax: 0.7, shots: [{ t0: 0, dur: 10, kind: 'photo', b: 0 }], texts: [], vos: [{ t0: 0.5, dur: 8, text: 'w w w w w w w w w w', b: 0 }], layers: [{ image: text('A LONG LINE NOBODY READS IN TIME'), t0: 1, t1: 2 }] };
  const p = pace(fake, {});
  // (its 4-frame fade out mid-shot is not time to read it)
  for (const want of [/"A LONG LINE NOBODY READS IN TIME" is up 1\.00 s at 1\.0 s, whole for 0\.87 s, and needs 3\.\d\d s/, /talks for 80 %/, /the reel is 10\.0 s, outside 12 to 40 s/]) assert.match(p.breaks.join('\n'), want);
  // ...but one that goes with a cut or the reel's end loses nothing, and one that names a 12-frame exit loses all 12 (it needs 3.46 s)
  const up35 = (more, shots = fake.shots) => pace({ ...fake, shots, layers: [{ ...fake.layers[0], t0: 1, t1: 4.5, ...more }] }, {}).breaks.filter(b => /IN TIME/.test(b)).join('');
  assert.deepEqual([up35({}, [{ t0: 0, dur: 4.5, kind: 'photo', b: 0 }, { t0: 4.5, dur: 5.5, kind: 'photo', b: 0 }]), up35({ t0: 6.5, t1: 10 }), up35({ exit: { kind: 'fade', frames: 12 } }).match(/whole for [\d.]+ s/)?.[0]], ['', '', 'whole for 3.10 s']);
  // T4: a long strap under another line's subtitle is two texts to read at once; a short one can be glanced at
  const strap = word => pace({ ...fake, total: 12, vos: [{ t0: 4.5, dur: 2.2, text: 'The rain comes back at night.', b: 0 }], texts: [{ role: 'caption', text: 'The rain comes back at night.', t0: 4.5, t1: 6.7, spoken: true, line: 0 }], layers: [{ image: text(word), t0: 3.5, t1: 7.5 }] }, {}).breaks.join('\n');
  assert.deepEqual([/2 texts to read at once at 4\.5 s/.test(strap('THE NIGHT DRUMMER AND HIS DOG')), /texts to read/.test(strap('THE DRUMMER'))], [true, false]);
  // ...and every crowded moment is reported, not only the first
  const sub = (text, t0, t1, line) => ({ role: 'caption', text, t0, t1, spoken: true, line });
  const twice = pace({ ...fake, total: 12, vos: [{ t0: 4.5, dur: 2.2, text: 'The rain comes back at night.', b: 0 }, { t0: 9, dur: 2, text: 'The pack stays dry.', b: 0 }],
    texts: [sub('The rain comes back at night.', 4.5, 6.7, 0), sub('The pack stays dry.', 9, 11, 1)], layers: [{ image: text('THE NIGHT DRUMMER AND HIS DOG'), t0: 3.5, t1: 7.5 }, { image: text('THE DAY DRUMMER AND HIS CAT'), t0: 8.5, t1: 11.5 }] }, {}).breaks;
  assert.deepEqual(twice.filter(b => /texts to read at once/.test(b)).map(b => b.match(/at ([\d.]+) s/)[1]), ['4.5', '9.0']);
  assert.equal(pace({ ...fake, layers: [{ ...fake.layers[0], read: 'chrome' }] }, {}).texts.length, 0, 'chrome needs no reading time');
  // T7: a cut and the words that land on its frame are one impact; five impacts in a second are too many
  const busy = { ...fake, total: 12, shots: [0, 1, 1.3, 1.5, 1.7].map(t0 => ({ t0, dur: 0.2, kind: 'photo', b: 0 })), texts: [1.02, 1.05].map(t0 => ({ t0, t1: 2, text: 'ok', role: 'caption', spoken: true })), layers: [] };
  assert.doesNotMatch(pace(busy, {}).breaks.join('\n'), /things arrive/);
  assert.match(pace({ ...busy, shots: [...busy.shots, { t0: 1.9, dur: 0.2, kind: 'photo', b: 0 }] }, {}).breaks.join('\n'), /5 things arrive within one second at 1\.0 s/);
  // what a canvas says: a letter-by-letter drop pass and fill pass read once, a word drawn twice (a shadow) once; "one" reads "1"
  const says = (...strs) => { const c = createCanvas(8, 8); for (const s of strs) c.getContext('2d').fillText(s, 0, 0); return saysOf(c); };
  assert.deepEqual([says('H', 'I', 'H', 'I'), says('HI', 'HI', 'YO')], ['HI', 'HI YO']);
  assert.ok(reads('Round one. Fight!', 'ROUND 1'));
}
// the genres' dress, laid over a timeline the way rushes.mjs calls it (a made-up roll of photos)
const gRoll = ['g1', 'g2', 'g3', 'g4'].map(id => ({ id, kind: 'photo', dur: 0, file: `${id}.jpg`, desc: desc() }));
const gLine = dur => ({ file: 'v.wav', dur, rate: 24000, age: 1 }), gBeat = (say, item, label = '') => ({ say, text: '', label, hold: 2, shots: [{ item, start: 0 }] });
const dressOf = async (id, tl, { owner = '', look = styles[id].look, faces = [] } = {}) => {
  const byId = new Map(gRoll.map(i => [i.id, i])), plan = { title: '', end_card: '', beats: tl.beats };
  tl.layers = (await styles[id].dress({ W: 1080, H: 1920, total: tl.total, plan, owner, look, facts: facts(gRoll),
    shots: tl.shots.map(s => ({ t0: s.t0, dur: s.dur, kind: s.kind, b: s.b, beat: tl.beats[s.b], item: byId.get(s.item) ?? null, start: s.start ?? 0, hook: s.hook, payoff: s.payoff, faces, effects: s.effects ?? [], card: s.card ?? null })),
    lines: tl.vos.map(v => ({ t0: v.t0, t1: v.t0 + v.dur, text: v.text, who: v.who, b: v.b })), captions: tl.texts.map(x => ({ ...x })) })).filter(l => l.tint || ((l.image || l.frames?.length) && l.t1 > l.t0));
  return tl.layers;
};
const saidBy = l => saysOf(l.frames?.at(-1) ?? l.image);
{
  // a mission: "mission passed!" is up its reading time, no money on screen, and the subtitle line holds one text at a time. Its payoff is
  // a clip whose notes show the job done (a photo cannot: it is "to be continued...", below); g4 is put back at the end of the block.
  const g4 = gRoll[3], g4was = { ...g4 };
  Object.assign(g4, { kind: 'video', dur: 6, file: 'g4.mov', desc: desc({ kind: 'video', summary: 'someone reaches up and pulls a book off a high shelf' }) });
  const mi = styles.mission, tl = timeline({ title: '', end_card: '', beats: [gBeat('Got a job. Pull that book down.', 'g1', 'Book run'), gBeat('Eight that morning.', 'g2', 'Play the song.'), gBeat('Top shelf. Reach the shelf.', 'g3', 'Reach the shelf.'), gBeat('Fine.', 'g4', 'PASSED')] }, gRoll, [gLine(2), gLine(1.2), gLine(1.6), gLine(0.6)], mi.look, null);
  const pass = await dressOf('mission', tl), head = pass.find(l => saidBy(l) === 'mission passed!');
  assert.ok(head && tl.total - head.t0 >= readTime('mission passed!') - 1e-9, 'the end screen is read');
  assert.ok(!pass.some(l => /\$/.test(saidBy(l) ?? '')), 'no cash');
  const slot = pass.filter(l => l.name === 'objective' || l.name === 'subtitle').sort((a, b) => a.t0 - b.t0);
  assert.ok(slot.filter(l => l.name === 'objective').length === 2 && slot.every((l, i) => !slot[i + 1] || l.t1 <= slot[i + 1].t0 + 1e-9), 'one text at a time');
  // two beats in a row on the same photo fold into one shot: the second beat's line still dresses, and the end screen comes
  const fold = timeline({ title: '', end_card: '', beats: [gBeat('Got a job.', 'g1', 'Canoe run'), gBeat('Lift the canoe.', 'g3', 'Lift the canoe.'), gBeat('Carry it down.', 'g3', 'Carry it down.'), gBeat('Fine.', 'g4', 'PASSED')] }, gRoll, [gLine(1.2), gLine(1.2), gLine(1.2), gLine(0.6)], mi.look, null);
  assert.ok((await dressOf('mission', fold)).some(l => saidBy(l) === 'mission passed!'), 'a folded beat keeps the dressing');
  // a face from y 900 down pushes the subtitle line up off it; "mission passed!" is on the type scale and inside the safe width
  const faced = await dressOf('mission', tl, { faces: [{ x: 300, y: 900, w: 480, h: 600 }] }), end = faced.find(l => l.name === 'mission passed');
  assert.ok(faced.filter(l => l.name === 'subtitle' || l.name === 'objective').every(l => l.y + l.image.height <= 1000) && end.image.size === 84 && end.x >= SAFE.x0 && end.x + end.image.width <= SAFE.x1);
  // the day card marks a new day, but never one his line already names (the same fact twice on screen)
  ['2026-11-29T13:00:00', '2026-11-30T16:00:00', '2026-12-01T10:00:00', '2026-12-01T11:00:00'].forEach((t, i) => { gRoll[i].taken = t; });
  const wk = timeline({ title: '', end_card: '', beats: [gBeat('Checking in.', 'g1'), gBeat('Monday. Now you dance.', 'g2'), gBeat('Now you read a book on the stairs.', 'g3'), gBeat('Fine.', 'g4')] }, gRoll, [gLine(1.2), gLine(1.6), gLine(2.6), gLine(0.6)], mi.look, null);
  const days = (await dressOf('mission', wk)).filter(l => l.name === 'when').map(saidBy);
  gRoll.forEach(it => delete it.taken);
  assert.deepEqual(days, ['Tuesday 10 AM']);
  // the opening and the day card stay whole their reading time before their 6-frame fades
  assert.deepEqual([tl, wk].flatMap(x => pace(x, mi.look).breaks.filter(b => /whole for/.test(b))), []);
  // the voice waits for a long order mission puts up half a second into the beat, never for a charge quandale stamps as the line says it
  // (labelRead 'said') or a result fight prints after the line (no labelRead)
  const lead = id => { const x = timeline({ title: '', end_card: '', beats: [gBeat('Got a job.', 'g1'), gBeat('She climbs.', 'g2', 'Reach the top shelf now'), gBeat('Fine.', 'g3')] }, gRoll, [gLine(1), gLine(1), gLine(1)], styles[id].look, null); return x.vos[1].t0 - x.shots.find(s => s.b === 1).t0; };
  assert.deepEqual(['mission', 'quandale', 'fight'].map(id => lead(id) > 2), [true, false, false]);
  // the call goes in at once: the phone comes up ringing 0.1 s in, he talks by 1.25 s, and the mission's name shares that second above the
  // phone, never on it; one variant for every roll (no free roam). The ring is a recorded one where assets/sfx-local has them (the Mac),
  // else the synth ring (the server, where that folder is not)
  const call = await dressOf('mission', tl), ph = call.find(l => l.name === 'phone'), open = call.find(l => l.name === 'opening');
  const recorded = ['ring-1', 'ring-2'].some(f => existsSync(path.join(engine, 'assets', 'sfx-local', `${f}.wav`)));
  assert.ok(ph.t0 <= 0.1 && soundTime(ph) <= 0.1 && (recorded ? /^ring[12]$/ : /^ring$/).test(ph.sound) && tl.vos[0].t0 <= 1.25 && open.t0 === 0 && open.y + open.image.height <= ph.y, JSON.stringify([ph.t0, ph.sound, tl.vos[0].t0, open.y]));
  // a face that fills the top leaves the name no place off it above the phone: it is left out, never dropped under the subtitle line
  const big = [{ x: 160, y: 290, w: 760, h: 960 }], named = (await dressOf('mission', tl, { faces: big })).find(l => l.name === 'opening');
  assert.ok(!named || !onFace({ x: named.x, y: named.y, w: named.image.width, h: named.image.height }, big), JSON.stringify(named && [named.y]));
  assert.deepEqual([mi.fits, mi.subs.map(s => s.id)], [undefined, ['job']]);
  // the end screen is honest: a miss is "mission failed", an open one "to be continued...", a label it cannot read never a pass
  const ending = async label => (await dressOf('mission', timeline({ title: '', end_card: '', beats: tl.beats.map((b, i) => (i === tl.beats.length - 1 ? { ...b, label } : b)) }, gRoll, [gLine(2), gLine(1.2), gLine(1.6), gLine(0.6)], mi.look, null))).filter(l => l.group === 'end' && l.image && l.name !== 'end band').map(saidBy);
  assert.deepEqual(await Promise.all(['FAILED', 'TO BE CONTINUED', 'MISSION?', 'NOT PASSED', 'PASSED'].map(ending)), [['mission failed'], ['to be continued...'], ['to be continued...'], ['to be continued...'], ['mission passed!']]);
  // ...and a pass a draft kept that its payoff cannot show is "to be continued...": on a still, or an order they are never seen doing
  Object.assign(g4, { kind: 'photo' });
  const still = await ending('PASSED');
  Object.assign(g4, { kind: 'video', desc: desc({ kind: 'video', summary: 'people stand on a football field; the camera swings up to a goal post' }) });
  const posts = (await dressOf('mission', timeline({ title: '', end_card: '', beats: [gBeat("Yo, it's me. Put one through the posts.", 'g1', 'Field Goal'), ...tl.beats.slice(1)] }, gRoll, [gLine(2), gLine(1.2), gLine(1.6), gLine(0.6)], mi.look, null))).filter(l => l.group === 'end' && l.image && l.name !== 'end band').map(saidBy);
  assert.deepEqual([still, posts], [['to be continued...'], ['to be continued...']]);
  // lint: an order said in the line, a pose for an order, a line that reads the picture back, a pass the payoff's notes cannot vouch for, a
  // mission the payoff never shows tried; every one worded as a patch of the lines, not a new plan
  const lintOf = (labels, says, usable) => mi.lint({ beats: labels.map((label, i) => ({ label, say: says[i], shots: [{ item: `m${Math.min(i, 2)}` }] })) }, { usable }).join('\n');
  assert.match(lintOf(['Top Shelf', 'Reach the shelf.', 'PASSED'], ['a', 'Top shelf.', 'Fine.']), /the label "Reach the shelf\." is not in his line/);
  assert.equal(lintOf(['Top Shelf', 'Reach the shelf.', 'PASSED'], ['a', 'Ayo, step up. Reach the shelf.', 'Fine.']), '');
  const it = (id, over) => ({ id, kind: 'video', dur: 5, desc: desc({ kind: 'video', ...over }) });
  const roll = [it('m0', { summary: 'someone reaches for a book on a high shelf' }), it('m1', { summary: 'someone poses in a bathroom mirror' }), it('m2', { summary: 'someone stretches up to a book on a high shelf', cannot_tell: ['whether the book comes down'] })];
  const found = lintOf(['Top Shelf', 'Strike a pose', 'PASSED'], ["Yo, it's me. Get that book off the top shelf.", "You're in a bathroom mirror now. Strike a pose", "Ain't no way. I'm out."], roll);
  for (const want of [/beat 2: the label "Strike a pose" is a pose/, /beat 2: "You're in a bathroom mirror now\." only says what is on screen/, /the payoff: the label "PASSED" claims more than its notes show: they cannot tell "whether the book comes down"/]) assert.match(found, want);
  assert.match(lintOf(['Long Note', 'Grab the ball', 'FAILED'], ["Yo, it's me. Hit the long note.", 'C\'mon now, grab the ball', 'Nah. I\'m out.'], roll), /the hook: the label "Long Note" names nothing the payoff's notes show them trying/);
  assert.doesNotMatch(lintOf(['Top Shelf', 'Grab the ball', 'TO BE CONTINUED'], ["Yo, it's me. Get that book off the top shelf.", 'C\'mon now, grab the ball', 'We gon\' see. I\'m out.'], roll), /claims more|names nothing|only says/);
  assert.match(lintOf(['Top Shelf', 'Take a breath', 'TO BE CONTINUED'], ["Yo, it's me. Get that book off the top shelf.", "Deadpan in a big hall? Take a breath", 'Still up there. I\'m out.'], roll), /beat 2: the line "Deadpan in a big hall\? Take a breath" describes a pose \("Deadpan"\)/);
  // the field goal nobody kicks: the order's doing word is not in the payoff's notes
  const goal = [it('m0', {}), it('m1', {}), it('m2', { summary: 'people stand on a football field; the camera swings up to a goal post' })];
  assert.match(lintOf(['Field Goal', 'Grab the ball', 'PASSED'], ["Yo, it's me. Kick that field goal.", 'C\'mon now, grab the ball', 'Ain\'t no way. I\'m out.'], goal), /the hook: says "kick", which the payoff's notes never show them doing/);
  // ...but notes that only doubt what kind of thing it was ("what the book is about", "serious or a joke") let a pass stand
  roll[2].desc.cannot_tell = ['what the book is about', 'whether the stretch is serious or a joke'];
  assert.doesNotMatch(lintOf(['Top Shelf', 'Grab the ball', 'PASSED'], ["Yo, it's me. Get that book off the top shelf.", 'C\'mon now, grab the ball', 'Book in hand. I\'m out.'], roll), /claims more/);
  // the field goal said without a doing word on the list ("Put one through the posts"), a pass on a still, a step that opens on the picture
  // as a question, a doubting chat shown after a call about something else, a slur; and no flag for "hope" (it is not "hop")
  const more = lintOf(['Field Goal', 'Grab the ball', 'PASSED'], ["Yo, it's me. Put one through the posts.", 'Keys at ten? Grab the ball.', 'Ain\'t no way. I\'m out.'], [...goal.slice(0, 1), it('m1', { summary: 'someone plays keys at night' }), goal[2]]);
  for (const want of [/the hook: says "through", which the payoff's notes never show them doing/, /beat 2: "Keys at ten\?" only says what is on screen/]) assert.match(more, want);
  const photo = [it('m0', {}), it('m1', {}), { ...it('m2', { summary: 'someone holds a book from a high shelf' }), kind: 'photo' }];
  assert.match(lintOf(['Top Shelf', 'Grab the ball', 'PASSED'], ["Yo, it's me. Get that book off the top shelf.", 'C\'mon now, grab the ball', 'Book in hand. I\'m out.'], photo), /the payoff: the label "PASSED" is on a still/);
  const chat = [{ ...it('m0', { summary: 'a chat', said_in_chat: ["You'll never land a kickflip"] }), kind: 'photo' }, it('m1', {}), it('m2', { summary: 'someone stretches up to a book on a high shelf' })];
  assert.match(lintOf(['Top Shelf', 'Grab the ball', 'TO BE CONTINUED'], ["Yo, it's me. Get that book off the top shelf.", 'C\'mon now, grab the ball', 'We gon\' see. I\'m out.'], chat), /the hook: the label "Top Shelf" leaves out what the chat in m0 doubts/);
  assert.match(lintOf(['Top Shelf', 'Grab the ball', 'TO BE CONTINUED'], ['Yo, nigga, get that book off the top shelf.', 'C\'mon now, grab the ball', 'We gon\' see. I\'m out.'], roll), /the hook: says "n-word"/);
  assert.doesNotMatch(lintOf(['Top Shelf', 'Grab the ball', 'TO BE CONTINUED'], ["Yo, I hope you're ready. Get that book off the top shelf.", 'C\'mon now, grab the ball', 'We gon\' see. I\'m out.'], roll), /: says "/);
  const { patchable } = await import('./lib/ai.mjs');
  assert.ok(patchable(found.split('\n')) && patchable(more.split('\n')) && patchable(mi.lint({ beats: [{ label: '', say: 'Look at the shot.' }, { label: 'WON', say: 'x' }] })), found);
  Object.assign(g4, g4was);
}
{
  // reality: a two-line subtitle breaks at its comma, and every drawn layer smaller than the frame sits inside the safe width
  const card = { say: 'Next morning, a friend wrote: "That canoe is too heavy"', text: '', hold: 2, shots: [], card: { kind: 'text', text: '"That canoe is too heavy"' } };
  const tl = timeline({ title: '', end_card: '', beats: [gBeat("Previously, on Sam's week...", 'g1'), gBeat('Five days later, the canoe was back on the car.', 'g2', 'the paddler'), card, gBeat('But then...', 'g3')] }, gRoll, [gLine(2), gLine(2.6), gLine(3), gLine(0.8)], styles.reality.look, null);
  const ls = await dressOf('reality', tl, { owner: 'Sam' });
  assert.deepEqual(ls.find(l => /canoe was back/.test(l.name ?? '')).image.says, ['Five days later,', 'the canoe was back on the car.']);
  for (const l of ls.filter(l => l.image && l.image.width < 1080)) assert.ok(l.x + (l.image.margin ?? 0) / 2 >= SAFE.x0 && l.x + l.image.width - (l.image.margin ?? 0) / 2 <= SAFE.x1, `${l.name} leaves the safe width`);
  // a closing quote stays with its sentence: no subtitle is a lone mark
  const quote = timeline({ title: '', end_card: '', beats: [gBeat("Previously, on Sam's week...", 'g1'), gBeat('It was. She said "done."', 'g2'), gBeat('But then...', 'g3')] }, gRoll, [gLine(2), gLine(2), gLine(0.8)], styles.reality.look, null);
  const said = (await dressOf('reality', quote, { owner: 'Sam' })).filter(l => /^subtitle/.test(l.name ?? '')).map(saidBy);
  assert.ok(said.includes('She said "done."') && said.every(x => /\p{L}/u.test(x)), JSON.stringify(said));
}
{
  // a species card and a strap sized to their reading time leave room for their own exits, however long the beat's line runs, or the
  // silent beat holds
  for (const [id, label, hook] of [['nature', 'Homo scalator', 'They gather.'], ['reality', 'the paddler', 'Previously, on this week...']]) for (let d = 1; d <= 4.001; d += 0.1) for (const silent of [false, true]) {
    const tl = timeline({ title: '', end_card: '', beats: [gBeat(hook, 'g1'), silent ? { ...gBeat('', 'g2', label), hold: d } : gBeat('One of them climbs.', 'g2', label), gBeat('It holds.', 'g3')] }, gRoll, [gLine(1.5), silent ? null : gLine(d), gLine(1)], styles[id].look, null);
    await dressOf(id, tl);
    assert.deepEqual(pace(tl, styles[id].look).breaks.filter(b => /whole for/.test(b)), [], `${id} ${d.toFixed(1)}${silent ? ' silent' : ''}`);
  }
  // under a subtitle the species card is glanceable: the day and hour go, and a long name goes too unless the line says it (two texts at once)
  gRoll[1].taken = '2026-11-10T19:01:00';
  for (const [label, say, want] of [['Homo scalator', 'One of them climbs the shelf.', 'Homo scalator'], ['Homo scalator nocturnus', 'One of them climbs the shelf.', undefined], ['Homo scalator nocturnus', 'Homo scalator nocturnus climbs.', 'Homo scalator nocturnus']]) {
    const tl = timeline({ title: '', end_card: '', beats: [gBeat('They gather.', 'g1'), gBeat(say, 'g2', label), gBeat('It holds.', 'g3')] }, gRoll, [gLine(1.5), gLine(3.2), gLine(1)], styles.nature.look, null);
    const ls = await dressOf('nature', tl);
    assert.deepEqual([ls.filter(l => !l.over && /Homo/.test(saidBy(l) ?? '')).map(saidBy)[0], pace(tl, styles.nature.look).breaks.filter(b => /at once/.test(b))], [want, []], label);
  }
  delete gRoll[1].taken;
}
{
  // fight: the hook's match-up is the two sides as the line names them, the opponent's tag coming in after the fighter's (on "versus") as
  // one graphic; an undercard label before the rounds; a round band that closes after its call; the result band's edge red when the
  // fighter wins; never a corner on screen; the chat in the labels' face (two faces a reel)
  const tl = timeline({ title: '', end_card: '', beats: [gBeat('Main event. Sam versus the pull-up bar.', 'g1'), gBeat('On the undercard, a dog against bath time.', 'g2'), gBeat('Round one. Sam goes for the bar, and it holds.', 'g3'), gBeat('Sam takes it on points.', 'g4', 'Sam, on points')] }, gRoll, [gLine(2.4), gLine(2), gLine(2.8), gLine(1.2)], styles.fight.look, null);
  const ls = await dressOf('fight', tl, { owner: 'Sam' }), of = n => ls.filter(l => l.name === n), tags = of('tag name'), round = of('round band')[0], r = tl.shots.find(s => s.b === 2);
  assert.deepEqual([tags.map(saidBy), tags[1].t0 > tags[0].t0, new Set(ls.filter(l => /^(?:tag|vs)/.test(l.name)).map(l => l.group)).size], [['SAM', 'THE PULL-UP BAR'], true, 1]);
  assert.deepEqual([of('undercard').length, round.t1 < r.t0 + r.dur - 0.05, saidBy(of('result winner')[0]), [...of('result band')[0].image.getContext('2d').getImageData(4, 100, 1, 1).data.slice(0, 3)]], [1, true, 'SAM', [0xd7, 0x26, 0x3d]]);
  assert.ok(!ls.some(l => /CORNER/.test(saidBy(l) ?? '')) && styles.fight.look.chat.font === 'Barlow Condensed');
  // the result band's edge by its label: "the challenger" is the fighter (red), the opponent blue, "A draw" none, and a short name only
  // matches a whole word ("Al" is not in "the ball")
  const edge = async (hook, label) => { tl.vos[0].text = hook; tl.beats[3].label = label; const [r, , b] = (await dressOf('fight', tl)).find(l => l.name === 'result band').image.getContext('2d').getImageData(4, 100, 1, 1).data; return r === 0xd7 ? 'red' : b === 0xde ? 'blue' : 'none'; };
  assert.deepEqual([await edge('Sam versus the pull-up bar.', 'The challenger, on points'), await edge('Sam versus the pull-up bar.', 'The pull-up bar, still standing'), await edge('Sam versus the pull-up bar.', 'A draw, both still standing'), await edge('Al versus the ball.', 'The ball, still standing')], ['red', 'blue', 'none', 'blue']);
  // its lint: a hook that is no match-up, a corner, a round call with nothing after it, an opponent nobody can be seen fighting and a
  // payoff with no label are sent back, each worded so the lines' patch fixes it (no whole rewrite); a good card passes
  const { patchable } = await import('./lib/ai.mjs'), fl = (...bs) => styles.fight.lint({ beats: bs.map(([say, label = '']) => ({ say, label })) });
  const bad = [...fl(['In the red corner...'], ['Round one.'], ['Sam wins.']), ...fl(['Sam versus the front camera.'], ['Sam wins.', 'Sam, by decision'])];
  assert.ok(bad.length === 5 && patchable(bad), bad.join('\n'));
  assert.deepEqual(fl(['Main event. Sam versus the pull-up bar.'], ['Round one. Sam goes for the bar, and it holds.'], ['Sam takes it on points.', 'Sam, on points']), []);
}
{
  // true crime: a long subtitle's plate stays in the safe width; the hook's time super is whole and silent on the first frame (the
  // thumbnail), and none is drawn when faces fill every band it could take
  gRoll.forEach((it, i) => { it.taken = `2026-11-2${i + 1}T19:0${i}:00`; });
  const tl = timeline({ title: '', end_card: '', beats: [gBeat('One Tuesday evening, Sam carried the heavy canoe all the way down to the lake.', 'g1'), gBeat('The night before, a friend said it could not be done.', 'g2'), gBeat('It was.', 'g3')] }, gRoll, [gLine(4), gLine(3), gLine(1)], styles.truecrime.look, null);
  const ls = await dressOf('truecrime', tl), hook = ls.find(l => l.name === 'time' && l.t0 === 0);
  assert.ok(ls.filter(l => l.name === 'subtitle').every(l => l.x >= SAFE.x0 && l.x + l.image.width <= SAFE.x1) && hook.enter === 'cut' && !hook.sound);
  assert.ok(!(await dressOf('truecrime', tl, { faces: [{ x: 300, y: 0, w: 480, h: 1100 }] })).some(l => l.name === 'time'), 'no super over the eyes');
  // a closing quote stays with its sentence (no subtitle is a lone mark), and the case file's words are up their reading time from the cut
  const file = { say: '', text: '', hold: 2, shots: [], card: { kind: 'casefile', text: 'Case file: the heavy canoe' } };
  const cased = timeline({ title: '', end_card: '', beats: [gBeat('One Tuesday evening, a canoe went missing.', 'g1'), file, gBeat("It was. She said 'done.'", 'g3')] }, gRoll, [gLine(3), null, gLine(2)], styles.truecrime.look, null);
  const subs = (await dressOf('truecrime', cased)).filter(l => l.name === 'subtitle').map(saidBy);
  assert.ok(subs.includes("She said 'done.'") && subs.every(x => /\p{L}/u.test(x)), JSON.stringify(subs));
  assert.deepEqual(pace(cased, styles.truecrime.look).breaks.filter(x => /Case file/.test(x)), []);
  // ...and a subtitle made of the card's words, under a line spoken over the card, is the line's, not the card's words coming in late
  const voiced = timeline({ title: '', end_card: '', beats: [gBeat('One evening, a canoe went missing.', 'g1'), { ...file, say: 'Nobody believed her. The heavy canoe.' }, gBeat('It was back by morning.', 'g2'), gBeat('It holds.', 'g3')] }, gRoll, [gLine(2.4), gLine(2.2), gLine(2), gLine(1)], styles.truecrime.look, null);
  await dressOf('truecrime', voiced);
  assert.deepEqual(pace(voiced, styles.truecrime.look).breaks.filter(x => /Case file/.test(x)), []);
  // a time super sits over the subtitle, so it is glanceable: in a week with a Wednesday every day is in three letters
  gRoll.forEach((it, i) => { it.taken = `2026-11-1${i + 1}T19:0${i}:00`; });
  const wed = timeline({ title: '', end_card: '', beats: [gBeat('One Wednesday evening, they gather by the water.', 'g1'), gBeat('The next night, a friend said it could not be done.', 'g2'), gBeat('It was.', 'g3')] }, gRoll, [gLine(3), gLine(3), gLine(1)], styles.truecrime.look, null);
  const supers = (await dressOf('truecrime', wed)).filter(l => l.name === 'time').map(saidBy);
  assert.deepEqual([supers, pace(wed, styles.truecrime.look).breaks.filter(x => /at once/.test(x))], [['WED 7:00 PM', 'THU 7:01 PM'], []]);
  gRoll.forEach(it => delete it.taken);
}

// fallback variants: the day's rotation never picks one, fits() or --sub does; a fallback is one moment (no clip count to fill, no clip
// in three beats), and the full framing needs a thread (a chat, or a doubt said aloud, before a later clip), never a place that comes back
{
  const tc = styles.truecrime, fb = brief(roll, tc, { sub: 'record' });
  assert.deepEqual([0, 1, 2, 3].map(seed => brief(roll, tc, { seed }).limits.subs[0]), ['case', 'case', 'case', 'case']);
  assert.deepEqual([fb.limits.fallback, fb.limits.minBeats, fb.limits.spineMax], [true, 2, 3]);
  assert.match(fb.text, /plain variant[\s\S]*may simply say when and where/);
  for (const [id, s] of Object.entries(styles)) if (s.fits) assert.ok(s.subs.find(v => v.id === s.fits([]).sub)?.fallback, `${id}: its fallback is marked fallback`);
  const vs = [1, 2, 3].map(k => ({ id: `v${k}`, kind: 'video', dur: 6, file: `v${k}.mov`, taken: `2026-11-2${k}T10:00`, epoch: k, origin: 'camera', desc: desc({ kind: 'video', moments: [{ t0: 1, t1: 4, what: 'swings' }] }) }));
  const one = { premise: 'Someone swings at a ball in the garden.', spine: ['v3'], sub: 'record', title: 'The Swing', end_card: '', beats: [beat('hook', '', 'One morning, in the garden.', [['v3', 0]]), beat('setup', '', 'They try once.', [['v3', 1]]), beat('payoff', 'therefore', 'Then they swing.', [['v3', 3]])] };
  const lf = brief(vs, tc, { sub: 'record' }).limits, lcase = brief(vs, tc).limits, found = lint(repair(one, vs, lf), vs, lf).join('\n');
  assert.ok(/v3 shows in 3 beats/.test(found) && !/slideshow/.test(found), found);
  // the full variant: one clip told in several beats is no slideshow (no second clip is forced in); a single clip beat is
  assert.doesNotMatch(lint(repair(one, vs, lcase), vs, lcase).join('\n'), /slideshow/);
  assert.match(lint(repair({ ...one, beats: one.beats.slice(0, 1) }, vs, lcase), vs, lcase).join('\n'), /only 1 of the plan's beats show a clip/);
  const at = (id, kind, h, over = {}) => ({ id, kind, dur: kind === 'video' ? 8 : 0, taken: `2026-11-24T${String(h).padStart(2, '0')}:00`, place: 'place A', desc: desc({ kind, moments: kind === 'video' ? [{ t0: 1, t1: 3, what: 'w' }] : [], ...over }) });
  const back = [at('a', 'video', 9), at('b', 'photo', 12), at('c', 'video', 20)];
  assert.deepEqual([tc.fits(back).sub, tc.fits([at('a', 'video', 9, { heard: [{ t0: 1, t1: 2, text: 'You will never land it' }] }), ...back.slice(1)]).sub], ['record', 'case']);
  // P6: the beat before the payoff on the payoff's clip needs footage of its own before the payoff starts
  const b6 = (role, say, item, start) => ({ role, say, text: '', label: '', hold: 2, shots: [{ item, start }] });
  const p6 = s => planPace({ beats: [b6('hook', 'In the red corner...', 'c01', 0), b6('turn', 'Round one.', 'c03', 0.7), b6('payoff', 'Still going.', 'c03', s)] }, usable, {}).join('\n');
  assert.ok(/beat 2 and the payoff both play c03, but the payoff starts 1\.9 s/.test(p6(1.9)) && !/both play/.test(p6(12)));
  // P7: a payoff that starts inside the hook's footage of the same clip, or a clip too short for both, replays the hook
  const p7 = (item, s) => planPace({ beats: [b6('hook', 'In the red corner...', item, 0), b6('payoff', 'Still going.', item, s)] }, usable, {}).join('\n');
  assert.deepEqual([p7('c03', 0), p7('c02', 1), p7('c03', 12)].map(x => /replays the hook's footage/.test(x)), [true, true, false]);
  // lint: a roast's chained "-ass" words are not a list; "hooded" is clothes; the mission contact never talks about the picture
  const said = say => lint({ title: '', end_card: '', beats: [beat('hook', '', say, [['c03', 0]])] }, usable, { you: true }).join('\n');
  assert.deepEqual([/list of three/.test(said('Look at you, canoe-dragging-ass, lake-staring-ass dude, paddle up.')), /list of three/.test(said('A canoe, a paddle, and a lake.'))], [false, true]);
  assert.match(said('Someone in a hooded top waits.'), /names "hooded"/);
  assert.match(styles.mission.lint({ beats: [{ label: 'Cat Run', say: 'A cat walks across the shot.' }, { label: 'PASSED', say: 'Fine.' }] }).join('\n'), /the hook: says "the shot"/);
  // pace: a fragment of four words or fewer may run fast (Fish says them at about 4.7 a second); a card's own words drawn as a layer are the card's
  const base = { total: 12, musicLed: false, talkMax: 1, shots: [{ t0: 0, dur: 12, kind: 'photo', b: 0 }], texts: [], layers: [] };
  const quick = n => pace({ ...base, vos: [{ t0: 1, dur: n / 5, text: Array(n).fill('go').join(' '), b: 0 }] }, {}).breaks.join('\n');
  assert.deepEqual([/words a second/.test(quick(4)), /words a second/.test(quick(5))], [false, true]);
  const carded = { ...base, vos: [], shots: [{ t0: 0, dur: 2, kind: 'photo', b: 0 }, { t0: 2, dur: 3, kind: 'card', b: 1, card: { kind: 'time', text: 'Two hours later' } }, { t0: 5, dur: 7, kind: 'photo', b: 2 }], layers: [{ image: text('TWO HOURS LATER'), t0: 2.1, t1: 5 }] };
  assert.deepEqual(pace(carded, {}).texts.map(x => x.kind), ['card']);
  assert.deepEqual(pace({ ...carded, shots: carded.shots.map(s => (s.card ? { ...s, card: { ...s.card, text: 'Two hours later.' } } : s)) }, {}).texts.map(x => x.kind), ['card'], 'drawn without its stop');
  // ...and when they come in a second after the cut, that second is not time to read the card
  assert.match(pace({ ...carded, layers: [{ ...carded.layers[0], t0: 3 }] }, {}).breaks.join('\n'), /"Two hours later" is up 3\.00 s at 2\.0 s, whole for 2\.00 s/);
  // (other words that come in later are not the card's)
  assert.deepEqual(pace({ ...carded, layers: [...carded.layers, { image: text('BLUE CORNER'), t0: 3, t1: 5 }] }, {}).breaks.filter(b => /Two hours later/.test(b)), []);
  assert.match((await import('./lib/looks.mjs')).CAPTION_VOICE, /A day or an hour in one caption at most/);
}

// ffmpeg, whisper and the Swift tools read other people's files: no key of any kind reaches them
const keys = { SUPABASE_SERVICE_ROLE_KEY: 'x', SUPABASE_URL: 'x', S3_ACCESS_KEY_ID: 'x', S3_SECRET_ACCESS_KEY: 'x', ANTHROPIC_API_KEY: 'x', FISH_API_KEY: 'x', GH_TOKEN: 'x' };
const before = { ...process.env };
Object.assign(process.env, keys);
assert.deepEqual(Object.keys(keys).filter(k => k in childEnv()), []);
assert.ok(Object.keys(childEnv()).some(k => /^path$/i.test(k))); // Windows spells it Path
for (const k of Object.keys(keys)) if (k in before) process.env[k] = before[k]; else delete process.env[k];

// speed: every stage says when it starts, as "@stage <name>" on its own line (the worker shows it as the job's progress), in this order
assert.deepEqual([...readFileSync(path.join(engine, 'rushes.mjs'), 'utf8').matchAll(/console\.log\('@stage (\w+)'\)/g)].map(m => m[1]), ['ingest', 'describe', 'story', 'voice', 'cut', 'render']);
// the render bench pins one music track for every run, since rushes.mjs picks one by --name, which differs per run
assert.match(readFileSync(path.join(engine, 'deploy', 'bench-render.mjs'), 'utf8'), /\.\.\.\(bed \? \['--bed', bed\] : \[\]\)\]/);

// speed, the describe warm-up (a stand-in for the API, no network): one request that is a note's own but for its content and max_tokens 1,
// then every new item at once. When the warm-up fails, or with RUSHES_DESCRIBE_WARM=0, the first item goes alone as before.
{
  const { describe, MODELS, describeCalls, warmDescribe, notesWanted, SHORTLIST } = await import('./lib/ai.mjs');
  const note = JSON.stringify({ kind: 'photo', mirrored: 'no', visible_text: '', unreadable_text: '', said_in_chat: [], redact: [], heard_names: [], people: '', people_count: 0, filming: 'cannot_tell', filming_evidence: '', setting_evidence: '', setting: '', setting_sure: false, moments: [], faces: [], filter: false, censor: [], clip_music: 'none', clip_music_why: '', main_subject: 'a cup', summary: 'a cup', details: [], incidental: [], cannot_tell: [], comedy: '', funny: { face: 0, action: 0, staged: 0, text: 0, sound: 0 }, funny_why: '', best_start: 0, sensitive: false, sensitive_why: '' });
  const realFetch = globalThis.fetch, hadKey = 'ANTHROPIC_API_KEY' in process.env, oldKey = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = 'test';
  let seen = [], open = 0, most = 0, refuse = false;
  const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(init.body);
    seen.push(body); most = Math.max(most, ++open);
    await new Promise(r => setTimeout(r, 15));
    open--;
    if (refuse && body.max_tokens === 1) return json({ type: 'error', error: { type: 'invalid_request_error', message: 'refused' } }, 400);
    return json({ id: 'm', type: 'message', role: 'assistant', model: body.model, content: [{ type: 'text', text: body.max_tokens === 1 ? '{' : note }], stop_reason: body.max_tokens === 1 ? 'max_tokens' : 'end_turn', usage: { input_tokens: 9, output_tokens: 1, cache_creation_input_tokens: body.max_tokens === 1 ? 7576 : 0, cache_read_input_tokens: body.max_tokens === 1 ? 0 : 7576 } });
  };
  const dir = await mkdtemp(path.join(os.tmpdir(), 'rushes-warm-'));
  const roll = n => Array.from({ length: n }, (_, i) => ({ id: `c0${i}`, name: `${i}.jpg`, kind: 'photo', hash: `h${i}`, frames: [], origin: 'camera', lens: 'back', mirrored: false }));
  const run = async (model, env) => { seen = []; most = 0; process.env.RUSHES_DESCRIBE_WARM = env; await describe(roll(3), { cacheDir: dir, fresh: true, model }); return seen; };
  const req = ({ messages, max_tokens, ...rest }) => rest;
  const warm = await run(MODELS.sonnet, '1');
  assert.deepEqual([warm.length, warm[0].max_tokens, warm[0].messages[0].content, most], [4, 1, [{ type: 'text', text: 'warmup' }], 3], 'the warm-up, then all three at once');
  assert.deepEqual(req(warm[0]), req(warm[1]), 'the warm-up is the note request itself');
  assert.ok(warm[0].system[0].cache_control && warm[0].output_config.format, 'with the rules marked for caching and the schema');
  // the report's describe_calls: the three notes, each read the cache the warm-up wrote
  const { n, cache_reads, cache_writes, out_tokens, warm_ms, wall_ms, slowest_ms } = describeCalls;
  assert.deepEqual([n, cache_reads, cache_writes, out_tokens], [3, 3 * 7576, 0, 3]);
  assert.ok(warm_ms >= 10 && slowest_ms >= 10 && wall_ms >= slowest_ms, JSON.stringify(describeCalls));
  refuse = true;
  assert.deepEqual([(await run(MODELS.opus, '1')).map(b => b.max_tokens), most], [[1, 4000, 4000, 4000], 2], 'a failed warm-up: the first note alone, then the rest');
  assert.deepEqual([(await run(MODELS.haiku, '0')).map(b => b.max_tokens), most], [[4000, 4000, 4000], 2], 'switched off: as before');
  // the pipeline's clips, each its own describe(), after a failed warm-up: the first note still goes alone and the others wait for it
  process.env.RUSHES_DESCRIBE_WARM = '1'; seen = []; most = 0;
  await warmDescribe(MODELS.haiku);
  await Promise.all(roll(3).map(one => describe([one], { cacheDir: dir, fresh: true, model: MODELS.haiku })));
  assert.deepEqual([seen.map(b => b.max_tokens), most], [[1, 4000, 4000, 4000], 2], 'not three notes at once, each storing the rules');
  // the warm-up starts during ingest only when a note will be asked for: never for a remake whose shortlist is already described
  assert.deepEqual([notesWanted(0, 5, false), notesWanted(3, SHORTLIST, true), notesWanted(3, SHORTLIST, false), notesWanted(3, SHORTLIST - 1, true), notesWanted(20, 0, true)], [false, false, true, true, true]);
  // the pipeline asks for one item at a time, as each ingest ends: the same note requests as for the whole roll at once
  const whole = (await run(MODELS.sonnet, '1')).map(b => JSON.stringify(b)).sort();
  seen = [];
  for (const one of roll(3)) await describe([one], { cacheDir: dir, fresh: true });
  assert.deepEqual(seen.map(b => JSON.stringify(b)).sort(), whole, 'one item at a time: the same requests, and no second warm-up');
  // a cached flag of an injury made under the old rule is described again, once; one made under the new rule, or for another reason, stands
  const { noteFile } = await import('./lib/ai.mjs'), three = roll(3), flags = [{ sensitive_why: 'red marks on a back, possible injury' }, { sensitive_why: 'possible injury', rule: 2 }, { sensitive_why: 'medical details' }];
  for (const [k, f] of flags.entries()) await writeFile(noteFile(dir, three[k]), JSON.stringify({ sensitive: true, ...f }));
  seen = [];
  await describe(three, { cacheDir: dir });
  assert.deepEqual([seen.filter(b => b.max_tokens > 1).length, three.map(i => !!i.desc.sensitive)], [1, [false, true, true]], 'only the old injury flag is asked again');
  globalThis.fetch = realFetch;
  delete process.env.RUSHES_DESCRIBE_WARM;
  if (hadKey) process.env.ANTHROPIC_API_KEY = oldKey; else delete process.env.ANTHROPIC_API_KEY;
  await rm(dir, { recursive: true, force: true });
}

// speed, the pipeline: the clips ingest hands on before the roll is in are never ones duplicates() leaves out (only a second copy of a file
// can be a clip; a burst is photos, and a photo always waits)
{
  const { settled, duplicates } = await import('./lib/ingest.mjs');
  const it = (name, kind, hash, epoch) => ({ name, kind, hash, epoch, origin: 'camera', taken: '2026-12-01T10:00', look: '0'.repeat(16) });
  const roll = [it('e', 'video', 'y', 5), it('a', 'video', 'x', 1), it('b', 'video', 'x', 2), it('c', 'photo', 'p', 3), it('d', 'photo', 'q', 4), it('f', 'video', 'p', 6)];
  const early = [...settled(roll)], dropped = duplicates(roll).map(d => d.item);
  assert.deepEqual(early.map(i => i.name).sort(), ['a', 'e']);
  assert.deepEqual(early.filter(i => dropped.includes(i)), []);
}

// speed, one pass: a wanted second takes the pass's nearest frame, never one more than 0.11 s away (that second is grabbed as before)
{
  const { nearest } = await import('./lib/ingest.mjs');
  const pass = [0, 1, 2, 3].map(k => ({ t: k / 6 })); // 6 a second
  assert.deepEqual([nearest(pass, 0.2)?.t, nearest(pass, 0.45)?.t, nearest(pass, 0.62), nearest([], 0)], [1 / 6, 0.5, null, null]);
  // a pass's folder that cannot be deleted (here its parent is read-only, on Windows a file antivirus holds) is left behind, never thrown
  const { dropPass } = await import('./lib/ingest.mjs'), { chmod, mkdir } = await import('node:fs/promises');
  const top = await mkdtemp(path.join(os.tmpdir(), 'rushes-pass-')), big = path.join(top, 'c01-big');
  await mkdir(big); await writeFile(path.join(big, '0001.jpg'), '');
  if (process.platform !== 'win32') { // chmod cannot make a folder read-only on Windows
    await chmod(top, 0o500);
    await dropPass(big);
    await chmod(top, 0o700);
    assert.deepEqual(await readdir(big), ['0001.jpg']);
  }
  await dropPass(big); assert.deepEqual(await readdir(top), []);
  await rm(top, { recursive: true });
}

// speed, hardware decode (a stand-in for ffmpeg): never for a short clip; a hardware pass that sees no frame or fails runs again in software;
// a clip that software cannot read either does not count against the hardware; once software worked after hardware failed, no more hardware
{
  const { decodePass } = await import('./lib/ingest.mjs');
  const before = process.env.RUSHES_HWDEC, calls = [];
  let mode = '';
  const run = async a => {
    calls.push(a[0] === '-hwaccel' ? a[1] : 'software');
    if (a[0] === '-hwaccel' && mode === 'throw') throw new Error('ffmpeg failed: Device creation failed');
    return { stderr: a[0] === '-hwaccel' || mode === 'bad' ? '' : 'pts_time:0' };
  };
  process.env.RUSHES_HWDEC = 'videotoolbox';
  await decodePass([], 5, [], run);
  mode = 'bad'; await decodePass([], 20, [], run);
  mode = 'throw'; await decodePass([], 20, [], run);
  mode = ''; await decodePass([], 20, [], run);
  assert.deepEqual(calls, ['software', 'videotoolbox', 'software', 'videotoolbox', 'software', 'software']);
  if (before === undefined) delete process.env.RUSHES_HWDEC; else process.env.RUSHES_HWDEC = before;
}

// speed, the ingest cache: an item read from it is the item a decode gives, with the same frame files byte for byte (and the 6 fps samples
// where Apple Vision reads them), also under another id (the roll grew an earlier item); an entry with a frame gone or a broken item.json is
// a miss, never an error; RUSHES_INGEST_CACHE=0 neither reads nor writes it. Runs beside the tests below (about 3 s of decoding).
const ingestCache = (async () => {
  const { ingest, swiftTool } = await import('./lib/ingest.mjs'), { ffmpeg } = await import('./lib/ff.mjs');
  const { mkdir, readFile, utimes, unlink } = await import('node:fs/promises');
  const top = await mkdtemp(path.join(os.tmpdir(), 'rushes-ingest-')), roll = path.join(top, 'roll'), cache = path.join(top, 'cache');
  await mkdir(roll);
  const make = (name, ...a) => ffmpeg([...a, path.join(roll, name)]);
  await Promise.all([make('b.mp4', '-f', 'lavfi', '-i', 'testsrc2=s=320x240:r=30:d=2', '-f', 'lavfi', '-i', 'sine=f=440:d=2', '-pix_fmt', 'yuv420p'), make('c.png', '-f', 'lavfi', '-i', 'testsrc=s=200x150', '-frames:v', '1')]);
  const run = async name => ({ ...await ingest(roll, path.join(top, name), { cache }), dir: path.join(top, name, 'frames') });
  const sixFps = await swiftTool('sense');
  const files = async (r, it) => [...it.frames.flatMap(f => [f.file, f.small].filter(Boolean)), ...(sixFps && it.kind === 'video' ? (await readdir(path.join(r.dir, `${it.id}-6fps`))).map(f => path.join(r.dir, `${it.id}-6fps`, f)) : [])];
  const seen = async r => Promise.all(r.items.map(async it => ({ it: JSON.stringify({ ...it, id: '' }).replaceAll(JSON.stringify(path.join(r.dir, it.id)).slice(1, -1), 'F'), bytes: await Promise.all((await files(r, it)).map(f => readFile(f, 'base64'))) })));
  const cold = await run('cold');
  const day = new Date(Date.now() - 864e5);
  await make('a.png', '-f', 'lavfi', '-i', 'color=c=red:s=160x120', '-frames:v', '1'); await utimes(path.join(roll, 'a.png'), day, day);
  const warm = await run('warm');
  assert.deepEqual([cold.cached, warm.cached, warm.items[0].name], [0, 2, 'a.png']);
  assert.ok(cold.items.some(i => i.kind === 'video' && i.frames.length >= 3 && i.marks));
  assert.deepEqual((await seen(warm)).slice(1), await seen(cold), 'the same items and frame files, read from the cache under new ids');
  const entry = it => readdir(cache).then(es => path.join(cache, es.find(e => e.startsWith(it.hash))));
  const [clip, photo] = ['video', 'photo'].map(k => cold.items.find(i => i.kind === k));
  await unlink(path.join(await entry(clip), `x${clip.frames[1].file.slice(path.join(cold.dir, clip.id).length)}`));
  await writeFile(path.join(await entry(photo), 'item.json'), '{"frames": [');
  const half = await run('half');
  assert.equal(half.cached, 1, 'a frame gone or a broken item.json: decoded again');
  assert.deepEqual(await seen(half), await seen(warm));
  const stale = path.join(cache, 'x-1-ingest-0000000000'), today = path.join(cache, 'y-1-ingest-0000000000.1.c01'), twoDays = new Date(Date.now() - 2 * 864e5);
  await mkdir(stale); await mkdir(today); await utimes(stale, twoDays, twoDays);
  assert.equal((await run('mended')).cached, 3, 'and kept again whole, so the next make reads it');
  assert.deepEqual([existsSync(stale), existsSync(today)], [false, true], 'a folder of another tag goes once a day old');
  await rm(today, { recursive: true });
  const gone = await entry(photo), kept = path.join(await entry(warm.items[0]), 'item.json');
  await rm(gone, { recursive: true });
  process.env.RUSHES_INGEST_CACHE = '0';
  const off = await run('off');
  delete process.env.RUSHES_INGEST_CACHE;
  assert.deepEqual([off.cached, existsSync(kept), existsSync(gone)], [0, true, false], 'off: a whole entry is not read, a missing one not written');
  assert.deepEqual(await seen(off), await seen(warm));
  // a clip whose senses fell back (here its sound copy cannot be written, so the pass fails) is not kept: the next make decodes it again,
  // and gets its marks; fresh (--fresh) reads nothing
  const cache2 = path.join(top, 'cache2'), sore = path.join(top, 'sore'), clipOf = r => r.items.find(i => i.kind === 'video');
  const fell = await ingest(roll, sore, { cache: cache2, probed: its => mkdirSync(path.join(sore, 'frames', `${its.find(i => i.kind === 'video').id}.wav`)) });
  const healed = await ingest(roll, path.join(top, 'healed'), { cache: cache2 }), fresh = await ingest(roll, path.join(top, 'fresh'), { cache: cache2, fresh: true });
  assert.deepEqual([clipOf(fell).marks, healed.cached, !!clipOf(healed).marks, fresh.cached], [null, 2, true, 0]);
  // a rename refused for a moment (EPERM: antivirus on Windows still holds a file in it) is tried again, so every entry is written whole
  const { createRequire, syncBuiltinESMExports } = await import('node:module');
  const fsp = createRequire(import.meta.url)('node:fs/promises'), realRename = fsp.rename, cache3 = path.join(top, 'cache3'), refused = new Map();
  fsp.rename = async (a, b) => { if (String(a).startsWith(cache3) && (refused.get(a) ?? 0) < 2) { refused.set(a, (refused.get(a) ?? 0) + 1); throw Object.assign(new Error('held'), { code: 'EPERM' }); } return realRename(a, b); };
  syncBuiltinESMExports();
  try { await ingest(roll, path.join(top, 'held'), { cache: cache3 }); } finally { fsp.rename = realRename; syncBuiltinESMExports(); }
  assert.deepEqual([refused.size, (await readdir(cache3)).filter(e => /-ingest-\w+$/.test(e)).length, (await readdir(cache3)).length], [3, 3, 3]);
  // `rushes.mjs notes`: ingest and describe only, one JSON line; with every note cached it pays nothing (no key to pay with), and on the
  // worker (RUSHES_NOTES) the ingest cache goes in the person's notes folder
  const photos = path.join(top, 'photos'), notesDir = path.join(top, 'notes');
  await mkdir(photos); await mkdir(notesDir);
  for (const it of warm.items.filter(i => i.kind === 'photo')) {
    await writeFile(path.join(photos, it.name), await readFile(it.file));
    await writeFile(noteFile(notesDir, it), JSON.stringify(desc()));
  }
  const { execFile } = await import('node:child_process');
  const out = await new Promise((ok, no) => execFile(process.execPath, [path.join(engine, 'rushes.mjs'), 'notes', photos, '--name', `test-notes-${process.pid}`, '--clean'], { env: { ...process.env, RUSHES_NOTES: notesDir, ANTHROPIC_API_KEY: 'none', RUSHES_INGEST_CACHE: '1' } }, (e, so) => (e ? no(e) : ok(so))));
  assert.deepEqual(JSON.parse(out.trim().split('\n').at(-1)), { notes: 2, cached: 2, usd: 0, skipped: [] });
  assert.equal((await readdir(notesDir)).filter(f => f.includes('-ingest-')).length, 2);
  assert.ok(!existsSync(path.join(engine, 'work', `test-notes-${process.pid}-notes`)), '--clean');
  await rm(top, { recursive: true, force: true });
})();

// speed, story: breaks in the premise alone ask for no rewrite; RUSHES_LINT_PREMISE=0 lets off only a premise that is too long
{
  const { triggers } = await import('./lib/ai.mjs');
  const before = process.env.RUSHES_LINT_PREMISE, premise = ['the premise: says "he" about someone. Write "they"', 'the premise is 20 words. Retell it'];
  delete process.env.RUSHES_LINT_PREMISE;
  assert.deepEqual([triggers(premise).length, triggers([...premise, 'beat 2: the line is 15 words. 12 is the limit']).length], [0, 1]);
  process.env.RUSHES_LINT_PREMISE = '0';
  assert.deepEqual(triggers(premise), [premise[0]]);
  if (before === undefined) delete process.env.RUSHES_LINT_PREMISE; else process.env.RUSHES_LINT_PREMISE = before;
}

// speed, story: a middle beat the writer called the payoff becomes a turn, which P5 accepts and the timeline cuts exactly as before, even
// when the reel is too long and a middle beat has to go (a "setup" would be kept there)
{
  const { codeFix } = await import('./lib/ai.mjs');
  const p = { title: '', end_card: '', beats: ['hook', 'payoff', 'setup', 'payoff'].map((role, i) => ({ role, link: '', who: '', sfx: [], say: 'one two three', text: '', hold: 2, shots: [{ item: ['c03', 'c01', 'c02', 'c03'][i], start: 0 }] })) };
  const fixed = codeFix(p);
  assert.deepEqual(fixed.beats.map(b => b.role), ['hook', 'turn', 'setup', 'payoff']);
  assert.deepEqual([planPace(p, usable).filter(x => /in the middle/.test(x)).length, planPace(fixed, usable).filter(x => /in the middle/.test(x)).length], [1, 0]);
  const long = p.beats.map(() => ({ file: 'v.wav', dur: 12, rate: 24000, age: 1 })), cutOf = pl => { const tl = timeline(pl, items, long, styles.roast.look, null); return JSON.stringify([tl.shots, tl.vos, tl.total]); };
  assert.equal(cutOf(fixed), cutOf(p));
  assert.notEqual(cutOf({ ...p, beats: p.beats.map((b, i) => (i === 1 ? { ...b, role: 'setup' } : b)) }), cutOf(p), 'the test reel is long enough to lose a beat');
}

// speed, story: the brief says the rules first drafts kept breaking as counts (the time order, where the payoff's clip may go), and RUSHES_BRIEF_RULES=0 leaves the section out
{
  const before = process.env.RUSHES_BRIEF_RULES, seven = Array.from({ length: 7 }, (_, k) => ({ ...items[2], id: `c0${k + 1}`, epoch: k }));
  delete process.env.RUSHES_BRIEF_RULES;
  assert.match(brief(seven, styles.roast).text, /COUNT BEFORE YOU ANSWER\n- 5 to 6 beats\.\n- 60 words at most[\s\S]*ids are numbered in time order[\s\S]*never in beats 2 to N-2/);
  process.env.RUSHES_BRIEF_RULES = '0';
  assert.doesNotMatch(brief(seven, styles.roast).text, /COUNT BEFORE/);
  if (before === undefined) delete process.env.RUSHES_BRIEF_RULES; else process.env.RUSHES_BRIEF_RULES = before;
}

// speed, story: a draft whose only break is in the words of a line gets the patch (one small call, the line spliced in) instead of the whole
// rewrite; a patch that is no cleaner, or leaves a break, falls back to the whole rewrite, and RUSHES_STORY_PATCH=0 goes straight to it as before
{
  const { story, patchable } = await import('./lib/ai.mjs');
  const three = 'beat 2: "Two tries, a slip, and a" is a list of three. Keep the one that matters, or two';
  assert.deepEqual([[three], [three, 'beat 3: shows c02, taken before the item of the beat before it. Keep the middle in time order'], ['the premise: "a, b, and c" is a list of three. Keep'], ['beat 2 (card): "x" is a stock line. Say'], []].map(patchable), [true, false, false, false, false]);
  const before = process.env.RUSHES_STORY_PATCH, beat = (role, item, say, start = 0) => ({ role, link: role === 'hook' ? '' : 'but', who: '', sfx: [], say, text: '', hold: 2, shots: [{ item, start }] });
  const draft = (line, hook = 'This is the last try of the day.') => ({ premise: 'Someone tries the jump all day, but it ends in the pool.', spine: ['c02', 'c03'], sub: 'chain', title: 'The jump', end_card: '', beats: [beat('hook', 'c03', hook), beat('turn', 'c02', line), beat('payoff', 'c03', 'Straight into the pool.', 12)] });
  const run = async (patchLine, hook) => {
    const kinds = [];
    const send = async body => {
      const last = body.messages[0].content.at(-1).text, kind = last.startsWith('YOUR DRAFT') ? 'patch' : last.includes('YOUR FIRST DRAFT') ? 'rewrite' : 'draft';
      kinds.push(kind);
      assert.equal(body.max_tokens, kind === 'patch' ? 4000 : 32000, 'a draft or a rewrite asks for 32,000 tokens, never a lower cap it could be cut off at');
      if (kind === 'patch') assert.match(last, hook ? /Return beats 1, 2, and any other/ : /Return beat 2, and any other/);
      const data = kind === 'patch' ? { beats: [{ n: 2, say: patchLine, text: '' }], title: '', end_card: '' } : kind === 'draft' ? draft('Two tries, a slip, and a fall.', hook) : draft('One slip on the wet edge.');
      return { model: 'claude-sonnet-5-5', stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'text', text: JSON.stringify(data) }] };
    };
    const plan = await story(items.slice(0, 3), styles.roast, { send });
    assert.deepEqual(plan.calls.map(c => [c.kind, c.out_tokens, c.thinking_tokens, c.first_token_ms, c.hedged]), kinds.map(k => [k, 1, null, null, false]), 'story_calls: one entry a call, numbers only');
    return [kinds, plan.beats[1].say, plan.issues.length];
  };
  delete process.env.RUSHES_STORY_PATCH;
  assert.deepEqual(await run('One slip on the wet edge.'), [['draft', 'patch'], 'One slip on the wet edge.', 0]);
  assert.deepEqual(await run('Two tries, a slip, and a fall.'), [['draft', 'patch', 'rewrite'], 'One slip on the wet edge.', 0]);
  assert.deepEqual(await run('One slip on the wet edge.', 'A run, a jump, and a splash.'), [['draft', 'patch', 'rewrite'], 'One slip on the wet edge.', 0], 'a patch that leaves a break is dropped');
  process.env.RUSHES_STORY_PATCH = '0';
  assert.deepEqual(await run('One slip on the wet edge.'), [['draft', 'rewrite'], 'One slip on the wet edge.', 0]);
  if (before === undefined) delete process.env.RUSHES_STORY_PATCH; else process.env.RUSHES_STORY_PATCH = before;
  // a patch leaves the shots as the draft had them, even a middle payoff's that codeFix made a turn (repair gives a turn a shorter lead)
  const timed = [items[0], { ...items[1], dur: 20, desc: { ...items[1].desc, moments: [{ t0: 10, t1: 12, what: 'w' }] } }, items[2]], payoffMid = d => ({ ...d, beats: d.beats.map((x, i) => (i === 1 ? { ...x, role: 'payoff', shots: [{ item: 'c02', start: 7.5 }] } : x)) });
  const kept = await story(timed, styles.roast, { send: async body => { const patch = body.messages[0].content.at(-1).text.startsWith('YOUR DRAFT'); return { model: 'claude-sonnet-5-5', stop_reason: 'end_turn', usage: { input_tokens: 0, output_tokens: 0 }, content: [{ type: 'text', text: JSON.stringify(patch ? { beats: [{ n: 2, say: 'One slip on the wet edge.', text: '' }], title: '', end_card: '' } : payoffMid(draft('Two tries, a slip, and a fall.'))) }] }; } });
  assert.deepEqual([kept.calls.map(c => c.kind), kept.beats[1].role, kept.beats[1].shots[0].start, kept.beats[1].say], [['draft', 'patch'], 'turn', 7.5, 'One slip on the wet edge.']);
  // an attempt the stream gave up on (info.wasted) is paid for and listed as 'aborted' before the call that answered
  const { spend } = await import('./lib/ai.mjs'), usd = spend.usd, ok = { model: 'claude-sonnet-5-5', stop_reason: 'end_turn', usage: { input_tokens: 0, output_tokens: 0 }, content: [{ type: 'text', text: JSON.stringify(draft('One slip on the wet edge.')) }] };
  const paid = await story(items.slice(0, 3), styles.roast, { send: async (body, opts, info) => { info.wasted = [{ model: 'claude-sonnet-5-5', usage: { input_tokens: 1e6, output_tokens: 0 } }]; return ok; } });
  assert.deepEqual([paid.calls.map(c => c.kind), +(spend.usd - usd).toFixed(6)], [['aborted', 'draft'], 2]);
  // a cache read costs 0.05x the input price on Sonnet 5.5 and Opus 5.5, 0.1x on Haiku 5.5 (pricing page, 2026-12-05)
  const read = async model => { const was = spend.usd, p = await story(items.slice(0, 3), styles.roast, { send: async () => ({ ...ok, model, usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 1e6 } }) }); return +((spend.usd - was) / p.calls.length).toFixed(6); };
  assert.deepEqual([await read('claude-sonnet-5-5'), await read('claude-opus-5-5'), await read('claude-haiku-5-5')], [0.1, 0.2, 0.01]);
}

// speed, story: drafts are compared hard breaks first, then structure, then words, then the premise (RUSHES_KEEP_RANKED); off, by the count
{
  const { cleaner } = await import('./lib/ai.mjs');
  const before = process.env.RUSHES_KEEP_RANKED, order = 'beat 3: shows c02, taken before the item of the beat before it. Keep the middle in time order';
  const word = n => `beat ${n}: the line is 20 words. 13 is the limit`, he = 'beat 2: says "he" about someone. Write "they"', premise = 'the premise is 20 words. Retell it';
  const cases = () => [cleaner([word(2), word(3)], [order], false), cleaner([order], [word(2), word(3)], false), cleaner([order, premise], [order, word(2)]), cleaner([word(2), word(3)], [he]), cleaner([word(2)], [word(2)]), cleaner([word(2)], [word(2)], false), cleaner([word(2), word(3), word(4)], [order], false)];
  delete process.env.RUSHES_KEEP_RANKED;
  assert.deepEqual(cases(), [true, false, true, true, false, true, false], 'a fixed order is not bought with more than one new break that reaches the reel');
  process.env.RUSHES_KEEP_RANKED = '0';
  assert.deepEqual(cases().slice(0, 4), [false, true, false, true]);
  if (before === undefined) delete process.env.RUSHES_KEEP_RANKED; else process.env.RUSHES_KEEP_RANKED = before;
}

// speed, story: a writer call streams (RUSHES_STORY_GUARD). A copy that has not started in time gets a duplicate and the first to start
// wins; an answer that goes silent is asked again once; two stalls send the request the old way. The stream never sees the schema's parse.
{
  const { guarded } = await import('./lib/ai.mjs');
  // each script: [ms, event] steps; 'end' finishes the answer with the copy's number, a stream with no 'end' hangs until aborted
  const fake = scripts => {
    const log = { opened: [], aborted: [] };
    const open = (body, { signal }) => {
      // the snapshot as the SDK keeps it: usage from message_start (output_tokens only at message_delta), the text growing with each delta
      const k = log.opened.push(body) - 1, fns = [], snap = { model: 'claude-sonnet-5-5', usage: { input_tokens: 10, output_tokens: 1 }, content: [{ type: 'text', text: '' }] };
      const done = new Promise((res, rej) => {
        signal.addEventListener('abort', () => { log.aborted.push(k); rej(new Error('aborted')); });
        for (const [ms, type] of scripts[k]) setTimeout(() => { if (signal.aborted) return; if (type === 'content_block_delta') snap.content[0].text += 'x'.repeat(40); if (type === 'end') res({ copy: k }); else fns.forEach(f => f({ type }, snap)); }, ms);
      });
      return { on: (_, f) => fns.push(f), finalMessage: () => done };
    };
    return { log, open, old: async () => ({ copy: 'old' }) };
  };
  const body = { output_config: { effort: 'medium', format: { type: 'json_schema', schema: {}, parse: () => 1 } } }, t = { first: 60, silent: 80 };
  const ok = [[5, 'message_start'], [10, 'content_block_delta'], [20, 'end']], late = [[150, 'message_start'], [160, 'content_block_delta'], [170, 'end']], stall = [[5, 'message_start'], [10, 'content_block_delta']];
  let f = fake([late, ok]), info = {};
  assert.deepEqual([await guarded(body, {}, info, { ...f, ...t }), info.hedged, f.log.aborted, 'parse' in f.log.opened[0].output_config.format, info.wasted], [{ copy: 1 }, true, [0], false, []], 'a loser aborted before it began read nothing we can count');
  f = fake([ok]); info = {};
  assert.deepEqual([await guarded(body, {}, info, { ...f, ...t }), info.hedged, info.first_token_ms < 60], [{ copy: 0 }, undefined, true]);
  // a stalled attempt had begun, so what it read is handed back (info.wasted) to be paid, and what it wrote at 4 characters a token
  f = fake([stall, ok]); info = {};
  assert.deepEqual([await guarded(body, {}, info, { ...f, ...t }), f.log.aborted, info.wasted.map(m => [m.usage.input_tokens, m.usage.output_tokens])], [{ copy: 1 }, [0], [[10, 10]]]);
  f = fake([stall, stall]); info = {};
  assert.deepEqual([await guarded(body, {}, info, { ...f, ...t }), f.log.aborted, info.wasted.length], [{ copy: 'old' }, [0, 1], 2]);
  f = fake([[[5, 'message_start'], [100, 'content_block_delta'], [150, 'end']]]);
  assert.deepEqual(await guarded(body, {}, {}, { ...f, ...t }), { copy: 0 }, 'a long think before the first delta is no stall');
}

// speed, render straight from the sources (RUSHES_NOCUT): a clip shot takes the size its piece would have had (ffmpeg 9's own rounding,
// checked on 43 sizes and every clip of two rolls), its sides swapped when the source is turned; HDR, a shot censor.mjs works on, a clip
// that would loop and non-square pixels are cut as before, and so is everything with the switch off
{
  const { cutSize, direct } = await import('./lib/render.mjs');
  assert.deepEqual([[1920, 1080], [1170, 2532], [1081, 1921], [3840, 2160], [480, 854], [1000, 1000]].map(([w, h]) => cutSize(w, h)), [[1080, 608], [888, 1920], [1080, 1920], [1080, 608], [480, 854], [1000, 1000]]);
  const before = process.env.RUSHES_NOCUT;
  const see = (sar = '1:1') => async () => ({ streams: [{ codec_type: 'video', width: 1280, height: 720, sample_aspect_ratio: sar, side_data_list: [{ rotation: -90 }], avg_frame_rate: '60000/1001' }, { codec_type: 'audio' }] });
  const shot = (over = {}) => ({ kind: 'video', src: 'x.mov', clip: 10, start: 1, dur: 2, boxes: [], ...over });
  delete process.env.RUSHES_NOCUT;
  const s = shot();
  assert.equal(await direct(s, undefined, see()), true);
  assert.deepEqual([s.w, s.h, s.direct.take, s.direct.rate.toFixed(2), s.len, s.hasAudio, s.bytes], [720, 1280, 2.25, '59.94', 2.25, true, 0]);
  assert.deepEqual(await Promise.all([direct(shot({ hdr: true }), undefined, see()), direct(shot(), () => true, see()), direct(shot({ clip: 2, start: 0, dur: 3 }), undefined, see()), direct(shot(), undefined, see('4:3'))]), [false, false, false, false]);
  // every shot of a clip with a gesture keeps its piece, even one with no finger in its seconds (its failed cut must reach the censor as a
  // still), and so does one with a name said in it; any other is read from its source
  const { keepsPiece } = await import('./lib/censor.mjs');
  const gesture = { kind: 'video', hands: [{ t: 10, boxes: [[0, 0, 0.1, 0.1]] }], desc: { censor: [{ t0: 9.5, t1: 10.5 }], heard: [] } }, named = { kind: 'video', desc: { heard: [{ t0: 1.5, t1: 2, bleeped: true }] } };
  assert.deepEqual([keepsPiece(shot(), gesture), keepsPiece(shot(), named), keepsPiece(shot({ start: 5 }), named), keepsPiece(shot(), { kind: 'video', desc: { heard: [] } }), keepsPiece(shot(), undefined)], [true, true, false, false, false]);
  process.env.RUSHES_NOCUT = '0';
  assert.equal(await direct(shot(), undefined, see()), false);
  if (before === undefined) delete process.env.RUSHES_NOCUT; else process.env.RUSHES_NOCUT = before;
}

// speed, the sound's own pass (RUSHES_AUDIO_PASS): the mix reads every heard clip shot again for its sound (its piece, or its window of the
// source brought to 48 kHz stereo as the cut did), never a picture, and ends in [aout]; a silent or muted clip and a photo add nothing
{
  const { mixGraph } = await import('./lib/render.mjs');
  const look = styles.recap.look;
  const tl = { total: 4, fx: [], music: [], riser: null, layers: [], vos: [{ file: 'line-00.wav', rate: 44100, age: 1, t0: 0.2, dur: 1, b: 0 }], shots: [
    { kind: 'video', t0: 0, dur: 2, start: 0, hasAudio: true, piece: 'p00.mp4', len: 2.2 },
    { kind: 'photo', t0: 2, dur: 1, piece: 'p01.jpg' },
    { kind: 'video', t0: 3, dur: 0.5, start: 1, hasAudio: true, src: 'c.mov', direct: { take: 0.75 }, len: 0.75 },
    { kind: 'video', t0: 3.5, dur: 0.5, start: 0, hasAudio: true, piece: 'p03.mp4', len: 0.7, vol: 0 },
  ] };
  const { inputs, graph } = mixGraph(tl, look, null, [1]);
  assert.deepEqual(inputs.filter((a, i) => inputs[i - 1] === '-i'), ['p00.mp4', 'c.mov', 'anullsrc=r=48000:cl=stereo', 'line-00.wav']);
  assert.deepEqual(inputs.slice(2, 8), ['-ss', '1.000', '-t', '0.750', '-i', 'c.mov']);
  assert.ok(graph.at(-1).endsWith('[aout]') && !/\[\d+:v\]/.test(graph.join(';')));
  assert.deepEqual(graph.filter(g => /\[ca\d\]$/.test(g)).map(g => [g.match(/\[ca(\d)\]$/)[1], g.includes('aformat=sample_rates=48000')]), [['0', false], ['2', true]]);
}

// speed, the reel in parts (RUSHES_CHUNKS): parts start on the cuts nearest each n-th of the reel, none under 2 s, and end where the reel
// ends (its last frame, not the shots' if they run longer); a part holds only its shots, pinned to BT.709, starts at its own frame of the
// reel, and a caption already up when it starts is cut that many frames in; the whole reel's graph has neither
{
  const { chunksOf, pictureGraph } = await import('./lib/render.mjs');
  let t = 0;
  const shots = [2, 1, 3, 0.5, 4, 2].map(dur => { const s = { kind: 'photo', t0: t, dur, comp: 'a.jpg' }; t += dur; return s; });
  assert.deepEqual(chunksOf({ total: 12.5, shots }, 3), [{ a: 0, b: 2, from: 0, to: 90 }, { a: 2, b: 4, from: 90, to: 195 }, { a: 4, b: 6, from: 195, to: 375 }]);
  assert.deepEqual(chunksOf({ total: 12.4, shots }, 1), [{ a: 0, b: 6, from: 0, to: 372 }]);
  assert.equal(chunksOf({ total: 3, shots: shots.slice(0, 2).map(s => ({ ...s, dur: 1.5, t0: s.t0 * 0.75 })) }, 3).length, 1);
  const tl = { total: 4, shots: [{ kind: 'photo', t0: 0, dur: 2, comp: 'a.jpg' }, { kind: 'photo', t0: 2, dur: 2, comp: 'b.jpg' }], faces: [] };
  const sp = (t0, t1) => ({ t0, t1, x: 0, y: 0, pattern: 't%03d.png', intro: 3, exit: 0, w: 10, h: 10 });
  const parts = { layers: [], pics: {}, cards: [sp(0, 1.5), sp(1.5, 3)], tints: [] };
  const whole = pictureGraph(tl, styles.recap.look, parts).graph.join(';'), part = pictureGraph(tl, styles.recap.look, parts, { a: 1, b: 2, from: 60, to: 120, pin: true });
  assert.ok(!/setparams|trim=start_frame|STARTPTS\[part\]/.test(whole) && whole.includes('[v0][v1]concat=n=2'));
  assert.deepEqual(part.inputs.filter((a, i) => part.inputs[i - 1] === '-i'), ['b.jpg', 't%03d.png']);
  assert.ok(part.graph[0].endsWith('range=tv[v1]') && part.graph[1].endsWith('setpts=PTS+60[cat]') && part.graph[2].endsWith(',trim=start_frame=15[so1]') && part.last === 'part');
  // pinning only relabels, so in a part a clip tagged with another matrix (BT.601) is converted by its first scale; BT.709, untagged and
  // HDR clips (whose piece is BT.709 already) go through as before, and the whole reel's graph converts none itself
  const clip = (matrix, more = {}) => ({ kind: 'video', t0: 0, dur: 2, start: 0, src: 'c.mov', direct: { take: 2.25 }, len: 2.25, w: 1080, h: 1920, matrix, ...more });
  const conv = (s, pin = true) => pictureGraph({ total: 2, shots: [s], faces: [] }, styles.recap.look, { layers: [], pics: {}, cards: [], tints: [] }, { pin }).graph.join(';').includes('out_color_matrix=bt709');
  assert.deepEqual([conv(clip('smpte170m')), conv(clip('smpte170m', { direct: null, piece: 'p.mp4' })), conv(clip('bt709')), conv(clip(undefined)), conv(clip('unknown')), conv(clip('bt2020nc', { hdr: true })), conv(clip('smpte170m'), false)], [true, true, false, false, false, false, false]);
}

// speed, sprites drawn early (RUSHES_EARLY_SPRITES): each caption is drawn once per text, style and entrance (one up on the first frame has
// none), so the render can tell one drawn early that still fits; a folder that cannot be made fails the promise, never the process
{
  const { drawEarly } = await import('./lib/render.mjs');
  const dir = await mkdtemp(path.join(os.tmpdir(), 'rushes-early-'));
  const look = styles.recap.look, texts = [{ text: 'hi', t0: 0, t1: 1 }, { text: 'hi', t0: 1, t1: 2 }, { text: 'hi', t0: 2, t1: 3 }, { text: 'hi', t0: 3, t1: 4, color: '#ff0000' }];
  const { texts: drawn, pics } = await drawEarly({ texts, faces: [] }, look, dir);
  assert.deepEqual([drawn.size, Object.keys(pics).length], [3, 0]);
  assert.deepEqual([...drawn.values()].map(sp => sp.padX > 0), [false, true, true]);
  await assert.rejects(drawEarly({ texts, faces: [] }, look, path.join(dir, 'text00_00.png', 'x')));
  await rm(dir, { recursive: true, force: true });
}

// speed, Fish lines 5 at once (RUSHES_VOICE_POOL): a 429 is waited out (its Retry-After, else 1, 2, 4 s) and asked again, 3 times at most;
// off, 2 at once and the 429 is the answer, as before
{
  const { patient, FISH_AT_ONCE } = await import('./lib/voice.mjs');
  const before = process.env.RUSHES_VOICE_POOL, log = console.log;
  const answers = (...codes) => { const left = [...codes]; return async () => { const [status, after] = left.shift(); return { status, headers: new Headers(after ? { 'retry-after': after } : {}), body: null }; }; };
  const waits = [], sleep = async ms => { waits.push(ms); };
  console.log = () => {};
  try {
    delete process.env.RUSHES_VOICE_POOL;
    assert.equal(FISH_AT_ONCE(), 5);
    assert.equal((await patient(answers([429, '3'], [429], [200]), sleep)).status, 200);
    assert.deepEqual(waits, [3000, 2000]);
    assert.equal((await patient(answers([429], [429], [429], [429], [200]), sleep)).status, 429);
    process.env.RUSHES_VOICE_POOL = '0';
    assert.equal(FISH_AT_ONCE(), 2);
    assert.equal((await patient(answers([429], [200]), sleep)).status, 429);
  } finally {
    console.log = log;
    if (before === undefined) delete process.env.RUSHES_VOICE_POOL; else process.env.RUSHES_VOICE_POOL = before;
  }
}

// speed, a trial (RUSHES_FAST_GRADE=1, off by default): a genre's colorbalance becomes the lutyuv with its measured shift, the rest of the
// grade stays; one not in the table, and everything with the switch unset, is left as it is
{
  const { fastGrade } = await import('./lib/render.mjs');
  const before = process.env.RUSHES_FAST_GRADE, archive = 'colorbalance=rs=-0.03:bs=0.04:rm=-0.02:bm=0.03,noise=alls=6:allf=t';
  delete process.env.RUSHES_FAST_GRADE;
  assert.equal(fastGrade(archive), archive);
  process.env.RUSHES_FAST_GRADE = '1';
  assert.equal(fastGrade(archive), 'lutyuv=y=val-2:u=val+1:v=val-1,noise=alls=6:allf=t');
  assert.equal(fastGrade('colorbalance=rs=0.1'), 'colorbalance=rs=0.1');
  if (before === undefined) delete process.env.RUSHES_FAST_GRADE; else process.env.RUSHES_FAST_GRADE = before;
}

// speed, story (RUSHES_PAYOFF_FIX): the brief gives the seconds a beat before the payoff needs on the payoff's clip, and the rule as the
// brief says it is exactly pace.mjs's P6 and P7 over a grid of line lengths, payoff starts and clip lengths; off, the brief is as before
{
  const before = process.env.RUSHES_PAYOFF_FIX, seven = Array.from({ length: 7 }, (_, k) => ({ ...items[2], id: `c0${k + 1}`, epoch: k }));
  const LINE = /\n- A beat before the payoff that shows the payoff's clip[^\n]*/;
  delete process.env.RUSHES_PAYOFF_FIX;
  const on = brief(seven, styles.roast).text;
  assert.match(on, /never in beats 2 to N-2\.\n- A beat before the payoff that shows the payoff's clip plays seconds from before the payoff's start, never after it, and a line needs 0\.6 s plus 0\.4 s a word of them, 1\.6 s at least\.[^\n]*plus 1 s when that beat shows it, and the two added up when both do, since the hook plays before that beat; the clip also lasts those seconds plus 2\.3 s plus 0\.4 s a payoff word\. A 10-word hook and a 5-word payoff: the payoff starts 4\.6 s or more into a clip of 8\.9 s or more\./);
  assert.doesNotMatch(brief(seven, styles.recap).text, LINE, 'a caption style has no P6 or P7');
  process.env.RUSHES_PAYOFF_FIX = '0';
  assert.equal(brief(seven, styles.roast).text, on.replace(LINE, ''));
  if (before === undefined) delete process.env.RUSHES_PAYOFF_FIX; else process.env.RUSHES_PAYOFF_FIX = before;
  // the brief's rule, as written: a line needs 0.6 s plus 0.4 s a word, 1.6 s at least
  const need = w => Math.max(1.6, 0.6 + 0.4 * w), say = w => Array(w).fill('word').join(' ');
  const clip = { ...items[2], id: 'c03' };
  let n = 0;
  for (const hw of [1, 4, 10]) for (const pw of [1, 5]) for (const bw of [2, 8]) for (const at of [0.05, 1.55, 2.05, 3.05, 4.55, 7.05]) for (const dur of [4.05, 7.05, 9.05, 15.05]) for (const [hook, wind] of [[1, 0], [0, 1], [1, 1]]) {
    if (at >= dur) continue;
    const beat = (item, w, start = 0) => ({ role: 'turn', say: say(w), shots: [{ item, start }] });
    const plan = { beats: [beat(hook ? 'c03' : 'c01', hw), beat('c01', 3), beat(wind ? 'c03' : 'c01', bw), beat('c03', pw, at)] };
    const said = planPace(plan, [items[0], { ...clip, dur }], {});
    const p6 = wind && at < need(bw) + 1, p7 = hook && !(at >= need(hw) && dur >= need(hw) + 2.3 + 0.4 * pw);
    assert.deepEqual([said.some(x => /both play c03, but the payoff starts/.test(x)), said.some(x => /replays the hook's footage of c03/.test(x))], [!!p6, !!p7], `hook ${hw} words, payoff ${pw}, beat before ${bw}, payoff at ${at} s of ${dur} s`);
    n++;
  }
  assert.ok(n > 400);
  // what timeline() does and P6 and P7 do not count, which the brief says too: with the hook and the beat right before both on the payoff's
  // clip the hook plays first, so their seconds add up, and a clip too short for the payoff pulls it back over the beat before. A plan
  // that keeps to the brief never shows a second of the clip twice (storytime and the roast, lines at 0.3 or 0.4 s a word) and passes
  // P6 and P7; P6 and P7 alone let such a plan through
  const P67 = /both play c03, but the payoff starts|replays the hook's footage of c03/;
  let twice = 0;
  for (const id of ['story', 'roast']) for (const rate of [0.3, 0.4]) for (const hw of [1, 4, 10]) for (const pw of [1, 5]) for (const bw of [2, 8]) for (const at of [1, 2.5, 4.5, 7, 10]) for (const dur of [5, 7.1, 9, 15]) for (const hook of [0, 1]) {
    if (at >= dur) continue;
    const beat = (item, w, start = 0) => ({ role: 'turn', who: '', sfx: [], say: say(w), text: '', hold: 2, shots: [{ item, start }] });
    const plan = { title: '', end_card: '', beats: [beat(hook ? 'c03' : 'c01', hw), beat('c01', 3), beat('c03', bw), beat('c03', pw, at)] }, roll = [items[0], { ...clip, dur }];
    const on = timeline(plan, roll, plan.beats.map(b => ({ file: 'v.wav', dur: rate * b.say.split(' ').length, rate: 24000, age: 1 })), styles[id].look, null).shots.filter(s => s.item === 'c03');
    const again = on.some((a, i) => on.slice(i + 1).some(b => Math.min(a.start + a.dur, b.start + b.dur) - Math.max(a.start, b.start) > 0.05));
    const need2 = (hook ? need(hw) : 0) + need(bw) + 1, lint = planPace(plan, roll, {}).some(x => P67.test(x));
    if (at >= need2 && dur >= need2 + 2.3 + 0.4 * pw) assert.ok(!again && !lint, `${id}: hook ${hook ? hw : 'elsewhere'}, beat before ${bw}, payoff ${pw} words at ${at} s of ${dur} s`);
    else if (again && !lint) twice++;
  }
  assert.ok(twice > 0, 'P6 and P7 alone let a plan through that shows a second of the payoff clip twice');
}

// speed, story: RUSHES_REWRITE_THINK=0 sends the rewrite without thinking (Sonnet's between_tools) and the same request otherwise; the
// draft thinks as before, and the keep rule still decides between draft and rewrite. Unset, the rewrite's request is as before
{
  const { story } = await import('./lib/ai.mjs');
  const before = [process.env.RUSHES_REWRITE_THINK, process.env.RUSHES_STORY_PATCH];
  const beat = (role, item, say, start = 0) => ({ role, link: role === 'hook' ? '' : 'but', who: '', sfx: [], say, text: '', hold: 2, shots: [{ item, start }] });
  const draft = line => ({ premise: 'Someone tries the jump all day, but it ends in the pool.', spine: ['c02', 'c03'], sub: 'chain', title: 'The jump', end_card: '', beats: [beat('hook', 'c03', 'This is the last try of the day.'), beat('turn', 'c02', line), beat('payoff', 'c03', 'Straight into the pool.', 12)] });
  const run = async (rewritten, effort) => {
    const asked = [];
    const send = async body => {
      const rewrite = body.messages[0].content.at(-1).text.includes('YOUR FIRST DRAFT');
      asked.push([rewrite ? 'rewrite' : 'draft', body.thinking?.type ?? 'default', body.output_config.effort, body.max_tokens]);
      return { model: 'claude-sonnet-5-5', stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'text', text: JSON.stringify(draft(rewrite ? rewritten : 'Two tries, a slip, and a fall.')) }] };
    };
    const plan = await story(items.slice(0, 3), styles.roast, { send, ...(effort ? { effort } : {}) });
    return [asked, plan.beats[1].say];
  };
  process.env.RUSHES_STORY_PATCH = '0';
  delete process.env.RUSHES_REWRITE_THINK;
  assert.deepEqual(await run('One slip on the wet edge.'), [[['draft', 'default', 'medium', 32000], ['rewrite', 'default', 'medium', 32000]], 'One slip on the wet edge.']);
  process.env.RUSHES_REWRITE_THINK = '0';
  assert.deepEqual(await run('One slip on the wet edge.'), [[['draft', 'default', 'medium', 32000], ['rewrite', 'between_tools', 'medium', 32000]], 'One slip on the wet edge.']);
  assert.deepEqual((await run('He tries, he slips, and he falls.'))[1], 'Two tries, a slip, and a fall.', 'a rewrite no cleaner than the draft is not kept');
  // RUSHES_DRAFT_THINK=0: the first draft without thinking too, its effort at most high; unset, the draft's request is as before
  const draftThink = process.env.RUSHES_DRAFT_THINK;
  process.env.RUSHES_DRAFT_THINK = '0';
  assert.deepEqual(await run('One slip on the wet edge.'), [[['draft', 'between_tools', 'medium', 32000], ['rewrite', 'between_tools', 'medium', 32000]], 'One slip on the wet edge.']);
  delete process.env.RUSHES_REWRITE_THINK;
  assert.deepEqual((await run('One slip on the wet edge.', 'max'))[0], [['draft', 'between_tools', 'high', 32000], ['rewrite', 'default', 'max', 32000]]);
  delete process.env.RUSHES_DRAFT_THINK;
  assert.deepEqual((await run('One slip on the wet edge.', 'max'))[0], [['draft', 'default', 'max', 32000], ['rewrite', 'default', 'max', 32000]]);
  [['RUSHES_REWRITE_THINK', before[0]], ['RUSHES_STORY_PATCH', before[1]], ['RUSHES_DRAFT_THINK', draftThink]].forEach(([k, v]) => { if (v === undefined) delete process.env[k]; else process.env[k] = v; });
}

{ // RUSHES_LINT_WINDUP: the beat right before the payoff may show the payoff's own, older clip; any other older item there still breaks time order
  const beat = item => ({ say: '', text: '', hold: 2, shots: [{ item, start: 0 }] }), order = /Keep the middle in time order/;
  const breaks = third => lint({ title: '', end_card: '', beats: [beat('c02'), beat('c03'), beat(third), beat('c02')] }, usable, { silent: true }).join('\n');
  const was = process.env.RUSHES_LINT_WINDUP;
  delete process.env.RUSHES_LINT_WINDUP;
  assert.doesNotMatch(breaks('c02'), order);
  assert.match(breaks('c01'), order);
  process.env.RUSHES_LINT_WINDUP = '0';
  assert.match(breaks('c02'), order);
  if (was === undefined) delete process.env.RUSHES_LINT_WINDUP; else process.env.RUSHES_LINT_WINDUP = was;
}

{ // RUSHES_LINT_ADDRESS: a speaker's name said to them between commas is not a list of three; a real list or "baby" still is
  const lists = (...says) => says.map(say => lint({ title: '', end_card: '', beats: [{ who: 'ann', say, text: '', hold: 2, shots: [{ item: 'c01', start: 0 }] }] }, usable, { cast: ['ann', 'bo', 'cy'], you: true }).filter(x => /a list of three/.test(x)).length);
  const was = process.env.RUSHES_LINT_ADDRESS, says = ['Shut up, Cy, the van is in the lake.', 'A ladder, Cy, a dog, and a pizza.', 'Quiet, baby, the van is in the lake.'];
  delete process.env.RUSHES_LINT_ADDRESS;
  assert.deepEqual(lists(...says), [0, 1, 1]);
  process.env.RUSHES_LINT_ADDRESS = '0';
  assert.deepEqual(lists(...says), [1, 1, 1]);
  if (was === undefined) delete process.env.RUSHES_LINT_ADDRESS; else process.env.RUSHES_LINT_ADDRESS = was;
}

{ // RUSHES_LINT_SLIPS: a speaker saying their own name, an item's id in a line; each is words, so the patch fixes it
  const slipped = (who, say, opts = {}) => lint({ title: '', end_card: '', beats: [{ who, say, text: '', hold: 2, shots: [{ item: 'c01', start: 0 }] }] }, usable, { cast: ['ann', 'bo', 'cy'], you: true, ...opts }).filter(x => /says the name "|an item's id/.test(x));
  const { patchable } = await import('./lib/ai.mjs'), was = process.env.RUSHES_LINT_SLIPS, lines = [['bo', 'Bo, the van is in the lake.'], ['cy', 'Ann, this is c01 again.'], ['ann', 'Bo, the c99 bus is late.']];
  delete process.env.RUSHES_LINT_SLIPS;
  const found = lines.map(([who, say]) => slipped(who, say));
  assert.deepEqual(found.map(x => x.length), [1, 1, 0]);
  assert.ok(found.flat().every(x => patchable([x])), found.flat().join('\n'));
  assert.deepEqual(slipped('bo', 'Bo, the van.', { owner: 'Bo' }), [], 'a name the roll may say is fine');
  process.env.RUSHES_LINT_SLIPS = '0';
  assert.deepEqual(lines.map(([who, say]) => slipped(who, say).length), [0, 0, 0]);
  if (was === undefined) delete process.env.RUSHES_LINT_SLIPS; else process.env.RUSHES_LINT_SLIPS = was;
}

{ // RUSHES_ROAST_HOOK: story() gives the roast's hook its cut-off and unchains its words; a hook that runs on is left as written
  const { story, roastHook } = await import('./lib/ai.mjs');
  const runOn = ["Boy, if you don't get your sad keys-ass piano-ass fingers off that", "Boy, if you don't get your keys-ass self off that bench, dumb ass."];
  assert.deepEqual(["Boy if you don't get your late-night-ass keys-ass", "Boy, if you don't get your ten pm keyboard ass -", ...runOn].map(roastHook), ["Boy, if you don't get your late-night keys ass—", "Boy, if you don't get your ten pm keyboard ass—", ...runOn]);
  const beat = (role, item, say, start = 0) => ({ role, link: '', who: '', sfx: [], say, text: '', hold: 2, shots: [{ item, start }] });
  const draft = { premise: 'Someone tries the jump all day, but it ends in the pool.', spine: ['c02', 'c03'], sub: 'chain', title: 'The jump', end_card: '', beats: [beat('hook', 'c03', "Boy if you don't get your late-night-ass keys-ass"), beat('turn', 'c02', 'One slip on the wet edge.'), beat('payoff', 'c03', 'Straight into the pool.', 12)] };
  const send = async () => ({ model: 'claude-sonnet-5-5', stop_reason: 'end_turn', usage: { input_tokens: 0, output_tokens: 0 }, content: [{ type: 'text', text: JSON.stringify(draft) }] });
  const was = process.env.RUSHES_ROAST_HOOK, hook = async () => (await story(items.slice(0, 3), styles.roast, { send })).beats[0].say;
  delete process.env.RUSHES_ROAST_HOOK;
  assert.equal(await hook(), "Boy, if you don't get your late-night keys ass—");
  process.env.RUSHES_ROAST_HOOK = '0';
  assert.equal(await hook(), "Boy if you don't get your late-night-ass keys-ass");
  if (was === undefined) delete process.env.RUSHES_ROAST_HOOK; else process.env.RUSHES_ROAST_HOOK = was;
}

{ // RUSHES_STORY_SKELETON: on invented rolls of 3 to 24 items (clips minutes apart or within one, a chat now and then, untimed items, picks
  // that ignore the brief), the layout with lines at every word cap passes the whole rule check, or is a beat short on a roll with too few
  // moments, which story() sends to the writer; story() takes the skeleton when its lines are clean and the writer when it cannot be
  const { skeleton, assemble, filler, payoffOf, slips, GREETS, ARRESTS, REWINDS } = await import('./lib/skeleton.mjs');
  const { story, triggers, codeFix } = await import('./lib/ai.mjs');
  let s = 7;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647, some = (xs, n) => xs.filter(() => rnd() < n / xs.length);
  const fake = n => {
    let t = 0;
    return Array.from({ length: n }, (_, k) => {
      const clip = rnd() < 0.6, dur = clip ? +(3 + rnd() * 45).toFixed(1) : 0, chat = !clip && rnd() < 0.2;
      t += rnd() < 0.3 ? 1 : Math.round(rnd() * 180); // minutes after the one before
      const moments = clip ? Array.from({ length: 1 + Math.floor(rnd() * 4) }, () => +(rnd() * (dur - 1)).toFixed(1)).sort((a, b) => a - b).map(t0 => ({ t0, t1: +Math.min(dur, t0 + 1 + rnd() * 3).toFixed(1), what: 'lifts a box' })) : [];
      const faces = some(moments, 1.5).map(m => ({ t0: m.t0, t1: m.t1, what: 'grins at the lens', funny: 1 + Math.floor(rnd() * 5) }));
      return { id: `c${String(k + 1).padStart(2, '0')}`, kind: clip ? 'video' : 'photo', dur, epoch: k, origin: 'camera', hasAudio: clip, taken: rnd() < 0.1 ? null : new Date(Date.UTC(2026, 10, 28, 8) + t * 6e4).toISOString().slice(0, 16),
        desc: { kind: chat ? 'screenshot' : clip ? 'video' : 'photo', main_subject: 'someone carries a box up the stairs', summary: 'A box goes up the stairs.', details: ['a brown box'], people: 'one person', people_count: chat ? 0 : 1, setting: 'a stairwell', moments, faces, funny_score: 1 + Math.floor(rnd() * 10), interest: 3, best_start: moments[0]?.t0 ?? 0, said_in_chat: chat ? ['bring the van at nine', 'no way that sofa fits'] : [], heard: [], visible_text: '', cannot_tell: [] } };
    });
  };
  // Quandale's and the recap's too: no montage there; every Quandale charge framed by code and stamped with its own words, the greeting
  // said by code, a shake on each charge and one punch; the recap's captions on spine items only, the payoff a clip held 4 s with none;
  // one line's two captions only, the header and the payoff's three words, its clips held under 2 s; storytime's hook not cut off, "But
  // first." on the line after it and no verdict on the payoff; nature's hook not cut off and the one species name on it
  let cases = 0, montage = 0, short = null, shortN = 0, stillRuns = 0, added = 0;
  const shortOf = {};
  for (let size = 3; size <= 24; size++) for (const id of ['roast', 'quandale', 'recap', 'oneline', 'story', 'nature']) for (let seed = 0; seed < 6; seed++) {
    const usable = fake(size), style = styles[id], b = brief(usable, style, { seed }), roll = { usable, style, limits: b.limits, payoff: payoffOf(usable, seed, id) }, ids = usable.map(i => i.id);
    const a = { payoff: { item: rnd() < 0.8 ? roll.payoff : ids[Math.floor(rnd() * size)], start: +(rnd() * 20).toFixed(1) }, premise: 'p', angle: 'x', spine: some(ids, 3), montage: some(ids, 2) };
    const sk = skeleton(a, roll, id), check = p => [...lint(p, usable, b.limits), ...(style.lint?.(p, {}) ?? [])];
    let plan = repair(assemble(roll, sk, filler(sk)), usable, b.limits), breaks = check(plan);
    if (breaks.some(x => / is a (?:hook|payoff) in the middle/.test(x))) breaks = check(plan = codeFix(plan));
    // repair() may add the one wordless montage of good items the layout left out (MORE OF THE ROLL, lib/ai.mjs): it must pass the same check
    assert.equal(plan.beats.length, sk.beats.length + (!sk.beats.some(x => x.kind === 'montage') && plan.beats.some(x => x.role === 'montage')), 'repair keeps every beat of the layout');
    added += plan.beats.length > sk.beats.length;
    // P8 (lines in a row over one still) is the writer's to fix: a layout short of clips gives a still its second line, and story() sends
    // that to the writer like a beat short. ponytail: counted, not prevented, in the layout.
    stillRuns += breaks.some(x => /over the (?:still|clip) /.test(x));
    breaks = breaks.filter(x => !/over the (?:still|clip) /.test(x) && !/comes up 2 times/.test(x)); // the filler's stand-in lines share their words
    assert.deepEqual(triggers(breaks).filter(x => !/^the plan has \d+ beats/.test(x)), [], `${id}, ${size} items: ${breaks.join(' | ')}`);
    if (breaks.length) { assert.ok(sk.notes.some(x => /too few moments/.test(x)), sk.notes.join('; ')); shortN++; shortOf[id] = (shortOf[id] ?? 0) + 1; short ??= { usable, id }; }
    cases++; montage += sk.beats.some(x => x.kind === 'montage');
    if (id === 'quandale') {
      const charges = plan.beats.filter(x => x.label && x !== plan.beats.at(-1)), fx = plan.beats.flatMap(x => x.effects.map(e => e.kind));
      assert.ok(GREETS.includes(plan.beats[0].say) && ARRESTS.some(a => new RegExp(`^${a} that secret keyboard[,.]$`).test(charges[0].say)) && charges.every(x => x.label === 'that secret keyboard' && x.say.includes(x.label)), JSON.stringify(plan.beats));
      assert.ok(charges.length >= Math.min(2, sk.beats.length - 2) && fx.filter(k => k === 'shake').length === charges.length && fx.filter(k => k === 'punch').length === 1 && !plan.beats.some(x => usable.find(i => i.id === x.shots[0].item).desc.said_in_chat.length));
    }
    if (id === 'recap') assert.ok(plan.beats[0].text && !plan.beats.at(-1).text && plan.beats.at(-1).hold === 4 && (usable.find(i => i.id === roll.payoff).kind === 'video' || !usable.some(i => i.kind === 'video')) && !sk.beats.some(x => x.kind === 'montage') && sk.beats.every(x => usable.find(i => i.id === x.item).desc.kind !== 'screenshot' || x.hold >= 2));
    if (id === 'story') assert.ok(!/—$/.test(plan.beats[0].say) && (s => s == null || REWINDS.some(r => s.startsWith(`${r} `)))(plan.beats.slice(1, -1).find(x => x.say)?.say) && !/\bGreat (?:night|day|week)\.$/.test(plan.beats.at(-1).say), JSON.stringify(plan.beats));
    if (id === 'nature') assert.ok(!/—$/.test(plan.beats[0].say) && plan.beats[0].label && plan.beats.slice(1).every(x => !x.label), JSON.stringify(plan.beats));
    if (id === 'oneline') assert.ok(plan.beats[0].text && plan.beats.at(-1).text.split(' ').length <= 3 && plan.beats.slice(1, -1).every(x => !x.text) && plan.beats.at(-1).hold === 4 && sk.beats.slice(1, -1).every(x => x.hold < 2 || usable.find(i => i.id === x.item).desc.kind === 'screenshot'), JSON.stringify(plan.beats));
  }
  assert.deepEqual([cases, montage > 40, cases - montage > 40, shortN <= 16], [792, true, true, true], `${montage} with a montage, ${shortN} a beat short: ${JSON.stringify(shortOf)}`);
  { // a charge written with a capital is lowercased mid-sentence (the stamp prints capitals anyway); two recap captions with a time slip
    const usable = fake(8), payoff = payoffOf(usable, 0, 'quandale'), r = { usable, style: styles.quandale, limits: brief(usable, styles.quandale).limits, payoff };
    const sk = skeleton({ payoff: { item: payoff, start: 0 }, premise: 'p', angle: 'x', spine: [], montage: [] }, r, 'quandale');
    const p = assemble(r, sk, { title: 'T', beats: sk.beats.map((x, i) => ({ n: i + 1, say: 'Unlicensed box lifting.' })) });
    assert.match(p.beats[1].say, / unlicensed box lifting[,.]$/);
    assert.deepEqual([slips('recap', { beats: [{ text: 'monday, 10 pm. keys' }, { text: '7 pm drums' }] }).length, slips('recap', { beats: [{ text: 'monday, 10 pm. keys' }, { text: 'drums' }] }).length], [1, 0]);
    // the payoff is a good clip when the roll has one, on every day's seed: never the chat second funniest; with no good clip, any item
    const pr = [['video', 6], ['video', 5], ['screenshot', 8], ['video', 10]].map(([kind, f], k) => ({ id: `p${k}`, kind: kind === 'video' ? 'video' : 'photo', desc: { kind, funny_score: f, interest: 3, said_in_chat: kind === 'screenshot' ? ['bring the van'] : [] } }));
    assert.deepEqual([...['roast', 'story', 'nature', 'quandale', 'recap'].map(id => payoffOf(pr, 1, id)), payoffOf(pr.map(i => ({ ...i, desc: { ...i.desc, interest: i.kind === 'video' ? 1 : 3 } })), 1, 'roast')], ['p0', 'p0', 'p0', 'p0', 'p0', 'p2']);
    // Quandale's is never a chat, a screen recording of one (the funniest good clip here) included
    const rec = pr.map(i => (i.id === 'p3' ? { ...i, desc: { ...i.desc, said_in_chat: ['bring the van'] } } : i));
    assert.deepEqual([0, 1].map(seed => payoffOf(rec, seed, 'quandale')), ['p0', 'p1']);
  }

  // story(): a stand-in API that answers the pick, the lines (at every cap, or with "he" in each), the patch and the writer's draft
  const roll = fake(8), was = process.env.RUSHES_STORY_SKELETON, sent = [];
  const W = 'that box goes up the stairs again before the van comes back'.split(' '), T = 'nine minutes after the van left the light stayed on all evening'.split(' '); // a caption that names its picture is sent back
  const plain = (n, he) => ({ title: 'Box', beats: [...n.matchAll(/^(\d+)\. (?!montage)[^|]*\| shows [^|]*\| at most (\d+) words/gm)].map(([, k, cap]) => ({ n: +k, say: `${he ? 'he ' : ''}${W.slice(0, cap - (he ? 1 : 0)).join(' ')}`, text: T.slice(k - 1, k - 1 + +cap).join(' '), label: 'that box' })) });
  const send = he => async body => {
    const last = body.messages[0].content.at(-1).text, kind = last.startsWith('THIS STEP: THE STORY') ? 'pick' : /^THIS STEP: THE (?:LINES|CAPTIONS)/.test(last) ? 'lines' : last.startsWith('YOUR DRAFT') ? 'patch' : 'draft';
    sent.push({ kind, body });
    const pick = { payoff: { item: /the item is (c\d+)/.exec(last)?.[1], start: 0 }, premise: 'A box goes up, then the van leaves.', angle: 'the box', spine: ['c02', 'c05'], montage: [], cutaway: '' };
    const data = kind === 'pick' ? pick : kind === 'lines' ? plain(last, he) : kind === 'patch' ? { beats: [{ n: 2, say: 'he lifts it', text: '' }], title: '', end_card: '' } : { ...fallbackPlan(roll, styles.roast), premise: 'p', spine: [], beats: fallbackPlan(roll, styles.roast).beats.map((x, i, all) => ({ ...x, role: i ? (i === all.length - 1 ? 'payoff' : 'setup') : 'hook', link: '', say: 'one box', effects: [], label: '' })) };
    return { model: 'claude-sonnet-5-5', stop_reason: 'end_turn', usage: { input_tokens: 0, output_tokens: 1 }, content: [{ type: 'text', text: `${body.output_config.format ? '' : 'Here: '}${JSON.stringify(data)}` }] };
  };
  process.env.RUSHES_STORY_SKELETON = 'roast';
  const done = await story(roll, styles.roast, { send: send(false) });
  assert.deepEqual([done.path.used, done.path.why, done.calls.map(c => c.kind).slice(0, 2), done.calls.filter(c => c.kind === 'skeleton-lines').length, done.issues.filter(x => !/^the premise/.test(x))], ['skeleton', null, ['skeleton-pick', 'skeleton-lines'], 3, []]);
  // the pick and the lines: no schema, no thinking, one cached prefix (the pictures and the brief), so the lines read what the pick stored
  const [p1, l1] = [sent.find(x => x.kind === 'pick').body, sent.find(x => x.kind === 'lines').body];
  assert.deepEqual([p1.output_config.format, l1.thinking, p1.system, p1.messages[0].content.slice(0, -1)], [undefined, { type: 'between_tools' }, l1.system, l1.messages[0].content.slice(0, -1)]);
  assert.ok(p1.messages[0].content.at(-2).cache_control);
  // a hard break the patch cannot fix: the writer writes the plan, and the report says why
  const he = await story(roll, styles.roast, { send: send(true) }), kinds = he.calls.map(c => c.kind);
  assert.deepEqual([he.path.used, /cannot fix/.test(he.path.why), kinds.slice(kinds.indexOf('skeleton-patch'), kinds.indexOf('skeleton-patch') + 2)], ['writer', true, ['skeleton-patch', 'draft']]);
  // lines under the wrong key (the schema lets say be left out) and a patch that fails: no beat has a line, so the writer writes the plan
  const mute = await story(roll, styles.roast, { send: async (body, ...r) => { const res = await send(false)(body, ...r), last = body.messages[0].content.at(-1).text; if (last.startsWith('YOUR DRAFT')) throw new Error('500 api error'); return /^THIS STEP: THE LINES/.test(last) ? { ...res, content: [{ type: 'text', text: res.content[0].text.replaceAll('"say":', '"line":') }] } : res; } });
  assert.deepEqual([mute.path.used, /has no spoken line/.test(mute.path.why)], ['writer', true], JSON.stringify(mute.path));
  // a roll the layout cannot meet the counts on: the writer, and no line is paid for
  sent.length = 0;
  process.env.RUSHES_STORY_SKELETON = short.id;
  const thin = await story(short.usable, styles[short.id], { send: send(false) });
  assert.ok(thin.path.used === 'writer' && /cannot meet the counts/.test(thin.path.why) && !sent.some(x => x.kind === 'lines'), JSON.stringify(thin.path));
  // a style with no layout, with the switch at 1; with it unset or 0, exactly the old calls and no path in the report
  process.env.RUSHES_STORY_SKELETON = '1';
  assert.equal((await story(roll, styles.tiktokvoice, { send: send(false) })).path.why, 'no layout for tiktokvoice');
  // every call fails, so the plain cut: the report still says why the skeleton was not used
  const cut = await story(roll, styles.roast, { send: async () => { throw new Error('529 overloaded'); } });
  assert.deepEqual([cut.fallback, cut.path?.used, cut.path?.why], [true, 'writer', '529 overloaded']);
  // Quandale: the pick, then lines that are only the charges, framed by code; the recap: no pick, three caption calls, captions only
  sent.length = 0;
  const q = await story(roll, styles.quandale, { send: send(false) }), qc = q.beats.filter(x => x.label && x !== q.beats.at(-1));
  assert.deepEqual([q.path.used, q.calls[0].kind, GREETS.includes(q.beats[0].say), ARRESTS.some(a => qc[0].say.startsWith(`${a} that box goes`)), qc.at(-1).say, q.beats.at(-1).label], ['skeleton', 'skeleton-pick', true, true, 'and that box goes.', 'that box'], JSON.stringify(q.beats));
  assert.ok(/I will be escaping/.test(sent.find(x => x.kind === 'lines').body.messages[0].content.at(-1).text));
  const rc = await story(roll, styles.recap, { send: send(false) });
  assert.deepEqual([rc.path.used, rc.calls.map(c => c.kind), rc.beats.every(x => !x.say), rc.beats[0].text.length > 0, rc.beats.at(-1).text], ['skeleton', ['skeleton-lines', 'skeleton-lines', 'skeleton-lines'], true, true, ''], JSON.stringify(rc));
  for (const v of [undefined, '0']) {
    if (v === undefined) delete process.env.RUSHES_STORY_SKELETON; else process.env.RUSHES_STORY_SKELETON = v;
    const old = await story(roll, styles.roast, { send: send(false) });
    assert.deepEqual([old.path, old.calls[0].kind], [undefined, 'draft']);
  }
  if (was === undefined) delete process.env.RUSHES_STORY_SKELETON; else process.env.RUSHES_STORY_SKELETON = was;
}

// speed, sprites converted once (RUSHES_SPRITE_YUVA) and the cut's fps before its scale (RUSHES_FPS_FIRST): the switch changes the graph,
// never a frame (ffmpeg's framemd5, on and off). Sprites held, looped, with exit frames, faded over less than a frame (yuva420p) and over
// nature's 0.18 s (kept rgba: there the conversion's rounding of alpha shows), in the whole reel and in a part, over a 60 fps clip read
// from its source; the cut's filters on a 60 fps clip, one whose frame rate varies and a 10-bit HLG one converted to SDR, whole and seeked.
// A clip read from its source at 30 frames a second or fewer, or of no known rate, keeps the old order (fps would repeat frames before the
// scale); a piece is cut without a probe, with fps first.
{
  const { pictureGraph, cutFilters } = await import('./lib/render.mjs');
  const { ffmpeg } = await import('./lib/ff.mjs');
  const dir = await mkdtemp(path.join(os.tmpdir(), 'rushes-frames-'));
  const made = (name, lavfi, out) => ffmpeg(['-f', 'lavfi', '-i', lavfi, ...out, path.join(dir, name)]).then(() => path.join(dir, name));
  const HLG = ':out_color_matrix=bt709:out_primaries=bt709:out_transfer=bt709';
  const clip = "testsrc2=s=1440x810:r=60:d=1", alpha = "format=rgba,geq=r='mod(X*3+N*20\\,256)':g='mod(Y*5\\,256)':b='mod(X+Y\\,256)':a='mod(X*2+Y+N*31\\,256)'";
  const sprite = (name, n, more) => made(`${name}%02d.png`, `color=black:s=121x47:r=30:d=1,${alpha}`, ['-frames:v', String(n)]).then(pattern => ({ pattern, w: 121, h: 47, padX: 0, padY: 0, intro: n - 1, exit: 0, cycle: 0, ...more }));
  const [c60, vfr, hlg, held, looped, leaving] = await Promise.all([
    made('c60.mkv', clip, ['-c:v', 'ffv1']),
    made('vfr.mkv', `${clip},select='not(eq(mod(n\\,7)\\,3))',setpts='N/60/TB+0.003*mod(N*7\\,5)/TB'`, ['-fps_mode', 'passthrough', '-c:v', 'ffv1']),
    made('hlg.mkv', `${clip},format=yuv420p10le`, ['-c:v', 'ffv1', '-color_primaries', 'bt2020', '-color_trc', 'arib-std-b67', '-colorspace', 'bt2020nc']),
    sprite('held', 4), sprite('looped', 5, { cycle: 5 }), sprite('leaving', 8, { intro: 2, exit: 4 })]);
  const same = async (name, args) => {
    const before = process.env[name], runs = [];
    for (const v of [undefined, '0']) {
      if (v === undefined) delete process.env[name]; else process.env[name] = v;
      const a = args();
      runs.push({ graph: a.join(' '), md5: ffmpeg([...a, '-f', 'framemd5', '-']).then(r => r.stdout.split('\n').filter(l => l && !l.startsWith('#'))) });
    }
    if (before === undefined) delete process.env[name]; else process.env[name] = before;
    const [on, off] = await Promise.all(runs.map(r => r.md5));
    assert.ok(runs[0].graph !== runs[1].graph && on.length > 10, `${name} changes the graph and makes frames`);
    assert.deepEqual(on, off, `${name}: the same frames`);
  };
  assert.ok([cutFilters('', 30), cutFilters(HLG, 24), cutFilters('', 0)].every(f => f.startsWith('scale')) && [cutFilters('', 30.1), cutFilters(HLG)].every(f => f.startsWith('fps')));
  const tl = { total: 1, shots: [{ kind: 'video', t0: 0, dur: 1, start: 0.1, src: c60, direct: { take: 0.9, rate: 60 }, len: 0.9, w: 1080, h: 608 }], faces: [] };
  const parts = { layers: [{ sp: looped, x: -13, y: 300, t0: 0, t1: 1, over: false }, { sp: leaving, x: 501, y: 1700, t0: 0.2, t1: 0.8, over: true }], pics: {}, cards: [{ ...held, x: 101, y: 1201, t0: 0.1, t1: 0.7 }, { ...held, x: 33, y: 7, t0: 0.8, t1: 1 }], tints: [] };
  const reel = (look, opt) => () => { const g = pictureGraph(tl, look, parts, opt); return [...g.inputs, '-filter_complex', g.graph.join(';'), '-map', `[${g.last}]`, '-frames:v', '30']; };
  await Promise.all([
    ...[styles.roast.look, styles.nature.look].flatMap(look => [{}, { from: 9, to: 30, pin: true }].map(opt => same('RUSHES_SPRITE_YUVA', reel(look, opt)))),
    same('RUSHES_FPS_FIRST', reel(styles.roast.look, {})),
    ...[[c60, ''], [vfr, ''], [hlg, HLG]].flatMap(([f, sdr]) => [[], ['-ss', '0.217', '-t', '0.6']].map(win => same('RUSHES_FPS_FIRST', () => [...win, '-i', f, '-vf', cutFilters(sdr)]))),
  ]);
  await rm(dir, { recursive: true, force: true });
}

{ // 2026-12-07: a sung lyric is no thread; every digit of a big number is sent back, a round one is not; lines in a row over one still (P8)
  const { threadOf, sung } = await import('./lib/looks.mjs'), { planPace } = await import('./lib/pace.mjs');
  const song = { id: 'c01', kind: 'video', dur: 8, desc: { heard: [{ t0: 0, t1: 3, text: "can't stop now" }], sounds: [{ label: 'singing', t0: 1, t1: 2 }] } };
  const after = { id: 'c02', kind: 'video', dur: 5, desc: {} }, said = { ...song, desc: { ...song.desc, sounds: [{ label: 'speech', t0: 0, t1: 3 }] } };
  assert.deepEqual([sung(song, song.desc.heard[0]), !!threadOf([song, after]), !!threadOf([said, after])], [true, false, true]);
  const one = say => lint({ title: 'T', end_card: '', beats: [{ say, text: '', shots: [{ item: 'c02', start: 0 }] }] }, [after], {}).filter(x => /every digit/.test(x)).length;
  assert.deepEqual([one('A screen said 101,377 minutes.'), one('A screen said "101377".'), one('Twelve thousand, or 12,000.'), one('Back in 2019.')], [1, 1, 0, 0]);
  const still = { id: 'p1', kind: 'photo', desc: {} }, b = (say, item) => ({ say, role: 'setup', shots: [{ item, start: 0 }] });
  const p8 = beats => planPace({ beats }, [still, song, after, { ...after, id: 'c03' }], {}).filter(x => /over the (?:still|clip) /.test(x)).length;
  const long = 'one two three four five six seven eight nine';
  assert.deepEqual([p8([b('hi', 'c01'), b(long, 'p1'), b(long, 'p1'), b('end', 'c02')]), p8([b('hi', 'c01'), b('A selfie.', 'p1'), b('Not it.', 'p1'), b('end', 'c02')]),
    p8([b('hi', 'p1'), b(long, 'c01'), b(long, 'c01'), b(long, 'c01'), b('end', 'c02')]), p8([b('hi', 'p1'), b(long, 'c01'), b('Not it.', 'c01'), b('end', 'c02')])], [1, 0, 1, 0]);
  // a caption that only names its picture (a time passes), a time stamp said with "around", and two lines opening with "then"
  const { narrates } = await import('./lib/ai.mjs'), seen = [{ desc: { summary: 'Someone sings with their head tilted back and eyes shut.' } }];
  assert.deepEqual([narrates('eyes shut, head tilted back', seen), narrates('monday, 11 am, eyes shut', seen), narrates('ten days, mostly fine', seen)], [true, true, false], 'a time stamp in front no longer lets a caption pass');
  const plan = says => ({ title: 'T', end_card: '', beats: says.map(say => ({ say, text: '', shots: [{ item: 'c02', start: 0 }] })) }), of = (says, re) => lint(plan(says), [after], {}).filter(x => re.test(x)).length;
  assert.deepEqual([of(['Monday, around eleven, two people sang.'], /list of three/), of(['Then they sang.', 'Then they hopped.'], /start with "then"/), of(['So they sang.', 'Then they hopped.'], /start with "then"/)], [0, 1, 0]);
}

{ // recap feedback (2026-12-07): captions that narrate, count or measure in km; the roll's best left out; related items apart; quote beats
  const { narrates, related, repair: fix } = await import('./lib/ai.mjs'), { energy } = await import('./lib/score.mjs');
  assert.equal(narrates('very big tree', [{ desc: { summary: 'Two people stand in front of a huge lit-up tree.' } }]), true, 'size words count as one');
  const d = (main_subject, more = {}) => ({ kind: 'photo', main_subject, summary: main_subject, details: [], people_count: 1, funny_score: 3, interest: 2, moments: [], faces: [], heard: [], cannot_tell: [], ...more });
  const it = (id, taken, main, more = {}, desc = {}) => ({ id, kind: 'photo', taken, epoch: Date.parse(taken ?? '2026-12-01T00:00'), place: null, ...more, desc: d(main, desc) });
  const clip = (id, taken, main, desc = {}, more = {}) => it(id, taken, main, { kind: 'video', dur: 8, hasAudio: true, ...more }, { kind: 'video', moments: [{ t0: 1, t1: 3, what: 'throws the ball up' }, { t0: 5, t1: 7, what: 'lands on the floor' }], ...desc });
  const roll = [
    it('c01', null, 'A toy foam dart blaster on a bed.'), it('c02', null, 'A logo for a foam dart blaster game.'),
    clip('c03', '2026-12-01T11:30', 'A person dribbles a basketball and jumps at the hoop.', { funny_score: 6 }), clip('c04', '2026-12-01T11:32', 'A person dribbles a basketball, jumps and dunks at the hoop.', { funny_score: 7 }),
    it('c05', '2026-12-01T11:33', 'A cake with lit candles on a table.', { place: 'place B' }), it('c06', '2026-12-01T11:33', 'A cake with lit candles in a kitchen.', { place: 'place C' }),
    clip('c07', '2026-12-01T20:00', 'Friends cheer at a football game.', { funny_score: 10, heard: [{ t0: 1.5, t1: 4.5, text: 'Get up, get up' }] }),
  ];
  const rel = related(roll);
  assert.deepEqual([rel.groups, rel.takes], [[['c01', 'c02'], ['c03', 'c04']], [['c03', 'c04']]], 'a poster and its toy, takes minutes apart; two places the same minute are never one group');
  const b1 = brief(roll, styles.oneline), br = brief(roll, styles.recap);
  assert.deepEqual(b1.limits.must, ['c04', 'c07'], 'the best, and of two takes the better one');
  assert.deepEqual(br.limits.must, ['c01', 'c02', 'c04', 'c05', 'c06', 'c07'], 'the recap shows the whole roll but the lesser take');
  const b = { ...br, limits: { ...br.limits, must: b1.limits.must } }; // the checks below: the recap's rules with the short must-use list
  assert.match(b1.text, /Must use, the roll's best[^\n]*c04, c07[\s\S]*Groups[^\n]*c01 c02; c03 c04[\s\S]*Takes of one action: c03 and c04/);
  assert.doesNotMatch(b.text, /\d+ clips and \d+ stills|saved images or screenshots|between midnight and 5 am/, 'no counts of the roll for the writer to repeat');
  assert.deepEqual(['recap', 'roast'].map(id => /QUOTE BEATS/.test(brief(roll, styles[id]).text)), [true, false]);
  assert.deepEqual(brief(roll, styles.roast).limits.must, [], 'a voiced style tells one story and is left to choose');
  const beat = (item, text = '', start = 0, more = {}) => ({ role: 'setup', link: '', who: '', sfx: [], say: '', text, hold: 2, shots: [{ item, start }], ...more });
  const plan = beats => ({ premise: 'p', spine: ['c07', 'c04'], sub: 'cut', title: '', end_card: '', beats });
  const breaks = (beats, lim = b.limits) => lint(plan(beats), roll, lim).join('\n');
  const told = breaks([beat('c07', 'both arms up'), beat('c01'), beat('c03', 'four clips', 1), beat('c02'), beat('c04', '190 km from the dark room', 1), beat('c07', '41 seconds on the drums', 1), beat('c07')]);
  for (const re of [/"both arms up" describes a pose/, /"four clips" counts the roll's clips/, /"190 km" is a distance in km/, /\("41 seconds"\)/, /c01 c02 belong together, but beat 2 and beat 4 are apart/, /c03 and c04 are two takes of one action and both play the same moment/]) assert.match(told, re);
  assert.doesNotMatch(told, /must use/, 'c04 and c07 are in it');
  assert.match(breaks([beat('c07', 'they wanted the whole stand up'), beat('c03', '', 1), beat('c07')]), /c04 is among the roll's best \(must use\) and not in the reel/);
  assert.doesNotMatch(breaks([beat('c07', 'they wanted the whole stand up'), beat('c03', '', 1), beat('c04', '', 5), beat('c07')]), /two takes|caption/, 'the try, then how it ends: no break');
  assert.doesNotMatch(lint(plan([beat('c07', 'about 200 miles out'), beat('c07', '30 seconds later')]), roll, {}).join('\n'), /km|pose|counts/);
  // quote: kept on a clip with words in its seconds (no caption, held to the end of the words), never on the hook or a clip with none, two a reel
  const q = fix(plan([beat('c07', 'hook', 0, { quote: true }), beat('c03', 'x', 0, { quote: true }), beat('c07', 'one', 1, { quote: true }), beat('c07', 'two', 1, { quote: true }), beat('c07', 'three', 1, { quote: true }), beat('c04')]), roll, b.limits);
  assert.deepEqual(q.beats.map(x => [!!x.quote, x.text]), [[false, 'hook'], [false, 'x'], [true, ''], [true, ''], [false, 'three'], [false, '']]);
  assert.ok(q.beats[2].hold >= 3.5, 'held until the words end');
  assert.equal(fix(plan([beat('c07'), beat('c07', '', 1, { quote: true })]), roll, brief(roll, styles.roast).limits).beats[1].quote, undefined, 'only where the style allows it');
  // a must-use item the writer left out gets a wordless beat of its own, before the set-up and payoff; the lint then has nothing to say
  const added = fix(plan([beat('c07', 'they wanted the whole stand up'), beat('c01'), beat('c02'), beat('c03', '', 1), beat('c07', '', 1)]), roll, b.limits);
  assert.deepEqual(added.beats.map(x => x.shots[0].item), ['c07', 'c01', 'c02', 'c04', 'c03', 'c07']);
  assert.doesNotMatch(lint(added, roll, b.limits).join('\n'), /must use/);
  // energy: a long clip talked over by a group, laughing, gains most; a short one little; a still nothing
  const talky = (dur, n) => ({ kind: 'video', dur, desc: { people_count: 5, sounds: Array.from({ length: n }, (_, k) => ({ t0: k, t1: k + 1, label: 'laughter' })), heard: [{ t0: 0, t1: dur / 2, text: 'no way' }] } });
  assert.deepEqual([energy(talky(112, 12)), +energy(talky(6, 1)).toFixed(2), energy({ kind: 'photo', desc: {} })], [2.5, 0.3, 0]);
}

{ // 2026-12-07: transitions only at cuts between beats (never into the payoff, never one clip's own cuts), the reel's rules on every seed,
  // and every look runs in ffmpeg on the shot's own frames without changing their count; a chat line is sent when its OCR sits on the right
  const { pick, edges, knobOf, KINDS } = await import('./lib/transitions.mjs'), { sentLine } = await import('./lib/sounds.mjs');
  const shot = (b, item, t0, dur, more = {}) => ({ b, item, t0, dur, ...more });
  const shots = [shot(0, 'c1', 0, 2), shot(1, 'c2', 2, 2), shot(1, 'c3', 4, 2), shot(2, 'c3', 6, 2), shot(3, 'c4', 8, 2), shot(4, null, 10, 2), shot(5, 'c5', 12, 2), shot(6, 'c6', 14, 2), shot(7, 'c7', 16, 2), shot(8, 'c8', 18, 4, { payoff: true })];
  const leaks = ['leak-02', 'leak-14', 'leak-20', 'leak-45'].map(id => ({ id, file: `${id}.mp4`, dur: 1, peak: 0.4, audio: true }));
  for (let k = 0; k < 200; k++) {
    const p = pick(shots, [], { seed: `roll${k}`, share: 1, leaks });
    assert.ok(p.every(x => ![2, 3, 9].includes(x.i)), 'not inside a beat, not within one clip, not into the payoff');
    assert.ok(p.every((x, j) => !j || (x.kind !== p[j - 1].kind && !(KINDS[x.kind].bright && KINDS[p[j - 1].kind].bright))), 'no kind twice in a row, no two bright ones together');
    assert.ok(p.filter(x => KINDS[x.kind].optical).length <= 1 && p.filter(x => x.leak).length <= 2 && new Set(p.filter(x => x.leak).map(x => x.leak.id)).size === p.filter(x => x.leak).length);
  }
  assert.deepEqual(pick(shots, [], { seed: 'a', leaks }), pick(shots, [], { seed: 'a', leaks }));
  assert.equal(pick(shots, [], { seed: 'a', share: 0.5 }).length, 3); // half of the 6 cuts that may have one
  assert.deepEqual([knobOf('recap')?.share, knobOf('roast')?.share, knobOf('oneline')?.share, knobOf('nope')?.share], [0.5, 0.5, 0.5, 0.5], 'every genre has transitions');
  const ocr = [{ s: 'you coming tonight?', b: [0.05, 0.3, 0.5, 0.04] }, { s: 'yeah on my way', b: [0.55, 0.4, 0.4, 0.04] }];
  assert.deepEqual([sentLine('yeah on my way', ocr), sentLine('you coming tonight?', ocr), sentLine('yeah on my way', null)], [true, false, false]);
  // Each look as one shot's chain on 24 frames of test picture (a leak needs the licensed clips: only when they are here).
  const leakFile = path.join(path.dirname(fileURLToPath(import.meta.url)), 'assets', 'leaks-local', 'leak-02.mp4');
  const kinds = Object.keys(KINDS).filter(k => k !== 'leak' || existsSync(leakFile));
  await Promise.all(kinds.map(async kind => {
    const s = { t0: 0, dur: 0.8, edges: [{ side: 'in', kind, n: 4, dir: 'up', leak: { file: leakFile }, from: 0.4 }, { side: 'out', kind, n: 4, dir: 'left', leak: { file: leakFile }, from: 0.27 }] };
    const inputs = ['-f', 'lavfi', '-i', 'testsrc2=s=1080x1920:r=30:d=0.8'];
    const add = (...a) => { inputs.push(...a); return inputs.filter(x => x === '-i').length - 1; };
    const graph = `[0:v]format=yuv420p${edges(s, 0, add)},setsar=1,format=yuv420p[v]`;
    const { stdout } = await import('node:child_process').then(c => new Promise((res, rej) => c.execFile('ffmpeg', ['-v', 'error', ...inputs, '-filter_complex', graph, '-map', '[v]', '-f', 'framemd5', '-'], (e, so) => (e ? rej(e) : res({ stdout: so })))));
    assert.equal(stdout.split('\n').filter(l => /^0,/.test(l)).length, 24, `${kind} keeps the shot's frames`);
  }));
  assert.equal(edges({ t0: 0, dur: 1 }, 0, () => 0), '');
}

{
  // WHICH SECONDS (render.mjs place): clips with what the phone measured (a motion curve, faces, words). No second is shown twice, no clip
  // loops, the action lands late in the shot, people talking get jump cuts, a quote shows its words, and the bed steps down under talk.
  const bins = d => Math.ceil(d / 0.25), at = i => i * 0.25 + 0.125;
  const cv = (id, dur, motion = () => 0.02, more = {}) => ({ id, kind: 'video', dur, file: `${id}.mov`, hasAudio: true, curve: { step: 0.25, motion: Array.from({ length: bins(dur) }, (_, i) => motion(at(i))), loud: Array(bins(dur)).fill(-30) }, ...more, desc: desc({ kind: 'video', ...(more.desc ?? {}) }) });
  const ph = { id: 'q0', kind: 'photo', dur: 0, file: 'q0.jpg', desc: desc() };
  const B = (item, start, more = {}) => ({ say: '', text: '', hold: 2, shots: [{ item, start }], ...more });
  const lay = (beats, roll, bpm = 120) => timeline({ title: '', end_card: '', beats }, [ph, ...roll], [], styles.recap.look, { bpm });
  const windows = tl => tl.shots.filter(s => s.kind === 'video').map(s => [s.item, s.start, +(s.start + s.dur).toFixed(3)]);
  const overlaps = w => w.some(([i, a, b], k) => w.some(([j, c, d], m) => m !== k && i === j && a < d - 0.05 && c < b - 0.05));
  // two beats the writer pointed at nearly the same second of one clip get seconds of their own
  const ten = cv('q1', 10);
  const twice = lay([B('q0', 0, { text: 'hook' }), B('q1', 4), B('q1', 4.5), B('q0', 0)], [ten]);
  assert.ok(!overlaps(windows(twice)), JSON.stringify(windows(twice)));
  // a clip shorter than its slot is never looped: it plays what it has (whole beats) and the next shot comes in that much earlier
  const blip = cv('q2', 1.1), long = lay([B('q2', 0, { text: 'a hook long enough to need three seconds' }), B('q0', 0), B('q0', 0)], [blip]);
  assert.ok(long.shots[0].dur <= 1.1 && Math.abs(long.shots[0].dur / 0.5 - Math.round(long.shots[0].dur / 0.5)) < 1e-6, `${long.shots[0].dur}`);
  assert.ok(Math.abs(long.shots[1].t0 - long.shots[0].dur) < 1e-6 && long.texts[0].t1 > 2.5, 'the hook text stays up over the next shot');
  // the sprint at the end of a clip: a shot pointed at its first second shows it, with the burst late in the shot
  const sprint = cv('q3', 12, t => (t > 9 && t < 10 ? 0.4 : 0.01)), run = lay([B('q0', 0, { text: 'hook' }), B('q3', 0), B('q0', 0)], [sprint]).shots.find(s => s.item === 'q3');
  assert.ok(run.start < 9 && run.start + run.dur >= 10 - 1e-6 && 9.5 - run.start > run.dur / 2, `${run.start} + ${run.dur}`);
  // four people talking in a long clip: the shot is cut at their moments, in time order, each at least 0.7 s
  const party = cv('q4', 40, () => 0.02, { desc: { people_count: 4, heard: [{ t0: 5, t1: 7, text: 'one' }, { t0: 20, t1: 22, text: 'two' }, { t0: 33, t1: 35, text: 'three' }] } });
  const cuts = lay([B('q0', 0, { text: 'hook' }), B('q4', 0, { hold: 3 }), B('q0', 0)], [party]).shots.filter(s => s.item === 'q4');
  assert.ok(cuts.length >= 2 && cuts.every((s, i) => s.dur >= 0.7 && (!i || s.start > cuts[i - 1].start + cuts[i - 1].dur)) && !overlaps(cuts.map(s => [s.item, s.start, s.start + s.dur])), JSON.stringify(cuts.map(s => [s.start, s.dur])));
  // a quote beat shows what is said in its seconds, a name as [bleep]; the clip's talk is levelled and the bed steps down under it
  const said = cv('q5', 6, () => 0.02, { words: [[1, 1.3, 'Yo', 0], [1.35, 1.7, 'Sam,', 0], [1.75, 2, 'look', 0], [2.05, 2.4, 'at', 0], [2.45, 2.9, 'this.', 0]], desc: { heard: [{ t0: 1, t1: 2.9, text: 'Yo [bleep], look at this.', bleeped: true }] } });
  const q = lay([B('q0', 0, { text: 'hook' }), B('q5', 1, { quote: true, text: 'caption that gives way' }), B('q0', 0)], [said]);
  assert.deepEqual(q.texts.filter(x => x.line === 1).map(x => x.text), ['Yo [bleep],', 'look at this.'], 'one to three words, a clause at a time');
  assert.ok(q.texts.filter(x => x.line === 1).every(x => x.spoken) && !q.texts.some(x => x.text === 'caption that gives way') && q.texts.some(x => /\[bleep\]/.test(x.text)), JSON.stringify(q.texts));
  const qs = q.shots.find(s => s.item === 'q5');
  assert.ok(qs.vol > 1 && q.talk.length && q.talk.every(m => m.gain === 0.12), `${qs.vol} ${JSON.stringify(q.talk)}`);
}

{ // RUSHES_DUMP (lib/dump.mjs): plain() keeps data, describes what JSON cannot hold, and never loops on a cycle
  const { plain } = await import('./lib/dump.mjs');
  const loop = { a: 1 }; loop.self = loop;
  assert.deepEqual(plain({ n: 1, f() {}, x: Infinity, c: createCanvas(4, 2), m: new Map([['k', 2]]), loop, u: undefined }),
    { n: 1, f: '[function]', x: 'Infinity', c: { $nonserial: 'CanvasElement', w: 4, h: 2 }, m: { k: 2 }, loop: { a: 1, self: '[circular]' } });
}

{ // `rushes.mjs script` whose story fails still says what it spent (the worker's jobs.usd): { usd } in the out file, exit 1. Haiku is refused
  // for the words way before any call, so nothing is sent (and there is no key to pay with)
  const { execFile } = await import('node:child_process');
  const dir = await mkdtemp(path.join(os.tmpdir(), 'rushes-script-')), req = path.join(dir, 'words.json'), out = path.join(dir, 'story.json');
  await writeFile(req, JSON.stringify({ v: 1, items: [{ id: 'c01', n: 1, kind: 'photo', desc: { summary: 'A dog on a sofa.' } }] }));
  const code = await new Promise(ok => execFile(process.execPath, [path.join(engine, 'rushes.mjs'), 'script', req, '--style', 'roast', '--model', 'haiku', '--out', out], { env: { ...process.env, ANTHROPIC_API_KEY: 'none' } }, e => ok(e?.code ?? 0)));
  assert.deepEqual([code, JSON.parse(readFileSync(out, 'utf8'))], [1, { usd: 0 }]);
  await rm(dir, { recursive: true, force: true });
}

await ingestCache;
console.log('ok');
process.exit(0);
