// The looks the genre files share: caption and title text, the music-led and voiced timing, the caption voice of the music-led styles.
// Kept apart from styles.mjs so a genre file can import them without importing the list of genres (that would be a cycle).
import { readFileSync } from 'node:fs';

// A genre's quick knobs (its outline, voice, track, sizes) sit beside it in lib/genres/<id>.json, so the Studio can edit them as data.
// Read synchronously through a file URL: a genre is a module, and this works the same on the Mac and the Windows server.
export const knobs = url => JSON.parse(readFileSync(new URL(url.replace(/\.mjs$/, '.json')), 'utf8'));

// VARIATION (2026-12-08, Konrad on every genre: "I don't want things to be repetitive ... this should be a global change"): an outline or a
// variant's shape may offer several wordings as {{one|two|three}}. vary() keeps one of each, picked by the seed (the day and the roll), so
// two reels of a genre do not open, turn and close on the same words, and a roll made again the same day keeps its own. Without a seed
// (the Studio showing an outline, a test) the first of each stays.
const hashOf = x => [...String(x)].reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7);
export const vary = (text, seed = null) => { let k = 0; return String(text ?? '').replace(/\{\{([^{}]+)\}\}/g, (_, list) => { const o = list.split('|'); return o[seed == null ? 0 : hashOf(`${seed}|${k++}`) % o.length]; }); };

// The on-screen caption voice of the two music-led styles. v2 (2026-12-07): v1 asked for "the real time, a number from FACTS, or the one
// odd detail", and the captions came out as stamps and inventory ("monday, 11 am. head tipped back", "four clips", "very big tree"). Konrad
// wants a spin on the moment, what someone is going for, said plainly: an inference, never wordplay.
export const CAPTION_VOICE = `The words on screen are written by the person who owns the phone, captioning their own post for the group chat: plain, small, lowercase, the way friends text.
- Few captions, and fewer is better. Most beats have none: a beat with nothing worth saying has text "", never a line that fills the slot ("steady until the end").
- A caption says what the moment is about, never what it shows: what someone is going for or clearly thinks they are doing, read from the notes (faces, words heard, the hour, what came before). When the notes do not settle it, a light shrug is fine ("no idea what this was"). Said plainly: never a pun, a riddle or a clever twist.
- Never a pose, a body part, a size or a list of what is in the picture ("head tipped back", "both arms up", "very big tree"). Never a count of clips, photos or items, or how long a clip runs.
- A real time may lead a caption ("1 am."). A day or an hour in one caption at most. A distance is miles from where the day started ("200 miles out"), never from another item's thing.
- Calmer than the picture: the wilder the shot, the fewer the words. Never comment on it ("somehow", "classic", "chaos"). No hashtags, exclamation marks, made-up names for people or official language.
- Two to six words. No two captions start with the same word. One sincere line is allowed, once, near the end.

From other rolls, never reuse: over a player on a field with both arms up, "rallying the whole stadium"; over someone singing with their eyes shut, "clearly a sold out show in there"; over a dog asleep on clean laundry, "washed an hour ago".`;

export const FACE = 'TikTok Sans';
export const CAPTION = { font: FACE, size: 72, weight: '700', stroke: 4, shadow: 8, y: 0.635, maxWidth: 760 }; // inside the area the apps leave clear: x 160-920, y 290-1250
export const HOOK = { font: FACE, size: 92, weight: '700', stroke: 5, shadow: 10, y: 0.28, maxWidth: 780 };
export const END = { ...HOOK, y: 0.32 };
// The other caption look: dark words on a white rounded plate, like text typed in the apps themselves. Chosen with --caps pill.
export const pill = st => ({ ...st, color: '#111111', stroke: 0, shadow: 0, plate: '#ffffff', pad: 12 });

export const MUSIC_LED = { lead: 0, gap: 0, tail: 0, outro: 0.5, titleFor: 2, fade: false, zoom: 0.05, clipVol: 0.5, bedVol: 0.95, voVol: 1, bedFade: 0.005, textLead: 0, textFade: 0.03, hookFor: 1.4, musicStop: true, title: HOOK, hook: HOOK, caption: CAPTION, end: END };
// A voiced meme style: the voice sets the pace, its words show a few at a time, music sits far underneath.
export const VOICED = { lead: 0.05, gap: 0.12, tail: 0, outro: 0.7, titleFor: 2, fade: false, zoom: 0.05, clipVol: 0.18, bedVol: 0.3, voVol: 1.5, textLead: 0, textFade: 0.02, subtitles: 'chunks', musicStop: false, title: HOOK, hook: HOOK, caption: { ...CAPTION, size: 78 }, end: END };
export const one = (id, shape) => [{ id, name: id, fits: 'any roll', shape }];
// The thread a genre's full framing needs (fits()): a chat, or words said aloud that ask, dare, doubt or claim, with a clip after it that can
// answer. A place or a face filter that merely comes back is no thread. Items are in time order.
export const ASK = /\b(never|no way|can'?t|cannot|won'?t|bet|dare|have to|has to|need to|needs to|gotta|got to|must|don'?t forget|remember to|make sure|you should|try to|go get|let'?s)\b/i;
// Words heard while the phone's sound labels hear singing are a song's, not something anyone asked or claimed: a lyric with "can't" in
// it set up a fake job and a fake case on a roll of someone singing along (2026-12-07).
const SUNG = /^(singing|choir_singing|rapping|humming)$/;
export const sung = (i, h) => (i.desc?.sounds ?? []).some(s => SUNG.test(s.label) && s.t0 < h.t1 && s.t1 > h.t0);
export const spoken = i => (i.desc?.heard ?? []).filter(h => !sung(i, h));
const says = i => !!i.desc?.said_in_chat?.length || spoken(i).some(h => ASK.test(h.text));
export const threadOf = (usable, sets = says) => usable.find((i, k) => sets(i) && usable.slice(k + 1).some(j => j.kind === 'video'));
