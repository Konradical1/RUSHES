// A. Music, the clips' own sound, a few captions.
import { CAPTION_VOICE, MUSIC_LED, one, knobs } from '../looks.mjs';

const k = knobs(import.meta.url); // the quick knobs, in recap.json (the Studio edits them)

export default {
  name: 'Recap',
  outline: `STYLE: RECAP

Music, the clips' own sound and a few captions. No voice: say is always "" and who is "".

${CAPTION_VOICE}

- The hook beat always has text: three to seven words built from real facts (a time, a count, a place, the thing itself) that make the viewer want the outcome. hold 1.5.
- The payoff beat has NO text. The music stops for it and the clip plays with its own sound. hold 4.
- The beat before the payoff may carry a short set-up line: the one fact the payoff turns on.
- A day or an hour goes in one caption at most; the others say the odd detail or nothing.
- end_card is "".`,
  subs: one('cut', 'Hook on the wind-up, time order with uneven holds and a fast run of stills, payoff last with no words.'),
  target: k.target, beats: k.beats,
  voice: null, bed: k.bed, captions: k.captions, payoffSilent: true, captionMax: 7,
  look: { ...MUSIC_LED },
};
