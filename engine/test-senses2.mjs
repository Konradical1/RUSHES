// Offline checks for notes v7: the funny score, songs laid over clips, the censor gag and the cast list. Run by test.mjs.
// Invented examples only.
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { mkdtemp, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { funnyScores, rawFunny, clipMusic, bleepHeard, finishNotes } from './lib/score.mjs';
import { cluster, nameIssues, bleepNames, readTags, castBrief, strayNames, namesIn, idsOf, writeCast, printsBy } from './lib/cast.mjs';
import { mosaicOf, bleeps, handsAt, keysOf, bleepAt, encodeWith, namedSpans } from './lib/censor.mjs';
import { brief, lint, enforce, hard } from './lib/ai.mjs';
import { X264 } from './lib/render.mjs';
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

// names said in a clip stay in heard (never bleeped since 2026-12-08); a quote around the name passes the rule check and one with it does not
const heard = bleepHeard({ heard: [{ t0: 1, t1: 2, text: 'Riley, you drum hog.' }], heard_names: ['Riley'] });
assert.equal(heard[0].text, 'Riley, you drum hog.');
const talk = [{ id: 'c01', kind: 'video', dur: 5, taken: '2026-11-25T19:40', epoch: 1, desc: d({ heard, heard_names: ['Riley'], interest: 4 }) }];
const beat = say => ({ premise: 'p', sub: 's', title: 't', end_card: '', beats: [{ who: '', say, text: '', hold: 2, sfx: [], shots: [{ item: 'c01', start: 0 }] }] });
assert.deepEqual(lint(beat('Someone yells "you drum hog."'), talk), []);
assert.match(lint(beat('Someone yells "Riley, you drum hog."'), talk).join(' '), /says the name "Riley"/);
const unsafe = beat('Riley keeps drumming.');
assert.ok(bleepNames(unsafe, talk) && unsafe.beats[0].say === 'Someone keeps drumming.', 'the safety net makes a name nobody tagged "someone"');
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

// names are matched as names: a handle is not cut into ordinary words, and a name that is also a word ("Will") counts only with a capital
const words = [
  { id: 'c01', kind: 'video', dur: 5, taken: '2026-11-25T19:40', epoch: 1, people: [], desc: d({ interest: 4, redact: [], heard_names: ['Will'] }) },
  { id: 'c02', kind: 'photo', dur: 0, taken: '2026-11-25T20:40', epoch: 2, people: [], desc: d({ kind: 'photo', interest: 3, redact: ['@its.me_on_drums', 'kai_77'] }) },
];
assert.deepEqual(strayNames(words), ['Will', '@its.me_on_drums', 'kai_77']);
const fine = two('Someone goes all in on the drums, its loud.', 'Then they will regret it, me on repeat.');
assert.deepEqual(nameIssues(fine, words), []);
assert.equal(bleepNames(fine, words), false, 'ordinary words are never bleeped');
assert.match(nameIssues(two('Will hits the drums.', 'Shoutout kai_77.'), words).join(' | '), /"Will".*"kai_77"/, 'a capital name and a handle as written still count');
const slip = two('Will hits the drums.', 'Shoutout kai_77.');
bleepNames(slip, words);
assert.deepEqual(slip.beats.map(b => b.say), ['Someone hits the drums.', 'Shoutout someone.']);
assert.equal(bleepHeard({ heard: [{ t0: 0, t1: 2, text: 'Give it to me on the drums, Will, you bitch.' }], heard_names: ['Will'], redact: ['@its.me_on_drums'] })[0].text, 'Give it to me on the drums, Will, you [bleep].');
// enforce() leaves heard_names alone, so "friend" never becomes a banned name; older notes that wrote "a friend" there are ignored
const kept = enforce({ redact: ['Riley'], heard_names: ['Riley'], summary: 'Riley drums.' });
assert.deepEqual([kept.heard_names, kept.summary], [['Riley'], 'a friend drums.']);
assert.deepEqual(namesIn(['a friend', 'Riley']), ['Riley']);
// a cast.json value that is not a string names nobody
assert.deepEqual(readTags({ p1: null, p2: true, p3: false, p4: 'Sam' }), { p4: 'Sam' });
// a tagged name over someone else's shot is a hard break, and the safety net makes it "someone" (on a saved plan too); a tagged owner too
const wrong = two('Ana hits the drums.', "Sam shows up. Previously on Sam's week.");
assert.equal(hard(lint(wrong, crew, { tags, me: 'Sam' })), 2);
assert.ok(bleepNames(wrong, crew, { tags, owner: 'Sam' }));
assert.deepEqual(wrong.beats.map(b => b.say), ['Someone hits the drums.', "Someone shows up. Previously on Sam's week."]);
const untagged = two('Jo hits the drums.', "Previously on Jo's week.");
bleepNames(untagged, crew, { owner: 'Jo' });
assert.deepEqual(untagged.beats.map(b => b.say), ['Someone hits the drums.', "Previously on Jo's week."], 'an owner nobody tagged is only ever "Jo\'s week"');

// cast anchors: a face is its file's fingerprint and number, so a tagged id follows the person wherever the file sorts
const g = keys => keys.map(anchor => ({ anchor }));
assert.deepEqual(idsOf([g(['f1@0']), g(['f2@0', 'f2@1']), g(['f3#0'])]), ['p1', 'p2', 'p3'], 'a first run numbers by first appearance');
assert.deepEqual(idsOf([g(['new@0']), g(['f2@1']), g(['f1@0', 'f3#0'])], { p1: 'f1@0', p2: 'f2@1', p3: 'f3#0' }), ['p4', 'p2', 'p5'], 'an earlier new file takes nobody\'s id; a group holding two anchors gets a new one');
// running `cast` again keeps the typed names and the anchors, adds new people blank, and leaves only this run's crops
const tmp = await mkdtemp(path.join(os.tmpdir(), 'rushes-cast-'));
const crop = path.join(tmp, 'crop.jpg');
await writeFile(crop, 'x');
await writeCast({ people: [{ id: 'p1', anchor: 'f1@0', crop }, { id: 'p2', anchor: 'f2@0', crop }, { id: 'p3', anchor: 'f3@0', crop }] }, tmp);
await writeFile(path.join(tmp, 'cast', 'cast.json'), JSON.stringify({ p1: 'Sam', p2: '', p3: 'Jo' }));
await writeCast({ people: [{ id: 'p1', anchor: 'f1@1', crop }, { id: 'p4', anchor: 'f9@0', crop }] }, tmp);
const json = async f => JSON.parse(await readFile(path.join(tmp, 'cast', f), 'utf8'));
assert.deepEqual(await json('cast.json'), { p1: 'Sam', p2: '', p3: 'Jo', p4: '' });
assert.deepEqual(await json('anchors.json'), { p1: 'f1@0', p2: 'f2@0', p3: 'f3@0', p4: 'f9@0' });
assert.deepEqual((await readdir(path.join(tmp, 'cast'))).filter(f => f.endsWith('.jpg')).sort(), ['p1.jpg', 'p4.jpg']);
await rm(path.join(tmp, 'cast', 'anchors.json'));
await writeCast({ people: [{ id: 'p1', anchor: 'f7@0', crop }] }, tmp);
assert.deepEqual(await json('cast.json'), { p1: '' }, 'names without anchors say nothing about who is who: start again blank');
// SFace's cutoff: one person seen two ways (0.42 apart) is one group; two faces under the same face-replacing lens (0.515) are not
const at = dd => [1 - dd, Math.sqrt(1 - (1 - dd) ** 2)]; // a unit vector dd (1 - cosine) away from [1, 0]
const pair = dd => cluster([{ v: [1, 0], apart: new Set() }, { v: at(dd), apart: new Set() }]).length;
assert.deepEqual([pair(0.42), pair(0.515)], [1, 2]);
// without the face model the cast step falls back to the feature print (and castRoll returns it as `by`)
process.env.RUSHES_FACE_MODEL = path.join(tmp, 'none.mlmodelc');
assert.equal(await printsBy(), 'feature print');
process.env.RUSHES_FACE_MODEL = tmp; // something there
assert.equal(await printsBy(), 'sface');
delete process.env.RUSHES_FACE_MODEL;
await rm(tmp, { recursive: true, force: true });

// censor: a still mosaic on a photo; a moving one follows the hand in straight lines and holds before and after
const still = mosaicOf([{ t: 0, box: [0.5, 0.5, 0.2, 0.25] }], 1000, 2000);
assert.match(still, /crop=w=200:h=500:x='500':y='1000',scale=4:8:flags=area,scale=200:500:flags=neighbor/);
const moving = mosaicOf([{ t: 1, box: [0.1, 0.1, 0.2, 0.2] }, { t: 2, box: [0.5, 0.1, 0.2, 0.2] }], 1000, 1000, 0.7, 2.3);
assert.match(moving, /x='if\(lt\(t,1\),100,if\(lt\(t,2\),100\+400\*\(t-1\)\/1\.000,500\)\)'/);
assert.match(moving, /enable='between\(t,0\.700,2\.300\)'/);
assert.deepEqual(await bleeps([{ shot: { kind: 'photo', t0: 1, dur: 2, b: 0 }, item: {} }], { beats: [{ say: 'Their review: "[bleep]."' }] }), [], 'the narrator already bleeps this shot');
// only a raised middle finger counts (an open hand is about 1.1, a pointing finger below 1); a clip follows only that hand, a photo hides all
const open = [0.25, 0.1, 0.25, 0.2, 1, 1.08], rude = [0.5, 0.5, 0.25, 0.2, 1, 1.6], point = [0.3, 0.3, 0.2, 0.2, 1, 0.9];
assert.deepEqual(handsAt(2, [open, rude]), { t: 2, boxes: [[0.5, 0.5, 0.25, 0.2]], rude: true });
assert.equal(handsAt(0, [open, point]).rude, false, 'no middle finger up: the item is left out');
assert.equal(handsAt(0, [[0.1, 0.1, 0.2, 0.2, 1]]).rude, false, 'an older sense tool without the ratio counts as not found');
assert.deepEqual(handsAt(0, [open, rude], { photo: true, flip: true }).boxes, [[0.5, 0.1, 0.25, 0.2], [0.25, 0.5, 0.25, 0.2]]);
// the mosaic covers the whole piece; a piece in the flagged seconds with no finger found is pixelated whole; a clip shown as a still too
const flagged = { kind: 'video', hands: [1, 1.5, 2].map(t => ({ t, boxes: [[0.4, 0.4, 0.1, 0.1]] })), desc: { censor: [{ t0: 2.5, t1: 5 }] } };
const keys = keysOf({ kind: 'video', start: 1, dur: 2 }, flagged);
assert.deepEqual(keys.map(k => k.t), [0, 0.5, 1]);
assert.doesNotMatch(mosaicOf(keys, 1000, 1000), /enable/, 'no window: the mosaic is on for the whole piece');
assert.deepEqual(keysOf({ kind: 'video', start: 4, dur: 3 }, flagged), [{ t: 0, box: [0, 0, 1, 1] }], 'flagged seconds with no finger found: the whole picture');
assert.deepEqual(keysOf({ kind: 'video', start: 7, dur: 3 }, flagged), [], 'far from the gesture: nothing');
assert.deepEqual(keysOf({ kind: 'photo', start: 0, dur: 2 }, flagged), [{ t: 0, box: [0, 0, 1, 1] }], 'a clip that fell back to a still: the whole picture');
// the bleep lands inside its shot, as the gesture comes up, never past the cut
assert.equal(bleepAt({ kind: 'video', start: 2, dur: 2 }, { hands: [], desc: { censor: [{ t0: 4.8, t1: 5.5 }] } }), 0);
assert.equal(bleepAt({ kind: 'video', start: 0.5, dur: 3 }, flagged), 0.5);
assert.equal(bleepAt({ kind: 'video', start: 4, dur: 1 }, { hands: [{ t: 4.9 }], desc: { censor: [] } }), 0.65, 'a late finger: still before the cut');
// a busy hardware encoder falls back to the software one
assert.equal(await encodeWith(async e => { if (e !== X264) throw new Error('busy'); return 'ok'; }, ['-c:v', 'h264_videotoolbox']), 'ok');
// a swear said in a clip: the line that lost it is muted on the piece, timed from the piece's start
const said = bleepHeard({ heard: [{ t0: 2, t1: 2.8, text: 'Riley, get off the fucking drums.' }, { t0: 0, t1: 0.5, text: 'Go.' }], heard_names: ['Riley'] });
assert.deepEqual(said.map(h => !!h.bleeped), [true, false]);
assert.deepEqual(namedSpans({ start: 1, dur: 3 }, { desc: { heard: said } }), [[0.9, 1.9]]);
assert.deepEqual(namedSpans({ start: 3, dur: 3 }, { desc: { heard: said } }), [], 'said before the piece starts');

// merged with main's name rules: a group chat's everyday words are no names here either, enforce() keeps both rules, the title counts
const gang = [{ ...crew[0], desc: d({ interest: 4, redact: ['The Boys'], heard_names: ['Riley'], said_in_chat: ['see you at the gym'] }) }];
assert.deepEqual(strayNames(gang), ['Riley', 'The Boys']);
const theCat = beat('The cat drums.');
assert.equal(bleepNames(theCat, gang), false, '"The" of "The Boys" is not a name');
const both = enforce(gang[0].desc);
assert.deepEqual([both.heard_names, both.said_in_chat], [['Riley'], ['see you at the gym']]);
const titled = { ...beat('Someone drums.'), title: 'Riley drums' };
assert.equal(hard(lint(titled, talk)), 1, 'a name in the title is a hard break');
assert.ok(bleepNames(titled, talk) && titled.title === 'Someone drums');
// cached v7 notes say "wide-eyed" (the old FUNNY anchor): main's looks filter takes the word, not the face moment
assert.deepEqual(enforce({ faces: [{ t0: 14, t1: 15, what: 'leans into the lens with mouth open and a wide-eyed stare', funny: 3 }] }).faces.map(f => f.what), ['leans into the lens with mouth open and a stare']);
