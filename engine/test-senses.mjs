// Offline checks for what the phone senses by itself (lib/ingest.mjs) and how the notes use it (lib/ai.mjs). Run by test.mjs.
import assert from 'node:assert/strict';
import { pickTimes, peaks, expressionPeaks, soundSpans, cleanHeard, blurRects } from './lib/ingest.mjs';
import { enforce, senseLines } from './lib/ai.mjs';

// frames: the expression peaks themselves, the start and the first word are always in; the rest fill the widest gaps; never past the end
const ts = pickTimes(41.3, { faces: [36, 39.02], speech: 2.3, loud: [36.1], cuts: [20] });
assert.equal(ts.length, 10);
for (const t of [0, 2.3, 20, 36, 39.02]) assert.ok(ts.includes(t), `frame at ${t}`);
assert.ok(!ts.includes(36.1), 'a loud instant 0.1 s from an expression peak is the same frame');
assert.ok(ts.every((t, i) => !i || t - ts[i - 1] >= 0.4) && ts.at(-1) <= 41.3);
assert.deepEqual(pickTimes(2, {}), [0, 0.95, 1.9], 'a 2 s clip with nothing marked gets three frames spread out');
assert.deepEqual(peaks([[0, 1], [1, 9], [1.2, 8], [3, 7], [4, 2]], 5), [1, 3], 'highest first, 1.5 s apart, above the floor');

// expressions: a face that opens its mouth wide at 2.5 s peaks there; a face too small to read is ignored
const face = (t, mouth, x = 0.3) => [x, 0.3, 0.3, 0.3, mouth, 0.25, 0.12, 0, 0];
const samples = Array.from({ length: 30 }, (_, i) => ({ t: i / 6, f: [face(i / 6, Math.abs(i / 6 - 2.5) < 0.1 ? 0.5 : 0.02 + (i % 3) * 0.01), [0.8, 0.8, 0.04, 0.04, i % 2, 0, 0, 0, 0]] }));
assert.deepEqual(expressionPeaks(samples), [2.5]);
assert.deepEqual(expressionPeaks(samples.slice(0, 5)), [], 'under a second of a face is no baseline');

// sound labels: every instrument is music, a one-window duck is dropped, two windows of a slam are a bang, a voice is kept
const w = (t0, l) => ({ t0, t1: t0 + 1.5, l });
const spans = soundSpans([w(0, [['speech', 0.9]]), w(0.75, [['speech', 0.8], ['duck_quack', 0.9]]), w(1.5, [['drum_kit', 0.95], ['percussion', 0.9], ['door_slam', 0.6]]), w(2.25, [['piano', 0.7], ['door_slam', 0.7]]), w(3, [['music', 0.8]])]);
assert.deepEqual(spans.map(s => `${s.t0}-${s.t1} ${s.label}`), ['0-2.25 speech', '1.5-4.5 music', '1.5-3.75 bang or thud']);

// what was heard: tags and stock lines go, a song's words under surer music go, a line where nobody speaks goes, a loop is kept once
const sounds = [{ label: 'speech', t0: 1.5, t1: 4.5, conf: 0.95 }, { label: 'music', t0: 5, t1: 40, conf: 0.9 }, { label: 'speech', t0: 20, t1: 22, conf: 0.5 }];
const said = [{ t0: 2.3, t1: 3.8, text: ' Riley, you drum [shouting] hog.' }, { t0: 3.8, t1: 4.2, text: ' Riley, you drum hog.' }, { t0: 20, t1: 21, text: " Na na na all night" }, { t0: 30, t1: 31, text: ' Thank you.' }, { t0: 4, t1: 4.5, text: ' [Music]' }];
assert.deepEqual(cleanHeard(said, sounds), [{ t0: 2.3, t1: 3.8, text: 'Riley, you drum hog.' }]);
assert.deepEqual(cleanHeard([{ t0: 0, t1: 1, text: 'Thank you.' }, { t0: 1, t1: 2, text: 'Get out' }], null).map(s => s.text), ['Get out'], 'no labels: only stock lines go');

// blur: the name above a chat is found in the text boxes and padded; a name that cannot be found means the picture is left out
const chat = { text: [{ s: 'Avery', w: [['Avery', 0.021, 0.063, 0.104, 0.197]] }, { s: 'you will never lift the canoe', w: [['you', 0.04, 0.36, 0.05, 0.25], ['canoe', 0.5, 0.36, 0.14, 0.25]] }], desc: { redact: ['Avery'] } };
const [r] = blurRects(chat);
assert.ok(r.x < 0.021 && r.y < 0.063 && r.x + r.w > 0.125 && r.y + r.h > 0.26 && blurRects(chat).length === 1);
assert.equal(blurRects({ ...chat, desc: { redact: ['Avery', 'Sam'] } }), null);
// a name's own word is blurred wherever it stands alone ("HAPPY BIRTHDAY SAM" over a card signed "Sam Quinn"); finding it is not finding the name
const card = { text: [{ s: 'HAPPY BIRTHDAY SAM', w: [['HAPPY', 0.1, 0.1, 0.2, 0.05], ['BIRTHDAY', 0.32, 0.1, 0.3, 0.05], ['SAM', 0.64, 0.1, 0.12, 0.05]] }, { s: 'Sam Quinn', w: [['Sam', 0.5, 0.8, 0.08, 0.04], ['Quinn', 0.6, 0.8, 0.1, 0.04]] }] };
assert.ok(blurRects({ ...card, desc: { redact: ['Sam Quinn'] } }).some(r => r.x < 0.64 && r.x + r.w > 0.76 && r.y < 0.1));
assert.equal(blurRects({ text: card.text.slice(0, 1), desc: { redact: ['Sam Quinn'] } }), null);
assert.equal(blurRects({ desc: { redact: ['Avery'] } }), null, 'no text boxes (not a Mac): cannot blur');
assert.deepEqual(blurRects({ desc: { redact: [] } }), []);
assert.equal(blurRects({ text: [{ s: '@sam_q.x', w: [['@sam_q.x', 0.1, 0.1, 0.2, 0.05]] }], desc: { redact: ['sam_q.x'] } }).length, 1, 'a handle is matched word by word');

// notes: a redacted name is gone from every field but redact; a face moment about looks is cut; the transcript is never touched
const n = enforce({ visible_text: '"Avery" (sender name)', said_in_chat: ['Avery: you up?'], summary: 'A chat from Avery Stone.', redact: ['Avery Stone'], heard: [{ t0: 0, t1: 1, text: 'Avery!' }], faces: [{ t0: 1, t1: 2, what: 'their curly hair bounces', funny: 2 }, { t0: 3, t1: 4, what: 'pulls a face at the camera', funny: 4 }] });
assert.deepEqual([n.visible_text, n.said_in_chat[0], n.summary, n.redact[0], n.heard[0].text, n.faces.map(f => f.what)], ['"a friend" (sender name)', 'a friend: you up?', 'A chat from a friend.', 'Avery Stone', 'Avery!', ['pulls a face at the camera']]);
// a word of a name goes only as a name (as written or in capitals) and never an everyday one: a chat called "The Boys" keeps "the gym"
const boys = enforce({ said_in_chat: ['see you at the gym'], summary: 'Someone plays the drums. A big chat.', visible_text: '"THE GYM" "HAPPY BIRTHDAY SAM"', redact: ['The Boys', 'Big Mike', 'Sam Quinn'] });
assert.deepEqual([boys.said_in_chat[0], boys.summary, boys.visible_text], ['see you at the gym', 'Someone plays the drums. A big chat.', '"THE GYM" "HAPPY BIRTHDAY a friend"']);
assert.deepEqual(enforce({ summary: 'A small child grins.', faces: [{ t0: 0, t1: 0, what: 'two braids and big dark eyes', funny: 4 }] }), { summary: '', faces: [] }, 'slips of the kind Haiku makes');

// the describer is told what was heard and seen, and nothing when nothing was measured
const lines = senseLines({ kind: 'video', hasAudio: true, sounds: [{ t0: 1.5, t1: 4.5, label: 'speech' }], heard: [{ t0: 2.3, t1: 3.8, text: 'Get out' }], marks: { faces: [36] } });
assert.match(lines, /1\.5-4\.5 s speech[\s\S]*\[2\.3-3\.8 s\] "Get out"[\s\S]*at 36 s/);
assert.equal(senseLines({ kind: 'video', hasAudio: true, sounds: null, heard: null, marks: null }), '');
