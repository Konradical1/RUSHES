// B. One header line, then only the cut.
import { MUSIC_LED, CAPTION, one, knobs } from '../looks.mjs';

const k = knobs(import.meta.url); // the quick knobs, in oneline.json (the Studio edits them)

export default {
  name: 'One line',
  outline: k.outline,
  subs: one('cut', 'A header that undersells it, quick uneven shots, then the one clip with the one caption.'),
  target: k.target, beats: k.beats,
  voice: null, bed: k.bed, captions: k.captions, captionMax: 5,
  look: { ...MUSIC_LED, caption: { ...CAPTION, size: 110 } },
};
