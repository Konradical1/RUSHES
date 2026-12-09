// H. The fast roast.
import { VOICED, one, knobs } from '../looks.mjs';

const k = knobs(import.meta.url); // the quick knobs, in roast.json (the Studio edits them)

export default {
  name: 'Roast',
  outline: k.outline,
  subs: one('chain', 'Hook on the wind-up, one stacked roast per spine item in order, giving up on the payoff.'),
  target: k.target, beats: k.beats,
  words: k.words, lineMax: k.lineMax,
  frame: ['thinking', 'look'], // the kinds' own openers ("thinking you", "look at you") come back by design (lib/ai.mjs repeats)
  voice: k.voice,
  bed: k.bed, captions: k.captions, sfx: k.sfx, you: true, // "you" is the person on screen, spoken to
  look: { ...VOICED, gap: k.look.gap, bedVol: k.look.bedVol }, // a low beat far under the voice: the original has no music at all
};
