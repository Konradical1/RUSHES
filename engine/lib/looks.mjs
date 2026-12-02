// The looks the genre files share: caption and title text, the music-led and voiced timing, the caption voice of the music-led styles.
// Kept apart from styles.mjs so a genre file can import them without importing the list of genres (that would be a cycle).
// The on-screen caption voice of the two music-led styles.
export const CAPTION_VOICE = `The words on screen are written by the person who owns the phone, captioning their own post for the group chat: calm, small, specific, lowercase.
- Few captions. Under half the beats have one, and fewer is better. A shot with nothing odd in it gets none.
- A caption never repeats its picture. "they played cornhole" over people playing cornhole is dead weight. Add what the picture cannot show: the real time, a number from FACTS, or one plain observation about the single odd detail in the frame.
- Calmer than the picture. The wilder the shot, the fewer the words. Never comment on it: no "somehow", "of course", "classic", "casually", "chaos".
- Fragments, not sentences. Two to six words. Never "you". No two captions start with the same word.
- No puns, no hashtags, no exclamation marks, no made-up names or labels for people, no awards, scores, rules or official language, no lists of three, nothing that explains the joke. Never "pov", "wait for it", "nobody:".
- One sincere line is allowed, once, near the end.
Weak and strong, from other people's rolls (never reuse these):
- A dog asleep on a pile of clean laundry. Weak: "the dog slept on the laundry". Strong: "washed an hour ago"
- Friends carrying a sofa up a staircase at night. Weak: "they moved a couch". Strong: "11 pm. fourth floor"
- The hook over someone about to jump off a dock. Weak: "wait for it". Strong: "it was 40 degrees out"`;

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
