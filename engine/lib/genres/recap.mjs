// A. Music, the clips' own sound, a few captions.
import { CAPTION_VOICE, MUSIC_LED, one, knobs } from '../looks.mjs';

const k = knobs(import.meta.url); // the quick knobs, in recap.json (the Studio edits them)

export default {
  name: 'Recap',
  outline: `STYLE: RECAP

Music, the clips' own sound and a few captions. No voice: say is always "" and who is "".

${CAPTION_VOICE}

- Use most of the roll: every item marked must_use, and the rest wherever they fit, so a full roll runs 25 to 40 seconds. A clip gets 1.5 to 3 seconds of its best moment, and a long, lively one may come back later for another moment; stills go by in quick wordless runs (hold 0.5 to 0.8 each). Skip only near copies, codes and tickets.
- Items in one group play back to back as one run. Two takes of one action: the try in one beat and how it ends in the next, from different moments, or only the better take.
- The hook beat always has text: three to seven words about what someone is going for that make the viewer want the outcome, never what the shot shows. hold 1.5.
- The payoff beat has NO text. The music stops for it and the clip plays with its own sound. hold 4.
- The beat before the payoff may carry a short set-up line, or nothing.
- end_card is "".`,
  subs: one('cut', 'Hook on the wind-up, time order with uneven holds and a fast run of stills, payoff last with no words.'),
  target: k.target, beats: k.beats,
  voice: null, bed: k.bed, captions: k.captions, payoffSilent: true, captionMax: 7, coverage: 'all',
  look: { ...MUSIC_LED },
};
