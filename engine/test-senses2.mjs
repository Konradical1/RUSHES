// Offline checks for notes v7: the funny score, songs laid over clips, the censor gag and the cast list. Run by test.mjs.
// Invented examples only.
import assert from 'node:assert/strict';
import { funnyScores, rawFunny, clipMusic, bleepHeard, finishNotes } from './lib/score.mjs';
import { cluster, nameIssues, bleepNames, readTags, castBrief, strayNames } from './lib/cast.mjs';
import { mosaicOf, bleeps } from './lib/censor.mjs';
import { brief, lint } from './lib/ai.mjs';
import { shown, textCanvas } from './lib/text.mjs';
import { styles } from './lib/styles.mjs';

const d = (o = {}) => ({ kind: 'video', summary: 's', details: [], people: 'one person', people_count: 1, setting: 'x', comedy: '', best_start: 0, sensitive: false, ...o });
const F = (face, action, staged = 0, text = 0, sound = 0) => ({ face, action, staged, text, sound });

// funny: the top item gets 10 and nothing else more than 8; a dull roll still spreads; free signals count; interest follows
const roll = [
  { id: 'c01', kind: 'photo', epoch: 1, desc: d({ kind: 'photo', funny: F(0, 0), funny_why: 'nothing much' }) },
  { id: 'c02', kind: 'video', epoch: 2, desc: d({ funny: F(3, 3, 1), funny_why: 'misses the bin entirely' }) },
  { id: 'c03', kind: 'video', epoch: 3, desc: d({ funny: F(1, 1) }) },
  { id: 'c04', kind: 'video', epoch: 4, desc: d({ funny: F(1, 1), filter: true, sounds: [{ t0: 1, t1: 2, label: 'laughter' }] }), marks: { peak: 6, loud: [1.2] } },
];
funnyScores(roll);
assert.deepEqual(roll.map(i => i.desc.funny_score), [1, 10, 3, 6]);
assert.deepEqual(roll.map(i => i.desc.interest), [1, 5, 2, 3]);
assert.equal(rawFunny(roll[3]) - rawFunny(roll[2]), 3.5, 'filter 1 + laughter 1 + face peak 1 + loudness jump 0.5');
const flat = [1, 2, 3].map(i => ({ id: `c0${i}`, kind: 'photo', epoch: i, desc: d({ funny: F(1, 1) }) }));
funnyScores(flat);
assert.deepEqual(flat.map(i => i.desc.funny_score), [10, 3, 1], 'equal raw scores still come out in a clear order');

// songs: a saved post whose song runs the whole clip is muted; a drum clip saved the same way keeps its sound; a camera original is never muted
const post = { kind: 'video', hasAudio: true, dur: 10, origin: 'saved', sounds: [{ t0: 0, t1: 9.8, label: 'music' }], desc: d({ clip_music: 'soundtrack', clip_music_why: 'a song label sticker' }) };
assert.equal(clipMusic(post).music, 'soundtrack');
assert.match(clipMusic(post).why, /98%.*song label/);
assert.equal(clipMusic({ ...post, desc: d({ clip_music: 'live' }) }).music, 'live', 'someone at the drums: live');
assert.equal(clipMusic({ ...post, origin: 'camera' }).music, 'live', 'recorded by this phone: no app laid a song over it');
assert.equal(clipMusic({ ...post, sounds: [{ t0: 0, t1: 3, label: 'music' }] }).music, 'live', 'music for a third of the clip is not a soundtrack');
assert.equal(clipMusic({ ...post, sounds: [], desc: d({ clip_music: 'none' }) }).music, 'none');
const mutedRoll = [{ ...post, id: 'c01', epoch: 1 }, { ...post, id: 'c02', epoch: 2, desc: d({ clip_music: 'live' }) }];
assert.deepEqual(finishNotes(mutedRoll).map(m => m.item.id), ['c01']);

// names said in a clip become [bleep] in heard, so a quote with [bleep] passes the rule check and one with the name does not
const heard = bleepHeard({ heard: [{ t0: 1, t1: 2, text: 'Riley, you drum hog.' }], heard_names: ['Riley'] });
assert.equal(heard[0].text, '[bleep], you drum hog.');
const talk = [{ id: 'c01', kind: 'video', dur: 5, taken: '2026-11-25T19:40', epoch: 1, desc: d({ heard, heard_names: ['Riley'], interest: 4 }) }];
const beat = say => ({ premise: 'p', sub: 's', title: 't', end_card: '', beats: [{ who: '', say, text: '', hold: 2, sfx: [], shots: [{ item: 'c01', start: 0 }] }] });
assert.deepEqual(lint(beat('Someone yells "[bleep], you drum hog."'), talk), []);
assert.match(lint(beat('Someone yells "Riley, you drum hog."'), talk).join(' '), /says the name "Riley"/);
const unsafe = beat('Riley keeps drumming.');
assert.ok(bleepNames(unsafe, talk) && unsafe.beats[0].say === '[bleep] keeps drumming.', 'the safety net bleeps a name nobody tagged');
assert.equal(shown('Someone yells [shouting] "[bleep], stop"'), 'Someone yells "[bleep], stop"', 'a stage direction goes, a bleep stays');
const bar = textCanvas('hi [bleep] there', { font: 'TikTok Sans', size: 60, color: '#ffffff' });
const px = bar.getContext('2d').getImageData(Math.round(bar.width / 2), Math.round(bar.height / 2), 1, 1).data;
assert.deepEqual([...px], [0, 0, 0, 255], 'the bleep is drawn as a black bar');

// cast: two faces seen at once are never one person; close faces join; the anchor keeps a tagged id
const v = (x, y) => { const n = Math.hypot(x, y); return [x / n, y / n]; };
const units = [{ v: v(1, 0), apart: new Set([1]) }, { v: v(1, 0.05), apart: new Set([0]) }, { v: v(1, -0.02), apart: new Set() }, { v: v(0, 1), apart: new Set() }];
assert.deepEqual(cluster(units, 0.15).map(g => g.sort()), [[0, 2], [1], [3]]);
assert.deepEqual(readTags({ p1: 'Sam', p2: '', p3: 'Sam Lee', x4: 'Ana', p5: ' Jo ' }), { p1: 'Sam', p5: 'Jo' }, 'first names only, blanks and untagged ids dropped');
const tags = { p1: 'Sam', p2: 'Ana' };
const crew = [
  { id: 'c01', kind: 'video', dur: 5, taken: '2026-11-25T19:40', epoch: 1, people: ['p1'], desc: d({ interest: 4, redact: [] }) },
  { id: 'c02', kind: 'photo', dur: 0, taken: '2026-11-25T20:40', epoch: 2, people: ['p2', 'p3'], desc: d({ kind: 'photo', interest: 3, redact: ['Avery'] }) },
];
const two = (a, b) => ({ premise: 'p', sub: 's', title: 't', end_card: '', beats: [{ who: '', say: a, text: '', hold: 2, sfx: [], shots: [{ item: 'c01', start: 0 }] }, { who: '', say: b, text: '', hold: 2, sfx: [], shots: [{ item: 'c02', start: 0 }] }] });
assert.deepEqual(nameIssues(two('Sam hits the drums.', 'Ana shows up.'), crew, { tags }), []);
assert.match(nameIssues(two('Ana hits the drums.', 'Avery shows up.'), crew, { tags }).join(' | '), /calls someone Ana, but Ana is not in this shot.*says the name "Avery"/);
assert.deepEqual(nameIssues(two("Previously on Sam's week.", 'Ana shows up.'), crew, { tags, owner: 'Sam' }), [], "the owner's week is fine over anyone");
assert.deepEqual(strayNames(crew, ['Sam']), ['Avery']);
const b = brief(crew, styles.reality, { owner: 'Sam', tags });
assert.match(b.text, /"named":\["Sam"\]/);
assert.match(b.text, /NAMES[\s\S]*- Sam: in c01\n- Ana: in c02[\s\S]*Sam is the owner/);
assert.doesNotMatch(b.text, /nobody knows who is who/, 'a tagged owner is known');
assert.deepEqual([b.limits.owner, b.limits.me], ['', 'Sam']);
assert.doesNotMatch(castBrief(crew, null), /NAMES/);
assert.match(brief(crew, styles.reality, { owner: 'Sam' }).text, /nobody knows who is who/, 'without a cast list nothing changes');

// censor: a still mosaic on a photo; a moving one follows the hand in straight lines and holds before and after
const still = mosaicOf([{ t: 0, box: [0.5, 0.5, 0.2, 0.25] }], 1000, 2000);
assert.match(still, /crop=w=200:h=500:x='500':y='1000',scale=4:8:flags=area,scale=200:500:flags=neighbor/);
const moving = mosaicOf([{ t: 1, box: [0.1, 0.1, 0.2, 0.2] }, { t: 2, box: [0.5, 0.1, 0.2, 0.2] }], 1000, 1000, 0.7, 2.3);
assert.match(moving, /x='if\(lt\(t,1\),100,if\(lt\(t,2\),100\+400\*\(t-1\)\/1\.000,500\)\)'/);
assert.match(moving, /enable='between\(t,0\.700,2\.300\)'/);
assert.deepEqual(await bleeps([{ shot: { kind: 'photo', t0: 1, dur: 2, b: 0 }, item: {} }], { beats: [{ say: 'Their review: "[bleep]."' }] }), [], 'the narrator already bleeps this shot');
