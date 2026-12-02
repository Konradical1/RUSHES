// B. One header line, then only the cut.
import { MUSIC_LED, CAPTION, one } from '../looks.mjs';

export default {
  name: 'One line',
  outline: `STYLE: ONE LINE

Clips cut to music with almost no words. No voice: say is always "" and who is "".

- The hook beat carries the only sentence in the reel: a flat header that undersells what is coming, lowercase, true to how long this roll covers (a night, two days, a month). hold 1.5.
- Every other beat has text "", except the payoff, whose caption is at most three words: the time it happened ("1 am") or the flattest possible fact.
- More shots than other styles, kept short and uneven. The payoff holds 4.
- end_card is "".

From other rolls, never reuse: "a quiet sunday", "nothing happened in march".`,
  subs: one('cut', 'A header that undersells it, quick uneven shots, then the one clip with the one caption.'),
  target: { thin: 9, short: 13, full: 20 }, beats: { thin: [2, 3], short: [5, 7], full: [9, 12] },
  voice: null, bed: 'oneline', captions: 'ends', captionMax: 5,
  look: { ...MUSIC_LED, caption: { ...CAPTION, size: 110 } },
};
