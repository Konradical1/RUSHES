// The looks the genre files share: caption and title text, the music-led and voiced timing, the caption voice of the music-led styles.
// Kept apart from styles.mjs so a genre file can import them without importing the list of genres (that would be a cycle).
import { readFileSync } from 'node:fs';

// A genre's quick knobs (its outline, voice, track, sizes) sit beside it in lib/genres/<id>.json, so the Studio can edit them as data.
// Read synchronously through a file URL: a genre is a module, and this works the same on the Mac and the Windows server.
export const knobs = url => JSON.parse(readFileSync(new URL(url.replace(/\.mjs$/, '.json')), 'utf8'));

// The on-screen caption voice of the two music-led styles.
export const CAPTION_VOICE = `The words on screen are written by the person who owns the phone, captioning their own post for the group chat: calm, small, specific, lowercase.
- Few captions, only on spine items, and fewer is better. The other clips play between them without words.
- A caption adds what the picture cannot show: the real time, a number from FACTS, or the one odd detail. Never what the picture already shows. A day or an hour in one caption at most.
- Calmer than the picture: the wilder the shot, the fewer the words. Never comment on it ("somehow", "classic", "chaos").
- Two to six words. No two captions start with the same word. No puns, hashtags, exclamation marks, made-up names for people or official language.
- One sincere line is allowed, once, near the end.

From other rolls, never reuse: over a dog asleep on clean laundry, "washed an hour ago"; over a sofa carried upstairs at night, "11 pm. fourth floor".`;

export const FACE = 'TikTok Sans';
export const CAPTION = { font: FACE, size: 72, weight: '700', stroke: 4, shadow: 8, y: 0.635, maxWidth: 760 }; // inside the area the apps leave clear: x 160-920, y 290-1250
export const HOOK = { font: FACE, size: 92, weight: '700', stroke: 5, shadow: 10, y: 0.28, maxWidth: 780 };
export const END = { ...HOOK, y: 0.32 };
// The other caption look: dark words on a white rounded plate, like text typed in the apps themselves. Chosen with --caps pill.
export const pill = st => ({ ...st, color: '#111111', stroke: 0, shadow: 0, plate: '#ffffff', pad: 12 });

export const MUSIC_LED = { lead: 0, gap: 0, tail: 0, outro: 0.5, titleFor: 2, fade: false, zoom: 0.05, clipVol: 0.5, bedVol: 0.95, voVol: 1, bedFade: 0.005, textLead: 0, textFade: 0.03, hookFor: 1.4, musicStop: true, riser: true, title: HOOK, hook: HOOK, caption: CAPTION, end: END };
// A voiced meme style: the voice sets the pace, its words show a few at a time, music sits far underneath.
export const VOICED = { lead: 0.05, gap: 0.12, tail: 0, outro: 0.7, titleFor: 2, fade: false, zoom: 0.05, clipVol: 0.18, bedVol: 0.3, voVol: 1.5, textLead: 0, textFade: 0.02, subtitles: 'chunks', musicStop: false, riser: false, title: HOOK, hook: HOOK, caption: { ...CAPTION, size: 78 }, end: END };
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
